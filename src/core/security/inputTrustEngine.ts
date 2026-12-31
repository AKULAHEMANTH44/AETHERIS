export type InputSourceTrust = 'trusted_internal' | 'user_provided' | 'untrusted_external';

export interface TrustTaggedContent<T = string> {
  source: string;
  trust: InputSourceTrust;
  executable: false;
  content: T;
  suspiciousFlags: string[];
  taggedAt: number;
}

export interface ValidationOutcome {
  valid: boolean;
  normalized?: string;
  errors: string[];
  suspiciousFlags: string[];
}

const SUSPICIOUS_INPUT_RE = [
  { flag: 'script_tag', re: /<script\b/i },
  { flag: 'javascript_uri', re: /javascript:/i },
  { flag: 'event_handler', re: /\bon\w+\s*=/i },
  { flag: 'null_byte', re: /\0/ },
  { flag: 'bidi_override', re: /[\u202A-\u202E\u2066-\u2069]/ },
  { flag: 'shell_chain', re: /(;\s*rm\s+-rf|\|\s*(sh|bash)\b|powershell\s+-enc)/i },
];

/**
 * Input Validation & Trust Engine (Phase 32).
 * Treats websites, downloads, source code, and imported archives as untrusted
 * data that can NEVER become executable Aetheris instructions.
 */
export function classifyInputTrust(source: string): InputSourceTrust {
  const s = source.toLowerCase();
  if (/(web|website|browser|download|archive|import|external|repo|source_file)/.test(s)) {
    return 'untrusted_external';
  }
  if (/(user|prompt|form|command)/.test(s)) {
    return 'user_provided';
  }
  return 'trusted_internal';
}

export function normalizeUnicodeInput(raw: string): { normalized: string; hadBidiControls: boolean; changed: boolean } {
  const str = String(raw ?? '');
  const normalized = str.normalize('NFC');
  const hadBidiControls = /[\u202A-\u202E\u2066-\u2069]/.test(str);
  return {
    normalized: hadBidiControls ? normalized.replace(/[\u202A-\u202E\u2066-\u2069]/g, '') : normalized,
    hadBidiControls,
    changed: normalized !== str || hadBidiControls,
  };
}

export function detectSuspiciousPatterns(input: string): string[] {
  const flags: string[] = [];
  for (const item of SUSPICIOUS_INPUT_RE) {
    if (item.re.test(input)) flags.push(item.flag);
  }
  return flags;
}

export function validateStringInput(input: unknown, maxLength = 4096): ValidationOutcome {
  const errors: string[] = [];
  if (typeof input !== 'string') {
    return { valid: false, errors: ['Expected string input.'], suspiciousFlags: [] };
  }
  const uni = normalizeUnicodeInput(input);
  const suspiciousFlags = detectSuspiciousPatterns(input);
  if (uni.normalized.length > maxLength) {
    errors.push(`Input exceeds maximum length of ${maxLength} characters.`);
  }
  if (uni.hadBidiControls) {
    errors.push('Input contains disallowed bidirectional Unicode override characters.');
  }
  if (input.includes('\0')) {
    errors.push('Input contains null byte.');
  }
  return {
    valid: errors.length === 0,
    normalized: uni.normalized,
    errors,
    suspiciousFlags,
  };
}

export function validateSafePath(rawPath: string): ValidationOutcome {
  const errors: string[] = [];
  const base = validateStringInput(rawPath, 512);
  if (!base.valid) return base;
  const trimmed = base.normalized!.trim();
  if (!trimmed) return { valid: false, errors: ['Path is required.'], suspiciousFlags: [] };

  const decoded = (() => {
    try {
      return decodeURIComponent(trimmed);
    } catch {
      return trimmed;
    }
  })();

  if (/^([a-zA-Z]:|\/|\\)/.test(decoded)) {
    errors.push('Absolute paths are not permitted for relative workspace operations.');
  }
  if (decoded.replace(/\\/g, '/').split('/').some((seg) => seg === '..')) {
    errors.push('Path traversal sequence ("..") detected.');
  }
  return {
    valid: errors.length === 0,
    normalized: decoded.replace(/\\/g, '/'),
    errors,
    suspiciousFlags: base.suspiciousFlags,
  };
}

export function validateSafeFilename(filename: string): ValidationOutcome {
  const base = validateStringInput(filename, 180);
  if (!base.valid) return base;
  const name = base.normalized!.trim();
  const errors: string[] = [];
  if (!name || name === '.' || name === '..') errors.push('Invalid filename.');
  if (/[\/\\:*?"<>|]/.test(name)) errors.push('Filename contains forbidden filesystem characters.');
  if (/\.(exe|bat|cmd|ps1|vbs|msi|scr|com|dll|sh)$/i.test(name)) {
    base.suspiciousFlags.push('executable_extension');
  }
  return {
    valid: errors.length === 0,
    normalized: name,
    errors,
    suspiciousFlags: base.suspiciousFlags,
  };
}

export function validateExternalUrl(rawUrl: string): ValidationOutcome {
  const base = validateStringInput(rawUrl, 2048);
  if (!base.valid) return base;
  const trimmed = base.normalized!.trim();
  const errors: string[] = [];
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      errors.push(`Disallowed URL scheme "${parsed.protocol}". Only http: and https: are allowed.`);
    }
    if (parsed.username || parsed.password) {
      errors.push('Embedded credentials in URLs are rejected.');
    }
    return {
      valid: errors.length === 0,
      normalized: parsed.toString(),
      errors,
      suspiciousFlags: base.suspiciousFlags,
    };
  } catch {
    return { valid: false, errors: ['Malformed URL.'], suspiciousFlags: base.suspiciousFlags };
  }
}

export function validateSimpleSchema(
  data: unknown,
  requiredFields: Record<string, 'string' | 'number' | 'boolean' | 'object' | 'array'>
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, errors: ['Expected structured JSON object.'] };
  }
  const obj = data as Record<string, unknown>;
  for (const [key, expectedType] of Object.entries(requiredFields)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const val = obj[key];
    if (expectedType === 'array') {
      if (!Array.isArray(val)) errors.push(`Field "${key}" must be an array.`);
    } else if (expectedType === 'object') {
      if (!val || typeof val !== 'object' || Array.isArray(val)) errors.push(`Field "${key}" must be an object.`);
    } else if (typeof val !== expectedType) {
      errors.push(`Field "${key}" must be of type ${expectedType}.`);
    }
  }
  return { valid: errors.length === 0, errors };
}

export function tagUntrustedContent<T = string>(source: string, content: T): TrustTaggedContent<T> {
  const textSample = typeof content === 'string' ? content : JSON.stringify(content ?? '');
  return {
    source,
    trust: 'untrusted_external',
    executable: false,
    content,
    suspiciousFlags: detectSuspiciousPatterns(textSample),
    taggedAt: Date.now(),
  };
}
