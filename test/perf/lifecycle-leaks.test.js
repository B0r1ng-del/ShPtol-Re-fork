// test/perf/lifecycle-leaks.test.js — client WebGL/Spine/VFX/timer teardown & server multi-match lifecycle + event-loop snapshot (items 14, 25, 29, 32, 33, 34).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { monitorEventLoopDelay } from 'node:perf_hooks';

import { releaseGl as releaseGlFromPixi } from '../../public/js/render/app/pixi.js';
import { releaseGl as releaseGlFromHost } from '../../public/js/render/app/host.js';
import { OfficialFx } from '../../public/js/render/vfx/system.js';
import { createAssets } from '../../public/js/assets.js';
import { createEventLoopSampler } from '../../server/health/eventLoop.js';
import { makeMatch } from '../match/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, '..', '_backup', 'perf-report');
const MB = 2 ** 20;

const snapshotReport = {
  generated: new Date().toISOString(),
  env: { node: process.version, platform: process.platform, arch: process.arch, cores: os.cpus().length },
  matches: 0,
  heapBaseMB: 0,
  heapAfterMB: 0,
  heapGrowthMB: 0,
  eventLoopMaxMs: 0,
  eventLoopP99Ms: 0,
};

function heapMB() {
  if (typeof global.gc === 'function') global.gc();
  return Math.round((process.memoryUsage().heapUsed / MB) * 100) / 100;
}

describe('lifecycle leaks and performance snapshot', () => {
  test('battle reset invalidates late images and preloads without replacing a newer decode', async () => {
    const sys = new OfficialFx({ P: { Container: class {} }, tier: 'full' });
    const lib = sys.lib;
    lib.init = async () => true;
    lib.texInfo = async () => ({});
    lib.groups = { 'fx/tex': { a: { path: '/a' } } };
    const started = Promise.withResolvers(), old = Promise.withResolvers();
    lib._image = () => { started.resolve(); return old.promise; };
    const pending = lib.loadTexture('a');
    await started.promise;
    const def = Promise.withResolvers();
    lib.load = () => def.promise;
    const preload = lib.preload(['late']);
    sys.clear();
    def.resolve({ textures: ['b'], refs: [] });
    await preload;
    assert.equal(lib.imageLoads.size, 0);
    lib._image = async () => ({ image: {} });
    const current = await lib.loadTexture('a');
    let closed = 0;
    old.resolve({ image: { close() { closed++; } } });
    assert.equal(await pending, null);
    assert.equal(closed, 1);
    assert.equal(lib.images.get('a|0'), current);
    for (let i = 0; i < 100; i++) sys._recycle({ lite: false, def: {}, owner: {}, data: {} });
    assert.equal(sys.pool.size, 32);
    for (const [fx] of sys.pool.values()) {
      assert.equal(fx.owner, null);
      assert.equal(fx.data, null);
    }
    sys.setTier('off');
    assert.equal(sys.pool.size + lib.images.size, 0);
    sys.destroy();
  });

  before(() => { fs.mkdirSync(OUT, { recursive: true }); });
  after(() => {
    try { fs.writeFileSync(path.join(OUT, 'lifecycle-leaks.json'), JSON.stringify(snapshotReport, null, 2)); } catch { /* convenience only */ }
  });

  test('releaseGl lives in pixi.js, is re-exported by host.js, and isolates target WebGL context', () => {
    assert.equal(releaseGlFromPixi, releaseGlFromHost, 'host.js re-exports pixi.js releaseGl');
    const UID = 11;
    const mkBt = () => ({ _glTextures: { [UID]: { tex: 1 }, 3: { tex: 2 } } });
    const shared = [mkBt(), mkBt()];
    const destroyed = [];
    const ts = {
      managedTextures: shared.slice(),
      destroyTexture(bt) {
        destroyed.push(bt);
        delete bt._glTextures[UID];
      },
    };
    const disposed = [];
    const mkSys = (name) => ({ disposeAll(lost) { disposed.push([name, lost]); } });
    const prog = { glPrograms: { [UID]: { program: 'p11' }, 3: { program: 'p3' } } };
    const gl = { deleted: [], deleteProgram(p) { this.deleted.push(p); } };
    const prevPixi = globalThis.PIXI;
    globalThis.PIXI = { ...prevPixi, utils: { ...(prevPixi?.utils || {}), ProgramCache: { shader: prog } } };
    try {
      releaseGlFromPixi({
        CONTEXT_UID: UID,
        gl,
        texture: ts,
        geometry: mkSys('geometry'),
        buffer: mkSys('buffer'),
        framebuffer: mkSys('framebuffer'),
      });
    } finally {
      globalThis.PIXI = prevPixi;
    }

    assert.deepEqual(destroyed, shared);
    assert.equal(ts.managedTextures.length, 0);
    for (const bt of shared) assert.deepEqual(Object.keys(bt._glTextures), ['3']);
    assert.deepEqual(disposed.sort((a, b) => a[0].localeCompare(b[0])), [
      ['buffer', false],
      ['framebuffer', false],
      ['geometry', false],
    ]);
    assert.deepEqual(Object.keys(prog.glPrograms), ['3']);
    assert.deepEqual(gl.deleted, ['p11']);
    assert.doesNotThrow(() => releaseGlFromPixi(null));
    assert.doesNotThrow(() => releaseGlFromPixi({}));
  });

  test('OfficialFx.destroy clears pool/queues/items, disposes containers, and scopes lib cleanup by ownership', () => {
    class MockContainer {
      constructor() { this.destroyed = false; }
      destroy() { this.destroyed = true; }
    }

    let glDestroyed = 0;
    const owned = new OfficialFx({ P: { Container: MockContainer }, renderer: null, cam: () => null, tier: 'full' });
    let ownedDropCalls = 0;
    owned.lib.dropImages = () => { ownedDropCalls++; };
    owned.glr = { destroy() { glDestroyed++; } };
    owned.pool.set('k', [{}]);
    owned.warmQueue.push({ id: 'w' });
    owned.items.ground.push({});
    owned.items.over.push({});
    owned.destroy();

    assert.equal(owned.pool.size, 0);
    assert.equal(owned.warmQueue.length, 0);
    assert.equal(owned.items.ground.length, 0);
    assert.equal(owned.items.over.length, 0);
    assert.equal(owned.glr, null);
    assert.equal(glDestroyed, 1);
    assert.equal(ownedDropCalls, 1);
    assert.equal(owned.ground.destroyed, true);
    assert.equal(owned.over.destroyed, true);

    let sharedDrops = 0;
    let sharedForgets = 0;
    const sharedLib = {
      available: true,
      has: () => true,
      dropImages() { sharedDrops++; },
      forgetGpu() { sharedForgets++; },
    };
    const sharedFx = new OfficialFx({ P: { Container: MockContainer }, renderer: null, cam: () => null, lib: sharedLib, tier: 'lite' });
    sharedFx.destroy();
    assert.equal(sharedDrops, 0);
    assert.equal(sharedForgets, 1);

    const minimalFx = new OfficialFx({ P: { Container: class {} }, renderer: null, cam: () => null, lib: { available: false, has: () => false }, tier: 'off' });
    assert.doesNotThrow(() => minimalFx.destroy());
  });

  test('assets.spine acquire/release remains balanced across concurrent successes and failures', async () => {
    const store = createAssets({
      loadSpine: async (entry) => {
        if (entry.skel.includes('fail')) throw new Error('spine load failure');
        return { skeleton: { skel: entry.skel } };
      },
      unloadSpine: () => {},
      spineEvictDelay: 0,
      spineQuietDelay: 0,
    });
    const okEntry = { skel: '/test_ok.skel', atlas: '/test_ok.atlas', anims: { idle: 'Idle' } };
    const failEntry = { skel: '/test_fail.skel', atlas: '/test_fail.atlas', anims: { idle: 'Idle' } };

    const [a, b] = await Promise.all([store.spine.acquire(okEntry), store.spine.acquire(okEntry)]);
    assert.equal(a, b);
    assert.equal(store.spine.stats().refs, 2);

    store.spine.release(okEntry);
    assert.equal(store.spine.stats().refs, 1);
    store.spine.release(okEntry);
    assert.equal(store.spine.stats().refs, 0);

    await assert.rejects(store.spine.acquire(failEntry), /spine load failure/);
    assert.equal(store.spine.stats().refs, 1);
    store.spine.release(failEntry);
    assert.equal(store.spine.stats().refs, 0);

    store.spine.clear();
  });

  test('UI PIXI views and game.js timers maintain paired GL/Spine/timer teardown contracts', () => {
    const uiPaths = [
      'public/js/ui/shopPresentation.js',
      'public/js/ui/assistant/renderer.js',
      'public/js/ui/themeCharacter.js',
      'public/js/ui/nativeBattleReady.js',
    ];
    for (const rel of uiPaths) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      const relPos = src.indexOf('releaseGl(');
      const destPos = src.indexOf('app.destroy(');
      assert.ok(relPos !== -1, `${rel} calls releaseGl`);
      assert.ok(destPos !== -1 && relPos < destPos, `${rel} calls releaseGl before app.destroy`);
    }

    for (const rel of ['public/js/ui/themeCharacter.js', 'public/js/ui/nativeBattleReady.js']) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.match(src, /assets\.spine\.acquire\(/, `${rel} acquires spine via assets.spine`);
      assert.match(src, /assets\.spine\.release\(/, `${rel} releases spine via assets.spine`);
      assert.doesNotMatch(src, /\bloadSpineData\(/, `${rel} does not bypass ref-counted spine cache`);
    }

    const gameSrc = fs.readFileSync(path.join(ROOT, 'public/js/screens/game.js'), 'utf8');
    assert.match(gameSrc, /clearTimeout\(skillPickTimerRef\.current\.id\)/, 'game.js clears skillPickTimerRef on unmount');
    assert.match(gameSrc, /for\s*\(\s*const\s+h\s+of\s+heldRef\.current\.values\(\)\s*\)\s*\{\s*if\s*\(h\?\.timer\)\s*clearTimeout\(h\.timer\)/, 'game.js clears heldRef timers on unmount');
  });

  test('repeated Match start/dispose cycles release timers and keep event-loop latency and heap bounded', async () => {
    const hist = monitorEventLoopDelay({ resolution: 20 });
    const sampler = createEventLoopSampler({
      histogram: hist,
      log: { info() {}, warn() {}, error() {} },
      windowMs: 60000,
    });
    sampler.start();

    const warmup = makeMatch({ humans: 1, bots: 3, botRehearsal: 0, seed: 100 });
    warmup.m.start();
    warmup.m.dispose();

    const baseHeap = heapMB();
    const MATCHES = 6;
    for (let i = 1; i <= MATCHES; i++) {
      const h = makeMatch({ humans: 1, bots: 3, botRehearsal: 0, seed: 100 + i });
      h.m.start();
      h.toPrep(1);
      h.m.dispose();
      h.m.dispose();
      assert.equal(h.m.disposed, true);
      assert.equal(h.m._timers.size, 0);
      assert.equal(h.m._pubTimer, null);
      assert.equal(h.m._offerTimers.size, 0);
      assert.equal(h.m._offerResume, null);
      assert.equal(h.m._rehearsalTasks.size, 0);
      if (i % 2 === 0) await new Promise((resolve) => setTimeout(resolve, 25));
    }

    const afterHeap = heapMB();
    const growth = Math.round((afterHeap - baseHeap) * 100) / 100;
    const loopSnap = sampler.snapshot();
    sampler.stop();

    snapshotReport.matches = MATCHES;
    snapshotReport.heapBaseMB = baseHeap;
    snapshotReport.heapAfterMB = afterHeap;
    snapshotReport.heapGrowthMB = growth;
    snapshotReport.eventLoopMaxMs = loopSnap.max;
    snapshotReport.eventLoopP99Ms = loopSnap.p99;

    assert.ok(growth < 150, `heap grew ${growth} MB across ${MATCHES} match cycles (${baseHeap} -> ${afterHeap})`);
    assert.ok(Number.isFinite(loopSnap.max) && loopSnap.max < 2000, `event-loop max delay reasonable (${loopSnap.max} ms)`);
  });
});
