/**
 * Duplex · Writing Room controller
 *
 * Provides a calm, authentic 390px WeChat reading surface with:
 * - Click-to-edit structured blocks (inline contextual drawer, zero resting clutter)
 * - `/` slash-menu and left-rail module insertion
 * - Seamless `实景编辑 | Markdown` toggle with bidirectional sync
 * - Live two-way sync of event facts, speakers, hook, logo & QR with Press Room
 * - Real one-click rich WeChat clipboard copy (with rasterised PNG motif strip + logo)
 */

import { tintLogo } from '../system/motif.js';
import { renderPoster } from '../system/posters.js';
import { buildCopyHelperHtml } from '../system/offline.js';
import { CTA_TYPES, ARTICLE_STYLES, compileArticle, getOpeningLogoColor, normalizeArticleStyle } from '../system/article.js';
import { BLOCK_CATALOG, BLOCK_LABELS, blocksToMarkdown, markdownToBlocks } from '../system/blocks.js';
import { patch } from '../system/kit.js';
import {
  copyText,
  copyWeChatArticle,
  downloadArticleImages,
  exportPosterPng,
  prepareWeChatExport, triggerDownload,
} from '../system/io.js';

const $ = (id) => document.getElementById(id);
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createWriteRoom(ctx) {
  let editing = null; // null | 'opening' | number (block index)
  let lastCompiled = null;
  let renderSerial = 0;

  function setSegActive(id, val) {
    $(id)?.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.v) === Number(val));
    });
  }

  function renderInserts() {
    const html = BLOCK_CATALOG.map(
      (b) => `<button type="button" data-insert="${b.t}" title="${esc(b.hint)}">${esc(b.label)}</button>`,
    ).join('');
    $('inserts').innerHTML = html;
    if ($('mobileInserts')) $('mobileInserts').innerHTML = html;
  }

  function buildEditorHtml(key, scene) {
    const isOpening = key === 'opening';
    const b = isOpening ? { t: 'opening' } : scene.article[key];
    if (!b) return '';
    const label = BLOCK_LABELS[b.t] || b.t;
    const controls = isOpening
      ? '<button type="button" class="done" data-ed="done">完成</button>'
      : `<button type="button" data-ed="up" title="上移">↑</button>
         <button type="button" data-ed="down" title="下移">↓</button>
         <button type="button" class="del" data-ed="del" title="删除">删除</button>
         <button type="button" class="done" data-ed="done">完成</button>`;

    let fields = '';
    if (isOpening) {
      fields = `
        <label class="ed-fld"><span>开篇小标（与海报同步）</span><input data-f="kicker" value="${esc(scene.kicker)}" /></label>
        <label class="ed-fld"><span>系列编号</span><input data-f="series" value="${esc(scene.series)}" /></label>
        <label class="ed-fld"><span>开篇导语（与海报同步）</span><textarea rows="3" data-f="hook">${esc(scene.hook)}</textarea></label>
        <div class="ed-row" style="margin-top:8px">
          <label class="ed-upload">替换品牌 Logo<input type="file" accept="image/*" data-upload="logo" hidden /></label>
          <span class="note">自动抠图并同步至制版室</span>
        </div>`;
    } else if (b.t === 'p' || b.t === 'h2' || b.t === 'h3' || b.t === 'code') {
      const hint = b.t === 'p' ? '支持 **加粗**、==高亮==、[链接](https://...)；清空后输入 / 可插入新模块' : (b.t === 'h2' ? '章节标题（编号与 10% 记号条自动生成）' : '内容');
      fields = `<label class="ed-fld"><span>${hint}</span><textarea rows="${b.t === 'h2' || b.t === 'h3' ? 2 : 4}" data-bf="x">${esc(b.x || '')}</textarea></label>
        <div class="slash-menu" id="slashMenu" hidden>
          <div class="slash-head">输入 / 快速插入模块</div>
          <div class="slash-list">${BLOCK_CATALOG.map((it) => `<button type="button" data-slash="${it.t}"><b>${esc(it.label)}</b><span>${esc(it.hint)}</span></button>`).join('')}</div>
        </div>`;
    } else if (b.t === 'quote') {
      fields = `
        <label class="ed-fld"><span>引文内容</span><textarea rows="3" data-bf="x">${esc(b.x || '')}</textarea></label>
        <label class="ed-fld"><span>出处 / 作者</span><input data-bf="by" value="${esc(b.by || '')}" /></label>`;
    } else if (b.t === 'list') {
      fields = `<label class="ed-fld"><span>每行一条要点（自动生成 01 / 02 编号）</span><textarea rows="5" data-bf="items">${esc((b.items || []).join('\n'))}</textarea></label>`;
    } else if (b.t === 'metrics') {
      fields = `<label class="ed-fld"><span>每行一项，格式：数值 | 说明（最多 3 列）</span><textarea rows="4" data-bf="metrics">${esc((b.items || []).map((it) => `${it.v} | ${it.l}`).join('\n'))}</textarea></label>`;
    } else if (b.t === 'callout') {
      fields = `
        <label class="ed-fld"><span>提示标题（可选）</span><input data-bf="title" value="${esc(b.title || '')}" /></label>
        <label class="ed-fld"><span>提示正文</span><textarea rows="3" data-bf="x">${esc(b.x || '')}</textarea></label>`;
    } else if (b.t === 'gallery') {
      const items = b.items?.length ? b.items : [{ src: '', caption: '' }, { src: '', caption: '' }];
      fields = items.map((it, i) => `
        <div class="ed-fld">
          <span>图 ${i + 1} 说明</span>
          <div class="ed-row">
            <input data-gal-cap="${i}" value="${esc(it.caption || '')}" placeholder="图注" />
            ${it.src ? `<button class="btn ghost xs" data-clear="${i}">清除图片</button>` : ''}
            <label class="ed-upload">换图<input type="file" accept="image/*" data-gal-file="${i}" hidden /></label>
          </div>
        </div>`).join('');
    } else if (b.t === 'image') {
      fields = `
        <label class="ed-fld"><span>图注</span><input data-bf="caption" value="${esc(b.caption || '')}" /></label>
        ${b.src ? '<button class="btn ghost xs" data-clear="image">清除图片</button>' : ''}
        <label class="ed-upload">上传替换图片<input type="file" accept="image/*" data-img-file="1" hidden /></label>`;
    } else if (b.t === 'table') {
      const mdTbl = [(b.headers || []).join(' | '), ...(b.rows || []).map((r) => r.join(' | '))].join('\n');
      fields = `<label class="ed-fld"><span>第一行为表头，竖线 | 分隔列</span><textarea rows="5" data-bf="table">${esc(mdTbl)}</textarea></label>`;
    } else if (b.t === 'facts') {
      fields = `
        <div class="ed-grid">
          <label class="ed-fld"><span>年份</span><input data-df="y" value="${esc(scene.date.y)}" /></label>
          <label class="ed-fld"><span>月.日</span><input data-df="md" value="${esc(scene.date.md)}" /></label>
          <label class="ed-fld"><span>星期</span><input data-df="weekday" value="${esc(scene.date.weekday)}" /></label>
          <label class="ed-fld"><span>时间</span><input data-df="time" value="${esc(scene.date.time)}" /></label>
        </div>
        <label class="ed-fld" style="margin-top:8px"><span>地点（与海报同步）</span><input data-f="place" value="${esc(scene.place)}" /></label>`;
    } else if (b.t === 'people') {
      const rows = (scene.people || []).map((p, i) => `
        <div class="ed-row">
          <input data-ppl-name="${i}" value="${esc(p.name)}" placeholder="姓名" />
          <input data-ppl-role="${i}" value="${esc(p.role)}" placeholder="身份 / 简介" />
          <button type="button" class="btn ghost xs" data-ppl-del="${i}">×</button>
        </div>`).join('');
      fields = `
        <div class="ed-fld"><span>嘉宾 / 主讲名单（与海报同步）</span>${rows}</div>
        <button type="button" class="ed-upload" data-ppl-add="1">+ 添加一位</button>`;
    } else if (b.t === 'cta') {
      fields = `
        <label class="ed-fld"><span>报名引导语（与海报同步）</span><input data-f="cta" value="${esc(scene.cta)}" /></label>
        <div class="ed-row" style="margin-top:8px">
          <label class="ed-upload">替换报名二维码<input type="file" accept="image/*" data-upload="qr" hidden /></label>
          <span class="note">同步更新至所有带码海报</span>
        </div>`;
    }

    return `<div class="blk-ed" data-ed-wrap="1">
      <div class="blk-ed-top"><span class="blk-ed-tag">${esc(label)}</span><div class="blk-ed-acts">${controls}</div></div>
      ${fields}
    </div>`;
  }

  function mountInlineEditor(scene) {
    if (editing === null) return;
    const sel = editing === 'opening' ? '[data-blk="opening"]' : `[data-blk="${editing}"]`;
    const host = $('page').querySelector(sel);
    if (!host) { editing = null; return; }
    host.classList.add('editing');
    const holder = document.createElement('div');
    holder.innerHTML = buildEditorHtml(editing, scene);
    const ed = holder.firstElementChild;
    host.appendChild(ed);
    const firstInput = ed.querySelector('textarea, input:not([type="file"])');
    if (firstInput) firstInput.focus();
  }

  function insertBlock(type) {
    const def = BLOCK_CATALOG.find((x) => x.t === type);
    if (!def) return;
    const { scene } = ctx.current();
    const list = scene.article.map((b) => structuredClone(b));
    ctx.state.previewView = 'article';
    const block = def.make();
    let pos;
    if (typeof editing === 'number' && editing >= 0 && editing < list.length) {
      pos = editing + 1;
    } else {
      // Insert before trailing people/cta blocks so footer rhythm stays intact
      const footerIdx = list.findIndex((b) => b.t === 'people' || b.t === 'cta');
      pos = footerIdx >= 0 ? footerIdx : list.length;
    }
    list.splice(pos, 0, block);
    patch(ctx.state, ctx.state.sceneId, 'article', list);
    if (ctx.state.writeMode === 'markdown') {
      $('mdArea').value = blocksToMarkdown(list);
      ctx.render();
      ctx.toast(`已插入「${def.label}」`);
    } else {
      editing = pos;
      ctx.render().then(() => {
        const el = $('page').querySelector(`[data-blk="${pos}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  }

  function updateBlock(idx, mutator) {
    const { scene } = ctx.current();
    const list = scene.article.map((b) => structuredClone(b));
    if (!list[idx]) return;
    mutator(list[idx]);
    patch(ctx.state, ctx.state.sceneId, 'article', list);
    refreshChromeStats();
  }

  function refreshChromeStats() {
    const { scene, t, kit } = ctx.current();
    const out = compileArticle(scene, t, kit, { size: ctx.state.size, lh: ctx.state.lh });
    $('toc').innerHTML = out.h2.length
      ? out.h2.map((h) => `<li data-jump="${h.idx}"><em>${h.num}</em><span>${esc(h.text)}</span></li>`).join('')
      : '<li class="toc-empty">暂无章节标题，可点击下方插入</li>';
    const chars = scene.article.map((b) => (b.x || '') + (b.items || []).map((it) => (typeof it === 'string' ? it : `${it.v || ''}${it.l || ''}${it.caption || ''}`)).join('')).join('').replace(/\s|\*/g, '').length;
    $('stats').textContent = `${chars} 字 · 约 ${Math.max(1, Math.round(chars / 400))} 分钟读完`;
  }

  async function render(cur) {
    const serial = ++renderSerial;
    const { scene, kit, t, logo, isCustom } = cur;
    const view = ctx.state.previewView || 'article';
    $('ctaType').value = scene.ctaType || 'signup';
    if (document.activeElement !== $('edDigest')) $('edDigest').value = scene.digest || '';
    $('wxFeedCard').hidden = view !== 'feed';
    $('wxShareCard').hidden = view !== 'share';
    $('pvViewSeg').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.pv === view));
    const isMd = ctx.state.writeMode === 'markdown';

    $('phone').hidden = isMd || view !== 'article';
    $('mdBox').hidden = !isMd || view !== 'article';
    $('deskHead').classList.toggle('wide', isMd);
    $('fontSim').hidden = isMd || view !== 'article';
    $('deskHint').hidden = view !== 'article';
    $('deskHint').textContent = isMd
      ? '直接撰写或粘贴 Markdown，切换回「实景编辑」即时预览微信排版'
      : (window.innerWidth <= 720
        ? '点击任意块直接编辑 · 空段落输入 / 插入模块'
        : '390 × 微信内置浏览器 · 点击任意块直接编辑，空段输入 / 插入模块');

    document.querySelectorAll('#fontSim button').forEach((b) => b.classList.toggle('on', b.dataset.font === ctx.state.font));
    document.querySelectorAll('#editMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === (ctx.state.writeMode || 'visual')));
    setSegActive('segSize', ctx.state.size);
    setSegActive('segLh', ctx.state.lh);
    const curStyle = normalizeArticleStyle(scene.articleStyle || 'feature');
    document.querySelectorAll('#segArticleStyle button').forEach((b) => b.classList.toggle('on', b.dataset.style === curStyle));

    const logoColor = getOpeningLogoColor(curStyle, t);
    const logoImg = logo?.maskUrl ? await tintLogo(logo.maskUrl, logoColor, 40) : null;
    if (serial !== renderSerial) return;
    const out = compileArticle(scene, t, kit, { articleStyle: curStyle, size: ctx.state.size, lh: ctx.state.lh, logoImg, forExport: false });
    lastCompiled = out;

    if (document.activeElement !== $('wxTitle')) $('wxTitle').textContent = scene.title;
    if (document.activeElement !== $('wxOrg')) $('wxOrg').textContent = scene.org;
    const [mm, dd] = String(scene.date.md || '01.01').split('.');
    $('wxDate').textContent = scene.date.md ? `${scene.date.y ? scene.date.y + '年' : ''}${Number(mm)}月${Number(dd)}日` : '';
    $('phone').classList.toggle('android', ctx.state.font === 'android');

    if (isMd && view === 'article') {
      if (document.activeElement !== $('mdTitle')) $('mdTitle').value = scene.title;
      if (document.activeElement !== $('mdArea')) $('mdArea').value = blocksToMarkdown(scene.article);
    } else if (view === 'article') {
      $('page').innerHTML = out.html;
      mountInlineEditor(scene);
    }

    refreshChromeStats();

    $('writeSceneMeta').textContent = `${scene.label} · ${scene.org}`;
    $('btnDeleteWrite').hidden = !isCustom;

    const sw = (bg, ink, n) => `<i style="background:${bg};color:${ink}">${n}</i>`;
    $('placement').innerHTML = `
      <li>${sw(t.c60, t.on60, '60')}<div><b>活动信息块 · 阅读底纸</b><span>${t.c60} → 正文纸 ${t.paper}</span></div></li>
      <li>${sw(t.c30, t.on30, '30')}<div><b>开篇与报名块 · 序号与引文</b><span>${t.c30}</span></div></li>
      <li>${sw(t.c10, t.on10, '10')}<div><b>章节记号 · 报名标签</b><span>${t.c10} · 每屏最多一次，不用于小字</span></div></li>`;

    const cw = $('cover').clientWidth || 248;
    const k = cw / 900;
    const bv = ctx.state.variants?.banner || 0;
    $('cover').innerHTML = `<div style="transform:scale(${k})">${renderPoster('banner', bv, scene, t, kit, logo, { guide: false })}</div>`;

    if (view !== 'article') {
      const feed = view === 'feed';
      const card = $(feed ? 'wxFeedCard' : 'wxShareCard');
      const banner = renderPoster('banner', bv, scene, t, kit, logo, { guide: false });
      const scale = feed ? (card.clientWidth - 32) / 900 : 82 / 383;
      const crop = `<div class="feed-cover" style="width:${feed ? '100%' : '82px'};height:${383 * scale}px">
        <div style="transform:scale(${scale}) translateX(${feed ? 0 : -258.5}px)">${banner}</div></div>`;
      const summary = `<div class="feed-text"><b>${esc(scene.title)}</b><p>${esc(scene.digest || scene.hook)}</p></div>`;
      card.innerHTML = feed ? `<small>${esc(scene.org)}</small>${crop}${summary}`
        : `<div class="share-card">${summary}${crop}</div><small>${esc(scene.org)}</small>`;
    }

    $('checks').innerHTML = out.checks.map(([label, ok]) => `<li class="${ok ? '' : 'bad'}">${label}</li>`).join('')
      + `<li class="info">${out.images.length} 张配图（复制时自动转为 PNG 位图）</li>`;
  }

  /* ---------------- Event bindings ---------------- */
  renderInserts();
  $('ctaType').innerHTML = CTA_TYPES.map(ct => `<option value="${ct.id}">${ct.label}</option>`).join('');
  $('ctaType').onchange = e => {
    patch(ctx.state, ctx.state.sceneId, 'ctaType', e.target.value);
    if (e.target.value !== 'none' && !ctx.current().scene.article.some(b => b.t === 'cta')) insertBlock('cta');
    else ctx.render();
  };
  $('edDigest').oninput = e => {
    patch(ctx.state, ctx.state.sceneId, 'digest', e.target.value);
    if (ctx.state.previewView && ctx.state.previewView !== 'article') ctx.render();
  };
  $('btnOfflineCopy').onclick = async () => {
    try {
      const { scene, kit, t, logo } = ctx.current();
      const out = await prepareWeChatExport(scene, t, kit, logo, { size: ctx.state.size, lh: ctx.state.lh });
      triggerDownload(new Blob([buildCopyHelperHtml(scene, out.html, out.plainText)], { type: 'text/html;charset=utf-8' }), 'wechat_copy_helper.html');
    } catch (err) { ctx.toast(err.message); }
  };

  $('wxTitle').addEventListener('input', () => {
    patch(ctx.state, ctx.state.sceneId, 'facts', { title: $('wxTitle').textContent.trim() });
  });
  $('mdTitle').addEventListener('input', () => {
    patch(ctx.state, ctx.state.sceneId, 'facts', { title: $('mdTitle').value.trim() });
  });
  $('wxOrg').addEventListener('input', () => {
    patch(ctx.state, ctx.state.sceneId, 'facts', { org: $('wxOrg').textContent.trim() });
  });

  $('mdArea').addEventListener('input', () => {
    const blocks = markdownToBlocks($('mdArea').value, ctx.current().scene.article);
    patch(ctx.state, ctx.state.sceneId, 'article', blocks);
    refreshChromeStats();
  });

  $('roomWrite').addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (b) {
      if (b.dataset.pv) {
        editing = null;
        ctx.state.previewView = b.dataset.pv;
        if (b.dataset.pv === 'article') ctx.state.writeMode = 'visual';
        ctx.render();
        return;
      }
      if (b.dataset.clear !== undefined && typeof editing === 'number') {
        updateBlock(editing, item => {
          if (b.dataset.clear === 'image') item.src = '';
          else item.items[Number(b.dataset.clear)].src = '';
        });
        ctx.render();
        return;
      }
      if (b.dataset.font) { ctx.state.font = b.dataset.font; ctx.render(); return; }
      if (b.dataset.mode) {
        editing = null;
        ctx.state.previewView = 'article';
        ctx.state.writeMode = b.dataset.mode;
        ctx.render();
        return;
      }
      if (b.closest('#segSize')) { ctx.state.size = Number(b.dataset.v); ctx.render(); return; }
      if (b.closest('#segLh')) { ctx.state.lh = Number(b.dataset.v); ctx.render(); return; }
      if (b.dataset.style) {
        const st = ARTICLE_STYLES.find((s) => s.id === b.dataset.style);
        if (st) {
          patch(ctx.state, ctx.state.sceneId, 'articleStyle', st.id);
          ctx.state.size = st.defaultSize;
          ctx.state.lh = st.defaultLh;
          ctx.render();
          ctx.toast(`推文已切换为「${st.name}」版式`);
        }
        return;
      }
      if (b.dataset.insert) { insertBlock(b.dataset.insert); return; }
      if (b.dataset.goto) { editing = null; ctx.setRoom(b.dataset.goto); return; }
      if (b.dataset.slash) {
        // Replace empty/slash paragraph with selected module
        const curIdx = editing;
        const def = BLOCK_CATALOG.find((x) => x.t === b.dataset.slash);
        if (def && typeof curIdx === 'number') {
          const { scene } = ctx.current();
          const list = scene.article.map((x) => structuredClone(x));
          list[curIdx] = def.make();
          patch(ctx.state, ctx.state.sceneId, 'article', list);
          editing = curIdx;
          ctx.render();
        }
        return;
      }
      if (b.dataset.ed) {
        const act = b.dataset.ed;
        if (act === 'done') { editing = null; ctx.render(); return; }
        if (typeof editing === 'number') {
          const { scene } = ctx.current();
          const list = scene.article.map((x) => structuredClone(x));
          if (act === 'up' && editing > 0) {
            [list[editing - 1], list[editing]] = [list[editing], list[editing - 1]];
            editing -= 1;
          } else if (act === 'down' && editing < list.length - 1) {
            [list[editing + 1], list[editing]] = [list[editing], list[editing + 1]];
            editing += 1;
          } else if (act === 'del') {
            list.splice(editing, 1);
            editing = null;
          }
          patch(ctx.state, ctx.state.sceneId, 'article', list);
          ctx.render();
        }
        return;
      }
      if (b.dataset.pplAdd) {
        const { scene } = ctx.current();
        const ppl = [...scene.people, { name: '新嘉宾', role: '身份简介' }];
        patch(ctx.state, ctx.state.sceneId, 'people', ppl);
        ctx.render();
        return;
      }
      if (b.dataset.pplDel !== undefined) {
        const { scene } = ctx.current();
        const ppl = scene.people.filter((_, i) => i !== Number(b.dataset.pplDel));
        patch(ctx.state, ctx.state.sceneId, 'people', ppl);
        ctx.render();
        return;
      }
      if (b.id === 'btnResetWrite') {
        editing = null;
        ctx.reset();
        return;
      }
      if (b.id === 'btnDeleteWrite') {
        editing = null;
        ctx.deleteProject();
        return;
      }
      if (b.id === 'btnExportBanner') {
        const cur = ctx.current();
        b.disabled = true;
        try {
          const bv = ctx.state.variants?.banner || 0;
          await exportPosterPng('banner', bv, cur.scene, cur.t, cur.kit, cur.logo);
          ctx.toast('已导出 2.35:1 公众号头图 PNG (1800×766)');
        } catch (err) {
          ctx.toast(`头图导出失败：${err.message}`);
        } finally {
          b.disabled = false;
        }
        return;
      }
      if (b.id === 'btnDlImages') {
        const cur = ctx.current();
        b.disabled = true;
        try {
          const n = await downloadArticleImages(cur.scene, cur.t, cur.kit, cur.logo, { size: ctx.state.size, lh: ctx.state.lh });
          ctx.toast(`已按阅读顺序下载 ${n} 张配图 PNG`);
        } catch (err) {
          ctx.toast(`配图下载失败：${err.message}`);
        } finally {
          b.disabled = false;
        }
        return;
      }
    }

    // TOC click → scroll smoothly to heading
    const tocLi = e.target.closest('#toc li[data-jump]');
    if (tocLi) {
      if (ctx.state.writeMode === 'markdown' || ctx.state.previewView !== 'article') {
        ctx.state.previewView = 'article';
        ctx.state.writeMode = 'visual';
        await ctx.render();
      }
      const target = $('page').querySelector(`[data-blk="${tocLi.dataset.jump}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    // Cover thumbnail click → jump to Press Room
    if (e.target.closest('#cover')) {
      editing = null;
      ctx.setRoom('press');
      return;
    }

    // Click inside editor keeps it open
    if (e.target.closest('[data-ed-wrap]')) return;

    // Click on any rendered block opens inline editor
    const blk = e.target.closest('.blk');
    if (blk) {
      const key = blk.dataset.blk === 'opening' ? 'opening' : Number(blk.dataset.blk);
      if (editing !== key) {
        editing = key;
        ctx.render();
      }
      return;
    }

    // Click outside phone closes active inline editor
    if (editing !== null && !e.target.closest('.phone')) {
      editing = null;
      ctx.render();
    }
  });

  // Live editing inputs inside contextual block editor
  $('page').addEventListener('input', (e) => {
    const el = e.target;
    const sid = ctx.state.sceneId;
    if (el.dataset.f) {
      patch(ctx.state, sid, 'facts', { [el.dataset.f]: el.value });
      return;
    }
    if (el.dataset.df) {
      const cur = ctx.current().scene.date;
      patch(ctx.state, sid, 'facts', { date: { ...cur, [el.dataset.df]: el.value } });
      return;
    }
    if (el.dataset.pplName !== undefined || el.dataset.pplRole !== undefined) {
      const ppl = ctx.current().scene.people.map((p) => ({ ...p }));
      const idx = Number(el.dataset.pplName ?? el.dataset.pplRole);
      if (ppl[idx]) {
        if (el.dataset.pplName !== undefined) ppl[idx].name = el.value;
        else ppl[idx].role = el.value;
        patch(ctx.state, sid, 'people', ppl);
      }
      return;
    }
    if (typeof editing !== 'number') return;
    if (el.dataset.bf === 'x') {
      updateBlock(editing, (b) => { b.x = el.value; });
      const sm = $('slashMenu');
      if (sm) sm.hidden = !el.value.trim().startsWith('/');
    } else if (el.dataset.bf === 'by' || el.dataset.bf === 'title' || el.dataset.bf === 'caption') {
      updateBlock(editing, (b) => { b[el.dataset.bf] = el.value; });
    } else if (el.dataset.bf === 'items') {
      updateBlock(editing, (b) => { b.items = el.value.split('\n').map((s) => s.trim()).filter(Boolean); });
    } else if (el.dataset.bf === 'metrics') {
      updateBlock(editing, (b) => {
        b.items = el.value.split('\n').map((s) => s.trim()).filter(Boolean).map((l) => {
          const [v, ...rest] = l.split('|').map((s) => s.trim());
          return { v: v || '—', l: rest.join(' · ') };
        });
      });
    } else if (el.dataset.bf === 'table') {
      updateBlock(editing, (b) => {
        const rows = el.value.split('\n').map((s) => s.trim()).filter(Boolean).map((l) => l.split('|').map((c) => c.trim()));
        b.headers = rows[0] || [];
        b.rows = rows.slice(1);
      });
    } else if (el.dataset.galCap !== undefined) {
      const i = Number(el.dataset.galCap);
      updateBlock(editing, (b) => {
        if (b.items?.[i]) b.items[i].caption = el.value;
      });
    }
  });

  // File uploads inside inline block editors (Logo / QR / Gallery photo / Single image)
  $('page').addEventListener('change', async (e) => {
    const el = e.target;
    const file = el.files?.[0];
    if (!file) return;
    try {
      const start = editing;
      const dataUrl = await ctx.upload(file, el.dataset.upload === 'logo' ? 800 : 1200);
      if (editing !== start) return;
      if (el.dataset.upload === 'logo') {
        await ctx.applyLogo(dataUrl);
      } else if (el.dataset.upload === 'qr') {
        patch(ctx.state, ctx.state.sceneId, 'qr', dataUrl);
        ctx.render();
        ctx.toast('已替换二维码并同步至制版室');
      } else if (el.dataset.galFile !== undefined && typeof editing === 'number') {
        const idx = Number(el.dataset.galFile);
        updateBlock(editing, (b) => { if (b.items?.[idx]) b.items[idx].src = dataUrl; });
        ctx.render();
        ctx.toast(`已替换图 ${idx + 1}`);
      } else if (el.dataset.imgFile && typeof editing === 'number') {
        updateBlock(editing, (b) => { b.src = dataUrl; });
        ctx.render();
        ctx.toast('已替换正文插图');
      }
    } catch (err) {
      ctx.toast(`图片处理失败：${err.message}`);
    }
  });

  // Top bar Write actions
  $('btnTitle').addEventListener('click', async () => {
    const { scene } = ctx.current();
    try { await copyText(scene.title); ctx.toast('已复制公众号标题'); }
    catch (err) { ctx.toast(err.message); }
  });

  $('btnCopy').addEventListener('click', async () => {
    const btn = $('btnCopy');
    const cur = ctx.current();
    btn.disabled = true;
    const prev = btn.textContent;
    btn.textContent = '转换 PNG 并复制…';
    try {
      const { compiled } = await copyWeChatArticle(cur.scene, cur.t, cur.kit, cur.logo, {
        size: ctx.state.size,
        lh: ctx.state.lh,
      });
      ctx.toast(`已复制到剪贴板（纯内联 HTML · ${compiled.images.length} 张 PNG 位图就绪）`);
    } catch (err) {
      ctx.toast(`复制失败：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = prev;
    }
  });

  return {
    render,
    closeEditor() {
      if (editing !== null) { editing = null; ctx.render(); return true; }
      return false;
    },
    getLastCompiled: () => lastCompiled,
  };
}
