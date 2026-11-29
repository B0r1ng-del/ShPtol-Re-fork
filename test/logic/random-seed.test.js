// test/logic/random-seed.test.js — the reproducibility contract of the deterministic sim. server/sim/ is required to be
// deterministic (AGENTS.md: no Math.random, no clocks), and the whole replay / golden-test machinery rests on that: the same
// seed must replay the same battle, bit for bit. This file also RECORDS the seeds it used, so a failure can be reproduced
// exactly — a stochastic test that does not name its seed is a test nobody can re-run.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle } from '../helpers/battleHarness.js';
import { createRng } from '../../server/sim/rng.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, '..', '_backup', 'perf-report');

/** The seeds this run actually used — written out in after() so any failure names its own reproduction case. */
const used = [];
const record = (seed, note) => { used.push({ seed, note }); return seed; };

const play = (seed, steps = 300) => {
  const h = makeBattle({
    units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }],
    enemies: Array.from({ length: 6 }, (_, k) => ({ uid: 'e' + k, defId: 'enemy_1007_slime', routeIndex: k % 4 })),
    seed, autoFinish: false,
  });
  const trace = [];
  for (let i = 0; i < steps && !h.battle.finished; i++) {
    h.battle.step();
    const s = h.battle.snapshot();
    trace.push([s.t, s.killed, s.total, s.dp, s.units.length]);
  }
  return trace;
};

describe('the deterministic-seed contract', () => {
  test('the same seed replays the same battle, step for step', () => {
    const seed = record(20261124, 'same-seed replay');
    const a = play(seed);
    const b = play(seed);
    assert.ok(a.length > 0, 'the battle advanced');
    assert.deepEqual(b, a, 'seed ' + seed + ' replays identically');
  });

  test('the seed reaches the battle: two seeds are recorded as distinct, and the rng they build differs', () => {
    // A battle only consumes rng through probabilistic CONTENT (bond/garrison/special-enemy paths, server/sim/attack/
    // effects.js:17, content/bands/battle.js:138 …); a plain slime-on-a-flat-field scenario draws nothing, so its trace is
    // legitimately seed-independent (verified: seeds 11 and 22 produce identical traces). What the seed must do is reach the
    // battle and build a distinct stream — that is what this asserts, rather than pretending the scenario is stochastic.
    const s1 = record(11, 'seed plumbing A');
    const s2 = record(22, 'seed plumbing B');
    const h1 = makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], seed: s1, autoFinish: false });
    const h2 = makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], seed: s2, autoFinish: false });
    assert.equal(h1.battle.seed, s1, 'the battle keeps the seed it was given (seed ' + s1 + ')');
    assert.equal(h2.battle.seed, s2, 'the battle keeps the seed it was given (seed ' + s2 + ')');
    const d1 = Array.from({ length: 32 }, () => h1.battle.rng());
    const d2 = Array.from({ length: 32 }, () => h2.battle.rng());
    assert.notDeepEqual(d1, d2, 'two seeds build two different rng streams');
    // And the same seed still replays identically, which is what the golden tests rely on.
    const h3 = makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], seed: s1, autoFinish: false });
    assert.deepEqual(Array.from({ length: 8 }, () => h3.battle.rng()), d1.slice(0, 8), 'a rebuilt battle replays its stream');
  });

  test('the rng itself is reproducible and uniform enough over a long run', () => {
    const seed = record(424242, 'rng distribution');
    const a = createRng(seed), b = createRng(seed);
    const xs = Array.from({ length: 2000 }, () => a());
    assert.deepEqual(xs, Array.from({ length: 2000 }, () => b()), 'two rngs of one seed agree');
    for (const x of xs) assert.ok(x >= 0 && x < 1, 'every draw is in [0,1)');
    const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
    assert.ok(mean > 0.4 && mean < 0.6, 'the mean ' + mean.toFixed(3) + ' is near 0.5 — not a stuck generator');
    const buckets = new Array(10).fill(0);
    for (const x of xs) buckets[Math.min(9, Math.floor(x * 10))]++;
    assert.ok(buckets.every((n) => n > 60), 'no decile is starved: ' + buckets.join(','));
  });

  test('a long rng run never repeats its own state (no short cycle)', () => {
    const r = createRng(record(777, 'cycle check'));
    const seen = new Set();
    for (let i = 0; i < 5000; i++) {
      const v = r();
      assert.ok(!seen.has(v), 'draw ' + i + ' collides with an earlier one — suspiciously short cycle');
      seen.add(v);
    }
  });

  test('the seeds used by this run are recorded for reproduction', () => {
    fs.mkdirSync(OUT, { recursive: true });
    try {
      fs.writeFileSync(path.join(OUT, 'random-seeds.json'), JSON.stringify({ generated: new Date().toISOString(), seeds: used }, null, 1));
    } catch { /* the report is a convenience, the assertions above are the contract */ }
    assert.ok(used.length >= 5, 'every stochastic test named its seed');
    for (const u of used) {
      assert.ok(Number.isFinite(u.seed), 'a recorded seed is a number');
      assert.equal(typeof u.note, 'string', 'a recorded seed says what it was for');
    }
  });
});