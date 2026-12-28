#!/usr/bin/env node
/**
 * Duplex MCP App Bundler (v2.2)
 * 1. Bundles `src/server.mjs` into zero-runtime-dependency `dist/mcp_server.mjs`.
 * 2. Bundles `src/ui/app.mjs` (zero Zod!) + `src/ui/workbench.css` into one strict-CSP
 *    self-contained `dist/workbench.html` (< 520 KB).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { POSTER_FONT_FILES } from '../studio/public/src/system/posters.js';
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
  charset: 'utf8',
  metafile: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
});

if (Object.keys(uiBuild.metafile.inputs).some(file => file.includes('/zod/'))) throw new Error('Zod cannot enter the browser bundle');
const fontCss = POSTER_FONT_FILES.filter(font => font.inline).map(({ family, weight, url }) => {
  const data = fs.readFileSync(path.join(__dirname, '../studio/public', url)).toString('base64');
  return `@font-face{font-family:'${family}';font-weight:${weight};font-display:block;src:url('data:font/woff2;base64,${data}') format('woff2')}`;
}).join('\n');

const jsCode = uiBuild.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const rawCss = fs.readFileSync(path.join(__dirname, 'src/ui/workbench.css'), 'utf8');
const cssCode = (await esbuild.transform(rawCss, { loader: 'css', minify: true })).code;

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>一稿双刊工作台 · Duplex MCP App</title>
  <style id="inlineFonts">${fontCss}</style>
  <style>${cssCode}</style>
</head>
<body class="mode-press">
  <header class="topbar">
    <div class="brand">
      <b>一稿双刊</b>
      <select class="proj-select" id="projSelect" aria-label="切换项目"></select>
      <button type="button" class="btn ghost xs" id="btnProjManage" title="项目管理" aria-label="项目管理">⋯</button>
      <button type="button" class="btn ghost xs tpl-trigger" id="btnTemplates" title="浏览 10 套高审美校园与科技宣传模板">模板库 <em>10</em></button>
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
    <button type="button" id="btnSyncCtx">同步给 Agent</button>
    <div class="agent-prompts" id="agentPrompts"></div>
    <span class="save-state" id="saveState">正在连接工作台…</span>
  </div>

  <!-- Live Template Try-On Banner (non-destructive preview with current copy) -->
  <div class="tryon-bar" id="tryOnBar" hidden>
    <span id="tryOnMsg">正在用你的当前文案试排模板</span>
    <div class="acts">
      <button type="button" class="btn ghost xs" id="btnTryOnCancel">退出试排</button>
      <button type="button" class="btn solid xs" id="btnTryOnApply">采用此视觉与版式</button>
    </div>
  </div>

  <div class="conflict-bar" id="conflictBar" hidden>
    <span id="conflictMsg"></span>
    <div class="acts">
      <button type="button" class="btn ghost xs" id="btnConflictReload">载入服务端新版</button>
      <button type="button" class="btn solid xs" id="btnConflictForce">保留我的本地改动</button>
    </div>
  </div>

  <div class="stage">
    <!-- ==================== VIEW 1: PRESS ROOM (Kept Strong) ==================== -->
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
          <div class="sec-head"><h3>字声</h3><span class="note" id="fontState" role="status"></span></div>
          <div class="voices" id="voices"></div>
        </section>
      </aside>

      <main class="wall" id="wall"></main>

      <aside class="rail frags">
        <section class="sec">
          <div class="sec-head"><h3>内容碎片</h3><span class="note">与写作室同步</span></div>
          <button type="button" class="btn ghost xs" id="btnToggleGuide">1:1 安全框</button>
          <label class="fld"><span>系列编号</span><input id="fSeries" maxlength="60" /></label>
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
            <button type="button" class="link" id="btnClearQr" hidden>清除二维码</button>
            <div class="qr-line">
              <img class="qr-thumb" id="qrThumb" alt="二维码" hidden />
              <label class="link">上传 / 替换二维码<input type="file" id="qrFile" accept="image/*" hidden /></label>
            </div>
          </div>
        </section>
      </aside>
    </div>

    <!-- ==================== VIEW 2: REDESIGNED WRITING ROOM ==================== -->
    <div class="write-shell" id="viewWrite" hidden>
      <!-- Sub-header bar: adapts cleanly between Wide (Split) and Side Pane (Write | Preview) -->
      <div class="w-subbar">
        <div class="w-subbar-left">
          <button type="button" class="btn ghost xs" id="btnToggleOutline" title="展开/收起大纲">大纲</button>
          <div class="seg" id="writePaneTabs">
            <button type="button" data-pane="edit" class="on">可视编辑</button>
            <button type="button" data-pane="preview" class="narrow-only-tab">微信预览</button>
            <button type="button" data-pane="markdown">MD 源码</button>
          </div>
          <div class="w-fmt-bar" id="fmtBar" aria-label="文本格式工具">
            <button type="button" data-fmt="bold" title="加粗选中文字"><b>B</b></button>
            <button type="button" data-fmt="mark" title="10% 点睛高亮"><em>高亮</em></button>
            <button type="button" data-fmt="italic" title="斜体"><i>I</i></button>
            <button type="button" data-fmt="link" title="插入外链尾注">链接</button>
            <button type="button" data-fmt="code" title="行内代码">&lt;/&gt;</button>
          </div>
        </div>
        <div class="w-subbar-right">
          <div class="seg" id="articleStyleSeg" aria-label="推文版式流派"></div>
          <button type="button" class="btn ghost xs" id="btnOpenInsert">＋ 插入</button>
        </div>
      </div>

      <div class="w-body" id="wBody">
        <div class="w-outline-backdrop" id="outlineBackdrop" hidden></div>
        <!-- Collapsible Left Outline Rail / Narrow Drawer -->
        <aside class="w-outline" id="wOutline">
          <div class="w-outline-head">
            <span>文稿大纲</span>
            <button type="button" class="btn ghost xs" id="btnCloseOutline">×</button>
          </div>
          <div class="w-outline-sec">
            <h4>章节大纲</h4>
            <ol class="toc" id="toc"></ol>
          </div>
          <div class="w-outline-sec">
            <h4>与海报同步模块</h4>
            <div class="sync-links" id="syncLinks">
              <button type="button" data-focus-meta="opening">开篇导语</button>
              <button type="button" data-jump-type="facts">活动信息</button>
              <button type="button" data-jump-type="people">嘉宾名单</button>
              <button type="button" data-jump-type="cta">行动结尾</button>
            </div>
          </div>
          <div class="w-outline-sec">
            <h4>60 · 30 · 10 落位</h4>
            <ul class="placement" id="placement"></ul>
          </div>
        </aside>

        <!-- Center Calm Editorial Writer (In-Place Block Editor + Markdown Mode) -->
        <section class="w-editor-col" id="wEditorCol">
          <div class="w-doc" id="wDoc">
            <div class="w-doc-meta">
              <div class="w-title-row">
                <textarea id="edTitle" rows="2" placeholder="输入公众号推文标题…" spellcheck="false"></textarea>
                <div class="w-title-meta">
                  <span id="edTitleCount">0/42</span>
                  <button type="button" class="w-mini-ai" id="btnAiTitles" title="根据当前活动拟 3 个标题">✦ 拟标题</button>
                </div>
              </div>
              <div class="w-meta-grid">
                <label class="w-inline-fld">
                  <span>主办 / 账号名</span>
                  <input id="edOrg" type="text" placeholder="组织或公众号名称" />
                </label>
                <label class="w-inline-fld">
                  <span>开篇小标 <i class="sync-pill">同步海报</i></span>
                  <input id="edKicker" type="text" placeholder="如：FDE 实操公开课" />
                </label>
              </div>
              <label class="w-inline-fld">
                <span>开篇导语（进入推文开篇与海报导读） <i class="sync-pill">同步海报</i></span>
                <textarea id="edHook" rows="2" placeholder="用一两句话点出为什么值得点开…" spellcheck="false"></textarea>
              </label>
              <details class="w-more-meta">
                <summary>微信分享摘要与期号设置 <span class="sync-pill" id="digestBadge" hidden>已自定义摘要</span></summary>
                <div class="w-more-meta-body">
                  <label class="w-inline-fld">
                    <span>订阅消息 / 好友转发摘要（留空则自动使用导语）</span>
                    <textarea id="edDigest" rows="2" placeholder="控制在 45 字以内效果最佳…" spellcheck="false"></textarea>
                  </label>
                  <label class="w-inline-fld">
                    <span>系列期号</span>
                    <input id="edSeries" type="text" placeholder="如：OPEN CLASS · NO.042" />
                  </label>
                </div>
              </details>
            </div>

            <!-- Structured In-Place Block List -->
            <div class="w-blocks" id="wBlocks"></div>

            <!-- Quick Bottom Insert Bar -->
            <div class="w-add-strip">
              <span class="w-add-label">＋ 添加模块</span>
              <div class="w-add-chips" id="wAddChips"></div>
            </div>
          </div>

          <!-- Markdown Bidirectional Mode -->
          <div class="md-box" id="mdBox" hidden>
            <div class="md-title-row"><input id="mdTitle" type="text" placeholder="公众号标题" spellcheck="false" /></div>
            <div class="md-hint-row">Markdown 源码 · 与可视块编辑实时双向同步（支持 <code>##</code> <code>**加粗**</code> <code>==高亮==</code> <code>:::metrics</code> <code>:::callout</code> <code>:::gallery</code>）</div>
            <textarea class="md-area" id="mdArea" spellcheck="false"></textarea>
          </div>
        </section>

        <!-- Right Independent Live 390px WeChat Preview Pane -->
        <aside class="w-preview-col" id="wPreviewCol">
          <div class="pv-head">
            <div class="seg" id="pvViewSeg">
              <button type="button" data-pv="article" class="on">微信正文</button>
              <button type="button" data-pv="feed">订阅消息</button>
              <button type="button" data-pv="share">好友转发</button>
            </div>
            <div class="pv-rhythm" id="pvRhythm">
              <div class="seg sm" id="fontSim">
                <button type="button" data-font="ios" class="on">iOS</button>
                <button type="button" data-font="android">安卓</button>
              </div>
              <div class="seg sm" id="segSize">
                <button type="button" data-v="15">15</button>
                <button type="button" data-v="16">16</button>
                <button type="button" data-v="17">17</button>
              </div>
              <div class="seg sm" id="segLh">
                <button type="button" data-v="1.75">1.75</button>
                <button type="button" data-v="1.85">1.85</button>
                <button type="button" data-v="2">2.0</button>
              </div>
            </div>
          </div>

          <div class="pv-stage" id="pvStage">
            <!-- Subview 1: Real 390px WeChat Article -->
            <div id="pvArticleWrap" class="pv-center">
              <article class="phone" id="phone">
                <header class="wx-head">
                  <h1 id="wxTitle"></h1>
                  <p><span id="wxOrg"></span><span class="wx-date" id="wxDate"></span></p>
                </header>
                <div id="page"></div>
              </article>
            </div>

            <!-- Subview 2: Subscriptions Feed 2.35:1 Card -->
            <div id="pvFeedWrap" class="pv-center" hidden>
              <div class="wx-sim-note">微信「订阅号消息」信息流实景预览（2.35:1 头图）</div>
              <div class="wx-feed-card" id="wxFeedCard"></div>
            </div>

            <!-- Subview 3: Forward to Friend 1:1 Share Card -->
            <div id="pvShareWrap" class="pv-center" hidden>
              <div class="wx-sim-note">微信「转发给好友 / 微信群」实景卡片（取头图中央 1:1 区域）</div>
              <div class="wx-share-wrap" id="wxShareCard"></div>
            </div>
          </div>
        </aside>
      </div>

      <!-- Sticky Bottom Status & Human-Language Publish Audit Bar -->
      <footer class="w-statusbar">
        <div class="w-stats-text" id="wStatsText">0 字 · 约 1 分钟</div>
        <button type="button" class="w-audit-btn" id="btnAuditToggle">发布体检</button>
        <div class="w-status-acts">
          <button type="button" class="btn ghost xs" id="btnCopyTitleFoot">复制标题</button>
          <button type="button" class="btn ghost xs" id="btnCopyDigest">复制摘要</button>
          <button type="button" class="btn ghost xs" id="btnOfflineCopy">下载离线复制页</button>
          <button type="button" class="btn ghost xs" id="btnWritePack">导出宣传包</button>
        </div>
      </footer>

      <!-- Expandable Publish Audit Popover -->
      <div class="w-audit-drawer" id="auditDrawer" hidden>
        <div class="w-audit-head">
          <b>发布前体检与排版建议</b>
          <button type="button" class="btn ghost xs" id="btnAuditClose">关闭</button>
        </div>
        <div class="w-audit-cols">
          <div>
            <h5>内容与阅读提醒</h5>
            <ul class="audit-warnings" id="auditWarnings"></ul>
          </div>
          <div>
            <h5>微信后台纯内联安全项</h5>
            <ul class="checks" id="checks"></ul>
          </div>
        </div>
      </div>
    </div>

    <!-- ==================== VIEW 3: VERSION TIMELINE, DIFF & SELECTIVE ADOPT ==================== -->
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

  <!-- Insert Block Popover Modal (triggered by + 插入 or / slash) -->
  <dialog class="modal modal-insert" id="insertDialog">
    <div class="modal-head">
      <h4>插入推文模块</h4>
      <button type="button" class="btn ghost xs" id="insertClose">关闭</button>
    </div>
    <div class="insert-grid" id="insertDialogGrid"></div>
  </dialog>

  <!-- 10-Template Gallery Modal -->
  <dialog class="modal modal-wide" id="tplDialog">
    <div class="modal-head">
      <div>
        <h4>Duplex 宣传模板库 · 10 个视觉世界</h4>
        <p class="tpl-sub">每套模板均含经 OKLCH 验证的 60-30-10 配色、独立母题、海报版式与专属公众号流派</p>
      </div>
      <button type="button" class="btn ghost xs" id="tplClose">关闭</button>
    </div>
    <div class="tpl-cats" id="tplCats"></div>
    <div class="tpl-grid" id="tplGrid"></div>
    <div class="tpl-foot" id="tplFoot">
      <div class="tpl-selected-info" id="tplSelInfo">点选任意模板，可即时试排、仅套用视觉或新建项目</div>
      <div class="tpl-foot-acts">
        <button type="button" class="btn ghost xs" id="btnTplNewBlank">空白新建</button>
        <button type="button" class="btn ghost xs" id="btnTplTryOn">实时试排</button>
        <button type="button" class="btn ghost" id="btnTplStyleOnly">仅套用视觉</button>
        <button type="button" class="btn solid" id="btnTplCreate">基于模板新建</button>
      </div>
    </div>
  </dialog>

  <dialog class="modal" id="projManageDialog">
    <div class="modal-head"><h4>项目管理</h4><button class="btn ghost xs" data-close>关闭</button></div>
    <form id="renameForm">
      <input id="projLabel" type="text" maxlength="32" required aria-label="项目名称" />
      <button class="btn solid" id="btnRenameProject">重命名当前项目</button>
    </form>
    <div class="menu-grid">
      <button class="btn ghost" id="btnDuplicateProject">复制为副本</button>
      <button class="btn ghost" id="btnDiscardDraft">放弃未归档草稿</button>
      <button class="btn ghost" id="btnProjIntake">从零散素材一键成稿</button>
      <button class="btn ghost" id="btnImportProject">导入本地 .md / .json 活动稿</button>
      <input id="importProjectFile" type="file" accept=".md,.json" hidden />
      <button class="btn ghost" id="btnExportMd">导出当前稿件为 Markdown (.md)</button>
      <button class="btn ghost danger" id="btnDeleteProject">删除当前项目</button>
    </div>
    <div id="deleteStep" hidden>
      <p id="deleteWarning"></p>
      <div class="modal-acts"><button class="btn ghost" id="deleteCancel">取消</button>
        <button class="btn solid" id="btnConfirmDelete">确认删除</button></div>
    </div>
  </dialog>
  <dialog class="modal editorial-dialog" id="intakeDialog">
    <div class="modal-head"><h4>整理零散素材成推文</h4><button class="btn ghost xs" data-close>关闭</button></div>
    <textarea id="intakeText" rows="9" placeholder="粘贴群公告、讲座海报文字、时间地点与嘉宾，或一份活动提纲…"></textarea>
    <output id="intakePreview"></output>
    <label id="intakeAgentRow"><input type="checkbox" id="intakeAgent" /> 同时发给 Agent 深度润色</label>
    <div class="modal-acts"><button class="btn ghost" id="btnIntakeNew">新建为新项目</button>
      <button class="btn solid" id="btnIntakeApply">填入当前文稿</button></div>
  </dialog>
  <dialog class="modal editorial-dialog" id="titleSuggestDialog">
    <div class="modal-head"><h4>拟标题</h4><button class="btn ghost xs" data-close>关闭</button></div>
    <div id="titleSuggestions"></div>
    <button class="btn ghost" id="btnAgentTitles">让 Agent 再拟 3 个</button>
  </dialog>
  <dialog class="modal editorial-dialog" id="blockRefineDialog">
    <div class="modal-head"><h4>润色这一块</h4><button class="btn ghost xs" data-close>关闭</button></div>
    <div id="blockSuggestions"></div>
    <button class="btn ghost" id="btnAgentRefine">交给 Agent 深度改写</button>
  </dialog>
  <dialog class="modal" id="linkDialog">
    <form id="linkForm">
      <h4>插入链接尾注</h4>
      <label>链接文字<input type="text" id="linkLabel" required /></label>
      <label>链接地址<input type="url" id="linkUrl" placeholder="https://…" required /></label>
      <div class="modal-acts"><button type="button" data-close class="btn ghost">取消</button>
        <button type="submit" class="btn solid">插入链接</button></div>
    </form>
  </dialog>

  <!-- In-app Snapshot Dialog (sandbox-safe, replaces window.prompt) -->
  <dialog class="modal" id="commitDialog">
    <form id="commitForm">
      <h4 id="commitTitle">归档版本快照</h4>
      <p>将当前草稿冻结为一个不可变版本，方便随时对比、选择性采用或回滚。</p>
      <input id="commitNote" type="text" maxlength="120" placeholder="可选备注（留空则根据改动自动生成，如：改用技术快报版式与新标题）" />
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
        <button type="button" class="btn ghost xs" id="lbGuide" hidden>1:1 安全框</button>
        <button type="button" class="btn ghost xs" id="lbPng">导出此张 PNG</button>
        <button type="button" class="btn ghost xs" id="lbHtml">下载离线 HTML</button>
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

if (Buffer.byteLength(html) >= 520 * 1024) throw new Error('Workbench exceeds 520 KB');
fs.writeFileSync(path.join(DIST_DIR, 'workbench.html'), html, 'utf8');

const serverKb = Math.round(fs.statSync(path.join(DIST_DIR, 'mcp_server.mjs')).size / 1024);
const htmlKb = Math.round(Buffer.byteLength(html, 'utf8') / 1024);
console.log(`Built MCP App bundle:\n  - dist/mcp_server.mjs (${serverKb} KB)\n  - dist/workbench.html (${htmlKb} KB)`);
