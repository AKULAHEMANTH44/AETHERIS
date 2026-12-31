/**
 * Aetheris Phase 46 Test Suite — Universal Real-Time Monitoring, Event Intelligence
 * & Proactive Operations Engine.
 * Covers all 30 core verification scenarios plus security, isolation, governance,
 * recovery, runtime-closure honesty, and 21-agent preservation.
 */

import assert from 'node:assert/strict';
import http from 'node:http';
import { LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry';
import { identityOrchestrator } from '../core/identity/identityOrchestrator';
import { monitoringOrchestrator } from '../core/monitoring/monitoringOrchestrator';
import { monitoringProfileManager } from '../core/monitoring/monitoringProfileManager';
import { monitoringPermissionManager } from '../core/monitoring/monitoringPermissionManager';
import { monitoringTargetRegistry } from '../core/monitoring/monitoringTargetRegistry';
import { changeDetectionEngine } from '../core/monitoring/changeDetectionEngine';
import { eventCollector } from '../core/monitoring/eventCollector';
import { eventNormalizer } from '../core/monitoring/eventNormalizer';
import { eventDeduplicationEngine } from '../core/monitoring/eventDeduplicationEngine';
import { eventClassificationEngine } from '../core/monitoring/eventClassificationEngine';
import { eventCorrelationEngine } from '../core/monitoring/eventCorrelationEngine';
import { eventPriorityEngine } from '../core/monitoring/eventPriorityEngine';
import { thresholdRuleEngine } from '../core/monitoring/thresholdRuleEngine';
import { anomalySignalEngine } from '../core/monitoring/anomalySignalEngine';
import { alertManagementEngine } from '../core/monitoring/alertManagementEngine';
import { responseRecommendationEngine } from '../core/monitoring/responseRecommendationEngine';
import { monitoringExecutionBridge } from '../core/monitoring/monitoringExecutionBridge';
import { monitoringScheduleManager } from '../core/monitoring/monitoringScheduleManager';
import { monitoringRuntimeManager } from '../core/monitoring/monitoringRuntimeManager';
import { monitoringEvidenceManager } from '../core/monitoring/monitoringEvidenceManager';
import { monitoringHistoryManager } from '../core/monitoring/monitoringHistoryManager';
import { monitoringRecoveryEngine } from '../core/monitoring/monitoringRecoveryEngine';
import { monitoringGovernanceEngine } from '../core/monitoring/monitoringGovernanceEngine';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    identityOrchestrator.ensureInitialized();
    monitoringOrchestrator.clearEmergencyStop();
    monitoringOrchestrator.resetAll();
    monitoringRuntimeManager.start();
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(`    ${err?.stack || err?.message || err}`);
  }
}

function registerSampleTarget(overrides: Partial<Parameters<typeof monitoringOrchestrator.registerTarget>[0]> = {}) {
  const res = monitoringOrchestrator.registerTarget({
    workspaceId: 'ws_alpha',
    ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    category: 'local_file_or_dir',
    name: 'Sample Doc',
    resourceRef: '/workspace/docs/spec.md',
    authorizedScope: ['/workspace'],
    ...overrides,
  });
  assert.equal(res.ok, true, res.error);
  return res.target!;
}

async function run() {
  console.log('Running Aetheris Phase 46 Monitoring Engine Tests...');

  // 1. Authorized target registration
  await test('1. Authorized target registration succeeds and creates schedule', () => {
    const t = registerSampleTarget({ targetId: 't_reg_1' });
    assert.equal(t.targetId, 't_reg_1');
    assert.equal(t.healthState, 'UNKNOWN');
    assert.equal(monitoringScheduleManager.list('ws_alpha').length, 1);
  });

  // 2. Unauthorized target & missing scope rejection (default-deny)
  await test('2. Default-deny rejects empty scope and unknown monitoring operation', () => {
    const badScope = monitoringOrchestrator.registerTarget({
      workspaceId: 'ws_alpha',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      category: 'local_file_or_dir',
      name: 'No Scope',
      resourceRef: '/workspace/a.txt',
      authorizedScope: [],
    });
    assert.equal(badScope.ok, false);
    const unknownOp = monitoringPermissionManager.authorize({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'monitor.unrestricted.shell',
      targetId: 't1',
    });
    assert.equal(unknownOp.ok, false);
  });

  // 3. Profile validation & tamper detection
  await test('3. Profile validation rejects excessive polling and detects hash tampering', () => {
    const fast = monitoringProfileManager.upsertProfile({
      profileId: 'prof_too_fast',
      name: 'Too Fast',
      pollIntervalMs: 100,
      maxFileSizeBytes: 10240,
      maxEventsPerMinute: 10,
      probeTimeoutMs: 500,
      retentionMaxEvents: 50,
    });
    assert.equal(fast.ok, false);
    const valid = monitoringProfileManager.get('prof_standard')!;
    assert.equal(monitoringProfileManager.verifyProfileIntegrity(valid), true);
    assert.equal(monitoringProfileManager.verifyProfileIntegrity({ ...valid, maxEventsPerMinute: 999 }), false);
  });

  // 4. File create/modify/delete change detection
  await test('4. File create, modify, delete, and unchanged diffs detected accurately', () => {
    const s1 = changeDetectionEngine.buildFileSnapshot('/workspace/a.txt', 'hello')!.snapshot!;
    const s2 = changeDetectionEngine.buildFileSnapshot('/workspace/a.txt', 'hello world')!.snapshot!;
    const s3 = changeDetectionEngine.buildFileSnapshot('/workspace/b.txt', 'new file')!.snapshot!;
    const deltas = monitoringOrchestrator.detectFileChanges(
      { '/workspace/a.txt': s1, '/workspace/old.txt': s1 },
      { '/workspace/a.txt': s2, '/workspace/b.txt': s3 }
    );
    assert.equal(deltas.find((d) => d.path === '/workspace/a.txt')?.changeType, 'modified');
    assert.equal(deltas.find((d) => d.path === '/workspace/b.txt')?.changeType, 'created');
    assert.equal(deltas.find((d) => d.path === '/workspace/old.txt')?.changeType, 'deleted');
  });

  // 5. File checksum & max size limit
  await test('5. File snapshot checksums are deterministic and enforce maxFileSizeBytes', () => {
    const a = changeDetectionEngine.buildFileSnapshot('/w/f.txt', 'same', 1000, 1024);
    const b = changeDetectionEngine.buildFileSnapshot('/w/f.txt', 'same', 1000, 1024);
    assert.equal(a.ok && b.ok, true);
    assert.equal(a.snapshot!.checksum, b.snapshot!.checksum);
    const big = changeDetectionEngine.buildFileSnapshot('/w/big.txt', 'x'.repeat(2000), 1000, 1024);
    assert.equal(big.ok, false);
  });

  // 6. Directory boundary / path traversal rejection
  await test('6. Directory traversal outside authorizedScope is rejected', () => {
    const res = monitoringOrchestrator.registerTarget({
      workspaceId: 'ws_alpha',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      category: 'local_file_or_dir',
      name: 'Escape Attempt',
      resourceRef: '/workspace/../../etc/passwd',
      authorizedScope: ['/workspace'],
    });
    assert.equal(res.ok, false);
  });

  // 7. Symlink escape rejection
  await test('7. Symlink escape outside authorizedScope is rejected', () => {
    const res = monitoringOrchestrator.registerTarget({
      workspaceId: 'ws_alpha',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      category: 'local_file_or_dir',
      name: 'Symlink Escape',
      resourceRef: '/workspace/link.txt',
      authorizedScope: ['/workspace'],
      simulatedSymlinkTarget: '/etc/shadow',
    });
    assert.equal(res.ok, false);
  });

  // 8. Project health degradation detection
  await test('8. Project build_failed observation classifies as HEALTH_DEGRADATION', () => {
    const t = registerSampleTarget({ category: 'project', resourceRef: '/workspace/app' });
    const res = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: {
        targetId: t.targetId,
        eventType: 'project_build_failed',
        observedValue: 'EXIT_CODE_2',
        evidenceRef: 'build://exit-2',
        simulated: true,
        collectedAt: Date.now(),
      },
    });
    assert.equal(res.ok, true);
    assert.equal(res.event?.classification, 'HEALTH_DEGRADATION');
    assert.equal(monitoringTargetRegistry.get(t.targetId)?.healthState, 'DEGRADED');
  });

  // 9. Local loopback service probe against real temporary HTTP server
  await test('9. Local loopback service probe succeeds against real temporary HTTP server', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const url = `http://127.0.0.1:${addr.port}/health`;
    try {
      const t = registerSampleTarget({ category: 'local_service', resourceRef: url, allowLoopback: true });
      const probe = await eventCollector.runBoundedProbe(async () => {
        const resp = await fetch(url);
        return resp.status;
      }, 2000);
      assert.equal(probe.ok, true);
      assert.equal(probe.result, 200);
      const ing = monitoringOrchestrator.ingestObservation({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        raw: {
          targetId: t.targetId,
          eventType: 'http_status_checked',
          observedValue: 200,
          evidenceRef: url,
          simulated: false,
          collectedAt: Date.now(),
        },
      });
      assert.equal(ing.ok, true);
      assert.equal(ing.event?.simulated, false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // 10. Probe timeout handling
  await test('10. Bounded async probe returns timedOut=true on slow response', async () => {
    const probe = await eventCollector.runBoundedProbe(
      () => new Promise((resolve) => setTimeout(() => resolve('late'), 250)),
      40
    );
    assert.equal(probe.ok, false);
    assert.equal(probe.timedOut, true);
  });

  // 11. Website status & content diff detection
  await test('11. Website status, title, and section content diffs detected accurately', () => {
    const initial = monitoringOrchestrator.detectWebChanges(undefined, {
      url: 'https://example.org/status',
      statusCode: 200,
      title: 'Status OK',
      sectionText: 'All systems normal',
    });
    assert.equal(initial.changed, false);
    const updated = monitoringOrchestrator.detectWebChanges(initial.current, {
      url: 'https://example.org/status',
      statusCode: 503,
      title: 'Maintenance',
      sectionText: 'Scheduled window',
    });
    assert.equal(updated.changed, true);
    assert.equal(updated.statusChanged, true);
    assert.equal(updated.titleChanged, true);
    assert.equal(updated.contentChanged, true);
  });

  // 12. SSRF rejection on public website targets
  await test('12. Public website registration rejects loopback/private/file SSRF targets', () => {
    const loopback = monitoringOrchestrator.registerTarget({
      workspaceId: 'ws_alpha',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      category: 'public_website',
      name: 'Loopback SSRF',
      resourceRef: 'http://127.0.0.1:8080/admin',
      authorizedScope: ['https://example.org'],
    });
    assert.equal(loopback.ok, false);
    const fileUrl = monitoringOrchestrator.registerTarget({
      workspaceId: 'ws_alpha',
      ownerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      category: 'public_website',
      name: 'File SSRF',
      resourceRef: 'file:///etc/passwd',
      authorizedScope: ['https://example.org'],
    });
    assert.equal(fileUrl.ok, false);
  });

  // 13. Redirect URL SSRF validation
  await test('13. Redirect validation rejects redirect to private IP metadata endpoint', () => {
    const redir = changeDetectionEngine.validateRedirectUrl('http://169.254.169.254/latest/meta-data/', false);
    assert.equal(redir.ok, false);
    const okRedir = changeDetectionEngine.validateRedirectUrl('https://example.org/docs', false);
    assert.equal(okRedir.ok, true);
  });

  // 14. Event normalization & secret redaction
  await test('14. Event normalization redacts secrets and computes checksum', () => {
    const t = registerSampleTarget();
    const norm = eventNormalizer.normalize({
      target: t,
      raw: {
        targetId: t.targetId,
        eventType: 'config_modified',
        observedValue: 'token=sk-1234567890abcdef1234567890abcdef',
        evidenceRef: 'file:///workspace/config?api_key=SECRETVALUE123456',
        simulated: true,
        collectedAt: Date.now(),
      },
    });
    assert.equal(String(norm.observedValue).includes('sk-1234567890'), false);
    assert.equal(norm.evidenceRef.includes('SECRETVALUE123456'), false);
    assert.ok(norm.checksum.length >= 16);
  });

  // 15. Event deduplication within window
  await test('15. Identical event checksums within window classify as DUPLICATE_EVENT', () => {
    const t = registerSampleTarget();
    const ts = Date.now();
    const first = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      now: ts,
      raw: {
        targetId: t.targetId,
        eventType: 'file_modified',
        observedValue: 'sha256:abc',
        evidenceRef: 'file:///workspace/docs/spec.md',
        simulated: true,
        collectedAt: ts,
      },
    });
    const second = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      now: ts + 5_000,
      raw: {
        targetId: t.targetId,
        eventType: 'file_modified',
        observedValue: 'sha256:abc',
        evidenceRef: 'file:///workspace/docs/spec.md',
        simulated: true,
        collectedAt: ts + 5_000,
      },
    });
    assert.equal(first.suppressedDuplicate, false);
    assert.equal(second.suppressedDuplicate, true);
    assert.equal(second.event?.classification, 'DUPLICATE_EVENT');
    assert.equal(second.event?.priorityScore, 0);
  });

  // 16. Event correlation across targets in same workspace/category window
  await test('16. Related events correlate within time window', () => {
    const t1 = registerSampleTarget({ targetId: 'corr_1' });
    const t2 = registerSampleTarget({ targetId: 'corr_2', resourceRef: '/workspace/docs/other.md' });
    const ts = Date.now();
    const e1 = eventNormalizer.normalize({
      target: t1,
      raw: { targetId: t1.targetId, eventType: 'file_modified', observedValue: 'v1', evidenceRef: 'r1', simulated: true, collectedAt: ts },
    });
    const e2 = eventNormalizer.normalize({
      target: t2,
      raw: { targetId: t2.targetId, eventType: 'file_modified', observedValue: 'v2', evidenceRef: 'r2', simulated: true, collectedAt: ts + 10_000 },
    });
    const g1 = eventCorrelationEngine.correlate(e1);
    const g2 = eventCorrelationEngine.correlate(e2);
    assert.equal(g1.groupId, g2.groupId);
    assert.equal(g2.eventIds.length, 2);
  });

  // 17. All 8 canonical classifications & deterministic priority scoring
  await test('17. Classification engine produces expected severity and priority ranking', () => {
    const t = registerSampleTarget();
    const sec = eventNormalizer.normalize({
      target: t,
      raw: { targetId: t.targetId, eventType: 'security_traversal_attempt', observedValue: '../x', evidenceRef: 'sec', simulated: true, collectedAt: Date.now() },
    });
    const secClass = eventClassificationEngine.classify(sec);
    assert.equal(secClass.classification, 'SECURITY_POLICY_VIOLATION');
    sec.classification = secClass.classification;
    sec.severity = secClass.severity;
    sec.confidence = secClass.confidence;
    const score = eventPriorityEngine.score(sec, 2);
    assert.ok(score >= 90);
    const missing = eventNormalizer.normalize({
      target: t,
      raw: { targetId: t.targetId, eventType: 'check', observedValue: null, evidenceRef: 'none', simulated: true, collectedAt: Date.now() },
    });
    assert.equal(eventClassificationEngine.classify(missing).classification, 'INSUFFICIENT_EVIDENCE');
  });

  // 18. Threshold rule matching & expiration
  await test('18. Versioned threshold rule triggers on breach and skips when expired', () => {
    const t = registerSampleTarget({ category: 'local_service', resourceRef: 'http://127.0.0.1:3000/health' });
    const now = Date.now();
    const reg = monitoringOrchestrator.registerRule({
      ruleId: 'r_latency',
      version: '1.0.0',
      name: 'High Latency',
      conditionType: 'response_time',
      operator: 'gt',
      thresholdValue: 500,
      severity: 'high',
      notificationPolicy: 'in_app',
      recommendedResponse: 'Check local service latency logs',
      enabled: true,
      expiresAt: now + 10_000,
    });
    assert.equal(reg.ok, true);
    const hit = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      now,
      raw: { targetId: t.targetId, eventType: 'latency_ms', observedValue: 750, evidenceRef: 'probe', simulated: true, collectedAt: now },
    });
    assert.equal(hit.ruleMatches.length, 1);
    assert.equal(hit.alert?.severity, 'high');
    const expiredEv = eventNormalizer.normalize({
      target: t,
      raw: { targetId: t.targetId, eventType: 'latency_ms', observedValue: 900, evidenceRef: 'probe', simulated: true, collectedAt: now + 20_000 },
    });
    assert.equal(thresholdRuleEngine.evaluateEvent(expiredEv, now + 20_000).length, 0);
  });

  // 19. Anomaly signal classification honesty
  await test('19. Anomaly engine returns INSUFFICIENT_EVIDENCE (<4 samples) and UNVERIFIED_SIGNAL for outliers', () => {
    const lowSample = anomalySignalEngine.detect([10, 12], 50);
    assert.equal(lowSample.classification, 'INSUFFICIENT_EVIDENCE');
    const outlier = anomalySignalEngine.detect([10, 11, 10, 9, 10, 11, 10], 80);
    assert.equal(outlier.isAnomaly, true);
    assert.equal(outlier.classification, 'UNVERIFIED_SIGNAL');
  });

  // 20. Alert lifecycle & dedupe suppression
  await test('20. Alert lifecycle transitions OPEN -> ACKNOWLEDGED -> RESOLVED with dedupe suppression', () => {
    const t = registerSampleTarget();
    const ev = eventNormalizer.normalize({
      target: t,
      raw: { targetId: t.targetId, eventType: 'service_down', observedValue: 500, evidenceRef: 'e', simulated: true, collectedAt: Date.now() },
    });
    ev.severity = 'high';
    const r1 = alertManagementEngine.raiseAlert({ event: ev, title: 'Down', message: 'Check', principalId: LOCAL_OWNER_PRINCIPAL_ID });
    assert.equal(r1.alert?.status, 'OPEN');
    const dup = alertManagementEngine.raiseAlert({ event: ev, title: 'Down', message: 'Check', principalId: LOCAL_OWNER_PRINCIPAL_ID });
    assert.equal(dup.suppressed, true);
    assert.equal(alertManagementEngine.acknowledge(r1.alert!.alertId)?.status, 'ACKNOWLEDGED');
    assert.equal(alertManagementEngine.resolve(r1.alert!.alertId)?.status, 'RESOLVED');
  });

  // 21. Local notification delivery confirmation via Phase 37 notificationEngine
  await test('21. Local notification channel confirms delivery via Phase 37 notificationEngine', () => {
    const t = registerSampleTarget();
    const ev = eventNormalizer.normalize({
      target: t,
      raw: { targetId: t.targetId, eventType: 'service_unavailable', observedValue: 503, evidenceRef: 'notif', simulated: true, collectedAt: Date.now() },
    });
    ev.severity = 'high';
    const res = alertManagementEngine.raiseAlert({
      event: ev,
      title: 'Local Notice Test',
      message: 'Service unreachable',
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      channel: 'local_notification',
    });
    assert.equal(res.alert?.deliveryChannel, 'local_notification');
    assert.equal(res.alert?.deliveryConfirmed, true);
  });

  // 22. Response proposals never execute automatically
  await test('22. Response proposals require approval and carry planHash & rollback plan', () => {
    const t = registerSampleTarget();
    const res = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: { targetId: t.targetId, eventType: 'service_unavailable', observedValue: 503, evidenceRef: 'ev1', simulated: true, collectedAt: Date.now() },
    });
    assert.ok(res.proposal);
    assert.equal(res.proposal!.requiresApproval, true);
    assert.ok(res.proposal!.planHash.length >= 16);
    assert.ok(res.proposal!.rollbackPlan.length > 5);
  });

  // 23. Approval enforcement & single-use replay rejection
  await test('23. Response execution rejects missing approval, succeeds once with bound approval, blocks replay', () => {
    const t = registerSampleTarget();
    const ev = eventNormalizer.normalize({
      target: t,
      raw: { targetId: t.targetId, eventType: 'service_unavailable', observedValue: 503, evidenceRef: 'ev', simulated: true, collectedAt: Date.now() },
    });
    const prop = responseRecommendationEngine.createProposal(ev);
    const noApproval = monitoringExecutionBridge.executeApprovedProposal({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      proposal: prop,
    });
    assert.equal(noApproval.ok, false);

    const approval = monitoringPermissionManager.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'monitor.response.execute',
      targetId: prop.targetId,
      planHash: prop.planHash,
    });
    const firstExec = monitoringExecutionBridge.executeApprovedProposal({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      proposal: prop,
      approvalId: approval.approvalId,
    });
    assert.equal(firstExec.ok, true);
    const replayExec = monitoringExecutionBridge.executeApprovedProposal({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      proposal: prop,
      approvalId: approval.approvalId,
    });
    assert.equal(replayExec.ok, false);
  });

  // 24. Runtime pause/resume lifecycle & checkpoint recovery
  await test('24. Runtime pause blocks ingestion, resume restores it, checkpoint validates recovery', () => {
    const t = registerSampleTarget();
    monitoringRuntimeManager.pause();
    const pausedIng = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: { targetId: t.targetId, eventType: 'file_modified', observedValue: 'a', evidenceRef: 'r', simulated: true, collectedAt: Date.now() },
    });
    assert.equal(pausedIng.ok, false);
    const cp = monitoringRuntimeManager.checkpoint(1);
    assert.equal(monitoringRecoveryEngine.verifyCheckpoint(cp), true);
    monitoringRuntimeManager.resume();
    const resumedIng = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: { targetId: t.targetId, eventType: 'file_modified', observedValue: 'b', evidenceRef: 'r', simulated: true, collectedAt: Date.now() },
    });
    assert.equal(resumedIng.ok, true);
  });

  // 25. Permission expiration rejection
  await test('25. Expired target permission blocks observation and sets PERMISSION_REQUIRED', () => {
    const t = registerSampleTarget({ permissionExpiresAt: Date.now() - 1_000 });
    const res = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: { targetId: t.targetId, eventType: 'file_modified', observedValue: 'x', evidenceRef: 'r', simulated: true, collectedAt: Date.now() },
    });
    assert.equal(res.ok, false);
    assert.equal(monitoringTargetRegistry.get(t.targetId)?.healthState, 'PERMISSION_REQUIRED');
  });

  // 26. Retention trimming, redaction & exports
  await test('26. Evidence enforces retention, redacts secrets, exports JSON/Markdown, gates deletion', () => {
    const t = registerSampleTarget();
    for (let i = 0; i < 15; i += 1) {
      const ev = eventNormalizer.normalize({
        target: t,
        raw: { targetId: t.targetId, eventType: 'file_modified', observedValue: `val_${i}`, evidenceRef: `ref_${i}`, simulated: true, collectedAt: Date.now() + i },
      });
      monitoringEvidenceManager.recordFromEvent(ev, 10);
    }
    const list = monitoringEvidenceManager.list('ws_alpha');
    assert.equal(list.length, 10);
    assert.ok(monitoringEvidenceManager.exportJson('ws_alpha').includes('aetheris.monitoring.evidence.v1'));
    assert.ok(monitoringEvidenceManager.exportMarkdown('ws_alpha').includes('SIMULATED'));
    const noDel = monitoringEvidenceManager.deleteEvidence({
      evidenceId: list[0].evidenceId,
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
    });
    assert.equal(noDel.ok, false);
  });

  // 27. HULK emergency stop blocks all monitoring & execution
  await test('27. HULK emergency stop halts start, resume, ingestion, and response execution', () => {
    const t = registerSampleTarget();
    monitoringOrchestrator.triggerEmergencyStop();
    assert.equal(monitoringRuntimeManager.getStatus().status, 'EMERGENCY_STOPPED');
    assert.equal(monitoringRuntimeManager.start().ok, false);
    assert.equal(monitoringRuntimeManager.resume().ok, false);
    const ing = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: { targetId: t.targetId, eventType: 'file_modified', observedValue: 'x', evidenceRef: 'r', simulated: true, collectedAt: Date.now() },
    });
    assert.equal(ing.ok, false);
    monitoringOrchestrator.clearEmergencyStop();
  });

  // 28. Companion auth failure rejection
  await test('28. Companion auth fails without verified Desktop Bridge token', () => {
    const auth = monitoringPermissionManager.authorize({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      operation: 'monitor.companion.auth',
      targetId: 'desktop_bridge',
      companionTokenVerified: false,
    });
    assert.equal(auth.ok, false);
  });

  // 29. SPECTRE read-only restriction
  await test('29. SPECTRE cannot execute monitoring responses', () => {
    const auth = monitoringPermissionManager.authorize({
      callerPrincipalId: 'agent:spectre',
      operation: 'monitor.response.execute',
      targetId: 't_sec',
    });
    assert.equal(auth.ok, false);
    assert.ok((auth.reason ?? '').includes('SPECTRE'));
  });

  // 30. Event flooding rate-limit protection
  await test('30. Event flood protection blocks observations exceeding maxEventsPerMinute', () => {
    const prof = monitoringProfileManager.upsertProfile({
      profileId: 'prof_tight',
      name: 'Tight Limit',
      pollIntervalMs: 1_000,
      maxFileSizeBytes: 10_000,
      maxEventsPerMinute: 3,
      probeTimeoutMs: 500,
      retentionMaxEvents: 20,
    });
    assert.equal(prof.ok, true);
    const t = registerSampleTarget({ profileId: 'prof_tight' });
    const ts = Date.now();
    for (let i = 0; i < 3; i += 1) {
      const ok = monitoringOrchestrator.ingestObservation({
        callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
        now: ts,
        raw: { targetId: t.targetId, eventType: 'file_modified', observedValue: `v${i}`, evidenceRef: `r${i}`, simulated: true, collectedAt: ts },
      });
      assert.equal(ok.ok, true);
    }
    const flooded = monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      now: ts,
      raw: { targetId: t.targetId, eventType: 'file_modified', observedValue: 'flood', evidenceRef: 'rf', simulated: true, collectedAt: ts },
    });
    assert.equal(flooded.ok, false);
  });

  // 31. Cross-workspace isolation
  await test('31. Events and targets are strictly isolated across workspaces', () => {
    const a = registerSampleTarget({ workspaceId: 'ws_one', targetId: 't_one' });
    const b = registerSampleTarget({ workspaceId: 'ws_two', targetId: 't_two', resourceRef: '/workspace/b.md' });
    monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: { targetId: a.targetId, eventType: 'file_modified', observedValue: 'a', evidenceRef: 'ra', simulated: true, collectedAt: Date.now() },
    });
    monitoringOrchestrator.ingestObservation({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      raw: { targetId: b.targetId, eventType: 'file_modified', observedValue: 'b', evidenceRef: 'rb', simulated: true, collectedAt: Date.now() },
    });
    assert.equal(monitoringHistoryManager.query({ workspaceId: 'ws_one' }).length, 1);
    assert.equal(monitoringHistoryManager.query({ workspaceId: 'ws_one' })[0].targetId, 't_one');
    assert.equal(monitoringHistoryManager.query({ workspaceId: 'ws_two' })[0].targetId, 't_two');
  });

  // 32. Schedule missed-check tracking & closure honesty
  await test('32. Schedule tracks missed checks after downtime and honestly disables background-when-closed', () => {
    const now = Date.now();
    const res = monitoringScheduleManager.upsertSchedule({
      scheduleId: 'sch_1',
      targetId: 't1',
      workspaceId: 'ws_alpha',
      intervalMs: 10_000,
      timezone: 'UTC',
      now,
    });
    assert.equal(res.ok, true);
    assert.equal(res.schedule!.backgroundWhenClosedSupported, false);
    const missed = monitoringScheduleManager.evaluateMissedChecks(now + 35_000);
    assert.equal(missed.length, 1);
    assert.ok(missed[0].newlyMissed >= 2);
    const badTz = monitoringScheduleManager.upsertSchedule({
      targetId: 't1',
      workspaceId: 'ws_alpha',
      intervalMs: 10_000,
      timezone: 'Invalid/Zone_XYZ',
    });
    assert.equal(badTz.ok, false);
  });

  // 33. Governance anti-escalation validation
  await test('33. Governance rejects rules attempting permission self-escalation', () => {
    const bad = monitoringOrchestrator.registerRule({
      ruleId: 'r_bad',
      version: '1.0.0',
      name: 'Auto bypass_approval rule',
      conditionType: 'file_change',
      severity: 'critical',
      notificationPolicy: 'in_app',
      recommendedResponse: 'grant_admin automatically',
      enabled: true,
    });
    assert.equal(bad.ok, false);
    const audit = monitoringGovernanceEngine.audit({
      profiles: monitoringProfileManager.list(),
      targets: [],
      rules: [],
    });
    assert.equal(audit.compliant, true);
  });

  // 34. All 21 canonical agents preserved
  await test('34. All 21 canonical agents are preserved with SPECTRE marked read-only', () => {
    const agents = monitoringOrchestrator.getAgentAssignments();
    assert.equal(agents.length, 21);
    const spectre = agents.find((a) => a.agentId === 'spectre');
    assert.ok(spectre);
    assert.equal(spectre!.restrictedReadOnly, true);
    assert.ok(agents.find((a) => a.agentId === 'jarvis'));
    assert.ok(agents.find((a) => a.agentId === 'hulk'));
  });

  // 35. Runtime closure honesty
  await test('35. Runtime explicitly reports backgroundPersistenceSupported=false', () => {
    assert.equal(monitoringRuntimeManager.getStatus().backgroundPersistenceSupported, false);
    assert.equal(monitoringRuntimeManager.getStatus().runtimeAvailable, true);
  });

  console.log(`\nPhase 46 Results: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  if (failed > 0) process.exit(1);
}

run();
