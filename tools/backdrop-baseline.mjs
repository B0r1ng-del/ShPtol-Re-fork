#!/usr/bin/env node
/* global Image, document -- the evaluate() callback below runs inside the page, not in Node */
// Regenerate test/fixtures/backdrop-baseline.json — the lobby assistant backdrop brightness baseline.
//
// Run this after adding or replacing a file in public/assets/local/assistant/backdrop, then say in
// the commit why the new file belongs there. The test refuses a backdrop whose mean luminance is
// >= limits.lum or whose pure-white share is >= limits.white: a light effect promoted to a backdrop
// renders as a full-screen white flash (l2d_wisdel_start_01 was exactly that).
//
// Pixel decoding uses the browser (Puppeteer is already a devDependency for the e2e suites) so the
// numbers match what the lobby actually paints; a contributor without Chrome gets a clear error
// instead of a silently wrong baseline.

import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIR = join(ROOT, 'public/assets/local/assistant/backdrop');
const OUT = join(ROOT, 'test/fixtures/backdrop-baseline.json');
const SAMPLE = 32;
const LIMITS = { lum: 200, white: 5 };

const files = () => {
  if (!existsSync(DIR)) return [];
  return readdirSync(DIR).filter((n) => /\.(webp|png)$/i.test(n)).sort();
};

const chromePath = () => {
  for (const p of [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ]) {
    if (p && existsSync(p)) return p;
  }
  return null;
};

const main = async () => {
  const names = files();
  if (!names.length) {
    console.error('no backdrop files under ' + DIR);
    process.exit(1);
  }
  const exe = chromePath();
  if (!exe) {
    console.error('Chrome not found; set CHROME_PATH (this generator decodes pixels in a browser).');
    process.exit(1);
  }
  const puppeteer = await import('puppeteer-core');
  const browser = await puppeteer.default.launch({ executablePath: exe, headless: 'new' });
  const page = await browser.newPage();
  const rows = {};
  for (const name of names) {
    const stem = name.replace(/\.(webp|png)$/i, '');
    const file = join(DIR, name);
    const bytes = statSync(file).size;
    const b64 = readFileSync(file).toString('base64');
    const mime = /\.png$/i.test(name) ? 'image/png' : 'image/webp';
    const stat = await page.evaluate(async (src, mimeType, sample) => {
      const img = new Image();
      img.src = 'data:' + mimeType + ';base64,' + src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = sample; c.height = sample;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, sample, sample);
      const d = g.getImageData(0, 0, sample, sample).data;
      let lum = 0, alpha = 0, white = 0;
      const n = sample * sample;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], gg = d[i + 1], b = d[i + 2], a = d[i + 3];
        lum += 0.299 * r + 0.587 * gg + 0.114 * b;
        alpha += a;
        if (r > 250 && gg > 250 && b > 250 && a > 200) white += 1;
      }
      return {
        width: img.naturalWidth, height: img.naturalHeight,
        lum: Math.round((lum / n) * 10) / 10,
        white: Math.round((white / n) * 1000) / 10,
        alpha: Math.round((alpha / n) * 10) / 10,
      };
    }, b64, mime, SAMPLE);
    rows[stem] = { bytes, width: stat.width, height: stat.height, lum: stat.lum, white: stat.white, alpha: stat.alpha };
    const suspect = stat.lum >= LIMITS.lum || stat.white >= LIMITS.white ? '  <-- WOULD FAIL the test' : '';
    console.log(stem.padEnd(42) + String(stat.width).padStart(5) + 'x' + String(stat.height).padEnd(5) + ' lum=' + String(stat.lum).padStart(5) + ' white=' + String(stat.white).padStart(4) + suspect);
  }
  await browser.close();
  const doc = {
    _: 'Lobby assistant backdrop baseline (test/ui/assistantBackdrop.test.js). Regenerate with node tools/backdrop-baseline.mjs after adding or replacing a file in public/assets/local/assistant/backdrop, and say why in the commit. lum/white/alpha are sampled from a 32x32 downscale of the real file: a backdrop must not be a near-white texture (a light effect promoted to a backdrop renders as a full-screen white flash).',
    sample: SAMPLE + 'x' + SAMPLE + ' RGBA via the browser canvas',
    limits: LIMITS,
    files: rows,
  };
  writeFileSync(OUT, JSON.stringify(doc, null, 2) + '\n');
  console.log('\nwrote ' + OUT);
};

await main();
