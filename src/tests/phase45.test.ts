/**
 * Aetheris Phase 45 — Comprehensive Verification Suite (29 Test Cases).
 */

import assert from 'node:assert/strict';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { approvalDelegation } from '../core/identity/approvalDelegation';
import { securityPolicyEngine } from '../core/security/securityPolicyEngine';
import { workspaceProfileManager } from '../core/digitalworkspace/workspaceProfileManager';
import { digitalAssetRegistry } from '../core/digitalworkspace/digitalAssetRegistry';
import { universalFileOrganizer } from '../core/digitalworkspace/universalFileOrganizer';
import { documentOperationsEngine } from '../core/digitalworkspace/documentOperationsEngine';
import { documentTemplateManager } from '../core/digitalworkspace/documentTemplateManager';
import { documentVersionManager } from '../core/digitalworkspace/documentVersionManager';
import { taskManagementEngine } from '../core/digitalworkspace/taskManagementEngine';
import { personalWorkflowManager } from '../core/digitalworkspace/personalWorkflowManager';
import { scheduleManagementEngine } from '../core/digitalworkspace/scheduleManagementEngine';
import { reminderManagementEngine } from '../core/digitalworkspace/reminderManagementEngine';
import { digitalResearchWorkspace } from '../core/digitalworkspace/digitalResearchWorkspace';
import { workspaceSearchEngine } from '../core/digitalworkspace/workspaceSearchEngine';
import { applicationIntegrationManager } from '../core/digitalworkspace/applicationIntegrationManager';
import { workspaceAutomationPlanner } from '../core/digitalworkspace/workspaceAutomationPlanner';
import { workspaceExecutionManager } from '../core/digitalworkspace/workspaceExecutionManager';
import { workspacePermissionManager } from '../core/digitalworkspace/workspacePermissionManager';
import { workspaceAuditManager } from '../core/digitalworkspace/workspaceAuditManager';
import { digitalWorkspaceOrchestrator } from '../core/digitalworkspace/digitalWorkspaceOrchestrator';

function resetAll() {
  securityPolicyEngine.setEmergencyStopped(false);
  digitalWorkspaceOrchestrator.setEmergencyStop(false);
  workspaceProfileManager.clear();
  digitalAssetRegistry.clear();
  universalFileOrganizer.clear();
  documentOperationsEngine.clear();
  documentVersionManager.clear();
  taskManagementEngine.clear();
  personalWorkflowManager.clear();
  scheduleManagementEngine.clear();
  reminderManagementEngine.clear();
  digitalResearchWorkspace.clear();
  workspaceExecutionManager.clear();
  workspaceAuditManager.clear();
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

function makeWs(id = 'ws1', owner = LOCAL_OWNER_PRINCIPAL_ID, roots = ['/workspace']) {
  return workspaceProfileManager.createWorkspace({
    workspaceId: id,
    name: `Workspace ${id}`,
    description: 'Test workspace',
    ownerPrincipalId: owner,
    authorizedRoots: roots,
    timezone: 'America/Los_Angeles',
  }).workspace!;
}

async function main() {
  console.log('=== Aetheris Phase 45 Verification Suite ===');

  await runTest('1. Workspace creation sets ID, roots, timestamps, and privacy', () => {
    const ws = makeWs('alpha');
    assert.equal(ws.workspaceId, 'alpha');
    assert.equal(ws.privateIsolated, true);
    assert.ok(ws.createdAt > 0);
  });

  await runTest('2. Workspace isolation blocks cross-principal access', () => {
    makeWs('priv', LOCAL_OWNER_PRINCIPAL_ID);
    const denied = workspaceProfileManager.assertWorkspaceAccess('priv', 'agent:ultron');
    assert.equal(denied.ok, false);
  });

  await runTest('3. Workspace switching works for authorized owner and denies others', () => {
    makeWs('w1');
    makeWs('w2');
    assert.equal(workspaceProfileManager.switchWorkspace('w2', LOCAL_OWNER_PRINCIPAL_ID).ok, true);
    assert.equal(workspaceProfileManager.getActiveWorkspace()?.workspaceId, 'w2');
    assert.equal(workspaceProfileManager.switchWorkspace('w1', 'agent:ultron').ok, false);
  });

  await runTest('4. Asset registration validates authorized root and symlink escape', () => {
    makeWs('w1');
    const ok = digitalAssetRegistry.registerAsset({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      name: 'Report.md',
      path: '/workspace/docs/Report.md',
      contentPreview: 'hello report',
    });
    assert.equal(ok.ok, true);

    const symlink = digitalAssetRegistry.registerAsset({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      name: 'Link.md',
      path: '/workspace/docs/Link.md',
      simulatedSymlinkTarget: '/etc/passwd',
    });
    assert.equal(symlink.ok, false);
  });

  await runTest('5. File classification assigns deterministic asset types and categories', () => {
    assert.equal(digitalAssetRegistry.classifyExtension('notes.md').category, 'Documents');
    assert.equal(digitalAssetRegistry.classifyExtension('photo.png').assetType, 'image');
    assert.equal(digitalAssetRegistry.classifyExtension('budget.csv').assetType, 'spreadsheet');
  });

  await runTest('6. Duplicate detection identifies identical content checksums', () => {
    makeWs('w1');
    digitalAssetRegistry.registerAsset({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, name: 'A.txt', path: '/workspace/A.txt', contentPreview: 'same-bytes' });
    digitalAssetRegistry.registerAsset({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, name: 'B.txt', path: '/workspace/B.txt', contentPreview: 'same-bytes' });
    const dups = universalFileOrganizer.detectDuplicates(digitalAssetRegistry.listByWorkspace('w1', LOCAL_OWNER_PRINCIPAL_ID));
    assert.equal(dups.size, 1);
  });

  await runTest('7. Unauthorized directory and traversal are rejected', () => {
    makeWs('w1');
    const bad = digitalAssetRegistry.registerAsset({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      name: 'evil.txt',
      path: '/workspace/../../etc/hosts',
    });
    assert.equal(bad.ok, false);
  });

  await runTest('8. Safe file organization preview blocks executables and normalizes names', () => {
    makeWs('w1');
    digitalAssetRegistry.registerAsset({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, name: 'My Draft (1).MD', path: '/workspace/My Draft (1).MD', contentPreview: 'md' });
    digitalAssetRegistry.registerAsset({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, name: 'script.sh', path: '/workspace/script.sh', contentPreview: 'echo hi' });
    const plan = universalFileOrganizer.buildOrganizationPlan({
      workspaceId: 'w1',
      assets: digitalAssetRegistry.listByWorkspace('w1', LOCAL_OWNER_PRINCIPAL_ID),
      authorizedRoots: ['/workspace'],
    });
    assert.equal(plan.blockedCount, 1);
    assert.equal(plan.proposals[0].normalizedFilename, 'my_draft_1.md');
  });

  await runTest('9. File organization requires explicit approval and records undo entry', () => {
    makeWs('w1');
    digitalAssetRegistry.registerAsset({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, name: 'Note.md', path: '/workspace/Note.md', contentPreview: 'hi' });
    const plan = universalFileOrganizer.buildOrganizationPlan({
      workspaceId: 'w1',
      assets: digitalAssetRegistry.listByWorkspace('w1', LOCAL_OWNER_PRINCIPAL_ID),
      authorizedRoots: ['/workspace'],
    });
    assert.equal(universalFileOrganizer.applyApprovedPlan({ plan, approvalVerified: false }).ok, false);
    const applied = universalFileOrganizer.applyApprovedPlan({ plan, approvalVerified: true });
    assert.equal(applied.ok, true);
    assert.ok(universalFileOrganizer.getLastUndo('w1'));
  });

  await runTest('10. Document creation works with templates and honest PDF/DOCX notes', () => {
    makeWs('w1');
    const tpl = documentTemplateManager.render('tpl_meeting_notes', { title: 'Sync', date: '2026-12-30' });
    assert.equal(tpl.ok, true);
    const doc = documentOperationsEngine.createDocument({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Sync',
      format: 'md',
      content: tpl.content!,
    });
    assert.equal(doc.ok, true);

    const pdfVal = documentOperationsEngine.validateContent('pdf_meta', 'extracted text');
    assert.equal(pdfVal.valid, true);
    assert.match(pdfVal.capabilityNote ?? '', /not claimed as supported/i);
  });

  await runTest('11. Document validation catches invalid JSON and malformed CSV rows', () => {
    assert.equal(documentOperationsEngine.validateContent('json', '{bad json').valid, false);
    assert.equal(documentOperationsEngine.validateContent('csv', 'a,b\n1').valid, false);
    const okCsv = documentOperationsEngine.validateContent('csv', 'a,b\n1,2');
    assert.equal(okCsv.valid, true);
    assert.equal(okCsv.tablePreview?.rows.length, 1);
  });

  await runTest('12. Document version history increments cleanly', () => {
    makeWs('w1');
    const doc = documentOperationsEngine.createDocument({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Spec',
      format: 'txt',
      content: 'line 1',
    }).document!;
    documentOperationsEngine.updateDocument({
      documentId: doc.documentId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      newContent: 'line 1\nline 2',
      note: 'Added line 2',
    });
    assert.equal(documentVersionManager.getHistory(doc.documentId).length, 2);
  });

  await runTest('13. Document diff detects added and removed lines deterministically', () => {
    makeWs('w1');
    const doc = documentOperationsEngine.createDocument({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Diff',
      format: 'txt',
      content: 'alpha\nbeta',
    }).document!;
    documentOperationsEngine.updateDocument({
      documentId: doc.documentId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      newContent: 'alpha\ngamma',
      note: 'Replaced beta with gamma',
    });
    const diff = documentVersionManager.diffVersions(doc.documentId, 1, 2)!;
    assert.deepEqual(diff.addedLines, ['gamma']);
    assert.deepEqual(diff.removedLines, ['beta']);
  });

  await runTest('14. Task creation stores priority, milestone, and metadata', () => {
    makeWs('w1');
    const res = taskManagementEngine.createTask({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Finalize brief',
      priority: 'high',
      milestone: 'M1',
    });
    assert.equal(res.ok, true);
    assert.equal(res.task?.priority, 'high');
  });

  await runTest('15. Task dependencies block premature completion', () => {
    makeWs('w1');
    const t1 = taskManagementEngine.createTask({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'Step 1' }).task!;
    const t2 = taskManagementEngine.createTask({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'Step 2', dependsOn: [t1.taskId] }).task!;
    assert.equal(taskManagementEngine.completeTask({ taskId: t2.taskId, callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, completionEvidence: 'early' }).ok, false);
    assert.equal(taskManagementEngine.completeTask({ taskId: t1.taskId, callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, completionEvidence: 'done' }).ok, true);
    assert.equal(taskManagementEngine.completeTask({ taskId: t2.taskId, callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, completionEvidence: 'now ok' }).ok, true);
  });

  await runTest('16. Recurring task validation rejects unsupported recurrence values', () => {
    makeWs('w1');
    const bad = taskManagementEngine.createTask({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Bad rec',
      recurrence: 'hourly' as any,
    });
    assert.equal(bad.ok, false);
  });

  await runTest('17. Timezone handling validates IANA zones and flags overlapping events', () => {
    makeWs('w1');
    const badTz = scheduleManagementEngine.createEvent({
      workspaceId: 'w1',
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Bad TZ',
      startAt: 1000,
      endAt: 2000,
      timezone: 'Mars/Phobos',
    });
    assert.equal(badTz.ok, false);

    const e1 = scheduleManagementEngine.createEvent({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'E1', startAt: 1000, endAt: 3000, timezone: 'America/Los_Angeles' });
    const e2 = scheduleManagementEngine.createEvent({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'E2', startAt: 2000, endAt: 4000, timezone: 'America/Los_Angeles' });
    assert.equal(e1.ok, true);
    assert.equal(e2.conflicts?.length, 1);
  });

  await runTest('18. Reminder lifecycle tracks delivered, acknowledged, and missed_app_closed honestly', () => {
    makeWs('w1');
    const r1 = reminderManagementEngine.createReminder({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'Open app', triggerAt: 100 }).reminder!;
    const del = reminderManagementEngine.deliverDueReminders('w1', LOCAL_OWNER_PRINCIPAL_ID, true, 200);
    assert.equal(del[0].status, 'delivered');
    assert.equal(reminderManagementEngine.acknowledge(r1.reminderId, LOCAL_OWNER_PRINCIPAL_ID).reminder?.status, 'acknowledged');

    reminderManagementEngine.createReminder({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'Closed app', triggerAt: 100 });
    const missed = reminderManagementEngine.deliverDueReminders('w1', LOCAL_OWNER_PRINCIPAL_ID, false, 200);
    assert.equal(missed[0].status, 'missed_app_closed');
  });

  await runTest('19. Research collection tracks sources and stale warnings', () => {
    makeWs('w1');
    const col = digitalResearchWorkspace.createCollection({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, topic: 'Local Systems', description: 'Notes' }).collection!;
    const stale = digitalResearchWorkspace.addSource({
      collectionId: col.collectionId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Old Doc',
      location: '/workspace/old.md',
      content: 'archive',
      collectedAt: Date.now() - 40 * 24 * 60 * 60 * 1000,
    });
    assert.equal(stale.staleWarning, true);
  });

  await runTest('20. Citation preservation rejects uncited notes and requires approval for knowledge sync', () => {
    makeWs('w1');
    const col = digitalResearchWorkspace.createCollection({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, topic: 'Verify', description: 'Cit' }).collection!;
    const badNote = digitalResearchWorkspace.addEvidenceNote({ collectionId: col.collectionId, callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, text: 'claim', citationSourceId: 'missing' });
    assert.equal(badNote.ok, false);
    const src = digitalResearchWorkspace.addSource({ collectionId: col.collectionId, callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'Ref', location: '/workspace/ref.md', content: 'fact' });
    const goodNote = digitalResearchWorkspace.addEvidenceNote({ collectionId: col.collectionId, callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, text: 'cited claim', citationSourceId: src.sourceId!, verified: true });
    assert.equal(goodNote.ok, true);
    assert.equal(digitalResearchWorkspace.syncToKnowledgeIndex(col.collectionId, LOCAL_OWNER_PRINCIPAL_ID, false).ok, false);
    assert.equal(digitalResearchWorkspace.syncToKnowledgeIndex(col.collectionId, LOCAL_OWNER_PRINCIPAL_ID, true).ok, true);
  });

  await runTest('21. Universal search ranks relevant workspace documents via TF-IDF', () => {
    makeWs('w1');
    documentOperationsEngine.createDocument({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'Solar Budget', format: 'md', content: 'solar panels cost budget estimate' });
    documentOperationsEngine.createDocument({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'Grocery List', format: 'txt', content: 'apples bananas milk' });
    const res = workspaceSearchEngine.search({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, query: 'solar budget' });
    assert.equal(res.length, 1);
    assert.equal(res[0].title, 'Solar Budget');
  });

  await runTest('22. Search strictly enforces workspace permission isolation', () => {
    makeWs('w1', LOCAL_OWNER_PRINCIPAL_ID);
    documentOperationsEngine.createDocument({ workspaceId: 'w1', callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, title: 'Private Secret', format: 'txt', content: 'confidential' });
    const leaked = workspaceSearchEngine.search({ workspaceId: 'w1', callerPrincipalId: 'agent:ultron', query: 'confidential' });
    assert.equal(leaked.length, 0);
  });

  await runTest('23. Application integration validation marks Instagram/LinkedIn unsupported honestly', () => {
    assert.equal(applicationIntegrationManager.validateIntegrationCall('local:authorized_files').ok, true);
    assert.equal(applicationIntegrationManager.validateIntegrationCall('comm:instagram_dm').ok, false);
    assert.equal(applicationIntegrationManager.validateIntegrationCall('comm:linkedin_messaging').ok, false);
    assert.equal(applicationIntegrationManager.validateIntegrationCall('unknown:evil').ok, false);
  });

  await runTest('24. Personal & workspace automation workflow composition rejects invalid deps', () => {
    makeWs('w1');
    const pwf = personalWorkflowManager.registerWorkflow({
      workspaceId: 'w1',
      name: 'Report Flow',
      trigger: 'manual',
      inputs: ['topic'],
      dependencies: [],
      operations: ['collect', 'summarize'],
      requiredPermissions: ['workspace.read'],
      expectedOutputs: ['report.md'],
      completionCriteria: 'Checksum verified',
      failureHandling: 'Halt and log error',
      linkedSkillIds: ['normalize_spec'],
    });
    assert.ok(pwf.workflowId);
    assert.equal(workspaceAutomationPlanner.buildPlan({ workspaceId: 'w1', name: 'Bad', steps: [{ stepId: 'a', label: 'A', operation: 'op', dependsOn: ['missing'], params: {} }] }).ok, false);
  });

  await runTest('25. Single-use planHash-bound approval prevents replay and expiration', async () => {
    makeWs('w1');
    const plan = workspaceAutomationPlanner.buildPlan({
      workspaceId: 'w1',
      name: 'Valid Plan',
      steps: [{ stepId: 's1', label: 'S1', operation: 'doc.verify', dependsOn: [], params: {} }],
    }).plan!;
    const app = workspacePermissionManager.issuePlanApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'workspace.workflow.execute',
      workspaceId: 'w1',
      planHash: plan.planHash,
    });
    assert.equal(workspaceExecutionManager.executePlan({ callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, plan, approvalId: app.approvalId }).status, 'COMPLETED');
    assert.equal(workspaceExecutionManager.executePlan({ callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, plan, approvalId: app.approvalId }).status, 'FAILED');

    const expApp = workspacePermissionManager.issuePlanApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'workspace.workflow.execute',
      workspaceId: 'w1',
      planHash: plan.planHash,
      ttlMs: 100,
    });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(workspaceExecutionManager.executePlan({ callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, plan, approvalId: expApp.approvalId }).status, 'FAILED');
  });

  await runTest('26. Output verification captures step checksums and fails on invalid step result', () => {
    makeWs('w1');
    const plan = workspaceAutomationPlanner.buildPlan({
      workspaceId: 'w1',
      name: 'Verify Output',
      steps: [{ stepId: 's1', label: 'S1', operation: 'op', dependsOn: [], params: {} }],
    }).plan!;
    const app = workspacePermissionManager.issuePlanApproval({ principalId: LOCAL_OWNER_PRINCIPAL_ID, operation: 'workspace.workflow.execute', workspaceId: 'w1', planHash: plan.planHash });
    const failRes = workspaceExecutionManager.executePlan({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      plan,
      approvalId: app.approvalId,
      stepHandler: () => ({ ok: false, detail: 'verification mismatch' }),
    });
    assert.equal(failRes.status, 'FAILED');
    assert.ok(failRes.stepResults[0].outputChecksum.startsWith('det_'));
  });

  await runTest('27. Recovery checkpoints record completed steps before a downstream failure', () => {
    makeWs('w1');
    const plan = workspaceAutomationPlanner.buildPlan({
      workspaceId: 'w1',
      name: 'Checkpoint',
      steps: [
        { stepId: 's1', label: 'S1', operation: 'op1', dependsOn: [], params: {} },
        { stepId: 's2', label: 'S2', operation: 'op2', dependsOn: ['s1'], params: {} },
      ],
    }).plan!;
    const app = workspacePermissionManager.issuePlanApproval({ principalId: LOCAL_OWNER_PRINCIPAL_ID, operation: 'workspace.workflow.execute', workspaceId: 'w1', planHash: plan.planHash });
    const res = workspaceExecutionManager.executePlan({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      plan,
      approvalId: app.approvalId,
      stepHandler: (id) => (id === 's1' ? { ok: true, detail: 'ok' } : { ok: false, detail: 'crash' }),
    });
    assert.deepEqual(res.checkpointStepIds, ['s1']);
  });

  await runTest('28. Audit history redacts secrets and preserves checksums', () => {
    const entry = workspaceAuditManager.record({
      workspaceId: 'w1',
      agentId: 'jarvis',
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'test.log',
      outcome: 'allowed',
      summary: 'Key sk-1234567890abcdef detected',
    });
    assert.ok(!entry.summary.includes('sk-1234567890abcdef'));
    assert.ok(entry.summary.includes('[REDACTED_SECRET]'));
    assert.ok(entry.checksum.startsWith('det_'));
  });

  await runTest('29. HULK emergency stop halts execution and all 21 canonical agents are preserved', () => {
    makeWs('w1');
    assert.equal(digitalWorkspaceOrchestrator.getAgentAssignments().length, 21);
    const plan = workspaceAutomationPlanner.buildPlan({
      workspaceId: 'w1',
      name: 'Halted',
      steps: [{ stepId: 's1', label: 'S1', operation: 'op', dependsOn: [], params: {} }],
    }).plan!;
    const app = workspacePermissionManager.issuePlanApproval({ principalId: LOCAL_OWNER_PRINCIPAL_ID, operation: 'workspace.workflow.execute', workspaceId: 'w1', planHash: plan.planHash });
    digitalWorkspaceOrchestrator.setEmergencyStop(true);
    const res = workspaceExecutionManager.executePlan({ callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID, plan, approvalId: app.approvalId });
    assert.equal(res.status, 'HALTED');
    digitalWorkspaceOrchestrator.setEmergencyStop(false);
  });

  console.log(`\nPhase 45 Results: ${passed} passed, ${failed} failed (total ${passed + failed}).`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
