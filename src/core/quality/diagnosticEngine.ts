import { diagnoseBuildOutput } from '../build/errorDiagnosis.js';
import type { QualityDiagnosisItem, QualityErrorCategory, QualitySeverity } from './qualityTypes.js';

function mapPhase27Category(cat: string): QualityErrorCategory {
  if (cat === 'syntax') return 'syntax';
  if (cat === 'compiler') return 'type';
  if (cat === 'dependency') return 'missing_dependency';
  if (cat === 'configuration') return 'configuration';
  if (cat === 'permission') return 'permission';
  if (cat === 'runtime') return 'runtime_exception';
  if (cat === 'environment') return 'unsupported_runtime';
  if (cat === 'test') return 'test_failure';
  return 'unknown';
}

const EXTRA_RULES: Array<{
  category: QualityErrorCategory;
  severity: QualitySeverity;
  regex: RegExp;
  causes: string[];
  action: string;
  confidence: 'high' | 'medium' | 'low';
}> = [
  {
    category: 'port_conflict',
    severity: 'error',
    regex: /EADDRINUSE[^\r\n]*/i,
    causes: ['Another local process is already listening on the requested port.'],
    action: 'Use PortManager fallback allocation or stop the conflicting managed service.',
    confidence: 'high',
  },
  {
    category: 'missing_file',
    severity: 'error',
    regex: /ENOENT:\s*no such file or directory[^\r\n]*/i,
    causes: ['Expected file or directory does not exist inside the project root.'],
    action: 'Verify the path exists and matches exact casing.',
    confidence: 'high',
  },
  {
    category: 'import_resolution',
    severity: 'error',
    regex: /ERR_MODULE_NOT_FOUND[^\r\n]*/i,
    causes: ['ESM relative import path is missing file extension or target file.'],
    action: 'Check the relative import path and confirm the file exists.',
    confidence: 'high',
  },
  {
    category: 'permission',
    severity: 'error',
    regex: /EACCES|EPERM[^\r\n]*/i,
    causes: ['Insufficient filesystem permissions or blocked operation policy.'],
    action: 'Verify authorized directory permissions and approval status.',
    confidence: 'high',
  },
  {
    category: 'unsupported_runtime',
    severity: 'warning',
    regex: /(NOT_SUPPORTED|ADAPTER_NOT_SUPPORTED|unsupported framework)[^\r\n]*/i,
    causes: ['Required compiler, test framework, or adapter is not available on this host.'],
    action: 'Install the required local runtime manually or choose a supported adapter.',
    confidence: 'high',
  },
  {
    category: 'test_failure',
    severity: 'error',
    regex: /(AssertionError|FAIL\b|not ok\b|\d+\s+failed)[^\r\n]*/i,
    causes: ['One or more test assertions failed against the current implementation.'],
    action: 'Inspect the failing test file and line number before preparing a targeted patch.',
    confidence: 'medium',
  },
];

/**
 * Deterministic Error Diagnosis Engine — directly reuses Phase 27's
 * `diagnoseBuildOutput` rules and extends them with full Phase 31 error
 * categories. Never presents a heuristic match as a confirmed root cause.
 */
export function diagnoseQualityOutput(stdout: string, stderr: string): QualityDiagnosisItem[] {
  const combined = `${stderr ?? ''}\n${stdout ?? ''}`.trim();
  if (!combined) return [];

  const items: QualityDiagnosisItem[] = [];
  const seenEvidence = new Set<string>();

  // 1. Reuse Phase 27 deterministic diagnosis rules directly
  const p27 = diagnoseBuildOutput(stdout, stderr);
  for (const d of p27) {
    const key = `${d.file ?? ''}:${d.line ?? ''}:${d.message}`;
    if (seenEvidence.has(key)) continue;
    seenEvidence.add(key);
    items.push({
      id: `qdiag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      category: mapPhase27Category(d.category),
      severity: d.severity === 'error' ? 'error' : 'warning',
      file: d.file,
      line: d.line,
      column: d.column,
      evidence: d.message,
      possibleCauses: [d.explanation],
      suggestedNextAction: d.suggestedFix,
      confidence: d.file ? 'high' : 'medium',
      confirmedRootCause: false,
    });
  }

  // 2. Extended Phase 31 rules
  for (const rule of EXTRA_RULES) {
    const match = rule.regex.exec(combined);
    if (!match) continue;
    const ev = match[0].trim().slice(0, 260);
    if (seenEvidence.has(ev)) continue;
    seenEvidence.add(ev);
    const locMatch = /([^\s():"'<>]+\.[a-zA-Z0-9]+):(\d+)(?::(\d+))?/.exec(combined);
    items.push({
      id: `qdiag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      category: rule.category,
      severity: rule.severity,
      file: locMatch ? locMatch[1] : null,
      line: locMatch ? Number(locMatch[2]) : null,
      column: locMatch && locMatch[3] ? Number(locMatch[3]) : null,
      evidence: ev,
      possibleCauses: [...rule.causes],
      suggestedNextAction: rule.action,
      confidence: rule.confidence,
      confirmedRootCause: false,
    });
  }

  return items;
}
