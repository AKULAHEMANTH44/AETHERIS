import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  BRIDGE_LIMITS,
} from '../src/core/desktop/desktopProtocol.js';
import type {
  BuildAdapterDescriptor,
  BuildAdapterId,
  BuildArtifactRecord,
  BuildExecutionRequest,
  BuildExecutionResult,
  BuildStageRecord,
  DetectedProjectInfo,
  ProjectRuntimeId,
  RuntimeAvailabilityReport,
  RuntimeProbeEntry,
} from '../src/core/build/buildTypes.js';
import { diagnoseBuildOutput } from '../src/core/build/errorDiagnosis.js';
import type { BridgeSecurityPolicy } from './securityPolicy.js';

export const REGISTERED_BUILD_ADAPTERS: BuildAdapterDescriptor[] = [
  {
    id: 'static-web',
    name: 'HTML / CSS / JS Static Web',
    description: 'Validates HTML structure, local asset links, accessibility basics, and serves live preview.',
    supportedExtensions: ['.html', '.css', '.js', '.mjs'],
    requiredRuntimes: [],
    supportsTypecheck: false,
    supportsBuild: true,
    supportsTest: true,
    supportsPreview: true,
    defaultOutputDir: '.',
    knownLimitations: ['No bundling or transpilation performed on plain static files.'],
  },
  {
    id: 'typescript',
    name: 'TypeScript Project',
    description: 'Runs local tsc type checking/compilation and Node built-in test runner when present.',
    supportedExtensions: ['.ts', '.tsx', '.mts'],
    requiredRuntimes: ['node', 'tsc'],
    supportsTypecheck: true,
    supportsBuild: true,
    supportsTest: true,
    supportsPreview: false,
    defaultOutputDir: 'dist',
    knownLimitations: ['Requires TypeScript compiler (local node_modules or global tsc).'],
  },
  {
    id: 'react-vite',
    name: 'React + Vite Web App',
    description: 'Runs TypeScript check (if configured), Vite production build, artifact check, and dist preview.',
    supportedExtensions: ['.tsx', '.ts', '.jsx', '.js', '.css', '.html'],
    requiredRuntimes: ['node', 'npm', 'vite'],
    supportsTypecheck: true,
    supportsBuild: true,
    supportsTest: true,
    supportsPreview: true,
    defaultOutputDir: 'dist',
    knownLimitations: ['Dependencies must already be installed locally; Aetheris never auto-installs packages.'],
  },
  {
    id: 'node-js',
    name: 'Node.js Application / API',
    description: 'Checks JavaScript syntax safely via node --check and runs registered tests when approved.',
    supportedExtensions: ['.js', '.mjs', '.cjs'],
    requiredRuntimes: ['node'],
    supportsTypecheck: false,
    supportsBuild: true,
    supportsTest: true,
    supportsPreview: false,
    defaultOutputDir: '.',
    knownLimitations: ['Long-running backend daemons are not auto-spawned without explicit future server adapters.'],
  },
  {
    id: 'python',
    name: 'Python Application / API',
    description: 'Compiles Python bytecode safely via py_compile (no top-level execution) and runs unittest discovery when approved.',
    supportedExtensions: ['.py'],
    requiredRuntimes: ['python'],
    supportsTypecheck: false,
    supportsBuild: true,
    supportsTest: true,
    supportsPreview: false,
    defaultOutputDir: '__pycache__',
    knownLimitations: ['Static syntax check only when py_compile runs; FastAPI/Flask servers require manual launch.'],
  },
];

/**
 * Strips host credentials, API keys, cloud tokens, and sensitive env vars before
 * spawning any build, test, or check subprocess.
 */
export function buildSanitizedEnv(): Record<string, string> {
  const safe: Record<string, string> = {};
  const allowKeys = [
    'PATH',
    'Path',
    'HOME',
    'USERPROFILE',
    'TMP',
    'TEMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'SYSTEMROOT',
    'COMSPEC',
    'PATHEXT',
  ];
  for (const key of allowKeys) {
    const val = process.env[key];
    if (typeof val === 'string') safe[key] = val;
  }
  safe.NODE_ENV = 'production';
  safe.NO_COLOR = '1';
  safe.CI = '1';
  return safe;
}

async function existsFile(filePath: string): Promise<boolean> {
  try {
    const st = await fs.stat(filePath);
    return st.isFile();
  } catch {
    return false;
  }
}

async function existsDir(dirPath: string): Promise<boolean> {
  try {
    const st = await fs.stat(dirPath);
    return st.isDirectory();
  } catch {
    return false;
  }
}

async function sha256File(filePath: string): Promise<string> {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function classifyArtifact(rel: string): BuildArtifactRecord['kind'] {
  const lower = rel.toLowerCase();
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'js';
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.pyc')) return 'bytecode';
  if (lower.endsWith('.json')) return 'manifest';
  if (/\.(png|jpg|jpeg|svg|webp|ico|woff2?)$/.test(lower)) return 'asset';
  return 'other';
}

async function collectArtifacts(rootDir: string, maxItems = 60): Promise<BuildArtifactRecord[]> {
  const out: BuildArtifactRecord[] = [];
  const walk = async (dir: string, depth: number) => {
    if (depth > 3 || out.length >= maxItems) return;
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (out.length >= maxItems) break;
      if (ent.name === 'node_modules' || ent.name === '.git') continue;
      const full = path.join(dir, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        await walk(full, depth + 1);
      } else if (ent.isFile()) {
        try {
          const st = await fs.stat(full);
          if (st.size > 4 * 1024 * 1024) continue;
          const rel = path.relative(rootDir, full).replace(/\\/g, '/');
          out.push({
            relativePath: rel,
            sizeBytes: st.size,
            sha256: await sha256File(full),
            kind: classifyArtifact(rel),
          });
        } catch {
          // ignore unreadable artifact
        }
      }
    }
  };
  await walk(rootDir, 0);
  return out;
}

function runSubprocess(params: {
  id: string;
  executable: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  maxOutputBytes: number;
  stdinText?: string;
  onSpawn?: (child: ChildProcess) => void;
  onExit?: () => void;
}): Promise<{
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
}> {
  const start = Date.now();
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let timedOut = false;
    let cancelled = false;
    let settled = false;

    const finish = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      params.onExit?.();
      if (signal === 'SIGTERM' && !timedOut) cancelled = true;
      resolve({
        exitCode,
        stdout,
        stderr,
        truncated,
        timedOut,
        cancelled,
        durationMs: Date.now() - start,
      });
    };

    let child: ChildProcess;
    try {
      child = spawn(params.executable, params.args, {
        cwd: params.cwd,
        env: buildSanitizedEnv(),
        shell: false, // STRICT: never invoke a shell
        windowsHide: true,
      });
    } catch (err) {
      stderr = err instanceof Error ? err.message : 'Spawn failed.';
      finish(-1, null);
      return;
    }

    params.onSpawn?.(child);
    if (typeof params.stdinText === 'string') {
      child.stdin?.write(params.stdinText);
      child.stdin?.end();
    }

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // ignore
      }
    }, params.timeoutMs);

    const append = (which: 'out' | 'err', chunk: Buffer) => {
      const remaining = params.maxOutputBytes - stdout.length - stderr.length;
      if (remaining <= 0) {
        truncated = true;
        return;
      }
      const slice = chunk.toString('utf8').slice(0, remaining);
      if (which === 'out') stdout += slice;
      else stderr += slice;
      if (slice.length < chunk.length) truncated = true;
    };

    child.stdout?.on('data', (b: Buffer) => append('out', b));
    child.stderr?.on('data', (b: Buffer) => append('err', b));
    child.on('error', (err) => {
      stderr += err.message;
      finish(-1, null);
    });
    child.on('close', (code, signal) => finish(code, signal));
  });
}

export async function probeBuildRuntimes(projectRoot?: string): Promise<RuntimeAvailabilityReport> {
  const isWin = process.platform === 'win32';
  const probeOne = async (
    id: ProjectRuntimeId,
    label: string,
    candidates: Array<{ exe: string; args: string[] }>
  ): Promise<RuntimeProbeEntry> => {
    for (const c of candidates) {
      const res = await runSubprocess({
        id: `probe_${id}`,
        executable: c.exe,
        args: c.args,
        cwd: projectRoot && (await existsDir(projectRoot)) ? projectRoot : process.cwd(),
        timeoutMs: 3000,
        maxOutputBytes: 4096,
      });
      if (res.exitCode === 0) {
        const line = (res.stdout || res.stderr).trim().split(/\r?\n/)[0]?.slice(0, 80) || 'available';
        return { id, label, available: true, version: line, executable: c.exe };
      }
    }
    return {
      id,
      label,
      available: false,
      version: null,
      executable: null,
      detail: `${label} executable was not found in the local environment.`,
    };
  };

  const tscCandidates: Array<{ exe: string; args: string[] }> = [];
  const viteCandidates: Array<{ exe: string; args: string[] }> = [];
  if (projectRoot) {
    const localTsc = path.join(projectRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    if (await existsFile(localTsc)) tscCandidates.push({ exe: process.execPath, args: [localTsc, '--version'] });
    const localVite = path.join(projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
    if (await existsFile(localVite)) viteCandidates.push({ exe: process.execPath, args: [localVite, '--version'] });
  }
  tscCandidates.push({ exe: isWin ? 'tsc.cmd' : 'tsc', args: ['--version'] });
  viteCandidates.push({ exe: isWin ? 'vite.cmd' : 'vite', args: ['--version'] });

  const runtimes = await Promise.all([
    probeOne('node', 'Node.js', [{ exe: process.execPath, args: ['--version'] }]),
    probeOne('npm', 'npm', [{ exe: isWin ? 'npm.cmd' : 'npm', args: ['--version'] }]),
    probeOne('tsc', 'TypeScript (tsc)', tscCandidates),
    probeOne('vite', 'Vite', viteCandidates),
    probeOne(
      'python',
      'Python',
      isWin
        ? [
            { exe: 'python.exe', args: ['--version'] },
            { exe: 'py.exe', args: ['--version'] },
          ]
        : [
            { exe: 'python3', args: ['--version'] },
            { exe: 'python', args: ['--version'] },
          ]
    ),
  ]);

  return {
    checkedAt: Date.now(),
    platform: process.platform,
    runtimes,
  };
}

export async function detectProjectInDir(projectRoot: string): Promise<DetectedProjectInfo> {
  const projectName = path.basename(projectRoot);
  const detectedFrom: string[] = [];

  const hasPackageJson = await existsFile(path.join(projectRoot, 'package.json'));
  const hasTsConfig = await existsFile(path.join(projectRoot, 'tsconfig.json'));
  const hasViteConfig =
    (await existsFile(path.join(projectRoot, 'vite.config.ts'))) ||
    (await existsFile(path.join(projectRoot, 'vite.config.js'))) ||
    (await existsFile(path.join(projectRoot, 'vite.config.mjs')));
  const hasIndexHtml = await existsFile(path.join(projectRoot, 'index.html'));
  const hasRequirementsTxt = await existsFile(path.join(projectRoot, 'requirements.txt'));
  const hasPyproject = await existsFile(path.join(projectRoot, 'pyproject.toml'));
  const hasManifest = await existsFile(path.join(projectRoot, '.aetheris-project.json'));
  const hasPomXml = await existsFile(path.join(projectRoot, 'pom.xml'));
  const hasCargoToml = await existsFile(path.join(projectRoot, 'Cargo.toml'));

  if (hasManifest) detectedFrom.push('.aetheris-project.json');
  if (hasPackageJson) detectedFrom.push('package.json');
  if (hasTsConfig) detectedFrom.push('tsconfig.json');
  if (hasViteConfig) detectedFrom.push('vite.config.*');
  if (hasIndexHtml) detectedFrom.push('index.html');
  if (hasRequirementsTxt) detectedFrom.push('requirements.txt');
  if (hasPyproject) detectedFrom.push('pyproject.toml');
  if (hasPomXml) detectedFrom.push('pom.xml');
  if (hasCargoToml) detectedFrom.push('Cargo.toml');

  let scripts: Record<string, string> = {};
  let declaredDependencies: string[] = [];
  let declaredDevDependencies: string[] = [];
  let pkgMain: string | null = null;
  let pkgName = projectName;

  if (hasPackageJson) {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8')) as Record<string, unknown>;
      if (typeof raw.name === 'string') pkgName = raw.name;
      if (typeof raw.main === 'string') pkgMain = raw.main;
      if (raw.scripts && typeof raw.scripts === 'object') {
        scripts = Object.fromEntries(
          Object.entries(raw.scripts as Record<string, unknown>).filter(([, v]) => typeof v === 'string')
        ) as Record<string, string>;
      }
      if (raw.dependencies && typeof raw.dependencies === 'object') {
        declaredDependencies = Object.keys(raw.dependencies as Record<string, unknown>);
      }
      if (raw.devDependencies && typeof raw.devDependencies === 'object') {
        declaredDevDependencies = Object.keys(raw.devDependencies as Record<string, unknown>);
      }
    } catch {
      detectedFrom.push('package.json (invalid JSON)');
    }
  }

  let rootEntries: string[] = [];
  try {
    rootEntries = await fs.readdir(projectRoot);
  } catch {
    rootEntries = [];
  }

  const pyFiles = rootEntries.filter((f) => f.endsWith('.py'));
  const hasAppPy = (await existsFile(path.join(projectRoot, 'app', 'main.py'))) || (await existsFile(path.join(projectRoot, 'src', 'main.py')));
  const hasPythonEntry = pyFiles.length > 0 || hasRequirementsTxt || hasPyproject || hasAppPy;
  const hasTests =
    (await existsDir(path.join(projectRoot, 'tests'))) ||
    (await existsDir(path.join(projectRoot, 'test'))) ||
    rootEntries.some((f) => /\.test\.[mc]?[jt]s$|^test_.*\.py$/.test(f));

  const allDeps = new Set([...declaredDependencies, ...declaredDevDependencies]);
  const hasDistIndex = await existsFile(path.join(projectRoot, 'dist', 'index.html'));

  let adapterId: BuildAdapterId = 'unsupported';
  let projectType = 'unknown';
  let previewable = false;
  let previewSubdir: string | null = null;
  let entryFile: string | null = pkgMain;
  let requiredRuntimes: ProjectRuntimeId[] = [];
  let unsupportedReason: string | undefined;

  if (hasPomXml || hasCargoToml) {
    adapterId = 'unsupported';
    projectType = hasPomXml ? 'java-maven' : 'rust-cargo';
    unsupportedReason = `${projectType} build adapter is not registered in Phase 27 yet.`;
  } else if ((hasViteConfig || allDeps.has('vite')) && (allDeps.has('react') || hasIndexHtml)) {
    adapterId = 'react-vite';
    projectType = allDeps.has('react') ? 'react-vite-app' : 'vite-web-app';
    previewable = hasDistIndex || hasIndexHtml;
    previewSubdir = hasDistIndex ? 'dist' : '.';
    entryFile = 'index.html';
    requiredRuntimes = ['node', 'npm', 'vite'];
  } else if (hasTsConfig || allDeps.has('typescript')) {
    adapterId = 'typescript';
    projectType = 'typescript-project';
    entryFile = (await existsFile(path.join(projectRoot, 'src', 'index.ts'))) ? 'src/index.ts' : pkgMain;
    requiredRuntimes = ['node', 'tsc'];
  } else if (hasPackageJson) {
    adapterId = 'node-js';
    projectType = allDeps.has('express') ? 'node-express-api' : 'node-js-app';
    if (!entryFile) {
      if (await existsFile(path.join(projectRoot, 'src', 'index.js'))) entryFile = 'src/index.js';
      else if (await existsFile(path.join(projectRoot, 'src', 'server.js'))) entryFile = 'src/server.js';
      else if (await existsFile(path.join(projectRoot, 'index.js'))) entryFile = 'index.js';
    }
    requiredRuntimes = ['node'];
  } else if (hasPythonEntry) {
    adapterId = 'python';
    projectType = hasRequirementsTxt ? 'python-app' : 'python-script';
    if (await existsFile(path.join(projectRoot, 'app', 'main.py'))) entryFile = 'app/main.py';
    else if (await existsFile(path.join(projectRoot, 'src', 'main.py'))) entryFile = 'src/main.py';
    else if (await existsFile(path.join(projectRoot, 'main.py'))) entryFile = 'main.py';
    else entryFile = pyFiles[0] ?? null;
    requiredRuntimes = ['python'];
  } else if (hasIndexHtml) {
    adapterId = 'static-web';
    projectType = 'static-html-site';
    previewable = true;
    previewSubdir = '.';
    entryFile = 'index.html';
    requiredRuntimes = [];
  } else {
    unsupportedReason =
      'No supported project markers found (expected index.html, package.json, tsconfig.json, vite.config.*, or Python files).';
  }

  return {
    projectRoot,
    projectName: pkgName,
    adapterId,
    projectType,
    detectedFrom,
    hasPackageJson,
    hasTsConfig,
    hasViteConfig,
    hasIndexHtml,
    hasPythonEntry,
    hasTests,
    previewable,
    previewSubdir,
    entryFile,
    scripts,
    declaredDependencies,
    declaredDevDependencies,
    requiredRuntimes,
    supported: adapterId !== 'unsupported',
    unsupportedReason,
  };
}

async function listFilesRecursive(dir: string, predicate: (rel: string) => boolean, maxFiles = 40): Promise<string[]> {
  const results: string[] = [];
  const walk = async (cur: string, depth: number) => {
    if (depth > 4 || results.length >= maxFiles) return;
    let ents;
    try {
      ents = await fs.readdir(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (results.length >= maxFiles) break;
      if (e.name === 'node_modules' || e.name === '.git' || e.name === '__pycache__' || e.name === 'dist') continue;
      const full = path.join(cur, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        await walk(full, depth + 1);
      } else if (e.isFile()) {
        const rel = path.relative(dir, full).replace(/\\/g, '/');
        if (predicate(rel)) results.push(rel);
      }
    }
  };
  await walk(dir, 0);
  return results;
}

function makeStage(id: BuildStageRecord['id'], label: string): BuildStageRecord {
  return {
    id,
    label,
    status: 'pending',
    startedAt: null,
    completedAt: null,
    durationMs: 0,
    summary: '',
  };
}

export async function executeProjectBuild(params: {
  request: BuildExecutionRequest;
  policy: BridgeSecurityPolicy;
  activeBuildRoots: Set<string>;
  registerProcess: (id: string, child: ChildProcess) => void;
  unregisterProcess: (id: string) => void;
}): Promise<BuildExecutionResult> {
  const { request, policy, activeBuildRoots } = params;
  const startedAt = Date.now();
  const buildId = `bld_${startedAt}_${crypto.randomBytes(3).toString('hex')}`;
  const timeoutMs = Math.min(
    Math.max(Number(request.timeoutMs ?? BRIDGE_LIMITS.DEFAULT_BUILD_TIMEOUT_MS), 500),
    BRIDGE_LIMITS.MAX_BUILD_TIMEOUT_MS
  );
  const dryRun = Boolean(request.dryRun);

  const stages: BuildStageRecord[] = [
    makeStage('detect', 'Project Detection'),
    makeStage('runtime_check', 'Runtime Availability'),
    makeStage('structure_validate', 'Structure Validation'),
    makeStage('dependency_check', 'Dependency Verification'),
    makeStage('typecheck', 'Type Check'),
    makeStage('build', 'Build / Syntax Check'),
    makeStage('test', 'Test Execution'),
    makeStage('artifact_check', 'Artifact Verification'),
  ];

  const warnings: string[] = [];
  const errors: string[] = [];
  const notes: string[] = [];
  let stdout = '';
  let stderr = '';
  let truncated = false;
  let timedOut = false;
  let cancelled = false;
  let exitCode: number | null = 0;
  let testsExecuted = false;
  let testsPassed = 0;
  let testsFailed = 0;
  let artifacts: BuildArtifactRecord[] = [];

  const updateStage = (id: BuildStageRecord['id'], patch: Partial<BuildStageRecord>) => {
    const st = stages.find((s) => s.id === id);
    if (st) Object.assign(st, patch);
  };

  const detected = await detectProjectInDir(request.projectRoot);
  const adapterId: BuildAdapterId =
    request.adapterId && REGISTERED_BUILD_ADAPTERS.some((a) => a.id === request.adapterId)
      ? request.adapterId
      : detected.adapterId;

  updateStage('detect', {
    status: adapterId === 'unsupported' ? 'failed' : 'passed',
    startedAt,
    completedAt: Date.now(),
    durationMs: Date.now() - startedAt,
    summary:
      adapterId === 'unsupported'
        ? detected.unsupportedReason ?? 'Unsupported project type.'
        : `Detected "${detected.projectName}" as ${adapterId} (${detected.detectedFrom.join(', ') || 'markers'}).`,
  });

  if (adapterId === 'unsupported') {
    errors.push(detected.unsupportedReason ?? 'Unsupported project type.');
    const completedAt = Date.now();
    return {
      buildId,
      projectRoot: request.projectRoot,
      projectName: detected.projectName,
      adapterId,
      mode: request.mode,
      dryRun,
      status: 'failed',
      exitCode: -1,
      startedAt,
      completedAt,
      durationMs: completedAt - startedAt,
      stages,
      stdout,
      stderr: errors.join('\n'),
      warnings,
      errors,
      truncated,
      timedOut,
      cancelled,
      artifacts,
      testsExecuted,
      testsPassed,
      testsFailed,
      diagnostics: diagnoseBuildOutput('', errors.join('\n')),
      notes: ['No code was executed because no compatible build adapter is registered.'],
    };
  }

  // Runtime check
  const rtStart = Date.now();
  const envReport = await probeBuildRuntimes(request.projectRoot);
  const missingRuntimes = detected.requiredRuntimes.filter(
    (req) => !envReport.runtimes.find((r) => r.id === req)?.available
  );
  updateStage('runtime_check', {
    status: missingRuntimes.length === 0 ? 'passed' : dryRun ? 'warning' : 'failed',
    startedAt: rtStart,
    completedAt: Date.now(),
    durationMs: Date.now() - rtStart,
    summary:
      missingRuntimes.length === 0
        ? `Required runtimes available (${detected.requiredRuntimes.join(', ') || 'none'}).`
        : `Missing runtime(s): ${missingRuntimes.join(', ')}.`,
  });
  if (missingRuntimes.length > 0) {
    const msg = `Missing required runtime(s): ${missingRuntimes.join(', ')}.`;
    if (dryRun) warnings.push(msg);
    else errors.push(msg);
  }

  // Structure validation
  const structStart = Date.now();
  const structIssues: string[] = [];
  if (adapterId === 'static-web' && !detected.hasIndexHtml) {
    structIssues.push('Missing index.html at project root.');
  }
  if ((adapterId === 'node-js' || adapterId === 'typescript' || adapterId === 'react-vite') && !detected.hasPackageJson) {
    structIssues.push('Missing package.json.');
  }
  if (detected.hasPackageJson) {
    try {
      JSON.parse(await fs.readFile(path.join(request.projectRoot, 'package.json'), 'utf8'));
    } catch (e) {
      structIssues.push(`package.json invalid JSON: ${e instanceof Error ? e.message : 'parse error'}`);
    }
  }
  if (adapterId === 'typescript' && !detected.hasTsConfig) {
    warnings.push('No tsconfig.json found; tsc may use defaults.');
  }
  updateStage('structure_validate', {
    status: structIssues.length === 0 ? 'passed' : 'failed',
    startedAt: structStart,
    completedAt: Date.now(),
    durationMs: Date.now() - structStart,
    summary: structIssues.length === 0 ? 'Project structure validated.' : structIssues.join(' '),
  });
  if (structIssues.length > 0) errors.push(...structIssues);

  // Dependency check
  const depStart = Date.now();
  let depStatus: BuildStageRecord['status'] = 'passed';
  let depSummary = 'No external package installation required.';
  if (adapterId === 'react-vite' || adapterId === 'typescript' || adapterId === 'node-js') {
    const totalDeclared = detected.declaredDependencies.length + detected.declaredDevDependencies.length;
    const hasNodeModules = await existsDir(path.join(request.projectRoot, 'node_modules'));
    if (totalDeclared > 0 && !hasNodeModules) {
      depStatus = dryRun ? 'warning' : 'failed';
      depSummary = `${totalDeclared} package(s) declared in package.json, but node_modules/ is missing.`;
      if (dryRun) warnings.push(depSummary);
      else errors.push(depSummary);
    } else {
      depSummary =
        totalDeclared === 0
          ? 'Zero external npm dependencies declared.'
          : `${totalDeclared} declared package(s); node_modules/ present.`;
    }
  } else if (adapterId === 'python') {
    const hasReq = await existsFile(path.join(request.projectRoot, 'requirements.txt'));
    depSummary = hasReq
      ? 'requirements.txt detected (verify packages in local Python environment).'
      : 'No requirements.txt found (standard library mode).';
  }
  updateStage('dependency_check', {
    status: depStatus,
    startedAt: depStart,
    completedAt: Date.now(),
    durationMs: Date.now() - depStart,
    summary: depSummary,
  });

  // Dry-run stops BEFORE executing any project code
  if (dryRun || request.mode === 'check') {
    for (const s of ['typecheck', 'build', 'test', 'artifact_check'] as const) {
      updateStage(s, {
        status: 'skipped',
        summary: dryRun ? 'Dry-run mode: skipped code execution.' : 'Check-only mode.',
      });
    }
    if (adapterId === 'static-web') {
      artifacts = await collectArtifacts(request.projectRoot, 40);
      updateStage('artifact_check', {
        status: 'passed',
        summary: `Cataloged ${artifacts.length} static file(s) without executing code.`,
      });
    }
    notes.push('No project code was executed.');
    const completedAt = Date.now();
    return {
      buildId,
      projectRoot: request.projectRoot,
      projectName: detected.projectName,
      adapterId,
      mode: request.mode,
      dryRun,
      status: errors.length > 0 ? 'failed' : 'completed',
      exitCode: errors.length > 0 ? 1 : 0,
      startedAt,
      completedAt,
      durationMs: completedAt - startedAt,
      stages,
      stdout,
      stderr,
      warnings,
      errors,
      truncated,
      timedOut,
      cancelled,
      artifacts,
      testsExecuted: false,
      testsPassed: 0,
      testsFailed: 0,
      diagnostics: diagnoseBuildOutput(stdout, errors.join('\n')),
      notes,
    };
  }

  if (errors.length > 0) {
    for (const s of ['typecheck', 'build', 'test', 'artifact_check'] as const) {
      updateStage(s, { status: 'skipped', summary: 'Blocked by earlier validation errors.' });
    }
    const completedAt = Date.now();
    return {
      buildId,
      projectRoot: request.projectRoot,
      projectName: detected.projectName,
      adapterId,
      mode: request.mode,
      dryRun: false,
      status: 'failed',
      exitCode: 1,
      startedAt,
      completedAt,
      durationMs: completedAt - startedAt,
      stages,
      stdout,
      stderr: errors.join('\n'),
      warnings,
      errors,
      truncated,
      timedOut,
      cancelled,
      artifacts,
      testsExecuted: false,
      testsPassed: 0,
      testsFailed: 0,
      diagnostics: diagnoseBuildOutput(stdout, errors.join('\n')),
      notes,
    };
  }

  // Register active build root to block duplicate concurrent builds
  activeBuildRoots.add(request.projectRoot);
  const runProc = async (label: string, executable: string, args: string[], stdinText?: string) => {
    policy.assertNotEmergencyStopped();
    const res = await runSubprocess({
      id: `${buildId}_${label}`,
      executable,
      args,
      cwd: request.projectRoot,
      timeoutMs,
      maxOutputBytes: BRIDGE_LIMITS.MAX_BUILD_OUTPUT_BYTES,
      stdinText,
      onSpawn: (c) => params.registerProcess(`${buildId}_${label}`, c),
      onExit: () => params.unregisterProcess(`${buildId}_${label}`),
    });
    if (res.stdout) stdout += (stdout ? '\n' : '') + `[${label}] ${res.stdout.trim()}`;
    if (res.stderr) stderr += (stderr ? '\n' : '') + `[${label}] ${res.stderr.trim()}`;
    if (res.truncated) truncated = true;
    if (res.timedOut) timedOut = true;
    if (res.cancelled) cancelled = true;
    return res;
  };

  try {
    const isWin = process.platform === 'win32';
    const localTsc = path.join(request.projectRoot, 'node_modules', 'typescript', 'bin', 'tsc');
    const localVite = path.join(request.projectRoot, 'node_modules', 'vite', 'bin', 'vite.js');
    const pythonExe = envReport.runtimes.find((r) => r.id === 'python')?.executable ?? (isWin ? 'python.exe' : 'python3');

    // Type check stage
    if ((request.mode === 'typecheck' || request.mode === 'full' || request.mode === 'build') && (adapterId === 'typescript' || (adapterId === 'react-vite' && detected.hasTsConfig))) {
      const tStart = Date.now();
      const useLocal = await existsFile(localTsc);
      const res = await runProc(
        'typecheck',
        useLocal ? process.execPath : isWin ? 'tsc.cmd' : 'tsc',
        useLocal ? [localTsc, '--noEmit'] : ['--noEmit']
      );
      exitCode = res.exitCode;
      updateStage('typecheck', {
        status: res.cancelled ? 'cancelled' : res.exitCode === 0 ? 'passed' : 'failed',
        startedAt: tStart,
        completedAt: Date.now(),
        durationMs: res.durationMs,
        summary: res.exitCode === 0 ? 'TypeScript check passed with 0 errors.' : res.timedOut ? 'Type check timed out.' : 'TypeScript check failed.',
        output: (res.stdout + '\n' + res.stderr).trim().slice(0, 2000),
      });
      if (res.exitCode !== 0) errors.push(res.timedOut ? 'Type check timed out.' : 'TypeScript type check failed.');
    } else {
      updateStage('typecheck', { status: 'skipped', summary: 'Not applicable for this adapter/mode.' });
    }

    // Build / Syntax Check stage
    if (errors.length === 0 && !cancelled && (request.mode === 'build' || request.mode === 'full')) {
      const bStart = Date.now();
      if (adapterId === 'static-web') {
        const htmlPath = path.join(request.projectRoot, 'index.html');
        const html = await fs.readFile(htmlPath, 'utf8');
        const htmlIssues: string[] = [];
        if (!/<html\b/i.test(html)) htmlIssues.push('Missing <html> root element in index.html.');
        if (!/<title>.*<\/title>/is.test(html)) warnings.push('index.html is missing a <title> tag.');
        if (!/<meta[^>]*name=["']viewport["']/i.test(html)) warnings.push('index.html is missing a responsive viewport meta tag.');
        if (!/<html[^>]*\blang=/i.test(html)) warnings.push('index.html is missing lang attribute for accessibility.');
        // Check local href/src references
        const refMatches = html.matchAll(/(?:src|href)=["']([^"'#:?]+)["']/gi);
        for (const m of refMatches) {
          const ref = m[1];
          if (ref.startsWith('http') || ref.startsWith('//') || ref.startsWith('data:')) continue;
          const resolved = path.resolve(request.projectRoot, ref.replace(/^\//, ''));
          if (!resolved.startsWith(request.projectRoot + path.sep)) {
            htmlIssues.push(`Blocked external/traversal asset reference "${ref}" in index.html.`);
          } else if (!(await existsFile(resolved))) {
            htmlIssues.push(`Missing referenced local asset "${ref}".`);
          }
        }
        updateStage('build', {
          status: htmlIssues.length === 0 ? 'passed' : 'failed',
          startedAt: bStart,
          completedAt: Date.now(),
          durationMs: Date.now() - bStart,
          summary: htmlIssues.length === 0 ? 'Static web bundle validated cleanly.' : htmlIssues.join(' '),
        });
        if (htmlIssues.length > 0) {
          errors.push(...htmlIssues);
          exitCode = 1;
        }
      } else if (adapterId === 'react-vite') {
        const useLocalVite = await existsFile(localVite);
        const res = await runProc(
          'build',
          useLocalVite ? process.execPath : isWin ? 'vite.cmd' : 'vite',
          useLocalVite ? [localVite, 'build'] : ['build']
        );
        exitCode = res.exitCode;
        updateStage('build', {
          status: res.cancelled ? 'cancelled' : res.exitCode === 0 ? 'passed' : 'failed',
          startedAt: bStart,
          completedAt: Date.now(),
          durationMs: res.durationMs,
          summary: res.exitCode === 0 ? 'Vite production build completed.' : res.timedOut ? 'Build timed out.' : 'Vite build failed.',
          output: (res.stdout + '\n' + res.stderr).trim().slice(0, 2000),
        });
        if (res.exitCode !== 0) errors.push(res.timedOut ? 'Vite build timed out.' : 'Vite production build failed.');
      } else if (adapterId === 'typescript') {
        const useLocal = await existsFile(localTsc);
        const res = await runProc(
          'build',
          useLocal ? process.execPath : isWin ? 'tsc.cmd' : 'tsc',
          useLocal ? [localTsc] : []
        );
        exitCode = res.exitCode;
        updateStage('build', {
          status: res.cancelled ? 'cancelled' : res.exitCode === 0 ? 'passed' : 'failed',
          startedAt: bStart,
          completedAt: Date.now(),
          durationMs: res.durationMs,
          summary: res.exitCode === 0 ? 'TypeScript build succeeded.' : res.timedOut ? 'Build timed out.' : 'TypeScript compilation failed.',
          output: (res.stdout + '\n' + res.stderr).trim().slice(0, 2000),
        });
        if (res.exitCode !== 0) errors.push(res.timedOut ? 'TypeScript build timed out.' : 'TypeScript build failed.');
      } else if (adapterId === 'node-js') {
        const jsFiles = await listFilesRecursive(request.projectRoot, (rel) => /\.[cm]?js$/.test(rel), 20);
        let isEsmPkg = false;
        try {
          const pkgJson = JSON.parse(await fs.readFile(path.join(request.projectRoot, 'package.json'), 'utf8')) as { type?: string };
          isEsmPkg = pkgJson.type === 'module';
        } catch {
          isEsmPkg = false;
        }
        let failedFile: string | null = null;
        for (const rel of jsFiles) {
          let useInputModule = false;
          let esmSource: string | undefined;
          if (!isEsmPkg && rel.endsWith('.js')) {
            const src = await fs.readFile(path.join(request.projectRoot, rel), 'utf8').catch(() => '');
            if (/^\s*(import|export)\s/m.test(src)) {
              useInputModule = true;
              esmSource = src;
            }
          }
          const res = useInputModule
            ? await runProc('syntax', process.execPath, ['--input-type=module', '--check'], esmSource)
            : await runProc('syntax', process.execPath, ['--check', rel]);
          if (res.exitCode !== 0) {
            failedFile = rel;
            exitCode = res.exitCode;
            break;
          }
        }
        updateStage('build', {
          status: failedFile ? 'failed' : 'passed',
          startedAt: bStart,
          completedAt: Date.now(),
          durationMs: Date.now() - bStart,
          summary: failedFile
            ? `JavaScript syntax check failed in ${failedFile}.`
            : `Checked syntax of ${jsFiles.length} JavaScript file(s) with node --check.`,
        });
        if (failedFile) errors.push(`JavaScript syntax check failed in ${failedFile}.`);
      } else if (adapterId === 'python') {
        const pyFiles = await listFilesRecursive(request.projectRoot, (rel) => rel.endsWith('.py'), 25);
        if (pyFiles.length === 0) {
          updateStage('build', {
            status: 'warning',
            startedAt: bStart,
            completedAt: Date.now(),
            durationMs: Date.now() - bStart,
            summary: 'No .py files found to compile.',
          });
          warnings.push('No Python source files found.');
        } else {
          const res = await runProc('py_compile', pythonExe, ['-m', 'py_compile', ...pyFiles]);
          exitCode = res.exitCode;
          updateStage('build', {
            status: res.cancelled ? 'cancelled' : res.exitCode === 0 ? 'passed' : 'failed',
            startedAt: bStart,
            completedAt: Date.now(),
            durationMs: res.durationMs,
            summary:
              res.exitCode === 0
                ? `Compiled ${pyFiles.length} Python file(s) with py_compile.`
                : 'Python bytecode syntax check failed.',
            output: (res.stdout + '\n' + res.stderr).trim().slice(0, 2000),
          });
          if (res.exitCode !== 0) errors.push('Python syntax/compile check failed.');
        }
      }
    } else {
      updateStage('build', { status: 'skipped', summary: 'Skipped build stage.' });
    }

    // Test stage (REAL execution only — never fabricates passes)
    if (!cancelled && (request.mode === 'test' || request.mode === 'full')) {
      const testStart = Date.now();
      if (adapterId === 'python') {
        const pyTests = await listFilesRecursive(request.projectRoot, (rel) => /(^|\/)test_.*\.py$/.test(rel), 15);
        if (pyTests.length === 0) {
          updateStage('test', { status: 'skipped', summary: 'No test_*.py files found.' });
        } else {
          testsExecuted = true;
          const res = await runProc('test', pythonExe, ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_*.py']);
          const ranMatch = (res.stdout + '\n' + res.stderr).match(/Ran\s+(\d+)\s+test/);
          const count = ranMatch ? Number(ranMatch[1]) : pyTests.length;
          if (res.exitCode === 0) testsPassed = count;
          else testsFailed = Math.max(1, count);
          if (res.exitCode !== 0 && exitCode === 0) exitCode = res.exitCode;
          updateStage('test', {
            status: res.cancelled ? 'cancelled' : res.exitCode === 0 ? 'passed' : 'failed',
            startedAt: testStart,
            completedAt: Date.now(),
            durationMs: res.durationMs,
            summary: res.exitCode === 0 ? `Executed ${testsPassed} Python test(s) — passed.` : 'Python unittest execution failed.',
            output: (res.stdout + '\n' + res.stderr).trim().slice(0, 2000),
          });
          if (res.exitCode !== 0) errors.push('Python tests failed.');
        }
      } else {
        const jsTests = await listFilesRecursive(request.projectRoot, (rel) => /\.test\.[mc]?js$/.test(rel), 15);
        if (jsTests.length === 0) {
          updateStage('test', { status: 'skipped', summary: 'No runnable *.test.(m|c)js files found.' });
        } else {
          testsExecuted = true;
          const res = await runProc('test', process.execPath, ['--test', ...jsTests]);
          const passM = (res.stdout + '\n' + res.stderr).match(/(?:#|ℹ)\s*pass\s+(\d+)/);
          const failM = (res.stdout + '\n' + res.stderr).match(/(?:#|ℹ)\s*fail\s+(\d+)/);
          testsPassed = passM ? Number(passM[1]) : res.exitCode === 0 ? jsTests.length : 0;
          testsFailed = failM ? Number(failM[1]) : res.exitCode === 0 ? 0 : 1;
          if (res.exitCode !== 0 && exitCode === 0) exitCode = res.exitCode;
          updateStage('test', {
            status: res.cancelled ? 'cancelled' : res.exitCode === 0 ? 'passed' : 'failed',
            startedAt: testStart,
            completedAt: Date.now(),
            durationMs: res.durationMs,
            summary:
              res.exitCode === 0
                ? `Executed ${testsPassed} test(s) — all passed.`
                : `Test run failed (${testsFailed} failed, ${testsPassed} passed).`,
            output: (res.stdout + '\n' + res.stderr).trim().slice(0, 2000),
          });
          if (res.exitCode !== 0) errors.push(`Automated tests failed (${testsFailed}).`);
        }
      }
    } else {
      updateStage('test', { status: 'skipped', summary: 'Skipped test stage.' });
    }

    // Artifact verification stage
    const artStart = Date.now();
    const distDir = path.join(request.projectRoot, 'dist');
    const artifactRoot =
      (adapterId === 'react-vite' || adapterId === 'typescript') && (await existsDir(distDir))
        ? distDir
        : request.projectRoot;
    artifacts = await collectArtifacts(artifactRoot, 60);
    updateStage('artifact_check', {
      status: artifacts.length > 0 ? 'passed' : 'warning',
      startedAt: artStart,
      completedAt: Date.now(),
      durationMs: Date.now() - artStart,
      summary: `Verified ${artifacts.length} artifact(s) in ${path.relative(request.projectRoot, artifactRoot) || '.'}.`,
    });
  } finally {
    activeBuildRoots.delete(request.projectRoot);
  }

  const completedAt = Date.now();
  const status = cancelled
    ? 'cancelled'
    : timedOut
      ? 'timed_out'
      : errors.length > 0
        ? 'failed'
        : 'completed';

  return {
    buildId,
    projectRoot: request.projectRoot,
    projectName: detected.projectName,
    adapterId,
    mode: request.mode,
    dryRun: false,
    status,
    exitCode,
    startedAt,
    completedAt,
    durationMs: completedAt - startedAt,
    stages,
    stdout,
    stderr,
    warnings,
    errors,
    truncated,
    timedOut,
    cancelled,
    artifacts,
    testsExecuted,
    testsPassed,
    testsFailed,
    diagnostics: diagnoseBuildOutput(stdout, [stderr, ...errors].filter(Boolean).join('\n')),
    notes,
  };
}
