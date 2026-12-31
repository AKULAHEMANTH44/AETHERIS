/**
 * Aetheris Phase 44 — Project Maintenance Planner.
 * Converts health findings and dependency reports into approval-gated maintenance plans
 * with evidence, expected impact, risk, prerequisites, rollback strategy, and validation criteria.
 */

import {
  canonicalJson,
  deterministicDigest,
  type MaintenancePlan,
  type MaintenancePlanItem,
  type ProjectHealthReport,
} from './projectOperationsEngine';
import type { DependencyMaintenanceReport } from './projectDependencyMaintenance';

export class ProjectMaintenancePlanner {
  buildPlan(params: {
    health: ProjectHealthReport;
    dependencies?: DependencyMaintenanceReport;
  }): MaintenancePlan {
    const items: MaintenancePlanItem[] = [];
    const { health, dependencies } = params;

    for (const f of health.findings) {
      if (f.classification === 'UNVERIFIED_ASSUMPTION') continue;

      let category: MaintenancePlanItem['category'] = 'structure';
      let risk: MaintenancePlanItem['risk'] = 'low';
      let expectedImpact = 'Resolves reported project health issue.';
      let prerequisites = ['Verified project backup'];
      let rollbackStrategy = 'Restore previous verified project backup checksum.';
      let validationCriteria = 'Re-run health monitor and verify finding is cleared.';

      if (f.category === 'build') {
        category = 'broken_build';
        risk = 'high';
        expectedImpact = 'Restores passing build output.';
        validationCriteria = 'Build completes with exit code 0.';
      } else if (f.category === 'test') {
        category = 'failing_test';
        risk = 'medium';
        expectedImpact = 'Restores green automated regression checks.';
        validationCriteria = 'All affected test suites pass with 0 failures.';
      } else if (f.category === 'typescript') {
        category = 'broken_build';
        risk = 'medium';
        expectedImpact = 'Eliminates TypeScript compiler diagnostics.';
        validationCriteria = 'tsc --noEmit returns 0 errors.';
      } else if (f.category === 'security_policy') {
        category = 'security_policy';
        risk = 'critical';
        expectedImpact = 'Eliminates secret leakage or unsafe execution risk.';
        prerequisites = ['Verified backup', 'Credential rotation plan if secret exposed'];
        validationCriteria = 'Security scan returns 0 matches.';
      } else if (f.category === 'configuration' || f.category === 'missing_file') {
        category = f.title.toLowerCase().includes('readme') ? 'documentation' : 'missing_config';
        risk = f.severity === 'high' ? 'medium' : 'low';
        expectedImpact = 'Restores complete deterministic project configuration.';
        validationCriteria = 'Environment analyzer reports no missing essential files.';
      } else if (f.category === 'deployment' || f.category === 'runtime') {
        category = 'deployment_check';
        risk = 'high';
        expectedImpact = 'Restores verified loopback deployment readiness.';
        validationCriteria = 'Deployment adapter health check returns HTTP 200.';
      } else if (f.category === 'backup') {
        category = 'structure';
        risk = 'low';
        expectedImpact = 'Establishes fresh integrity-verified recovery point.';
        prerequisites = ['Authorized project root'];
        rollbackStrategy = 'Keep previous backup snapshots immutable.';
        validationCriteria = 'Backup checksum verification succeeds.';
      }

      items.push({
        itemId: `mnt_${health.projectId}_${items.length + 1}`,
        category,
        title: f.title,
        evidence: f.evidence,
        expectedImpact,
        risk,
        prerequisites,
        rollbackStrategy,
        validationCriteria,
        requiresApproval: risk === 'medium' || risk === 'high' || risk === 'critical',
      });
    }

    if (dependencies) {
      for (const upg of dependencies.upgradePreviews) {
        items.push({
          itemId: `mnt_${health.projectId}_${items.length + 1}`,
          category: 'outdated_dependency',
          title: `Preview Upgrade: ${upg.name} (${upg.from} -> ${upg.to})`,
          evidence: `trustedCatalog:${upg.name}@${upg.to}`,
          expectedImpact: 'Updates dependency to newer trusted version (manual approval required; auto-install blocked).',
          risk: 'medium',
          prerequisites: ['Verified project backup', 'Explicit package-install network authorization'],
          rollbackStrategy: 'Restore lockfile and package.json from backup snapshot.',
          validationCriteria: 'TypeScript check, build, and full test suite pass after upgrade.',
          requiresApproval: true,
        });
      }
    }

    const planHash = deterministicDigest(
      canonicalJson({
        projectId: health.projectId,
        items: items.map((i) => ({ itemId: i.itemId, category: i.category, title: i.title, risk: i.risk })),
      })
    );

    return {
      planId: `mplan_${health.projectId}_${planHash.slice(4, 12)}`,
      projectId: health.projectId,
      items,
      planHash,
      requiresApproval: items.some((i) => i.requiresApproval),
      createdAt: Date.now(),
    };
  }
}

export const projectMaintenancePlanner = new ProjectMaintenancePlanner();
