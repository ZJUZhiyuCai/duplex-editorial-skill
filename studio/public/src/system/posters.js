/**
 * Duplex · Poster engine (Press Room)
 *
 * Every artboard = ground (c60) + motif SVG + three identical typography layers:
 *   base layer  ink on60
 *   30 layer    ink on30, masked to the solid 30 shapes
 *   10 layer    ink on10, masked to the solid 10 shapes
 *
 * Keyword highlighting discipline:
 *   - Pure `c10` display text is used ONLY when `c10` clears >=3:1 on BOTH `c60` and `c30` (zero mid-glyph splits).
 *   - Otherwise (`bar` mode), keyword sits on a balanced solid `c10` block (`on10` ink) across base & 30 layers,
 *     and inverts cleanly to `--bar: on10; --kw: c10` if crossing a 10% motif shape (zero lump merging).
 */

import { motif, svgUrl } from './motif.js';

export const POSTER_FONT_FILES = [
  { id: 'barlow', family: 'Barlow Condensed', weight: '700', url: '/brand/fonts/BarlowCondensed-Bold.woff2', format: 'woff2', inline: true },
  { id: 'syne', family: 'Syne', weight: '800', url: '/brand/fonts/Syne-ExtraBold.woff2', format: 'woff2', inline: true },
  { id: 'jbmono', family: 'JetBrains Mono', weight: '700', url: '/brand/fonts/JetBrainsMono-Bold.woff2', format: 'woff2', inline: true },
  { id: 'playfair', family: 'Playfair Display', weight: '900', url: '/brand/fonts/PlayfairDisplay-Black.woff2', format: 'woff2', inline: true },
  { id: 'smiley', family: 'Smiley Sans', weight: '400', url: '/brand/SmileySans-Oblique.woff2', format: 'woff2', inline: false },
  { id: 'huangyou', family: 'ZCOOL QingKe HuangYou', weight: '400', url: '/brand/fonts/ZCOOLQingKeHuangYou.woff2', format: 'woff2', inline: false },
  { id: 'xiaowei', family: 'ZCOOL XiaoWei', weight: '400', url: '/brand/fonts/ZCOOLXiaoWei.woff2', format: 'woff2', inline: false },
];

export const POSTER_FONT_FACES_CSS = POSTER_FONT_FILES.map(
  (f) => `@font-face{font-family:'${f.family}';src:url('${f.url}') format('${f.format}');font-weight:${f.weight};font-display:swap;}`,
).join('\n');

export const VOICES = {
  swiss: {
    name: '锐黑',
    display: "'Syne','Noto Sans SC','Source Han Sans SC','Lantinghei SC','Hiragino Sans GB','PingFang SC',sans-serif",
    weight: 900,
    numeral: "'Barlow Condensed','DIN Condensed','Helvetica Neue',sans-serif",
    numWeight: 700,
    numScale: 1.0,
    track: '-0.04em',
    lh: 1.06,
    latin: 0.58,
  },
  night: {
    name: '机能',
    display: "'Barlow Condensed','ZCOOL QingKe HuangYou','DIN Condensed','Noto Sans SC',sans-serif",
    weight: 700,
    numeral: "'Barlow Condensed','DIN Condensed',sans-serif",
    numWeight: 700,
    numScale: 1.0,
    track: '-0.015em',
    lh: 1.06,
    latin: 0.44,
    fontId: 'huangyou',
  },
  pop: {
    name: '得意',
    display: "'Smiley Sans','Syne','Futura','PingFang SC',sans-serif",
    weight: 400,
    numeral: "'Smiley Sans','Barlow Condensed','Futura',sans-serif",
    numWeight: 400,
    numScale: 0.88,
    track: '-0.01em',
    lh: 1.11,
    latin: 0.50,
    fontId: 'smiley',
  },
  serif: {
    name: '刊物',
    display: "'Playfair Display','ZCOOL XiaoWei','Source Han Serif SC','Songti SC',serif",
    weight: 700,
    numeral: "'Playfair Display','Bodoni 72','Didot',serif",
    numWeight: 900,
    numScale: 0.74,
    track: '-0.015em',
    lh: 1.14,
    latin: 0.52,
    fontId: 'xiaowei',
  },
  kai: {
    name: '墨韵',
    display: "'Playfair Display','LXGW WenKai','Kaiti SC','STKaitiSC-Bold','ZCOOL XiaoWei',serif",
    weight: 700,
    numeral: "'Playfair Display','Baskerville','Didot',serif",
    numWeight: 900,
    numScale: 0.74,
    track: '0.01em',
    lh: 1.16,
    latin: 0.52,
    fontId: 'xiaowei',
  },
  mono: {
    name: '终端',
    display: "'JetBrains Mono','Source Han Mono SC','Noto Sans SC','SF Mono',monospace",
    weight: 700,
    numeral: "'JetBrains Mono','SF Mono',monospace",
    numWeight: 700,
    numScale: 0.68,
    track: '-0.03em',
    lh: 1.10,
    latin: 0.60,
  },
};

const numSz = (base, v) => Math.round(base * (v.numScale ?? 1));

export const FORMATS = [
  { id: 'story', name: '朋友圈 / 视频号', ratio: '9:16', w: 540, h: 960, scale: 2, out: '1080×1920' },
  { id: 'xhs', name: '小红书', ratio: '3:4', w: 600, h: 800, scale: 2, out: '1200×1600' },
  { id: 'square', name: '社群 / 群公告', ratio: '1:1', w: 600, h: 600, scale: 2, out: '1200×1200' },
  { id: 'banner', name: '公众号头图', ratio: '2.35:1', w: 900, h: 383, scale: 2, out: '1800×766' },
];

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function units(line, latin) {
  let u = 0;
  for (const ch of line) {
    if (/\s/.test(ch)) u += 0.28;
    else if (/[\u2E80-\uFFFF]/.test(ch)) u += 1;
    else u += latin;
  }
  return u;
}

function lineCount(text) {
  return Math.max(1, String(text || '').split('\n').filter(Boolean).length);
}

export function fitHeadline(text, voice, availW, maxFs) {
  const lines = String(text || '').split('\n').filter(Boolean);
  const widest = Math.max(1, ...lines.map((l) => units(l, voice.latin)));
  return Math.max(22, Math.floor(Math.min(maxFs, availW / widest)));
}

function headlineHtml(text, keyword) {
  return String(text || '').split('\n').filter(Boolean).map((line) => {
    let html = esc(line);
    if (keyword && line.includes(keyword)) html = html.replace(esc(keyword), `<b class="kw">${esc(keyword)}</b>`);
    return `<span class="hl-row">${html}</span>`;
  }).join('');
}

function logoHtml(logo, h) {
  if (logo?.maskUrl) {
    const w = Math.min(260, Math.max(20, Math.round(h * (logo.aspect || 3))));
    return `<i class="lg" style="width:${w}px;height:${h}px;-webkit-mask-image:url('${logo.maskUrl}');mask-image:url('${logo.maskUrl}')"></i>`;
  }
  return logo?.src ? `<img class="lg-img" src="${esc(logo.src)}" style="height:${h}px" alt="">` : '';
}

function speakersCompact(people = []) {
  if (!people?.length) return '';
  return people.slice(0, 2).map((p) => `${esc(p.name)} · ${esc(p.role)}`).join('<br>');
}

/* --------------------------- layouts (3 variants per format) --------------------------- */

const LAYOUTS = {
  story: [
    {
      name: '角构 · 经典',
      anchor: 'br',
      qr: true,
      body: (s, v, L) => {
        const fs = fitHeadline(s.headline, v, 444, 110);
        const lc = lineCount(s.headline);
        const deckTop = Math.min(540, Math.round(170 + lc * fs * v.lh + 28));
        return `
      <div class="ab" style="left:40px;top:38px">${L(26)}</div>
      <div class="ab mono mu" style="right:40px;top:44px">${esc(s.series)}</div>
      <div class="ab kick" style="left:40px;top:130px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:38px;top:168px;width:466px;font-size:${fs}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <p class="ab deck" style="left:40px;top:${deckTop}px;width:305px">${esc(s.hook)}</p>
      <div class="ab" style="left:40px;bottom:46px;max-width:320px">
        <div class="num" style="font-size:${numSz(104, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
        <div class="meta mu">${esc(s.place)}</div>
      </div>
      <div class="ab mono mu" style="right:40px;bottom:164px;text-align:right;max-width:168px;line-height:1.45">${esc(s.cta)}</div>`;
      },
    },
    {
      name: '倒置 · 沉底',
      anchor: 'tl',
      qr: true,
      body: (s, v, L) => {
        const fs = fitHeadline(s.headline, v, 444, 106);
        const lc = lineCount(s.headline);
        const kickBottom = Math.round(238 + lc * fs * v.lh + 18);
        return `
      <div class="ab" style="right:40px;top:40px">${L(24)}</div>
      <div class="ab" style="right:40px;top:98px;text-align:right">
        <div class="num" style="font-size:${numSz(88, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
      </div>
      <div class="ab kick" style="left:40px;bottom:${kickBottom}px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:38px;bottom:232px;width:466px;font-size:${fs}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <div class="ab" style="left:40px;bottom:46px;width:310px">
        <div class="meta-strong">${esc(s.place)}</div>
        <div class="meta mu">${esc(s.org)}</div>
      </div>
      <div class="ab mono mu" style="right:40px;bottom:164px;text-align:right;max-width:168px;line-height:1.45">${esc(s.cta)}</div>`;
      },
    },
    {
      name: '跨界 · 强反色',
      anchor: 'center',
      box: { x: 70, y: 196, s: 400 },
      qr: true,
      body: (s, v, L) => {
        const fs = fitHeadline(s.headline, v, 452, 112);
        const lc = lineCount(s.headline);
        const hTop = Math.round(396 - (lc * fs * v.lh) / 2);
        const sp = speakersCompact(s.people);
        return `
      <div class="ab" style="left:40px;top:38px">${L(26)}</div>
      <div class="ab mono mu" style="right:40px;top:44px">${esc(s.series)}</div>
      <div class="ab kick" style="left:40px;top:${Math.max(122, hTop - 42)}px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:38px;top:${hTop}px;width:468px;font-size:${fs}px">${headlineHtml(s.headline, s.keyword)}</h1>
      ${sp ? `<div class="ab meta" style="left:40px;top:636px;width:460px;border-top:1px solid currentColor;padding-top:12px">${sp}</div>` : ''}
      <div class="ab" style="left:40px;bottom:46px;max-width:320px">
        <div class="num" style="font-size:${numSz(88, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
        <div class="meta mu">${esc(s.place)}</div>
      </div>
      <div class="ab mono mu" style="right:40px;bottom:164px;text-align:right;max-width:168px;line-height:1.45">${esc(s.cta)}</div>`;
      },
    },
  ],
  xhs: [
    {
      name: '左涌 · 对角',
      anchor: 'bl',
      body: (s, v, L) => `
      <div class="ab" style="left:44px;top:42px">${L(26)}</div>
      <div class="ab mono mu" style="right:44px;top:48px">${esc(s.series)}</div>
      <div class="ab kick" style="left:44px;top:128px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:42px;top:166px;width:516px;font-size:${fitHeadline(s.headline, v, 498, 120)}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <div class="ab" style="right:44px;bottom:44px;text-align:right;max-width:340px">
        <div class="num" style="font-size:${numSz(92, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
        <div class="meta mu">${esc(s.place)}</div>
      </div>`,
    },
    {
      name: '顶压 · 底栏',
      anchor: 'tr',
      body: (s, v, L) => {
        const fs = fitHeadline(s.headline, v, 498, 116);
        const lc = lineCount(s.headline);
        const kickBottom = Math.round(142 + lc * fs * v.lh + 16);
        return `
      <div class="ab" style="left:44px;top:42px">${L(26)}</div>
      <div class="ab kick" style="left:44px;bottom:${kickBottom}px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:42px;bottom:138px;width:516px;font-size:${fs}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <div class="ab rowline" style="left:44px;right:44px;bottom:44px">
        <span class="num" style="font-size:${numSz(56, v)}px">${esc(s.date.md)}</span>
        <span class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}<br><span class="mu">${esc(s.place)}</span></span>
      </div>`;
      },
    },
    {
      name: '中轴 · 强反色',
      anchor: 'center',
      box: { x: 112, y: 162, s: 376 },
      body: (s, v, L) => {
        const fs = fitHeadline(s.headline, v, 500, 114);
        const lc = lineCount(s.headline);
        const hTop = Math.round(350 - (lc * fs * v.lh) / 2);
        const sp = speakersCompact(s.people);
        return `
      <div class="ab" style="left:44px;top:42px">${L(26)}</div>
      <div class="ab mono mu" style="right:44px;top:48px">${esc(s.series)}</div>
      <div class="ab kick" style="left:44px;top:${Math.max(110, hTop - 40)}px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:42px;top:${hTop}px;width:518px;font-size:${fs}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <div class="ab" style="left:44px;bottom:44px">
        <div class="num" style="font-size:${numSz(66, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
      </div>
      <div class="ab meta" style="right:44px;bottom:44px;max-width:270px;text-align:right;font-size:13px;line-height:1.45">${sp ? `${sp}<br>` : ''}<span class="mu">${esc(s.place)}</span></div>`;
      },
    },
  ],
  square: [
    {
      name: '徽章 · 偏移',
      anchor: 'center',
      box: { x: 244, y: 174, s: 340 },
      qr: true,
      body: (s, v, L) => `
      <div class="ab" style="left:40px;top:38px">${L(24)}</div>
      <div class="ab kick" style="left:40px;top:106px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:38px;top:140px;width:484px;font-size:${fitHeadline(s.headline, v, 444, 84)}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <div class="ab" style="left:40px;bottom:40px;max-width:380px">
        <div class="num" style="font-size:${numSz(72, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
        <div class="meta mu">${esc(s.place)}</div>
      </div>`,
    },
    {
      name: '角构 · 简洁',
      anchor: 'br',
      qr: true,
      body: (s, v, L) => `
      <div class="ab" style="left:40px;top:38px">${L(24)}</div>
      <div class="ab mono mu" style="right:40px;top:44px">${esc(s.series)}</div>
      <h1 class="ab hl" style="left:38px;top:110px;width:512px;font-size:${fitHeadline(s.headline, v, 484, 92)}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <div class="ab" style="left:40px;bottom:40px;max-width:380px">
        <div class="num" style="font-size:${numSz(64, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
      </div>`,
    },
    {
      name: '对角 · 纪年',
      anchor: 'tl',
      qr: true,
      body: (s, v, L) => {
        const fs = fitHeadline(s.headline, v, 388, 84);
        return `
      <div class="ab" style="left:40px;top:38px">${L(24)}</div>
      <div class="ab" style="right:40px;top:34px;text-align:right">
        <div class="num" style="font-size:${numSz(84, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
      </div>
      <div class="ab kick" style="left:40px;bottom:${Math.round(92 + lineCount(s.headline) * fs * v.lh)}px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:38px;bottom:76px;width:410px;font-size:${fs}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <div class="ab meta mu" style="left:40px;bottom:36px;max-width:390px">${esc(s.place)}</div>`;
      },
    },
  ],
  banner: [
    {
      name: '安全区 · 徽章',
      anchor: 'center',
      box: { x: 278.5, y: 20, s: 343 },
      body: (s, v, L, kit) => {
        const kw = s.keyword || s.orgEn;
        // Inscribed safe width/height per emblem geometry so focal word sits cleanly inside its field
        const limits = {
          arc: [188, 88],
          slant: [240, 110],
          bands: [224, 92],
          truchet: [186, 86],
          prism: [168, 80],
          grid: [198, 92],
        };
        const [maxW, maxFs] = limits[kit.grammar] || [200, 92];
        const kfs = fitHeadline(kw, v, maxW, maxFs);
        return `
      <div class="ab" style="left:32px;top:30px">${L(22)}</div>
      <h1 class="ab hl hl-sm" style="left:32px;top:98px;width:214px;font-size:${fitHeadline(s.headline, v, 204, 38)}px">${headlineHtml(s.headline, '')}</h1>
      <div class="ab mono mu" style="left:32px;bottom:30px">${esc(s.kicker)}</div>
      <div class="ab hl center-word" style="left:258.5px;width:383px;top:${Math.round(191.5 - kfs * 0.52)}px;font-size:${kfs}px">${esc(kw)}</div>
      <div class="ab" style="right:32px;top:30px;text-align:right">
        <div class="num" style="font-size:${numSz(78, v)}px">${esc(s.date.md)}</div>
        <div class="meta-strong">${esc(s.date.weekday)}</div>
        <div class="meta mu">${esc(s.date.time)}</div>
      </div>
      <div class="ab meta mu" style="right:32px;bottom:30px;width:210px;text-align:right">${esc(s.place)}</div>`;
      },
    },
    {
      name: '通栏 · 破格',
      anchor: 'br',
      body: (s, v, L) => {
        const single = String(s.headline || '').replace(/\n+/g, ' ');
        return `
      <div class="ab" style="left:36px;top:30px">${L(22)}</div>
      <div class="ab mono mu" style="right:36px;top:34px">${esc(s.date.md)} · ${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
      <h1 class="ab hl" style="left:34px;top:96px;width:790px;font-size:${fitHeadline(single, v, 720, 94)}px">${headlineHtml(single, s.keyword)}</h1>
      <div class="ab meta mu" style="left:36px;bottom:30px;max-width:360px">${esc(s.kicker)} · ${esc(s.place)}</div>`;
      },
    },
    {
      name: '双锚 · 转发聚焦',
      anchor: 'tr',
      body: (s, v, L) => {
        // Strictly inside 1:1 safe zone (x = 258.5..641.5, width = 383px) with 18px inner margin
        const fs = fitHeadline(s.headline, v, 336, 68);
        return `
      <div class="ab" style="left:32px;top:30px">${L(22)}</div>
      <div class="ab kick" style="left:32px;bottom:30px;max-width:210px">${esc(s.kicker)}</div>
      <h1 class="ab hl" style="left:276px;top:${Math.round(191.5 - (lineCount(s.headline) * fs * v.lh) / 2)}px;width:348px;font-size:${fs}px">${headlineHtml(s.headline, s.keyword)}</h1>
      <div class="ab" style="right:32px;bottom:30px;text-align:right">
        <div class="num" style="font-size:${numSz(66, v)}px">${esc(s.date.md)}</div>
        <div class="meta mu">${esc(s.date.weekday)} · ${esc(s.date.time)}</div>
      </div>`;
      },
    },
  ],
};

export const variantCount = (fmt) => LAYOUTS[fmt].length;
export const variantName = (fmt, idx) => LAYOUTS[fmt][idx % LAYOUTS[fmt].length].name;

/**
 * @param fmt     story | xhs | square | banner
 * @param variant layout index
 * @param scene   facts (headline, keyword, date…)
 * @param t       colour tokens from color.tokens()
 * @param kit     { grammar, voice, seed }
 * @param logo    { maskUrl, aspect, src }
 * @param opts    { guide: bool }
 */
export function renderPoster(fmt, variant, scene, t, kit, logo, opts = {}) {
  const F = FORMATS.find((x) => x.id === fmt);
  const lay = LAYOUTS[fmt][variant % LAYOUTS[fmt].length];
  const voice = VOICES[kit.voice] || VOICES.swiss;
  const m = motif({ grammar: kit.grammar, w: F.w, h: F.h, c30: t.c30, c10: t.c10, anchor: lay.anchor, box: lay.box, seed: kit.seed });
  const L = (h) => logoHtml(logo, h);
  const body = lay.body(scene, voice, L, kit);

  // Use pure spark text ONLY when c10 clears >=3:1 on BOTH c60 and c30 (no half-glyph splits).
  // Otherwise use a solid balanced highlight pill that inverts cleanly on layer 10 so it never melts into a 10% shape.
  const bar = !t.sparkAsText || !t.sparkOn30;
  const kwBase = bar ? `--kw:${t.on10};--bar:${t.c10}` : `--kw:${t.c10};--bar:transparent`;
  const kw30 = bar ? kwBase : `--kw:${t.c10};--bar:transparent`;
  const kw10 = bar ? `--kw:${t.c10};--bar:${t.on10}` : `--kw:${t.on10};--bar:transparent`;

  const vars = `--disp:${voice.display};--dw:${voice.weight};--num:${voice.numeral};--nw:${voice.numWeight};--trk:${voice.track};--lh:${voice.lh}`;
  const qr = lay.qr && scene.qr ? `<div class="qr"><img src="${esc(scene.qr)}" alt=""></div>` : '';
  const guide = opts.guide && fmt === 'banner' ? '<div class="guide"><span>1:1 转发安全区</span></div>' : '';
  return `<div class="pz pz-${fmt}${bar ? ' pz-bar' : ''}" style="width:${F.w}px;height:${F.h}px;background:${t.c60};${vars}">
    <div class="ly motif">${m.svg}</div>
    <div class="ly ink" style="color:${t.on60};${kwBase}">${body}</div>
    <div class="ly ink" aria-hidden="true" style="color:${t.on30};${kw30};-webkit-mask-image:${svgUrl(m.mask30)};mask-image:${svgUrl(m.mask30)}">${body}</div>
    <div class="ly ink" aria-hidden="true" style="color:${t.on10};${kw10};-webkit-mask-image:${svgUrl(m.mask10)};mask-image:${svgUrl(m.mask10)}">${body}</div>
    ${qr}${guide}
  </div>`;
}

/** Standalone HTML document ready for isolated local Chrome HD PNG export via /api/export-png. */
export function buildPosterExportHtml(fmt, variant, scene, t, kit, logo) {
  const F = FORMATS.find((x) => x.id === fmt);
  const poster = renderPoster(fmt, variant, scene, t, kit, logo, { guide: false });
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <title>${esc(scene.label || scene.org)} · ${esc(F.name)}</title>
  <style>
    ${POSTER_FONT_FACES_CSS}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: ${F.w}px; height: ${F.h}px; overflow: hidden; background: ${t.c60}; }
    ${POSTER_CSS}
  </style>
</head>
<body>${poster}</body>
</html>`;
}

export const POSTER_CSS = `
.pz{position:relative;overflow:hidden;font-family:'PingFang SC','Hiragino Sans GB',sans-serif;-webkit-font-smoothing:antialiased;flex:none}
.pz .ly{position:absolute;inset:0}
.pz .ly svg{display:block;width:100%;height:100%}
.pz .ink{-webkit-mask-size:100% 100%;mask-size:100% 100%;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat}
.pz .ab{position:absolute;margin:0}
.pz .lg{display:block;background:currentColor;-webkit-mask-size:contain;mask-size:contain;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-position:left center;mask-position:left center}
.pz .ab[style*="right"] .lg{-webkit-mask-position:right center;mask-position:right center}
.pz .lg-img{display:block;width:auto}
.pz .hl{font-family:var(--disp);font-weight:var(--dw);letter-spacing:var(--trk);line-height:var(--lh);margin:0}
.pz .hl-row{display:block;white-space:nowrap}
.pz .hl-sm{letter-spacing:-0.01em;line-height:1.22}
.pz .kw{font-weight:inherit;color:var(--kw)}
.pz-bar .kw{padding:0.01em 0.11em 0.05em;margin:0 0.03em 0 0.07em;-webkit-box-decoration-break:clone;box-decoration-break:clone;background:var(--bar);border-radius:2px}
.pz .center-word{text-align:center;white-space:nowrap;line-height:1}
.pz .kick{font-size:19px;font-weight:600;letter-spacing:0.02em}
.pz .mono{font-family:'JetBrains Mono','SF Mono',Menlo,monospace;font-size:11.5px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase}
.pz .deck{font-size:16px;line-height:1.62;opacity:.84}
.pz .num{font-family:var(--num);font-weight:var(--nw);line-height:.86;letter-spacing:-0.01em;font-variant-numeric:tabular-nums}
.pz .meta-strong{font-size:17px;font-weight:600;margin-top:10px;letter-spacing:.01em}
.pz .meta{font-size:14.5px;margin-top:4px;line-height:1.5}
.pz .mu{opacity:.74}
.pz .rowline{display:flex;align-items:flex-end;gap:18px;border-top:1.5px solid currentColor;padding-top:14px}
.pz .rowline .meta-strong{margin:0;line-height:1.45}
.pz .qr{position:absolute;right:40px;bottom:44px;width:108px;height:108px;padding:8px;background:#fff}
.pz-square .qr{right:40px;bottom:40px;width:96px;height:96px}
.pz .qr img{display:block;width:100%;height:100%}
.pz .guide{position:absolute;top:0;bottom:0;left:258.5px;width:383px;border-left:1px dashed rgba(255,64,96,.9);border-right:1px dashed rgba(255,64,96,.9);pointer-events:none}
.pz .guide span{position:absolute;right:0;top:0;background:rgba(255,64,96,.92);color:#fff;font:600 10px/1 'SF Mono',monospace;padding:4px 6px;letter-spacing:.06em}
`;
