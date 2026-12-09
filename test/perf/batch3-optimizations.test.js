// test/perf/batch3-optimizations.test.js — Batch 3 optimization & regression checks (items 19, 22, 23, 30, 31).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { installFakePixi } from '../render/fakepixi.js';
import { TileField } from '../../public/js/render/tiles.js';
import { FxSystem } from '../../public/js/render/fx/system.js';
import { DeviceView } from '../../public/js/render/units.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function makeCam() {
  return {
    version: 1,
    tx: 0,
    project(x, y, z, out = { x: 0, y: 0, s: 64, depth: 0 }) {
      out.x = 400 + x * 48;
      out.y = 300 - y * 32 - z * 24;
      out.s = 48;
      out.depth = y;
      return out;
    },
    scaleAt() { return 48; },
    depthOf(x, y, z) { return y - z * 0.1; },
  };
}

function makeTrackedGraphics(P) {
  const g = new P.Graphics();
  g.clearCalls = 0;
  g.polygons = [];
  const origClear = g.clear.bind(g);
  g.clear = () => {
    g.clearCalls++;
    return origClear();
  };
  const origPoly = g.drawPolygon.bind(g);
  g.drawPolygon = (pts) => {
    g.polygons.push(pts);
    return origPoly(pts);
  };
  return g;
}

function makeFakeFx(P, cam) {
  const layer = () => new P.Container();
  const fx = Object.create(FxSystem.prototype);
  const beams = makeTrackedGraphics(P);
  const tileGfx = makeTrackedGraphics(P);
  const kazdelGfx = makeTrackedGraphics(P);
  Object.assign(fx, {
    P,
    ctx: {
      cam: () => cam,
      fieldRect: () => ({ r0: 8, r1: 12, c0: 1, c1: 11 }),
      heightAt: () => 0,
      settings: { quality: 'low' },
      layers: {
        groundFx: layer(),
        fxNormal: layer(),
        fxAdd: layer(),
        text: layer(),
        screen: layer(),
      },
    },
    tex: { soft: P.Texture.WHITE, hex: P.Texture.WHITE, ring: P.Texture.WHITE },
    addPc: new P.Container(),
    normPc: new P.Container(),
    shadowLayer: new P.Container(),
    projLayer: new P.Container(),
    beams,
    tileGfx,
    kazdelGfx,
    tintSprite: new P.Sprite(P.Texture.WHITE),
    vignette: new P.Sprite(P.Texture.EMPTY),
    parts: [],
    freeAdd: [],
    freeNorm: [],
    projs: [],
    projFree: [],
    locks: [],
    lockFree: [],
    beamList: [],
    flames: [],
    nums: [],
    _numPools: new Map(),
    auras: new Map(),
    auraFree: [],
    rings: [],
    ringFree: [],
    pops: [],
    zones: [],
    labels: [],
    labelFree: [],
    tileFlashes: [],
    kazdelWarnings: [],
    kazdelGameTime: 0,
    tintT: 0,
    vigT: 0,
    time: 0,
    _p: { x: 0, y: 0, s: 0, depth: 0 },
    _q: { x: 0, y: 0, s: 0, depth: 0 },
    _g: { x: 0, y: 0, s: 0, depth: 0 },
    _beamsDrawn: false,
    _tileFlashDrawn: false,
    _kazdelDrawn: false,
    _kazdelCamVersion: -1,
    _kazdelDrawTime: -1,
    _kazdelDirty: false,
  });
  return { fx, P, beams, tileGfx, kazdelGfx };
}

describe('Batch 3 performance optimizations', () => {
  test('TileField._drawBoxes caches geometry across steady frames and rebuilds on camera/flash change', () => {
    const fake = installFakePixi();
    try {
      const P = globalThis.PIXI;
      const field = new TileField({
        ground: new P.Container(),
        overlay: new P.Container(),
        props: new P.Container(),
        anim: new P.Container(),
      });
      const cam = makeCam();
      field.cam = cam;
      const objBox = { r: 9, c: 2, gate: false, g: makeTrackedGraphics(P), camVersion: -1, color: -1, overBright: false };
      const gateBox = { r: 10, c: 0, gate: true, g: makeTrackedGraphics(P), camVersion: -1, color: -1, overBright: false };
      field.boxes.push(objBox, gateBox);

      field.time = 0.2;
      field._drawBoxes();
      assert.equal(objBox.g.clearCalls, 1);
      assert.equal(gateBox.g.clearCalls, 1);
      const alpha0 = objBox.g.alpha;
      assert.ok(alpha0 > 0.7 && alpha0 <= 1);

      for (let i = 0; i < 10; i++) {
        field.time += 0.15;
        field._drawBoxes();
      }
      assert.equal(objBox.g.clearCalls, 1, 'steady objective box skips Graphics rebuild');
      assert.equal(gateBox.g.clearCalls, 1, 'steady gate box skips Graphics rebuild');
      assert.notEqual(objBox.g.alpha, alpha0, 'alpha pulse still updates each frame');

      // Leak flash updates color/overBright and forces objective rebuild once
      field.flashes.push({ r: 9, c: 2, t: 0.1 });
      field._drawBoxes();
      assert.equal(objBox.g.clearCalls, 2);
      assert.equal(gateBox.g.clearCalls, 1);

      // Camera movement invalidates both boxes once
      cam.version++;
      field.flashes.length = 0;
      field._drawBoxes();
      assert.equal(objBox.g.clearCalls, 3);
      assert.equal(gateBox.g.clearCalls, 2);
    } finally {
      fake.restore();
    }
  });

  test('TileField._drawFlow skips clear when blowers stay empty and clears once on transition', () => {
    const fake = installFakePixi();
    try {
      const P = globalThis.PIXI;
      const field = new TileField({
        ground: new P.Container(),
        overlay: new P.Container(),
        props: new P.Container(),
        anim: new P.Container(),
      });
      field.cam = makeCam();
      let flowClears = 0;
      const origClear = field.flowGfx.clear.bind(field.flowGfx);
      field.flowGfx.clear = () => {
        flowClears++;
        return origClear();
      };

      field._drawFlow();
      field._drawFlow();
      assert.equal(flowClears, 0, 'no redundant clear while empty');

      field.blowers.push({ dev: { rangeTiles: [[9, 4], [9, 5]] }, row: 9, col: 3, dir: 'RIGHT' });
      field._drawFlow();
      assert.equal(flowClears, 1);

      field.blowers.length = 0;
      field._drawFlow();
      field._drawFlow();
      assert.equal(flowClears, 2, 'clears once when transitioning back to empty');
    } finally {
      fake.restore();
    }
  });

  test('FxSystem empty-skip dirty flags and non-aliased polygon points work cleanly', () => {
    const fake = installFakePixi();
    try {
      const cam = makeCam();
      const { fx, beams, tileGfx, kazdelGfx } = makeFakeFx(globalThis.PIXI, cam);

      // 1) Beams empty skip
      fx._updateBeams(0.016);
      fx._updateBeams(0.016);
      assert.equal(beams.clearCalls, 0);
      const vA = { x: 1, y: 9, z: 0 }, vB = { x: 3, y: 9, z: 0 };
      fx.beamList.push({ a: vA, b: vB, color: 0xffaa00, t: 0, dur: 0.05, jitter: 1, chain: false, seed: 1 });
      fx._updateBeams(0.016);
      assert.equal(beams.clearCalls, 1);
      fx._updateBeams(0.1);
      fx._updateBeams(0.016);
      assert.equal(beams.clearCalls, 2);

      // 2) Tile flashes: no aliasing across tiles & empty skip
      fx._updateTileFlashes(0.016);
      assert.equal(tileGfx.clearCalls, 0);
      fx.tileFlash([[9, 4], [9, 5]], 0x33ddff, 0.2, false);
      fx._updateTileFlashes(0.016);
      assert.equal(tileGfx.clearCalls, 1);
      assert.equal(tileGfx.polygons.length, 2);
      assert.notEqual(tileGfx.polygons[0], tileGfx.polygons[1], 'drawPolygon arrays must not alias');
      assert.notDeepEqual(tileGfx.polygons[0], tileGfx.polygons[1]);
      fx._updateTileFlashes(0.25);
      fx._updateTileFlashes(0.016);
      assert.equal(tileGfx.clearCalls, 2);

      // 3) Kazdel warnings: dirty flag, coordinate change at same gameTime, non-aliasing, empty skip
      fx._updateKazdel();
      assert.equal(kazdelGfx.clearCalls, 0);
      fx.syncKazdel([{ ownerId: 'p1', stage: 2, warning: { x: 4, y: 9, until: 10 } }], 1.0);
      fx._updateKazdel();
      assert.equal(kazdelGfx.clearCalls, 1);
      assert.ok(kazdelGfx.polygons.length > 1);
      assert.notEqual(kazdelGfx.polygons[0], kazdelGfx.polygons[1], 'kazdel polygons must not alias');
      assert.notDeepEqual(kazdelGfx.polygons[0], kazdelGfx.polygons[1]);

      // Repeat same frame -> skipped
      fx._updateKazdel();
      assert.equal(kazdelGfx.clearCalls, 1);

      // Warning coordinates change at same gameTime -> must redraw
      fx.syncKazdel([{ ownerId: 'p1', stage: 2, warning: { x: 5, y: 9, until: 10 } }], 1.0);
      fx._updateKazdel();
      assert.equal(kazdelGfx.clearCalls, 2);

      // Empty transition clears once
      fx.syncKazdel([], 1.0);
      fx._updateKazdel();
      fx._updateKazdel();
      assert.equal(kazdelGfx.clearCalls, 3);
    } finally {
      fake.restore();
    }
  });

  test('DeviceView turret caches idle geometry and redraws on attack even at dt=0', () => {
    const fake = installFakePixi();
    try {
      const P = globalThis.PIXI;
      const cam = makeCam();
      const ctx = {
        P,
        layers: { units: new P.Container(), bars: new P.Container() },
      };
      const dev = new DeviceView(ctx, { id: 'tur-1', defId: 'turret', x: 4, y: 9, maxHp: 100, facing: 1 });
      assert.equal(dev.turret, true);
      let clearCalls = 0;
      const origClear = dev.gfx.clear.bind(dev.gfx);
      dev.gfx.clear = () => {
        clearCalls++;
        return origClear();
      };

      // Initial draw
      dev.update(0.016, cam, 0.1);
      assert.equal(clearCalls, 1);

      // Idle frames should not redraw
      for (let i = 0; i < 6; i++) dev.update(0.016, cam, 0.2 + i * 0.016);
      assert.equal(clearCalls, 1);

      // Attack at dt === 0 still triggers redraw because fire changed
      dev.onAttack({ x: 6, y: 10 });
      dev.update(0, cam, 0.3);
      assert.equal(clearCalls, 2);

      // Settle aim and muzzle flash
      for (let i = 0; i < 80; i++) dev.update(0.05, cam, 0.4 + i * 0.05);
      const settledCalls = clearCalls;
      for (let i = 0; i < 6; i++) dev.update(0.016, cam, 5.0 + i * 0.016);
      assert.equal(clearCalls, settledCalls, 'settled turret stops clearing');

      // Camera change redraws once
      cam.version++;
      dev.update(0.016, cam, 5.2);
      assert.equal(clearCalls, settledCalls + 1);
      dev.update(0.016, cam, 5.25);
      assert.equal(clearCalls, settledCalls + 1);
    } finally {
      fake.restore();
    }
  });

  test('CSS compositing and layout containment obey repository guardrails', () => {
    const uiFixes = read('public/css/ui-fixes.css');
    const gameCss = read('public/css/screens/game.css');
    const dynCss = read('public/css/dynamic-ui.css');

    const scanRule = /\.simulation-map:before\{[^}]*\}/.exec(uiFixes)?.[0] || '';
    const scanKf = /@keyframes ship-scan\{[\s\S]*?\}\}/.exec(uiFixes)?.[0] || '';
    assert.match(scanRule, /height:100%/);
    assert.doesNotMatch(scanRule, /box-shadow:/);
    assert.match(scanKf, /transform:translateY\(12%\)/);
    assert.match(scanKf, /transform:translateY\(78%\)/);
    assert.doesNotMatch(scanKf, /\btop:/);

    assert.match(gameCss, /\.gm__field\s*\{[^}]*contain:\s*layout style/);
    const bondsBlock = /\.gm__bonds\s*\{[^}]*\}/.exec(gameCss)?.[0] || '';
    assert.doesNotMatch(bondsBlock, /\btransform\s*:/);

    for (const sel of ['\\.dynamic-ui-host', '\\.native-prompt-layer', '\\.native-broadcast-host']) {
      assert.match(dynCss, new RegExp(`${sel}\\s*\\{[^}]*contain:\\s*layout style`));
    }
    assert.doesNotMatch(dynCss, /!important/);

    for (const css of [uiFixes, gameCss, dynCss]) {
      const activeCss = css.replace(/\/\*[\s\S]*?\*\//g, '');
      assert.doesNotMatch(activeCss, /:has\(/);
      assert.doesNotMatch(activeCss, /contain:\s*[^;]*paint/);
    }
  });

  test('main.js lazy-loads GameScreen & rehearsal and trims static module graph', () => {
    const seen = new Set();
    const walk = (rel) => {
      if (seen.has(rel)) return;
      seen.add(rel);
      let src;
      try { src = read(rel); } catch { return; }
      for (const m of src.matchAll(/^\s*(?:import|export)\s+(?:[^'";`]*?\s+from\s+)?['"]([^'"]+)['"]/gm)) {
        if (m[1].startsWith('.')) walk(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
      }
    };
    walk('public/js/main.js');

    assert.equal(seen.has('public/js/screens/game.js'), false, 'screens/game.js must be dynamically imported');
    assert.equal(seen.has('public/js/battle/rehearsal.js'), false, 'battle/rehearsal.js must be dynamically imported');
    assert.ok(seen.size < 310, `expected < 310 static modules after lazy loading, got ${seen.size}`);

    const mainSrc = read('public/js/main.js');
    assert.match(mainSrc, /import\s+['"]\.\/ui\/compat\.js['"];/);
    assert.match(mainSrc, /waitForFonts\(350\)/);
    assert.doesNotMatch(mainSrc, /waitForFonts\(1200\)/);
    assert.match(mainSrc, /data\.loadAll\(GAME_FILES\)\.then\(\(\) => preloadBootArt\(\), \(\) => \{\}\);/);
    assert.match(mainSrc, /loadGameScreen\(\)\.catch\(\(\) => \{\}\);/);
    assert.match(mainSrc, /rehearsal\?\.warm\?\.\(\);/);
  });
});
