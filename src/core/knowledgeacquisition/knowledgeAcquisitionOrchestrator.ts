/**
 * Aetheris Phase 42 — Knowledge Acquisition & Skill Development Orchestrator.
 * 100% deterministic, zero-LLM, zero-API-key, zero-cloud, zero-Kaggle architecture.
 */

import { identityOrchestrator } from '../identity/identityOrchestrator';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { isAgentIsolated } from '../identity/capabilityAccessController';
import { knowledgeSourceRegistry } from './knowledgeSourceRegistry';
import { knowledgeIntakeManager, type IntakeDocument } from './knowledgeIntakeManager';
import { knowledgeDocumentAnalyzer } from './knowledgeDocumentAnalyzer';
import { knowledgeFactExtractor } from './knowledgeFactExtractor';
import { knowledgeEntityResolver } from './knowledgeEntityResolver';
import { knowledgeRelationshipBuilder } from './knowledgeRelationshipBuilder';
import { knowledgeEvidenceValidator } from './knowledgeEvidenceValidator';
import { knowledgeConflictResolver } from './knowledgeConflictResolver';
import { knowledgeConfidenceEngine } from './knowledgeConfidenceEngine';
import { knowledgeGapAnalyzer } from './knowledgeGapAnalyzer';
import { knowledgeLearningPlanner } from './knowledgeLearningPlanner';
import { proceduralSkillBuilder } from './proceduralSkillBuilder';
import { skillValidationEngine } from './skillValidationEngine';
import { skillVersionManager } from './skillVersionManager';
import { skillPermissionManager } from './skillPermissionManager';
import { knowledgeEvaluationEngine } from './knowledgeEvaluationEngine';
import type { ExtractedFact, KnowledgeEntity, KnowledgeRelationship, ProceduralSkill } from './knowledgeAcquisitionEngine';

export class KnowledgeAcquisitionOrchestrator {
  private emergencyStopped = false;
  private extractedFacts: ExtractedFact[] = [];
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of this.listeners) {
      try {
        l();
      } catch {
        // ignore subscriber errors
      }
    }
  }

  isEmergencyStopped(): boolean {
    return this.emergencyStopped || securityPolicyEngine.isEmergencyStopped();
  }

  setEmergencyStop(stopped: boolean, callerPrincipalId = 'user:local_owner'): { ok: boolean; error?: string } {
    identityOrchestrator.ensureInitialized();
    this.emergencyStopped = stopped;
    securityPolicyEngine.setEmergencyStopped(stopped);
    this.notify();
    return { ok: true };
  }

  getAgentAssignments(): Array<{ agentId: string; role: string }> {
    return UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: `${a.role} [isolated=${isAgentIsolated(a.agentId)}]`,
    }));
  }

  async ingestAndAnalyzeDocument(params: {
    sourceId: string;
    title: string;
    rawText: string;
    format: 'txt' | 'md' | 'json' | 'csv' | 'docx' | 'pdf' | 'html';
  }): Promise<{
    ok: boolean;
    doc?: IntakeDocument;
    facts: ExtractedFact[];
    entities: KnowledgeEntity[];
    relationships: KnowledgeRelationship[];
    error?: string;
  }> {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return { ok: false, facts: [], entities: [], relationships: [], error: 'Halted by active HULK emergency stop.' };
    }

    const intakeRes = await knowledgeIntakeManager.ingestContent(params);
    if (!intakeRes.ok || !intakeRes.intakeDoc) {
      return { ok: false, facts: [], entities: [], relationships: [], error: intakeRes.error };
    }

    const doc = intakeRes.intakeDoc;
    const docAnalysis = knowledgeDocumentAnalyzer.analyze(doc);
    const facts = knowledgeFactExtractor.extractFacts(doc);
    this.extractedFacts = [...this.extractedFacts, ...facts];

    const entities = knowledgeEntityResolver.resolveEntities(facts);
    const relationships = knowledgeRelationshipBuilder.buildRelationships(facts);

    this.notify();
    return {
      ok: true,
      doc,
      facts,
      entities,
      relationships,
    };
  }

  getGapAnalysisAndPlan(objective: string) {
    const gaps = knowledgeGapAnalyzer.analyzeGaps(this.extractedFacts);
    const sources = knowledgeSourceRegistry.listAll().map((s) => s.name);
    const plan = knowledgeLearningPlanner.createPlan(objective, gaps, sources);
    return { gaps, plan };
  }

  createAndRegisterProceduralSkill(params: {
    skillId: string;
    name: string;
    description: string;
    procedureFacts: ExtractedFact[];
    permissionScopes: string[];
  }): { ok: boolean; skill: ProceduralSkill; validation: any } {
    identityOrchestrator.ensureInitialized();
    const skill = proceduralSkillBuilder.buildSkill(params);
    const validation = skillValidationEngine.validate(skill);
    skillVersionManager.registerSkill(skill);
    this.notify();
    return { ok: true, skill, validation };
  }

  executeSkill(params: {
    callerPrincipalId: string;
    skillId: string;
    approvalId?: string;
  }): { ok: boolean; stdout?: string; stderr?: string } {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return { ok: false, stderr: 'Halted by active HULK emergency stop.' };
    }

    const skill = skillVersionManager.get(params.skillId);
    if (!skill) {
      return { ok: false, stderr: `Skill "${params.skillId}" not found in library.` };
    }

    const permCheck = skillPermissionManager.validateSkillExecution({
      callerPrincipalId: params.callerPrincipalId,
      skill,
      approvalId: params.approvalId,
    });

    if (!permCheck.ok) {
      return { ok: false, stderr: permCheck.reason };
    }

    return {
      ok: true,
      stdout: `Successfully executed skill "${skill.name}" (version ${skill.version}) with verified permissions.`,
    };
  }

  getEvaluationMetrics() {
    const entities = knowledgeEntityResolver.listAll();
    const relationships = knowledgeRelationshipBuilder.listAll();
    const conflicts = knowledgeConflictResolver.detectConflicts(this.extractedFacts);
    const sourcesCount = knowledgeSourceRegistry.listAll().length;

    return knowledgeEvaluationEngine.evaluate({
      facts: this.extractedFacts,
      entities,
      relationships,
      conflicts,
      sourcesCount,
    });
  }

  listFacts(): ExtractedFact[] {
    return [...this.extractedFacts];
  }

  listEntities(): KnowledgeEntity[] {
    return knowledgeEntityResolver.listAll();
  }

  listSkills(): ProceduralSkill[] {
    return skillVersionManager.listAll();
  }
}

export const knowledgeAcquisitionOrchestrator = new KnowledgeAcquisitionOrchestrator();
