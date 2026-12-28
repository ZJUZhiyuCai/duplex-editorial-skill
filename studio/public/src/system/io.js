/**
 * Duplex · Real Export & Clipboard Pipeline
 *
 * - WeChat Rich Copy: rasterises tinted logo + opening motif strip (on opaque c30 ground) to 2× PNGs,
 *   compiles strictly inline-only HTML (zero <style>, var(--), grid, absolute, or SVG data URIs),
 *   and writes both text/html and text/plain to the system clipboard.
 * - Poster HD PNG Export: posts standalone poster HTML (without guide lines) to local Chrome `/api/export-png`.
 * - Offline HTML Export: embeds referenced /brand/* assets & fonts as base64 data URIs.
 * - Ordered Article Image Pack: downloads rasterised PNGs in reading order for WeChat backend upload.
 */

import { tintLogo, rasterizeSvgToPng } from './motif.js';
import { FORMATS, buildPosterExportHtml } from './posters.js';
import { compileArticle, buildOpeningStripSvg, getOpeningLogoColor, getOpeningStripSpec, normalizeArticleStyle } from './article.js';

const assetCache = new Map();

export async function urlToDataUri(url) {
  if (!url || /^data:/i.test(url)) return url;
  if (assetCache.has(url)) return assetCache.get(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`素材加载失败：${url}`);
  const blob = await res.blob();
  const dataUri = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onloadend = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
  assetCache.set(url, dataUri);
  return dataUri;
}

async function inlineLocalAssets(html) {
  const urls = new Set();
  const re = /(?:src=|url\()["']?(\/(?:brand|api\/assets)\/[^"')]+)["']?\)?/g;
  let m;
  while ((m = re.exec(html)) !== null) urls.add(m[1]);
  let out = html;
  for (const u of urls) {
    const uri = await urlToDataUri(u);
    out = out.split(u).join(uri);
  }
  return out;
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function rasterizeArticleImages(scene) {
  async function bitmap(src) {
    if (!src) return '';
    const uri = await urlToDataUri(src);
    if (!/^data:image\/svg\+xml/i.test(uri)) return uri;
    const image = new Image();
    image.src = uri;
    await image.decode();
    const canvas = document.createElement('canvas');
    const scale = Math.min(1600 / Math.max(image.naturalWidth, image.naturalHeight), 4);
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }
  scene.qr = await bitmap(scene.qr);
  for (const block of scene.article || []) {
    if (block.t === 'image') block.src = await bitmap(block.src);
    if (block.t === 'gallery') for (const item of block.items) item.src = await bitmap(item.src);
  }
}

/** Prepares export-safe rasterised PNG assets + compiles pure inline WeChat HTML. */
export async function prepareWeChatExport(scene, t, kit, logo, opts = {}) {
  const styleId = normalizeArticleStyle(opts.articleStyle || scene.articleStyle || 'feature');
  const logoColor = getOpeningLogoColor(styleId, t);
  const logoImg = logo?.maskUrl ? await tintLogo(logo.maskUrl, logoColor, 44) : null;
  const stripSpec = getOpeningStripSpec(styleId, t);
  const stripSvg = buildOpeningStripSvg(t, kit, styleId);
  // Render motif strip onto exact opaque background so WeChat JPEG re-compression never exposes seams
  const stripImg = await rasterizeSvgToPng(stripSvg, stripSpec.pxW, stripSpec.pxH, stripSpec.bg);
  const exportScene = structuredClone(scene);
  await rasterizeArticleImages(exportScene);
  return compileArticle(exportScene, t, kit, {
    articleStyle: styleId,
    size: opts.size || 16,
    lh: opts.lh || 1.85,
    logoImg,
    stripImg,
    forExport: true,
  });
}

export async function copyRichHtml(html, plainText) {
  if (navigator.clipboard && window.ClipboardItem) {
    try {
      const item = new ClipboardItem({
        'text/html': new Blob([html], { type: 'text/html' }),
        'text/plain': new Blob([plainText], { type: 'text/plain' }),
      });
      await navigator.clipboard.write([item]);
      return { method: 'clipboard-item' };
    } catch { /* fall through */ }
  }
  const box = document.createElement('div');
  box.contentEditable = 'true';
  box.style.cssText = 'position:fixed;left:-99999px;top:0;opacity:0;';
  box.innerHTML = html;
  document.body.appendChild(box);
  const range = document.createRange();
  range.selectNodeContents(box);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  const ok = document.execCommand('copy');
  sel.removeAllRanges();
  box.remove();
  if (!ok) throw new Error('浏览器剪贴板写入被拒绝');
  return { method: 'selection-fallback' };
}

export async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return; } catch { /* fallback */ }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;';
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error('浏览器剪贴板写入被拒绝');
}

export async function copyWeChatArticle(scene, t, kit, logo, opts = {}) {
  const compiled = await prepareWeChatExport(scene, t, kit, logo, opts);
  const failed = compiled.checks.filter(([, ok]) => !ok);
  if (failed.length) {
    throw new Error(`粘贴体检未通过：${failed.map(([n]) => n).join('、')}`);
  }
  const res = await copyRichHtml(compiled.html, compiled.plainText);
  return { ...res, compiled };
}

export async function downloadArticleImages(scene, t, kit, logo, opts = {}) {
  const compiled = await prepareWeChatExport(scene, t, kit, logo, opts);
  const imgs = compiled.images || [];
  let count = 0;
  for (let i = 0; i < imgs.length; i++) {
    const im = imgs[i];
    try {
      const res = await fetch(im.src);
      const blob = await res.blob();
      const ext = blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : 'png';
      const safe = String(im.label || 'img').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 18) || 'img';
      triggerDownload(blob, `${String(i + 1).padStart(2, '0')}-${scene.id}-${safe}.${ext}`);
      count += 1;
      await new Promise((r) => setTimeout(r, 160));
    } catch { /* skip unreadable */ }
  }
  return count;
}

export async function exportPosterPng(fmt, variant, scene, t, kit, logo) {
  const F = FORMATS.find((x) => x.id === fmt);
  const html = buildPosterExportHtml(fmt, variant, scene, t, kit, logo);
  const res = await fetch('/api/export-png', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ html, width: F.w, fixedHeight: F.h, scale: F.scale }),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => '');
    throw new Error(msg || `导出失败 (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const fname = `duplex-${scene.id}-${fmt}-v${variant + 1}-${F.out}.png`;
  triggerDownload(blob, fname);
  return { filename: fname, bytes: blob.size };
}

export async function exportPosterHtml(fmt, variant, scene, t, kit, logo) {
  const F = FORMATS.find((x) => x.id === fmt);
  const html = await inlineLocalAssets(buildPosterExportHtml(fmt, variant, scene, t, kit, logo));
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const fname = `duplex-${scene.id}-${fmt}-v${variant + 1}-${F.out}.html`;
  triggerDownload(blob, fname);
  return { filename: fname, bytes: blob.size };
}

/** Resize an uploaded photo cleanly so localStorage stays nimble while images stay crisp on 2× screens. */
export function readUploadedImage(file, maxDim = 1200) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('文件读取失败'));
    fr.onload = () => {
      if (file.type === 'image/svg+xml') { resolve(String(fr.result)); return; }
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        if (k >= 0.99 && file.size < 350 * 1024) { resolve(String(fr.result)); return; }
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.naturalWidth * k));
        cv.height = Math.max(1, Math.round(img.naturalHeight * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        const keepAlpha = file.type === 'image/png' || file.type === 'image/webp';
        resolve(cv.toDataURL(keepAlpha ? 'image/png' : 'image/jpeg', 0.88));
      };
      img.onerror = () => reject(new Error('无法解码图片'));
      img.src = String(fr.result);
    };
    fr.readAsDataURL(file);
  });
}
