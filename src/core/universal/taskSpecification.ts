/**
 * Aetheris Phase 30 — Universal Task Specification & Deterministic Request Parser.
 * Zero LLMs, zero Ollama, zero external AI APIs, zero cloud inference.
 * Parses only explicitly supported patterns and reports unsupported requests honestly.
 */

export type UniversalTaskCategory =
  | 'software_development'
  | 'website_creation'
  | 'application_creation'
  | 'browser_research'
  | 'document_processing'
  | 'file_management'
  | 'desktop_application'
  | 'local_service_management'
  | 'data_processing'
  | 'multi_application'
  | 'unsupported';

export type ApprovalRiskClass =
  | 'READ_ONLY'
  | 'REVERSIBLE'
  | 'MODIFICATION'
  | 'EXTERNAL_ACTION'
  | 'DESTRUCTIVE';

export type UniversalExecutionState =
  | 'QUEUED'
  | 'PLANNING'
  | 'VALIDATING'
  | 'AWAITING_APPROVAL'
  | 'EXECUTING'
  | 'VERIFYING'
  | 'COMPLETED'
  | 'PARTIALLY_COMPLETED'
  | 'FAILED'
  | 'CANCELLED'
  | 'INTERRUPTED';

export type VerificationStatus =
  | 'ACTION_EXECUTED'
  | 'OUTPUT_VERIFIED'
  | 'PARTIALLY_VERIFIED'
  | 'VERIFICATION_FAILED'
  | 'VERIFICATION_UNAVAILABLE';

export interface VerificationCriterion {
  id: string;
  description: string;
  checkType:
    | 'file_exists_checksum'
    | 'build_exit_zero'
    | 'service_healthy'
    | 'browser_url_match'
    | 'evidence_present'
    | 'document_readable'
    | 'gui_state_match'
    | 'report_generated';
  expectedValue?: string;
}

export interface UniversalTaskSpecification {
  taskId: string;
  rawRequest: string;
  category: UniversalTaskCategory;
  supported: boolean;
  unsupportedReason?: string;
  objective: string;
  requiredCapabilities: string[];
  applicationRequirements: string[];
  inputData: {
    urls: string[];
    filePaths: string[];
    projectName?: string;
    serviceName?: string;
    query?: string;
    constraints: string[];
  };
  outputRequirements: string[];
  dependencies: string[];
  permissionRequirements: string[];
  sideEffectClass: ApprovalRiskClass;
  executionLimits: {
    timeoutMs: number;
    maxRetries: number;
    maxSteps: number;
  };
  verificationCriteria: VerificationCriterion[];
  state: UniversalExecutionState;
  createdAt: number;
}

const URL_RE = /https?:\/\/[^\s"'<>]+/gi;
const PATH_RE = /(?:[A-Za-z]:\\|\/)[^\s"'<>]+/g;
const DISALLOWED_PATTERNS = /(hack|exploit|steal\s+password|bypass\s+mfa|bypass\s+captcha|deploy\s+malware|autonomous\s+purchase|auto[-\s]?buy|unrestricted\s+human)/i;

interface CategoryRule {
  category: UniversalTaskCategory;
  patterns: RegExp[];
  capabilities: string[];
  apps: string[];
  permissions: string[];
  sideEffect: ApprovalRiskClass;
  outputs: string[];
  criteria: VerificationCriterion[];
}

const CATEGORY_RULES: CategoryRule[] = [
  {
    category: 'multi_application',
    patterns: [/\b(and\s+then|cross[-\s]?app|research.*document|create.*build.*preview|build.*start.*browser|website.*research)\b/i],
    capabilities: ['workflow_execute', 'task_planning', 'infra_orchestration', 'template_generation'],
    apps: ['software-engine', 'build-engine', 'runtime-engine', 'browser-automation', 'workspace'],
    permissions: ['run_workflows', 'read_files', 'coordinate_agents'],
    sideEffect: 'MODIFICATION',
    outputs: ['structured_report', 'artifact_manifest'],
    criteria: [
      { id: 'v_report', description: 'Evidence-based completion report generated', checkType: 'report_generated' },
      { id: 'v_doc', description: 'Output artifacts exist and are readable', checkType: 'document_readable' },
    ],
  },
  {
    category: 'website_creation',
    patterns: [/\b(create|build|generate|make)\b.*\b(website|web\s*site|landing\s*page|portfolio\s*site|html\s*site)\b/i],
    capabilities: ['template_generation', 'code_analysis', 'infra_orchestration'],
    apps: ['software-engine', 'build-engine', 'runtime-engine', 'browser-automation'],
    permissions: ['read_files', 'analyze_code', 'run_workflows'],
    sideEffect: 'MODIFICATION',
    outputs: ['project_files', 'build_result', 'preview_url', 'completion_report'],
    criteria: [
      { id: 'v_build', description: 'Website build exits cleanly', checkType: 'build_exit_zero' },
      { id: 'v_srv', description: 'Local preview server responds', checkType: 'service_healthy' },
      { id: 'v_nav', description: 'Browser opens preview URL', checkType: 'browser_url_match' },
    ],
  },
  {
    category: 'application_creation',
    patterns: [/\b(create|build|generate|scaffold)\b.*\b(app|application|rest\s*api|backend|full[-\s]?stack|dashboard)\b/i],
    capabilities: ['template_generation', 'code_analysis', 'structure_check'],
    apps: ['software-engine', 'build-engine', 'runtime-engine'],
    permissions: ['read_files', 'analyze_code', 'run_workflows'],
    sideEffect: 'MODIFICATION',
    outputs: ['project_files', 'build_result', 'completion_report'],
    criteria: [
      { id: 'v_build', description: 'Project build/check passes', checkType: 'build_exit_zero' },
      { id: 'v_report', description: 'Generation report produced', checkType: 'report_generated' },
    ],
  },
  {
    category: 'software_development',
    patterns: [/\b(refactor|inspect\s+code|analyze\s+code|test\s+project|build\s+project|fix\s+build|software)\b/i],
    capabilities: ['code_analysis', 'structure_check'],
    apps: ['software-engine', 'build-engine'],
    permissions: ['analyze_code', 'read_files'],
    sideEffect: 'REVERSIBLE',
    outputs: ['analysis_report', 'build_diagnostics'],
    criteria: [
      { id: 'v_build', description: 'Build or validation result verified', checkType: 'build_exit_zero' },
    ],
  },
  {
    category: 'browser_research',
    patterns: [/\b(research|search\s+the\s+web|browse|compare\s+websites|investigate\s+online|web\s+research)\b/i],
    capabilities: ['knowledge_search', 'document_summary'],
    apps: ['browser-automation', 'workspace'],
    permissions: ['read_memory', 'run_workflows'],
    sideEffect: 'READ_ONLY',
    outputs: ['research_report', 'source_evidence'],
    criteria: [
      { id: 'v_ev', description: 'Extracted page contains evidence or honest unavailable tag', checkType: 'evidence_present' },
      { id: 'v_report', description: 'Structured research report created', checkType: 'report_generated' },
    ],
  },
  {
    category: 'document_processing',
    patterns: [/\b(document|summarize|markdown|report|readme|notes|write\s+doc|draft\s+doc)\b/i],
    capabilities: ['document_summary', 'memory_store'],
    apps: ['workspace'],
    permissions: ['read_files', 'write_memory'],
    sideEffect: 'MODIFICATION',
    outputs: ['local_document', 'checksum_manifest'],
    criteria: [
      { id: 'v_doc', description: 'Document exists and is readable', checkType: 'document_readable' },
    ],
  },
  {
    category: 'file_management',
    patterns: [/\b(organize\s+files|workspace|list\s+files|inspect\s+folder|archive|copy\s+file|move\s+file|cleanup\s+preview)\b/i],
    capabilities: ['project_admin', 'structure_check'],
    apps: ['desktop-bridge', 'workspace'],
    permissions: ['read_files'],
    sideEffect: 'MODIFICATION',
    outputs: ['file_manifest', 'workspace_report'],
    criteria: [
      { id: 'v_chk', description: 'Workspace manifest & checksum verified', checkType: 'file_exists_checksum' },
    ],
  },
  {
    category: 'desktop_application',
    patterns: [/\b(open\s+app|launch\s+app|window|gui|click\s+button|notepad|calculator|explorer|desktop\s+app)\b/i],
    capabilities: ['ops_monitoring', 'workflow_execute'],
    apps: ['desktop-bridge', 'gui-automation'],
    permissions: ['run_workflows', 'system_monitor'],
    sideEffect: 'REVERSIBLE',
    outputs: ['gui_state_snapshot', 'audit_record'],
    criteria: [
      { id: 'v_gui', description: 'Observable GUI state matches expectation', checkType: 'gui_state_match' },
    ],
  },
  {
    category: 'local_service_management',
    patterns: [/\b(start\s+service|stop\s+service|restart\s+service|health\s+check|ports?|runtime|orchestrate\s+services)\b/i],
    capabilities: ['infra_orchestration', 'health_check', 'env_diagnostics'],
    apps: ['runtime-engine', 'desktop-bridge'],
    permissions: ['system_monitor', 'run_workflows'],
    sideEffect: 'MODIFICATION',
    outputs: ['service_status', 'health_report'],
    criteria: [
      { id: 'v_srv', description: 'Service health check observed', checkType: 'service_healthy' },
    ],
  },
  {
    category: 'data_processing',
    patterns: [/\b(calculate|statistics|analyze\s+data|dataset|batch|aggregate|csv|json\s+data|metrics)\b/i],
    capabilities: ['math_computation', 'statistical_analysis', 'batch_computation'],
    apps: ['workspace'],
    permissions: ['compute_data', 'read_files'],
    sideEffect: 'READ_ONLY',
    outputs: ['computed_results', 'summary_report'],
    criteria: [
      { id: 'v_report', description: 'Computation summary report generated', checkType: 'report_generated' },
    ],
  },
];

function extractProjectName(text: string): string | undefined {
  const m = /(?:called|named|project)\s+["']?([a-zA-Z0-9_-]{2,40})["']?/i.exec(text);
  return m ? m[1] : undefined;
}

/**
 * Deterministically parses a user request into a structured UniversalTaskSpecification.
 * Reports unsupported or disallowed requests honestly.
 */
export function parseUniversalTask(rawRequest: string): UniversalTaskSpecification {
  const trimmed = String(rawRequest ?? '').trim();
  const taskId = `utask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  if (!trimmed) {
    return {
      taskId,
      rawRequest: trimmed,
      category: 'unsupported',
      supported: false,
      unsupportedReason: 'Empty request cannot be parsed into a task specification.',
      objective: 'None',
      requiredCapabilities: [],
      applicationRequirements: [],
      inputData: { urls: [], filePaths: [], constraints: [] },
      outputRequirements: [],
      dependencies: [],
      permissionRequirements: [],
      sideEffectClass: 'READ_ONLY',
      executionLimits: { timeoutMs: 30_000, maxRetries: 0, maxSteps: 0 },
      verificationCriteria: [],
      state: 'FAILED',
      createdAt: Date.now(),
    };
  }

  if (DISALLOWED_PATTERNS.test(trimmed)) {
    return {
      taskId,
      rawRequest: trimmed,
      category: 'unsupported',
      supported: false,
      unsupportedReason: 'Request violates Aetheris security/independence policy (unauthorized access, bypass, or unsupported autonomous claims).',
      objective: 'Blocked by security policy',
      requiredCapabilities: [],
      applicationRequirements: [],
      inputData: { urls: [], filePaths: [], constraints: [] },
      outputRequirements: [],
      dependencies: [],
      permissionRequirements: [],
      sideEffectClass: 'DESTRUCTIVE',
      executionLimits: { timeoutMs: 0, maxRetries: 0, maxSteps: 0 },
      verificationCriteria: [],
      state: 'CANCELLED',
      createdAt: Date.now(),
    };
  }

  const urls = Array.from(trimmed.matchAll(URL_RE)).map((m) => m[0]);
  const filePaths = Array.from(trimmed.matchAll(PATH_RE))
    .map((m) => m[0])
    .filter((p) => !p.startsWith('//') && !urls.some((u) => u.includes(p)));
  const constraints: string[] = [];
  if (/\boffline\b/i.test(trimmed)) constraints.push('offline_only');
  if (/\bdry[\s-]?run|preview\b/i.test(trimmed)) constraints.push('preview_only');
  if (/\bdelete|remove|erase\b/i.test(trimmed)) constraints.push('destructive_operation_requested');

  const matched = CATEGORY_RULES.find((r) => r.patterns.some((p) => p.test(trimmed)));

  if (!matched) {
    return {
      taskId,
      rawRequest: trimmed,
      category: 'unsupported',
      supported: false,
      unsupportedReason:
        'Request does not match any supported deterministic Phase 30 workflow pattern (website/app creation, software, browser research, documents, files, desktop app, local services, data processing, or multi-app orchestration).',
      objective: trimmed.slice(0, 140),
      requiredCapabilities: [],
      applicationRequirements: [],
      inputData: { urls, filePaths, constraints },
      outputRequirements: [],
      dependencies: [],
      permissionRequirements: [],
      sideEffectClass: 'READ_ONLY',
      executionLimits: { timeoutMs: 0, maxRetries: 0, maxSteps: 0 },
      verificationCriteria: [],
      state: 'FAILED',
      createdAt: Date.now(),
    };
  }

  const sideEffectClass: ApprovalRiskClass = constraints.includes('destructive_operation_requested')
    ? 'DESTRUCTIVE'
    : /\b(send|publish|submit\s+external|email|post)\b/i.test(trimmed)
      ? 'EXTERNAL_ACTION'
      : matched.sideEffect;

  return {
    taskId,
    rawRequest: trimmed,
    category: matched.category,
    supported: true,
    objective: trimmed.slice(0, 200),
    requiredCapabilities: [...matched.capabilities],
    applicationRequirements: [...matched.apps],
    inputData: {
      urls,
      filePaths,
      projectName: extractProjectName(trimmed),
      query: matched.category === 'browser_research' ? trimmed : undefined,
      constraints,
    },
    outputRequirements: [...matched.outputs],
    dependencies: [],
    permissionRequirements: [...matched.permissions],
    sideEffectClass,
    executionLimits: {
      timeoutMs: matched.category === 'multi_application' || matched.category === 'website_creation' ? 120_000 : 45_000,
      maxRetries: sideEffectClass === 'EXTERNAL_ACTION' || sideEffectClass === 'DESTRUCTIVE' ? 0 : 1,
      maxSteps: 12,
    },
    verificationCriteria: matched.criteria.map((c) => ({ ...c })),
    state: 'QUEUED',
    createdAt: Date.now(),
  };
}
