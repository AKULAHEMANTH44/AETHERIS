import type { VerificationCriterion, VerificationStatus } from './taskSpecification';

export interface VerificationEvidenceItem {
  criterionId: string;
  checkType: VerificationCriterion['checkType'];
  status: VerificationStatus;
  evidence: string;
  failureReason?: string;
  limitations?: string;
  checkedAt: number;
}

export interface UniversalVerificationReport {
  reportId: string;
  workflowId: string;
  overallStatus: VerificationStatus;
  items: VerificationEvidenceItem[];
  verifiedCount: number;
  failedCount: number;
  unavailableCount: number;
  createdAt: number;
}

export interface VerificationObservation {
  criterionId: string;
  available: boolean;
  actionExecuted: boolean;
  passed: boolean;
  evidence: string;
  failureReason?: string;
  limitations?: string;
}

/**
 * Deterministic Checksum Helper (FNV-1a 64-bit hex, browser + Node safe).
 */
export function computeDeterministicChecksum(content: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < content.length; i += 1) {
    const c = content.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Universal Result Verifier — distinguishes honestly between:
 * ACTION_EXECUTED, OUTPUT_VERIFIED, PARTIALLY_VERIFIED,
 * VERIFICATION_FAILED, and VERIFICATION_UNAVAILABLE.
 */
export class UniversalResultVerifier {
  evaluate(
    workflowId: string,
    criteria: VerificationCriterion[],
    observations: VerificationObservation[]
  ): UniversalVerificationReport {
    const items: VerificationEvidenceItem[] = criteria.map((crit) => {
      const obs = observations.find((o) => o.criterionId === crit.id);
      if (!obs || !obs.available) {
        return {
          criterionId: crit.id,
          checkType: crit.checkType,
          status: obs?.actionExecuted ? 'ACTION_EXECUTED' : 'VERIFICATION_UNAVAILABLE',
          evidence: obs?.evidence ?? `No verification observation provided for "${crit.description}".`,
          limitations: obs?.limitations ?? 'Verification source unavailable.',
          checkedAt: Date.now(),
        };
      }
      return {
        criterionId: crit.id,
        checkType: crit.checkType,
        status: obs.passed ? 'OUTPUT_VERIFIED' : 'VERIFICATION_FAILED',
        evidence: obs.evidence,
        failureReason: obs.passed ? undefined : obs.failureReason ?? 'Verification check did not pass.',
        limitations: obs.limitations,
        checkedAt: Date.now(),
      };
    });

    const verifiedCount = items.filter((i) => i.status === 'OUTPUT_VERIFIED').length;
    const failedCount = items.filter((i) => i.status === 'VERIFICATION_FAILED').length;
    const unavailableCount = items.filter((i) => i.status === 'VERIFICATION_UNAVAILABLE' || i.status === 'ACTION_EXECUTED').length;

    let overallStatus: VerificationStatus = 'VERIFICATION_UNAVAILABLE';
    if (items.length === 0) {
      overallStatus = 'VERIFICATION_UNAVAILABLE';
    } else if (verifiedCount === items.length) {
      overallStatus = 'OUTPUT_VERIFIED';
    } else if (failedCount > 0 && verifiedCount === 0) {
      overallStatus = 'VERIFICATION_FAILED';
    } else if (verifiedCount > 0 && (failedCount > 0 || unavailableCount > 0)) {
      overallStatus = 'PARTIALLY_VERIFIED';
    } else if (items.some((i) => i.status === 'ACTION_EXECUTED')) {
      overallStatus = 'ACTION_EXECUTED';
    }

    return {
      reportId: `uver_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      workflowId,
      overallStatus,
      items,
      verifiedCount,
      failedCount,
      unavailableCount,
      createdAt: Date.now(),
    };
  }
}

export const universalResultVerifier = new UniversalResultVerifier();
