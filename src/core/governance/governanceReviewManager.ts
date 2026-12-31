/**
 * Aetheris Phase 51 — Governance Review Manager.
 * Queues policy conflicts, high-risk decisions, and manual-review requests for owner review.
 */

export interface GovernanceReviewItem {
  reviewId: string;
  title: string;
  detail: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: number;
  reviewedBy?: string;
}

export class GovernanceReviewManager {
  private items = new Map<string, GovernanceReviewItem>();

  enqueue(title: string, detail: string): GovernanceReviewItem {
    const reviewId = `grev-${this.items.size + 1}-${Date.now()}`;
    const item: GovernanceReviewItem = {
      reviewId,
      title,
      detail,
      status: 'PENDING',
      createdAt: Date.now(),
    };
    this.items.set(reviewId, item);
    return { ...item };
  }

  decide(reviewId: string, approved: boolean, callerPrincipalId: string): { ok: boolean; error?: string } {
    if (callerPrincipalId === 'agent:spectre') {
      return { ok: false, error: 'SPECTRE is read-only and cannot resolve reviews.' };
    }
    const item = this.items.get(reviewId);
    if (!item) return { ok: false, error: `Unknown review "${reviewId}".` };
    item.status = approved ? 'APPROVED' : 'REJECTED';
    item.reviewedBy = callerPrincipalId;
    return { ok: true };
  }

  list(): GovernanceReviewItem[] {
    return Array.from(this.items.values()).map((i) => ({ ...i }));
  }

  clear(): void {
    this.items.clear();
  }
}

export const governanceReviewManager = new GovernanceReviewManager();
