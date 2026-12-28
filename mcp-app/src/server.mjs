#!/usr/bin/env node
/**
 * Duplex Editorial · SEP-1865 MCP App Server (v2, Hardened)
 *
 * Key Round-2 improvements from Codex 6.3 Astra Max review:
 * - Single persistent side-pane workbench (`open_workbench` with `tabKey: "resourceUri"`),
 *   so `create_project`/`iterate_project`/`restore_revision` never spawn stale competing inline iframes.
 * - UI resource explicitly requests `clipboardWrite` permission.
 * - Immutable revision resource (`duplex://projects/{projectId}/revisions/{rev}`) for exact Agent context handoff.
 * - Shared strict Zod schemas across BOTH model and app-only tools (safe even under CLIs that ignore `visibility`).
 * - Optimistic concurrency (`expectedHeadRev` / `expectedDraftSeq` / `mutationId`) + selective historical field adoption.
 * - Safe subprocess export with timeout, `pathToFileURL()`, typography fidelity (`--size`, `--lh`), and sample-QR warnings.
 */

import fs from 'node:fs';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { FORMATS, POSTER_FONT_FILES, VOICES } from '../../studio/public/src/system/posters.js';
import { inlinePosterFonts } from '../../studio/public/src/system/offline.js';
import { renderPng, startEphemeralServer } from '../../studio/server/render.mjs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerAppTool, registerAppResource, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import { DuplexStore } from './store.mjs';
import { compileArticle } from '../../studio/public/src/system/article.js';
import { tokens } from '../../studio/public/src/system/color.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '../..');
const PUBLIC_DIR = path.join(PLUGIN_ROOT, 'studio/public');
const BRAND_DIR = path.join(PLUGIN_ROOT, 'studio/public/brand');
const BUILD_PACK_SCRIPT = path.join(PLUGIN_ROOT, 'scripts/build_pack.mjs');
const DEFAULT_APP_HTML = path.join(PLUGIN_ROOT, 'mcp-app/dist/workbench.html');

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) out[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) out[a.slice(2)] = argv[++i];
      else out[a.slice(2)] = true;
    }
  }
  return out;
}

const cli = parseCliArgs(process.argv.slice(2));
const DATA_DIR = cli.data_dir || process.env.DUPLEX_DATA_DIR || path.join(os.homedir(), '.duplex-editorial-data');
const APP_URI = 'ui://duplex/workbench.html';

const store = new DuplexStore(DATA_DIR, BRAND_DIR);

const server = new McpServer({
  name: 'duplex-editorial',
  version: '2.0.0',
});

/* ---------------- 1. UI Resource & Immutable Project/Revision Resources ---------------- */

const UI_RESOURCE_META = {
  ui: {
    prefersBorder: false,
    permissions: {
      clipboardWrite: {},
    },
  },
};

registerAppResource(
  server,
  'Duplex 一稿双刊交互工作台',
  APP_URI,
  {
    description: 'Interactive Two-Room Workbench (Writing Room, Press Room & Revision Compare) for WeChat articles and 4-format posters.',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: UI_RESOURCE_META,
  },
  async () => {
    const htmlPath = process.env.DUPLEX_APP_HTML || DEFAULT_APP_HTML;
    if (!fs.existsSync(htmlPath)) {
      throw new Error(`Workbench HTML bundle missing at ${htmlPath}. Run npm run build in mcp-app/.`);
    }
    const html = fs.readFileSync(htmlPath, 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: UI_RESOURCE_META,
        },
      ],
    };
  },
);

server.registerResource(
  'duplex-project',
  new ResourceTemplate('duplex://projects/{projectId}', { list: undefined }),
  {
    description: 'Current working draft and revision metadata for a Duplex publicity project.',
    mimeType: 'application/json',
  },
  async (uri, { projectId }) => {
    const proj = store.getProject(String(projectId || ''));
    return {
      contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(store.toViewPayload(proj), null, 2) }],
    };
  },
);

server.registerResource(
  'duplex-project-revision',
  new ResourceTemplate('duplex://projects/{projectId}/revisions/{rev}', { list: undefined }),
  {
    description: 'Immutable frozen snapshot of a specific revision (vN) of a Duplex project.',
    mimeType: 'application/json',
  },
  async (uri, { projectId, rev }) => {
    const { project, entry } = store.getRevisionSnapshot(String(projectId || ''), Number(rev));
    return {
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify({ projectId: project.id, ...entry }, null, 2),
        },
      ],
    };
  },
);

/* ---------------- 2. Unified Strict Zod Schemas (Model + App) ---------------- */

const HexSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const PresetIdEnum = z.enum(['zjuai', 'loop', 'robo', 'salon', 'sonic', 'summit', 'review', 'weekly', 'cinema', 'award']);
const ArticleStyleEnum = z.enum(['feature', 'column', 'dispatch', 'poster']);
const CtaTypeEnum = z.enum(['signup', 'group', 'replay', 'archive', 'none']);

const KitPatchSchema = z.object({
  c60: HexSchema.optional(),
  c30: HexSchema.optional(),
  c10: HexSchema.optional(),
  grammar: z.enum(['arc', 'slant', 'bands', 'truchet', 'prism', 'grid']).optional(),
  voice: z.enum(['swiss', 'night', 'pop', 'serif', 'kai', 'mono']).optional(),
  seed: z.number().int().min(1).max(99999).optional(),
}).strict().optional();

const VariantsPatchSchema = z.object({
  story: z.number().int().min(0).max(2).optional(),
  xhs: z.number().int().min(0).max(2).optional(),
  square: z.number().int().min(0).max(2).optional(),
  banner: z.number().int().min(0).max(2).optional(),
}).strict().optional();

const TypographyPatchSchema = z.object({
  size: z.union([z.literal(15), z.literal(16), z.literal(17)]).optional(),
  lh: z.union([z.literal(1.75), z.literal(1.85), z.literal(2)]).optional(),
}).strict().optional();

const DatePatchSchema = z.object({
  y: z.string().max(16).optional(),
  md: z.string().max(16).optional(),
  weekday: z.string().max(16).optional(),
  time: z.string().max(48).optional(),
}).strict().optional();

const PersonSchema = z.object({
  name: z.string().max(40),
  role: z.string().max(80),
}).strict();

const BlockIdField = { id: z.string().max(48).optional() };
const ArticleBlockSchema = z.discriminatedUnion('t', [
  z.object({ ...BlockIdField, t: z.literal('p'), x: z.string() }),
  z.object({ ...BlockIdField, t: z.literal('h2'), x: z.string() }),
  z.object({ ...BlockIdField, t: z.literal('h3'), x: z.string() }),
  z.object({ ...BlockIdField, t: z.literal('code'), x: z.string() }),
  z.object({ ...BlockIdField, t: z.literal('quote'), x: z.string(), by: z.string().optional() }),
  z.object({ ...BlockIdField, t: z.literal('list'), items: z.array(z.string()) }),
  z.object({ ...BlockIdField, t: z.literal('metrics'), items: z.array(z.object({ v: z.string(), l: z.string() })) }),
  z.object({ ...BlockIdField, t: z.literal('callout'), title: z.string().optional(), x: z.string() }),
  z.object({ ...BlockIdField, t: z.literal('gallery'), items: z.array(z.object({ src: z.string(), caption: z.string().optional() })) }),
  z.object({ ...BlockIdField, t: z.literal('image'), src: z.string(), caption: z.string().optional() }),
  z.object({ ...BlockIdField, t: z.literal('table'), headers: z.array(z.string()), rows: z.array(z.array(z.string())) }),
  z.object({ ...BlockIdField, t: z.literal('facts') }),
  z.object({ ...BlockIdField, t: z.literal('people') }),
  z.object({ ...BlockIdField, t: z.literal('cta') }),
]);

const UiPrefsPatchSchema = z.object({
  room: z.enum(['write', 'press', 'compare']).optional(),
  sel: z.enum(['story', 'xhs', 'square', 'banner']).optional(),
  font: z.enum(['ios', 'android']).optional(),
  guide: z.boolean().optional(),
}).strict().nullish();

const ProjectPatchFields = {
  label: z.string().max(32).optional().describe('Short label for the project tab (4-10 chars)'),
  org: z.string().max(80).optional().describe('Organization name'),
  orgEn: z.string().max(32).optional().describe('Short English brand code'),
  kicker: z.string().max(60).optional().describe('Small eyebrow/series label'),
  series: z.string().max(60).optional().describe('Issue/series tag (e.g. OPEN CLASS · NO.042)'),
  headline: z.string().max(120).optional().describe('Poster headline (use \\n for deliberate 2-line break)'),
  keyword: z.string().max(24).optional().describe('2-4 char focal keyword highlighted in 10% spark colour & banner centre'),
  title: z.string().max(160).optional().describe('Full WeChat article title'),
  hook: z.string().max(300).optional().describe('Opening 1-2 sentence hook used in WeChat opener and 9:16 poster'),
  digest: z.string().max(240).optional().describe('WeChat feed & forward share card summary'),
  articleStyle: ArticleStyleEnum.optional().describe('WeChat article editorial layout style: feature | column | dispatch | poster'),
  ctaType: CtaTypeEnum.optional().describe('Closing CTA badge type: signup | group | replay | archive | none'),
  date: DatePatchSchema,
  place: z.string().max(120).optional().describe('Event location or meeting link'),
  people: z.array(PersonSchema).max(20).optional().describe('Speakers or hosts list'),
  cta: z.string().max(100).optional().describe('Registration call-to-action line'),
  kit: KitPatchSchema,
  variants: VariantsPatchSchema,
  typography: TypographyPatchSchema,
  markdown: z.string().optional().describe('Full WeChat article body in Duplex Markdown'),
  article: z.array(ArticleBlockSchema).max(120).optional().describe('Structured article blocks array'),
  logo: z.string().optional().describe('Existing asset:// or /brand/* handle (use logoPath for local files)'),
  qr: z.string().optional().describe('Existing asset:// or /brand/* handle (use qrPath for local files)'),
  logoPath: z.string().optional().describe('Local file path to brand Logo PNG/SVG/JPG'),
  qrPath: z.string().optional().describe('Local file path to registration QR code image'),
};

const StrictUiPatchSchema = z.object({
  label: ProjectPatchFields.label,
  org: ProjectPatchFields.org,
  orgEn: ProjectPatchFields.orgEn,
  kicker: ProjectPatchFields.kicker,
  series: ProjectPatchFields.series,
  headline: ProjectPatchFields.headline,
  keyword: ProjectPatchFields.keyword,
  title: ProjectPatchFields.title,
  hook: ProjectPatchFields.hook,
  digest: ProjectPatchFields.digest,
  articleStyle: ProjectPatchFields.articleStyle,
  ctaType: ProjectPatchFields.ctaType,
  date: DatePatchSchema,
  place: ProjectPatchFields.place,
  people: ProjectPatchFields.people,
  cta: ProjectPatchFields.cta,
  kit: KitPatchSchema,
  variants: VariantsPatchSchema,
  typography: TypographyPatchSchema,
  article: ProjectPatchFields.article,
  logo: z.string().max(256).optional(),
  qr: z.string().max(256).optional(),
}).strict();

const AdoptFieldEnum = z.enum([
  'colors',
  'motif',
  'article',
  'articleStyle',
  'facts',
  'brand',
  'variant:story',
  'variant:xhs',
  'variant:square',
  'variant:banner',
]);

function summarizeProjectForModel(payload, extraLines = []) {
  const w = payload.working;
  const dummyPng = 'data:image/png;base64,AA==';
  const ty = w.typography || { size: 16, lh: 1.85 };
  const compiled = compileArticle(w, tokens(w.kit), w.kit, {
    articleStyle: w.articleStyle || 'feature',
    size: ty.size,
    lh: ty.lh,
    logoImg: dummyPng,
    stripImg: dummyPng,
    forExport: true,
  });
  const checksOk = compiled.checks.every(([, ok]) => ok);
  return [
    `项目：${w.label} (${payload.projectId}) · 版本 v${payload.headRev} (seq ${payload.draftSeq})${payload.dirty ? ' · 含未归档微调' : ''}${payload.pinnedRev ? ` · 定稿 v${payload.pinnedRev}` : ''}`,
    `配色 60/30/10：${w.kit.c60} / ${w.kit.c30} / ${w.kit.c10}（提气指数 ${payload.lift.score}/100${payload.lift.notes.length ? `；提醒：${payload.lift.notes.join('；')}` : ''}）`,
    `母题：${w.kit.grammar} · 字声：${w.kit.voice} · 推文流派：${w.articleStyle || 'feature'} (${ty.size}px/${ty.lh}) · 版式：9:16#${w.variants.story + 1} / 3:4#${w.variants.xhs + 1} / 1:1#${w.variants.square + 1} / 头图#${w.variants.banner + 1}`,
    `海报大字：「${w.headline.replace(/\n/g, ' / ')}」（点睛词：${w.keyword || '无'}）`,
    `结构预检（正式导出时做位图实测）：${checksOk ? '通过' : '异常'} · 历史快照 ${payload.revisions.length} 个`,
    ...extraLines,
  ].join('\n');
}

function runExportSubprocess({ briefPath, outDir, variants, typography, articleStyle }) {
  return new Promise((resolve, reject) => {
    const ty = typography || { size: 16, lh: 1.85 };
    const args = [
      BUILD_PACK_SCRIPT,
      '--brief', briefPath,
      '--out', outDir,
      '--variants', `${variants.story},${variants.xhs},${variants.square},${variants.banner}`,
      '--size', String(ty.size || 16),
      '--lh', String(ty.lh || 1.85),
      '--article-style', String(articleStyle || 'feature'),
    ];
    const proc = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const MAX_BUF = 2 * 1024 * 1024;
    const outChunks = [];
    const errChunks = [];
    let outLen = 0;
    let errLen = 0;
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      proc.kill('SIGTERM');
      setTimeout(() => proc.kill('SIGKILL'), 3000);
      reject(new Error('导出超时（超过 90 秒），已中止渲染子进程'));
    }, 90_000);

    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`启动导出子进程失败：${err.message}`));
    });
    proc.stdout.on('data', (d) => {
      if (outLen < MAX_BUF) { outChunks.push(d); outLen += d.length; }
    });
    proc.stderr.on('data', (d) => {
      if (errLen < MAX_BUF) { errChunks.push(d); errLen += d.length; }
    });
    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const stdout = Buffer.concat(outChunks).toString('utf8');
      const stderr = Buffer.concat(errChunks).toString('utf8');
      if (code === 0 || code === 2) {
        try {
          const manifest = JSON.parse(stdout);
          resolve({ manifest, exitCode: code });
          return;
        } catch (err) {
          reject(new Error(`导出输出解析失败 (code ${code}): ${err.message}\n${stderr}`));
          return;
        }
      }
      reject(new Error(stderr.trim() || `build_pack.mjs 退出码 ${code}`));
    });
  });
}

/* ---------------- 3. Model-Visible Tools ---------------- */

const WORKBENCH_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: '一稿双刊工作台', tabKey: 'resourceUri', hideFloatingComposer: true },
      { type: 'global', title: '一稿双刊' },
    ],
  },
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

registerAppTool(
  server,
  'open_workbench',
  {
    title: '打开或刷新一稿双刊工作台',
    description: 'Open or refresh the single persistent Duplex Two-Room Workbench (Writing Room, Press Room & Version Compare) in the side pane or full-page view. Call this after create_project / iterate_project / restore_revision so the user sees live updates in the same workbench tab.',
    inputSchema: z.object({
      projectId: z.string().optional().describe('Project ID to display (defaults to most recently updated project)'),
      room: z.enum(['write', 'press', 'compare']).optional().describe('Target room: write | press | compare'),
      preset: PresetIdEnum.optional().describe('Optional starter preset (10 curated templates) to open/create when projectId is omitted'),
    }),
    _meta: WORKBENCH_META,
  },
  async (args = {}) => {
    let proj;
    if (args.projectId) {
      proj = store.getProject(args.projectId);
    } else if (args.preset) {
      const existing = store.listProjects().find((p) => p.id === args.preset);
      proj = existing ? store.getProject(args.preset) : store.createProject({ id: args.preset, preset: args.preset, author: 'agent' });
    } else {
      proj = store.getProject();
    }
    const payload = store.toViewPayload(proj, args.room ? { uiPrefs: { room: args.room } } : {});
    return {
      content: [{ type: 'text', text: summarizeProjectForModel(payload) }],
      structuredContent: payload,
    };
  },
);

server.registerTool(
  'create_project',
  {
    title: '新建宣传项目',
    description: 'Create a new Duplex publicity project (v1) from an event brief, Markdown article, or starter preset, with optional local Logo/QR files. Call open_workbench({ projectId }) immediately afterwards to display it in the side pane.',
    inputSchema: z.object({
      id: z.string().optional().describe('Optional URL-safe project slug'),
      preset: PresetIdEnum.optional().describe('Starter visual/tone preset from 10 curated templates'),
      note: z.string().optional().describe('Revision v1 note'),
      room: z.enum(['write', 'press']).optional(),
      ...ProjectPatchFields,
    }),
  },
  async (args = {}) => {
    const proj = store.createProject({ ...args, author: 'agent' });
    const payload = store.toViewPayload(proj, args.room ? { uiPrefs: { room: args.room } } : {});
    return {
      content: [{ type: 'text', text: summarizeProjectForModel(payload, [`下一步：请调用 open_workbench({ projectId: "${proj.id}" }) 在侧栏工作台实时预览。`]) }],
      structuredContent: { projectId: proj.id, headRev: proj.headRev, draftSeq: proj.draftSeq, lift: payload.lift },
    };
  },
);

server.registerTool(
  'iterate_project',
  {
    title: '迭代更新项目版本',
    description: 'Atomically apply targeted design or copy changes to an existing Duplex project and commit a new immutable revision (vN+1). Automatically archives un-saved manual UI tweaks first. Call open_workbench({ projectId, room }) afterwards to refresh the side pane.',
    inputSchema: z.object({
      projectId: z.string().describe('Target project ID'),
      note: z.string().optional().describe('Short Chinese description of what changed in this revision'),
      room: z.enum(['write', 'press', 'compare']).optional().describe('Optional preferred room after update'),
      ...ProjectPatchFields,
    }),
  },
  async (args) => {
    const { projectId, note, room, ...patch } = args;
    const { project, rev, diff, autoSavedUserRev } = store.iterateProject(projectId, patch, {
      author: 'agent',
      note: note || '',
      room: room || null,
    });
    const payload = store.toViewPayload(project, room ? { uiPrefs: { room } } : {});
    const extra = [];
    if (autoSavedUserRev) extra.push(`已先将你在工作台中的手动微调自动归档为 v${autoSavedUserRev}，再生成 Agent 迭代版 v${rev}。`);
    if (diff.changes.length) {
      extra.push('本版改动：' + diff.changes.map((c) => `${c.field}（${c.from} → ${c.to}）`).join('；'));
    }
    extra.push(`下一步：请调用 open_workbench({ projectId: "${project.id}", room: "${room || 'press'}" }) 刷新工作台视图。`);
    return {
      content: [{ type: 'text', text: summarizeProjectForModel(payload, extra) }],
      structuredContent: { projectId: project.id, headRev: rev, autoSavedUserRev, diff },
    };
  },
);

server.registerTool(
  'list_projects',
  {
    title: '列出宣传项目',
    description: 'List all saved Duplex editorial projects with their latest revision, 60-30-10 swatches, and lift scores.',
    inputSchema: z.object({}),
  },
  async () => {
    const projects = store.listProjects();
    const lines = projects.map(
      (p) => `- ${p.id} | ${p.label} | v${p.headRev}${p.dirty ? '*' : ''}${p.pinnedRev ? ` (定稿 v${p.pinnedRev})` : ''} | ${p.kit.c60}/${p.kit.c30}/${p.kit.c10} (提气 ${p.liftScore})`,
    );
    return {
      content: [{ type: 'text', text: lines.length ? lines.join('\n') : '暂无保存的项目。' }],
      structuredContent: { projects },
    };
  },
);

server.registerTool(
  'get_project_state',
  {
    title: '读取项目当前状态与版本历史',
    description: 'Read a project working state and full revision history metadata (lean JSON without large base64 images).',
    inputSchema: z.object({
      projectId: z.string().optional().describe('Project ID (defaults to latest edited project)'),
    }),
  },
  async (args = {}) => {
    const proj = store.getProject(args.projectId);
    const payload = store.toViewPayload(proj);
    return {
      content: [{ type: 'text', text: summarizeProjectForModel(payload) }],
      structuredContent: payload,
    };
  },
);

server.registerTool(
  'restore_revision',
  {
    title: '回滚到历史版本',
    description: 'Non-destructively restore a previous revision (vK) as a new head revision (preserving any un-archived working draft first). Call open_workbench({ projectId }) afterwards to refresh the side pane.',
    inputSchema: z.object({
      projectId: z.string(),
      rev: z.number().int().min(1),
    }),
  },
  async ({ projectId, rev }) => {
    const { project, rev: newRev, autoSavedDraftRev } = store.restoreRevision(projectId, rev, 'agent');
    const payload = store.toViewPayload(project);
    const extra = [
      ...(autoSavedDraftRev ? [`回滚前已自动保留当前草稿为 v${autoSavedDraftRev}。`] : []),
      `已无损回滚至 v${rev} 并记录为新版本 v${newRev}。请调用 open_workbench({ projectId: "${project.id}" }) 刷新视图。`,
    ];
    return {
      content: [{ type: 'text', text: summarizeProjectForModel(payload, extra) }],
      structuredContent: { projectId: project.id, headRev: newRev, restoredFrom: rev, autoSavedDraftRev },
    };
  },
);

server.registerTool(
  'apply_revision_fields',
  {
    title: '按字段采用历史版本设计',
    description: 'Selectively adopt chosen fields from a historical revision (e.g. colors, motif, article, facts, brand, or a single poster variant) into the current working draft.',
    inputSchema: z.object({
      projectId: z.string(),
      sourceRev: z.number().int().min(1),
      fields: z.array(AdoptFieldEnum).min(1),
    }),
  },
  async ({ projectId, sourceRev, fields }) => {
    const { project, applied } = store.applyRevisionFields(projectId, sourceRev, fields, 'agent');
    const payload = store.toViewPayload(project);
    return {
      content: [{ type: 'text', text: summarizeProjectForModel(payload, [`已从 v${sourceRev} 选择性采用：${applied.join('、')}。`]) }],
      structuredContent: { projectId: project.id, draftSeq: project.draftSeq, applied, sourceRev },
    };
  },
);

server.registerTool(
  'export_project_pack',
  {
    title: '导出全套宣传物料包',
    description: 'Export the current working draft or a specific revision (e.g. pinned final rev) into an isolated publicity folder containing WeChat pure inline HTML, offline copy helper, ordered PNG images, and 4x 2x HD poster PNGs.',
    inputSchema: z.object({
      projectId: z.string().optional().describe('Project ID (defaults to latest project)'),
      rev: z.number().int().min(1).optional().describe('Optional specific revision number to export; omits to export current working draft'),
      usePinned: z.boolean().optional().describe('If true and rev is omitted, export the pinned final revision when present'),
      outDir: z.string().optional().describe('Optional custom output directory path'),
    }),
  },
  async (args = {}) => {
    const proj = store.getProject(args.projectId);
    const targetRev = args.rev ?? (args.usePinned && proj.pinnedRev ? proj.pinnedRev : null);
    const { briefPath, outDir, snap, revTag, warnings } = store.writeBriefForExport(proj, targetRev, args.outDir || null);
    const { manifest } = await runExportSubprocess({
      briefPath,
      outDir,
      variants: snap.variants,
      typography: snap.typography,
      articleStyle: snap.articleStyle || 'feature',
    });
    const copyHelperPath = path.join(outDir, manifest.wechat.copyHelperHtml);
    const previewPath = manifest.wechat.previewPng ? path.join(outDir, manifest.wechat.previewPng) : null;
    const summary = [
      `导出完成：${proj.id} (${revTag}) → ${outDir}`,
      `- 公众号离线一键复制页：${copyHelperPath}`,
      `- 公众号纯内联 HTML：${path.join(outDir, manifest.wechat.articleHtml)}（体检：${manifest.wechat.checksPassed ? '全部通过' : '未通过'}）`,
      `- 公众号 390px 审校图：${previewPath || '未生成'}`,
      ...manifest.posters.map((p) => `- ${p.name} (${p.ratio} · ${p.pixels})：${p.pngFile ? path.join(outDir, p.pngFile) : path.join(outDir, p.htmlFile)}`),
      ...warnings.map((w) => `⚠ ${w}`),
    ].join('\n');
    return {
      content: [{ type: 'text', text: summary }],
      structuredContent: {
        projectId: proj.id,
        revTag,
        outDir,
        warnings,
        copyHelperUri: pathToFileURL(copyHelperPath).href,
        previewPngUri: previewPath ? pathToFileURL(previewPath).href : null,
        posterUris: manifest.posters.map((p) => ({
          id: p.id,
          name: p.name,
          pixels: p.pixels,
          uri: pathToFileURL(path.join(outDir, p.pngFile || p.htmlFile)).href,
        })),
        manifest,
      },
    };
  },
);

/* ---------------- 4. App-Only Tools (Hidden from Model, Strict Validation) ---------------- */

const projectIdSchema = z.string().regex(/^[a-z0-9_-]{1,60}$/);
const appResult = structuredContent => ({ content: [{ type: 'text', text: 'ok' }], structuredContent });

function appOnly(name, description, fields, handler) {
  registerAppTool(server, name, {
    description, inputSchema: z.object(fields).strict(), _meta: APP_ONLY_META,
  }, async args => appResult(await handler(args)));
}

appOnly('app_get_font', 'Read a bounded WOFF2 chunk for the selected display voice.', {
  fontId: z.enum(['smiley', 'huangyou', 'xiaowei']),
  chunkIndex: z.number().int().min(0).default(0),
}, ({ fontId, chunkIndex }) => {
  const { family, weight, url } = POSTER_FONT_FILES.find(f => f.id === fontId);
  const file = path.join(PUBLIC_DIR, url);
  const size = fs.statSync(file).size;
  const limit = 420 * 1024;
  const totalChunks = Math.ceil(size / limit);
  if (chunkIndex >= totalChunks) throw new Error('字库分块索引越界');
  const offset = chunkIndex * limit;
  const buf = Buffer.alloc(Math.min(limit, size - offset));
  const fd = fs.openSync(file, 'r');
  try {
    if (fs.readSync(fd, buf, 0, buf.length, offset) !== buf.length) throw new Error('字库读取不完整');
  } finally { fs.closeSync(fd); }
  return { fontId, family, weight, chunkIndex, totalChunks, dataB64: buf.toString('base64') };
});

const lifecycleFields = {
  projectId: projectIdSchema,
  expectedHeadRev: z.number().int().positive().optional(),
  expectedDraftSeq: z.number().int().positive().optional(),
};
for (const [name, operation] of [
  ['app_rename_project', 'renameProject'], ['app_duplicate_project', 'duplicateProject'],
  ['app_delete_project', 'deleteProject'], ['app_discard_draft', 'discardWorkingDraft'],
]) {
  const fields = name === 'app_rename_project'
    ? { ...lifecycleFields, newLabel: z.string().trim().min(1).max(32) } : lifecycleFields;
  appOnly(name, `Manage the current project: ${operation}.`, fields, args => {
    const { projectId, newLabel, ...expected } = args;
    const updated = name === 'app_rename_project'
      ? store.renameProject(projectId, newLabel, expected)
      : store[operation](projectId, expected);
    return store.toViewPayload(updated);
  });
}

appOnly('app_export_poster', 'Render one working or archived artboard to standalone HTML and 2× PNG.', {
  projectId: projectIdSchema, format: z.enum(['story', 'xhs', 'square', 'banner']),
  variant: z.number().int().min(0).max(2).optional(), rev: z.number().int().positive().optional(),
}, async ({ projectId, format, variant, rev }) => {
  const snapshot = rev ? store.getRevisionSnapshot(projectId, rev).entry.snapshot : store.getProject(projectId).working;
  const f = FORMATS.find(item => item.id === format);
  const folder = path.join(store.exportsDir, projectId, `single-${format}-${randomUUID()}`);
  const pngPath = path.join(folder, format + '.png');
  const htmlPath = path.join(folder, format + '.html');
  const scene = { ...snapshot, article: [] };
  for (const key of ['logo', 'qr']) {
    scene[key] = store.resolveAssetToDataUri(snapshot[key]);
    if (snapshot[key] && !scene[key]) throw new Error(`找不到${key}素材，请先重新上传`);
  }
  const voice = scene.kit.voice;
  const fontFamilies = POSTER_FONT_FILES.filter(font => font.inline || font.id === VOICES[voice]?.fontId).map(font => font.family);
  const { server: local, baseUrl } = await startEphemeralServer(PUBLIC_DIR);
  try {
    fs.mkdirSync(folder, { recursive: true });
    await renderPng(path.join(PLUGIN_ROOT, 'studio/server/render_png.py'), {
      baseUrl, outPath: pngPath, htmlPath, width: f.w, fixedHeight: f.h, scale: f.scale, fontFamilies,
      poster: { format, variant: variant ?? snapshot.variants[format], scene },
    });
    const offline = inlinePosterFonts(fs.readFileSync(htmlPath, 'utf8'), voice, font =>
      'data:font/woff2;base64,' + fs.readFileSync(path.join(PUBLIC_DIR, font.url)).toString('base64'));
    fs.writeFileSync(htmlPath, offline);
    return { format, name: f.name, pixels: f.out, pngPath, pngUri: pathToFileURL(pngPath).href,
      htmlPath, htmlUri: pathToFileURL(htmlPath).href };
  } finally { local.close(); }
});

registerAppTool(
  server,
  'app_get_project',
  {
    description: 'App-only: load a project by ID for the workbench UI.',
    inputSchema: z.object({ projectId: z.string().optional() }),
    _meta: APP_ONLY_META,
  },
  async (args = {}) => {
    const proj = store.getProject(args.projectId);
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: store.toViewPayload(proj) };
  },
);

registerAppTool(
  server,
  'app_get_project_head',
  {
    description: 'App-only: lightweight headRev/draftSeq check on iframe focus reconciliation.',
    inputSchema: z.object({ projectId: z.string() }),
    _meta: APP_ONLY_META,
  },
  async ({ projectId }) => ({
    content: [{ type: 'text', text: 'ok' }],
    structuredContent: store.getProjectHead(projectId),
  }),
);

registerAppTool(
  server,
  'app_create_project',
  {
    description: 'App-only: create a new blank or preset project from inside the workbench UI.',
    inputSchema: z.object({
      preset: PresetIdEnum.optional(),
      patch: StrictUiPatchSchema.optional(),
      label: z.string().max(32).optional(),
      markdown: z.string().optional(),
      room: z.enum(['write', 'press']).optional(),
    }),
    _meta: APP_ONLY_META,
  },
  async (args = {}) => {
    const proj = store.createProject({
      ...args.patch,
      preset: args.preset,
      label: args.label || args.patch?.label || (args.preset ? undefined : '新活动'),
      markdown: args.markdown ?? args.patch?.markdown,
      room: args.room,
      author: 'user',
      note: args.preset ? '基于模板新建' : args.patch ? '导入活动稿' : '新建空白活动',
    });
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: store.toViewPayload(proj) };
  },
);

registerAppTool(
  server,
  'app_apply_template',
  {
    description: 'App-only: apply one of the 10 templates as a new project, visual-style-only (preserving copy), or article-style-only.',
    inputSchema: z.object({
      ...lifecycleFields, projectId: projectIdSchema.optional(),
      templateId: PresetIdEnum,
      mode: z.enum(['new_project', 'style_only', 'article_style_only']).default('style_only'),
    }),
    _meta: APP_ONLY_META,
  },
  async ({ projectId, templateId, mode, ...expected }) => {
    const res = store.applyTemplate(projectId, templateId, mode, 'user', expected);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: {
        ...store.toViewPayload(res.project),
        appliedTemplate: { id: res.template.id, label: res.template.label, mode: res.mode, created: res.created },
      },
    };
  },
);

registerAppTool(
  server,
  'app_save_state',
  {
    description: 'App-only: eagerly persist validated UI draft edits with optimistic concurrency check.',
    inputSchema: z.object({
      projectId: z.string(),
      patch: StrictUiPatchSchema.default({}),
      uiPrefs: UiPrefsPatchSchema,
      expectedHeadRev: z.number().int().min(1).optional(),
      expectedDraftSeq: z.number().int().min(1).optional(),
      mutationId: z.string().max(64).optional(),
      force: z.boolean().optional(),
    }),
    _meta: APP_ONLY_META,
  },
  async ({ projectId, patch, uiPrefs, expectedHeadRev, expectedDraftSeq, mutationId, force }) => {
    const { project, conflict, deduped } = store.saveWorkingDraft(projectId, patch, {
      uiPrefs: uiPrefs || null,
      expectedHeadRev: expectedHeadRev ?? null,
      expectedDraftSeq: expectedDraftSeq ?? null,
      mutationId: mutationId || null,
      force: Boolean(force),
    });
    return {
      content: [{ type: 'text', text: conflict ? 'conflict' : 'ok' }],
      structuredContent: { ...store.toViewPayload(project), conflict, deduped },
    };
  },
);

registerAppTool(
  server,
  'app_commit_revision',
  {
    description: 'App-only: snapshot current working draft into an immutable user revision.',
    inputSchema: z.object({ ...lifecycleFields, note: z.string().max(120).optional() }),
    _meta: APP_ONLY_META,
  },
  async ({ projectId, note, ...expected }) => {
    const { project, rev } = store.commitRevision(projectId, { ...expected, author: 'user', note: note || '' });
    return { content: [{ type: 'text', text: `v${rev}` }], structuredContent: store.toViewPayload(project) };
  },
);

registerAppTool(
  server,
  'app_restore_revision',
  {
    description: 'App-only: non-destructively restore a historical revision authored by user (auto-preserving dirty draft first).',
    inputSchema: z.object({ projectId: z.string(), rev: z.number().int().min(1) }),
    _meta: APP_ONLY_META,
  },
  async ({ projectId, rev }) => {
    const { project, rev: newRev, autoSavedDraftRev } = store.restoreRevision(projectId, rev, 'user');
    return {
      content: [{ type: 'text', text: `v${newRev}` }],
      structuredContent: { ...store.toViewPayload(project), autoSavedDraftRev },
    };
  },
);

registerAppTool(
  server,
  'app_apply_revision_fields',
  {
    description: 'App-only: selectively adopt chosen slices from a historical revision into the current working draft.',
    inputSchema: z.object({
      projectId: z.string(),
      sourceRev: z.number().int().min(1),
      fields: z.array(AdoptFieldEnum).min(1),
    }),
    _meta: APP_ONLY_META,
  },
  async ({ projectId, sourceRev, fields }) => {
    const { project, applied } = store.applyRevisionFields(projectId, sourceRev, fields, 'user');
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { ...store.toViewPayload(project), applied },
    };
  },
);

registerAppTool(
  server,
  'app_pin_revision',
  {
    description: 'App-only: idempotently set or clear the pinned final revision.',
    inputSchema: z.object({ projectId: z.string(), rev: z.number().int().min(1).nullable() }),
    _meta: APP_ONLY_META,
  },
  async ({ projectId, rev }) => {
    const project = store.pinRevision(projectId, rev);
    return { content: [{ type: 'text', text: 'ok' }], structuredContent: store.toViewPayload(project) };
  },
);

registerAppTool(
  server,
  'app_compare_revisions',
  {
    description: 'App-only: fetch full snapshots and detailed diff of two revisions for visual comparison.',
    inputSchema: z.object({
      projectId: z.string(),
      revA: z.number().int().min(1),
      revB: z.union([z.number().int().min(1), z.literal('working')]),
    }),
    _meta: APP_ONLY_META,
  },
  async ({ projectId, revA, revB }) => ({
    content: [{ type: 'text', text: 'ok' }],
    structuredContent: store.compareRevisions(projectId, revA, revB),
  }),
);

registerAppTool(
  server,
  'app_upload_asset',
  {
    description: 'App-only: store a user-uploaded Logo, QR, or photo data URI and return ONLY its compact asset:// handle.',
    inputSchema: z.object({ dataUri: z.string() }),
    _meta: APP_ONLY_META,
  },
  async ({ dataUri }) => {
    const assetRef = store.saveAssetFromDataUri(dataUri);
    return {
      content: [{ type: 'text', text: assetRef }],
      structuredContent: { assetRef },
    };
  },
);

registerAppTool(
  server,
  'app_get_assets',
  {
    description: 'App-only: resolve asset:// and /brand/* handles to data URIs in bounded batches.',
    inputSchema: z.object({ refs: z.array(z.string().max(256)).min(1).max(8), chunkIndex: z.number().int().nonnegative().default(0) }).strict(),
    _meta: APP_ONLY_META,
  },
  async ({ refs, chunkIndex }) => {
    const assets = {};
    const limit = 600 * 1024;
    let totalChunks = 1;
    for (const ref of refs) {
      const uri = store.resolveAssetToDataUri(ref);
      if (!uri) continue;
      totalChunks = Math.max(totalChunks, Math.ceil(uri.length / limit));
      assets[ref] = uri.slice(chunkIndex * limit, (chunkIndex + 1) * limit);
    }
    if (chunkIndex >= totalChunks || Buffer.byteLength(JSON.stringify(assets)) > 900 * 1024) throw new Error('请按单个素材分块读取');
    return appResult({ assets, totalChunks, chunkIndex });
  },
);

/* ---------------- Boot stdio transport ---------------- */

const transport = new StdioServerTransport();
await server.connect(transport);
