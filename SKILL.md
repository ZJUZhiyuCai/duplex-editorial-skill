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

# Duplex Editorial · 一稿双刊宣传资料制作工作流

同一份活动文案 + 任意品牌 Logo，一次产出两类视觉定位泾渭分明的宣传成品：
1. **微信公众号推文**：可直接粘贴进 `mp.weixin.qq.com` 的纯内联 HTML（自动将单色 Logo 与开篇母题条转为实底 2× PNG）、离线一键复制页、按序配图 PNG 包与 390px 预览图；
2. **四画幅 2× 高清传播海报**：`9:16` 朋友圈/视频号（1080×1920）、`3:4` 小红书（1200×1600）、`1:1` 社群公告（1200×1200）、`2.35:1` 公众号头图（1800×766）。

---

## 执行前核对

1. **前置依赖**：Node.js ≥ 18（零 npm 依赖）；如需导出 2× 高清 PNG，需本机已安装 Chrome / Edge / Chromium 及 Python `playwright`（`pip install playwright`）。若用户环境暂缺 Playwright，加 `--html-only` 仍可完整生成 HTML 并用工作台预览。
2. **严禁踩雷**：绝不输出绿手账风、圆角白框堆砌、旧报纸米黄/土褐底纸或廉价霓虹渐变；绝不把 `10%` 点睛色调暗去写小字。设计规范详见 [references/design-system.md](./references/design-system.md)。

---

## 工作流 A：一键批量产出全套宣传物料（Agent 首选）

适用于用户给出活动文案、时间地点、嘉宾信息与品牌 Logo/二维码，希望直接拿到成品推文与四张高清海报。

### Step 1：整理活动稿（Brief）
按 [references/brief-schema.md](./references/brief-schema.md) 将用户的口头需求整理为 `.md`（带 YAML Frontmatter，推荐）或 `.json` 文件，例如先参考 [examples/custom_event.md](./examples/custom_event.md) 或 [examples/fde_open_class.json](./examples/fde_open_class.json)。

关键文案雕琢要求：
- **`headline`（海报大字）**：主动用 `\n` 手动分成 2 行（每行 3–7 个中文字，如 `把 Agent\n送上生产线`），杜绝专有名词拦腰折断或单字孤行。
- **`keyword`（10% 点睛词）**：取 `headline` 中的 **2–4 个核心字**（或简短数字如 `48`），它会成为海报点睛色焦点与 `2.35:1` 头图 1:1 转发安全区中央大字。
- **`hook`（开篇导语）**：1–2 句有钩子的导语（约 30–55 字），自动复用在推文 `30%` 开篇色块与 `9:16` 海报导语中。
- **`article`（正文）**：保持段落呼吸感，善用 `:::facts`、`:::metrics`、`## 章节`、`> 引文`、`1. 列表`、`:::callout`、`:::gallery`、`:::people`、`:::cta` 构成清晰节奏。

### Step 2：选定视觉方向（默认自动适配 Logo）
- **有用户自定义 Logo**：直接传 `--logo <path>`，引擎会自动保留透明底 Logo 的内部白色镂空、提取品牌种子色、基于轮廓方向统计推荐几何母题，并挑出「提气指数」最高的 60-30-10 配色方案。
- **需要指定活动调性**：按 [references/design-system.md](./references/design-system.md) 组合以下参数：
  - `--proposal`: `auto | day(晨光) | field(色场) | night(夜场) | spot(白场) | mist(雾色) | deep(深底)`
  - `--grammar`: `auto | arc(圆弧) | slant(斜切) | bands(条带) | truchet(弧格) | prism(棱切) | grid(矩阵)`
  - `--voice`: `swiss(理性) | night(夜场) | pop(活力) | serif(文学)`
  - `--variants`: 四画幅版式索引 `0|1|2`，例如 `0,0,0,0`（经典）或 `2,2,0,2`（强反色跨界 + 转发聚焦）

### Step 3：运行无头出图脚本
在 Skill 根目录下执行 [scripts/build_pack.mjs](./scripts/build_pack.mjs)：

```bash
node ./scripts/build_pack.mjs \
  --brief ./event.md \
  --out ./output_pack \
  --logo ./club_logo.png \
  --qr ./signup_qr.png \
  --voice swiss
```

脚本会在单次本地无头浏览器会话中产出：
- `output_pack/wechat/wechat_article.html` — 纯内联微信 HTML
- `output_pack/wechat/wechat_copy_helper.html` — 离线一键复制页（发给同学双击打开即可复制到公众号后台）
- `output_pack/wechat/wechat_preview_390@2x.png` — 390px 手机端长文实景渲染图
- `output_pack/wechat/images/` — 按阅读顺序编号的 2× PNG 配图包
- `output_pack/posters/01_story_*.png` … `04_banner_*.png` — 四画幅 2× 高清 PNG 与 `.html` 源码
- `output_pack/design_manifest.json` — 配色色值、提气指数、Logo 分析与体检报告

### Step 4：强制质检与视觉复核（交付前必做）
1. 读取 `design_manifest.json`：
   - 确认 `wechat.checksPassed === true`（全部 5 项微信内联安全体检 + 无 SVG URI 均通过，详见 [references/wechat-safety.md](./references/wechat-safety.md)）；
   - 确认 `lift.score >= 80`（若低于 80 或 `lift.notes` 报发灰/贴近，切换 `--proposal` 或调整 `--colors` 后重跑）。
2. **用读图能力实际查看**生成的 `posters/*.png` 与 `wechat/wechat_preview_390@2x.png`：
   - 检查 Logo 是否完整清晰、大字断行是否自然、点睛词与几何图形是否协调、二维码是否有干净纯白底；
   - 若某画幅版式更适合另一种构图，调整 `--variants`（如把 9:16 切为 `2`「跨界 · 强反色」或把头图切为 `1`「通栏 · 破格」）并重跑确认。

---

## 工作流 B：启动双房间可视化工作台（供同学交互微调）

当同学希望自己动手改文案、换配色方案、点 `60 ↔ 30 反转`、双击 1:1 灯箱细看，或在线点击「复制到公众号」时，启动 [studio/server/server.mjs](./studio/server/server.mjs) 并预载刚才的活动稿：

```bash
node ./studio/server/server.mjs --brief ./event.md --port 4173
```

告诉同学打开：
- 写作室（浅色 390px 推文直编 + Markdown 双向同步 + 一键复制）：`http://127.0.0.1:4173/#write`
- 制版室（深色暗房四画幅排墙 + Logo 取色 + 1:1 灯箱 + 批量 PNG 导出）：`http://127.0.0.1:4173/#press`

---

## 交付给用户的标准格式

1. 列出最终采用的 **60-30-10 色值、提气指数、母题语法与字声**；
2. 给出所有成品路径（重点指引打开 `wechat/wechat_copy_helper.html` 一键粘贴到公众号，以及 `posters/` 下四张高清 PNG）；
3. 若同学需要交互微调，附上本地工作台启动命令与链接。
