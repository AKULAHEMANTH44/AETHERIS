import type { PermissionDomain, PermissionRisk } from '../identity/permissionRegistry';
import type { WorkflowDomainCategory, WorkflowSpecification } from './workflowSpecification';

const CATEGORY_RULES: Array<{
  category: WorkflowDomainCategory;
  pattern: RegExp;
  capabilities: string[];
  permissions: PermissionDomain[];
  deliverables: string[];
  risk: PermissionRisk;
}> = [
  {
    category: 'website_creation',
    pattern: /\b(website|landing page|web app|html site|portfolio)\b/i,
    capabilities: ['project.scaffold', 'build.run', 'quality.analyze', 'preview.serve'],
    permissions: ['project.create', 'filesystem.create', 'build.execute', 'test.execute'],
    deliverables: ['project files', 'build verification report', 'static analysis report'],
    risk: 'medium',
  },
  {
    category: 'software_project',
    pattern: /\b(software project|rest api|backend|full-?stack|python app|library|cli tool)\b/i,
    capabilities: ['project.scaffold', 'build.run', 'quality.test.run'],
    permissions: ['project.create', 'filesystem.create', 'build.execute', 'test.execute'],
    deliverables: ['source code files', 'test suite results', 'verification manifest'],
    risk: 'medium',
  },
  {
    category: 'code_edit',
    pattern: /\b(edit code|refactor|patch|update file|modify file|fix bug)\b/i,
    capabilities: ['code.analyze', 'quality.patch', 'quality.test.run'],
    permissions: ['filesystem.read', 'filesystem.update', 'test.execute'],
    deliverables: ['patch preview diff', 'backup record', 're-test report'],
    risk: 'high',
  },
  {
    category: 'build_and_test',
    pattern: /\b(build|compile|run tests|test suite|verify project|quality check)\b/i,
    capabilities: ['build.run', 'quality.discover', 'quality.test.run', 'quality.analyze'],
    permissions: ['filesystem.read', 'build.execute', 'test.execute'],
    deliverables: ['build log', 'test execution record', 'quality assessment'],
    risk: 'medium',
  },
  {
    category: 'browser_research',
    pattern: /\b(research|browse|website docs|look up|extract page|web search)\b/i,
    capabilities: ['browser.navigate', 'browser.extract', 'knowledge.store'],
    permissions: ['browser.navigate', 'browser.extract', 'memory.write'],
    deliverables: ['extracted untrusted evidence', 'summary report'],
    risk: 'medium',
  },
  {
    category: 'desktop_operation',
    pattern: /\b(open app|desktop|window|gui|click|launch application)\b/i,
    capabilities: ['desktop.discover', 'gui.inspect'],
    permissions: ['desktop.discover', 'desktop.interact'],
    deliverables: ['window inspection record', 'postcondition verification'],
    risk: 'high',
  },
  {
    category: 'document_creation',
    pattern: /\b(document|documentation|report|readme|manual|notes)\b/i,
    capabilities: ['knowledge.read', 'filesystem.create'],
    permissions: ['knowledge.read', 'filesystem.create'],
    deliverables: ['structured documentation file'],
    risk: 'low',
  },
  {
    category: 'project_verification',
    pattern: /\b(audit|security check|health check|verify runtime|verify service)\b/i,
    capabilities: ['security.audit', 'runtime.health', 'quality.analyze'],
    permissions: ['filesystem.read', 'network.local', 'security.admin'],
    deliverables: ['security audit report', 'health snapshot'],
    risk: 'medium',
  },
];

const EXTERNAL_BLOCKED_ACTIONS = /\b(send email|publish live|purchase|buy now|delete all|wipe disk|bypass captcha|bypass mfa|commit and push)\b/i;

/**
 * Deterministic Workflow Request Parser (Phase 34).
 * Zero LLMs. Identifies category, required capabilities, permissions, risk,
 * and missing details — asks for clarification instead of inventing requirements.
 */
export function parseWorkflowRequest(rawRequest: string, explicitResource = 'workspace:/active'): WorkflowSpecification {
  const cleaned = String(rawRequest ?? '').trim();
  const missingInformation: string[] = [];

  if (cleaned.length < 4) {
    missingInformation.push('Please provide a clear task objective (at least 4 characters).');
  }

  let matched = CATEGORY_RULES.find((r) => r.pattern.test(cleaned));
  if (!matched) {
    missingInformation.push('Could not reliably classify request category. Specify whether this is website creation, software project, build/test, browser research, desktop operation, documentation, or verification.');
  }

  const category: WorkflowDomainCategory = matched?.category ?? 'unknown';
  const constraints: string[] = [
    'Local-first deterministic execution only (zero LLMs, zero Ollama, zero cloud AI APIs).',
    'Consequential actions require single-use, resource-bound user approval.',
  ];
  if (EXTERNAL_BLOCKED_ACTIONS.test(cleaned)) {
    constraints.push('External/irreversible actions detected (send/publish/purchase/delete/commit) — automatic execution is blocked and requires explicit manual approval.');
  }

  if (explicitResource === 'workspace:/active' && (category === 'code_edit' || category === 'website_creation' || category === 'software_project')) {
    missingInformation.push('Confirm target workspace directory path before live execution.');
  }

  const needsClarification = cleaned.length < 4 || category === 'unknown';

  return {
    specId: `wfspec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    rawRequest: cleaned,
    objective: cleaned || 'Unspecified objective',
    category,
    requirements: matched ? [`Execute validated ${category.replace(/_/g, ' ')} pipeline.`] : [],
    constraints,
    deliverables: matched ? [...matched.deliverables] : [],
    requiredCapabilities: matched ? [...matched.capabilities] : [],
    dependencies: [],
    resourceLimits: {
      maxParallelNodes: 3,
      nodeTimeoutMs: 25_000,
      maxOutputBytes: 128 * 1024,
      maxRetries: 2,
    },
    permissionRequirements: (matched?.permissions ?? []).map((action) => ({
      action,
      resource: explicitResource,
    })),
    riskClassification: EXTERNAL_BLOCKED_ACTIONS.test(cleaned) ? 'critical' : matched?.risk ?? 'high',
    verificationCriteria: ['All required outputs exist and match deterministic postconditions.'],
    completionConditions: ['No failed or blocked mandatory nodes; verification status is VERIFIED.'],
    missingInformation,
    needsClarification,
    dryRun: true,
    createdAt: Date.now(),
  };
}
