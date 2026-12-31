import type {
  AppDataModelSpec,
  AppDependencySpec,
  AppRouteSpec,
  AppTargetPlatform,
  ApplicationSpecification,
  SpecValidationResult,
} from './applicationDevelopmentEngine';

const SUPPORTED_TARGETS: AppTargetPlatform[] = [
  'web-app',
  'pwa',
  'react-app',
  'node-app',
  'python-app',
  'rest-api',
  'desktop-scaffold',
  'android-scaffold',
  'cross-platform-mobile-scaffold',
  'ts-library',
];

function sanitizeAppName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function inferPrimaryTarget(text: string): AppTargetPlatform {
  const lower = text.toLowerCase();
  if (/\bpwa\b|progressive web app|service worker|manifest\.webmanifest/.test(lower)) return 'pwa';
  if (/\bandroid\b|kotlin|gradle|apk/.test(lower)) return 'android-scaffold';
  if (/\bmobile\b|cross[- ]platform mobile|capacitor|react native/.test(lower)) return 'cross-platform-mobile-scaffold';
  if (/\bdesktop\b|electron|tauri|windowed app/.test(lower)) return 'desktop-scaffold';
  if (/\brest api\b|openapi|http api|endpoints|express api/.test(lower)) return 'rest-api';
  if (/\bpython\b|fastapi|flask|cli python/.test(lower)) return 'python-app';
  if (/\blibrary\b|\bsdk\b|npm package|reusable typescript/.test(lower)) return 'ts-library';
  if (/\bnode\b|backend server|node\.js/.test(lower)) return 'node-app';
  if (/\breact\b|vite react|component app/.test(lower)) return 'react-app';
  return 'web-app';
}

function extractFeatures(text: string): string[] {
  const lower = text.toLowerCase();
  const list = new Set<string>(['structured-config', 'smoke-tests']);
  if (/offline|cache|service worker|pwa/.test(lower)) list.add('offline-cache');
  if (/auth|login|session|rbac|permission/.test(lower)) list.add('local-auth-guard');
  if (/form|input|crud|editor/.test(lower)) list.add('validated-forms');
  if (/dashboard|chart|metrics|table/.test(lower)) list.add('data-views');
  if (/api|rest|json|route/.test(lower)) list.add('typed-routes');
  if (/sqlite|storage|database|persist/.test(lower)) list.add('local-persistence');
  return Array.from(list);
}

function defaultScreensForTarget(target: AppTargetPlatform): string[] {
  if (target === 'rest-api' || target === 'node-app' || target === 'python-app' || target === 'ts-library') {
    return ['Entrypoint'];
  }
  if (target === 'android-scaffold' || target === 'cross-platform-mobile-scaffold') {
    return ['HomeScreen', 'DetailsScreen', 'SettingsScreen'];
  }
  return ['HomePage', 'StatusPage'];
}

function defaultRoutesForTarget(target: AppTargetPlatform, screens: string[]): AppRouteSpec[] {
  if (target === 'rest-api') {
    return [
      { path: '/health', screenOrHandler: 'getHealthHandler', method: 'GET' },
      { path: '/api/items', screenOrHandler: 'listItemsHandler', method: 'GET' },
      { path: '/api/items', screenOrHandler: 'createItemHandler', method: 'POST' },
    ];
  }
  if (target === 'node-app' || target === 'python-app' || target === 'ts-library') {
    return [{ path: '/health', screenOrHandler: 'mainEntry', method: 'GET' }];
  }
  return screens.map((s, idx) => ({
    path: idx === 0 ? '/' : `/${s.toLowerCase().replace(/page|screen/g, '') || 'view'}`,
    screenOrHandler: s,
    method: 'VIEW',
  }));
}

export class ApplicationSpecificationParser {
  parseAndValidate(
    promptOrDescription: string,
    overrides: Partial<ApplicationSpecification> = {}
  ): SpecValidationResult {
    const missingRequirements: string[] = [];
    const contradictions: string[] = [];
    const warnings: string[] = [];

    const rawDesc = (overrides.description ?? promptOrDescription).trim();
    const rawName = overrides.appName ?? (rawDesc.split(/\s+/).slice(0, 3).join('-') || '');
    const appName = sanitizeAppName(rawName);

    if (!appName) {
      missingRequirements.push('Valid non-empty application name (alphanumeric/hyphens).');
    }
    if (!rawDesc || rawDesc.length < 4) {
      missingRequirements.push('Application description or purpose (at least 4 characters).');
    }

    const inferredTarget = inferPrimaryTarget(rawDesc);
    const primaryTarget: AppTargetPlatform =
      overrides.primaryTarget ?? overrides.targetPlatforms?.[0] ?? inferredTarget;

    if (!SUPPORTED_TARGETS.includes(primaryTarget)) {
      contradictions.push(`Unsupported application target "${String(primaryTarget)}".`);
    }

    const targetPlatforms: AppTargetPlatform[] =
      overrides.targetPlatforms && overrides.targetPlatforms.length > 0
        ? Array.from(new Set(overrides.targetPlatforms))
        : [primaryTarget];

    // Check contradictory combinations
    if (targetPlatforms.includes('python-app') && targetPlatforms.includes('ts-library')) {
      contradictions.push('Contradictory single-project targets: "python-app" and "ts-library" require separate packages.');
    }
    if (/\bno network\b|\bstrictly offline\b/i.test(rawDesc) && /\bcloud sync\b|\bremote rest api\b/i.test(rawDesc)) {
      contradictions.push('Contradictory requirement: description specifies both strictly offline and remote cloud sync.');
    }
    if (/\bios native ipa\b|\bxcode release build\b/i.test(rawDesc)) {
      warnings.push('iOS native builds require Apple macOS + Xcode toolchain and cannot run on Linux/Windows.');
    }

    const pagesAndScreens =
      overrides.pagesAndScreens && overrides.pagesAndScreens.length > 0
        ? overrides.pagesAndScreens
        : defaultScreensForTarget(primaryTarget);

    const routes: AppRouteSpec[] =
      overrides.routes && overrides.routes.length > 0
        ? overrides.routes
        : defaultRoutesForTarget(primaryTarget, pagesAndScreens);

    // Detect duplicate conflicting route paths+methods
    const seenRouteKeys = new Set<string>();
    for (const r of routes) {
      const k = `${r.method ?? 'VIEW'}:${r.path}`;
      if (seenRouteKeys.has(k)) {
        contradictions.push(`Duplicate route declaration "${k}".`);
      }
      seenRouteKeys.add(k);
    }

    const dataModels: AppDataModelSpec[] =
      overrides.dataModels && overrides.dataModels.length > 0
        ? overrides.dataModels
        : [{ name: 'AppItem', fields: [{ name: 'id', type: 'string' }, { name: 'title', type: 'string' }] }];

    const features =
      overrides.features && overrides.features.length > 0
        ? overrides.features
        : extractFeatures(rawDesc);

    const dependencies: AppDependencySpec[] = overrides.dependencies ?? [];
    const buildRequirements =
      overrides.buildRequirements && overrides.buildRequirements.length > 0
        ? overrides.buildRequirements
        : this.defaultBuildRequirements(primaryTarget);

    const testingRequirements =
      overrides.testingRequirements && overrides.testingRequirements.length > 0
        ? overrides.testingRequirements
        : ['smoke-tests', 'static-manifest-validation'];

    const permissions = overrides.permissions ?? ['project.create', 'filesystem.read'];
    const requiredAssets =
      overrides.requiredAssets ??
      (primaryTarget === 'pwa' ? ['icons/icon-192.svg', 'icons/icon-512.svg'] : []);

    if (missingRequirements.length > 0 || contradictions.length > 0) {
      return {
        ok: false,
        specification: null,
        missingRequirements,
        contradictions,
        warnings,
      };
    }

    return {
      ok: true,
      specification: {
        appName,
        description: rawDesc,
        targetPlatforms,
        primaryTarget,
        features,
        pagesAndScreens,
        dataModels,
        routes,
        dependencies,
        buildRequirements,
        testingRequirements,
        permissions,
        requiredAssets,
        requestedAt: Date.now(),
      },
      missingRequirements: [],
      contradictions: [],
      warnings,
    };
  }

  private defaultBuildRequirements(target: AppTargetPlatform): string[] {
    switch (target) {
      case 'pwa':
      case 'web-app':
        return ['html5', 'es2022'];
      case 'react-app':
      case 'ts-library':
      case 'node-app':
      case 'rest-api':
        return ['node>=18', 'npm', 'typescript'];
      case 'python-app':
        return ['python3>=3.10'];
      case 'desktop-scaffold':
        return ['node>=18', 'npm', 'native-desktop-wrapper-optional'];
      case 'android-scaffold':
        return ['java>=17', 'gradle', 'android-sdk'];
      case 'cross-platform-mobile-scaffold':
        return ['node>=18', 'npm', 'android-sdk-or-xcode'];
    }
  }
}

export const applicationSpecificationParser = new ApplicationSpecificationParser();
