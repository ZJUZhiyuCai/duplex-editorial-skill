/**
 * Duplex · Press Room controller
 *
 * Dark drafting studio pinning all 4 social & WeChat formats simultaneously:
 * - Logo analysis (seed colour + silhouette mask + geometric grammar suggestion)
 * - True-area 60-30-10 proportional bar + 60↔30 swap + Lift Meter diagnostics
 * - 6 OKLCH palette proposals + 6 parametric motif grammars + 6 typographic voices
 * - Per-board variant flipping (< 1/3 >), 1:1 Lightbox inspector, and real Chrome HD PNG export
 */

import { proposals, lift, swapPolarity } from '../system/color.js';
import { GRAMMARS, motif } from '../system/motif.js';
import { FORMATS, VOICES, renderPoster, variantCount, variantName } from '../system/posters.js';
import { patch } from '../system/kit.js';
import { exportPosterPng, exportPosterHtml } from '../system/io.js';

const $ = (id) => document.getElementById(id);

export function createPressRoom(ctx) {
  let lbFormat = null;
  let fragTimer = null;

  function renderKit({ base, kit, t, logo }) {
    // Brand logo silhouette
    const lt = $('logoTint');
    lt.hidden = !logo?.maskUrl;
    if (logo?.maskUrl) {
      lt.style.webkitMaskImage = lt.style.maskImage = `url('${logo.maskUrl}')`;
      lt.style.width = `${Math.min(210, Math.max(40, Math.round(30 * (logo.aspect || 3))))}px`;
    }
    const gName = GRAMMARS.find((g) => g.id === logo?.grammar)?.name || '圆弧';
    $('logoNote').innerHTML = logo?.seedHex
      ? `<span class="sw" style="background:${logo.seedHex}"></span>种子色 ${logo.seedHex} · 轮廓建议「${gName}」`
      : logo.src ? `单色 Logo · 轮廓建议「${gName}」` : '尚未上传 Logo';

    // True-area 60-30-10 proportional bar
    const seg = (pct, hex, ink, n, key) =>
      `<label style="width:${pct}%;background:${hex};color:${ink}"><span><b>${n}</b>${pct >= 30 ? hex : ''}</span><input type="color" value="${hex}" data-c="${key}"></label>`;
    $('ratio').innerHTML = seg(60, t.c60, t.on60, '60', 'c60') + seg(30, t.c30, t.on30, '30', 'c30') + seg(10, t.c10, t.on10, '10', 'c10');

    const L = lift(kit);
    $('lift').innerHTML = `提气指数<b>${L.score}</b>`;
    $('liftNotes').innerHTML = L.notes.length
      ? L.notes.map((n) => `<li>${n}</li>`).join('')
      : '<li class="ok">三色明度与色相拉开，10% 能点亮画面</li>';

    // 6 OKLCH proposals (editorial base + 5 worlds)
    const seed = logo?.seedHex || kit.c30;
    const props = proposals(seed);
    const editorial = { id: 'edit', name: '推荐', ...base.kit, lift: lift(base.kit) };
    $('props').innerHTML = [editorial, ...props.slice(0, 5)].map((p) => {
      const m = motif({ grammar: kit.grammar, w: 300, h: 400, c30: p.c30, c10: p.c10, anchor: 'bl', seed: kit.seed });
      const on = p.c60 === kit.c60 && p.c30 === kit.c30 && p.c10 === kit.c10;
      return `<button type="button" class="prop${on ? ' on' : ''}" data-p='${JSON.stringify({ c60: p.c60, c30: p.c30, c10: p.c10 })}'>
        <span class="thumb" style="background:${p.c60}">${m.svg}</span><span>${p.name}<em>${p.lift.score}</em></span></button>`;
    }).join('');

    // 6 geometric grammars
    $('grams').innerHTML = GRAMMARS.map((g) => {
      const m = motif({ grammar: g.id, w: 100, h: 100, c30: 'currentColor', c10: t.c10, anchor: 'center', seed: kit.seed });
      return `<button type="button" class="gram${g.id === kit.grammar ? ' on' : ''}" data-g="${g.id}" title="${g.hint}">${m.svg}<span>${g.name}</span></button>`;
    }).join('');

    // 6 typographic voices
    $('voices').innerHTML = Object.entries(VOICES).map(([id, v]) => `<button type="button" class="voice${id === kit.voice ? ' on' : ''}" data-v="${id}">
      <b style="font-family:${v.display};font-weight:${v.weight}">字A</b><span>${v.name}</span></button>`).join('');
  }

  function layoutWall({ scene, kit, t, logo }) {
    const wall = $('wall');
    const pad = wall.clientWidth < 600 ? 32 : 84;
    const W = Math.max(240, wall.clientWidth - pad);
    const gap = 34;
    const H = Math.min(600, (W - gap * 2) / 2.3125);
    const rowW = 2.3125 * H + gap * 2;

    const board = (f, dispW) => {
      const k = dispW / f.w;
      const v = ctx.state.variants[f.id] || 0;
      const n = variantCount(f.id);
      const vn = variantName(f.id, v);
      return `<div class="board${ctx.state.sel === f.id ? ' on' : ''}" data-f="${f.id}" style="width:${Math.round(f.w * k)}px">
        <div class="frame" data-open="${f.id}" style="width:${Math.round(f.w * k)}px;height:${Math.round(f.h * k)}px" title="双击全尺寸细看">
          <div style="transform:scale(${k})">${renderPoster(f.id, v, scene, t, kit, logo, { guide: ctx.state.guide })}</div>
        </div>
        <div class="cap">
          <span class="t">${f.name}<em>${f.ratio} · ${f.out} · ${vn}</em></span>
          <span class="cap-acts">
            <span class="vsw">
              <button type="button" data-step="-1" data-f="${f.id}" aria-label="上一版式">‹</button>${v + 1}/${n}<button type="button" data-step="1" data-f="${f.id}" aria-label="下一版式">›</button>
            </span>
            <button type="button" class="cap-btn" data-zoom="${f.id}" title="全尺寸细看">细看</button>
            <button type="button" class="cap-btn" data-png="${f.id}" title="导出高清 PNG">PNG</button>
          </span>
        </div>
      </div>`;
    };

    const [story, xhs, square, banner] = FORMATS;
    if (window.innerWidth <= 860) {
      // Mobile / narrow tablet: swipeable horizontal strip at top of viewport so posters sit above the fold
      const mh = 292;
      wall.innerHTML = `<div class="row mobile-strip">${board(story, mh * 0.5625)}${board(xhs, mh * 0.75)}${board(square, mh)}${board(banner, Math.min(350, W))}</div>`;
    } else if (H < 290) {
      wall.innerHTML = `<div class="row stack">${board(story, Math.min(W, 340))}${board(xhs, Math.min(W, 380))}${board(square, Math.min(W, 380))}${board(banner, W)}</div>`;
    } else {
      wall.innerHTML = `<div class="row">${board(story, H * 0.5625)}${board(xhs, H * 0.75)}${board(square, H)}</div>
      <div class="row">${board(banner, rowW)}</div>`;
    }

    const f = FORMATS.find((x) => x.id === ctx.state.sel) || FORMATS[0];
    const v = ctx.state.variants[f.id] || 0;
    $('selInfo').textContent = `${f.name} · ${f.ratio} · 导出 ${f.out} PNG · 版式 ${v + 1}/${variantCount(f.id)}（${variantName(f.id, v)}）`;
    $('btnGuide').classList.toggle('on', ctx.state.guide);
  }

  function fillFrags(scene) {
    const set = (id, val) => { const el = $(id); if (el && document.activeElement !== el) el.value = val || ''; };
    set('fHeadline', scene.headline);
    set('fKeyword', scene.keyword);
    set('fKicker', scene.kicker);
    set('fSeries', scene.series);
    set('fDate', scene.date.md);
    set('fWeekday', scene.date.weekday);
    set('fTime', scene.date.time);
    set('fPlace', scene.place);
    set('fCta', scene.cta);
    $('qrThumb').hidden = $('btnClearQr').hidden = !scene.qr;
    if (scene.qr) $('qrThumb').src = scene.qr;
    else $('qrThumb').removeAttribute('src');
  }

  function renderLightbox(cur) {
    const lb = $('lightbox');
    if (!lbFormat) { lb.hidden = true; return; }
    ctx.clearToast();
    lb.hidden = false;
    const F = FORMATS.find((x) => x.id === lbFormat);
    const v = ctx.state.variants[F.id] || 0;
    const n = variantCount(F.id);
    $('lbTitle').innerHTML = `${F.name}<span>${F.ratio} · 导出 ${F.out} · ${v + 1}/${n} ${variantName(F.id, v)}</span>`;
    $('lbGuide').hidden = F.id !== 'banner';
    $('lbGuide').classList.toggle('on', ctx.state.guide);

    const stage = $('lbStage');
    const maxW = Math.max(300, stage.clientWidth - 40);
    const maxH = Math.max(300, stage.clientHeight - 40);
    const k = Math.min(1.15, maxW / F.w, maxH / F.h);
    stage.innerHTML = `<div class="lb-frame" style="width:${Math.round(F.w * k)}px;height:${Math.round(F.h * k)}px">
      <div style="transform:scale(${k})">${renderPoster(F.id, v, cur.scene, cur.t, cur.kit, cur.logo, { guide: ctx.state.guide })}</div>
    </div>`;
  }

  function render(cur, { frags = true } = {}) {
    renderKit(cur);
    layoutWall(cur);
    if (frags) fillFrags(cur.scene);
    if (lbFormat) renderLightbox(cur);
  }

  async function runSingleExport(fmt, btn) {
    const cur = ctx.current();
    const F = FORMATS.find((x) => x.id === fmt);
    const v = ctx.state.variants[fmt] || 0;
    if (btn) btn.disabled = true;
    try {
      await exportPosterPng(fmt, v, cur.scene, cur.t, cur.kit, cur.logo);
      ctx.toast(`已导出 ${F.name} PNG (${F.out})`);
    } catch (err) {
      ctx.toast(`导出失败：${err.message}`);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* ---------------- Event bindings ---------------- */
  $('roomPress').addEventListener('click', async (e) => {
    const b = e.target.closest('button, .board');
    if (!b) return;
    const sid = ctx.state.sceneId;

    if (b.dataset.p) {
      patch(ctx.state, sid, 'kit', JSON.parse(b.dataset.p));
      ctx.render({ frags: false });
    } else if (b.dataset.g) {
      patch(ctx.state, sid, 'kit', { grammar: b.dataset.g });
      ctx.render({ frags: false });
    } else if (b.dataset.v) {
      patch(ctx.state, sid, 'kit', { voice: b.dataset.v });
      ctx.render({ frags: false });
    } else if (b.dataset.step) {
      const f = b.dataset.f, n = variantCount(f);
      ctx.state.variants[f] = ((ctx.state.variants[f] || 0) + Number(b.dataset.step) + n) % n;
      ctx.state.sel = f;
      ctx.render({ frags: false });
    } else if (b.dataset.zoom) {
      ctx.state.sel = b.dataset.zoom;
      lbFormat = b.dataset.zoom;
      ctx.render({ frags: false });
    } else if (b.dataset.png) {
      ctx.state.sel = b.dataset.png;
      await runSingleExport(b.dataset.png, b);
      ctx.render({ frags: false });
    } else if (b.id === 'reseed') {
      patch(ctx.state, sid, 'kit', { seed: Math.floor(Math.random() * 999) + 1 });
      ctx.render({ frags: false });
    } else if (b.id === 'btnSwap6030') {
      const next = swapPolarity(ctx.current().kit);
      patch(ctx.state, sid, 'kit', next);
      ctx.render({ frags: false });
      ctx.toast('已对调 60% 底色与 30% 主块');
    } else if (b.id === 'btnExportOne') {
      await runSingleExport(ctx.state.sel, b);
    } else if (b.id === 'btnExportHtml') {
      const cur = ctx.current();
      const fmt = ctx.state.sel;
      const v = ctx.state.variants[fmt] || 0;
      b.disabled = true;
      try {
        const res = await exportPosterHtml(fmt, v, cur.scene, cur.t, cur.kit, cur.logo);
        ctx.toast(`已导出离线 HTML：${res.filename}`);
      } catch (err) {
        ctx.toast(`离线导出失败：${err.message}`);
      } finally {
        b.disabled = false;
      }
    } else if (b.id === 'btnResetPress') {
      ctx.reset();
    } else if (b.id === 'btnClearQr') {
      patch(ctx.state, sid, 'qr', '');
      ctx.render();
    } else if (b.classList.contains('board')) {
      ctx.state.sel = b.dataset.f;
      ctx.render({ frags: false });
    }
  });

  // Double-click any poster frame to inspect 1:1
  $('wall').addEventListener('dblclick', (e) => {
    const fr = e.target.closest('.frame[data-open]');
    if (!fr) return;
    ctx.state.sel = fr.dataset.open;
    lbFormat = fr.dataset.open;
    ctx.render({ frags: false });
  });

  $('ratio').addEventListener('input', (e) => {
    const k = e.target.dataset.c;
    if (k) {
      patch(ctx.state, ctx.state.sceneId, 'kit', { [k]: e.target.value.toUpperCase() });
      ctx.render({ frags: false });
    }
  });

  $('logoFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await ctx.upload(file, 800);
      await ctx.applyLogo(dataUrl);
    } catch (err) {
      ctx.toast(`Logo 读取失败：${err.message}`);
    } finally {
      e.target.value = '';
    }
  });

  $('qrFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await ctx.upload(file, 600);
      patch(ctx.state, ctx.state.sceneId, 'qr', dataUrl);
      ctx.render();
      ctx.toast('已替换二维码并同步至写作室');
    } catch (err) {
      ctx.toast(`二维码读取失败：${err.message}`);
    } finally {
      e.target.value = '';
    }
  });

  const FMAP = { fHeadline: 'headline', fKeyword: 'keyword', fKicker: 'kicker', fSeries: 'series', fPlace: 'place', fCta: 'cta' };
  const DMAP = { fDate: 'md', fWeekday: 'weekday', fTime: 'time' };
  document.querySelector('.frags').addEventListener('input', (e) => {
    const id = e.target.id;
    const sid = ctx.state.sceneId;
    if (FMAP[id]) patch(ctx.state, sid, 'facts', { [FMAP[id]]: e.target.value });
    else if (DMAP[id]) {
      const cur = ctx.current().scene.date;
      patch(ctx.state, sid, 'facts', { date: { ...cur, [DMAP[id]]: e.target.value } });
    }
    clearTimeout(fragTimer);
    fragTimer = setTimeout(() => ctx.render({ frags: false }), 110);
  });

  // Top bar Press actions
  $('btnGuide').addEventListener('click', () => {
    ctx.state.guide = !ctx.state.guide;
    ctx.render({ frags: false });
  });

  $('btnExportAll').addEventListener('click', async () => {
    const btn = $('btnExportAll');
    const cur = ctx.current();
    btn.disabled = true;
    const orig = btn.textContent;
    let ok = 0;
    try {
      for (let i = 0; i < FORMATS.length; i++) {
        const f = FORMATS[i];
        btn.textContent = `导出中 ${i + 1}/${FORMATS.length}…`;
        const v = ctx.state.variants[f.id] || 0;
        await exportPosterPng(f.id, v, cur.scene, cur.t, cur.kit, cur.logo);
        ok += 1;
        await new Promise((r) => setTimeout(r, 180));
      }
      ctx.toast(`已完成 ${ok} 张高清 PNG 导出（9:16 / 3:4 / 1:1 / 2.35:1）`);
    } catch (err) {
      ctx.toast(`批量导出中断（已导出 ${ok} 张）：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });

  // Lightbox actions
  const stepLb = (delta) => {
    if (!lbFormat) return;
    const n = variantCount(lbFormat);
    ctx.state.variants[lbFormat] = ((ctx.state.variants[lbFormat] || 0) + delta + n) % n;
    ctx.render({ frags: false });
  };
  $('lbPrev').addEventListener('click', () => stepLb(-1));
  $('lbNext').addEventListener('click', () => stepLb(1));
  $('lbGuide').addEventListener('click', () => { ctx.state.guide = !ctx.state.guide; ctx.render({ frags: false }); });
  $('lbHtml').onclick = () => $('btnExportHtml').click();
  $('lbPng').addEventListener('click', () => lbFormat && runSingleExport(lbFormat, $('lbPng')));
  $('lbClose').addEventListener('click', () => { lbFormat = null; $('lightbox').hidden = true; });
  $('lightbox').addEventListener('click', (e) => { if (e.target === $('lightbox') || e.target === $('lbStage')) { lbFormat = null; $('lightbox').hidden = true; } });

  return {
    render,
    relayout(cur) { layoutWall(cur); if (lbFormat) renderLightbox(cur); },
    isLightboxOpen: () => Boolean(lbFormat),
    stepLightbox: stepLb,
    closeLightbox() {
      if (lbFormat) { lbFormat = null; $('lightbox').hidden = true; return true; }
      return false;
    },
  };
}
