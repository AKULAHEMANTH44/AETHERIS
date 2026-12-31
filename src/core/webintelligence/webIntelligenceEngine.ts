import type { BrowserSessionRecord, PageInspectionResult } from '../browser/browserTypes';
import type {
  ClaimComparisonRecord,
  EvidenceConfidenceAssessment,
  ResearchEvidenceRecord,
  ResearchSourceRecord,
} from '../research/researchSpecification';

export const MAX_FETCH_BYTES = 2 * 1024 * 1024; // 2 MB bounded fetch limit
export const MAX_REDIRECT_HOPS = 5;
export const MAX_SESSIONS_PER_PRINCIPAL = 4;
export const RATE_LIMIT_PER_DOMAIN_MS = 1_000;
export const DEFAULT_WEB_APPROVAL_TTL_MS = 120_000;
export const MAX_WEBSITE_FILES = 100;
export const FETCH_TIMEOUT_MS = 8_000;

export type WebOperationState =
  | 'READY'
  | 'RUNNING'
  | 'AWAITING_APPROVAL'
  | 'COMPLETED'
  | 'BLOCKED'
  | 'UNSUPPORTED'
  | 'FAILED'
  | 'HALTED';

export type WebsiteTemplateMode =
  | 'web-html-js'
  | 'web-landing-page'
  | 'web-react-vite'
  | 'web-ts-vite'
  | 'web-dashboard';

export type DeploymentReadinessState =
  | 'NOT_DEPLOYED'
  | 'PLAN_READY'
  | 'APPROVAL_REQUIRED'
  | 'NO_REAL_DEPLOYMENT_ADAPTER'
  | 'DEPLOY_CONFIRMED'
  | 'DEPLOY_FAILED';

export interface WebSecurityEvent {
  eventId: string;
  timestamp: number;
  principalId: string;
  agentId: string;
  action: string;
  target: string;
  outcome: 'allowed' | 'blocked' | 'requires_approval' | 'halted' | 'failed';
  reason: string;
  flags: string[];
}

export interface WebSessionContext {
  sessionId: string;
  ownerPrincipalId: string;
  browserId: string;
  displayName: string;
  engineMode: 'cdp' | 'http-dom';
  isolatedProfileLabel: string;
  canScreenshot: boolean;
  canExecuteJs: boolean;
  state: BrowserSessionRecord['state'];
  currentUrl: string;
  tabCount: number;
  createdAt: number;
}

export interface AccessibleElementSummary {
  selector: string;
  tag: string;
  role: string;
  accessibleName: string;
  visible: boolean;
  disabled: boolean;
  isSensitive: boolean;
}

export interface ExtractedDomSummary {
  url: string;
  title: string;
  inspectedAt: number;
  contentHash: string;
  byteSize: number;
  truncated: boolean;
  untrustedContentNotice: string;
  promptInjectionFlags: string[];
  headings: Array<{ level: number; text: string }>;
  links: Array<{ text: string; href: string; isExternal: boolean }>;
  images: Array<{ alt: string; src: string; hasAlt: boolean }>;
  tables: Array<{ headers: string[]; rows: string[][] }>;
  accessibleElements: AccessibleElementSummary[];
  visibleText: string;
  rawInspection: PageInspectionResult;
}

export interface StructuredWebData {
  url: string;
  extractedAt: number;
  jsonLdObjects: Array<Record<string, unknown>>;
  openGraph: Record<string, string>;
  twitterCard: Record<string, string>;
  tableRecords: Array<Array<Record<string, string>>>;
  microdataItems: Array<{ type?: string; props: Record<string, string> }>;
  limitations: string[];
}

export interface WebChangeSnapshot {
  snapshotId: string;
  targetRef: string;
  kind: 'live_page' | 'website_project';
  previousHash: string | null;
  currentHash: string;
  changed: boolean;
  byteDelta: number;
  addedHeadings: string[];
  removedHeadings: string[];
  addedLinksCount: number;
  removedLinksCount: number;
  capturedAt: number;
}

export interface AccessibilityCheckItem {
  ruleId: string;
  severity: 'info' | 'warning' | 'error';
  passed: boolean;
  message: string;
}

export interface AccessibilityAuditResult {
  passed: boolean;
  score: number;
  responsiveMetaPresent: boolean;
  responsiveCssPresent: boolean;
  checks: AccessibilityCheckItem[];
}

export interface WebsiteRouteInventory {
  path: string;
  sourceFile: string;
  title: string;
  kind: 'page' | 'component' | 'asset' | 'config';
}

export interface ManagedWebsiteProject {
  projectId: string;
  name: string;
  ownerPrincipalId: string;
  templateId: WebsiteTemplateMode;
  workspaceRoot: string;
  filesMap: Record<string, string>;
  routes: WebsiteRouteInventory[];
  components: string[];
  assets: string[];
  accessibility: AccessibilityAuditResult;
  staticValidationPassed: boolean;
  buildVerified: boolean;
  previewUrl: string | null;
  backups: Array<{ backupId: string; timestamp: number; filesMap: Record<string, string>; reason: string }>;
  createdAt: number;
  updatedAt: number;
}

export interface DeploymentPlan {
  planId: string;
  projectId: string;
  projectName: string;
  ownerPrincipalId: string;
  targetAdapterId: string;
  buildCommand: string;
  outputDir: string;
  assetFiles: string[];
  preflightChecks: Array<{ label: string; passed: boolean; detail: string }>;
  readinessState: DeploymentReadinessState;
  requiresApproval: true;
  approvalId?: string;
  deployedUrl?: string;
  confirmedByAdapter: boolean;
  note: string;
  createdAt: number;
}

export interface WebEvidenceBundle {
  bundleId: string;
  query: string;
  sources: ResearchSourceRecord[];
  comparisons: ClaimComparisonRecord[];
  evidence: ResearchEvidenceRecord[];
  assessments: EvidenceConfidenceAssessment[];
  indexedRecordIds: string[];
  graphEdgesAdded: number;
  conflictingClaimsCount: number;
  outdatedClaimsCount: number;
  unsupportedClaimsCount: number;
  createdAt: number;
}
