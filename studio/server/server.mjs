#!/usr/bin/env node
/**
 * Duplex Editorial Studio — Localhost Server
 * Zero external npm dependencies; serves static ES modules + isolated Chrome PNG export
 * + optional `--brief <path>` preloading so an Agent can hand off a draft to the Two-Room Studio.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { DuplexStore } from '../../mcp-app/src/store.mjs';
import { projectRequest } from './projects.mjs';
import { renderPng } from './render.mjs';
import { fileURLToPath } from 'node:url';
import { loadBrief } from '../../scripts/brief_parser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const RENDER_SCRIPT = path.resolve(__dirname, './render_png.py');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && a.includes('=')) {
      out[a.slice(2, a.indexOf('='))] = a.slice(a.indexOf('=') + 1);
    } else if (a.startsWith('--') && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      out[a.slice(2)] = argv[++i];
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const PORT = Number(args.port || process.env.PORT || 4173);
const HOST = '127.0.0.1';

let preloadedScene = null;
if (args.brief) {
  try {
    preloadedScene = loadBrief(args.brief, { logo: args.logo, qr: args.qr });
    // Fill sensible kit defaults if brief left colours/grammar blank for auto mode
    preloadedScene.kit = {
      c60: preloadedScene.kit?.c60 || '#DCEAF8',
      c30: preloadedScene.kit?.c30 || '#0B2A5B',
      c10: preloadedScene.kit?.c10 || '#FF7489',
      grammar: preloadedScene.kit?.grammar || 'arc',
      voice: preloadedScene.kit?.voice || 'swiss',
      seed: preloadedScene.kit?.seed ?? 11,
    };
  } catch (err) {
    console.error(`[Duplex] 无法预载活动稿 (${args.brief}): ${err.message}`);
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

const CHROME_CANDIDATES = [
  process.env.CHROME_BIN || '',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
];
const CHROME_READY = CHROME_CANDIDATES.some((p) => p && fs.existsSync(p));


function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readRequestBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function exportPoster(store, data, baseUrl, res) {
  if (typeof data.html !== 'string' || !data.html.includes('<html')) {
    return sendJson(res, 400, { error: 'Invalid HTML document payload' });
  }
  const outPath = path.join(store.exportsDir, `studio-${randomUUID()}.png`);
  try {
    await renderPng(RENDER_SCRIPT, {
      html: data.html, width: data.width || 420, scale: data.scale || 2, outPath, baseUrl,
      fixedHeight: data.fixedHeight ? Math.min(4000, Math.max(1, Number(data.fixedHeight))) : null,
      clip: data.clip || null,
    });
    const png = fs.readFileSync(outPath);
    res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'Cache-Control': 'no-store' });
    res.end(png);
  } catch (err) {
    sendJson(res, 500, { error: 'PNG render failed: ' + err.message });
  } finally {
    fs.rmSync(outPath, { force: true });
  }
}

export function createStudioServer(dataDir, preload = null) {
  const store = new DuplexStore(dataDir, path.join(PUBLIC_DIR, 'brand'));
  let preloadId = null;
  if (preload) {
    const key = 'brief-' + preload.id.slice(0, 34);
    const existing = store.listProjects().find(p => p.id === key);
    preloadId = existing?.id || store.createProject({ ...preload, id: key, room: 'write', author: 'user' }).id;
  }
  return http.createServer(async (req, res) => {
    try {
      const port = req.socket.localPort;
      const origin = `http://${HOST}:${port}`;
      const { pathname } = new URL(req.url || '/', origin);
      const isStaticFont = req.method === 'GET' && /^\/brand\/.*\.(?:woff2|ttf)$/i.test(pathname);
      if (![`${HOST}:${port}`, `localhost:${port}`].includes(req.headers.host) ||
          (!isStaticFont && req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
        return sendJson(res, 403, { error: '仅允许本机同源访问' });
      }
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { ok: true, chromeReady: CHROME_READY, port, hasPreload: Boolean(preloadId) });
      }
      if (req.method === 'GET' && pathname === '/api/preload') {
        return sendJson(res, 200, { scene: preload, projectId: preloadId });
      }
      if (pathname.startsWith('/api/')) {
        const raw = ['POST', 'PATCH', 'DELETE'].includes(req.method) ? await readRequestBody(req) : '';
        const data = raw ? JSON.parse(raw) : {};
        if (pathname === '/api/export-png' && req.method === 'POST') return await exportPoster(store, data, origin, res);
        const { status, body, type } = projectRequest(store, req.method, pathname, data);
        if (type) {
          res.writeHead(status, { 'Content-Type': type, 'Content-Length': body.length,
            'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'private, immutable, max-age=31536000' });
          return res.end(body);
        }
        return sendJson(res, status, body);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end('Method Not Allowed');
      const file = path.resolve(PUBLIC_DIR, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
      if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        return res.writeHead(404).end('Not Found');
      }
      const ext = path.extname(file).toLowerCase();
      const staticHeaders = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
      if (ext === '.woff2' || ext === '.ttf') staticHeaders['Access-Control-Allow-Origin'] = '*';
      res.writeHead(200, staticHeaders);
      if (file === path.join(PUBLIC_DIR, 'index.html')) {
        // Static hosts and the batch renderer never attempt a REST fetch.
        return res.end(fs.readFileSync(file, 'utf8').replace('<head>', '<head><meta name="duplex-api" content="v2">'));
      }
      fs.createReadStream(file).pipe(res);
    } catch (err) {
      const status = err.status || (err.message.startsWith('找不到项目') ? 404 : err.code === 'EEXIST' ? 409 : 400);
      sendJson(res, status, { error: err.message });
    }
  });
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const server = createStudioServer(args.data_dir || process.env.DUPLEX_DATA_DIR || path.join(os.homedir(), '.duplex-editorial-data'), preloadedScene);
  server.listen(PORT, HOST, () => {
    console.log(`Duplex Editorial Studio running at http://${HOST}:${server.address().port} (chromeReady=${CHROME_READY})`);
  });
}
