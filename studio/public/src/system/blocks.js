/**
 * Duplex · Structured block catalog & bidirectional Markdown bridge
 *
 * Keeps Writing Room's direct visual editing and Markdown source pasting 100% unified:
 *   blocksToMarkdown(blocks)  <->  markdownToBlocks(md)
 */

export const BLOCK_CATALOG = [
  { t: 'h2', label: '章节标题', hint: '带编号与 10% 记号条', make: () => ({ t: 'h2', x: '新章节标题' }) },
  { t: 'p', label: '正文段落', hint: '支持 **加粗** 与 ==高亮==', make: () => ({ t: 'p', x: '在这里输入正文内容，使用 **双星号** 强调关键结论。' }) },
  { t: 'quote', label: '引文', hint: '30% 墨色短横线与金句', make: () => ({ t: 'quote', x: '写一句值得读者停下来细读的判断。', by: '引文出处' }) },
  { t: 'list', label: '要点列表', hint: '01 / 02 编号与细线分隔', make: () => ({ t: 'list', items: ['第一条核心要点。', '第二条核心要点。', '第三条核心要点。'] }) },
  { t: 'metrics', label: '核心数据', hint: '三列大字号数字指标', make: () => ({ t: 'metrics', items: [{ v: '48H', l: '持续时长' }, { v: '120+', l: '预计参与人数' }, { v: '0门槛', l: '欢迎跨专业加入' }] }) },
  { t: 'callout', label: '标注提示', hint: '左侧色条提示说明', make: () => ({ t: 'callout', title: '参与提示', x: '在这里补充报名须知、材料准备或交通指引。' }) },
  { t: 'gallery', label: '双图', hint: '微信安全 50:50 并排配图', make: () => ({ t: 'gallery', items: [{ src: '/brand/weekly_cover_art.jpg', caption: '左图说明' }, { src: '/brand/weekly_cover_art.jpg', caption: '右图说明' }] }) },
  { t: 'facts', label: '活动信息', hint: '60% 全宽色块（与海报同步）', make: () => ({ t: 'facts' }) },
  { t: 'people', label: '嘉宾', hint: '细线排布讲者名单（与海报同步）', make: () => ({ t: 'people' }) },
  { t: 'cta', label: '报名', hint: '30% 全宽色块 + 10% 标签 + 二维码', make: () => ({ t: 'cta' }) },
];

export const BLOCK_LABELS = Object.fromEntries([
  ...BLOCK_CATALOG.map((b) => [b.t, b.label]),
  ['h3', '小标题'],
  ['table', '表格'],
  ['image', '单图'],
  ['code', '代码块'],
  ['opening', '开篇色块'],
]);

export function blocksToMarkdown(blocks = []) {
  return blocks.map((b) => {
    switch (b.t) {
      case 'h2': return `## ${b.x}`;
      case 'h3': return `### ${b.x}`;
      case 'p': return b.x;
      case 'quote': return `> ${b.x}${b.by ? `\n> — ${b.by}` : ''}`;
      case 'list': return (b.items || []).map((it, i) => `${i + 1}. ${it}`).join('\n');
      case 'facts': return ':::facts';
      case 'people': return ':::people';
      case 'cta': return ':::cta';
      case 'metrics': return `:::metrics\n${(b.items || []).map((it) => `${it.v} | ${it.l}`).join('\n')}\n:::`;
      case 'callout': return `:::callout${b.title ? ` ${b.title}` : ''}\n${b.x}\n:::`;
      case 'gallery': return `:::gallery\n${(b.items || []).map((it) => `${it.src} | ${it.caption || ''}`).join('\n')}\n:::`;
      case 'image': return `![${b.caption || ''}](${b.src})`;
      case 'code': return `\`\`\`\n${b.x}\n\`\`\``;
      case 'table': {
        const hs = b.headers || [];
        const sep = hs.map(() => '---');
        return [
          `| ${hs.join(' | ')} |`,
          `| ${sep.join(' | ')} |`,
          ...(b.rows || []).map((r) => `| ${r.join(' | ')} |`),
        ].join('\n');
      }
      default: return '';
    }
  }).filter(Boolean).join('\n\n');
}

export function markdownToBlocks(md = '') {
  const lines = String(md).replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) { i += 1; continue; }

    // Single-line synced directives
    if (/^:::facts\s*$/i.test(t)) { out.push({ t: 'facts' }); i += 1; continue; }
    if (/^:::people\s*$/i.test(t)) { out.push({ t: 'people' }); i += 1; continue; }
    if (/^:::cta\s*$/i.test(t)) { out.push({ t: 'cta' }); i += 1; continue; }

    // Block directives: :::metrics, :::gallery, :::callout
    const dir = /^:::(metrics|gallery|callout)(?:\s+(.*))?$/i.exec(t);
    if (dir) {
      const kind = dir[1].toLowerCase();
      const title = (dir[2] || '').trim();
      const body = [];
      i += 1;
      while (i < lines.length && !/^:::\s*$/.test(lines[i].trim())) {
        body.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      if (kind === 'metrics') {
        const items = body.map((l) => l.trim()).filter(Boolean).map((l) => {
          const [v, ...rest] = l.split('|').map((s) => s.trim());
          return { v: v || '—', l: rest.join(' · ') };
        });
        if (items.length) out.push({ t: 'metrics', items });
      } else if (kind === 'gallery') {
        const items = body.map((l) => l.trim()).filter(Boolean).map((l) => {
          const [src, ...rest] = l.split('|').map((s) => s.trim());
          return { src, caption: rest.join(' · ') };
        }).filter((it) => it.src);
        if (items.length) out.push({ t: 'gallery', items });
      } else {
        out.push({ t: 'callout', title, x: body.join('\n').trim() });
      }
      continue;
    }

    // Fenced code block
    if (/^```/.test(t)) {
      const code = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        code.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      out.push({ t: 'code', x: code.join('\n') });
      continue;
    }

    // Headings
    if (/^##\s+/.test(t)) { out.push({ t: 'h2', x: t.replace(/^##\s+/, '').trim() }); i += 1; continue; }
    if (/^###\s+/.test(t)) { out.push({ t: 'h3', x: t.replace(/^###\s+/, '').trim() }); i += 1; continue; }

    // Standalone image
    const imgMatch = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(t);
    if (imgMatch) {
      out.push({ t: 'image', caption: imgMatch[1], src: imgMatch[2] });
      i += 1;
      continue;
    }

    // Quote block (supports optional trailing `> — author`)
    if (/^>\s?/.test(t)) {
      const q = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        q.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      let by = '';
      if (q.length > 1 && /^[—–-]\s*/.test(q[q.length - 1])) {
        by = q.pop().replace(/^[—–-]\s*/, '').trim();
      }
      out.push({ t: 'quote', x: q.join(' ').trim(), by });
      continue;
    }

    // GFM table
    if (t.includes('|') && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())) {
      const splitRow = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const headers = splitRow(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitRow(lines[i]));
        i += 1;
      }
      out.push({ t: 'table', headers, rows });
      continue;
    }

    // Ordered or unordered list
    if (/^(?:\d+\.\s+|[-*]\s+)/.test(t)) {
      const items = [];
      while (i < lines.length && /^(?:\d+\.\s+|[-*]\s+)/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^(?:\d+\.\s+|[-*]\s+)/, '').trim());
        i += 1;
      }
      out.push({ t: 'list', items });
      continue;
    }

    // Paragraph (join contiguous plain lines; always consume at least the current line so
    // incomplete syntax like `:::`, `:::gall`, or `![img` while typing can NEVER infinite-loop!)
    const para = [lines[i].trim()];
    i += 1;
    while (
      i < lines.length
      && lines[i].trim()
      && !/^(?:#{2,3}\s+|>\s?|:::(?:facts|people|cta|metrics|gallery|callout)\b|```|\d+\.\s+|[-*]\s+|!\[[^\]]*\]\([^)\s]+\)$)/.test(lines[i].trim())
    ) {
      para.push(lines[i].trim());
      i += 1;
    }
    out.push({ t: 'p', x: para.join(' ') });
  }

  return out;
}
