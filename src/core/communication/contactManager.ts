import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import {
  type CommunicationChannel,
  type ContactRecord,
} from './communicationEngine';
import { communicationAuditEngine } from './communicationAuditEngine';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Permission-Isolated Contact Manager (Phase 37).
 * Rejects automatic contact discovery/scraping and enforces principal ownership
 * and explicit user approval on all contacts.
 */
export class ContactManager {
  private contacts = new Map<string, ContactRecord>();
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  addContact(params: {
    callerPrincipalId: string;
    displayName: string;
    email?: string;
    handle?: string;
    channel: CommunicationChannel;
    userApproved: boolean;
    sourceKind?: 'user_entry' | 'auto_scrape' | 'bulk_discovery';
    tags?: string[];
    notes?: string;
  }): { ok: true; contact: ContactRecord } | { ok: false; error: string } {
    if (params.sourceKind === 'auto_scrape' || params.sourceKind === 'bulk_discovery') {
      communicationAuditEngine.record({
        principalId: params.callerPrincipalId,
        agentId: 'pepper',
        action: 'contact_add_blocked',
        providerId: 'contact_manager',
        target: params.email ?? params.displayName,
        outcome: 'blocked',
        detail: 'Automatic contact discovery or scraping is strictly prohibited.',
      });
      return { ok: false, error: 'Automatic contact discovery and scraping are prohibited.' };
    }

    if (!params.userApproved) {
      return { ok: false, error: 'Explicit user approval is required before storing a contact.' };
    }

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: 'communication.draft',
      resource: 'contacts:local',
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    const displayName = String(params.displayName ?? '').trim();
    const email = params.email?.trim().toLowerCase();
    const handle = params.handle?.trim();
    if (!displayName) return { ok: false, error: 'Contact displayName is required.' };
    if (!email && !handle) return { ok: false, error: 'Either email or handle is required.' };
    if (email && !EMAIL_RE.test(email)) return { ok: false, error: `Invalid email address "${email}".` };

    const now = Date.now();
    const contact: ContactRecord = {
      contactId: `cnt_${now}_${Math.random().toString(36).slice(2, 7)}`,
      displayName,
      email,
      handle,
      channel: params.channel,
      trustLevel: 'user_approved',
      userApproved: true,
      ownerPrincipalId: params.callerPrincipalId,
      tags: [...(params.tags ?? [])],
      notes: params.notes?.trim(),
      createdAt: now,
      updatedAt: now,
    };

    this.contacts.set(contact.contactId, contact);
    communicationAuditEngine.record({
      principalId: params.callerPrincipalId,
      agentId: 'pepper',
      action: 'contact_added',
      providerId: 'contact_manager',
      target: email ?? handle ?? displayName,
      outcome: 'allowed',
      detail: `Added user-approved contact "${displayName}".`,
    });
    this.notify();
    return { ok: true, contact: { ...contact, tags: [...contact.tags] } };
  }

  listForPrincipal(callerPrincipalId: string): { ok: true; contacts: ContactRecord[] } | { ok: false; error: string } {
    const perm = authorizePrincipalAction({
      callerPrincipalId,
      action: 'communication.draft',
      resource: 'contacts:local',
    });
    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      return { ok: false, error: perm.reason };
    }

    // Isolate contacts strictly by owner principal (prevent cross-principal / agent leaks)
    const filtered = Array.from(this.contacts.values())
      .filter((c) => c.ownerPrincipalId === callerPrincipalId)
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
      .map((c) => ({ ...c, tags: [...c.tags] }));

    return { ok: true, contacts: filtered };
  }

  findApprovedMatch(callerPrincipalId: string, recipient: string): ContactRecord | null {
    const norm = recipient.trim().toLowerCase();
    for (const c of this.contacts.values()) {
      if (c.ownerPrincipalId !== callerPrincipalId || !c.userApproved) continue;
      if (c.email?.toLowerCase() === norm || c.handle?.toLowerCase() === norm) {
        return { ...c, tags: [...c.tags] };
      }
    }
    return null;
  }

  clear(): void {
    this.contacts.clear();
    this.notify();
  }
}

export const contactManager = new ContactManager();
