#!/usr/bin/env python3
"""
Duplex Editorial Skill — Single-Session Batch Renderer
Runs our exact Duplex browser ES modules inside one headless Chromium instance to:
  1. Analyse arbitrary Logo silhouettes (preserving white cutouts, extracting seed colour & grammar)
  2. Synthesise OKLCH 60-30-10 tokens & Lift Meter score
  3. Rasterise single-colour Logo + opaque-c30 opening motif strip into 2x WeChat-safe PNGs
  4. Compile pure inline WeChat HTML + audit checks
  5. Render 4 HD 2x poster PNGs (9:16, 3:4, 1:1, 2.35:1) + 390px WeChat article visual proof PNG
"""

import json
import os
import shutil
import sys
from playwright.sync_api import sync_playwright


def resolve_chrome():
    candidates = [
        os.environ.get("CHROME_BIN", ""),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        shutil.which("google-chrome") or "",
        shutil.which("google-chrome-stable") or "",
        shutil.which("chromium") or "",
        shutil.which("chromium-browser") or "",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    ]
    for path in candidates:
        if path and os.path.exists(path):
            return path
    return None


BUILD_JS = """async (cfg) => {
  const { proposals, tokens, lift } = await import('/src/system/color.js');
  const { analyzeLogo, tintLogo, rasterizeSvgToPng, GRAMMARS } = await import('/src/system/motif.js');
  const { FORMATS, buildPosterExportHtml, variantName } = await import('/src/system/posters.js');
  const { compileArticle, buildOpeningStripSvg, getOpeningLogoColor, getOpeningStripSpec, normalizeArticleStyle } = await import('/src/system/article.js');

  async function toDataUri(url) {
    if (!url || /^data:/i.test(url)) return url;
    const res = await fetch(url);
    if (!res.ok) return url;
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onloadend = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  const scene = structuredClone(cfg.scene);
  const opts = cfg.options || {};

  // 1. Analyse Logo DNA (silhouette alpha mask + seed colour + contour grammar)
  const logo = await analyzeLogo(scene.logo).then((r) => ({ ...r, src: scene.logo })).catch(() => ({ src: scene.logo }));

  // 2. Resolve 60-30-10 kit
  const seedHex = logo.seedHex || scene.kit?.c30 || '#0B2A5B';
  const allProps = proposals(seedHex);
  const bestProp = [...allProps].sort((a, b) => b.lift.score - a.lift.score)[0];

  let c60 = scene.kit?.c60;
  let c30 = scene.kit?.c30;
  let c10 = scene.kit?.c10;

  if (opts.colors && opts.colors.length === 3) {
    [c60, c30, c10] = opts.colors;
  } else if (opts.proposal && opts.proposal !== 'auto') {
    const picked = allProps.find((p) => p.id === opts.proposal) || bestProp;
    c60 = picked.c60; c30 = picked.c30; c10 = picked.c10;
  } else if (!c60 || !c30 || !c10) {
    c60 = bestProp.c60; c30 = bestProp.c30; c10 = bestProp.c10;
  }

  let grammar = scene.kit?.grammar;
  if (opts.grammar && opts.grammar !== 'auto') {
    grammar = opts.grammar;
  } else if (!grammar || opts.grammar === 'auto') {
    grammar = logo.grammar || 'arc';
  }
  if (!GRAMMARS.some((g) => g.id === grammar)) grammar = 'arc';

  const voice = opts.voice || scene.kit?.voice || 'swiss';
  const seed = Number.isFinite(opts.seed) ? opts.seed : (scene.kit?.seed ?? 11);
  const kit = { c60, c30, c10, grammar, voice, seed };
  const t = tokens(kit);
  const liftInfo = lift(kit);

  // 3. Prepare WeChat PNG assets (Logo + opaque-ground motif strip + QR + body photos)
  const articleStyle = normalizeArticleStyle(opts.articleStyle || scene.articleStyle || 'feature');
  const logoColor = getOpeningLogoColor(articleStyle, t);
  const logoImg = logo.maskUrl ? await tintLogo(logo.maskUrl, logoColor, 44) : null;
  const stripSpec = getOpeningStripSpec(articleStyle, t);
  const stripSvg = buildOpeningStripSvg(t, kit, articleStyle);
  const stripImg = await rasterizeSvgToPng(stripSvg, stripSpec.pxW, stripSpec.pxH, stripSpec.bg);

  if (scene.qr && !/^data:/i.test(scene.qr)) scene.qr = await toDataUri(scene.qr);
  for (const b of scene.article || []) {
    if (b.t === 'image' && b.src && !/^data:/i.test(b.src)) b.src = await toDataUri(b.src);
    if (b.t === 'gallery' && Array.isArray(b.items)) {
      for (const it of b.items) {
        if (it.src && !/^data:/i.test(it.src)) it.src = await toDataUri(it.src);
      }
    }
  }

  const compiled = compileArticle(scene, t, kit, {
    articleStyle,
    size: opts.size || 16,
    lh: opts.lh || 1.85,
    logoImg,
    stripImg,
    forExport: true,
  });

  // 4. Build standalone HTML for all 4 poster formats
  const variants = opts.variants || [0, 0, 0, 0];
  const posters = FORMATS.map((f, idx) => {
    const v = Number(variants[idx] || 0);
    return {
      id: f.id,
      name: f.name,
      ratio: f.ratio,
      w: f.w,
      h: f.h,
      scale: f.scale,
      out: f.out,
      variant: v,
      variantName: variantName(f.id, v),
      html: buildPosterExportHtml(f.id, v, scene, t, kit, logo),
    };
  });

  return {
    kit,
    tokens: t,
    lift: liftInfo,
    logoAnalysis: {
      seedHex: logo.seedHex || null,
      detectedGrammar: logo.grammar || null,
      aspect: logo.aspect ? Number(logo.aspect.toFixed(2)) : null,
      metrics: logo.metrics || null,
    },
    article: {
      html: compiled.html,
      plainText: compiled.plainText,
      checks: compiled.checks,
      images: compiled.images,
      h2Count: compiled.h2.length,
      footnoteCount: compiled.footnotes.length,
    },
    posters,
  };
}"""


def main():
    payload = json.loads(sys.stdin.read())
    base_url = payload["baseUrl"]
    out_dir = payload["outDir"]
    render_pngs = payload.get("renderPngs", True)

    posters_dir = os.path.join(out_dir, "posters")
    wechat_dir = os.path.join(out_dir, "wechat")
    os.makedirs(posters_dir, exist_ok=True)
    os.makedirs(wechat_dir, exist_ok=True)

    chrome_path = resolve_chrome()
    with sync_playwright() as p:
        launch_kwargs = {"headless": True}
        if chrome_path:
            launch_kwargs["executable_path"] = chrome_path
        browser = p.chromium.launch(**launch_kwargs)

        # Enforce strict local-only network isolation across ALL contexts (Phase 1 & Phase 2)
        def isolate(route):
            url = route.request.url
            if url.startswith(base_url) or url.startswith("data:") or url.startswith("about:"):
                route.continue_()
            else:
                route.abort()

        # 1. Execute core Duplex ES modules on localhost harness page
        ctx = browser.new_context(viewport={"width": 900, "height": 900})
        ctx.route("**/*", isolate)
        page = ctx.new_page()
        page.goto(f"{base_url}/", wait_until="networkidle")
        result = page.evaluate(BUILD_JS, {"scene": payload["scene"], "options": payload.get("options", {})})
        page.close()
        ctx.close()

        # 2. Render 4 HD 2x poster PNGs + 390px WeChat article screenshot in the SAME browser session
        if render_pngs:

            for idx, poster in enumerate(result["posters"], start=1):
                dims = poster["out"].replace("×", "x")
                fname = f"{idx:02d}_{poster['id']}_{poster['ratio'].replace(':', 'x').replace('.', '')}_{dims}.png"
                png_path = os.path.join(posters_dir, fname)
                rctx = browser.new_context(
                    viewport={"width": poster["w"], "height": poster["h"]},
                    device_scale_factor=poster["scale"],
                    java_script_enabled=False,
                )
                rctx.route("**/*", isolate)
                rp = rctx.new_page()
                injected = poster["html"].replace("<head>", f'<head><base href="{base_url}/" />', 1)
                rp.set_content(injected, wait_until="networkidle")
                rp.evaluate("() => document.fonts.ready")
                rp.evaluate(
                    """() => Promise.all(Array.from(document.images).map(img =>
                        img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; })
                    ))"""
                )
                rp.screenshot(path=png_path, full_page=False, type="png")
                rp.close()
                rctx.close()
                poster["pngFile"] = f"posters/{fname}"

            # Render 390px WeChat visual proof screenshot (title + org + date + compiled inline article)
            sc = payload["scene"]
            md_parts = str(sc.get("date", {}).get("md", "01.01")).split(".")
            mm = int(md_parts[0]) if len(md_parts) > 0 and md_parts[0].isdigit() else 1
            dd = int(md_parts[1]) if len(md_parts) > 1 and md_parts[1].isdigit() else 1
            wx_date = f"{sc.get('date', {}).get('y', '2027')}年{mm}月{dd}日"
            esc = lambda s: str(s or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            wx_doc = f"""<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8" /><base href="{base_url}/" />
            <style>*{{box-sizing:border-box;margin:0;padding:0}}body{{width:390px;background:#fff;font-family:-apple-system,'PingFang SC','Hiragino Sans GB',sans-serif;-webkit-font-smoothing:antialiased}}
            .wx-head{{padding:26px 22px 18px;background:#fff}}.wx-head h1{{font:600 22px/1.42 -apple-system,'PingFang SC',sans-serif;color:#191919;text-wrap:pretty}}
            .wx-head p{{margin-top:12px;font-size:14px;color:#576B95;display:flex;gap:10px}}.wx-date{{color:#B2B2B2}}</style></head>
            <body><header class="wx-head"><h1>{esc(sc.get('title'))}</h1><p><span>{esc(sc.get('org'))}</span><span class="wx-date">{wx_date}</span></p></header>{result['article']['html']}</body></html>"""
            wctx = browser.new_context(viewport={"width": 390, "height": 900}, device_scale_factor=2, java_script_enabled=False)
            wctx.route("**/*", isolate)
            wp = wctx.new_page()
            wp.set_content(wx_doc, wait_until="networkidle")
            wp.evaluate("() => document.fonts.ready")
            wp.evaluate(
                """() => Promise.all(Array.from(document.images).map(img =>
                    img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; })
                ))"""
            )
            full_h = wp.evaluate("() => Math.ceil(document.documentElement.scrollHeight)")
            wp.set_viewport_size({"width": 390, "height": max(320, min(16000, full_h))})
            wx_png = os.path.join(wechat_dir, "wechat_preview_390@2x.png")
            wp.screenshot(path=wx_png, full_page=True, type="png")
            wp.close()
            wctx.close()
            result["article"]["previewPng"] = "wechat/wechat_preview_390@2x.png"

        browser.close()

    sys.stdout.write(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
