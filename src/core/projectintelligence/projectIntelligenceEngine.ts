/**
 * Aetheris Phase 41 — Universal Project Intelligence Engine Core Types & Registry.
 * 100% deterministic, zero-LLM, zero-API-key, zero-cloud, zero-Kaggle architecture.
 */

import type { AppTargetPlatform } from '../appdevelopment/applicationDevelopmentEngine';

export type ImprovementMode = 'INSPECT_ONLY' | 'PLAN_ONLY' | 'APPROVED_EXECUTION';

export type FindingClassification =
  | 'VERIFIED_DEFECT'
  | 'MEASURED_IMPROVEMENT'
  | 'POTENTIAL_IMPROVEMENT'
  | 'NEEDS_MANUAL_REVIEW'
  | 'INSUFFICIENT_EVIDENCE';

export type FindingSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export interface ProjectFinding {
  findingId: string;
  projectId: string;
  category: 'architecture' | 'dependency' | 'code_quality' | 'risk' | 'technical_debt' | 'security' | 'performance';
  title: string;
  description: string;
  evidence: string;
  sourceLocation: string;
  detectionMethod: string;
  severity: FindingSeverity;
  confidence: 'high' | 'medium' | 'low';
  classification: FindingClassification;
  impactAssessment: string;
  suggestedAction: string;
  verificationProcedure: string;
  detectedAt: number;
}

export interface ProjectBaseline {
  baselineId: string;
  projectId: string;
  appName: string;
  buildStatus: 'passed' | 'failed' | 'not_run';
  testResults: { passed: number; failed: number; total: number };
  staticAnalysisFindingsCount: number;
  dependencyCount: number;
  securityFindingsCount: number;
  fileChecksums: Record<string, string>;
  performanceMetrics: Record<string, number>;
  projectStructureSummary: { fileCount: number; totalBytes: number; targetPlatform: AppTargetPlatform };
  verifiedAt: number;
}

export interface ChangeSpecification {
  changeId: string;
  projectId: string;
  title: string;
  description: string;
  affectedFiles: string[];
  unifiedDiffPreview: string;
  impactRadius: 'isolated' | 'moderate' | 'broad';
  estimatedRisk: 'low' | 'medium' | 'high';
  requiredApprovalAction: string;
  regressionTestsSelected: string[];
  createdAt: number;
}

export interface ImprovementExecutionRecord {
  executionId: string;
  projectId: string;
  changeId: string;
  mode: ImprovementMode;
  status: 'simulated' | 'approved_executing' | 'succeeded' | 'failed' | 'rolled_back' | 'blocked';
  approvalId?: string;
  originalBaselineId: string;
  newBaselineId?: string;
  stdout: string;
  stderr: string;
  durationMs: number;
  executedAt: number;
}

export class ProjectIntelligenceEngineCore {
  private mode: ImprovementMode = 'INSPECT_ONLY';

  setMode(mode: ImprovementMode): void {
    this.mode = mode;
  }

  getMode(): ImprovementMode {
    return this.mode;
  }
}

export const projectIntelligenceEngine = new ProjectIntelligenceEngineCore();
