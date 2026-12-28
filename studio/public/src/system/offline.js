import { POSTER_FONT_FACES_CSS, POSTER_FONT_FILES, VOICES } from './posters.js';

/** Embed the four small Latin faces and only the active Chinese display face. */
export function inlinePosterFonts(html, voice, dataUri) {
  const rules = POSTER_FONT_FACES_CSS.split('\n');
  const css = POSTER_FONT_FILES.map((font, i) => {
    if (!font.inline && font.id !== VOICES[voice]?.fontId) return '';
    const uri = dataUri(font);
    if (!uri?.startsWith('data:font/woff2;base64,')) throw new Error(`缺少字库 ${font.family}`);
    return rules[i].replace(font.url, uri);
  }).join('\n');
  return html.replace(POSTER_FONT_FACES_CSS, css);
}

function safeJsonForScript(val) {
  return JSON.stringify(val)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function buildCopyHelperHtml(scene, articleHtml, plainText) {
  const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const [mm, dd] = String(scene.date?.md || '01.01').split('.');
  const dateLabel = scene.date?.md ? `${scene.date.y ? esc(scene.date.y) + '年' : ''}${Number(mm)}月${Number(dd)}日` : '';
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>复制到公众号 · ${esc(scene.title)}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#F4F4F2;color:#141416;font:14px/1.5 -apple-system,'PingFang SC',sans-serif;padding:28px 16px 80px;display:flex;flex-direction:column;align-items:center;gap:18px}
    .bar{width:390px;max-width:100%;display:flex;gap:8px;justify-content:space-between;align-items:center}
    button{cursor:pointer;border:0;border-radius:6px;height:36px;padding:0 14px;font:600 13px -apple-system,'PingFang SC',sans-serif}
    .solid{background:#141416;color:#fff;flex:1}.ghost{background:#fff;color:#141416;border:1px solid rgba(20,20,22,.18)}
    .status{width:390px;max-width:100%;font-size:12px;color:#55555C;min-height:18px}
    .phone{width:390px;max-width:100%;background:#fff;box-shadow:0 0 0 1px rgba(20,20,22,.09),0 24px 60px -30px rgba(20,20,22,.35)}
    .wx-head{padding:26px 22px 18px}.wx-head h1{font:600 22px/1.42 -apple-system,'PingFang SC',sans-serif;color:#191919}
    .wx-head p{margin-top:12px;font-size:14px;color:#576B95;display:flex;gap:10px}.wx-date{color:#B2B2B2}
  </style>
</head>
<body>
  <div class="bar">
    <button class="ghost" id="btnTitle">复制标题</button>
    <button class="solid" id="btnCopy">一键复制到公众号后台</button>
  </div>
  <div class="status" id="status">打开即可离线使用：点击上方按钮，直接粘贴至 mp.weixin.qq.com 编辑器。</div>
  <article class="phone">
    <header class="wx-head">
      <h1>${esc(scene.title)}</h1>
      <p><span>${esc(scene.org)}</span><span class="wx-date">${dateLabel}</span></p>
    </header>
    <div id="wxBody">${articleHtml}</div>
  </article>
  <script>
    const TITLE = ${safeJsonForScript(scene.title || '')};
    const HTML = ${safeJsonForScript(articleHtml)};
    const PLAIN = ${safeJsonForScript(plainText)};
    const say = (m) => document.getElementById('status').textContent = m;
    document.getElementById('btnTitle').onclick = async () => {
      try {
        await navigator.clipboard.writeText(TITLE);
        say('✓ 已复制公众号标题');
      } catch {
        say('无法访问剪贴板，请直接选中页面顶部标题复制');
      }
    };
    document.getElementById('btnCopy').onclick = async () => {
      try {
        if (navigator.clipboard && window.ClipboardItem) {
          await navigator.clipboard.write([new ClipboardItem({
            'text/html': new Blob([HTML], { type: 'text/html' }),
            'text/plain': new Blob([PLAIN], { type: 'text/plain' }),
          })]);
          say('✓ 已复制富文本到剪贴板，请直接前往微信公众号后台粘贴（Cmd/Ctrl+V）');
          return;
        }
      } catch {}
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('wxBody'));
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(range);
      const ok = document.execCommand('copy');
      if (ok) sel.removeAllRanges();
      say(ok ? '✓ 已通过选区复制到剪贴板，请前往公众号后台粘贴' : '浏览器拦截了自动复制，已选中正文，请按 Cmd/Ctrl+C 复制');
    };
  </script>
</body>
</html>`;
}
