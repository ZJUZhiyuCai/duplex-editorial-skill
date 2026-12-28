/**
 * Duplex MCP App · Transactional Project, Asset & Revision Store (v2)
 *
 * Engineered for reliable 10+ round iterative editing & Agent <-> Human co-editing:
 * - Strict project lookup (explicit missing projectId throws; never silently mutates another project)
 * - Safe 40-char base ID + collision suffixing (eliminates 48-char truncation loop)
 * - Single-transaction atomic commits (no half-advanced revisions if asset import fails)
 * - Non-destructive rollback preserving dirty drafts with `restoredFrom` & `parentRev` lineage
 * - Optimistic concurrency (`expectedHeadRev` / `expectedDraftSeq` / `mutationId`) + disjoint field merge
 * - Full-field & block-level diffing + selective historical field adoption (`applyRevisionFields`)
 * - Immutable per-job export directories (`exports/<id>/<rev>-d<seq>-<jobId>/`) + typography fidelity
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { lift, tokens } from '../../studio/public/src/system/color.js';
import { SCENES, createBlankScene, createProjectFromTemplate, getScene } from '../../studio/public/src/system/scenes.js';
import { ensureBlockIds, markdownToBlocks } from '../../studio/public/src/system/blocks.js';
import { normalizeArticleStyle } from '../../studio/public/src/system/article.js';

const MAX_ASSET_BYTES = 8 * 1024 * 1024;
const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};
const EXT_BY_MIME = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

export function sanitizeId(raw, fallback = 'project', maxLen = 40) {
  const s = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLen);
  return s || fallback;
}

function nowIso() {
  return new Date().toISOString();
}

function clone(obj) {
  return structuredClone(obj);
}

function sanitizeSvgBuffer(buf) {
  let svg = buf.toString('utf8');
  svg = svg
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
  return Buffer.from(svg, 'utf8');
}

function extractSnapshot(scene, variants, typography) {
  const ty = typography || scene.typography || {};
  return {
    label: String(scene.label || '未命名活动').slice(0, 32),
    org: String(scene.org || ''),
    orgEn: String(scene.orgEn || ''),
    logo: String(scene.logo || ''),
    qr: String(scene.qr || ''),
    kicker: String(scene.kicker || ''),
    series: String(scene.series || ''),
    headline: String(scene.headline || ''),
    keyword: String(scene.keyword || ''),
    title: String(scene.title || ''),
    hook: String(scene.hook || ''),
    digest: String(scene.digest !== undefined ? scene.digest : (scene.hook || '')),
    articleStyle: normalizeArticleStyle(scene.articleStyle || 'feature'),
    ctaType: ['signup', 'group', 'replay', 'archive', 'none'].includes(scene.ctaType) ? scene.ctaType : 'signup',
    date: {
      y: String(scene.date?.y ?? '2027'),
      md: String(scene.date?.md ?? '01.01'),
      weekday: String(scene.date?.weekday || ''),
      time: String(scene.date?.time || ''),
    },
    place: String(scene.place || ''),
    people: Array.isArray(scene.people)
      ? scene.people.map((p) => ({ name: String(p.name || ''), role: String(p.role || '') }))
      : [],
    cta: String(scene.cta || ''),
    kit: {
      c60: String(scene.kit?.c60 || '#DCEAF8').toUpperCase(),
      c30: String(scene.kit?.c30 || '#0B2A5B').toUpperCase(),
      c10: String(scene.kit?.c10 || '#FF7489').toUpperCase(),
      grammar: scene.kit?.grammar || 'arc',
      voice: scene.kit?.voice || 'swiss',
      seed: Number.isFinite(Number(scene.kit?.seed)) ? Number(scene.kit.seed) : 11,
    },
    variants: {
      story: Number(variants?.story ?? scene.variants?.story ?? 0),
      xhs: Number(variants?.xhs ?? scene.variants?.xhs ?? 0),
      square: Number(variants?.square ?? scene.variants?.square ?? 0),
      banner: Number(variants?.banner ?? scene.variants?.banner ?? 0),
    },
    typography: {
      size: [15, 16, 17].includes(Number(ty.size)) ? Number(ty.size) : 16,
      lh: [1.75, 1.85, 2].includes(Number(ty.lh)) ? Number(ty.lh) : 1.85,
    },
    article: Array.isArray(scene.article) ? ensureBlockIds(clone(scene.article)) : [],
  };
}

function blockDigest(b) {
  if (!b) return '';
  if (b.t === 'p' || b.t === 'h2' || b.t === 'h3' || b.t === 'code') return `${b.t}:${String(b.x || '').slice(0, 26)}`;
  if (b.t === 'quote') return `quote:${String(b.x || '').slice(0, 22)}`;
  if (b.t === 'list') return `list(${(b.items || []).length}项)`;
  if (b.t === 'metrics') return `metrics(${(b.items || []).map((x) => x.v).join('/')})`;
  if (b.t === 'callout') return `callout:${String(b.title || b.x || '').slice(0, 18)}`;
  if (b.t === 'gallery') return `gallery(${(b.items || []).length}图)`;
  if (b.t === 'table') return `table(${(b.rows || []).length}行)`;
  return b.t;
}

export function diffSnapshots(a, b) {
  const changes = [];
  if (!a || !b) return { changes, liftA: 0, liftB: 0, liftDelta: 0, changedKeys: [] };
  const liftA = lift(a.kit).score;
  const liftB = lift(b.kit).score;
  const changedKeys = new Set();

  const push = (key, field, from, to) => {
    changedKeys.add(key);
    changes.push({ key, field, from: String(from || '（空）'), to: String(to || '（空）') });
  };

  if (a.kit.c60 !== b.kit.c60 || a.kit.c30 !== b.kit.c30 || a.kit.c10 !== b.kit.c10) {
    push('kit.colors', '配色 60/30/10', `${a.kit.c60} / ${a.kit.c30} / ${a.kit.c10}`, `${b.kit.c60} / ${b.kit.c30} / ${b.kit.c10}`);
  }
  if (a.kit.grammar !== b.kit.grammar) push('kit.grammar', '几何母题', a.kit.grammar, b.kit.grammar);
  if (a.kit.voice !== b.kit.voice) push('kit.voice', '字声', a.kit.voice, b.kit.voice);
  if (a.kit.seed !== b.kit.seed) push('kit.seed', '母题随机种子', `#${a.kit.seed}`, `#${b.kit.seed}`);
  if (a.headline !== b.headline) push('headline', '海报大字', a.headline.replace(/\n/g, ' / '), b.headline.replace(/\n/g, ' / '));
  if (a.keyword !== b.keyword) push('keyword', '点睛词', a.keyword, b.keyword);
  if (a.kicker !== b.kicker) push('kicker', '开篇小标', a.kicker, b.kicker);
  if (a.series !== b.series) push('series', '系列编号', a.series, b.series);
  if (a.title !== b.title) push('title', '推文标题', a.title, b.title);
  if (a.hook !== b.hook) push('hook', '开篇导语', a.hook.slice(0, 32), b.hook.slice(0, 32));
  if ((a.digest || '') !== (b.digest || '')) push('digest', '分享摘要', (a.digest || '').slice(0, 28), (b.digest || '').slice(0, 28));
  if ((a.articleStyle || 'feature') !== (b.articleStyle || 'feature')) push('articleStyle', '推文版式流派', a.articleStyle || 'feature', b.articleStyle || 'feature');
  if ((a.ctaType || 'signup') !== (b.ctaType || 'signup')) push('ctaType', '行动块类型', a.ctaType || 'signup', b.ctaType || 'signup');
  if (a.label !== b.label) push('label', '项目名称', a.label, b.label);
  if (a.orgEn !== b.orgEn) push('orgEn', '机构英文名', a.orgEn, b.orgEn);
  if (a.org !== b.org) push('org', '主办机构', a.org, b.org);

  const dateA = `${a.date?.y}.${a.date?.md} ${a.date?.weekday} ${a.date?.time}`.trim();
  const dateB = `${b.date?.y}.${b.date?.md} ${b.date?.weekday} ${b.date?.time}`.trim();
  if (dateA !== dateB) push('date', '活动时间', dateA, dateB);
  if (a.place !== b.place) push('place', '地点', a.place, b.place);
  if (a.cta !== b.cta) push('cta', '行动号召', a.cta, b.cta);

  const pplA = (a.people || []).map((p) => `${p.name}(${p.role})`).join('、');
  const pplB = (b.people || []).map((p) => `${p.name}(${p.role})`).join('、');
  if (pplA !== pplB) push('people', '嘉宾名单', pplA, pplB);

  if (a.logo !== b.logo) push('logo', '品牌 Logo', a.logo ? '已更换' : '无', b.logo ? '新素材' : '无');
  if (a.qr !== b.qr) push('qr', '报名二维码', a.qr ? '旧二维码' : '无', b.qr ? '新二维码' : '无');

  const tyA = a.typography || { size: 16, lh: 1.85 };
  const tyB = b.typography || { size: 16, lh: 1.85 };
  if (tyA.size !== tyB.size || tyA.lh !== tyB.lh) {
    push('typography', '推文排版', `${tyA.size}px / 行距 ${tyA.lh}`, `${tyB.size}px / 行距 ${tyB.lh}`);
  }

  for (const [fid, fname] of [['story', '9:16 朋友圈'], ['xhs', '3:4 小红书'], ['square', '1:1 社群'], ['banner', '2.35:1 头图']]) {
    if ((a.variants?.[fid] || 0) !== (b.variants?.[fid] || 0)) {
      push(`variants.${fid}`, `${fname}版式`, `版式 #${(a.variants?.[fid] || 0) + 1}`, `版式 #${(b.variants?.[fid] || 0) + 1}`);
    }
  }

  // Detailed block-level article comparison
  const artA = a.article || [];
  const artB = b.article || [];
  if (JSON.stringify(artA) !== JSON.stringify(artB)) {
    const maxLen = Math.max(artA.length, artB.length);
    const diffs = [];
    for (let i = 0; i < maxLen; i++) {
      if (JSON.stringify(artA[i]) !== JSON.stringify(artB[i])) {
        diffs.push(`#${i + 1}: ${blockDigest(artA[i]) || '（新增）'} → ${blockDigest(artB[i]) || '（删除）'}`);
      }
    }
    push(
      'article',
      `正文内容 (${diffs.length} 处变化)`,
      `${artA.length} 块`,
      diffs.slice(0, 3).join('；') + (diffs.length > 3 ? ` 等 ${diffs.length} 处` : ''),
    );
  }

  return { changes, liftA, liftB, liftDelta: liftB - liftA, changedKeys: Array.from(changedKeys) };
}

function collectPatchKeys(patch = {}) {
  const keys = new Set();
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (k === 'kit' && v && typeof v === 'object') {
      if (v.c60 || v.c30 || v.c10) keys.add('kit.colors');
      if (v.grammar) keys.add('kit.grammar');
      if (v.voice) keys.add('kit.voice');
      if (v.seed !== undefined) keys.add('kit.seed');
    } else if (k === 'variants' && v && typeof v === 'object') {
      for (const fid of Object.keys(v)) keys.add(`variants.${fid}`);
    } else if (k === 'markdown') {
      keys.add('article');
    } else {
      keys.add(k);
    }
  }
  return Array.from(keys);
}

export class DuplexStore {
  constructor(dataDir, brandDir) {
    this.dataDir = path.resolve(dataDir);
    this.brandDir = path.resolve(brandDir);
    this.projectsDir = path.join(this.dataDir, 'projects');
    this.assetsDir = path.join(this.dataDir, 'assets');
    this.exportsDir = path.join(this.dataDir, 'exports');
    fs.mkdirSync(this.projectsDir, { recursive: true });
    fs.mkdirSync(this.assetsDir, { recursive: true });
    fs.mkdirSync(this.exportsDir, { recursive: true });
    this._ensureSeeded();
  }

  _projectPath(projectId) {
    const id = projectId;
    if (typeof id !== 'string' || !/^[a-z0-9_-]{1,60}$/.test(id)) throw new Error('非法项目 ID');
    const full = path.resolve(this.projectsDir, `${id}.json`);
    if (!full.startsWith(this.projectsDir + path.sep)) throw new Error('非法项目 ID');
    return full;
  }

  _writeJsonAtomic(filePath, obj) {
    // Two independent Studio/MCP processes can target the same store. Never overwrite
    // a newer read-modify-write transaction, including preference-only writes.
    const lock = filePath + '.lock';
    const fd = fs.openSync(lock, 'wx');
    try {
      const previous = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
      if (obj._original !== undefined && previous !== obj._original) throw new Error('项目已在另一窗口更新，请重新加载');
      if (obj._original === undefined && previous !== null) throw new Error('项目编号已存在');
      if (previous) {
        const old = JSON.parse(previous);
        if (old.draftSeq !== obj.draftSeq) {
          const changed = diffSnapshots(old.working, obj.working).changedKeys;
          obj.draftChanges = [...(old.draftChanges || []).slice(-31), { seq: obj.draftSeq, changed }];
        }
      }
      const tmp = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
    } finally {
      fs.closeSync(fd);
      fs.unlinkSync(lock);
    }
  }

  _readProjectRaw(projectId) {
    const p = this._projectPath(projectId);
    if (!fs.existsSync(p)) return null;
    const raw = fs.readFileSync(p, 'utf8');
    return Object.defineProperty(JSON.parse(raw), '_original', { value: raw });
  }

  _ensureSeeded() {
    const valid = this.listProjects();
    if (valid.length > 0) return;
    for (const presetId of ['zjuai', 'loop', 'sonic']) {
      const sc = getScene(presetId);
      this.createProject({
        id: sc.id,
        preset: sc.id,
        note: `内置示范样稿 · ${sc.label}`,
        author: 'system',
        overwrite: true,
      });
    }
  }

  /** Store a base64/UTF-8 data URI into content-addressed storage with SVG sanitization & size bounds. */
  saveAssetFromDataUri(dataUri) {
    const raw = String(dataUri || '').trim();
    if (!raw) return '';
    if (raw.startsWith('asset://') || raw.startsWith('/brand/')) return raw;

    let buf;
    let ext = 'png';
    const b64 = /^data:(image\/[a-z0-9+.-]+);base64,([\s\S]+)$/i.exec(raw);
    const utf8Svg = /^data:image\/svg\+xml;(?:utf8|charset=utf-8),([\s\S]+)$/i.exec(raw);
    if (b64) {
      const mime = b64[1].toLowerCase();
      if (!EXT_BY_MIME[mime]) throw new Error(`不支持的图片类型：${mime}`);
      ext = EXT_BY_MIME[mime];
      if (b64[2].length > Math.ceil(MAX_ASSET_BYTES * 1.4)) throw new Error('图片体积超过 8 MB 上限');
      buf = Buffer.from(b64[2], 'base64');
    } else if (utf8Svg) {
      ext = 'svg';
      if (utf8Svg[1].length > MAX_ASSET_BYTES) throw new Error('SVG 体积超过 8 MB 上限');
      buf = Buffer.from(decodeURIComponent(utf8Svg[1]), 'utf8');
    } else {
      throw new Error('仅支持图片 Data URI（PNG / JPG / WebP / SVG）');
    }

    if (buf.length > MAX_ASSET_BYTES) throw new Error('图片体积超过 8 MB 上限');
    if (ext === 'svg') buf = sanitizeSvgBuffer(buf);

    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const fname = `${hash}.${ext}`;
    const full = path.join(this.assetsDir, fname);
    if (!fs.existsSync(full)) fs.writeFileSync(full, buf);
    return `asset://${fname}`;
  }

  saveAssetFromFile(filePath) {
    const abs = path.resolve(String(filePath));
    if (!fs.existsSync(abs)) throw new Error(`找不到本地素材文件：${abs}`);
    const stat = fs.statSync(abs);
    if (!stat.isFile()) throw new Error(`素材路径不是普通文件：${abs}`);
    if (stat.size > MAX_ASSET_BYTES) throw new Error(`图片文件超过 8 MB 上限：${abs}`);
    const ext = path.extname(abs).slice(1).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) throw new Error(`不支持的图片格式：.${ext}`);
    const buf = fs.readFileSync(abs);
    return this.saveAssetFromDataUri(`data:${mime};base64,${buf.toString('base64')}`);
  }

  resolveAssetToDataUri(ref) {
    const s = String(ref || '').trim();
    if (!s) return '';
    if (/^data:/i.test(s)) return s;

    if (s.startsWith('asset://')) {
      const name = s.slice('asset://'.length);
      if (!/^[a-f0-9]{16}\.(png|jpg|jpeg|webp|gif|svg)$/i.test(name)) return '';
      const full = path.resolve(this.assetsDir, name);
      if (!full.startsWith(this.assetsDir + path.sep) || !fs.existsSync(full)) return '';
      const ext = path.extname(full).slice(1).toLowerCase();
      const mime = MIME_BY_EXT[ext] || 'image/png';
      return `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`;
    }

    if (s.startsWith('/brand/')) {
      const name = path.basename(s.slice('/brand/'.length));
      if (!MIME_BY_EXT[path.extname(name).slice(1).toLowerCase()]) return '';
      const full = path.resolve(this.brandDir, name);
      if (!full.startsWith(this.brandDir + path.sep) || !fs.existsSync(full)) return '';
      const ext = path.extname(full).slice(1).toLowerCase();
      const mime = MIME_BY_EXT[ext] || 'image/png';
      return `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`;
    }

    return '';
  }

  _externalizeSnapshotAssets(snap) {
    const out = clone(snap);
    if (out.logo && /^data:/i.test(out.logo)) out.logo = this.saveAssetFromDataUri(out.logo);
    if (out.qr && /^data:/i.test(out.qr)) out.qr = this.saveAssetFromDataUri(out.qr);
    for (const b of out.article || []) {
      if (b.t === 'image' && b.src && /^data:/i.test(b.src)) b.src = this.saveAssetFromDataUri(b.src);
      if (b.t === 'gallery' && Array.isArray(b.items)) {
        for (const it of b.items) {
          if (it.src && /^data:/i.test(it.src)) it.src = this.saveAssetFromDataUri(it.src);
        }
      }
    }
    return out;
  }

  _applyPatchToSnapshot(cur, patch = {}) {
    const next = {
      ...cur,
      ...(patch.label !== undefined ? { label: patch.label } : {}),
      ...(patch.org !== undefined ? { org: patch.org } : {}),
      ...(patch.orgEn !== undefined ? { orgEn: patch.orgEn } : {}),
      ...(patch.kicker !== undefined ? { kicker: patch.kicker } : {}),
      ...(patch.series !== undefined ? { series: patch.series } : {}),
      ...(patch.headline !== undefined ? { headline: String(patch.headline).replace(/\\n/g, '\n') } : {}),
      ...(patch.keyword !== undefined ? { keyword: patch.keyword } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.hook !== undefined ? { hook: patch.hook } : {}),
      ...(patch.digest !== undefined ? { digest: patch.digest } : {}),
      ...(patch.articleStyle !== undefined ? { articleStyle: patch.articleStyle } : {}),
      ...(patch.ctaType !== undefined ? { ctaType: patch.ctaType } : {}),
      ...(patch.place !== undefined ? { place: patch.place } : {}),
      ...(patch.cta !== undefined ? { cta: patch.cta } : {}),
      ...(patch.logo !== undefined ? { logo: patch.logo } : {}),
      ...(patch.qr !== undefined ? { qr: patch.qr } : {}),
      date: { ...cur.date, ...(patch.date || {}) },
      people: Array.isArray(patch.people) ? patch.people : cur.people,
      kit: { ...cur.kit, ...(patch.kit || {}) },
      variants: { ...cur.variants, ...(patch.variants || {}) },
      typography: { ...(cur.typography || { size: 16, lh: 1.85 }), ...(patch.typography || {}) },
      article: typeof patch.markdown === 'string'
        ? markdownToBlocks(patch.markdown, cur.article || [])
        : (Array.isArray(patch.article) ? patch.article : cur.article),
    };
    return this._externalizeSnapshotAssets(extractSnapshot(next, next.variants, next.typography));
  }

  listProjects() {
    if (!fs.existsSync(this.projectsDir)) return [];
    const files = fs.readdirSync(this.projectsDir).filter((f) => f.endsWith('.json'));
    const list = [];
    for (const f of files) {
      try {
        const proj = JSON.parse(fs.readFileSync(path.join(this.projectsDir, f), 'utf8'));
        if (!proj?.id || !proj?.working?.kit) continue;
        const cur = proj.working;
        list.push({
          id: proj.id,
          label: cur.label,
          title: cur.title,
          org: cur.org,
          headRev: proj.headRev,
          draftSeq: proj.draftSeq,
          pinnedRev: proj.pinnedRev || null,
          dirty: Boolean(proj.dirty),
          updatedAt: proj.updatedAt,
          kit: { c60: cur.kit.c60, c30: cur.kit.c30, c10: cur.kit.c10, grammar: cur.kit.grammar, voice: cur.kit.voice },
          liftScore: lift(cur.kit).score,
        });
      } catch { /* skip malformed JSON */ }
    }
    return list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  /** Strict project lookup: throws if an explicit projectId does not exist. */
  getProject(projectId) {
    if (projectId !== undefined && projectId !== null) {
      const found = this._readProjectRaw(String(projectId));
      if (!found) throw new Error(`找不到项目：${projectId}（可调用 list_projects 查看现有项目）`);
      return found;
    }
    const all = this.listProjects();
    if (!all.length) {
      // Seed cleanly once without recursive loop
      return this.createProject({ id: 'zjuai', preset: 'zjuai', author: 'system' });
    }
    return this._readProjectRaw(all[0].id);
  }

  _checkedProject(id, { expectedHeadRev, expectedDraftSeq } = {}) {
    const project = this.getProject(id);
    if ((expectedHeadRev != null && expectedHeadRev !== project.headRev) ||
        (expectedDraftSeq != null && expectedDraftSeq !== project.draftSeq)) {
      throw Object.assign(new Error('项目已在另一窗口更新，请重新加载'), { status: 409 });
    }
    return project;
  }

  renameProject(projectId, newLabel, expected) {
    const label = String(newLabel ?? '').trim();
    if (!label || label.length > 32) throw new Error('项目名须为 1–32 个字符');
    return this.saveWorkingDraft(projectId, { label }, { exactVersion: expected }).project;
  }

  duplicateProject(projectId, expected) {
    const { working, uiPrefs, id } = this._checkedProject(projectId, expected);
    return this.createProject({
      ...working, id: id.slice(0, 35) + '-copy', label: working.label.slice(0, 29) + ' 副本',
      room: uiPrefs.room, qr: working.qr === '/brand/qr_zjuai.png' ? '' : working.qr,
      author: 'user', note: `复制自「${working.label}」的当前稿`,
    });
  }

  deleteProject(projectId, expected) {
    const file = this._projectPath(projectId);
    const lock = file + '.lock';
    const fd = fs.openSync(lock, 'wx');
    try {
      this._checkedProject(projectId, expected);
      fs.unlinkSync(file);
    } finally {
      fs.closeSync(fd);
      fs.unlinkSync(lock);
    }
    return this.getProject();
  }

  discardWorkingDraft(projectId, expected) {
    const project = this._checkedProject(projectId, expected);
    project.working = clone(project.revisions.find(r => r.rev === project.headRev).snapshot);
    project.dirty = false;
    project.draftSeq++;
    project.updatedAt = nowIso();
    this._writeJsonAtomic(this._projectPath(project.id), project);
    return project;
  }

  getRevisionSnapshot(projectId, rev) {
    const proj = this.getProject(projectId);
    const entry = proj.revisions.find((r) => r.rev === Number(rev));
    if (!entry) throw new Error(`项目 ${proj.id} 中找不到版本 v${rev}`);
    return { project: proj, entry };
  }

  createProject(input = {}) {
    const keepSampleQr = input.author === 'system' || Boolean(input.keepSampleQr);
    const base = input.preset
      ? createProjectFromTemplate(input.preset, null, { keepSampleQr })
      : createBlankScene('tmp');
    const baseId = sanitizeId(input.id || input.label || (input.preset ? input.preset : `event-${Date.now().toString(36)}`), 'event', 40);
    let id = baseId;
    let suffix = 2;
    while (!input.overwrite && fs.existsSync(this._projectPath(id))) {
      id = `${baseId}-${suffix++}`;
      if (suffix > 999) {
        id = `${baseId.slice(0, 30)}-${crypto.randomBytes(4).toString('hex')}`;
        break;
      }
    }

    // Validate & import external files BEFORE mutating disk
    let logoRef = base.logo;
    if (input.logoPath) logoRef = this.saveAssetFromFile(input.logoPath);
    else if (input.logo !== undefined) logoRef = input.logo ? this.saveAssetFromDataUri(input.logo) : '';

    let qrRef = base.qr;
    if (input.qrPath) qrRef = this.saveAssetFromFile(input.qrPath);
    else if (input.qr !== undefined) qrRef = input.qr ? this.saveAssetFromDataUri(input.qr) : '';

    const merged = this._applyPatchToSnapshot(extractSnapshot(base), {
      ...input,
      logo: logoRef,
      qr: qrRef,
    });

    const ts = nowIso();
    const project = {
      id,
      createdAt: ts,
      updatedAt: ts,
      draftSeq: 1,
      headRev: 1,
      pinnedRev: null,
      dirty: false,
      appliedMutations: [],
      uiPrefs: { room: input.room === 'write' ? 'write' : 'press', sel: 'story', font: 'ios', guide: true },
      working: merged,
      revisions: [
        {
          rev: 1,
          parentRev: null,
          restoredFrom: null,
          author: input.author || 'agent',
          note: input.note || `初稿 · ${merged.label}`,
          timestamp: ts,
          liftScore: lift(merged.kit).score,
          snapshot: clone(merged),
        },
      ],
    };

    if (input.overwrite) Object.defineProperty(project, '_original', { value: this._readProjectRaw(id)?._original });
    this._writeJsonAtomic(this._projectPath(id), project);
    return project;
  }

  /**
   * Eager draft save with optimistic concurrency & view-pref separation.
   * View-only prefs (`room`, `sel`, `font`, `guide`) never bump `draftSeq` or mark `dirty`.
   */
  saveWorkingDraft(projectId, patch = {}, { uiPrefs = null, expectedHeadRev = null, expectedDraftSeq = null, mutationId = null, force = false, exactVersion } = {}) {
    const project = this._checkedProject(projectId, exactVersion);

    // Idempotent dedupe
    if (mutationId && (project.appliedMutations || []).includes(mutationId)) {
      return { project, conflict: null, deduped: true };
    }

    const hasContentPatch = patch && Object.keys(patch).length > 0;
    let conflict = null;

    if (hasContentPatch && !force && expectedHeadRev !== null && expectedHeadRev !== project.headRev) {
      // Field-level conflict detection against changes introduced since expectedHeadRev
      const baseSnap = project.revisions.find((r) => r.rev === Number(expectedHeadRev))?.snapshot;
      const serverDiff = baseSnap ? diffSnapshots(baseSnap, project.working) : { changedKeys: ['*'] };
      const patchKeys = collectPatchKeys(patch);
      const overlapping = patchKeys.filter((k) => serverDiff.changedKeys.includes('*') || serverDiff.changedKeys.includes(k));
      if (overlapping.length > 0) {
        conflict = {
          code: 'REVISION_CONFLICT',
          actualHeadRev: project.headRev,
          actualDraftSeq: project.draftSeq,
          changedPaths: overlapping,
        };
        return { project, conflict, deduped: false };
      }
    }

    if (hasContentPatch && !force && expectedDraftSeq !== null && expectedDraftSeq !== project.draftSeq) {
      const history = (project.draftChanges || []).filter(entry => entry.seq > expectedDraftSeq);
      const complete = history.length === project.draftSeq - expectedDraftSeq;
      const changedPaths = collectPatchKeys(patch).filter(k => !complete || history.some(entry => entry.changed.includes(k)));
      if (changedPaths.length) {
        conflict = { code: 'REVISION_CONFLICT', actualHeadRev: project.headRev, actualDraftSeq: project.draftSeq, changedPaths };
        return { project, conflict, deduped: false };
      }
    }

    if (hasContentPatch) {
      project.working = this._applyPatchToSnapshot(project.working, patch);
      const headSnap = project.revisions[project.revisions.length - 1]?.snapshot;
      project.dirty = JSON.stringify(project.working) !== JSON.stringify(headSnap);
      project.draftSeq += 1;
      project.updatedAt = nowIso();
    }

    if (uiPrefs && typeof uiPrefs === 'object') {
      project.uiPrefs = { ...project.uiPrefs, ...uiPrefs };
    }

    if (mutationId) {
      project.appliedMutations = [...(project.appliedMutations || []).slice(-31), mutationId];
    }

    this._writeJsonAtomic(this._projectPath(project.id), project);
    return { project, conflict: null, deduped: false };
  }

  _pushRevisionInMemory(project, { author = 'user', note = '', restoredFrom = null } = {}) {
    const prevRev = project.headRev;
    const prevSnap = project.revisions[project.revisions.length - 1]?.snapshot;
    const diff = diffSnapshots(prevSnap, project.working);
    const autoNote = diff.changes.length
      ? diff.changes.slice(0, 2).map((c) => c.field).join('、') + '更新'
      : '保存当前版本快照';

    const nextRev = prevRev + 1;
    const ts = nowIso();
    project.revisions.push({
      rev: nextRev,
      parentRev: prevRev,
      restoredFrom,
      author,
      note: String(note || '').trim() || autoNote,
      timestamp: ts,
      liftScore: lift(project.working.kit).score,
      snapshot: clone(project.working),
    });
    project.headRev = nextRev;
    project.dirty = false;
    project.updatedAt = ts;
    return { rev: nextRev, diff };
  }

  commitRevision(projectId, { author = 'user', note = '', ...expected } = {}) {
    const project = this._checkedProject(projectId, expected);
    const res = this._pushRevisionInMemory(project, { author, note });
    this._writeJsonAtomic(this._projectPath(project.id), project);
    return { project, ...res };
  }

  /**
   * Single-transaction Agent iteration:
   * 1. Pre-validates and imports any external `logoPath` / `qrPath` FIRST (never partially mutates on error).
   * 2. If working draft has un-archived manual edits, archives them as `v(N+1)` (`author: 'user'`).
   * 3. Applies Agent patch & commits `v(N+2)` (`author: 'agent'`), writing disk ONCE atomically.
   */
  iterateProject(projectId, patch = {}, { author = 'agent', note = '', room = null } = {}) {
    const project = this.getProject(projectId);

    // Phase 1: Validate & stage external assets BEFORE touching project state
    const enriched = { ...patch };
    if (patch.logoPath) enriched.logo = this.saveAssetFromFile(patch.logoPath);
    if (patch.qrPath) enriched.qr = this.saveAssetFromFile(patch.qrPath);
    delete enriched.logoPath;
    delete enriched.qrPath;

    // Pre-compute next snapshot to validate everything succeeds before committing
    const nextWorking = this._applyPatchToSnapshot(project.working, enriched);

    // Phase 2: Atomic in-memory state transition
    let autoSavedUserRev = null;
    if (project.dirty && author === 'agent') {
      autoSavedUserRev = this._pushRevisionInMemory(project, {
        author: 'user',
        note: '自动归档：Agent 迭代前的手动微调',
      }).rev;
    }

    project.working = nextWorking;
    project.draftSeq += 1;
    if (room) project.uiPrefs = { ...project.uiPrefs, room };
    const { rev, diff } = this._pushRevisionInMemory(project, { author, note });

    // Phase 3: Single atomic write
    this._writeJsonAtomic(this._projectPath(project.id), project);
    return { project, rev, diff, autoSavedUserRev };
  }

  /**
   * Non-destructive rollback in a single atomic transaction:
   * - Preserves any dirty un-archived draft as a user revision first so edits are NEVER lost.
   * - Records `restoredFrom` & `parentRev`, increments `draftSeq`, and preserves true `author`.
   */
  restoreRevision(projectId, rev, author = 'user') {
    const project = this.getProject(projectId);
    const target = project.revisions.find((r) => r.rev === Number(rev));
    if (!target) throw new Error(`项目 ${project.id} 中找不到版本 v${rev}`);

    let autoSavedDraftRev = null;
    if (project.dirty) {
      autoSavedDraftRev = this._pushRevisionInMemory(project, {
        author: 'user',
        note: `回滚至 v${target.rev} 前自动保留的草稿`,
      }).rev;
    }

    project.working = clone(target.snapshot);
    project.draftSeq += 1;
    const { rev: newRev, diff } = this._pushRevisionInMemory(project, {
      author,
      note: `回滚至 v${target.rev}（${target.note}）`,
      restoredFrom: target.rev,
    });

    this._writeJsonAtomic(this._projectPath(project.id), project);
    return { project, rev: newRev, diff, autoSavedDraftRev };
  }

  /**
   * Selective adoption ("混搭历史版本"): copy specific slices from `sourceRev` into working draft
   * (`colors`, `motif`, `article`, `facts`, `brand`, `variant:story|xhs|square|banner`).
   */
  applyRevisionFields(projectId, sourceRev, fields = [], author = 'user') {
    const project = this.getProject(projectId);
    const src = project.revisions.find((r) => r.rev === Number(sourceRev))?.snapshot;
    if (!src) throw new Error(`找不到源版本 v${sourceRev}`);

    const patch = {};
    const applied = [];
    for (const f of fields) {
      if (f === 'colors') {
        patch.kit = { ...(patch.kit || {}), c60: src.kit.c60, c30: src.kit.c30, c10: src.kit.c10 };
        applied.push('配色');
      } else if (f === 'motif') {
        patch.kit = { ...(patch.kit || {}), grammar: src.kit.grammar, voice: src.kit.voice, seed: src.kit.seed };
        applied.push('母题与字声');
      } else if (f === 'article') {
        patch.article = clone(src.article);
        patch.title = src.title;
        patch.hook = src.hook;
        patch.digest = src.digest;
        patch.articleStyle = src.articleStyle || 'feature';
        patch.ctaType = src.ctaType || 'signup';
        patch.typography = clone(src.typography || { size: 16, lh: 1.85 });
        applied.push('推文正文与排版');
      } else if (f === 'articleStyle') {
        patch.articleStyle = src.articleStyle || 'feature';
        applied.push('推文版式流派');
      } else if (f === 'facts') {
        patch.headline = src.headline;
        patch.keyword = src.keyword;
        patch.kicker = src.kicker;
        patch.series = src.series;
        patch.date = clone(src.date);
        patch.place = src.place;
        patch.people = clone(src.people);
        patch.cta = src.cta;
        applied.push('活动信息与文案');
      } else if (f === 'brand') {
        patch.logo = src.logo;
        patch.qr = src.qr;
        patch.org = src.org;
        patch.orgEn = src.orgEn;
        applied.push('品牌 Logo 与二维码');
      } else if (f.startsWith('variant:')) {
        const fid = f.slice('variant:'.length);
        if (['story', 'xhs', 'square', 'banner'].includes(fid)) {
          patch.variants = { ...(patch.variants || {}), [fid]: src.variants?.[fid] ?? 0 };
          applied.push(`${fid} 版式`);
        }
      }
    }

    if (!applied.length) throw new Error('未选择任何可采用的历史字段');
    project.working = this._applyPatchToSnapshot(project.working, patch);
    project.draftSeq += 1;
    const headSnap = project.revisions[project.revisions.length - 1]?.snapshot;
    project.dirty = JSON.stringify(project.working) !== JSON.stringify(headSnap);
    project.updatedAt = nowIso();
    this._writeJsonAtomic(this._projectPath(project.id), project);
    return { project, applied, sourceRev: Number(sourceRev), author };
  }

  /**
   * Apply a curated template from the 10-template library in one of three safe modes:
   * - `new_project`: creates a fresh project using the template (with sample QR stripped).
   * - `style_only`: applies the template's 60-30-10 palette, motif, voice, seed & `articleStyle`
   *                 while keeping all of the user's copy, logo, QR & body photos untouched!
   * - `article_style_only`: switches only `articleStyle` to match the template's editorial layout.
   */
  applyTemplate(projectId, templateId, mode = 'style_only', author = 'user', expected) {
    const tpl = SCENES.find((s) => s.id === templateId);
    if (!tpl) throw new Error(`找不到模板：${templateId}`);
    if (mode === 'new_project') {
      const proj = this.createProject({
        preset: tpl.id,
        author,
        note: `基于模板「${tpl.label}」新建`,
      });
      return { project: proj, mode, template: tpl, created: true };
    }
    const project = this._checkedProject(projectId, expected);
    const patch = mode === 'article_style_only'
      ? { articleStyle: tpl.articleStyle || 'feature' }
      : {
          kit: { ...tpl.kit },
          articleStyle: tpl.articleStyle || 'feature',
        };
    project.working = this._applyPatchToSnapshot(project.working, patch);
    project.draftSeq += 1;
    const headSnap = project.revisions[project.revisions.length - 1]?.snapshot;
    project.dirty = JSON.stringify(project.working) !== JSON.stringify(headSnap);
    project.updatedAt = nowIso();
    this._writeJsonAtomic(this._projectPath(project.id), project);
    return { project, mode, template: tpl, created: false };
  }

  /** Idempotent pin setter: pass a revision number to pin, or `null` to unpin. */
  pinRevision(projectId, rev) {
    const project = this.getProject(projectId);
    if (rev === null || rev === undefined) {
      project.pinnedRev = null;
    } else {
      const r = Number(rev);
      if (!project.revisions.some((x) => x.rev === r)) throw new Error(`找不到版本 v${r}`);
      project.pinnedRev = r;
    }
    project.updatedAt = nowIso();
    this._writeJsonAtomic(this._projectPath(project.id), project);
    return project;
  }

  compareRevisions(projectId, revA, revB) {
    const project = this.getProject(projectId);
    const a = project.revisions.find((r) => r.rev === Number(revA));
    const b = revB === 'working'
      ? { rev: 'working', author: 'user', note: '当前草稿', timestamp: project.updatedAt, snapshot: project.working }
      : project.revisions.find((r) => r.rev === Number(revB));
    if (!a || !b) throw new Error(`无法对比版本 v${revA} 与 ${revB}`);
    return {
      revA: { rev: a.rev, author: a.author, note: a.note, timestamp: a.timestamp, snapshot: a.snapshot, tokens: tokens(a.snapshot.kit) },
      revB: { rev: b.rev, author: b.author, note: b.note, timestamp: b.timestamp, snapshot: b.snapshot, tokens: tokens(b.snapshot.kit) },
      diff: diffSnapshots(a.snapshot, b.snapshot),
    };
  }

  /** Ultra-lightweight head check for iframe focus reconciliation (< 500 B). */
  getProjectHead(projectId) {
    const project = this.getProject(projectId);
    return {
      projectId: project.id,
      headRev: project.headRev,
      draftSeq: project.draftSeq,
      pinnedRev: project.pinnedRev || null,
      dirty: Boolean(project.dirty),
      updatedAt: project.updatedAt,
    };
  }

  toViewPayload(project, overrides = {}) {
    const revList = (project.revisions || []).map((r) => ({
      rev: r.rev,
      parentRev: r.parentRev ?? null,
      restoredFrom: r.restoredFrom ?? null,
      author: r.author,
      note: r.note,
      timestamp: r.timestamp,
      liftScore: r.liftScore ?? lift(r.snapshot.kit).score,
      pinned: project.pinnedRev === r.rev,
      kit: {
        c60: r.snapshot.kit.c60,
        c30: r.snapshot.kit.c30,
        c10: r.snapshot.kit.c10,
        grammar: r.snapshot.kit.grammar,
        voice: r.snapshot.kit.voice,
        seed: r.snapshot.kit.seed,
      },
      headline: r.snapshot.headline,
    }));

    return {
      projectId: project.id,
      draftSeq: project.draftSeq,
      headRev: project.headRev,
      pinnedRev: project.pinnedRev || null,
      dirty: Boolean(project.dirty),
      updatedAt: project.updatedAt,
      uiPrefs: { ...project.uiPrefs, ...(overrides.uiPrefs || {}) },
      working: project.working,
      lift: lift(project.working.kit),
      tokens: tokens(project.working.kit),
      revisions: revList,
      projects: this.listProjects(),
      presets: SCENES.map((s) => ({
        id: s.id,
        label: s.label,
        category: s.category || '公开课',
        summary: s.summary || '',
        articleStyle: s.articleStyle || 'feature',
        ctaType: s.ctaType || 'signup',
        org: s.org,
        kicker: s.kicker,
        headline: s.headline,
        keyword: s.keyword,
        hook: s.hook,
        liftScore: lift(s.kit).score,
        kit: { c60: s.kit.c60, c30: s.kit.c30, c10: s.kit.c10, grammar: s.kit.grammar, voice: s.kit.voice, seed: s.kit.seed },
      })),
    };
  }

  /** Write a frozen snapshot brief into a unique immutable per-job export directory (zero concurrent collision). */
  writeBriefForExport(project, rev = null, customOutDir = null) {
    const snap = rev
      ? project.revisions.find((r) => r.rev === Number(rev))?.snapshot
      : project.working;
    if (!snap) throw new Error(`找不到版本 v${rev}`);

    const brief = clone(snap);
    brief.id = project.id;
    // The standalone CLI accepts paths relative to a user-supplied brief. A saved
    // project only has access to uploaded images and the bundled brand library.
    const image = ref => {
      if (!ref) return '';
      const data = this.resolveAssetToDataUri(ref);
      if (!data.startsWith('data:image/')) throw new Error('找不到稿件中的图片，请在编辑器中重新上传后导出');
      return data;
    };
    brief.logo = image(brief.logo);
    brief.qr = image(brief.qr);
    for (const b of brief.article || []) {
      if (b.t === 'image') b.src = image(b.src);
      if (b.t === 'gallery') for (const it of b.items) it.src = image(it.src);
    }

    const revTag = rev ? `v${rev}` : `v${project.headRev}${project.dirty ? `-d${project.draftSeq}` : ''}`;
    const jobId = crypto.randomBytes(4).toString('hex');
    const targetDir = customOutDir
      ? path.resolve(customOutDir)
      : path.join(this.exportsDir, project.id, `${revTag}-${jobId}`);
    fs.mkdirSync(targetDir, { recursive: true });

    const briefPath = path.join(targetDir, '_brief.json');
    fs.writeFileSync(briefPath, JSON.stringify(brief, null, 2), 'utf8');

    // Honest sample-asset delivery audit
    const warnings = [];
    const isDemoScene = SCENES.some((s) => s.id === project.id);
    if (!isDemoScene && snap.qr === '/brand/qr_zjuai.png') {
      warnings.push('当前活动仍在使用内置示例二维码，正式发布前请替换为真实活动二维码。');
    }
    if (!snap.qr && (snap.article || []).some((b) => b.t === 'cta')) {
      warnings.push('当前活动未上传报名二维码，海报与推文报名区将隐藏二维码框。');
    }

    return { briefPath, outDir: targetDir, snap, revTag, warnings };
  }
}
