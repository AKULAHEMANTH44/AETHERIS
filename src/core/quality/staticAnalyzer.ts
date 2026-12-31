import type {
  StaticAnalysisReport,
  StaticFinding,
  SupportedAnalysisLanguage,
} from './qualityTypes.js';

export interface ProjectSourceFile {
  relativePath: string;
  content: string;
}

function detectLanguage(filePath: string): SupportedAnalysisLanguage | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.ts') || lower.endsWith('.tsx')) return 'typescript';
  if (lower.endsWith('.js') || lower.endsWith('.jsx') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'javascript';
  if (lower.endsWith('.py')) return 'python';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.json')) return 'json';
  return null;
}

function findLineNumber(text: string, index: number): number {
  return text.slice(0, Math.max(0, index)).split('\n').length;
}

function makeFinding(partial: Omit<StaticFinding, 'id'>): StaticFinding {
  return {
    id: `sf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ...partial,
  };
}

/**
 * Deterministic Static Code Analysis Engine for TS, JS, Python, HTML, CSS, JSON.
 * Uses structural/lexical rules only — never invents semantic analysis claims.
 */
export function runStaticAnalysis(projectRoot: string, files: ProjectSourceFile[]): StaticAnalysisReport {
  const findings: StaticFinding[] = [];
  const langsUsed = new Set<SupportedAnalysisLanguage>();
  const pathSet = new Set(files.map((f) => f.relativePath.replace(/\\/g, '/').replace(/^\.\//, '')));

  let filesAnalyzed = 0;

  for (const file of files) {
    const rel = file.relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
    const lang = detectLanguage(rel);
    if (!lang) continue;
    filesAnalyzed += 1;
    langsUsed.add(lang);
    const content = file.content ?? '';

    if (lang === 'json') {
      try {
        const parsed = JSON.parse(content) as Record<string, unknown>;
        if (rel.endsWith('package.json')) {
          const scripts = (parsed.scripts ?? {}) as Record<string, string>;
          for (const [k, cmd] of Object.entries(scripts)) {
            if (typeof cmd === 'string' && /(rm\s+-rf\s+\/|curl\s+.*\|\s*(sh|bash)|powershell\s+-enc)/i.test(cmd)) {
              findings.push(makeFinding({
                language: 'json',
                category: 'unsafe_config',
                severity: 'critical',
                file: rel,
                line: null,
                column: null,
                message: `Potentially unsafe command in package.json script "${k}".`,
                explanation: 'Script contains a destructive or remote pipe-to-shell pattern.',
                suggestedAction: 'Review this script manually before executing any commands.',
              }));
            }
          }
          if (!parsed.name) {
            findings.push(makeFinding({
              language: 'json',
              category: 'suspicious_config',
              severity: 'warning',
              file: rel,
              line: 1,
              column: 1,
              message: 'package.json is missing a "name" field.',
              explanation: 'Package manifests normally declare a unique package name.',
              suggestedAction: 'Add a valid "name" property to package.json.',
            }));
          }
        }
      } catch (err) {
        findings.push(makeFinding({
          language: 'json',
          category: 'invalid_json',
          severity: 'error',
          file: rel,
          line: 1,
          column: 1,
          message: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
          explanation: 'The JSON parser could not parse this file.',
          suggestedAction: 'Check trailing commas, missing quotes, or unbalanced braces.',
        }));
      }
    }

    if (lang === 'javascript' || lang === 'typescript') {
      // Unresolved relative imports (deterministic path lookup)
      const importRe = /(?:import\s+[\s\S]*?\s+from\s+|require\s*\(\s*)['"](\.[^'"]+)['"]/g;
      let im: RegExpExecArray | null;
      const baseDir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
      while ((im = importRe.exec(content)) !== null) {
        const spec = im[1];
        const parts = (baseDir ? `${baseDir}/${spec}` : spec).split('/');
        const stack: string[] = [];
        for (const p of parts) {
          if (p === '.' || !p) continue;
          if (p === '..') stack.pop();
          else stack.push(p);
        }
        const resolvedBase = stack.join('/').replace(/\.js$/, '');
        const candidates = [
          stack.join('/'),
          `${resolvedBase}.ts`,
          `${resolvedBase}.tsx`,
          `${resolvedBase}.js`,
          `${resolvedBase}.mjs`,
          `${resolvedBase}.cjs`,
          `${resolvedBase}/index.ts`,
          `${resolvedBase}/index.js`,
        ];
        if (!candidates.some((c) => pathSet.has(c))) {
          findings.push(makeFinding({
            language: lang,
            category: 'unresolved_reference',
            severity: 'error',
            file: rel,
            line: findLineNumber(content, im.index),
            column: 1,
            message: `Unresolved local import "${spec}".`,
            explanation: 'Referenced local module could not be located in the inspected project file set.',
            suggestedAction: 'Verify the relative path and file extension.',
          }));
        }
      }

      // Duplicate top-level const/let/function declarations
      const seenDecls = new Map<string, number>();
      const declRe = /^(?:export\s+)?(?:const|let|function)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\b/gm;
      let dm: RegExpExecArray | null;
      while ((dm = declRe.exec(content)) !== null) {
        const name = dm[1];
        const line = findLineNumber(content, dm.index);
        if (seenDecls.has(name)) {
          findings.push(makeFinding({
            language: lang,
            category: 'duplicate_declaration',
            severity: 'error',
            file: rel,
            line,
            column: 1,
            message: `Duplicate top-level declaration "${name}" (first seen on line ${seenDecls.get(name)}).`,
            explanation: 'Declaring the same identifier twice at module scope causes a syntax/compile error.',
            suggestedAction: 'Rename or remove the duplicate declaration.',
          }));
        } else {
          seenDecls.set(name, line);
        }
      }

      // Unsafe eval / Function patterns
      const unsafeRe = /\b(eval\s*\(|new\s+Function\s*\(|innerHTML\s*=)/g;
      let um: RegExpExecArray | null;
      while ((um = unsafeRe.exec(content)) !== null) {
        findings.push(makeFinding({
          language: lang,
          category: 'unsafe_config',
          severity: 'warning',
          file: rel,
          line: findLineNumber(content, um.index),
          column: 1,
          message: `Potentially unsafe dynamic pattern "${um[1].trim()}" detected.`,
          explanation: 'Dynamic code execution or raw HTML sinks increase injection risk.',
          suggestedAction: 'Replace with deterministic logic or safe DOM text APIs.',
        }));
      }

      // Reliable local bracket balance check
      const opens = (content.match(/\{/g) ?? []).length;
      const closes = (content.match(/\}/g) ?? []).length;
      if (opens !== closes) {
        findings.push(makeFinding({
          language: lang,
          category: 'syntax',
          severity: 'error',
          file: rel,
          line: null,
          column: null,
          message: `Unbalanced curly braces: ${opens} "{" vs ${closes} "}".`,
          explanation: 'Mismatched braces indicate a likely syntax error.',
          suggestedAction: 'Check block closures and template literals.',
        }));
      }
    }

    if (lang === 'python') {
      const lines = content.split('\n');
      lines.forEach((lineText, idx) => {
        if (/^\s*(def|class|if|elif|else|for|while|try|except|finally)\b.*[^:\s\\]\s*$/.test(lineText) && !lineText.trim().startsWith('#')) {
          if (!/\b(if|else)\b.*\b(if|else)\b/.test(lineText) && !lineText.includes('(') && !lineText.includes('=')) {
            findings.push(makeFinding({
              language: 'python',
              category: 'syntax',
              severity: 'warning',
              file: rel,
              line: idx + 1,
              column: null,
              message: 'Python block header may be missing a trailing colon ":".',
              explanation: 'Python compound statements require a colon at the end of the header line.',
              suggestedAction: 'Verify syntax with `python3 -m py_compile` and add ":" if missing.',
            }));
          }
        }
        if (/\beval\s*\(|\bexec\s*\(|subprocess\.[^(]*shell\s*=\s*True/.test(lineText)) {
          findings.push(makeFinding({
            language: 'python',
            category: 'unsafe_config',
            severity: 'warning',
            file: rel,
            line: idx + 1,
            column: 1,
            message: 'Potentially unsafe Python call (eval/exec/shell=True) detected.',
            explanation: 'Avoid arbitrary dynamic execution and shell interpolation.',
            suggestedAction: 'Use allowlisted subprocess arguments with shell=False.',
          }));
        }
      });
    }

    if (lang === 'html') {
      if (!/<!doctype\s+html>/i.test(content)) {
        findings.push(makeFinding({
          language: 'html',
          category: 'html_structure',
          severity: 'warning',
          file: rel,
          line: 1,
          column: 1,
          message: 'Missing <!doctype html> declaration.',
          explanation: 'Standard HTML5 documents should begin with a doctype declaration.',
          suggestedAction: 'Add <!doctype html> at line 1.',
        }));
      }
      if (!/<html[^>]*\blang=/i.test(content)) {
        findings.push(makeFinding({
          language: 'html',
          category: 'accessibility',
          severity: 'warning',
          file: rel,
          line: 1,
          column: 1,
          message: '<html> element is missing a lang attribute.',
          explanation: 'Screen readers rely on the lang attribute to select pronunciation rules.',
          suggestedAction: 'Add lang="en" (or appropriate language code) to <html>.',
        }));
      }
      if (!/<title>[\s\S]+?<\/title>/i.test(content)) {
        findings.push(makeFinding({
          language: 'html',
          category: 'accessibility',
          severity: 'warning',
          file: rel,
          line: 1,
          column: 1,
          message: 'Document is missing a non-empty <title> element.',
          explanation: 'Accessible pages require a descriptive <title>.',
          suggestedAction: 'Add a <title> inside <head>.',
        }));
      }
      const imgRe = /<img\b([^>]*)>/gi;
      let im: RegExpExecArray | null;
      while ((im = imgRe.exec(content)) !== null) {
        if (!/\balt=/i.test(im[1])) {
          findings.push(makeFinding({
            language: 'html',
            category: 'accessibility',
            severity: 'warning',
            file: rel,
            line: findLineNumber(content, im.index),
            column: 1,
            message: '<img> element is missing an alt attribute.',
            explanation: 'Images require descriptive alt text (or alt="" if purely decorative).',
            suggestedAction: 'Add an alt attribute to this <img>.',
          }));
        }
      }
    }

    if (lang === 'css') {
      const opens = (content.match(/\{/g) ?? []).length;
      const closes = (content.match(/\}/g) ?? []).length;
      if (opens !== closes) {
        findings.push(makeFinding({
          language: 'css',
          category: 'syntax',
          severity: 'error',
          file: rel,
          line: null,
          column: null,
          message: `Unbalanced CSS braces: ${opens} "{" vs ${closes} "}".`,
          explanation: 'CSS rules must have matching opening and closing braces.',
          suggestedAction: 'Inspect CSS rule blocks for missing braces.',
        }));
      }
    }
  }

  // Missing required project files check
  if (pathSet.has('package.json') && !Array.from(pathSet).some((p) => /readme/i.test(p))) {
    findings.push(makeFinding({
      language: 'json',
      category: 'missing_required_file',
      severity: 'info',
      file: 'README.md',
      line: null,
      column: null,
      message: 'Project is missing a README.md documentation file.',
      explanation: 'Clear setup and testing documentation aids maintainability.',
      suggestedAction: 'Add a README.md summarizing project structure and tests.',
    }));
  }

  return {
    projectRoot,
    filesAnalyzed,
    languagesAnalyzed: Array.from(langsUsed),
    findings,
    limitations: [
      'Deterministic lexical/structural rules only; full type-checking requires tsc/pyright when installed.',
      'Project source files are analyzed strictly as untrusted data and never executed here.',
    ],
    analyzedAt: Date.now(),
  };
}
