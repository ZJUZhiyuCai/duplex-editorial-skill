/**
 * Duplex · Unified Two-Room Studio Entrypoint
 *
 * Coordinates shared state between Writing Room (#write) and Press Room (#press),
 * scene switching, custom event creation, Logo DNA extraction, and keyboard shortcuts.
 */

import { proposals } from '../system/color.js';
import { GRAMMARS } from '../system/motif.js';
import { POSTER_CSS } from '../system/posters.js';
import { loadState, saveState, allScenes, addCustomScene, resolve, patch, logoInfo } from '../system/kit.js';
import { createWriteRoom } from './writeRoom.js';
import { createPressRoom } from './pressRoom.js';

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

let currentData = null;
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
  $('scenes').innerHTML = list.map((s) => {
    const ov = state.overrides?.[s.id]?.kit || {};
    const c60 = ov.c60 || s.kit.c60;
    const c30 = ov.c30 || s.kit.c30;
    const c10 = ov.c10 || s.kit.c10;
    return `<button type="button" data-scene="${s.id}" class="${s.id === state.sceneId ? 'on' : ''}">
      <span class="chip"><i style="width:60%;background:${c60}"></i><i style="width:30%;background:${c30}"></i><i style="width:10%;background:${c10}"></i></span>${s.label}</button>`;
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
  current: () => ({ ...resolve(state), logo: currentData?.logo }),
  setRoom(room) {
    clearToast();
    state.room = room === 'press' ? 'press' : 'write';
    if (location.hash !== `#${state.room}`) history.replaceState(null, '', `#${state.room}`);
    render();
  },
  async applyLogo(dataUrl) {
    const info = await logoInfo(dataUrl);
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
  const r = resolve(state);
  const logo = await logoInfo(r.logoSrc);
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

$('scenes').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'btnNewScene') {
    writeRoom.closeEditor();
    addCustomScene(state);
    render();
    toast('已创建空白活动，可直接编辑正文或去制版室换 Logo');
    return;
  }
  if (b.dataset.scene && b.dataset.scene !== state.sceneId) {
    clearToast();
    writeRoom.closeEditor();
    state.sceneId = b.dataset.scene;
    render();
  }
});

window.addEventListener('hashchange', () => {
  const r = hashRoom();
  if (r && r !== state.room) {
    state.room = r;
    render();
  }
});

window.addEventListener('keydown', (e) => {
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

async function bootstrap() {
  // Check if server was launched with `--brief <path>` to preload an Agent-prepared event draft
  try {
    const res = await fetch('/api/preload');
    if (res.ok) {
      const { scene } = await res.json();
      if (scene?.id) {
        const idx = state.customScenes.findIndex((x) => x.id === scene.id);
        if (idx >= 0) state.customScenes[idx] = scene;
        else state.customScenes.unshift(scene);
        state.sceneId = scene.id;
      }
    }
  } catch { /* ignore */ }
  await (document.fonts?.load("700 40px 'Smiley Sans'") || Promise.resolve()).catch(() => {});
  render();
}

bootstrap();
