#!/usr/bin/env node
/**
 * End-to-End MCP App Protocol, Concurrency, Atomicity & Revision Lifecycle Verification (v2)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { POSTER_FONT_FILES, FORMATS } from '../../studio/public/src/system/posters.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { markdownToBlocks } from '../../studio/public/src/system/blocks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_BUNDLE = path.resolve(__dirname, '../dist/mcp_server.mjs');
const TMP_DATA = fs.mkdtempSync(path.resolve(__dirname, '../../output-mcp-test-'));

console.log('=== Duplex MCP App v2 · Protocol, Atomicity & Concurrency Verification ===');

// 0. Regression test: incomplete Markdown syntax must NEVER infinite-loop
for (const tricky of [':::', ':::gall', '![活动照片未闭合', ':::metrics\n48H | 开放', '## 标题\n\n:::']) {
  const blocks = markdownToBlocks(tricky);
  assert.ok(Array.isArray(blocks) && blocks.length >= 1, `Incomplete Markdown must parse cleanly: ${tricky}`);
}
console.log('✓ Incomplete Markdown parser zero-hang regression passed');

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [SERVER_BUNDLE, `--data_dir=${TMP_DATA}`],
});

const client = new Client({ name: 'duplex-verifier-v2', version: '2.0.0' });
await client.connect(transport);

try {
  // 1. UI resource MIME, clipboardWrite permission, and lean bundle size (< 520 KB without browser Zod!)
  const { resources } = await client.listResources();
  const uiRes = resources.find((r) => r.uri === 'ui://duplex/workbench.html');
  assert.ok(uiRes, 'UI resource missing');
  assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

  const readRes = await client.readResource({ uri: 'ui://duplex/workbench.html' });
  const item = readRes.contents?.[0];
  const html = item?.text || '';
  assert.ok(html.includes('<!DOCTYPE html>') && html.includes('commitDialog'), 'UI HTML must include in-app commit dialog');
  assert.doesNotMatch(html, /window\.(?:confirm|alert|prompt)\(|ZodObject|__zod|<script[^>]+src=|https?:\/\/(?:cdn|fonts\.)/i);
  const faces = [...html.matchAll(/data:font\/woff2;base64,([A-Za-z0-9+\/=]+)/g)];
  assert.equal(faces.length, 4);
  for (const [idx, font] of POSTER_FONT_FILES.filter(f => f.inline).entries()) {
    const expected = fs.readFileSync(path.join(__dirname, '../../studio/public', font.url));
    assert.deepEqual(Buffer.from(faces[idx][1], 'base64'), expected);
  }
  assert.ok(item._meta?.ui?.permissions?.clipboardWrite, 'Resource must declare clipboardWrite permission');
  const htmlKb = Math.round(Buffer.byteLength(html, 'utf8') / 1024);
  assert.ok(Buffer.byteLength(html) < 520 * 1024, `Trimmed UI HTML should be < 520 KB (got ${htmlKb} KB)`);
  console.log(`✓ UI resource verified: ${htmlKb} KB, clipboardWrite permission declared, zero window.prompt`);

  // 2. Tool metadata: single persistent side-pane entrypoint + tabKey + strict app visibility
  const { tools } = await client.listTools();
  const openTool = tools.find((t) => t.name === 'open_workbench');
  const eps = openTool?._meta?.['com.google.antigravity/ui']?.entrypoints || [];
  assert.ok(eps.some((e) => e.type === 'aux_pane' && e.tabKey === 'resourceUri'), 'aux_pane must set tabKey: resourceUri');
  assert.ok(eps.some((e) => e.type === 'global'), 'global entrypoint missing');

  // Mutation tools should NOT spawn separate inline competing iframes
  for (const name of ['create_project', 'iterate_project', 'restore_revision']) {
    const t = tools.find((x) => x.name === name);
    assert.ok(t, `Missing tool ${name}`);
    assert.equal(t._meta?.ui?.resourceUri, undefined, `${name} should let open_workbench drive the single persistent pane`);
  }

  const appOnly = tools.filter((t) => t.name.startsWith('app_'));
  assert.ok(appOnly.length >= 10, `Expected >=10 app-only tools, got ${appOnly.length}`);
  for (const t of appOnly) assert.deepEqual(t._meta?.ui?.visibility, ['app']);
  console.log(`✓ Tool metadata verified (${tools.length} tools, single persistent tabKey pane, ${appOnly.length} app-only tools)`);

  // 3. Strict lookup error for nonexistent explicit projectId + 48-char ID collision safety
  const missing = await client.callTool({ name: 'get_project_state', arguments: { projectId: 'does-not-exist-xyz' } });
  assert.equal(missing.isError, true, 'Nonexistent explicit projectId must return an error, never fall back');

  const longId = 'a'.repeat(52);
  const pA = await client.callTool({ name: 'create_project', arguments: { id: longId, label: '长编号活动A' } });
  const pB = await client.callTool({ name: 'create_project', arguments: { id: longId, label: '长编号活动B' } });
  assert.notEqual(pA.structuredContent.projectId, pB.structuredContent.projectId, 'Duplicate 48+ char IDs must disambiguate cleanly');

  // Blank custom project must NOT leak sample club QR
  const blankState = await client.callTool({ name: 'get_project_state', arguments: { projectId: pA.structuredContent.projectId } });
  assert.equal(blankState.structuredContent.working.qr, '', 'Custom blank project must start with empty qr (no sample QR leakage)');
  console.log('✓ Strict missing-project errors, 48-char ID collision safety, and zero sample QR leakage passed');

  // 4. Failed iteration atomicity: bad logoPath must NOT advance revisions even when draft is dirty
  const created = await client.callTool({
    name: 'create_project',
    arguments: { id: 'spring-v2', preset: 'zjuai', label: '春季公开课', headline: '从提示词\n到工作台', keyword: '工作台' },
  });
  assert.equal(created.structuredContent.headRev, 1);

  const dirtySave = await client.callTool({
    name: 'app_save_state',
    arguments: {
      projectId: 'spring-v2',
      patch: { place: '玉泉曹光彪西楼 202', typography: { size: 17, lh: 2 } },
      expectedHeadRev: 1,
      expectedDraftSeq: 1,
      mutationId: 'mut-1',
    },
  });
  assert.equal(dirtySave.structuredContent.dirty, true);
  assert.equal(dirtySave.structuredContent.draftSeq, 2);

  // Duplicate mutationId must be idempotent
  const dedupSave = await client.callTool({
    name: 'app_save_state',
    arguments: {
      projectId: 'spring-v2',
      patch: { place: '不应重复写入' },
      mutationId: 'mut-1',
    },
  });
  assert.equal(dedupSave.structuredContent.deduped, true);
  assert.equal(dedupSave.structuredContent.working.place, '玉泉曹光彪西楼 202');

  // Failed iterate_project (nonexistent logoPath) must leave headRev at 1!
  const badIter = await client.callTool({
    name: 'iterate_project',
    arguments: { projectId: 'spring-v2', logoPath: path.join(TMP_DATA, 'missing-logo.png'), note: '应失败' },
  });
  assert.equal(badIter.isError, true);
  const headAfterFail = await client.callTool({ name: 'app_get_project_head', arguments: { projectId: 'spring-v2' } });
  assert.equal(headAfterFail.structuredContent.headRev, 1, 'Failed iteration must not partially advance headRev');

  // Successful iterate_project auto-archives user draft as v2 and commits agent change as v3
  const goodIter = await client.callTool({
    name: 'iterate_project',
    arguments: {
      projectId: 'spring-v2',
      note: '夜场高反差方案',
      kit: { c60: '#111318', c30: '#2E3BFF', c10: '#D9FF3D', grammar: 'prism', voice: 'night', seed: 42 },
      variants: { xhs: 2 },
    },
  });
  assert.equal(goodIter.structuredContent.headRev, 3);
  assert.equal(goodIter.structuredContent.autoSavedUserRev, 2);

  // Optimistic concurrency conflict check: stale save touching overlapping field (`kit`) returns REVISION_CONFLICT
  const conflictRes = await client.callTool({
    name: 'app_save_state',
    arguments: {
      projectId: 'spring-v2',
      patch: { kit: { c10: '#FF4F7B' } },
      expectedHeadRev: 1,
      expectedDraftSeq: 2,
    },
  });
  assert.equal(conflictRes.structuredContent.conflict?.code, 'REVISION_CONFLICT');
  console.log('✓ Single-transaction atomicity, mutationId dedupe, auto-archive & REVISION_CONFLICT verified');

  // 5. Detailed diff + Selective historical field adoption + Non-destructive rollback preserving dirty draft
  const cmp = await client.callTool({ name: 'app_compare_revisions', arguments: { projectId: 'spring-v2', revA: 1, revB: 3 } });
  const keys = cmp.structuredContent.diff.changedKeys;
  assert.ok(keys.includes('kit.colors') && keys.includes('kit.seed') && keys.includes('typography') && keys.includes('place') && keys.includes('variants.xhs'));

  // Selectively adopt v1 colors into current v3 working draft (keeping v3 night/prism/xhs#3!)
  const adopted = await client.callTool({
    name: 'app_apply_revision_fields',
    arguments: { projectId: 'spring-v2', sourceRev: 1, fields: ['colors'] },
  });
  assert.equal(adopted.structuredContent.working.kit.c60, '#DCEAF8');
  assert.equal(adopted.structuredContent.working.kit.grammar, 'prism');
  assert.equal(adopted.structuredContent.dirty, true);

  // User rollback via app_restore_revision MUST auto-preserve dirty draft as v4, then commit rollback as v5 (author: user, restoredFrom: 1)
  const restored = await client.callTool({ name: 'app_restore_revision', arguments: { projectId: 'spring-v2', rev: 1 } });
  assert.equal(restored.structuredContent.autoSavedDraftRev, 4);
  assert.equal(restored.structuredContent.headRev, 5);
  assert.equal(restored.structuredContent.revisions[4].author, 'user');
  assert.equal(restored.structuredContent.revisions[4].restoredFrom, 1);

  // Idempotent pinRevision (calling twice with rev 3 keeps rev 3; null clears)
  const pin1 = await client.callTool({ name: 'app_pin_revision', arguments: { projectId: 'spring-v2', rev: 3 } });
  const pin2 = await client.callTool({ name: 'app_pin_revision', arguments: { projectId: 'spring-v2', rev: 3 } });
  assert.equal(pin1.structuredContent.pinnedRev, 3);
  assert.equal(pin2.structuredContent.pinnedRev, 3, 'Pin must be idempotent, never silently toggle off');

  // Immutable revision resource
  const revRes = await client.readResource({ uri: 'duplex://projects/spring-v2/revisions/3' });
  const revJson = JSON.parse(revRes.contents[0].text);
  assert.equal(revJson.rev, 3);
  assert.equal(revJson.snapshot.kit.grammar, 'prism');
  console.log('✓ Full diff, selective historical adoption, draft-preserving user rollback, idempotent pin & immutable resource passed');

  // 6. Asset SVG sanitization & lean upload response (no 10MB echo)
  const dirtySvg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><circle cx="20" cy="20" r="15" fill="#FF3B1F"/></svg>');
  const up = await client.callTool({ name: 'app_upload_asset', arguments: { dataUri: dirtySvg } });
  assert.equal(up.structuredContent.dataUri, undefined, 'app_upload_asset should only return compact assetRef');
  const got = await client.callTool({ name: 'app_get_assets', arguments: { refs: [up.structuredContent.assetRef] } });
  const decodedSvg = Buffer.from(got.structuredContent.assets[up.structuredContent.assetRef].split(',')[1], 'base64').toString('utf8');
  assert.ok(!decodedSvg.includes('<script') && !decodedSvg.includes('onload='), 'Uploaded SVG must strip script and event handlers');
  console.log('✓ SVG sanitization and lean asset upload verified');

  const call = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, name + ': ' + result.content?.[0]?.text);
    return result.structuredContent;
  };
  const invalid = async (name, args) => {
    const result = await client.callTool({ name, arguments: args });
    assert.equal(result.isError, true, `${name} must reject invalid input`);
  };
  for (const f of POSTER_FONT_FILES.filter(f => !f.inline)) {
    const parts = [];
    let count = 1;
    for (let chunkIndex = 0; chunkIndex < count; chunkIndex++) {
      const part = await call('app_get_font', { fontId: f.id, ...(chunkIndex ? { chunkIndex } : {}) });
      assert.equal(part.chunkIndex, chunkIndex);
      assert.equal(part.family, f.family);
      assert.equal(part.weight, f.weight);
      count = part.totalChunks;
      assert.ok(count > 1);
      assert.ok(Buffer.byteLength(JSON.stringify(part)) < 1024 * 1024);
      const bytes = Buffer.from(part.dataB64, 'base64');
      assert.ok(bytes.length > 0 && bytes.length <= 420 * 1024);
      parts.push(bytes);
    }
    const assembled = Buffer.concat(parts);
    assert.equal(assembled.subarray(0, 4).toString('hex'), '774f4632');
    assert.deepEqual(assembled, fs.readFileSync(path.join(__dirname, '../../studio/public', f.url)));
    await invalid('app_get_font', { fontId: f.id, chunkIndex: count });
  }
  await invalid('app_get_font', { fontId: 'barlow' });
  await invalid('app_get_font', { fontId: 'smiley', chunkIndex: -1 });
  const bodyRef = '/brand/weekly_cover_art.jpg';
  const partA = await call('app_get_assets', { refs: [bodyRef] });
  const partB = await call('app_get_assets', { refs: [bodyRef], chunkIndex: 1 });
  assert.deepEqual(Buffer.from((partA.assets[bodyRef] + partB.assets[bodyRef]).split(',')[1], 'base64'),
    fs.readFileSync(path.join(__dirname, '../../studio/public', bodyRef)));
  console.log('✓ 4 embedded and 3 chunked WOFF2 fonts byte-matched, large image chunks verified');

  const custom = await call('app_create_project', {
    label: '讲座草稿', patch: { title: '测试稿件', logo: up.structuredContent.assetRef, article: [{ t: 'p', x: '开场' }] },
  });
  const projectId = custom.projectId;
  const renamed = await call('app_rename_project', { projectId, newLabel: '我的讲座' });
  assert.equal(renamed.working.label, '我的讲座');
  assert.equal(renamed.draftSeq, 2);
  assert.ok(renamed.dirty);
  await invalid('app_rename_project', { projectId, newLabel: '  ' });
  await invalid('app_delete_project', { projectId: '../' + projectId });
  await invalid('app_delete_project', { projectId, expectedDraftSeq: 1 });
  await invalid('app_discard_draft', { projectId, other: true });
  for (const voice of ['swiss', 'night', 'pop', 'serif', 'kai', 'mono']) {
    const changed = await call('app_save_state', { projectId, patch: { kit: { voice } } });
    assert.equal(changed.working.kit.voice, voice);
  }
  await invalid('app_save_state', { projectId, patch: { kit: { voice: 'unknown' } } });
  const duplicate = await call('app_duplicate_project', { projectId });
  assert.notEqual(duplicate.projectId, projectId);
  assert.equal(duplicate.headRev, 1);
  assert.equal(duplicate.revisions.length, 1);
  assert.equal(duplicate.dirty, false);
  assert.match(duplicate.working.label, /我的讲座.*副本/);
  assert.equal(duplicate.working.kit.voice, 'mono');
  assert.equal(duplicate.working.logo, custom.working.logo);
  assert.deepEqual(duplicate.working.article, custom.working.article);
  const discarded = await call('app_discard_draft', { projectId });
  assert.deepEqual(discarded.working, custom.working);
  assert.equal(discarded.dirty, false);
  assert.equal(discarded.draftSeq, 9);
  const afterDelete = await call('app_delete_project', { projectId: duplicate.projectId });
  assert.ok(afterDelete.working && !afterDelete.projects.some(p => p.id === duplicate.projectId));
  await invalid('app_get_project', { projectId: duplicate.projectId });
  await invalid('app_export_poster', { projectId, format: 'square', variant: 3 });
  await invalid('app_export_poster', { projectId, format: 'bad' });
  await invalid('app_export_poster', { projectId, format: 'xhs', rev: 999 });
  console.log('✓ Six voices, strict validation, rename, clone v1 with asset, discard and delete verified');

  // Keep independent protocol tests running even when a renderer fails.
  const renderErrors = [];
  async function verifyRender(name, test) {
    try { await test(); }
    catch (err) { renderErrors.push(name + ': ' + err.message); }
  }

  for (const f of FORMATS) await verifyRender(f.id, async () => {
    const exported = await call('app_export_poster', {
      projectId: 'spring-v2', format: f.id, variant: 2, ...(f.id === 'banner' ? { rev: 3 } : {}),
    });
    assert.equal(exported.format, f.id);
    assert.equal(exported.pixels, f.out);
    assert.equal(fileURLToPath(exported.pngUri), exported.pngPath);
    assert.equal(fileURLToPath(exported.htmlUri), exported.htmlPath);
    assert.ok(exported.pngPath.startsWith(path.join(TMP_DATA, 'exports', 'spring-v2', 'single-' + f.id + '-')));
    const bytes = fs.readFileSync(exported.pngPath);
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [f.w * 2, f.h * 2]);
    const offline = fs.readFileSync(exported.htmlPath, 'utf8');
    assert.match(offline, /data:font\/woff2;base64,/);
    assert.doesNotMatch(offline, /\/brand\/|asset:\/\/|class="guide"/);
    if (f.id === 'banner') assert.ok(offline.includes('ZCOOL QingKe HuangYou'));
    console.log(`✓ Single-poster ${f.id} 2× PNG ${f.out} and offline HTML verified`);
  });

  await verifyRender('parallel packs', async () => {
  // 7. Concurrent isolated exports (v3 pinned vs working) must write to separate directories with typography fidelity
  const [expA, expB] = await Promise.all([
    client.callTool({ name: 'export_project_pack', arguments: { projectId: 'spring-v2', usePinned: true } }),
    client.callTool({ name: 'export_project_pack', arguments: { projectId: 'spring-v2' } }),
  ]);
  assert.ok(!expA.isError && !expB.isError, expA.content[0].text);
  assert.notEqual(expA.structuredContent.outDir, expB.structuredContent.outDir, 'Concurrent exports must use isolated job folders');
  assert.equal(expA.structuredContent.manifest.wechat.checksPassed, true);
  assert.equal(expB.structuredContent.manifest.wechat.checksPassed, true);
  // v3 had typography size 17px — verify exported HTML actually uses font-size:17px!
  const v3WechatHtml = fs.readFileSync(path.join(expA.structuredContent.outDir, 'wechat/wechat_article.html'), 'utf8');
  assert.ok(v3WechatHtml.includes('font-size:17px;'), 'Exported WeChat HTML must honor snapshot typography size (17px)');
  console.log('✓ Concurrent isolated exports & typography fidelity (17px) verified');

  });

  // 8. Verify 10 curated templates + 4 WeChat articleStyle + app_apply_template modes
  const listPresets = await client.callTool({ name: 'get_project_state', arguments: { projectId: 'spring-v2' } });
  assert.equal(listPresets.structuredContent.presets.length, 10, 'Expected 10 curated templates in presets');
  for (const p of listPresets.structuredContent.presets) {
    assert.ok(p.liftScore >= 85, `Template ${p.id} lift score too low: ${p.liftScore}`);
    assert.ok(['feature', 'column', 'dispatch', 'poster'].includes(p.articleStyle), `Invalid articleStyle on ${p.id}`);
  }

  // Apply template `weekly` in style_only mode -> preserves headline/title while updating kit & articleStyle
  const beforeTitle = listPresets.structuredContent.working.title;
  const styled = await client.callTool({
    name: 'app_apply_template',
    arguments: { projectId: 'spring-v2', templateId: 'weekly', mode: 'style_only' },
  });
  assert.equal(styled.structuredContent.working.title, beforeTitle, 'style_only must preserve user copy');
  assert.equal(styled.structuredContent.working.articleStyle, 'dispatch', 'style_only must adopt template articleStyle');
  assert.equal(styled.structuredContent.working.kit.c10, '#BF1AE2', 'style_only must adopt template palette');

  // Apply template `cinema` in new_project mode -> creates new project with sample QR cleanly stripped
  const fromTpl = await client.callTool({
    name: 'app_apply_template',
    arguments: { templateId: 'cinema', mode: 'new_project' },
  });
  assert.equal(fromTpl.structuredContent.working.articleStyle, 'poster');
  assert.equal(fromTpl.structuredContent.working.qr, '', 'new_project from template must strip sample club QR');

  // Export with articleStyle: 'column' -> verify Serif typography + light paper masthead exported cleanly
  const colIter = await client.callTool({
    name: 'iterate_project',
    arguments: { projectId: 'spring-v2', articleStyle: 'column', note: '切至留白文栏版式' },
  });
  assert.equal(colIter.structuredContent.diff.changedKeys.includes('articleStyle'), true);
  console.log('✓ Template modes & sample QR isolation verified');
  await verifyRender('column pack', async () => {
  const expCol = await client.callTool({ name: 'export_project_pack', arguments: { projectId: 'spring-v2' } });
  assert.ok(!expCol.isError, expCol.content[0].text);
  const colHtml = fs.readFileSync(path.join(expCol.structuredContent.outDir, 'wechat/wechat_article.html'), 'utf8');
  assert.ok(colHtml.includes("'Songti SC'"), 'Exported column style must include Serif typography');
  assert.equal(expCol.structuredContent.manifest.wechat.checksPassed, true);
  console.log('✓ 10 templates, style_only / new_project modes, sample QR isolation & 4 articleStyle export verified');

  });
  assert.equal(renderErrors.length, 0, renderErrors.join('\n'));
  console.log('ALL DUPLEX MCP APP V2.2 ASSERTIONS PASSED.');
} finally {
  await client.close();
  fs.rmSync(TMP_DATA, { recursive: true, force: true });
}
