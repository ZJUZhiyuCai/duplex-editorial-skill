import { SCENES } from '../public/src/system/scenes.js';
import { VOICES } from '../public/src/system/posters.js';
import { GRAMMARS } from '../public/src/system/motif.js';
import { BLOCK_CATALOG, markdownToBlocks } from '../public/src/system/blocks.js';
import { ARTICLE_STYLES, CTA_TYPES } from '../public/src/system/article.js';
import { parseRawEventNotes } from '../public/src/system/intake.js';

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string';
const fields = new Set('label org orgEn kicker series headline keyword title hook digest articleStyle ctaType date place people cta kit variants typography article markdown logo qr'.split(' '));
function check(ok, key) {
  if (!ok) throw new Error(`无效的${key}`);
}

function validImage(value) {
  return text(value) && (!value || /^asset:\/\/[a-f0-9]{16}\.(?:png|jpe?g|gif|webp|svg)$/i.test(value) ||
    /^\/brand\/[\w-]+\.(?:png|jpe?g|gif|webp|svg)$/i.test(value) || /^data:image\//i.test(value));
}

function checkArticle(blocks) {
  check(Array.isArray(blocks) && blocks.length <= 120, '正文块数量');
  for (const b of blocks) {
    check(isObject(b) && BLOCK_CATALOG.some(def => def.t === b.t), '正文块');
    if (b.id !== undefined) check(text(b.id) && b.id.length <= 48, '块 ID');
    if (['h2', 'h3', 'p', 'code', 'quote', 'callout'].includes(b.t)) check(text(b.x), '正文');
    if (b.t === 'image') check(validImage(b.src), '图片');
    if (b.t === 'list') check(Array.isArray(b.items) && b.items.every(text), '列表');
    if (b.t === 'metrics') check(Array.isArray(b.items) && b.items.every(i => text(i?.v) && text(i?.l)), '数据');
    if (b.t === 'gallery') check(Array.isArray(b.items) && b.items.every(i => validImage(i?.src)), '组图');
    if (b.t === 'table') check(Array.isArray(b.headers) && b.headers.every(text) && Array.isArray(b.rows) &&
      b.rows.every(row => Array.isArray(row) && row.every(text)), '表格');
  }
}

// The standalone server has no npm runtime dependencies. Never pass untrusted paths,
// author, overwrite or fixture-only options through to DuplexStore.
function validatePatch(patch) {
  check(isObject(patch), '稿件');
  for (const [key, value] of Object.entries(patch)) {
    check(fields.has(key), key);
    if (key === 'kit') {
      check(isObject(value), key);
      for (const [name, val] of Object.entries(value)) {
        if (name === 'voice') check(text(val) && Object.hasOwn(VOICES, val), name);
        else if (name === 'grammar') check(GRAMMARS.some(g => g.id === val), name);
        else if (name === 'seed') check(Number.isInteger(val) && val > 0 && val <= 99999, name);
        else check(['c60', 'c30', 'c10'].includes(name) && /^#[\da-f]{6}$/i.test(val), name);
      }
    } else if (key === 'typography') {
      check(isObject(value) && (value.size === undefined || [15, 16, 17].includes(value.size)) &&
        (value.lh === undefined || [1.75, 1.85, 2].includes(value.lh)), key);
    } else if (key === 'variants') {
      check(isObject(value) && Object.entries(value).every(([k, v]) =>
        ['story', 'xhs', 'square', 'banner'].includes(k) && [0, 1, 2].includes(v)), key);
    } else if (key === 'article') checkArticle(value);
    else if (key === 'markdown') { check(text(value), key); checkArticle(markdownToBlocks(value)); }
    else if (key === 'people') check(Array.isArray(value) && value.length <= 20 && value.every(p => text(p?.name) && text(p?.role)), key);
    else if (key === 'date') check(isObject(value) && Object.entries(value).every(([k, v]) =>
      ['y', 'md', 'weekday', 'time'].includes(k) && text(v)), key);
    else if (key === 'logo' || key === 'qr') check(validImage(value), key);
    else if (key === 'articleStyle') check(ARTICLE_STYLES.some(s => s.id === value), key);
    else if (key === 'ctaType') check(CTA_TYPES.some(s => s.id === value), key);
    else check(text(value), key);
  }
  return patch;
}

function parseNotes(value) {
  check(text(value) && value.trim() && value.length <= 100000, '活动素材');
  return parseRawEventNotes(value);
}

export function projectRequest(store, method, pathname, data = {}) {
  const json = (body, status = 200) => ({ status, body });
  const view = project => store.toViewPayload(project);
  check(isObject(data), '请求');
  if (pathname === '/api/parse-notes' && method === 'POST') {
    return json(parseNotes(data.rawText ?? data.rawNotes ?? data.text));
  }
  if (pathname === '/api/assets' && method === 'POST') {
    check(text(data.dataUri) && /^data:image\//i.test(data.dataUri), '图片');
    const assetRef = store.saveAssetFromDataUri(data.dataUri);
    return json({ assetRef, url: '/api/assets/' + assetRef.slice(8) }, 201);
  }
  if (pathname.startsWith('/api/assets/') && method === 'GET') {
    const uri = store.resolveAssetToDataUri('asset://' + pathname.slice('/api/assets/'.length));
    if (!uri) return json({ error: '素材不存在' }, 404);
    const [header, encoded] = uri.split(',');
    return { status: 200, type: header.slice(5).split(';')[0], body: Buffer.from(encoded, 'base64') };
  }
  if (pathname === '/api/projects') {
    if (method === 'GET') {
      const templates = view(store.getProject()).presets;
      return json({ projects: store.listProjects(), templates, presets: templates });
    }
    if (method === 'POST') {
      const { preset, label, id, rawNotes, rawText, room, patch, ...rest } = data;
      if (preset) check(SCENES.some(s => s.id === preset), '模板');
      const raw = rawNotes ?? rawText;
      const fields = raw == null ? {} : { org: '', orgEn: '', logo: '', series: '', ...parseNotes(raw) };
      const draft = validatePatch({ ...fields, ...rest, ...patch });
      if (label != null) check(text(label), '项目名');
      const project = store.createProject({
        id, preset, ...draft, label: label || draft.label || draft.title?.slice(0, 32),
        author: 'user', room: room || 'write',
      });
      return json(view(project), 201);
    }
  }
  const route = /^\/api\/projects\/([a-z0-9_-]{1,60})(?:\/(commit|apply-template|discard-draft))?$/.exec(pathname);
  if (!route) return json({ error: '未找到接口' }, 404);
  const [, id, action] = route;
  const project = store.getProject(id);
  if (!action && method === 'GET') return json(view(project));
  if (!action && method === 'PATCH') {
    const { patch, uiPrefs, expectedHeadRev, expectedDraftSeq, mutationId, force, ...direct } = data;
    if (uiPrefs != null) {
      const allowed = { room: ['write', 'press', 'compare'], sel: ['story', 'xhs', 'square', 'banner'], font: ['ios', 'android'], guide: [true, false] };
      check(isObject(uiPrefs) && Object.entries(uiPrefs).every(([k, v]) => allowed[k]?.includes(v)), '显示设置');
    }
    if (mutationId != null) check(text(mutationId) && mutationId.length <= 64, '保存请求 ID');
    const saved = store.saveWorkingDraft(id, validatePatch(patch ?? direct), {
      uiPrefs, expectedHeadRev, expectedDraftSeq, mutationId, force: force === true,
    });
    return json({ ...view(saved.project), conflict: saved.conflict, deduped: saved.deduped }, saved.conflict ? 409 : 200);
  }
  const expected = { expectedHeadRev: data.expectedHeadRev, expectedDraftSeq: data.expectedDraftSeq };
  if (!action && method === 'DELETE') return json(view(store.deleteProject(id, expected)));
  if (method === 'POST' && action === 'commit') {
    return json(view(store.commitRevision(id, { ...expected, author: 'user', note: String(data.note || '').slice(0, 120) }).project));
  }
  if (method === 'POST' && action === 'discard-draft') return json(view(store.discardWorkingDraft(id, expected)));
  if (method === 'POST' && action === 'apply-template') {
    const mode = data.mode || 'style_only';
    check(['new_project', 'style_only', 'article_style_only'].includes(mode), '套用方式');
    return json(view(store.applyTemplate(id, data.templateId, mode, 'user', expected).project), mode === 'new_project' ? 201 : 200);
  }
  return json({ error: '请求方法不支持' }, 405);
}
