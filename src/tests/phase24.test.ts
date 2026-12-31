import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDesktopBridgeServer, type DesktopBridgeInstance } from '../../desktop-bridge/server.js';
import { DesktopBridgeClient } from '../core/desktop/desktopBridgeClient.js';
import {
  createDesktopMissionPlan,
  executeDesktopMissionPlan,
  triggerDesktopEmergencyStop,
  validateDesktopMissionDag,
} from '../core/desktop/desktopAgentIntegration.js';
import { securityGuard } from '../core/security.js';

async function apiJson(
  url: string,
  init: RequestInit = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const resp = await fetch(url, init);
  const body = (await resp.json()) as Record<string, unknown>;
  return { status: resp.status, body };
}

async function runTests() {
  let passed = 0;
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-p24-'));
  const outsideRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-p24-out-'));
  await fs.writeFile(path.join(outsideRoot, 'secret.txt'), 'OUTSIDE_SECRET', 'utf8');
  await fs.writeFile(path.join(tmpRoot, 'hello.txt'), 'Hello Aetheris Phase 24', 'utf8');

  // Create a symlink inside tmpRoot pointing outsideRoot to verify escape blocking
  const symlinkPath = path.join(tmpRoot, 'escape_link');
  await fs.symlink(path.join(outsideRoot, 'secret.txt'), symlinkPath).catch(() => {});

  const bridge: DesktopBridgeInstance = await createDesktopBridgeServer({
    port: 0,
    security: {
      pairingToken: 'test-pair-token-p24-secret',
      allowedOrigins: ['http://localhost:3000'],
      authorizedDirectories: [tmpRoot],
      enabledCapabilities: [
        'apps.discover',
        'apps.launch',
        'fs.list',
        'fs.read',
        'fs.write',
        'fs.mkdir',
        'fs.copy',
        'fs.move',
        'fs.stat',
        'terminal.execute',
        'desktop.window.read',
        'desktop.screenshot',
      ],
      sessionTtlMs: 60_000,
      rateLimitMaxRequests: 200,
    },
  });

  const client = new DesktopBridgeClient();
  client.setBaseUrl(bridge.url);

  async function test(name: string, fn: () => void | Promise<void>) {
    securityGuard.setEmergencyStop(false, 'Phase 24 test reset');
    bridge.policy.setEmergencyStop(false, 'test');
    await fn();
    console.log(`PASS: ${name}`);
    passed++;
  }

  try {
    // 1. Health endpoint & strict loopback binding
    await test('1. Health endpoint responds on 127.0.0.1 with protocol version and honest GUI capabilities', async () => {
      const health = await client.checkHealth();
      assert.ok(health);
      assert.equal(health.ok, true);
      assert.equal(health.protocolVersion, '1.0.0');
      assert.equal(bridge.host, '127.0.0.1');
      assert.ok(health.unsupportedInteractionOps.includes('desktop.screenshot'));
    });

    // 2. Origin validation (strict allowlist, never wildcard)
    await test('2. Rejects disallowed Origin headers and echoes exact allowed origin without wildcard', async () => {
      const denied = await apiJson(`${bridge.url}/v1/health`, {
        headers: { Origin: 'https://evil.example.com' },
      });
      assert.equal(denied.status, 403);
      assert.equal((denied.body.error as { code: string }).code, 'ORIGIN_DENIED');

      const okResp = await fetch(`${bridge.url}/v1/health`, {
        headers: { Origin: 'http://localhost:3000' },
      });
      assert.equal(okResp.status, 200);
      assert.equal(okResp.headers.get('access-control-allow-origin'), 'http://localhost:3000');
      assert.notEqual(okResp.headers.get('access-control-allow-origin'), '*');
    });

    // 3. Unauthorized requests rejected
    await test('3. Unauthenticated and bad-pairing requests are rejected with 401 and counted', async () => {
      const unauth = await apiJson(`${bridge.url}/v1/apps`);
      assert.equal(unauth.status, 401);
      assert.equal((unauth.body.error as { code: string }).code, 'AUTH_REQUIRED');

      const badPair = await client.pair('wrong-pairing-token');
      assert.equal(badPair.ok, false);
      assert.ok(bridge.policy.getFailedAuthCount() >= 2);
    });

    // 4. Bridge authentication & pairing via client
    await test('4. Valid pairing token issues in-memory Bearer session token', async () => {
      const pair = await client.pair('test-pair-token-p24-secret');
      assert.equal(pair.ok, true);
      assert.equal(client.getState().paired, true);
      assert.ok(client.getState().sessionId);
    });

    // 5. Session expiration check
    await test('5. Expired sessions are rejected with SESSION_EXPIRED', async () => {
      const shortBridge = await createDesktopBridgeServer({
        port: 0,
        security: {
          pairingToken: 'short-ttl-token',
          sessionTtlMs: 30,
        },
      });
      try {
        const pairRes = await apiJson(`${shortBridge.url}/v1/auth/session`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pairingToken: 'short-ttl-token' }),
        });
        const tok = (pairRes.body.data as { token: string }).token;
        await new Promise((r) => setTimeout(r, 60));
        const expired = await apiJson(`${shortBridge.url}/v1/apps`, {
          headers: { Authorization: `Bearer ${tok}` },
        });
        assert.equal(expired.status, 401);
        assert.equal((expired.body.error as { code: string }).code, 'SESSION_EXPIRED');
      } finally {
        await shortBridge.close();
      }
    });

    // 6. Application discovery
    await test('6. Application discovery returns real categorized installed apps', async () => {
      const res = await client.discoverApps();
      assert.equal(res.ok, true);
      assert.ok(res.data && res.data.apps.length > 0);
      assert.ok(res.data.apps.some((a) => a.available));
    });

    // 7. Application launch restrictions (arbitrary blocked, unapproved blocked, approved harmless allowed)
    await test('7. Blocks arbitrary and unapproved app launches; launches approved harmless app', async () => {
      const arbitrary = await client.launchApp('/bin/sh');
      assert.equal(arbitrary.ok, false);
      assert.equal(arbitrary.error?.code, 'APP_NOT_FOUND');

      const apps = client.getState().apps;
      const harmless = apps.find((a) => a.available && (a.id === 'posix_true' || a.id === 'posix_node' || a.id === 'win_notepad'));
      assert.ok(harmless, 'Expected at least one harmless available app');

      const unapproved = await client.launchApp(harmless.id);
      assert.equal(unapproved.ok, false);
      assert.equal(unapproved.error?.code, 'APP_NOT_APPROVED');

      await client.setAppApproval(harmless.id, true);
      const launched = await client.launchApp(harmless.id);
      assert.equal(launched.ok, true);
      await client.setAppApproval(harmless.id, false);
    });

    // 8. Path traversal & outside absolute path prevention
    await test('8. Blocks path traversal, null bytes, and paths outside authorized directories', async () => {
      const traversal = await client.readFile(`${tmpRoot}/../outside.txt`);
      assert.equal(traversal.ok, false);
      assert.equal(traversal.error?.code, 'PATH_DENIED');

      const outside = await client.readFile(path.join(outsideRoot, 'secret.txt'));
      assert.equal(outside.ok, false);
      assert.equal(outside.error?.code, 'PATH_DENIED');

      const nullByte = await client.readFile(`${tmpRoot}/hello.txt\0.png`);
      assert.equal(nullByte.ok, false);
    });

    // 9. Symlink escape blocking
    await test('9. Blocks symbolic links pointing outside authorized workspace directories', async () => {
      const hasLink = await fs.lstat(symlinkPath).then((s) => s.isSymbolicLink()).catch(() => false);
      if (hasLink) {
        const res = await client.readFile(symlinkPath);
        assert.equal(res.ok, false);
        assert.equal(res.error?.code, 'SYMLINK_BLOCKED');
      }
    });

    // 10. Real filesystem CRUD with no silent overwrite & approval-gated move
    await test('10. Filesystem list, read, stat, mkdir, write, copy, no-silent-overwrite, and approved move work cleanly', async () => {
      const listRes = await client.listDirectory(tmpRoot);
      assert.equal(listRes.ok, true);
      assert.ok(listRes.data!.entries.some((e) => e.name === 'hello.txt'));

      const readRes = await client.readFile(path.join(tmpRoot, 'hello.txt'));
      assert.equal(readRes.ok, true);
      assert.equal(readRes.data!.content, 'Hello Aetheris Phase 24');

      const subDir = path.join(tmpRoot, 'subproj');
      assert.equal((await client.makeDirectory(subDir)).ok, true);

      const fileA = path.join(subDir, 'note.txt');
      assert.equal((await client.writeFile(fileA, 'Initial text')).ok, true);

      // Overwrite without approval creates approval gate instead of silently overwriting
      const ov = await client.writeFile(fileA, 'Overwritten', true);
      assert.equal(ov.ok, true);
      assert.equal(ov.data?.approvalRequired, true);
      assert.equal((await client.readFile(fileA)).data!.content, 'Initial text');

      // Copy succeeds, duplicate copy blocked
      const fileB = path.join(subDir, 'note_copy.txt');
      assert.equal((await client.copyFile(fileA, fileB)).ok, true);
      const dupCopy = await client.copyFile(fileA, fileB);
      assert.equal(dupCopy.ok, false);
      assert.equal(dupCopy.error?.code, 'CONFLICT_EXISTS');

      // Move requires approval first
      const fileC = path.join(subDir, 'note_moved.txt');
      const moveReq = await client.moveFile(fileB, fileC);
      assert.equal(moveReq.ok, true);
      assert.equal(moveReq.data?.approvalRequired, true);
      const apprId = moveReq.data!.approval!.id;
      assert.equal((await client.resolveApproval(apprId, true)).ok, true);
      const moved = await client.moveFile(fileB, fileC, apprId);
      assert.equal(moved.ok, true);
      assert.equal(moved.data?.moved, true);
    });

    // 11. Terminal command allowlisting & argument validation
    await test('11. Blocks non-allowlisted shells and invalid arguments; executes allowlisted dry-run and real node_version', async () => {
      const shellAttempt = await client.executeTerminal({
        commandId: 'powershell',
        args: ['-Command', 'whoami'],
        cwd: tmpRoot,
      });
      assert.equal(shellAttempt.ok, false);
      assert.equal(shellAttempt.error?.code, 'COMMAND_NOT_ALLOWLISTED');

      const badArg = await client.executeTerminal({
        commandId: 'safe_print',
        args: ['hello; rm -rf /'],
        cwd: tmpRoot,
      });
      assert.equal(badArg.ok, false);
      assert.equal(badArg.error?.code, 'ARG_INVALID');

      const dry = await client.executeTerminal({
        commandId: 'safe_print',
        args: ['AetherisOK'],
        cwd: tmpRoot,
        dryRun: true,
      });
      assert.equal(dry.ok, true);
      assert.equal(dry.data?.dryRun, true);
      assert.ok(dry.data?.stdout.includes('DRY-RUN'));

      const real = await client.executeTerminal({
        commandId: 'node_version',
        args: [],
        cwd: tmpRoot,
      });
      assert.equal(real.ok, true);
      assert.equal(real.data?.exitCode, 0);
      assert.ok(real.data?.stdout.trim().startsWith('v'));
    });

    // 12. Approval gating on safe_print & output/timeout bounds
    await test('12. Approval-gated allowlisted command runs only after explicit approval', async () => {
      const req = await client.executeTerminal({
        commandId: 'safe_print',
        args: ['ApprovedRun'],
        cwd: tmpRoot,
      });
      assert.equal(req.ok, true);
      assert.equal(req.data?.approvalRequired, true);
      const apprId = req.data!.approval!.id;
      await client.resolveApproval(apprId, true);

      const exec = await client.executeTerminal({
        commandId: 'safe_print',
        args: ['ApprovedRun'],
        cwd: tmpRoot,
        approvalId: apprId,
      });
      assert.equal(exec.ok, true);
      assert.equal(exec.data?.exitCode, 0);
      assert.equal(exec.data?.stdout, 'ApprovedRun');
    });

    // 13. Unsupported platform desktop interaction operations honestly return NOT_SUPPORTED
    await test('13. Desktop GUI interaction probes honestly return NOT_SUPPORTED (HTTP 501)', async () => {
      const active = await client.probeInteractionOp('/v1/desktop/window/active');
      assert.equal(active.ok, false);
      assert.equal(active.error?.code, 'NOT_SUPPORTED');

      const shot = await client.probeInteractionOp('/v1/desktop/screenshot');
      assert.equal(shot.ok, false);
      assert.equal(shot.error?.code, 'NOT_SUPPORTED');
    });

    // 14. Permission revocation
    await test('14. Revoking a capability immediately blocks subsequent requests', async () => {
      await client.setCapability('fs.read', false);
      const blocked = await client.readFile(path.join(tmpRoot, 'hello.txt'));
      assert.equal(blocked.ok, false);
      assert.equal(blocked.error?.code, 'PERMISSION_DENIED');
      await client.setCapability('fs.read', true);
    });

    // 15. Desktop DAG Mission integration (dry-run, approval gating, cycle rejection, execution, cancellation)
    await test('15. Desktop DAG mission validates cycles, enforces approval, executes through existing agents, and supports cancellation', async () => {
      const badDag = validateDesktopMissionDag([
        { id: 'a', agentId: 'oracle', capability: 'fs.list', title: 'A', dependsOn: ['b'], params: {}, status: 'planned' },
        { id: 'b', agentId: 'oracle', capability: 'fs.read', title: 'B', dependsOn: ['a'], params: {}, status: 'planned' },
      ]);
      assert.equal(badDag.valid, false);

      const livePlan = createDesktopMissionPlan(
        'Inspect Workspace',
        [
          { id: 's1', agentId: 'athena', capability: 'apps.discover', title: 'Discover apps', dependsOn: [], params: {} },
          { id: 's2', agentId: 'oracle', capability: 'fs.list', title: 'List workspace', dependsOn: ['s1'], params: { path: tmpRoot } },
          { id: 's3', agentId: 'veronica', capability: 'fs.read', title: 'Read hello.txt', dependsOn: ['s2'], params: { path: path.join(tmpRoot, 'hello.txt') } },
        ],
        false
      );

      const unapproved = await executeDesktopMissionPlan(livePlan, { explicitApproval: false, client });
      assert.equal(unapproved.success, false);

      livePlan.steps.forEach((s) => (s.status = 'planned'));
      const approved = await executeDesktopMissionPlan(livePlan, { explicitApproval: true, client });
      assert.equal(approved.success, true);
      assert.ok(livePlan.steps.every((s) => s.status === 'completed'));

      // Cancellation check
      const cancelPlan = createDesktopMissionPlan(
        'Cancelled Mission',
        [{ id: 'c1', agentId: 'oracle', capability: 'fs.list', title: 'List', dependsOn: [], params: { path: tmpRoot } }],
        false
      );
      cancelPlan.cancelled = true;
      const cancelled = await executeDesktopMissionPlan(cancelPlan, { explicitApproval: true, client });
      assert.equal(cancelled.success, false);
      assert.equal(cancelPlan.steps[0].status, 'cancelled');
    });

    // 16. HULK emergency stop & audit logging
    await test('16. HULK emergency stop blocks bridge operations and records structured audit events', async () => {
      await triggerDesktopEmergencyStop(true, client);
      const stoppedRead = await client.readFile(path.join(tmpRoot, 'hello.txt'));
      assert.equal(stoppedRead.ok, false);
      assert.equal(stoppedRead.error?.code, 'EMERGENCY_STOPPED');

      await triggerDesktopEmergencyStop(false, client);
      const resumedRead = await client.readFile(path.join(tmpRoot, 'hello.txt'));
      assert.equal(resumedRead.ok, true);

      const events = client.getState().auditEvents;
      assert.ok(events.some((e) => e.action === 'emergency_stop_engaged'));
      assert.ok(events.some((e) => e.action === 'path_traversal_blocked'));
      assert.ok(events.some((e) => e.action === 'command_blocked'));
    });

    // 17. Complete bridge disconnect revokes session
    await test('17. Complete disconnect revokes session token immediately', async () => {
      await client.disconnect();
      assert.equal(client.getState().paired, false);
      const after = await client.readFile(path.join(tmpRoot, 'hello.txt'));
      assert.equal(after.ok, false);
      assert.equal(after.error?.code, 'AUTH_REQUIRED');
    });

    console.log(`\nALL PHASE 24 TESTS PASSED: ${passed}/17`);
  } finally {
    await bridge.close();
    await fs.rm(tmpRoot, { recursive: true, force: true });
    await fs.rm(outsideRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('PHASE 24 TEST FAILURE:', err);
  process.exit(1);
});
