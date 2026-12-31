import type {
  ProjectValidationReport,
  ValidationIssue,
} from './softwareTypes';
import { templateRegistry } from './templateRegistry';

/**
 * Deterministic static project validator.
 * Checks required files, JSON manifest syntax, dependency declarations,
 * local import references, test file presence, and build configuration.
 * NEVER claims compilation or runtime succeeded from static checks alone.
 */
export class ProjectValidationEngine {
  validate(
    projectPath: string,
    templateId: string,
    filesMap: Record<string, string>
  ): ProjectValidationReport {
    const issues: ValidationIssue[] = [];
    const missingRequiredFiles: string[] = [];
    const template = templateRegistry.get(templateId);
    const paths = Object.keys(filesMap);

    if (!template) {
      issues.push({
        severity: 'error',
        ruleId: 'template.missing',
        message: `Template "${templateId}" is not registered in TemplateRegistry.`,
      });
    } else {
      for (const rule of template.files) {
        if (rule.required && !(rule.relativePath in filesMap)) {
          missingRequiredFiles.push(rule.relativePath);
          issues.push({
            severity: 'error',
            ruleId: 'file.required_missing',
            file: rule.relativePath,
            message: `Required file "${rule.relativePath}" is missing.`,
          });
        }
      }
    }

    // Check JSON manifests & configs
    for (const rel of paths) {
      if (rel.endsWith('.json')) {
        try {
          const parsed = JSON.parse(filesMap[rel]) as Record<string, unknown>;
          if (rel.endsWith('package.json')) {
            if (typeof parsed.name !== 'string' || !parsed.name.trim()) {
              issues.push({
                severity: 'error',
                ruleId: 'manifest.name_missing',
                file: rel,
                message: 'package.json is missing a valid "name" string.',
              });
            }
            if (!parsed.scripts || typeof parsed.scripts !== 'object') {
              issues.push({
                severity: 'warning',
                ruleId: 'manifest.scripts_missing',
                file: rel,
                message: 'package.json has no "scripts" object defined.',
              });
            }
          }
        } catch (err) {
          issues.push({
            severity: 'error',
            ruleId: 'config.invalid_json',
            file: rel,
            message: `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}.`,
          });
        }
      }
    }

    // Check local relative imports inside TS/JS/MJS files
    for (const rel of paths) {
      if (!/\.(ts|tsx|js|jsx|mjs)$/.test(rel)) continue;
      const src = filesMap[rel];
      const importRegex = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g;
      let match: RegExpExecArray | null;
      while ((match = importRegex.exec(src)) !== null) {
        const spec = match[1];
        const resolved = resolveRelativeImport(rel, spec);
        const candidates = [
          resolved,
          `${resolved}.ts`,
          `${resolved}.tsx`,
          `${resolved}.js`,
          `${resolved}.jsx`,
          `${resolved}.mjs`,
          `${resolved}/index.ts`,
          `${resolved}/index.tsx`,
          `${resolved}/index.js`,
        ];
        if (!candidates.some((c) => c in filesMap)) {
          issues.push({
            severity: 'warning',
            ruleId: 'import.unresolved_local',
            file: rel,
            message: `Local import "${spec}" could not be matched to a generated file.`,
          });
        }
      }
    }

    // Test presence check
    const hasTests = paths.some((p) => /(^|\/)tests?\//.test(p) || /\.(test|spec)\./.test(p));
    if (!hasTests) {
      issues.push({
        severity: 'warning',
        ruleId: 'tests.missing',
        message: 'No test files detected in the project structure.',
      });
    }

    // Zero prohibited AI/LLM dependency check inside generated manifests
    for (const rel of paths) {
      if (rel.endsWith('package.json') || rel.endsWith('requirements.txt')) {
        const lower = filesMap[rel].toLowerCase();
        const bannedTokens = [
          ['ol', 'lama'].join(''),
          ['open', 'ai'].join(''),
          ['@anthropic', '-ai'].join(''),
          ['@google/', 'genai'].join(''),
        ];
        for (const banned of bannedTokens) {
          if (lower.includes(banned)) {
            issues.push({
              severity: 'error',
              ruleId: 'policy.prohibited_dependency',
              file: rel,
              message: `Prohibited external AI/LLM dependency reference detected: "${banned}".`,
            });
          }
        }
      }
    }

    const errorCount = issues.filter((i) => i.severity === 'error').length;
    const passed = errorCount === 0 && missingRequiredFiles.length === 0;

    return {
      projectPath,
      templateId,
      validatedAt: Date.now(),
      staticValidationPassed: passed,
      buildVerified: false,
      runtimeVerified: false,
      checkedFilesCount: paths.length,
      missingRequiredFiles,
      issues,
      summary: passed
        ? `Static validation PASSED (${paths.length} files, ${issues.length} warning/info). Build & runtime NOT yet verified.`
        : `Static validation FAILED (${errorCount} error(s), ${missingRequiredFiles.length} missing required file(s)).`,
    };
  }
}

function resolveRelativeImport(fromRel: string, spec: string): string {
  const baseParts = fromRel.split('/');
  baseParts.pop();
  for (const part of spec.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') baseParts.pop();
    else baseParts.push(part);
  }
  return baseParts.join('/');
}

export const projectValidationEngine = new ProjectValidationEngine();
