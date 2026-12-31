import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDesktopBridgeServer } from '../../desktop-bridge/server.js';
import { DesktopBridgeClient } from '../core/desktop/desktopBridgeClient.js';
import {
  projectSpecificationParser,
  validateProjectSpecification,
} from '../core/software/projectSpecificationParser.js';
import { templateRegistry } from '../core/software/templateRegistry.js';
import { projectBlueprintBuilder } from '../core/software/projectBlueprintBuilder.js';
import {
  assertSafeRelativePath,
  creationPermissionManager,
  dependencyManifestManager,
  projectExportManager,
} from '../core/software/creationManagers.js';
import { projectValidationEngine } from '../core/software/projectValidationEngine.js';
import {
  SOFTWARE_CREATION_AGENTS,
  SOFTWARE_CREATION_CAPABILITY_SPECS,
  softwareCreationEngine,
} from '../core/software/softwareCreationEngine.js';
import { securityGuard } from '../core/security.js';

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aetheris-p26-'));
  const bridge = await createDesktopBridgeServer({
    port: 0,
    security: {
      authorizedDirectories: [tmpRoot],
      enabledCapabilities: ['fs.list', 'fs.read', 'fs.write', 'fs.mkdir', 'fs.stat'],
      rateLimitMaxRequests: 1000,
    },
  });
  const client = new DesktopBridgeClient();
  client.setBaseUrl(bridge.url);
  await client.pair(bridge.policy.pairingToken);

  try {
    // 1. Deterministic requirements parsing & clarification
    await test('1. Requirements parser extracts structured specs and requests clarification when ambiguous or prohibited', () => {
      const dash = projectSpecificationParser.parse('Create a React + Vite dashboard named ops-hub with responsive UI and tests');
      assert.equal(dash.success, true);
      assert.equal(dash.specification?.name, 'ops-hub');
      assert.equal(dash.specification?.type, 'dashboard');
      assert.equal(dash.specification?.framework, 'react');

      const fastapi = projectSpecificationParser.parse('Build a FastAPI REST API called task-api with postgresql');
      assert.equal(fastapi.success, true);
      assert.equal(fastapi.specification?.language, 'python');
      assert.equal(fastapi.specification?.database, 'postgresql');

      const ambiguous = projectSpecificationParser.parse('make something cool');
      assert.equal(ambiguous.success, false);
      assert.ok(ambiguous.clarificationQuestions.length > 0);

      const banned = projectSpecificationParser.parse('Create a web app with Ollama and OpenAI');
      assert.equal(banned.success, false);
      assert.ok(banned.unsupportedRequests.length >= 2);
    });

    // 2. Specification validation
    await test('2. Specification validator rejects invalid project names and unsupported languages', () => {
      assert.equal(
        validateProjectSpecification({
          name: '../evil',
          description: 'bad',
          type: 'website',
          category: 'web',
          language: 'typescript',
          framework: 'vanilla',
          buildTool: 'vite',
          features: [],
          database: null,
          target: 'local-development',
        }).valid,
        false
      );
    });

    // 3. Versioned Template Registry
    await test('3. Template registry contains 16 real versioned templates across all requested categories', () => {
      const all = templateRegistry.getAll();
      assert.ok(all.length >= 16);
      assert.ok(templateRegistry.get('web-react-vite'));
      assert.ok(templateRegistry.get('backend-express-api'));
      assert.ok(templateRegistry.get('backend-fastapi-api'));
      assert.ok(templateRegistry.get('fullstack-react-express'));
      assert.ok(templateRegistry.get('lib-typescript'));
      assert.ok(all.every((t) => t.version === '1.0.0' && t.files.length >= 4));
    });

    // 4. Blueprint generation
    await test('4. Blueprint builder outputs directories, files, dependencies, test plan, and honest limitations', () => {
      const parsed = projectSpecificationParser.parse('Create a React + Vite dashboard named bp-dash');
      const bp = projectBlueprintBuilder.build(parsed.specification!);
      assert.equal(bp.templateId, 'web-dashboard');
      assert.ok(bp.directories.includes('src'));
      assert.ok(bp.files.some((f) => f.relativePath === 'package.json'));
      assert.ok(bp.knownLimitations.some((l) => /NOT install packages/i.test(l)));
    });

    // 5. Dry-run default (no disk writes) & approval gate
    await test('5. Project generation defaults to dry-run and requires explicit blueprint approval for live writes', async () => {
      const spec = projectSpecificationParser.parse('Create a TypeScript library named dry-lib').specification!;
      const bp = softwareCreationEngine.buildBlueprint(spec);
      const dry = await softwareCreationEngine.generateProject(bp, { workspaceRoot: tmpRoot, client });
      assert.equal(dry.success, true);
      assert.equal(dry.dryRun, true);
      const exists = await fs.access(path.join(tmpRoot, 'dry-lib')).then(() => true).catch(() => false);
      assert.equal(exists, false);

      const unapproved = await softwareCreationEngine.generateProject(bp, { workspaceRoot: tmpRoot, dryRun: false, approved: false, client });
      assert.equal(unapproved.success, false);
    });

    // 6. Real generation of 4 distinct project types inside authorized temp workspace
    await test('6. Generates 4 real distinct project types (React+Vite Dashboard, Express API, FastAPI API, TS Library) via Phase 24 bridge', async () => {
      const requests = [
        { prompt: 'Create a React + Vite dashboard named real-dashboard', expectFile: 'src/App.tsx', expectTpl: 'web-dashboard' },
        { prompt: 'Create an Express REST API named real-express-api with sqlite', expectFile: 'src/server.ts', expectTpl: 'backend-express-api' },
        { prompt: 'Create a FastAPI REST API named real-fastapi-api', expectFile: 'app/main.py', expectTpl: 'backend-fastapi-api' },
        { prompt: 'Create a TypeScript library named real-ts-lib', expectFile: 'src/index.ts', expectTpl: 'lib-typescript' },
      ];

      for (const item of requests) {
        const spec = projectSpecificationParser.parse(item.prompt).specification!;
        const bp = softwareCreationEngine.buildBlueprint(spec);
        assert.equal(bp.templateId, item.expectTpl);
        const gen = await softwareCreationEngine.generateProject(bp, {
          workspaceRoot: tmpRoot,
          dryRun: false,
          approved: true,
          client,
        });
        assert.equal(gen.success, true, `Failed generating ${item.prompt}: ${gen.errors.join(', ')}`);
        assert.ok(gen.manifest);

        const writtenPath = path.join(tmpRoot, spec.name, item.expectFile);
        const diskContent = await fs.readFile(writtenPath, 'utf8');
        assert.ok(diskContent.length > 20);

        const manifestExists = await fs.access(path.join(tmpRoot, spec.name, '.aetheris-project.json')).then(() => true).catch(() => false);
        assert.equal(manifestExists, true);

        const validation = softwareCreationEngine.validateProject(gen.projectRoot, bp.templateId, gen.renderedFiles);
        assert.equal(validation.staticValidationPassed, true);
        assert.equal(validation.buildVerified, false);
        assert.equal(validation.runtimeVerified, false);
      }
    });

    // 7. Path traversal & existing file protection
    await test('7. Blocks path traversal and protects existing generated files from silent overwrites', async () => {
      assert.throws(() => assertSafeRelativePath('../escape.txt'));
      assert.throws(() => assertSafeRelativePath('/etc/passwd'));
      assert.throws(() => assertSafeRelativePath('src/\0bad.ts'));

      const spec = projectSpecificationParser.parse('Create a TypeScript library named real-ts-lib').specification!;
      const bp = softwareCreationEngine.buildBlueprint(spec);
      const dup = await softwareCreationEngine.generateProject(bp, {
        workspaceRoot: tmpRoot,
        dryRun: false,
        approved: true,
        client,
      });
      assert.equal(dup.success, false);
      assert.ok(dup.errors.some((e) => /protected|overwrite/i.test(e)));
    });

    // 8. Project modification, diff preview, backup & approved rollback
    await test('8. Previews modifications, backs up before editing, approves update, and rolls back cleanly', async () => {
      const lib = softwareCreationEngine.getProjects().find((p) => p.name === 'real-ts-lib')!;
      assert.ok(lib);

      const updatedSrc = `export function slugify(input: string): string { return input.toLowerCase(); }\nexport const UPDATED = true;\n`;
      const preview = await softwareCreationEngine.previewModification(lib, 'src/index.ts', updatedSrc, client);
      assert.equal(preview.exists, true);
      assert.equal(preview.requiresApproval, true);
      assert.ok(preview.diffLines.length > 0);

      // Unapproved edit rejected
      const denied = await softwareCreationEngine.modifyProjectFile(lib, 'src/index.ts', updatedSrc, 'source', {
        approved: false,
        client,
      });
      assert.equal(denied.success, false);

      // Request real Phase 24 bridge overwrite approval
      const reqAppr = await client.writeFile(path.join(lib.rootPath, 'src/index.ts'), updatedSrc, true);
      assert.equal(reqAppr.data?.approvalRequired, true);
      const apprId = reqAppr.data!.approval!.id;
      await client.resolveApproval(apprId, true);

      const modified = await softwareCreationEngine.modifyProjectFile(lib, 'src/index.ts', updatedSrc, 'source', {
        approved: true,
        approvalId: apprId,
        client,
      });
      assert.equal(modified.success, true);
      assert.ok(modified.backup);
      assert.ok((await fs.readFile(path.join(lib.rootPath, 'src/index.ts'), 'utf8')).includes('UPDATED = true'));

      // Rollback using second bridge approval
      const reqRb = await client.writeFile(path.join(lib.rootPath, 'src/index.ts'), 'tmp', true);
      const rbApprId = reqRb.data!.approval!.id;
      await client.resolveApproval(rbApprId, true);

      const rolled = await softwareCreationEngine.rollbackProjectBackup(lib, modified.backup!.backupId, {
        approved: true,
        approvalId: rbApprId,
        client,
      });
      assert.equal(rolled.success, true);
      assert.ok((await fs.readFile(path.join(lib.rootPath, 'src/index.ts'), 'utf8')).includes('LIBRARY_NAME'));
    });

    // 9. Dependency manifest validation & conflict detection
    await test('9. Dependency manager validates manifests, detects conflicts, and previews install without executing', () => {
      const badJson = dependencyManifestManager.analyze('demo', [], '{ invalid');
      assert.equal(badJson.manifestValid, false);

      const conflict = dependencyManifestManager.analyze(
        'demo',
        [{ name: 'express', version: '^4.21.0', scope: 'runtime', ecosystem: 'npm' }],
        JSON.stringify({ name: 'demo', dependencies: { express: '^4.21.0' }, devDependencies: { express: '^5.0.0' } })
      );
      assert.ok(conflict.conflicts.length >= 1);
      assert.equal(conflict.requiresUserApproval, true);
      assert.equal(conflict.installPreviewCommand, 'npm install');
    });

    // 10. Real local development environment discovery via Desktop Bridge
    await test('10. Environment detector probes real installed toolchains safely without auto-installing', async () => {
      const env = await softwareCreationEngine.detectEnvironment(client);
      assert.ok(env);
      const node = env.tools.find((t) => t.id === 'node');
      assert.equal(node?.installed, true);
      assert.ok(node?.version?.startsWith('v'));
      assert.ok(env.compatibleTemplateIds.length > 0);
      console.log(`ENV_SUMMARY: ${env.tools.map((t) => `${t.id}=${t.installed ? t.version : 'MISSING'}`).join(' | ')}`);
    });

    // 11. Validation catches missing files, invalid JSON, and banned AI dependencies
    await test('11. Static validation engine catches missing files, invalid JSON, and prohibited AI SDKs', () => {
      const bad = projectValidationEngine.validate('/tmp/bad', 'backend-express-api', {
        'package.json': JSON.stringify({ name: 'bad', dependencies: { [['ol', 'lama'].join('')]: '^1.0.0' } }),
      });
      assert.equal(bad.staticValidationPassed, false);
      assert.ok(bad.missingRequiredFiles.length > 0);
      assert.ok(bad.issues.some((i) => i.ruleId === 'policy.prohibited_dependency'));
    });

    // 12. Checksummed manifest export, agent assignments, capability specs, emergency stop & history
    await test('12. Integrates all 11 agents, Mission Engine specs, manifest export, emergency stop, and history', async () => {
      const requiredAgents = ['jarvis', 'veronica', 'athena', 'steve', 'gecko', 'oracle', 'zeus', 'banner', 'hercules', 'pepper', 'hulk'];
      for (const id of requiredAgents) {
        assert.ok(SOFTWARE_CREATION_AGENTS.some((a) => a.agentId === id));
      }
      assert.ok(SOFTWARE_CREATION_CAPABILITY_SPECS.length >= 7);

      const proj = softwareCreationEngine.getProjects()[0];
      const exported = await projectExportManager.exportManifestBundle(proj);
      assert.equal(exported.checksumSha256.length, 64);

      softwareCreationEngine.setEmergencyStop(true);
      const bp = softwareCreationEngine.buildBlueprint(projectSpecificationParser.parse('Create a Node.js CLI named blocked-cli').specification!);
      const blocked = await softwareCreationEngine.generateProject(bp, { workspaceRoot: tmpRoot, dryRun: false, approved: true, client });
      assert.equal(blocked.success, false);
      softwareCreationEngine.setEmergencyStop(false);
      creationPermissionManager.setEmergencyStop(false);
      securityGuard.setEmergencyStop(false, 'test reset');

      assert.ok(softwareCreationEngine.getHistory().length > 0);
    });

    console.log(`\nALL PHASE 26 TESTS PASSED: ${passed}/12`);
  } finally {
    await bridge.close();
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('PHASE 26 TEST FAILURE:', err);
  process.exit(1);
});
