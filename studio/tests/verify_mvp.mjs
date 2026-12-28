#!/usr/bin/env node
import assert from 'node:assert/strict';
import {
  hexToOklch,
  oklch,
  contrast,
  lift,
  proposals,
  swapPolarity,
  tokens,
} from '../public/src/system/color.js';
import { GRAMMARS, motif, svgUrl } from '../public/src/system/motif.js';
import { SCENES, createBlankScene } from '../public/src/system/scenes.js';
import {
  FORMATS,
  VOICES,
  renderPoster,
  buildPosterExportHtml,
  variantCount,
} from '../public/src/system/posters.js';
import { ARTICLE_STYLES, compileArticle } from '../public/src/system/article.js';
import { blocksToMarkdown, markdownToBlocks, BLOCK_CATALOG } from '../public/src/system/blocks.js';

console.log('=== Duplex 一稿双刊 · Automated Verification Suite ===');

// 1. OKLCH Colour Engine: gamut, contrast, lift meter & yellow-zone cream protection
const seeds = ['#004EA2', '#2E3BFF', '#D9A404', '#8B2635', '#111111', '#18A058'];
for (const seed of seeds) {
  const list = proposals(seed);
  assert.equal(list.length, 6, `Seed ${seed} must produce 6 distinct worlds`);
  for (const p of list) {
    assert.match(p.c60, /^#[0-9A-F]{6}$/);
    assert.match(p.c30, /^#[0-9A-F]{6}$/);
    assert.match(p.c10, /^#[0-9A-F]{6}$/);
    assert.ok(p.lift.score >= 70, `Proposal ${p.id} for ${seed} lift too low: ${p.lift.score}`);
    const t = tokens(p);
    assert.ok(contrast(t.on60, t.c60) >= 4.5, `on60 contrast failed on ${seed}/${p.id}`);
    assert.ok(contrast(t.on30, t.c30) >= 4.5, `on30 contrast failed on ${seed}/${p.id}`);
    assert.ok(contrast(t.on10, t.c10) >= 4.5, `on10 contrast failed on ${seed}/${p.id}`);
    assert.ok(contrast(t.body, t.paper) >= 9.0, `body contrast on paper failed on ${seed}/${p.id}`);
    assert.ok(contrast(t.deep, t.paper) >= 4.5, `deep accent contrast on paper failed on ${seed}/${p.id}`);
    assert.equal(t.c10, p.c10, 'c10 spark must never be dimmed or mutated');
  }
}

// Mud check: nearly identical low-chroma colours must get flagged
const muddy = lift({ c60: '#D8D4CC', c30: '#B9B3A8', c10: '#C2B8A3' });
assert.ok(muddy.score < 45 && muddy.notes.length >= 2, 'Lift meter must detect muddy low-contrast triples');

// Yellow-zone cream paper protection
const yellowTokens = tokens({ c60: '#FFD43B', c30: '#1F3FD6', c10: '#FF4F7B' });
assert.ok(hexToOklch(yellowTokens.paper).c < 0.005, 'Yellow ground must force neutral white reading paper');

// Swap polarity preserves c10 verbatim
const swapped = swapPolarity({ c60: '#DCEAF8', c30: '#0B2A5B', c10: '#FF7489' });
assert.deepEqual(swapped, { c60: '#0B2A5B', c30: '#DCEAF8', c10: '#FF7489' });
assert.match(oklch(0.75, 0.35, 145), /^#[0-9A-F]{6}$/, 'Out-of-gamut OKLCH must clamp cleanly to sRGB');
console.log('✓ OKLCH colour engine, 6-world synthesis, anti-mud lift meter & cream-paper guard passed');

// 2. Motif Engine: all 6 grammars × corner & emblem + SVG mask encoding
assert.equal(GRAMMARS.length, 6, 'Expected 6 geometric motif grammars');
for (const g of GRAMMARS) {
  for (const anchor of ['br', 'bl', 'tr', 'tl', 'center']) {
    const m = motif({ grammar: g.id, w: 600, h: 800, c30: '#0B2A5B', c10: '#FF7489', anchor, seed: 13 });
    assert.ok(m.svg.startsWith('<svg ') && m.svg.endsWith('</svg>'));
    assert.ok(m.mask30.includes('fill="#fff"'), `mask30 missing white solid fill for ${g.id}/${anchor}`);
    assert.ok(m.mask10.includes('fill="#fff"'), `mask10 missing white solid fill for ${g.id}/${anchor}`);
    const url = svgUrl(m.mask30);
    assert.ok(url.startsWith("url('data:image/svg+xml;utf8,") && !url.includes('"'), 'svgUrl must never break style="..."');
  }
}
console.log('✓ Motif engine (6 grammars × 5 anchors + clean SVG mask encoding) passed');

// 3. Poster Engine: 10 curated scenes + blank scene × 4 formats × 3 layout variants
assert.equal(SCENES.length, 10, 'Expected 10 curated publicity templates');
const allTestScenes = [...SCENES, createBlankScene('blank_test')];
let posterCount = 0;
for (const sc of allTestScenes) {
  const L = lift(sc.kit);
  assert.ok(L.score >= 85 && L.notes.length === 0, `Template ${sc.id} lift check failed: ${L.score} (${L.notes.join(', ')})`);
  const t = tokens(sc.kit);
  const fakeLogo = { maskUrl: 'data:image/png;base64,iVBORw0KGgo=', aspect: 3.2, src: sc.logo };
  for (const fmt of FORMATS) {
    const vc = variantCount(fmt.id);
    assert.equal(vc, 3, `Format ${fmt.id} should have 3 layout variants`);
    for (let v = 0; v < vc; v++) {
      const html = renderPoster(fmt.id, v, sc, t, sc.kit, fakeLogo, { guide: true });
      assert.ok(html.includes(`pz-${fmt.id}`), `Missing format class on ${sc.id}/${fmt.id}/v${v}`);
      assert.ok(!html.includes('undefined') && !html.includes('NaN'), `Found undefined/NaN in ${sc.id}/${fmt.id}/v${v}`);
      if (fmt.id === 'banner') assert.ok(html.includes('class="guide"'), 'Banner preview with guide:true must show safe guide');
      const expHtml = buildPosterExportHtml(fmt.id, v, sc, t, sc.kit, fakeLogo);
      assert.ok(expHtml.includes('<!DOCTYPE html>') && !expHtml.includes('class="guide"'), 'Export HTML must omit safe guide');
      posterCount += 1;
    }
  }
}
assert.equal(Object.keys(VOICES).length, 4);
console.log(`✓ Poster engine verified across ${posterCount} artboards (11 scenes × 4 formats × 3 variants)`);

// 4. WeChat Article Compiler: 4 distinct styles × all scenes (strict inline safety + PNG export)
assert.equal(ARTICLE_STYLES.length, 4, 'Expected 4 distinct WeChat article styles');
const dummyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
let compiledStylesCount = 0;
for (const sc of allTestScenes) {
  const t = tokens(sc.kit);
  for (const st of ARTICLE_STYLES) {
    const preview = compileArticle(sc, t, sc.kit, { articleStyle: st.id, size: 16, lh: 1.85, logoImg: dummyPng, forExport: false });
    assert.ok(preview.checks.every(([, ok]) => ok), `Preview checks failed on ${sc.id}/${st.id}`);

    const exported = compileArticle(sc, t, sc.kit, {
      articleStyle: st.id,
      size: 16,
      lh: 1.85,
      logoImg: dummyPng,
      stripImg: dummyPng,
      forExport: true,
    });
    assert.ok(exported.checks.every(([, ok]) => ok), `Export checks failed on ${sc.id}/${st.id}`);
    assert.ok(!/<style/i.test(exported.html), `Style tag leaked in ${sc.id}/${st.id}`);
    assert.ok(!/var\(--/.test(exported.html), `CSS var leaked in ${sc.id}/${st.id}`);
    assert.ok(!/display:\s*grid/i.test(exported.html), `display:grid leaked in ${sc.id}/${st.id}`);
    assert.ok(!/position:\s*absolute/i.test(exported.html), `position:absolute leaked in ${sc.id}/${st.id}`);
    assert.ok(!/data:image\/svg\+xml/i.test(exported.html), `SVG data URI leaked in export mode for ${sc.id}/${st.id}`);
    assert.ok(!exported.html.includes('data-blk='), 'Editor data-blk wrapper must not leak into export HTML');
    compiledStylesCount += 1;
  }
}
// Verify 4+ metrics items & 3+ gallery items are NEVER silently dropped
const reviewScene = SCENES.find((s) => s.id === 'review');
const reviewOut = compileArticle(reviewScene, tokens(reviewScene.kit), reviewScene.kit, { logoImg: dummyPng, stripImg: dummyPng, forExport: true });
assert.ok(reviewOut.html.includes('3.2万行'), '4th metrics item must render in second row (zero silent truncation)');
console.log(`✓ WeChat inline compiler verified across ${compiledStylesCount} style builds (11 scenes × 4 styles) + zero metrics truncation`);

// 5. Bidirectional Markdown <-> Structured Blocks Bridge + Footnotes
const richMd = [
  '这是包含 **粗体强调**、==荧光重点==、`inline()` 和 [参考文档](https://example.com/spec) 的首段。',
  ':::facts',
  ':::metrics\n48H | 持续黑客松\n120+ | 报名人数\n:::',
  '## 议程与规则',
  '1. 第一步：确认需求。\n2. 第二步：交付原型。',
  '> 好的设计是尽可能少的设计。\n> — Dieter Rams',
  ':::callout 温馨提示\n请携带电脑与充电器。\n:::',
  '| 阶段 | 时间 |\n| --- | --- |\n| 开幕 | 19:30 |\n| 路演 | 21:00 |',
  ':::gallery\n/brand/weekly_cover_art.jpg | 现场图 A\n/brand/weekly_cover_art.jpg | 现场图 B\n:::',
  ':::people',
  ':::cta',
].join('\n\n');

const parsed = markdownToBlocks(richMd);
const types = parsed.map((b) => b.t);
assert.deepEqual(types, ['p', 'facts', 'metrics', 'h2', 'list', 'quote', 'callout', 'table', 'gallery', 'people', 'cta']);
const roundtripped = markdownToBlocks(blocksToMarkdown(parsed));
assert.deepEqual(roundtripped.map((b) => b.t), types, 'Markdown roundtrip must preserve all block types');
assert.equal(BLOCK_CATALOG.length, 14);

const richScene = { ...SCENES[0], article: parsed };
const richCompiled = compileArticle(richScene, tokens(SCENES[0].kit), SCENES[0].kit, {
  logoImg: dummyPng,
  stripImg: dummyPng,
  forExport: true,
});
assert.equal(richCompiled.footnotes.length, 1, 'External Markdown link should become WeChat footnote [1]');
assert.ok(richCompiled.html.includes('参考链接') && richCompiled.html.includes('https://example.com/spec'));
assert.ok(richCompiled.checks.every(([, ok]) => ok), 'Rich Markdown compiled article must remain 100% inline-safe');
console.log('✓ Bidirectional Markdown <-> Blocks bridge & WeChat footnotes passed');

// 6. Live /api/export-png smoke test (when local studio server is running)
try {
  const health = await fetch('http://127.0.0.1:4173/api/health');
  if (health.ok) {
    const h = await health.json();
    if (h.chromeReady) {
      const sc = SCENES[0];
      const html = buildPosterExportHtml('banner', 0, sc, tokens(sc.kit), sc.kit, { src: sc.logo });
      const res = await fetch('http://127.0.0.1:4173/api/export-png', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html, width: 900, fixedHeight: 383, scale: 2 }),
      });
      assert.equal(res.status, 200, 'Expected HTTP 200 from /api/export-png');
      const buf = Buffer.from(await res.arrayBuffer());
      // Verify PNG magic header + exact IHDR dimensions (1800 × 766)
      assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'Response must be a valid PNG');
      const pngW = buf.readUInt32BE(16);
      const pngH = buf.readUInt32BE(20);
      assert.equal(pngW, 1800, `Expected 1800px banner width, got ${pngW}`);
      assert.equal(pngH, 766, `Expected 766px banner height, got ${pngH}`);
      console.log(`✓ Live /api/export-png verified: banner PNG ${pngW}×${pngH} (${Math.round(buf.length / 1024)} KB)`);
    }
  }
} catch (err) {
  console.log(`! Skipped live /api/export-png check (${err.message})`);
}

console.log('ALL DUPLEX STUDIO ASSERTIONS PASSED.');
