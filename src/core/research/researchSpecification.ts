import type { PermissionDomain } from '../identity/permissionRegistry';

export type ResearchCategory =
  | 'technical'
  | 'software_programming'
  | 'scientific'
  | 'educational'
  | 'product_comparison'
  | 'documentation'
  | 'historical'
  | 'project_research'
  | 'multi_source'
  | 'unknown';

export type ResearchTimeSensitivity = 'timeless' | 'recent' | 'current_realtime';

export type ResearchOutputFormat = 'markdown' | 'json' | 'pdf_printable';

export type ResearchOriginKind =
  | 'local_available'
  | 'online_retrieved'
  | 'user_provided'
  | 'previously_indexed';

export type ResearchSourceType =
  | 'browser_web'
  | 'local_document'
  | 'pdf_docx'
  | 'txt_markdown'
  | 'knowledge_index'
  | 'project_docs'
  | 'json_csv'
  | 'user_url'
  | 'public_docs_web';

export type EvidenceVerificationLabel =
  | 'VERIFIED'
  | 'CORROBORATED'
  | 'PARTIALLY_SUPPORTED'
  | 'CONFLICTING'
  | 'OUTDATED'
  | 'UNVERIFIED'
  | 'INSUFFICIENT_EVIDENCE';

export interface ResearchSpecification {
  specId: string;
  rawRequest: string;
  objective: string;
  category: ResearchCategory;
  questionsToAnswer: string[];
  requiredEvidence: string[];
  timeSensitivity: ResearchTimeSensitivity;
  sourceRequirements: ResearchSourceType[];
  scope: string[];
  exclusions: string[];
  outputFormat: ResearchOutputFormat;
  verificationRequirements: string[];
  missingInformation: string[];
  needsClarification: boolean;
  createdAt: number;
}

export interface ResearchPlanStep {
  stepId: string;
  title: string;
  phase: 'plan' | 'collect' | 'parse' | 'extract' | 'verify' | 'index' | 'report';
  agentId: string;
  requiredPermission: PermissionDomain;
  dependsOn: string[];
  status: 'pending' | 'running' | 'completed' | 'blocked' | 'skipped' | 'failed';
  detail?: string;
}

export interface ResearchPlan {
  planId: string;
  specId: string;
  steps: ResearchPlanStep[];
  createdAt: number;
}

export interface ResearchSourceInput {
  sourceId?: string;
  sourceType: ResearchSourceType;
  originKind: ResearchOriginKind;
  title: string;
  urlOrPath: string;
  rawContent?: string;
  rawBytes?: Uint8Array;
  publicationDate?: string;
  staleAfterMs?: number;
  respectsRobots?: boolean;
  requiresAuth?: boolean;
  behindPaywallOrCaptcha?: boolean;
}

export interface ResearchSourceRecord {
  sourceId: string;
  sourceType: ResearchSourceType;
  originKind: ResearchOriginKind;
  title: string;
  urlOrPath: string;
  canonicalRef: string;
  contentChecksum: string;
  previousChecksum?: string;
  contentChangedSincePrevious: boolean;
  duplicateOfSourceId?: string;
  retrievedAt: number;
  publicationDate?: string;
  staleAfterMs: number;
  isOutdated: boolean;
  outdatedReason?: string;
  reverifyScheduledAt: number;
  available: boolean;
  unavailableReason?: string;
  trust: 'trusted_internal' | 'user_provided' | 'untrusted_external';
  executable: false;
  securityFlags: string[];
  bytesSize: number;
  limitations: string[];
}

export interface ParsedResearchSection {
  sectionId: string;
  heading: string;
  location: string;
  text: string;
  publicationDate?: string;
}

export interface ParsedResearchDocument {
  sourceId: string;
  title: string;
  sections: ParsedResearchSection[];
  fullText: string;
  publicationDate?: string;
  tablesCount: number;
  limitations: string[];
}

export type ResearchClaimKind =
  | 'claim'
  | 'definition'
  | 'technical_spec'
  | 'date'
  | 'numeric'
  | 'entity'
  | 'relationship'
  | 'version'
  | 'quote';

export interface ResearchClaim {
  claimId: string;
  sourceId: string;
  claimKind: ResearchClaimKind;
  subject: string;
  attribute: string;
  statement: string;
  rawValue: string;
  normalizedValue: string;
  numericValue?: number;
  unit?: string;
  normalizedNumericValue?: number;
  normalizedUnit?: string;
  normalizedDateIso?: string;
  versionTag?: string;
  excerpt: string;
  exactLocation: string;
  sectionOrPage: string;
  extractionMethod: string;
}

export interface EvidenceTrackingFlags {
  sourceExists: boolean;
  sourceAuthentic: boolean;
  claimSupported: boolean;
  independentCorroboration: boolean;
  currentlyValid: boolean;
}

export interface ResearchEvidenceRecord {
  evidenceId: string;
  claimId: string;
  sourceId: string;
  sourceType: ResearchSourceType;
  originKind: ResearchOriginKind;
  urlOrFileRef: string;
  retrievalTimestamp: number;
  publicationDate?: string;
  sectionOrPage: string;
  supportingText: string;
  extractionMethod: string;
  verificationStatus: EvidenceVerificationLabel;
  sourceVersionOrChecksum: string;
  tracking: EvidenceTrackingFlags;
  knowledgeRecordId?: string;
}

export type ContradictionKind =
  | 'corroborated'
  | 'contradictory'
  | 'conflicting_dates'
  | 'conflicting_numbers'
  | 'version_mismatch'
  | 'outdated'
  | 'unsupported';

export interface ClaimComparisonRecord {
  comparisonId: string;
  subject: string;
  attribute: string;
  kind: ContradictionKind;
  unresolved: boolean;
  claimIds: string[];
  sourceIds: string[];
  values: Array<{
    claimId: string;
    sourceId: string;
    sourceTitle: string;
    rawValue: string;
    normalizedValue: string;
    exactLocation: string;
    isOutdated: boolean;
  }>;
  explanation: string;
}

export interface ConfidenceFactorItem {
  name:
    | 'directness'
    | 'provenance'
    | 'freshness'
    | 'independent_corroboration'
    | 'extraction_quality'
    | 'internal_consistency'
    | 'verification_completeness';
  rating: 'high' | 'moderate' | 'low' | 'insufficient';
  explanation: string;
}

export interface EvidenceConfidenceAssessment {
  claimId: string;
  label: EvidenceVerificationLabel;
  factors: ConfidenceFactorItem[];
  calibratedProbabilityNote: 'Factors are evaluated deterministically and individually; no uncalibrated numerical probability score is fabricated.';
  summary: string;
}

export interface ResearchCitationRecord {
  citationNumber: number;
  citationId: string;
  sourceId: string;
  sourceTitle: string;
  sourceType: ResearchSourceType;
  originKind: ResearchOriginKind;
  urlOrFileRef: string;
  checksum: string;
  sectionOrPage: string;
  retrievedAt: number;
  publicationDate?: string;
  excerpt: string;
  integrityValid: boolean;
  integrityDetail: string;
}

export interface ResearchFindingItem {
  findingId: string;
  text: string;
  claimIds: string[];
  evidenceIds: string[];
  citationNumbers: number[];
  verificationLabel: EvidenceVerificationLabel;
}

export interface ResearchReport {
  reportId: string;
  specId: string;
  createdAt: number;
  outputFormat: ResearchOutputFormat;
  objective: string;
  scopeAndMethodology: string;
  executiveSummary: string;
  findings: ResearchFindingItem[];
  directlySupportedFacts: Array<{ text: string; citationNumbers: number[]; evidenceId: string }>;
  analyticalConclusions: Array<{ text: string; basedOnFindingIds: string[] }>;
  supportingEvidence: ResearchEvidenceRecord[];
  sourceCitations: ResearchCitationRecord[];
  conflictingInformation: ClaimComparisonRecord[];
  unverifiedClaims: ResearchClaim[];
  unresolvedQuestions: string[];
  limitations: string[];
  finalConclusions: string;
  serializedMarkdown: string;
  serializedJson: string;
  serializedPrintableHtml: string;
}

export interface ResearchTimelineEntry {
  timestamp: number;
  stage: string;
  agentId: string;
  detail: string;
  outcome: 'ok' | 'warning' | 'blocked' | 'failed';
}

export interface ResearchSessionResult {
  sessionId: string;
  specification: ResearchSpecification;
  plan: ResearchPlan;
  sources: ResearchSourceRecord[];
  claims: ResearchClaim[];
  evidence: ResearchEvidenceRecord[];
  comparisons: ClaimComparisonRecord[];
  confidenceAssessments: EvidenceConfidenceAssessment[];
  citations: ResearchCitationRecord[];
  report: ResearchReport;
  timeline: ResearchTimelineEntry[];
  overallStatus: EvidenceVerificationLabel;
  haltedByEmergencyStop: boolean;
  honestNotice: string;
}
