# Duplex Editorial · 一稿双刊 MCP App 工作台 & Agent Skill

[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](./LICENSE)
![MCP Apps SEP-1865](https://img.shields.io/badge/MCP_Apps-SEP--1865-0B2A5B)
![Agent Skill](https://img.shields.io/badge/Agent_Skill-SKILL.md-111318)

面向高校社团、校园活动与独立组织宣传团队的 **MCP App 交互工作台 + Antigravity 插件 + 跨平台 Agent Skill**。  
专为宣传物料「**反复微调 × 多版本对比 × 一键定稿交付**」而设计：

1. **微信公众号推文（4 套独立版式流派）**：同一份草稿一键切换 **封面特稿（FEATURE） / 留白文栏（COLUMN） / 技术快报（DISPATCH） / 海报长卷（POSTER）**；原位分块写作 + 独立 390px 实时微信预览 + 2.35:1 订阅号与 1:1 好友转发裁切预览，一键复制纯内联 HTML 到 `mp.weixin.qq.com`；
2. **10 套校园与科技宣传模板库**：公开课、黑客松、社团招新、读书会、声景展、年度峰会、活动战报、AI 周报、午夜放映、竞赛喜报，每套均经 OKLCH 实算验证（提气 89–100），支持「用当前文案实时试排 / 仅套用视觉（保留文案）/ 基于模板新建」；
3. **6 套建筑级几何母题 × 6 套强化字声**：全部 6 套母题（环弧、锋切、叠廊、弧格、晶面、经纬）按瑞士/包豪斯构图精修，并内置 7 套 SIL OFL 开源 WOFF2 字体（得意黑、站酷庆科黄油体、站酷小薇体 + Barlow Condensed / Syne / Playfair Display / JetBrains Mono），在沙箱 MCP App 内自动分片加载；
4. **全链路前后端打通（零占位按钮）**：内置零散素材一键解析成稿、本地+Agent 混合拟标题/块润色、发布体检一键自动修复、项目完整 CRUD（重命名/复制/导入导出/放弃草稿/删除）、单张 2× PNG 与灯箱真导出、拖拽块排序及 Studio REST 后端持久化；
5. **版本控制与人机协同（MCP App）**：侧栏/全屏常驻工作台（420px 窄侧栏零遮挡单面切换 + 1280px 双栏分屏），支持实时草稿保存与乐观并发、不可变版本快照（`v1/v2/v3…`）、防覆盖自动归档、海报与 390px 推文双版本可视化对比、**按字段选择性混搭历史版本**、无损回滚与 `Cmd/Ctrl+Z` 撤销重做。

---

## 视觉预览

### 制版室（Press Room）：深色暗房 × 四画幅同墙 × 跨色面反色
![制版室四场景预览](./docs/images/press-studio.jpg)

### 6 套瑞士/包豪斯级几何母题（环弧 / 锋切 / 叠廊 / 弧格 / 晶面 / 经纬）
![6套几何母题预览](./docs/images/motifs-6.jpg)

### 6 套强化字声与内置 SIL OFL 开源字体（锐黑 / 机能 / 得意 / 刊物 / 墨韵 / 终端）
![6套字声预览](./docs/images/voices-6.jpg)

### 写作室 v2.2（Writing Room）：原位分块撰写 × 实时 390px 微信预览 × 4 套推文版式流派
![写作室分屏预览](./docs/images/write-studio.jpg)

### 10 套校园与科技宣传模板库（OKLCH 60-30-10 · 实时试排 / 仅套用视觉 / 新建项目）
![10套模板库预览](./docs/images/template-gallery.jpg)

### 同一份稿件一键切换 4 套公众号独立版式（封面特稿 / 留白文栏 / 技术快报 / 海报长卷）
![4套公众号推文版式对比](./docs/images/wechat-4-styles.jpg)

### 版本迭代、双版本可视化对比与按字段混搭采用（MCP App）
![MCP App 版本对比视图](./docs/images/mcp-compare.jpg)

### 任意 Logo 自适应、60↔30 极性反转与跨界强反色版式
![拓展版式与自定义 Logo 预览](./docs/images/variants-and-logo.jpg)

---

## 安装方式

### 方式 1：安装为 Antigravity MCP App 插件（完整交互工作台 + Skill + CLI，推荐）
仓库已预打包零运行时依赖的 `mcp-app/dist/mcp_server.mjs` 与单文件 `mcp-app/dist/workbench.html`，克隆即用，无需 `npm install`：

```bash
git clone https://github.com/ZJUZhiyuCai/duplex-editorial-skill.git ~/.gemini/config/plugins/duplex-editorial
```

安装后即可在 Antigravity 侧栏「+」菜单、左侧边栏或对话中直接使用：
> 「打开一稿双刊工作台，用这份活动文案和社团 Logo 建一个宣传项目，一起迭代到定稿」

### 方式 2：安装为通用 Agent Skill（Claude Code / Codex / Cursor / OpenClaw）
```bash
npx skills add ZJUZhiyuCai/duplex-editorial-skill
# 或
git clone https://github.com/ZJUZhiyuCai/duplex-editorial-skill.git ~/.agents/skills/duplex-editorial
```

---

## 核心能力速览

### 1. MCP App 交互工具（`mcp-app/`）
- **模型工具**：`open_workbench`（`aux_pane` + `global` 入口）、`create_project`、`iterate_project`（自动保留未归档手动修改）、`apply_revision_fields`（混搭历史字段）、`restore_revision`（无损回滚）、`list_projects`、`get_project_state`、`export_project_pack`
- **应用专属工具（`visibility: ["app"]`）**：实时草稿保存（含 `expectedHeadRev` 乐观并发）、快照归档、定稿标记、双版本对比、内容寻址素材上传与严格 CSP 下的零外联素材加载
- **只读资源**：`ui://duplex/workbench.html`（单文件工作台）、`duplex://projects/{id}`、`duplex://projects/{id}/revisions/{rev}`

### 2. 无头批量出图 CLI（`scripts/build_pack.mjs`）
前置环境：Node.js ≥ 20；高清 PNG 导出需本机 Chrome / Edge / Chromium + Python `playwright`（`pip install playwright`）。

```bash
# 用 Markdown 或 JSON 活动稿一键导出推文 + 四张 2× 高清 PNG
node scripts/build_pack.mjs \
  --brief examples/custom_event.md \
  --out ./dist/hackathon
```

### 3. 本地浏览器双房间工作台（`studio/`）
```bash
node studio/server/server.mjs --brief examples/custom_event.md --port 4173
```
打开 `http://127.0.0.1:4173/#write`（写作室）或 `#press`（制版室）。

---

## 开发与校验

```bash
# 重新打包 MCP App（修改 mcp-app/src 后运行）
npm --prefix mcp-app install
npm run build:mcp

# 运行完整校验（设计引擎单测 + stdio MCP 协议与并发测试 + Playwright 模拟宿主交互测试）
npm test
node mcp-app/tests/verify_workbench.mjs
```

---

## License

MIT License · 内嵌开源字体（`Smiley Sans`、`ZCOOL QingKe HuangYou`、`ZCOOL XiaoWei`、`Barlow Condensed`、`Syne`、`Playfair Display`、`JetBrains Mono`）均遵循 SIL Open Font License 1.1。
