import { weekdayFor } from './intake.js';
/**
 * Duplex · WeChat Article Compiler (4 Independent Editorial Styles, Pure Inline HTML)
 *
 * Strictly obeys WeChat Official Account (`mp.weixin.qq.com`) sanitisation rules:
 * - Zero <style>, zero CSS variables, zero display:grid, zero position:absolute, zero double-quoted font names.
 * - Export mode replaces all decorative SVG motif strips & logos with crisp 2× opaque-ground PNG bitmaps.
 *
 * Four structurally distinct `articleStyle` archetypes:
 *   1. `feature`  · 封面特稿 — Dramatic 30% editorial opener, oversized chapter numerals, full-bleed 60% facts.
 *   2. `column`   · 留白文栏 — Airy paper masthead, Songti/Serif literary typography, serene hairline ledger, wide plates.
 *   3. `dispatch` · 技术快报 — Compact masthead + 10% left-bar executive brief, monospace `01 /` inline chapters, KV spec table.
 *   4. `poster`   · 海报长卷 — High-impact graphic hero, dashed ticket-stub facts, hero-first asymmetric metrics, bold slabs.
 */

import { contrast, mix } from './color.js';
import { motif, svgSrc } from './motif.js';

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SANS = "-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif";
const SERIF = "'Songti SC','Noto Serif SC','STSong','Source Han Serif CN',Georgia,serif";
const NUM = "'DIN Condensed','Helvetica Neue',Arial,sans-serif";
const MONO = "'SF Mono',Menlo,Consolas,monospace";

export const ARTICLE_STYLES = [
  {
    id: 'feature',
    name: '封面特稿',
    en: 'FEATURE',
    desc: '专题杂志节奏 · 30% 深色开篇与大号章节编号',
    bestFor: '公开课 / 峰会 / 访谈 / 喜报',
    defaultSize: 16,
    defaultLh: 1.85,
  },
  {
    id: 'column',
    name: '留白文栏',
    en: 'COLUMN',
    desc: '独立刊物呼吸感 · 轻盈纸面刊头与宋体留白',
    bestFor: '读书会 / 展览 / 文学长文',
    defaultSize: 17,
    defaultLh: 2,
  },
  {
    id: 'dispatch',
    name: '技术快报',
    en: 'DISPATCH',
    desc: '高密度可扫描结构 · 紧凑刊头与等宽索引表',
    bestFor: 'AI 周报 / 黑客松 / 战报',
    defaultSize: 16,
    defaultLh: 1.75,
  },
  {
    id: 'poster',
    name: '海报长卷',
    en: 'POSTER',
    desc: '强视觉节奏 · 票根信息块与主次分层指标',
    bestFor: '社团招新 / 音乐夜 / 放映',
    defaultSize: 16,
    defaultLh: 1.85,
  },
];

export const CTA_TYPES = [
  { id: 'signup', label: '报名', en: 'SIGN UP' },
  { id: 'group', label: '入群', en: 'JOIN' },
  { id: 'replay', label: '回放', en: 'REPLAY' },
  { id: 'archive', label: '资料', en: 'ARCHIVE' },
  { id: 'none', label: '不显示行动块', en: 'NONE' },
];

export function normalizeArticleStyle(raw) {
  return ARTICLE_STYLES.some((s) => s.id === raw) ? raw : 'feature';
}

export function getCtaBadgeLabel(ctaType) {
  const hit = CTA_TYPES.find((c) => c.id === ctaType);
  return hit ? hit.label : '报名';
}

/** Logo tint colour matching each style's opening surface (`column` -> deep on paper, `poster` -> on60 on 60% cover, `feature`/`dispatch` -> on30). */
export function getOpeningLogoColor(styleId, t) {
  const st = normalizeArticleStyle(styleId);
  if (st === 'column') return t.deep;
  if (st === 'poster') return t.on60;
  return t.on30;
}

/** Exact dimensions & solid background colour for rasterising the opening motif strip PNG at 2×. */
export function getOpeningStripSpec(styleId, t) {
  const st = normalizeArticleStyle(styleId);
  if (st === 'column') return { w: 390, h: 22, pxW: 780, pxH: 44, bg: t.paper };
  if (st === 'dispatch') return { w: 390, h: 18, pxW: 780, pxH: 36, bg: t.c30 };
  if (st === 'poster') return { w: 390, h: 118, pxW: 780, pxH: 236, bg: t.c60 };
  return { w: 390, h: 124, pxW: 780, pxH: 248, bg: t.c30 };
}

export function buildOpeningStripSvg(t, kit, styleId = 'feature') {
  const st = normalizeArticleStyle(styleId);
  const spec = getOpeningStripSpec(st, t);
  if (st === 'column') {
    // Bespoke shallow literary frieze (strictly bounded within 22px height, zero clipped arcs!)
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 22" width="390" height="22">
      <line x1="0" y1="11" x2="174" y2="11" stroke="${t.rulePaper}" stroke-width="1"/>
      <rect x="184" y="8" width="6" height="6" fill="${t.deep}"/>
      <rect x="195" y="7" width="8" height="8" transform="rotate(45 199 11)" fill="${t.c10}"/>
      <rect x="208" y="8" width="6" height="6" fill="${t.deep}"/>
      <line x1="224" y1="11" x2="390" y2="11" stroke="${t.rulePaper}" stroke-width="1"/>
    </svg>`;
  }
  if (st === 'dispatch') {
    // Bespoke segmented engineering signal bar (strictly bounded within 18px height, zero seam bleed!)
    const segs = [
      [18, 56, 0.25], [80, 14, 0.45], [100, 96, 0.18], [202, 26, 0.35], [234, 64, 0.22], [304, 18, 0.45],
    ];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 390 18" width="390" height="18">
      ${segs.map(([x, w, op]) => `<rect x="${x}" y="6" width="${w}" height="6" fill="${t.on30}" fill-opacity="${op}"/>`).join('')}
      <rect x="330" y="5" width="42" height="8" fill="${t.c10}"/>
    </svg>`;
  }
  if (st === 'poster') {
    // Poster cover uses 30% + 10% motif carving dramatically over the 60% poster ground!
    return motif({ grammar: kit.grammar, w: spec.w, h: spec.h, c30: t.c30, c10: t.c10, anchor: 'br', seed: kit.seed }).svg;
  }
  return motif({ grammar: kit.grammar, w: spec.w, h: spec.h, c30: t.paper, c10: t.c10, anchor: 'br', seed: kit.seed }).svg;
}

function renderInline(raw, t, footnotes, footnoteMap) {
  let rest = String(raw || '');
  const parts = [];
  const pattern = /(`[^`]+`)|(==[^=\n]+==)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/;
  while (rest.length > 0) {
    const m = pattern.exec(rest);
    if (!m) {
      parts.push(esc(rest));
      break;
    }
    if (m.index > 0) parts.push(esc(rest.slice(0, m.index)));
    if (m[1]) {
      parts.push(`<code style="font-family:${MONO};font-size:0.88em;padding:1px 5px;background-color:${t.tintPaper};color:${t.deep};">${esc(m[1].slice(1, -1))}</code>`);
    } else if (m[2]) {
      parts.push(`<span style="background-color:${t.tintPaper};border-bottom:2px solid ${t.c10};padding:0 3px;color:${t.body};font-weight:600;">${esc(m[2].slice(2, -2))}</span>`);
    } else if (m[3]) {
      // Pure typographic weight + deep ink (no box smear on ordinary bold!)
      parts.push(`<strong style="font-weight:700;color:${t.deep};">${esc(m[3].slice(2, -2))}</strong>`);
    } else if (m[4]) {
      parts.push(`<em style="font-style:italic;color:${t.body};">${esc(m[4].slice(1, -1))}</em>`);
    } else if (m[5]) {
      const label = m[6], url = m[7];
      let idx = footnoteMap.get(url);
      if (!idx) {
        idx = footnotes.length + 1;
        footnoteMap.set(url, idx);
        footnotes.push({ idx, label, url });
      }
      parts.push(`<span style="color:${t.deep};border-bottom:1px solid ${t.rulePaper};">${esc(label)}</span><sup style="font-family:${NUM};font-size:11px;color:${t.deep};margin-left:1px;">[${idx}]</sup>`);
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return parts.join('');
}

function chunkBalanced(items, maxCols = 3) {
  const n = items.length;
  if (n <= maxCols) return [items];
  if (maxCols === 3 && n === 4) return [items.slice(0, 2), items.slice(2, 4)];
  const rows = [];
  for (let i = 0; i < n; i += maxCols) rows.push(items.slice(i, i + maxCols));
  return rows;
}

function buildImgHtml(src, alt, forExport, t, extraStyle = '') {
  if (!src) {
    if (forExport) return '';
    return `<section style="padding:24px 16px;background-color:${t.tintPaper};border:1px dashed ${t.rulePaper};text-align:center;"><p style="margin:0;font-size:12px;color:${t.bodyMuted};">尚未上传配图 · 请在左侧编辑区上传图片</p></section>`;
  }
  return `<img src="${esc(src)}" alt="${esc(alt || '')}" style="display:block;width:100%;height:auto;${extraStyle}" />`;
}

function computePublishAudit(scene, blocks, plainChars, missingImgs, hasCtaBlock) {
  const warnings = [];
  const ctaType = scene.ctaType || 'signup';

  // Long paragraph wall check (> 160 CJK chars ≈ > 8-9 lines on 390px)
  blocks.forEach((b, idx) => {
    if (b.t === 'p') {
      const len = String(b.x || '').replace(/\s|\*\*|==|`/g, '').length;
      if (len > 170) {
        warnings.push({ level: 'warn', fix: 'split', blockIdx: idx, text: `第 ${idx + 1} 块段落共 ${len} 字（手机约 ${Math.ceil(len / 19)} 行），建议拆为两段提升可读性` });
      }
    }
  });

  if (missingImgs > 0) {
    blocks.forEach((b, blockIdx) => {
      if ((b.t === 'image' && !b.src) || (b.t === 'gallery' && b.items.some(i => !i.src))) {
        warnings.push({ level: 'error', fix: 'image', blockIdx, text: `第 ${blockIdx + 1} 块有配图尚未上传` });
      }
    });
  }

  if (hasCtaBlock && ctaType !== 'none' && (ctaType === 'signup' || ctaType === 'group') && !scene.qr) {
    warnings.push({ level: 'warn', text: `当前包含「${getCtaBadgeLabel(ctaType)}」模块但未上传二维码，将仅显示文字引导` });
  }

  if (!scene.title || scene.title.trim().length < 4) {
    warnings.push({ level: 'warn', text: '公众号文章标题过短，建议补充具体活动亮点' });
  } else if (scene.title.trim().length > 42) {
    warnings.push({ level: 'warn', text: `文章标题 ${scene.title.trim().length} 字，订阅消息流可能会截断后半句` });
  }

  // Date & weekday sanity check if YYYY + MM.DD parse cleanly
  const realWd = weekdayFor(scene.date?.y, scene.date?.md);
  const givenWd = String(scene.date?.weekday || '').trim().replace(/^星期/, '周').replace('周天', '周日');
  if (realWd && givenWd && givenWd !== realWd) {
    warnings.push({ level: 'warn', fix: 'weekday', weekday: realWd, text: `日期 ${scene.date.y}.${scene.date.md} 实际为${realWd}，但当前填写为「${givenWd}」` });
  }

  const bodyPhotoCount = blocks.reduce((acc, b) => {
    if (b.t === 'image' && b.src) return acc + 1;
    if (b.t === 'gallery') return acc + (b.items || []).filter((it) => it && it.src).length;
    return acc;
  }, 0);

  return {
    chars: plainChars,
    readMinutes: Math.max(1, Math.round(plainChars / 400)),
    bodyPhotoCount,
    missingImgs,
    warnings,
  };
}

export function compileArticle(scene, t, kit, opts = {}) {
  const styleId = normalizeArticleStyle(opts.articleStyle || scene.articleStyle || 'feature');
  const size = opts.size || 16;
  const lh = opts.lh || 1.85;
  const pad = styleId === 'column' ? 26 : (styleId === 'dispatch' ? 18 : (styleId === 'poster' ? 20 : 22));
  const forExport = Boolean(opts.forExport);
  const bodyFont = styleId === 'column' ? SERIF : SANS;
  const ctaType = scene.ctaType || 'signup';

  const images = [];
  const footnotes = [];
  const footnoteMap = new Map();
  const h2 = [];
  let missingImgs = 0;

  const trackImg = (src, label, kind = 'asset') => {
    if (forExport && /^data:image\/svg\+xml/i.test(src)) { missingImgs++; return ''; }
    if (src) images.push({ src, label, kind });
    return src;
  };
  const inline = (s) => renderInline(s, t, footnotes, footnoteMap);

  const wrap = (idx, type, inner, bleed = false) => {
    const padded = bleed ? inner : `<section style="padding:0 ${pad}px;">${inner}</section>`;
    return forExport ? padded : `<div class="blk" data-blk="${idx}" data-type="${type}">${padded}</div>`;
  };

  // --- 1. Opening Header (Reading order: Logo -> Strip -> Body -> QR) ---
  const stripSvg = buildOpeningStripSvg(t, kit, styleId);
  const stripSrc = opts.stripImg || (forExport ? '' : svgSrc(stripSvg));
  const logoColor = getOpeningLogoColor(styleId, t);
  const logoHtml = opts.logoImg
    ? `<img src="${esc(trackImg(opts.logoImg, '品牌Logo', 'logo'))}" alt="${esc(scene.org)}" style="display:block;max-height:22px;max-width:170px;width:auto;height:auto;" />`
    : `<p style="margin:0;font-size:13px;font-weight:700;color:${logoColor};">${esc(scene.org)}</p>`;

  let openingInner = '';
  if (styleId === 'column') {
    // 02 · COLUMN: Light airy paper masthead, hairline dividers, Songti hook, delicate motif frieze
    openingInner = `<section style="background-color:${t.paper};margin:0;padding:24px ${pad}px 18px ${pad}px;">
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;border-top:1.5px solid ${t.deep};border-bottom:1px solid ${t.rulePaper};">
    <tr>
      <td valign="middle" style="padding:12px 0;">${logoHtml}</td>
      <td align="right" valign="middle" style="padding:12px 0;font-family:${MONO};font-size:10.5px;letter-spacing:0.12em;color:${t.bodyMuted};">${esc(scene.series || scene.kicker)}</td>
    </tr>
  </table>
  <p style="margin:26px 0 10px 0;font-size:12px;letter-spacing:0.18em;color:${t.bodyMuted};"><span style="display:inline-block;width:6px;height:6px;background-color:${t.c10};margin-right:8px;vertical-align:1px;"></span>${esc(scene.kicker)}</p>
  <p style="margin:0 0 22px 0;font-family:${SERIF};font-size:21px;font-weight:600;line-height:1.8;letter-spacing:0.02em;color:${t.deep};">${esc(scene.hook)}</p>
  <img src="${esc(trackImg(stripSrc, '刊头几何装饰条', 'strip'))}" alt="" style="display:block;width:100%;height:auto;margin:0;border-bottom:1px solid ${t.rulePaper};" />
</section>`;
  } else if (styleId === 'dispatch') {
    // 03 · DISPATCH: Compact dark masthead bar + high-signal 60% brief strip + tight data motif
    const nearPaper = contrast(t.c60, t.paper) < 1.12;
    const briefBg = nearPaper ? t.tintPaper : t.c60;
    const briefInk = nearPaper ? t.body : t.on60;
    const briefMuted = nearPaper ? t.bodyMuted : t.muted60;
    openingInner = `<section style="margin:0;padding:0;background-color:${t.c30};">
  <section style="padding:16px ${pad}px 14px ${pad}px;">
    <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
      <tr>
        <td valign="middle">${logoHtml}</td>
        <td align="right" valign="middle" style="font-family:${MONO};font-size:11px;letter-spacing:0.08em;color:${t.muted30};">${esc(scene.series || scene.date?.md || '')}</td>
      </tr>
    </table>
  </section>
  <img src="${esc(trackImg(stripSrc, '快报数据母题条', 'strip'))}" alt="" style="display:block;width:100%;height:auto;margin:0;" />
  <section style="background-color:${briefBg};padding:18px ${pad}px;border-left:4px solid ${t.c10};">
    <p style="margin:0 0 8px 0;font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:0.12em;color:${briefMuted};">${esc(scene.kicker)}</p>
    <p style="margin:0;font-size:17.5px;font-weight:600;line-height:1.65;color:${briefInk};">${esc(scene.hook)}</p>
  </section>
</section>`;
  } else if (styleId === 'poster') {
    // 04 · POSTER: Unmistakably bold 60%-ground poster sheet cover + giant headline + 30%/10% motif + inverted 30% punch band!
    const hlHtml = esc(scene.headline || scene.title || '').replace(/\n/g, '<br/>');
    openingInner = `<section style="background-color:${t.c60};margin:0;padding:0;border-top:5px solid ${t.c30};">
  <section style="padding:22px ${pad}px 6px ${pad}px;">
    <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
      <tr>
        <td valign="middle">${logoHtml}</td>
        <td align="right" valign="middle"><span style="display:inline-block;padding:3px 9px;background-color:${t.c10};color:${t.on10};font-size:11px;font-weight:700;letter-spacing:0.1em;">${esc(scene.kicker)}</span></td>
      </tr>
    </table>
    <p style="margin:26px 0 0 0;font-size:30px;font-weight:800;line-height:1.22;letter-spacing:-0.02em;color:${t.on60};">${hlHtml}</p>
  </section>
  <img src="${esc(trackImg(stripSrc, '海报主视觉母题条', 'strip'))}" alt="" style="display:block;width:100%;height:auto;margin:0;" />
  <section style="background-color:${t.c30};padding:18px ${pad}px;">
    <p style="margin:0;font-size:16.5px;font-weight:600;line-height:1.62;color:${t.on30};">${esc(scene.hook)}</p>
  </section>
</section>`;
  } else {
    // 01 · FEATURE: Editorial magazine feature opener
    openingInner = `<section style="background-color:${t.c30};margin:0;padding:0;">
  <section style="padding:28px ${pad}px 10px ${pad}px;">
    <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
      <tr>
        <td valign="middle">${logoHtml}</td>
        <td align="right" valign="middle" style="font-family:${MONO};font-size:10.5px;letter-spacing:0.1em;color:${t.muted30};">${esc(scene.series || '')}</td>
      </tr>
    </table>
    <p style="margin:34px 0 14px 0;font-size:13px;font-weight:700;letter-spacing:0.14em;color:${t.on30};"><span style="display:inline-block;width:7px;height:7px;background-color:${t.c10};margin-right:8px;vertical-align:1px;"></span>${esc(scene.kicker)}</p>
    <p style="margin:0;font-size:21px;font-weight:600;line-height:1.6;letter-spacing:0.01em;color:${t.on30};">${esc(scene.hook)}</p>
  </section>
  <img src="${esc(trackImg(stripSrc, '开篇母题条', 'strip'))}" alt="" style="display:block;width:100%;height:auto;margin:0;" />
</section>`;
  }
  const opening = forExport ? openingInner : `<div class="blk blk-opening" data-blk="opening" data-type="opening">${openingInner}</div>`;

  // --- 2. Body Blocks (Full-bleed vs padded blocks layered cleanly without negative margins!) ---
  const nearPaper = contrast(t.c60, t.paper) < 1.12;
  const factsBg = nearPaper ? mix(t.c30, t.paper, 0.935) : t.c60;
  const factsInk = nearPaper ? t.deep : t.on60;
  const factsMuted = nearPaper ? t.bodyMuted : t.muted60;
  const factsBorder = nearPaper ? `border-top:1.5px solid ${t.deep};border-bottom:1px solid ${t.rulePaper};` : '';

  let h2n = 0;
  let figNum = 0;
  let hasCtaBlock = false;

  const blocks = (scene.article || []).map((b, idx) => {
    switch (b.t) {
      case 'p': {
        const html = `<p style="margin:0 0 ${styleId === 'column' ? 24 : 20}px 0;font-family:${bodyFont};font-size:${size}px;line-height:${lh};letter-spacing:${styleId === 'column' ? '0.03em' : '0.02em'};color:${t.body};text-align:left;">${inline(b.x)}</p>`;
        return wrap(idx, 'p', html);
      }

      case 'h2': {
        h2n += 1;
        const num = String(h2n).padStart(2, '0');
        h2.push({ text: b.x, idx, num, id: b.id });
        let html = '';
        if (styleId === 'column') {
          html = `<section style="margin:46px 0 20px 0;">
  <p style="margin:0 0 12px 0;line-height:0;"><span style="display:inline-block;width:6px;height:6px;background-color:${t.c10};vertical-align:middle;"></span><span style="display:inline-block;width:28px;height:1px;background-color:${t.rulePaper};margin-left:8px;vertical-align:middle;"></span></p>
  <h2 style="margin:0;font-family:${SERIF};font-size:20px;font-weight:700;line-height:1.5;letter-spacing:0.03em;color:${t.deep};">${esc(b.x)}</h2>
</section>`;
        } else if (styleId === 'dispatch') {
          html = `<section style="margin:36px 0 16px 0;padding-top:14px;border-top:1.5px solid ${t.deep};">
  <h2 style="margin:0;font-size:18.5px;font-weight:700;line-height:1.45;color:${t.body};"><span style="font-family:${MONO};font-size:13px;font-weight:700;color:${t.on10};background-color:${t.c10};padding:2px 6px;margin-right:9px;vertical-align:1px;">${num}</span>${esc(b.x)}</h2>
</section>`;
        } else if (styleId === 'poster') {
          html = `<section style="margin:42px 0 18px 0;">
  <h2 style="margin:0 0 10px 0;font-size:24px;font-weight:700;line-height:1.35;letter-spacing:-0.01em;color:${t.deep};">${esc(b.x)}</h2>
  <p style="margin:0;line-height:0;"><span style="display:inline-block;width:44px;height:5px;background-color:${t.c10};"></span></p>
</section>`;
        } else {
          html = `<section style="margin:46px 0 18px 0;">
  <p style="margin:0;font-family:${NUM};font-size:38px;font-weight:700;line-height:1;letter-spacing:-0.01em;color:${t.deep};">${num}<span style="display:inline-block;width:26px;height:5px;margin:0 0 7px 12px;background-color:${t.c10};vertical-align:middle;"></span></p>
  <h2 style="margin:12px 0 0 0;font-size:21px;font-weight:700;line-height:1.45;letter-spacing:0.01em;color:${t.body};">${esc(b.x)}</h2>
</section>`;
        }
        return wrap(idx, 'h2', html);
      }

      case 'h3': {
        const html = `<h3 style="margin:26px 0 12px 0;font-family:${bodyFont};font-size:17px;font-weight:700;line-height:1.5;color:${t.deep};">${esc(b.x)}</h3>`;
        return wrap(idx, 'h3', html);
      }

      case 'quote': {
        if (styleId === 'column') {
          const html = `<section style="margin:36px 0 36px 0;padding:4px 16px;text-align:center;">
  <p style="margin:0 0 12px 0;line-height:0;"><span style="display:inline-block;width:6px;height:6px;background-color:${t.c10};"></span></p>
  <p style="margin:0 0 12px 0;font-family:${SERIF};font-size:19px;font-weight:600;line-height:1.78;letter-spacing:0.03em;color:${t.deep};">「${esc(b.x)}」</p>
  ${b.by ? `<p style="margin:0;font-size:12.5px;color:${t.bodyMuted};text-align:right;">—— ${esc(b.by)}</p>` : ''}
</section>`;
          return wrap(idx, 'quote', html);
        }
        if (styleId === 'dispatch') {
          const html = `<section style="margin:24px 0 26px 0;padding:14px 16px;border-left:3px solid ${t.c10};background-color:${t.tintPaper};">
  <p style="margin:0${b.by ? ' 0 8px 0' : ''};font-size:16.5px;font-weight:600;line-height:1.65;color:${t.body};">${esc(b.x)}</p>
  ${b.by ? `<p style="margin:0;font-family:${MONO};font-size:11.5px;color:${t.bodyMuted};">// ${esc(b.by)}</p>` : ''}
</section>`;
          return wrap(idx, 'quote', html);
        }
        if (styleId === 'poster') {
          const html = `<section style="margin:28px 0 30px 0;padding:24px ${pad}px;background-color:${t.c30};">
  <p style="margin:0 0 12px 0;line-height:0;"><span style="display:inline-block;width:28px;height:4px;background-color:${t.c10};"></span></p>
  <p style="margin:0${b.by ? ' 0 10px 0' : ''};font-size:20px;font-weight:700;line-height:1.52;color:${t.on30};">${esc(b.x)}</p>
  ${b.by ? `<p style="margin:0;font-size:12.5px;color:${t.muted30};">— ${esc(b.by)}</p>` : ''}
</section>`;
          return wrap(idx, 'quote', html, true);
        }
        // feature
        const html = `<section style="margin:34px 0 34px 0;padding:0 12px;">
  <p style="margin:0 0 14px 0;line-height:0;"><span style="display:inline-block;width:32px;height:3px;background-color:${t.deep};"></span></p>
  <p style="margin:0 0 10px 0;font-size:20px;font-weight:600;line-height:1.62;letter-spacing:0.01em;color:${t.deep};">${esc(b.x)}</p>
  ${b.by ? `<p style="margin:0;font-size:13px;color:${t.bodyMuted};">— ${esc(b.by)}</p>` : ''}
</section>`;
        return wrap(idx, 'quote', html);
      }

      case 'list': {
        const items = b.items || [];
        let html = '';
        if (styleId === 'column') {
          html = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:0 0 26px 0;">${items.map((it) => `<tr>
  <td width="24" valign="top" style="width:24px;padding:6px 0;font-family:${SERIF};font-size:${size}px;color:${t.deep};line-height:${lh};">—</td>
  <td valign="top" style="padding:6px 0;font-family:${SERIF};font-size:${size}px;line-height:${lh};color:${t.body};">${inline(it)}</td>
</tr>`).join('')}</table>`;
        } else if (styleId === 'dispatch') {
          html = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:0 0 24px 0;">${items.map((it, i) => `<tr>
  <td width="46" valign="top" style="width:46px;padding:${i ? 11 : 4}px 0 11px 0;border-top:${i ? `1px solid ${t.rulePaper}` : '0'};font-family:${MONO};font-size:12.5px;font-weight:700;color:${t.deep};line-height:1.75;">${String(i + 1).padStart(2, '0')} →</td>
  <td valign="top" style="padding:${i ? 11 : 4}px 0 11px 0;border-top:${i ? `1px solid ${t.rulePaper}` : '0'};font-size:${size - 0.5}px;line-height:1.72;color:${t.body};">${inline(it)}</td>
</tr>`).join('')}</table>`;
        } else if (styleId === 'poster') {
          html = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:0 0 26px 0;">${items.map((it, i) => `<tr>
  <td width="22" valign="top" style="width:22px;padding:${i ? 13 : 4}px 0 13px 0;border-top:${i ? `1px solid ${t.rulePaper}` : '0'};line-height:1.6;"><span style="display:inline-block;width:8px;height:8px;background-color:${t.c10};vertical-align:middle;"></span></td>
  <td valign="top" style="padding:${i ? 13 : 4}px 0 13px 0;border-top:${i ? `1px solid ${t.rulePaper}` : '0'};font-size:${size}px;line-height:1.7;color:${t.body};">${inline(it)}</td>
</tr>`).join('')}</table>`;
        } else {
          html = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:0 0 26px 0;">${items.map((it, i) => `<tr>
  <td width="34" valign="top" style="width:34px;padding:${i ? 14 : 2}px 0 14px 0;border-top:${i ? `1px solid ${t.rulePaper}` : '0'};font-family:${NUM};font-size:18px;font-weight:700;color:${t.deep};line-height:1.5;">${String(i + 1).padStart(2, '0')}</td>
  <td valign="top" style="padding:${i ? 14 : 2}px 0 14px 0;border-top:${i ? `1px solid ${t.rulePaper}` : '0'};font-size:${size - 0.5}px;line-height:1.75;color:${t.body};">${inline(it)}</td>
</tr>`).join('')}</table>`;
        }
        return wrap(idx, 'list', html);
      }

      case 'facts': {
        if (styleId === 'column') {
          const rows = [
            ['日期', `${scene.date?.y || ''}.${scene.date?.md || ''} ${scene.date?.weekday || ''}`.trim()],
            ['时间', scene.date?.time || ''],
            ['地点', scene.place || ''],
          ].filter(([, v]) => v);
          const html = `<section style="margin:12px 0 32px 0;border-top:1.5px solid ${t.deep};border-bottom:1px solid ${t.rulePaper};">
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">${rows.map(([k, v], i) => `<tr>
    <td width="58" valign="top" style="width:58px;padding:10px 0;${i ? `border-top:1px solid ${t.rulePaper};` : ''}font-size:12px;letter-spacing:0.14em;color:${t.bodyMuted};">${k}</td>
    <td valign="top" style="padding:10px 0;${i ? `border-top:1px solid ${t.rulePaper};` : ''}font-family:${SERIF};font-size:14.5px;line-height:1.6;color:${t.deep};">${esc(v)}</td>
  </tr>`).join('')}</table>
</section>`;
          return wrap(idx, 'facts', html);
        }
        if (styleId === 'dispatch') {
          const rows = [
            ['DATE', `${scene.date?.y || ''}.${scene.date?.md || ''} ${scene.date?.weekday || ''}`.trim()],
            ['TIME', scene.date?.time || ''],
            ['PLACE', scene.place || ''],
            ['HOST', scene.org || ''],
          ].filter(([, v]) => v);
          const html = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:10px 0 28px 0;border-top:1.5px solid ${t.deep};border-bottom:1px solid ${t.rulePaper};">${rows.map(([k, v], i) => `<tr>
  <td width="68" valign="top" style="width:68px;padding:9px 10px;background-color:${t.tintPaper};${i ? `border-top:1px solid ${t.rulePaper};` : ''}font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:0.08em;color:${t.deep};">${k}</td>
  <td valign="top" style="padding:9px 12px;${i ? `border-top:1px solid ${t.rulePaper};` : ''}font-size:13.5px;line-height:1.55;color:${t.body};">${esc(v)}</td>
</tr>`).join('')}</table>`;
          return wrap(idx, 'facts', html);
        }
        if (styleId === 'poster') {
          // Ticket-stub slab with dashed vertical separator
          const html = `<section style="margin:10px 0 32px 0;padding:24px ${pad}px;background-color:${factsBg};${factsBorder}">
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
    <tr>
      <td width="116" valign="middle" style="width:116px;padding:0 14px 0 0;border-right:1.5px dashed ${nearPaper ? t.rulePaper : t.rule60};">
        <p style="margin:0;font-family:${NUM};font-size:52px;font-weight:700;line-height:0.88;color:${factsInk};">${esc(scene.date?.md || '')}</p>
        <p style="margin:8px 0 0 0;font-family:${MONO};font-size:11.5px;letter-spacing:0.1em;color:${factsMuted};">${esc(scene.date?.y || '')} · ${esc(scene.date?.weekday || '')}</p>
      </td>
      <td valign="middle" style="padding:0 0 0 16px;">
        <p style="margin:0 0 6px 0;font-size:15.5px;font-weight:700;line-height:1.45;color:${factsInk};">${esc(scene.date?.time || '')}</p>
        <p style="margin:0;font-size:13.5px;line-height:1.55;color:${factsMuted};">${esc(scene.place || '')}</p>
      </td>
    </tr>
  </table>
</section>`;
          return wrap(idx, 'facts', html, true);
        }
        // feature
        const html = `<section style="margin:10px 0 34px 0;padding:26px ${pad}px 24px ${pad}px;background-color:${factsBg};${factsBorder}">
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
    <tr>
      <td width="118" valign="top" style="width:118px;padding:0 14px 0 0;">
        <p style="margin:0;font-family:${NUM};font-size:50px;font-weight:700;line-height:0.9;color:${factsInk};">${esc(scene.date?.md || '')}</p>
        <p style="margin:8px 0 0 0;font-size:12px;letter-spacing:0.12em;color:${factsMuted};">${esc(scene.date?.y || '')} · ${esc(scene.date?.weekday || '')}</p>
      </td>
      <td valign="top" style="padding:2px 0 0 0;">
        <p style="margin:0 0 6px 0;font-size:15px;font-weight:600;line-height:1.5;color:${factsInk};">${esc(scene.date?.time || '')}</p>
        <p style="margin:0;font-size:14px;line-height:1.6;color:${factsMuted};">${esc(scene.place || '')}</p>
      </td>
    </tr>
  </table>
</section>`;
        return wrap(idx, 'facts', html, true);
      }

      case 'metrics': {
        const allItems = (b.items || []).filter((it) => it && (it.v || it.l));
        if (!allItems.length) return '';
        let html = '';
        if (styleId === 'column') {
          html = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:12px 0 32px 0;border-top:1.5px solid ${t.deep};border-bottom:1px solid ${t.rulePaper};">${allItems.map((it, i) => `<tr>
  <td width="98" valign="baseline" style="width:98px;padding:12px 10px 12px 0;${i ? `border-top:1px solid ${t.rulePaper};` : ''}font-family:${NUM};font-size:30px;font-weight:700;line-height:1;color:${t.deep};">${esc(it.v)}</td>
  <td valign="baseline" style="padding:12px 0;${i ? `border-top:1px solid ${t.rulePaper};` : ''}font-family:${SERIF};font-size:14px;line-height:1.6;color:${t.body};">${esc(it.l)}</td>
</tr>`).join('')}</table>`;
        } else if (styleId === 'poster' && allItems.length >= 2) {
          // Hero-first metric slab + balanced 2-col rows below (NEVER drops > 3 items!)
          const hero = allItems[0];
          const restRows = chunkBalanced(allItems.slice(1), 2);
          html = `<section style="margin:12px 0 32px 0;">
  <section style="padding:20px 18px;background-color:${t.tintPaper};border-top:3px solid ${t.c10};border-bottom:1px solid ${t.rulePaper};">
    <p style="margin:0;font-family:${NUM};font-size:50px;font-weight:700;line-height:0.95;color:${t.deep};">${esc(hero.v)}</p>
    <p style="margin:8px 0 0 0;font-size:14px;font-weight:600;color:${t.body};">${esc(hero.l)}</p>
  </section>
  ${restRows.map((row) => {
    const w = Math.floor(100 / row.length);
    return `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;border-bottom:1px solid ${t.rulePaper};"><tr>${row.map((it, ci) => `<td width="${w}%" valign="top" style="width:${w}%;padding:14px ${ci < row.length - 1 ? 10 : 0}px 14px ${ci ? 12 : 0}px;${ci ? `border-left:1px solid ${t.rulePaper};` : ''}">
      <p style="margin:0;font-family:${NUM};font-size:32px;font-weight:700;line-height:1;color:${t.deep};">${esc(it.v)}</p>
      <p style="margin:6px 0 0 0;font-size:12.5px;line-height:1.5;color:${t.bodyMuted};">${esc(it.l)}</p>
    </td>`).join('')}</tr></table>`;
  }).join('')}
</section>`;
        } else {
          // feature & dispatch: multi-row balanced grid (never silently drops > 3!)
          const rows = chunkBalanced(allItems, 3);
          const cellBg = styleId === 'dispatch' ? `background-color:${t.tintPaper};` : '';
          const numSz = styleId === 'dispatch' ? 28 : 36;
          html = `<section style="margin:10px 0 32px 0;border-top:1.5px solid ${t.deep};border-bottom:1px solid ${t.rulePaper};">${rows.map((row, ri) => {
            const w = Math.floor(100 / row.length);
            return `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;${ri ? `border-top:1px solid ${t.rulePaper};` : ''}"><tr>${row.map((it, ci) => `<td width="${w}%" valign="top" style="width:${w}%;padding:15px 10px;${cellBg}${ci ? `border-left:1px solid ${t.rulePaper};` : ''}">
  <p style="margin:0;font-family:${NUM};font-size:${numSz}px;font-weight:700;line-height:1;color:${t.deep};">${esc(it.v)}</p>
  <p style="margin:8px 0 0 0;font-size:12px;line-height:1.5;color:${t.bodyMuted};">${esc(it.l)}</p>
</td>`).join('')}</tr></table>`;
          }).join('')}</section>`;
        }
        return wrap(idx, 'metrics', html);
      }

      case 'callout': {
        if (styleId === 'column') {
          const html = `<section style="margin:26px 0 30px 0;padding:16px 18px;border-top:1px solid ${t.rulePaper};border-bottom:1px solid ${t.rulePaper};background-color:${t.tintPaper};">
  ${b.title ? `<p style="margin:0 0 8px 0;font-size:12px;font-weight:700;letter-spacing:0.16em;color:${t.deep};">${esc(b.title)}</p>` : ''}
  <p style="margin:0;font-family:${SERIF};font-size:${size - 1}px;line-height:1.85;color:${t.body};">${inline(b.x)}</p>
</section>`;
          return wrap(idx, 'callout', html);
        }
        if (styleId === 'dispatch') {
          const html = `<section style="margin:22px 0 26px 0;padding:14px 16px;background-color:${t.tintPaper};border:1px solid ${t.rulePaper};">
  ${b.title ? `<p style="margin:0 0 8px 0;"><span style="display:inline-block;padding:2px 7px;background-color:${t.c30};color:${t.on30};font-family:${MONO};font-size:10.5px;font-weight:700;letter-spacing:0.08em;">${esc(b.title)}</span></p>` : ''}
  <p style="margin:0;font-size:${size - 1}px;line-height:1.72;color:${t.body};">${inline(b.x)}</p>
</section>`;
          return wrap(idx, 'callout', html);
        }
        if (styleId === 'poster' && String(b.x || '').length <= 70) {
          const html = `<section style="margin:24px 0 28px 0;padding:16px ${pad}px;background-color:${factsBg};${factsBorder}">
  ${b.title ? `<p style="margin:0 0 6px 0;"><span style="display:inline-block;padding:2px 7px;background-color:${t.c10};color:${t.on10};font-size:11px;font-weight:700;letter-spacing:0.08em;">${esc(b.title)}</span></p>` : ''}
  <p style="margin:0;font-size:${size - 0.5}px;font-weight:600;line-height:1.65;color:${factsInk};">${inline(b.x)}</p>
</section>`;
          return wrap(idx, 'callout', html, true);
        }
        const html = `<section style="margin:26px 0 28px 0;padding:16px 18px;border-left:3px solid ${t.deep};background-color:${t.tintPaper};">
  ${b.title ? `<p style="margin:0 0 6px 0;font-size:12.5px;font-weight:700;letter-spacing:0.08em;color:${t.deep};">${esc(b.title)}</p>` : ''}
  <p style="margin:0;font-size:${size - 1}px;line-height:1.75;color:${t.body};">${inline(b.x)}</p>
</section>`;
        return wrap(idx, 'callout', html);
      }

      case 'gallery': {
        const items = b.items || [];
        if (!items.length) return '';
        items.forEach((it) => { if (!it?.src) missingImgs += 1; });

        // Column style: full-width exhibition plates (1 per row)
        if (styleId === 'column') {
          const html = `<section style="margin:26px 0 32px 0;">${items.map((it, i) => {
            figNum += 1;
            const src = it.src ? trackImg(it.src, it.caption || `图 ${figNum}`, 'photo') : '';
            const imgTag = buildImgHtml(src, it.caption, forExport, t);
            if (!imgTag) return '';
            return `<section style="margin:${i ? '20px' : '0'} 0 0 0;">${imgTag}${it.caption ? `<p style="margin:8px 0 0 0;font-size:12px;line-height:1.6;color:${t.bodyMuted};text-align:center;">${esc(it.caption)}</p>` : ''}</section>`;
          }).join('')}</section>`;
          return wrap(idx, 'gallery', html);
        }

        // Poster / Feature with odd count > 1: first full-width hero, rest paired 2-up (ZERO silent truncation!)
        const rows = [];
        let cursor = 0;
        if ((styleId === 'poster' || styleId === 'feature') && items.length % 2 === 1) {
          rows.push([items[0]]);
          cursor = 1;
        }
        while (cursor < items.length) {
          rows.push(items.slice(cursor, cursor + 2));
          cursor += 2;
        }

        const html = `<section style="margin:24px 0 30px 0;">${rows.map((row, ri) => {
          if (row.length === 1) {
            figNum += 1;
            const it = row[0];
            const src = it.src ? trackImg(it.src, it.caption || `图 ${figNum}`, 'photo') : '';
            const imgTag = buildImgHtml(src, it.caption, forExport, t);
            if (!imgTag) return '';
            const prefix = styleId === 'dispatch' ? `<span style="font-family:${MONO};color:${t.deep};margin-right:6px;">FIG.${String(figNum).padStart(2, '0')}</span>` : '';
            return `<section style="margin:${ri ? '12px' : '0'} 0 0 0;">${imgTag}${it.caption ? `<p style="margin:6px 0 0 0;font-size:12px;line-height:1.5;color:${t.bodyMuted};">${prefix}${esc(it.caption)}</p>` : ''}</section>`;
          }
          return `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:${ri ? '10px' : '0'} 0 0 0;"><tr>${row.map((it, ci) => {
            figNum += 1;
            const src = it.src ? trackImg(it.src, it.caption || `双图 ${figNum}`, 'photo') : '';
            const imgTag = buildImgHtml(src, it.caption, forExport, t);
            const prefix = styleId === 'dispatch' ? `<span style="font-family:${MONO};color:${t.deep};margin-right:4px;">FIG.${String(figNum).padStart(2, '0')}</span>` : '';
            return `<td width="50%" valign="top" style="width:50%;padding:${ci ? '0 0 0 5px' : '0 5px 0 0'};">${imgTag}${it.caption ? `<p style="margin:6px 0 0 0;font-size:12px;line-height:1.5;color:${t.bodyMuted};">${prefix}${esc(it.caption)}</p>` : ''}</td>`;
          }).join('')}</tr></table>`;
        }).join('')}</section>`;
        return wrap(idx, 'gallery', html);
      }

      case 'image': {
        figNum += 1;
        if (!b.src) missingImgs += 1;
        const src = b.src ? trackImg(b.src, b.caption || `正文配图 ${figNum}`, 'photo') : '';
        const imgTag = buildImgHtml(src, b.caption, forExport, t);
        if (!imgTag && forExport) return '';
        const capAlign = styleId === 'column' ? 'text-align:center;' : '';
        const prefix = styleId === 'dispatch' ? `<span style="font-family:${MONO};color:${t.deep};margin-right:6px;">FIG.${String(figNum).padStart(2, '0')}</span>` : '';
        const html = `<section style="margin:24px 0 28px 0;">
  ${imgTag}
  ${b.caption ? `<p style="margin:8px 0 0 0;font-size:12px;line-height:1.55;color:${t.bodyMuted};${capAlign}">${prefix}${esc(b.caption)}</p>` : ''}
</section>`;
        return wrap(idx, 'image', html, styleId === 'poster' && !b.caption);
      }

      case 'table': {
        const headers = b.headers || [];
        const rows = b.rows || [];
        const html = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:18px 0 28px 0;font-size:13.5px;line-height:1.6;">
  ${headers.length ? `<tr>${headers.map((h) => `<th align="left" style="padding:10px 8px;border-bottom:1.5px solid ${t.deep};color:${t.deep};font-weight:700;background-color:${t.tintPaper};">${esc(h)}</th>`).join('')}</tr>` : ''}
  ${rows.map((row) => `<tr>${row.map((cell) => `<td valign="top" style="padding:10px 8px;border-bottom:1px solid ${t.rulePaper};color:${t.body};">${inline(cell)}</td>`).join('')}</tr>`).join('')}
</table>`;
        return wrap(idx, 'table', html);
      }

      case 'code': {
        const html = `<section style="margin:20px 0 26px 0;padding:14px 16px;background-color:${t.tintPaper};border-top:1px solid ${t.rulePaper};border-bottom:1px solid ${t.rulePaper};">
  <p style="margin:0;font-family:${MONO};font-size:12.5px;line-height:1.65;color:${t.body};white-space:pre-wrap;word-break:break-word;">${esc(b.x)}</p>
</section>`;
        return wrap(idx, 'code', html);
      }

      case 'people': {
        const ppl = (scene.people || []).filter((x) => x && (x.name || x.role));
        if (!ppl.length) {
          if (forExport) return '';
          return wrap(idx, 'people', `<section style="margin:24px 0;padding:12px 14px;border:1px dashed ${t.rulePaper};"><p style="margin:0;font-size:12px;color:${t.bodyMuted};">嘉宾名单为空（导出时自动隐藏）</p></section>`);
        }
        const heading = ppl.length > 1 ? '嘉宾 / 团队' : '主讲 / 领读';
        let html = '';
        if (styleId === 'dispatch') {
          html = `<section style="margin:32px 0 26px 0;border-top:1.5px solid ${t.deep};padding-top:12px;">
  <p style="margin:0 0 10px 0;font-family:${MONO};font-size:11px;font-weight:700;letter-spacing:0.12em;color:${t.bodyMuted};">SPEAKERS // ${heading}</p>
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">${ppl.map((x, i) => `<tr>
    <td width="96" valign="top" style="width:96px;padding:9px 8px 9px 0;${i ? `border-top:1px solid ${t.rulePaper};` : ''}font-size:15px;font-weight:700;color:${t.deep};">${esc(x.name)}</td>
    <td valign="top" style="padding:9px 0;${i ? `border-top:1px solid ${t.rulePaper};` : ''}font-family:${MONO};font-size:12px;line-height:1.55;color:${t.bodyMuted};">${esc(x.role)}</td>
  </tr>`).join('')}</table>
</section>`;
        } else if (styleId === 'poster') {
          html = `<section style="margin:36px 0 28px 0;">
  <p style="margin:0 0 12px 0;"><span style="display:inline-block;padding:2px 8px;background-color:${t.c30};color:${t.on30};font-size:11px;font-weight:700;letter-spacing:0.1em;">${heading}</span></p>
  ${ppl.map((x) => `<section style="margin:0 0 10px 0;padding:12px 14px;border-left:4px solid ${t.c10};background-color:${t.tintPaper};">
    <p style="margin:0;font-size:18px;font-weight:800;color:${t.deep};line-height:1.35;">${esc(x.name)}</p>
    ${x.role ? `<p style="margin:4px 0 0 0;font-size:12.5px;color:${t.bodyMuted};line-height:1.5;">${esc(x.role)}</p>` : ''}
  </section>`).join('')}
</section>`;
        } else {
          html = `<section style="margin:38px 0 30px 0;">
  <p style="margin:0 0 8px 0;font-size:12px;letter-spacing:0.16em;color:${t.bodyMuted};">${heading}</p>
  ${ppl.map((x) => `<p style="margin:0;padding:14px 0;border-top:1px solid ${t.rulePaper};font-family:${bodyFont};font-size:17px;font-weight:700;color:${t.body};line-height:1.5;">${esc(x.name)}<span style="font-family:${SANS};font-size:13px;font-weight:400;color:${t.bodyMuted};margin-left:10px;">${esc(x.role)}</span></p>`).join('')}
</section>`;
        }
        return wrap(idx, 'people', html);
      }

      case 'cta': {
        hasCtaBlock = true;
        if (ctaType === 'none') {
          if (forExport) return '';
          return wrap(idx, 'cta', `<section style="margin:24px 0;padding:12px 14px;border:1px dashed ${t.rulePaper};"><p style="margin:0;font-size:12px;color:${t.bodyMuted};">行动块已设为「隐藏」（导出时自动省略）</p></section>`);
        }
        const badge = getCtaBadgeLabel(ctaType);
        const qrSrc = scene.qr ? trackImg(scene.qr, `${badge}二维码`, 'qr') : '';
        const metaLine = [scene.date?.md, scene.date?.weekday, scene.place].filter(Boolean).join(' · ');

        if (styleId === 'column') {
          const html = `<section style="margin:40px 0 0 0;padding:28px ${pad}px;background-color:${t.tintPaper};border-top:1px solid ${t.rulePaper};border-bottom:1px solid ${t.rulePaper};text-align:center;">
  <p style="margin:0 0 10px 0;font-size:11.5px;letter-spacing:0.2em;color:${t.deep};"><span style="display:inline-block;width:6px;height:6px;background-color:${t.c10};margin-right:7px;vertical-align:1px;"></span>${esc(badge)}</p>
  <p style="margin:0 0 8px 0;font-family:${SERIF};font-size:18.5px;font-weight:700;line-height:1.55;color:${t.deep};">${esc(scene.cta)}</p>
  ${metaLine ? `<p style="margin:0${qrSrc ? ' 0 18px 0' : ''};font-size:12.5px;line-height:1.6;color:${t.bodyMuted};">${esc(metaLine)}</p>` : ''}
  ${qrSrc ? `<p style="margin:0;text-align:center;"><img src="${esc(qrSrc)}" alt="二维码" style="display:inline-block;width:88px;height:88px;padding:6px;background-color:#FFFFFF;border:1px solid ${t.rulePaper};" /></p>` : ''}
</section>`;
          return wrap(idx, 'cta', html, true);
        }

        if (styleId === 'poster') {
          const html = `<section style="margin:40px 0 0 0;padding:34px ${pad}px;background-color:${t.c30};text-align:center;">
  <p style="margin:0 0 14px 0;"><span style="display:inline-block;padding:4px 12px;background-color:${t.c10};color:${t.on10};font-size:12px;font-weight:700;letter-spacing:0.12em;">${esc(badge)}</span></p>
  <p style="margin:0 0 8px 0;font-size:22px;font-weight:700;line-height:1.4;color:${t.on30};">${esc(scene.cta)}</p>
  ${metaLine ? `<p style="margin:0${qrSrc ? ' 0 20px 0' : ''};font-size:13px;line-height:1.6;color:${t.muted30};">${esc(metaLine)}</p>` : ''}
  ${qrSrc ? `<p style="margin:0;text-align:center;"><img src="${esc(qrSrc)}" alt="二维码" style="display:inline-block;width:108px;height:108px;padding:7px;background-color:#FFFFFF;" /></p>` : ''}
</section>`;
          return wrap(idx, 'cta', html, true);
        }

        // feature & dispatch
        const tagPrefix = styleId === 'dispatch' ? `ACTION // ${badge}` : badge;
        const html = `<section style="margin:40px 0 0 0;padding:28px ${pad}px;background-color:${t.c30};">
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
    <tr>
      <td valign="middle" style="padding:0 ${qrSrc ? 16 : 0}px 0 0;">
        <p style="margin:0 0 12px 0;"><span style="display:inline-block;padding:3px 8px;background-color:${t.c10};color:${t.on10};font-family:${styleId === 'dispatch' ? MONO : SANS};font-size:11.5px;font-weight:700;letter-spacing:0.08em;">${esc(tagPrefix)}</span></p>
        <p style="margin:0 0 8px 0;font-size:19px;font-weight:700;line-height:1.45;color:${t.on30};">${esc(scene.cta)}</p>
        ${metaLine ? `<p style="margin:0;font-size:13px;line-height:1.6;color:${t.muted30};">${esc(metaLine)}</p>` : ''}
      </td>
      ${qrSrc ? `<td width="104" valign="middle" style="width:104px;"><img src="${esc(qrSrc)}" alt="二维码" style="display:block;width:92px;height:92px;padding:6px;background-color:#FFFFFF;" /></td>` : ''}
    </tr>
  </table>
</section>`;
        return wrap(idx, 'cta', html, true);
      }

      default:
        return '';
    }
  });

  const footnoteSection = footnotes.length
    ? `<section style="padding:0 ${pad}px;"><section style="margin:28px 0 0 0;padding:18px 0 0 0;border-top:1px solid ${t.rulePaper};">
  <p style="margin:0 0 8px 0;font-family:${MONO};font-size:11px;letter-spacing:0.14em;color:${t.bodyMuted};">参考链接</p>
  ${footnotes.map((fn) => `<p style="margin:0 0 6px 0;font-size:12px;line-height:1.6;color:${t.bodyMuted};word-break:break-all;">[${fn.idx}] ${esc(fn.label)}：${esc(fn.url)}</p>`).join('')}
</section></section>`
    : '';

  const colophonParts = [
    scene.org ? `出品 · ${scene.org}` : '',
    scene.series || '',
  ].filter(Boolean);

  const html = `<section style="margin:0;padding:0;background-color:${t.paper};font-family:${SANS};">
${opening}
<section style="padding-top:${styleId === 'column' ? 30 : 26}px;">
${blocks.filter(Boolean).join('\n')}
${footnoteSection}
</section>
<section style="padding:22px ${pad}px 28px ${pad}px;${styleId === 'column' ? 'text-align:center;' : ''}">
  <p style="margin:0;font-size:12px;line-height:1.7;color:${t.bodyMuted};">${esc(colophonParts.join(' · '))}</p>
</section>
</section>`;

  const plainText = [
    scene.title,
    `${scene.kicker} | ${scene.hook}`,
    `${scene.date?.y}.${scene.date?.md} ${scene.date?.weekday} ${scene.date?.time} · ${scene.place}`,
    ...(scene.article || []).map((b) => {
      if (b.t === 'p' || b.t === 'h2' || b.t === 'h3' || b.t === 'code') return b.x;
      if (b.t === 'quote') return `「${b.x}」${b.by ? ` — ${b.by}` : ''}`;
      if (b.t === 'list') return (b.items || []).map((it, i) => `${i + 1}. ${it}`).join('\n');
      if (b.t === 'metrics') return (b.items || []).map((it) => `${it.v} ${it.l}`).join(' / ');
      if (b.t === 'callout') return `${b.title ? `${b.title}：` : ''}${b.x}`;
      if (b.t === 'table') return [(b.headers || []).join(' | '), ...(b.rows || []).map((r) => r.join(' | '))].join('\n');
      if (b.t === 'image') return b.caption ? `[图] ${b.caption}` : '';
      if (b.t === 'gallery') return (b.items || []).map((it) => it.caption).filter(Boolean).map((c) => `[图] ${c}`).join(' / ');
      if (b.t === 'people') return (scene.people || []).map((p) => `${p.name}（${p.role}）`).join('、');
      return '';
    }),
    ctaType !== 'none' ? scene.cta : '',
  ].filter(Boolean).join('\n\n');

  const plainChars = plainText.replace(/\s|\*\*|==|`/g, '').length;
  const publishAudit = computePublishAudit(scene, scene.article || [], plainChars, missingImgs, hasCtaBlock);

  const checks = [
    ['样式全内联（无独立样式表）', !/<style/i.test(html)],
    ['无动态变量泄露', !/var\(--/.test(html)],
    ['微信安全表格流排版', !/display:\s*grid/i.test(html) && !/position:\s*absolute/i.test(html)],
    ['字体声明零引号冲突', !/style="[^"]*"[^"]*font-family:[^"]*""/i.test(html) && !html.includes('"PingFang SC"')],
    ['正文图片与模块完整无缺失', missingImgs === 0],
  ];
  if (forExport) {
    checks.push(['母题条与 Logo 已转 PNG 位图', Boolean(stripSrc) && !/data:image\/svg\+xml/i.test(html)]);
  }

  return { html, stripSvg, styleId, images, checks, publishAudit, h2, footnotes, plainText };
}
