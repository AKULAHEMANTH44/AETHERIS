import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createDesktopBridgeServer } from '../../desktop-bridge/server.js';
import { DesktopBridgeClient } from '../core/desktop/desktopBridgeClient.js';
import { ServiceRegistry } from '../core/runtime/serviceRegistry.js';
import { ServiceLifecycleEngine } from '../core/runtime/serviceLifecycleEngine.js';
import { PortManager } from '../core/runtime/portManager.js';
import { ServiceHealthMonitor } from '../core/runtime/serviceHealthMonitor.js';
import { RecoveryEngine } from '../core/runtime/recoveryEngine.js';
import { RuntimeLogger, redactSensitiveText } from '../core/runtime/runtimeLogger.js';
import { EnvironmentManager } from '../core/runtime/environmentManager.js';
import { ServiceOrchestrator } from '../core/runtime/serviceOrchestrator.js';
import { SUPPORTED_SERVICE_RUNTIMES } from '../core/runtime/runtimeTypes.js';
import { RUNTIME_ORCHESTRATION_AGENTS } from '../core/runtime/runtimeOrchestrationEngine.js';

function getFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
  });
}

async function waitFor(fn: () => Promise<boolean> | boolean, timeoutMs = 4000, stepMs = 80): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  return false;
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-p28-'));
  const svcDir = path.join(tmpRoot, 'http-svc');
  const crashDir = path.join(tmpRoot, 'crash-svc');
  await fs.mkdir(svcDir, { recursive: true });
  await fs.mkdir(crashDir, { recursive: true });

  const serverPort = await getFreeLoopbackPort();
  const freeProbePort = await getFreeLoopbackPort();

  // Real local loopback HTTP service with stdout secret lines to test redaction
  await fs.writeFile(
    path.join(svcDir, 'server.js'),
    [
      `const http = require('node:http');`,
      `const port = Number(process.env.PORT || ${serverPort});`,
      `const server = http.createServer((req, res) => {`,
      `  if (req.url === '/health') {`,
      `    res.writeHead(200, { 'Content-Type': 'application/json' });`,
      `    res.end(JSON.stringify({ ok: true }));`,
      `    return;`,
      `  }`,
      `  res.writeHead(404);`,
      `  res.end('not found');`,
      `});`,
      `server.listen(port, '127.0.0.1', () => {`,
      `  console.log('SERVICE_READY port=' + port);`,
      `  console.log('Authorization: Bearer super_secret_token_987654321');`,
      `  console.log('password=my_local_pass_42 api_key=key_abc1234567');`,
      `});`,
      `process.on('SIGTERM', () => { server.close(() => process.exit(0)); });`,
    ].join('\n')
  );

  // Real crashing Node.js service
  await fs.writeFile(
    path.join(crashDir, 'crash.js'),
    `console.error('FATAL_BOOT_FAILURE'); setTimeout(() => process.exit(1), 120);\n`
  );

  const bridge = await createDesktopBridgeServer({
    port: 0,
    security: {
      authorizedDirectories: [tmpRoot],
      enabledCapabilities: [
        'runtime.register',
        'runtime.start',
        'runtime.stop',
        'runtime.restart',
        'runtime.status',
        'runtime.logs',
        'runtime.health',
        'runtime.configure',
        'runtime.recover',
        'runtime.ports',
        'fs.list',
        'fs.read',
      ],
      rateLimitMaxRequests: 1000,
    },
  });

  const restrictedBridge = await createDesktopBridgeServer({
    port: 0,
    security: {
      authorizedDirectories: [tmpRoot],
      enabledCapabilities: ['runtime.status'],
      rateLimitMaxRequests: 1000,
    },
  });

  const client = new DesktopBridgeClient();
  client.setBaseUrl(bridge.url);

  const restrictedClient = new DesktopBridgeClient();
  restrictedClient.setBaseUrl(restrictedBridge.url);

  try {
    await test('1. Designated 10-agent integration roster matches architecture spec', () => {
      const ids = RUNTIME_ORCHESTRATION_AGENTS.map((a) => a.agentId);
      assert.equal(ids.length, 10);
      for (const expected of ['jarvis', 'zeus', 'gecko', 'steve', 'athena', 'veronica', 'oracle', 'banner', 'pepper', 'hulk']) {
        assert.ok(ids.includes(expected), `Missing agent ${expected}`);
      }
      assert.equal(SUPPORTED_SERVICE_RUNTIMES.length, 7);
    });

    await test('2. Service registry prevents duplicates and marks unsupported runtimes BLOCKED', () => {
      const reg = new ServiceRegistry();
      const ok1 = reg.register({
        serviceId: 'svc_api',
        name: 'Local API',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
        port: serverPort,
      });
      assert.equal(ok1.ok, true);

      const dupId = reg.register({
        serviceId: 'svc_api',
        name: 'Another Name',
        projectRoot: crashDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'crash.js', approved: true },
      });
      assert.equal(dupId.ok, false);

      const dupNameRoot = reg.register({
        name: 'local api',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
      });
      assert.equal(dupNameRoot.ok, false);

      const badRuntime = reg.register({
        serviceId: 'svc_unsupported',
        name: 'Java App',
        projectRoot: svcDir,
        runtimeType: 'unsupported',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: false },
      });
      assert.equal(badRuntime.ok, true);
      if (badRuntime.ok) {
        assert.equal(badRuntime.service.supported, false);
        assert.equal(badRuntime.service.state, 'BLOCKED');
      }
    });

    await test('3. Pair Desktop Bridge and reject unapproved or traversal startup requests', async () => {
      const paired = await client.pair(bridge.policy.pairingToken);
      assert.equal(paired.ok, true);

      // Missing startup.approved -> 403
      const unapproved = await client.startRuntimeService({
        serviceId: 'svc_unapproved',
        name: 'Unapproved API',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: false },
      });
      assert.equal(unapproved.ok, false);
      assert.equal(unapproved.error?.code, 'PERMISSION_DENIED');

      // Path traversal outside authorized workspace -> denied
      const traversal = await client.startRuntimeService({
        serviceId: 'svc_traversal',
        name: 'Traversal Test',
        projectRoot: path.join(tmpRoot, '..', '..', 'etc'),
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'passwd', approved: true },
      });
      assert.equal(traversal.ok, false);
      assert.equal(traversal.error?.code, 'PATH_DENIED');
    });

    await test('4. Capability enforcement denies runtime.start when disabled', async () => {
      const paired = await restrictedClient.pair(restrictedBridge.policy.pairingToken);
      assert.equal(paired.ok, true);

      const res = await restrictedClient.startRuntimeService({
        serviceId: 'svc_denied',
        name: 'Denied Service',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
      });
      assert.equal(res.ok, false);
      assert.equal(res.error?.code, 'PERMISSION_DENIED');
    });

    await test('5. Real Node.js HTTP service startup requires single-use approval and prevents duplicates', async () => {
      // First call without approvalId -> 202 approvalRequired
      const req1 = await client.startRuntimeService({
        serviceId: 'svc_http_real',
        name: 'Real HTTP Service',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: {
          commandProfile: 'node_entry',
          entryFile: 'server.js',
          port: serverPort,
          approved: true,
        },
      });
      assert.equal(req1.ok, true);
      assert.equal(req1.data?.approvalRequired, true);
      const approvalId = req1.data?.approval?.id;
      assert.ok(approvalId);

      // Approve once and start real OS child process
      await client.resolveApproval(approvalId!, true);
      const started = await client.startRuntimeService({
        serviceId: 'svc_http_real',
        name: 'Real HTTP Service',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: {
          commandProfile: 'node_entry',
          entryFile: 'server.js',
          port: serverPort,
          approved: true,
        },
        approvalId,
      });
      assert.equal(started.ok, true);
      assert.ok(started.data?.process?.pid && started.data.process.pid > 0);
      assert.equal(started.data?.process?.status, 'running');

      // Wait until HTTP server actually responds on loopback
      const ready = await waitFor(async () => {
        const h = await client.checkRuntimeHealth({
          serviceId: 'svc_http_real',
          type: 'http',
          port: serverPort,
          path: '/health',
          timeoutMs: 1000,
        });
        return Boolean(h.ok && h.data?.connectivityOk && h.data.httpStatus === 200);
      });
      assert.equal(ready, true, 'Real loopback HTTP health probe should succeed with 200');

      // Launching duplicate running service must fail with CONFLICT_EXISTS
      const freshReq = await client.startRuntimeService({
        serviceId: 'svc_http_real',
        name: 'Real HTTP Service',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', port: serverPort, approved: true },
      });
      assert.equal(freshReq.data?.approvalRequired, true);
      const a2 = freshReq.data!.approval!.id;
      await client.resolveApproval(a2, true);
      const dupStart = await client.startRuntimeService({
        serviceId: 'svc_http_real',
        name: 'Real HTTP Service',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', port: serverPort, approved: true },
        approvalId: a2,
      });
      assert.equal(dupStart.ok, false);
      assert.equal(dupStart.error?.code, 'CONFLICT_EXISTS');
    });

    await test('6. Real port probing, secret-redacted logs, pause/resume, and TCP health probe', async () => {
      // Occupied vs free port probe
      const portsRes = await client.probeRuntimePorts([serverPort, freeProbePort]);
      assert.equal(portsRes.ok, true);
      const pBusy = portsRes.data!.ports.find((p) => p.port === serverPort);
      const pFree = portsRes.data!.ports.find((p) => p.port === freeProbePort);
      assert.equal(pBusy?.available, false);
      assert.equal(pFree?.available, true);

      // TCP health probe succeeds
      const tcpRes = await client.checkRuntimeHealth({
        serviceId: 'svc_http_real',
        type: 'tcp',
        port: serverPort,
        timeoutMs: 1000,
      });
      assert.equal(tcpRes.ok, true);
      assert.equal(tcpRes.data?.processAlive, true);
      assert.equal(tcpRes.data?.connectivityOk, true);

      // Wait briefly for stdout capture & verify secret redaction
      const logsReady = await waitFor(async () => {
        const l = await client.getRuntimeLogs('svc_http_real', 100);
        return Boolean(l.ok && l.data && l.data.logs.length >= 2);
      });
      assert.equal(logsReady, true);
      const logsRes = await client.getRuntimeLogs('svc_http_real', 100);
      assert.equal(logsRes.ok, true);
      const combined = logsRes.data!.logs.map((e) => e.message).join('\n');
      assert.ok(combined.includes('SERVICE_READY'));
      assert.equal(combined.includes('super_secret_token_987654321'), false);
      assert.equal(combined.includes('my_local_pass_42'), false);
      assert.equal(combined.includes('key_abc1234567'), false);
      assert.ok(combined.includes('[REDACTED]'));

      // Pause & resume on POSIX
      if (process.platform !== 'win32') {
        const paused = await client.pauseRuntimeService('svc_http_real');
        assert.equal(paused.ok, true);
        const resumed = await client.resumeRuntimeService('svc_http_real');
        assert.equal(resumed.ok, true);
      }
    });

    await test('7. Controlled stop transitions health to UNAVAILABLE', async () => {
      const stopRes = await client.stopRuntimeService('svc_http_real');
      assert.equal(stopRes.ok, true);
      assert.equal(stopRes.data?.stopped, true);

      const healthAfter = await client.checkRuntimeHealth({
        serviceId: 'svc_http_real',
        type: 'http',
        port: serverPort,
        path: '/health',
        timeoutMs: 1000,
      });
      assert.equal(healthAfter.ok, true);
      assert.equal(healthAfter.data?.processAlive, false);
      assert.equal(healthAfter.data?.connectivityOk, false);
    });

    await test('8. Unexpected crash is honestly detected as crashed', async () => {
      const req = await client.startRuntimeService({
        serviceId: 'svc_crash',
        name: 'Crash Test Service',
        projectRoot: crashDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'crash.js', approved: true },
      });
      const aid = req.data!.approval!.id;
      await client.resolveApproval(aid, true);

      const started = await client.startRuntimeService({
        serviceId: 'svc_crash',
        name: 'Crash Test Service',
        projectRoot: crashDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'crash.js', approved: true },
        approvalId: aid,
      });
      assert.equal(started.ok, true);

      const crashed = await waitFor(async () => {
        const h = await client.checkRuntimeHealth({
          serviceId: 'svc_crash',
          type: 'process',
        });
        return Boolean(h.ok && h.data?.crashed && !h.data.processAlive);
      }, 4000);
      assert.equal(crashed, true, 'Unexpected non-zero exit must be reported as crashed');
    });

    await test('9. PortManager handles conflicts, fallback ports, and stale detection', () => {
      const pm = new PortManager();
      const a1 = pm.allocate({ serviceId: 's1', serviceName: 'Svc 1', preferredPort: 4100 });
      assert.equal(a1.ok, true);
      assert.equal(a1.ok && a1.allocation.port, 4100);

      // Conflict without fallback
      const conflict = pm.allocate({ serviceId: 's2', serviceName: 'Svc 2', preferredPort: 4100, allowFallback: false });
      assert.equal(conflict.ok, false);
      assert.equal(!conflict.ok && conflict.conflictOwner, 's1');

      // Fallback picks next available loopback port
      const fallback = pm.allocate({
        serviceId: 's2',
        serviceName: 'Svc 2',
        preferredPort: 4100,
        allowFallback: true,
        busyPorts: new Set([4101]),
      });
      assert.equal(fallback.ok, true);
      assert.equal(fallback.ok && fallback.usedFallback, true);
      assert.equal(fallback.ok && fallback.allocation.port, 4102);

      // Stale detection does not kill anything; only flags inactive owners
      const stale = pm.detectStale(new Set(['s1']));
      assert.equal(stale.length, 1);
      assert.equal(stale[0].serviceId, 's2');
      assert.equal(stale[0].stale, true);

      assert.equal(pm.releaseByService('s2'), 1);
      assert.equal(pm.getOwner(4102), undefined);
    });

    await test('10. RecoveryEngine enforces manual default, once limit, backoff, crash-loop, and emergency stop', () => {
      const reg = new ServiceRegistry();
      const rec = new RecoveryEngine();
      const r = reg.register({
        serviceId: 'svc_rec',
        name: 'Recoverable',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
      });
      assert.equal(r.ok, true);
      const svc = r.ok ? r.service : null;
      assert.ok(svc);

      // Manual default
      const manualPreview = rec.previewRecovery(svc!, { emergencyStopped: false });
      assert.equal(manualPreview.policyMode, 'manual');
      assert.equal(manualPreview.requiresApproval, true);

      // Emergency stop blocks everything
      const stoppedPreview = rec.previewRecovery(svc!, { emergencyStopped: true });
      assert.equal(stoppedPreview.allowed, false);
      assert.match(stoppedPreview.reason, /emergency stop/i);

      // Restart-once limit
      const onceSvc = {
        ...svc!,
        restartPolicy: { ...svc!.restartPolicy, mode: 'once' as const, maxAttempts: 3 },
        restartAttempts: 1,
      };
      assert.equal(rec.previewRecovery(onceSvc, { emergencyStopped: false }).allowed, false);

      // Bounded auto exponential backoff
      const autoSvc = {
        ...svc!,
        restartPolicy: { ...svc!.restartPolicy, mode: 'bounded_auto' as const, baseBackoffMs: 1000, maxAttempts: 3 },
        restartAttempts: 2,
      };
      const autoPreview = rec.previewRecovery(autoSvc, { emergencyStopped: false });
      assert.equal(autoPreview.allowed, true);
      assert.equal(autoPreview.recommendedDelayMs, 4000);

      // Crash-loop detection lock
      const now = Date.now();
      rec.recordCrash('svc_rec', now - 2000);
      rec.recordCrash('svc_rec', now - 1000);
      rec.recordCrash('svc_rec', now);
      const loopPreview = rec.previewRecovery(autoSvc, { emergencyStopped: false, now });
      assert.equal(loopPreview.crashLoopDetected, true);
      assert.equal(loopPreview.allowed, false);
    });

    await test('11. EnvironmentManager validates keys, masks secrets, and enforces approval gate', () => {
      const envMgr = new EnvironmentManager();
      const unapproved = envMgr.upsertProfile({
        serviceId: 's1',
        name: 'default',
        variables: [{ key: 'PORT', value: '3000', isSecret: false, required: true }],
        approved: false,
      });
      assert.equal(unapproved.ok, false);

      const invalidKey = envMgr.upsertProfile({
        serviceId: 's1',
        name: 'default',
        variables: [{ key: 'bad-key!', value: 'x', isSecret: false, required: false }],
        approved: true,
      });
      assert.equal(invalidKey.ok, false);

      const ok = envMgr.upsertProfile({
        serviceId: 's1',
        name: 'default',
        variables: [
          { key: 'PORT', value: '4500', isSecret: false, required: true },
          { key: 'API_TOKEN', value: 'very_private_env_secret_123', isSecret: false, required: true },
        ],
        approved: true,
      });
      assert.equal(ok.ok, true);
      if (ok.ok) {
        const maskedToken = ok.profile.variables.find((v) => v.key === 'API_TOKEN');
        assert.equal(maskedToken?.isSecret, true);
        assert.equal(maskedToken?.value, '••••••••');
        const report = envMgr.validate(ok.profile.profileId, ['PORT', 'MISSING_REQUIRED_VAR']);
        assert.equal(report.valid, false);
        assert.deepEqual(report.missingRequiredKeys, ['MISSING_REQUIRED_VAR']);
      }
      const overlay = envMgr.buildRuntimeOverlay('s1', 'default');
      assert.equal(overlay.API_TOKEN, 'very_private_env_secret_123');
    });

    await test('12. RuntimeLogger redacts sensitive values and supports filtering/export', () => {
      const logger = new RuntimeLogger(50);
      logger.registerSecretValue('custom_runtime_secret_xyz');
      const e = logger.append({
        serviceId: 'svc_log',
        stream: 'stdout',
        level: 'info',
        message: 'Using Bearer tok_abc123456789 and secret=custom_runtime_secret_xyz',
      });
      assert.ok(e.redactedCount >= 2);
      assert.equal(e.message.includes('tok_abc123456789'), false);
      assert.equal(e.message.includes('custom_runtime_secret_xyz'), false);

      const direct = redactSensitiveText('cookie=sess_999888777');
      assert.equal(direct.text.includes('sess_999888777'), false);
      assert.ok(direct.redactedCount >= 1);

      const exported = logger.exportText('svc_log');
      assert.ok(exported.includes('[svc_log]'));
      assert.equal(logger.query({ serviceId: 'svc_log', search: 'REDACTED' }).length, 1);
    });

    await test('13. ServiceOrchestrator reuses Phase 16 DAG validator for ordering, cycles, and partial failure', async () => {
      const reg = new ServiceRegistry();
      const orch = new ServiceOrchestrator(reg);
      reg.register({
        serviceId: 'db',
        name: 'DB Service',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
      });
      reg.register({
        serviceId: 'api',
        name: 'API Service',
        projectRoot: svcDir,
        runtimeType: 'express',
        dependencies: ['db'],
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
      });
      reg.register({
        serviceId: 'web',
        name: 'Web Service',
        projectRoot: svcDir,
        runtimeType: 'vite',
        dependencies: ['api'],
        startup: { commandProfile: 'vite_dev', entryFile: 'vite.config.ts', approved: true },
      });

      const plan = orch.buildPlan(['web', 'api', 'db']);
      assert.equal(plan.valid, true);
      assert.deepEqual(plan.startupOrder, ['db', 'api', 'web']);
      assert.deepEqual(plan.shutdownOrder, ['web', 'api', 'db']);

      // Partial failure halts dependents
      const startedOrder: string[] = [];
      const partial = await orch.startGroup(['web', 'api', 'db'], async (id) => {
        startedOrder.push(id);
        if (id === 'api') return { ok: false, error: 'Simulated API boot failure' };
        return { ok: true };
      });
      assert.equal(partial.ok, false);
      assert.deepEqual(startedOrder, ['db', 'api']);
      assert.equal(partial.failed[0].serviceId, 'api');

      // Reversed shutdown
      const stoppedOrder: string[] = [];
      await orch.stopGroup(['web', 'api', 'db'], async (id) => {
        stoppedOrder.push(id);
        return true;
      });
      assert.deepEqual(stoppedOrder, ['web', 'api', 'db']);

      // Circular dependency rejected with cyclePath
      const cycleReg = new ServiceRegistry();
      const cycleOrch = new ServiceOrchestrator(cycleReg);
      cycleReg.register({
        serviceId: 'a',
        name: 'A',
        projectRoot: svcDir,
        runtimeType: 'node',
        dependencies: ['b'],
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
      });
      cycleReg.register({
        serviceId: 'b',
        name: 'B',
        projectRoot: svcDir,
        runtimeType: 'node',
        dependencies: ['a'],
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
      });
      const cyclePlan = cycleOrch.buildPlan(['a', 'b']);
      assert.equal(cyclePlan.valid, false);
      assert.ok(cyclePlan.cyclePath && cyclePlan.cyclePath.length >= 2);
    });

    await test('14. Lifecycle restart recovery resets active services to INTERRUPTED', () => {
      const reg = new ServiceRegistry();
      const pm = new PortManager();
      const logger = new RuntimeLogger();
      const envMgr = new EnvironmentManager();
      const healthMon = new ServiceHealthMonitor();
      const rec = new RecoveryEngine();
      const lc = new ServiceLifecycleEngine(reg, pm, logger, envMgr, healthMon, rec);

      reg.register({
        serviceId: 'svc_active',
        name: 'Active Svc',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
        port: 4999,
      });
      const val = lc.validateForStartup('svc_active', { availableRuntimes: new Set(['node']) });
      assert.equal(val.ready, true);
      lc.markStarting('svc_active');
      lc.markRunning('svc_active', 'proc_1', 12345);
      assert.equal(reg.get('svc_active')?.state, 'RUNNING');

      const recovered = lc.recoverAfterRestart();
      assert.deepEqual(recovered, ['svc_active']);
      assert.equal(reg.get('svc_active')?.state, 'INTERRUPTED');
      assert.equal(reg.get('svc_active')?.health, 'UNKNOWN');
      assert.equal(pm.getOwner(4999), undefined);
    });

    await test('15. HULK emergency stop halts running managed process', async () => {
      const req = await client.startRuntimeService({
        serviceId: 'svc_hulk_target',
        name: 'Hulk Target',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', port: serverPort, approved: true },
      });
      const aid = req.data!.approval!.id;
      await client.resolveApproval(aid, true);
      const started = await client.startRuntimeService({
        serviceId: 'svc_hulk_target',
        name: 'Hulk Target',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', port: serverPort, approved: true },
        approvalId: aid,
      });
      assert.equal(started.ok, true);

      // Trigger emergency stop via real bridge /v1/emergency-stop endpoint
      await client.setEmergencyStop(true);
      const stopped = await waitFor(async () => {
        const st = await client.getRuntimeStatus();
        const item = st.data?.processes.find((p) => p.serviceId === 'svc_hulk_target');
        return Boolean(item && item.status !== 'running' && item.status !== 'starting');
      }, 4000);
      assert.equal(stopped, true, 'Emergency stop must halt active managed process');

      // Starting while halted must be rejected
      const blocked = await client.startRuntimeService({
        serviceId: 'svc_blocked_by_hulk',
        name: 'Blocked',
        projectRoot: svcDir,
        runtimeType: 'node',
        startup: { commandProfile: 'node_entry', entryFile: 'server.js', approved: true },
      });
      assert.equal(blocked.ok, false);
      assert.equal(blocked.error?.code, 'EMERGENCY_STOPPED');
      await client.setEmergencyStop(false);
    });

    console.log(`\nPhase 28 tests passed: ${passed}/15`);
  } finally {
    await bridge.close();
    await restrictedBridge.close();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('Phase 28 test suite FAILED:', err);
  process.exit(1);
});
