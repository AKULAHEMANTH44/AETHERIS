/**
 * Aetheris Phase 29 — Universal Browser & Web Automation Types.
 * 100% deterministic, zero-LLM, zero-Ollama, zero-API-key, zero-cloud-AI architecture.
 * Online browsing is strictly optional; the independent offline core stays untouched.
 */

export type BrowserEngineFamily = 'edge' | 'chrome' | 'firefox' | 'chromium' | 'http-dom';

export type BrowserSessionState =
  | 'IDLE'
  | 'LAUNCHING'
  | 'ACTIVE'
  | 'NAVIGATING'
  | 'CLOSING'
  | 'CLOSED'
  | 'ERROR'
  | 'INTERRUPTED';

export type BrowserPageLoadStatus = 'idle' | 'loading' | 'loaded' | 'error' | 'blocked';

export interface BrowserCapabilities {
  canLaunchNative: boolean;
  canNavigate: boolean;
  canInspectDom: boolean;
  canExtractText: boolean;
  canInteractElements: boolean;
  canManageTabs: boolean;
  canScreenshot: boolean;
  supportsDownloads: boolean;
  automationProtocol: 'cdp' | 'webdriver' | 'http-dom' | 'none';
}

export interface BrowserDescriptor {
  browserId: string;
  family: BrowserEngineFamily;
  displayName: string;
  executablePath: string | null;
  version: string | null;
  installed: boolean;
  priority: number; // 1 = Edge, 2 = Chrome, 3 = Firefox, etc.
  capabilities: BrowserCapabilities;
  platform: 'win32' | 'darwin' | 'linux' | string;
  notes: string[];
  discoveredAt: number;
}

export interface BrowserTabInfo {
  tabId: string;
  sessionId: string;
  title: string;
  url: string;
  loadStatus: BrowserPageLoadStatus;
  history: string[];
  historyIndex: number;
  isActive: boolean;
  contentHash: string | null;
  lastUpdatedAt: number;
}

export interface BrowserSessionRecord {
  sessionId: string;
  browserId: string;
  browserFamily: BrowserEngineFamily;
  displayName: string;
  engineMode: 'cdp' | 'http-dom';
  state: BrowserSessionState;
  isolatedProfileLabel: string;
  tabs: BrowserTabInfo[];
  activeTabId: string | null;
  currentUrl: string;
  loadStatus: BrowserPageLoadStatus;
  timeoutMs: number;
  createdAt: number;
  lastActivityAt: number;
  closedAt: number | null;
  lastError: string | null;
}

export interface InspectedHeading {
  level: number;
  text: string;
}

export interface InspectedLink {
  text: string;
  href: string;
  isExternal: boolean;
}

export interface InspectedFormField {
  fieldId: string;
  name: string;
  label: string;
  tag: 'input' | 'textarea' | 'select';
  inputType: string;
  required: boolean;
  placeholder: string;
  options: string[];
  isSensitive: boolean;
  sensitiveReason?: string;
  visible: boolean;
  selector: string;
}

export interface InspectedForm {
  formId: string;
  action: string;
  method: string;
  consequential: boolean;
  consequentialReason?: string;
  fields: InspectedFormField[];
  submitLabel: string | null;
}

export interface InspectedButton {
  selector: string;
  text: string;
  accessibleName: string;
  buttonType: string;
  disabled: boolean;
  visible: boolean;
}

export interface InspectedElementDetail {
  selector: string;
  tag: string;
  text: string;
  accessibleName: string;
  role: string;
  inputType?: string;
  visible: boolean;
  disabled: boolean;
  isSensitive: boolean;
  attributes: Record<string, string>;
}

export interface PageInspectionResult {
  url: string;
  title: string;
  inspectedAt: number;
  byteSize: number;
  truncated: boolean;
  contentHash: string;
  changedSincePrevious: boolean;
  untrustedContentNotice: string;
  visibleText: string;
  headings: InspectedHeading[];
  links: InspectedLink[];
  forms: InspectedForm[];
  buttons: InspectedButton[];
  metadata: Record<string, string>;
  limitations: string[];
}

export type EvidenceVerificationLevel = 'verified_page' | 'inferred_metadata' | 'unavailable';

export interface ResearchProviderConfig {
  id: string;
  name: string;
  searchUrlTemplate: string;
  enabled: boolean;
  rateLimitMs: number;
  respectsRobots: boolean;
}

export interface WebResearchSource {
  sourceId: string;
  title: string;
  url: string;
  canonicalUrl: string;
  retrievedAt: number;
  verificationLevel: EvidenceVerificationLevel;
  duplicateOf?: string;
  evidence: string[];
  excerpts: string[];
  headings: string[];
  linksCount: number;
  limitations: string[];
}

export interface WebResearchReport {
  reportId: string;
  query: string;
  createdAt: number;
  sources: WebResearchSource[];
  duplicateCount: number;
  uniqueCount: number;
  comparisonSummary: string[];
  limitations: string[];
}

export type WebWorkflowStepKind =
  | 'navigate'
  | 'research'
  | 'extract'
  | 'inspect_page'
  | 'inspect_form'
  | 'fill_form'
  | 'submit_form'
  | 'download_file'
  | 'screenshot'
  | 'compare_sites';

export interface WebWorkflowStep {
  id: string;
  title: string;
  kind: WebWorkflowStepKind;
  targetUrl?: string;
  query?: string;
  selector?: string;
  payload?: Record<string, unknown>;
  dependsOn: string[];
  requiredCapabilities: string[];
  consequential: boolean;
  requiresApproval: boolean;
  maxRetries: number; // strictly 0 for consequential steps
  timeoutMs: number;
  status: 'pending' | 'preview' | 'awaiting_approval' | 'running' | 'completed' | 'failed' | 'blocked' | 'cancelled';
  outputSummary?: string;
  error?: string;
}

export interface WebWorkflowPlan {
  workflowId: string;
  rawRequest: string;
  targetSite: string | null;
  steps: WebWorkflowStep[];
  startupOrder: string[];
  layers: string[][];
  valid: boolean;
  errors: string[];
  cyclePath?: string[];
  requiresApproval: boolean;
  previewSummary: string[];
  createdAt: number;
}

export interface FormFillPreview {
  previewId: string;
  formId: string;
  url: string;
  mappings: Array<{
    fieldId: string;
    name: string;
    label: string;
    inputType: string;
    valuePreview: string; // masked for sensitive fields
    isSensitive: boolean;
    required: boolean;
    validationError?: string;
  }>;
  missingRequired: string[];
  blockedSensitive: string[];
  valid: boolean;
  consequential: boolean;
  consequentialReason?: string;
  requiresFillApproval: boolean;
  requiresSubmitConfirmation: boolean;
  createdAt: number;
}

export type CommunicationPlatform =
  | 'email-web'
  | 'generic-social'
  | 'instagram'
  | 'linkedin'
  | 'x'
  | 'unsupported';

export interface CommunicationDraft {
  draftId: string;
  channel: 'email' | 'social';
  platform: CommunicationPlatform;
  recipient: string;
  subject?: string;
  body: string;
  conversationTarget?: string;
  supportedForAutomation: boolean;
  supportNote: string;
  status: 'draft' | 'previewed' | 'awaiting_send_confirmation' | 'cancelled' | 'unsupported';
  requiresFinalSendConfirmation: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface BrowserDownloadRecord {
  downloadId: string;
  url: string;
  filename: string;
  safeFilename: string;
  destinationDir: string;
  destinationPath: string;
  mimeType: string;
  expectedSizeBytes: number;
  actualSizeBytes: number;
  status: 'detected' | 'awaiting_approval' | 'approved' | 'downloading' | 'completed' | 'blocked' | 'cancelled' | 'failed';
  requiresApproval: boolean;
  autoExecuteBlocked: boolean;
  error?: string;
  detectedAt: number;
  completedAt: number | null;
}

export interface BrowserSecurityPolicyConfig {
  allowLoopback: boolean;
  allowOnlineHttp: boolean;
  allowLocalFiles: boolean;
  allowedDomains: string[]; // empty = allow any non-blocked domain when allowOnlineHttp=true
  blockedDomains: string[];
  blockedExtensions: string[];
  maxExtractBytes: number;
  maxDownloadBytes: number;
  requireApprovalForDownloads: boolean;
  requireApprovalForFormSubmit: boolean;
  requireApprovalForSendMessage: boolean;
}

export interface BrowserAuditRecord {
  id: string;
  timestamp: number;
  actor: string;
  action: string;
  target: string;
  outcome: 'allowed' | 'denied' | 'blocked' | 'error' | 'stopped' | 'preview';
  reason: string;
  redacted?: boolean;
}

export interface BrowserAgentRole {
  agentId: string;
  agentName: string;
  role: string;
}

/** Exact 11 designated existing Aetheris agents integrated with Phase 29. */
export const BROWSER_AUTOMATION_AGENTS: BrowserAgentRole[] = [
  { agentId: 'jarvis', agentName: 'JARVIS', role: 'Central workflow coordination' },
  { agentId: 'friday', agentName: 'FRIDAY', role: 'Productivity workflows' },
  { agentId: 'oracle', agentName: 'ORACLE', role: 'Research and information retrieval' },
  { agentId: 'gecko', agentName: 'GECKO', role: 'Browser diagnostics' },
  { agentId: 'athena', agentName: 'ATHENA', role: 'Deterministic workflow planning' },
  { agentId: 'zeus', agentName: 'ZEUS', role: 'Browser operation orchestration' },
  { agentId: 'steve', agentName: 'STEVE', role: 'Approved actions' },
  { agentId: 'veronica', agentName: 'VERONICA', role: 'Website and page inspection' },
  { agentId: 'pepper', agentName: 'PEPPER', role: 'Workflow administration' },
  { agentId: 'herald', agentName: 'HERALD', role: 'Notifications' },
  { agentId: 'hulk', agentName: 'HULK', role: 'Emergency stop' },
];
