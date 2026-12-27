import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RoutePreview,
  polylineLength,
  samplePolyline,
  ROUTE_PREVIEW_SPEED,
  ROUTE_PREVIEW_TAIL_HOLD,
} from '../../public/js/render/fx/routePreview.js';
import { BattleEvents } from '../../server/sim/battle/events.js';

function makeMockGraphics() {
  const ops = [];
  class MockGraphics {
    constructor() { this.visible = false; this.blendMode = 0; this.parent = null; }
    clear() { ops.push(['clear']); }
    lineStyle(w, c, a) { ops.push(['lineStyle', w, c, a]); }
    moveTo(x, y) { ops.push(['moveTo', x, y]); }
    lineTo(x, y) { ops.push(['lineTo', x, y]); }
    beginFill(c, a) { ops.push(['beginFill', c, a]); }
    drawCircle(x, y, r) { ops.push(['drawCircle', x, y, r]); }
    drawRect(x, y, w, h) { ops.push(['drawRect', x, y, w, h]); }
    endFill() { ops.push(['endFill']); }
    destroy() { this.destroyed = true; }
  }
  const layer = {
    children: [],
    addChild(ch) { this.children.push(ch); ch.parent = this; },
    removeChild(ch) { this.children = this.children.filter((x) => x !== ch); },
  };
  return { P: { Graphics: MockGraphics, BLEND_MODES: { ADD: 1 } }, layer, ops };
}

test('polylineLength and samplePolyline handle corners and clamping', () => {
  const pts = [[0, 0], [3, 0], [3, 4]];
  assert.equal(polylineLength(pts), 7);
  assert.deepEqual(samplePolyline(pts, -1), [0, 0]);
  assert.deepEqual(samplePolyline(pts, 1.5), [1.5, 0]);
  assert.deepEqual(samplePolyline(pts, 5), [3, 2]);
  assert.deepEqual(samplePolyline(pts, 20), [3, 4]);
});

test('RoutePreview plays WALK and FLY trails, pauses when dt=0, and auto-completes', () => {
  const { P, layer, ops } = makeMockGraphics();
  const rp = new RoutePreview({ P, layer, heightAt: () => 0.1 });
  const count = rp.start([
    { motion: 'WALK', pts: [[0, 0], [8, 0]] },
    { motion: 'FLY', pts: [[0, 2], [8, 2]] },
    { motion: 'WALK', pts: [[1, 1]] }, // degenerate, ignored
  ]);
  assert.equal(count, 2);
  assert.equal(rp.active, true);

  const zs = [];
  const cam = {
    project(x, y, z = 0) { zs.push(z); return { x: x * 50, y: y * 50 - z * 20, s: 50 }; },
  };
  rp.update(0.25, cam);
  assert.ok(rp.particles.length > 0, 'emits wake dust particles');
  assert.ok(zs.some((z) => Math.abs(z - 0.4) < 1e-6), 'WALK uses heightAt + 0.30');
  assert.ok(zs.some((z) => Math.abs(z - 1.3) < 1e-6), 'FLY uses heightAt + 1.20');
  assert.ok(ops.some((o) => o[0] === 'lineTo'), 'draws tapered ribbon segments');
  assert.ok(ops.some((o) => o[0] === 'drawRect'), 'draws square lizi wake particles');

  // Pause (dt = 0) keeps cursor time frozen
  const tBefore = rp.cursors[0].t;
  rp.update(0, cam);
  assert.equal(rp.cursors[0].t, tBefore);

  // Advance past travelDur + tail hold -> auto clears
  const dur = 8 / ROUTE_PREVIEW_SPEED + ROUTE_PREVIEW_TAIL_HOLD;
  for (let i = 0; i < 12; i++) rp.update(dur / 8, cam);
  assert.equal(rp.active, false);
  assert.equal(rp.g.visible, false);

  rp.destroy();
  assert.equal(rp.g, null);
});

test('RoutePreview drives OfficialFx WalkPreviewCursor / FlyPreviewCursor when active', () => {
  const { P, layer, ops } = makeMockGraphics();
  const spawned = [];
  const ofx = {
    active: true,
    lib: { has: (k) => k === 'walkpreviewcursor' || k === 'flypreviewcursor' },
    spawn(key, place, opts) {
      const h = {
        key,
        places: [place],
        opts,
        stopped: false,
        killed: false,
        done: false,
        cancelled: false,
        place(p) { this.places.push(p); return this; },
        stop() { this.stopped = true; },
        kill() { this.killed = true; this.cancelled = true; },
      };
      spawned.push(h);
      return h;
    },
  };
  const rp = new RoutePreview({
    P,
    layer,
    heightAt: () => 0.1,
    ofx,
    routeKeys: () => ({ walk: 'walkpreviewcursor', fly: 'flypreviewcursor' }),
  });
  const count = rp.start([
    { motion: 'WALK', pts: [[10, 9], [18, 9]] },
    { motion: 'FLY', pts: [[10, 11], [18, 11]] },
  ]);
  assert.equal(count, 2);
  assert.equal(rp.usingOfficial, true);
  assert.equal(rp.g.visible, false);
  assert.deepEqual(spawned.map((h) => h.key), ['walkpreviewcursor', 'flypreviewcursor']);
  assert.deepEqual(spawned[0].places[0], { pos: [0, 0, -0.4], groundZ: -0.1 });
  assert.deepEqual(spawned[1].places[0], { pos: [0, 2, -1.3], groundZ: -0.1 });

  rp.update(0.25, { project: (x, y, z) => ({ x, y, s: 50, z }) });
  assert.equal(rp.particles.length, 0, 'no fallback particles emitted');
  assert.ok(!ops.some((o) => o[0] === 'lineTo' || o[0] === 'drawRect'), 'no fallback Graphics drawn');
  assert.deepEqual(spawned[0].places.at(-1), { pos: [2, 0, -0.4], groundZ: -0.1 });
  assert.deepEqual(spawned[1].places.at(-1), { pos: [2, 2, -1.3], groundZ: -0.1 });
  assert.equal(spawned[0].stopped, false);

  // First tick after reaching end (dt=0.75 is clamped to 0.25 per step)
  rp.update(0.25, null);
  rp.update(0.25, null);
  rp.update(0.25, null);
  assert.equal(spawned[0].places.at(-1).pos[0], 8);
  assert.equal(spawned[0].stopped, false);
  rp.update(0.02, null);
  assert.equal(spawned[0].stopped, true);
  assert.equal(spawned[1].stopped, true);

  // Clear kills live official handles
  rp.clear();
  assert.equal(spawned[0].killed, true);
  assert.equal(spawned[1].killed, true);
  rp.destroy();
});

test('BattleEvents.fieldMeta computes deduplicated WALK and FLY preview routes with portal splits', () => {
  const be = new BattleEvents();
  be.fieldId = 'f1';
  be.kind = 'normal';
  be.rect = { r0: 0, r1: 5, c0: 0, c1: 8 };
  be.stageId = 'st1';
  be.units = [];
  be.isDown = () => false;
  be._pending = [
    { enemyKey: 'walk1', routeIndex: 0 },
    { enemyKey: 'walk1', routeIndex: 0 }, // duplicate -> deduped
    { enemyKey: 'fly1', routeIndex: 1 },
    { enemyKey: 'walk_portal', routeIndex: 2 },
  ];
  const routes = [
    { motion: 'WALK', start: [0, 0], end: [0, 4], checkpoints: [] },
    { motion: 'FLY', start: [1, 0], end: [1, 4], checkpoints: [{ type: 'MOVE', pos: [3, 2] }] },
    {
      motion: 'WALK',
      start: [0, 0],
      end: [4, 4],
      checkpoints: [{ type: 'MOVE', pos: [0, 2] }, { type: 'DISAPPEAR' }, { type: 'APPEAR', pos: [4, 1] }],
    },
  ];
  be._routeFor = (idx) => routes[idx];
  be.data = { getEnemy: (k) => ({ motion: k === 'fly1' ? 'FLY' : 'WALK' }) };
  be.grid = {
    waypoints(sr, sc, er, ec) {
      if (sr === 0 && sc === 0 && er === 0 && ec === 4) return [[0, 0], [1, 2], [0, 4]];
      return [[sr, sc], [er, ec]];
    },
  };
  const meta = be.fieldMeta();
  assert.equal(meta.routes.length, 4);
  assert.deepEqual(meta.routes[0], { motion: 'WALK', pts: [[0, 0], [2, 1], [4, 0]] });
  assert.deepEqual(meta.routes[1], { motion: 'FLY', pts: [[0, 1], [2, 3], [4, 1]] });
  assert.deepEqual(meta.routes[2], { motion: 'WALK', pts: [[0, 0], [2, 0]] });
  assert.deepEqual(meta.routes[3], { motion: 'WALK', pts: [[1, 4], [4, 4]] });
});
