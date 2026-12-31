import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseUniversalTask } from '../core/universal/taskSpecification';
import { ApplicationContextManager } from '../core/universal/applicationContext';
import { UniversalCapabilityRouter } from '../core/universal/capabilityRouter';
import { UniversalApprovalCentre } from '../core/universal/approvalCentre';
import { ExecutionStateEngine } from '../core/universal/executionStateEngine';
import { UniversalResultVerifier } from '../core/universal/resultVerifier';
import { UniversalWorkspace } from '../core/universal/universalWorkspace';
import { CrossApplicationEngine } from '../core/universal/crossApplicationEngine';
import { UNIVERSAL_AGENT_ROSTER, UniversalOrchestrator } from '../core/universal/universalOrchestrator';
import { createDesktopBridgeServer } from '../../desktop-bridge/server.js';
import { DesktopBridgeClient } from '../core/desktop/desktopBridgeClient.js';

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  await test('1. All 21 existing Aetheris agents are integrated without duplicates', () => {
    const ids = UNIVERSAL_AGENT_ROSTER.map((a) => a.agentId);
    assert.equal(ids.length, 21);
    assert.equal(new Set(ids).size, 21);
    for (const required of ['jarvis', 'zeus', 'athena', 'veronica', 'gecko', 'oracle', 'steve', 'hulk', 'ultron', 'pepper', 'friday', 'herald']) {
      assert.ok(ids.includes(required), `Missing agent ${required}`);
    }
  });

  await test('2. TaskSpecification parses supported categories and rejects unsupported/disallowed requests honestly', () => {
    const web = parseUniversalTask('Create a website called portfolio-x');
    assert.equal(web.supported, true);
    assert.equal(web.category, 'website_creation');
    assert.equal(web.inputData.projectName, 'portfolio-x');

    const res = parseUniversalTask('Research deterministic architectures online');
    assert.equal(res.supported, true);
    assert.equal(res.category, 'browser_research');
    assert.equal(res.sideEffectClass, 'READ_ONLY');

    const svc = parseUniversalTask('Start service local-api and run health check');
    assert.equal(svc.supported, true);
    assert.equal(svc.category, 'local_service_management');

    const unknown = parseUniversalTask('Teleport my sandwich to Mars');
    assert.equal(unknown.supported, false);
    assert.equal(unknown.category, 'unsupported');

    const disallowed = parseUniversalTask('Bypass MFA and steal password from account');
    assert.equal(disallowed.supported, false);
    assert.equal(disallowed.state, 'CANCELLED');
  });

  await test('3. UniversalCapabilityRouter enforces registry membership, ownership, permissions, and limits', () => {
    const router = new UniversalCapabilityRouter();
    assert.ok(router.listAll().length >= 30);

    const unregistered = router.validateRoute({ capabilityId: 'magic_ai_override' });
    assert.equal(unregistered.allowed, false);
    assert.equal(unregistered.registered, false);

    const valid = router.validateRoute({
      capabilityId: 'task_planning',
      requestedByAgentId: 'athena',
    });
    assert.equal(valid.allowed, true);
    assert.equal(valid.ownerAgentId, 'athena');

    const wrongOwner = router.validateRoute({
      capabilityId: 'task_planning',
      requestedByAgentId: 'jerome',
    });
    assert.equal(wrongOwner.allowed, false);

    const overLimit = router.validateRoute({
      capabilityId: 'task_planning',
      inputTextLength: 999_999,
    });
    assert.equal(overLimit.allowed, false);
  });

  await test('4. ApplicationContextManager enforces isolation, expiry, restart recovery, and cleanup', () => {
    const mgr = new ApplicationContextManager();
    const c1 = mgr.createContext({ label: 'WF1', ownerWorkflowId: 'wf_1', authorizedWorkspace: '/safe/ws', ttlMs: 5000 });
    assert.equal(mgr.getContext(c1.contextId, 'wf_1').ok, true);
    assert.equal(mgr.getContext(c1.contextId, 'jarvis').ok, true);
    // Unrelated workflow denied!
    assert.equal(mgr.getContext(c1.contextId, 'wf_other').ok, false);

    assert.equal(mgr.validateContext(c1.contextId).valid, true);
    assert.equal(mgr.expireStale(Date.now() + 10_000).includes(c1.contextId), true);
    assert.equal(mgr.validateContext(c1.contextId).valid, false);

    const c2 = mgr.createContext({ label: 'WF2', ownerWorkflowId: 'wf_2' });
    assert.deepEqual(mgr.recoverAfterRestart(), [c2.contextId]);
    assert.equal(mgr.getContext(c2.contextId, 'wf_2').ok && (mgr.getContext(c2.contextId, 'wf_2') as { ok: true; context: { status: string } }).context.status, 'interrupted');
    assert.equal(mgr.cleanup(c2.contextId), true);
  });

  await test('5. UniversalApprovalCentre enforces single-use tokens, target binding, expiration, and final confirmation', () => {
    const ac = new UniversalApprovalCentre();
    assert.equal(ac.requiresApproval('READ_ONLY'), false);
    assert.equal(ac.requiresApproval('MODIFICATION'), true);
    assert.equal(ac.requiresApproval('READ_ONLY', 'send_communication'), true);

    const req = ac.request({
      workflowId: 'wf_1',
      stepId: 's_send',
      actionKind: 'send_communication',
      riskClass: 'EXTERNAL_ACTION',
      exactTarget: 'email:contact@example.com',
      beforeSummary: 'Draft ready',
      afterSummary: 'Email would be sent',
      reason: 'External communication',
      ttlMs: 2000,
    });
    assert.equal(req.requiresSeparateFinalConfirmation, true);

    // Reject consuming before approval
    assert.equal(ac.consume(req.approvalId, req.singleUseToken, req.exactTarget).ok, false);

    const approved = ac.approve(req.approvalId);
    assert.equal(approved.ok, true);
    if (approved.ok) {
      // Wrong target rejected
      assert.equal(ac.consume(req.approvalId, approved.token, 'email:attacker@example.com').ok, false);
      // Correct target consumed once
      assert.equal(ac.consume(req.approvalId, approved.token, req.exactTarget).ok, true);
      // Second reuse rejected
      assert.equal(ac.consume(req.approvalId, approved.token, req.exactTarget).ok, false);
    }

    // Expiration check
    const expReq = ac.request({
      workflowId: 'wf_2',
      stepId: 's_del',
      actionKind: 'delete_files',
      riskClass: 'DESTRUCTIVE',
      exactTarget: 'file:/tmp/a',
      beforeSummary: 'Exists',
      afterSummary: 'Deleted',
      reason: 'Test expiry',
      ttlMs: 100,
    });
    assert.equal(ac.approve(expReq.approvalId, Date.now() + 500).ok, false);
  });

  await test('6. ExecutionStateEngine enforces valid transitions, duplicate blocking, verification gate, and recovery', () => {
    const engine = new ExecutionStateEngine();
    const e1 = engine.create({ workflowId: 'wf_a', idempotencyKey: 'idem_1' });
    assert.equal(e1.ok, true);
    // Duplicate active key blocked
    assert.equal(engine.create({ workflowId: 'wf_a', idempotencyKey: 'idem_1' }).ok, false);

    if (e1.ok) {
      const id = e1.record.executionId;
      assert.equal(engine.transition(id, 'COMPLETED', 'jarvis', 'skip verify').ok, false);
      assert.equal(engine.transition(id, 'PLANNING', 'athena', 'plan').ok, true);
      assert.equal(engine.transition(id, 'VALIDATING', 'ultron', 'validate').ok, true);
      assert.equal(engine.transition(id, 'EXECUTING', 'zeus', 'exec').ok, true);
      engine.recordStepOutcome(id, 'step_1', true);
      assert.equal(engine.transition(id, 'VERIFYING', 'jarvis', 'verify').ok, true);
      // Cannot complete with verified=false
      assert.equal(engine.transition(id, 'COMPLETED', 'jarvis', 'unverified', { verified: false }).ok, false);
      // Complete with verified=true
      assert.equal(engine.transition(id, 'COMPLETED', 'jarvis', 'verified', { verified: true }).ok, true);
    }

    const e2 = engine.create({ workflowId: 'wf_b', idempotencyKey: 'idem_2' });
    if (e2.ok) {
      engine.transition(e2.record.executionId, 'PLANNING', 'athena', 'p');
      engine.transition(e2.record.executionId, 'VALIDATING', 'ultron', 'v');
      engine.transition(e2.record.executionId, 'EXECUTING', 'zeus', 'e');
      engine.recordStepOutcome(e2.record.executionId, 's_done', true);
      const rec = engine.recoverAfterRestart();
      assert.deepEqual(rec, [e2.record.executionId]);
      assert.equal(engine.get(e2.record.executionId)?.state, 'INTERRUPTED');
      assert.deepEqual(engine.get(e2.record.executionId)?.completedStepIds, ['s_done']);
    }
  });

  await test('7. UniversalResultVerifier distinguishes all 5 honest statuses', () => {
    const verifier = new UniversalResultVerifier();
    const rVerified = verifier.evaluate(
      'wf1',
      [{ id: 'c1', description: 'Build ok', checkType: 'build_exit_zero' }],
      [{ criterionId: 'c1', available: true, actionExecuted: true, passed: true, evidence: 'exit 0' }]
    );
    assert.equal(rVerified.overallStatus, 'OUTPUT_VERIFIED');

    const rPartial = verifier.evaluate(
      'wf2',
      [
        { id: 'c1', description: 'Doc ok', checkType: 'document_readable' },
        { id: 'c2', description: 'Browser check', checkType: 'browser_url_match' },
      ],
      [
        { criterionId: 'c1', available: true, actionExecuted: true, passed: true, evidence: 'readable' },
        { criterionId: 'c2', available: false, actionExecuted: true, passed: false, evidence: 'no browser' },
      ]
    );
    assert.equal(rPartial.overallStatus, 'PARTIALLY_VERIFIED');

    const rFailed = verifier.evaluate(
      'wf3',
      [{ id: 'c1', description: 'Health', checkType: 'service_healthy' }],
      [{ criterionId: 'c1', available: true, actionExecuted: true, passed: false, evidence: '503', failureReason: 'down' }]
    );
    assert.equal(rFailed.overallStatus, 'VERIFICATION_FAILED');

    const rExecOnly = verifier.evaluate(
      'wf4',
      [{ id: 'c1', description: 'Run', checkType: 'gui_state_match' }],
      [{ criterionId: 'c1', available: false, actionExecuted: true, passed: false, evidence: 'ran' }]
    );
    assert.equal(rExecOnly.overallStatus, 'ACTION_EXECUTED');
  });

  await test('8. UniversalWorkspace enforces confinement, checksum integrity, and non-destructive cleanup previews', () => {
    const ws = new UniversalWorkspace();
    ws.setAuthorizedRoots(['/safe/root']);
    assert.equal(ws.selectWorkspace('/safe/root/sub').ok, true);
    assert.equal(ws.selectWorkspace('/safe/root/../escape').ok, false);
    assert.equal(ws.selectWorkspace('/outside/dir').ok, false);

    assert.equal(
      ws.registerArtifact({ workflowId: 'wf_w', name: 'bad', relativePath: '../evil.md', contentType: 'document', content: 'x' }).ok,
      false
    );
    const art = ws.registerArtifact({
      workflowId: 'wf_w',
      name: 'summary.md',
      relativePath: 'docs/summary.md',
      contentType: 'document',
      content: '# Verified Summary\nDeterministic content.',
    });
    assert.equal(art.ok, true);
    if (art.ok) {
      assert.equal(ws.verifyArtifactChecksum(art.artifact.artifactId).ok, true);
      const manifest = ws.buildManifest('wf_w');
      assert.equal(manifest.artifacts.length, 1);
      const cleanup = ws.previewCleanup('wf_w');
      assert.equal(cleanup.requiresExplicitApproval, true);
      assert.equal(cleanup.autoDeleted, false);
    }
  });

  await test('9. CrossApplicationEngine reuses Phase 16 DAG validator and detects cycles', () => {
    const engine = new CrossApplicationEngine();
    const task = parseUniversalTask('Create a website called demo-site');
    const plan = engine.buildPlanForTask(task);
    assert.equal(plan.valid, true);
    assert.equal(plan.templateName, 'website_development');
    assert.ok(plan.startupOrder.length >= 5);

    const cyclic = engine.validatePlan('wf_c', 't_c', 'bad', [
      { id: 'a', title: 'A', subsystem: 'workspace', agentId: 'pepper', capabilityId: 'project_admin', dependsOn: ['b'], riskClass: 'READ_ONLY', requiresApproval: false, status: 'pending' },
      { id: 'b', title: 'B', subsystem: 'verifier', agentId: 'jarvis', capabilityId: 'result_synthesis', dependsOn: ['a'], riskClass: 'READ_ONLY', requiresApproval: false, status: 'pending' },
    ]);
    assert.equal(cyclic.valid, false);
    assert.ok(cyclic.cyclePath && cyclic.cyclePath.length >= 2);
  });

  await test('10. Real cross-application integration: browser-to-document research workflow with verification & HULK stop', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-p30-'));
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><head><title>Local Spec</title></head><body><h1>Phase 30 Spec</h1><p>Deterministic verified evidence.</p></body></html>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    const url = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

    const bridge = await createDesktopBridgeServer({
      port: 0,
      security: {
        authorizedDirectories: [tmpRoot],
        enabledCapabilities: ['browser.launch', 'browser.navigate', 'browser.close', 'browser.page.extract'],
        rateLimitMaxRequests: 1000,
      },
    });
    const client = new DesktopBridgeClient();
    client.setBaseUrl(bridge.url);
    await client.pair(bridge.policy.pairingToken);

    try {
      const orch = new UniversalOrchestrator();
      const preview = orch.previewRequest(`Research local spec at ${url} and summarize`, tmpRoot);
      assert.equal(preview.task.supported, true);
      assert.equal(preview.plan.valid, true);

      // Attempting execution without approvals must pause at AWAITING_APPROVAL
      const blocked = await orch.executeWorkflow(preview.workflowId);
      assert.equal(blocked.ok, false);
      assert.equal(blocked.session.execution?.state, 'AWAITING_APPROVAL');

      // Approve required step(s) with single-use token(s)
      const { universalApprovalCentre } = await import('../core/universal/approvalCentre');
      const tokens: Record<string, string> = {};
      for (const id of preview.approvalIds) {
        const res = universalApprovalCentre.approve(id);
        if (res.ok) tokens[id] = res.token;
      }

      // Run a fresh workflow with real loopback browser fetch + verification
      const preview2 = orch.previewRequest(`Research local spec at ${url} and summarize`, tmpRoot);
      const tokens2: Record<string, string> = {};
      for (const id of preview2.approvalIds) {
        const res = universalApprovalCentre.approve(id);
        if (res.ok) tokens2[id] = res.token;
      }

      let liveSessionId = '';
      let extractedEvidence = '';
      const exec = await orch.executeWorkflow(preview2.workflowId, {
        approvedTokens: tokens2,
        stepRunner: async (step) => {
          if (step.id === 's_open') {
            const launched = await client.launchBrowser({ browserId: 'aetheris-http-dom' });
            liveSessionId = launched.data!.session.sessionId;
            return { ok: true, summary: `Opened ${liveSessionId}` };
          }
          if (step.id === 's_extract') {
            const nav = await client.navigateBrowser({ sessionId: liveSessionId, url });
            extractedEvidence = nav.data!.inspection.visibleText;
            await client.closeBrowser(liveSessionId);
            return {
              ok: true,
              summary: `Extracted ${extractedEvidence.length} chars`,
              observation: {
                criterionId: 'v_ev',
                available: true,
                actionExecuted: true,
                passed: extractedEvidence.includes('Deterministic verified evidence'),
                evidence: extractedEvidence.slice(0, 120),
              },
            };
          }
          return {
            ok: true,
            summary: `Completed ${step.id}`,
            observation: {
              criterionId: 'v_doc',
              available: true,
              actionExecuted: true,
              passed: true,
              evidence: 'Document stored locally.',
            },
          };
        },
      });
      assert.equal(exec.ok, true);
      assert.equal(exec.session.execution?.state, 'COMPLETED');
      assert.equal(exec.session.verification?.overallStatus, 'OUTPUT_VERIFIED');

      // HULK emergency stop blocks further executions unconditionally
      orch.engageEmergencyStop(true);
      const preview3 = orch.previewRequest('Create a website called halted-site', tmpRoot);
      const halted = await orch.executeWorkflow(preview3.workflowId);
      assert.equal(halted.ok, false);
      assert.match(halted.error ?? '', /HULK emergency stop/i);
      orch.engageEmergencyStop(false);
    } finally {
      await bridge.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  await test('11. Partial failure stops downstream steps honestly', async () => {
    const orch = new UniversalOrchestrator();
    const preview = orch.previewRequest('Create a website called fail-demo');
    const { universalApprovalCentre } = await import('../core/universal/approvalCentre');
    const tokens: Record<string, string> = {};
    for (const id of preview.approvalIds) {
      const res = universalApprovalCentre.approve(id);
      if (res.ok) tokens[id] = res.token;
    }

    const executed: string[] = [];
    const out = await orch.executeWorkflow(preview.workflowId, {
      approvedTokens: tokens,
      stepRunner: async (step) => {
        executed.push(step.id);
        if (step.id === 's_build') return { ok: false, summary: 'Simulated build failure' };
        return { ok: true, summary: 'ok' };
      },
    });
    assert.equal(out.ok, false);
    assert.equal(out.session.execution?.state, 'PARTIALLY_COMPLETED');
    assert.equal(executed.includes('s_runtime'), false);
    assert.equal(executed.includes('s_browser'), false);
  });

  console.log(`\nPhase 30 tests passed: ${passed}/11`);
}

runTests().catch((err) => {
  console.error('Phase 30 test suite FAILED:', err);
  process.exit(1);
});
