# Duplex Editorial Skill · 一稿双刊宣传工作台

[![License: MIT](https://img.shields.io/badge/License-MIT-black.svg)](./LICENSE)
![Agent Skill](https://img.shields.io/badge/Agent_Skill-SKILL.md-111318)
![Zero npm deps](https://img.shields.io/badge/Node_Deps-0-0B2A5B)

面向高校社团、校园活动与独立组织宣传团队的 **Agent Skill + 双房间可视化创作工作台**。  
同一份活动内容 + 任意品牌 Logo，一次产出两类定位截然不同的高审美成品：

1. **微信公众号推文**：可直接粘贴至 `mp.weixin.qq.com` 的纯内联 HTML（自动将单色 Logo 与开篇母题条转为实底 2× PNG）、离线一键复制页与按序配图包；
2. **多画幅 2× 高清传播海报**：`9:16` 朋友圈/视频号（1080×1920）、`3:4` 小红书（1200×1600）、`1:1` 社群公告（1200×1200）、`2.35:1` 公众号头图（1800×766）。

---

## 视觉预览

### 制版室（Press Room）：深色暗房 × 四画幅同墙 × 跨色面反色
![制版室四场景预览](./docs/images/press-studio.jpg)

### 写作室（Writing Room）：390px 微信实景直编 × Markdown 双向同步 × 纯内联体检
![写作室与编辑态预览](./docs/images/write-studio.jpg)

### 任意 Logo 自适应、60↔30 极性反转与跨界强反色版式
![拓展版式与自定义 Logo 预览](./docs/images/variants-and-logo.jpg)

---

## 核心设计引擎

- **真实面积 60-30-10 × OKLCH 配色引擎**：底色不必局限于黑白（冰晶蓝、碳黑、鹅黄、雾紫、瓷白皆可），`30%` 为实色图形面积，`10%` 绝不调暗；内置「**提气指数**」防发灰检测与黄系阅读白纸保护。
- **任意 Logo 轮廓提取与镂空保留**：上传透明 PNG / SVG / 白底 JPG，自动保留内部白色镂空（如圆标内图形与文字）、提取主种子色、按边缘方向统计推荐几何母题，并生成 6 套截然不同的配色提案。
- **6 套参数化几何母题 × 跨色面反色**：`圆弧 / 斜切 / 条带 / 弧格 / 棱切 / 矩阵`。大字与数字穿过 `30%` / `10%` 色面边界时通过三层 SVG 遮罩自动反色咬合；同一母题在头图中缩进 `1:1` 转发安全区，在推文中化作开篇向上切入的纸色条带。
- **4 种字声 × 每画幅 3 套版式**：`理性 / 夜场 / 活力 / 文学` 随活动调性切换，支持双击 1:1 灯箱细看与本地 Chrome 无头 2× PNG 导出。

---

## 安装为 Agent Skill（推荐）

仓库根目录自带标准 [`SKILL.md`](./SKILL.md)，兼容 **Antigravity、Claude Code、Codex、Cursor** 等主流 Agent：

### 方式 1：使用 `skills` CLI 一键安装
```bash
npx skills add ZJUZhiyuCai/duplex-editorial-skill
```

### 方式 2：直接 `git clone` 到你的全局 / 项目 Skills 目录
```bash
# Antigravity 全局 Skill
git clone https://github.com/ZJUZhiyuCai/duplex-editorial-skill.git ~/.gemini/config/skills/duplex-editorial

# 或通用的 .agents / Claude Code Skill 目录
git clone https://github.com/ZJUZhiyuCai/duplex-editorial-skill.git ~/.agents/skills/duplex-editorial
# 或 ~/.claude/skills/duplex-editorial
```

安装后，直接对你的 Agent 说：
> 「用 `duplex-editorial` 帮我把这份活动文案和我们社团 Logo 做成一篇公众号推文 + 2.35:1 头图 + 朋友圈和小红书海报」

---

## 快速上手（命令行 & 可视化工作台）

### 前置环境
- **Node.js ≥ 18**（零 npm 依赖，无需 `npm install`）
- **高清 PNG 导出**（可选但推荐）：本机已安装 Chrome / Edge / Chromium + Python `playwright`（`pip install playwright`）

### 1. 一条命令生成全套宣传物料（供 Agent 或脚本批量调用）
```bash
# 使用内置 Markdown 示例稿
node scripts/build_pack.mjs \
  --brief examples/custom_event.md \
  --out ./dist/hackathon

# 或使用你自己的活动稿 + 社团 Logo + 报名二维码（自动取色与推荐母题）
node scripts/build_pack.mjs \
  --brief ./my_event.md \
  --logo ./my_logo.png \
  --qr ./my_qr.png \
  --out ./dist/my_event
```

产出目录结构：
```text
dist/my_event/
├── design_manifest.json              # 60-30-10 色值、提气指数、Logo 分析与体检报告
├── wechat/
│   ├── wechat_copy_helper.html       # 双击打开即可「一键复制到公众号后台」（离线可用）
│   ├── wechat_article.html           # 纯内联 HTML（零 <style> / var(--) / grid / SVG）
│   ├── wechat_preview_390@2x.png     # 390px 微信实景渲染截图（便于 Agent 视觉自审）
│   ├── wechat_plain.txt              # 纯文本备份
│   └── images/                       # 按阅读顺序编号的 2× PNG 配图包
└── posters/
    ├── 01_story_9x16_1080x1920.png   # 朋友圈 / 视频号
    ├── 02_xhs_3x4_1200x1600.png      # 小红书
    ├── 03_square_1x1_1200x1200.png   # 社群 / 群公告
    ├── 04_banner_235x1_1800x766.png  # 公众号 2.35:1 头图
    └── 01_story.html ...             # 独立 HTML 源码
```

### 2. 启动双房间可视化工作台（交互调色、改版式与编辑正文）
```bash
# 直接启动（内置 5 套不同调性的压测样例，含 ZJUAI 公开课官方样例）
node studio/server/server.mjs

# 或预载你刚写好的活动稿进工作台微调
node studio/server/server.mjs --brief examples/custom_event.md --port 4173
```

浏览器访问：
- **写作室**：`http://127.0.0.1:4173/#write`
- **制版室**：`http://127.0.0.1:4173/#press`

### 3. 运行自动化校验
```bash
node studio/tests/verify_mvp.mjs
```

---

## 目录说明

- [`SKILL.md`](./SKILL.md) — Agent 触发与执行手册
- [`references/`](./references/) — [设计系统](./references/design-system.md) · [活动稿格式](./references/brief-schema.md) · [微信粘贴安全规范](./references/wechat-safety.md)
- [`scripts/`](./scripts/) — 无头批量出图 CLI（[`build_pack.mjs`](./scripts/build_pack.mjs) + [`render_batch.py`](./scripts/render_batch.py) + [`brief_parser.mjs`](./scripts/brief_parser.mjs)）
- [`studio/`](./studio/) — 零依赖双房间可视化创作工作台
- [`examples/`](./examples/) — 开箱即用的 JSON / Markdown 活动样例（含 ZJUAI 样例）

---

## License

MIT License · Built with craft for student & community publicity teams.  
内嵌字体 `SmileySans-Oblique.ttf`（得意黑）遵循 SIL Open Font License 1.1。
