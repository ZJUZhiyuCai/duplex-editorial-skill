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
import { parseBriefText } from '../studio/public/src/system/brief.js';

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

/**
 * Loads a `.json` or `.md` brief file and normalizes it into a complete Duplex scene object.
 */
export function loadBrief(briefPath, overrides = {}) {
  const absBrief = path.resolve(briefPath);
  if (!fs.existsSync(absBrief)) throw new Error(`找不到活动稿文件：${absBrief}`);
  const baseDir = path.dirname(absBrief);
  const ext = path.extname(absBrief).toLowerCase();
  const rawText = fs.readFileSync(absBrief, 'utf8');

  const data = parseBriefText(rawText, ext);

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
    kicker: String(data.kicker ?? '专题活动'),
    series: String(data.series ?? 'SPECIAL EDITION'),
    headline,
    keyword: String(data.keyword || ''),
    title: String(data.title || headline.replace(/\n+/g, ' ')),
    hook: String(data.hook || ''),
    digest: String(data.digest || data.hook || ''),
    articleStyle: String(data.articleStyle || 'feature'),
    ctaType: String(data.ctaType || 'signup'),
    date: data.date,
    place: String(data.place || ''),
    people: data.people,
    cta: String(data.cta ?? '扫码报名参与'),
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
