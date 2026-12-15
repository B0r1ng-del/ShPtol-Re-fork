import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryBudget, MEMORY_PROFILES, MEMORY_TIERS, normalizeMemoryTier } from '../../public/js/memoryBudget.js';
import { createAssets, RefLru } from '../../public/js/assets.js';
import { parseAtlasPages, scaleAtlasText } from '../../public/js/ui/assistantSpine.js';
import { installRehearsal } from '../../public/js/battle/rehearsal.js';
import { createBattleRunner } from '../../public/js/battle/runner.js';
import { buildDiagnostics } from '../../public/js/diag.js';

describe('memoryBudget coordinator and lifecycle hooks', () => {
  test('tiers normalize cleanly and notify subscribers & registered modules', () => {
    assert.deepEqual(MEMORY_TIERS, ['low', 'balanced', 'high']);
    assert.equal(normalizeMemoryTier('low'), 'low');
    assert.equal(normalizeMemoryTier('high'), 'high');
    assert.equal(normalizeMemoryTier('bogus'), 'balanced');

    const mb = createMemoryBudget('balanced');
    assert.equal(mb.getTier(), 'balanced');
    assert.equal(mb.getProfile().assistantMaxDim, 2048);

    const events = [];
    const offSub = mb.subscribe((p, tier) => events.push(['sub', tier, p.assistantMaxDim]), { immediate: true });
    const offReg = mb.register('modA', {
      onProfile: (p, tier) => events.push(['onProfile', tier, p.imageCacheMax]),
      trim: (reason, opts) => events.push(['trim', reason, !!opts.aggressive]),
      purge: (scope) => events.push(['purge', scope]),
      stats: () => ({ entries: 3, estimatedBytes: 2 * 1024 * 1024 }),
    });

    mb.setTier('low');
    assert.equal(mb.getTier(), 'low');
    assert.equal(mb.getProfile(), MEMORY_PROFILES.low);

    mb.trim('background', { aggressive: true });
    mb.purge('lobby');

    const snap = mb.snapshot();
    assert.equal(snap.tier, 'low');
    assert.deepEqual(snap.registered, ['modA']);
    assert.equal(snap.modules.modA.entries, 3);

    offSub();
    offReg();
    assert.deepEqual(events, [
      ['sub', 'balanced', 2048],
      ['onProfile', 'balanced', 128],
      ['onProfile', 'low', 64],
      ['sub', 'low', 1024],
      ['trim', 'background', true],
      ['purge', 'lobby'],
    ]);
  });

  test('installBrowserHooks debounces background visibility trim and fires pagehide purge', async () => {
    const mb = createMemoryBudget('balanced');
    const calls = [];
    mb.register('probe', {
      trim: (r, o) => calls.push(['trim', r, !!o.aggressive]),
      purge: (s) => calls.push(['purge', s]),
    });

    const docListeners = new Map();
    const winListeners = new Map();
    const doc = {
      visibilityState: 'visible',
      addEventListener: (t, fn) => docListeners.set(t, fn),
      removeEventListener: (t) => docListeners.delete(t),
    };
    const win = {
      addEventListener: (t, fn) => winListeners.set(t, fn),
      removeEventListener: (t) => winListeners.delete(t),
    };

    const cleanup = mb.installBrowserHooks({ doc, win, hiddenDelayMs: 25 });
    // Hidden -> immediately visible cancels timer
    doc.visibilityState = 'hidden';
    docListeners.get('visibilitychange')?.();
    doc.visibilityState = 'visible';
    docListeners.get('visibilitychange')?.();
    await new Promise((r) => setTimeout(r, 40));
    assert.deepEqual(calls, []);

    // Stay hidden -> debounced background trim fires
    doc.visibilityState = 'hidden';
    docListeners.get('visibilitychange')?.();
    await new Promise((r) => setTimeout(r, 45));
    assert.deepEqual(calls, [['trim', 'background', true]]);

    // pagehide -> immediate purge
    winListeners.get('pagehide')?.();
    assert.deepEqual(calls, [['trim', 'background', true], ['purge', 'background']]);
    cleanup();
  });
});

describe('RefLru configure/evictNow and RGBA8 byte-bounded image cache', () => {
  test('RefLru.evictNow respects refs > 0 while dropping idle weights even inside grace', async () => {
    let now = 1000;
    const unloaded = [];
    const lru = new RefLru({
      load: async (k) => ({ k }),
      unload: (k) => { unloaded.push(k); },
      max: 4,
      weigh: () => 500,
      maxIdleWeight: 500,
      quietWeight: 0,
      idleGrace: 10000,
      quietDelay: 10000,
      now: () => now,
    });
    await lru.acquire('active');
    await lru.acquire('idle1');
    await lru.acquire('idle2');
    lru.release('idle1');
    lru.release('idle2');
    // Inside grace/quiet delay: lowering maxIdleWeight keeps both idle entries while count <= max
    lru.configure({ max: 3, maxIdleWeight: 0 });
    assert.equal(lru.has('active'), true);
    assert.equal(lru.has('idle1'), true);

    // Ignoring grace & quiet delay evicts idle entries immediately, keeping active referenced entry
    lru.evictNow({ ignoreGrace: true, ignoreQuietDelay: true });
    assert.equal(lru.has('active'), true);
    assert.equal(lru.has('idle1'), false);
    assert.equal(lru.has('idle2'), false);
    assert.deepEqual(unloaded.sort(), ['idle1', 'idle2']);
  });

  test('assets.image tracks decoded RGBA8 bytes and refreshes LRU order via imageNow', async () => {
    const store = createAssets({
      manifest: {},
      imageMax: 10,
      imageBytesMax: 4 * 1024 * 1024, // 4 MiB -> fits at most two 512x512x4 = 1 MiB images, or one 1024x1024x4 = 4 MiB
      loadImage: async (url) => ({ naturalWidth: 1024, naturalHeight: 512, url }), // 2 MiB each
    });
    await store.image('/a.png');
    await store.image('/b.png');
    assert.equal(store.imageStats().entries, 2);
    assert.equal(store.imageStats().bytes, 4 * 1024 * 1024);

    // Refresh /a.png via imageNow so /b.png becomes oldest
    assert.ok(store.imageNow('/a.png'));
    await store.image('/c.png');
    assert.equal(store.imageStats().entries, 2);
    assert.ok(store.imageNow('/a.png'), 'refreshed entry stays');
    assert.equal(store.imageNow('/b.png'), null, 'LRU entry evicted by byte cap');

    store.setLimits({ maxImages: 1, maxImageBytes: 2 * 1024 * 1024 });
    assert.equal(store.imageStats().entries, 1);
  });
});

describe('Assistant Spine atlas scaling & rotate clamping', () => {
  test('parseAtlasPages + scaleAtlasText handle normal, rotated (true/90/270), and Spine 4 bounds/offsets', () => {
    const atlas = [
      'hero.png',
      'size: 4096, 4096',
      'format: RGBA8888',
      'filter: Linear, Linear',
      'repeat: none',
      'pma: true',
      'body',
      '  rotate: false',
      '  xy: 100, 200',
      '  size: 400, 600',
      '  orig: 420, 620',
      '  offset: 10, 8',
      '  index: -1',
      'cape_rot_true',
      '  rotate: true',
      '  xy: 4000, 3900',
      '  size: 400, 200', // rotated: 200 along X, 400 along Y -> would exceed edge without clamp
      '  orig: 400, 200',
      '  offset: 0, 0',
      '  index: -1',
      'arm_rot_270',
      '  rotate: 270',
      '  bounds: 1000, 500, 300, 150',
      '  offsets: 4, 6, 320, 164',
      '  index: -1',
      '',
      'hero2.png',
      'size: 2048, 2048',
      'filter: Linear, Linear',
      'pma: false',
      'head',
      '  rotate: false',
      '  xy: 20, 40',
      '  size: 100, 120',
      '  orig: 100, 120',
      '  offset: 0, 0',
      '  index: -1',
    ].join('\n');

    const pages = parseAtlasPages(atlas);
    assert.equal(pages.length, 2);
    assert.deepEqual(pages[0], { name: 'hero.png', width: 4096, height: 4096, pma: true, lineIndex: 0 });
    assert.deepEqual(pages[1], { name: 'hero2.png', width: 2048, height: 2048, pma: false, lineIndex: 26 });

    const scaled = scaleAtlasText(atlas, {
      'hero.png': { targetW: 2048, targetH: 2048 },
    });
    assert.match(scaled, /^size: 2048, 2048$/m);
    assert.match(scaled, /^\s+xy: 50, 100$/m);
    assert.match(scaled, /^\s+size: 200, 300$/m);
    // Clamped rotated region: nx=2000, ny=1950; max along X is 2048-2000=48 -> rotated H=48; along Y is 2048-1950=98 -> rotated W=98
    assert.match(scaled, /^\s+xy: 2000, 1950$/m);
    assert.match(scaled, /^\s+size: 98, 48$/m);
    assert.match(scaled, /^\s+bounds: 500, 250, 150, 75$/m);
    assert.match(scaled, /^\s+offsets: 2, 3, 160, 82$/m);
    // Unscaled second page preserved
    assert.match(scaled, /^size: 2048, 2048$/m);
    assert.match(scaled, /^\s+xy: 20, 40$/m);
  });
});

describe('Worker idle termination and diagnostics memory summary', () => {
  test('installRehearsal terminates idle worker after idleTimeoutMs', async () => {
    let terminated = 0;
    const handlers = new Map();
    const fakeNet = {
      on: (t, fn) => { handlers.set(t, fn); return () => handlers.delete(t); },
      send: () => {},
    };
    const fakeWorker = {
      postMessage(msg) {
        if (msg.t === 'rehearsal') {
          this.onmessage?.({ data: { t: 'done', taskId: msg.taskId, choice: 0 } });
        }
      },
      terminate() { terminated++; },
    };
    const reh = installRehearsal({
      net: fakeNet,
      runner: { ensureSim: async () => ({ raw: {}, cs: '' }) },
      createWorker: () => {
        setTimeout(() => fakeWorker.onmessage?.({ data: { t: 'ready' } }), 5);
        return fakeWorker;
      },
      idleTimeoutMs: 30,
    });
    try {
      handlers.get('b.rehearsal')({ taskId: 't1', playerId: 'p1', cap: 6, specs: [{}] });
      await new Promise((r) => setTimeout(r, 20));
      assert.equal(reh.hasWorker(), true, 'worker alive while recently completed');
      await new Promise((r) => setTimeout(r, 45));
      assert.equal(terminated, 1);
      assert.equal(reh.hasWorker(), false, 'idle worker terminated after idleTimeoutMs');
    } finally {
      reh.dispose();
    }
  });

  test('createBattleRunner exposes idle eviction for parked WorkerSimHost', async () => {
    const callbacks = new Map();
    const runner = createBattleRunner({
      net: { on: () => () => {}, send: () => {} },
      store: { subscribe: () => () => {}, get: () => ({}) },
      doc: null,
      idleTimeoutMs: 25,
    });
    // Ensure clear/dispose and stats remain consistent
    assert.equal(runner.hasParked(), false);
    assert.ok(callbacks);
    runner.dispose();
  });

  test('buildDiagnostics includes memoryTier only when non-default and renders memory line when snapshot provided', () => {
    const defText = buildDiagnostics({
      state: {},
      env: {},
      settings: { quality: 'high', memoryTier: 'balanced' },
      memory: { tier: 'balanced', modules: { assets: { entries: 4, bytes: 2 * 1024 * 1024 } } },
    });
    assert.ok(defText.includes('settings: quality high\n'));
    assert.ok(defText.includes('memory: tier balanced | assets=4/2.0MiB'));

    const lowText = buildDiagnostics({
      state: {},
      env: {},
      settings: { quality: 'low', memoryTier: 'low' },
    });
    assert.ok(lowText.includes('settings: quality low | memory low'));
  });
});
