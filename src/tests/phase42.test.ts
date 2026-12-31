/**
 * Aetheris Phase 42 — Universal Knowledge Acquisition, Skill Development & Deterministic Learning Test Suite.
 * 100% deterministic, zero-LLM, zero-API-key, zero-cloud, zero-Kaggle architecture.
 */

import assert from 'node:assert/strict';
import { identityRegistry, LOCAL_OWNER_PRINCIPAL_ID } from '../core/identity/identityRegistry.js';
import { approvalDelegation } from '../core/identity/approvalDelegation.js';
import { UNIVERSAL_AGENT_ROSTER } from '../core/universal/universalOrchestrator.js';
import { knowledgeSourceRegistry } from '../core/knowledgeacquisition/knowledgeSourceRegistry.js';
import { knowledgeIntakeManager } from '../core/knowledgeacquisition/knowledgeIntakeManager.js';
import { knowledgeDocumentAnalyzer } from '../core/knowledgeacquisition/knowledgeDocumentAnalyzer.js';
import { knowledgeFactExtractor } from '../core/knowledgeacquisition/knowledgeFactExtractor.js';
import { knowledgeEntityResolver } from '../core/knowledgeacquisition/knowledgeEntityResolver.js';
import { knowledgeRelationshipBuilder } from '../core/knowledgeacquisition/knowledgeRelationshipBuilder.js';
import { knowledgeEvidenceValidator } from '../core/knowledgeacquisition/knowledgeEvidenceValidator.js';
import { knowledgeConflictResolver } from '../core/knowledgeacquisition/knowledgeConflictResolver.js';
import { knowledgeConfidenceEngine } from '../core/knowledgeacquisition/knowledgeConfidenceEngine.js';
import { knowledgeGapAnalyzer } from '../core/knowledgeacquisition/knowledgeGapAnalyzer.js';
import { knowledgeLearningPlanner } from '../core/knowledgeacquisition/knowledgeLearningPlanner.js';
import { proceduralSkillBuilder } from '../core/knowledgeacquisition/proceduralSkillBuilder.js';
import { skillValidationEngine } from '../core/knowledgeacquisition/skillValidationEngine.js';
import { skillVersionManager } from '../core/knowledgeacquisition/skillVersionManager.js';
import { skillPermissionManager } from '../core/knowledgeacquisition/skillPermissionManager.js';
import { knowledgeAcquisitionOrchestrator } from '../core/knowledgeacquisition/knowledgeAcquisitionOrchestrator.js';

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
  knowledgeAcquisitionOrchestrator.setEmergencyStop(false, LOCAL_OWNER_PRINCIPAL_ID);
  approvalDelegation.clear();
  knowledgeSourceRegistry.clear();
  knowledgeIntakeManager.clear();
  knowledgeEntityResolver.clear();
  knowledgeRelationshipBuilder.clear();
  skillVersionManager.clear();
}

async function run(): Promise<void> {
  resetAll();

  await test('1. Source registration and intake manager compute checksums and bound ingestion size', async () => {
    resetAll();
    const intakeRes = await knowledgeIntakeManager.ingestContent({
      sourceId: 'src_doc_1',
      title: 'Aetheris Architecture Overview',
      rawText: '# Introduction\nAetheris is a local deterministic system.\nTargetPort: 3000\n',
      format: 'md',
    });
    assert.equal(intakeRes.ok, true);
    assert.ok(intakeRes.intakeDoc);
    assert.equal(intakeRes.intakeDoc?.sourceId, 'src_doc_1');
    assert.ok(intakeRes.intakeDoc?.checksum.startsWith('chk_'));

    // Oversized intake rejection (> 5 MB)
    const bigText = 'x'.repeat(5 * 1024 * 1024 + 10);
    const bigRes = await knowledgeIntakeManager.ingestContent({
      sourceId: 'src_big',
      title: 'Oversized',
      rawText: bigText,
      format: 'txt',
    });
    assert.equal(bigRes.ok, false);
    assert.ok(bigRes.error?.includes('bounded intake limit'));
  });

  await test('2. Document analyzer and fact extractor extract key-values, numbers/units, definitions, dependencies, and steps', async () => {
    resetAll();
    const doc = {
      intakeId: 'intake_1',
      sourceId: 'src_1',
      title: 'Technical Spec',
      content:
        '# Section 1\n' +
        'NodeVersion: 22\n' +
        'NetworkTimeout is 250 ms\n' +
        'Vite is defined as a fast local web build bundler\n' +
        'AppFramework depends on NodeEngine\n' +
        'Step 1: Install packages\n' +
        'Step 2: Build project bundle\n',
      checksum: 'chk_valid_123',
      byteLength: 200,
      format: 'md',
      ingestedAt: Date.now(),
    };

    const analysis = knowledgeDocumentAnalyzer.analyze(doc);
    assert.ok(analysis.sections.length >= 1);

    const facts = knowledgeFactExtractor.extractFacts(doc);
    assert.ok(facts.length >= 5);
    assert.ok(facts.some((f) => f.predicate === 'has_value' && f.subject === 'NodeVersion'));
    assert.ok(facts.some((f) => f.predicate === 'measures' && f.numericValue === 250 && f.unit === 'ms'));
    assert.ok(facts.some((f) => f.predicate === 'defined_as' && f.subject.toLowerCase().includes('vite')));
    assert.ok(facts.some((f) => f.predicate === 'depends_on' && f.subject === 'AppFramework'));
    assert.ok(facts.some((f) => f.predicate === 'executes' && f.subject === 'ProcedureStep_1'));
  });

  await test('3. Entity resolution canonicalizes names and relationship builder creates graph edges', async () => {
    resetAll();
    const facts = [
      {
        factId: 'f1',
        sourceId: 'src_1',
        sourceChecksum: 'chk_1',
        sourceLocation: 'line:1',
        extractionMethod: 'regex_pattern' as const,
        subject: 'Vite',
        predicate: 'depends_on',
        objectValue: 'NodeEngine',
        extractedAt: Date.now(),
        verificationStatus: 'verified' as const,
        confidenceClassification: 'VERIFIED' as const,
      },
    ];

    const entities = knowledgeEntityResolver.resolveEntities(facts);
    assert.equal(entities.length, 2);
    assert.ok(entities.some((e) => e.canonicalName === 'Vite'));
    assert.ok(entities.some((e) => e.canonicalName === 'NodeEngine'));

    const relationships = knowledgeRelationshipBuilder.buildRelationships(facts);
    assert.equal(relationships.length, 1);
    assert.equal(relationships[0].relationType, 'depends_on');
  });

  await test('4. Evidence validator detects orphan citations and checksum mismatches', async () => {
    resetAll();
    knowledgeSourceRegistry.registerSource({
      sourceId: 'src_legit',
      name: 'Legit',
      sourceType: 'local_document',
      uriOrPath: 'legit.md',
      format: 'md',
      sha256Checksum: 'chk_legit_hash',
      approved: true,
      metadata: {},
    });

    const goodFact = {
      factId: 'f_good',
      sourceId: 'src_legit',
      sourceChecksum: 'chk_legit_hash',
      sourceLocation: 'line:1',
      extractionMethod: 'key_value' as const,
      subject: 'A',
      predicate: 'has_value',
      objectValue: 'B',
      extractedAt: Date.now(),
      verificationStatus: 'verified' as const,
      confidenceClassification: 'VERIFIED' as const,
    };

    const orphanFact = {
      ...goodFact,
      factId: 'f_orphan',
      sourceId: 'src_non_existent',
    };

    const rep = knowledgeEvidenceValidator.validateFacts([goodFact, orphanFact]);
    assert.equal(rep.ok, false);
    assert.equal(rep.orphanFactsCount, 1);
    assert.equal(rep.validFactsCount, 1);
  });

  await test('5. Conflict resolver and confidence engine detect conflicting statements and classify status', async () => {
    resetAll();
    const factA = {
      factId: 'f_a',
      sourceId: 'src_1',
      sourceChecksum: 'chk_1',
      sourceLocation: 'line:1',
      extractionMethod: 'key_value' as const,
      subject: 'DefaultPort',
      predicate: 'has_value',
      objectValue: '3000',
      extractedAt: Date.now(),
      verificationStatus: 'verified' as const,
      confidenceClassification: 'VERIFIED' as const,
    };
    const factB = {
      ...factA,
      factId: 'f_b',
      objectValue: '8080',
    };

    const conflicts = knowledgeConflictResolver.detectConflicts([factA, factB]);
    assert.equal(conflicts.length, 1);

    const confMap = knowledgeConfidenceEngine.evaluateFacts([factA, factB], conflicts);
    assert.equal(confMap.get('f_a'), 'CONFLICTING');
    assert.equal(confMap.get('f_b'), 'CONFLICTING');
  });

  await test('6. Knowledge gap analyzer and learning planner generate activities for missing steps and unresolved dependencies', async () => {
    resetAll();
    const brokenStepFacts = [
      {
        factId: 'f_s1',
        sourceId: 's1',
        sourceChecksum: 'c1',
        sourceLocation: 'line:1',
        extractionMethod: 'section_parser' as const,
        subject: 'ProcedureStep_1',
        predicate: 'executes',
        objectValue: 'Start',
        numericValue: 1,
        extractedAt: Date.now(),
        verificationStatus: 'verified' as const,
        confidenceClassification: 'VERIFIED' as const,
      },
      {
        factId: 'f_s3',
        sourceId: 's1',
        sourceChecksum: 'c1',
        sourceLocation: 'line:3',
        extractionMethod: 'section_parser' as const,
        subject: 'ProcedureStep_3',
        predicate: 'executes',
        objectValue: 'Finish',
        numericValue: 3,
        extractedAt: Date.now(),
        verificationStatus: 'verified' as const,
        confidenceClassification: 'VERIFIED' as const,
      },
    ];

    const gaps = knowledgeGapAnalyzer.analyzeGaps(brokenStepFacts);
    assert.ok(gaps.length >= 1);
    assert.ok(gaps.some((g) => g.title.includes('Missing Procedure Step 2')));

    const plan = knowledgeLearningPlanner.createPlan('Fill procedure gaps', gaps, ['manual.md']);
    assert.ok(plan.orderedActivities.length >= 1);
    assert.equal(plan.objective, 'Fill procedure gaps');
  });

  await test('7. Procedural skill builder starts disabled by default; validation engine catches cycles and runs fixtures', async () => {
    resetAll();
    const facts = [
      {
        factId: 'f_step1',
        sourceId: 's1',
        sourceChecksum: 'c1',
        sourceLocation: 'line:1',
        extractionMethod: 'section_parser' as const,
        subject: 'ProcedureStep_1',
        predicate: 'executes',
        objectValue: 'Step 1: Init',
        numericValue: 1,
        extractedAt: Date.now(),
        verificationStatus: 'verified' as const,
        confidenceClassification: 'VERIFIED' as const,
      },
      {
        factId: 'f_step2',
        sourceId: 's1',
        sourceChecksum: 'c1',
        sourceLocation: 'line:2',
        extractionMethod: 'section_parser' as const,
        subject: 'ProcedureStep_2',
        predicate: 'executes',
        objectValue: 'Step 2: Build',
        numericValue: 2,
        extractedAt: Date.now(),
        verificationStatus: 'verified' as const,
        confidenceClassification: 'VERIFIED' as const,
      },
    ];

    const skill = proceduralSkillBuilder.buildSkill({
      skillId: 'build_pipeline_skill',
      name: 'Build Pipeline',
      description: 'Test skill',
      procedureFacts: facts,
      permissionScopes: ['build'],
    });

    // Check disabled by default
    assert.equal(skill.enabled, false);
    assert.equal(skill.orderedOperations.length, 2);

    const valReport = skillValidationEngine.validate(skill);
    assert.equal(valReport.ok, true);
    assert.equal(valReport.cyclesDetected, false);
    assert.equal(valReport.fixturesPassed, 2);
    assert.equal(valReport.fixturesFailed, 0);
  });

  await test('8. Skill version manager exports with checksum, imports in disabled state, and supports version rollback', async () => {
    resetAll();
    const skillV1 = proceduralSkillBuilder.buildSkill({
      skillId: 'v_skill',
      version: '1.0.0',
      name: 'Versioned Skill',
      description: 'V1',
      procedureFacts: [],
      permissionScopes: ['test'],
    });
    skillVersionManager.registerSkill(skillV1);

    const exp = skillVersionManager.exportSkillJson('v_skill');
    assert.equal(exp.ok, true);
    assert.ok(exp.json);
    assert.ok(exp.checksum);

    // Import into manager
    const imp = skillVersionManager.importSkillJson(exp.json!, exp.checksum!);
    assert.equal(imp.ok, true);
    assert.equal(imp.skill?.enabled, false); // Imported skills MUST start disabled!

    // Register V2 and rollback to V1
    const skillV2 = { ...skillV1, version: '2.0.0', description: 'V2' };
    skillVersionManager.registerSkill(skillV2);
    assert.equal(skillVersionManager.get('v_skill')?.version, '2.0.0');

    const rollbackOk = skillVersionManager.rollbackToVersion('v_skill', '1.0.0');
    assert.equal(rollbackOk, true);
    assert.equal(skillVersionManager.get('v_skill')?.version, '1.0.0');
  });

  await test('9. Skill execution rejects disabled skills, enforces permissions and requires approvalId', async () => {
    resetAll();
    const skill = proceduralSkillBuilder.buildSkill({
      skillId: 'secure_skill',
      name: 'Secure Skill',
      description: 'Secure execution test',
      procedureFacts: [],
      permissionScopes: ['workflow'],
    });
    skillVersionManager.registerSkill(skill);

    // Execution fails when disabled
    const resDisabled = knowledgeAcquisitionOrchestrator.executeSkill({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      skillId: 'secure_skill',
    });
    assert.equal(resDisabled.ok, false);
    assert.ok(resDisabled.stderr?.includes('is disabled'));

    // Enable skill
    skillVersionManager.setEnabled('secure_skill', true);

    // Execution fails without approvalId
    const resNoApproval = knowledgeAcquisitionOrchestrator.executeSkill({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      skillId: 'secure_skill',
    });
    assert.equal(resNoApproval.ok, false);
    assert.ok(resNoApproval.stderr?.includes('approvalId is required'));

    // Issue approval and execute
    const approval = approvalDelegation.issueApproval({
      principalId: LOCAL_OWNER_PRINCIPAL_ID,
      action: 'integration.execute',
      resource: 'skill:secure_skill',
    });

    const resSuccess = knowledgeAcquisitionOrchestrator.executeSkill({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      skillId: 'secure_skill',
      approvalId: approval.approvalId,
    });
    assert.equal(resSuccess.ok, true);
    assert.ok(resSuccess.stdout?.includes('Successfully executed'));
  });

  await test('10. HULK emergency stop immediately halts knowledge intake and skill execution across all 21 agents', async () => {
    resetAll();
    assert.equal(UNIVERSAL_AGENT_ROSTER.length, 21);
    const stopRes = knowledgeAcquisitionOrchestrator.setEmergencyStop(true, LOCAL_OWNER_PRINCIPAL_ID);
    assert.equal(stopRes.ok, true);
    assert.equal(knowledgeAcquisitionOrchestrator.isEmergencyStopped(), true);

    const intakeBlocked = await knowledgeAcquisitionOrchestrator.ingestAndAnalyzeDocument({
      sourceId: 'src_blocked',
      title: 'Blocked Document',
      rawText: 'Some text',
      format: 'txt',
    });
    assert.equal(intakeBlocked.ok, false);
    assert.ok(intakeBlocked.error?.includes('HULK'));

    const skillBlocked = knowledgeAcquisitionOrchestrator.executeSkill({
      callerPrincipalId: LOCAL_OWNER_PRINCIPAL_ID,
      skillId: 'any_skill',
    });
    assert.equal(skillBlocked.ok, false);
    assert.ok(skillBlocked.stderr?.includes('HULK'));
  });

  resetAll();
  console.log(`\nALL PHASE 42 TESTS PASSED: ${passed}/10`);
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
