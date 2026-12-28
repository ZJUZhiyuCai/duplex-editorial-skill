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
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadBrief } from '../../scripts/brief_parser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../public');
const RENDER_SCRIPT = path.resolve(__dirname, './render_png.py');

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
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
const PYTHON_CMD = process.platform === 'win32' ? 'python' : 'python3';

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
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
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function renderPngViaPython(payload) {
  return new Promise((resolve, reject) => {
    const tmpFile = path.join(
      os.tmpdir(),
      `duplex-press-${Date.now()}-${Math.random().toString(36).slice(2)}.png`,
    );
    const proc = spawn(PYTHON_CMD, [RENDER_SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('close', (code) => {
      if (code !== 0 || !fs.existsSync(tmpFile)) {
        reject(new Error(stderr.trim() || `Renderer exited with code ${code}`));
        return;
      }
      const buf = fs.readFileSync(tmpFile);
      fs.unlink(tmpFile, () => {});
      resolve(buf);
    });
    proc.stdin.write(JSON.stringify({ ...payload, outPath: tmpFile }));
    proc.stdin.end();
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, chromeReady: CHROME_READY, port: PORT, hasPreload: Boolean(preloadedScene) });
  }

  if (req.method === 'GET' && url.pathname === '/api/preload') {
    return sendJson(res, 200, { scene: preloadedScene });
  }

  if (req.method === 'POST' && url.pathname === '/api/export-png') {
    try {
      const raw = await readRequestBody(req);
      const data = JSON.parse(raw);
      if (typeof data.html !== 'string' || !data.html.includes('<html')) {
        return sendJson(res, 400, { error: 'Invalid HTML document payload' });
      }
      const pngBuffer = await renderPngViaPython({
        html: data.html,
        width: data.width || 420,
        scale: data.scale || 2,
        fixedHeight: data.fixedHeight || null,
        clip: data.clip || null,
        baseUrl: `http://${HOST}:${PORT}`,
      });
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': pngBuffer.length,
        'Cache-Control': 'no-store',
      });
      res.end(pngBuffer);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`PNG render failed: ${err.message}`);
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    res.end('Method Not Allowed');
    return;
  }

  const reqPath = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`Duplex Editorial Studio running at http://${HOST}:${PORT} (chromeReady=${CHROME_READY}${preloadedScene ? `, preload=${preloadedScene.id}` : ''})`);
});
