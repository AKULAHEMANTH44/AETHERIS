import { redactSensitiveText } from '../runtime/runtimeLogger';
import { redactBrowserSecrets, isSensitiveFieldHint } from '../browser/browserSecurity';
import { environmentManager } from '../runtime/environmentManager';
import { securityEventEngine } from './securityEventEngine';

export interface SecretFinding {
  kind: string;
  label: string;
  maskedPreview: string;
}

export interface SecretInspectionResult {
  hasPotentialSecrets: boolean;
  findingCount: number;
  findings: SecretFinding[];
  redactedText: string;
  honestNotice: string;
}

const EXTRA_SECRET_PATTERNS: Array<{ kind: string; label: string; re: RegExp }> = [
  { kind: 'private_key', label: 'PEM Private Key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { kind: 'bearer_token', label: 'Bearer Token', re: /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi },
  { kind: 'aws_key', label: 'AWS Access Key Pattern', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'github_token', label: 'GitHub Token Pattern', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { kind: 'generic_secret', label: 'Credential Assignment', re: /\b(?:password|passwd|secret|token|api[_-]?key|access[_-]?token|cookie|set-cookie)\s*[:=]\s*["']?[^\s"',;]{4,}/gi },
];

export function maskCredentialValue(value: string): string {
  const s = String(value ?? '');
  if (s.length <= 4) return '****';
  return `${s.slice(0, 2)}***${s.slice(-2)}`;
}

/**
 * Unified Secret & Sensitive Data Protection (Phase 32).
 * Reuses Phase 28 runtimeLogger & environmentManager and Phase 29 browserSecurity.
 * Never exposes actual credentials or claims 100% pattern-based coverage.
 */
export function redactAllSecrets(input: string, extraSecretValues: string[] = []): { text: string; redactedCount: number } {
  const pass1 = redactSensitiveText(input, extraSecretValues);
  const pass2 = redactBrowserSecrets(pass1.text);
  let text = pass2.text;
  let extraCount = 0;

  for (const pat of EXTRA_SECRET_PATTERNS) {
    if (pat.kind === 'aws_key' || pat.kind === 'github_token') {
      const g = new RegExp(pat.re.source, pat.re.flags);
      text = text.replace(g, () => {
        extraCount += 1;
        return '[REDACTED]';
      });
    }
  }
  return { text, redactedCount: pass1.redactedCount + pass2.redactedCount + extraCount };
}

export function inspectForSecrets(input: string, source = 'unknown'): SecretInspectionResult {
  const raw = String(input ?? '');
  const findings: SecretFinding[] = [];

  for (const pat of EXTRA_SECRET_PATTERNS) {
    const g = new RegExp(pat.re.source, pat.re.flags);
    let m: RegExpExecArray | null;
    while ((m = g.exec(raw)) !== null) {
      findings.push({
        kind: pat.kind,
        label: pat.label,
        maskedPreview: maskCredentialValue(m[0]),
      });
    }
  }

  const { text: redactedText } = redactAllSecrets(raw);

  if (findings.length > 0) {
    securityEventEngine.record({
      component: 'secret_protection',
      category: 'secret_exposure',
      severity: 'HIGH',
      description: `Detected ${findings.length} potential secret pattern(s) during inspection of ${source}.`,
      evidence: findings.map((f) => `${f.label} (${f.maskedPreview})`).join(', '),
      relatedOperation: 'secret.inspect',
      policyResult: 'warning',
    });
  }

  return {
    hasPotentialSecrets: findings.length > 0,
    findingCount: findings.length,
    findings,
    redactedText,
    honestNotice:
      'Pattern-based secret detection reduces accidental exposure but cannot guarantee detection of every secret or custom credential format.',
  };
}

export function classifySensitiveField(fieldName: string, inputType = '', label = ''): { sensitive: boolean; reason?: string } {
  return isSensitiveFieldHint(fieldName, inputType, label);
}

/**
 * Audit a Phase 28 environment profile without ever returning raw secret values.
 */
export function auditEnvironmentExposure(serviceId: string): {
  profileFound: boolean;
  variableCount: number;
  maskedKeys: string[];
  warnings: string[];
} {
  const profiles = environmentManager.getMaskedProfilesForService(serviceId);
  if (profiles.length === 0) {
    return { profileFound: false, variableCount: 0, maskedKeys: [], warnings: [`No environment profiles found for service "${serviceId}".`] };
  }
  const maskedKeys: string[] = [];
  const warnings: string[] = [];
  let variableCount = 0;
  for (const profile of profiles) {
    for (const entry of profile.variables) {
      variableCount += 1;
      const check = classifySensitiveField(entry.key);
      if (check.sensitive || entry.isSecret) {
        maskedKeys.push(entry.key);
        if (!entry.isSecret) {
          warnings.push(`Environment key "${entry.key}" matches a sensitive pattern but is not flagged as secret.`);
        }
      }
    }
  }
  securityEventEngine.record({
    component: 'secret_protection',
    category: 'env_audit',
    severity: warnings.length > 0 ? 'MEDIUM' : 'INFO',
    description: `Audited ${profiles.length} environment profile(s) for "${serviceId}" (${variableCount} key(s), ${maskedKeys.length} sensitive).`,
    evidence: warnings.join(' | ') || 'No raw secret values exposed.',
    relatedOperation: 'env.audit',
    policyResult: warnings.length > 0 ? 'warning' : 'observed',
  });
  return {
    profileFound: true,
    variableCount,
    maskedKeys,
    warnings,
  };
}

/**
 * Zero out a temporary byte buffer after sensitive use (best-effort in JS runtime).
 */
export function clearSensitiveBuffer(buf: Uint8Array): void {
  try {
    buf.fill(0);
  } catch {
    // ignore read-only buffer
  }
}
