/** Local editorial helpers. No model, network or generated event facts. */
import { ensureBlockIds } from './blocks.js';

const pad = n => String(n).padStart(2, '0');
const clean = s => String(s || '').trim().replace(/^(?:@所有人|群公告|📅|📍|📣|⏰|🎤|🔔|🕒|🎯|🔥|✨|💡|🎉|🌟|📌|👤|🔗|👉|️|\s)+[：:\s]*/u, '');
const plain = s => String(s || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`=]/g, '').trim();
const datePattern = /(?<![\d.])(?:(\d{4})\s*[年./-]\s*)?(\d{1,2})\s*[月./-]\s*(\d{1,2})(?![\d.])\s*[日号]?/;
const clockPattern = /(?<!\d)([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d)(?:\s*[-—–~～至到]+\s*([01]?\d|2[0-3])[:：]([0-5]\d)(?!\d))?/;

export function weekdayFor(year, md) {
  const [m, d] = String(md).split('.').map(Number);
  const date = new Date(Date.UTC(Number(year), m - 1, d));
  return date.getUTCFullYear() === Number(year) && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
    ? '周' + '日一二三四五六'[date.getUTCDay()] : '';
}

function headlineFor(title) {
  const text = title.replace(/^【[^】]*】\s*/, '').slice(0, 48) || title.slice(0, 48);
  const parts = text.split(/[，,：:｜|！!？?、·—]+/).filter(Boolean);
  if (parts.length > 1) return parts.shift().trim() + '\n' + parts.join(' ').trim();
  const chars = Array.from(text);
  const mid = Math.ceil(chars.length / 2);
  const breaks = [...text.matchAll(/\s+|(?=如何|走进|从|到|与|和|的|公开课|工作坊|分享会|讲座)/g)].map(m => m.index).filter(Boolean);
  const at = breaks.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] || chars.slice(0, mid).join('').length;
  return [text.slice(0, at).trim(), text.slice(at).trim()].filter(Boolean).join('\n');
}

function focusWord(title) {
  const text = title.replace(/^【[^】]*】/, '').replace(/(公开课|分享会|讲座|预告|工作坊|沙龙|活动|报名|招募|交流会)+$/g, '');
  const token = text.match(/[A-Za-z0-9]{2,4}(?![A-Za-z0-9])/)?.[0] ||
    text.split(/[，,：:｜|！!？?、·—\s]+/).find(s => s.length >= 2) || title;
  return Array.from(token).slice(-4).join('');
}

function speakers(text) {
  return text.split(/[、；;]+/).map(entry => {
    const [name, ...role] = entry.trim().replace(/[）)]$/, '').split(/\s*[（(｜|，,：:·—]\s*|\s+-\s+|(?<=[\p{Script=Han}])\s+/u);
    return { name: name.trim(), role: role.join(' ').trim() };
  }).filter(p => p.name);
}

function metricItems(text) {
  const items = [];
  for (const part of text.split(/[、，,；;｜|]+/)) {
    const m = /^(.*?)(\d+(?:\.\d+)?[+%万千百]?(?:小时|分钟|天|人|位|场|组|元|名|个|[hH])?\+?)(.*)$/.exec(part.trim());
    if (!m) return [];
    items.push({ v: m[2], l: (m[1] + m[3]).replace(/[：:\s]/g, '') });
  }
  return items;
}

export function parseRawEventNotes(rawText, referenceYear = new Date().getFullYear()) {
  const lines = String(rawText || '').replace(/\r/g, '').replace(/【(时间|日期|地点|主讲人?|嘉宾|主题|活动主题|报名|亮点|议程)】\s*[：:]?/g, '\n$1：')
    .split(/\n|[ \t；;]+(?=(?:活动)?(?:日期|时间|地点|主讲人?|嘉宾|讲者|分享人|主题|报名方式|腾讯会议号)\s*[：:])/)
    .map(clean).filter(Boolean);
  let title = '', place = '', cta = '', kicker = '', hook = '', org = '', digest = '';
  const people = [], blocks = [];
  const date = { y: '', md: '', weekday: '', time: '' };
  const addItems = items => {
    if (blocks.at(-1)?.t !== 'list') blocks.push({ t: 'list', items: [] });
    blocks.at(-1).items.push(...items);
  };

  for (const line of lines) {
    let m;
    if ((m = /^(?:(?:活动|分享|讲座|课程)?(?:主题|标题|名称)\s*[：:]|#\s+)\s*(.+)/.exec(line))) {
      if (title) blocks.push({ t: 'p', x: title });
      title = m[1]; continue;
    }
    if ((m = /^(?:特邀|分享|主讲)?(?:主讲人?|嘉宾|讲者|分享人|分享者|讲师|主持人)\s*[：:]\s*(.+)/.exec(line))) {
      people.push(...speakers(m[1])); continue;
    }
    if ((m = /^(?:活动|上课|讲座|线下|线上)?(?:地址|地点|会场|教室|场地|会议室)\s*[：:]\s*(.+)/.exec(line))) {
      place = m[1]; continue;
    }
    if (/^(?:腾讯会议|会议号|线上会议)/.test(line)) {
      place = [place, line].filter(Boolean).join(' / '); continue;
    }
    if ((m = /^(?:主办方?|主办单位|机构)\s*[：:]\s*(.+)/.exec(line))) { org = m[1]; continue; }
    if ((m = /^(?:报名(?:方式|链接|入口)?|参与方式|入群|回放|行动号召)\s*[：:]\s*(.+)/.exec(line))) {
      cta = m[1]; continue;
    }
    if (/^(扫码|点击|长按|微信扫码).*(报名|参加|入群|进群|加群|领取|回放|预约|锁定|加入)/.test(line)) { cta = line; continue; }
    if ((m = /^(导语|简介|活动介绍|摘要|小标|系列)\s*[：:]\s*(.+)/.exec(line))) {
      if (m[1] === '摘要') digest = m[2];
      else if (['系列', '小标'].includes(m[1])) kicker = m[2];
      else hook = m[2];
      continue;
    }
    const dm = line.match(datePattern), tm = line.match(clockPattern);
    const isAgenda = /^(?:[-*•·]|[0-9]+[.、)）]\s)/.test(line);
    if (!isAgenda && (dm || tm) && !/^https?:/.test(line)) {
      if (dm && !date.md) {
        const y = dm[1] || String(referenceYear), md = pad(dm[2]) + '.' + pad(dm[3]);
        const weekday = weekdayFor(y, md);
        if (weekday) Object.assign(date, { y, md, weekday });
      }
      if (tm && !date.time) date.time = pad(tm[1]) + ':' + tm[2] + (tm[3] ? ' - ' + pad(tm[3]) + ':' + tm[4] : '');
      const rest = line.replace(datePattern, '').replace(clockPattern, '')
        .replace(/^(?:(?:活动|上课|讲座|举办)?(?:日期|时间)|晚上|下午|上午|中午|[（(]?(?:周|星期)[日天一二三四五六][）)]?|[，,：:\s])+/, '').trim();
      if (rest && !place && /[楼室馆厅]|腾讯会议/.test(rest)) { place = rest; continue; }
      if (!rest && (!dm || date.md)) continue;
    }
    if (!place && /^.{1,32}(?:楼|教室|报告厅|会议室|体育馆)\s*[\dA-Za-z-]*室?$/.test(line)) { place = line; continue; }
    if (!title && !blocks.length && /^【([^】]{2,40})】$/.test(line) && !/^【(?:时间|日期|地点|主讲人?|嘉宾|亮点|议程|流程|安排|大纲|收获|内容|看点)】$/.test(line)) {
      title = line.slice(1, -1).trim(); continue;
    }
    if ((m = /^(?:##+\s*|【([^】]+)】$|((?:活动|分享|课程)?(?:亮点|议程|流程|安排|大纲|收获|内容|看点))\s*[：:]?\s*)(.*)/.exec(line))) {
      const heading = m[1] || m[2] || m[3];
      if (heading) blocks.push({ t: 'h2', x: heading });
      if (m[2] && m[3]) addItems(m[3].split(/[；;、]/).map(s => s.trim()).filter(Boolean));
      continue;
    }
    if ((m = /^(?:[-*•·▪️✅]+|\d+[.、)）])\s*(.+)/.exec(line))) { addItems([m[1]]); continue; }
    if ((m = /^(?:>|金句[：:]|引用[：:]|[“「])\s*(.+?)[”」]?(?:\s*—+\s*(.+))?$/.exec(line))) {
      blocks.push({ t: 'quote', x: m[1], by: m[2] || '' }); continue;
    }
    if ((m = /^(温馨提示|提示|提醒|注意事项|注意|须知|报名须知)\s*[：:]\s*(.+)/.exec(line))) {
      blocks.push({ t: 'callout', title: m[1], x: m[2] }); continue;
    }
    if (/^(?:核心)?(?:数据|名额|指标|人数|限额|时长)[：:]|^\d+(?:人|名|场|小时|位|H)/.test(line)) {
      const items = metricItems(line.replace(/^(?:核心)?(?:数据|指标)[：:]/, ''));
      if (items.length) { blocks.push({ t: 'metrics', items }); continue; }
    }
    if (!title) title = line;
    else blocks.push({ t: 'p', x: line });
  }
  title ||= blocks.find(b => b.x)?.x || org || people[0]?.name || place || '';
  const tag = title.match(/^【(.+?)】\s*(.+)/);
  if (tag) { kicker ||= tag[1]; title = tag[2]; }
  kicker ||= title.match(/公开课|讲座|工作坊|沙龙|分享会|招新|赛事|展演|读书会/)?.[0] || '活动预告';
  hook ||= blocks.find(b => b.t === 'p')?.x || blocks.find(b => b.t === 'list')?.items[0] || title;
  const article = [...blocks];
  if (date.md || date.time || place) article.push({ t: 'facts' });
  if (people.length) article.push({ t: 'people' });
  if (cta) article.push({ t: 'cta' });
  if (!article.length && title) article.push({ t: 'p', x: title });
  return {
    title: title.slice(0, 160), headline: headlineFor(title), keyword: focusWord(title), kicker: kicker.slice(0, 60),
    hook: hook.slice(0, 300), digest: (digest || plain(hook)).slice(0, 80),
    date, place, people, cta, ctaType: /入群|进群|加群/.test(cta) ? 'group' : /回放/.test(cta) ? 'replay' : cta ? 'signup' : 'none',
    ...(org ? { org } : {}), article: ensureBlockIds(article),
  };
}

function joinTitleLines(s = '') {
  return String(s || '')
    .replace(/([A-Za-z0-9])\s*\n\s*/g, '$1 ')
    .replace(/\s*\n\s*([A-Za-z0-9])/g, ' $1')
    .replace(/\n+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function concisePlace(place = '') {
  const s = String(place || '').trim();
  if (!s) return '';
  if (/^腾讯会议/.test(s)) return '腾讯会议';
  if (/^(Zoom|飞书会议|线上)/.test(s)) return s.split(/[\s·｜|：:]/)[0];
  const head = s.split(/[·｜|（(]/)[0].trim();
  return head.length <= 10 ? head : head.slice(0, 8);
}

function concisePhrase(raw = '', maxLen = 16) {
  const s = plain(raw);
  if (!s) return '';
  // Split at natural Chinese clause delimiters instead of chopping mid-word!
  const firstClause = s.split(/[：:。！？!?；;\n]/).map(x => x.trim()).find(Boolean) || s;
  if (Array.from(firstClause).length <= maxLen) return firstClause;
  const sub = firstClause.split(/[，,、]/).map(x => x.trim()).find(Boolean) || firstClause;
  if (Array.from(sub).length <= maxLen) return sub;
  return Array.from(sub).slice(0, maxLen).join('');
}

export function generateTitleCandidates(w) {
  const topic = plain(joinTitleLines(w.headline) || w.title || w.keyword || w.kicker || w.org);
  const shortPlace = concisePlace(w.place);
  const fact = [w.date?.md, shortPlace || w.people?.[0]?.name || w.org].filter(Boolean).join(' · ');
  const rawBenefit = w.article?.find(b => b.t === 'list')?.items?.[0]
    || w.article?.find(b => b.t === 'h2')?.x
    || w.hook || w.digest || w.keyword || w.kicker;
  const benefit = concisePhrase(rawBenefit, 16);
  const lead = w.people?.[0]?.name;
  return [
    { type: '信息直给型', title: [fact, topic].filter(Boolean).join('｜') },
    { type: '悬念钩子型', title: lead ? `${lead}会怎样解读「${topic}」？` : `「${topic}」有哪些容易忽略的细节？` },
    { type: '收获利益点型', title: benefit && benefit !== topic ? `${topic}｜带你拆解${benefit}` : `读懂「${topic}」的关键要点` },
  ];
}

/** Keep the original ID on the first half. The editor assigns a fresh sibling ID on adoption. */
export function splitParagraph(block) {
  const text = block.x || '';
  const middle = text.length / 2;
  const nearest = re => [...text.matchAll(re)].map(m => m.index + m[0].length)
    .filter(i => text.slice(0, i).trim() && text.slice(i).trim())
    .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
  const at = nearest(/[。！？!?][”」）]?/g) || nearest(/[；;，,\s]/g) ||
    Array.from(text).slice(0, Math.ceil(Array.from(text).length / 2)).join('').length;
  return [{ ...block, x: text.slice(0, at).trimEnd() }, { t: 'p', x: text.slice(at).trimStart() }];
}

export function editorialText(b) {
  if (b.t === 'list') return b.items.join('\n');
  if (b.t === 'metrics') return b.items.map(i => i.v + ' ' + i.l).join('\n');
  if (b.t === 'table') return [b.headers, ...b.rows].map(row => row.join(' / ')).join('\n');
  if (b.t === 'gallery') return b.items.map(i => i.caption || '').join('\n');
  return [b.title, b.x, b.by, b.caption].filter(Boolean).join('\n');
}

export function generateBlockRefinements(block) {
  const before = editorialText(block);
  const options = [];
  const offer = (label, blocks) => {
    const after = blocks.map(editorialText).join('\n\n');
    if (after && after !== before && !options.some(o => o.after === after)) options.push({
      label, blocks, before, after, beforeCount: Array.from(before).length, afterCount: Array.from(after).length,
    });
  };
  if (block.t === 'p' && before.length > 110) offer('拆为两段', splitParagraph(block));
  if (block.t === 'p' && !/\]\(/.test(before)) {
    const items = before.split(/[；;，,、]\s*/).map(x => x.trim()).filter(Boolean);
    if (items.length >= 3) offer('改为要点列表', [{ id: block.id, t: 'list', items }]);
  }
  const tighten = s => s.trim().replace(/[ \t]+/g, ' ').replace(/众所周知[，,]?|大家都知道[，,]?|非常非常|总而言之[，,]?|值得一提的是[，,]?|可以说是|进行一个|其实呢|在这里我们将会/g, '')
    .replace(/我们将会/g, '我们将').replace(/本次活动将会/g, '本次活动将');
  const refined = structuredClone(block);
  if (block.t === 'code') refined.x = block.x.trimEnd().replace(/[ \t]+$/gm, '');
  else if (typeof block.x === 'string') refined.x = tighten(block.x);
  else if (block.t === 'list') refined.items = block.items.map(tighten);
  else if (block.t === 'image') refined.caption = tighten(block.caption || '');
  else if (block.t === 'gallery') refined.items.forEach(i => { i.caption = tighten(i.caption || ''); });
  else if (block.t === 'metrics') refined.items.forEach(i => { i.l = tighten(i.l); });
  else if (block.t === 'table') refined.rows = refined.rows.map(row => row.map(tighten));
  offer('去掉套话与多余空格', [refined]);
  if (['p', 'quote', 'callout', 'list'].includes(block.t)) {
    const first = block.x || block.items?.[0] || '';
    const key = first.match(/^[^。！？，,；;：:\n*`=\[\]]{2,24}(?=[。！？，,；;：:\n]|$)/)?.[0];
    if (key) {
      const b = structuredClone(block);
      if (b.x) b.x = '==' + key + '==' + first.slice(key.length);
      else b.items[0] = '==' + key + '==' + first.slice(key.length);
      offer('突出首个要点', [b]);
    }
  }
  if (!options.length && block.t === 'p' && before) offer('改为提示卡', [{ ...block, t: 'callout', title: '提示' }]);
  if (['h2', 'h3'].includes(block.t)) {
    const short = block.x.replace(/[。！：:]$/, '').replace(/^(?:关于|浅谈|一起来看看)/, '');
    if (short) offer('精简标题', [{ ...block, x: short }]);
    if (!options.length && short) offer('改为设问标题', [{ ...block, x: short.replace(/[？?]$/, '') + '，关键在哪里？' }]);
  }
  return options.slice(0, 2);
}
