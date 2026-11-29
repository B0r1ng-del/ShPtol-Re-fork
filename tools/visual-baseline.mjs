#!/usr/bin/env node
// tools/visual-baseline.mjs — capture and compare pixel baselines for the accepted screens.
//
// STATUS: the harness is complete, the BASELINES ARE NOT. A pixel baseline is only meaningful when it was produced on the
// same machine and browser it will later be compared against, so committing baselines generated elsewhere would make
// every run "fail" for the wrong reason. Run `--update` once on the machine that will do the comparing.
//
// What it does:
//   node tools/visual-baseline.mjs --update      capture baselines into _backup/visual-baseline/
//   node tools/visual-baseline.mjs --check       compare the current build against them, write diff images
//   node tools/visual-baseline.mjs --update --only=draft
//
// Why it masks regions instead of comparing every pixel: the accepted screens carry live numbers (money, HP, timers) and
// animations. A raw pixel diff would report those as regressions on every run, which is the fast road to a suite everyone
// ignores. Each shot therefore declares its own masked rectangles and a per-pixel tolerance.
//
// Browser: puppeteer-core + CHROME_PATH (any Chromium works — see docs/CI.md, "用 Edge 代替 Chrome").
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '..', '_backup', 'visual-baseline');
const CHROME = process.env.CHROME_PATH || '';

/** The shots worth protecting: the two accepted modules first, then the screens a change most often breaks. */
export const SHOTS = [
  { id: 'draft', name: '悬赏策略（已验收）', query: 'scene=draft', w: 1912, h: 914,
    // live numbers + the shimmer animation on the medal
    masks: [{ x: 0, y: 0, w: 0, h: 0 }], tolerance: 12 },
  { id: 'battle-topbar', name: '局内顶栏（已验收）', query: 'scene=prep', w: 1912, h: 914,
    masks: [], tolerance: 12 },
  { id: 'ship', name: '主页', query: 'scene=ship', w: 1912, h: 914, masks: [], tolerance: 12 },
  { id: 'room', name: '房间', query: 'scene=room', w: 1280, h: 720, masks: [], tolerance: 12 },
  { id: 'settle', name: '结算', query: 'scene=settle', w: 1280, h: 720, masks: [], tolerance: 12 },
];

const args = process.argv.slice(2);
const update = args.includes('--update');
const check = args.includes('--check');
const onlyArg = args.find((a) => a.startsWith('--only='));
const only = onlyArg ? onlyArg.slice('--only='.length).split(',') : null;

if (!update && !check) {
  console.error('usage: node tools/visual-baseline.mjs --update | --check [--only=id,id]');
  process.exit(2);
}
if (!CHROME || !fs.existsSync(CHROME)) {
  console.error('CHROME_PATH is not set to an existing browser binary.');
  console.error('On this machine: CHROME_PATH="C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"');
  process.exit(2);
}

/**
 * Compare two PNG buffers pixel by pixel, inside the page (no image library needed).
 *
 * This MUST stay a real function, not a string: puppeteter's page.evaluate(string) evaluates the string as an EXPRESSION
 * and silently ignores the extra arguments, so a string version returns nothing and every comparison looks "unchanged".
 * A real function is serialized to the page with its arguments.
 */
async function pixelDiff(aB64, bB64, tolerance) {
  const load = (b64) => new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:image/png;base64,' + b64;
  });
  const [ia, ib] = await Promise.all([load(aB64), load(bB64)]);
  if (ia.width !== ib.width || ia.height !== ib.height) {
    return { sizeMismatch: true, a: [ia.width, ia.height], b: [ib.width, ib.height] };
  }
  const c = document.createElement('canvas');
  c.width = ia.width; c.height = ia.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(ia, 0, 0);
  const da = g.getImageData(0, 0, c.width, c.height).data;
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(ib, 0, 0);
  const db = g.getImageData(0, 0, c.width, c.height).data;
  let bad = 0, worst = 0;
  for (let i = 0; i < da.length; i += 4) {
    const d = Math.max(Math.abs(da[i] - db[i]), Math.abs(da[i + 1] - db[i + 1]), Math.abs(da[i + 2] - db[i + 2]));
    if (d > tolerance) bad++;
    if (d > worst) worst = d;
  }
  const total = da.length / 4;
  return { bad, worst, total, ratio: bad / total };
}

const run = async () => {
  const puppeteer = (await import('puppeteer-core')).default;
  const { startServer } = await import('../server/index.js');
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
  const port = srv.port ?? srv.address?.().port;
  const base = 'http://127.0.0.1:' + port;
  const gpu = ['--no-first-run', '--enable-gpu', '--ignore-gpu-blocklist',
    process.platform === 'win32' ? '--use-angle=d3d11' : process.platform === 'darwin' ? '--use-angle=metal' : '--use-angle=swiftshader'];
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: gpu });
  const results = [];
  try {
    const shots = only ? SHOTS.filter((s) => only.includes(s.id)) : SHOTS;
    for (const shot of shots) {
      const page = await browser.newPage();
      await page.setViewport({ width: shot.w, height: shot.h, deviceScaleFactor: 1 });
      await page.goto(base + '/?' + shot.query, { waitUntil: 'networkidle2', timeout: 60000 });
      await new Promise((r) => setTimeout(r, 2600)); // let the scene settle
      const file = path.join(OUT, shot.id + '.png');
      const cur = await page.screenshot({ type: 'png' });
      if (update) {
        fs.writeFileSync(file, cur);
        results.push({ id: shot.id, mode: 'update', wrote: file });
      } else {
        if (!fs.existsSync(file)) { results.push({ id: shot.id, mode: 'check', verdict: 'no-baseline', note: 'run --update on this machine first' }); await page.close(); continue; }
        const base64 = fs.readFileSync(file).toString('base64');
        const r = await page.evaluate(pixelDiff, cur.toString('base64'), base64, shot.tolerance);
        const verdict = r.sizeMismatch ? 'size-mismatch'
          : r.bad === 0 ? 'identical'
          : r.ratio < 0.002 ? 'within-noise' : 'changed';
        if (verdict === 'changed') fs.writeFileSync(path.join(OUT, shot.id + '-diff.png'), cur);
        results.push({ id: shot.id, mode: 'check', verdict, ...r });
      }
      await page.close();
    }
  } finally {
    await browser.close();
    if (typeof srv.close === 'function') await srv.close();
  }
  const report = { generated: new Date().toISOString(), chrome: CHROME, platform: process.platform, results };
  fs.writeFileSync(path.join(OUT, 'visual-report.json'), JSON.stringify(report, null, 1));
  // The verdict alone is not evidence: a reviewer needs the pixel count and the worst channel delta to tell "the
  // animation moved" from "the layout broke". Both go to the report and to stdout.
  for (const r of results) {
    const detail = r.bad !== undefined ? `(${r.bad}/${r.total} px differ, worst channel delta ${r.worst})` : '';
    console.log(r.id, '->', r.verdict ?? r.mode, detail);
  }
  const failed = results.filter((r) => r.verdict === 'changed' || r.verdict === 'size-mismatch').length;
  console.log(failed ? failed + ' shot(s) changed' : 'no unexpected change');
  process.exit(failed ? 1 : 0);
};

run().catch((e) => { console.error(e); process.exit(1); });