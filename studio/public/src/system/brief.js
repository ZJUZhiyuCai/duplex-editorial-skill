import { blocksToMarkdown, markdownToBlocks } from './blocks.js';

function parseScalar(val) {
  const s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    if (s.startsWith('"')) {
      try { return JSON.parse(s); } catch { /* allow unescaped quotes in YAML */ }
    }
    return s.slice(1, -1).replace(/\\n/g, '\n');
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
  return s.replace(/\\n/g, '\n');
}

function parseFrontmatter(raw) {
  const normalized = String(raw).replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!m) return { meta: {}, body: normalized };
  const lines = m[1].split('\n');
  const meta = Object.create(null);
  let currentListKey = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    // List item under current key (e.g. `people:` -> `- 姓名 | 身份`)
    const li = /^\s*-\s+(.*)$/.exec(line);
    if (li && currentListKey) {
      meta[currentListKey].push(parseScalar(li[1]));
      continue;
    }
    const kv = /^([a-zA-Z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1].trim();
    const rest = kv[2].trim();
    if (!rest) {
      meta[key] = [];
      currentListKey = key;
    } else {
      currentListKey = null;
      meta[key] = ['date', 'date.md'].includes(key) && /^[0-9.]+$/.test(rest) ? rest : parseScalar(rest);
    }
  }
  return { meta, body: m[2] };
}

function normalizePeople(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    if (typeof item === 'string') {
      const [name, ...rest] = item.split('|').map((s) => s.trim());
      return { name: name || '主讲人', role: rest.join(' · ') };
    }
    return { name: String(item?.name || ''), role: String(item?.role || '') };
  }).filter((p) => p.name);
}

function normalizeDate(meta) {
  if (meta.date && typeof meta.date === 'object') {
    return {
      y: String(meta.date.y ?? ''),
      md: String(meta.date.md ?? ''),
      weekday: String(meta.date.weekday || ''),
      time: String(meta.date.time || ''),
    };
  }
  return {
    y: String(meta.year ?? meta['date.y'] ?? ''),
    md: String(meta.date ?? meta['date.md'] ?? ''),
    weekday: String(meta.weekday || meta['date.weekday'] || ''),
    time: String(meta.time || meta['date.time'] || ''),
  };
}

export function parseBriefText(rawText, ext) {
  let data;
  if (ext === '.json') {
    const parsed = JSON.parse(rawText);
    data = parsed?.working || parsed;
    if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('活动稿须为 JSON 对象');
    if (typeof data.markdown === 'string' && !Array.isArray(data.article)) {
      data.article = markdownToBlocks(data.markdown);
    }
  } else {
    const { meta, body } = parseFrontmatter(rawText);
    const heading = /^#\s+([^\n]+)\n?/.exec(body.trimStart());
    data = {
      id: meta.id,
      label: meta.label,
      org: meta.org,
      orgEn: meta.orgEn,
      logo: meta.logo,
      qr: meta.qr,
      kicker: meta.kicker,
      series: meta.series,
      headline: meta.headline,
      keyword: meta.keyword,
      title: meta.title || heading?.[1],
      hook: meta.hook,
      digest: meta.digest,
      articleStyle: meta.articleStyle || meta.article_style,
      ctaType: meta.ctaType || meta.cta_type,
      date: normalizeDate(meta),
      place: meta.place,
      people: normalizePeople(meta.people),
      cta: meta.cta,
      kit: {
        ...(meta.c60 ? { c60: String(meta.c60).toUpperCase() } : {}),
        ...(meta.c30 ? { c30: String(meta.c30).toUpperCase() } : {}),
        ...(meta.c10 ? { c10: String(meta.c10).toUpperCase() } : {}),
        ...(meta.grammar ? { grammar: String(meta.grammar) } : {}),
        ...(meta.voice ? { voice: String(meta.voice) } : {}),
        ...(meta.seed !== undefined ? { seed: Number(meta.seed) } : {}),
      },
      article: markdownToBlocks(heading ? body.trimStart().slice(heading[0].length) : body),
    };
  }

  return { ...data, date: normalizeDate(data), people: normalizePeople(data.people) };
}

export function briefToMarkdown(working) {
  const { article, kit, date, people, typography, variants, ...fields } = working;
  const meta = { ...fields, ...kit, year: date.y, date: date.md, weekday: date.weekday, time: date.time };
  const lines = Object.entries(meta).map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
  lines.push('people:', ...people.map(p => '  - ' + JSON.stringify(p.name + ' | ' + p.role)));
  return ['---', ...lines, '---', '', blocksToMarkdown(article), ''].join('\n');
}
