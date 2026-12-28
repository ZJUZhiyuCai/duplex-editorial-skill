/**
 * Duplex · WeChat article compiler (production inline pipeline)
 *
 * Only what survives pasting into mp.weixin.qq.com: size, weight, colour, spacing, tables, images.
 * Zero <style>, zero CSS variables, zero display:grid, zero position:absolute, zero double-quoted font strings.
 *
 * Colour placement in a long read:
 *   60 → event facts block (true 60 field) + airy reading paper derived from it (yellow-zone protected)
 *   30 → opening block, registration block, numerals, pull-quotes and callout bar
 *   10 → at most one spark per screen: chapter marker bar and the registration tag (never dimmed!)
 */

import { contrast, mix } from './color.js';
import { motif, svgSrc } from './motif.js';

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SANS = "-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif";
const NUM = "'DIN Condensed','Helvetica Neue',Arial,sans-serif";
const MONO = "'SF Mono',Menlo,Consolas,monospace";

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
      parts.push(`<strong style="font-weight:700;color:${t.deep};background-color:${t.tintPaper};padding:0 2px;">${esc(m[3].slice(2, -2))}</strong>`);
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

export function buildOpeningStripSvg(t, kit) {
  return motif({ grammar: kit.grammar, w: 390, h: 132, c30: t.paper, c10: t.c10, anchor: 'br', seed: kit.seed }).svg;
}

export function compileArticle(scene, t, kit, opts = {}) {
  const size = opts.size || 16;
  const lh = opts.lh || 1.85;
  const pad = 22;
  const forExport = Boolean(opts.forExport);
  const images = [];
  const footnotes = [];
  const footnoteMap = new Map();
  const h2 = [];

  const trackImg = (src, label, kind = 'asset') => {
    if (src) images.push({ src, label, kind });
    return src;
  };
  const inline = (s) => renderInline(s, t, footnotes, footnoteMap);
  const wrap = (idx, type, inner) => (forExport ? inner : `<div class="blk" data-blk="${idx}" data-type="${type}">${inner}</div>`);

  // Build opening FIRST so `images` queue matches strict top-to-bottom reading order (Logo -> Strip -> Body -> QR)
  const stripSvg = buildOpeningStripSvg(t, kit);
  const stripSrc = opts.stripImg || svgSrc(stripSvg);
  const logoHtml = opts.logoImg
    ? `<img src="${esc(trackImg(opts.logoImg, '品牌Logo', 'logo'))}" alt="${esc(scene.org)}" style="display:block;max-height:22px;max-width:180px;width:auto;height:auto;" />`
    : `<p style="margin:0;font-size:13px;font-weight:700;color:${t.on30};">${esc(scene.org)}</p>`;
  const openingInner = `<section style="background-color:${t.c30};margin:0;padding:0;">
  <section style="padding:30px ${pad}px 8px ${pad}px;">
    ${logoHtml}
    <p style="margin:36px 0 14px 0;font-size:13px;font-weight:700;letter-spacing:0.14em;color:${t.on30};"><span style="display:inline-block;width:7px;height:7px;background-color:${t.c10};margin-right:8px;vertical-align:1px;"></span>${esc(scene.kicker)}</p>
    <p style="margin:0;font-size:20px;font-weight:600;line-height:1.62;letter-spacing:0.01em;color:${t.on30};">${esc(scene.hook)}</p>
  </section>
  <img src="${esc(trackImg(stripSrc, '开篇母题条', 'strip'))}" alt="" style="display:block;width:100%;height:auto;margin:0;" />
</section>`;
  const opening = forExport ? openingInner : `<div class="blk blk-opening" data-blk="opening" data-type="opening">${openingInner}</div>`;

  let h2n = 0;
  const blocks = (scene.article || []).map((b, idx) => {
    let inner = '';
    switch (b.t) {
      case 'p':
        inner = `<p style="margin:0 0 22px 0;font-size:${size}px;line-height:${lh};letter-spacing:0.02em;color:${t.body};text-align:left;">${inline(b.x)}</p>`;
        break;
      case 'h2':
        h2n += 1;
        h2.push({ text: b.x, idx, num: String(h2n).padStart(2, '0') });
        inner = `<section style="margin:44px 0 18px 0;">
  <p style="margin:0;font-family:${NUM};font-size:34px;font-weight:700;line-height:1;letter-spacing:-0.01em;color:${t.deep};">${String(h2n).padStart(2, '0')}<span style="display:inline-block;width:26px;height:5px;margin:0 0 7px 12px;background-color:${t.c10};vertical-align:middle;"></span></p>
  <h2 style="margin:12px 0 0 0;font-size:21px;font-weight:700;line-height:1.45;letter-spacing:0.01em;color:${t.body};">${esc(b.x)}</h2>
</section>`;
        break;
      case 'h3':
        inner = `<h3 style="margin:26px 0 12px 0;font-size:17px;font-weight:700;line-height:1.5;color:${t.deep};">${esc(b.x)}</h3>`;
        break;
      case 'quote':
        inner = `<section style="margin:34px 0 34px 0;">
  <p style="margin:0 0 14px 0;line-height:0;"><span style="display:inline-block;width:32px;height:3px;background-color:${t.deep};"></span></p>
  <p style="margin:0 0 10px 0;font-size:19px;font-weight:600;line-height:1.62;letter-spacing:0.01em;color:${t.deep};">${esc(b.x)}</p>
  ${b.by ? `<p style="margin:0;font-size:13px;color:${t.bodyMuted};">— ${esc(b.by)}</p>` : ''}
</section>`;
        break;
      case 'list':
        inner = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:0 0 26px 0;">${(b.items || []).map((it, i) => `<tr>
  <td width="34" valign="top" style="width:34px;padding:${i ? 14 : 2}px 0 14px 0;border-top:${i ? `1px solid ${t.rulePaper}` : '0'};font-family:${NUM};font-size:18px;font-weight:700;color:${t.deep};line-height:1.5;">${String(i + 1).padStart(2, '0')}</td>
  <td valign="top" style="padding:${i ? 14 : 2}px 0 14px 0;border-top:${i ? `1px solid ${t.rulePaper}` : '0'};font-size:${size - 0.5}px;line-height:1.75;color:${t.body};">${inline(it)}</td>
</tr>`).join('')}</table>`;
        break;
      case 'facts': {
        // When 60% ground is nearly identical to white reading paper (e.g. gallery white),
        // add architectural top/bottom hairlines & a subtle cool tint so the block never vanishes.
        const nearPaper = contrast(t.c60, t.paper) < 1.12;
        const factsBg = nearPaper ? mix(t.c30, t.paper, 0.935) : t.c60;
        const factsBorder = nearPaper ? `border-top:1.5px solid ${t.deep};border-bottom:1px solid ${t.rulePaper};` : '';
        inner = `<section style="margin:6px -${pad}px 34px -${pad}px;padding:26px ${pad}px 24px ${pad}px;background-color:${factsBg};${factsBorder}">
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
    <tr>
      <td width="118" valign="top" style="width:118px;padding:0 14px 0 0;">
        <p style="margin:0;font-family:${NUM};font-size:50px;font-weight:700;line-height:0.9;color:${t.on60};">${esc(scene.date?.md || '')}</p>
        <p style="margin:8px 0 0 0;font-size:12px;letter-spacing:0.12em;color:${t.muted60};">${esc(scene.date?.y || '')} · ${esc(scene.date?.weekday || '')}</p>
      </td>
      <td valign="top" style="padding:2px 0 0 0;">
        <p style="margin:0 0 6px 0;font-size:15px;font-weight:600;line-height:1.5;color:${t.on60};">${esc(scene.date?.time || '')}</p>
        <p style="margin:0;font-size:14px;line-height:1.6;color:${t.muted60};">${esc(scene.place || '')}</p>
      </td>
    </tr>
  </table>
</section>`;
        break;
      }
      case 'metrics': {
        const items = (b.items || []).slice(0, 3);
        const w = Math.floor(100 / Math.max(1, items.length));
        inner = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:8px 0 32px 0;border-top:1.5px solid ${t.deep};border-bottom:1px solid ${t.rulePaper};"><tr>${items.map((it, i) => `<td width="${w}%" valign="top" style="width:${w}%;padding:16px ${i < items.length - 1 ? 10 : 0}px 16px ${i ? 10 : 0}px;${i ? `border-left:1px solid ${t.rulePaper};` : ''}">
  <p style="margin:0;font-family:${NUM};font-size:34px;font-weight:700;line-height:1;color:${t.deep};">${esc(it.v)}</p>
  <p style="margin:8px 0 0 0;font-size:12px;line-height:1.5;color:${t.bodyMuted};">${esc(it.l)}</p>
</td>`).join('')}</tr></table>`;
        break;
      }
      case 'callout':
        inner = `<section style="margin:26px 0 28px 0;padding:16px 18px;border-left:3px solid ${t.deep};background-color:${t.tintPaper};">
  ${b.title ? `<p style="margin:0 0 6px 0;font-size:12.5px;font-weight:700;letter-spacing:0.08em;color:${t.deep};">${esc(b.title)}</p>` : ''}
  <p style="margin:0;font-size:${size - 1}px;line-height:1.75;color:${t.body};">${inline(b.x)}</p>
</section>`;
        break;
      case 'gallery': {
        const items = (b.items || []).slice(0, 2);
        inner = `<section style="margin:24px 0 30px 0;">
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;"><tr>${items.map((it, i) => `<td width="50%" valign="top" style="width:50%;padding:${i ? '0 0 0 5px' : '0 5px 0 0'};">
    <img src="${esc(trackImg(it.src, it.caption || `双图 ${i + 1}`, 'photo'))}" alt="${esc(it.caption || '')}" style="display:block;width:100%;height:auto;" />
    ${it.caption ? `<p style="margin:6px 0 0 0;font-size:12px;line-height:1.5;color:${t.bodyMuted};">${esc(it.caption)}</p>` : ''}
  </td>`).join('')}</tr></table>
</section>`;
        break;
      }
      case 'image':
        inner = `<section style="margin:24px 0 28px 0;">
  <img src="${esc(trackImg(b.src, b.caption || '正文配图', 'photo'))}" alt="${esc(b.caption || '')}" style="display:block;width:100%;height:auto;" />
  ${b.caption ? `<p style="margin:8px 0 0 0;font-size:12px;line-height:1.55;color:${t.bodyMuted};">${esc(b.caption)}</p>` : ''}
</section>`;
        break;
      case 'table': {
        const headers = b.headers || [];
        const rows = b.rows || [];
        inner = `<table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:18px 0 28px 0;font-size:13.5px;line-height:1.6;">
  ${headers.length ? `<tr>${headers.map((h) => `<th align="left" style="padding:10px 8px;border-bottom:1.5px solid ${t.deep};color:${t.deep};font-weight:700;background-color:${t.tintPaper};">${esc(h)}</th>`).join('')}</tr>` : ''}
  ${rows.map((row) => `<tr>${row.map((cell) => `<td valign="top" style="padding:10px 8px;border-bottom:1px solid ${t.rulePaper};color:${t.body};">${inline(cell)}</td>`).join('')}</tr>`).join('')}
</table>`;
        break;
      }
      case 'code':
        inner = `<section style="margin:20px 0 26px 0;padding:14px 16px;background-color:${t.tintPaper};border-top:1px solid ${t.rulePaper};border-bottom:1px solid ${t.rulePaper};">
  <p style="margin:0;font-family:${MONO};font-size:12.5px;line-height:1.65;color:${t.body};white-space:pre-wrap;word-break:break-word;">${esc(b.x)}</p>
</section>`;
        break;
      case 'people': {
        const ppl = scene.people || [];
        inner = `<section style="margin:40px 0 30px 0;">
  <p style="margin:0 0 6px 0;font-size:12px;letter-spacing:0.16em;color:${t.bodyMuted};">${ppl.length > 1 ? '嘉宾' : '主讲 / 领读'}</p>
  ${ppl.map((x) => `<p style="margin:0;padding:14px 0;border-top:1px solid ${t.rulePaper};font-size:17px;font-weight:700;color:${t.body};line-height:1.5;">${esc(x.name)}<span style="font-size:13px;font-weight:400;color:${t.bodyMuted};margin-left:10px;">${esc(x.role)}</span></p>`).join('')}
</section>`;
        break;
      }
      case 'cta':
        inner = `<section style="margin:44px -${pad}px 0 -${pad}px;padding:30px ${pad}px 30px ${pad}px;background-color:${t.c30};">
  <table width="100%" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;">
    <tr>
      <td valign="middle" style="padding:0 16px 0 0;">
        <p style="margin:0 0 12px 0;"><span style="display:inline-block;padding:3px 8px;background-color:${t.c10};color:${t.on10};font-size:12px;font-weight:700;letter-spacing:0.08em;">报名</span></p>
        <p style="margin:0 0 8px 0;font-size:19px;font-weight:700;line-height:1.45;color:${t.on30};">${esc(scene.cta)}</p>
        <p style="margin:0;font-size:13px;line-height:1.6;color:${t.muted30};">${esc(scene.date?.md || '')} ${esc(scene.date?.weekday || '')} · ${esc(scene.place || '')}</p>
      </td>
      ${scene.qr ? `<td width="104" valign="middle" style="width:104px;"><img src="${esc(trackImg(scene.qr, '报名二维码', 'qr'))}" alt="二维码" style="display:block;width:92px;height:92px;padding:6px;background-color:#FFFFFF;" /></td>` : ''}
    </tr>
  </table>
</section>`;
        break;
      default:
        return '';
    }
    return wrap(idx, b.t, inner);
  });

  const footnoteSection = footnotes.length
    ? `<section style="margin:28px 0 0 0;padding:18px 0 0 0;border-top:1px solid ${t.rulePaper};">
  <p style="margin:0 0 8px 0;font-size:11.5px;letter-spacing:0.14em;color:${t.bodyMuted};">参考链接</p>
  ${footnotes.map((fn) => `<p style="margin:0 0 6px 0;font-size:12px;line-height:1.6;color:${t.bodyMuted};word-break:break-all;">[${fn.idx}] ${esc(fn.label)}：${esc(fn.url)}</p>`).join('')}
</section>`
    : '';

  const html = `<section style="margin:0;padding:0;background-color:${t.paper};font-family:${SANS};">
${opening}
<section style="padding:10px ${pad}px 0 ${pad}px;">
${blocks.join('\n')}
${footnoteSection}
</section>
<section style="padding:22px ${pad}px 28px ${pad}px;">
  <p style="margin:0;font-size:12px;line-height:1.7;color:${t.bodyMuted};">出品 · ${esc(scene.org)}</p>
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
      return '';
    }),
    scene.cta,
  ].filter(Boolean).join('\n\n');

  const checks = [
    ['样式全内联（无独立样式表）', !/<style/i.test(html)],
    ['无动态变量泄露', !/var\(--/.test(html)],
    ['微信安全表格流排版', !/display:\s*grid/i.test(html) && !/position:\s*absolute/i.test(html)],
    ['字体声明零引号冲突', !/style="[^"]*"[^"]*font-family:[^"]*""/i.test(html) && !html.includes('"PingFang SC"')],
  ];
  if (forExport) {
    checks.push(['母题条与 Logo 已转 PNG 位图', !/data:image\/svg\+xml/i.test(html)]);
  }

  return { html, stripSvg, images, checks, h2, footnotes, plainText };
}
