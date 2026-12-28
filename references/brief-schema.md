# 活动稿格式说明（Brief Schema）

`scripts/build_pack.mjs` 与 `studio/server/server.mjs --brief` 同时支持 **Markdown + YAML Frontmatter（`.md`，最适合人工与 Agent 撰写）** 和 **JSON（`.json`）** 两种输入格式。

---

## 方式一：Markdown + Frontmatter（推荐）

```markdown
---
id: my-event
label: 活动简称（用于标签页，4-6字）
org: 主办组织全称
orgEn: BRAND
logo: ./club_logo.png
qr: ./signup_qr.png
kicker: 活动系列小标
series: OPEN CLASS · NO.01
headline: "两行海报大字\n手动控制断行"
keyword: 断行
title: 微信公众号完整文章标题（自然通顺，不与正文重复）
hook: 一到两句有吸引力的开篇导语，会自动出现在推文 30% 开篇色块与 9:16 海报中。
year: 2027
date: 03.20
weekday: 周六
time: 19:00 — 21:00
place: 紫金港剧场 · 小报告厅
cta: 扫码锁定席位
voice: swiss
grammar: auto
people:
  - 林致远 | 前线部署架构师
  - 沈清禾 | AI 产品设计负责人
---

首段正文支持 **双星号加粗强调**、==荧光重点==、`行内代码` 以及 [外链自动转尾注](https://example.com)。

:::facts

:::metrics
48H | 连续开放
120+ | 预计参与人数
0门槛 | 欢迎跨专业加入
:::

## 第一章标题（自动配 01 编号与 10% 记号条）

1. 要点一：自动渲染为 01 / 02 细线编号表格。
2. 要点二：适合列举议程、亮点或奖品。

> 放一句值得读者停下来细读的金句。
> — 嘉宾姓名

:::callout 参与提示
补充报名须知、交通指引或设备要求。
:::

:::gallery
./photo_left.jpg | 左图说明
./photo_right.jpg | 右图说明
:::

:::people

:::cta
```

> 可选显式配色字段（不填则由 Logo 自动派生最佳方案）：在 Frontmatter 中添加 `c60: "#DCEAF8"`、`c30: "#0B2A5B"`、`c10: "#FF7489"`、`seed: 11`。

---

## 方式二：JSON 结构

详见 [examples/fde_open_class.json](../examples/fde_open_class.json)。顶层字段包含：
- `id`, `label`, `org`, `orgEn`, `logo`, `qr`
- `kicker`, `series`, `headline`（用 `\n` 换行）, `keyword`, `title`, `hook`
- `date`: `{ y, md, weekday, time }`, `place`, `cta`
- `people`: `[{ name, role }]`
- `kit`: `{ c60?, c30?, c10?, grammar?, voice?, seed? }`
- `article`: 结构化块数组（`p` / `h2` / `h3` / `quote` / `list` / `metrics` / `callout` / `gallery` / `image` / `table` / `code` / `facts` / `people` / `cta`），或直接提供一个 `markdown` 字符串字段自动解析。

---

## CLI 常用命令速查

```bash
# 1. 自动识别 Logo 种子色与轮廓母题，一键产出全套物料
node scripts/build_pack.mjs --brief examples/custom_event.md --out ./dist/demo

# 2. 用 ZJUAI 样例测试夜场风格 + 强反色版式
node scripts/build_pack.mjs --scene zjuai --proposal night --grammar slant --voice night --variants 2,2,0,0 --out ./dist/zjuai-night

# 3. 显式指定自定义 60-30-10 三色
node scripts/build_pack.mjs --brief event.md --colors "#F5F6F8,#141519,#FF3B1F" --grammar prism --out ./dist/exhibition

# 4. 仅生成 HTML（无 Python/Playwright 环境回退）
node scripts/build_pack.mjs --brief event.md --out ./dist/html-only --html-only

# 5. 将活动稿预载进双房间可视化工作台，供同学在浏览器交互微调
node studio/server/server.mjs --brief event.md --port 4173
```
