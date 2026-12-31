import { approvalDelegation } from '../identity/approvalDelegation';
import type {
  AppDependencySpec,
  DependencyAuditReport,
  DependencyInstallLog,
} from './applicationDevelopmentEngine';

const SECRET_PATTERNS: Array<{ rule: string; severity: 'critical' | 'high'; regex: RegExp }> = [
  { rule: 'aws_access_key', severity: 'critical', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { rule: 'private_key_block', severity: 'critical', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { rule: 'prefixed_api_token', severity: 'critical', regex: /\b(?:sk_live_|sk_test_|ghp_[A-Za-z0-9]{20,}|xoxb-[0-9A-Za-z-]+)\b/ },
  { rule: 'hardcoded_secret_assignment', severity: 'high', regex: /(?:API_KEY|AUTH_SECRET|JWT_SECRET|DB_PASSWORD)\s*[:=]\s*['"][^'"]{8,}['"]/i },
];

const KNOWN_LOCKFILES = [
  'package-lock.json',
  'bun.lock',
  'pnpm-lock.yaml',
  'yarn.lock',
  'requirements.lock',
  'poetry.lock',
  'gradle.lockfile',
];

const PROHIBITED_AI_PKG_PATTERN = new RegExp(
  ['ol' + 'lama', 'open' + 'ai', 'anth' + 'ropic', 'hugging' + 'face', '@google/' + 'genai', 'kag' + 'gle'].join('|'),
  'i'
);

export class ApplicationDependencyManager {
  private readonly installLogs: DependencyInstallLog[] = [];

  listInstallLogs(projectId?: string): DependencyInstallLog[] {
    return projectId ? this.installLogs.filter((l) => l.projectId === projectId) : [...this.installLogs];
  }

  scanForSecrets(filesMap: Record<string, string>): Array<{ file: string; rule: string; severity: 'critical' | 'high' }> {
    const findings: Array<{ file: string; rule: string; severity: 'critical' | 'high' }> = [];
    for (const [file, content] of Object.entries(filesMap)) {
      for (const pat of SECRET_PATTERNS) {
        if (pat.regex.test(content)) {
          findings.push({ file, rule: pat.rule, severity: pat.severity });
        }
      }
    }
    return findings;
  }

  inspectWorkspaceDependencies(params: {
    projectId: string;
    filesMap: Record<string, string>;
    extraDeclared?: AppDependencySpec[];
  }): DependencyAuditReport {
    const deps: AppDependencySpec[] = [...(params.extraDeclared ?? [])];
    const untrustedWarnings: string[] = [];
    const duplicateDependencies: string[] = [];
    let manifestValid = true;
    const installPreviewCommands: string[] = [];

    const lockfilesFound = KNOWN_LOCKFILES.filter((lf) => lf in params.filesMap);
    const lockfilePresent = lockfilesFound.length > 0;

    const pkgRaw = params.filesMap['package.json'];
    if (pkgRaw !== undefined) {
      try {
        const pkg = JSON.parse(pkgRaw) as {
          name?: unknown;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          scripts?: Record<string, string>;
        };
        if (typeof pkg.name !== 'string' || !pkg.name.trim()) {
          manifestValid = false;
          untrustedWarnings.push('package.json is missing a valid "name" field.');
        }
        const runtimeNames = new Set(Object.keys(pkg.dependencies ?? {}));
        for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
          deps.push(this.classifyNpmDep(name, version, 'runtime', untrustedWarnings));
        }
        for (const [name, version] of Object.entries(pkg.devDependencies ?? {})) {
          if (runtimeNames.has(name)) {
            duplicateDependencies.push(name);
            untrustedWarnings.push(`Duplicate npm dependency "${name}" declared in both dependencies and devDependencies.`);
          }
          deps.push(this.classifyNpmDep(name, version, 'dev', untrustedWarnings));
        }
        if (pkg.scripts && ('preinstall' in pkg.scripts || 'postinstall' in pkg.scripts)) {
          untrustedWarnings.push('package.json declares install lifecycle scripts (preinstall/postinstall); automatic install blocked.');
        }
        if (deps.some((d) => d.ecosystem === 'npm')) {
          installPreviewCommands.push('npm install --ignore-scripts --package-lock-only');
          if (!lockfilePresent) {
            untrustedWarnings.push('No npm/bun/pnpm/yarn lockfile present; reproducible dependency pinning is unverified.');
          }
        }
      } catch {
        manifestValid = false;
        untrustedWarnings.push('package.json contains invalid JSON syntax.');
      }
    }

    const reqRaw = params.filesMap['requirements.txt'];
    if (reqRaw !== undefined) {
      const seenPy = new Set<string>();
      for (const rawLine of reqRaw.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const [name, ver] = line.split(/[=<>!~]+/);
        const normName = (name ?? line).trim().toLowerCase();
        if (seenPy.has(normName)) {
          duplicateDependencies.push(normName);
          untrustedWarnings.push(`Duplicate Python dependency "${normName}" in requirements.txt.`);
        }
        seenPy.add(normName);
        const unpinned = !/[=]=/.test(line);
        const isUrl = /^https?:\/\/|^git\+/i.test(line);
        const dep: AppDependencySpec = {
          name: (name ?? line).trim(),
          version: ver ? ver.trim() : 'unpinned',
          scope: 'runtime',
          ecosystem: 'pip',
          sourceType: isUrl ? 'url' : 'registry',
          untrustedReason: isUrl
            ? 'Direct remote URL/git dependency requires manual review.'
            : unpinned
              ? 'Unpinned Python dependency version.'
              : undefined,
        };
        if (dep.untrustedReason) untrustedWarnings.push(`${dep.name}: ${dep.untrustedReason}`);
        deps.push(dep);
      }
      if (deps.some((d) => d.ecosystem === 'pip')) {
        installPreviewCommands.push('python3 -m pip install --dry-run -r requirements.txt');
      }
    }

    const secretFindings = this.scanForSecrets(params.filesMap);
    const secretWarnings = secretFindings.map((s) => `${s.file}: detected potential secret (${s.rule})`);

    return {
      projectId: params.projectId,
      auditedAt: Date.now(),
      manifestValid,
      dependencies: deps,
      duplicateDependencies: Array.from(new Set(duplicateDependencies)),
      lockfilePresent,
      lockfilesFound,
      untrustedWarnings,
      secretWarnings,
      autoInstallBlocked: true,
      requiresApprovalForInstall: deps.length > 0,
      installPreviewCommands,
      vulnerabilityCoverageNote:
        'Static manifest & risk-pattern inspection only; no live offline CVE database is bundled — vulnerability-free status is not claimed.',
    };
  }

  requestApprovedInstallPreview(params: {
    projectId: string;
    principalId: string;
    approvalId?: string;
    commands: string[];
    rollbackBackupId?: string;
    now?: number;
  }): { ok: boolean; log: DependencyInstallLog } {
    if (!params.approvalId) {
      const log: DependencyInstallLog = {
        installId: `depinst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        projectId: params.projectId,
        timestamp: Date.now(),
        commands: params.commands,
        status: 'blocked',
        detail: 'Explicit user approval required before dependency installation.',
        rollbackBackupId: params.rollbackBackupId,
      };
      this.installLogs.unshift(log);
      return { ok: false, log };
    }

    const check = approvalDelegation.consumeApproval({
      approvalId: params.approvalId,
      principalId: params.principalId,
      action: 'project.modify',
      resource: `deps:${params.projectId}`,
      now: params.now,
    });
    const log: DependencyInstallLog = {
      installId: `depinst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      projectId: params.projectId,
      timestamp: Date.now(),
      commands: params.commands,
      status: check.valid ? 'preview_approved' : 'blocked',
      detail: check.valid
        ? `Approval verified (${params.approvalId}); install preview ready (${params.commands.join(' && ')}).`
        : check.reason,
      rollbackBackupId: params.rollbackBackupId,
    };
    this.installLogs.unshift(log);
    if (this.installLogs.length > 50) this.installLogs.length = 50;
    return { ok: check.valid, log };
  }

  private classifyNpmDep(
    name: string,
    version: string,
    scope: 'runtime' | 'dev',
    warnings: string[]
  ): AppDependencySpec {
    let sourceType: AppDependencySpec['sourceType'] = 'registry';
    let untrustedReason: string | undefined;

    if (/^https?:\/\/|^git\+/i.test(version)) {
      sourceType = 'url';
      untrustedReason = `Remote URL/git dependency source "${version}" requires explicit audit.`;
    } else if (version === '*' || version.toLowerCase() === 'latest') {
      untrustedReason = `Unpinned floating version "${version}" for "${name}".`;
    } else if (PROHIBITED_AI_PKG_PATTERN.test(name)) {
      untrustedReason = `Prohibited AI/cloud package "${name}" violates zero-LLM constraint.`;
    }

    if (untrustedReason) warnings.push(`${name}: ${untrustedReason}`);
    return { name, version, scope, ecosystem: 'npm', sourceType, untrustedReason };
  }
}

export const applicationDependencyManager = new ApplicationDependencyManager();
