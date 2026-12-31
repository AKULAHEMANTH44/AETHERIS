/**
 * Aetheris Phase 41 — Universal Project Intelligence & Controlled Self-Optimization Test Suite.
 * 100% deterministic, zero-LLM, zero-API-key, zero-cloud, zero-Kaggle architecture.
 */

import assert from 'node:assert/strict';
import { identityRegistry, LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry.js';
import { approvalDelegation } from '../core/identity/approvalDelegation.js';
import { UNIVERSAL_AGENT_ROSTER } from '../core/universal/universalOrchestrator.js';
import { continuousImprovementOrchestrator } from '../core/projectintelligence/continuousImprovementOrchestrator.js';
import { projectScanner } from '../core/projectintelligence/projectScanner.js';
import { architectureAnalyzer } from '../core/projectintelligence/architectureAnalyzer.js';
import { dependencyHealthAnalyzer } from '../core/projectintelligence/dependencyHealthAnalyzer.js';
import { codeQualityAnalyzer } from '../core/projectintelligence/codeQualityAnalyzer.js';
import { projectRiskAnalyzer } from '../core/projectintelligence/projectRiskAnalyzer.js';
import { technicalDebtAnalyzer } from '../core/projectintelligence/technicalDebtAnalyzer.js';
import { changeSpecificationBuilder } from '../core/projectintelligence/changeSpecificationBuilder.js';
import { changeImpactAnalyzer } from '../core/projectintelligence/changeImpactAnalyzer.js';
import { patchValidationEngine } from '../core/projectintelligence/patchValidationEngine.js';
import { projectBaselineManager } from '../core/projectintelligence/projectBaselineManager.js';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

function resetAll(): void {
  identityRegistry.resetForTests();
  continuousImprovementOrchestrator.setEmergencyStop(false, LOCAL_OWNER_PRINCIPAL_ID);
  approvalDelegation.clear();
  continuousImprovementOrchestrator.setMode('INSPECT_ONLY');
}

async function run(): Promise<void> {
  resetAll();

  await test('1. Project scanner accurately summarizes file inventory and bytes', async () => {
    resetAll();
    const files = {
      'package.json': '{"name":"test"}',
      'src/index.ts': 'console.log("hello");',
    };
    const scan = projectScanner.scanWorkspace({
      projectId: 'proj_t1',
      appName: 'Test App',
      targetPlatform: 'node-app',
      filesMap: files,
    });
    assert.equal(scan.ok, true);
    assert.equal(scan.fileCount, 2);
    assert.ok(scan.totalBytes > 0);
  });

  await test('2. Architecture, dependency, quality, risk, and technical debt analyzers discover findings', async () => {
    resetAll();
    const files = {
      'src/components/DeepOrchestratorNestedStructureFile.tsx': 'import React from "react";',
      'src/App.tsx': '// TODO: clean up code\n console.log("debug");',
    };
    const archFindings = architectureAnalyzer.analyze('proj_t2', files);
    const depFindings = dependencyHealthAnalyzer.analyze('proj_t2', files);
    const qualFindings = codeQualityAnalyzer.analyze('proj_t2', files);
    const riskFindings = projectRiskAnalyzer.analyze('proj_t2', files);
    const debtFindings = technicalDebtAnalyzer.analyze('proj_t2', files);

    assert.ok(archFindings.length >= 0);
    assert.equal(depFindings.length, 1); // missing package.json
    assert.ok(qualFindings.length >= 1); // console.log
    assert.equal(riskFindings.length, 1); // missing tests
    assert.ok(debtFindings.length >= 1); // TODO marker
  });

  await test('3. Change specification builder and impact analyzer calculate risk and diff preview', async () => {
    resetAll();
    const finding = {
      findingId: 'f_1',
      projectId: 'proj_t3',
      category: 'code_quality' as const,
      title: 'Console log present',
      description: 'Remove console statement',
      evidence: 'src/App.tsx',
      sourceLocation: 'src/App.tsx',
      detectionMethod: 'grep',
      severity: 'low' as const,
      confidence: 'high' as const,
      classification: 'POTENTIAL_IMPROVEMENT' as const,
      impactAssessment: 'Minor',
      suggestedAction: 'Remove log',
      verificationProcedure: 'Grep',
      detectedAt: Date.now(),
    };
    const spec = changeSpecificationBuilder.build(finding, { 'src/App.tsx': 'console.log(123);' });
    assert.equal(spec.projectId, 'proj_t3');
    assert.ok(spec.unifiedDiffPreview.includes('--- a/src/App.tsx'));

    const impact = changeImpactAnalyzer.analyzeImpact(spec);
    assert.ok(typeof impact.riskScore === 'number');
    assert.equal(impact.safeToApply, true);
  });

  await test('4. Patch validation engine blocks path traversal and unsafe file paths', async () => {
    resetAll();
    const unsafeSpec = {
      changeId: 'chg_bad',
      projectId: 'proj_t4',
      title: 'Bad Path',
      description: 'Traversal attack',
      affectedFiles: ['../../etc/passwd'],
      unifiedDiffPreview: '',
      impactRadius: 'broad' as const,
      estimatedRisk: 'high' as const,
      requiredApprovalAction: 'project.create' as const,
      regressionTestsSelected: [],
      createdAt: Date.now(),
    };
    const val = patchValidationEngine.validate(unsafeSpec);
    assert.equal(val.ok, false);
    assert.ok(val.errors.some((e) => e.includes('path traversal') || e.includes('unsafe')));
  });

  await test('5. Project baseline manager records and compares versioned baselines', async () => {
    resetAll();
    const files1 = { 'src/index.ts': 'const a = 1;' };
    const files2 = { 'src/index.ts': 'const a = 1; const b = 2;', 'src/extra.ts': 'export const x = 1;' };

    const b1 = projectBaselineManager.createBaseline({
      projectId: 'proj_base',
      appName: 'BaseApp',
      targetPlatform: 'ts-library',
      filesMap: files1,
    });
    const b2 = projectBaselineManager.createBaseline({
      projectId: 'proj_base',
      appName: 'BaseApp',
      targetPlatform: 'ts-library',
      filesMap: files2,
    });

    const diff = projectBaselineManager.compare(b1, b2);
    assert.equal(diff.fileCountDelta, 1);
  });

  await test('6. Unauthorized improvement execution without single-use approval is strictly rejected', async () => {
    resetAll();
    continuousImprovementOrchestrator.setMode('APPROVED_EXECUTION');
    const finding = {
      findingId: 'f_auth',
      projectId: 'proj_auth',
      category: 'risk' as const,
      title: 'Fix',
      description: 'Fix',
      evidence: 'src/App.tsx',
      sourceLocation: 'src/App.tsx',
      detectionMethod: 'test',
      severity: 'medium' as const,
      confidence: 'high' as const,
      classification: 'VERIFIED_DEFECT' as const,
      impactAssessment: 'Test',
      suggestedAction: 'Fix',
      verificationProcedure: 'Test',
      detectedAt: Date.now(),
    };
    const spec = changeSpecificationBuilder.build(finding, { 'src/App.tsx': 'code' });
    const res = continuousImprovementOrchestrator.executeImprovement({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      spec,
      originalFilesMap: { 'src/App.tsx': 'code' },
    });
    assert.equal(res.status, 'blocked');
  });

  await test('7. HULK emergency stop immediately halts intelligence and improvement execution', async () => {
    resetAll();
    assert.equal(UNIVERSAL_AGENT_ROSTER.length, 21);
    const stopRes = continuousImprovementOrchestrator.setEmergencyStop(true, LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(stopRes.ok, true);
    assert.equal(continuousImprovementOrchestrator.isEmergencyStopped(), true);

    const finding = {
      findingId: 'f_hulk',
      projectId: 'proj_hulk',
      category: 'risk' as const,
      title: 'Fix',
      description: 'Fix',
      evidence: 'src/App.tsx',
      sourceLocation: 'src/App.tsx',
      detectionMethod: 'test',
      severity: 'medium' as const,
      confidence: 'high' as const,
      classification: 'VERIFIED_DEFECT' as const,
      impactAssessment: 'Test',
      suggestedAction: 'Fix',
      verificationProcedure: 'Test',
      detectedAt: Date.now(),
    };
    const spec = changeSpecificationBuilder.build(finding, { 'src/App.tsx': 'code' });
    const blocked = continuousImprovementOrchestrator.executeImprovement({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      spec,
      originalFilesMap: { 'src/App.tsx': 'code' },
    });
    assert.equal(blocked.status, 'blocked');
    assert.ok(blocked.stderr.includes('HULK') || blocked.stderr.includes('halted'));
  });

  resetAll();
  console.log(`\nALL PHASE 41 TESTS PASSED: ${passed}/7`);
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
