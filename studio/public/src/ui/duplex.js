/**
 * Duplex · Unified Two-Room Studio Entrypoint
 *
 * Coordinates shared state between Writing Room (#write) and Press Room (#press),
 * scene switching, custom event creation, Logo DNA extraction, and keyboard shortcuts.
 */

import { proposals, tokens } from '../system/color.js';
import { GRAMMARS, motif } from '../system/motif.js';
import { POSTER_CSS, VOICES, POSTER_FONT_FILES } from '../system/posters.js';
import { loadState, saveState, allScenes, addCustomScene, resetScene, removeCustomScene, resolve, patch, logoInfo } from '../system/kit.js';
import { createWriteRoom } from './writeRoom.js';
import { createPressRoom } from './pressRoom.js';

import { SCENES } from '../system/scenes.js';
import { parseRawEventNotes } from '../system/intake.js';
import { readUploadedImage } from '../system/io.js';
import { api, createProjectSync } from './projects.js';

const $ = (id) => document.getElementById(id);

// Inject poster CSS once for both rooms (Press Room wall + Writing Room banner preview)
const posterStyle = document.createElement('style');
posterStyle.textContent = POSTER_CSS;
document.head.appendChild(posterStyle);

const hashRoom = () => (location.hash === '#press' ? 'press' : (location.hash === '#write' ? 'write' : null));

const state = Object.assign(
  {
    room: 'write',
    sceneId: 'zjuai',
    size: 16,
    lh: 1.85,
    font: 'ios',
    writeMode: 'visual',
    variants: {},
    sel: 'story',
    guide: true,
    customScenes: [],
  },
  loadState(),
);
state.variants = state.variants || {};
state.customScenes = state.customScenes || [];
if (hashRoom()) state.room = hashRoom();

let sync = null;
let preview = null;
let selected = SCENES[0];
let currentData = null;
let renderSerial = 0;

function effective() {
  const data = resolve(state);
  if (preview) {
    data.kit = { ...preview.kit };
    data.t = tokens(data.kit);
    data.scene.articleStyle = preview.articleStyle;
  }
  return data;
}

async function act(fn) {
  try { await fn(); }
  catch (err) { toast(err.message); }
}
let toastTimer = null;

function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function clearToast() {
  clearTimeout(toastTimer);
  $('toast')?.classList.remove('show');
}

function renderScenes() {
  const list = allScenes(state);
  const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
  $('scenes').innerHTML = list.map((s) => {
    const ov = state.overrides?.[s.id]?.kit || {};
    const c60 = ov.c60 || s.kit.c60;
    const c30 = ov.c30 || s.kit.c30;
    const c10 = ov.c10 || s.kit.c10;
    return `<button type="button" data-scene="${esc(s.id)}" class="${s.id === state.sceneId ? 'on' : ''}">
      <span class="chip"><i style="width:60%;background:${c60}"></i><i style="width:30%;background:${c30}"></i><i style="width:10%;background:${c10}"></i></span>${esc(s.label)}</button>`;
  }).join('') + '<button type="button" class="scene-add" id="btnNewScene">+ 新建</button>';
}

function syncRoomChrome() {
  const isPress = state.room === 'press';
  document.body.classList.toggle('room-press', isPress);
  document.body.classList.toggle('room-write', !isPress);
  document.title = `${isPress ? '制版室' : '写作室'} · Duplex 一稿双刊`;
  $('roomWrite').hidden = isPress;
  $('roomPress').hidden = !isPress;
  $('actsWrite').hidden = isPress;
  $('actsPress').hidden = !isPress;
  document.querySelectorAll('.rooms button').forEach((b) => b.classList.toggle('on', b.dataset.room === state.room));
}

const ctx = {
  state,
  toast,
  clearToast,
  // Always resolve fresh state so consecutive edits before next full render never clobber prior fields!
  current: () => ({ ...effective(), logo: currentData?.logo }),
  upload: async (file, maxDim) => {
    const id = state.sceneId;
    const src = sync ? await sync.upload(file, maxDim) : await readUploadedImage(file, maxDim);
    if (state.sceneId !== id) throw new Error('当前活动已变更，图片未应用');
    return src;
  },
  reset: () => act(async () => {
    writeRoom.closeEditor();
    preview = null;
    if (sync) await sync.change('discard-draft');
    else {
      resetScene(state, state.sceneId);
      state.variants = {};
      state.size = 16;
      state.lh = 1.85;
    }
    await render();
    toast(sync ? '已恢复到最近归档的版本' : '已恢复活动默认设置');
  }),
  deleteProject() {
    $('deleteWarning').textContent = `确定删除「${resolve(state).scene.label}」及其版本记录？`;
    $('deleteDialog').showModal();
  },
  setRoom(room) {
    clearToast();
    state.room = room === 'press' ? 'press' : 'write';
    if (location.hash !== `#${state.room}`) history.replaceState(null, '', `#${state.room}`);
    render();
  },
  async applyLogo(dataUrl) {
    const id = state.sceneId;
    const info = await logoInfo(dataUrl);
    if (id !== state.sceneId) return;
    const best = proposals(info.seedHex).sort((a, b) => b.lift.score - a.lift.score)[0];
    const gName = GRAMMARS.find((g) => g.id === info.grammar)?.name || '圆弧';
    patch(state, state.sceneId, 'logo', dataUrl);
    patch(state, state.sceneId, 'kit', {
      c60: best.c60,
      c30: best.c30,
      c10: best.c10,
      grammar: info.grammar || 'arc',
    });
    await render({ frags: false });
    toast(`已适配新 Logo：提取种子色 ${info.seedHex || '单色'} · 推荐「${gName}」母题与「${best.name}」配色`);
  },
  render,
};

const writeRoom = createWriteRoom(ctx);
const pressRoom = createPressRoom(ctx);

async function render(opts = {}) {
  saveState(state);
  syncRoomChrome();
  const serial = ++renderSerial;
  const r = effective();
  $('tryOnBar').hidden = !preview;
  if (preview) $('tryOnLabel').textContent = `实时试排 · ${preview.label}（未保存）`;
  const font = POSTER_FONT_FILES.find(f => f.id === VOICES[r.kit.voice]?.fontId);
  if (font && document.fonts) {
    document.fonts.load(`${font.weight} 36px "${font.family}"`, '字').catch(() => toast('字库加载失败，请检查本地文件'));
  }
  const logo = await logoInfo(r.logoSrc);
  if (serial !== renderSerial) return;
  currentData = { ...r, logo };
  renderScenes();
  if (state.room === 'press') {
    pressRoom.render(currentData, opts);
  } else {
    await writeRoom.render(currentData);
  }
}

/* ---------------- Top-level Events ---------------- */
document.querySelector('.rooms').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-room]');
  if (b && b.dataset.room !== state.room) ctx.setRoom(b.dataset.room);
});

$('scenes').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.dataset.scene === state.sceneId) return;
  act(async () => {
    writeRoom.closeEditor();
    preview = null;
    if (b.id === 'btnNewScene') {
      if (sync) await sync.create({ label: '新活动' });
      else addCustomScene(state);
    } else if (b.dataset.scene) {
      if (sync) await sync.switchTo(b.dataset.scene);
      else state.sceneId = b.dataset.scene;
    }
    await render();
  });
});

window.addEventListener('hashchange', () => {
  const r = hashRoom();
  if (r && r !== state.room) {
    state.room = r;
    render();
  }
});

window.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') {
    if (pressRoom.closeLightbox()) return;
    writeRoom.closeEditor();
  } else if (pressRoom.isLightboxOpen()) {
    if (e.key === 'ArrowLeft') { e.preventDefault(); pressRoom.stepLightbox(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); pressRoom.stepLightbox(1); }
  }
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!currentData) return;
    if (state.room === 'press') pressRoom.relayout(currentData);
    else writeRoom.render(currentData);
  }, 110);
});

function gallery() {
  $('tplGrid').innerHTML = SCENES.map(tpl => {
    const { c60, c30, c10, grammar, seed } = tpl.kit;
    const art = motif({ w: 240, h: 132, c30, c10, grammar, seed, anchor: 'br' });
    return `<button class="tpl-card" data-tpl-id="${tpl.id}" aria-pressed="${tpl === selected}">
      <div style="background:${c60}">${art.svg}</div><b>${tpl.label}</b><small>${tpl.category} · ${VOICES[tpl.kit.voice].name}</small></button>`;
  }).join('');
}

async function applyTemplate(mode) {
  const tpl = selected;
  writeRoom.closeEditor();
  if (sync) await sync.change('apply-template', { templateId: tpl.id, mode });
  else if (mode === 'new_project') addCustomScene(state, tpl.id);
  else {
    if (mode === 'style_only') patch(state, state.sceneId, 'kit', { ...tpl.kit });
    patch(state, state.sceneId, 'articleStyle', tpl.articleStyle);
  }
  preview = null;
  await render();
}

document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('btnTemplates').onclick = () => { gallery(); $('tplDialog').showModal(); };
$('tplGrid').onclick = e => {
  const id = e.target.closest('[data-tpl-id]')?.dataset.tplId;
  if (id) { selected = SCENES.find(tpl => tpl.id === id); gallery(); }
};
$('btnTplTryOn').onclick = () => {
  $('tplDialog').close();
  preview = selected;
  render();
};
$('btnTryOnCancel').onclick = () => { preview = null; render(); };
$('btnTryOnApply').onclick = () => { selected = preview; act(() => applyTemplate('style_only')); };
for (const [id, mode] of [['btnTplStyleOnly', 'style_only'], ['btnTplArticle', 'article_style_only'], ['btnTplCreate', 'new_project']]) {
  $(id).onclick = () => { $('tplDialog').close(); act(() => applyTemplate(mode)); };
}

function showNotes() {
  const rawText = $('intakeText').value.trim();
  const { title, date, place, people, article } = parseRawEventNotes(rawText);
  $('btnIntakeApply').disabled = $('btnIntakeNew').disabled = !rawText;
  $('intakePreview').textContent = rawText ? [
    title, [date.md && date.y, date.md, date.weekday, date.time, place].filter(Boolean).join(' '),
    `嘉宾 · ${people.map(p => p.name).join('、') || '未提供'}   正文 · ${article.length} 块`,
  ].join('\n') : '粘贴后预览标题、活动信息和正文结构';
}

async function fillNotes(asNew) {
  const rawText = $('intakeText').value.trim();
  if (!rawText) return;
  $('intakeDialog').close();
  preview = null;
  writeRoom.closeEditor();
  if (asNew && sync) await sync.create({ rawNotes: rawText });
  else {
    const notes = sync ? await api('parse-notes', 'POST', { rawText }) : parseRawEventNotes(rawText);
    if (asNew) {
      const base = addCustomScene(state);
      Object.assign(base, { org: '', orgEn: '', logo: '', series: '' }, notes, { label: notes.title.slice(0, 32) || '新活动' });
    } else {
      const { people, article, digest, ctaType, ...facts } = notes;
      if (resolve(state).scene.qr === '/brand/qr_zjuai.png') patch(state, state.sceneId, 'qr', '');
      for (const [key, value] of Object.entries({ facts, people, article, digest, ctaType })) patch(state, state.sceneId, key, value);
    }
  }
  $('intakeText').value = '';
  state.writeMode = 'visual';
  state.previewView = 'article';
  ctx.setRoom('write');
}

$('intakeText').oninput = showNotes;
$('btnIntake').onclick = () => { showNotes(); $('intakeDialog').showModal(); };
$('btnIntakeApply').onclick = () => act(() => fillNotes(false));
$('btnIntakeNew').onclick = () => act(() => fillNotes(true));
$('btnConfirmDelete').onclick = () => act(async () => {
  $('deleteDialog').close();
  writeRoom.closeEditor();
  preview = null;
  if (sync) await sync.change('delete');
  else removeCustomScene(state, state.sceneId);
  await render();
});
$('btnCommit').onclick = () => act(async () => {
  if (preview) { toast('请先退出试排或采用当前视觉'); return; }
  $('btnCommit').disabled = true;
  try { await sync.change('commit'); await render(); }
  finally { $('btnCommit').disabled = false; }
});
$('btnReload').onclick = () => act(async () => { await sync.reload(); await render(); });
$('btnRetry').onclick = () => act(async () => { await sync.retry(); await render(); });

async function bootstrap() {
  if (document.querySelector('meta[name=duplex-api]')) {
    const projects = createProjectSync(state);
    try {
      await projects.init(hashRoom() || state.room);
      sync = projects;
      $('btnResetPress').textContent = $('btnResetWrite').textContent = '恢复归档';
    } catch (err) {
      toast(`服务器暂不可用，改用浏览器本地稿件 · ${err.message}`);
    }
  }
  if (!sync) {
    $('saveState').textContent = '浏览器本地';
    for (const id of ['btnExportBanner', 'btnExportOne', 'btnExportAll', 'lbPng']) {
      $(id).disabled = true;
      $(id).title = '启动 Studio 本地服务后可导出 PNG';
    }
  }
  document.body.classList.toggle('static-only', !sync);
  await render();
}

bootstrap();
