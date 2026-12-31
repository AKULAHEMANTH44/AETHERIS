/**
 * Aetheris Phase 44 — Comprehensive Verification Suite.
 * Covers all 19 required categories plus security, symlink escape, corruption, and 21-agent preservation.
 */

import assert from 'node:assert/strict';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { sanitizeRepoMetadataString, validateAuthorizedPath } from '../core/projectoperations/projectOperationsEngine';
import { projectInventoryManager } from '../core/projectoperations/projectInventoryManager';
import { projectLifecycleManager } from '../core/projectoperations/projectLifecycleManager';
import { projectEnvironmentAnalyzer } from '../core/projectoperations/projectEnvironmentAnalyzer';
import { projectHealthMonitor } from '../core/projectoperations/projectHealthMonitor';
import { projectDependencyMaintenance } from '../core/projectoperations/projectDependencyMaintenance';
import { projectUpgradeAnalyzer } from '../core/projectoperations/projectUpgradeAnalyzer';
import { projectChangeImpactAnalyzer } from '../core/projectoperations/projectChangeImpactAnalyzer';
import { projectConfigurationManager } from '../core/projectoperations/projectConfigurationManager';
import { projectBackupManager } from '../core/projectoperations/projectBackupManager';
import { projectRecoveryManager } from '../core/projectoperations/projectRecoveryManager';
import { projectReleaseLifecycleManager } from '../core/projectoperations/projectReleaseLifecycleManager';
import { projectIncidentManager } from '../core/projectoperations/projectIncidentManager';
import { projectMaintenanceScheduler } from '../core/projectoperations/projectMaintenanceScheduler';
import { projectOperationsPermissionManager } from '../core/projectoperations/projectOperationsPermissionManager';
import { projectOperationsAuditManager } from '../core/projectoperations/projectOperationsAuditManager';
import { projectOperationsOrchestrator } from '../core/projectoperations/projectOperationsOrchestrator';

function sampleFiles(): Record<string, string> {
  return {
    'package.json': JSON.stringify({
      name: 'demo-app',
      version: '1.0.0',
      scripts: { build: 'vite build', test: 'tsx test.ts' },
      dependencies: { react: '^18.2.0', lodash: '^4.17.21' },
      devDependencies: { typescript: '^5.0.0', lodash: '^4.17.21' },
    }),
    'package-lock.json': '{}',
    'tsconfig.json': '{}',
    'README.md': '# Demo App',
    'src/index.ts': "import React from 'react'; export const ok = true;",
  };
}

function resetAll() {
  securityPolicyEngine.setEmergencyStopped(false);
  projectOperationsOrchestrator.setEmergencyStop(false);
  projectInventoryManager.setAuthorizedRoots(['/workspace', '/app/applet']);
  projectInventoryManager.clear();
  projectLifecycleManager.clear();
  projectBackupManager.clear();
  projectReleaseLifecycleManager.clear();
  projectIncidentManager.clear();
  projectMaintenanceScheduler.clear();
  projectOperationsAuditManager.clear();
  projectOperationsOrchestrator.clearCaches();
  projectDependencyMaintenance.setTrustedVersionCatalog({});
  approvalDelegation.clear();
  identityOrchestrator.ensureInitialized();
}

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => Promise<void> | void) {
  resetAll();
  try {
    await fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed++;
    console.error(`  FAIL: ${name} -> ${err?.message || err}`);
  }
}

async function main() {
  console.log('=== Aetheris Phase 44 Verification Suite ===');

  await runTest('1. Authorized project registration & discovery inside roots', () => {
    const res = projectOperationsOrchestrator.registerProject({
      projectId: 'proj_1',
      name: 'Demo App',
      rootPath: '/workspace/demo-app',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
      lastBuildStatus: 'passed',
      lastTestStatus: 'passed',
    });
    assert.equal(res.ok, true);
    assert.equal(projectInventoryManager.listAll().length, 1);
    assert.ok(res.project!.techStack.includes('React'));
    assert.ok(res.project!.techStack.includes('TypeScript'));
  });

  await runTest('2. Rejects unauthorized roots, directory traversal, and symlink escape', () => {
    const outOfRoot = projectOperationsOrchestrator.registerProject({
      projectId: 'bad_root',
      name: 'Outside',
      rootPath: '/etc/shadow',
      origin: 'authorized_local_repo',
    });
    assert.equal(outOfRoot.ok, false);

    const traversal = validateAuthorizedPath({
      targetPath: '/workspace/../../etc/passwd',
      authorizedRoots: ['/workspace'],
    });
    assert.equal(traversal.allowed, false);

    const symlink = validateAuthorizedPath({
      targetPath: '/workspace/project-link',
      authorizedRoots: ['/workspace'],
      simulatedSymlinkTarget: '/root/secret',
    });
    assert.equal(symlink.allowed, false);
    assert.match(symlink.reason ?? '', /symlink escape/i);
  });

  await runTest('3. Environment analysis detects files, scripts, and lockfiles', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'env_1',
      name: 'Env Project',
      rootPath: '/workspace/env',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    const env = projectEnvironmentAnalyzer.analyze(proj);
    assert.equal(env.hasPackageManifest, true);
    assert.equal(env.hasLockfile, true);
    assert.equal(env.hasTsConfig, true);
    assert.equal(env.hasBuildScript, true);
    assert.equal(env.hasTestScript, true);
    assert.equal(env.missingEssentials.length, 0);
  });

  await runTest('4. Health reports separate confirmed problems, warnings, and unverified assumptions', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'hlth_1',
      name: 'Health Test',
      rootPath: '/workspace/hlth',
      origin: 'authorized_local_repo',
      filesMap: {
        ...sampleFiles(),
        'src/leak.ts': 'const k = "sk-1234567890abcdef1234";',
      },
      lastBuildStatus: 'failed',
      lastTestStatus: 'unknown',
      lastTypeScriptErrors: 2,
    }).project!;
    const report = projectHealthMonitor.evaluate(proj);
    assert.equal(report.overallStatus, 'CRITICAL');
    assert.ok(report.confirmedProblems >= 3); // secret + failed build + TS errors
    assert.ok(report.warnings >= 1); // missing backup
    assert.ok(report.unverifiedAssumptions >= 1); // unknown test status + missing runtime endpoint
  });

  await runTest('5. Maintenance planning creates evidence-backed plans with rollback and validation', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'mnt_1',
      name: 'Maint Test',
      rootPath: '/workspace/mnt',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
      lastBuildStatus: 'failed',
      lastTestStatus: 'failed',
    }).project!;
    const inspection = projectOperationsOrchestrator.inspectProject(proj.projectId)!;
    assert.ok(inspection.maintenancePlan.items.length >= 2);
    assert.ok(inspection.maintenancePlan.planHash.startsWith('det_'));
    assert.ok(inspection.maintenancePlan.items.every((i) => i.rollbackStrategy.length > 0 && i.validationCriteria.length > 0));
  });

  await runTest('6. Dependency analysis detects duplicates, unused candidates, and never auto-installs', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'dep_1',
      name: 'Dep Test',
      rootPath: '/workspace/dep',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    const report = projectDependencyMaintenance.analyze(proj);
    assert.equal(report.autoInstallAllowed, false);
    assert.equal(report.vulnerabilityVerificationStatus, 'NOT_VERIFIED_NO_TRUSTED_ADVISORY_FEED');
    assert.ok(report.duplicates.includes('lodash'));
    assert.ok(report.unusedCandidates.includes('lodash'));
  });

  await runTest('7. Upgrade preview classifies major/minor/patch risk from trusted catalog', () => {
    projectDependencyMaintenance.setTrustedVersionCatalog({
      react: { latest: '19.0.0' },
      lodash: { latest: '4.18.0' },
    });
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'upg_1',
      name: 'Upgrade Test',
      rootPath: '/workspace/upg',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    const depReport = projectDependencyMaintenance.analyze(proj);
    const upgReport = projectUpgradeAnalyzer.analyze(depReport);
    assert.equal(upgReport.hasBreakingRisk, true);
    const reactUpg = upgReport.candidates.find((c) => c.packageName === 'react');
    assert.equal(reactUpg?.changeKind, 'major');
    assert.equal(reactUpg?.autoInstallAllowed, false);
  });

  await runTest('8. Change-impact analysis detects blast radius and critical configs', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'imp_1',
      name: 'Impact Test',
      rootPath: '/workspace/imp',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    const impact = projectChangeImpactAnalyzer.analyze(proj, ['package.json']);
    assert.equal(impact.impactRadius, 'broad');
    assert.equal(impact.requiresBackup, true);
  });

  await runTest('9. Backup creates checksummed snapshots and detects corruption', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'bkp_1',
      name: 'Backup Test',
      rootPath: '/workspace/bkp',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    const bkpRes = projectOperationsOrchestrator.createBackup(proj.projectId, 'Pre-upgrade');
    assert.equal(bkpRes.ok, true);
    assert.equal(projectBackupManager.verifyIntegrity(bkpRes.backup!.backupId).valid, true);

    // Tamper snapshot copy and verify corruption detection
    const corrupted = { ...bkpRes.backup!.filesSnapshot, 'src/index.ts': 'CORRUPTED' };
    assert.equal(projectBackupManager.verifySnapshotIntegrity(corrupted, bkpRes.backup!.checksum), false);
  });

  await runTest('10. Recovery preview reports modified files and requires approval', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'rec_1',
      name: 'Recovery Test',
      rootPath: '/workspace/rec',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    const backup = projectOperationsOrchestrator.createBackup(proj.projectId, 'Safe').backup!;
    projectInventoryManager.update(proj.projectId, {
      filesMap: { ...proj.filesMap, 'src/index.ts': 'export const changed = true;' },
    });
    const preview = projectRecoveryManager.previewRecovery({ projectId: proj.projectId, backupId: backup.backupId });
    assert.equal(preview.integrityValid, true);
    assert.equal(preview.requiresApproval, true);
    assert.ok(preview.filesModifiedSinceBackup.includes('src/index.ts'));
  });

  await runTest('11. Approved restore verifies rollback checksum independently', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'rst_1',
      name: 'Restore Test',
      rootPath: '/workspace/rst',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    const backup = projectOperationsOrchestrator.createBackup(proj.projectId, 'Baseline').backup!;
    projectInventoryManager.update(proj.projectId, {
      filesMap: { ...proj.filesMap, 'src/index.ts': 'BROKEN' },
    });
    const planHash = 'det_restore_1';
    const approval = projectOperationsOrchestrator.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'project.backup.restore',
      projectId: proj.projectId,
      planHash,
    });
    const restore = projectOperationsOrchestrator.restoreBackup({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      projectId: proj.projectId,
      backupId: backup.backupId,
      planHash,
      approvalId: approval.approvalId,
    });
    assert.equal(restore.ok, true);
    assert.equal(restore.rollbackVerified, true);
    assert.equal(projectInventoryManager.get(proj.projectId)?.filesMap['src/index.ts'], sampleFiles()['src/index.ts']);
  });

  await runTest('12. Release readiness reports honest local-only signing and publish state', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'rel_1',
      name: 'Release Test',
      rootPath: '/workspace/rel',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
      lastBuildStatus: 'passed',
      lastTestStatus: 'passed',
      lastTypeScriptErrors: 0,
      lastBackupAt: Date.now(),
    }).project!;
    const health = projectHealthMonitor.evaluate(proj);
    const readiness = projectReleaseLifecycleManager.evaluateReadiness({
      project: proj,
      health,
      targetVersion: '1.1.0',
    });
    assert.equal(readiness.releaseCandidateReady, true);
    assert.equal(readiness.signingStatus, 'NOT_SIGNED_LOCAL_ONLY');
    assert.equal(readiness.publishedStatus, 'NOT_PUBLISHED');
  });

  await runTest('13. Incident classification, redacted evidence, and approval-controlled resolution', () => {
    const inc = projectIncidentManager.openIncident({
      projectId: 'inc_p',
      category: 'security_violation',
      title: 'Secret leaked',
      evidence: 'token=sk-1234567890abcdef',
      impactAssessment: 'High risk',
      remediationPlan: 'Rotate secret',
    });
    assert.equal(inc.severity, 'SEV1_CRITICAL');
    assert.ok(!inc.evidence.includes('sk-1234567890abcdef'));
    assert.equal(
      projectIncidentManager.resolveIncident({
        incidentId: inc.incidentId,
        actor: LOCAL_OWNER_PRINCIPAL_ID,
        verificationNote: 'no approval',
        approvalVerified: false,
      }).ok,
      false
    );
    assert.equal(
      projectIncidentManager.resolveIncident({
        incidentId: inc.incidentId,
        actor: LOCAL_OWNER_PRINCIPAL_ID,
        verificationNote: 'rotated and verified',
        approvalVerified: true,
      }).ok,
      true
    );
  });

  await runTest('14. Maintenance scheduler respects runtime availability, maxRuns, and permission expiration', () => {
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'sch_1',
      name: 'Sched Test',
      rootPath: '/workspace/sch',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    const sched = projectOperationsOrchestrator.createMaintenanceSchedule({
      projectId: proj.projectId,
      name: 'Daily Health',
      taskKind: 'health_check',
      cronExpression: '0 9 * * *',
      timezone: 'America/Los_Angeles',
      maxRuns: 1,
      permissionExpiresAt: Date.now() + 60_000,
    });
    assert.equal(sched.backgroundWhenClosedSupported, false);
    assert.equal(projectMaintenanceScheduler.canExecuteNow(sched.scheduleId, false).allowed, false);
    assert.equal(projectOperationsOrchestrator.runScheduledCheck(sched.scheduleId, true).ok, true);
    assert.equal(projectOperationsOrchestrator.runScheduledCheck(sched.scheduleId, true).ok, false); // maxRuns hit

    const expiredSched = projectMaintenanceScheduler.createSchedule({
      projectId: proj.projectId,
      name: 'Expired',
      taskKind: 'health_check',
      cronExpression: '0 9 * * *',
      timezone: 'UTC',
      permissionExpiresAt: Date.now() - 1000,
    });
    assert.equal(projectMaintenanceScheduler.canExecuteNow(expiredSched.scheduleId, true).allowed, false);
  });

  await runTest('15. Permission enforcement denies unknown ops, unauthorized principals, and auto package install', () => {
    assert.equal(
      projectOperationsPermissionManager.authorize({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        operation: 'project.unknown.evil',
        projectId: 'p1',
      }).ok,
      false
    );
    assert.equal(
      projectOperationsPermissionManager.authorize({
        callerPrincipalId: 'agent:ultron',
        operation: 'project.maintenance.apply',
        projectId: 'p1',
        planHash: 'h1',
      }).ok,
      false
    );
    assert.equal(
      projectOperationsPermissionManager.authorize({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        operation: 'project.package.install',
        projectId: 'p1',
        planHash: 'h1',
        networkPackageAuth: false,
      }).ok,
      false
    );
  });

  await runTest('16. Approval expiration rejects stale approvals', async () => {
    const app = projectOperationsOrchestrator.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'project.maintenance.apply',
      projectId: 'exp_p',
      planHash: 'det_exp',
      ttlMs: 100,
    });
    await new Promise((r) => setTimeout(r, 150));
    const auth = projectOperationsPermissionManager.authorize({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'project.maintenance.apply',
      projectId: 'exp_p',
      planHash: 'det_exp',
      approvalId: app.approvalId,
    });
    assert.equal(auth.ok, false);
    assert.match(auth.reason ?? '', /expired/i);
  });

  await runTest('17. Single-use approval prevents replay and detects modified planHash', () => {
    const app = projectOperationsOrchestrator.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'project.maintenance.apply',
      projectId: 'rep_p',
      planHash: 'det_orig',
    });
    const first = projectOperationsPermissionManager.authorize({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'project.maintenance.apply',
      projectId: 'rep_p',
      planHash: 'det_orig',
      approvalId: app.approvalId,
    });
    assert.equal(first.ok, true);

    const replay = projectOperationsPermissionManager.authorize({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'project.maintenance.apply',
      projectId: 'rep_p',
      planHash: 'det_orig',
      approvalId: app.approvalId,
    });
    assert.equal(replay.ok, false);

    const app2 = projectOperationsOrchestrator.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'project.maintenance.apply',
      projectId: 'rep_p',
      planHash: 'det_a',
    });
    const tampered = projectOperationsPermissionManager.authorize({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'project.maintenance.apply',
      projectId: 'rep_p',
      planHash: 'det_b',
      approvalId: app2.approvalId,
    });
    assert.equal(tampered.ok, false);
  });

  await runTest('18. Audit trail redacts secrets, config audit flags env secrets, metadata is sanitized', () => {
    projectOperationsAuditManager.record({
      projectId: 'aud_1',
      agentId: 'jarvis',
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'test.audit',
      outcome: 'allowed',
      summary: 'Saw sk-1234567890abcdef in logs',
    });
    const json = projectOperationsAuditManager.exportJson('aud_1');
    assert.ok(!json.includes('sk-1234567890abcdef'));
    assert.ok(json.includes('[REDACTED_SECRET]'));

    const cfgProj = projectOperationsOrchestrator.registerProject({
      projectId: 'cfg_1',
      name: '<script>evil</script>Repo',
      rootPath: '/workspace/cfg',
      origin: 'authorized_local_repo',
      filesMap: { '.env': 'API_KEY=real_secret_value_123\nPORT=3000' },
    }).project!;
    assert.ok(!cfgProj.name.includes('<script>'));
    assert.equal(sanitizeRepoMetadataString('<b>hi</b>'), 'bhi/b');
    const cfgAudit = projectConfigurationManager.audit(cfgProj);
    assert.equal(cfgAudit.valid, false);
    assert.equal(cfgAudit.redactedEnvPreview.API_KEY, '[REDACTED_SECRET]');
  });

  await runTest('19. HULK emergency stop halts operations and all 21 canonical agents are preserved', () => {
    const agents = projectOperationsOrchestrator.getAgentAssignments();
    assert.equal(agents.length, 21);
    const proj = projectOperationsOrchestrator.registerProject({
      projectId: 'hlk_1',
      name: 'Hulk Test',
      rootPath: '/workspace/hlk',
      origin: 'authorized_local_repo',
      filesMap: sampleFiles(),
    }).project!;
    projectOperationsOrchestrator.setEmergencyStop(true);
    assert.equal(projectOperationsOrchestrator.createBackup(proj.projectId, 'blocked').ok, false);
    assert.equal(
      projectOperationsPermissionManager.authorize({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        operation: 'project.inspect',
        projectId: proj.projectId,
      }).ok,
      false
    );
    projectOperationsOrchestrator.setEmergencyStop(false);
  });

  console.log(`\nPhase 44 Results: ${passed} passed, ${failed} failed (total ${passed + failed}).`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
