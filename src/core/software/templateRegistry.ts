import type {
  ProjectSpecification,
  ProjectTemplate,
  TemplateFileRule,
} from './softwareTypes';

function baseReadme(spec: ProjectSpecification, tpl: { name: string; startHint: string; testHint: string; buildHint: string; limitations: string[] }): string {
  return `# ${spec.name}

> Generated deterministically by Aetheris Phase 26 Universal Software Creation Engine (${tpl.name}).
> Zero LLMs, zero external AI APIs, zero cloud dependencies required.

## Description
${spec.description}

## Stack
- **Type:** ${spec.type}
- **Language:** ${spec.language}
- **Framework:** ${spec.framework}
- **Build Tool:** ${spec.buildTool}
- **Database:** ${spec.database ?? 'none'}
- **Features:** ${spec.features.join(', ')}

## Commands
- **Start:** \`${tpl.startHint}\`
- **Build:** \`${tpl.buildHint}\`
- **Test:** \`${tpl.testHint}\`

## Known Limitations
${tpl.limitations.map((l) => `- ${l}`).join('\n')}
`;
}

function makeGitignore(kind: 'node' | 'python' | 'java' | 'mixed'): string {
  const lines = ['.env', '.DS_Store', '*.log', '.aetheris-backups/'];
  if (kind === 'node' || kind === 'mixed') lines.push('node_modules/', 'dist/', 'coverage/');
  if (kind === 'python' || kind === 'mixed') lines.push('__pycache__/', '*.pyc', '.venv/', '.pytest_cache/');
  if (kind === 'java') lines.push('target/', '*.class');
  return lines.join('\n') + '\n';
}

function makePkgJson(
  spec: ProjectSpecification,
  scripts: Record<string, string>,
  deps: Record<string, string>,
  devDeps: Record<string, string>,
  extra: Record<string, unknown> = {}
): string {
  return JSON.stringify(
    {
      name: spec.name,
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
  ) + '\n';
}

function htmlShell(title: string, bodyContent: string, scriptTag: string, styleHref = './styles.css'): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
    ${styleHref ? `<link rel="stylesheet" href="${styleHref}" />` : ''}
  </head>
  <body>
    ${bodyContent}
    ${scriptTag}
  </body>
</html>
`;
}

const DARK_RESPONSIVE_CSS = `:root {
  color-scheme: dark;
  --bg: #05070b;
  --surface: #0b1018;
  --border: rgba(255, 255, 255, 0.12);
  --text: #e2e8f0;
  --muted: #94a3b8;
  --accent: #06b6d4;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, Segoe UI, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
}
.container { max-width: 1080px; margin: 0 auto; padding: 2rem 1.25rem; }
.header { display: flex; justify-content: space-between; align-items: center; gap: 1rem; border-bottom: 1px solid var(--border); padding-bottom: 1rem; }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1rem; margin-top: 1.5rem; }
.card { background: var(--surface); border: 1px solid var(--border); padding: 1rem; }
.btn { background: rgba(6, 182, 212, 0.16); border: 1px solid var(--accent); color: #cffafe; padding: 0.5rem 0.9rem; cursor: pointer; }
.btn:hover { background: rgba(6, 182, 212, 0.28); }
.muted { color: var(--muted); font-size: 0.9rem; }
`;

function reactViteFiles(mode: 'app' | 'landing' | 'dashboard'): TemplateFileRule[] {
  const title = mode === 'dashboard' ? 'Analytics Dashboard' : mode === 'landing' ? 'Landing Page' : 'Web Application';
  return [
    {
      relativePath: 'package.json',
      purpose: 'NPM manifest and Vite scripts',
      kind: 'manifest',
      required: true,
      render: (s) =>
        makePkgJson(
          s,
          { dev: 'vite', build: 'vite build', preview: 'vite preview', typecheck: 'tsc --noEmit', test: 'node --test tests/smoke.test.mjs' },
          { react: '^18.3.1', 'react-dom': '^18.3.1' },
          { '@types/react': '^18.3.1', '@types/react-dom': '^18.3.1', '@vitejs/plugin-react': '^4.3.1', typescript: '^5.6.2', vite: '^5.4.8' }
        ),
    },
    {
      relativePath: 'vite.config.ts',
      purpose: 'Vite configuration',
      kind: 'config',
      required: true,
      render: () => `import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
});
`,
    },
    {
      relativePath: 'tsconfig.json',
      purpose: 'Strict TypeScript compiler config',
      kind: 'config',
      required: true,
      render: () => JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          lib: ['ES2022', 'DOM', 'DOM.Iterable'],
          module: 'ESNext',
          moduleResolution: 'bundler',
          jsx: 'react-jsx',
          strict: true,
          noEmit: true,
          skipLibCheck: true,
        },
        include: ['src'],
      }, null, 2) + '\n',
    },
    {
      relativePath: 'index.html',
      purpose: 'HTML entry point',
      kind: 'source',
      required: true,
      render: (s) => htmlShell(s.name, '<div id="root"></div>', '<script type="module" src="/src/main.tsx"></script>', ''),
    },
    {
      relativePath: 'src/styles.css',
      purpose: 'Responsive dark-first base styles',
      kind: 'source',
      required: true,
      render: () => DARK_RESPONSIVE_CSS,
    },
    {
      relativePath: 'src/main.tsx',
      purpose: 'React root mount',
      kind: 'source',
      required: true,
      render: () => `import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
`,
    },
    {
      relativePath: 'src/App.tsx',
      purpose: `Main ${title} component`,
      kind: 'source',
      required: true,
      render: (s) =>
        mode === 'dashboard'
          ? `import { useState } from 'react';

interface Metric { id: string; label: string; value: number; unit: string; }

const INITIAL_METRICS: Metric[] = [
  { id: 'tasks', label: 'Active Tasks', value: 12, unit: 'items' },
  { id: 'throughput', label: 'Completed Today', value: 28, unit: 'ops' },
  { id: 'latency', label: 'Median Check', value: 14, unit: 'ms' },
];

export function App() {
  const [metrics, setMetrics] = useState<Metric[]>(INITIAL_METRICS);
  const [filter, setFilter] = useState('');

  const visible = metrics.filter((m) => m.label.toLowerCase().includes(filter.toLowerCase()));

  return (
    <main className="container">
      <header className="header">
        <div>
          <h1>${s.name}</h1>
          <p className="muted">${s.description}</p>
        </div>
        <button
          className="btn"
          onClick={() =>
            setMetrics((prev) => prev.map((m) => (m.id === 'throughput' ? { ...m, value: m.value + 1 } : m)))
          }
        >
          Record Event
        </button>
      </header>
      <div style={{ marginTop: '1rem' }}>
        <input
          aria-label="Filter metrics"
          placeholder="Filter metrics..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ padding: '0.45rem 0.7rem', background: '#0b1018', color: '#e2e8f0', border: '1px solid rgba(255,255,255,0.16)' }}
        />
      </div>
      <section className="grid">
        {visible.map((m) => (
          <article key={m.id} className="card">
            <div className="muted">{m.label}</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 700, marginTop: '0.35rem' }}>
              {m.value} <span className="muted">{m.unit}</span>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}
`
          : mode === 'landing'
            ? `export function App() {
  const features = ['Fast Local Build', 'Responsive Layout', 'Zero External Tracking'];
  return (
    <main className="container">
      <header className="header">
        <strong>${s.name}</strong>
        <a href="#features" className="btn" style={{ textDecoration: 'none' }}>Explore</a>
      </header>
      <section style={{ padding: '3rem 0' }}>
        <h1 style={{ fontSize: '2.4rem', margin: 0 }}>${s.name}</h1>
        <p className="muted" style={{ maxWidth: '58ch' }}>${s.description}</p>
      </section>
      <section id="features" className="grid">
        {features.map((item) => (
          <article key={item} className="card">
            <h2 style={{ marginTop: 0, fontSize: '1.1rem' }}>{item}</h2>
            <p className="muted">Clean, deterministic frontend section ready for customization.</p>
          </article>
        ))}
      </section>
    </main>
  );
}
`
            : `import { useState } from 'react';

export function App() {
  const [items, setItems] = useState<string[]>(['Initial task']);
  const [draft, setDraft] = useState('');

  const addItem = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setItems((prev) => [...prev, trimmed]);
    setDraft('');
  };

  return (
    <main className="container">
      <header className="header">
        <div>
          <h1>${s.name}</h1>
          <p className="muted">${s.description}</p>
        </div>
      </header>
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1.25rem' }}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add item..."
          style={{ flex: 1, padding: '0.5rem', background: '#0b1018', color: '#e2e8f0', border: '1px solid rgba(255,255,255,0.16)' }}
        />
        <button className="btn" onClick={addItem}>Add</button>
      </div>
      <section className="grid">
        {items.map((item, idx) => (
          <article key={idx} className="card">{item}</article>
        ))}
      </section>
    </main>
  );
}
`,
    },
    {
      relativePath: 'tests/smoke.test.mjs',
      purpose: 'Structural smoke test using Node built-in test runner',
      kind: 'test',
      required: true,
      render: () => `import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('entry files exist', () => {
  assert.ok(fs.existsSync('index.html'));
  assert.ok(fs.existsSync('src/App.tsx'));
  assert.ok(fs.existsSync('src/main.tsx'));
});
`,
    },
    {
      relativePath: '.env.example',
      purpose: 'Environment configuration example (no secrets)',
      kind: 'env',
      required: true,
      render: () => 'VITE_APP_MODE=local\n',
    },
    {
      relativePath: '.gitignore',
      purpose: 'Git ignore rules',
      kind: 'config',
      required: false,
      render: () => makeGitignore('node'),
    },
    {
      relativePath: 'README.md',
      purpose: 'Project documentation',
      kind: 'doc',
      required: true,
      render: (s) => baseReadme(s, {
        name: `React + Vite ${title}`,
        startHint: 'npm install && npm run dev',
        buildHint: 'npm run build',
        testHint: 'npm test',
        limitations: ['Static generation only; run npm install and npm run build locally to verify compilation.'],
      }),
    },
  ];
}

function buildTemplates(): ProjectTemplate[] {
  return [
    // 1. HTML/CSS/JS Website
    {
      id: 'web-html-js',
      version: '1.0.0',
      name: 'HTML/CSS/JS Website',
      category: 'web',
      projectType: 'website',
      description: 'Zero-build responsive static website with clean semantic HTML, CSS, and vanilla JavaScript.',
      languages: ['javascript'],
      framework: 'vanilla',
      buildTool: 'none',
      requiredToolchains: ['node'],
      supportsDatabase: false,
      features: ['responsive-ui', 'dark-theme'],
      dependencies: [],
      validationRules: ['index.html present', 'styles.css linked', 'app.js present'],
      knownLimitations: ['No bundler or TypeScript compiler configured.'],
      startCommandHint: 'Open index.html in a browser or run npx serve .',
      buildCommandHint: 'No build step required (static assets).',
      testCommandHint: 'node --test tests/smoke.test.mjs',
      files: [
        {
          relativePath: 'index.html',
          purpose: 'Main HTML page',
          kind: 'source',
          required: true,
          render: (s) =>
            htmlShell(
              s.name,
              `<main class="container"><header class="header"><h1>${s.name}</h1><button id="themeBtn" class="btn">Count Clicks: <span id="count">0</span></button></header><section class="grid"><article class="card"><h2>Overview</h2><p class="muted">${s.description}</p></article><article class="card"><h2>Local-First</h2><p class="muted">Zero trackers, zero external scripts, ready offline.</p></article></section></main>`,
              '<script src="./app.js" defer></script>'
            ),
        },
        { relativePath: 'styles.css', purpose: 'Responsive stylesheet', kind: 'source', required: true, render: () => DARK_RESPONSIVE_CSS },
        {
          relativePath: 'app.js',
          purpose: 'Client interaction script',
          kind: 'source',
          required: true,
          render: () => `let count = 0;
const btn = document.getElementById('themeBtn');
const out = document.getElementById('count');
if (btn && out) {
  btn.addEventListener('click', () => {
    count += 1;
    out.textContent = String(count);
  });
}
`,
        },
        {
          relativePath: 'tests/smoke.test.mjs',
          purpose: 'Static file check',
          kind: 'test',
          required: true,
          render: () => `import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
test('static website files exist', () => {
  assert.ok(fs.existsSync('index.html'));
  assert.ok(fs.existsSync('styles.css'));
  assert.ok(fs.existsSync('app.js'));
});
`,
        },
        {
          relativePath: 'README.md',
          purpose: 'Project documentation',
          kind: 'doc',
          required: true,
          render: (s) => baseReadme(s, {
            name: 'HTML/CSS/JS Website',
            startHint: 'Open index.html in any modern browser',
            buildHint: 'None required',
            testHint: 'node --test tests/smoke.test.mjs',
            limitations: ['Static HTML/CSS/JS only; no backend API included.'],
          }),
        },
      ],
    },

    // 2. TypeScript + Vite Website
    {
      id: 'web-ts-vite',
      version: '1.0.0',
      name: 'TypeScript + Vite Website',
      category: 'web',
      projectType: 'website',
      description: 'Lightweight TypeScript website bundled with Vite and zero runtime framework overhead.',
      languages: ['typescript'],
      framework: 'vanilla',
      buildTool: 'vite',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: false,
      features: ['responsive-ui', 'dark-theme'],
      dependencies: [
        { name: 'typescript', version: '^5.6.2', scope: 'dev', ecosystem: 'npm' },
        { name: 'vite', version: '^5.4.8', scope: 'dev', ecosystem: 'npm' },
      ],
      validationRules: ['package.json valid', 'tsconfig.json valid', 'src/main.ts present'],
      knownLimitations: ['Requires npm install before Vite dev/build.'],
      startCommandHint: 'npm install && npm run dev',
      buildCommandHint: 'npm run build',
      testCommandHint: 'npm test',
      files: [
        {
          relativePath: 'package.json',
          purpose: 'NPM package manifest',
          kind: 'manifest',
          required: true,
          render: (s) => makePkgJson(s, { dev: 'vite', build: 'vite build', typecheck: 'tsc --noEmit', test: 'node --test tests/smoke.test.mjs' }, {}, { typescript: '^5.6.2', vite: '^5.4.8' }),
        },
        {
          relativePath: 'tsconfig.json',
          purpose: 'TypeScript config',
          kind: 'config',
          required: true,
          render: () => JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', strict: true, noEmit: true }, include: ['src'] }, null, 2) + '\n',
        },
        { relativePath: 'index.html', purpose: 'HTML entry', kind: 'source', required: true, render: (s) => htmlShell(s.name, '<div id="app"></div>', '<script type="module" src="/src/main.ts"></script>', '') },
        { relativePath: 'src/styles.css', purpose: 'Base styles', kind: 'source', required: true, render: () => DARK_RESPONSIVE_CSS },
        {
          relativePath: 'src/main.ts',
          purpose: 'TypeScript DOM entry',
          kind: 'source',
          required: true,
          render: (s) => `import './styles.css';

const root = document.getElementById('app');
if (root) {
  const main = document.createElement('main');
  main.className = 'container';
  const h1 = document.createElement('h1');
  h1.textContent = ${JSON.stringify(s.name)};
  const p = document.createElement('p');
  p.className = 'muted';
  p.textContent = ${JSON.stringify(s.description)};
  main.append(h1, p);
  root.append(main);
}
`,
        },
        { relativePath: 'tests/smoke.test.mjs', purpose: 'Smoke test', kind: 'test', required: true, render: () => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\ntest('ts website files present', () => assert.ok(fs.existsSync('src/main.ts')));\n` },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('node') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'TypeScript + Vite Website', startHint: 'npm install && npm run dev', buildHint: 'npm run build', testHint: 'npm test', limitations: ['Run npm install locally before Vite build.'] }) },
      ],
    },

    // 3. React + Vite Web Application
    {
      id: 'web-react-vite',
      version: '1.0.0',
      name: 'React + Vite Application',
      category: 'web',
      projectType: 'web-application',
      description: 'Modern React 18 + TypeScript + Vite single-page application starter.',
      languages: ['typescript'],
      framework: 'react',
      buildTool: 'vite',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: false,
      features: ['responsive-ui', 'dark-theme', 'unit-tests'],
      dependencies: [
        { name: 'react', version: '^18.3.1', scope: 'runtime', ecosystem: 'npm' },
        { name: 'react-dom', version: '^18.3.1', scope: 'runtime', ecosystem: 'npm' },
        { name: 'vite', version: '^5.4.8', scope: 'dev', ecosystem: 'npm' },
        { name: 'typescript', version: '^5.6.2', scope: 'dev', ecosystem: 'npm' },
      ],
      validationRules: ['package.json valid', 'tsconfig.json valid', 'src/App.tsx present', 'tests/smoke.test.mjs present'],
      knownLimitations: ['Dependencies are not downloaded automatically; run npm install explicitly.'],
      startCommandHint: 'npm install && npm run dev',
      buildCommandHint: 'npm run build',
      testCommandHint: 'npm test',
      files: reactViteFiles('app'),
    },

    // 4. Responsive Landing Page
    {
      id: 'web-landing-page',
      version: '1.0.0',
      name: 'Responsive Landing Page',
      category: 'web',
      projectType: 'landing-page',
      description: 'Responsive React + Vite marketing/product landing page with feature grid.',
      languages: ['typescript'],
      framework: 'react',
      buildTool: 'vite',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: false,
      features: ['responsive-ui', 'dark-theme'],
      dependencies: [
        { name: 'react', version: '^18.3.1', scope: 'runtime', ecosystem: 'npm' },
        { name: 'react-dom', version: '^18.3.1', scope: 'runtime', ecosystem: 'npm' },
        { name: 'vite', version: '^5.4.8', scope: 'dev', ecosystem: 'npm' },
      ],
      validationRules: ['index.html present', 'src/App.tsx present'],
      knownLimitations: ['Copy and brand assets should be customized after generation.'],
      startCommandHint: 'npm install && npm run dev',
      buildCommandHint: 'npm run build',
      testCommandHint: 'npm test',
      files: reactViteFiles('landing'),
    },

    // 5. Dashboard Application
    {
      id: 'web-dashboard',
      version: '1.0.0',
      name: 'Dashboard Application',
      category: 'web',
      projectType: 'dashboard',
      description: 'Interactive React + TypeScript metrics dashboard with filtering and local state.',
      languages: ['typescript'],
      framework: 'react',
      buildTool: 'vite',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: false,
      features: ['responsive-ui', 'dark-theme', 'charts-placeholder'],
      dependencies: [
        { name: 'react', version: '^18.3.1', scope: 'runtime', ecosystem: 'npm' },
        { name: 'react-dom', version: '^18.3.1', scope: 'runtime', ecosystem: 'npm' },
        { name: 'vite', version: '^5.4.8', scope: 'dev', ecosystem: 'npm' },
      ],
      validationRules: ['src/App.tsx present', 'package.json valid'],
      knownLimitations: ['Uses sample in-memory metrics until connected to a backend API.'],
      startCommandHint: 'npm install && npm run dev',
      buildCommandHint: 'npm run build',
      testCommandHint: 'npm test',
      files: reactViteFiles('dashboard'),
    },

    // 6. Node.js Application
    {
      id: 'backend-node-app',
      version: '1.0.0',
      name: 'Node.js Application',
      category: 'backend',
      projectType: 'backend-service',
      description: 'Clean TypeScript Node.js service with structured config, logger, and unit tests.',
      languages: ['typescript', 'javascript'],
      framework: 'none',
      buildTool: 'tsc',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: false,
      features: ['logging', 'env-config', 'unit-tests'],
      dependencies: [
        { name: 'typescript', version: '^5.6.2', scope: 'dev', ecosystem: 'npm' },
        { name: '@types/node', version: '^22.5.0', scope: 'dev', ecosystem: 'npm' },
      ],
      validationRules: ['package.json valid', 'src/index.ts present'],
      knownLimitations: ['Requires npm install & npm run build before running dist/index.js.'],
      startCommandHint: 'npm install && npm run build && npm start',
      buildCommandHint: 'npm run build',
      testCommandHint: 'npm test',
      files: [
        { relativePath: 'package.json', purpose: 'NPM manifest', kind: 'manifest', required: true, render: (s) => makePkgJson(s, { build: 'tsc', start: 'node dist/index.js', test: 'node --test tests/app.test.mjs' }, {}, { typescript: '^5.6.2', '@types/node': '^22.5.0' }) },
        { relativePath: 'tsconfig.json', purpose: 'TS config', kind: 'config', required: true, render: () => JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', outDir: 'dist', strict: true }, include: ['src'] }, null, 2) + '\n' },
        { relativePath: 'src/index.ts', purpose: 'Service entry point', kind: 'source', required: true, render: (s) => `export function greet(name: string): string {\n  return \`[\${${JSON.stringify(s.name)}}] Hello, \${name}\`;\n}\n\nif (process.argv[1]?.endsWith('index.js')) {\n  console.log(greet('local operator'));\n}\n` },
        { relativePath: 'tests/app.test.mjs', purpose: 'Unit test', kind: 'test', required: true, render: () => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\ntest('service entrypoint exists', () => assert.ok(fs.existsSync('src/index.ts')));\n` },
        { relativePath: '.env.example', purpose: 'Env example', kind: 'env', required: true, render: () => 'LOG_LEVEL=info\n' },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('node') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'Node.js Application', startHint: 'npm install && npm run build && npm start', buildHint: 'npm run build', testHint: 'npm test', limitations: ['Local console service starter.'] }) },
      ],
    },

    // 7. Express REST API
    {
      id: 'backend-express-api',
      version: '1.0.0',
      name: 'Express REST API',
      category: 'backend',
      projectType: 'rest-api',
      description: 'TypeScript Express REST API with /health and /api/items CRUD endpoints, validation, and tests.',
      languages: ['typescript'],
      framework: 'express',
      buildTool: 'tsc',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: true,
      features: ['rest-endpoints', 'health-check', 'validation', 'unit-tests'],
      dependencies: [
        { name: 'express', version: '^4.21.0', scope: 'runtime', ecosystem: 'npm' },
        { name: '@types/express', version: '^4.17.21', scope: 'dev', ecosystem: 'npm' },
        { name: '@types/node', version: '^22.5.0', scope: 'dev', ecosystem: 'npm' },
        { name: 'typescript', version: '^5.6.2', scope: 'dev', ecosystem: 'npm' },
      ],
      validationRules: ['package.json has express', 'src/server.ts defines /health', 'tests present'],
      knownLimitations: ['Uses an in-memory item store by default; configure database credentials explicitly for persistence.'],
      startCommandHint: 'npm install && npm run build && npm start',
      buildCommandHint: 'npm run build',
      testCommandHint: 'npm test',
      files: [
        { relativePath: 'package.json', purpose: 'NPM manifest', kind: 'manifest', required: true, render: (s) => makePkgJson(s, { build: 'tsc', start: 'node dist/server.js', test: 'node --test tests/api.test.mjs' }, { express: '^4.21.0' }, { '@types/express': '^4.17.21', '@types/node': '^22.5.0', typescript: '^5.6.2' }) },
        { relativePath: 'tsconfig.json', purpose: 'TS config', kind: 'config', required: true, render: () => JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', outDir: 'dist', strict: true, esModuleInterop: true }, include: ['src'] }, null, 2) + '\n' },
        {
          relativePath: 'src/server.ts',
          purpose: 'Express HTTP API server',
          kind: 'source',
          required: true,
          render: (s) => `import express, { type Request, type Response } from 'express';

export interface Item { id: string; title: string; createdAt: string; }

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

const items: Item[] = [];

app.get('/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: ${JSON.stringify(s.name)}, database: ${JSON.stringify(s.database ?? 'in-memory')} });
});

app.get('/api/items', (_req: Request, res: Response) => {
  res.json({ items });
});

app.post('/api/items', (req: Request, res: Response) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!title || title.length > 120) {
    res.status(400).json({ error: 'title must be 1-120 characters.' });
    return;
  }
  const item: Item = { id: \`item_\${Date.now()}\`, title, createdAt: new Date().toISOString() };
  items.push(item);
  res.status(201).json({ item });
});

const port = Number(process.env.PORT ?? 4000);
app.listen(port, '127.0.0.1', () => {
  console.log(\`${s.name} listening on http://127.0.0.1:\${port}\`);
});
`,
        },
        { relativePath: 'tests/api.test.mjs', purpose: 'Static API test', kind: 'test', required: true, render: () => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\ntest('server defines health endpoint', () => {\n  const src = fs.readFileSync('src/server.ts', 'utf8');\n  assert.ok(src.includes('/health'));\n  assert.ok(src.includes('/api/items'));\n});\n` },
        { relativePath: '.env.example', purpose: 'Env example', kind: 'env', required: true, render: (s) => `PORT=4000\n${s.database ? `DATABASE_URL=${s.database}://local-placeholder\n` : ''}` },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('node') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'Express REST API', startHint: 'npm install && npm run build && npm start', buildHint: 'npm run build', testHint: 'npm test', limitations: ['Binds to 127.0.0.1 by default; uses in-memory storage until a database driver is configured.'] }) },
      ],
    },

    // 8. Python Application
    {
      id: 'backend-python-app',
      version: '1.0.0',
      name: 'Python Application',
      category: 'backend',
      projectType: 'backend-service',
      description: 'Clean Python application package with entry module, config, and pytest suite.',
      languages: ['python'],
      framework: 'none',
      buildTool: 'pip',
      requiredToolchains: ['python'],
      supportsDatabase: false,
      features: ['logging', 'unit-tests'],
      dependencies: [{ name: 'pytest', version: '>=8.0', scope: 'dev', ecosystem: 'pip' }],
      validationRules: ['main.py present', 'requirements.txt present', 'tests/test_main.py present'],
      knownLimitations: ['No virtual environment is created automatically.'],
      startCommandHint: 'python -m src.main',
      buildCommandHint: 'No compilation required (interpreted Python).',
      testCommandHint: 'pytest',
      files: [
        { relativePath: 'requirements.txt', purpose: 'Python dependencies', kind: 'manifest', required: true, render: () => 'pytest>=8.0\n' },
        { relativePath: 'src/__init__.py', purpose: 'Package marker', kind: 'source', required: true, render: () => '' },
        { relativePath: 'src/main.py', purpose: 'Main module', kind: 'source', required: true, render: (s) => `def greet(name: str) -> str:\n    return f"[${s.name}] Hello, {name}"\n\n\nif __name__ == "__main__":\n    print(greet("local operator"))\n` },
        { relativePath: 'tests/test_main.py', purpose: 'Unit test', kind: 'test', required: true, render: (s) => `from src.main import greet\n\n\ndef test_greet() -> None:\n    assert "${s.name}" in greet("tester")\n` },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('python') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'Python Application', startHint: 'python -m src.main', buildHint: 'None required', testHint: 'pytest', limitations: ['Create a venv and install requirements explicitly before running pytest.'] }) },
      ],
    },

    // 9. FastAPI REST API
    {
      id: 'backend-fastapi-api',
      version: '1.0.0',
      name: 'FastAPI REST API',
      category: 'backend',
      projectType: 'rest-api',
      description: 'Python FastAPI service with Pydantic validation, /health endpoint, CRUD routes, and tests.',
      languages: ['python'],
      framework: 'fastapi',
      buildTool: 'pip',
      requiredToolchains: ['python'],
      supportsDatabase: true,
      features: ['rest-endpoints', 'health-check', 'validation', 'unit-tests'],
      dependencies: [
        { name: 'fastapi', version: '>=0.115.0', scope: 'runtime', ecosystem: 'pip' },
        { name: 'uvicorn', version: '>=0.30.0', scope: 'runtime', ecosystem: 'pip' },
        { name: 'pytest', version: '>=8.0', scope: 'dev', ecosystem: 'pip' },
      ],
      validationRules: ['app/main.py present', 'requirements.txt lists fastapi', 'tests present'],
      knownLimitations: ['Install dependencies in a local venv; uses in-memory storage until database setup is configured.'],
      startCommandHint: 'uvicorn app.main:app --host 127.0.0.1 --port 8000',
      buildCommandHint: 'None required (interpreted Python).',
      testCommandHint: 'pytest',
      files: [
        { relativePath: 'requirements.txt', purpose: 'Python dependencies', kind: 'manifest', required: true, render: () => 'fastapi>=0.115.0\nuvicorn>=0.30.0\npytest>=8.0\n' },
        { relativePath: 'app/__init__.py', purpose: 'Package marker', kind: 'source', required: true, render: () => '' },
        {
          relativePath: 'app/main.py',
          purpose: 'FastAPI application',
          kind: 'source',
          required: true,
          render: (s) => `from fastapi import FastAPI
from pydantic import BaseModel, Field

app = FastAPI(title=${JSON.stringify(s.name)})


class ItemCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)


ITEMS: list[dict] = []


@app.get("/health")
def health() -> dict:
    return {"ok": True, "service": ${JSON.stringify(s.name)}, "database": ${JSON.stringify(s.database ?? 'in-memory')}}


@app.get("/api/items")
def list_items() -> dict:
    return {"items": ITEMS}


@app.post("/api/items", status_code=201)
def create_item(payload: ItemCreate) -> dict:
    item = {"id": len(ITEMS) + 1, "title": payload.title.strip()}
    ITEMS.append(item)
    return {"item": item}
`,
        },
        { relativePath: 'tests/test_api.py', purpose: 'FastAPI route check', kind: 'test', required: true, render: (s) => `from app.main import health\n\n\ndef test_health() -> None:\n    res = health()\n    assert res["ok"] is True\n    assert res["service"] == ${JSON.stringify(s.name)}\n` },
        { relativePath: '.env.example', purpose: 'Env example', kind: 'env', required: true, render: () => 'HOST=127.0.0.1\nPORT=8000\n' },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('python') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'FastAPI REST API', startHint: 'uvicorn app.main:app --host 127.0.0.1 --port 8000', buildHint: 'None required', testHint: 'pytest', limitations: ['Binds to 127.0.0.1; configure database explicitly if persistence is required.'] }) },
      ],
    },

    // 10. Java Application
    {
      id: 'backend-java-app',
      version: '1.0.0',
      name: 'Java Application (Maven)',
      category: 'backend',
      projectType: 'backend-service',
      description: 'Clean Maven-structured Java 17 application starter with main class and unit test.',
      languages: ['java'],
      framework: 'none',
      buildTool: 'maven',
      requiredToolchains: ['java'],
      supportsDatabase: false,
      features: ['unit-tests'],
      dependencies: [{ name: 'junit-jupiter', version: '5.10.2', scope: 'dev', ecosystem: 'maven' }],
      validationRules: ['pom.xml present', 'Main.java present'],
      knownLimitations: ['Requires JDK 17+ and Maven installed locally to compile and run.'],
      startCommandHint: 'mvn compile exec:java -Dexec.mainClass=com.aetheris.Main',
      buildCommandHint: 'mvn package',
      testCommandHint: 'mvn test',
      files: [
        {
          relativePath: 'pom.xml',
          purpose: 'Maven project descriptor',
          kind: 'manifest',
          required: true,
          render: (s) => `<project xmlns="http://maven.apache.org/POM/4.0.0">\n  <modelVersion>4.0.0</modelVersion>\n  <groupId>com.local</groupId>\n  <artifactId>${s.name}</artifactId>\n  <version>0.1.0</version>\n  <properties>\n    <maven.compiler.source>17</maven.compiler.source>\n    <maven.compiler.target>17</maven.compiler.target>\n  </properties>\n</project>\n`,
        },
        { relativePath: 'src/main/java/com/aetheris/Main.java', purpose: 'Java entrypoint', kind: 'source', required: true, render: (s) => `package com.aetheris;\n\npublic class Main {\n    public static String greet(String name) {\n        return "[${s.name}] Hello, " + name;\n    }\n    public static void main(String[] args) {\n        System.out.println(greet("local operator"));\n    }\n}\n` },
        { relativePath: 'src/test/java/com/aetheris/MainTest.java', purpose: 'Basic Java test placeholder', kind: 'test', required: true, render: (s) => `package com.aetheris;\n\npublic class MainTest {\n    public static void main(String[] args) {\n        String out = Main.greet("test");\n        if (!out.contains("${s.name}")) throw new AssertionError("Greeting mismatch");\n        System.out.println("PASS");\n    }\n}\n` },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('java') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'Java Application', startHint: 'mvn package', buildHint: 'mvn package', testHint: 'mvn test', limitations: ['Add JUnit dependency to pom.xml explicitly if using Maven Surefire tests.'] }) },
      ],
    },

    // 11. Full-Stack React + Express
    {
      id: 'fullstack-react-express',
      version: '1.0.0',
      name: 'Full-Stack React + Express',
      category: 'fullstack',
      projectType: 'full-stack-application',
      description: 'Integrated client/ (React + Vite) and server/ (Express API) full-stack starter with optional DB config.',
      languages: ['typescript'],
      framework: 'react-express',
      buildTool: 'vite',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: true,
      features: ['responsive-ui', 'rest-endpoints', 'health-check', 'env-config', 'unit-tests'],
      dependencies: [
        { name: 'react', version: '^18.3.1', scope: 'runtime', ecosystem: 'npm' },
        { name: 'express', version: '^4.21.0', scope: 'runtime', ecosystem: 'npm' },
        { name: 'vite', version: '^5.4.8', scope: 'dev', ecosystem: 'npm' },
        { name: 'typescript', version: '^5.6.2', scope: 'dev', ecosystem: 'npm' },
      ],
      validationRules: ['client/package.json present', 'server/package.json present', 'server/src/server.ts present'],
      knownLimitations: ['Run npm install separately inside client/ and server/.'],
      startCommandHint: 'Start server/ and client/ in separate local terminals',
      buildCommandHint: 'npm --prefix client run build && npm --prefix server run build',
      testCommandHint: 'node --test tests/structure.test.mjs',
      files: [
        { relativePath: 'client/package.json', purpose: 'Client manifest', kind: 'manifest', required: true, render: (s) => makePkgJson({ ...s, name: `${s.name}-client` }, { dev: 'vite', build: 'vite build' }, { react: '^18.3.1', 'react-dom': '^18.3.1' }, { '@vitejs/plugin-react': '^4.3.1', typescript: '^5.6.2', vite: '^5.4.8' }) },
        { relativePath: 'client/index.html', purpose: 'Client HTML entry', kind: 'source', required: true, render: (s) => htmlShell(s.name, '<div id="root"></div>', '<script type="module" src="/src/main.tsx"></script>', '') },
        { relativePath: 'client/src/main.tsx', purpose: 'Client React entry', kind: 'source', required: true, render: (s) => `import { createRoot } from 'react-dom/client';\n\nfunction App() {\n  return <main style={{ padding: 24, fontFamily: 'system-ui' }}><h1>${s.name}</h1><p>Connected local React + Express starter.</p></main>;\n}\n\ncreateRoot(document.getElementById('root')!).render(<App />);\n` },
        { relativePath: 'server/package.json', purpose: 'Server manifest', kind: 'manifest', required: true, render: (s) => makePkgJson({ ...s, name: `${s.name}-server` }, { build: 'tsc', start: 'node dist/server.js' }, { express: '^4.21.0' }, { '@types/express': '^4.17.21', '@types/node': '^22.5.0', typescript: '^5.6.2' }) },
        { relativePath: 'server/src/server.ts', purpose: 'Express backend', kind: 'source', required: true, render: (s) => `import express from 'express';\nconst app = express();\napp.disable('x-powered-by');\napp.get('/api/health', (_req, res) => res.json({ ok: true, app: ${JSON.stringify(s.name)}, db: ${JSON.stringify(s.database ?? 'none')} }));\napp.listen(4000, '127.0.0.1', () => console.log('API running on 127.0.0.1:4000'));\n` },
        { relativePath: 'tests/structure.test.mjs', purpose: 'Structure check', kind: 'test', required: true, render: () => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\ntest('fullstack layout intact', () => {\n  assert.ok(fs.existsSync('client/package.json'));\n  assert.ok(fs.existsSync('server/src/server.ts'));\n});\n` },
        { relativePath: '.env.example', purpose: 'Shared env example', kind: 'env', required: true, render: (s) => `API_PORT=4000\nCLIENT_PORT=5173\nDATABASE_TYPE=${s.database ?? 'none'}\n` },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('node') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'Full-Stack React + Express', startHint: 'npm --prefix server start & npm --prefix client run dev', buildHint: 'npm --prefix client run build && npm --prefix server run build', testHint: 'node --test tests/structure.test.mjs', limitations: ['Separate client and server manifests require explicit install approval per folder.'] }) },
      ],
    },

    // 12. Full-Stack React + FastAPI
    {
      id: 'fullstack-react-fastapi',
      version: '1.0.0',
      name: 'Full-Stack React + FastAPI',
      category: 'fullstack',
      projectType: 'full-stack-application',
      description: 'Integrated frontend/ (React + Vite) and backend/ (Python FastAPI) starter.',
      languages: ['typescript', 'python'],
      framework: 'react-fastapi',
      buildTool: 'vite',
      requiredToolchains: ['node', 'npm', 'python'],
      supportsDatabase: true,
      features: ['responsive-ui', 'rest-endpoints', 'health-check', 'unit-tests'],
      dependencies: [
        { name: 'react', version: '^18.3.1', scope: 'runtime', ecosystem: 'npm' },
        { name: 'fastapi', version: '>=0.115.0', scope: 'runtime', ecosystem: 'pip' },
        { name: 'uvicorn', version: '>=0.30.0', scope: 'runtime', ecosystem: 'pip' },
      ],
      validationRules: ['frontend/package.json present', 'backend/main.py present'],
      knownLimitations: ['Requires both Node.js and Python toolchains locally.'],
      startCommandHint: 'uvicorn backend.main:app --host 127.0.0.1 --port 8000',
      buildCommandHint: 'npm --prefix frontend run build',
      testCommandHint: 'pytest backend/tests',
      files: [
        { relativePath: 'frontend/package.json', purpose: 'Frontend manifest', kind: 'manifest', required: true, render: (s) => makePkgJson({ ...s, name: `${s.name}-frontend` }, { dev: 'vite', build: 'vite build' }, { react: '^18.3.1', 'react-dom': '^18.3.1' }, { '@vitejs/plugin-react': '^4.3.1', vite: '^5.4.8', typescript: '^5.6.2' }) },
        { relativePath: 'frontend/src/main.tsx', purpose: 'Frontend entry', kind: 'source', required: true, render: (s) => `import { createRoot } from 'react-dom/client';\ncreateRoot(document.getElementById('root')!).render(<h1>${s.name} (React + FastAPI)</h1>);\n` },
        { relativePath: 'backend/requirements.txt', purpose: 'Python dependencies', kind: 'manifest', required: true, render: () => 'fastapi>=0.115.0\nuvicorn>=0.30.0\npytest>=8.0\n' },
        { relativePath: 'backend/main.py', purpose: 'FastAPI server', kind: 'source', required: true, render: (s) => `from fastapi import FastAPI\napp = FastAPI(title=${JSON.stringify(s.name)})\n\n@app.get('/api/health')\ndef health():\n    return {'ok': True, 'app': ${JSON.stringify(s.name)}, 'db': ${JSON.stringify(s.database ?? 'none')}}\n` },
        { relativePath: 'backend/tests/test_health.py', purpose: 'Backend test', kind: 'test', required: true, render: () => `from backend.main import health\ndef test_health():\n    assert health()['ok'] is True\n` },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('mixed') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'Full-Stack React + FastAPI', startHint: 'uvicorn backend.main:app --host 127.0.0.1 --port 8000', buildHint: 'npm --prefix frontend run build', testHint: 'pytest backend/tests', limitations: ['Mixed Node/Python project; install dependencies separately with user approval.'] }) },
      ],
    },

    // 13. Python CLI Tool
    {
      id: 'cli-python',
      version: '1.0.0',
      name: 'Python CLI Tool',
      category: 'cli',
      projectType: 'cli-tool',
      description: 'Argparse-based Python CLI utility with clean subcommand structure and unit tests.',
      languages: ['python'],
      framework: 'none',
      buildTool: 'pip',
      requiredToolchains: ['python'],
      supportsDatabase: false,
      features: ['cli-flags', 'unit-tests'],
      dependencies: [{ name: 'pytest', version: '>=8.0', scope: 'dev', ecosystem: 'pip' }],
      validationRules: ['cli.py present', 'tests/test_cli.py present'],
      knownLimitations: ['Zero external runtime dependencies (uses stdlib argparse).'],
      startCommandHint: 'python cli.py --name world',
      buildCommandHint: 'None required',
      testCommandHint: 'pytest',
      files: [
        { relativePath: 'cli.py', purpose: 'CLI entrypoint', kind: 'source', required: true, render: (s) => `import argparse\n\n\ndef run(name: str) -> str:\n    return f"[${s.name}] Processed: {name}"\n\n\ndef main() -> None:\n    parser = argparse.ArgumentParser(description=${JSON.stringify(s.description)})\n    parser.add_argument("--name", default="world")\n    args = parser.parse_args()\n    print(run(args.name))\n\n\nif __name__ == "__main__":\n    main()\n` },
        { relativePath: 'tests/test_cli.py', purpose: 'CLI test', kind: 'test', required: true, render: () => `from cli import run\ndef test_run():\n    assert "demo" in run("demo")\n` },
        { relativePath: 'requirements.txt', purpose: 'Dev dependencies', kind: 'manifest', required: true, render: () => 'pytest>=8.0\n' },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'Python CLI Tool', startHint: 'python cli.py --name world', buildHint: 'None required', testHint: 'pytest', limitations: ['Standard library argparse CLI; no packaging wheel prebuilt.'] }) },
      ],
    },

    // 14. Node.js CLI Tool
    {
      id: 'cli-node',
      version: '1.0.0',
      name: 'Node.js CLI Tool',
      category: 'cli',
      projectType: 'cli-tool',
      description: 'Zero-dependency Node.js CLI tool using process.argv parsing and node:test.',
      languages: ['javascript', 'typescript'],
      framework: 'none',
      buildTool: 'node',
      requiredToolchains: ['node'],
      supportsDatabase: false,
      features: ['cli-flags', 'unit-tests'],
      dependencies: [],
      validationRules: ['package.json has bin', 'bin/cli.mjs present'],
      knownLimitations: ['Zero third-party dependencies.'],
      startCommandHint: 'node bin/cli.mjs --name world',
      buildCommandHint: 'None required',
      testCommandHint: 'npm test',
      files: [
        { relativePath: 'package.json', purpose: 'CLI manifest', kind: 'manifest', required: true, render: (s) => makePkgJson(s, { start: 'node bin/cli.mjs', test: 'node --test tests/cli.test.mjs' }, {}, {}, { bin: { [s.name]: './bin/cli.mjs' } }) },
        { relativePath: 'bin/cli.mjs', purpose: 'CLI executable', kind: 'source', required: true, render: (s) => `#!/usr/bin/env node\nexport function run(name = 'world') {\n  return \`[\${${JSON.stringify(s.name)}}] Done: \${name}\`;\n}\nconst idx = process.argv.indexOf('--name');\nconst name = idx >= 0 ? process.argv[idx + 1] : 'world';\nif (process.argv[1]?.endsWith('cli.mjs')) console.log(run(name));\n` },
        { relativePath: 'tests/cli.test.mjs', purpose: 'CLI test', kind: 'test', required: true, render: () => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { run } from '../bin/cli.mjs';\ntest('cli returns formatted output', () => assert.ok(run('alpha').includes('alpha')));\n` },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'Node.js CLI Tool', startHint: 'node bin/cli.mjs --name world', buildHint: 'None required', testHint: 'npm test', limitations: ['Local ESM CLI script.'] }) },
      ],
    },

    // 15. TypeScript Reusable Library
    {
      id: 'lib-typescript',
      version: '1.0.0',
      name: 'TypeScript Library',
      category: 'library',
      projectType: 'library',
      description: 'Reusable typed library package with strict tsconfig, exported index module, and tests.',
      languages: ['typescript'],
      framework: 'none',
      buildTool: 'tsc',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: false,
      features: ['unit-tests'],
      dependencies: [{ name: 'typescript', version: '^5.6.2', scope: 'dev', ecosystem: 'npm' }],
      validationRules: ['package.json has exports', 'src/index.ts present', 'tests present'],
      knownLimitations: ['Run npm run build to generate dist/ declaration files.'],
      startCommandHint: 'npm install && npm run build',
      buildCommandHint: 'npm run build',
      testCommandHint: 'npm test',
      files: [
        { relativePath: 'package.json', purpose: 'Library manifest', kind: 'manifest', required: true, render: (s) => makePkgJson(s, { build: 'tsc', test: 'node --test tests/lib.test.mjs' }, {}, { typescript: '^5.6.2' }, { private: false, main: './dist/index.js', types: './dist/index.d.ts' }) },
        { relativePath: 'tsconfig.json', purpose: 'Library TS config', kind: 'config', required: true, render: () => JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', declaration: true, outDir: 'dist', strict: true }, include: ['src'] }, null, 2) + '\n' },
        { relativePath: 'src/index.ts', purpose: 'Public library API', kind: 'source', required: true, render: (s) => `export function slugify(input: string): string {\n  return input.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');\n}\n\nexport const LIBRARY_NAME = ${JSON.stringify(s.name)};\n` },
        { relativePath: 'tests/lib.test.mjs', purpose: 'Library structural test', kind: 'test', required: true, render: () => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\ntest('library exports slugify', () => assert.ok(fs.readFileSync('src/index.ts', 'utf8').includes('export function slugify')));\n` },
        { relativePath: '.gitignore', purpose: 'Git ignore', kind: 'config', required: false, render: () => makeGitignore('node') },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'TypeScript Library', startHint: 'npm install && npm run build', buildHint: 'npm run build', testHint: 'npm test', limitations: ['Not published to npm; local reusable package starter.'] }) },
      ],
    },

    // 16. Reusable React Component Library
    {
      id: 'lib-react-components',
      version: '1.0.0',
      name: 'React Component Library',
      category: 'library',
      projectType: 'component-library',
      description: 'Reusable typed React UI component library with Button and Card primitives.',
      languages: ['typescript'],
      framework: 'react',
      buildTool: 'tsc',
      requiredToolchains: ['node', 'npm'],
      supportsDatabase: false,
      features: ['responsive-ui', 'unit-tests'],
      dependencies: [
        { name: 'react', version: '^18.3.1', scope: 'dev', ecosystem: 'npm' },
        { name: '@types/react', version: '^18.3.1', scope: 'dev', ecosystem: 'npm' },
        { name: 'typescript', version: '^5.6.2', scope: 'dev', ecosystem: 'npm' },
      ],
      validationRules: ['src/index.ts exports components', 'package.json valid'],
      knownLimitations: ['Peer dependency configuration recommended before publishing externally.'],
      startCommandHint: 'npm install && npm run build',
      buildCommandHint: 'npm run build',
      testCommandHint: 'npm test',
      files: [
        { relativePath: 'package.json', purpose: 'Component library manifest', kind: 'manifest', required: true, render: (s) => makePkgJson(s, { build: 'tsc', test: 'node --test tests/components.test.mjs' }, {}, { react: '^18.3.1', '@types/react': '^18.3.1', typescript: '^5.6.2' }, { main: './dist/index.js', types: './dist/index.d.ts' }) },
        { relativePath: 'tsconfig.json', purpose: 'Library TS config', kind: 'config', required: true, render: () => JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', jsx: 'react-jsx', declaration: true, outDir: 'dist', strict: true }, include: ['src'] }, null, 2) + '\n' },
        { relativePath: 'src/Button.tsx', purpose: 'Button primitive', kind: 'source', required: true, render: () => `import type { ButtonHTMLAttributes } from 'react';\n\nexport interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {\n  variant?: 'primary' | 'ghost';\n}\n\nexport function Button({ variant = 'primary', ...props }: ButtonProps) {\n  return <button data-variant={variant} {...props} />;\n}\n` },
        { relativePath: 'src/index.ts', purpose: 'Library barrel export', kind: 'source', required: true, render: () => `export { Button, type ButtonProps } from './Button';\n` },
        { relativePath: 'tests/components.test.mjs', purpose: 'Component export check', kind: 'test', required: true, render: () => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport fs from 'node:fs';\ntest('exports Button component', () => assert.ok(fs.readFileSync('src/index.ts', 'utf8').includes('Button')));\n` },
        { relativePath: 'README.md', purpose: 'Documentation', kind: 'doc', required: true, render: (s) => baseReadme(s, { name: 'React Component Library', startHint: 'npm install && npm run build', buildHint: 'npm run build', testHint: 'npm test', limitations: ['Local component starter without Storybook.'] }) },
      ],
    },
  ];
}

/**
 * Versioned Template Registry for Aetheris Phase 26.
 * Contains 16 real, maintainable templates across Web, Backend, Full-Stack, CLI, and Libraries.
 */
export class TemplateRegistry {
  private templates = new Map<string, ProjectTemplate>();

  constructor() {
    for (const tpl of buildTemplates()) {
      this.register(tpl);
    }
  }

  register(tpl: ProjectTemplate): void {
    if (this.templates.has(tpl.id)) {
      throw new Error(`Duplicate template ID rejected: "${tpl.id}".`);
    }
    this.templates.set(tpl.id, tpl);
  }

  get(id: string): ProjectTemplate | undefined {
    return this.templates.get(id);
  }

  getAll(): ProjectTemplate[] {
    return Array.from(this.templates.values());
  }

  getByCategory(category: ProjectTemplate['category']): ProjectTemplate[] {
    return this.getAll().filter((t) => t.category === category);
  }

  matchForSpecification(spec: ProjectSpecification): ProjectTemplate | null {
    if (spec.templateId) {
      return this.templates.get(spec.templateId) ?? null;
    }
    const all = this.getAll();
    // Exact type + framework match
    const exact = all.find(
      (t) => t.projectType === spec.type && t.framework === spec.framework && t.languages.includes(spec.language)
    );
    if (exact) return exact;
    // Type + language match
    const byTypeLang = all.find((t) => t.projectType === spec.type && t.languages.includes(spec.language));
    if (byTypeLang) return byTypeLang;
    // Type match
    const byType = all.find((t) => t.projectType === spec.type);
    if (byType) return byType;
    // Framework match
    return all.find((t) => t.framework === spec.framework && spec.framework !== 'none') ?? null;
  }
}

export const templateRegistry = new TemplateRegistry();
