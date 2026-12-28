/**
 * Duplex · shared studio state between Writing Room and Press Room (localStorage).
 */
import { analyzeLogo } from './motif.js';
import { SCENES, createBlankScene, createProjectFromTemplate, getScene } from './scenes.js';
import { tokens } from './color.js';
import { ensureBlockIds } from './blocks.js';

const KEY = 'duplex_studio_v1';
const LEGACY_KEY = 'duplex_mock_v1';
const logoCache = new Map();

export function loadState() {
  try {
    const raw = localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const saveHooks = new WeakMap();

export function onSave(state, fn) {
  saveHooks.set(state, fn);
}

export function saveState(s) {
  if (saveHooks.has(s)) return saveHooks.get(s)();
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* quota */ }
}

export function allScenes(state) {
  if (state.projects) return state.projects;
  return [...SCENES, ...(state.customScenes || [])];
}

export function addCustomScene(state, templateId = null) {
  state.customScenes = state.customScenes || [];
  const n = state.customScenes.length + 1;
  const id = `custom_${Date.now().toString(36)}`;
  const sc = templateId ? createProjectFromTemplate(templateId, id) : createBlankScene(id);
  if (!templateId) sc.label = n === 1 ? '新活动' : `新活动 ${n}`;
  state.customScenes.push(sc);
  state.sceneId = id;
  saveState(state);
  return sc;
}

export function removeCustomScene(state, sceneId) {
  state.customScenes = (state.customScenes || []).filter((s) => s.id !== sceneId);
  if (state.overrides) delete state.overrides[sceneId];
  if (state.sceneId === sceneId) state.sceneId = SCENES[0].id;
  saveState(state);
}

/** Scene facts, article, people & visual kit, with per-scene user overrides applied. */
export function resolve(state) {
  const custom = state.customScenes || [];
  const base = state.serverScene || getScene(state.sceneId, custom);
  const ov = state.overrides?.[base.id] || {};
  const scene = {
    ...base,
    ...(ov.facts || {}),
    articleStyle: ov.articleStyle || base.articleStyle || 'feature',
    ctaType: ov.ctaType || base.ctaType || 'signup',
    digest: ov.digest !== undefined ? ov.digest : (base.digest ?? base.hook ?? ''),
    date: { ...base.date, ...(ov.facts?.date || {}) },
    people: ov.people ? ov.people.map((p) => ({ ...p })) : base.people.map((p) => ({ ...p })),
    article: ensureBlockIds(ov.article ? ov.article.map((b) => structuredClone(b)) : base.article.map((b) => structuredClone(b))),
    qr: ov.qr !== undefined ? ov.qr : base.qr,
  };
  const kit = { ...base.kit, ...(ov.kit || {}) };
  const logoSrc = ov.logo ?? base.logo;
  const isCustom = !!state.serverScene || !SCENES.some((s) => s.id === base.id);
  return { scene, base, kit, logoSrc, t: tokens(kit), isCustom };
}

export function patch(state, sceneId, part, value) {
  state.overrides = state.overrides || {};
  const o = (state.overrides[sceneId] = state.overrides[sceneId] || {});
  if (part === 'logo' || part === 'qr' || part === 'article' || part === 'people' || part === 'articleStyle' || part === 'ctaType' || part === 'digest') {
    o[part] = value;
  } else {
    o[part] = { ...(o[part] || {}), ...value };
  }
  saveState(state);
}

export function resetScene(state, sceneId) {
  if (state.overrides) delete state.overrides[sceneId];
  saveState(state);
}

export async function logoInfo(src) {
  if (!src) return { src: '' };
  if (!logoCache.has(src)) {
    logoCache.set(src, analyzeLogo(src).then((r) => ({ ...r, src })).catch(() => ({ src })));
  }
  return logoCache.get(src);
}
