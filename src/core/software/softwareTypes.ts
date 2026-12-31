/**
 * Aetheris Phase 26 — Universal Software Creation Engine Types.
 * 100% deterministic, zero-LLM, zero-API-key, zero-cloud local-first architecture.
 */

export type ProjectCategory = 'web' | 'backend' | 'fullstack' | 'cli' | 'library' | 'desktop' | 'mobile';

export type ProjectType =
  | 'website'
  | 'web-application'
  | 'landing-page'
  | 'dashboard'
  | 'rest-api'
  | 'backend-service'
  | 'full-stack-application'
  | 'desktop-application'
  | 'mobile-application'
  | 'cli-tool'
  | 'library'
  | 'component-library';

export type ProjectLanguage = 'typescript' | 'javascript' | 'python' | 'java';

export type ProjectFramework =
  | 'vanilla'
  | 'react'
  | 'express'
  | 'fastapi'
  | 'react-express'
  | 'react-fastapi'
  | 'none';

export type ProjectBuildTool = 'vite' | 'tsc' | 'node' | 'pip' | 'maven' | 'none';

export type ProjectDatabase = 'sqlite' | 'postgresql' | 'none' | null;

export type ProjectTarget = 'local-development' | 'static-bundle' | 'server-package' | 'reusable-package';

export interface ProjectSpecification {
  name: string;
  description: string;
  type: ProjectType;
  category: ProjectCategory;
  language: ProjectLanguage;
  framework: ProjectFramework;
  buildTool: ProjectBuildTool;
  features: string[];
  database: ProjectDatabase;
  target: ProjectTarget;
  templateId?: string;
  workspaceRoot?: string;
}

export interface SpecParseResult {
  success: boolean;
  specification: ProjectSpecification | null;
  confidence: number; // deterministic rule match score 0..1
  matchedRules: string[];
  missingRequirements: string[];
  clarificationQuestions: string[];
  unsupportedRequests: string[];
  warnings: string[];
}

export interface TemplateFileRule {
  relativePath: string; // POSIX relative path (never absolute, never '..')
  purpose: string;
  kind: 'source' | 'config' | 'manifest' | 'doc' | 'test' | 'env' | 'asset';
  required: boolean;
  render: (spec: ProjectSpecification) => string;
}

export interface TemplateDependencySpec {
  name: string;
  version: string;
  scope: 'runtime' | 'dev';
  ecosystem: 'npm' | 'pip' | 'maven';
}

export interface ProjectTemplate {
  id: string;
  version: string;
  name: string;
  category: ProjectCategory;
  projectType: ProjectType;
  description: string;
  languages: ProjectLanguage[];
  framework: ProjectFramework;
  buildTool: ProjectBuildTool;
  requiredToolchains: string[];
  supportsDatabase: boolean;
  features: string[];
  dependencies: TemplateDependencySpec[];
  files: TemplateFileRule[];
  validationRules: string[];
  knownLimitations: string[];
  testCommandHint: string;
  buildCommandHint: string;
  startCommandHint: string;
}

export interface BlueprintFileEntry {
  relativePath: string;
  purpose: string;
  kind: TemplateFileRule['kind'];
  required: boolean;
  estimatedBytes: number;
}

export interface ProjectBlueprint {
  blueprintId: string;
  createdAt: number;
  templateId: string;
  templateVersion: string;
  specification: ProjectSpecification;
  architectureSummary: string;
  directories: string[];
  files: BlueprintFileEntry[];
  dependencies: TemplateDependencySpec[];
  modules: string[];
  configurationFiles: string[];
  testPlan: string[];
  buildRequirements: string[];
  knownLimitations: string[];
  approved: boolean;
  estimatedTotalBytes: number;
}

export interface GeneratedFileRecord {
  relativePath: string;
  fullPath: string;
  sizeBytes: number;
  sha256: string;
  kind: TemplateFileRule['kind'];
  action: 'created' | 'updated' | 'skipped' | 'backed_up';
}

export interface ProjectManifest {
  aetherisPhase: 26;
  projectId: string;
  name: string;
  templateId: string;
  templateVersion: string;
  specification: ProjectSpecification;
  rootPath: string;
  createdAt: number;
  updatedAt: number;
  files: Array<{ relativePath: string; sha256: string; kind: TemplateFileRule['kind']; sizeBytes: number }>;
  backups: ProjectBackupRecord[];
}

export interface ProjectBackupRecord {
  backupId: string;
  createdAt: number;
  reason: string;
  files: Array<{ relativePath: string; content: string; sha256: string }>;
}

export interface ModificationPreview {
  relativePath: string;
  exists: boolean;
  beforeBytes: number;
  afterBytes: number;
  beforeSha256: string | null;
  afterSha256: string;
  diffLines: string[];
  requiresApproval: boolean;
}

export interface ValidationIssue {
  severity: 'error' | 'warning' | 'info';
  ruleId: string;
  file?: string;
  message: string;
}

export interface ProjectValidationReport {
  projectPath: string;
  templateId: string;
  validatedAt: number;
  staticValidationPassed: boolean;
  buildVerified: false; // Honest: static check NEVER claims build succeeded
  runtimeVerified: false; // Honest: static check NEVER claims runtime succeeded
  checkedFilesCount: number;
  missingRequiredFiles: string[];
  issues: ValidationIssue[];
  summary: string;
}

export interface ToolDetectionEntry {
  id: 'node' | 'npm' | 'python' | 'java' | 'git' | 'vscode';
  label: string;
  installed: boolean;
  version: string | null;
  executable: string | null;
  error?: string;
}

export interface DevEnvironmentReport {
  detectedAt: number;
  platform: string;
  tools: ToolDetectionEntry[];
  compatibleTemplateIds: string[];
  incompatibleTemplates: Array<{ templateId: string; missingTools: string[] }>;
  notes: string[];
}

export interface DependencyConflict {
  name: string;
  ecosystem: 'npm' | 'pip' | 'maven';
  versions: string[];
  reason: string;
}

export interface DependencyAnalysisReport {
  projectName: string;
  ecosystem: 'npm' | 'pip' | 'maven' | 'mixed' | 'none';
  declared: TemplateDependencySpec[];
  missing: TemplateDependencySpec[];
  conflicts: DependencyConflict[];
  installPreviewCommand: string | null;
  requiresUserApproval: boolean;
  manifestValid: boolean;
  errors: string[];
}

export interface CreationHistoryEntry {
  id: string;
  timestamp: number;
  actor: string;
  action:
    | 'parse_request'
    | 'build_blueprint'
    | 'generate_project'
    | 'modify_project'
    | 'backup_project'
    | 'rollback_project'
    | 'validate_project'
    | 'export_manifest'
    | 'detect_environment'
    | 'emergency_stop';
  projectName?: string;
  templateId?: string;
  dryRun: boolean;
  outcome: 'success' | 'preview' | 'blocked' | 'error' | 'cancelled';
  detail: string;
}

export interface CreationLimits {
  MAX_FILES_PER_PROJECT: number;
  MAX_FILE_SIZE_BYTES: number;
  MAX_TOTAL_PROJECT_BYTES: number;
  MAX_BATCH_PROJECTS: number;
  MAX_HISTORY_ENTRIES: number;
}

export const CREATION_LIMITS: CreationLimits = {
  MAX_FILES_PER_PROJECT: 64,
  MAX_FILE_SIZE_BYTES: 256 * 1024,
  MAX_TOTAL_PROJECT_BYTES: 2 * 1024 * 1024,
  MAX_BATCH_PROJECTS: 5,
  MAX_HISTORY_ENTRIES: 200,
};

export interface CreationCapabilitySpec {
  id: string;
  ownerAgentId: string;
  label: string;
  description: string;
  requiredPermission: 'read' | 'write' | 'execute' | 'admin';
  sideEffect: 'none' | 'file_write' | 'project_modify' | 'backup_restore';
  defaultDryRun: boolean;
  timeoutMs: number;
  maxFiles: number;
  postcondition: string;
  cancellable: boolean;
}
