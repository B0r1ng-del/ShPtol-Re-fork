// test/perf/batch2-optimizations.test.js — Batch 2 optimization & regression checks (items 4/10, 15, 16, 18, 20, 21).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BoardScene } from '../../public/js/render/board3d/scene.js';
import { FxSystem } from '../../public/js/render/fx/system.js';
import { SpineActor, purgeSpinePool, clearSpinePool, spinePoolStats } from '../../public/js/render/spine.js';
import { createAssets } from '../../public/js/assets.js';
import { SnapshotBuffer } from '../../public/js/render/interp.js';
import { hudEqual, topBarHudEqual, createHudStore } from '../../public/js/screens/game/marks.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function makeMockPixi() {
  const created = { bitmapTexts: [], sprites: [], containers: [] };
  class MockNode {
    constructor() {
      this.children = [];
      this.parent = null;
      this.visible = true;
      this.alpha = 1;
      this.tint = 0xffffff;
      this.rotation = 0;
      this.blendMode = 0;
      this.zIndex = 0;
      this.destroyed = false;
      this.position = { x: 0, y: 0, set: (x = 0, y = x) => { this.position.x = x; this.position.y = y; } };
      this.scale = { x: 1, y: 1, set: (x = 1, y = x) => { this.scale.x = x; this.scale.y = y; } };
      this.anchor = { x: 0, y: 0, set: (x = 0, y = x) => { this.anchor.x = x; this.anchor.y = y; } };
    }
    addChild(...items) {
      for (const it of items) {
        if (!it) continue;
        it.parent = this;
        this.children.push(it);
      }
      return items[0];
    }
    removeChild(it) {
      const i = this.children.indexOf(it);
      if (i >= 0) this.children.splice(i, 1);
      if (it && it.parent === this) it.parent = null;
      return it;
    }
    destroy(opts) {
      this.destroyed = true;
      if (opts?.children) {
        for (const c of this.children) c?.destroy?.(opts);
      }
      this.children.length = 0;
    }
  }
  class Container extends MockNode {
    constructor() {
      super();
      created.containers.push(this);
    }
  }
  class Graphics extends MockNode {
    clear() { return this; }
  }
  class Sprite extends MockNode {
    constructor(tex) {
      super();
      this.texture = tex || null;
      created.sprites.push(this);
    }
  }
  class BitmapText extends MockNode {
    constructor(text, style) {
      super();
      this.text = text;
      this.style = style;
      created.bitmapTexts.push(this);
    }
  }
  return {
    created,
    P: {
      Container,
      Graphics,
      Sprite,
      BitmapText,
      BLEND_MODES: { NORMAL: 0, ADD: 1 },
      Texture: { WHITE: { id: 'white' }, EMPTY: { id: 'empty' } },
    },
  };
}

function makeFakeFx() {
  const { P, created } = makeMockPixi();
  const layer = () => new P.Container();
  const cam = {
    project: (x, y, z, out = { x: 0, y: 0, s: 64, depth: 0 }) => {
      out.x = x * 64;
      out.y = y * 64 - z * 16;
      out.s = 64;
      out.depth = y;
      return out;
    },
  };
  const fx = Object.create(FxSystem.prototype);
  Object.assign(fx, {
    P,
    ctx: {
      cam: () => cam,
      settings: { quality: 'low' },
      layers: {
        groundFx: layer(),
        fxNormal: layer(),
        fxAdd: layer(),
        text: layer(),
        screen: layer(),
      },
    },
    tex: { soft: { id: 'soft' }, hex: { id: 'hex' }, ring: { id: 'ring' } },
    addPc: new P.Container(),
    normPc: new P.Container(),
    shadowLayer: new P.Container(),
    projLayer: new P.Container(),
    beams: new P.Graphics(),
    tileGfx: new P.Graphics(),
    kazdelGfx: new P.Graphics(),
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
  });
  return { fx, created };
}

describe('Batch 2 performance optimizations', () => {
  test('BoardScene.prewarm compiles once per stageKey and re-warms after setQuality()', () => {
    let compileCalls = 0;
    const bs = Object.create(BoardScene.prototype);
    bs.destroyed = false;
    bs.lost = false;
    bs.stage = { id: 's1' };
    bs.stageKey = 'stage-alpha';
    bs._compiledKey = null;
    bs.scene = { id: 'scene' };
    bs.camera = { id: 'cam' };
    bs.key = { castShadow: true };
    bs.renderer = {
      shadowMap: { enabled: true, needsUpdate: false },
      compile: (scene, camera) => {
        assert.equal(scene, bs.scene);
        assert.equal(camera, bs.camera);
        compileCalls++;
      },
    };

    assert.equal(bs.prewarm(), true);
    assert.equal(compileCalls, 1);
    assert.equal(bs.prewarm(), false, 'repeat prewarm for same stageKey is skipped');
    assert.equal(compileCalls, 1);

    bs.stageKey = 'stage-beta';
    assert.equal(bs.prewarm(), true, 'new stageKey triggers compile');
    assert.equal(compileCalls, 2);

    assert.equal(bs.setQuality('low'), true);
    assert.equal(compileCalls, 3, 'setQuality invalidates compiled key and re-warms');
  });

  test('FxSystem pools floating labels and skill auras across reuse, clear(), and destroy()', () => {
    const { fx, created } = makeFakeFx();
    const initialBitmapCount = created.bitmapTexts.length;
    const initialSpriteCount = created.sprites.length;

    // Labels pool: expire then reuse without allocating new BitmapText
    fx.numberAt(100, 200, '+4', 0xffd25a, 0.5);
    assert.equal(created.bitmapTexts.length, initialBitmapCount + 1);
    const firstLabel = created.bitmapTexts[initialBitmapCount];
    fx._updateLabels(0.6);
    assert.equal(fx.labels.length, 0);
    assert.equal(fx.labelFree.length, 1);
    assert.equal(firstLabel.visible, false);

    fx.numberAt(120, 240, '+8', 0xffffff, 0.8);
    assert.equal(created.bitmapTexts.length, initialBitmapCount + 1, 'label BitmapText is reused from labelFree');
    assert.equal(fx.labelFree.length, 0);
    assert.equal(fx.labels[0].t, firstLabel);
    assert.equal(firstLabel.text, '+8');
    assert.equal(firstLabel.visible, true);

    // Aura pool: activate, fade out, then reuse without creating new Sprite/Container
    const unitView = { id: 'u1', x: 1, y: 2, z: 0, hover: 0, alive: true, destroyed: false, info: {} };
    fx._aura(unitView, true);
    assert.equal(fx.auras.size, 1);
    const spritesAfterFirstAura = created.sprites.length;
    assert.equal(spritesAfterFirstAura, initialSpriteCount + 2, 'disc + hex sprites created once');

    fx._aura(unitView, false);
    fx._updateAuras(1.0); // fade out alpha -= dt * 3 -> <= 0
    assert.equal(fx.auras.size, 0);
    assert.equal(fx.auraFree.length, 1);
    const pooledAura = fx.auraFree[0];
    assert.equal(pooledAura.sp.visible, false);

    fx._aura({ id: 'u2', x: 2, y: 3, z: 0, hover: 0, alive: true, destroyed: false, info: {} }, true);
    assert.equal(fx.auras.size, 1);
    assert.equal(fx.auraFree.length, 0);
    assert.equal(created.sprites.length, spritesAfterFirstAura, 'aura sprites reused from auraFree');
    assert.equal(fx.auras.get('u2'), pooledAura);
    assert.equal(pooledAura.sp.visible, true);

    // clear() returns active labels/auras/rings into their pools, and destroy() frees them all
    fx.ring(0, 0, 0, 0.2, 1.0, 0xffffff, 0.5);
    fx.clear();
    assert.equal(fx.labels.length, 0);
    assert.equal(fx.labelFree.length, 1);
    assert.equal(fx.auras.size, 0);
    assert.equal(fx.auraFree.length, 1);
    assert.equal(fx.rings.length, 0);
    assert.equal(fx.ringFree.length, 1);

    const pooledRingSp = fx.ringFree[0].sp;
    fx.destroy();
    assert.equal(fx.labelFree.length, 0);
    assert.equal(fx.auraFree.length, 0);
    assert.equal(fx.ringFree.length, 0);
    assert.equal(firstLabel.destroyed, true);
    assert.equal(pooledAura.sp.destroyed, true);
    assert.equal(pooledRingSp.destroyed, true);
  });

  test('SpineActor reuses pooled PIXI.spine.Spine instances and clears on purge/LRU eviction', async () => {
    clearSpinePool();
    const prevPIXI = globalThis.PIXI;
    let ctorCalls = 0;

    class MockSpine {
      constructor(data) {
        ctorCalls++;
        this.data = data;
        this.destroyed = false;
        this.parent = null;
        this.autoUpdate = true;
        this.visible = true;
        this.renderable = true;
        this.alpha = 1;
        this.tint = 0xffffff;
        this.rotation = 0;
        this.zIndex = 0;
        this.filters = null;
        this.mask = null;
        this.position = { x: 0, y: 0, set: (x = 0, y = x) => { this.position.x = x; this.position.y = y; } };
        this.scale = { x: 1, y: 1, set: (x = 1, y = x) => { this.scale.x = x; this.scale.y = y; } };
        this.pivot = { x: 0, y: 0, set: (x = 0, y = x) => { this.pivot.x = x; this.pivot.y = y; } };
        this.skew = { x: 0, y: 0, set: (x = 0, y = x) => { this.skew.x = x; this.skew.y = y; } };
        this.stateData = { defaultMix: 0 };
        this.state = {
          timeScale: 1,
          tracks: [],
          clearListeners() {},
          clearTracks() { this.tracks.length = 0; },
          setAnimation(_track, name) {
            const entry = { animation: { name }, trackTime: 0 };
            this.tracks[0] = entry;
            return entry;
          },
        };
        this.skeleton = {
          x: 0, y: 0, scaleX: 1, scaleY: 1,
          color: { r: 1, g: 1, b: 1, a: 1 },
          slots: [],
          setToSetupPose() {},
        };
      }
      update() {}
      destroy() { this.destroyed = true; }
    }

    globalThis.PIXI = { spine: { Spine: MockSpine, Skeleton: Object } };
    try {
      const spineDataA = {
        animations: [{ name: 'Idle', duration: 1 }, { name: 'Attack', duration: 0.8 }],
        skins: [{ attachments: [] }],
      };
      const entryA = { skel: '/a.skel', atlas: '/a.atlas', anims: { idle: 'Idle', attack: 'Attack' }, animations: { Idle: 1, Attack: 0.8 } };
      const entryB = { skel: '/b.skel', atlas: '/b.atlas', anims: { idle: 'Idle' }, animations: { Idle: 1 } };

      const a1 = new SpineActor(spineDataA, entryA);
      assert.equal(ctorCalls, 1);
      const raw1 = a1.spine;
      raw1.alpha = 0.25;
      raw1.tint = 0x123456;
      a1.destroy();

      assert.deepEqual(spinePoolStats(), { total: 1, keys: 1 });
      assert.equal(raw1.destroyed, false, 'released raw spine stays alive in pool');
      assert.equal(raw1.alpha, 1, 'pooled spine resets transform/opacity');
      assert.equal(raw1.tint, 0xffffff, 'pooled spine resets tint');

      const a2 = new SpineActor(spineDataA, entryA);
      assert.equal(ctorCalls, 1, 'second SpineActor reuses pooled raw Spine instance');
      assert.equal(a2.spine, raw1);
      assert.deepEqual(spinePoolStats(), { total: 0, keys: 0 });

      a2.destroy();
      assert.equal(purgeSpinePool(spineDataA), 1);
      assert.equal(raw1.destroyed, true);
      assert.deepEqual(spinePoolStats(), { total: 0, keys: 0 });

      // End-to-end LRU eviction -> onSpineEvict -> purgeSpinePool
      const spineDataB = {
        animations: [{ name: 'Idle', duration: 1 }],
        skins: [{ attachments: [] }],
      };
      const assets = createAssets({
        spineMax: 1,
        spineEvictDelay: 0,
        loadSpine: async (e) => (e.skel === '/a.skel' ? spineDataA : spineDataB),
        unloadSpine: () => {},
      });
      const dA = await assets.spine.acquire(entryA);
      const actorA = new SpineActor(dA, entryA);
      const pooledRaw = actorA.spine;
      actorA.destroy();
      assert.deepEqual(spinePoolStats(), { total: 1, keys: 1 });
      assets.spine.release(entryA);

      // Acquiring entryB with spineMax=1 evicts idle entryA and triggers onSpineEvict -> purgeSpinePool
      await assets.spine.acquire(entryB);
      assert.equal(pooledRaw.destroyed, true, 'LRU eviction purges pooled raw Spine instances');
      assert.deepEqual(spinePoolStats(), { total: 0, keys: 0 });
      assets.spine.release(entryB);
      assets.dispose?.();
    } finally {
      clearSpinePool();
      if (prevPIXI === undefined) delete globalThis.PIXI;
      else globalThis.PIXI = prevPIXI;
    }
  });

  test('SnapshotBuffer reuses event wrappers and sheds cosmetic overflow safely', () => {
    const buf = new SnapshotBuffer({ keep: 16 });
    const events = [];
    for (let i = 0; i < 6; i++) events.push(['atk', i, 1]);
    buf.pushEvents(events, 0, 1.0);
    assert.equal(buf.events.length, 6);

    const out = [];
    buf.takeEvents(2.0, out);
    assert.equal(out.length, 6);
    assert.equal(buf.events.length, 0);
    assert.equal(buf._evFree.length, 6, 'drained event records return to _evFree');

    // Second batch reuses pooled wrappers without growing _evFree indefinitely
    buf.pushEvents([['atk', 9, 2], ['hit', 1, 2]], 0, 2.5);
    assert.equal(buf._evFree.length, 4);
    out.length = 0;
    buf.flushEvents(out);
    assert.equal(out.length, 2);
    assert.equal(buf._evFree.length, 6);

    // Overflow shedding preserves state-bearing events ('spawn') and sheds cosmetic events ('atk')
    const mixed = [];
    for (let i = 0; i < 6050; i++) mixed.push(['atk', i, 1]);
    mixed.push(['spawn', 'u9', 1]);
    buf.pushEvents(mixed, 0, 3.0);
    assert.ok(buf.events.length <= 6000, 'bounded queue trims excess cosmetic events');
    const flushed = buf.flushEvents([]);
    assert.ok(flushed.some((ev) => ev[0] === 'spawn' && ev[1] === 'u9'), 'state event survives cosmetic shedding');

    // sample() reuses record entries in provided `out` Map
    const reuseOut = new Map();
    buf.push({ t: 1.0, units: [['u1', 1, 2, 100, 100, 0, 100, 0, 0, 0, 0, null]] }, 1.0);
    const sampled1 = buf.sample(1.0, reuseOut);
    const recRef = sampled1.get('u1');
    buf.push({ t: 1.2, units: [['u1', 3, 4, 80, 100, 10, 100, 0, 0, 0, 0, null]] }, 1.2);
    const sampled2 = buf.sample(1.2, reuseOut);
    assert.equal(sampled2, reuseOut);
    assert.equal(sampled2.get('u1'), recRef, 'unit sample record is updated in place');
    assert.equal(recRef.x, 3);
    assert.equal(recRef.hp, 80);

    // Verify app.js & units.js Batch 2 allocation/reflow source contracts
    const appSrc = read('public/js/render/app.js');
    assert.match(appSrc, /!ro && frameNo % 30 === 1/, 'clientWidth/Height fallback is throttled when no ResizeObserver');
    assert.match(appSrc, /clearSpinePool\(\)/, 'app destroy clears pooled Spine instances');
    assert.match(appSrc, /trimSceneCache\(0, 1\)/, 'app destroy trims cached 3D scene packs');
    const unitsSrc = read('public/js/render/units.js');
    assert.match(unitsSrc, /const TUR_C =/, 'DeviceView uses scratch TUR_C projection object');
    assert.match(unitsSrc, /const TUR_T =/, 'DeviceView uses scratch TUR_T projection object');
  });

  test('HUD feed store isolates high-frequency battle ticks from GameScreen', () => {
    const store = createHudStore(null);
    const received = [];
    const unsub = store.subscribe((v) => received.push(v));

    const snapA = { killed: 1, resolved: 1, total: 10, dp: 20, dpExact: 20.1, gameTime: 1.0, boss: null, grav: null, kazdel: [] };
    assert.equal(store.set(snapA), true);
    assert.equal(received.length, 1);

    // Identical payload values with new object reference should not emit
    const snapACopy = { ...snapA, kazdel: [] };
    assert.equal(store.set(snapACopy), false);
    assert.equal(received.length, 1);

    // DP/gameTime change updates hudEqual subscribers (CombatHud) but skips topBarHudEqual (TopBar)
    const snapDpTick = { ...snapA, dp: 21, dpExact: 21.4, gameTime: 1.2 };
    assert.equal(hudEqual(snapA, snapDpTick), false);
    assert.equal(topBarHudEqual(snapA, snapDpTick), true, 'TopBar skips pure DP/gameTime ticks');
    assert.equal(store.set(snapDpTick), true);
    assert.equal(received.length, 2);

    // Kill / boss HP change is observed by topBarHudEqual
    const snapKillTick = { ...snapDpTick, resolved: 2, boss: { hp: 500, max: 1000 } };
    assert.equal(topBarHudEqual(snapDpTick, snapKillTick), false);
    unsub();

    // Verify screens/game.js wiring preserves HudConsumer isolation & no MatchScreen [hud, setHud] state
    const gameSrc = read('public/js/screens/game.js');
    const idx = gameSrc.indexOf('function MatchScreen(');
    assert.ok(idx > 0, 'MatchScreen definition found');
    const matchScreenSrc = gameSrc.slice(idx);
    assert.doesNotMatch(matchScreenSrc, /const \[hud, setHud\] = useState/, 'MatchScreen no longer holds root hud useState');
    assert.match(matchScreenSrc, /createHudStore\(null\)/);
    assert.match(matchScreenSrc, /<\$\{HudConsumer\} feed=\$\{hudFeed\} eq=\$\{topBarHudEqual\}/);
    assert.match(matchScreenSrc, /<\$\{HudConsumer\} feed=\$\{hudFeed\} eq=\$\{hudEqual\}/);
  });
});
