// test/render/ep-motion.browser.test.js — real-PIXI proof for the element-gauge (EP) motion
// (user reference recording 1797311023921.mp4). The pure state machine is covered by ep-motion.test.js;
// this suite boots the real field renderer in headless Chrome, drives snapshots one requestAnimationFrame
// at a time and reads back what PIXI actually holds: the additive halo, the white SimpleMesh arc geometry,
// the full-gauge gold flare, the break rings and the 12 staggered radial threads, and the desaturated
// recovery. Zero page errors on the whole run is part of the assertion.
//
// Opt-in (starts Chrome): RENDER_E2E=1 node --test test/render/ep-motion.browser.test.js
// Chrome path: $CHROME_PATH. Screenshots → .cache/epwork/ep-*.png.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { startServer } from '../../server/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, '.cache/epwork');
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const enabled = process.env.RENDER_E2E === '1' && existsSync(CHROME) && existsSync(path.join(ROOT, 'public/assets'));
const skip = enabled ? false : 'set RENDER_E2E=1 (needs Chrome and downloaded assets)';

describe('official HUD element-gauge motion in a real renderer', { skip }, () => {
  let browser, server, page;
  const problems = [];

  before(async () => {
    mkdirSync(OUT, { recursive: true });
    server = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-first-run', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    page = await browser.newPage();
    page.on('pageerror', (e) => problems.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') problems.push('console: ' + m.text()); });
    await page.setViewport({ width: 1280, height: 720 });
    await page.goto(`http://127.0.0.1:${server.port}/dev/render-demo.html?scene=normal-m01&paused=1&panel=0`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction('window.__demo && (window.__demo.ready || window.__demo.error)', { timeout: 30000 });
    const ready = await page.evaluate(() => {
      const v = window.__view;
      if (!v || !window.__demo.ready) return false;
      try { v.debug.ctx.settings.battleHudStyle = 'official'; } catch (e) { return false; }
      const U = (id, side, spine, x, y) => ({ id, kind: side === 'enemy' ? 'enemy' : 'op', side, defId: spine, spine, avatar: spine, x, y, maxHp: 1000, facing: 1, dir: 'RIGHT', tier: 3 });
      v.enterBattle({ fieldId: 'ep', kind: 'normal', rect: { r0: 9, r1: 12, c0: 0, c1: 10 }, stageId: 'act2autochess_m01', units: [U(1, 'ally', 'char_102_texas', 4, 10), U(2, 'enemy', 'enemy_1000_gopro_2', 6, 10)] });
      v.setCamera('normal', { rect: { r0: 9, r1: 12, c0: 0, c1: 10 }, side: 'L', instant: true });
      v.setLocalFeed({ on: true, speed: 2 });
      // One frame at a time: a snapshot is fed and the page's real rAF loop is awaited before reading back.
      window.__epPush = async (gt, fill, elem) => {
        v.pushSnapshot({ t: 'b.snap', fieldId: 'ep', gt: +gt.toFixed(4), units: [[1, 4, 10, 1000, 1000, 5, 10, 0, 0], [2, 5.8, 10, 700, 1000, 5, 10, 0, 0]], dp: 5, killed: 0, total: 2, elem });
        await new Promise((r) => requestAnimationFrame(() => r()));
      };
      window.__epRead = () => {
        const out = [];
        for (const [id, u] of v.debug.views) {
          const h = u._offHud;
          if (!h || !h.ep || !h.ep.root.visible) continue;
          const g = u.isEnemy ? h.ep.enemy : h.ep.ally;
          const rd = (r) => ({
            vis: !!r?.visible, a: +(r?.alpha ?? 0).toFixed(3),
            tint: r?.tint?.toString ? r.tint.toString(16) : undefined,
            w: r?.width ? +r.width.toFixed(1) : undefined, h: r?.height ? +r.height.toFixed(1) : undefined,
            rot: r?.rotation ? +r.rotation.toFixed(2) : undefined,
            frac: r?._radial?.frac !== undefined ? +r._radial.frac.toFixed(3) : undefined,
            tris: r?._radial ? (() => { const ix = r._radial.indices; let n = 0; for (let i = 0; i < ix.length; i += 3) if (ix[i] || ix[i + 1] || ix[i + 2]) n++; return n; })() : undefined,
          });
          out.push({ id, isEnemy: u.isEnemy, el: u.el, gameT: +u.gameT.toFixed(2), aura: rd(g.aura), flare: rd(g.flare), center: rd(g.centerColor), back: rd(g.backRing), main: rd(g.mainRing), breakS: rd(g.breakSpread), raysOn: (g.rays || []).filter((r) => r.visible).length, ray0: (g.rays || []).map(rd).find((r) => r.vis) });
        }
        return out;
      };
      return true;
    });
    assert.equal(ready, true, 'demo scene is ready and accepts the EP fixture');
    // views are built lazily on the first snapshot, so feed one before waiting for them
    await page.evaluate(() => window.__epPush(1.0, 0.05, [[1, 'burn', 0.05, 0, 0], [2, 'erosion', 0.4, 0, 0]]));
    await page.waitForFunction('window.__view.debug.views.size >= 2', { timeout: 10000 });
  });

  after(async () => {
    try { if (browser) await browser.close(); } finally { if (server) await server.close(); }
  });

  test('a real PIXI scene draws the halo, arc, flare, rays and desaturated recovery with no page errors', async () => {
    // ── A. buildup: ally burn fills to 0.92, enemy erosion to 0.50 ─────────────────────────────
    const built = await page.evaluate(async () => {
      let gt = 1.0;
      for (let i = 0; i <= 24; i++) { const f = 0.08 + (i / 24) * 0.84; await window.__epPush(gt, f, [[1, 'burn', f, 0, 0], [2, 'erosion', 0.5, 0, 0]]); gt += 1 / 30; }
      // let the interpolation catch the last pushed frame before reading back
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__epGt = gt; return window.__epRead();
    });
    await page.screenshot({ path: path.join(OUT, 'ep-buildup.png') });
    const ally = built.find((s) => s.id === 1); const enemy = built.find((s) => s.id === 2);
    assert.ok(ally && enemy, 'both element rings are mounted');
    // user request 2026-12-20: the element-coloured outer halo and the ally element-tinted trailing band are not
    // drawn any more; the remaining layers (centre disc, arc, flare, break rings, threads) still are.
    assert.equal(ally.aura.vis, false, 'ally element-coloured halo is hidden');
    assert.equal(ally.back.vis, false, 'ally element-tinted trailing band is hidden');
    assert.equal(ally.center.tint, 'ff4901');
    assert.equal(ally.main.vis, true, 'warm-white main arc visible');
    assert.ok(ally.main.tris > 80 && ally.main.tris % 2 === 0, `ally arc geometry drawn as SimpleMesh triangles, got ${ally.main.tris}`);
    assert.ok(ally.main.frac > 0.84 && ally.main.frac <= 0.921, `ally arc fraction follows fill, got ${ally.main.frac}`);
    assert.equal(enemy.aura.vis, false, 'enemy element-coloured halo is hidden');
    assert.equal(enemy.back.vis, true, 'enemy dark underlay stays visible');
    assert.equal(enemy.center.tint, '266ad0');
    assert.ok(enemy.main.tris > 30 && enemy.main.tris < ally.main.tris, 'enemy arc covers less than ally at fill 0.5');
    assert.equal(ally.flare.vis, false, 'no flare before full');
    assert.equal(ally.raysOn, 0, 'no radial threads before the break');

    // ── B. full gauge 1.0 triggers the gold flare without needing cooling ───────────────────────
    const full = await page.evaluate(async () => {
      let gt = window.__epGt; let peak = 0; let state = null; let maxW = 0;
      for (let i = 0; i < 24; i++) {
        await window.__epPush(gt, 1, [[1, 'burn', 1.0, 0, 0], [2, 'erosion', 1.0, 0, 0]]); gt += 1 / 30;
        const s = window.__epRead().find((x) => x.id === 1);
        if (s.flare.vis) maxW = Math.max(maxW, s.flare.w);
        if (s.flare.vis && s.flare.a > peak) { peak = s.flare.a; state = s; }
      }
      window.__epGt = gt; return { state, maxW, baseW: state?.aura.w ?? 0 };
    });
    assert.ok(full?.state && full.state.flare.vis, 'reaching full fill starts the gold flare');
    assert.ok(full.state.flare.a > 0.5, `flare is bright at its onset, peak alpha ${full?.state.flare.a}`);
    assert.ok(full.state.flare.w <= 120 && full.maxW > 78, `flare widens from its base size through the flare (base ${full.state.flare.w}, peak ${full.maxW})`);
    await page.screenshot({ path: path.join(OUT, 'ep-full.png') });

    // ── C. cooling: burst frame, 12 staggered threads, monotonic decay, desaturation ────────────
    const snap = await page.evaluate(async () => {
      let gt = window.__epGt; const start = gt + 0.05; const until = start + 2.0;
      let burst = null; let last = null; let mid = null; let early = null; const series = [];
      for (let i = 0; i < 130; i++) {
        await window.__epPush(gt, 0, [[1, 'burn', 0, until, 2.0], [2, 'erosion', 0, until, 2.0]]); gt += 1 / 30;
        const all = window.__epRead(); const a = all.find((x) => x.id === 1); if (!a) continue;
        if (!burst && a.raysOn > 0 && a.flare.vis) burst = { a, raysOn: a.raysOn, ray0: a.ray0 };
        if (burst && !early && a.raysOn > 0 && a.center.tint !== 'ff4901') early = a;
        last = a;
        series.push({ gt: +gt.toFixed(2), rays: a.raysOn, ct: a.center.tint, ca: a.center.a, af: a.aura.a, mf: a.main.frac, fl: a.flare.vis ? a.flare.a : 0 });
        if (!mid && a.main.frac > 0.2 && a.main.frac < 0.8 && a.raysOn === 0) mid = a;
      }
      window.__epGt = gt; return { burst, early, mid, last, series };
    });
    assert.ok(snap.burst, 'a real burst frame was observed');
    const b = snap.burst.a;
    assert.ok(snap.early, 'disc starts to desaturate while threads are still flying');
    assert.equal(b.flare.vis, true, 'burst onset carries the flare');
    assert.ok(b.flare.a > 0.6, `flare is strong on the burst frame, got ${b.flare.a}`);
    assert.equal(b.aura.vis, false, 'element-coloured halo stays hidden on the burst frame');
    assert.equal(b.back.vis, false, 'ally trailing band stays hidden on the burst frame');
    assert.equal(b.breakS.vis, true, 'break spread ring is drawn');
    assert.ok(snap.burst.raysOn >= 1 && snap.burst.raysOn <= 12, `staggered threads are live, got ${snap.burst.raysOn}`);
    assert.ok(b.ray0.w === 2.4 && b.ray0.h > 1, 'radial threads are thin sprites pointing outward');
    assert.ok(b.center.a < 0.85, 'disc has dimmed on the burst frame');
    assert.ok(snap.early.center.tint !== b.center.tint, 'disc tint changes from the raw element ink within the first frames of recovery');
    // the disc carries a breathing pulse, so alpha wobbles per frame; compare against the eventual collapse instead
    assert.ok(snap.series.some((s) => s.mf === 0 && s.ca <= 0.05), 'disc fades out with the gauge at the end of recovery');
    await page.screenshot({ path: path.join(OUT, 'ep-burst.png') });
    assert.ok(snap.mid, 'recovery mid state observed after threads expired');
    assert.equal(snap.mid.raysOn, 0, 'all radial threads expire');
    assert.ok(snap.mid.main.frac < 0.9 && snap.mid.main.frac > 0, `main arc shrinks with remaining cooling, mid frac ${snap.mid.main.frac}`);
    assert.equal(snap.mid.aura.vis, false, 'element-coloured halo stays hidden through recovery');
    assert.equal(snap.mid.back.vis, false, 'ally trailing band stays hidden through recovery');
    assert.ok(snap.mid.center.tint !== b.center.tint, 'disc keeps desaturating toward the dim ink');
    await page.screenshot({ path: path.join(OUT, 'ep-cooling.png') });
    const end = snap.last;
    if (end) {
      assert.ok(end.main.frac < snap.mid.main.frac, 'arc fraction keeps falling');
      assert.equal(end.aura.vis, false, 'element-coloured halo never reappears during recovery');
      assert.equal(end.back.vis, false, 'ally trailing band never reappears during recovery');
      assert.ok(end.flare.vis === false, 'flare is over by the end');
      assert.ok(end.main.vis === false || end.main.a < 0.2, 'arc gone or faded at the end');
    }
    assert.deepEqual(problems, [], 'no page or console errors during the run');
  });
});