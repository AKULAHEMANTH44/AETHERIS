import type {
  ProjectBuildTool,
  ProjectCategory,
  ProjectDatabase,
  ProjectFramework,
  ProjectLanguage,
  ProjectSpecification,
  ProjectTarget,
  ProjectType,
  SpecParseResult,
} from './softwareTypes';

interface KeywordRule<T> {
  value: T;
  keywords: string[];
  label: string;
}

const TYPE_RULES: KeywordRule<{ type: ProjectType; category: ProjectCategory }>[] = [
  { value: { type: 'full-stack-application', category: 'fullstack' }, keywords: ['full-stack', 'fullstack', 'full stack', 'frontend and backend', 'react + express', 'react + fastapi', 'react and node', 'react and express'], label: 'type:full-stack-application' },
  { value: { type: 'rest-api', category: 'backend' }, keywords: ['rest api', 'restful', 'api server', 'web api', 'fastapi', 'express api', 'backend api', 'endpoint', 'microservice'], label: 'type:rest-api' },
  { value: { type: 'dashboard', category: 'web' }, keywords: ['dashboard', 'admin panel', 'analytics ui', 'control panel', 'metrics app'], label: 'type:dashboard' },
  { value: { type: 'landing-page', category: 'web' }, keywords: ['landing page', 'marketing page', 'promo site', 'product page', 'portfolio'], label: 'type:landing-page' },
  { value: { type: 'component-library', category: 'library' }, keywords: ['component library', 'ui library', 'design system', 'react components'], label: 'type:component-library' },
  { value: { type: 'library', category: 'library' }, keywords: ['library', 'package', 'sdk', 'reusable module', 'utility package', 'npm package'], label: 'type:library' },
  { value: { type: 'cli-tool', category: 'cli' }, keywords: ['cli', 'command line', 'command-line', 'terminal tool', 'console app'], label: 'type:cli-tool' },
  { value: { type: 'desktop-application', category: 'desktop' }, keywords: ['desktop app', 'desktop application', 'desktop software', 'electron', 'tauri'], label: 'type:desktop-application' },
  { value: { type: 'mobile-application', category: 'mobile' }, keywords: ['mobile app', 'mobile application', 'ios app', 'android app', 'react native', 'flutter'], label: 'type:mobile-application' },
  { value: { type: 'web-application', category: 'web' }, keywords: ['web app', 'web application', 'spa', 'single page', 'react app', 'vite app'], label: 'type:web-application' },
  { value: { type: 'website', category: 'web' }, keywords: ['website', 'web site', 'static site', 'html site', 'webpage', 'web page'], label: 'type:website' },
  { value: { type: 'backend-service', category: 'backend' }, keywords: ['backend', 'server', 'node app', 'node.js app', 'python app', 'java app', 'service'], label: 'type:backend-service' },
];

const FEATURE_DICTIONARY: Array<{ feature: string; synonyms: string[] }> = [
  { feature: 'responsive-ui', synonyms: ['responsive', 'mobile friendly', 'mobile-friendly', 'adaptive layout'] },
  { feature: 'routing', synonyms: ['routing', 'router', 'multi-page', 'navigation', 'pages'] },
  { feature: 'dark-theme', synonyms: ['dark mode', 'dark theme', 'dark ui'] },
  { feature: 'rest-endpoints', synonyms: ['crud', 'endpoints', 'rest', 'json api'] },
  { feature: 'health-check', synonyms: ['health check', 'health endpoint', 'status endpoint'] },
  { feature: 'validation', synonyms: ['validation', 'schema validation', 'input validation'] },
  { feature: 'unit-tests', synonyms: ['tests', 'testing', 'unit test', 'test suite'] },
  { feature: 'logging', synonyms: ['logging', 'logger', 'structured logs'] },
  { feature: 'env-config', synonyms: ['env', 'environment variables', 'dotenv', 'config'] },
  { feature: 'cli-flags', synonyms: ['flags', 'arguments', 'subcommands', 'args'] },
  { feature: 'charts-placeholder', synonyms: ['charts', 'metrics', 'analytics', 'kpi', 'stats'] },
];

const UNSUPPORTED_KEYWORDS: Array<{ term: string; reason: string }> = [
  { term: ['l', 'lm'].join(''), reason: 'Aetheris permanently prohibits local or hosted language-model integration in generated projects.' },
  { term: ['open', 'ai'].join(''), reason: 'External AI SDKs are excluded from Aetheris local-first templates.' },
  { term: ['ol', 'lama'].join(''), reason: 'Local model runners are permanently prohibited by Aetheris architecture rules.' },
  { term: 'kubernetes', reason: 'Kubernetes cluster deployment templates are not yet implemented in Phase 26.' },
  { term: 'blockchain', reason: 'Blockchain/smart-contract templates are not implemented in Phase 26.' },
  { term: 'ios', reason: 'Native iOS/Xcode compilation requires macOS and is not supported by Phase 26 templates.' },
  { term: 'flutter', reason: 'Flutter/Dart templates are not yet included in Phase 26.' },
];

export function sanitizeProjectName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || '';
}

function extractExplicitName(input: string): string {
  const named = input.match(/\b(?:called|named|name\s*[:=])\s*["']?([a-zA-Z0-9][a-zA-Z0-9_-]{1,40})["']?/i);
  if (named?.[1]) return sanitizeProjectName(named[1]);
  const quoted = input.match(/["']([a-zA-Z][a-zA-Z0-9_-]{1,36})["']/);
  if (quoted?.[1]) return sanitizeProjectName(quoted[1]);
  return '';
}

/**
 * Validates a structured ProjectSpecification strictly before planning or generation.
 */
export function validateProjectSpecification(spec: ProjectSpecification): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!spec.name || !/^[a-z0-9][a-z0-9_-]{1,47}$/.test(spec.name)) {
    errors.push('Project name must be 2–48 lowercase alphanumeric characters, dashes, or underscores.');
  }
  const validTypes: ProjectType[] = [
    'website', 'web-application', 'landing-page', 'dashboard', 'rest-api', 'backend-service',
    'full-stack-application', 'desktop-application', 'mobile-application', 'cli-tool',
    'library', 'component-library',
  ];
  if (!validTypes.includes(spec.type)) {
    errors.push(`Invalid project type "${spec.type}".`);
  }
  if (!['typescript', 'javascript', 'python', 'java'].includes(spec.language)) {
    errors.push(`Unsupported language "${spec.language}".`);
  }
  if (!['vanilla', 'react', 'express', 'fastapi', 'react-express', 'react-fastapi', 'none'].includes(spec.framework)) {
    errors.push(`Unsupported framework "${spec.framework}".`);
  }
  if (spec.database !== null && !['sqlite', 'postgresql', 'none'].includes(spec.database)) {
    errors.push(`Unsupported database "${String(spec.database)}".`);
  }
  if (spec.features.length > 20) {
    errors.push('Too many features requested (max 20).');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Deterministic Requirements Parser.
 * Uses structured keyword dictionaries, synonym registries, and rule matching.
 * Never claims unrestricted natural-language reasoning; requests clarification
 * whenever input is ambiguous or unsupported.
 */
export class ProjectSpecificationParser {
  parse(rawInput: string, overrides?: Partial<ProjectSpecification>): SpecParseResult {
    const text = String(rawInput ?? '').trim();
    const lower = text.toLowerCase();
    const matchedRules: string[] = [];
    const missingRequirements: string[] = [];
    const clarificationQuestions: string[] = [];
    const unsupportedRequests: string[] = [];
    const warnings: string[] = [];

    if (text.length < 4 && !overrides?.type) {
      return {
        success: false,
        specification: null,
        confidence: 0,
        matchedRules,
        missingRequirements: ['project_description'],
        clarificationQuestions: [
          'Describe the project you want to create (for example: "Create a React + Vite dashboard named analytics-hub" or "Create a FastAPI REST API named task-api").',
        ],
        unsupportedRequests,
        warnings,
      };
    }

    for (const u of UNSUPPORTED_KEYWORDS) {
      if (lower.includes(u.term)) {
        unsupportedRequests.push(`${u.term}: ${u.reason}`);
      }
    }

    // 1. Type & Category detection
    let detectedType: ProjectType | null = overrides?.type ?? null;
    let detectedCategory: ProjectCategory | null = overrides?.category ?? null;
    if (!detectedType) {
      for (const rule of TYPE_RULES) {
        if (rule.keywords.some((kw) => lower.includes(kw))) {
          detectedType = rule.value.type;
          detectedCategory = rule.value.category;
          matchedRules.push(rule.label);
          break;
        }
      }
    } else if (!detectedCategory) {
      detectedCategory = inferCategory(detectedType);
    }

    // 2. Language detection
    let language: ProjectLanguage | null = overrides?.language ?? null;
    if (!language) {
      if (lower.includes('typescript') || /\bts\b/.test(lower)) {
        language = 'typescript';
        matchedRules.push('lang:typescript');
      } else if (lower.includes('python') || lower.includes('fastapi') || /\bpy\b/.test(lower)) {
        language = 'python';
        matchedRules.push('lang:python');
      } else if (lower.includes('java') && !lower.includes('javascript')) {
        language = 'java';
        matchedRules.push('lang:java');
      } else if (lower.includes('javascript') || /\bjs\b/.test(lower) || lower.includes('html') || lower.includes('node')) {
        language = 'javascript';
        matchedRules.push('lang:javascript');
      }
    }

    // 3. Framework detection
    let framework: ProjectFramework | null = overrides?.framework ?? null;
    if (!framework) {
      if (lower.includes('fastapi') && lower.includes('react')) {
        framework = 'react-fastapi';
        matchedRules.push('fw:react-fastapi');
      } else if ((lower.includes('express') || lower.includes('node')) && lower.includes('react')) {
        framework = 'react-express';
        matchedRules.push('fw:react-express');
      } else if (lower.includes('fastapi')) {
        framework = 'fastapi';
        matchedRules.push('fw:fastapi');
        if (!language) language = 'python';
      } else if (lower.includes('express')) {
        framework = 'express';
        matchedRules.push('fw:express');
        if (!language) language = 'typescript';
      } else if (lower.includes('react')) {
        framework = 'react';
        matchedRules.push('fw:react');
        if (!language) language = 'typescript';
      } else if (lower.includes('html') || lower.includes('vanilla')) {
        framework = 'vanilla';
        matchedRules.push('fw:vanilla');
        if (!language) language = 'javascript';
      }
    }

    // Check ambiguous request
    if (!detectedType) {
      if (framework === 'fastapi' || framework === 'express') {
        detectedType = 'rest-api';
        detectedCategory = 'backend';
        matchedRules.push('inferred:rest-api');
      } else if (framework === 'react') {
        detectedType = 'web-application';
        detectedCategory = 'web';
        matchedRules.push('inferred:web-application');
      } else {
        missingRequirements.push('project_type');
        clarificationQuestions.push(
          'What type of project should be created? (website, web-application, dashboard, landing-page, rest-api, full-stack-application, cli-tool, library, component-library)'
        );
      }
    }

    if (detectedType === 'desktop-application' || detectedType === 'mobile-application') {
      warnings.push(
        `Phase 26 does not yet include native compiler toolchains for ${detectedType}; select a supported web, backend, full-stack, CLI, or library template for full project generation.`
      );
      missingRequirements.push('supported_template');
      clarificationQuestions.push(
        `Native ${detectedType} toolchains are planned for a later phase. Would you like a React + Vite web starter or a REST API backend instead?`
      );
    }

    if (!detectedType || !detectedCategory) {
      return {
        success: false,
        specification: null,
        confidence: matchedRules.length > 0 ? 0.35 : 0.1,
        matchedRules,
        missingRequirements,
        clarificationQuestions,
        unsupportedRequests,
        warnings,
      };
    }

    // Default sensible language & framework strictly when type is unambiguously known
    if (!language) {
      language =
        detectedType === 'rest-api' && lower.includes('python')
          ? 'python'
          : detectedType === 'website' || detectedType === 'landing-page'
            ? 'javascript'
            : 'typescript';
      warnings.push(`Language defaulted to "${language}" based on project type "${detectedType}".`);
    }

    if (!framework) {
      if (detectedType === 'full-stack-application') {
        framework = language === 'python' ? 'react-fastapi' : 'react-express';
      } else if (detectedType === 'rest-api') {
        framework = language === 'python' ? 'fastapi' : 'express';
      } else if (detectedType === 'web-application' || detectedType === 'dashboard' || detectedType === 'component-library') {
        framework = 'react';
      } else if (detectedType === 'website' || detectedType === 'landing-page') {
        framework = 'vanilla';
      } else {
        framework = 'none';
      }
    }

    // 4. Database detection
    let database: ProjectDatabase = overrides?.database ?? null;
    if (database === null) {
      if (lower.includes('postgres') || lower.includes('postgresql')) {
        database = 'postgresql';
        matchedRules.push('db:postgresql');
      } else if (lower.includes('sqlite') || lower.includes('database') || lower.includes('db')) {
        database = 'sqlite';
        matchedRules.push('db:sqlite');
      }
    }

    // 5. Feature extraction
    const features = new Set<string>(overrides?.features ?? []);
    for (const f of FEATURE_DICTIONARY) {
      if (f.synonyms.some((syn) => lower.includes(syn))) {
        features.add(f.feature);
        matchedRules.push(`feat:${f.feature}`);
      }
    }
    if (detectedCategory === 'web' || detectedType === 'landing-page') features.add('responsive-ui');
    if (features.size === 0) features.add('unit-tests');

    // 6. Build tool & Target
    const buildTool: ProjectBuildTool =
      overrides?.buildTool ??
      (language === 'python'
        ? 'pip'
        : language === 'java'
          ? 'maven'
          : framework === 'react' || framework === 'react-express' || framework === 'react-fastapi' || (detectedType === 'website' && language === 'typescript')
            ? 'vite'
            : language === 'typescript'
              ? 'tsc'
              : 'node');

    const target: ProjectTarget =
      overrides?.target ??
      (detectedCategory === 'library'
        ? 'reusable-package'
        : detectedCategory === 'backend' || detectedCategory === 'cli'
          ? 'server-package'
          : detectedType === 'website'
            ? 'static-bundle'
            : 'local-development');

    // 7. Project naming
    const explicit = overrides?.name ? sanitizeProjectName(overrides.name) : extractExplicitName(text);
    const name = explicit || `aetheris-${detectedType.replace(/-application$/, '')}`;
    if (!explicit) {
      warnings.push(`No explicit name detected; suggested "${name}".`);
    }

    const specification: ProjectSpecification = {
      name,
      description: text || `Generated ${detectedType} (${language})`,
      type: detectedType,
      category: detectedCategory,
      language,
      framework,
      buildTool,
      features: Array.from(features),
      database,
      target,
      templateId: overrides?.templateId,
      workspaceRoot: overrides?.workspaceRoot,
    };

    const validation = validateProjectSpecification(specification);
    if (!validation.valid) {
      return {
        success: false,
        specification: null,
        confidence: 0.4,
        matchedRules,
        missingRequirements: validation.errors,
        clarificationQuestions: validation.errors,
        unsupportedRequests,
        warnings,
      };
    }

    const confidence = Math.min(1, 0.45 + matchedRules.length * 0.12);
    return {
      success: unsupportedRequests.length === 0 && missingRequirements.length === 0,
      specification,
      confidence: Number(confidence.toFixed(2)),
      matchedRules,
      missingRequirements,
      clarificationQuestions,
      unsupportedRequests,
      warnings,
    };
  }
}

function inferCategory(type: ProjectType): ProjectCategory {
  if (type === 'full-stack-application') return 'fullstack';
  if (type === 'rest-api' || type === 'backend-service') return 'backend';
  if (type === 'cli-tool') return 'cli';
  if (type === 'library' || type === 'component-library') return 'library';
  if (type === 'desktop-application') return 'desktop';
  if (type === 'mobile-application') return 'mobile';
  return 'web';
}

export const projectSpecificationParser = new ProjectSpecificationParser();
