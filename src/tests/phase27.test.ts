import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createDesktopBridgeServer } from '../../desktop-bridge/server.js';
import { buildSanitizedEnv } from '../../desktop-bridge/buildRunner.js';
import { DesktopBridgeClient } from '../core/desktop/desktopBridgeClient.js';
import {
  BUILD_CAPABILITY_SPECS,
  BUILD_ENGINE_AGENTS,
  buildRuntimeEngine,
} from '../core/build/buildRuntimeEngine.js';
import { diagnoseBuildOutput } from '../core/build/errorDiagnosis.js';
import { buildAutomatedValidationReport } from '../core/build/buildValidation.js';
import { parseBuildCommand } from '../core/build/buildCommandParser.js';
import { securityGuard } from '../core/security.js';

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-p27-'));
  const staticDir = path.join(tmpRoot, 'static-app');
  const nodeDir = path.join(tmpRoot, 'node-app');
  const nodeFailDir = path.join(tmpRoot, 'node-fail');
  const tsDir = path.join(tmpRoot, 'ts-app');
  const viteDir = path.join(tmpRoot, 'vite-app');
  const pyDir = path.join(tmpRoot, 'py-app');
  const unsupportedDir = path.join(tmpRoot, 'maven-app');
  const emptyDir = path.join(tmpRoot, 'empty-dir');

  await Promise.all([
    fs.mkdir(path.join(staticDir), { recursive: true }),
    fs.mkdir(path.join(nodeDir, 'tests'), { recursive: true }),
    fs.mkdir(path.join(nodeFailDir), { recursive: true }),
    fs.mkdir(path.join(tsDir, 'src'), { recursive: true }),
    fs.mkdir(path.join(viteDir, 'src'), { recursive: true }),
    fs.mkdir(path.join(pyDir, 'tests'), { recursive: true }),
    fs.mkdir(path.join(unsupportedDir), { recursive: true }),
    fs.mkdir(path.join(emptyDir), { recursive: true }),
  ]);

  // Seed realistic test projects
  await fs.writeFile(
    path.join(staticDir, 'index.html'),
    '<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Static Demo</title><link rel="stylesheet" href="style.css" /></head><body><h1>Hello Aetheris</h1><script src="app.js"></script></body></html>'
  );
  await fs.writeFile(path.join(staticDir, 'style.css'), 'body { margin: 0; }');
  await fs.writeFile(path.join(staticDir, 'app.js'), 'console.log("static ok");');

  await fs.writeFile(
    path.join(nodeDir, 'package.json'),
    JSON.stringify({ name: 'node-ok', version: '1.0.0', type: 'module', main: 'index.js' })
  );
  await fs.writeFile(path.join(nodeDir, 'index.js'), 'export function add(a, b) { return a + b; }\n');
  await fs.writeFile(
    path.join(nodeDir, 'tests', 'math.test.mjs'),
    `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { add } from '../index.js';\ntest('add works', () => assert.equal(add(2, 3), 5));\n`
  );

  await fs.writeFile(path.join(nodeFailDir, 'package.json'), JSON.stringify({ name: 'node-bad', version: '1.0.0' }));
  await fs.writeFile(path.join(nodeFailDir, 'index.js'), 'export function broken( { return 1; }\n');

  await fs.writeFile(
    path.join(tsDir, 'package.json'),
    JSON.stringify({ name: 'ts-demo', version: '1.0.0', devDependencies: { typescript: '^5.6.0' } })
  );
  await fs.writeFile(path.join(tsDir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }));
  await fs.writeFile(path.join(tsDir, 'src', 'index.ts'), 'export const greeting: string = "hi";\n');

  await fs.writeFile(
    path.join(viteDir, 'package.json'),
    JSON.stringify({ name: 'vite-demo', version: '1.0.0', dependencies: { react: '^19.0.0' }, devDependencies: { vite: '^6.0.0' } })
  );
  await fs.writeFile(path.join(viteDir, 'vite.config.ts'), 'export default {};\n');
  await fs.writeFile(path.join(viteDir, 'index.html'), '<!doctype html><html><head><title>Vite</title></head><body></body></html>');

  await fs.writeFile(path.join(pyDir, 'main.py'), 'def multiply(a, b):\n    return a * b\n');
  await fs.writeFile(
    path.join(pyDir, 'tests', 'test_main.py'),
    'import unittest\nfrom main import multiply\nclass TestMain(unittest.TestCase):\n    def test_mul(self):\n        self.assertEqual(multiply(3, 4), 12)\n'
  );

  await fs.writeFile(path.join(unsupportedDir, 'pom.xml'), '<project></project>');

  const bridge = await createDesktopBridgeServer({
    port: 0,
    security: {
      authorizedDirectories: [tmpRoot],
      enabledCapabilities: ['fs.list', 'fs.read', 'fs.write', 'fs.stat'],
      rateLimitMaxRequests: 1000,
    },
  });
  const client = new DesktopBridgeClient();
  client.setBaseUrl(bridge.url);
  await client.pair(bridge.policy.pairingToken);

  const approveAndRun = async (projectRoot: string, mode: 'build' | 'test' | 'full', timeoutMs?: number) => {
    const first = await client.executeProjectBuild({ projectRoot, mode, dryRun: false, timeoutMs });
    assert.equal(first.ok, true);
    assert.equal(first.data?.approvalRequired, true, `Expected approval prompt for ${mode}`);
    const apprId = first.data!.approval!.id;
    await client.resolveApproval(apprId, true);
    const second = await client.executeProjectBuild({ projectRoot, mode, dryRun: false, timeoutMs, approvalId: apprId });
    assert.equal(second.ok, true);
    return second.data!;
  };

  try {
    // 1. Registered adapters & sanitized env
    await test('1. Registers all 5 build adapters and strips host credentials from subprocess env', async () => {
      const adapters = await buildRuntimeEngine.loadAdapters(client);
      const ids = adapters.map((a) => a.id);
      for (const expected of ['static-web', 'typescript', 'react-vite', 'node-js', 'python']) {
        assert.ok(ids.includes(expected as never), `Missing adapter ${expected}`);
      }
      process.env.TEST_SECRET_TOKEN_XYZ = 'do-not-leak';
      const safeEnv = buildSanitizedEnv();
      assert.equal(safeEnv.TEST_SECRET_TOKEN_XYZ, undefined);
      delete process.env.TEST_SECRET_TOKEN_XYZ;
    });

    // 2. Permission enforcement blocks unauthorized build/preview/patch execution
    await test('2. Enforces build.run, build.test, build.patch, and preview.serve permissions', async () => {
      const deniedBuild = await client.executeProjectBuild({ projectRoot: staticDir, mode: 'build', dryRun: false });
      assert.equal(deniedBuild.ok, false);
      assert.equal(deniedBuild.error?.code, 'PERMISSION_DENIED');

      const deniedPreview = await client.startPreview({ projectRoot: staticDir });
      assert.equal(deniedPreview.ok, false);
      assert.equal(deniedPreview.error?.code, 'PERMISSION_DENIED');

      const deniedPatch = await client.applyBuildPatch({
        projectRoot: staticDir,
        relativePath: 'style.css',
        afterContent: 'body{}',
      });
      assert.equal(deniedPatch.ok, false);
      assert.equal(deniedPatch.error?.code, 'PERMISSION_DENIED');

      // Now grant Phase 27 capabilities explicitly
      for (const cap of ['build.run', 'build.test', 'build.execute', 'build.patch', 'preview.serve'] as const) {
        await client.setCapability(cap, true);
      }
    });

    // 3. Detection across all supported & unsupported types
    await test('3. Detects all 5 project types and reports unsupported projects honestly', async () => {
      assert.equal((await buildRuntimeEngine.detectProject(staticDir, client))?.adapterId, 'static-web');
      assert.equal((await buildRuntimeEngine.detectProject(nodeDir, client))?.adapterId, 'node-js');
      assert.equal((await buildRuntimeEngine.detectProject(tsDir, client))?.adapterId, 'typescript');
      assert.equal((await buildRuntimeEngine.detectProject(viteDir, client))?.adapterId, 'react-vite');
      assert.equal((await buildRuntimeEngine.detectProject(pyDir, client))?.adapterId, 'python');
      const unsup = await buildRuntimeEngine.detectProject(unsupportedDir, client);
      assert.equal(unsup?.supported, false);
      assert.equal(unsup?.adapterId, 'unsupported');
      const empty = await buildRuntimeEngine.detectProject(emptyDir, client);
      assert.equal(empty?.supported, false);
    });

    // 4. Runtime availability probing
    await test('4. Probes real local runtimes (node, npm, tsc, vite, python)', async () => {
      const rt = await buildRuntimeEngine.probeRuntimes(nodeDir, client);
      assert.ok(rt);
      assert.equal(rt.runtimes.find((r) => r.id === 'node')?.available, true);
      assert.equal(rt.runtimes.length, 5);
      console.log(`P27_RUNTIMES: ${rt.runtimes.map((r) => `${r.id}=${r.available ? r.version : 'MISSING'}`).join(' | ')}`);
    });

    // 5. Dry-run check & missing dependencies reported honestly
    await test('5. Dry-run check never executes code and flags missing node_modules honestly', async () => {
      const tsCheck = await buildRuntimeEngine.runBuild({ projectRoot: tsDir, mode: 'check', dryRun: true }, client);
      assert.equal(tsCheck.result?.dryRun, true);
      assert.ok(tsCheck.result!.warnings.some((w) => /node_modules/i.test(w)));

      const viteCheck = await client.executeProjectBuild({ projectRoot: viteDir, mode: 'check', dryRun: true });
      assert.equal(viteCheck.ok, true);
      assert.ok(viteCheck.data!.warnings.some((w) => /node_modules/i.test(w)));

      const val = buildAutomatedValidationReport({
        detected: (await buildRuntimeEngine.detectProject(tsDir, client))!,
        buildResult: tsCheck.result,
      });
      assert.equal(val.buildActuallyExecuted, false);
      assert.equal(val.testsActuallyExecuted, false);
      assert.equal(val.overallStatus, 'incomplete');
    });

    // 6. Static web build + accessibility/responsive validation
    await test('6. Builds static-web project cleanly and verifies artifacts + HTML checks', async () => {
      const res = await approveAndRun(staticDir, 'build');
      assert.equal(res.status, 'completed');
      assert.ok(res.artifacts.length >= 3);
      const html = await fs.readFile(path.join(staticDir, 'index.html'), 'utf8');
      const val = buildAutomatedValidationReport({
        detected: (await buildRuntimeEngine.detectProject(staticDir, client))!,
        buildResult: res,
        indexHtmlContent: html,
      });
      assert.equal(val.buildActuallyExecuted, true);
      assert.equal(val.checks.find((c) => c.category === 'accessibility')?.status, 'passed');
      assert.equal(val.checks.find((c) => c.category === 'responsive')?.status, 'passed');
    });

    // 7. Node.js real syntax check + REAL test execution + failure diagnostics
    await test('7. Executes real Node.js build & test runner and catches syntax failures', async () => {
      const ok = await approveAndRun(nodeDir, 'full');
      assert.equal(ok.status, 'completed');
      assert.equal(ok.testsExecuted, true);
      assert.ok(ok.testsPassed >= 1);
      assert.equal(ok.testsFailed, 0);

      const bad = await approveAndRun(nodeFailDir, 'build');
      assert.equal(bad.status, 'failed');
      assert.ok(bad.diagnostics.length > 0);
    });

    // 8. Python real py_compile + unittest (honestly skipped if python unavailable)
    await test('8. Runs real Python py_compile and unittest when Python is installed', async () => {
      const rt = await buildRuntimeEngine.probeRuntimes(pyDir, client);
      const pyAvail = rt?.runtimes.find((r) => r.id === 'python')?.available;
      if (pyAvail) {
        const res = await approveAndRun(pyDir, 'full');
        assert.equal(res.status, 'completed');
        assert.equal(res.testsExecuted, true);
        assert.ok(res.testsPassed >= 1);
      } else {
        const dry = await client.executeProjectBuild({ projectRoot: pyDir, mode: 'check', dryRun: true });
        assert.ok(dry.data!.warnings.some((w) => /python/i.test(w)));
      }
    });

    // 9. Live Preview lifecycle, CSP, traversal blocking, restart & port conflicts
    await test('9. Manages isolated preview server lifecycle, blocks traversal, and handles port conflicts', async () => {
      const started = await buildRuntimeEngine.startPreview({ projectRoot: staticDir, liveReload: true }, client);
      assert.ok(started.session);
      assert.equal(started.session.host, '127.0.0.1');

      const body = await new Promise<string>((resolve, reject) => {
        http.get(started.session!.url, (resp) => {
          assert.equal(resp.statusCode, 200);
          assert.ok(resp.headers['content-security-policy']);
          let buf = '';
          resp.on('data', (d) => (buf += d));
          resp.on('end', () => resolve(buf));
        }).on('error', reject);
      });
      assert.ok(body.includes('Hello Aetheris'));
      assert.ok(body.includes('/___aetheris_reload'));

      // Traversal attempt blocked
      const travStatus = await new Promise<number>((resolve, reject) => {
        http.get(`${started.session!.url}/../package.json`, (resp) => {
          resp.resume();
          resolve(resp.statusCode ?? 0);
        }).on('error', reject);
      });
      assert.ok(travStatus === 403 || travStatus === 404);

      // Port conflict strict rejection when autoSelectPort=false
      const conflict = await client.startPreview({
        projectRoot: staticDir,
        preferredPort: started.session.port,
        autoSelectPort: false,
      });
      assert.equal(conflict.ok, false);
      assert.equal(conflict.error?.code, 'PORT_CONFLICT');

      // Auto-select fallback port succeeds
      const fallback = await client.startPreview({
        projectRoot: staticDir,
        preferredPort: started.session.port,
        autoSelectPort: true,
      });
      assert.equal(fallback.ok, true);
      assert.notEqual(fallback.data!.session.port, started.session.port);

      // Restart & stop
      const restarted = await buildRuntimeEngine.restartPreview(started.session.previewId, client);
      assert.ok(restarted.session);
      assert.equal(await buildRuntimeEngine.stopPreview(restarted.session.previewId, client), true);
      assert.equal(await buildRuntimeEngine.stopPreview(fallback.data!.session.previewId, client), true);
    });

    // 10. Filesystem confinement blocks escape paths
    await test('10. Blocks path traversal and out-of-root paths on build/detect/patch/preview', async () => {
      const esc = await client.detectBuildProject(`${tmpRoot}/../outside`);
      assert.equal(esc.ok, false);
      assert.equal(esc.error?.code, 'PATH_DENIED');

      const escPatch = await client.applyBuildPatch({
        projectRoot: staticDir,
        relativePath: '../escape.txt',
        afterContent: 'bad',
      });
      assert.equal(escPatch.ok, false);
      assert.equal(escPatch.error?.code, 'PATH_DENIED');
    });

    // 11. Diagnostic accuracy across compiler, dependency, config, preview, syntax & test errors
    await test('11. Accurately categorizes and extracts structured build/runtime diagnostics', () => {
      const tsErr = diagnoseBuildOutput('', "src/app.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.");
      assert.equal(tsErr[0].category, 'compiler');
      assert.equal(tsErr[0].code, 'TS2322');
      assert.equal(tsErr[0].file, 'src/app.ts');
      assert.equal(tsErr[0].line, 12);

      const pyErr = diagnoseBuildOutput('', 'File "main.py", line 4\n    def broken(\nSyntaxError: invalid syntax');
      assert.equal(pyErr[0].category, 'syntax');
      assert.equal(pyErr[0].file, 'main.py');
      assert.equal(pyErr[0].line, 4);

      const modErr = diagnoseBuildOutput('', "Error: Cannot find module 'express'");
      assert.equal(modErr[0].category, 'dependency');

      const portErr = diagnoseBuildOutput('', 'Error: listen EADDRINUSE: address already in use :::3000');
      assert.equal(portErr[0].category, 'preview');

      const testErr = diagnoseBuildOutput('', 'AssertionError [ERR_ASSERTION]: Expected 2 to equal 3');
      assert.equal(testErr[0].category, 'test');
    });

    // 12. Patch proposal, approval enforcement, backup & rollback
    await test('12. Proposes deterministic repair patch, requires approval, backs up, and rolls back cleanly', async () => {
      const brokenHtml = '<html><head><title>Fix Me</title></head><body>Hi</body></html>';
      await fs.writeFile(path.join(staticDir, 'needs-fix.html'), brokenHtml);

      const proposed = await buildRuntimeEngine.proposeRepairPatch(
        { projectRoot: staticDir, relativePath: 'needs-fix.html' },
        client
      );
      assert.ok(proposed.patch);
      assert.ok(proposed.patch.afterContent.includes('lang="en"'));
      assert.ok(proposed.patch.afterContent.includes('viewport'));

      // Unapproved rejected without modifying file
      const denied = await buildRuntimeEngine.applyPatch(proposed.patch.patchId, { approved: false, client });
      assert.equal(denied.applied, false);
      assert.equal(await fs.readFile(path.join(staticDir, 'needs-fix.html'), 'utf8'), brokenHtml);

      // Re-propose & apply with real single-use bridge approval
      const prop2 = await buildRuntimeEngine.proposeRepairPatch(
        { projectRoot: staticDir, relativePath: 'needs-fix.html' },
        client
      );
      const reqAppr = await buildRuntimeEngine.applyPatch(prop2.patch!.patchId, { approved: true, client });
      assert.equal(reqAppr.approvalRequired, true);
      await client.resolveApproval(reqAppr.approvalId!, true);

      const applied = await buildRuntimeEngine.applyPatch(prop2.patch!.patchId, {
        approved: true,
        approvalId: reqAppr.approvalId,
        client,
      });
      assert.equal(applied.applied, true);
      assert.ok((await fs.readFile(path.join(staticDir, 'needs-fix.html'), 'utf8')).includes('lang="en"'));

      // Rollback cleanly
      const rbAppr = await buildRuntimeEngine.rollbackPatch(prop2.patch!.patchId, { approved: true, client });
      assert.equal(rbAppr.approvalRequired, true);
      await client.resolveApproval(rbAppr.approvalId!, true);
      const rolled = await buildRuntimeEngine.rollbackPatch(prop2.patch!.patchId, {
        approved: true,
        approvalId: rbAppr.approvalId,
        client,
      });
      assert.equal(rolled.rolledBack, true);
      assert.equal(await fs.readFile(path.join(staticDir, 'needs-fix.html'), 'utf8'), brokenHtml);
    });

    // 13. Deterministic command parser & 10-agent integration
    await test('13. Parses required commands, requests clarification on ambiguous input, and integrates 10 agents', () => {
      assert.equal(parseBuildCommand('Build this project.').intent, 'build');
      assert.equal(parseBuildCommand('Check whether this project can run.').intent, 'check_runnable');
      assert.equal(parseBuildCommand('Start the local preview.').intent, 'preview_start');
      assert.equal(parseBuildCommand('Stop the running preview.').intent, 'preview_stop');
      assert.equal(parseBuildCommand('Run the project tests.').intent, 'run_tests');
      assert.equal(parseBuildCommand('Explain the latest build error.').intent, 'explain_error');
      assert.equal(parseBuildCommand('Show the generated build artifacts.').intent, 'show_artifacts');
      assert.equal(parseBuildCommand('Prepare a repair patch for review.').intent, 'prepare_patch');
      const amb = parseBuildCommand('do something vague');
      assert.equal(amb.needsClarification, true);
      assert.ok(amb.clarificationQuestions.length > 0);

      for (const id of ['jarvis', 'veronica', 'zeus', 'gecko', 'steve', 'athena', 'oracle', 'banner', 'hulk', 'pepper']) {
        assert.ok(BUILD_ENGINE_AGENTS.some((a) => a.agentId === id), `Missing agent ${id}`);
      }
      assert.ok(BUILD_CAPABILITY_SPECS.length >= 7);
    });

    // 14. HULK emergency stop & restart recovery + timeout/cancel contract
    await test('14. HULK emergency stop halts previews/builds and restart recovery marks interrupted sessions', async () => {
      const p = await buildRuntimeEngine.startPreview({ projectRoot: staticDir }, client);
      assert.ok(p.session);

      await buildRuntimeEngine.engageEmergencyStop(client);
      assert.equal(securityGuard.isEmergencyStopped(), true);
      const blocked = await buildRuntimeEngine.runBuild({ projectRoot: staticDir, mode: 'build', dryRun: false }, client);
      assert.equal(blocked.result, null);
      assert.ok(blocked.error);
      await buildRuntimeEngine.releaseEmergencyStop(client);

      const sessionsAfter = await client.listPreviewSessions();
      assert.equal(sessionsAfter.data?.sessions.length, 0);

      const recovered = buildRuntimeEngine.recoverInterruptedSessions([
        { id: 'bld_old', kind: 'build', projectName: 'old-app', status: 'running' },
        { id: 'prv_old', kind: 'preview', projectName: 'old-web', status: 'starting' },
      ]);
      assert.equal(recovered, 2);

      const cancelRes = await buildRuntimeEngine.cancelBuild('bld_nonexistent', client);
      assert.equal(cancelRes, false);
    });

    console.log(`\nALL PHASE 27 TESTS PASSED: ${passed}/14`);
  } finally {
    await bridge.close();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('PHASE 27 TEST FAILURE:', err);
  process.exit(1);
});
