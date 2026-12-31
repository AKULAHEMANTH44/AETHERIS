import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { BRIDGE_LIMITS } from '../src/core/desktop/desktopProtocol.js';
import type { PreviewSessionInfo } from '../src/core/build/buildTypes.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const LIVE_RELOAD_SNIPPET = `
<script>
(function(){
  try {
    var es = new EventSource('/___aetheris_reload');
    es.onmessage = function(ev) { if (ev.data === 'reload') location.reload(); };
  } catch (e) {}
})();
</script>
`;

interface InternalPreviewEntry {
  info: PreviewSessionInfo;
  server: http.Server;
  watcher: fs.FSWatcher | null;
  clients: Set<http.ServerResponse>;
}

/**
 * Escapes HTML text for safe error screen rendering.
 */
function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderErrorHtml(title: string, detail: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>${escapeHtml(title)}</title>
<style>
  body { background:#06090f; color:#e2e8f0; font-family:ui-monospace,monospace; padding:32px; }
  .card { max-width:640px; margin:0 auto; border:1px solid #ef4444; background:#14090c; padding:20px; }
  h1 { color:#fca5a5; font-size:16px; margin:0 0 8px; }
  p { color:#cbd5e1; font-size:13px; line-height:1.5; white-space:pre-wrap; }
</style>
</head>
<body><div class="card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p></div></body>
</html>`;
}

/**
 * Manages isolated local HTTP preview servers bound strictly to 127.0.0.1.
 * Enforces path traversal protection, symlink escape blocking, loopback CSP,
 * port-conflict detection, and clean live-reload SSE shutdown.
 */
export class LocalPreviewManager {
  private sessions = new Map<string, InternalPreviewEntry>();

  list(): PreviewSessionInfo[] {
    return Array.from(this.sessions.values()).map((e) => ({ ...e.info }));
  }

  get(previewId: string): PreviewSessionInfo | undefined {
    const found = this.sessions.get(previewId);
    return found ? { ...found.info } : undefined;
  }

  async start(params: {
    projectRoot: string;
    projectName: string;
    serveDir: string;
    preferredPort?: number;
    autoSelectPort?: boolean;
    liveReload?: boolean;
  }): Promise<{ ok: true; session: PreviewSessionInfo } | { ok: false; code: 'PORT_CONFLICT' | 'OUTPUT_LIMIT' | 'BAD_REQUEST'; message: string }> {
    if (this.sessions.size >= BRIDGE_LIMITS.MAX_PREVIEW_SESSIONS) {
      return {
        ok: false,
        code: 'OUTPUT_LIMIT',
        message: `Maximum concurrent preview sessions reached (${BRIDGE_LIMITS.MAX_PREVIEW_SESSIONS}). Stop an existing preview first.`,
      };
    }

    const realServeDir = await fsp.realpath(params.serveDir).catch(() => null);
    if (!realServeDir) {
      return { ok: false, code: 'BAD_REQUEST', message: 'Preview directory does not exist.' };
    }
    const st = await fsp.stat(realServeDir).catch(() => null);
    if (!st || !st.isDirectory()) {
      return { ok: false, code: 'BAD_REQUEST', message: 'Preview target is not a directory.' };
    }

    const requestedPort =
      typeof params.preferredPort === 'number' && Number.isFinite(params.preferredPort) && params.preferredPort >= 0
        ? Math.floor(params.preferredPort)
        : 0;
    const autoSelectPort = params.autoSelectPort ?? true;
    const liveReload = params.liveReload ?? true;

    const clients = new Set<http.ServerResponse>();
    const previewId = `prv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    const server = http.createServer((req, res) => {
      void (async () => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self';"
        );

        const reqPathRaw = (req.url || '/').split('?')[0];
        if (liveReload && reqPathRaw === '/___aetheris_reload') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          res.write(': connected\n\n');
          clients.add(res);
          req.on('close', () => clients.delete(res));
          return;
        }

        let decoded: string;
        try {
          decoded = decodeURIComponent(reqPathRaw);
        } catch {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderErrorHtml('400 Bad Request', 'Malformed preview URL encoding.'));
          return;
        }

        if (decoded.includes('\0') || decoded.includes('..')) {
          res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderErrorHtml('403 Forbidden', 'Path traversal inside preview server is blocked.'));
          return;
        }

        const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
        let target = path.resolve(realServeDir, rel);
        if (target !== realServeDir && !target.startsWith(realServeDir + path.sep)) {
          res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderErrorHtml('403 Forbidden', 'Requested asset is outside the preview directory.'));
          return;
        }

        // SPA fallback if missing extensionless route
        let fileStat = await fsp.lstat(target).catch(() => null);
        if (!fileStat || fileStat.isDirectory()) {
          if (fileStat?.isDirectory()) {
            const idx = path.join(target, 'index.html');
            if (await fsp.access(idx).then(() => true).catch(() => false)) {
              target = idx;
              fileStat = await fsp.lstat(target).catch(() => null);
            }
          } else if (!path.extname(rel)) {
            const fallback = path.join(realServeDir, 'index.html');
            if (await fsp.access(fallback).then(() => true).catch(() => false)) {
              target = fallback;
              fileStat = await fsp.lstat(target).catch(() => null);
            }
          }
        }

        if (!fileStat || !fileStat.isFile() || fileStat.isSymbolicLink()) {
          res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderErrorHtml('404 Not Found', `Asset "${rel}" was not found in the preview build output.`));
          return;
        }

        const realTarget = await fsp.realpath(target).catch(() => null);
        if (!realTarget || (realTarget !== realServeDir && !realTarget.startsWith(realServeDir + path.sep))) {
          res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderErrorHtml('403 Forbidden', 'Symbolic link escaped preview boundary.'));
          return;
        }

        const ext = path.extname(realTarget).toLowerCase();
        const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
        const data = await fsp.readFile(realTarget);
        if (liveReload && ext === '.html') {
          const text = data.toString('utf8');
          const injected = /<\/body>/i.test(text)
            ? text.replace(/<\/body>/i, `${LIVE_RELOAD_SNIPPET}</body>`)
            : text + LIVE_RELOAD_SNIPPET;
          res.writeHead(200, { 'Content-Type': mime });
          res.end(injected);
          return;
        }
        res.writeHead(200, { 'Content-Type': mime });
        res.end(data);
      })();
    });

    const tryListen = (port: number) =>
      new Promise<{ ok: true; actualPort: number } | { ok: false; code: string }>((resolve) => {
        const onError = (err: NodeJS.ErrnoException) => {
          server.removeListener('listening', onListening);
          resolve({ ok: false, code: err.code ?? 'UNKNOWN' });
        };
        const onListening = () => {
          server.removeListener('error', onError);
          const addr = server.address();
          resolve({ ok: true, actualPort: typeof addr === 'object' && addr ? addr.port : port });
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, '127.0.0.1');
      });

    let boundPort: number | null = null;
    if (requestedPort === 0) {
      const res = await tryListen(0);
      if (res.ok) boundPort = res.actualPort;
    } else {
      const attempt = await tryListen(requestedPort);
      if (attempt.ok) {
        boundPort = attempt.actualPort;
      } else if (attempt.code === 'EADDRINUSE' && !autoSelectPort) {
        return {
          ok: false,
          code: 'PORT_CONFLICT',
          message: `Port ${requestedPort} is already in use on 127.0.0.1.`,
        };
      } else if (attempt.code === 'EADDRINUSE' && autoSelectPort) {
        for (let p = requestedPort + 1; p <= requestedPort + 20; p++) {
          const next = await tryListen(p);
          if (next.ok) {
            boundPort = next.actualPort;
            break;
          }
        }
        if (boundPort === null) {
          const fallback = await tryListen(0);
          if (fallback.ok) boundPort = fallback.actualPort;
        }
      }
    }

    if (boundPort === null) {
      return {
        ok: false,
        code: 'PORT_CONFLICT',
        message: 'Unable to bind an isolated local preview port on 127.0.0.1.',
      };
    }

    const info: PreviewSessionInfo = {
      previewId,
      projectRoot: params.projectRoot,
      projectName: params.projectName,
      serveDir: realServeDir,
      host: '127.0.0.1',
      port: boundPort,
      url: `http://127.0.0.1:${boundPort}`,
      status: 'running',
      liveReload,
      reloadCount: 0,
      startedAt: Date.now(),
      lastError: null,
      originRestriction: '127.0.0.1 loopback only; strict local CSP',
      notes:
        requestedPort > 0 && boundPort !== requestedPort
          ? [`Requested port ${requestedPort} was busy; automatically selected ${boundPort}.`]
          : [],
    };

    let watcher: fs.FSWatcher | null = null;
    if (liveReload) {
      let debounce: NodeJS.Timeout | null = null;
      try {
        watcher = fs.watch(realServeDir, { recursive: false }, () => {
          if (debounce) clearTimeout(debounce);
          debounce = setTimeout(() => {
            info.reloadCount += 1;
            for (const c of clients) {
              try {
                c.write('data: reload\n\n');
              } catch {
                clients.delete(c);
              }
            }
          }, 250);
        });
      } catch {
        // Live reload file watcher is best-effort on filesystems without watch support
      }
    }

    this.sessions.set(previewId, { info, server, watcher, clients });
    return { ok: true, session: { ...info } };
  }

  async stop(previewId: string): Promise<boolean> {
    const entry = this.sessions.get(previewId);
    if (!entry) return false;
    this.sessions.delete(previewId);
    try {
      entry.watcher?.close();
    } catch {
      // ignore
    }
    for (const c of entry.clients) {
      try {
        c.end();
      } catch {
        // ignore
      }
    }
    entry.clients.clear();
    entry.info.status = 'stopped';
    await new Promise<void>((resolve) => entry.server.close(() => resolve()));
    return true;
  }

  async restart(previewId: string): Promise<{ ok: true; session: PreviewSessionInfo } | { ok: false; code: 'PORT_CONFLICT' | 'OUTPUT_LIMIT' | 'BAD_REQUEST'; message: string }> {
    const entry = this.sessions.get(previewId);
    if (!entry) return { ok: false, code: 'BAD_REQUEST', message: 'Preview session not found.' };
    const snap = { ...entry.info };
    await this.stop(previewId);
    return this.start({
      projectRoot: snap.projectRoot,
      projectName: snap.projectName,
      serveDir: snap.serveDir,
      preferredPort: snap.port,
      autoSelectPort: true,
      liveReload: snap.liveReload,
    });
  }

  async stopAll(): Promise<number> {
    const ids = Array.from(this.sessions.keys());
    for (const id of ids) {
      await this.stop(id);
    }
    return ids.length;
  }
}
