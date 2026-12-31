import type {
  ResearchCategory,
  ResearchOutputFormat,
  ResearchSourceType,
  ResearchSpecification,
  ResearchTimeSensitivity,
} from './researchSpecification';

const CATEGORY_RULES: Array<{
  category: ResearchCategory;
  pattern: RegExp;
  sources: ResearchSourceType[];
  evidence: string[];
}> = [
  {
    category: 'product_comparison',
    pattern: /\b(compare|comparison|versus|vs\.?|benchmark|difference between|alternatives)\b/i,
    sources: ['local_document', 'project_docs', 'knowledge_index', 'json_csv', 'public_docs_web'],
    evidence: ['comparable specifications', 'numeric benchmarks with units', 'version tags', 'contradiction check'],
  },
  {
    category: 'software_programming',
    pattern: /\b(code|typescript|javascript|python|api|library|framework|compiler|runtime|software|bug|package)\b/i,
    sources: ['project_docs', 'txt_markdown', 'json_csv', 'knowledge_index', 'public_docs_web'],
    evidence: ['technical specifications', 'version numbers', 'file/section citations'],
  },
  {
    category: 'documentation',
    pattern: /\b(documentation|docs|manual|spec|specification|reference|readme|guide)\b/i,
    sources: ['project_docs', 'txt_markdown', 'pdf_docx', 'public_docs_web'],
    evidence: ['document sections', 'definitions', 'exact quotations'],
  },
  {
    category: 'scientific',
    pattern: /\b(science|scientific|physics|biology|chemistry|experiment|hypothesis|clinical|paper|dataset|statistics)\b/i,
    sources: ['pdf_docx', 'json_csv', 'local_document', 'knowledge_index'],
    evidence: ['numeric measurements with units', 'publication dates', 'independent corroboration'],
  },
  {
    category: 'historical',
    pattern: /\b(history|historical|timeline|chronology|year|archive|founded|evolution)\b/i,
    sources: ['local_document', 'pdf_docx', 'knowledge_index', 'public_docs_web'],
    evidence: ['normalized dates', 'source provenance', 'chronological consistency'],
  },
  {
    category: 'educational',
    pattern: /\b(learn|explain|study|concept|definition|tutorial|curriculum|overview)\b/i,
    sources: ['local_document', 'txt_markdown', 'knowledge_index', 'public_docs_web'],
    evidence: ['verified definitions', 'section references'],
  },
  {
    category: 'project_research',
    pattern: /\b(project|workspace|aetheris|repository|architecture|audit|codebase|phase)\b/i,
    sources: ['project_docs', 'knowledge_index', 'txt_markdown', 'json_csv'],
    evidence: ['local workspace files', 'cross-modal index records', 'graph links'],
  },
  {
    category: 'multi_source',
    pattern: /\b(cross[- ]check|multi[- ]source|verify|contradict|corroborate|investigate|sources)\b/i,
    sources: ['local_document', 'knowledge_index', 'project_docs', 'browser_web'],
    evidence: ['multiple independent sources', 'conflict matrix', 'citation integrity checks'],
  },
  {
    category: 'technical',
    pattern: /\b(technical|architecture|system|protocol|security|performance|network|hardware|database)\b/i,
    sources: ['local_document', 'project_docs', 'knowledge_index', 'public_docs_web'],
    evidence: ['technical specifications', 'metrics and units', 'version references'],
  },
];

function extractQuestions(raw: string): string[] {
  const qs = raw
    .split(/(?<=[?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.endsWith('?') && s.length >= 6);
  if (qs.length > 0) return qs.slice(0, 8);
  return [`What verifiable evidence exists for: ${raw.trim().slice(0, 140)}?`];
}

function detectTimeSensitivity(raw: string): ResearchTimeSensitivity {
  if (/\b(today|latest|current|now|2025|2026|real[- ]?time|up[- ]to[- ]date|newest|breaking)\b/i.test(raw)) {
    return 'current_realtime';
  }
  if (/\b(recent|modern|this year|last year)\b/i.test(raw)) {
    return 'recent';
  }
  return 'timeless';
}

function detectOutputFormat(raw: string): ResearchOutputFormat {
  if (/\b(json format|export json|as json)\b/i.test(raw)) return 'json';
  if (/\b(pdf|printable report|export pdf)\b/i.test(raw)) return 'pdf_printable';
  return 'markdown';
}

function extractExclusions(raw: string): string[] {
  const exclusions: string[] = [
    'Unverified speculation or fabricated claims',
    'Login-gated, paywalled, CAPTCHA-protected, or robots-disallowed sources',
  ];
  const m = raw.match(/\b(?:excluding|without|ignore|skip)\s+([^.;,]{3,80})/gi);
  if (m) {
    for (const part of m.slice(0, 4)) exclusions.push(part.trim());
  }
  return exclusions;
}

/**
 * Deterministic Research Intent & Specification Parser (Phase 35).
 * Zero LLMs. Extracts objective, questions, evidence criteria, time sensitivity,
 * sources, scope, exclusions, output format, and missing clarification flags.
 */
export function parseResearchRequest(
  rawRequest: string,
  options: {
    explicitSources?: ResearchSourceType[];
    outputFormat?: ResearchOutputFormat;
    timeSensitivity?: ResearchTimeSensitivity;
  } = {}
): ResearchSpecification {
  const cleaned = String(rawRequest ?? '').trim();
  const missingInformation: string[] = [];

  if (cleaned.length < 6) {
    missingInformation.push('Research objective is too brief (minimum 6 characters required).');
  }

  const matched = CATEGORY_RULES.find((r) => r.pattern.test(cleaned));
  const category: ResearchCategory = matched?.category ?? 'unknown';

  if (category === 'unknown' && cleaned.length >= 6) {
    missingInformation.push(
      'Unable to reliably categorize research topic. Clarify subject domain (technical, software, scientific, educational, comparison, documentation, historical, or project).'
    );
  }

  if (category === 'product_comparison' && !/\b(vs\.?|versus|and|between|,)\b/i.test(cleaned)) {
    missingInformation.push('Comparison requested, but two or more distinct subjects were not clearly named.');
  }

  const timeSensitivity = options.timeSensitivity ?? detectTimeSensitivity(cleaned);
  const outputFormat = options.outputFormat ?? detectOutputFormat(cleaned);
  const sourceRequirements: ResearchSourceType[] =
    options.explicitSources && options.explicitSources.length > 0
      ? [...options.explicitSources]
      : matched
        ? [...matched.sources]
        : ['local_document', 'knowledge_index'];

  const needsClarification = cleaned.length < 6 || (category === 'unknown' && (!options.explicitSources || options.explicitSources.length === 0));

  const scope = [
    `Category: ${category.replace(/_/g, ' ')}`,
    `Allowed source adapters: ${sourceRequirements.join(', ')}`,
    timeSensitivity === 'current_realtime'
      ? 'Time-sensitive: current accessible evidence required before reporting'
      : 'Local and authorized evidence retrieval',
  ];

  const verificationRequirements = [
    'Every factual finding must map to an evidence record and valid source citation',
    'Numerical units and dates must be normalized before comparison',
    'Unresolved contradictions must be reported explicitly without picking an arbitrary winner',
    'All retrieved external text is treated strictly as untrusted data',
  ];

  return {
    specId: `rspec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    rawRequest: cleaned,
    objective: cleaned || 'Unspecified research objective',
    category,
    questionsToAnswer: cleaned.length >= 6 ? extractQuestions(cleaned) : [],
    requiredEvidence: matched ? [...matched.evidence] : ['verifiable source excerpts and provenance'],
    timeSensitivity,
    sourceRequirements,
    scope,
    exclusions: extractExclusions(cleaned),
    outputFormat,
    verificationRequirements,
    missingInformation,
    needsClarification,
    createdAt: Date.now(),
  };
}
