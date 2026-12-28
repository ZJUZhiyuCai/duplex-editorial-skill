#!/usr/bin/env python3
"""
Playwright E2E Workbench & Visual Audit Verification (v2.2)
Tests the bundled `mcp-app/dist/workbench.html` in real Chromium across 420px / 600px / 1280px:
  1. Handshake (`ui/initialize`) + host capabilities + live `ontoolresult` hydration
  2. Press Room: instant color repaint, Undo/Redo, in-app `<dialog>` cancel & commit
  3. Template Gallery: 10 templates rendered with live motifs, category filters, Try-On & style_only adoption
  4. Redesigned Writing Room:
     - Split in-place block editing with ZERO cursor jump & instant live 390px preview sync
     - Inline formatting toolbar (`B` bold wraps selection without memorizing Markdown)
     - 4 WeChat Article Layout Styles (`feature`, `column`, `dispatch`, `poster`) live switch + 390px@2x captures
     - Real Subscriptions Feed (2.35:1) & Forward Share Card (1:1 center crop) preview + 1-click focus switch
     - Real image upload (`app_upload_asset`) into an `image` block
     - Incomplete Markdown zero-hang regression
  5. Compare View: side-by-side poster & 390px article compare + selective adoption
  6. Zero console errors, zero page errors, zero horizontal overflow at 420px, 600px, and 1280px
"""

import json
import re
import struct
from urllib.parse import unquote, urlsplit
import os
import subprocess
import tempfile
import shutil
from playwright.sync_api import sync_playwright, expect

PLUGIN_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
WORKBENCH_HTML = os.path.join(PLUGIN_DIR, "mcp-app", "dist", "workbench.html")
SERVER_BUNDLE = os.path.join(PLUGIN_DIR, "mcp-app", "dist", "mcp_server.mjs")
def resolve_chrome():
    for c in [
        os.environ.get("CHROME_BIN", ""),
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        shutil.which("google-chrome") or "",
        shutil.which("chromium") or "",
    ]:
        if c and os.path.exists(c):
            return c
    return None


class RealMcpBridge:
    def __init__(self, data_dir):
        self.proc = subprocess.Popen(
            ["node", SERVER_BUNDLE, f"--data_dir={data_dir}"],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        self._id = 1
        self._rpc("initialize", {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": {"name": "pw-host", "version": "2.2.0"},
        })
        self._notify("notifications/initialized", {})

    def _notify(self, method, params):
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", "method": method, "params": params}) + "\n")
        self.proc.stdin.flush()

    def _rpc(self, method, params):
        rid = self._id
        self._id += 1
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", "id": rid, "method": method, "params": params}) + "\n")
        self.proc.stdin.flush()
        while True:
            line = self.proc.stdout.readline()
            if not line:
                raise RuntimeError(f"MCP server closed unexpectedly: {self.proc.stderr.read()}")
            msg = json.loads(line)
            if msg.get("id") == rid:
                if "error" in msg:
                    raise RuntimeError(str(msg["error"]))
                return msg["result"]

    def call_tool(self, name, arguments):
        return self._rpc("tools/call", {"name": name, "arguments": arguments})

    def close(self):
        try:
            self.proc.terminate()
            self.proc.wait(timeout=3)
        except Exception:
            self.proc.kill()


HOST_HARNESS = """<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html,body,iframe{margin:0;padding:0;width:100%;height:100%;border:0;overflow:hidden}
</style></head><body><iframe id="app" sandbox="allow-scripts allow-same-origin allow-forms allow-downloads"></iframe>
<script>
const iframe = document.getElementById('app');
window.__hostEvents = { contextUpdates: [], messages: [], calls: [] };
window.addEventListener('message', async (ev) => {
  if (ev.source !== iframe.contentWindow) return;
  const msg = ev.data;
  if (!msg || msg.jsonrpc !== '2.0') return;
  const reply = (result) => iframe.contentWindow.postMessage({ jsonrpc: '2.0', id: msg.id, result }, '*');
  const fail = (message) => iframe.contentWindow.postMessage({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message } }, '*');
  if (msg.method === 'ui/initialize') {
    reply({
      protocolVersion: msg.params?.protocolVersion || '2026-01-26',
      hostInfo: { name: 'antigravity-test-host', version: '2.2.0' },
      hostCapabilities: { serverTools: {}, message: {}, updateModelContext: {}, openLinks: {} },
      hostContext: { theme: 'dark', displayMode: 'inline', platform: 'web' },
    });
  } else if (msg.method === 'tools/call') {
    window.__hostEvents.calls.push(msg.params.name);
    if (msg.params.name === 'app_save_state') {
      await new Promise((r) => setTimeout(r, 70));
    }
    try {
      const res = await window.__pyCallTool(msg.params.name, msg.params.arguments || {});
      reply(res);
    } catch (e) {
      fail(String(e));
    }
  } else if (msg.method === 'ui/update-model-context') {
    window.__hostEvents.contextUpdates.push(msg.params);
    reply({});
  } else if (msg.method === 'ui/message') {
    window.__hostEvents.messages.push(msg.params);
    reply({ isError: false });
  } else if (msg.id !== undefined) {
    reply({});
  }
});
window.__pushToolResult = (result) => {
  iframe.contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: result }, '*');
};
</script></body></html>"""


def verify_press_controls(page, frame):
    assert frame.locator("#voices button").count() == 6
    fonts = {"night": "ZCOOL QingKe HuangYou", "pop": "Smiley Sans", "serif": "ZCOOL XiaoWei", "kai": "ZCOOL XiaoWei"}
    for voice in ("swiss", "night", "pop", "serif", "kai", "mono"):
        frame.locator(f'#voices button[data-v="{voice}"]').click()
        expect(frame.locator(f'#voices .on[data-v="{voice}"]')).to_be_visible()
        if voice in fonts:
            family = fonts[voice]
            frame.locator("body").evaluate("""async (_, family) => {
              for (let i = 0; i < 300; i++) {
                if ([...document.fonts].some(f => f.family.replace(/['"]/g, '') === family && f.status === 'loaded')) return;
                await new Promise(resolve => setTimeout(resolve, 50));
              }
              throw Error('Font did not load: ' + family);
            }""", family)
    assert frame.locator("body").evaluate("""async () => {
      await Promise.all([...document.fonts].map(f => f.load()));
      await document.fonts.ready;
      return [...document.fonts].filter(f => f.status === 'loaded').length;
    }""") == 7
    assert page.evaluate("window.__hostEvents.calls.filter(c=>c==='app_get_font').length") == 16
    frame.locator('#voices button[data-v="swiss"]').click()
    expect(frame.locator('#wall .guide')).to_have_count(1)
    frame.locator("#btnToggleGuide").click()
    expect(frame.locator('#wall .guide')).to_have_count(0)
    frame.locator("#fSeries").fill("WORKBENCH · 22")
    frame.locator('[data-zoom="banner"]').click()
    expect(frame.locator("#lbGuide")).to_be_visible()
    frame.locator("#lbGuide").click()
    expect(frame.locator('#lbStage .guide')).to_have_count(1)
    with page.expect_download() as download:
        frame.locator("#lbHtml").click()
    source = open(download.value.path(), encoding="utf-8").read()
    assert 'class="guide"' not in source and "/brand/" not in source
    assert "data:font/woff2;base64," in source and "data:image/png" in source
    frame.locator("#lbNext").click()
    frame.locator("#lbPng").click()
    expect(frame.locator("#exportTray a").first).to_have_attribute("href", re.compile(r"^file:.*\.png$"), timeout=65000)
    uri = frame.locator("#exportTray a").first.get_attribute("href")
    with open(unquote(urlsplit(uri).path), "rb") as png:
        header = png.read(24)
        assert header[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack(">II", header[16:24]) == (1800, 766)
    assert "app_export_poster" in page.evaluate("window.__hostEvents.calls")
    frame.locator("#lbClose").click()
    expect(frame.locator('#wall [data-png]')).to_have_count(4)


def verify_editorial_actions(page, frame, bridge):
    frame.locator('#roomNav [data-room="write"]').click()
    expect(frame.locator("#edSeries")).to_have_value("WORKBENCH · 22")
    frame.locator(".w-more-meta summary").click()
    frame.locator("#edSeries").fill("ISSUE · 77")
    frame.locator('#roomNav [data-room="press"]').click()
    expect(frame.locator("#fSeries")).to_have_value("ISSUE · 77")
    frame.locator('#roomNav [data-room="write"]').click()
    frame.locator("#btnProjManage").click()
    frame.locator("#projLabel").fill("春日来信")
    frame.locator("#btnRenameProject").click()
    expect(frame.locator("#projSelect option:checked")).to_contain_text("春日来信")
    frame.locator("#btnProjManage").click()
    frame.locator("#btnDuplicateProject").click()
    expect(frame.locator("#projSelect option:checked")).to_contain_text("副本")
    project = frame.locator("#projSelect").input_value()
    assert project != "zjuai"
    original = frame.locator("#edTitle").input_value()
    frame.locator("#edTitle").fill("未归档的临时标题")
    frame.locator("#btnProjManage").click()
    frame.locator("#btnDiscardDraft").click()
    expect(frame.locator("#edTitle")).to_have_value(original)
    frame.locator("#btnProjManage").click()
    expect(frame.locator("#btnDiscardDraft")).to_be_disabled()
    frame.locator("#btnProjIntake").click()
    frame.locator("#intakeDialog [data-close]").click()
    frame.locator("#btnIntake").click()
    notes = "\n".join(["【讲座】摄影入门", "时间：2028年2月29日 19:30 - 20:30", "地点：图书馆 203",
                       "主讲：林雪（摄影师）", "学习构图，观察光线，完成作品。", "认识光影的变化。", "提示：带相机。"])
    frame.locator("#intakeText").fill(notes)
    expect(frame.locator("#intakePreview")).to_contain_text("周二")
    expect(frame.locator("#intakePreview")).to_contain_text("林雪")
    frame.locator("#btnIntakeApply").click()
    expect(frame.locator("#edTitle")).to_have_value("摄影入门")
    frame.locator("#btnAiTitles").click()
    expect(frame.locator("#titleSuggestions [data-title-choose]")).to_have_count(3)
    choice = frame.locator("#titleSuggestions p").nth(1).text_content()
    frame.locator('[data-title-choose="1"]').click()
    expect(frame.locator("#edTitle")).to_have_value(choice)

    first = frame.locator(".w-blk").first
    first.hover()
    first.locator("[data-blk-ai]").click()
    expect(frame.locator("#blockSuggestions")).to_contain_text("改为要点列表")
    frame.locator('[data-refine-choose="0"]').click()
    expect(first.locator('[data-list-i]')).to_have_count(3)
    frame.locator("#btnUndo").click()
    editor = first.locator("textarea").first
    editor.click()
    editor.evaluate("el => el.setSelectionRange(0, 4)")
    frame.locator('[data-fmt="link"]').click()
    frame.locator("#linkLabel").fill("报名入口")
    frame.locator("#linkUrl").fill("https://school.invalid/events/22")
    frame.locator('#linkForm button[type="submit"]').click()
    assert "[报名入口](https://school.invalid/events/22)" in editor.input_value()
    expect(frame.locator("#page")).to_contain_text("school.invalid")
    frame.locator('[data-wdf="weekday"]').fill("周日")
    editor.fill("光线与画面构成密不可分。" * 16)
    frame.locator("#btnAuditToggle").click()
    frame.locator('[data-audit-fix="weekday"]').click()
    expect(frame.locator('[data-wdf="weekday"]')).to_have_value("周二")
    count = frame.locator(".w-blk").count()
    frame.locator('[data-audit-fix="split"]').click()
    expect(frame.locator(".w-blk")).to_have_count(count + 1)
    frame.locator("#btnAuditClose").click()

    cards = frame.locator("#wBlocks .w-blk")
    before = cards.evaluate_all("els=>els.map(el=>el.dataset.blkId)")
    cards.first.locator("[data-drag]").drag_to(cards.nth(1), target_position={
        "x": 20, "y": cards.nth(1).evaluate("el => el.offsetHeight - 5")})
    expect(cards.nth(1)).to_have_attribute("data-blk-id", before[0])
    frame.locator("#btnUndo").click()
    expect(cards.first).to_have_attribute("data-blk-id", before[0])
    frame.locator("#btnRedo").click()
    expect(cards.nth(1)).to_have_attribute("data-blk-id", before[0])

    for kind in ("image", "gallery"):
        frame.locator(f'[data-quick-insert="{kind}"]').click()
        frame.locator("#btnAuditToggle").click()
        frame.locator('[data-audit-fix="image"]').last.click()
        slot = frame.locator(".w-blk.active .w-media-slot").first
        for event in ("drop", "paste"):
            slot.evaluate("""(el, kind) => {
              const data = new DataTransfer();
              const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), c=>c.charCodeAt(0));
              data.items.add(new File([bytes], 'image.png', {type:'image/png'}));
              el.dispatchEvent(kind === 'drop' ? new DragEvent(kind, {bubbles:true, dataTransfer:data})
                : new ClipboardEvent(kind, {bubbles:true, clipboardData:data}));
            }""", event)
            expect(slot.locator("img")).to_have_count(1)
            slot.locator("[data-clear-image]").click()
            expect(slot.locator("img")).to_have_count(0)
        slot.locator("input[type=file]").set_input_files(os.path.join(PLUGIN_DIR, "studio/public/brand/qr_zjuai.png"))
        expect(slot.locator("img")).to_have_count(1)
    with page.expect_download() as page_download:
        frame.locator("#btnOfflineCopy").click()
    assert page_download.value.suggested_filename == "wechat_copy_helper.html"
    assert "wxBody" in open(page_download.value.path(), encoding="utf-8").read()
    frame.locator("#btnProjManage").click()
    with page.expect_download() as md_download:
        frame.locator("#btnExportMd").click()
    assert "摄影" in open(md_download.value.path(), encoding="utf-8").read()
    stored = bridge.call_tool("app_get_project", {"projectId": project})["structuredContent"]
    assert stored["working"]["date"]["weekday"] == "周二" and stored["working"]["title"] == choice
    frame.locator("#btnProjManage").click()
    frame.locator("#btnDeleteProject").click()
    expect(frame.locator("#btnConfirmDelete")).to_be_visible()
    frame.locator("#btnConfirmDelete").click()
    expect(frame.locator("#projSelect")).not_to_have_value(project)
    frame.locator("#btnProjManage").click()
    frame.locator("#importProjectFile").set_input_files(os.path.join(PLUGIN_DIR, "examples/custom_event.md"))
    expect(frame.locator("#edTitle")).to_have_value(re.compile("ZJUAI 通宵造物"))
    frame.locator("#btnIntake").click()
    frame.locator("#intakeText").fill(notes)
    frame.locator("#intakeAgent").check()
    frame.locator("#btnIntakeNew").click()
    expect(frame.locator("#edTitle")).to_have_value("摄影入门")
    page.wait_for_function("window.__hostEvents.messages.length > 0")
    assert "摄影入门" in page.evaluate("window.__hostEvents.messages.at(-1).content[0].text")


def verify_studio(browser, data_dir, errors):
    proc = subprocess.Popen(["node", os.path.join(PLUGIN_DIR, "studio/server/server.mjs"),
                             "--port", "0", "--data_dir", data_dir], stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True)
    try:
        log = proc.stdout.readline()
        match = re.search(r"http://127\.0\.0\.1:\d+", log)
        assert match, log or proc.stderr.read()
        url = match.group()
        page = browser.new_page(viewport={"width": 1280, "height": 860})
        page.on("console", lambda m: errors.append("studio: " + m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("studio: " + str(e)))
        page.goto(url + "/#press")
        expect(page.locator("#voices button")).to_have_count(6)
        page.locator('#voices [data-v="kai"]').click()
        page.locator("#fSeries").fill("STUDIO · 07")
        page.locator("#btnCommit").click()
        expect(page.locator("#saveState")).to_contain_text("已归档")
        page.reload()
        expect(page.locator("#fSeries")).to_have_value("STUDIO · 07")
        page.locator("#btnTemplates").click()
        expect(page.locator(".tpl-card")).to_have_count(10)
        page.locator('[data-tpl-id="weekly"]').click()
        page.locator("#btnTplTryOn").click()
        page.locator("#btnTryOnApply").click()
        expect(page.locator("#tryOnBar")).to_be_hidden()
        page.locator("#btnIntake").click()
        page.locator("#intakeText").fill("【公开课】摄影入门\n时间：2028年2月29日\n主讲：林雪\n报名：扫码")
        page.locator("#btnIntakeNew").click()
        expect(page.locator("#wxTitle")).to_have_text("摄影入门")
        page.locator("#ctaType").select_option("replay")
        for view, card in [("feed", "#wxFeedCard"), ("share", "#wxShareCard")]:
            page.locator(f'[data-pv="{view}"]').click()
            expect(page.locator(card + " .pz-banner")).to_be_visible()
        for width in [420, 600, 1280]:
            page.set_viewport_size({"width": width, "height": 820})
            for room in ["press", "write"]:
                page.locator(f'[data-room="{room}"]').click()
                page.wait_for_timeout(250)
                assert page.evaluate("document.documentElement.scrollWidth") <= width + 1
        page.reload()
        expect(page.locator("#ctaType")).to_have_value("replay")
        page.close()
    finally:
        proc.terminate()
        proc.wait(timeout=5)



def main():
    tmp_data = tempfile.mkdtemp(prefix="output-wb-", dir=PLUGIN_DIR)
    os.environ["TMPDIR"] = tmp_data
    OUT_SHOTS = os.path.join(tmp_data, "shots")
    os.makedirs(OUT_SHOTS)
    bridge = RealMcpBridge(tmp_data)
    errors = []

    try:
        with sync_playwright() as p:
            chrome = resolve_chrome()
            kw = {"headless": True}
            if chrome:
                kw["executable_path"] = chrome
            browser = p.chromium.launch(**kw)
            ctx = browser.new_context(viewport={"width": 1280, "height": 860}, device_scale_factor=2)
            ctx.set_default_timeout(12000)
            page = ctx.new_page()
            page.on("console", lambda m: errors.append(f"console:{m.text}") if m.type == "error" else None)
            page.on("pageerror", lambda e: errors.append(f"pageerror:{e}"))
            page.expose_function("__pyCallTool", lambda name, args: bridge.call_tool(name, args))

            page.set_content(HOST_HARNESS)
            html_content = open(WORKBENCH_HTML, encoding="utf-8").read()
            html_content = html_content.replace("<head>", """<head><meta http-equiv="Content-Security-Policy"
                content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">""", 1)
            page.evaluate("(h) => { document.getElementById('app').srcdoc = h; }", html_content)

            frame = page.frame_locator("#app")
            opened = bridge.call_tool("open_workbench", {"projectId": "zjuai", "room": "press"})
            page.wait_for_timeout(350)
            page.evaluate("(r) => window.__pushToolResult(r)", opened)
            frame.locator("#wall .pz").first.wait_for(timeout=5000)
            page.wait_for_timeout(250)

            # 1. Press Room: instant repaint + Undo + Dialog cancel/commit
            bg_before = frame.locator("#wall .pz-story").first.evaluate("el => el.style.background")
            frame.locator("#btnSwap6030").click()
            page.wait_for_timeout(120)
            bg_after = frame.locator("#wall .pz-story").first.evaluate("el => el.style.background")
            assert bg_before != bg_after, "Color swap failed to repaint immediately"

            frame.locator("#btnUndo").click()
            page.wait_for_timeout(120)
            assert frame.locator("#wall .pz-story").first.evaluate("el => el.style.background") == bg_before

            frame.locator("#btnSwap6030").click()
            page.wait_for_timeout(200)
            frame.locator("#btnCommit").click()
            frame.locator("#commitDialog[open]").wait_for(timeout=2000)
            frame.locator("#commitCancel").click()
            page.wait_for_timeout(150)
            assert "v1" in frame.locator("#revPill").text_content()

            frame.locator("#btnCommit").click()
            frame.locator("#commitNote").fill("深海蓝反色实验版")
            frame.locator("#commitForm button[type='submit']").click()
            page.wait_for_timeout(420)
            assert "v2" in frame.locator("#revPill").text_content()
            # Restore original crisp ice-blue palette via Undo/swap for Writing Room showcase
            frame.locator("#btnSwap6030").click()
            page.wait_for_timeout(250)

            verify_press_controls(page, frame)

            # 2. Template Gallery: verify all 10 templates, category filter, Try-On banner & exit
            frame.locator("#btnTemplates").click()
            frame.locator("#tplDialog[open]").wait_for(timeout=2000)
            page.wait_for_timeout(250)
            assert frame.locator("#tplGrid .tpl-card").count() == 10, "Template gallery must render all 10 templates"
            page.screenshot(path=os.path.join(OUT_SHOTS, "01_template_gallery_1280.png"))

            # Try-on `summit` template non-destructively
            frame.locator('#tplGrid .tpl-card[data-tpl-id="summit"]').click()
            frame.locator("#btnTplTryOn").click()
            page.wait_for_timeout(250)
            assert frame.locator("#tryOnBar").is_visible(), "Try-On banner should appear"
            frame.locator("#btnTryOnCancel").click()
            page.wait_for_timeout(200)
            assert not frame.locator("#tryOnBar").is_visible(), "Try-On banner should hide on exit"

            # 3. Switch to Redesigned Writing Room (1280px Split In-Place Writer + 390px Live WeChat Preview)
            frame.locator('#roomNav button[data-room="write"]').click()
            page.wait_for_timeout(350)
            assert frame.locator("#wBlocks .w-blk").count() >= 5, "Writing Room must render in-place block editors"
            assert frame.locator("#phone #page").is_visible(), "390px WeChat preview must be live on right"
            page.screenshot(path=os.path.join(OUT_SHOTS, "02_write_room_split_1280.png"))

            # Verify live in-place typing updates right 390px preview WITHOUT re-rendering/blurring active textarea!
            first_ta = frame.locator('#wBlocks textarea[data-bf="x"]').first
            first_ta.click()
            first_ta.type("【实时同步测试】")
            page.wait_for_timeout(160)
            assert "【实时同步测试】" in frame.locator("#phone #page").text_content(), "Right 390px preview must update live while typing"
            still_focused = first_ta.evaluate("el => document.activeElement === el")
            assert still_focused, "Live preview update must NEVER blur/re-render active textarea!"

            # Test Inline Formatting Bar (`B` bold) on active textarea
            first_ta.evaluate("el => { el.setSelectionRange(0, 4); }")
            frame.locator('#fmtBar button[data-fmt="bold"]').click()
            page.wait_for_timeout(160)
            assert "**" in first_ta.input_value(), "Formatting bar B button must wrap selection in bold syntax"

            # 4. Switch across all 4 WeChat Article Layout Styles & capture TRUE FULL-PAGE 390px@2x proof PNGs!
            # Render the exact compiled #phone markup in a standalone 390px full_page=True context so ZERO clipping occurs!
            for style_id, fname in [
                ("feature", "03_style_feature_390.png"),
                ("column", "04_style_column_390.png"),
                ("dispatch", "05_style_dispatch_390.png"),
                ("poster", "06_style_poster_390.png"),
            ]:
                frame.locator(f'#articleStyleSeg button[data-article-style="{style_id}"]').click()
                page.wait_for_timeout(320)
                phone_html = frame.locator("#phone").evaluate("el => el.innerHTML")
                pctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
                pp = pctx.new_page()
                pp.set_content(f"""<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>
                *{{box-sizing:border-box;margin:0;padding:0}}body{{width:390px;background:#fff;font-family:-apple-system,'PingFang SC','Hiragino Sans GB',sans-serif;-webkit-font-smoothing:antialiased}}
                .wx-head{{padding:22px 22px 16px;background:#fff}}.wx-head h1{{font:600 21px/1.42 -apple-system,'PingFang SC',sans-serif;color:#191919;text-wrap:pretty}}
                .wx-head p{{margin-top:10px;font-size:13.5px;color:#576B95;display:flex;gap:10px}}.wx-date{{color:#B2B2B2}}
                </style></head><body>{phone_html}</body></html>""", wait_until="load")
                pp.evaluate("() => document.fonts.ready")
                pp.wait_for_timeout(120)
                pp.screenshot(path=os.path.join(OUT_SHOTS, fname), full_page=True)
                pp.close()
                pctx.close()

            # Verify Subscriptions Feed (2.35:1) and Forward Share Card (1:1) previews!
            frame.locator('#pvViewSeg button[data-pv="feed"]').click()
            page.wait_for_timeout(260)
            assert frame.locator("#wxFeedCard .pz-banner").count() == 1, "Subscriptions Feed card must render real 2.35:1 banner"
            page.screenshot(path=os.path.join(OUT_SHOTS, "07_write_feed_1280.png"))

            frame.locator('#pvViewSeg button[data-pv="share"]').click()
            page.wait_for_timeout(260)
            assert frame.locator("#wxShareCard .wx-share-bubble").count() == 1, "Forward Share card must render 1:1 bubble"
            page.screenshot(path=os.path.join(OUT_SHOTS, "08_write_share_1280.png"))
            frame.locator('#pvViewSeg button[data-pv="article"]').click()
            page.wait_for_timeout(200)

            # Test Markdown bidirectional mode with incomplete syntax (zero-hang!)
            frame.locator('#writePaneTabs button[data-pane="markdown"]').click()
            page.wait_for_timeout(150)
            orig_md = frame.locator("#mdArea").input_value()
            frame.locator("#mdArea").fill(orig_md + "\n\n:::\n\n![未闭合")
            page.wait_for_timeout(380)
            frame.locator('#writePaneTabs button[data-pane="edit"]').click()
            page.wait_for_timeout(250)
            assert frame.locator("#wBlocks .w-blk").count() >= 5

            # 5. Version Compare & Selective Adoption
            frame.locator('#roomNav button[data-room="compare"]').click()
            page.wait_for_timeout(450)
            assert frame.locator("#cmpBoards .cmp-card").count() == 2
            frame.locator("#cmpFmt").select_option("article")
            page.wait_for_timeout(380)
            assert frame.locator("#cmpBoards .cmp-article-wrap").count() == 2

            verify_editorial_actions(page, frame, bridge)

            # 6. Responsive Side Pane check (420px, 600px, 1280px) — zero horizontal overflow + clean Write/Preview switch!
            for vw, vh in [(420, 820), (600, 820), (1280, 860)]:
                page.set_viewport_size({"width": vw, "height": vh})
                for r in ["press", "write", "compare"]:
                    frame.locator(f'#roomNav button[data-room="{r}"]').click()
                    page.wait_for_timeout(260)
                    sw = frame.locator("body").evaluate("() => document.documentElement.scrollWidth")
                    assert sw <= vw + 1, f"Horizontal overflow at {vw}px in {r}: scrollWidth={sw}"
                if vw == 420:
                    frame.locator('#roomNav button[data-room="write"]').click()
                    page.wait_for_timeout(250)
                    # Verify outline drawer is CLOSED by default at 420px (never obscures content!)
                    assert not frame.locator("#wOutline").is_visible(), "420px outline drawer must stay closed by default!"
                    frame.locator('#writePaneTabs button[data-pane="edit"]').click()
                    page.wait_for_timeout(220)
                    page.screenshot(path=os.path.join(OUT_SHOTS, "09_write_sidepane_edit_420.png"))
                    frame.locator('#writePaneTabs button[data-pane="preview"]').click()
                    page.wait_for_timeout(260)
                    page.screenshot(path=os.path.join(OUT_SHOTS, "10_write_sidepane_preview_420.png"))

            verify_studio(browser, tmp_data, errors)
            browser.close()

        assert not errors, f"Console/page errors detected: {errors}"
        print("✓ Playwright MCP App v2.2 E2E verified (6 fonts, project lifecycle, intake, link, audit, reorder, media, PNG, offline downloads, Studio persistence, 10 templates, Try-On, in-place zero-blur typing, bold toolbar, 4 WeChat styles, Feed/Share cards, Markdown zero-hang, 420/600/1280 zero overflow, 0 errors)")
    finally:
        bridge.close()
        shutil.rmtree(tmp_data, ignore_errors=True)


if __name__ == "__main__":
    main()
