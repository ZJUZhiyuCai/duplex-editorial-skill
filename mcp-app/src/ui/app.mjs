/**
 * Duplex Editorial · SEP-1865 MCP App Interactive Workbench (v2, Race-Free)
 *
 * Round-2 architecture hardening:
 * - Explicit Editing Session State (`sessionEpoch`, serialized per-project save queue, retry on failure,
 *   optimistic concurrency with conflict banner, focus head reconciliation, boot vs ontoolresult ordering).
 * - Immediate local derivation of `tokens(kit)` and `lift(kit)` on every edit (zero colour repaint lag).
 * - Zero browser `zod` dependency (cuts single-file HTML bundle size in half!).
 * - In-app `<dialog>` for snapshot notes (never relies on blocked `window.prompt()`).
 * - Local Undo/Redo stack (`Cmd/Ctrl+Z`) separate from formal version snapshots (`v1..vN`).
 * - Side-by-side Poster & WeChat Article comparison + 1-click Selective Field Adoption ("混搭历史版本").
 * - Honest Clipboard handling with pre-warmed HTML cache & graceful fallback when sandbox blocks copy.
 */

import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { proposals, lift, tokens, swapPolarity } from '../../../studio/public/src/system/color.js';
import { GRAMMARS, motif, analyzeLogo, tintLogo, rasterizeSvgToPng } from '../../../studio/public/src/system/motif.js';
import { FORMATS, VOICES, POSTER_CSS, renderPoster, variantCount, variantName } from '../../../studio/public/src/system/posters.js';
import { compileArticle, buildOpeningStripSvg } from '../../../studio/public/src/system/article.js';
import { BLOCK_CATALOG, BLOCK_LABELS, blocksToMarkdown, markdownToBlocks } from '../../../studio/public/src/system/blocks.js';

const $ = (id) => document.getElementById(id);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const pStyle = document.createElement('style');
pStyle.textContent = POSTER_CSS;
document.head.appendChild(pStyle);

// Minimal Standard Schema v1 object so browser bundle does not pull in 350 KB of Zod
const anyObjectSchema = { '~standard': { version: 1, vendor: 'duplex', validate: (value) => ({ value }) } };

/* ---------------- Explicit Session & Concurrency State ---------------- */
const assetCache = new Map();
const logoInfoCache = new Map();

const session = {
  epoch: 0,
  receivedToolResult: false,
  payload: null, // Confirmed + local working view state
  pendingProjectId: null,
  pendingPatch: {},
  pendingUiPrefs: {},
  saveTimer: null,
  inFlight: null,
  conflict: null,
  undoStack: [],
  redoStack: [],
};

let room = 'press';
let writeMode = 'visual';
let editingBlk = null;
let lbFormat = null;
let cmpFormat = 'story';
let cmpRevA = null;
let cmpRevB = 'working';
let cmpData = null;
let lastExport = null;
let toastTimer = null;
let mdTimer = null;
let fragTimer = null;
let hostCaps = {};
let prewarmedCopy = null;
let copyWarmTimer = null;

const app = new App({ name: 'Duplex Editorial Workbench', version: '2.0.0' }, {});

function toast(msg) {
  const el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

function clearToast() {
  clearTimeout(toastTimer);
  $('toast')?.classList.remove('show');
}

function setSaveState(msg) {
  const el = $('saveState');
  if (el) el.textContent = msg;
}

function makeMutationId() {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function callServer(name, args = {}) {
  const res = await app.callServerTool({ name, arguments: args });
  if (res?.isError) {
    const txt = res.content?.find((c) => c.type === 'text')?.text || `工具调用失败：${name}`;
    throw new Error(txt);
  }
  return res?.structuredContent ?? null;
}

function deepMergePatch(base, incoming) {
  const out = { ...base };
  for (const [k, v] of Object.entries(incoming || {})) {
    if (v === undefined) continue;
    if ((k === 'kit' || k === 'variants' || k === 'date' || k === 'typography') && v && typeof v === 'object') {
      out[k] = { ...(out[k] || {}), ...v };
    } else {
      out[k] = structuredClone(v);
    }
  }
  return out;
}

function applyPatchLocally(working, patchObj) {
  const next = structuredClone(working);
  for (const [k, v] of Object.entries(patchObj || {})) {
    if (v === undefined) continue;
    if ((k === 'kit' || k === 'variants' || k === 'date' || k === 'typography') && v && typeof v === 'object') {
      next[k] = { ...(next[k] || {}), ...v };
    } else {
      next[k] = structuredClone(v);
    }
  }
  return next;
}

/* ---------------- Chunked Asset Resolution (Zero connectDomains) ---------------- */
async function ensureAssetsResolved(snaps) {
  const needed = new Set();
  for (const s of snaps) {
    if (!s) continue;
    if (s.logo && !/^data:/i.test(s.logo) && !assetCache.has(s.logo)) needed.add(s.logo);
    if (s.qr && !/^data:/i.test(s.qr) && !assetCache.has(s.qr)) needed.add(s.qr);
    for (const b of s.article || []) {
      if (b.t === 'image' && b.src && !/^data:/i.test(b.src) && !assetCache.has(b.src)) needed.add(b.src);
      if (b.t === 'gallery' && Array.isArray(b.items)) {
        for (const it of b.items) if (it.src && !/^data:/i.test(it.src) && !assetCache.has(it.src)) needed.add(it.src);
      }
    }
  }
  const refs = Array.from(needed);
  for (let i = 0; i < refs.length; i += 6) {
    const slice = refs.slice(i, i + 6);
    try {
      const out = await callServer('app_get_assets', { refs: slice });
      if (out?.assets) {
        for (const [k, v] of Object.entries(out.assets)) assetCache.set(k, v);
      }
    } catch (err) {
      toast(`素材加载提醒：${err.message}`);
    }
  }
}

function resolveRef(ref) {
  if (!ref) return '';
  if (/^data:/i.test(ref)) return ref;
  return assetCache.get(ref) || '';
}

function hydrateSceneAssets(snap) {
  const out = structuredClone(snap);
  out.logo = resolveRef(out.logo);
  out.qr = resolveRef(out.qr);
  for (const b of out.article || []) {
    if (b.t === 'image' && b.src) b.src = resolveRef(b.src);
    if (b.t === 'gallery' && Array.isArray(b.items)) {
      for (const it of b.items) if (it.src) it.src = resolveRef(it.src);
    }
  }
  return out;
}

async function getLogoAnalysis(ref) {
  const uri = resolveRef(ref);
  if (!uri) return { src: '' };
  if (!logoInfoCache.has(uri)) {
    logoInfoCache.set(uri, analyzeLogo(uri).then((r) => ({ ...r, src: uri })).catch(() => ({ src: uri })));
  }
  return logoInfoCache.get(uri);
}

/* ---------------- Serialized, Project-Bound, Optimistic Save Queue ---------------- */
function hasPending() {
  return Object.keys(session.pendingPatch).length > 0 || Object.keys(session.pendingUiPrefs).length > 0;
}

function clearPendingTimers() {
  clearTimeout(session.saveTimer);
  clearTimeout(mdTimer);
  clearTimeout(fragTimer);
}

function pushUndoSnapshot(beforeWorking) {
  session.undoStack.push(structuredClone(beforeWorking));
  if (session.undoStack.length > 30) session.undoStack.shift();
  session.redoStack = [];
  updateUndoButtons();
}

function updateUndoButtons() {
  const u = $('btnUndo'), r = $('btnRedo');
  if (u) u.disabled = session.undoStack.length === 0;
  if (r) r.disabled = session.redoStack.length === 0;
}

function queueSave(patchObj = {}, uiPrefsObj = null, { immediate = false, recordUndo = true } = {}) {
  const pl = session.payload;
  if (!pl) return;

  const hasContent = patchObj && Object.keys(patchObj).length > 0;
  if (hasContent && recordUndo) {
    pushUndoSnapshot(pl.working);
  }

  if (hasContent) {
    pl.working = applyPatchLocally(pl.working, patchObj);
    // CRITICAL: Re-derive tokens & lift immediately on local state so UI never lags!
    pl.tokens = tokens(pl.working.kit);
    pl.lift = lift(pl.working.kit);
    pl.dirty = true;
    session.pendingProjectId = pl.projectId;
    session.pendingPatch = deepMergePatch(session.pendingPatch, patchObj);
    prewarmedCopy = null;
  }

  if (uiPrefsObj && Object.keys(uiPrefsObj).length > 0) {
    pl.uiPrefs = { ...(pl.uiPrefs || {}), ...uiPrefsObj };
    session.pendingProjectId = pl.projectId;
    session.pendingUiPrefs = { ...session.pendingUiPrefs, ...uiPrefsObj };
  }

  updateTopbar();
  setSaveState('保存中…');

  clearTimeout(session.saveTimer);
  session.saveTimer = setTimeout(() => { flushSaves(); }, immediate ? 10 : 300);
}

async function flushSaves({ force = false } = {}) {
  clearTimeout(session.saveTimer);
  // Wait for any currently in-flight request before dispatching the next batch
  if (session.inFlight) {
    try { await session.inFlight; } catch { /* handled below */ }
  }
  if (!session.payload || !hasPending()) return true;

  const targetId = session.pendingProjectId || session.payload.projectId;
  const targetEpoch = session.epoch;
  const patchToSend = session.pendingPatch;
  const uiPrefsToSend = Object.keys(session.pendingUiPrefs).length ? session.pendingUiPrefs : undefined;
  const expectedHeadRev = session.payload.headRev;
  const expectedDraftSeq = session.payload.draftSeq;
  const mutationId = makeMutationId();

  // Clear pending buffers optimistically; re-merge back on failure!
  session.pendingPatch = {};
  session.pendingUiPrefs = {};

  const run = (async () => {
    try {
      const saveArgs = {
        projectId: targetId,
        patch: patchToSend,
        expectedHeadRev,
        expectedDraftSeq,
        mutationId,
        force,
      };
      if (uiPrefsToSend) saveArgs.uiPrefs = uiPrefsToSend;
      const updated = await callServer('app_save_state', saveArgs);

      // Ignore stale responses if user already switched to a different project
      if (!session.payload || session.payload.projectId !== targetId || session.epoch !== targetEpoch) {
        return true;
      }

      if (updated?.conflict) {
        // Preserve un-applied user patch and show conflict bar instead of clobbering
        session.pendingPatch = deepMergePatch(patchToSend, session.pendingPatch);
        session.conflict = { ...updated.conflict, serverPayload: updated };
        renderConflictBar();
        setSaveState(`版本冲突（服务端已至 v${updated.conflict.actualHeadRev}）`);
        return false;
      }

      if (updated?.working) {
        // Keep any newer edits typed while this request was in flight!
        const newerLocal = session.pendingPatch;
        const newerPrefs = session.pendingUiPrefs;
        session.payload = updated;
        session.conflict = null;
        renderConflictBar();
        if (Object.keys(newerLocal).length > 0) {
          session.payload.working = applyPatchLocally(session.payload.working, newerLocal);
          session.payload.tokens = tokens(session.payload.working.kit);
          session.payload.lift = lift(session.payload.working.kit);
          session.payload.dirty = true;
        }
        if (Object.keys(newerPrefs).length > 0) {
          session.payload.uiPrefs = { ...session.payload.uiPrefs, ...newerPrefs };
        }
        updateTopbar();
        setSaveState(session.payload.dirty ? `草稿已保存 · 基于 v${session.payload.headRev}` : `已同步 v${session.payload.headRev}`);
      }
      return true;
    } catch (err) {
      // Restore un-acknowledged edits back into queue so retry never loses data!
      if (session.payload?.projectId === targetId && session.epoch === targetEpoch) {
        session.pendingPatch = deepMergePatch(patchToSend, session.pendingPatch);
        if (uiPrefsToSend) session.pendingUiPrefs = { ...uiPrefsToSend, ...session.pendingUiPrefs };
        setSaveState(`保存失败（草稿保留在本地）：${err.message}`);
      }
      return false;
    } finally {
      session.inFlight = null;
    }
  })();

  session.inFlight = run;
  const ok = await run;
  // If more edits accumulated while in flight, drain once more
  if (ok && hasPending() && !session.conflict) {
    return flushSaves({ force });
  }
  return ok;
}

function renderConflictBar() {
  const bar = $('conflictBar');
  if (!session.conflict) { bar.hidden = true; return; }
  bar.hidden = false;
  $('conflictMsg').textContent = `服务端已推进至 v${session.conflict.actualHeadRev}（冲突字段：${session.conflict.changedPaths.join('、')}）。`;
}

function hydrateFromServerPayload(data, { resetHistory = false } = {}) {
  if (!data?.working) return;
  const switching = !session.payload || session.payload.projectId !== data.projectId;
  clearPendingTimers();
  session.epoch += 1;
  session.pendingProjectId = data.projectId;
  session.pendingPatch = {};
  session.pendingUiPrefs = {};
  session.conflict = null;
  session.payload = {
    ...data,
    tokens: tokens(data.working.kit),
    lift: lift(data.working.kit),
  };
  if (switching || resetHistory) {
    session.undoStack = [];
    session.redoStack = [];
    cmpRevA = null;
    cmpRevB = data.dirty ? 'working' : data.headRev;
    editingBlk = null;
    prewarmedCopy = null;
  }
  if (data.uiPrefs?.room && ['write', 'press', 'compare'].includes(data.uiPrefs.room)) {
    room = data.uiPrefs.room;
  }
  renderConflictBar();
  updateUndoButtons();
  setSaveState(data.dirty ? `有未归档微调 · 基于 v${data.headRev}` : `当前 v${data.headRev}`);
  renderAll();
}

/* ---------------- Agent Context & Messaging ---------------- */
async function pushContextToAgent(reason = '') {
  if (!hostCaps?.updateModelContext || !session.payload) return false;
  await flushSaves();
  const pl = session.payload;
  const w = pl.working;
  const selFmt = FORMATS.find((f) => f.id === (pl.uiPrefs?.sel || 'story')) || FORMATS[0];
  const resourceUri = pl.dirty
    ? `duplex://projects/${pl.projectId}`
    : `duplex://projects/${pl.projectId}/revisions/${pl.headRev}`;
  const summaryText = [
    `[Duplex 工作台状态] 项目 ${pl.projectId}（${w.label}）· 版本 v${pl.headRev} (seq ${pl.draftSeq})${pl.dirty ? ' + 未归档手动修改' : ''}`,
    `当前焦点：${room} · 画幅：${selFmt.name} (${selFmt.ratio}, 版式 #${(w.variants[selFmt.id] || 0) + 1})`,
    `配色 60/30/10：${w.kit.c60} / ${w.kit.c30} / ${w.kit.c10}（提气 ${pl.lift.score}）· 母题 ${w.kit.grammar} · 字声 ${w.kit.voice}`,
    `海报大字：「${w.headline.replace(/\n/g, ' / ')}」（点睛词：${w.keyword}）· 推文标题：「${w.title}」`,
    reason ? `刚完成操作：${reason}` : '',
  ].filter(Boolean).join('\n');

  try {
    await app.updateModelContext({
      content: [
        {
          type: 'text',
          text: summaryText,
          _meta: {
            'com.google.antigravity/ui': {
              label: `Duplex · ${w.label} · v${pl.headRev}${pl.dirty ? '*' : ''}`,
              description: `${selFmt.name} · ${w.kit.c60}/${w.kit.c30}/${w.kit.c10}`,
            },
          },
        },
        {
          type: 'resource_link',
          uri: resourceUri,
          name: `${pl.projectId}-v${pl.headRev}.json`,
          title: `${w.label} (${pl.dirty ? `v${pl.headRev} 草稿` : `v${pl.headRev}`})`,
          mimeType: 'application/json',
        },
      ],
    });
    toast('已将当前精确版本上下文附加到下一条对话');
    return true;
  } catch (err) {
    toast(`上下文同步失败：${err.message}`);
    return false;
  }
}

async function askAgent(intentPrompt) {
  if (!hostCaps?.message || !session.payload) return;
  const saved = await flushSaves();
  if (!saved) { toast('存在未解决的版本冲突，请先处理冲突再协作'); return; }
  await pushContextToAgent('发起协作指令');
  const pl = session.payload;
  const fullPrompt = `${intentPrompt}\n（目标项目：${pl.projectId}，当前版本 v${pl.headRev}；完成后请调用 iterate_project 提交新版本并调用 open_workbench 刷新工作台。）`;
  try {
    const res = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: fullPrompt }] });
    if (res?.isError) {
      toast('宿主拒绝了自动发送消息，请直接在对话框输入你的修改想法');
    } else {
      toast('已发送协作指令给 Agent，新版本生成后将自动同步');
    }
  } catch (err) {
    toast(`发送失败：${err.message}`);
  }
}

async function openLocalFileInHost(fileUri) {
  if (!fileUri) return;
  try {
    const res = await app.request(
      { method: 'com.google.antigravity/toggle-aux-pane', params: { tabType: 'fileView', uri: fileUri } },
      anyObjectSchema,
    );
    if (res?.isError) toast(`已保存至：${decodeURIComponent(fileUri.replace(/^file:\/\//, ''))}`);
  } catch {
    toast(`已保存至：${decodeURIComponent(fileUri.replace(/^file:\/\//, ''))}`);
  }
}

/* ---------------- Pre-warmed WeChat Rich Copy (Preserves User Gesture) ---------------- */
async function buildWeChatCopyBundle() {
  const pl = session.payload;
  if (!pl) return null;
  const w = pl.working;
  const t = tokens(w.kit);
  const hydrated = hydrateSceneAssets(w);
  const logo = await getLogoAnalysis(w.logo);
  const logoImg = logo?.maskUrl ? await tintLogo(logo.maskUrl, t.on30, 44) : null;
  const stripImg = await rasterizeSvgToPng(buildOpeningStripSvg(t, w.kit), 780, 264, t.c30);
  const ty = w.typography || { size: 16, lh: 1.85 };
  return compileArticle(hydrated, t, w.kit, { size: ty.size, lh: ty.lh, logoImg, stripImg, forExport: true });
}

function scheduleCopyPrewarm() {
  clearTimeout(copyWarmTimer);
  copyWarmTimer = setTimeout(async () => {
    try {
      const bundle = await buildWeChatCopyBundle();
      if (bundle) prewarmedCopy = { seq: session.payload?.draftSeq, bundle };
    } catch { /* ignore */ }
  }, 450);
}

async function copyCurrentWeChat() {
  const compiled = (prewarmedCopy?.seq === session.payload?.draftSeq && prewarmedCopy?.bundle)
    ? prewarmedCopy.bundle
    : await buildWeChatCopyBundle();
  if (!compiled) return;

  if (navigator.clipboard && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([compiled.html], { type: 'text/html' }),
        'text/plain': new Blob([compiled.plainText], { type: 'text/plain' }),
      })]);
      toast(`已复制纯内联推文 HTML（含 ${compiled.images.length} 张 PNG 位图）`);
      return;
    } catch { /* fall through */ }
  }

  const box = document.createElement('div');
  box.contentEditable = 'true';
  box.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
  box.innerHTML = compiled.html;
  document.body.appendChild(box);
  const range = document.createRange();
  range.selectNodeContents(box);
  const sel = window.getSelection();
  sel.removeAllRanges(); sel.addRange(range);
  const ok = document.execCommand('copy');
  sel.removeAllRanges(); box.remove();
  if (ok) {
    toast('已复制到剪贴板，请直接粘贴至公众号后台');
  } else {
    toast('当前沙箱拦截了剪贴板写入，正在为你导出离线一键复制页…');
    runPackExport(null);
  }
}

/* ---------------- Topbar & Views Rendering ---------------- */
function updateTopbar() {
  const pl = session.payload;
  if (!pl) return;
  document.body.className = `mode-${room}`;

  const sel = $('projSelect');
  sel.innerHTML = (pl.projects || []).map(
    (p) => `<option value="${esc(p.id)}"${p.id === pl.projectId ? ' selected' : ''}>${esc(p.label)} (v${p.headRev})</option>`,
  ).join('') + '<option value="__new__">+ 新建空白活动…</option>';

  document.querySelectorAll('#roomNav button').forEach((b) => b.classList.toggle('on', b.dataset.room === room));

  const pill = $('revPill');
  pill.classList.toggle('dirty', Boolean(pl.dirty));
  pill.innerHTML = `<i class="dot"></i>v${pl.headRev}${pl.dirty ? ' · 未归档' : ''}${pl.pinnedRev ? ` · 定稿v${pl.pinnedRev}` : ''}`;

  $('btnCommit').textContent = `存为 v${pl.headRev + 1}`;
  $('btnPrimary').textContent = room === 'write'
    ? '复制到公众号'
    : (pl.pinnedRev ? `导出定稿 v${pl.pinnedRev}` : '导出宣传包');

  const canCtx = Boolean(hostCaps?.updateModelContext);
  const canMsg = Boolean(hostCaps?.message);
  $('btnSyncCtx').hidden = !canCtx;
  document.querySelectorAll('[data-ask]').forEach((b) => { b.hidden = !canMsg; });
  $('agentStrip').hidden = !canCtx && !canMsg;
}

async function renderPress() {
  const pl = session.payload;
  const w = pl.working;
  // Always derive fresh tokens from current kit (zero lag!)
  const t = tokens(w.kit);
  const hydrated = hydrateSceneAssets(w);
  const logo = await getLogoAnalysis(w.logo);

  const lt = $('logoTint');
  if (logo?.maskUrl) {
    lt.style.webkitMaskImage = lt.style.maskImage = `url('${logo.maskUrl}')`;
    lt.style.width = `${Math.min(185, Math.max(36, Math.round(26 * (logo.aspect || 3))))}px`;
  } else {
    lt.style.webkitMaskImage = lt.style.maskImage = 'none';
  }
  const gName = GRAMMARS.find((g) => g.id === logo?.grammar)?.name || '圆弧';
  $('logoNote').innerHTML = logo?.seedHex
    ? `<span class="sw" style="background:${logo.seedHex}"></span>种子色 ${logo.seedHex} · 建议「${gName}」`
    : (w.logo ? `单色 Logo · 建议「${gName}」` : '暂未上传 Logo，点击右侧上传');

  const seg = (pct, hex, ink, n, key) =>
    `<label style="width:${pct}%;background:${hex};color:${ink}"><span><b>${n}</b>${pct >= 30 ? hex : ''}</span><input type="color" value="${hex}" data-c="${key}"></label>`;
  $('ratio').innerHTML = seg(60, t.c60, t.on60, '60', 'c60') + seg(30, t.c30, t.on30, '30', 'c30') + seg(10, t.c10, t.on10, '10', 'c10');

  const L = lift(w.kit);
  $('lift').innerHTML = `提气<b>${L.score}</b>`;
  $('liftNotes').innerHTML = L.notes.length
    ? L.notes.map((n) => `<li>${esc(n)}</li>`).join('')
    : '<li class="ok">三色明度与色相拉开，10% 能点亮画面</li>';

  const seed = logo?.seedHex || w.kit.c30;
  const props = proposals(seed);
  $('props').innerHTML = props.map((p) => {
    const m = motif({ grammar: w.kit.grammar, w: 300, h: 400, c30: p.c30, c10: p.c10, anchor: 'bl', seed: w.kit.seed });
    const on = p.c60 === w.kit.c60 && p.c30 === w.kit.c30 && p.c10 === w.kit.c10;
    return `<button type="button" class="prop${on ? ' on' : ''}" data-p='${JSON.stringify({ c60: p.c60, c30: p.c30, c10: p.c10 })}'>
      <span class="thumb" style="background:${p.c60}">${m.svg}</span><span>${p.name}<em>${p.lift.score}</em></span></button>`;
  }).join('');

  $('grams').innerHTML = GRAMMARS.map((g) => {
    const m = motif({ grammar: g.id, w: 100, h: 100, c30: 'currentColor', c10: t.c10, anchor: 'center', seed: w.kit.seed });
    return `<button type="button" class="gram${g.id === w.kit.grammar ? ' on' : ''}" data-g="${g.id}" title="${g.hint}">${m.svg}<span>${g.name}</span></button>`;
  }).join('');

  $('voices').innerHTML = Object.entries(VOICES).map(([id, v]) => `<button type="button" class="voice${id === w.kit.voice ? ' on' : ''}" data-v="${id}">
    <b style="font-family:${v.display};font-weight:${v.weight}">字A</b><span>${v.name}</span></button>`).join('');

  const wall = $('wall');
  const narrow = window.innerWidth <= 760 || wall.clientWidth < 500;
  const W = Math.max(240, wall.clientWidth - (narrow ? 28 : 52));
  const gap = 24;
  const H = Math.min(500, (W - gap * 2) / 2.3125);
  const rowW = 2.3125 * H + gap * 2;
  const selFmt = pl.uiPrefs?.sel || 'story';
  const showGuide = pl.uiPrefs?.guide !== false;

  const board = (f, dispW) => {
    const k = dispW / f.w;
    const v = w.variants[f.id] || 0;
    const n = variantCount(f.id);
    return `<div class="board${selFmt === f.id ? ' on' : ''}" data-f="${f.id}" style="width:${Math.round(f.w * k)}px">
      <div class="frame" data-open="${f.id}" style="width:${Math.round(f.w * k)}px;height:${Math.round(f.h * k)}px" title="双击 1:1 细看">
        <div style="transform:scale(${k})">${renderPoster(f.id, v, hydrated, t, w.kit, logo, { guide: showGuide })}</div>
      </div>
      <div class="cap">
        <span class="t">${f.name}<em>${f.ratio} · ${variantName(f.id, v)}</em></span>
        <span class="cap-acts">
          <span class="vsw"><button type="button" data-step="-1" data-f="${f.id}">‹</button>${v + 1}/${n}<button type="button" data-step="1" data-f="${f.id}">›</button></span>
          <button type="button" class="cap-btn" data-zoom="${f.id}">细看</button>
        </span>
      </div>
    </div>`;
  };

  const [story, xhs, square, banner] = FORMATS;
  if (narrow || H < 220) {
    const mh = 256;
    wall.innerHTML = `<div class="row strip">${board(story, mh * 0.5625)}${board(xhs, mh * 0.75)}${board(square, mh)}${board(banner, Math.min(340, W))}</div>`;
  } else {
    wall.innerHTML = `<div class="row">${board(story, H * 0.5625)}${board(xhs, H * 0.75)}${board(square, H)}</div>
    <div class="row">${board(banner, rowW)}</div>`;
  }

  const setVal = (id, val) => { const el = $(id); if (el && document.activeElement !== el) el.value = val || ''; };
  setVal('fHeadline', w.headline);
  setVal('fKeyword', w.keyword);
  setVal('fKicker', w.kicker);
  setVal('fDate', w.date.md);
  setVal('fWeekday', w.date.weekday);
  setVal('fTime', w.date.time);
  setVal('fPlace', w.place);
  setVal('fCta', w.cta);
  const qrEl = $('qrThumb');
  if (hydrated.qr) { qrEl.src = hydrated.qr; qrEl.hidden = false; }
  else { qrEl.hidden = true; }

  if (lbFormat) renderLightbox(hydrated, t, w, logo);
}

function renderLightbox(hydrated, t, w, logo) {
  const lb = $('lightbox');
  if (!lbFormat) { lb.hidden = true; return; }
  clearToast();
  lb.hidden = false;
  const F = FORMATS.find((x) => x.id === lbFormat);
  const v = w.variants[F.id] || 0;
  $('lbTitle').textContent = `${F.name} · ${F.ratio} · ${F.out} · ${v + 1}/${variantCount(F.id)} ${variantName(F.id, v)}`;
  const stage = $('lbStage');
  const maxW = Math.max(260, stage.clientWidth - 28);
  const maxH = Math.max(260, stage.clientHeight - 28);
  const k = Math.min(1.05, maxW / F.w, maxH / F.h);
  stage.innerHTML = `<div class="lb-frame" style="width:${Math.round(F.w * k)}px;height:${Math.round(F.h * k)}px">
    <div style="transform:scale(${k})">${renderPoster(F.id, v, hydrated, t, w.kit, logo, { guide: session.payload?.uiPrefs?.guide !== false })}</div>
  </div>`;
}

async function renderWrite() {
  const pl = session.payload;
  const w = pl.working;
  const t = tokens(w.kit);
  const hydrated = hydrateSceneAssets(w);
  const logo = await getLogoAnalysis(w.logo);
  const logoImg = logo?.maskUrl ? await tintLogo(logo.maskUrl, t.on30, 40) : null;
  const ty = w.typography || { size: 16, lh: 1.85 };
  const font = pl.uiPrefs?.font || 'ios';
  const out = compileArticle(hydrated, t, w.kit, { size: ty.size, lh: ty.lh, logoImg, forExport: false });

  const isMd = writeMode === 'markdown';
  $('phone').hidden = isMd;
  $('mdBox').hidden = !isMd;
  $('deskHead').classList.toggle('wide', isMd);
  $('fontSim').hidden = isMd;

  document.querySelectorAll('#fontSim button').forEach((b) => b.classList.toggle('on', b.dataset.font === font));
  document.querySelectorAll('#editMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === writeMode));
  document.querySelectorAll('#segSize button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === Number(ty.size)));
  document.querySelectorAll('#segLh button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === Number(ty.lh)));

  if (document.activeElement !== $('wxTitle')) $('wxTitle').textContent = w.title;
  if (document.activeElement !== $('wxOrg')) $('wxOrg').textContent = w.org;
  const [mm, dd] = String(w.date.md || '01.01').split('.');
  $('wxDate').textContent = `${w.date.y}年${Number(mm) || 1}月${Number(dd) || 1}日`;
  $('phone').classList.toggle('android', font === 'android');

  if (isMd) {
    if (document.activeElement !== $('mdTitle')) $('mdTitle').value = w.title;
    if (document.activeElement !== $('mdArea')) $('mdArea').value = blocksToMarkdown(w.article);
  } else {
    $('page').innerHTML = out.html;
    mountBlockEditor(w);
  }

  $('toc').innerHTML = out.h2.length
    ? out.h2.map((h) => `<li data-jump="${h.idx}"><em>${h.num}</em><span>${esc(h.text)}</span></li>`).join('')
    : '<li class="note">暂无章节标题</li>';

  const sw = (bg, ink, n) => `<i style="background:${bg};color:${ink}">${n}</i>`;
  $('placement').innerHTML = `
    <li>${sw(t.c60, t.on60, '60')}<div><b>活动信息 · 阅读纸</b><span>${t.c60} → ${t.paper}</span></div></li>
    <li>${sw(t.c30, t.on30, '30')}<div><b>开篇与报名块</b><span>${t.c30}</span></div></li>
    <li>${sw(t.c10, t.on10, '10')}<div><b>章节记号 · 报名标</b><span>${t.c10}</span></div></li>`;

  $('checks').innerHTML = out.checks.map(([label, ok]) => `<li class="${ok ? '' : 'bad'}">${label}</li>`).join('');
  scheduleCopyPrewarm();
}

function mountBlockEditor(w) {
  if (editingBlk === null) return;
  const sel = editingBlk === 'opening' ? '[data-blk="opening"]' : `[data-blk="${editingBlk}"]`;
  const host = $('page').querySelector(sel);
  if (!host) { editingBlk = null; return; }
  host.classList.add('editing');
  const isOpen = editingBlk === 'opening';
  const b = isOpen ? { t: 'opening' } : w.article[editingBlk];
  if (!b) return;

  let fields = '';
  if (isOpen) {
    fields = `<label class="ed-fld"><span>开篇小标</span><input data-wf="kicker" value="${esc(w.kicker)}"/></label>
      <label class="ed-fld"><span>开篇导语</span><textarea rows="3" data-wf="hook">${esc(w.hook)}</textarea></label>`;
  } else if (b.t === 'p' || b.t === 'h2' || b.t === 'h3' || b.t === 'code') {
    fields = `<label class="ed-fld"><span>内容（支持 **加粗** / ==高亮==）</span><textarea rows="3" data-bf="x">${esc(b.x || '')}</textarea></label>`;
  } else if (b.t === 'quote') {
    fields = `<label class="ed-fld"><span>引文</span><textarea rows="2" data-bf="x">${esc(b.x || '')}</textarea></label>
      <label class="ed-fld"><span>出处</span><input data-bf="by" value="${esc(b.by || '')}"/></label>`;
  } else if (b.t === 'list') {
    fields = `<label class="ed-fld"><span>每行一条要点</span><textarea rows="4" data-bf="items">${esc((b.items || []).join('\n'))}</textarea></label>`;
  } else if (b.t === 'metrics') {
    fields = `<label class="ed-fld"><span>数值 | 说明（每行一项）</span><textarea rows="3" data-bf="metrics">${esc((b.items || []).map((it) => `${it.v} | ${it.l}`).join('\n'))}</textarea></label>`;
  } else if (b.t === 'callout') {
    fields = `<label class="ed-fld"><span>标题</span><input data-bf="title" value="${esc(b.title || '')}"/></label>
      <label class="ed-fld"><span>内容</span><textarea rows="3" data-bf="x">${esc(b.x || '')}</textarea></label>`;
  } else if (b.t === 'facts') {
    fields = `<div class="ed-grid">
      <label class="ed-fld"><span>月.日</span><input data-wdf="md" value="${esc(w.date.md)}"/></label>
      <label class="ed-fld"><span>星期</span><input data-wdf="weekday" value="${esc(w.date.weekday)}"/></label>
      <label class="ed-fld"><span>时间</span><input data-wdf="time" value="${esc(w.date.time)}"/></label>
      <label class="ed-fld"><span>地点</span><input data-wf="place" value="${esc(w.place)}"/></label>
    </div>`;
  } else if (b.t === 'cta') {
    fields = `<label class="ed-fld"><span>行动号召</span><input data-wf="cta" value="${esc(w.cta)}"/></label>`;
  } else if (b.t === 'people') {
    fields = `<label class="ed-fld"><span>每行一位：姓名 | 身份</span><textarea rows="3" data-wf="people">${esc((w.people || []).map((p) => `${p.name} | ${p.role}`).join('\n'))}</textarea></label>`;
  }

  const controls = isOpen
    ? '<button type="button" class="done" data-ed="done">完成</button>'
    : '<button type="button" data-ed="up">↑</button><button type="button" data-ed="down">↓</button><button type="button" data-ed="del">删</button><button type="button" class="done" data-ed="done">完成</button>';

  const wrap = document.createElement('div');
  wrap.className = 'blk-ed';
  wrap.dataset.edWrap = '1';
  wrap.innerHTML = `<div class="blk-ed-top"><span class="blk-ed-tag">${esc(BLOCK_LABELS[b.t] || b.t)}</span><div class="blk-ed-acts">${controls}</div></div>${fields}`;
  host.appendChild(wrap);
}

async function renderCompare() {
  await flushSaves();
  const pl = session.payload;
  const revs = pl.revisions || [];

  // Smart default: compare previous revision vs latest/working (never stuck at v1!)
  const latestRev = revs[revs.length - 1]?.rev || 1;
  const prevRev = revs[Math.max(0, revs.length - 2)]?.rev || latestRev;
  if (cmpRevA === null || !revs.some((r) => r.rev === cmpRevA)) {
    cmpRevA = pl.dirty ? latestRev : prevRev;
  }
  if (cmpRevB !== 'working' && !revs.some((r) => r.rev === cmpRevB)) {
    cmpRevB = pl.dirty ? 'working' : latestRev;
  }

  $('revRail').innerHTML = [...revs].reverse().map((r) => `
    <div class="rev-item${cmpRevA === r.rev || cmpRevB === r.rev ? ' active' : ''}" data-rev-card="${r.rev}">
      <div class="rev-head">
        <span class="rev-badge">v${r.rev}${r.restoredFrom ? ` ↺v${r.restoredFrom}` : ''}</span>
        <div>
          ${r.pinned ? '<span class="rev-author pin">定稿</span>' : ''}
          <span class="rev-author">${r.author === 'agent' ? 'Agent' : (r.author === 'system' ? '预设' : '我')}</span>
        </div>
      </div>
      <div class="rev-note">${esc(r.note)}</div>
      <div class="rev-swatches">
        <span class="rev-bar"><i style="width:60%;background:${r.kit.c60}"></i><i style="width:30%;background:${r.kit.c30}"></i><i style="width:10%;background:${r.kit.c10}"></i></span>
        <span class="note">提气 ${r.liftScore} · ${esc(r.kit.grammar)}</span>
      </div>
      <div class="rev-acts">
        <button type="button" class="btn ghost xs" data-restore="${r.rev}">回滚</button>
        <button type="button" class="btn ghost xs" data-pin="${r.pinned ? 'clear' : r.rev}">${r.pinned ? '取消定稿' : '设为定稿'}</button>
        <button type="button" class="btn ghost xs" data-export-rev="${r.rev}">导出</button>
      </div>
    </div>`).join('');

  const revOpts = revs.map((r) => `<option value="${r.rev}">v${r.rev} · ${esc(r.note.slice(0, 14))}</option>`).join('');
  $('cmpSelA').innerHTML = revOpts;
  $('cmpSelA').value = String(cmpRevA);
  $('cmpSelB').innerHTML = `<option value="working">当前草稿${pl.dirty ? ' (未归档)' : ''}</option>${revOpts}`;
  $('cmpSelB').value = String(cmpRevB);
  $('cmpFmt').innerHTML = FORMATS.map((f) => `<option value="${f.id}"${f.id === cmpFormat ? ' selected' : ''}>${f.name} (${f.ratio})</option>`).join('')
    + `<option value="article"${cmpFormat === 'article' ? ' selected' : ''}>公众号长文 (390px)</option>`;

  // Selective adoption chips for Version A ("混搭历史版本")
  const varChip = cmpFormat !== 'article'
    ? `<button type="button" class="btn ghost xs" data-adopt="variant:${cmpFormat}">仅采用此画幅版式</button>`
    : '';
  $('adoptBar').innerHTML = `<span>从 <b>v${cmpRevA}</b> 选择性采用到当前草稿：</span>
    <button type="button" class="btn ghost xs" data-adopt="colors">仅采用配色</button>
    <button type="button" class="btn ghost xs" data-adopt="motif">仅采用母题与字声</button>
    ${varChip}
    <button type="button" class="btn ghost xs" data-adopt="article">仅采用推文正文</button>
    <button type="button" class="btn ghost xs" data-adopt="facts">仅采用活动信息</button>`;

  try {
    cmpData = await callServer('app_compare_revisions', {
      projectId: pl.projectId,
      revA: Number(cmpRevA),
      revB: cmpRevB === 'working' ? 'working' : Number(cmpRevB),
    });
  } catch (err) {
    $('cmpBoards').innerHTML = `<p class="note">${esc(err.message)}</p>`;
    return;
  }

  await ensureAssetsResolved([cmpData.revA.snapshot, cmpData.revB.snapshot]);

  if (cmpFormat === 'article') {
    const renderArticleCard = async (item, tag) => {
      const hydrated = hydrateSceneAssets(item.snapshot);
      const logo = await getLogoAnalysis(item.snapshot.logo);
      const logoImg = logo?.maskUrl ? await tintLogo(logo.maskUrl, item.tokens.on30, 36) : null;
      const ty = item.snapshot.typography || { size: 16, lh: 1.85 };
      const compiled = compileArticle(hydrated, item.tokens, item.snapshot.kit, { size: ty.size, lh: ty.lh, logoImg, forExport: true });
      return `<div class="cmp-card">
        <div class="cmp-card-head"><b>${tag} · ${item.rev === 'working' ? '当前草稿' : `v${item.rev}`}</b><span>${esc(item.note)}</span></div>
        <div class="cmp-article-wrap">${compiled.html}</div>
      </div>`;
    };
    const [cA, cB] = await Promise.all([renderArticleCard(cmpData.revA, 'A'), renderArticleCard(cmpData.revB, 'B')]);
    $('cmpBoards').innerHTML = cA + cB;
  } else {
    const F = FORMATS.find((f) => f.id === cmpFormat) || FORMATS[0];
    const stageW = Math.max(250, ($('cmpStage').clientWidth - 76) / (window.innerWidth <= 760 ? 1 : 2));
    const k = Math.min(stageW / F.w, 420 / F.h);
    const renderCard = async (item, tag) => {
      const hydrated = hydrateSceneAssets(item.snapshot);
      const logo = await getLogoAnalysis(item.snapshot.logo);
      const v = item.snapshot.variants?.[F.id] || 0;
      const html = renderPoster(F.id, v, hydrated, item.tokens, item.snapshot.kit, logo, { guide: false });
      return `<div class="cmp-card">
        <div class="cmp-card-head"><b>${tag} · ${item.rev === 'working' ? '当前草稿' : `v${item.rev}`}</b><span>${esc(item.note)}</span></div>
        <div class="cmp-frame" style="width:${Math.round(F.w * k)}px;height:${Math.round(F.h * k)}px">
          <div style="transform:scale(${k})">${html}</div>
        </div>
      </div>`;
    };
    const [cardA, cardB] = await Promise.all([renderCard(cmpData.revA, 'A'), renderCard(cmpData.revB, 'B')]);
    $('cmpBoards').innerHTML = cardA + cardB;
  }

  const { changes, liftA, liftB, liftDelta } = cmpData.diff;
  const liftRow = `<li><span class="k">提气指数</span><span class="from">${liftA}</span><span class="to">${liftB} (${liftDelta >= 0 ? `+${liftDelta}` : liftDelta})</span></li>`;
  $('diffList').innerHTML = changes.length
    ? liftRow + changes.map((c) => `<li><span class="k">${esc(c.field)}</span><span class="from">${esc(c.from)}</span><span class="to">${esc(c.to)}</span></li>`).join('')
    : `${liftRow}<li><span class="k">差异</span><span class="from">—</span><span class="to">两个版本所有内容与视觉参数完全一致</span></li>`;
}

function renderExportTray() {
  const tray = $('exportTray');
  if (!lastExport) { tray.hidden = true; return; }
  tray.hidden = false;
  const warnText = lastExport.warnings?.length ? ` · ⚠ ${lastExport.warnings[0]}` : '';
  tray.innerHTML = `<b>已导出 (${esc(lastExport.revTag)})</b>
    <button type="button" class="btn ghost xs" data-open-uri="${esc(lastExport.copyHelperUri)}">公众号复制页</button>
    ${(lastExport.posterUris || []).map((p) => `<button type="button" class="btn ghost xs" data-open-uri="${esc(p.uri)}">${esc(p.name)} PNG</button>`).join('')}
    <span class="note" style="margin-left:auto">${esc(lastExport.outDir)}${esc(warnText)}</span>`;
}

async function renderAll() {
  if (!session.payload) return;
  updateTopbar();
  $('viewPress').hidden = room !== 'press';
  $('viewWrite').hidden = room !== 'write';
  $('viewCompare').hidden = room !== 'compare';

  await ensureAssetsResolved([session.payload.working]);
  if (room === 'press') await renderPress();
  else if (room === 'write') await renderWrite();
  else await renderCompare();
  renderExportTray();
}

async function runPackExport(specificRev = null) {
  const btn = $('btnPrimary');
  btn.disabled = true;
  const prev = btn.textContent;
  btn.textContent = '渲染导出中…';
  try {
    await flushSaves();
    const pl = session.payload;
    const targetRev = specificRev ?? (pl.pinnedRev && !pl.dirty ? pl.pinnedRev : null);
    const res = await callServer('export_project_pack', {
      projectId: pl.projectId,
      ...(targetRev ? { rev: Number(targetRev) } : {}),
    });
    lastExport = res;
    renderExportTray();
    toast(res.warnings?.length ? `导出完成（提醒：${res.warnings[0]}）` : '导出完成：4 张 2× 高清海报 PNG + 公众号复制页已就绪');
  } catch (err) {
    toast(`导出失败：${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = prev;
  }
}

/* ---------------- Undo / Redo ---------------- */
function performUndo() {
  if (!session.payload || !session.undoStack.length) return;
  const prev = session.undoStack.pop();
  session.redoStack.push(structuredClone(session.payload.working));
  updateUndoButtons();
  queueSave(prev, null, { immediate: true, recordUndo: false });
  renderAll();
  toast('已撤销上一步微调');
}

function performRedo() {
  if (!session.payload || !session.redoStack.length) return;
  const next = session.redoStack.pop();
  session.undoStack.push(structuredClone(session.payload.working));
  updateUndoButtons();
  queueSave(next, null, { immediate: true, recordUndo: false });
  renderAll();
  toast('已重做修改');
}

/* ---------------- Events ---------------- */
function bindEvents() {
  const insertBtns = BLOCK_CATALOG.map((b) => `<button type="button" data-insert="${b.t}">${esc(b.label)}</button>`).join('');
  $('inserts').innerHTML = insertBtns;
  $('mobileInserts').innerHTML = insertBtns;

  $('roomNav').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-room]');
    if (!b || b.dataset.room === room) return;
    clearToast();
    editingBlk = null;
    room = b.dataset.room;
    queueSave({}, { room }, { recordUndo: false });
    renderAll();
  });

  $('projSelect').addEventListener('change', async (e) => {
    const val = e.target.value;
    clearPendingTimers();
    await flushSaves();
    editingBlk = null;
    lastExport = null;
    try {
      const next = val === '__new__'
        ? await callServer('app_create_project', { label: '新活动' })
        : await callServer('app_get_project', { projectId: val });
      if (next) hydrateFromServerPayload(next, { resetHistory: true });
    } catch (err) {
      toast(`切换项目失败：${err.message}`);
    }
  });

  $('btnUndo').addEventListener('click', performUndo);
  $('btnRedo').addEventListener('click', performRedo);

  // In-app <dialog> for committing snapshots (replaces blocked window.prompt!)
  $('btnCommit').addEventListener('click', async () => {
    if (!session.payload) return;
    const saved = await flushSaves();
    if (!saved) { toast('草稿尚未保存成功，请先处理冲突或重试后再归档'); return; }
    const dlg = $('commitDialog');
    $('commitTitle').textContent = `归档版本快照 v${session.payload.headRev + 1}`;
    $('commitNote').value = '';
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    $('commitNote').focus();
  });

  $('commitCancel').addEventListener('click', () => {
    const dlg = $('commitDialog');
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
  });

  $('commitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const dlg = $('commitDialog');
    const note = $('commitNote').value.trim();
    if (typeof dlg.close === 'function') dlg.close();
    else dlg.removeAttribute('open');
    try {
      const updated = await callServer('app_commit_revision', { projectId: session.payload.projectId, note });
      if (updated) {
        hydrateFromServerPayload(updated);
        toast(`已归档为版本 v${updated.headRev}`);
      }
    } catch (err) {
      toast(`归档失败：${err.message}`);
    }
  });

  // Conflict resolution buttons
  $('btnConflictReload').addEventListener('click', () => {
    if (session.conflict?.serverPayload) {
      hydrateFromServerPayload(session.conflict.serverPayload);
      toast('已载入服务端最新版本');
    }
  });
  $('btnConflictForce').addEventListener('click', async () => {
    session.conflict = null;
    renderConflictBar();
    await flushSaves({ force: true });
    toast('已将本地改动覆盖同步至服务端');
  });

  $('btnPrimary').addEventListener('click', () => {
    if (room === 'write') copyCurrentWeChat();
    else runPackExport(null);
  });

  $('revPill').addEventListener('click', () => {
    room = 'compare';
    renderAll();
  });

  $('btnSyncCtx').addEventListener('click', () => pushContextToAgent('手动同步工作台状态'));
  $('agentStrip').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-ask]');
    if (b) askAgent(b.dataset.ask);
  });

  // Press room interactions
  $('viewPress').addEventListener('click', (e) => {
    const b = e.target.closest('button, .board');
    if (!b || !session.payload) return;
    if (b.dataset.p) { queueSave({ kit: JSON.parse(b.dataset.p) }); renderPress(); }
    else if (b.dataset.g) { queueSave({ kit: { grammar: b.dataset.g } }); renderPress(); }
    else if (b.dataset.v) { queueSave({ kit: { voice: b.dataset.v } }); renderPress(); }
    else if (b.id === 'reseed') { queueSave({ kit: { seed: Math.floor(Math.random() * 999) + 1 } }); renderPress(); }
    else if (b.id === 'btnSwap6030') { queueSave({ kit: swapPolarity(session.payload.working.kit) }); renderPress(); toast('已反转 60 ↔ 30'); }
    else if (b.dataset.step) {
      const f = b.dataset.f, n = variantCount(f);
      const cur = session.payload.working.variants[f] || 0;
      queueSave({ variants: { [f]: (cur + Number(b.dataset.step) + n) % n } }, { sel: f });
      renderPress();
    } else if (b.dataset.zoom) {
      lbFormat = b.dataset.zoom;
      queueSave({}, { sel: lbFormat }, { recordUndo: false });
      renderPress();
    } else if (b.classList.contains('board')) {
      queueSave({}, { sel: b.dataset.f }, { recordUndo: false });
      renderPress();
    }
  });

  $('wall').addEventListener('dblclick', (e) => {
    const fr = e.target.closest('.frame[data-open]');
    if (!fr) return;
    lbFormat = fr.dataset.open;
    renderPress();
  });

  $('ratio').addEventListener('input', (e) => {
    if (e.target.dataset.c) {
      queueSave({ kit: { [e.target.dataset.c]: e.target.value.toUpperCase() } });
      renderPress();
    }
  });

  $('logoFile').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fr = new FileReader();
    fr.onload = async () => {
      const dataUri = String(fr.result);
      try {
        const up = await callServer('app_upload_asset', { dataUri });
        assetCache.set(up.assetRef, dataUri);
        const info = await getLogoAnalysis(up.assetRef);
        const best = proposals(info.seedHex).sort((a, b) => b.lift.score - a.lift.score)[0];
        queueSave({
          logo: up.assetRef,
          kit: { c60: best.c60, c30: best.c30, c10: best.c10, grammar: info.grammar || 'arc' },
        }, null, { immediate: true });
        renderAll();
        toast(`已适配新 Logo（${info.seedHex || '单色'} · ${best.name}）`);
      } catch (err) {
        toast(`Logo 上传失败：${err.message}`);
      } finally {
        e.target.value = '';
      }
    };
    fr.readAsDataURL(file);
  });

  $('qrFile').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fr = new FileReader();
    fr.onload = async () => {
      const dataUri = String(fr.result);
      try {
        const up = await callServer('app_upload_asset', { dataUri });
        assetCache.set(up.assetRef, dataUri);
        queueSave({ qr: up.assetRef }, null, { immediate: true });
        renderAll();
        toast('已替换二维码并同步至写作室');
      } catch (err) {
        toast(`二维码上传失败：${err.message}`);
      } finally {
        e.target.value = '';
      }
    };
    fr.readAsDataURL(file);
  });

  const FMAP = { fHeadline: 'headline', fKeyword: 'keyword', fKicker: 'kicker', fPlace: 'place', fCta: 'cta' };
  const DMAP = { fDate: 'md', fWeekday: 'weekday', fTime: 'time' };
  document.querySelector('.frags').addEventListener('input', (e) => {
    const id = e.target.id;
    if (FMAP[id]) queueSave({ [FMAP[id]]: e.target.value });
    else if (DMAP[id]) queueSave({ date: { [DMAP[id]]: e.target.value } });
    clearTimeout(fragTimer);
    fragTimer = setTimeout(() => renderPress(), 90);
  });

  // Writing Room interactions
  $('wxTitle').addEventListener('input', () => queueSave({ title: $('wxTitle').textContent.trim() }));
  $('wxOrg').addEventListener('input', () => queueSave({ org: $('wxOrg').textContent.trim() }));
  $('mdTitle').addEventListener('input', () => queueSave({ title: $('mdTitle').value.trim() }));
  $('mdArea').addEventListener('input', () => {
    const startEpoch = session.epoch;
    clearTimeout(mdTimer);
    mdTimer = setTimeout(() => {
      if (session.epoch !== startEpoch) return;
      queueSave({ article: markdownToBlocks($('mdArea').value) });
    }, 180);
  });

  $('viewWrite').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) {
      if (b.dataset.font) { queueSave({}, { font: b.dataset.font }, { recordUndo: false }); renderWrite(); return; }
      if (b.dataset.mode) { editingBlk = null; writeMode = b.dataset.mode; renderWrite(); return; }
      if (b.closest('#segSize')) { queueSave({ typography: { size: Number(b.dataset.v) } }); renderWrite(); return; }
      if (b.closest('#segLh')) { queueSave({ typography: { lh: Number(b.dataset.v) } }); renderWrite(); return; }
      if (b.dataset.insert) {
        const def = BLOCK_CATALOG.find((x) => x.t === b.dataset.insert);
        if (!def) return;
        const list = session.payload.working.article.map((x) => structuredClone(x));
        const pos = typeof editingBlk === 'number' ? editingBlk + 1 : Math.max(0, list.findIndex((x) => x.t === 'people' || x.t === 'cta'));
        const idx = pos < 0 ? list.length : pos;
        list.splice(idx, 0, def.make());
        editingBlk = idx;
        queueSave({ article: list });
        renderWrite();
        return;
      }
      if (b.dataset.ed) {
        const act = b.dataset.ed;
        if (act === 'done') { editingBlk = null; renderWrite(); return; }
        if (typeof editingBlk === 'number') {
          const list = session.payload.working.article.map((x) => structuredClone(x));
          if (act === 'up' && editingBlk > 0) { [list[editingBlk - 1], list[editingBlk]] = [list[editingBlk], list[editingBlk - 1]]; editingBlk -= 1; }
          else if (act === 'down' && editingBlk < list.length - 1) { [list[editingBlk + 1], list[editingBlk]] = [list[editingBlk], list[editingBlk + 1]]; editingBlk += 1; }
          else if (act === 'del') { list.splice(editingBlk, 1); editingBlk = null; }
          queueSave({ article: list });
          renderWrite();
        }
        return;
      }
    }
    const tocLi = e.target.closest('#toc li[data-jump]');
    if (tocLi) {
      $('page').querySelector(`[data-blk="${tocLi.dataset.jump}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (e.target.closest('[data-ed-wrap]')) return;
    const blk = e.target.closest('.blk');
    if (blk) {
      const k = blk.dataset.blk === 'opening' ? 'opening' : Number(blk.dataset.blk);
      if (editingBlk !== k) { editingBlk = k; renderWrite(); }
    }
  });

  $('page').addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.wf === 'people') {
      const ppl = el.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const [name, ...rest] = l.split('|').map((s) => s.trim());
        return { name: name || '', role: rest.join(' · ') };
      });
      queueSave({ people: ppl });
      return;
    }
    if (el.dataset.wf) { queueSave({ [el.dataset.wf]: el.value }); return; }
    if (el.dataset.wdf) { queueSave({ date: { [el.dataset.wdf]: el.value } }); return; }
    if (typeof editingBlk !== 'number') return;
    const list = session.payload.working.article.map((x) => structuredClone(x));
    const cur = list[editingBlk];
    if (!cur) return;
    if (el.dataset.bf === 'items') cur.items = el.value.split('\n').map((s) => s.trim()).filter(Boolean);
    else if (el.dataset.bf === 'metrics') {
      cur.items = el.value.split('\n').map((s) => s.trim()).filter(Boolean).map((l) => {
        const [v, ...r] = l.split('|').map((x) => x.trim());
        return { v: v || '—', l: r.join(' · ') };
      });
    } else if (el.dataset.bf) cur[el.dataset.bf] = el.value;
    queueSave({ article: list });
  });

  // Compare View & Selective Field Adoption
  $('cmpSelA').addEventListener('change', (e) => { cmpRevA = Number(e.target.value); renderCompare(); });
  $('cmpSelB').addEventListener('change', (e) => { cmpRevB = e.target.value === 'working' ? 'working' : Number(e.target.value); renderCompare(); });
  $('cmpFmt').addEventListener('change', (e) => { cmpFormat = e.target.value; renderCompare(); });

  $('adoptBar').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-adopt]');
    if (!b || !session.payload) return;
    try {
      const updated = await callServer('app_apply_revision_fields', {
        projectId: session.payload.projectId,
        sourceRev: Number(cmpRevA),
        fields: [b.dataset.adopt],
      });
      if (updated) {
        hydrateFromServerPayload(updated);
        cmpRevB = 'working';
        toast(`已从 v${cmpRevA} 选择性采用：${(updated.applied || []).join('、')}`);
      }
    } catch (err) {
      toast(`采用失败：${err.message}`);
    }
  });

  $('revRail').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (b) {
      if (b.dataset.restore) {
        await flushSaves();
        const rev = Number(b.dataset.restore);
        const updated = await callServer('app_restore_revision', { projectId: session.payload.projectId, rev });
        if (updated) {
          hydrateFromServerPayload(updated);
          cmpRevB = updated.headRev;
          toast(updated.autoSavedDraftRev
            ? `已保留原草稿为 v${updated.autoSavedDraftRev}，并回滚至 v${rev}（新版 v${updated.headRev}）`
            : `已无损回滚至 v${rev}，生成新版 v${updated.headRev}`);
        }
        return;
      }
      if (b.dataset.pin) {
        const target = b.dataset.pin === 'clear' ? null : Number(b.dataset.pin);
        const updated = await callServer('app_pin_revision', { projectId: session.payload.projectId, rev: target });
        if (updated) {
          hydrateFromServerPayload(updated);
          toast(target ? `已将 v${target} 设为定稿` : '已取消定稿标记');
        }
        return;
      }
      if (b.dataset.exportRev) {
        runPackExport(Number(b.dataset.exportRev));
        return;
      }
    }
    const card = e.target.closest('.rev-item[data-rev-card]');
    if (card) { cmpRevA = Number(card.dataset.revCard); renderCompare(); }
  });

  $('exportTray').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-open-uri]');
    if (b) openLocalFileInHost(b.dataset.openUri);
  });

  // Lightbox & Keyboard shortcuts (Undo/Redo/Esc)
  const stepLb = (d) => {
    if (!lbFormat || !session.payload) return;
    const n = variantCount(lbFormat);
    const cur = session.payload.working.variants[lbFormat] || 0;
    queueSave({ variants: { [lbFormat]: (cur + d + n) % n } });
    renderPress();
  };
  $('lbPrev').addEventListener('click', () => stepLb(-1));
  $('lbNext').addEventListener('click', () => stepLb(1));
  $('lbClose').addEventListener('click', () => { lbFormat = null; $('lightbox').hidden = true; });
  $('lightbox').addEventListener('click', (e) => { if (e.target === $('lightbox') || e.target === $('lbStage')) { lbFormat = null; $('lightbox').hidden = true; } });

  window.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const inText = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if (mod && !inText && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) performRedo();
      else performUndo();
      return;
    }
    if (e.key === 'Escape') {
      if (lbFormat) { lbFormat = null; $('lightbox').hidden = true; }
      else if (editingBlk !== null) { editingBlk = null; renderWrite(); }
    } else if (lbFormat) {
      if (e.key === 'ArrowLeft') stepLb(-1);
      else if (e.key === 'ArrowRight') stepLb(1);
    }
  });

  // Reconcile latest server head when user switches back into this side pane tab
  window.addEventListener('focus', async () => {
    if (!session.payload || hasPending() || session.inFlight) return;
    try {
      const head = await callServer('app_get_project_head', { projectId: session.payload.projectId });
      if (head && (head.headRev !== session.payload.headRev || head.draftSeq !== session.payload.draftSeq)) {
        const fresh = await callServer('app_get_project', { projectId: session.payload.projectId });
        if (fresh && !hasPending()) hydrateFromServerPayload(fresh);
      }
    } catch { /* ignore */ }
  });

  let rz;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => session.payload && renderAll(), 110); });
}

/* ---------------- Register MCP App Handlers BEFORE connect() ---------------- */
app.ontoolinput = () => {
  setSaveState('Agent 正在生成更新…');
};

app.ontoolresult = (result) => {
  if (result?.structuredContent?.working) {
    session.receivedToolResult = true;
    hydrateFromServerPayload(result.structuredContent);
  }
};

app.onhostcontextchanged = (ctx) => {
  if (ctx?.theme) applyDocumentTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

bindEvents();

async function boot() {
  try {
    await app.connect();
    hostCaps = app.getHostCapabilities() || {};
    const ctx = app.getHostContext();
    if (ctx?.theme) applyDocumentTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    // Only load default project if an authoritative ontoolresult has not arrived yet
    if (!session.receivedToolResult && !session.payload) {
      const data = await callServer('app_get_project', {});
      if (!session.receivedToolResult && data) hydrateFromServerPayload(data);
    }
  } catch (err) {
    setSaveState(`连接宿主失败：${err.message}`);
  }
}

boot();
