import { onSave, resolve } from '../system/kit.js';
import { readUploadedImage } from '../system/io.js';

export async function api(path, method = 'GET', data) {
  const res = await fetch('/api/' + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: data ? JSON.stringify(data) : undefined,
    keepalive: method === 'PATCH' && JSON.stringify(data).length < 15000,
  });
  const payload = await res.json();
  if (!res.ok) {
    const message = payload.conflict ? '其他窗口已修改 ' + payload.conflict.changedPaths.join('、') : payload.error;
    throw Object.assign(new Error(message || `保存失败 (HTTP ${res.status})`), { status: res.status, payload });
  }
  return payload;
}

// Only translate actual asset slots. A URL appearing in an author's prose is never touched.
function mapAssets(scene, toDisplay) {
  const ref = value => typeof value === 'string' ? (toDisplay
    ? value.replace(/^asset:\/\//, '/api/assets/')
    : value.replace(/^\/api\/assets\//, 'asset://')) : value;
  const next = structuredClone(scene);
  for (const key of ['logo', 'qr']) if (key in next) next[key] = ref(next[key]);
  for (const b of next.article || []) {
    if (b.t === 'image') b.src = ref(b.src);
    if (b.t === 'gallery') for (const item of b.items) item.src = ref(item.src);
  }
  return next;
}

function diff(old, next) {
  const changes = {};
  for (const [k, value] of Object.entries(next)) {
    if (JSON.stringify(value) === JSON.stringify(old[k])) continue;
    if (['kit', 'variants', 'date', 'typography'].includes(k)) changes[k] = diff(old[k] || {}, value);
    else changes[k] = value;
  }
  return changes;
}

export function createProjectSync(state) {
  const $ = id => document.getElementById(id);
  let last = null, timer = null, saving = null, failed = null;
  const versions = () => ({ expectedHeadRev: last.headRev, expectedDraftSeq: last.draftSeq });
  const path = () => 'projects/' + state.sceneId;
  const uiPrefs = () => ({ room: state.room, guide: state.guide, font: state.font, sel: state.sel });

  function snapshot() {
    const { scene, kit, logoSrc } = resolve(state);
    const { id, ...working } = scene;
    return mapAssets({
      ...working, kit, logo: logoSrc, variants: state.variants, typography: { size: state.size, lh: state.lh },
    }, false);
  }

  function acknowledge(data) {
    last = data;
    state.projects = data.projects;
    $('saveState').textContent = `v${data.headRev} · ${data.dirty ? '草稿已保存' : '已归档'}`;
    $('btnCommit').hidden = false;
    $('btnCommit').textContent = '存为 v' + (data.headRev + 1);
    $('conflictBar').hidden = true;
    failed = null;
  }

  function install(data, room) {
    clearTimeout(timer);
    acknowledge(data);
    state.sceneId = data.projectId;
    state.serverScene = { id: data.projectId, ...mapAssets(data.working, true) };
    state.overrides = {};
    Object.assign(state, data.uiPrefs, data.working.typography);
    state.variants = { ...data.working.variants };
    state.room = room || (data.uiPrefs.room === 'press' ? 'press' : 'write');
    try { window.localStorage?.setItem('duplex_project', data.projectId); } catch { /* private browsing */ }
  }

  async function save(force) {
    for (;;) {
      const before = snapshot(), prefs = uiPrefs();
      const patch = diff(last.working, before);
      const settings = diff(last.uiPrefs, prefs);
      if (!Object.keys(patch).length && !Object.keys(settings).length) return;
      $('saveState').textContent = '保存中…';
      const updated = await api(path(), 'PATCH', {
        patch, uiPrefs: settings, ...versions(), mutationId: crypto.randomUUID(), force,
      });
      // Rebase edits made while PATCH was in flight on the acknowledged server snapshot.
      const edits = diff(before, snapshot());
      const viewEdits = diff(prefs, uiPrefs());
      install(updated, state.room);
      const local = mapAssets(edits, true);
      for (const [key, value] of Object.entries(local)) {
        if (['kit', 'variants', 'date', 'typography'].includes(key)) Object.assign(state.serverScene[key], value);
        else state.serverScene[key] = value;
      }
      Object.assign(state, state.serverScene.typography, viewEdits);
      state.variants = { ...state.serverScene.variants };
      force = false;
    }
  }

  async function flush(force = false) {
    clearTimeout(timer);
    if (!last) return;
    while (saving) await saving;
    if (failed && !force) throw failed;
    saving = save(force).catch(err => {
      failed = err;
      $('saveState').textContent = '尚未保存';
      $('conflictBar').hidden = false;
      $('syncError').textContent = err.message;
      $('btnRetry').textContent = err.status === 409 ? '保留我的改动' : '重试保存';
      throw err;
    }).finally(() => { saving = null; });
    return saving;
  }

  function schedule() {
    if (!last || failed) return;
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch(() => {}), 220);
  }

  async function open(id, room) {
    install(await api('projects/' + id), room);
  }

  return {
    async init(room) {
      const [{ projects }, preload] = await Promise.all([api('projects'), api('preload')]);
      let active;
      try { active = window.localStorage?.getItem('duplex_project'); } catch { /* private browsing */ }
      const id = [preload.projectId, active, 'zjuai'].find(k => projects.some(p => p.id === k)) || projects[0].id;
      await open(id, room);
      onSave(state, schedule);
      window.addEventListener('pagehide', () => flush().catch(() => {}));
      document.addEventListener('visibilitychange', () => { if (document.hidden) flush().catch(() => {}); });
    },
    async switchTo(id) { await flush(); await open(id, state.room); },
    async reload() { await open(state.sceneId, state.room); },
    async retry() { failed = null; await flush(true); },
    async create(fields = {}) {
      await flush();
      const room = fields.rawNotes ? 'write' : state.room;
      install(await api('projects', 'POST', { room, ...fields }), room);
    },
    async change(action, data = {}) {
      await flush();
      const method = action === 'delete' ? 'DELETE' : 'POST';
      install(await api(path() + (method === 'DELETE' ? '' : '/' + action), method, { ...versions(), ...data }), state.room);
    },
    async upload(file, maxDim) {
      const dataUri = await readUploadedImage(file, maxDim);
      return (await api('assets', 'POST', { dataUri })).url;
    },
  };
}
