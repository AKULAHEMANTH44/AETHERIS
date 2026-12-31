import type {
  AppTargetPlatform,
  AppTemplateDescriptor,
  ApplicationSpecification,
} from './applicationDevelopmentEngine';

function makePkgJson(
  spec: ApplicationSpecification,
  scripts: Record<string, string>,
  deps: Record<string, string>,
  devDeps: Record<string, string>,
  extra: Record<string, unknown> = {}
): string {
  return (
    JSON.stringify(
      {
        name: spec.appName,
        version: '0.1.0',
        private: extra.private ?? true,
        type: 'module',
        description: spec.description,
        scripts,
        dependencies: deps,
        devDependencies: devDeps,
        ...extra,
      },
      null,
      2
    ) + '\n'
  );
}

const DEFAULT_TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: 'ES2022',
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      outDir: 'dist',
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
    },
    include: ['src', 'tests'],
  },
  null,
  2
);

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="32" fill="#05070b"/><circle cx="96" cy="96" r="52" fill="none" stroke="#06b6d4" stroke-width="10"/><circle cx="96" cy="96" r="18" fill="#06b6d4"/></svg>\n`;

const TEMPLATES: AppTemplateDescriptor[] = [
  {
    id: 'web-app',
    version: '1.2.0',
    displayName: 'Deterministic Web Application',
    description: 'Standards-compliant responsive HTML/TS-ready web app with client state and Node smoke tests.',
    scaffoldOnly: false,
    phase26TemplateId: 'web-html-js',
    requiredToolchains: ['node'],
    compatibilityTargets: ['web-app'],
    supportedPlatforms: ['web'],
    limitations: ['Static HTML/JS bundle without backend database persistence.'],
    defaultCommandHints: { dev: 'npx vite', build: 'node -c src/app.mjs', test: 'node --test tests/smoke.test.mjs' },
    files: [
      {
        relativePath: 'package.json',
        kind: 'manifest',
        required: true,
        render: (s) => makePkgJson(s, { test: 'node --test tests/smoke.test.mjs', check: 'node -c src/app.mjs' }, {}, {}),
      },
      {
        relativePath: 'index.html',
        kind: 'source',
        required: true,
        render: (s) =>
          `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <title>${s.appName}</title>\n</head>\n<body>\n  <main><h1>${s.appName}</h1><p>${s.description}</p></main>\n  <script type="module" src="./src/app.mjs"></script>\n</body>\n</html>\n`,
      },
      {
        relativePath: 'src/app.mjs',
        kind: 'source',
        required: true,
        render: (s) =>
          `export const APP_ROUTES = ${JSON.stringify(s.routes)};\nexport function getAppSummary() { return { name: '${s.appName}', screens: ${JSON.stringify(s.pagesAndScreens)} }; }\n`,
      },
      {
        relativePath: 'tests/smoke.test.mjs',
        kind: 'test',
        required: true,
        render: (s) =>
          `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { getAppSummary } from '../src/app.mjs';\ntest('${s.appName} summary', () => { assert.equal(getAppSummary().name, '${s.appName}'); });\n`,
      },
    ],
  },
  {
    id: 'pwa',
    version: '1.1.0',
    displayName: 'Progressive Web Application (PWA)',
    description: 'Installable web app manifest, deterministic cache service worker, offline shell, and icons.',
    scaffoldOnly: false,
    requiredToolchains: ['node'],
    compatibilityTargets: ['pwa', 'web-app'],
    supportedPlatforms: ['web'],
    limitations: ['Browser installation requires HTTPS or 127.0.0.1 loopback origin.'],
    defaultCommandHints: { dev: 'node --test tests/smoke.test.mjs', build: 'node -c sw.js', test: 'node --test tests/smoke.test.mjs' },
    files: [
      {
        relativePath: 'package.json',
        kind: 'manifest',
        required: true,
        render: (s) => makePkgJson(s, { check: 'node -c sw.js', test: 'node --test tests/smoke.test.mjs' }, {}, {}),
      },
      {
        relativePath: 'manifest.webmanifest',
        kind: 'manifest',
        required: true,
        render: (s) =>
          JSON.stringify(
            {
              name: s.appName,
              short_name: s.appName.slice(0, 12),
              description: s.description,
              start_url: '/',
              display: 'standalone',
              background_color: '#05070b',
              theme_color: '#06b6d4',
              icons: [
                { src: './icons/icon-192.svg', sizes: '192x192', type: 'image/svg+xml' },
                { src: './icons/icon-512.svg', sizes: '512x512', type: 'image/svg+xml' },
              ],
            },
            null,
            2
          ) + '\n',
      },
      {
        relativePath: 'sw.js',
        kind: 'source',
        required: true,
        render: (s) =>
          `const CACHE = '${s.appName}-v1';\nconst ASSETS = ['./', './index.html', './manifest.webmanifest'];\nself.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS))));\nself.addEventListener('fetch', (e) => e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request))));\n`,
      },
      {
        relativePath: 'index.html',
        kind: 'source',
        required: true,
        render: (s) =>
          `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n  <link rel="manifest" href="./manifest.webmanifest" />\n  <title>${s.appName}</title>\n</head>\n<body>\n  <main><h1>${s.appName} PWA</h1><p>${s.description}</p></main>\n  <script type="module" src="./src/main.mjs"></script>\n</body>\n</html>\n`,
      },
      {
        relativePath: 'src/main.mjs',
        kind: 'source',
        required: true,
        render: (s) =>
          `export const PWA_SCREENS = ${JSON.stringify(s.pagesAndScreens)};\nexport function isManifestReady() { return true; }\n`,
      },
      { relativePath: 'icons/icon-192.svg', kind: 'asset', required: true, render: () => ICON_SVG },
      { relativePath: 'icons/icon-512.svg', kind: 'asset', required: true, render: () => ICON_SVG },
      {
        relativePath: 'tests/smoke.test.mjs',
        kind: 'test',
        required: true,
        render: () =>
          `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { isManifestReady } from '../src/main.mjs';\ntest('pwa ready', () => { assert.equal(isManifestReady(), true); });\n`,
      },
    ],
  },
  {
    id: 'react-app',
    version: '1.2.0',
    displayName: 'React + TypeScript + Vite Application',
    description: 'Strict TypeScript React application with modular screens and local smoke test.',
    scaffoldOnly: false,
    phase26TemplateId: 'web-react-vite',
    requiredToolchains: ['node', 'npm'],
    compatibilityTargets: ['react-app', 'web-app'],
    supportedPlatforms: ['web'],
    limitations: ['Requires npm install before vite build runs.'],
    defaultCommandHints: { dev: 'vite', build: 'vite build', test: 'node --test tests/smoke.test.mjs' },
    files: [
      {
        relativePath: 'package.json',
        kind: 'manifest',
        required: true,
        render: (s) =>
          makePkgJson(
            s,
            { dev: 'vite', build: 'vite build', typecheck: 'tsc --noEmit', test: 'node --test tests/smoke.test.mjs' },
            { react: '^19.0.0', 'react-dom': '^19.0.0' },
            { typescript: '^5.6.0', vite: '^6.0.0' }
          ),
      },
      { relativePath: 'tsconfig.json', kind: 'config', required: true, render: () => DEFAULT_TSCONFIG + '\n' },
      {
        relativePath: 'index.html',
        kind: 'source',
        required: true,
        render: (s) =>
          `<!doctype html><html lang="en"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1.0"/><title>${s.appName}</title></head><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>\n`,
      },
      {
        relativePath: 'src/App.tsx',
        kind: 'source',
        required: true,
        render: (s) =>
          `export function App() {\n  const screens = ${JSON.stringify(s.pagesAndScreens)};\n  return <main><h1>${s.appName}</h1><ul>{screens.map((x) => <li key={x}>{x}</li>)}</ul></main>;\n}\n`,
      },
      {
        relativePath: 'src/main.tsx',
        kind: 'source',
        required: true,
        render: () => `import { App } from './App';\nexport { App };\n`,
      },
      {
        relativePath: 'tests/smoke.test.mjs',
        kind: 'test',
        required: true,
        render: (s) =>
          `import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('${s.appName} placeholder check', () => { assert.ok('${s.appName}'.length > 0); });\n`,
      },
    ],
  },
  {
    id: 'node-app',
    version: '1.1.0',
    displayName: 'Node.js Service Application',
    description: 'Zero-dependency Node ESM service application with health router and built-in node:test suite.',
    scaffoldOnly: false,
    phase26TemplateId: 'backend-node-app',
    requiredToolchains: ['node'],
    compatibilityTargets: ['node-app'],
    supportedPlatforms: ['linux', 'macos', 'windows'],
    limitations: ['Uses in-memory storage unless external persistence is wired explicitly.'],
    defaultCommandHints: { dev: 'node src/index.mjs', build: 'node -c src/index.mjs', test: 'node --test tests/smoke.test.mjs' },
    files: [
      {
        relativePath: 'package.json',
        kind: 'manifest',
        required: true,
        render: (s) => makePkgJson(s, { start: 'node src/index.mjs', build: 'node -c src/index.mjs', test: 'node --test tests/smoke.test.mjs' }, {}, {}),
      },
      {
        relativePath: 'src/index.mjs',
        kind: 'source',
        required: true,
        render: (s) =>
          `export function handleRequest(path) {\n  if (path === '/health') return { status: 200, app: '${s.appName}', routes: ${s.routes.length} };\n  return { status: 404, error: 'Not Found' };\n}\n`,
      },
      {
        relativePath: 'tests/smoke.test.mjs',
        kind: 'test',
        required: true,
        render: (s) =>
          `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { handleRequest } from '../src/index.mjs';\ntest('health endpoint', () => { assert.equal(handleRequest('/health').app, '${s.appName}'); });\n`,
      },
    ],
  },
  {
    id: 'python-app',
    version: '1.1.0',
    displayName: 'Python Standard Library Application',
    description: 'Zero-external-dependency Python 3 application with unittest suite and py_compile validation.',
    scaffoldOnly: false,
    phase26TemplateId: 'cli-python',
    requiredToolchains: ['python3'],
    compatibilityTargets: ['python-app'],
    supportedPlatforms: ['linux', 'macos', 'windows'],
    limitations: ['Uses Python standard library; optional third-party wheels require explicit approval.'],
    defaultCommandHints: { dev: 'python3 src/main.py', build: 'python3 -m py_compile src/main.py', test: 'python3 -m unittest discover -s tests' },
    files: [
      {
        relativePath: 'requirements.txt',
        kind: 'manifest',
        required: true,
        render: () => `# Zero mandatory third-party packages; uses Python 3 standard library.\n`,
      },
      {
        relativePath: 'src/main.py',
        kind: 'source',
        required: true,
        render: (s) =>
          `APP_NAME = "${s.appName}"\n\ndef app_info():\n    return {"name": APP_NAME, "models": ${s.dataModels.length}}\n\nif __name__ == "__main__":\n    print(app_info())\n`,
      },
      {
        relativePath: 'tests/test_smoke.py',
        kind: 'test',
        required: true,
        render: (s) =>
          `import unittest\nfrom src.main import app_info\n\nclass SmokeTest(unittest.TestCase):\n    def test_app_name(self):\n        self.assertEqual(app_info()["name"], "${s.appName}")\n\nif __name__ == "__main__":\n    unittest.main()\n`,
      },
    ],
  },
  {
    id: 'rest-api',
    version: '1.1.0',
    displayName: 'Deterministic REST API Service',
    description: 'Node http REST API with schema-typed routes, loopback binding, and automated contract test.',
    scaffoldOnly: false,
    phase26TemplateId: 'backend-express-api',
    requiredToolchains: ['node'],
    compatibilityTargets: ['rest-api', 'node-app'],
    supportedPlatforms: ['linux', 'macos', 'windows'],
    limitations: ['Binds strictly to 127.0.0.1 loopback by default.'],
    defaultCommandHints: { dev: 'node src/server.mjs', build: 'node -c src/server.mjs', test: 'node --test tests/api.test.mjs' },
    files: [
      {
        relativePath: 'package.json',
        kind: 'manifest',
        required: true,
        render: (s) => makePkgJson(s, { start: 'node src/server.mjs', build: 'node -c src/server.mjs', test: 'node --test tests/api.test.mjs' }, {}, {}),
      },
      {
        relativePath: 'src/server.mjs',
        kind: 'source',
        required: true,
        render: (s) =>
          `export const ROUTES = ${JSON.stringify(s.routes)};\nexport function dispatchApi(method, path) {\n  if (method === 'GET' && path === '/health') return { status: 200, body: { ok: true, service: '${s.appName}' } };\n  return { status: 404, body: { error: 'Not Found' } };\n}\n`,
      },
      {
        relativePath: 'tests/api.test.mjs',
        kind: 'test',
        required: true,
        render: () =>
          `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { dispatchApi } from '../src/server.mjs';\ntest('GET /health returns 200', () => { assert.equal(dispatchApi('GET', '/health').status, 200); });\n`,
      },
    ],
  },
  {
    id: 'desktop-scaffold',
    version: '1.0.0',
    displayName: 'Desktop Application Scaffold',
    description: 'Local desktop webview + main-process IPC scaffold cleanly separating UI from privileged host APIs.',
    scaffoldOnly: true,
    requiredToolchains: ['node', 'npm'],
    compatibilityTargets: ['desktop-scaffold'],
    supportedPlatforms: ['linux', 'macos', 'windows'],
    limitations: [
      'Generates a verified project scaffold only; native OS installers (.AppImage/.dmg/.exe) require Electron/Tauri toolchain and host OS build environment.',
    ],
    defaultCommandHints: { dev: 'node src/main.mjs', build: 'node -c src/main.mjs', test: 'node --test tests/smoke.test.mjs' },
    files: [
      {
        relativePath: 'package.json',
        kind: 'manifest',
        required: true,
        render: (s) =>
          makePkgJson(
            s,
            { check: 'node -c src/main.mjs', test: 'node --test tests/smoke.test.mjs' },
            {},
            {},
            { main: 'src/main.mjs', aetherisScaffoldOnly: true }
          ),
      },
      {
        relativePath: 'src/main.mjs',
        kind: 'source',
        required: true,
        render: (s) =>
          `export const DESKTOP_WINDOW_SPEC = { title: '${s.appName}', contextIsolation: true, nodeIntegration: false, scaffoldOnly: true };\n`,
      },
      {
        relativePath: 'renderer/index.html',
        kind: 'source',
        required: true,
        render: (s) => `<!doctype html><html><head><meta charset="utf-8"/><title>${s.appName}</title></head><body><h1>${s.appName} Desktop Scaffold</h1></body></html>\n`,
      },
      {
        relativePath: 'tests/smoke.test.mjs',
        kind: 'test',
        required: true,
        render: () =>
          `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { DESKTOP_WINDOW_SPEC } from '../src/main.mjs';\ntest('contextIsolation enabled', () => { assert.equal(DESKTOP_WINDOW_SPEC.contextIsolation, true); });\n`,
      },
    ],
  },
  {
    id: 'android-scaffold',
    version: '1.0.0',
    displayName: 'Android Kotlin Application Scaffold',
    description: 'Android Gradle Kotlin scaffold with AndroidManifest, build.gradle.kts, and MainActivity.',
    scaffoldOnly: true,
    requiredToolchains: ['java', 'javac', 'gradle', 'adb'],
    compatibilityTargets: ['android-scaffold'],
    supportedPlatforms: ['android'],
    limitations: [
      'Scaffold only unless JDK 17+, Gradle, and Android SDK (`ANDROID_HOME`) are installed locally.',
      'No APK signing key is embedded; keystore provisioning is required before release signing.',
    ],
    defaultCommandHints: { dev: 'gradle assembleDebug', build: './gradlew assembleDebug', test: './gradlew test' },
    files: [
      {
        relativePath: 'settings.gradle.kts',
        kind: 'config',
        required: true,
        render: (s) => `rootProject.name = "${s.appName}"\ninclude(":app")\n`,
      },
      {
        relativePath: 'app/build.gradle.kts',
        kind: 'config',
        required: true,
        render: (s) =>
          `plugins { id("com.android.application") }\nandroid {\n  namespace = "com.aetheris.${s.appName.replace(/-/g, '')}"\n  compileSdk = 35\n  defaultConfig { applicationId = "com.aetheris.${s.appName.replace(/-/g, '')}"; minSdk = 26; targetSdk = 35 }\n}\n`,
      },
      {
        relativePath: 'app/src/main/AndroidManifest.xml',
        kind: 'manifest',
        required: true,
        render: (s) =>
          `<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n  <application android:label="${s.appName}">\n    <activity android:name=".MainActivity" android:exported="true" />\n  </application>\n</manifest>\n`,
      },
      {
        relativePath: 'app/src/main/kotlin/MainActivity.kt',
        kind: 'source',
        required: true,
        render: (s) =>
          `package com.aetheris.${s.appName.replace(/-/g, '')}\n\nclass MainActivity {\n    val appTitle: String = "${s.appName}"\n}\n`,
      },
    ],
  },
  {
    id: 'cross-platform-mobile-scaffold',
    version: '1.0.0',
    displayName: 'Cross-Platform Mobile Scaffold',
    description: 'TypeScript shared-core + multi-screen navigation scaffold targeting Android/iOS bridges.',
    scaffoldOnly: true,
    requiredToolchains: ['node', 'npm'],
    compatibilityTargets: ['cross-platform-mobile-scaffold'],
    supportedPlatforms: ['android', 'ios', 'web'],
    limitations: [
      'Scaffold only: native Android compilation requires Android SDK/Gradle; native iOS compilation requires macOS + Xcode (`xcodebuild`).',
    ],
    defaultCommandHints: { dev: 'node -c src/screens.mjs', build: 'node -c src/screens.mjs', test: 'node --test tests/smoke.test.mjs' },
    files: [
      {
        relativePath: 'package.json',
        kind: 'manifest',
        required: true,
        render: (s) =>
          makePkgJson(
            s,
            { check: 'node -c src/screens.mjs', test: 'node --test tests/smoke.test.mjs' },
            {},
            {},
            { aetherisScaffoldOnly: true, mobileTargets: ['android', 'ios'] }
          ),
      },
      {
        relativePath: 'app.config.json',
        kind: 'config',
        required: true,
        render: (s) =>
          JSON.stringify(
            {
              name: s.appName,
              version: '0.1.0',
              screens: s.pagesAndScreens,
              androidPackage: `com.aetheris.${s.appName.replace(/-/g, '')}`,
              iosBundleIdentifier: `com.aetheris.${s.appName.replace(/-/g, '')}`,
            },
            null,
            2
          ) + '\n',
      },
      {
        relativePath: 'src/screens.mjs',
        kind: 'source',
        required: true,
        render: (s) => `export const MOBILE_SCREENS = ${JSON.stringify(s.pagesAndScreens)};\n`,
      },
      {
        relativePath: 'tests/smoke.test.mjs',
        kind: 'test',
        required: true,
        render: () =>
          `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { MOBILE_SCREENS } from '../src/screens.mjs';\ntest('at least one screen exists', () => { assert.ok(MOBILE_SCREENS.length > 0); });\n`,
      },
    ],
  },
  {
    id: 'ts-library',
    version: '1.1.0',
    displayName: 'Reusable TypeScript Library',
    description: 'Strict TypeScript library module with exported types, ESM build, and Node unit tests.',
    scaffoldOnly: false,
    phase26TemplateId: 'lib-typescript',
    requiredToolchains: ['node', 'tsc'],
    compatibilityTargets: ['ts-library'],
    supportedPlatforms: ['web', 'linux', 'macos', 'windows'],
    limitations: ['Requires TypeScript compiler (`tsc`) to emit dist/ declarations.'],
    defaultCommandHints: { dev: 'tsc --watch', build: 'tsc --noEmit', test: 'node --test tests/lib.test.mjs' },
    files: [
      {
        relativePath: 'package.json',
        kind: 'manifest',
        required: true,
        render: (s) =>
          makePkgJson(
            s,
            { build: 'tsc --noEmit', test: 'node --test tests/lib.test.mjs' },
            {},
            { typescript: '^5.6.0' },
            { private: false, main: './src/index.mjs', types: './src/index.d.ts' }
          ),
      },
      { relativePath: 'tsconfig.json', kind: 'config', required: true, render: () => DEFAULT_TSCONFIG + '\n' },
      {
        relativePath: 'src/index.ts',
        kind: 'source',
        required: true,
        render: (s) =>
          `export const LIBRARY_NAME = '${s.appName}';\nexport function formatTitle(input: string): string { return input.trim(); }\n`,
      },
      {
        relativePath: 'src/index.mjs',
        kind: 'source',
        required: true,
        render: (s) =>
          `export const LIBRARY_NAME = '${s.appName}';\nexport function formatTitle(input) { return String(input).trim(); }\n`,
      },
      {
        relativePath: 'tests/lib.test.mjs',
        kind: 'test',
        required: true,
        render: (s) =>
          `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { LIBRARY_NAME } from '../src/index.mjs';\ntest('exports name', () => { assert.equal(LIBRARY_NAME, '${s.appName}'); });\n`,
      },
    ],
  },
];

export class ApplicationTemplateRegistry {
  private readonly map = new Map<AppTargetPlatform, AppTemplateDescriptor>();

  constructor() {
    for (const t of TEMPLATES) {
      this.map.set(t.id, t);
    }
  }

  get(id: AppTargetPlatform): AppTemplateDescriptor | undefined {
    return this.map.get(id);
  }

  listAll(): AppTemplateDescriptor[] {
    return Array.from(this.map.values());
  }

  isCompatible(templateId: AppTargetPlatform, spec: ApplicationSpecification): { compatible: boolean; reasons: string[] } {
    const tpl = this.map.get(templateId);
    if (!tpl) return { compatible: false, reasons: [`Template "${templateId}" does not exist.`] };
    const reasons: string[] = [];
    if (!tpl.compatibilityTargets.includes(spec.primaryTarget) && tpl.id !== spec.primaryTarget) {
      reasons.push(`Template "${tpl.id}" targets [${tpl.compatibilityTargets.join(', ')}] and is incompatible with "${spec.primaryTarget}".`);
    }
    return { compatible: reasons.length === 0, reasons };
  }
}

export const applicationTemplateRegistry = new ApplicationTemplateRegistry();
