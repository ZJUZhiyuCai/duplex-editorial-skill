#!/usr/bin/env node
/**
 * Duplex Editorial Skill — Headless One-Command Publicity Pack Generator
 *
 * Usage:
 *   node scripts/build_pack.mjs --brief examples/fde_open_class.json --out ./dist/fde
 *   node scripts/build_pack.mjs --brief examples/custom_event.md --logo ./logo.png --qr ./qr.png --out ./dist/custom
 *   node scripts/build_pack.mjs --scene sonic --out ./dist/sonic
 *
 * Outputs a complete, ready-to-publish publicity bundle:
 *   - wechat/wechat_article.html         (pure inline HTML for mp.weixin.qq.com)
 *   - wechat/wechat_copy_helper.html     (standalone offline page with 1-click Copy to WeChat button)
 *   - wechat/wechat_preview_390@2x.png   (visual QA screenshot of the 390px phone article)
 *   - wechat/wechat_plain.txt            (plain text backup)
 *   - wechat/images/01-*.png ...         (ordered rasterised PNG asset pack)
 *   - posters/01_story_...png ... 04_banner_...png + .html sources
 *   - design_manifest.json               (colours, lift score, logo DNA, inline checks, file map)
 */

import { startEphemeralServer } from '../studio/server/render.mjs';
import { inlinePosterFonts, buildCopyHelperHtml } from '../studio/public/src/system/offline.js';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadBrief, fileToDataUri } from './brief_parser.mjs';
import { getScene } from '../studio/public/src/system/scenes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../studio/public');
const BATCH_PY = path.resolve(__dirname, './render_batch.py');
const PYTHON_CMD = process.platform === 'win32' ? 'python' : 'python3';

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--html-only' || a === '--help' || a === '-h') {
      opts[a.replace(/^-+/, '')] = true;
    } else if (a.startsWith('--') && i + 1 < argv.length) {
      opts[a.slice(2)] = argv[++i];
    }
  }
  return opts;
}

function printHelp() {
  console.log(`Duplex Editorial Skill · Headless Publicity Pack Generator

Usage:
  node scripts/build_pack.mjs --brief <event.json|event.md> --out <dir> [options]
  node scripts/build_pack.mjs --scene <zjuai|loop|robo|salon|sonic|summit|review|weekly|cinema|award> --out <dir> [options]

Options:
  --logo <file>          Override brand logo (PNG / SVG / JPG; white cutouts preserved)
  --qr <file>            Override registration QR code image
  --proposal <name>      auto | day | field | night | spot | mist | deep
  --colors <hex,hex,hex> Custom 60,30,10 hex triple (e.g. "#DCEAF8,#0B2A5B,#FF7489")
  --grammar <name>       auto | arc | slant | bands | truchet | prism | grid
  --voice <name>         swiss | night | pop | serif | kai | mono
  --article-style <name> feature | column | dispatch | poster (WeChat article layout style)
  --seed <int>           Motif random seed
  --variants <s,x,q,b>   Layout variants 0..2 for story,xhs,square,banner (default 0,0,0,0)
  --size <15|16|17>      WeChat body font size (default 16)
  --lh <1.75|1.85|2>     WeChat line height (default 1.85)
  --html-only            Skip PNG rendering (outputs HTML + manifest only)`);
}

function runPythonBatch(payload) {
  return new Promise((resolve, reject) => {
    const proc = spawn(PYTHON_CMD, [BATCH_PY], { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.on('error', reject);
    proc.stdin.on('error', reject);
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => { stdout += d; });
    proc.stderr.on('data', (d) => { stderr += d.toString(); });
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr.trim() || `render_batch.py exited with code ${code}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        reject(new Error(`Invalid JSON from render_batch.py: ${err.message}\n${stderr}`));
      }
    });
    proc.stdin.write(JSON.stringify(payload));
    proc.stdin.end();
  });
}

function writeDataUriFile(dataUri, targetPath) {
  const m = /^data:image\/([a-z0-9+.-]+);base64,([\s\S]+)$/i.exec(dataUri || '');
  if (!m) return false;
  fs.writeFileSync(targetPath, Buffer.from(m[2], 'base64'));
  return true;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.h || (!args.brief && !args.scene) || !args.out) {
    printHelp();
    process.exit(args.help || args.h ? 0 : 1);
  }

  let scene;
  if (args.brief) {
    scene = loadBrief(args.brief, { logo: args.logo, qr: args.qr });
  } else {
    scene = structuredClone(getScene(args.scene));
    if (args.logo) scene.logo = fileToDataUri(args.logo, process.cwd());
    if (args.qr) scene.qr = fileToDataUri(args.qr, process.cwd());
  }

  const outDir = path.resolve(args.out);
  const wechatDir = path.join(outDir, 'wechat');
  const imagesDir = path.join(wechatDir, 'images');
  const postersDir = path.join(outDir, 'posters');
  fs.mkdirSync(imagesDir, { recursive: true });
  fs.mkdirSync(postersDir, { recursive: true });

  const colors = args.colors
    ? args.colors.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
    : null;
  const variants = args.variants
    ? args.variants.split(',').map((n) => Number(n) || 0)
    : [0, 0, 0, 0];

  const { server, baseUrl } = await startEphemeralServer(PUBLIC_DIR);
  let result;
  try {
    result = await runPythonBatch({
      baseUrl,
      outDir,
      renderPngs: !args['html-only'],
      scene,
      options: {
        proposal: args.proposal || 'auto',
        colors,
        grammar: args.grammar || null,
        voice: args.voice || null,
        articleStyle: args['article-style'] || args.articleStyle || null,
        seed: args.seed !== undefined ? Number(args.seed) : undefined,
        variants,
        size: args.size ? Number(args.size) : 16,
        lh: args.lh ? Number(args.lh) : 1.85,
      },
    });
  } finally {
    server.close();
  }

  // Write WeChat deliverables
  fs.writeFileSync(path.join(wechatDir, 'wechat_article.html'), result.article.html, 'utf8');
  fs.writeFileSync(path.join(wechatDir, 'wechat_plain.txt'), result.article.plainText, 'utf8');
  fs.writeFileSync(
    path.join(wechatDir, 'wechat_copy_helper.html'),
    buildCopyHelperHtml(scene, result.article.html, result.article.plainText),
    'utf8',
  );

  // Save ordered rasterised PNG images for manual WeChat upload if needed
  const savedImages = [];
  result.article.images.forEach((im, idx) => {
    const ext = /^data:image\/jpeg/i.test(im.src) ? 'jpg' : (/^data:image\/webp/i.test(im.src) ? 'webp' : 'png');
    const safeLabel = String(im.label || im.kind || 'img').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 18) || 'img';
    const fname = `${String(idx + 1).padStart(2, '0')}-${safeLabel}.${ext}`;
    const rel = `wechat/images/${fname}`;
    if (writeDataUriFile(im.src, path.join(imagesDir, fname))) {
      savedImages.push({ index: idx + 1, label: im.label, kind: im.kind, file: rel });
    }
  });

  // Write poster standalone HTML sources
  const posterManifest = result.posters.map((p, idx) => {
    const htmlName = `${String(idx + 1).padStart(2, '0')}_${p.id}.html`;
    const html = inlinePosterFonts(p.html, result.kit.voice, font =>
      'data:font/woff2;base64,' + fs.readFileSync(path.join(PUBLIC_DIR, font.url)).toString('base64'));
    fs.writeFileSync(path.join(postersDir, htmlName), html, 'utf8');
    return {
      id: p.id,
      name: p.name,
      ratio: p.ratio,
      pixels: p.out,
      variant: p.variant,
      variantName: p.variantName,
      htmlFile: `posters/${htmlName}`,
      pngFile: p.pngFile || null,
    };
  });

  const allChecksPass = result.article.checks.every(([, ok]) => ok);
  const manifest = {
    sceneId: scene.id,
    title: scene.title,
    org: scene.org,
    outDir,
    kit: result.kit,
    lift: result.lift,
    logoAnalysis: result.logoAnalysis,
    wechat: {
      articleHtml: 'wechat/wechat_article.html',
      copyHelperHtml: 'wechat/wechat_copy_helper.html',
      plainText: 'wechat/wechat_plain.txt',
      previewPng: result.article.previewPng || null,
      images: savedImages,
      checksPassed: allChecksPass,
      checks: result.article.checks,
    },
    posters: posterManifest,
  };
  fs.writeFileSync(path.join(outDir, 'design_manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(JSON.stringify(manifest, null, 2));

  if (!allChecksPass) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(`[Duplex build_pack error] ${err.message}`);
  process.exit(1);
});
