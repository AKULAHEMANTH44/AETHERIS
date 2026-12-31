/**
 * Aetheris Phase 49 — Connected Account Registry.
 * Manages separate account identities, scopes, statuses, and keeps `liveVerified`
 * strictly separate from `CONNECTED` (mock/local HTTP tests never count as live verification).
 */

import type {
  ConnectedAccountStatus,
  ConnectedProviderId,
  VerificationLevel,
} from './connectedWorkspaceEngine';

export interface ConnectedAccount {
  accountId: string;
  ownerPrincipalId: string;
  providerId: ConnectedProviderId;
  accountLabel: string;
  grantedScopes: string[];
  status: ConnectedAccountStatus;
  liveVerified: boolean;
  verificationLevel: VerificationLevel;
  expiresAt: number | null;
  connectedAt: number;
  lastVerifiedAt?: number;
}

export class ConnectedAccountRegistry {
  private accounts = new Map<string, ConnectedAccount>();

  registerAccount(params: {
    accountId: string;
    ownerPrincipalId: string;
    providerId: ConnectedProviderId;
    accountLabel: string;
    grantedScopes: string[];
    status?: ConnectedAccountStatus;
    liveVerified?: boolean;
    verificationLevel?: VerificationLevel;
    expiresAt?: number | null;
  }): { ok: boolean; account?: ConnectedAccount; error?: string } {
    if (!params.accountId.trim() || !params.ownerPrincipalId.trim()) {
      return { ok: false, error: 'accountId and ownerPrincipalId are required.' };
    }
    if (this.accounts.has(params.accountId)) {
      return { ok: false, error: `Duplicate accountId "${params.accountId}".` };
    }

    const level = params.verificationLevel ?? 'untested';
    // Only a real authorized account verification can set liveVerified=true
    const liveVerified = Boolean(params.liveVerified && level === 'live_authorized_account');
    const status: ConnectedAccountStatus = params.status ?? 'CONFIGURATION_REQUIRED';

    const account: ConnectedAccount = {
      accountId: params.accountId,
      ownerPrincipalId: params.ownerPrincipalId,
      providerId: params.providerId,
      accountLabel: params.accountLabel,
      grantedScopes: [...params.grantedScopes],
      status,
      liveVerified,
      verificationLevel: level,
      expiresAt: params.expiresAt ?? null,
      connectedAt: Date.now(),
    };
    this.accounts.set(account.accountId, account);
    return { ok: true, account: this.clone(account) };
  }

  private clone(a: ConnectedAccount): ConnectedAccount {
    return { ...a, grantedScopes: [...a.grantedScopes] };
  }

  get(accountId: string): ConnectedAccount | undefined {
    const a = this.accounts.get(accountId);
    return a ? this.clone(a) : undefined;
  }

  getAuthorized(accountId: string, callerPrincipalId: string): { ok: boolean; account?: ConnectedAccount; error?: string } {
    const a = this.accounts.get(accountId);
    if (!a) return { ok: false, error: `Unknown account "${accountId}".` };
    if (a.ownerPrincipalId !== callerPrincipalId) {
      return { ok: false, error: `Cross-account access denied: "${callerPrincipalId}" does not own "${accountId}".` };
    }
    return { ok: true, account: this.clone(a) };
  }

  updateStatus(
    accountId: string,
    status: ConnectedAccountStatus,
    opts?: { liveVerified?: boolean; verificationLevel?: VerificationLevel }
  ): boolean {
    const a = this.accounts.get(accountId);
    if (!a) return false;
    a.status = status;
    if (opts?.verificationLevel !== undefined) a.verificationLevel = opts.verificationLevel;
    if (opts?.liveVerified !== undefined) {
      a.liveVerified = opts.liveVerified && a.verificationLevel === 'live_authorized_account';
      if (a.liveVerified) a.lastVerifiedAt = Date.now();
    }
    return true;
  }

  list(ownerPrincipalId?: string): ConnectedAccount[] {
    return Array.from(this.accounts.values())
      .filter((a) => !ownerPrincipalId || a.ownerPrincipalId === ownerPrincipalId)
      .map((a) => this.clone(a));
  }

  clear(): void {
    this.accounts.clear();
  }
}

export const connectedAccountRegistry = new ConnectedAccountRegistry();
