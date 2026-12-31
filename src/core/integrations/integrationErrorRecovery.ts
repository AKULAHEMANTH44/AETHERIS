/**
 * Aetheris Phase 48 — Integration Error Recovery.
 * Bounded exponential backoff with strict retry ceilings for transient HTTP errors only.
 */

export interface RetryPlan {
  shouldRetry: boolean;
  nextAttempt: number;
  delayMs: number;
  reason: string;
}

export class IntegrationErrorRecovery {
  private maxRetries = 2;

  planRetry(params: {
    attempt: number;
    statusCode?: number;
    errorCode?: string;
    baseDelayMs?: number;
    maxRetries?: number;
  }): RetryPlan {
    const cap = params.maxRetries ?? this.maxRetries;
    if (params.attempt >= cap) {
      return {
        shouldRetry: false,
        nextAttempt: params.attempt,
        delayMs: 0,
        reason: `Retry ceiling reached (${cap}).`,
      };
    }

    const transientStatus = params.statusCode === 429 || params.statusCode === 502 || params.statusCode === 503 || params.statusCode === 504;
    const transientCode = params.errorCode === 'TIMEOUT' || params.errorCode === 'RATE_LIMITED';
    if (!transientStatus && !transientCode) {
      return {
        shouldRetry: false,
        nextAttempt: params.attempt,
        delayMs: 0,
        reason: 'Non-transient error; do not retry automatically.',
      };
    }

    const base = params.baseDelayMs ?? 500;
    const delayMs = Math.min(10_000, base * Math.pow(2, params.attempt));
    return {
      shouldRetry: true,
      nextAttempt: params.attempt + 1,
      delayMs,
      reason: `Transient failure; bounded backoff retry scheduled in ${delayMs}ms.`,
    };
  }
}

export const integrationErrorRecovery = new IntegrationErrorRecovery();
