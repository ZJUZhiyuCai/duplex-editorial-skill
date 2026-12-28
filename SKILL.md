---
name: duplex-editorial
description: >-
  Generate coordinated WeChat Official Account articles (微信公众号推文, pure inline HTML + 2.35:1 header banner)
  and multi-format promotional posters (9:16 Moments/Channels, 3:4 Xiaohongshu, 1:1 community square)
  from one event brief and any brand logo, using OKLCH 60-30-10 area colour systems, 6 parametric geometric
  motifs, and cross-field ink inversion. Use when producing club/event publicity packs, WeChat announcements,
  recruitment/hackathon/lecture/exhibition posters, or launching the Duplex Two-Room Editorial Studio.
  Do not use for plain prose translation, PowerPoint decks, or academic LaTeX papers.
---

# Duplex Editorial · 一稿双刊宣传工作台与出图流

同一份活动文案 + 任意品牌 Logo，同步维护并产出两类定位泾渭分明的成品：
1. **微信公众号推文（4 套独立排版流派）**：支持一键在 `feature`（封面特稿）、`column`（留白文栏）、`dispatch`（技术快报）、`poster`（海报长卷）之间切换；可直接粘贴至 `mp.weixin.qq.com` 的纯内联 HTML（自动将单色 Logo 与开篇母题条转为实底 2× PNG）、2.35:1 订阅号与 1:1 转发卡实时预览、离线一键复制页与按序配图包；
2. **10 套校园与科技宣传视觉世界**：覆盖公开课、黑客松、招新、读书会、声景展、年度峰会、活动战报、AI 周报、午夜放映与竞赛喜报，每套均含 OKLCH 验证的 60-30-10 配色（提气 ≥ 89）、专属母题与匹配推文流派，支持「实时试排 / 仅套用视觉（保留文案）/ 基于模板新建」；
3. **四画幅 2× 高清传播海报**：`9:16` 朋友圈/视频号（1080×1920）、`3:4` 小红书（1200×1600）、`1:1` 社群公告（1200×1200）、`2.35:1` 公众号头图（1800×766）。

---

## 入口路由（优先使用 MCP App 交互工作台）

先检查当前环境是否挂载了 `duplex` MCP Server（工具名含 `open_workbench` / `create_project` / `iterate_project`）：

| 用户意图 | 首选路径（支持 MCP Apps） | 降级路径（无 MCP 宿主 / 纯 CLI） |
| :--- | :--- | :--- |
| 打开工作台、看看样例、继续微调 | 调用 `open_workbench({})` | 启动 `node studio/server/server.mjs` |
| 用活动文案与 Logo 新建宣传项目 | `create_project(...)` → 立即调用 `open_workbench({ projectId })` | 整理活动稿后运行 `scripts/build_pack.mjs` |
| 反复修改文案/配色/版式（多轮迭代） | `get_project_state` → `iterate_project(...)` → `open_workbench({ projectId, room })` | 修改活动稿重跑 CLI 或用工作台微调 |
| 混搭历史版本（如用 v4 配色 + v7 正文） | `apply_revision_fields` → `open_workbench({ projectId, room: "compare" })` | 手动合并字段 |
| 无损回滚到某历史版本 | `restore_revision({ projectId, rev })` → `open_workbench({ projectId })` | — |
| 导出最终定稿（推文 + 四张 2× PNG） | `export_project_pack({ projectId, rev? / usePinned: true })` | `node scripts/build_pack.mjs --brief ... --out ...` |

> **关键原则**：任何变更项目状态的工具（`create_project`、`iterate_project`、`restore_revision`、`apply_revision_fields`）执行完成后，在交互场景下都应紧接着调用 `open_workbench({ projectId, room })`，确保用户侧栏里的同一个工作台标签页立刻刷新到最新版本。

---

## 设计铁律（绝不踩雷）

- **严禁**：单一绿色手账风、圆角白框卡片堆砌、旧报纸米黄/土褐底纸、廉价霓虹渐变、近似色发灰。
- **核心法则**：`60-30-10` 按面积分配，**绝不调暗 `10%` 点睛色**；海报大字用 `\n` 手动分 2 行并挑出 2–4 字 `keyword` 作点睛焦点；自定义活动**绝不默认带入示例社团二维码**。完整设计体系见 [references/design-system.md](./references/design-system.md)。

---

## 工作流 A：MCP App 多轮协同工作台（推荐）

1. **新建项目**：把用户口头需求整理为结构化字段（含两行 `headline`、`keyword`、`hook`、`markdown` 正文及可选本地 `logoPath`/`qrPath`），调用 `create_project`，再调用 `open_workbench({ projectId, room: "press" })` 在侧栏打开工作台。
2. **多轮微调与防覆盖迭代**：
   - 用户在侧栏直接改文案、试色卡、反色或切版式，所有草稿实时持久化至服务端并支持 `Cmd/Ctrl+Z` 撤销/重做；
   - 用户发来新指令时，先读上下文或 `get_project_state`，调用 `iterate_project` 提交新版本（若用户有未归档手动微调，服务端会先自动归档为用户快照，绝不静默覆盖），再调用 `open_workbench({ projectId, room })` 刷新侧栏；
   - 在「版本对比」视图中，用户可并排比较任意两版海报或 390px 推文、查看逐项 Diff、按字段选择性采用（仅采用配色 / 母题 / 单画幅版式 / 正文），或一键无损回滚与设为定稿。
3. **定稿导出**：调用 `export_project_pack({ projectId, usePinned: true })`（或显式指定 `rev`），核对返回的 `wechat.checksPassed === true` 与 `warnings`，将生成的 `wechat_copy_helper.html` 与 `posters/*.png` 交付给用户。

---

## 工作流 B：无头批量出图 CLI（适用于无 MCP 宿主或脚本批处理）

前置环境：Node.js ≥ 20（零 npm 运行依赖）；生成 2× PNG 需本机已装 Chrome/Edge/Chromium 及 Python `playwright`（`pip install playwright`）。

1. 按 [references/brief-schema.md](./references/brief-schema.md) 撰写 `.md`（YAML Frontmatter）或 `.json` 活动稿（参考 [examples/custom_event.md](./examples/custom_event.md)）。
2. 执行批量出图：
   ```bash
   node ./scripts/build_pack.mjs \
     --brief ./event.md \
     --out ./output_pack \
     [--logo ./club_logo.png] \
     [--qr ./signup_qr.png] \
     [--proposal auto|day|field|night|spot|mist|deep] \
     [--grammar auto|arc|slant|bands|truchet|prism|grid] \
     [--voice swiss|night|pop|serif|kai|mono] \
     [--article-style feature|column|dispatch|poster] \
     [--variants 0,0,0,0]
   ```
3. 核验 `output_pack/design_manifest.json`（确认 `wechat.checksPassed === true` 且 `lift.score >= 80`，详见 [references/wechat-safety.md](./references/wechat-safety.md)），并实际查看 `posters/*.png` 与 `wechat/wechat_preview_390@2x.png` 无错位后再交付。
4. 如需浏览器交互微调：运行 `node ./studio/server/server.mjs --brief ./event.md --port 4173`。
