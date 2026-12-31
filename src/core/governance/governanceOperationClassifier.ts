/**
 * Aetheris Phase 51 — Governance Operation Classifier.
 * Maps subsystem operations to the 10 unified governance operation categories.
 */

import type { GovernanceOperationCategory } from './governanceEngine';

export class GovernanceOperationClassifier {
  classify(operationKey: string): GovernanceOperationCategory {
    const k = operationKey.toLowerCase();
    if (k.includes('admin') || k.includes('policy.') || k.includes('governance.')) return 'ADMINISTRATIVE';
    if (k.includes('secret') || k.includes('vault') || k.includes('oauth') || k.includes('credential')) return 'SECURITY_SENSITIVE';
    if (k.includes('deploy') || k.includes('release')) return 'DEPLOYMENT';
    if (k.includes('exec') || k.includes('spawn') || k.includes('build') || k.includes('script')) return 'SOFTWARE_EXECUTION';
    if (k.includes('mail.send') || k.includes('message.send') || k.includes('notify.external')) return 'EXTERNAL_COMMUNICATION';
    if (k.includes('files.list') || k.includes('docs.get') || k.includes('calendar.availability') || k.includes('mail.search') || k.includes('repo.list') || k.includes('issue.list') || k.includes('board.list') || k.includes('page.search')) {
      return 'EXTERNAL_READ';
    }
    if (k.startsWith('files.') || k.startsWith('docs.') || k.startsWith('calendar.') || k.startsWith('mail.') || k.startsWith('repo.') || k.startsWith('issue.') || k.startsWith('card.') || k.startsWith('page.')) {
      return 'EXTERNAL_MODIFICATION';
    }
    if (k.includes('delete') || k.includes('stop') || k.includes('restart') || k.includes('overwrite')) return 'LOCAL_CONSEQUENTIAL';
    if (k.includes('read') || k.includes('get') || k.includes('list') || k.includes('inspect') || k.includes('status')) return 'READ_ONLY';
    return 'LOCAL_REVERSIBLE';
  }
}

export const governanceOperationClassifier = new GovernanceOperationClassifier();
