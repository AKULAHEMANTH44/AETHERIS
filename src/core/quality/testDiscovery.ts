import type { DiscoveredFramework, TestDiscoveryReport } from './qualityTypes.js';

export interface DiscoveryProjectInput {
  projectRoot: string;
  files: string[]; // relative file paths inside projectRoot
  packageJsonContent?: string | null;
  availableTools?: {
    node?: boolean;
    vitest?: boolean;
    jest?: boolean;
    python?: boolean;
    pytest?: boolean;
  };
}

const UNSUPPORTED_FRAMEWORK_HINTS: Array<{ name: string; match: RegExp }> = [
  { name: 'Mocha', match: /"mocha"/i },
  { name: 'Cypress', match: /"cypress"/i },
  { name: 'Playwright Test', match: /"@playwright\/test"/i },
  { name: 'Karma', match: /"karma"/i },
  { name: 'RSpec', match: /\.rspec$|spec_helper\.rb$/i },
  { name: 'JUnit / Maven', match: /pom\.xml$|build\.gradle$/i },
  { name: 'Go Test', match: /_test\.go$/i },
];

/**
 * Deterministic Test Discovery Engine.
 * Inspects manifests, config files, and test file names WITHOUT executing any
 * discovered scripts or treating untrusted config files as instructions.
 */
export function discoverProjectTests(input: DiscoveryProjectInput): TestDiscoveryReport {
  const normFiles = input.files.map((f) => f.replace(/\\/g, '/').replace(/^\.\//, ''));
  const pkgRaw = input.packageJsonContent ?? '';
  let pkgDeps: Record<string, string> = {};
  let pkgScripts: Record<string, string> = {};
  const missingConfigWarnings: string[] = [];

  if (pkgRaw) {
    try {
      const parsed = JSON.parse(pkgRaw) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      pkgDeps = { ...(parsed.dependencies ?? {}), ...(parsed.devDependencies ?? {}) };
      pkgScripts = parsed.scripts ?? {};
    } catch {
      missingConfigWarnings.push('package.json contains invalid JSON and could not be parsed.');
    }
  }

  const hasPy = normFiles.some((f) => f.endsWith('.py'));
  const hasTs = normFiles.some((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
  const hasVite = normFiles.some((f) => /^vite\.config\./i.test(f));
  const hasReact = Boolean(pkgDeps.react);
  const hasHtml = normFiles.some((f) => f.endsWith('.html'));
  const hasPkg = normFiles.includes('package.json');

  let projectType: TestDiscoveryReport['projectType'] = 'unknown';
  if ((hasPkg || hasTs) && hasPy) projectType = 'mixed';
  else if (hasVite) projectType = 'vite';
  else if (hasReact) projectType = 'react';
  else if (hasTs) projectType = 'typescript';
  else if (hasPkg) projectType = 'node';
  else if (hasPy) projectType = 'python';
  else if (hasHtml) projectType = 'static-web';

  const manifests = normFiles.filter((f) =>
    /^(package\.json|pyproject\.toml|pytest\.ini|setup\.cfg|requirements.*\.txt)$/i.test(f.split('/').pop() ?? '')
  );
  const configFiles = normFiles.filter((f) =>
    /^(vitest\.config\.|jest\.config\.|tsconfig\.json|vite\.config\.|pytest\.ini|pyproject\.toml)/i.test(f.split('/').pop() ?? '')
  );

  const unitTestFiles: string[] = [];
  const integrationTestFiles: string[] = [];
  const testDirSet = new Set<string>();

  for (const f of normFiles) {
    const isTestFile =
      /(^|\/)(__tests__|tests?|spec)\/.*\.(test|spec)\.[cm]?[jt]sx?$/i.test(f) ||
      /\.(test|spec)\.[cm]?[jt]sx?$/i.test(f) ||
      /(^|\/)test_[^/]+\.py$/i.test(f) ||
      /_test\.py$/i.test(f);
    if (!isTestFile) continue;

    const dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.';
    testDirSet.add(dir);
    if (/integration|e2e|bridge|workflow/i.test(f)) integrationTestFiles.push(f);
    else unitTestFiles.push(f);
  }

  const tools = input.availableTools ?? {};
  const frameworks: DiscoveredFramework[] = [];

  const hasVitestConfig = Boolean(pkgDeps.vitest) || configFiles.some((c) => /vitest\.config/i.test(c));
  if (hasVitestConfig) {
    frameworks.push({
      id: 'vitest',
      name: 'Vitest',
      installed: Boolean(tools.vitest),
      configured: true,
      commandProfile: 'vitest_run',
      commandPreview: 'vitest run',
      notes: tools.vitest ? ['Vitest executable available.'] : ['Vitest configured in project, but executable was not detected locally.'],
    });
  }

  const hasJestConfig = Boolean(pkgDeps.jest) || configFiles.some((c) => /jest\.config/i.test(c));
  if (hasJestConfig) {
    frameworks.push({
      id: 'jest',
      name: 'Jest',
      installed: Boolean(tools.jest),
      configured: true,
      commandProfile: 'jest_run',
      commandPreview: 'jest --runInBand',
      notes: tools.jest ? ['Jest executable available.'] : ['Jest configured in project, but executable was not detected locally.'],
    });
  }

  const hasNodeTests =
    normFiles.some((f) => /\.(test|spec)\.[cm]?js$/i.test(f)) ||
    (pkgScripts.test ?? '').includes('node --test');
  if (hasNodeTests || (!hasVitestConfig && !hasJestConfig && (hasPkg || hasTs))) {
    frameworks.push({
      id: 'node-test',
      name: 'Node.js Built-in Test Runner',
      installed: Boolean(tools.node ?? true),
      configured: hasNodeTests,
      commandProfile: 'node_test',
      commandPreview: 'node --test',
      notes: hasNodeTests
        ? ['Compatible with Node.js v20+ built-in test runner.']
        : ['No dedicated Node.js test files discovered yet.'],
    });
  }

  const hasPytestConfig =
    normFiles.some((f) => /pytest\.ini$/i.test(f)) ||
    /\[tool\.pytest/i.test(pkgRaw);
  if (hasPy && (hasPytestConfig || tools.pytest)) {
    frameworks.push({
      id: 'pytest',
      name: 'Pytest',
      installed: Boolean(tools.pytest),
      configured: hasPytestConfig,
      commandProfile: 'pytest_run',
      commandPreview: 'pytest',
      notes: tools.pytest ? ['Pytest available on host.'] : ['Pytest not installed on host; will not auto-install.'],
    });
  }

  if (hasPy) {
    const hasPyTests = normFiles.some((f) => /(^|\/)test_[^/]+\.py$/i.test(f) || /_test\.py$/i.test(f));
    frameworks.push({
      id: 'python-unittest',
      name: 'Python unittest',
      installed: Boolean(tools.python),
      configured: hasPyTests,
      commandProfile: 'python_unittest',
      commandPreview: 'python3 -m unittest discover',
      notes: hasPyTests
        ? ['Standard-library Python unittest test files detected.']
        : ['No Python test_*.py files detected yet.'],
    });
  }

  const unsupportedFrameworksDetected: string[] = [];
  for (const hint of UNSUPPORTED_FRAMEWORK_HINTS) {
    if (hint.match.test(pkgRaw) || normFiles.some((f) => hint.match.test(f))) {
      unsupportedFrameworksDetected.push(hint.name);
      frameworks.push({
        id: 'unsupported',
        name: hint.name,
        installed: false,
        configured: true,
        commandProfile: null,
        commandPreview: '(unsupported)',
        notes: [`${hint.name} is detected in the project but is not supported by the Phase 31 allowlisted runner.`],
      });
    }
  }

  if (unitTestFiles.length === 0 && integrationTestFiles.length === 0) {
    missingConfigWarnings.push('No unit or integration test files were discovered.');
  }
  if (hasPkg && !pkgScripts.test) {
    missingConfigWarnings.push('package.json does not define a "test" script.');
  }

  return {
    projectRoot: input.projectRoot,
    projectType,
    testDirectories: Array.from(testDirSet).sort(),
    unitTestFiles: unitTestFiles.sort(),
    integrationTestFiles: integrationTestFiles.sort(),
    configFiles: configFiles.sort(),
    manifests: manifests.sort(),
    frameworks,
    missingConfigWarnings,
    unsupportedFrameworksDetected,
    discoveredAt: Date.now(),
  };
}
