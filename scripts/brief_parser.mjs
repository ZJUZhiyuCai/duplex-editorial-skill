/**
 * Duplex Editorial Skill · Brief Loader (JSON & Markdown-with-Frontmatter)
 *
 * Parses either:
 *   1. A `.json` event brief matching the Duplex scene schema, OR
 *   2. A `.md` file with simple YAML frontmatter (`--- ... ---`) + Markdown body.
 *
 * Resolves local file paths for `logo`, `qr`, and body `image`/`gallery` assets into base64 data URIs
 * so both headless batch export and browser Studio work with arbitrary user files.
 */

import fs from 'node:fs';
import path from 'node:path';
import { markdownToBlocks } from '../studio/public/src/system/blocks.js';

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export function fileToDataUri(filePath, baseDir = process.cwd()) {
  if (!filePath) return '';
  const raw = String(filePath).trim();
  if (!raw || /^data:/i.test(raw) || /^https?:\/\//i.test(raw) || raw.startsWith('/brand/')) {
    return raw;
  }
  const resolved = path.isAbsolute(raw) ? raw : path.resolve(baseDir, raw);
  if (!fs.existsSync(resolved)) {
    throw new Error(`找不到图片文件：${resolved}`);
  }
  const stat = fs.statSync(resolved);
  if (stat.size > 10 * 1024 * 1024) throw new Error(`图片文件超过 10 MB 上限：${resolved}`);
  const ext = path.extname(resolved).toLowerCase();
  const mime = MIME_MAP[ext];
  if (!mime) throw new Error(`不支持的图片格式：${ext || '(无扩展名)'}`);
  const buf = fs.readFileSync(resolved);
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function parseScalar(val) {
  const s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\n/g, '\n');
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  return s.replace(/\\n/g, '\n');
}

function parseFrontmatter(raw) {
  const normalized = String(raw).replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!m) return { meta: {}, body: normalized };
  const lines = m[1].split('\n');
  const meta = {};
  let currentListKey = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    // List item under current key (e.g. `people:` -> `- 姓名 | 身份`)
    const li = /^\s*-\s+(.*)$/.exec(line);
    if (li && currentListKey) {
      meta[currentListKey].push(parseScalar(li[1]));
      continue;
    }
    const kv = /^([a-zA-Z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1].trim();
    const rest = kv[2].trim();
    if (!rest) {
      meta[key] = [];
      currentListKey = key;
    } else {
      currentListKey = null;
      meta[key] = parseScalar(rest);
    }
  }
  return { meta, body: m[2] };
}

function normalizePeople(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    if (typeof item === 'string') {
      const [name, ...rest] = item.split('|').map((s) => s.trim());
      return { name: name || '主讲人', role: rest.join(' · ') };
    }
    return { name: String(item?.name || ''), role: String(item?.role || '') };
  }).filter((p) => p.name);
}

function normalizeDate(meta) {
  if (meta.date && typeof meta.date === 'object') {
    return {
      y: String(meta.date.y || '2027'),
      md: String(meta.date.md || '01.01'),
      weekday: String(meta.date.weekday || ''),
      time: String(meta.date.time || ''),
    };
  }
  return {
    y: String(meta.year || meta['date.y'] || '2027'),
    md: String(meta.date || meta['date.md'] || '01.01'),
    weekday: String(meta.weekday || meta['date.weekday'] || ''),
    time: String(meta.time || meta['date.time'] || ''),
  };
}

/**
 * Loads a `.json` or `.md` brief file and normalizes it into a complete Duplex scene object.
 */
export function loadBrief(briefPath, overrides = {}) {
  const absBrief = path.resolve(briefPath);
  if (!fs.existsSync(absBrief)) throw new Error(`找不到活动稿文件：${absBrief}`);
  const baseDir = path.dirname(absBrief);
  const ext = path.extname(absBrief).toLowerCase();
  const rawText = fs.readFileSync(absBrief, 'utf8');

  let data;
  if (ext === '.json') {
    data = JSON.parse(rawText);
    if (typeof data.markdown === 'string' && !Array.isArray(data.article)) {
      data.article = markdownToBlocks(data.markdown);
    }
  } else {
    const { meta, body } = parseFrontmatter(rawText);
    data = {
      id: meta.id,
      label: meta.label,
      org: meta.org,
      orgEn: meta.orgEn,
      logo: meta.logo,
      qr: meta.qr,
      kicker: meta.kicker,
      series: meta.series,
      headline: meta.headline,
      keyword: meta.keyword,
      title: meta.title,
      hook: meta.hook,
      digest: meta.digest,
      articleStyle: meta.articleStyle || meta.article_style,
      ctaType: meta.ctaType || meta.cta_type,
      date: normalizeDate(meta),
      place: meta.place,
      people: normalizePeople(meta.people),
      cta: meta.cta,
      kit: {
        ...(meta.c60 ? { c60: String(meta.c60).toUpperCase() } : {}),
        ...(meta.c30 ? { c30: String(meta.c30).toUpperCase() } : {}),
        ...(meta.c10 ? { c10: String(meta.c10).toUpperCase() } : {}),
        ...(meta.grammar ? { grammar: String(meta.grammar) } : {}),
        ...(meta.voice ? { voice: String(meta.voice) } : {}),
        ...(meta.seed !== undefined ? { seed: Number(meta.seed) } : {}),
      },
      article: markdownToBlocks(body),
    };
  }

  const slug = String(data.id || path.basename(absBrief, ext))
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'custom-event';

  const article = Array.isArray(data.article)
    ? data.article.map((b) => structuredClone(b))
    : [{ t: 'p', x: data.hook || '' }, { t: 'facts' }, { t: 'cta' }];

  // Resolve local images inside article blocks
  for (const b of article) {
    if (b.t === 'image' && b.src) {
      b.src = fileToDataUri(b.src, baseDir);
    } else if (b.t === 'gallery' && Array.isArray(b.items)) {
      for (const it of b.items) {
        if (it.src) it.src = fileToDataUri(it.src, baseDir);
      }
    }
  }

  const logoInput = overrides.logo !== undefined ? overrides.logo : (data.logo ?? '');
  const qrInput = overrides.qr !== undefined ? overrides.qr : (data.qr ?? '');
  const logoBase = overrides.logo ? process.cwd() : baseDir;
  const qrBase = overrides.qr ? process.cwd() : baseDir;

  const headline = String(data.headline || data.title || '活动预告').replace(/\\n/g, '\n');

  const scene = {
    id: slug,
    label: String(data.label || data.kicker || '活动预览').slice(0, 12),
    org: data.org !== undefined ? String(data.org) : '',
    orgEn: data.orgEn !== undefined ? String(data.orgEn) : '',
    logo: logoInput ? fileToDataUri(logoInput, logoBase) : '',
    qr: qrInput ? fileToDataUri(qrInput, qrBase) : '',
    kicker: String(data.kicker || '专题活动'),
    series: String(data.series || 'SPECIAL EDITION'),
    headline,
    keyword: String(data.keyword || ''),
    title: String(data.title || headline.replace(/\n+/g, ' ')),
    hook: String(data.hook || ''),
    digest: String(data.digest || data.hook || ''),
    articleStyle: String(data.articleStyle || 'feature'),
    ctaType: String(data.ctaType || 'signup'),
    date: normalizeDate(data),
    place: String(data.place || ''),
    people: normalizePeople(data.people),
    cta: String(data.cta || '扫码报名参与'),
    kit: {
      c60: data.kit?.c60 || null,
      c30: data.kit?.c30 || null,
      c10: data.kit?.c10 || null,
      grammar: data.kit?.grammar || null,
      voice: data.kit?.voice || 'swiss',
      seed: Number.isFinite(Number(data.kit?.seed)) ? Number(data.kit.seed) : 11,
    },
    article,
  };

  return scene;
}
