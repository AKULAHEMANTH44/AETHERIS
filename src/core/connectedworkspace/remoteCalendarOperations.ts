/**
 * Aetheris Phase 49 — Remote Calendar Operations.
 * Governed availability reads, event preparation (dry-run), and approved event creation
 * for Google Calendar and Microsoft Outlook Calendar.
 */

import { connectedWorkspaceEngine, type ConnectedProviderId, type VerificationLevel } from './connectedWorkspaceEngine';
import { providerOperationRegistry } from './providerOperationRegistry';
import { remoteResourceManager, type RemoteResourceRecord } from './remoteResourceManager';

export type RemoteCalendarProvider = Extract<ConnectedProviderId, 'google_calendar' | 'microsoft_outlook_calendar'>;

export interface BusySlot {
  startIso: string;
  endIso: string;
}

export interface PreparedCalendarEvent {
  title: string;
  startIso: string;
  endIso: string;
  attendees: string[];
  description?: string;
}

export interface RemoteCalendarTransportResult {
  httpStatus: number;
  eventId?: string;
  url?: string;
  etag?: string;
  busySlots?: BusySlot[];
  ambiguous?: boolean;
  error?: string;
}

export interface RemoteCalendarOperationResult {
  ok: boolean;
  operationKey: string;
  providerId: RemoteCalendarProvider;
  accountId: string;
  busySlots?: BusySlot[];
  preparedEvent?: PreparedCalendarEvent;
  resource?: RemoteResourceRecord;
  verificationLevel: VerificationLevel;
  liveVerified: boolean;
  duplicatePrevented?: boolean;
  uncertainSideEffect?: boolean;
  error?: string;
}

function calendarScopes(providerId: RemoteCalendarProvider, write: boolean): string[] {
  if (providerId === 'google_calendar') {
    return write
      ? ['https://www.googleapis.com/auth/calendar.events']
      : ['https://www.googleapis.com/auth/calendar.readonly'];
  }
  return write ? ['Calendars.ReadWrite'] : ['Calendars.Read'];
}

export class RemoteCalendarOperations {
  async readAvailability(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteCalendarProvider;
    windowStartIso: string;
    windowEndIso: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteCalendarTransportResult>;
    now?: number;
  }): Promise<RemoteCalendarOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    const start = Date.parse(params.windowStartIso);
    const end = Date.parse(params.windowEndIso);
    if (Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      return { ok: false, operationKey: 'calendar.availability.read', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Invalid time window.' };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'calendar.availability.read',
      operationClass: 'read_only',
      requiredScopes: calendarScopes(params.providerId, false),
      resourceRef: 'primary',
      payload: { windowStartIso: params.windowStartIso, windowEndIso: params.windowEndIso },
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'calendar.availability.read', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    if (connectedWorkspaceEngine.isOffline() && !params.transport) {
      return { ok: false, operationKey: 'calendar.availability.read', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Aetheris is in offline mode.' };
    }

    const res: RemoteCalendarTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 200, busySlots: [] };

    if (res.ambiguous || res.httpStatus < 200 || res.httpStatus >= 300 || !Array.isArray(res.busySlots)) {
      return { ok: false, operationKey: 'calendar.availability.read', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Availability read failed (status=${res.httpStatus}).` };
    }

    return {
      ok: true,
      operationKey: 'calendar.availability.read',
      providerId: params.providerId,
      accountId: params.accountId,
      busySlots: res.busySlots,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }

  prepareEvent(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteCalendarProvider;
    event: PreparedCalendarEvent;
    now?: number;
  }): RemoteCalendarOperationResult {
    const start = Date.parse(params.event.startIso);
    const end = Date.parse(params.event.endIso);
    if (!params.event.title.trim() || Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      return { ok: false, operationKey: 'calendar.event.prepare', providerId: params.providerId, accountId: params.accountId, verificationLevel: 'local_fixture', liveVerified: false, error: 'Invalid calendar event fields.' };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'calendar.event.prepare',
      operationClass: 'read_only',
      requiredScopes: calendarScopes(params.providerId, false),
      resourceRef: 'primary',
      payload: { ...params.event },
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'calendar.event.prepare', providerId: params.providerId, accountId: params.accountId, verificationLevel: 'local_fixture', liveVerified: false, error: auth.error };
    }

    return {
      ok: true,
      operationKey: 'calendar.event.prepare',
      providerId: params.providerId,
      accountId: params.accountId,
      preparedEvent: { ...params.event, attendees: [...params.event.attendees] },
      verificationLevel: 'local_fixture',
      liveVerified: false,
    };
  }

  async createEvent(params: {
    callerPrincipalId: string;
    accountId: string;
    providerId: RemoteCalendarProvider;
    event: PreparedCalendarEvent;
    idempotencyKey?: string;
    approvalId?: string;
    verificationLevel?: VerificationLevel;
    transport?: () => Promise<RemoteCalendarTransportResult>;
    now?: number;
  }): Promise<RemoteCalendarOperationResult> {
    const level: VerificationLevel = params.verificationLevel ?? 'local_fixture';
    if (params.idempotencyKey && remoteResourceManager.hasCreationKey(params.idempotencyKey)) {
      return {
        ok: false,
        operationKey: 'calendar.event.create',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        duplicatePrevented: true,
        error: `Duplicate calendar event creation prevented for idempotencyKey "${params.idempotencyKey}".`,
      };
    }

    const start = Date.parse(params.event.startIso);
    const end = Date.parse(params.event.endIso);
    if (!params.event.title.trim() || Number.isNaN(start) || Number.isNaN(end) || end <= start) {
      return { ok: false, operationKey: 'calendar.event.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: 'Invalid calendar event fields.' };
    }

    const auth = providerOperationRegistry.authorizeOperation({
      callerPrincipalId: params.callerPrincipalId,
      accountId: params.accountId,
      providerId: params.providerId,
      operationKey: 'calendar.event.create',
      operationClass: 'consequential',
      requiredScopes: calendarScopes(params.providerId, true),
      resourceRef: 'primary',
      payload: { ...params.event },
      approvalId: params.approvalId,
      now: params.now,
    });
    if (!auth.ok) {
      return { ok: false, operationKey: 'calendar.event.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: auth.error };
    }

    const res: RemoteCalendarTransportResult = params.transport
      ? await params.transport()
      : { httpStatus: 201, eventId: `evt-${auth.payloadHash.slice(0, 12)}`, etag: `etag-${auth.payloadHash.slice(0, 8)}` };

    if (res.ambiguous) {
      return {
        ok: false,
        operationKey: 'calendar.event.create',
        providerId: params.providerId,
        accountId: params.accountId,
        verificationLevel: level,
        liveVerified: false,
        uncertainSideEffect: true,
        error: 'Ambiguous provider response; verify calendar before retrying.',
      };
    }
    if (res.httpStatus < 200 || res.httpStatus >= 300 || !res.eventId) {
      return { ok: false, operationKey: 'calendar.event.create', providerId: params.providerId, accountId: params.accountId, verificationLevel: level, liveVerified: false, error: res.error ?? `Calendar event creation failed (status=${res.httpStatus}).` };
    }

    if (params.idempotencyKey) remoteResourceManager.recordCreationKey(params.idempotencyKey);
    const saved = remoteResourceManager.save({
      providerId: params.providerId,
      accountId: params.accountId,
      resourceId: res.eventId,
      resourceType: 'calendar_event',
      title: params.event.title,
      url: res.url,
      etag: res.etag,
      version: 1,
      verificationLevel: level,
      remoteDeleted: false,
    });

    return {
      ok: true,
      operationKey: 'calendar.event.create',
      providerId: params.providerId,
      accountId: params.accountId,
      resource: saved,
      verificationLevel: level,
      liveVerified: level === 'live_authorized_account',
    };
  }
}

export const remoteCalendarOperations = new RemoteCalendarOperations();
