/**
 * Aetheris Phase 41 — Continuous Improvement Orchestrator.
 * Central orchestrator connecting scanning, analysis, prioritization, planning, execution, and baselines.
 */

import { projectIntelligenceEngine, type ImprovementMode, type ProjectFinding, type ChangeSpecification, type ImprovementExecutionRecord } from './projectIntelligenceEngine';
import { projectScanner } from './projectScanner';
import { improvementOpportunityEngine } from './improvementOpportunityEngine';
import { improvementPrioritizer } from './improvementPrioritizer';
import { changeSpecificationBuilder } from './changeSpecificationBuilder';
import { changeImpactAnalyzer } from './changeImpactAnalyzer';
import { patchPlanningEngine } from './patchPlanningEngine';
import { patchValidationEngine } from './patchValidationEngine';
import { regressionImpactAnalyzer } from './regressionImpactAnalyzer';
import { improvementExecutionEngine } from './improvementExecutionEngine';
import { projectBaselineManager } from './projectBaselineManager';
import { improvementHistoryManager } from './improvementHistoryManager';
import { securityPolicyEngine } from '../security/securityPolicyEngine';
import { identityOrchestrator } from '../identity/identityOrchestrator';
import { UNIVERSAL_AGENT_ROSTER } from '../universal/universalOrchestrator';
import { isAgentIsolated } from '../identity/capabilityAccessController';
import type { AppTargetPlatform } from '../appdevelopment/applicationDevelopmentEngine';

export class ContinuousImprovementOrchestrator {
  private emergencyStopped = false;

  isEmergencyStopped(): boolean {
    return this.emergencyStopped || securityPolicyEngine.isEmergencyStopped();
  }

  setEmergencyStop(stopped: boolean, callerPrincipalId = 'user:local_owner'): { ok: boolean; error?: string } {
    identityOrchestrator.ensureInitialized();
    this.emergencyStopped = stopped;
    securityPolicyEngine.setEmergencyStopped(stopped);
    return { ok: true };
  }

  getAgentAssignments(): Array<{ agentId: string; role: string }> {
    return UNIVERSAL_AGENT_ROSTER.map((a) => ({
      agentId: a.agentId,
      role: `${a.role} [isolated=${isAgentIsolated(a.agentId)}]`,
    }));
  }

  setMode(mode: ImprovementMode): void {
    projectIntelligenceEngine.setMode(mode);
  }

  getMode(): ImprovementMode {
    return projectIntelligenceEngine.getMode();
  }

  runIntelligencePipeline(params: {
    projectId: string;
    appName: string;
    targetPlatform: AppTargetPlatform;
    filesMap: Record<string, string>;
  }): { scan: any; findings: ProjectFinding[]; prioritized: ProjectFinding[]; baseline: any } {
    identityOrchestrator.ensureInitialized();
    const scan = projectScanner.scanWorkspace(params);
    const baseline = projectBaselineManager.createBaseline(params);
    const findings = improvementOpportunityEngine.discoverOpportunities({
      projectId: params.projectId,
      filesMap: params.filesMap,
    });
    improvementHistoryManager.recordFindings(findings);
    const prioritized = improvementPrioritizer.prioritize(findings);

    return { scan, findings, prioritized, baseline };
  }

  generateChangeSpec(finding: ProjectFinding, filesMap: Record<string, string>): ChangeSpecification {
    const spec = changeSpecificationBuilder.build(finding, filesMap);
    return spec;
  }

  analyzeChange(spec: ChangeSpecification) {
    const impact = changeImpactAnalyzer.analyzeImpact(spec);
    const plan = patchPlanningEngine.createPlan(spec);
    const validation = patchValidationEngine.validate(spec);
    const tests = regressionImpactAnalyzer.selectRegressionTests(spec);
    return { impact, plan, validation, regressionTests: tests };
  }

  executeImprovement(params: {
    callerPrincipalId: string;
    spec: ChangeSpecification;
    approvalId?: string;
    originalFilesMap: Record<string, string>;
  }): ImprovementExecutionRecord {
    identityOrchestrator.ensureInitialized();
    if (this.isEmergencyStopped()) {
      return {
        executionId: `exec_halt_${Date.now()}`,
        projectId: params.spec.projectId,
        changeId: params.spec.changeId,
        mode: this.getMode(),
        status: 'blocked',
        originalBaselineId: 'base_halt',
        stdout: '',
        stderr: 'Halted by active HULK emergency stop.',
        durationMs: 0,
        executedAt: Date.now(),
      };
    }

    const mode = this.getMode();
    const record = improvementExecutionEngine.execute({
      callerPrincipalId: params.callerPrincipalId,
      spec: params.spec,
      mode,
      approvalId: params.approvalId,
      originalFilesMap: params.originalFilesMap,
    });
    improvementHistoryManager.recordExecution(record);
    return record;
  }

  listHistory(): ImprovementExecutionRecord[] {
    return improvementHistoryManager.listHistory();
  }

  listFindings(): ProjectFinding[] {
    return improvementHistoryManager.listFindings();
  }
}

export const continuousImprovementOrchestrator = new ContinuousImprovementOrchestrator();
