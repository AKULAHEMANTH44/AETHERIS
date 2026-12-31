/**
 * Aetheris Phase 51 — Governance Policy Registry.
 * Manages policy CRUD, draft/published separation, authorized-editor enforcement,
 * checksum sealing, and concurrent modification protection.
 */

import type { PolicyDocument } from './governanceEngine';
import { governancePolicyParser } from './governancePolicyParser';
import { governancePolicyValidator } from './governancePolicyValidator';
import { governancePolicyVersionManager } from './governancePolicyVersionManager';

export class GovernancePolicyRegistry {
  private drafts = new Map<string, PolicyDocument>();
  private published = new Map<string, PolicyDocument>();

  createDraft(raw: unknown, callerPrincipalId: string): { ok: boolean; policy?: PolicyDocument; error?: string } {
    const parsed = governancePolicyParser.parse(raw);
    if (!parsed.ok || !parsed.policy) return { ok: false, error: parsed.error };
    if (callerPrincipalId === 'agent:spectre') {
      return { ok: false, error: 'SPECTRE is read-only and cannot create policies.' };
    }
    const existingAll = [...this.drafts.values(), ...this.published.values()];
    const valid = governancePolicyValidator.validate(parsed.policy, existingAll);
    if (!valid.ok) return { ok: false, error: valid.errors.join(' ') };

    const draft: PolicyDocument = {
      ...parsed.policy,
      state: 'DRAFT',
      checksum: governancePolicyValidator.computeChecksum({ ...parsed.policy, state: 'DRAFT' }),
    };
    this.drafts.set(draft.policyId, draft);
    return { ok: true, policy: { ...draft } };
  }

  updateDraft(
    policyId: string,
    updates: Partial<PolicyDocument>,
    expectedVersion: number,
    callerPrincipalId: string
  ): { ok: boolean; policy?: PolicyDocument; error?: string } {
    const current = this.drafts.get(policyId) ?? this.published.get(policyId);
    if (!current) return { ok: false, error: `Unknown policy "${policyId}".` };
    if (
      callerPrincipalId === 'agent:spectre' ||
      (callerPrincipalId !== current.ownerPrincipalId && !current.authorizedEditors.includes(callerPrincipalId))
    ) {
      return { ok: false, error: `Principal "${callerPrincipalId}" is not authorized to edit policy "${policyId}".` };
    }
    if (current.version !== expectedVersion) {
      return { ok: false, error: `Concurrent policy modification rejected: expected v${expectedVersion}, actual v${current.version}.` };
    }

    const mergedRaw = {
      ...current,
      ...updates,
      policyId: current.policyId,
      version: current.version + 1,
      state: 'DRAFT',
      updatedAt: Date.now(),
    };
    const parsed = governancePolicyParser.parse(mergedRaw);
    if (!parsed.ok || !parsed.policy) return { ok: false, error: parsed.error };

    const valid = governancePolicyValidator.validate(parsed.policy, [...this.published.values()]);
    if (!valid.ok) return { ok: false, error: valid.errors.join(' ') };

    const nextDraft: PolicyDocument = {
      ...parsed.policy,
      checksum: governancePolicyValidator.computeChecksum(parsed.policy),
    };
    this.drafts.set(policyId, nextDraft);
    return { ok: true, policy: { ...nextDraft } };
  }

  publish(policyId: string, callerPrincipalId: string): { ok: boolean; policy?: PolicyDocument; error?: string } {
    const draft = this.drafts.get(policyId);
    if (!draft) return { ok: false, error: `No draft found for policy "${policyId}".` };
    if (callerPrincipalId === 'agent:spectre' || callerPrincipalId !== draft.ownerPrincipalId) {
      return { ok: false, error: `Unauthorized policy publication by "${callerPrincipalId}".` };
    }

    const valid = governancePolicyValidator.validate(draft, [...this.published.values()]);
    if (!valid.ok) return { ok: false, error: valid.errors.join(' ') };

    const pub: PolicyDocument = {
      ...draft,
      state: 'PUBLISHED',
      updatedAt: Date.now(),
    };
    pub.checksum = governancePolicyValidator.computeChecksum(pub);
    this.published.set(policyId, pub);
    this.drafts.delete(policyId);
    governancePolicyVersionManager.recordVersion(pub);
    return { ok: true, policy: { ...pub } };
  }

  disable(policyId: string, callerPrincipalId: string): boolean {
    const p = this.published.get(policyId);
    if (!p || callerPrincipalId !== p.ownerPrincipalId) return false;
    p.state = 'DISABLED';
    p.updatedAt = Date.now();
    p.checksum = governancePolicyValidator.computeChecksum(p);
    return true;
  }

  archive(policyId: string, callerPrincipalId: string): boolean {
    const p = this.published.get(policyId);
    if (!p || callerPrincipalId !== p.ownerPrincipalId) return false;
    p.state = 'ARCHIVED';
    p.updatedAt = Date.now();
    p.checksum = governancePolicyValidator.computeChecksum(p);
    return true;
  }

  restore(policyId: string, callerPrincipalId: string): boolean {
    const p = this.published.get(policyId);
    if (!p || callerPrincipalId !== p.ownerPrincipalId) return false;
    if (p.state !== 'DISABLED' && p.state !== 'ARCHIVED') return false;
    p.state = 'PUBLISHED';
    p.updatedAt = Date.now();
    p.checksum = governancePolicyValidator.computeChecksum(p);
    return true;
  }

  getPublished(policyId: string): PolicyDocument | undefined {
    const p = this.published.get(policyId);
    return p ? { ...p } : undefined;
  }

  getDraft(policyId: string): PolicyDocument | undefined {
    const d = this.drafts.get(policyId);
    return d ? { ...d } : undefined;
  }

  listPublished(): PolicyDocument[] {
    return Array.from(this.published.values())
      .filter((p) => p.state === 'PUBLISHED')
      .map((p) => ({ ...p }));
  }

  listAllPublishedStates(): PolicyDocument[] {
    return Array.from(this.published.values()).map((p) => ({ ...p }));
  }

  listDrafts(): PolicyDocument[] {
    return Array.from(this.drafts.values()).map((d) => ({ ...d }));
  }

  verifyAllChecksums(): { valid: boolean; tamperedPolicyIds: string[] } {
    const tampered: string[] = [];
    for (const p of this.published.values()) {
      if (!governancePolicyValidator.verifyChecksum(p)) {
        tampered.push(p.policyId);
      }
    }
    return { valid: tampered.length === 0, tamperedPolicyIds: tampered };
  }

  clear(): void {
    this.drafts.clear();
    this.published.clear();
  }
}

export const governancePolicyRegistry = new GovernancePolicyRegistry();
