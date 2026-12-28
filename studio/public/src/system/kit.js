/**
 * Duplex · shared studio state between Writing Room and Press Room (localStorage).
 */
import { analyzeLogo } from './motif.js';
import { SCENES, createBlankScene, getScene } from './scenes.js';
import { tokens } from './color.js';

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

export function saveState(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* quota */ }
}

export function allScenes(state) {
  return [...SCENES, ...(state.customScenes || [])];
}

export function addCustomScene(state) {
  state.customScenes = state.customScenes || [];
  const n = state.customScenes.length + 1;
  const id = `custom_${Date.now().toString(36)}`;
  const sc = createBlankScene(id);
  sc.label = n === 1 ? '新活动' : `新活动 ${n}`;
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
  const base = getScene(state.sceneId, custom);
  const ov = state.overrides?.[base.id] || {};
  const scene = {
    ...base,
    ...(ov.facts || {}),
    date: { ...base.date, ...(ov.facts?.date || {}) },
    people: ov.people ? ov.people.map((p) => ({ ...p })) : base.people.map((p) => ({ ...p })),
    article: ov.article ? ov.article.map((b) => structuredClone(b)) : base.article.map((b) => structuredClone(b)),
    qr: ov.qr || base.qr,
  };
  const kit = { ...base.kit, ...(ov.kit || {}) };
  const logoSrc = ov.logo || base.logo;
  const isCustom = !SCENES.some((s) => s.id === base.id);
  return { scene, base, kit, logoSrc, t: tokens(kit), isCustom };
}

export function patch(state, sceneId, part, value) {
  state.overrides = state.overrides || {};
  const o = (state.overrides[sceneId] = state.overrides[sceneId] || {});
  if (part === 'logo' || part === 'qr' || part === 'article' || part === 'people') {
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
  if (!logoCache.has(src)) {
    logoCache.set(src, analyzeLogo(src).then((r) => ({ ...r, src })).catch(() => ({ src })));
  }
  return logoCache.get(src);
}
