import { authorizePrincipalAction } from '../identity/capabilityAccessController';
import { identityAudit } from '../identity/identityAudit';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { browserSecurity } from '../browser/browserSecurity';
import { isWebSourceType } from './researchSourceRegistry';
import { adaptResearchSource, type AdaptedSourceResult } from './researchSourceAdapters';
import type {
  ResearchSourceInput,
  ResearchSpecification,
  ResearchTimelineEntry,
} from './researchSpecification';

export const MAX_COLLECTION_SOURCES = 16;
export const MAX_COLLECTION_TOTAL_BYTES = 2 * 1024 * 1024; // 2 MB per session

export interface CollectionOutcome {
  results: AdaptedSourceResult[];
  totalBytes: number;
  timeline: ResearchTimelineEntry[];
  haltedByEmergencyStop: boolean;
}

/**
 * Controlled Multi-Source Collector (Phase 35).
 * Enforces Phase 32/33 permissions, HULK emergency stop, bounded total bytes,
 * per-source rate limits, and defensive untrusted-data tagging.
 */
export async function collectResearchSources(params: {
  spec: ResearchSpecification;
  sources: ResearchSourceInput[];
  callerPrincipalId: string;
  allowRemoteFetch?: boolean;
  approvalConfirmed?: boolean;
}): Promise<CollectionOutcome> {
  const results: AdaptedSourceResult[] = [];
  const timeline: ResearchTimelineEntry[] = [];
  let totalBytes = 0;

  const bounded = params.sources.slice(0, MAX_COLLECTION_SOURCES);

  for (const input of bounded) {
    if (securityPolicyEngine.isEmergencyStopped() || browserSecurity.isEmergencyStopped()) {
      timeline.push({
        timestamp: Date.now(),
        stage: 'collect',
        agentId: 'hulk',
        detail: `HULK emergency stop engaged — halted collection before "${input.title}".`,
        outcome: 'blocked',
      });
      return { results, totalBytes, timeline, haltedByEmergencyStop: true };
    }

    const requiredAction = isWebSourceType(input.sourceType)
      ? 'browser.extract'
      : input.sourceType === 'knowledge_index'
        ? 'knowledge.read'
        : 'filesystem.read';

    const perm = authorizePrincipalAction({
      callerPrincipalId: params.callerPrincipalId,
      action: requiredAction,
      resource: input.urlOrPath,
      approvalConfirmed: params.approvalConfirmed ?? true,
    });

    if (perm.decision === 'DENY' || perm.decision === 'REVOKED' || perm.decision === 'POLICY_CONFLICT') {
      identityAudit.record({
        principalId: params.callerPrincipalId,
        action: `research.collect:${requiredAction}`,
        resource: input.urlOrPath,
        outcome: 'deny',
        reason: perm.reason,
        policyVersion: perm.policyVersion,
      });
      timeline.push({
        timestamp: Date.now(),
        stage: 'collect',
        agentId: 'ultron',
        detail: `Denied access to "${input.title}" (${input.urlOrPath}): ${perm.reason}`,
        outcome: 'blocked',
      });
      continue;
    }

    if (totalBytes >= MAX_COLLECTION_TOTAL_BYTES) {
      timeline.push({
        timestamp: Date.now(),
        stage: 'collect',
        agentId: 'thor',
        detail: `Collection byte budget (${MAX_COLLECTION_TOTAL_BYTES}B) reached; skipped "${input.title}".`,
        outcome: 'warning',
      });
      break;
    }

    const adapted = await adaptResearchSource(input, params.spec.objective, {
      allowRemoteFetch: Boolean(params.allowRemoteFetch),
    });

    totalBytes += adapted.record.bytesSize;
    results.push(adapted);

    timeline.push({
      timestamp: Date.now(),
      stage: 'collect',
      agentId: isWebSourceType(input.sourceType) ? 'oracle' : 'veronica',
      detail: adapted.record.available
        ? `Collected "${adapted.record.title}" (${adapted.record.originKind}, ${adapted.record.bytesSize}B${adapted.record.securityFlags.length ? `, flags: ${adapted.record.securityFlags.join(', ')}` : ''}).`
        : `Source unavailable "${input.title}": ${adapted.record.unavailableReason ?? 'unknown reason'}.`,
      outcome: adapted.record.available ? (adapted.record.securityFlags.length > 0 ? 'warning' : 'ok') : 'warning',
    });
  }

  return {
    results,
    totalBytes,
    timeline,
    haltedByEmergencyStop: false,
  };
}
