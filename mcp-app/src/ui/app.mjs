/**
 * Duplex Editorial · SEP-1865 MCP App Interactive Workbench (v2.1)
 *
 * - Redesigned Writing Room: Split In-Place Block Editor + Independent Live 390px WeChat Preview
 *   (with adaptive single-pane `撰写 | 微信预览 | Markdown` on 420-1040px Antigravity side panes).
 * - 4 distinct WeChat Article Layout Styles (`feature` / `column` / `dispatch` / `poster`)
 *   + Subscriptions Feed (2.35:1) & Forward Share Card (1:1 center crop) real previews.
 * - 10-Template Gallery with category filters, live Try-On with current copy,
 *   visual-only adoption, and clean sample-QR-stripped project creation.
 * - Preserves all Round-2 hardening: race-free serialized save queue, optimistic concurrency,
 *   Undo/Redo, in-app `<dialog>` snapshots, side-by-side compare & selective historical adoption.
 */

import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { proposals, lift, tokens, swapPolarity } from '../../../studio/public/src/system/color.js';
import { GRAMMARS, motif, analyzeLogo, tintLogo, rasterizeSvgToPng } from '../../../studio/public/src/system/motif.js';
import { FORMATS, VOICES, POSTER_CSS, renderPoster, variantCount, variantName } from '../../../studio/public/src/system/posters.js';
import {
  ARTICLE_STYLES,
  CTA_TYPES,
  compileArticle,
  buildOpeningStripSvg,
  getOpeningLogoColor,
  getOpeningStripSpec,
  normalizeArticleStyle,
} from '../../../studio/public/src/system/article.js';
import {
  BLOCK_CATALOG,
  BLOCK_LABELS,
  CONVERTIBLE_TYPES,
  SYNCED_BLOCK_TYPES,
  blocksToMarkdown,
  convertBlock,
  ensureBlockIds,
  makeBlockId,
  markdownToBlocks,
} from '../../../studio/public/src/system/blocks.js';
const TEMPLATE_CATEGORIES = ['全部', '公开课', '招新', '赛事', '展演', '回顾', '周报'];

const $ = (id) => document.getElementById(id);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const pStyle = document.createElement('style');
pStyle.textContent = POSTER_CSS;
document.head.appendChild(pStyle);

const anyObjectSchema = { '~standard': { version: 1, vendor: 'duplex', validate: (value) => ({ value }) } };

/* ---------------- Explicit Session & Concurrency State ---------------- */
const assetCache = new Map();
const logoInfoCache = new Map();

const session = {
  epoch: 0,
  receivedToolResult: false,
  payload: null,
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
let writePane = 'edit'; // 'edit' | 'preview' | 'markdown'
let pvView = 'article'; // 'article' | 'feed' | 'share'
let activeBlockId = null;
let lastFocusedField = null;
let insertAfterIdx = null;
let replaceEmptySlashIdx = null;
let outlineOpen = true;       // desktop (> 1220px) persistent outline rail
let outlineDrawerOpen = false; // narrow (<= 1220px) overlay drawer — ALWAYS closed by default!
let auditOpen = false;
let imeComposing = false;

let tplCategory = '全部';
let tplSelectedId = 'zjuai';
let tryOnTpl = null; // non-destructive live preview template object

let lbFormat = null;
let cmpFormat = 'story';
let cmpRevA = null;
let cmpRevB = 'working';
let cmpData = null;
let lastExport = null;
let toastTimer = null;
let mdTimer = null;
let fragTimer = null;
let pvTimer = null;
let hostCaps = {};
let prewarmedCopy = null;
let copyWarmTimer = null;

const app = new App({ name: 'Duplex Editorial Workbench', version: '2.1.0' }, {});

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
  next.article = ensureBlockIds(next.article || []);
  return next;
}

/** Active working draft, overlaid with non-destructive Template Try-On when active. */
function getEffectiveWorking() {
  const w = session.payload?.working;
  if (!w) return null;
  if (!tryOnTpl) return w;
  return {
    ...w,
    articleStyle: tryOnTpl.articleStyle || w.articleStyle || 'feature',
    kit: { ...w.kit, ...tryOnTpl.kit },
  };
}

function workingFingerprint(w) {
  return JSON.stringify([w.title, w.org, w.kicker, w.hook, w.digest, w.articleStyle, w.ctaType, w.kit, w.typography, w.date, w.place, w.cta, w.qr, w.logo, w.people, w.article]);
}

function autoGrow(ta) {
  if (!ta) return;
  ta.style.height = 'auto';
  ta.style.height = `${Math.max(26, ta.scrollHeight)}px`;
}

function resizeUploadedImage(file, maxDim = 1600) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('文件读取失败'));
    fr.onload = () => {
      if (file.type === 'image/svg+xml') { resolve(String(fr.result)); return; }
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        if (k >= 0.99 && file.size < 400 * 1024) { resolve(String(fr.result)); return; }
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.naturalWidth * k));
        cv.height = Math.max(1, Math.round(img.naturalHeight * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const keepAlpha = file.type === 'image/png' || file.type === 'image/webp';
        resolve(cv.toDataURL(keepAlpha ? 'image/png' : 'image/jpeg', 0.88));
      };
      img.onerror = () => resolve(String(fr.result));
      img.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  });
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
  clearTimeout(pvTimer);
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

      if (!session.payload || session.payload.projectId !== targetId || session.epoch !== targetEpoch) {
        return true;
      }

      if (updated?.conflict) {
        session.pendingPatch = deepMergePatch(patchToSend, session.pendingPatch);
        session.conflict = { ...updated.conflict, serverPayload: updated };
        renderConflictBar();
        setSaveState(`版本冲突（服务端已至 v${updated.conflict.actualHeadRev}）`);
        return false;
      }

      if (updated?.working) {
        const newerLocal = session.pendingPatch;
        const newerPrefs = session.pendingUiPrefs;
        session.payload = updated;
        session.payload.working.article = ensureBlockIds(session.payload.working.article || []);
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

function renderTryOnBar() {
  const bar = $('tryOnBar');
  if (!tryOnTpl) { bar.hidden = true; return; }
  bar.hidden = false;
  const stObj = ARTICLE_STYLES.find((s) => s.id === tryOnTpl.articleStyle) || ARTICLE_STYLES[0];
  $('tryOnMsg').textContent = `试排中：「${tryOnTpl.label}」配色与「${stObj.name}」推文流派（你的文案、Logo、二维码均未改动）`;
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
  data.working.article = ensureBlockIds(data.working.article || []);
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
    activeBlockId = null;
    tryOnTpl = null;
    prewarmedCopy = null;
  }
  if (data.uiPrefs?.room && ['write', 'press', 'compare'].includes(data.uiPrefs.room)) {
    room = data.uiPrefs.room;
  }
  renderConflictBar();
  renderTryOnBar();
  updateUndoButtons();
  setSaveState(data.dirty ? `有未归档微调 · 基于 v${data.headRev}` : `当前 v${data.headRev}`);
  renderAll();
}

/* ---------------- Agent Context & Room-Aware Co-Edit Messaging ---------------- */
async function pushContextToAgent(reason = '') {
  if (!hostCaps?.updateModelContext || !session.payload) return false;
  await flushSaves();
  const pl = session.payload;
  const w = pl.working;
  const selFmt = FORMATS.find((f) => f.id === (pl.uiPrefs?.sel || 'story')) || FORMATS[0];
  const stObj = ARTICLE_STYLES.find((s) => s.id === (w.articleStyle || 'feature')) || ARTICLE_STYLES[0];
  const activeBlk = (w.article || []).find((b) => b.id === activeBlockId);
  const resourceUri = pl.dirty
    ? `duplex://projects/${pl.projectId}`
    : `duplex://projects/${pl.projectId}/revisions/${pl.headRev}`;
  const summaryText = [
    `[Duplex 工作台状态] 项目 ${pl.projectId}（${w.label}）· 版本 v${pl.headRev} (seq ${pl.draftSeq})${pl.dirty ? ' + 未归档手动修改' : ''}`,
    `当前焦点：${room} · 推文流派：${stObj.name} (${stObj.id}) · 画幅：${selFmt.name} (版式 #${(w.variants[selFmt.id] || 0) + 1})`,
    `配色 60/30/10：${w.kit.c60} / ${w.kit.c30} / ${w.kit.c10}（提气 ${pl.lift.score}）· 母题 ${w.kit.grammar} · 字声 ${w.kit.voice}`,
    `海报大字：「${w.headline.replace(/\n/g, ' / ')}」（点睛词：${w.keyword}）· 推文标题：「${w.title}」`,
    activeBlk ? `当前选中段落 [${activeBlk.id} · ${BLOCK_LABELS[activeBlk.t] || activeBlk.t}]：${String(activeBlk.x || '').slice(0, 80)}` : '',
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
              description: `${stObj.name} · ${w.kit.c60}/${w.kit.c30}/${w.kit.c10}`,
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

async function askAgent(intentPrompt, { autoIterate = true } = {}) {
  if (!session.payload) return;
  const saved = await flushSaves();
  if (!saved) { toast('存在未解决的版本冲突，请先处理冲突再协作'); return; }
  const pl = session.payload;
  const suffix = autoIterate
    ? `\n（目标项目：${pl.projectId}，当前版本 v${pl.headRev}；完成后请调用 iterate_project 提交新版本并调用 open_workbench 刷新工作台。）`
    : `\n（目标项目：${pl.projectId}，当前版本 v${pl.headRev}；请先在对话中给出 2-3 个具体备选方案供我挑选，不要擅自覆盖草稿。）`;
  const fullPrompt = `${intentPrompt}${suffix}`;

  if (!hostCaps?.message) {
    try {
      await navigator.clipboard.writeText(fullPrompt);
      toast('已复制协作指令到剪贴板，请直接粘贴发送给 Agent');
    } catch {
      toast('请在对话输入框中直接告诉 Agent 你的修改需求');
    }
    return;
  }

  await pushContextToAgent('发起协作指令');
  try {
    const res = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: fullPrompt }] });
    if (res?.isError) {
      toast('宿主拒绝了自动发送消息，请直接在对话框输入你的修改想法');
    } else {
      toast('已发送协作指令给 Agent');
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

/* ---------------- Pre-warmed WeChat Rich Copy (Exact Snapshot Fidelity) ---------------- */
async function buildWeChatCopyBundle() {
  const w = getEffectiveWorking();
  if (!w) return null;
  const styleId = normalizeArticleStyle(w.articleStyle || 'feature');
  const t = tokens(w.kit);
  const hydrated = hydrateSceneAssets(w);
  const logo = await getLogoAnalysis(w.logo);
  const logoColor = getOpeningLogoColor(styleId, t);
  const logoImg = logo?.maskUrl ? await tintLogo(logo.maskUrl, logoColor, 44) : null;
  const stripSpec = getOpeningStripSpec(styleId, t);
  const stripImg = await rasterizeSvgToPng(buildOpeningStripSvg(t, w.kit, styleId), stripSpec.pxW, stripSpec.pxH, stripSpec.bg);
  const ty = w.typography || { size: 16, lh: 1.85 };
  return compileArticle(hydrated, t, w.kit, {
    articleStyle: styleId,
    size: ty.size,
    lh: ty.lh,
    logoImg,
    stripImg,
    forExport: true,
  });
}

function scheduleCopyPrewarm() {
  clearTimeout(copyWarmTimer);
  copyWarmTimer = setTimeout(async () => {
    try {
      const w = getEffectiveWorking();
      if (!w) return;
      const fp = workingFingerprint(w);
      const bundle = await buildWeChatCopyBundle();
      if (bundle) prewarmedCopy = { fp, bundle };
    } catch { /* ignore */ }
  }, 450);
}

async function copyPlainText(text, label) {
  if (!text) { toast(`${label}为空`); return; }
  try {
    await navigator.clipboard.writeText(text);
    toast(`已复制${label}`);
    return;
  } catch { /* fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  toast(`已复制${label}`);
}

async function copyCurrentWeChat() {
  // Flush pending Markdown edit immediately so copied snapshot is NEVER stale!
  if (writePane === 'markdown' && mdTimer) {
    clearTimeout(mdTimer);
    mdTimer = null;
    queueSave({ article: markdownToBlocks($('mdArea').value, session.payload?.working?.article || []) }, null, { immediate: true });
  }
  const w = getEffectiveWorking();
  if (!w) return;
  const fp = workingFingerprint(w);
  const compiled = (prewarmedCopy?.fp === fp && prewarmedCopy?.bundle)
    ? prewarmedCopy.bundle
    : await buildWeChatCopyBundle();
  if (!compiled) return;

  if (compiled.publishAudit?.missingImgs > 0) {
    toast(`提醒：有 ${compiled.publishAudit.missingImgs} 处空配图位已自动跳过，建议补全图片`);
  }

  if (navigator.clipboard && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([compiled.html], { type: 'text/html' }),
        'text/plain': new Blob([compiled.plainText], { type: 'text/plain' }),
      })]);
      toast(`已复制「${ARTICLE_STYLES.find((s) => s.id === compiled.styleId)?.name || '封面特稿'}」纯内联推文（含 ${compiled.images.length} 张 PNG）`);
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

/* ---------------- Topbar & Room-Aware Agent Strip ---------------- */
function updateTopbar() {
  const pl = session.payload;
  if (!pl) return;
  document.body.className = `mode-${room}`;

  const sel = $('projSelect');
  sel.innerHTML = (pl.projects || []).map(
    (p) => `<option value="${esc(p.id)}"${p.id === pl.projectId ? ' selected' : ''}>${esc(p.label)} (v${p.headRev})</option>`,
  ).join('')
    + '<option value="__tpl__">+ 从模板库新建…</option>'
    + '<option value="__new__">+ 新建空白活动…</option>';

  const tplCount = (pl.presets || []).length || 10;
  $('btnTemplates').innerHTML = `模板库 <em>${tplCount}</em>`;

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
  $('agentStrip').hidden = !canCtx && !canMsg;

  const prompts = room === 'write'
    ? [
        { label: '整理零散素材成推文', auto: true, prompt: '请根据我接下来发给你（或当前草稿里）的零散活动素材，帮我整理成结构清晰的公众号推文，补全活动信息、章节标题、核心要点与导语，并保持事实零虚构。' },
        { label: '拟 3 个高点击率标题', auto: false, prompt: '请结合当前推文内容，为我提供 3 个不同角度的微信公众号标题（① 信息直给型 ② 悬念钩子型 ③ 利益点收获型），每个控制在 30 字内，不要直接覆盖草稿，让我挑选。' },
        { label: '精简润色正文节奏', auto: true, prompt: '请润色当前公众号正文，拆分过长段落，删去套话与空词，让手机阅读更有呼吸感，同时严格保留全部时间、地点、嘉宾与数据事实。' },
        { label: '检查信息遗漏', auto: false, prompt: '请像资深公众号主编一样审校当前推文，检查是否存在时间/星期矛盾、缺漏报名指引、导语与正文重复或逻辑跳跃，直接列出具体修改清单。' },
      ]
    : [
        { label: '拟 3 组新海报大字', auto: true, prompt: '请结合我当前打开的活动版本，为海报大字提供 3 组更有视觉张力的两行短标题备选，并直接将最惊艳的一组迭代到新版本。' },
        { label: '试一套高反差配色', auto: true, prompt: '请基于当前项目的品牌 Logo 与活动调性，帮我尝试一套更具反差感、提气指数 ≥ 90 的 60-30-10 配色并迭代为新版本，方便我与上一版对比。' },
        { label: '优化 1:1 转发构图', auto: true, prompt: '请检查当前 2.35:1 公众号头图与点睛词在微信 1:1 转发裁切下的居中效果，调整点睛词或切换到「双锚 · 转发聚焦」版式并迭代。' },
      ];

  $('agentPrompts').innerHTML = canMsg
    ? prompts.map((p, i) => `<button type="button" data-ask-idx="${i}" data-auto="${p.auto ? '1' : '0'}" data-ask="${esc(p.prompt)}">${esc(p.label)}</button>`).join('')
    : '';
}

/* ==================== VIEW 1: PRESS ROOM ==================== */
async function renderPress() {
  const pl = session.payload;
  const w = getEffectiveWorking();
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

/* ==================== VIEW 2: REDESIGNED WRITING ROOM ==================== */
function renderBlockCardHtml(b, idx, w, hydrated) {
  const isSynced = SYNCED_BLOCK_TYPES.has(b.t);
  const canConvert = CONVERTIBLE_TYPES.includes(b.t);
  const isActive = activeBlockId === b.id;

  const typeSelect = canConvert
    ? `<select data-blk-convert="${idx}" title="转换模块类型">${CONVERTIBLE_TYPES.map((ct) => `<option value="${ct}"${ct === b.t ? ' selected' : ''}>${esc(BLOCK_LABELS[ct] || ct)}</option>`).join('')}</select>`
    : '';
  const aiBtn = (b.t === 'p' || b.t === 'quote' || b.t === 'callout' || b.t === 'list')
    ? `<button type="button" data-blk-ai="${idx}" title="请 Agent 精简润色这一块">✦ 润色</button>`
    : '';

  let bodyHtml = '';
  if (b.t === 'p' || b.t === 'h2' || b.t === 'h3' || b.t === 'code') {
    const ph = b.t === 'p'
      ? '输入正文…（选中文字可用上方格式栏加粗/高亮；空行输入 / 插入新模块）'
      : (b.t === 'h2' ? '章节标题（编号/样式随推文流派自动生成）' : (b.t === 'h3' ? '小节标题' : '输入代码或命令…'));
    bodyHtml = `<textarea class="w-ta ${b.t}" rows="1" data-blk-idx="${idx}" data-bf="x" placeholder="${ph}" spellcheck="false">${esc(b.x || '')}</textarea>`;
  } else if (b.t === 'quote') {
    bodyHtml = `<textarea class="w-ta quote" rows="1" data-blk-idx="${idx}" data-bf="x" placeholder="输入值得停下来细读的金句…" spellcheck="false">${esc(b.x || '')}</textarea>
      <input class="w-sub-input" type="text" data-blk-idx="${idx}" data-bf="by" value="${esc(b.by || '')}" placeholder="引文出处 / 发言人（留空自动隐藏）" />`;
  } else if (b.t === 'list') {
    const items = b.items?.length ? b.items : [''];
    bodyHtml = `<div class="w-rows">${items.map((it, i) => `<div class="w-row-item">
        <span class="w-row-idx">${String(i + 1).padStart(2, '0')}</span>
        <textarea rows="1" data-blk-idx="${idx}" data-list-i="${i}" placeholder="输入一条要点…" spellcheck="false">${esc(it)}</textarea>
        <button type="button" class="w-row-del" data-blk-idx="${idx}" data-list-del="${i}" title="删去此项">×</button>
      </div>`).join('')}</div>
      <button type="button" class="w-inline-add" data-blk-idx="${idx}" data-list-add="1">＋ 添加一条要点</button>`;
  } else if (b.t === 'metrics') {
    const items = b.items?.length ? b.items : [{ v: '', l: '' }];
    bodyHtml = `<div class="w-metrics-grid">${items.map((it, i) => `<div class="w-metric-card">
        <button type="button" class="w-row-del" data-blk-idx="${idx}" data-met-del="${i}" title="删去此指标">×</button>
        <input class="m-val" type="text" data-blk-idx="${idx}" data-met-v="${i}" value="${esc(it.v || '')}" placeholder="数值（如 48H）" />
        <input class="m-lbl" type="text" data-blk-idx="${idx}" data-met-l="${i}" value="${esc(it.l || '')}" placeholder="说明文字" />
      </div>`).join('')}</div>
      <button type="button" class="w-inline-add" data-blk-idx="${idx}" data-met-add="1">＋ 添加指标（超 3 项自动均衡换行）</button>`;
  } else if (b.t === 'callout') {
    bodyHtml = `<input class="w-sub-input" style="margin-top:0;margin-bottom:6px;font-weight:700" type="text" data-blk-idx="${idx}" data-bf="title" value="${esc(b.title || '')}" placeholder="提示标签（如：观展须知 / 本周判断 / 设备提醒）" />
      <textarea class="w-ta" rows="2" data-blk-idx="${idx}" data-bf="x" placeholder="输入提示或补充说明…" spellcheck="false">${esc(b.x || '')}</textarea>`;
  } else if (b.t === 'image') {
    const src = hydrated.article?.[idx]?.src || '';
    bodyHtml = `<div class="w-media-slot">
        <div class="w-media-thumb">${src ? `<img src="${esc(src)}" alt="" />` : '<div class="w-media-empty">暂未上传图片 · 点击右下角选择本地图片</div>'}</div>
        <div class="w-media-bar">
          <input type="text" data-blk-idx="${idx}" data-bf="caption" value="${esc(b.caption || '')}" placeholder="输入图片说明（可选）" />
          <label class="w-upload-pill">${src ? '换图' : '上传图片'}<input type="file" accept="image/*" data-img-upload="${idx}" hidden /></label>
        </div>
      </div>`;
  } else if (b.t === 'gallery') {
    const items = b.items?.length ? b.items : [{ src: '', caption: '' }, { src: '', caption: '' }];
    bodyHtml = `<div class="w-media-grid">${items.map((it, gi) => {
      const src = hydrated.article?.[idx]?.items?.[gi]?.src || '';
      return `<div class="w-media-slot">
        <div class="w-media-thumb">${src ? `<img src="${esc(src)}" alt="" />` : `<div class="w-media-empty">图 ${gi + 1} · 点击下方上传</div>`}</div>
        <div class="w-media-bar">
          <input type="text" data-blk-idx="${idx}" data-gal-cap="${gi}" value="${esc(it.caption || '')}" placeholder="图 ${gi + 1} 说明" />
          <label class="w-upload-pill">${src ? '换图' : '上传'}<input type="file" accept="image/*" data-gal-upload="${idx}:${gi}" hidden /></label>
          ${items.length > 1 ? `<button type="button" class="w-row-del" style="width:20px;height:20px" data-blk-idx="${idx}" data-gal-del="${gi}">×</button>` : ''}
        </div>
      </div>`;
    }).join('')}</div>
    <button type="button" class="w-inline-add" data-blk-idx="${idx}" data-gal-add="1">＋ 增加一张配图</button>`;
  } else if (b.t === 'table') {
    const headers = b.headers?.length ? b.headers : ['列 1', '列 2', '列 3'];
    const rows = b.rows?.length ? b.rows : [headers.map(() => '')];
    bodyHtml = `<div class="w-tbl-wrap"><table class="w-tbl-edit">
      <thead><tr>${headers.map((h, ci) => `<th><input type="text" data-blk-idx="${idx}" data-th-c="${ci}" value="${esc(h)}" /></th>`).join('')}<th style="width:24px"></th></tr></thead>
      <tbody>${rows.map((r, ri) => `<tr>${headers.map((_, ci) => `<td><input type="text" data-blk-idx="${idx}" data-td-rc="${ri}:${ci}" value="${esc(r[ci] || '')}" /></td>`).join('')}<td><button type="button" class="w-row-del" style="height:26px" data-blk-idx="${idx}" data-tbl-delrow="${ri}">×</button></td></tr>`).join('')}</tbody>
    </table></div>
    <div style="display:flex;gap:6px"><button type="button" class="w-inline-add" data-blk-idx="${idx}" data-tbl-addrow="1">＋ 加一行</button><button type="button" class="w-inline-add" data-blk-idx="${idx}" data-tbl-addcol="1">＋ 加一列</button></div>`;
  } else if (b.t === 'facts') {
    bodyHtml = `<div class="w-facts-grid">
      <label class="w-inline-fld"><span>年份</span><input type="text" data-wdf="y" value="${esc(w.date?.y || '')}" /></label>
      <label class="w-inline-fld"><span>月.日（如 12.28）</span><input type="text" data-wdf="md" value="${esc(w.date?.md || '')}" /></label>
      <label class="w-inline-fld"><span>星期</span><input type="text" data-wdf="weekday" value="${esc(w.date?.weekday || '')}" /></label>
      <label class="w-inline-fld"><span>时段</span><input type="text" data-wdf="time" value="${esc(w.date?.time || '')}" /></label>
    </div>
    <label class="w-inline-fld" style="margin-bottom:0"><span>活动地点或会议链接</span><input type="text" data-wf="place" value="${esc(w.place || '')}" /></label>`;
  } else if (b.t === 'people') {
    const ppl = w.people || [];
    bodyHtml = `<div class="w-rows">${ppl.map((p, i) => `<div class="w-row-item">
        <input type="text" style="flex:0.8" data-ppl-name="${i}" value="${esc(p.name)}" placeholder="姓名" />
        <input type="text" style="flex:1.4" data-ppl-role="${i}" value="${esc(p.role)}" placeholder="身份 / 简介" />
        <button type="button" class="w-row-del" data-ppl-del="${i}">×</button>
      </div>`).join('')}</div>
      <button type="button" class="w-inline-add" data-ppl-add="1">＋ 添加嘉宾 / 队员</button>`;
  } else if (b.t === 'cta') {
    const curType = w.ctaType || 'signup';
    bodyHtml = `<div class="w-cta-pills">${CTA_TYPES.map((ct) => `<button type="button" class="${curType === ct.id ? 'on' : ''}" data-cta-type="${ct.id}">${esc(ct.label)}</button>`).join('')}</div>
      <label class="w-inline-fld" style="margin-bottom:4px"><span>引导文案</span><input type="text" data-wf="cta" value="${esc(w.cta || '')}" placeholder="如：扫码锁定席位与回放" /></label>
      <div class="w-qr-row">
        ${hydrated.qr ? `<img class="qr-thumb" style="border:1px solid var(--line)" src="${esc(hydrated.qr)}" alt="二维码" />` : '<span class="note">未上传二维码（留空则隐藏码框）</span>'}
        <label class="w-upload-pill">${hydrated.qr ? '替换二维码' : '上传二维码'}<input type="file" accept="image/*" data-qr-upload="1" hidden /></label>
        ${hydrated.qr ? '<button type="button" class="btn ghost xs" data-qr-clear="1">清除二维码</button>' : ''}
      </div>`;
  }

  return `<div class="w-blk${isActive ? ' active' : ''}${isSynced ? ' synced' : ''}" data-blk-card="${idx}" data-blk-id="${esc(b.id)}">
    <div class="w-blk-head">
      <span class="w-blk-tag">${esc(BLOCK_LABELS[b.t] || b.t)}${isSynced ? '<i class="sync-pill">同步海报</i>' : ''}</span>
      <div class="w-blk-acts">
        ${typeSelect}
        ${aiBtn}
        <button type="button" data-blk-act="up" data-blk-idx="${idx}" title="上移">↑</button>
        <button type="button" data-blk-act="down" data-blk-idx="${idx}" title="下移">↓</button>
        <button type="button" data-blk-act="dup" data-blk-idx="${idx}" title="复制此块">复制</button>
        <button type="button" data-blk-act="ins" data-blk-idx="${idx}" title="在下方插入模块">＋</button>
        <button type="button" class="del" data-blk-act="del" data-blk-idx="${idx}" title="删除此块">×</button>
      </div>
    </div>
    ${bodyHtml}
  </div>`;
}

function renderWriteEditor() {
  const pl = session.payload;
  const w = getEffectiveWorking();
  if (!pl || !w) return;
  const hydrated = hydrateSceneAssets(w);

  // Sync subbar mode & pane controls (decouple desktop rail vs narrow overlay drawer!)
  const isMd = writePane === 'markdown';
  const isNarrowOutline = window.innerWidth <= 1220;
  if (!isNarrowOutline) outlineDrawerOpen = false;
  $('wDoc').hidden = isMd;
  $('mdBox').hidden = !isMd;
  $('wBody').dataset.narrowPane = writePane;
  $('viewWrite').dataset.narrowPane = writePane;
  $('wBody').classList.toggle('no-outline', !outlineOpen && !isNarrowOutline);
  $('wBody').classList.toggle('show-outline-drawer', outlineDrawerOpen && isNarrowOutline);
  $('outlineBackdrop').hidden = !(outlineDrawerOpen && isNarrowOutline);
  $('btnToggleOutline').classList.toggle('on', isNarrowOutline ? outlineDrawerOpen : outlineOpen);

  document.querySelectorAll('#writePaneTabs button').forEach((b) => b.classList.toggle('on', b.dataset.pane === writePane));
  const curStyle = normalizeArticleStyle(w.articleStyle || 'feature');
  $('articleStyleSeg').innerHTML = ARTICLE_STYLES.map(
    (s) => `<button type="button" class="${s.id === curStyle ? 'on' : ''}" data-article-style="${s.id}" title="${esc(s.desc)}">${esc(s.name)}</button>`,
  ).join('');

  if (isMd) {
    if (document.activeElement !== $('mdTitle')) $('mdTitle').value = w.title || '';
    if (document.activeElement !== $('mdArea')) $('mdArea').value = blocksToMarkdown(w.article || []);
    return;
  }

  // Update metadata inputs cleanly without clobbering active focus
  const syncVal = (id, val) => {
    const el = $(id);
    if (el && document.activeElement !== el) {
      el.value = val || '';
      if (el.tagName === 'TEXTAREA') autoGrow(el);
    }
  };
  syncVal('edTitle', w.title);
  syncVal('edOrg', w.org);
  syncVal('edKicker', w.kicker);
  syncVal('edHook', w.hook);
  syncVal('edDigest', w.digest);
  syncVal('edSeries', w.series);
  $('edTitleCount').textContent = `${(w.title || '').trim().length}/42`;
  const hasCustomDigest = Boolean((w.digest || '').trim() && (w.digest || '').trim() !== (w.hook || '').trim());
  if ($('digestBadge')) $('digestBadge').hidden = !hasCustomDigest;

  // Render in-place block editors
  const container = $('wBlocks');
  container.innerHTML = (w.article || []).map((b, i) => renderBlockCardHtml(b, i, w, hydrated)).join('');
  container.querySelectorAll('textarea').forEach(autoGrow);
}

async function renderWritePreview() {
  const pl = session.payload;
  const w = getEffectiveWorking();
  if (!pl || !w) return;
  const t = tokens(w.kit);
  const styleId = normalizeArticleStyle(w.articleStyle || 'feature');
  const hydrated = hydrateSceneAssets(w);
  const logo = await getLogoAnalysis(w.logo);
  const logoColor = getOpeningLogoColor(styleId, t);
  const logoImg = logo?.maskUrl ? await tintLogo(logo.maskUrl, logoColor, 40) : null;
  const ty = w.typography || { size: 16, lh: 1.85 };
  const font = pl.uiPrefs?.font || 'ios';

  const out = compileArticle(hydrated, t, w.kit, {
    articleStyle: styleId,
    size: ty.size,
    lh: ty.lh,
    logoImg,
    forExport: false,
  });

  // Sync rhythm & preview tabs
  document.querySelectorAll('#pvViewSeg button').forEach((b) => b.classList.toggle('on', b.dataset.pv === pvView));
  document.querySelectorAll('#fontSim button').forEach((b) => b.classList.toggle('on', b.dataset.font === font));
  document.querySelectorAll('#segSize button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === Number(ty.size)));
  document.querySelectorAll('#segLh button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === Number(ty.lh)));

  $('pvArticleWrap').hidden = pvView !== 'article';
  $('pvFeedWrap').hidden = pvView !== 'feed';
  $('pvShareWrap').hidden = pvView !== 'share';
  if ($('pvRhythm')) $('pvRhythm').hidden = pvView !== 'article';

  // 1. Real 390px WeChat Article
  $('wxTitle').textContent = w.title || '未命名文章';
  $('wxOrg').textContent = w.org || '公众号名称';
  const [mm, dd] = String(w.date?.md || '01.01').split('.');
  $('wxDate').textContent = `${w.date?.y || '2027'}年${Number(mm) || 1}月${Number(dd) || 1}日`;
  $('phone').classList.toggle('android', font === 'android');
  $('page').innerHTML = out.html;

  if (activeBlockId) {
    const idx = (w.article || []).findIndex((b) => b.id === activeBlockId);
    if (idx >= 0) $('page').querySelector(`[data-blk="${idx}"]`)?.classList.add('pv-active');
  }

  // 2. Subscriptions Feed 2.35:1 Card & 3. Forward 1:1 Share Card (using exact banner poster!)
  const bv = w.variants?.banner || 0;
  const digestText = (w.digest || w.hook || '').trim() || '打开阅读完整活动详情。';
  if (pvView === 'feed' || pvView === 'share') {
    const bannerHtml = renderPoster('banner', bv, hydrated, t, w.kit, logo, { guide: false });
    if (pvView === 'feed') {
      const feedScale = 358 / 900;
      const monogram = (w.org || '公').trim().slice(0, 1);
      $('wxFeedCard').innerHTML = `
        <div class="wx-feed-top">
          <span class="wx-feed-brand"><i class="wx-feed-avatar" style="background:${t.c30};color:${t.on30}">${esc(monogram)}</i><span>${esc(w.org || '公众号')}</span></span>
          <span>刚刚</span>
        </div>
        <div class="wx-feed-cover"><div style="transform:scale(${feedScale})">${bannerHtml}</div></div>
        <div class="wx-feed-body">
          <h4>${esc(w.title || '输入公众号标题')}</h4>
          <p>${esc(digestText)}</p>
        </div>`;
    } else {
      // Exact 1:1 center square crop (383x383 centered inside 900x383 banner -> x offset = 258.5)
      const s54 = 54 / 383;
      const offset54 = -Math.round(258.5 * s54);
      const s140 = 140 / 383;
      const offset140 = -Math.round(258.5 * s140);
      const isFocusVariant = bv === 2;
      $('wxShareCard').innerHTML = `
        <div class="wx-chat-bg">
          <div class="wx-share-bubble">
            <div class="wx-share-title">${esc(w.title || '输入公众号标题')}</div>
            <div class="wx-share-row">
              <div class="wx-share-digest">${esc(digestText)}</div>
              <div class="wx-share-thumb"><div style="left:${offset54}px;transform:scale(${s54})">${bannerHtml}</div></div>
            </div>
            <div class="wx-share-foot">${esc(w.org || '公众号')}</div>
          </div>
          <div class="wx-chat-avatar" aria-hidden="true">我</div>
        </div>
        <div class="wx-share-tip">
          <div style="display:flex;align-items:center;gap:12px">
            <div class="wx-share-thumb" style="width:140px;height:140px;border-radius:6px;border:1px solid rgba(20,20,22,.14)">
              <div style="left:${offset140}px;transform:scale(${s140})">${bannerHtml}</div>
            </div>
            <div style="flex:1;display:flex;flex-direction:column;gap:6px">
              <b style="color:var(--fg)">1:1 转发裁切放大检视</b>
              <span>当前头图版式：<b>#${bv + 1} ${esc(variantName('banner', bv))}</b></span>
              <span>微信好友转发默认截取 2.35:1 头图正中央 1:1 区域（383×383）。</span>
              ${!isFocusVariant ? '<button type="button" class="btn solid xs" id="btnSwitchBannerFocus" style="align-self:flex-start">一键切至「转发聚焦」版式</button>' : '<span style="color:var(--ok);font-weight:600">✓ 已启用中央 1:1 聚焦版式</span>'}
            </div>
          </div>
        </div>`;
    }
  }

  // Update Outline TOC, 60-30-10 placement, human-language publish audit & status bar
  $('toc').innerHTML = out.h2.length
    ? out.h2.map((h) => `<li data-jump-idx="${h.idx}"><em>${h.num}</em><span>${esc(h.text)}</span></li>`).join('')
    : '<li class="note">暂无章节标题</li>';

  const sw = (bg, ink, n) => `<i style="background:${bg};color:${ink}">${n}</i>`;
  $('placement').innerHTML = `
    <li>${sw(t.c60, t.on60, '60')}<div><b>信息块 · 纸面</b><span>${t.c60}</span></div></li>
    <li>${sw(t.c30, t.on30, '30')}<div><b>开篇 · 行动块</b><span>${t.c30}</span></div></li>
    <li>${sw(t.c10, t.on10, '10')}<div><b>章节 · 焦点标</b><span>${t.c10}</span></div></li>`;

  const aud = out.publishAudit;
  const errCount = aud.warnings.filter((x) => x.level === 'error').length;
  const warnCount = aud.warnings.length;
  $('wStatsText').textContent = `${aud.chars.toLocaleString()} 字 · 约 ${aud.readMinutes} 分钟 · ${aud.bodyPhotoCount} 张正文配图`;
  const auditBtn = $('btnAuditToggle');
  auditBtn.classList.toggle('has-err', errCount > 0);
  auditBtn.classList.toggle('has-warn', errCount === 0 && warnCount > 0);
  auditBtn.textContent = warnCount ? `⚠ ${warnCount} 项提醒` : '✓ 体检全绿';

  $('auditWarnings').innerHTML = aud.warnings.length
    ? aud.warnings.map((x) => `<li class="${x.level}">${x.level === 'error' ? '✕ ' : '△ '}${esc(x.text)}</li>`).join('')
    : '<li class="ok">✓ 字数节奏、图片完整度与日期核对全部正常，可直接复制发布。</li>';
  $('checks').innerHTML = out.checks.map(([label, ok]) => `<li class="${ok ? '' : 'bad'}">${esc(label)}</li>`).join('');

  scheduleCopyPrewarm();
}

function schedulePreviewRefresh() {
  if (imeComposing) return;
  clearTimeout(pvTimer);
  pvTimer = setTimeout(() => {
    renderWritePreview();
  }, 45);
}

async function renderWrite() {
  renderWriteEditor();
  await renderWritePreview();
}

/* ==================== 10-TEMPLATE GALLERY MODAL ==================== */
function renderTemplateGallery() {
  const presets = session.payload?.presets || [];
  $('tplCats').innerHTML = TEMPLATE_CATEGORIES.map((cat) => {
    const count = cat === '全部' ? presets.length : presets.filter((p) => p.category === cat).length;
    return `<button type="button" class="${cat === tplCategory ? 'on' : ''}" data-tpl-cat="${esc(cat)}">${esc(cat)} (${count})</button>`;
  }).join('');

  const filtered = tplCategory === '全部' ? presets : presets.filter((p) => p.category === tplCategory);
  if (!filtered.some((p) => p.id === tplSelectedId) && filtered[0]) {
    tplSelectedId = filtered[0].id;
  }

  $('tplGrid').innerHTML = filtered.map((p) => {
    const t = tokens(p.kit);
    const m = motif({ grammar: p.kit.grammar, w: 220, h: 120, c30: t.c30, c10: t.c10, anchor: 'br', seed: p.kit.seed });
    const stName = ARTICLE_STYLES.find((s) => s.id === p.articleStyle)?.name || '封面特稿';
    const on = p.id === tplSelectedId;
    return `<button type="button" class="tpl-card${on ? ' on' : ''}" data-tpl-id="${esc(p.id)}">
      <div class="tpl-visual" style="background:${t.c60};color:${t.on60}">
        ${m.svg}
        <div class="tpl-vis-top">
          <span class="tpl-vis-cat" style="background:${t.c10};color:${t.on10}">${esc(p.category)}</span>
        </div>
        <div class="tpl-vis-hl">${esc(p.headline)}</div>
      </div>
      <div class="tpl-swbar"><i style="width:60%;background:${t.c60}"></i><i style="width:30%;background:${t.c30}"></i><i style="width:10%;background:${t.c10}"></i></div>
      <div class="tpl-meta">
        <div class="tpl-meta-head">
          <b>${esc(p.label)}</b>
          <span class="tpl-meta-badges"><span class="tpl-lift-pill">提气 ${p.liftScore}</span><span class="tpl-style-tag">${esc(stName)}</span></span>
        </div>
        <p>${esc(p.summary)}</p>
      </div>
    </button>`;
  }).join('');

  const sel = presets.find((p) => p.id === tplSelectedId) || presets[0];
  if (sel) {
    const stName = ARTICLE_STYLES.find((s) => s.id === sel.articleStyle)?.name || '封面特稿';
    const dot = (c) => `<i class="tpl-sw-dot" style="background:${c}"></i>`;
    $('tplSelInfo').innerHTML = `已选：<b>${esc(sel.label)}</b> · ${dot(sel.kit.c60)}${dot(sel.kit.c30)}${dot(sel.kit.c10)} ${esc(sel.kit.c60)} / ${esc(sel.kit.c30)} / ${esc(sel.kit.c10)} · 推文「${esc(stName)}」`;
  }
}

function openTemplateGallery() {
  renderTemplateGallery();
  const dlg = $('tplDialog');
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else dlg.setAttribute('open', '');
}

function closeModal(id) {
  const dlg = $(id);
  if (!dlg) return;
  if (typeof dlg.close === 'function') dlg.close();
  else dlg.removeAttribute('open');
}

/* ==================== VIEW 3: COMPARE & SELECTIVE ADOPT ==================== */
async function renderCompare() {
  await flushSaves();
  const pl = session.payload;
  const revs = pl.revisions || [];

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

  const varChip = cmpFormat !== 'article'
    ? `<button type="button" class="btn ghost xs" data-adopt="variant:${cmpFormat}">仅采用此画幅版式</button>`
    : '<button type="button" class="btn ghost xs" data-adopt="articleStyle">仅采用推文版式流派</button>';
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
      const styleId = normalizeArticleStyle(item.snapshot.articleStyle || 'feature');
      const logo = await getLogoAnalysis(item.snapshot.logo);
      const logoImg = logo?.maskUrl ? await tintLogo(logo.maskUrl, getOpeningLogoColor(styleId, item.tokens), 36) : null;
      const ty = item.snapshot.typography || { size: 16, lh: 1.85 };
      const compiled = compileArticle(hydrated, item.tokens, item.snapshot.kit, { articleStyle: styleId, size: ty.size, lh: ty.lh, logoImg, forExport: true });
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

/* ---------------- Undo / Redo & Inline Formatting Helpers ---------------- */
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

function applyInlineFormat(kind) {
  const el = lastFocusedField;
  if (!el || !['TEXTAREA', 'INPUT'].includes(el.tagName) || !document.body.contains(el)) {
    toast('请先点击任意正文或列表输入框，选中文字后再套用格式');
    return;
  }
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const selected = el.value.slice(start, end) || (kind === 'link' ? '链接文字' : '重点内容');
  let wrapped = selected;
  if (kind === 'bold') wrapped = `**${selected}**`;
  else if (kind === 'mark') wrapped = `==${selected}==`;
  else if (kind === 'italic') wrapped = `*${selected}*`;
  else if (kind === 'code') wrapped = `\`${selected}\``;
  else if (kind === 'link') wrapped = `[${selected}](https://example.com)`;

  el.value = el.value.slice(0, start) + wrapped + el.value.slice(end);
  el.focus();
  el.setSelectionRange(start, start + wrapped.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function openInsertDialog(afterIdx = null, replaceIdx = null) {
  insertAfterIdx = afterIdx;
  replaceEmptySlashIdx = replaceIdx;
  const dlg = $('insertDialog');
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else dlg.setAttribute('open', '');
}

function insertBlockAt(type) {
  const def = BLOCK_CATALOG.find((x) => x.t === type);
  if (!def || !session.payload) return;
  const list = (session.payload.working.article || []).map((x) => structuredClone(x));
  const block = def.make();

  if (typeof replaceEmptySlashIdx === 'number' && list[replaceEmptySlashIdx]) {
    list[replaceEmptySlashIdx] = block;
  } else {
    let pos;
    if (typeof insertAfterIdx === 'number' && insertAfterIdx >= 0 && insertAfterIdx < list.length) {
      pos = insertAfterIdx + 1;
    } else if (activeBlockId) {
      const found = list.findIndex((b) => b.id === activeBlockId);
      pos = found >= 0 ? found + 1 : list.length;
    } else {
      const footerIdx = list.findIndex((x) => x.t === 'people' || x.t === 'cta');
      pos = footerIdx >= 0 ? footerIdx : list.length;
    }
    list.splice(pos, 0, block);
  }
  insertAfterIdx = null;
  replaceEmptySlashIdx = null;
  activeBlockId = block.id;

  if (writePane === 'markdown') {
    queueSave({ article: list });
    renderWrite();
    toast(`已插入「${def.label}」`);
    return;
  }

  queueSave({ article: list });
  renderWrite().then(() => {
    const card = $('wBlocks').querySelector(`[data-blk-id="${block.id}"]`);
    card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card?.querySelector('textarea, input[type="text"]')?.focus();
  });
}

function mutateArticle(mutator, { reRenderEditor = false } = {}) {
  if (!session.payload) return;
  const list = (session.payload.working.article || []).map((x) => structuredClone(x));
  mutator(list);
  queueSave({ article: list });
  if (reRenderEditor) {
    renderWrite();
  } else {
    schedulePreviewRefresh();
  }
}

/* ---------------- Event Bindings ---------------- */
function bindEvents() {
  // Populate insert chips & modal
  $('wAddChips').innerHTML = BLOCK_CATALOG.map(
    (b) => `<button type="button" data-quick-insert="${b.t}" title="${esc(b.hint)}">${esc(b.label)}</button>`,
  ).join('');
  $('insertDialogGrid').innerHTML = BLOCK_CATALOG.map(
    (b) => `<button type="button" class="insert-card" data-dlg-insert="${b.t}"><span class="ic">${esc(b.icon)}</span><div><b>${esc(b.label)}</b><span>${esc(b.hint)}</span></div></button>`,
  ).join('');

  // Topbar Navigation
  $('roomNav').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-room]');
    if (!b || b.dataset.room === room) return;
    clearToast();
    auditOpen = false;
    $('auditDrawer').hidden = true;
    room = b.dataset.room;
    queueSave({}, { room }, { recordUndo: false });
    renderAll();
  });

  $('projSelect').addEventListener('change', async (e) => {
    const val = e.target.value;
    if (val === '__tpl__') {
      updateTopbar();
      openTemplateGallery();
      return;
    }
    clearPendingTimers();
    await flushSaves();
    lastExport = null;
    tryOnTpl = null;
    renderTryOnBar();
    try {
      const next = val === '__new__'
        ? await callServer('app_create_project', { label: '新活动', room: room === 'write' ? 'write' : 'press' })
        : await callServer('app_get_project', { projectId: val });
      if (next) hydrateFromServerPayload(next, { resetHistory: true });
    } catch (err) {
      toast(`切换项目失败：${err.message}`);
    }
  });

  // Template Gallery Modal
  $('btnTemplates').addEventListener('click', openTemplateGallery);
  $('tplClose').addEventListener('click', () => closeModal('tplDialog'));
  $('tplCats').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tpl-cat]');
    if (!b) return;
    tplCategory = b.dataset.tplCat;
    renderTemplateGallery();
  });
  $('tplGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.tpl-card[data-tpl-id]');
    if (!card) return;
    tplSelectedId = card.dataset.tplId;
    renderTemplateGallery();
  });

  $('btnTplNewBlank').addEventListener('click', async () => {
    closeModal('tplDialog');
    await flushSaves();
    const next = await callServer('app_create_project', { label: '新活动', room: room === 'write' ? 'write' : 'press' });
    if (next) {
      hydrateFromServerPayload(next, { resetHistory: true });
      toast('已新建空白活动（无示例二维码）');
    }
  });

  $('btnTplTryOn').addEventListener('click', () => {
    const presets = session.payload?.presets || [];
    const tpl = presets.find((p) => p.id === tplSelectedId);
    if (!tpl) return;
    tryOnTpl = tpl;
    closeModal('tplDialog');
    renderTryOnBar();
    renderAll();
    toast(`正在用你的文案试排「${tpl.label}」`);
  });

  $('btnTplStyleOnly').addEventListener('click', async () => {
    if (!session.payload) return;
    closeModal('tplDialog');
    await flushSaves();
    try {
      const updated = await callServer('app_apply_template', {
        projectId: session.payload.projectId,
        templateId: tplSelectedId,
        mode: 'style_only',
      });
      if (updated) {
        tryOnTpl = null;
        hydrateFromServerPayload(updated);
        toast(`已套用「${updated.appliedTemplate?.label}」视觉与推文流派（保留原有文案与素材）`);
      }
    } catch (err) {
      toast(`套用失败：${err.message}`);
    }
  });

  $('btnTplCreate').addEventListener('click', async () => {
    closeModal('tplDialog');
    await flushSaves();
    try {
      const updated = await callServer('app_apply_template', {
        projectId: session.payload?.projectId,
        templateId: tplSelectedId,
        mode: 'new_project',
      });
      if (updated) {
        tryOnTpl = null;
        hydrateFromServerPayload(updated, { resetHistory: true });
        toast(`已基于模板「${updated.appliedTemplate?.label}」新建项目（已自动清除示例二维码）`);
      }
    } catch (err) {
      toast(`新建失败：${err.message}`);
    }
  });

  // Live Try-On Bar actions
  $('btnTryOnCancel').addEventListener('click', () => {
    tryOnTpl = null;
    renderTryOnBar();
    renderAll();
    toast('已退出试排，恢复原视觉方案');
  });
  $('btnTryOnApply').addEventListener('click', async () => {
    if (!tryOnTpl || !session.payload) return;
    const tplId = tryOnTpl.id;
    tryOnTpl = null;
    renderTryOnBar();
    await flushSaves();
    const updated = await callServer('app_apply_template', {
      projectId: session.payload.projectId,
      templateId: tplId,
      mode: 'style_only',
    });
    if (updated) {
      hydrateFromServerPayload(updated);
      toast(`已正式采用「${updated.appliedTemplate?.label}」的配色与推文版式`);
    }
  });

  // Undo, Redo & Snapshot Dialog
  $('btnUndo').addEventListener('click', performUndo);
  $('btnRedo').addEventListener('click', performRedo);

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
  $('commitCancel').addEventListener('click', () => closeModal('commitDialog'));
  $('commitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const note = $('commitNote').value.trim();
    closeModal('commitDialog');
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

  // Conflict bar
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
  $('revPill').addEventListener('click', () => { room = 'compare'; renderAll(); });

  $('btnSyncCtx').addEventListener('click', () => pushContextToAgent('手动同步工作台状态'));
  $('agentStrip').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-ask]');
    if (b) askAgent(b.dataset.ask, { autoIterate: b.dataset.auto !== '0' });
  });

  // ==================== PRESS ROOM EVENTS ====================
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

  $('logoFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUri = await resizeUploadedImage(file, 900);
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
  });

  $('qrFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUri = await resizeUploadedImage(file, 800);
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

  // ==================== WRITING ROOM EVENTS (LIVE IN-PLACE + IME SAFE) ====================
  $('viewWrite').addEventListener('compositionstart', () => { imeComposing = true; });
  $('viewWrite').addEventListener('compositionend', () => { imeComposing = false; schedulePreviewRefresh(); });

  $('wEditorCol').addEventListener('focusin', (e) => {
    if (['TEXTAREA', 'INPUT'].includes(e.target.tagName)) lastFocusedField = e.target;
    const card = e.target.closest('.w-blk[data-blk-id]');
    if (card && card.dataset.blkId !== activeBlockId) {
      activeBlockId = card.dataset.blkId;
      $('wBlocks').querySelectorAll('.w-blk.active').forEach((el) => el.classList.remove('active'));
      card.classList.add('active');
    }
  });

  // Metadata fields live input (zero re-render cursor jump!)
  const ED_META_MAP = { edTitle: 'title', edOrg: 'org', edKicker: 'kicker', edHook: 'hook', edDigest: 'digest', edSeries: 'series' };
  $('wDoc').querySelector('.w-doc-meta').addEventListener('input', (e) => {
    const field = ED_META_MAP[e.target.id];
    if (!field) return;
    if (e.target.tagName === 'TEXTAREA') autoGrow(e.target);
    if (field === 'title') $('edTitleCount').textContent = `${e.target.value.trim().length}/42`;
    queueSave({ [field]: e.target.value });
    schedulePreviewRefresh();
  });

  // Markdown mode live input
  $('mdTitle').addEventListener('input', () => {
    queueSave({ title: $('mdTitle').value });
    schedulePreviewRefresh();
  });
  $('mdArea').addEventListener('input', () => {
    const startEpoch = session.epoch;
    clearTimeout(mdTimer);
    mdTimer = setTimeout(() => {
      if (session.epoch !== startEpoch) return;
      queueSave({ article: markdownToBlocks($('mdArea').value, session.payload?.working?.article || []) });
      renderWritePreview();
    }, 180);
  });

  // Block-level live inputs
  $('wBlocks').addEventListener('input', (e) => {
    const el = e.target;
    if (el.tagName === 'TEXTAREA') autoGrow(el);

    if (el.dataset.wf) { queueSave({ [el.dataset.wf]: el.value }); schedulePreviewRefresh(); return; }
    if (el.dataset.wdf) { queueSave({ date: { [el.dataset.wdf]: el.value } }); schedulePreviewRefresh(); return; }
    if (el.dataset.pplName !== undefined || el.dataset.pplRole !== undefined) {
      const idx = Number(el.dataset.pplName ?? el.dataset.pplRole);
      const ppl = (session.payload.working.people || []).map((p) => ({ ...p }));
      if (ppl[idx]) {
        if (el.dataset.pplName !== undefined) ppl[idx].name = el.value;
        else ppl[idx].role = el.value;
        queueSave({ people: ppl });
        schedulePreviewRefresh();
      }
      return;
    }

    const blkIdx = Number(el.dataset.blkIdx);
    if (!Number.isFinite(blkIdx)) return;

    // Slash command on empty paragraph -> open insert picker
    if (el.dataset.bf === 'x' && el.value.trim() === '/' && session.payload.working.article?.[blkIdx]?.t === 'p') {
      openInsertDialog(null, blkIdx);
      return;
    }

    mutateArticle((list) => {
      const cur = list[blkIdx];
      if (!cur) return;
      if (el.dataset.bf) cur[el.dataset.bf] = el.value;
      else if (el.dataset.listI !== undefined) {
        cur.items = cur.items || [];
        cur.items[Number(el.dataset.listI)] = el.value;
      } else if (el.dataset.metV !== undefined) {
        cur.items = cur.items || [];
        if (cur.items[Number(el.dataset.metV)]) cur.items[Number(el.dataset.metV)].v = el.value;
      } else if (el.dataset.metL !== undefined) {
        cur.items = cur.items || [];
        if (cur.items[Number(el.dataset.metL)]) cur.items[Number(el.dataset.metL)].l = el.value;
      } else if (el.dataset.galCap !== undefined) {
        cur.items = cur.items || [];
        if (cur.items[Number(el.dataset.galCap)]) cur.items[Number(el.dataset.galCap)].caption = el.value;
      } else if (el.dataset.thC !== undefined) {
        cur.headers = cur.headers || [];
        cur.headers[Number(el.dataset.thC)] = el.value;
      } else if (el.dataset.tdRc !== undefined) {
        const [r, c] = el.dataset.tdRc.split(':').map(Number);
        cur.rows = cur.rows || [];
        cur.rows[r] = cur.rows[r] || [];
        cur.rows[r][c] = el.value;
      }
    });
  });

  // Block-level changes (type convert & real photo/QR uploads bound to project+blockId)
  $('wBlocks').addEventListener('change', async (e) => {
    const el = e.target;
    if (el.dataset.blkConvert !== undefined) {
      const idx = Number(el.dataset.blkConvert);
      const targetType = el.value;
      mutateArticle((list) => {
        if (list[idx]) list[idx] = convertBlock(list[idx], targetType);
      }, { reRenderEditor: true });
      return;
    }

    const file = el.files?.[0];
    if (!file) return;
    const startProjectId = session.payload?.projectId;
    try {
      const dataUri = await resizeUploadedImage(file, el.dataset.qrUpload ? 800 : 1600);
      const up = await callServer('app_upload_asset', { dataUri });
      assetCache.set(up.assetRef, dataUri);
      if (session.payload?.projectId !== startProjectId) return;

      if (el.dataset.qrUpload) {
        queueSave({ qr: up.assetRef }, null, { immediate: true });
        renderWrite();
        toast('已上传二维码并同步至制版室');
      } else if (el.dataset.imgUpload !== undefined) {
        const idx = Number(el.dataset.imgUpload);
        const targetId = session.payload.working.article?.[idx]?.id;
        mutateArticle((list) => {
          const hit = list.find((b) => b.id === targetId) || list[idx];
          if (hit) hit.src = up.assetRef;
        }, { reRenderEditor: true });
        toast('正文配图已上传并同步预览');
      } else if (el.dataset.galUpload !== undefined) {
        const [idxStr, giStr] = el.dataset.galUpload.split(':');
        const idx = Number(idxStr), gi = Number(giStr);
        const targetId = session.payload.working.article?.[idx]?.id;
        mutateArticle((list) => {
          const hit = list.find((b) => b.id === targetId) || list[idx];
          if (hit?.items?.[gi]) hit.items[gi].src = up.assetRef;
        }, { reRenderEditor: true });
        toast(`组图第 ${gi + 1} 张已上传`);
      }
    } catch (err) {
      toast(`图片上传失败：${err.message}`);
    } finally {
      el.value = '';
    }
  });

  // Enter inside a list item creates a new item smoothly!
  $('wBlocks').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !imeComposing && e.target.dataset.listI !== undefined) {
      e.preventDefault();
      const idx = Number(e.target.dataset.blkIdx);
      const itemIdx = Number(e.target.dataset.listI);
      mutateArticle((list) => {
        const cur = list[idx];
        if (!cur) return;
        cur.items = cur.items || [];
        cur.items.splice(itemIdx + 1, 0, '');
      }, { reRenderEditor: true });
      setTimeout(() => {
        $('wBlocks').querySelector(`textarea[data-blk-idx="${idx}"][data-list-i="${itemIdx + 1}"]`)?.focus();
      }, 20);
    }
  });

  // Writing Room Click Delegator
  $('outlineBackdrop').addEventListener('click', () => {
    outlineDrawerOpen = false;
    renderWriteEditor();
  });

  $('viewWrite').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) {
      if (b.id === 'btnToggleOutline') {
        if (window.innerWidth <= 1220) outlineDrawerOpen = !outlineDrawerOpen;
        else outlineOpen = !outlineOpen;
        renderWriteEditor();
        return;
      }
      if (b.id === 'btnCloseOutline') { outlineDrawerOpen = false; renderWriteEditor(); return; }
      if (b.id === 'btnOpenInsert') { openInsertDialog(null, null); return; }
      if (b.id === 'btnCopyTitle' || b.id === 'btnCopyTitleFoot') { copyPlainText(session.payload?.working?.title || '', '公众号标题'); return; }
      if (b.id === 'btnCopyDigest') {
        const w = session.payload?.working;
        copyPlainText(w?.digest || w?.hook || '', '分享摘要');
        return;
      }
      if (b.id === 'btnAuditToggle') { auditOpen = !auditOpen; $('auditDrawer').hidden = !auditOpen; return; }
      if (b.id === 'btnAuditClose') { auditOpen = false; $('auditDrawer').hidden = true; return; }
      if (b.id === 'btnAiTitles') {
        askAgent('请结合我当前文章正文与开篇导语，为我拟 3 个不同风格的公众号标题（① 信息直给型 ② 悬念钩子型 ③ 收获利益点型），控制在 32 字以内供我挑选。', { autoIterate: false });
        return;
      }
      if (b.id === 'btnSwitchBannerFocus') {
        queueSave({ variants: { banner: 2 } }, null, { immediate: true });
        renderWritePreview();
        toast('已将 2.35:1 头图切换为「双锚 · 转发聚焦」版式');
        return;
      }
      if (b.dataset.fmt) { applyInlineFormat(b.dataset.fmt); return; }
      if (b.dataset.pane) {
        if (writePane === 'markdown' && b.dataset.pane !== 'markdown' && mdTimer) {
          clearTimeout(mdTimer);
          mdTimer = null;
          queueSave({ article: markdownToBlocks($('mdArea').value, session.payload?.working?.article || []) });
        }
        outlineDrawerOpen = false;
        writePane = b.dataset.pane;
        renderWrite();
        return;
      }
      if (b.dataset.pv) { pvView = b.dataset.pv; renderWritePreview(); return; }
      if (b.dataset.articleStyle) {
        const st = ARTICLE_STYLES.find((x) => x.id === b.dataset.articleStyle);
        if (!st) return;
        activeBlockId = null;
        queueSave({ articleStyle: st.id, typography: { size: st.defaultSize, lh: st.defaultLh } });
        renderWrite();
        toast(`推文已切换为「${st.name}」版式流派`);
        return;
      }
      if (b.dataset.font) { queueSave({}, { font: b.dataset.font }, { recordUndo: false }); renderWritePreview(); return; }
      if (b.closest('#segSize')) { queueSave({ typography: { size: Number(b.dataset.v) } }); renderWritePreview(); return; }
      if (b.closest('#segLh')) { queueSave({ typography: { lh: Number(b.dataset.v) } }); renderWritePreview(); return; }
      if (b.dataset.quickInsert) { insertBlockAt(b.dataset.quickInsert); return; }

      // Synced module quick jumps from Outline
      if (b.dataset.focusMeta === 'opening') {
        outlineDrawerOpen = false; renderWriteEditor();
        $('edHook')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('edHook')?.focus();
        return;
      }
      if (b.dataset.jumpType) {
        outlineDrawerOpen = false; renderWriteEditor();
        const idx = (session.payload?.working?.article || []).findIndex((x) => x.t === b.dataset.jumpType);
        if (idx >= 0) {
          $('wBlocks').querySelector(`[data-blk-card="${idx}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          $('page').querySelector(`[data-blk="${idx}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          insertBlockAt(b.dataset.jumpType);
        }
        return;
      }

      // Block action buttons
      if (b.dataset.blkAct) {
        const idx = Number(b.dataset.blkIdx);
        const act = b.dataset.blkAct;
        if (act === 'ins') { openInsertDialog(idx, null); return; }
        mutateArticle((list) => {
          if (act === 'up' && idx > 0) [list[idx - 1], list[idx]] = [list[idx], list[idx - 1]];
          else if (act === 'down' && idx < list.length - 1) [list[idx + 1], list[idx]] = [list[idx], list[idx + 1]];
          else if (act === 'dup' && list[idx]) {
            const copy = structuredClone(list[idx]);
            copy.id = makeBlockId();
            list.splice(idx + 1, 0, copy);
            activeBlockId = copy.id;
          } else if (act === 'del') {
            list.splice(idx, 1);
            activeBlockId = null;
          }
        }, { reRenderEditor: true });
        return;
      }

      if (b.dataset.blkAi !== undefined) {
        const idx = Number(b.dataset.blkAi);
        const blk = session.payload?.working?.article?.[idx];
        if (blk) {
          const text = blk.x || (blk.items || []).join('；');
          askAgent(`请帮我精简并润色这篇推文的第 ${idx + 1} 块（ID: ${blk.id}，类型: ${BLOCK_LABELS[blk.t] || blk.t}），原文为：「${text}」。请先给出 2 个更自然凝练的改写建议并标注字数变化，等我确认再写入。`, { autoIterate: false });
        }
        return;
      }

      // List / Metrics / Gallery / Table / People / CTA internal buttons
      if (b.dataset.listAdd) {
        const idx = Number(b.dataset.blkIdx);
        mutateArticle((list) => { list[idx].items = [...(list[idx].items || []), '']; }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.listDel !== undefined) {
        const idx = Number(b.dataset.blkIdx), li = Number(b.dataset.listDel);
        mutateArticle((list) => { list[idx].items = (list[idx].items || []).filter((_, i) => i !== li); }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.metAdd) {
        const idx = Number(b.dataset.blkIdx);
        mutateArticle((list) => { list[idx].items = [...(list[idx].items || []), { v: '100%', l: '新指标说明' }]; }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.metDel !== undefined) {
        const idx = Number(b.dataset.blkIdx), mi = Number(b.dataset.metDel);
        mutateArticle((list) => { list[idx].items = (list[idx].items || []).filter((_, i) => i !== mi); }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.galAdd) {
        const idx = Number(b.dataset.blkIdx);
        mutateArticle((list) => { list[idx].items = [...(list[idx].items || []), { src: '', caption: '' }]; }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.galDel !== undefined) {
        const idx = Number(b.dataset.blkIdx), gi = Number(b.dataset.galDel);
        mutateArticle((list) => { list[idx].items = (list[idx].items || []).filter((_, i) => i !== gi); }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.tblAddrow) {
        const idx = Number(b.dataset.blkIdx);
        mutateArticle((list) => {
          const cols = Math.max(1, (list[idx].headers || []).length);
          list[idx].rows = [...(list[idx].rows || []), Array(cols).fill('')];
        }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.tblAddcol) {
        const idx = Number(b.dataset.blkIdx);
        mutateArticle((list) => {
          list[idx].headers = [...(list[idx].headers || []), `列 ${(list[idx].headers || []).length + 1}`];
          list[idx].rows = (list[idx].rows || []).map((r) => [...r, '']);
        }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.tblDelrow !== undefined) {
        const idx = Number(b.dataset.blkIdx), ri = Number(b.dataset.tblDelrow);
        mutateArticle((list) => { list[idx].rows = (list[idx].rows || []).filter((_, i) => i !== ri); }, { reRenderEditor: true });
        return;
      }
      if (b.dataset.pplAdd) {
        const ppl = [...(session.payload.working.people || []), { name: '', role: '' }];
        queueSave({ people: ppl });
        renderWrite();
        return;
      }
      if (b.dataset.pplDel !== undefined) {
        const pi = Number(b.dataset.pplDel);
        const ppl = (session.payload.working.people || []).filter((_, i) => i !== pi);
        queueSave({ people: ppl });
        renderWrite();
        return;
      }
      if (b.dataset.ctaType) {
        queueSave({ ctaType: b.dataset.ctaType });
        renderWrite();
        return;
      }
      if (b.dataset.qrClear) {
        queueSave({ qr: '' }, null, { immediate: true });
        renderWrite();
        toast('已清除报名二维码');
        return;
      }
    }

    // TOC jump -> scroll BOTH left editor and right preview!
    const tocLi = e.target.closest('#toc li[data-jump-idx]');
    if (tocLi) {
      const idx = Number(tocLi.dataset.jumpIdx);
      outlineDrawerOpen = false;
      if (writePane === 'markdown') { writePane = 'edit'; renderWrite(); }
      else renderWriteEditor();
      $('wBlocks').querySelector(`[data-blk-card="${idx}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      $('page').querySelector(`[data-blk="${idx}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // Clicking a rendered block in the right preview highlights & scrolls to it in the left editor!
    const pvBlk = e.target.closest('#page .blk');
    if (pvBlk) {
      if (pvBlk.dataset.blk === 'opening') {
        if (window.innerWidth <= 1040) { writePane = 'edit'; renderWriteEditor(); }
        $('edHook')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('edHook')?.focus();
      } else {
        const idx = Number(pvBlk.dataset.blk);
        const target = session.payload?.working?.article?.[idx];
        if (target) {
          activeBlockId = target.id;
          if (window.innerWidth <= 1040) { writePane = 'edit'; renderWriteEditor(); }
          const card = $('wBlocks').querySelector(`[data-blk-card="${idx}"]`);
          card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          card?.querySelector('textarea, input[type="text"]')?.focus();
        }
      }
    }
  });

  // Insert Dialog events
  $('insertClose').addEventListener('click', () => closeModal('insertDialog'));
  $('insertDialogGrid').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-dlg-insert]');
    if (!btn) return;
    closeModal('insertDialog');
    insertBlockAt(btn.dataset.dlgInsert);
  });

  // ==================== COMPARE & SELECTIVE ADOPT EVENTS ====================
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
      if (b.dataset.exportRev) { runPackExport(Number(b.dataset.exportRev)); return; }
    }
    const card = e.target.closest('.rev-item[data-rev-card]');
    if (card) { cmpRevA = Number(card.dataset.revCard); renderCompare(); }
  });

  $('exportTray').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-open-uri]');
    if (b) openLocalFileInHost(b.dataset.openUri);
  });

  // Lightbox & Keyboard shortcuts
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
      else if (outlineDrawerOpen) { outlineDrawerOpen = false; renderWriteEditor(); }
      else if (auditOpen) { auditOpen = false; $('auditDrawer').hidden = true; }
    } else if (lbFormat) {
      if (e.key === 'ArrowLeft') stepLb(-1);
      else if (e.key === 'ArrowRight') stepLb(1);
    }
  });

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
  window.addEventListener('resize', () => {
    clearTimeout(rz);
    rz = setTimeout(() => {
      if (window.innerWidth <= 1220) outlineDrawerOpen = false;
      if (session.payload) renderAll();
    }, 120);
  });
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
    if (!session.receivedToolResult && !session.payload) {
      const data = await callServer('app_get_project', {});
      if (!session.receivedToolResult && data) hydrateFromServerPayload(data);
    }
  } catch (err) {
    setSaveState(`连接宿主失败：${err.message}`);
  }
}

boot();
