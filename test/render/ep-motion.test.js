import { test } from 'node:test';
import assert from 'node:assert/strict';

import { OFFICIAL_HUD } from '../../public/js/render/battleHudAssets.js';
import { createEpMotionState, resetEpMotion, stepEpMotion, sampleEpMotion } from '../../public/js/render/epMotion.js';

const M = OFFICIAL_HUD.ep.motion;
const A = OFFICIAL_HUD.ep.anim;
const E = OFFICIAL_HUD.ep;
const DT = 1 / 60;
const inRange = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
const rgb = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const lum = (c) => { const [r, g, b] = rgb(c); return 0.299 * r + 0.587 * g + 0.114 * b; };
const spread = (c) => { const [r, g, b] = rgb(c); return Math.max(r, g, b) - Math.min(r, g, b); };

function run(st, input, frames, t0 = 0) {
  let out = null;
  for (let i = 0; i < frames; i++) {
    const t = t0 + i * DT;
    stepEpMotion(st, { ...input, dt: input.dt ?? DT, t });
    out = sampleEpMotion(st, { t });
  }
  return out;
}

test('buildup: warm-white clockwise arc follows the fill while the element colour lives in the aura and centre disc', () => {
  const st = createEpMotionState();
  assert.equal(st.rays.length, M.rayCount);
  let o = run(st, { el: 'burn', isEnemy: false, fill: 0, cooling: false }, 1);
  assert.equal(o.arcVisible, false);
  assert.equal(o.flareVisible, false);
  assert.equal(o.auraVisible, true, 'a faint ambient halo is present even at zero fill');
  assert.ok(o.auraAlpha > 0 && o.auraAlpha < M.auraAlpha, 'halo starts below its full-fill strength');
  const prev = { arc: o.arcFrac, aura: o.auraAlpha };
  for (let k = 1; k <= 8; k++) {
    o = run(st, { el: 'burn', isEnemy: false, fill: k / 8, cooling: false }, 1, k * DT);
    assert.ok(o.arcFrac > prev.arc, 'arc grows with fill');
    assert.ok(o.auraAlpha > prev.aura, 'halo brightens with fill');
    prev.arc = o.arcFrac; prev.aura = o.auraAlpha;
    assert.ok(o.arcTint !== E.allyColors.burn, 'main arc is not tinted in the element colour');
  }
  assert.equal(o.arcFrac, 1);
  const [r, g, b] = rgb(o.arcTint);
  assert.ok(r > 230 && g > 230 && b > 220 && r >= b, 'arc is a warm off-white');
  const [cr, cg, cb] = rgb(o.centerTint);
  assert.deepEqual([cr, cg, cb], [0xff, 0x49, 0x01], 'accumulation keeps the pure element ink on the disc');
  assert.equal(o.auraTint, E.allyColors.burn);
  assert.ok(o.centerAlpha <= 1 && o.auraAlpha <= 1);
});

test('element ink differs between elements and between ally and enemy palettes', () => {
  const colours = new Set();
  for (const el of ['burn', 'erosion', 'neural', 'anger']) {
    for (const isEnemy of [false, true]) {
      const st = createEpMotionState();
      const o = run(st, { el, isEnemy, fill: 0.5, cooling: false }, 2);
      colours.add(o.auraTint);
      assert.equal(o.auraTint, isEnemy ? E.enemyColors[el] : E.allyColors[el]);
    }
  }
  assert.equal(E.allyColors.anger, 0xef2bcc);
  assert.equal(E.enemyColors.anger, 0xef2bcc);
  assert.equal(colours.size, 7, 'only anger shares its halo colour across sides');
});

test('a hit pulses the halo (boost + scale) and the warm arc, and both decay back within their durations', () => {
  const st = createEpMotionState();
  const base = run(st, { el: 'erosion', fill: 0.3, cooling: false }, 30);
  const baseAura = base.auraAlpha;
  stepEpMotion(st, { el: 'erosion', fill: 0.5, cooling: false, dt: DT, t: 0.5 });
  const o = sampleEpMotion(st, { t: 0.5 });
  assert.equal(o.hitVisible, true);
  assert.ok(o.hitScale >= A.hitScale0 && o.hitScale <= A.hitScale1);
  assert.ok(o.hitAlpha <= 1 && o.hitAlpha > 0);
  assert.ok(o.auraAlpha <= 1 && o.auraAlpha > baseAura, 'a hit briefly brightens the halo above its steady level');
  const o2 = sampleEpMotion(st, { t: 0.5 });
  assert.equal(o2.auraAlpha, o.auraAlpha, 'sampling twice at the same time is stable');
  let last = o;
  for (let i = 1; i <= 30; i++) { stepEpMotion(st, { el: 'erosion', fill: 0.5, cooling: false, dt: DT, t: 0.5 + i * DT }); last = sampleEpMotion(st, { t: 0.5 + i * DT }); }
  assert.equal(last.hitVisible, false, 'hit flash ends after hitDur');
  assert.ok(inRange(last.hitAlpha) && inRange(last.hitAlpha) && last.auraAlpha <= 1);
});

test('reaching full fill starts a gold flare (whole halo) without needing cooling; it fades within flareDur', () => {
  const st = createEpMotionState();
  run(st, { el: 'burn', fill: 0.9, cooling: false }, 5);
  stepEpMotion(st, { el: 'burn', fill: 1, cooling: false, dt: DT, t: 0.1 });
  let o = sampleEpMotion(st, { t: 0.1 });
  assert.equal(o.flareVisible, true, 'full gauge triggers the flare');
  assert.ok(o.flareAlpha > 0.6 && o.flareAlpha <= M.flareAlphaPeak);
  const [gr, gg, gb] = rgb(o.flareTint);
  assert.ok(gr > gg && gg > gb && gb > 0x60, 'flare is a bright warm gold, not the raw element colour');
  const scale0 = o.flareScale;
  let frames = 0;
  while (frames < 120) {
    frames++;
    stepEpMotion(st, { el: 'burn', fill: 1, cooling: false, dt: DT, t: 0.1 + frames * DT });
    o = sampleEpMotion(st, { t: 0.1 + frames * DT });
    if (!o.flareVisible) break;
  }
  assert.ok(frames * DT >= M.flareDur - 0.02 && frames * DT <= M.flareDur + 0.05, `flare lasts about ${M.flareDur}s`);
  assert.ok(o.flareAlpha <= 1 && inRange(o.flareAlpha));
  assert.equal(o.arcFrac, 1);
  assert.ok(scale0 >= 1);
  // holding at full fill does not retrigger the flare
  stepEpMotion(st, { el: 'burn', fill: 1, cooling: false, dt: DT, t: 2 });
  o = sampleEpMotion(st, { t: 2 });
  assert.equal(o.flareVisible, false, 'a held full gauge does not loop the flare');
  // dropping and refilling triggers again
  stepEpMotion(st, { el: 'burn', fill: 0.5, cooling: false, dt: DT, t: 2.1 });
  stepEpMotion(st, { el: 'burn', fill: 1, cooling: false, dt: DT, t: 2.2 });
  assert.equal(sampleEpMotion(st, { t: 2.2 }).flareVisible, true);
});

test('cooling start triggers break rings and 12 staggered radial threads that each fly out and expire', () => {
  const st = createEpMotionState();
  run(st, { el: 'burn', fill: 1, cooling: false }, 20);
  stepEpMotion(st, { el: 'burn', fill: 0.9, cooling: true, remaining: 0.98, coolFrac: 0.02, dt: DT, t: 1 });
  let o = sampleEpMotion(st, { t: 1 });
  assert.equal(o.cooling, true);
  assert.equal(o.breakVisible, true);
  assert.equal(o.breakTint, E.allyColors.burn);
  assert.ok(o.breakScale >= A.breakScale0 && o.breakScale <= A.breakScale1);
  assert.ok(inRange(o.breakAlpha));
  assert.equal(o.rays.length, M.rayCount);
  // first ray active immediately, last one still queued by its stagger delay
  assert.equal(o.rays[0].active, true);
  assert.equal(o.rays[M.rayCount - 1].active, false, 'staggered launch: the last thread waits its turn');
  const active0 = o.rays.filter((r) => r.active).length;
  assert.ok(active0 >= 1 && active0 < M.rayCount);
  const angles = new Set(o.rays.map((r) => r.angle.toFixed(3)));
  assert.equal(angles.size, M.rayCount, 'threads radiate in evenly distinct directions');
  // all 12 fire and then all expire
  let maxActive = active0;
  let t = 1;
  let o2 = o;
  for (let i = 0; i < Math.ceil((M.rayDur + M.rayStagger * M.rayCount) / DT) + 3; i++) {
    t += DT;
    stepEpMotion(st, { el: 'burn', fill: 0.9, cooling: true, remaining: 0.9, coolFrac: 0.1, dt: DT, t });
    o2 = sampleEpMotion(st, { t });
    maxActive = Math.max(maxActive, o2.rays.filter((r) => r.active).length);
    for (const r of o2.rays) assert.ok(r.p >= 0 && r.p <= 1 && Number.isFinite(r.len));
  }
  assert.equal(maxActive, M.rayCount, 'every thread fires over the staggered window');
  assert.equal(o2.rays.some((r) => r.active), false, 'no thread remains after the burst');
  assert.equal(o2.breakVisible, false, 'break rings finish within breakDur');
  assert.equal(st.rays.some((r) => r.age !== 0), false, 'thread ages are cleared back to idle');
});

test('recovery: tint desaturates toward DIM, halo decays with the remaining cooldown, arc withdraws clockwise and breathes', () => {
  // reference = burst peak: the cooling onset adds the gold flare to the halo, so the steady full-gauge halo is lower
  const hot = createEpMotionState();
  run(hot, { el: 'burn', fill: 1, cooling: false }, 1);
  stepEpMotion(hot, { el: 'burn', fill: 1, cooling: true, remaining: 1, coolFrac: 0, dt: DT, t: DT });
  const h0 = sampleEpMotion(hot, { t: DT });
  assert.equal(h0.flareVisible, true, 'the burst frame carries the flare');
  const st = createEpMotionState();
  run(st, { el: 'burn', fill: 1, cooling: false }, 20);
  let prevCool = null, prevArc = 1, prevAura = null;
  let sawRecovery = 0;
  for (let k = 0; k <= 60; k++) {
    const coolFrac = k / 60;
    const remaining = 1 - coolFrac;
    const t = 1 + k * DT;
    stepEpMotion(st, { el: 'burn', fill: 0.95, cooling: true, remaining: Math.max(0.001, remaining), coolFrac, dt: DT, t });
    const o = sampleEpMotion(st, { t });
    for (const key of ['centerAlpha', 'auraAlpha', 'arcAlpha', 'flareAlpha', 'breakAlpha', 'hitAlpha']) assert.ok(inRange(o[key]), `${key} in [0,1] at coolFrac=${coolFrac}`);
    if (coolFrac > 0.05 && coolFrac < 0.95) {
      assert.ok(spread(o.centerTint) < spread(h0.centerTint), 'element tint loses saturation while recovering');
      assert.ok(lum(o.centerTint) < lum(h0.centerTint), 'and darkens toward DIM');
      assert.ok(o.auraAlpha < h0.auraAlpha, 'halo is dimmer than during the burst');
      assert.ok(o.arcAlpha < 1, 'arc is no longer full-strength white');
      assert.ok(o.arcFrac <= prevArc, 'arc only shrinks while cooling');
      sawRecovery++;
    }
    if (prevCool !== null) prevCool = o.coolK;
    prevCool = o.coolK; prevArc = o.arcFrac; prevAura = { a: o.auraAlpha, s: o.auraScale };
    if (coolFrac === 0.5) {
      // breathing: sample the same cool fraction at two different phases
      const stA = createEpMotionState(), stB = createEpMotionState();
      run(stA, { el: 'burn', fill: 1, cooling: false }, 5);
      run(stB, { el: 'burn', fill: 1, cooling: false }, 5);
      run(stA, { el: 'burn', fill: 1, cooling: true, remaining: 0.5, coolFrac: 0.5 }, 1, 0.10);
      run(stB, { el: 'burn', fill: 1, cooling: true, remaining: 0.5, coolFrac: 0.5 }, 1, 0.10 + Math.PI / 9.2);
      const a = sampleEpMotion(stA, { t: 0.10 }), b2 = sampleEpMotion(stB, { t: 0.10 + Math.PI / 9.2 });
      assert.notEqual(a.arcAlpha, b2.arcAlpha, 'arc alpha breathes with time');
      assert.ok(Math.abs(a.arcAlpha - b2.arcAlpha) > 0.05);
      assert.ok(a.centerAlpha !== b2.centerAlpha);
    }
  }
  assert.ok(sawRecovery > 45);
  const endT = 1 + 61 * DT;
  stepEpMotion(st, { el: 'burn', fill: 0.99, cooling: true, remaining: 0, coolFrac: 1, dt: DT, t: endT });
  const end = sampleEpMotion(st, { t: endT });
  assert.equal(end.arcVisible, false, 'arc has withdrawn completely');
  assert.equal(end.auraVisible, false, 'halo is gone');
  assert.equal(end.flareVisible, false);
  assert.equal(end.breakVisible, false);
  assert.equal(end.hitVisible, false);
  assert.ok(end.fadeOut <= 1e-6 && end.centerAlpha <= 0.05, 'disc collapses to nothing');
  assert.equal(end.rays.some((r) => r.active), false);
  // after the cooldown clears, a fresh buildup starts from zero ink at full brightness again
  const fresh = run(st, { el: 'burn', fill: 0.2, cooling: false }, 1, endT + DT);
  assert.equal(fresh.centerTint, E.allyColors.burn);
  assert.equal(fresh.arcFrac, 0.2);
});

test('repeated hits and re-bursts never stack alpha past 1 or multiply timers', () => {
  const st = createEpMotionState();
  let o;
  for (let k = 1; k <= 12; k++) {
    stepEpMotion(st, { el: 'anger', fill: Math.min(1, k / 12), cooling: false, dt: DT, t: k * DT });
    o = sampleEpMotion(st, { t: k * DT });
    assert.ok(inRange(o.auraAlpha) && inRange(o.arcAlpha) && inRange(o.hitAlpha) && inRange(o.flareAlpha));
    assert.ok(o.auraAlpha <= 1 && o.auraScale < M.auraScale + M.auraHitScale + M.auraBreath + 0.17);
    assert.equal(st.hitT <= A.hitDur + 1e-9, true, 'hit timer is reset, not accumulated');
  }
  assert.equal(st.rays.some((r) => r.age !== 0), false, 'hits alone do not emit burst threads');
  // cooling -> hits ignored -> cooling ends -> a second burst restarts the very same slots
  stepEpMotion(st, { el: 'anger', fill: 0.8, cooling: true, remaining: 0.5, coolFrac: 0.5, dt: DT, t: 2 });
  const first = st.rays.map((r) => ({ age: r.age, angle: r.angle }));
  const hitAtStart = st.hitT;
  stepEpMotion(st, { el: 'anger', fill: 0.99, cooling: true, remaining: 0.4, coolFrac: 0.6, dt: DT, t: 2.1 });
  assert.ok(st.hitT < A.hitDur && st.hitT <= Math.max(0, hitAtStart - DT) + 1e-9, 'a fill change during cooling never restarts the hit timer');
  assert.equal(st.rays.filter((r) => r.age !== 0).length, first.filter((r) => r.age !== 0).length, 'no extra threads are spawned');
  assert.equal(st.rays.every((r, i) => r.age === 0 || (r.angle === first[i].angle && r.age > first[i].age)), true, 'existing threads keep their slot direction and keep ageing');
  stepEpMotion(st, { el: 'anger', fill: 0.2, cooling: false, dt: DT, t: 3 });
  stepEpMotion(st, { el: 'anger', fill: 0.6, cooling: true, remaining: 0.98, coolFrac: 0.02, dt: DT, t: 3.1 });
  o = sampleEpMotion(st, { t: 3.1 });
  assert.equal(st.rays.length, M.rayCount, 'burst reuses the fixed slot array');
  assert.ok(o.rays[0].active && o.rays[M.rayCount - 1].active === false, 'second burst restarts the stagger from slot 0');
  assert.ok(inRange(o.auraAlpha) && inRange(o.breakAlpha) && inRange(o.flareAlpha));
});

test('reset, element switch and side switch drop all carry-over motion', () => {
  const st = createEpMotionState();
  run(st, { el: 'burn', fill: 1, cooling: false }, 5);
  stepEpMotion(st, { el: 'burn', fill: 1, cooling: true, remaining: 0.9, coolFrac: 0.1, dt: DT, t: 1 });
  assert.equal(sampleEpMotion(st, { t: 1 }).flareVisible, true);
  // element switch: no flare, no rays, no old colour or partial arc
  stepEpMotion(st, { el: 'erosion', fill: 0.1, cooling: false, dt: DT, t: 1.1 });
  let o = sampleEpMotion(st, { t: 1.1 });
  assert.equal(o.flareVisible, false);
  assert.equal(o.hitVisible, false);
  assert.equal(o.breakVisible, false);
  assert.equal(o.rays.some((r) => r.active), false);
  assert.equal(o.auraTint, E.allyColors.erosion);
  assert.equal(o.arcFrac, 0.1);
  assert.equal(st.backFrac, 0.1, 'trailing back fill restarts from the new gauge');
  // side switch at the same element
  run(st, { el: 'erosion', isEnemy: true, fill: 0.9, cooling: false }, 10);
  o = sampleEpMotion(st, { t: 1.3 });
  assert.equal(o.auraTint, E.enemyColors.erosion);
  assert.equal(st.isEnemy, true);
  // enemy necrosis burst ink stays dark while the burst is live, then recovers
  run(st, { el: 'necrosis', isEnemy: true, fill: 1, cooling: false }, 3);
  stepEpMotion(st, { el: 'necrosis', isEnemy: true, fill: 1, cooling: true, remaining: 1, coolFrac: 0, dt: DT, t: 2 });
  o = sampleEpMotion(st, { t: 2 });
  assert.equal(o.centerTint, E.enemyColors.necrosisBurst);
  assert.equal(o.breakTint, E.enemyColors.necrosisBurst);
  run(st, { el: 'necrosis', isEnemy: true, fill: 1, cooling: true, remaining: 0.4, coolFrac: 0.6 }, 1, 2.1);
  o = sampleEpMotion(st, { t: 2.1 });
  assert.notEqual(o.centerTint, E.enemyColors.necrosisBurst);
  // explicit reset
  resetEpMotion(st);
  assert.equal(st.el, null);
  assert.equal(st.flareT, 0); assert.equal(st.breakT, 0); assert.equal(st.hitT, 0);
  assert.equal(st.backFrac, 0); assert.equal(st.arcFrac, 0);
  assert.equal(st.rays.every((r) => r.age === 0), true);
  const empty = sampleEpMotion(st, { el: 'burn', t: 0 });
  assert.equal(empty.arcVisible, false);
  assert.equal(empty.flareVisible, false);
  assert.equal(st.el, null, 'sampling an empty state does not mutate it');
  const again = run(st, { el: 'neural', fill: 0.4, cooling: false }, 1);
  assert.equal(again.flareVisible, false);
  assert.equal(again.breakVisible, false);
  assert.equal(again.arcFrac, 0.4);
  assert.equal(again.auraTint, E.allyColors.neural);
});

test('zero, negative, huge and missing dt stay finite; stray fill values are clamped', () => {
  const st = createEpMotionState();
  for (const dt of [0, -1, NaN, undefined, 1e6, 0.0001]) {
    stepEpMotion(st, { el: 'burn', fill: 0.5, cooling: false, dt, t: 1 });
  }
  assert.ok(st.flareT >= 0 && st.hitT >= 0 && st.breakT >= 0);
  assert.ok(Number.isFinite(st.backFrac) && Number.isFinite(st.arcFrac));
  stepEpMotion(st, { el: 'burn', fill: 5, cooling: false, dt: 0, t: 2 });
  let o = sampleEpMotion(st, { t: 2 });
  assert.equal(o.arcFrac, 1);
  stepEpMotion(st, { el: 'burn', fill: -3, cooling: true, remaining: 9, coolFrac: -5, dt: 0, t: NaN });
  o = sampleEpMotion(st, { t: NaN });
  for (const key of ['centerAlpha', 'auraAlpha', 'arcAlpha', 'flareAlpha', 'breakAlpha', 'hitAlpha', 'auraScale', 'flareScale', 'arcFrac', 'backFrac', 'coolK', 'fadeOut']) assert.ok(Number.isFinite(o[key]), key + ' finite');
  for (const key of ['centerAlpha', 'auraAlpha', 'arcAlpha', 'flareAlpha', 'breakAlpha', 'hitAlpha', 'arcFrac', 'backFrac', 'coolK', 'fadeOut']) assert.ok(inRange(o[key]), key + ' clamped');
  assert.equal(o.rays.length, M.rayCount);
  stepEpMotion(st, { el: 'burn', fill: 0, cooling: true, remaining: 0, coolFrac: 2, dt: 1, t: 3 });
  o = sampleEpMotion(st, { t: 3 });
  assert.equal(o.coolK, 1);
  assert.equal(o.fadeOut, 0);
  assert.ok(inRange(o.centerAlpha) && inRange(o.auraAlpha));
});

test('stepping never allocates a new state, slot array or ray objects', () => {
  const st = createEpMotionState();
  const raysRef = st.rays, firstRef = st.rays[0];
  run(st, { el: 'burn', fill: 0.5, cooling: false }, 3);
  stepEpMotion(st, { el: 'burn', fill: 1, cooling: false, dt: DT, t: 0.1 });
  stepEpMotion(st, { el: 'burn', fill: 1, cooling: true, remaining: 1, coolFrac: 0, dt: DT, t: 0.12 });
  const r1 = st.rays[0], r2 = st.rays[5];
  run(st, { el: 'burn', fill: 1, cooling: true, remaining: 0.5, coolFrac: 0.5 }, 10);
  assert.equal(st.rays, raysRef);
  assert.equal(st.rays[0], firstRef);
  assert.equal(st.rays[0], r1); assert.equal(st.rays[5], r2);
  assert.equal(Object.keys(st).length, 12, 'state shape stays fixed');
});

test('every motion parameter used by the sampler is declared and finite in OFFICIAL_HUD.ep.motion', () => {
  for (const [k, v] of Object.entries(M)) {
    assert.ok(typeof v === 'number' && Number.isFinite(v), k);
  }
  for (const k of ['flareDur', 'flareScale', 'flareAlphaPeak', 'rayCount', 'rayDur', 'rayStagger', 'rayR0', 'rayR1', 'rayLenMin', 'rayLenMax', 'rayWidth', 'arcTint', 'arcCoolTint', 'arcaneTintPlaceholder'].filter((x) => x !== 'arcaneTintPlaceholder')) assert.ok(k in M, k + ' declared');
  assert.ok(M.rayR1 > M.rayR0 && M.rayLenMax > M.rayLenMin && M.flareScale > 1);
  assert.ok(M.arcCoolFloor + M.arcCoolSwing + 0.12 <= 1.0001, 'breathing arc alpha stays within [0,1]');
  assert.ok(M.auraAlpha + M.auraHitBoost <= 1, 'halo hit boost stays within [0,1]');
  assert.ok(OFFICIAL_HUD.ep.anim.breakScale1 > OFFICIAL_HUD.ep.anim.breakScale0);
});
