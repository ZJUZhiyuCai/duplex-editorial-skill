#!/usr/bin/env python3
"""
Duplex Editorial Studio — Cross-Platform Isolated Local Chrome HD PNG Renderer
Works on macOS, Linux, and Windows by auto-discovering system Chrome/Edge/Chromium
(or falling back to Playwright's bundled Chromium).
"""

import json
import os
import shutil
import sys
from playwright.sync_api import sync_playwright


def resolve_chrome():
    candidates = [
        os.environ.get("CHROME_BIN", ""),
        # macOS
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        # Linux
        shutil.which("google-chrome") or "",
        shutil.which("google-chrome-stable") or "",
        shutil.which("chromium") or "",
        shutil.which("chromium-browser") or "",
        # Windows
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    ]
    for path in candidates:
        if path and os.path.exists(path):
            return path
    return None


def main():
    payload = json.loads(sys.stdin.read())
    html = payload["html"]
    base_url = payload.get("baseUrl", "http://127.0.0.1:4173")
    width = max(320, min(1440, int(payload.get("width", 420))))
    scale = max(1, min(3, int(payload.get("scale", 2))))
    fixed_height = payload.get("fixedHeight")
    clip = payload.get("clip")
    out_path = payload["outPath"]

    chrome_path = resolve_chrome()

    with sync_playwright() as p:
        launch_kwargs = {"headless": True}
        if chrome_path:
            launch_kwargs["executable_path"] = chrome_path
        browser = p.chromium.launch(**launch_kwargs)
        context = browser.new_context(
            viewport={"width": width, "height": int(fixed_height) if fixed_height else 900},
            device_scale_factor=scale,
            java_script_enabled=False,
        )

        # Strict isolation: allow ONLY localhost studio origin & data URIs
        def handle_route(route):
            url = route.request.url
            if url.startswith(base_url) or url.startswith("data:") or url.startswith("about:"):
                route.continue_()
            else:
                route.abort()

        context.route("**/*", handle_route)
        page = context.new_page()

        injected_html = html.replace("<head>", f'<head><base href="{base_url}/" />', 1)
        page.set_content(injected_html, wait_until="networkidle")
        page.evaluate("() => document.fonts.ready")
        page.evaluate(
            """() => Promise.all(Array.from(document.images).map(img =>
                img.complete ? Promise.resolve() : new Promise(r => { img.onload = r; img.onerror = r; })
            ))"""
        )

        if fixed_height:
            page.set_viewport_size({"width": width, "height": int(fixed_height)})
            shot_kwargs = {"path": out_path, "full_page": False, "type": "png"}
            if isinstance(clip, dict) and all(k in clip for k in ("x", "y", "width", "height")):
                shot_kwargs["clip"] = {
                    "x": float(clip["x"]),
                    "y": float(clip["y"]),
                    "width": float(clip["width"]),
                    "height": float(clip["height"]),
                }
            page.screenshot(**shot_kwargs)
        else:
            full_h = page.evaluate("() => Math.ceil(document.documentElement.scrollHeight)")
            page.set_viewport_size({"width": width, "height": max(320, min(16000, full_h))})
            page.screenshot(path=out_path, full_page=True, type="png")

        browser.close()


if __name__ == "__main__":
    main()
