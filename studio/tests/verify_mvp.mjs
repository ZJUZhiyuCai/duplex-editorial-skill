#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { createProjectSync } from '../public/src/ui/projects.js';
import { resolve, patch } from '../public/src/system/kit.js';
import { loadBrief } from '../../scripts/brief_parser.mjs';
import { createStudioServer } from '../server/server.mjs';
import { DuplexStore } from '../../mcp-app/src/store.mjs';
import { parseRawEventNotes, generateTitleCandidates, generateBlockRefinements, splitParagraph } from '../public/src/system/intake.js';
import { briefToMarkdown, parseBriefText } from '../public/src/system/brief.js';
import { inlinePosterFonts } from '../public/src/system/offline.js';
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
    const repeat = motif({ grammar: g.id, w: 600, h: 800, c30: '#0B2A5B', c10: '#FF7489', anchor, seed: 13 });
    assert.deepEqual(m, repeat, 'Seeded geometry changed between runs');
    assert.doesNotMatch(JSON.stringify(m), /NaN|undefined|Infinity/);
    assert.ok(m.svg.includes('#0B2A5B') && m.svg.includes('#FF7489'));
    assert.notEqual(m.mask10, m.mask30);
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
assert.deepEqual(Object.keys(VOICES), ['swiss', 'night', 'pop', 'serif', 'kai', 'mono']);
for (const voice of Object.keys(VOICES)) {
  const scene = SCENES[0];
  const kit = { ...scene.kit, voice };
  const html = buildPosterExportHtml('banner', 2, scene, tokens(kit), kit, null);
  const offline = inlinePosterFonts(html, voice, font => 'data:font/woff2;base64,' +
    fs.readFileSync(new URL('../public' + font.url, import.meta.url)).toString('base64'));
  assert.ok(!offline.includes('/brand/'), voice);
  assert.equal((offline.match(/@font-face/g) || []).length, VOICES[voice].fontId ? 5 : 4);
  assert.ok(offline.includes(VOICES[voice].display));
}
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

// 6. Deterministic group announcement parsing, editorial actions and import/export.
const raw = [
  '📣 【公开课】从模型到应用',
  '📅 时间：2028年2月29日（周六） 9:05 — 11:30',
  '地点：理科楼 301 室', '嘉宾：林雪（工程师）、陈冬 | 导师',
  '我们将在现场拆解两个应用。', '活动议程：工具选型；部署演示；现场提问',
  '数据：3场演示，40人上限', '> 方法来自实践。', '提示：自带电脑。', '报名：扫码报名',
].join('\n');
const parsedNotes = parseRawEventNotes(raw);
assert.deepEqual(parsedNotes, parseRawEventNotes(raw));
assert.equal(parsedNotes.title, '从模型到应用');
assert.equal(parsedNotes.headline.split('\n').length, 2);
assert.ok(parsedNotes.keyword.length >= 2 && parsedNotes.keyword.length <= 4);
assert.deepEqual(parsedNotes.date, { y: '2028', md: '02.29', weekday: '周二', time: '09:05 - 11:30' });
assert.equal(parsedNotes.place, '理科楼 301 室');
assert.deepEqual(parsedNotes.people, [{ name: '林雪', role: '工程师' }, { name: '陈冬', role: '导师' }]);
const blockTypes = parsedNotes.article.map(b => b.t);
assert.deepEqual(blockTypes, ['p', 'h2', 'list', 'metrics', 'quote', 'callout', 'facts', 'people', 'cta']);
assert.equal(new Set(parsedNotes.article.map(b => b.id)).size, blockTypes.length);
for (const date of ['2027-03-05', '2027年3月5日', '3月5日', '03.05']) {
  const result = parseRawEventNotes(`标题：开放日\n时间：${date} 19:30\n腾讯会议号：123 456\n分享人：杨帆 博士`, 2027);
  assert.deepEqual(result.date, { y: '2027', md: '03.05', weekday: '周五', time: '19:30' });
  assert.deepEqual(result.people, [{ name: '杨帆', role: '博士' }]);
  assert.match(result.place, /腾讯会议号/);
}
assert.equal(parseRawEventNotes('未定时间\n2027年2月29日').date.weekday, '');
const candidates = generateTitleCandidates(parsedNotes);
assert.equal(new Set(candidates.map(x => x.title)).size, 3);
assert.deepEqual(candidates.map(x => x.type), ['信息直给型', '悬念钩子型', '收获利益点型']);
assert.ok(candidates.every(x => x.title.includes('模型')));
assert.ok(candidates[2].title.includes('工具选型'));
const long = { t: 'p', id: 'keep', x: '这是第一句测试。'.repeat(15) + '这是第二句测试！'.repeat(15) };
const suggestions = generateBlockRefinements(long);
assert.equal(suggestions[0].blocks.length, 2);
assert.equal(suggestions[0].blocks[0].id, 'keep');
assert.equal(suggestions[0].blocks.map(b => b.x).join(''), long.x);
assert.equal(suggestions[0].beforeCount, Array.from(long.x).length);
assert.equal(suggestions[0].afterCount, Array.from(suggestions[0].after).length);
assert.ok(splitParagraph(long)[0].x.endsWith('。'));
assert.ok(generateBlockRefinements({ t: 'p', x: '分组讨论，现场复盘；自由交流' }).some(x => x.blocks[0].t === 'list'));
assert.ok(generateBlockRefinements({ t: 'p', x: '众所周知，本次活动将会提供茶点。' }).some(x => x.afterCount < x.beforeCount));
const imported = parseBriefText(briefToMarkdown({ ...SCENES[0], ...parsedNotes }), '.md');
assert.deepEqual(imported.date, parsedNotes.date);
assert.deepEqual(imported.people, parsedNotes.people);
assert.equal(imported.headline, parsedNotes.headline);
assert.deepEqual(imported.article.map(b => b.t), blockTypes);
const auditScene = { ...SCENES[0], ...parsedNotes, date: { ...parsedNotes.date, weekday: '周一' },
  article: [long, { t: 'image', src: '' }, { t: 'gallery', items: [{ src: '' }] }] };
const audit = compileArticle(auditScene, tokens(auditScene.kit), auditScene.kit);
assert.deepEqual(audit.publishAudit.warnings.filter(w => w.fix).map(w => w.fix), ['split', 'image', 'image', 'weekday']);
const svgScene = { ...auditScene, article: [{ t: 'image', src: 'data:image/svg+xml;utf8,test' }] };
const safeExport = compileArticle(svgScene, tokens(svgScene.kit), svgScene.kit, { forExport: true });
assert.doesNotMatch(safeExport.html, /data:image\/svg\+xml|<style|var\(--|display:\s*grid|position:\s*absolute/i);
assert.ok(safeExport.checks.some(([, ok]) => !ok));
console.log('✓ Group notes, dates, title choices, local refinements, audit fixes & Markdown metadata roundtrip passed');

// 7. Drive the actual HTTP request listener without requiring a fixed port or a user data directory.
const tmp = fs.mkdtempSync(fileURLToPath(new URL('../../output-studio-test-', import.meta.url)));
try {
  const server = createStudioServer(tmp);
  const request = (method, url, data, origin) => new Promise((resolve, reject) => {
    const req = Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []);
    Object.assign(req, { method, url, socket: { localPort: 4173 }, headers: { host: '127.0.0.1:4173', origin } });
    const res = {
      setHeader() {},
      writeHead(code, headers) { this.code = code; this.headers = headers; return this; },
      end(body) {
        try {
          const payload = this.headers?.['Content-Type']?.startsWith('application/json') ? JSON.parse(body) : body;
          resolve({ status: this.code, body: payload });
        } catch (err) { reject(err); }
      },
    };
    server.emit('request', req, res);
  });
  const call = async (method, url, data, code = 200) => {
    const response = await request(method, '/api/' + url, data);
    assert.equal(response.status, code, `${method} ${url}: ${response.body?.error || response.status}`);
    return response.body;
  };
  const studioHtml = (await request('GET', '/')).body;
  assert.match(studioHtml, /name="duplex-api"/);
  const studioSources = ['duplex', 'writeRoom', 'pressRoom', 'projects'].map(name =>
    fs.readFileSync(new URL(`../public/src/ui/${name}.js`, import.meta.url), 'utf8')).join('\n');
  for (const [, id] of studioSources.matchAll(/\$\('([\w-]+)'\)/g)) {
    assert.ok((studioHtml + studioSources).includes(`id="${id}"`), 'Missing Studio control: ' + id);
  }
  for (const file of ['custom_event.md', 'fde_open_class.json']) {
    const brief = loadBrief(fileURLToPath(new URL('../../examples/' + file, import.meta.url)));
    assert.ok(brief.title && brief.date.md && brief.people.length && brief.article.length);
  }
  assert.equal((await request('POST', '/api/projects', {}, 'https://other.invalid')).status, 403);
  assert.equal((await call('GET', 'projects')).templates.length, 10);
  assert.deepEqual(await call('POST', 'parse-notes', { rawText: raw }), parsedNotes);
  const blank = await call('POST', 'projects', { label: '空白' }, 201);
  assert.equal(blank.working.qr, '');
  const preset = await call('POST', 'projects', { preset: 'zjuai' }, 201);
  assert.equal(preset.working.qr, '');
  const proj = await call('POST', 'projects', { rawNotes: raw }, 201);
  const target = 'projects/' + proj.projectId;
  assert.equal(proj.working.title, parsedNotes.title);
  assert.equal(proj.working.qr, '');
  const asset = await call('POST', 'assets', { dataUri: dummyPng }, 201);
  assert.deepEqual(await call('GET', asset.url.slice(5)), Buffer.from(dummyPng.split(',')[1], 'base64'));
  await call('GET', 'assets/not-a-file', null, 404);
  await call('POST', 'projects', { overwrite: true, logoPath: 'invalid' }, 400);
  await call('PATCH', target, { patch: { kit: { voice: 'missing' } } }, 400);
  const v1 = { expectedHeadRev: proj.headRev, expectedDraftSeq: proj.draftSeq };
  const save = await call('PATCH', target, { patch: { qr: asset.assetRef, kit: { voice: 'kai' } }, ...v1 });
  assert.ok(save.dirty);
  const shared = new DuplexStore(tmp, fileURLToPath(new URL('../public/brand/', import.meta.url)));
  assert.equal(shared.getProject(proj.projectId).working.qr, asset.assetRef);
  await call('PATCH', target, { patch: { kit: { voice: 'night' } }, ...v1 }, 409);
  await call('PATCH', target, { patch: { place: '新教室' }, ...v1 });
  const commit = await call('POST', target + '/commit', { note: '第一轮编辑' });
  assert.equal(commit.headRev, 2);
  assert.equal(commit.dirty, false);
  const style = await call('POST', target + '/apply-template', { templateId: 'weekly', mode: 'style_only' });
  assert.equal(style.working.title, parsedNotes.title);
  assert.equal(style.working.qr, asset.assetRef);
  assert.equal(shared.getRevisionSnapshot(proj.projectId, 2).entry.snapshot.kit.voice, 'kai');
  const article = await call('POST', target + '/apply-template', { templateId: 'cinema', mode: 'article_style_only' });
  assert.deepEqual(article.working.kit, style.working.kit);
  assert.equal(article.working.articleStyle, 'poster');
  const clone = await call('POST', target + '/apply-template', { templateId: 'zjuai', mode: 'new_project' }, 201);
  assert.equal(clone.working.qr, '');
  const restored = await call('POST', target + '/discard-draft', {});
  assert.deepEqual(restored.working, commit.working);
  // Run the browser save queue against the same in-process handler, including an edit
  // arriving between PATCH dispatch and receipt of its response.
  const previousFetch = globalThis.fetch;
  const controls = Object.fromEntries([...studioHtml.matchAll(/ id="([\w-]+)"/g)].map(([, id]) => [id, {}]));
  globalThis.document = { getElementById: id => controls[id], addEventListener() {} };
  globalThis.window = { addEventListener() {} };
  const state = {};
  let patches = 0;
  globalThis.fetch = async (url, opts) => {
    const result = await request(opts.method, url, opts.body ? JSON.parse(opts.body) : undefined);
    if (opts.method === 'PATCH' && ++patches === 1) patch(state, state.sceneId, 'facts', { series: '第二次输入' });
    if (patches > 10) throw new Error('Runaway Studio saves');
    return Response.json(result.body, { status: result.status });
  };
  try {
    const sync = createProjectSync(state);
    await sync.init('write');
    patch(state, state.sceneId, 'facts', { title: '第一次输入' });
    patch(state, state.sceneId, 'qr', asset.url);
    await sync.change('commit');
    assert.equal(resolve(state).scene.title, '第一次输入');
    assert.equal(resolve(state).scene.series, '第二次输入');
    assert.equal(shared.getProject(state.sceneId).working.qr, asset.assetRef);
    assert.equal(patches, 2);
    await sync.switchTo(proj.projectId);
    assert.equal(resolve(state).scene.title, parsedNotes.title);
    patch(state, state.sceneId, 'kit', { voice: 'mono' });
    shared.saveWorkingDraft(state.sceneId, { kit: { voice: 'night' } });
    await assert.rejects(sync.change('commit'), /其他窗口/);
    assert.equal(resolve(state).kit.voice, 'mono');
    await sync.reload();
    assert.equal(resolve(state).kit.voice, 'night');
  } finally {
    globalThis.fetch = previousFetch;
    delete globalThis.document;
    delete globalThis.window;
  }
  console.log('✓ Studio controls, CLI brief import, serialized save queue, concurrent editing & reload verified');
  await call('DELETE', target);
  await call('GET', target, null, 404);
  for (const item of shared.listProjects()) shared.deleteProject(item.id);
  assert.deepEqual(shared.listProjects().map(p => p.id), ['zjuai']);
  console.log('✓ Studio HTTP routes, disk sharing, assets, conflict checks, template modes, snapshots & last-project reseeding passed');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

// 8. Optional live smoke test. A running renderer returning a broken PNG is a test failure.
const health = await fetch('http://127.0.0.1:4173/api/health').catch(() => null);
if (health?.ok && (await health.json()).chromeReady) {
  const sc = SCENES[0];
  const html = buildPosterExportHtml('banner', 0, sc, tokens(sc.kit), sc.kit, { src: sc.logo });
  const res = await fetch('http://127.0.0.1:4173/api/export-png', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ html, width: 900, fixedHeight: 383, scale: 2 }),
  });
  assert.equal(res.status, 200);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.deepEqual([buf.readUInt32BE(16), buf.readUInt32BE(20)], [1800, 766]);
  console.log('✓ Live /api/export-png verified (1800×766)');
} else console.log('! Optional live /api/export-png check unavailable');
console.log('ALL DUPLEX STUDIO ASSERTIONS PASSED.');
