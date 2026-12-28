/**
 * Duplex · Structured block catalog, stable IDs & bidirectional Markdown bridge
 *
 * Keeps Writing Room's in-place visual editing and Markdown source pasting 100% unified:
 *   blocksToMarkdown(blocks)  <->  markdownToBlocks(md, prevBlocks)
 */

let _seq = 1;
export function makeBlockId(prefix = 'b') {
  return `${prefix}${Date.now().toString(36).slice(-4)}${(_seq++).toString(36).padStart(2, '0')}`;
}

export function ensureBlockIds(blocks = []) {
  const used = new Set();
  return (blocks || []).map((b, idx) => {
    const next = { ...b };
    let id = typeof next.id === 'string' && next.id.trim() ? next.id.trim() : `b${String(idx + 1).padStart(2, '0')}`;
    while (used.has(id)) id = `${id}_${(_seq++).toString(36)}`;
    used.add(id);
    next.id = id;
    return next;
  });
}

export const BLOCK_CATALOG = [
  { t: 'p', group: 'text', icon: '¶', label: '正文段落', hint: '支持加粗、高亮、外链尾注', make: () => ({ id: makeBlockId(), t: 'p', x: '' }) },
  { t: 'h2', group: 'text', icon: 'H2', label: '章节标题', hint: '随推文版式自动生成章节样式', make: () => ({ id: makeBlockId(), t: 'h2', x: '新章节标题' }) },
  { t: 'h3', group: 'text', icon: 'H3', label: '小节标题', hint: '次级小标，梳理逻辑层次', make: () => ({ id: makeBlockId(), t: 'h3', x: '小节标题' }) },
  { t: 'quote', group: 'text', icon: '“', label: '金句引文', hint: '醒目引用与出处署名', make: () => ({ id: makeBlockId(), t: 'quote', x: '写一句值得读者停下来细读的判断。', by: '' }) },
  { t: 'list', group: 'text', icon: '01', label: '要点列表', hint: '编号或议程要点', make: () => ({ id: makeBlockId(), t: 'list', items: ['第一条核心要点。', '第二条核心要点。'] }) },
  { t: 'callout', group: 'data', icon: '!', label: '标注提示', hint: '须知、提醒或补充说明', make: () => ({ id: makeBlockId(), t: 'callout', title: '参与提示', x: '在这里补充报名须知、设备准备或交通指引。' }) },
  { t: 'metrics', group: 'data', icon: '#', label: '核心数据', hint: '大字号指标卡片（超 3 项自动换行）', make: () => ({ id: makeBlockId(), t: 'metrics', items: [{ v: '48H', l: '持续时长' }, { v: '120+', l: '预计参与人数' }, { v: '0门槛', l: '欢迎跨专业加入' }] }) },
  { t: 'table', group: 'data', icon: '⊞', label: '议程表格', hint: '微信安全流式数据/日程表', make: () => ({ id: makeBlockId(), t: 'table', headers: ['时段', '环节', '说明'], rows: [['19:30', '主题分享', '实战架构拆解'], ['20:40', '现场问答', '开放交流与答疑']] }) },
  { t: 'image', group: 'media', icon: '▣', label: '单图配图', hint: '支持本地上传或粘贴，自带图注', make: () => ({ id: makeBlockId(), t: 'image', src: '', caption: '' }) },
  { t: 'gallery', group: 'media', icon: '◫', label: '双图组图', hint: '微信安全并排或交替画廊', make: () => ({ id: makeBlockId(), t: 'gallery', items: [{ src: '', caption: '图 1 说明' }, { src: '', caption: '图 2 说明' }] }) },
  { t: 'code', group: 'data', icon: '</>', label: '代码 / 命令', hint: '等宽代码块，适合技术文章', make: () => ({ id: makeBlockId(), t: 'code', x: 'npx duplex-editorial --brief event.md' }) },
  { t: 'facts', group: 'sync', icon: '◷', label: '活动信息', hint: '日期/时间/地点（与海报同步）', make: () => ({ id: makeBlockId(), t: 'facts' }) },
  { t: 'people', group: 'sync', icon: '◎', label: '嘉宾名单', hint: '讲者/领读/团队（与海报同步）', make: () => ({ id: makeBlockId(), t: 'people' }) },
  { t: 'cta', group: 'sync', icon: '▣', label: '行动结尾', hint: '报名/入群/资料与二维码（与海报同步）', make: () => ({ id: makeBlockId(), t: 'cta' }) },
];

export const SYNCED_BLOCK_TYPES = new Set(['facts', 'people', 'cta']);
export const CONVERTIBLE_TYPES = ['p', 'h2', 'h3', 'quote', 'list', 'callout', 'code'];

export const BLOCK_LABELS = Object.fromEntries([
  ...BLOCK_CATALOG.map((b) => [b.t, b.label]),
  ['opening', '开篇导语'],
]);

/** Convert between text-like blocks cleanly without losing the author's wording. */
export function convertBlock(block, targetType) {
  if (!block || block.t === targetType) return block;
  const id = block.id || makeBlockId();
  const extractText = (b) => {
    if (typeof b.x === 'string') return b.x;
    if (Array.isArray(b.items)) {
      return b.items.map((it) => (typeof it === 'string' ? it : `${it.v || ''} ${it.l || ''}`.trim())).join('\n');
    }
    return '';
  };
  const text = extractText(block).trim();
  switch (targetType) {
    case 'p':
      return { id, t: 'p', x: text.replace(/\n+/g, ' ') };
    case 'h2':
      return { id, t: 'h2', x: text.replace(/\n+/g, ' ').replace(/\*\*|==|`/g, '').slice(0, 60) };
    case 'h3':
      return { id, t: 'h3', x: text.replace(/\n+/g, ' ').replace(/\*\*|==|`/g, '').slice(0, 60) };
    case 'quote':
      return { id, t: 'quote', x: text.replace(/\n+/g, ' '), by: block.by || '' };
    case 'list': {
      const items = text ? text.split(/\n|(?<=[。！？；])\s*/).map((s) => s.trim()).filter(Boolean) : ['要点一'];
      return { id, t: 'list', items: items.length ? items : ['要点一'] };
    }
    case 'callout':
      return { id, t: 'callout', title: block.title || '提示', x: text };
    case 'code':
      return { id, t: 'code', x: text };
    default:
      return block;
  }
}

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
      case 'gallery': return `:::gallery\n${(b.items || []).map((it) => `${it.src || ''} | ${it.caption || ''}`).join('\n')}\n:::`;
      case 'image': return `![${b.caption || ''}](${b.src || ''})`;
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
  }).filter((s) => s !== undefined && s !== null && s !== '').join('\n\n');
}

export function markdownToBlocks(md = '', prevBlocks = []) {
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
        }).filter((it) => it.src || it.caption);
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

    // Standalone image (also permits empty src so incomplete placeholders survive round-trip)
    const imgMatch = /^!\[([^\]]*)\]\(([^)\s]*)\)$/.exec(t);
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

    // Paragraph (always consumes lines[i] first so incomplete syntax never infinite-loops)
    const para = [lines[i].trim()];
    i += 1;
    while (
      i < lines.length
      && lines[i].trim()
      && !/^(?:#{2,3}\s+|>\s?|:::(?:facts|people|cta|metrics|gallery|callout)\b|```|\d+\.\s+|[-*]\s+|!\[[^\]]*\]\([^)\s]*\)$)/.test(lines[i].trim())
    ) {
      para.push(lines[i].trim());
      i += 1;
    }
    out.push({ t: 'p', x: para.join(' ') });
  }

  // Preserve stable IDs from prevBlocks by matching type+position when round-tripping Markdown
  const usedPrev = new Set();
  const mapped = out.map((blk, idx) => {
    const samePos = prevBlocks[idx];
    if (samePos && samePos.id && samePos.t === blk.t && !usedPrev.has(samePos.id)) {
      usedPrev.add(samePos.id);
      return { id: samePos.id, ...blk };
    }
    const match = prevBlocks.find((p) => p && p.id && p.t === blk.t && !usedPrev.has(p.id));
    if (match) {
      usedPrev.add(match.id);
      return { id: match.id, ...blk };
    }
    return blk;
  });

  return ensureBlockIds(mapped);
}
