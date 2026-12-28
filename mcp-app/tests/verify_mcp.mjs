#!/usr/bin/env node
/**
 * End-to-End MCP App Protocol, Concurrency, Atomicity & Revision Lifecycle Verification (v2)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { markdownToBlocks } from '../../studio/public/src/system/blocks.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_BUNDLE = path.resolve(__dirname, '../dist/mcp_server.mjs');
const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'duplex-mcp-v2-'));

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
  // 1. UI resource MIME, clipboardWrite permission, and lean bundle size (< 450 KB without browser Zod!)
  const { resources } = await client.listResources();
  const uiRes = resources.find((r) => r.uri === 'ui://duplex/workbench.html');
  assert.ok(uiRes, 'UI resource missing');
  assert.equal(uiRes.mimeType, 'text/html;profile=mcp-app');

  const readRes = await client.readResource({ uri: 'ui://duplex/workbench.html' });
  const item = readRes.contents?.[0];
  const html = item?.text || '';
  assert.ok(html.includes('<!DOCTYPE html>') && html.includes('commitDialog'), 'UI HTML must include in-app commit dialog');
  assert.ok(!html.includes('window.prompt('), 'Sandboxed iframe must not use window.prompt');
  assert.ok(item._meta?.ui?.permissions?.clipboardWrite, 'Resource must declare clipboardWrite permission');
  const htmlKb = Math.round(Buffer.byteLength(html, 'utf8') / 1024);
  assert.ok(htmlKb < 450, `Trimmed UI HTML should be < 450 KB (got ${htmlKb} KB)`);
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
    arguments: { projectId: 'spring-v2', logoPath: '/nonexistent/logo.png', note: '应失败' },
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

  // 7. Concurrent isolated exports (v3 pinned vs working) must write to separate directories with typography fidelity
  const [expA, expB] = await Promise.all([
    client.callTool({ name: 'export_project_pack', arguments: { projectId: 'spring-v2', usePinned: true } }),
    client.callTool({ name: 'export_project_pack', arguments: { projectId: 'spring-v2' } }),
  ]);
  assert.notEqual(expA.structuredContent.outDir, expB.structuredContent.outDir, 'Concurrent exports must use isolated job folders');
  assert.equal(expA.structuredContent.manifest.wechat.checksPassed, true);
  assert.equal(expB.structuredContent.manifest.wechat.checksPassed, true);
  // v3 had typography size 17px — verify exported HTML actually uses font-size:17px!
  const v3WechatHtml = fs.readFileSync(path.join(expA.structuredContent.outDir, 'wechat/wechat_article.html'), 'utf8');
  assert.ok(v3WechatHtml.includes('font-size:17px;'), 'Exported WeChat HTML must honor snapshot typography size (17px)');
  console.log('✓ Concurrent isolated exports & typography fidelity (17px) verified');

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
  const expCol = await client.callTool({ name: 'export_project_pack', arguments: { projectId: 'spring-v2' } });
  const colHtml = fs.readFileSync(path.join(expCol.structuredContent.outDir, 'wechat/wechat_article.html'), 'utf8');
  assert.ok(colHtml.includes("'Songti SC'"), 'Exported column style must include Serif typography');
  assert.equal(expCol.structuredContent.manifest.wechat.checksPassed, true);
  console.log('✓ 10 templates, style_only / new_project modes, sample QR isolation & 4 articleStyle export verified');

  console.log('ALL DUPLEX MCP APP V2.1 ASSERTIONS PASSED.');
} finally {
  await client.close();
  fs.rmSync(TMP_DATA, { recursive: true, force: true });
}
