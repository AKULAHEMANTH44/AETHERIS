/**
 * Aetheris Phase 47 Test Suite — Universal Persistent Local Runtime, Secure Companion Service
 * & Background Execution Engine.
 * Covers all 30 core verification scenarios + real loopback HTTP API transport test,
 * platform NOT_SUPPORTED honesty, SPECTRE read-only restriction, and 21-agent preservation.
 *
 * NOTE: On non-Windows hosts (e.g., Linux container), native Windows OS service tests are
 * explicitly NOT claimed as native Windows verification — only deterministic engine behavior
 * and real local loopback HTTP tests run here.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { persistentRuntimeOrchestrator } from '../core/persistentRuntime/persistentRuntimeOrchestrator';
import { getPlatformCapability } from '../core/persistentRuntime/persistentRuntimeEngine';
import { companionServiceManager } from '../core/persistentRuntime/companionServiceManager';
import { companionInstallationManager } from '../core/persistentRuntime/companionInstallationManager';
import { companionConfigurationManager } from '../core/persistentRuntime/companionConfigurationManager';
import { companionAuthenticationManager } from '../core/persistentRuntime/companionAuthenticationManager';
import { companionSessionManager } from '../core/persistentRuntime/companionSessionManager';
import { backgroundTaskRegistry } from '../core/persistentRuntime/backgroundTaskRegistry';
import { backgroundTaskScheduler } from '../core/persistentRuntime/backgroundTaskScheduler';
import { backgroundExecutionEngine } from '../core/persistentRuntime/backgroundExecutionEngine';
import { backgroundMonitoringAdapter } from '../core/persistentRuntime/backgroundMonitoringAdapter';
import { backgroundNotificationAdapter } from '../core/persistentRuntime/backgroundNotificationAdapter';
import { runtimePermissionManager } from '../core/persistentRuntime/runtimePermissionManager';
import { runtimeResourceManager } from '../core/persistentRuntime/runtimeResourceManager';
import { runtimeCheckpointManager } from '../core/persistentRuntime/runtimeCheckpointManager';
import { runtimeRecoveryEngine } from '../core/persistentRuntime/runtimeRecoveryEngine';
import { runtimeAuditManager } from '../core/persistentRuntime/runtimeAuditManager';
import { runtimeUpdateManager } from '../core/persistentRuntime/runtimeUpdateManager';
import { runtimeShutdownManager } from '../core/persistentRuntime/runtimeShutdownManager';
import { monitoringOrchestrator } from '../core/monitoring/monitoringOrchestrator';
import { monitoringRuntimeManager } from '../core/monitoring/monitoringRuntimeManager';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    identityOrchestrator.ensureInitialized();
    runtimeShutdownManager.clearEmergencyStop();
    persistentRuntimeOrchestrator.resetAll();
    monitoringOrchestrator.resetAll();
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err?.stack || err?.message || err}`);
  }
}

function installAndStartCompanion(startupRequested = false) {
  const prev = companionInstallationManager.buildInstallPreview({
    platform: 'windows',
    installDirectory: '/workspace/aetheris-companion',
    authorizedRoots: ['/workspace'],
    startupRegistrationRequested: startupRequested,
  });
  assert.equal(prev.ok, true, prev.error);
  const instApproval = runtimePermissionManager.issueApproval({
    principalId: LOCAL_OWNER_PRINCIPAL_ID,
    operation: 'companion.install',
    resource: prev.preview!.planHash,
  });
  const startupApproval = startupRequested
    ? runtimePermissionManager.issueApproval({
        principalId: LOCAL_OWNER_PRINCIPAL_ID,
        operation: 'companion.startup.register',
        resource: prev.preview!.installDirectory,
      })
    : undefined;
  const inst = companionInstallationManager.confirmInstall({
    callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    preview: prev.preview!,
    approvalId: instApproval.approvalId,
    startupApprovalId: startupApproval?.approvalId,
  });
  assert.equal(inst.ok, true, inst.error);
  const startApproval = runtimePermissionManager.issueApproval({
    principalId: LOCAL_OWNER_PRINCIPAL_ID,
    operation: 'companion.service.start',
    resource: 'companion:local',
  });
  const started = companionServiceManager.start({
    callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    approvalId: startApproval.approvalId,
  });
  assert.equal(started.ok, true, started.error);
}

function registerTask(overrides: Partial<Parameters<typeof backgroundTaskRegistry.register>[0]> = {}) {
  const taskId = overrides.taskId ?? `bt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const approval = runtimePermissionManager.issueApproval({
    principalId: LOCAL_OWNER_PRINCIPAL_ID,
    operation: 'companion.task.register',
    resource: taskId,
  });
  const res = backgroundTaskRegistry.register({
    taskId,
    name: 'Health Probe Task',
    kind: 'local_health_check',
    ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    workflowRef: 'phase34:health',
    skillVersionRef: '1.0.0',
    authorizedScope: ['/workspace'],
    requiredPermissions: ['companion.tasks'],
    approvalId: approval.approvalId,
    ...overrides,
  });
  assert.equal(res.ok, true, res.error);
  return res.task!;
}

async function run() {
  console.log('Running Aetheris Phase 47 Persistent Runtime & Companion Tests...');

  // 1. Companion lifecycle transitions
  await test('1. Companion lifecycle transitions cleanly NOT_INSTALLED -> INSTALLED_STOPPED -> RUNNING -> PAUSED -> STOPPED', () => {
    assert.equal(companionServiceManager.getState(), 'NOT_INSTALLED');
    installAndStartCompanion(false);
    assert.equal(companionServiceManager.getState(), 'RUNNING');
    assert.equal(companionServiceManager.pause(LOCAL_OWNER_PRINCIPAL_ID).ok, true);
    assert.equal(companionServiceManager.getState(), 'PAUSED');
    assert.equal(companionServiceManager.resume(LOCAL_OWNER_PRINCIPAL_ID).ok, true);
    assert.equal(companionServiceManager.stop(LOCAL_OWNER_PRINCIPAL_ID).ok, true);
    assert.equal(companionServiceManager.getState(), 'STOPPED');
  });

  // 2. Installation preview & unrelated file protection
  await test('2. Installation preview discloses files/dirs and refuses to overwrite unrelated files', () => {
    const prev = companionInstallationManager.buildInstallPreview({
      platform: 'windows',
      installDirectory: '/workspace/comp',
      authorizedRoots: ['/workspace'],
    });
    assert.equal(prev.ok, true);
    assert.equal(prev.preview!.overwritesUnrelatedFiles, false);
    assert.equal(prev.preview!.visibleInOsAppsAndProcesses, true);
    assert.ok(prev.preview!.filesToCreate.length >= 3);

    companionInstallationManager.registerExistingUnrelatedFile('/workspace/comp/companion-service.mjs');
    const blocked = companionInstallationManager.buildInstallPreview({
      platform: 'windows',
      installDirectory: '/workspace/comp',
      authorizedRoots: ['/workspace'],
    });
    assert.equal(blocked.ok, false);
  });

  // 3. Installation approval enforcement
  await test('3. Installation rejects missing approval and unauthorized path traversal', () => {
    const badPath = companionInstallationManager.buildInstallPreview({
      platform: 'windows',
      installDirectory: '/workspace/../../etc/evil',
      authorizedRoots: ['/workspace'],
    });
    assert.equal(badPath.ok, false);
    const prev = companionInstallationManager.buildInstallPreview({
      platform: 'windows',
      installDirectory: '/workspace/comp',
      authorizedRoots: ['/workspace'],
    });
    const noApproval = companionInstallationManager.confirmInstall({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      preview: prev.preview!,
    });
    assert.equal(noApproval.ok, false);
  });

  // 4. Removal preview & preservation
  await test('4. Removal preview lists files and confirmRemoval transitions to REMOVED preserving user data', () => {
    installAndStartCompanion(false);
    const rem = companionInstallationManager.buildRemovalPreview();
    assert.equal(rem.ok, true);
    assert.equal(rem.preview!.preservesUserProjectsAndBackups, true);
    const approval = runtimePermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'companion.remove',
      resource: rem.preview!.planHash,
    });
    const done = companionInstallationManager.confirmRemoval({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      preview: rem.preview!,
      approvalId: approval.approvalId,
    });
    assert.equal(done.ok, true);
    assert.equal(companionServiceManager.getState(), 'REMOVED');
  });

  // 5. Optional startup registration requires SEPARATE approval
  await test('5. Optional startup registration is rejected without separate approval and succeeds with it', () => {
    const prev = companionInstallationManager.buildInstallPreview({
      platform: 'windows',
      installDirectory: '/workspace/comp_startup',
      authorizedRoots: ['/workspace'],
      startupRegistrationRequested: true,
    });
    const instApp = runtimePermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'companion.install',
      resource: prev.preview!.planHash,
    });
    const missingStartup = companionInstallationManager.confirmInstall({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      preview: prev.preview!,
      approvalId: instApp.approvalId,
    });
    assert.equal(missingStartup.ok, false);

    // Retry with both distinct approvals
    const instApp2 = runtimePermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'companion.install',
      resource: prev.preview!.planHash,
    });
    const startApp = runtimePermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'companion.startup.register',
      resource: prev.preview!.installDirectory,
    });
    const ok = companionInstallationManager.confirmInstall({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      preview: prev.preview!,
      approvalId: instApp2.approvalId,
      startupApprovalId: startApp.approvalId,
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.manifest!.startupRegistered, true);
  });

  // 6. Loopback-only binding enforcement
  await test('6. Non-loopback binding and wildcard origins are rejected', () => {
    assert.equal(companionServiceManager.configureBinding({ host: '0.0.0.0', port: 43127 }).ok, false);
    assert.equal(companionServiceManager.configureBinding({ host: '192.168.1.5', port: 43127 }).ok, false);
    assert.equal(companionServiceManager.configureBinding({ host: '127.0.0.1', port: 43127 }).ok, true);
    assert.equal(companionConfigurationManager.update({ allowedOrigins: ['*'] }).ok, false);
    assert.equal(companionConfigurationManager.update({ allowedOrigins: ['https://evil.example'] }).ok, false);
  });

  // 7. Origin validation & real loopback HTTP API transport test
  await test('7. Origin spoofing rejected and real loopback HTTP server serves authenticated /api/v1/companion/health', async () => {
    installAndStartCompanion(false);
    const server = http.createServer((req, res) => {
      const origin = req.headers.origin;
      const result = persistentRuntimeOrchestrator.handleApiRequest({
        endpoint: `${req.method} ${req.url}`,
        origin: typeof origin === 'string' ? origin : undefined,
      });
      res.writeHead(result.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    try {
      const spoofed = await fetch(`http://127.0.0.1:${addr.port}/api/v1/companion/health`, {
        headers: { Origin: 'https://evil.example' },
      });
      assert.equal(spoofed.status, 403);
      const valid = await fetch(`http://127.0.0.1:${addr.port}/api/v1/companion/health`, {
        headers: { Origin: 'http://127.0.0.1:3000' },
      });
      assert.equal(valid.status, 200);
      const body = (await valid.json()) as any;
      assert.equal(body.data.companionConfirmedRunning, true);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 8. One-time pairing & pairing replay blocked
  await test('8. One-time pairing succeeds once and blocks pairing code replay', () => {
    const issued = companionAuthenticationManager.issuePairingCode(LOCAL_OWNER_PRINCIPAL_ID);
    const first = companionAuthenticationManager.pairWithCode({
      pairingCode: issued.pairingCode,
      origin: 'http://127.0.0.1:3000',
    });
    assert.equal(first.ok, true);
    assert.ok(first.rawToken?.startsWith('aet_'));
    const replay = companionAuthenticationManager.pairWithCode({
      pairingCode: issued.pairingCode,
      origin: 'http://127.0.0.1:3000',
    });
    assert.equal(replay.ok, false);
  });

  // 9. Session expiration
  await test('9. Expired session tokens are rejected', () => {
    const now = Date.now();
    const { rawToken } = companionSessionManager.createSession({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      origin: 'http://127.0.0.1:3000',
      scopes: ['companion.read'],
      ttlMs: 5_000,
      now,
    });
    assert.equal(companionSessionManager.validateToken(rawToken, 'http://127.0.0.1:3000', now + 1000).ok, true);
    assert.equal(companionSessionManager.validateToken(rawToken, 'http://127.0.0.1:3000', now + 6000).ok, false);
  });

  // 10. Session revocation
  await test('10. Revoked session tokens are immediately rejected', () => {
    const issued = companionAuthenticationManager.issuePairingCode(LOCAL_OWNER_PRINCIPAL_ID);
    const paired = companionAuthenticationManager.pairWithCode({
      pairingCode: issued.pairingCode,
      origin: 'http://127.0.0.1:3000',
    });
    assert.equal(companionSessionManager.revoke(paired.session!.sessionId, 'Manual revoke'), true);
    const check = companionAuthenticationManager.authenticateRequest({
      rawToken: paired.rawToken,
      origin: 'http://127.0.0.1:3000',
    });
    assert.equal(check.ok, false);
  });

  // 11. Request replay protection (nonce)
  await test('11. Reused request nonce is blocked by replay protection', () => {
    const issued = companionAuthenticationManager.issuePairingCode(LOCAL_OWNER_PRINCIPAL_ID);
    const paired = companionAuthenticationManager.pairWithCode({
      pairingCode: issued.pairingCode,
      origin: 'http://127.0.0.1:3000',
    });
    const r1 = companionAuthenticationManager.authenticateRequest({
      rawToken: paired.rawToken,
      origin: 'http://127.0.0.1:3000',
      nonce: 'nonce_abc_123',
    });
    assert.equal(r1.ok, true);
    const r2 = companionAuthenticationManager.authenticateRequest({
      rawToken: paired.rawToken,
      origin: 'http://127.0.0.1:3000',
      nonce: 'nonce_abc_123',
    });
    assert.equal(r2.ok, false);
  });

  // 12. Task registration & unknown task/command rejection
  await test('12. Task registration accepts allowlisted task and rejects unknown kind & arbitrary scripts', () => {
    const t = registerTask();
    assert.equal(t.kind, 'local_health_check');
    const badKind = backgroundTaskRegistry.register({
      name: 'Unknown',
      kind: 'arbitrary_shell_exec',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflowRef: 'x',
      skillVersionRef: '1',
      authorizedScope: ['/workspace'],
      requiredPermissions: [],
    });
    assert.equal(badKind.ok, false);
    const badCmd = backgroundTaskRegistry.register({
      name: 'Shell',
      kind: 'local_health_check',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflowRef: 'x',
      skillVersionRef: '1',
      authorizedScope: ['/workspace'],
      requiredPermissions: [],
      commandText: 'powershell -Command rm -rf /',
    });
    assert.equal(badCmd.ok, false);
  });

  // 13. Task permission validation & expiration
  await test('13. Task registration rejects missing approval and execution rejects expired task', async () => {
    const noApp = backgroundTaskRegistry.register({
      name: 'No Approval',
      kind: 'local_health_check',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      workflowRef: 'wf',
      skillVersionRef: '1.0.0',
      authorizedScope: ['/workspace'],
      requiredPermissions: ['companion.tasks'],
    });
    assert.equal(noApp.ok, false);
    installAndStartCompanion(false);
    const expTask = registerTask({ expiresAt: Date.now() - 1000 });
    const exec = await backgroundExecutionEngine.execute({ taskId: expTask.taskId, idempotencyKey: 'k_exp' });
    assert.equal(exec.ok, false);
    assert.equal(exec.record.status, 'BLOCKED');
  });

  // 14. Background execution succeeds when companion RUNNING
  await test('14. Background execution completes and creates verified checkpoint when companion is RUNNING', async () => {
    installAndStartCompanion(false);
    const t = registerTask();
    const res = await backgroundExecutionEngine.execute({
      taskId: t.taskId,
      idempotencyKey: 'k_ok_1',
      handler: () => 'health_ok:200',
    });
    assert.equal(res.ok, true);
    assert.equal(res.record.status, 'COMPLETED');
    assert.equal(res.record.verified, true);
    assert.ok(res.record.checkpointId);
  });

  // 15. Task timeout enforcement
  await test('15. Background execution enforces maxDurationMs timeout', async () => {
    installAndStartCompanion(false);
    const t = registerTask({ maxDurationMs: 100 });
    const res = await backgroundExecutionEngine.execute({
      taskId: t.taskId,
      idempotencyKey: 'k_timeout',
      handler: () => new Promise((resolve) => setTimeout(() => resolve('late'), 350)),
    });
    assert.equal(res.ok, false);
    assert.equal(res.record.status, 'TIMED_OUT');
  });

  // 16. Resource limits enforcement
  await test('16. Resource manager blocks work when concurrency or output limits are exceeded', () => {
    runtimeResourceManager.setLimits({ maxConcurrentTasks: 1, maxOutputBytes: 500 });
    assert.equal(runtimeResourceManager.tryAcquireSlot('t1').ok, true);
    assert.equal(runtimeResourceManager.tryAcquireSlot('t2').ok, false);
    assert.equal(runtimeResourceManager.getSnapshot().overloaded, true);
    runtimeResourceManager.releaseSlot('t1');
    assert.equal(runtimeResourceManager.checkOutputSize(1000).ok, false);
  });

  // 17. Schedule execution & conflict detection
  await test('17. Scheduler creates bounded schedules and rejects overlapping conflicts', () => {
    const t = registerTask();
    const now = Date.now();
    const s1 = backgroundTaskScheduler.scheduleTask({
      taskId: t.taskId,
      mode: 'recurring',
      intervalMs: 10_000,
      runAt: now + 1000,
      timezone: 'UTC',
      now,
    });
    assert.equal(s1.ok, true);
    const conflict = backgroundTaskScheduler.scheduleTask({
      taskId: t.taskId,
      mode: 'one_time',
      runAt: now + 1200,
      now,
    });
    assert.equal(conflict.ok, false);
    const due = backgroundTaskScheduler.evaluateDue(now + 2000);
    assert.equal(due.dueToRun.length, 1);
  });

  // 18. Missed-run handling (never auto-run overdue consequential tasks)
  await test('18. Missed execution window reports task for manual review without auto-running', () => {
    const t = registerTask({ hasExternalSideEffects: true });
    const now = Date.now();
    backgroundTaskScheduler.scheduleTask({
      taskId: t.taskId,
      mode: 'one_time',
      runAt: now - 120_000,
      windowDurationMs: 10_000,
      consequential: true,
      now: now - 120_000,
    });
    const evalRes = backgroundTaskScheduler.evaluateDue(now);
    assert.equal(evalRes.dueToRun.length, 0);
    assert.equal(evalRes.missedForReview.length, 1);
  });

  // 19. Background monitoring mode distinction
  await test('19. Monitoring clearly distinguishes UNAVAILABLE, HUD_ONLY, COMPANION_BACKED, and PAUSED', () => {
    assert.equal(backgroundMonitoringAdapter.getStatus('ws_mon').mode, 'UNAVAILABLE');
    monitoringRuntimeManager.start();
    assert.equal(backgroundMonitoringAdapter.getStatus('ws_mon').mode, 'HUD_ONLY');
    installAndStartCompanion(false);
    const tgt = monitoringOrchestrator.registerTarget({
      workspaceId: 'ws_mon',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      category: 'local_file_or_dir',
      name: 'Tracked File',
      resourceRef: '/workspace/a.txt',
      authorizedScope: ['/workspace'],
    });
    assert.equal(tgt.ok, true);
    const backed = backgroundMonitoringAdapter.getStatus('ws_mon');
    assert.equal(backed.mode, 'COMPANION_BACKED');
    assert.equal(backed.persistentConfirmed, true);
    companionServiceManager.pause(LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(backgroundMonitoringAdapter.getStatus('ws_mon').mode, 'PAUSED');
  });

  // 20. Monitoring permission expiration
  await test('20. Expired monitoring target reports PERMISSION_EXPIRED and rejects ingestion', () => {
    installAndStartCompanion(false);
    const tgt = monitoringOrchestrator.registerTarget({
      workspaceId: 'ws_exp',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      category: 'local_file_or_dir',
      name: 'Expired Target',
      resourceRef: '/workspace/e.txt',
      authorizedScope: ['/workspace'],
      permissionExpiresAt: Date.now() - 1000,
    });
    assert.equal(tgt.ok, true);
    assert.equal(backgroundMonitoringAdapter.getStatus('ws_exp').mode, 'PERMISSION_EXPIRED');
    const ing = backgroundMonitoringAdapter.ingestCompanionObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      targetId: tgt.target!.targetId,
      eventType: 'file_modified',
      observedValue: 'v',
      evidenceRef: 'e',
      simulated: true,
    });
    assert.equal(ing.ok, false);
  });

  // 21. Event & local notification delivery via Phase 37
  await test('21. Local notification adapter delivers redacted notices via Phase 37 notificationEngine', () => {
    const res = backgroundNotificationAdapter.sendLocalNotice({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      title: 'Companion Notice',
      body: 'Completed check token=aet_1234567890abcdef1234567890',
      level: 'info',
    });
    assert.equal(res.ok, true);
    assert.equal(res.dispatched, true);
    const list = backgroundNotificationAdapter.listNotifications(LOCAL_OWNER_PRINCIPAL_ID);
    assert.ok(list.length > 0);
    assert.equal(list[0].body.includes('aet_1234567890abcdef'), false);
  });

  // 22. Checkpoint creation & redaction
  await test('22. Checkpoint manager creates checksummed, secret-redacted checkpoints', () => {
    const cp = runtimeCheckpointManager.saveCheckpoint({
      taskId: 't1',
      idempotencyKey: 'k1',
      stage: 'STARTED',
      hasExternalSideEffects: false,
      stateSnapshot: { password: 'SuperSecretPassword!', step: 2 },
    });
    assert.equal(cp.stateSnapshot.password, '[REDACTED]');
    assert.ok(cp.checksum.length >= 16);
  });

  // 23. Checkpoint integrity tampering detection
  await test('23. Tampered checkpoints fail verification and are quarantined in recovery preview', () => {
    const cp = runtimeCheckpointManager.saveCheckpoint({
      taskId: 't1',
      idempotencyKey: 'k1',
      stage: 'INTERRUPTED',
      hasExternalSideEffects: false,
      stateSnapshot: { step: 2 },
    });
    const tampered = { ...cp, stage: 'COMPLETED' as const };
    assert.equal(runtimeCheckpointManager.verifyIntegrity(tampered), false);
    const preview = runtimeRecoveryEngine.buildRecoveryPreview([tampered]);
    assert.equal(preview[0].classification, 'TAMPERED_QUARANTINE');
    assert.equal(preview[0].autoReplayAllowed, false);
  });

  // 24. Restart recovery flags renewed approval & blocks replay
  await test('24. Restart flags interrupted checkpoints for renewed approval and blocks duplicate recovery replay', () => {
    const cp = runtimeCheckpointManager.saveCheckpoint({
      taskId: 't1',
      idempotencyKey: 'k1',
      stage: 'STARTED',
      hasExternalSideEffects: false,
      stateSnapshot: { step: 1 },
    });
    assert.equal(runtimeCheckpointManager.markAllInterruptedForRestart(), 1);
    assert.equal(runtimeRecoveryEngine.confirmRecoveryAction({ checkpointId: cp.checkpointId, renewedApprovalGranted: false }).ok, false);
    assert.equal(runtimeRecoveryEngine.confirmRecoveryAction({ checkpointId: cp.checkpointId, renewedApprovalGranted: true }).ok, true);
    assert.equal(runtimeRecoveryEngine.confirmRecoveryAction({ checkpointId: cp.checkpointId, renewedApprovalGranted: true }).ok, false);
  });

  // 25. Duplicate task execution prevention
  await test('25. Duplicate idempotencyKey execution is blocked', async () => {
    installAndStartCompanion(false);
    const t = registerTask();
    const first = await backgroundExecutionEngine.execute({ taskId: t.taskId, idempotencyKey: 'idem_once' });
    const second = await backgroundExecutionEngine.execute({ taskId: t.taskId, idempotencyKey: 'idem_once' });
    assert.equal(first.ok, true);
    assert.equal(second.ok, false);
    assert.equal(second.record.status, 'BLOCKED');
  });

  // 26. External side-effect uncertainty
  await test('26. Interrupted task with external side effects classifies as UNCERTAIN_SIDE_EFFECT / MANUAL_VERIFICATION_REQUIRED', async () => {
    installAndStartCompanion(false);
    const t = registerTask({ hasExternalSideEffects: true });
    const exec = await backgroundExecutionEngine.execute({
      taskId: t.taskId,
      idempotencyKey: 'k_ext_crash',
      simulateCrashAfterStart: true,
    });
    assert.equal(exec.ok, false);
    assert.equal(exec.record.status, 'UNCERTAIN_SIDE_EFFECT');
    const preview = runtimeRecoveryEngine.buildRecoveryPreview();
    assert.equal(preview[0].classification, 'MANUAL_VERIFICATION_REQUIRED');
  });

  // 27. Audit hash chain integrity & secret redaction
  await test('27. Audit log maintains valid hash chain and redacts raw tokens', () => {
    runtimeAuditManager.record({
      actor: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'test.event',
      resource: 'r1',
      outcome: 'allowed',
      detail: 'Bearer aet_abcdef1234567890abcdef123456',
    });
    runtimeAuditManager.record({
      actor: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'test.event.2',
      resource: 'r2',
      outcome: 'denied',
      detail: 'Denied pairing_code=PAIR-SECRET9999',
    });
    const list = runtimeAuditManager.list(10);
    assert.equal(list.some((e) => e.detail.includes('aet_abcdef1234567890')), false);
    assert.equal(list.some((e) => e.detail.includes('PAIR-SECRET9999')), false);
    assert.equal(runtimeAuditManager.verifyChain().valid, true);
  });

  // 28. Graceful shutdown during execution flags checkpoints & revokes sessions
  await test('28. Graceful shutdown revokes active sessions, flags interrupted checkpoints, and stops companion', () => {
    installAndStartCompanion(false);
    const issued = companionAuthenticationManager.issuePairingCode(LOCAL_OWNER_PRINCIPAL_ID);
    companionAuthenticationManager.pairWithCode({ pairingCode: issued.pairingCode, origin: 'http://127.0.0.1:3000' });
    runtimeCheckpointManager.saveCheckpoint({
      taskId: 't_run',
      idempotencyKey: 'k_run',
      stage: 'STARTED',
      hasExternalSideEffects: false,
      stateSnapshot: {},
    });
    const report = runtimeShutdownManager.gracefulShutdown(LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(report.ok, true);
    assert.equal(report.finalState, 'STOPPED');
    assert.equal(report.sessionsRevoked, 1);
    assert.equal(report.interruptedCheckpointsFlagged, 1);
  });

  // 29. Unauthorized access & SPECTRE restriction & unregistered endpoints
  await test('29. Unauthorized access, SPECTRE mutation, and unregistered API endpoints are rejected', () => {
    const spectre = runtimePermissionManager.authorize({
      callerPrincipalId: 'agent:spectre',
      operation: 'companion.task.register',
      resource: 't_bad',
    });
    assert.equal(spectre.ok, false);
    const unknownEp = persistentRuntimeOrchestrator.handleApiRequest({
      endpoint: 'POST /api/v1/companion/shell',
      origin: 'http://127.0.0.1:3000',
    });
    assert.equal(unknownEp.status, 404);
    const unauthTasks = persistentRuntimeOrchestrator.handleApiRequest({
      endpoint: 'GET /api/v1/companion/tasks',
      origin: 'http://127.0.0.1:3000',
    });
    assert.equal(unauthTasks.status, 401);
  });

  // 30. HULK emergency stop disconnects sessions & blocks restart/pairing/tasks
  await test('30. HULK emergency stop immediately stops companion, revokes sessions, and blocks new operations', async () => {
    installAndStartCompanion(false);
    const issued = companionAuthenticationManager.issuePairingCode(LOCAL_OWNER_PRINCIPAL_ID);
    const paired = companionAuthenticationManager.pairWithCode({
      pairingCode: issued.pairingCode,
      origin: 'http://127.0.0.1:3000',
    });
    const stopReport = runtimeShutdownManager.emergencyStop();
    assert.equal(stopReport.finalState, 'STOPPED');
    assert.equal(companionSessionManager.validateToken(paired.rawToken!).ok, false);
    assert.equal(companionServiceManager.start({ callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID }).ok, false);
    assert.equal(companionAuthenticationManager.pairWithCode({ pairingCode: 'PAIR-X', origin: 'http://127.0.0.1:3000' }).ok, false);
  });

  // 31. Update manager checksum validation (no silent auto-updates)
  await test('31. Update manager rejects checksum mismatch and disables silent auto-update', () => {
    const preview = runtimeUpdateManager.buildPreview({
      targetVersion: '1.1.0',
      packageDigestSource: 'pkg-v1.1.0',
      changes: ['Tighter loopback limits'],
    });
    assert.equal(preview.silentAutoUpdateAllowed, false);
    const bad = runtimeUpdateManager.applyUpdate({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      preview,
      observedChecksum: 'wrong',
    });
    assert.equal(bad.ok, false);
  });

  // 32. Honest platform capability reporting
  await test('32. Non-Windows platforms honestly report NOT_SUPPORTED', () => {
    assert.equal(getPlatformCapability('windows').supportStatus, 'SUPPORTED_TARGET');
    assert.equal(getPlatformCapability('macos').supportStatus, 'NOT_SUPPORTED');
    assert.equal(getPlatformCapability('linux').supportStatus, 'NOT_SUPPORTED');
  });

  // 33. All 21 canonical agents preserved
  await test('33. All 21 canonical agents are preserved with SPECTRE marked read-only', () => {
    const agents = persistentRuntimeOrchestrator.getAgentAssignments();
    assert.equal(agents.length, 21);
    assert.equal(agents.find((a) => a.agentId === 'spectre')?.restrictedReadOnly, true);
    assert.ok(agents.find((a) => a.agentId === 'jarvis'));
    assert.ok(agents.find((a) => a.agentId === 'hulk'));
  });

  console.log(`\nPhase 47 Results: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  if (failed > 0) process.exit(1);
}

run();
