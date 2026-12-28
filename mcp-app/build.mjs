#!/usr/bin/env node
/**
 * Duplex MCP App Bundler (v2)
 * 1. Bundles `src/server.mjs` into zero-runtime-dependency `dist/mcp_server.mjs`.
 * 2. Bundles `src/ui/app.mjs` (zero Zod!) + `src/ui/workbench.css` into one strict-CSP
 *    self-contained `dist/workbench.html` (< 400 KB).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
fs.mkdirSync(DIST_DIR, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(__dirname, 'src/server.mjs')],
  outfile: path.join(DIST_DIR, 'mcp_server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  minify: false,
  banner: {
    js: `import { createRequire as __duplexCreateRequire } from 'node:module'; const require = __duplexCreateRequire(import.meta.url);`,
  },
});

const uiBuild = await esbuild.build({
  entryPoints: [path.join(__dirname, 'src/ui/app.mjs')],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  minify: true,
});

const jsCode = uiBuild.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const cssCode = fs.readFileSync(path.join(__dirname, 'src/ui/workbench.css'), 'utf8');

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>一稿双刊工作台 · Duplex MCP App</title>
  <style>${cssCode}</style>
</head>
<body class="mode-press">
  <header class="topbar">
    <div class="brand">
      <b>一稿双刊</b>
      <select class="proj-select" id="projSelect" aria-label="切换项目"></select>
    </div>
    <nav class="seg-nav" id="roomNav" aria-label="工作间">
      <button type="button" data-room="write">写作室</button>
      <button type="button" data-room="press" class="on">制版室</button>
      <button type="button" data-room="compare">版本对比</button>
    </nav>
    <div class="rev-cluster">
      <button type="button" class="btn ghost xs" id="btnUndo" title="撤销 (Cmd/Ctrl+Z)" disabled>↶</button>
      <button type="button" class="btn ghost xs" id="btnRedo" title="重做 (Cmd/Ctrl+Shift+Z)" disabled>↷</button>
      <button type="button" class="rev-pill" id="revPill" title="点击查看版本历史与对比">v1</button>
      <button type="button" class="btn ghost" id="btnCommit">存为 v2</button>
      <button type="button" class="btn solid" id="btnPrimary">导出宣传包</button>
    </div>
  </header>

  <div class="agent-strip" id="agentStrip" hidden>
    <span class="tag">协同</span>
    <button type="button" id="btnSyncCtx">同步当前版本给 Agent</button>
    <button type="button" data-ask="请结合我当前在 Duplex 工作台打开的活动版本，为海报大字提供 3 组更有冲击力的两行标题备选，并直接迭代其中最惊艳的一组到新版本。">拟 3 组新大字</button>
    <button type="button" data-ask="请结合我当前在 Duplex 工作台打开的活动版本，润色并精简公众号正文段落节奏，保留真实事实后迭代为新版本。">润色正文</button>
    <button type="button" data-ask="请基于当前项目的品牌 Logo 与调性，帮我尝试一套更具反差感、提气指数 ≥ 90 的 60-30-10 配色并迭代为新版本，方便我与上一版对比。">试一套高反差配色</button>
    <span class="save-state" id="saveState">正在连接工作台…</span>
  </div>

  <div class="conflict-bar" id="conflictBar" hidden>
    <span id="conflictMsg"></span>
    <div class="acts">
      <button type="button" class="btn ghost xs" id="btnConflictReload">载入服务端新版</button>
      <button type="button" class="btn solid xs" id="btnConflictForce">保留我的本地改动</button>
    </div>
  </div>

  <div class="stage">
    <!-- VIEW 1: PRESS ROOM -->
    <div class="press-grid" id="viewPress">
      <aside class="rail kitrail">
        <section class="sec">
          <h3>品牌 Logo</h3>
          <div class="logo-line">
            <i class="logo-tint" id="logoTint"></i>
            <label class="link">替换 Logo<input type="file" id="logoFile" accept="image/*" hidden /></label>
          </div>
          <p class="note" id="logoNote">&nbsp;</p>
        </section>
        <section class="sec">
          <div class="sec-head"><h3>60 · 30 · 10</h3><span class="lift" id="lift"></span></div>
          <div class="ratio" id="ratio"></div>
          <div class="ratio-sub">
            <span class="note">点击色块微调</span>
            <button type="button" class="link" id="btnSwap6030">60 ↔ 30</button>
          </div>
          <ul class="lift-notes" id="liftNotes"></ul>
        </section>
        <section class="sec">
          <div class="sec-head"><h3>配色提案</h3><span class="note">OKLCH 派生</span></div>
          <div class="props" id="props"></div>
        </section>
        <section class="sec">
          <div class="sec-head"><h3>几何母题</h3><button type="button" class="link" id="reseed">换一组</button></div>
          <div class="grams" id="grams"></div>
        </section>
        <section class="sec">
          <h3>字声</h3>
          <div class="voices" id="voices"></div>
        </section>
      </aside>

      <main class="wall" id="wall"></main>

      <aside class="rail frags">
        <section class="sec">
          <div class="sec-head"><h3>内容碎片</h3><span class="note">与写作室同步</span></div>
          <label class="fld"><span>海报大字</span><textarea id="fHeadline" rows="2"></textarea></label>
          <label class="fld"><span>点睛词（10% 色）</span><input id="fKeyword" /></label>
          <label class="fld"><span>小标</span><input id="fKicker" /></label>
          <div class="fld-row">
            <label class="fld"><span>日期</span><input id="fDate" /></label>
            <label class="fld"><span>星期</span><input id="fWeekday" /></label>
          </div>
          <label class="fld"><span>时间</span><input id="fTime" /></label>
          <label class="fld"><span>地点</span><input id="fPlace" /></label>
          <label class="fld"><span>行动号召</span><input id="fCta" /></label>
          <div class="fld">
            <span>报名二维码</span>
            <div class="qr-line">
              <img class="qr-thumb" id="qrThumb" alt="二维码" hidden />
              <label class="link">上传 / 替换二维码<input type="file" id="qrFile" accept="image/*" hidden /></label>
            </div>
          </div>
        </section>
      </aside>
    </div>

    <!-- VIEW 2: WRITING ROOM -->
    <div class="write-grid" id="viewWrite" hidden>
      <aside class="rail outline">
        <section class="sec">
          <h3>大纲</h3>
          <ol class="toc" id="toc"></ol>
        </section>
        <section class="sec">
          <h3>插入模块</h3>
          <div class="inserts" id="inserts"></div>
        </section>
      </aside>

      <main class="desk" id="desk">
        <div class="desk-head" id="deskHead">
          <div class="desk-bar">
            <div class="seg" id="fontSim">
              <button type="button" data-font="ios" class="on">iPhone</button>
              <button type="button" data-font="android">Android</button>
            </div>
            <div class="seg" id="editMode">
              <button type="button" data-mode="visual" class="on">实景编辑</button>
              <button type="button" data-mode="markdown">Markdown</button>
            </div>
          </div>
          <div class="mobile-inserts" id="mobileInserts"></div>
        </div>
        <article class="phone" id="phone">
          <header class="wx-head">
            <h1 id="wxTitle" contenteditable="true" spellcheck="false"></h1>
            <p><span id="wxOrg" contenteditable="true" spellcheck="false"></span><span class="wx-date" id="wxDate"></span></p>
          </header>
          <div id="page"></div>
        </article>
        <div class="md-box" id="mdBox" hidden>
          <div class="md-title-row"><input id="mdTitle" type="text" placeholder="公众号标题" spellcheck="false" /></div>
          <textarea class="md-area" id="mdArea" spellcheck="false"></textarea>
        </div>
      </main>

      <aside class="rail tools">
        <section class="sec">
          <h3>阅读节奏（随版本保存并导出）</h3>
          <div class="tool-row"><span>字号</span><div class="seg sm" id="segSize"><button type="button" data-v="15">15</button><button type="button" data-v="16">16</button><button type="button" data-v="17">17</button></div></div>
          <div class="tool-row"><span>行距</span><div class="seg sm" id="segLh"><button type="button" data-v="1.75">1.75</button><button type="button" data-v="1.85">1.85</button><button type="button" data-v="2">2.0</button></div></div>
        </section>
        <section class="sec">
          <h3>色彩落位</h3>
          <ul class="placement" id="placement"></ul>
        </section>
        <section class="sec">
          <h3>微信粘贴体检</h3>
          <ul class="checks" id="checks"></ul>
        </section>
      </aside>
    </div>

    <!-- VIEW 3: VERSION TIMELINE, DIFF & SELECTIVE ADOPT -->
    <div class="compare-grid" id="viewCompare" hidden>
      <aside class="rev-rail" id="revRail"></aside>
      <main class="compare-stage" id="cmpStage">
        <div class="cmp-toolbar">
          <div class="cmp-pickers">
            <span class="note">对比</span>
            <select id="cmpSelA"></select>
            <span class="note">vs</span>
            <select id="cmpSelB"></select>
          </div>
          <div class="cmp-pickers">
            <span class="note">预览视图</span>
            <select id="cmpFmt"></select>
          </div>
        </div>
        <div class="adopt-bar" id="adoptBar"></div>
        <div class="cmp-boards" id="cmpBoards"></div>
        <ul class="diff-list" id="diffList"></ul>
      </main>
    </div>
  </div>

  <div class="export-tray" id="exportTray" hidden></div>

  <!-- In-app Snapshot Dialog (sandbox-safe, replaces window.prompt) -->
  <dialog class="modal" id="commitDialog">
    <form id="commitForm">
      <h4 id="commitTitle">归档版本快照</h4>
      <p>将当前草稿冻结为一个不可变版本，方便随时对比、选择性采用或回滚。</p>
      <input id="commitNote" type="text" maxlength="120" placeholder="可选备注（留空则根据改动自动生成，如：夜场配色与标题优化）" />
      <div class="modal-acts">
        <button type="button" class="btn ghost" id="commitCancel">取消</button>
        <button type="submit" class="btn solid">保存快照</button>
      </div>
    </form>
  </dialog>

  <div class="lightbox" id="lightbox" hidden role="dialog" aria-modal="true">
    <div class="lb-bar">
      <b id="lbTitle"></b>
      <div>
        <button type="button" class="btn ghost xs" id="lbPrev">‹ 上一版式</button>
        <button type="button" class="btn ghost xs" id="lbNext">下一版式 ›</button>
        <button type="button" class="btn ghost xs" id="lbClose">关闭 (Esc)</button>
      </div>
    </div>
    <div class="lb-stage" id="lbStage"></div>
  </div>

  <div class="toast" id="toast" role="status" aria-live="polite"></div>

  <script>${jsCode}</script>
</body>
</html>`;

fs.writeFileSync(path.join(DIST_DIR, 'workbench.html'), html, 'utf8');

const serverKb = Math.round(fs.statSync(path.join(DIST_DIR, 'mcp_server.mjs')).size / 1024);
const htmlKb = Math.round(Buffer.byteLength(html, 'utf8') / 1024);
console.log(`Built MCP App bundle:\n  - dist/mcp_server.mjs (${serverKb} KB)\n  - dist/workbench.html (${htmlKb} KB)`);
