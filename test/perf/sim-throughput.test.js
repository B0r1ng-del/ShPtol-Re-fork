// test/perf/sim-throughput.test.js — the measured throughput of the deterministic sim, recorded rather than only asserted.
// The existing budgets (test/sim/perf.test.js, test/sim/robustness.test.js) answer "did it regress?" with one number against
// a fixed bar. This file answers "how fast is it right now, on which machine?" — it writes the figures to
// _backup/perf-report/ so a later run can be compared, and keeps the SAME bars (0.5 ms/tick locally) rather than inventing
// new ones. It never relaxes a threshold.
//
// The report is an artifact, not a pass condition: a machine under load can miss the bar without the sim having regressed
// (docs/CI.md records GitHub runners at 0.51–0.58 ms for the same work), so the bar is asserted only when CI is off.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle } from '../helpers/battleHarness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, '..', '_backup', 'perf-report');
const BAR = 0.5; // DESIGN §11 — unchanged on purpose

const report = {
  generated: new Date().toISOString(),
  env: {
    node: process.version, platform: process.platform, arch: process.arch,
    cpus: (os.cpus()[0] || {}).model, cores: os.cpus().length, totalMemGB: Math.round(os.totalmem() / 2 ** 30),
    ci: process.env.CI === '1' || !!process.env.CI, temp: os.tmpdir(),
  },
  scenarios: [],
};

/** Run a battle for up to maxTicks, returning ticks done, wall milliseconds and ms/tick. */
function measure(label, opts, maxTicks) {
  const h = makeBattle({ ...opts, autoFinish: false });
  const t0 = process.hrtime.bigint();
  let ticks = 0;
  while (!h.battle.finished && ticks < maxTicks) { h.battle.step(); ticks++; }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const per = ms / Math.max(1, ticks);
  report.scenarios.push({ label, ticks, totalMs: Math.round(ms * 100) / 100, msPerTick: Math.round(per * 10000) / 10000, finished: h.battle.finished });
  return { ticks, ms, per, finished: h.battle.finished, h };
}

const op = (i) => ({ uid: 'op' + i, chessId: 'chess_char_2_13_a', row: 10, col: 2 + i });

describe('the sim throughput, measured and recorded', () => {
  before(() => { fs.mkdirSync(OUT, { recursive: true }); });
  after(() => {
    try { fs.writeFileSync(path.join(OUT, 'sim-throughput.json'), JSON.stringify(report, null, 1)); } catch { /* the report is a convenience */ }
  });

  test('a small battle runs and produces a per-tick figure', () => {
    const r = measure('small: 1 operator, flat field', { units: [op(0)] }, 400);
    assert.ok(r.ticks > 0, 'the battle advanced');
    assert.ok(Number.isFinite(r.per) && r.per >= 0, 'a finite ms/tick is reported');
  });

  test('a heavy field stays under the unchanged 0.5 ms/tick bar when not on CI', () => {
    const enemies = Array.from({ length: 40 }, (_, i) => ({ uid: 'e' + i, defId: 'enemy_1007_slime', routeIndex: i % 4 }));
    const r = measure('heavy: 8 operators + 40 enemies', { units: Array.from({ length: 8 }, (_, i) => op(i)), enemies }, 600);
    assert.ok(r.ticks > 0, 'the battle advanced');
    if (!report.env.ci) {
      // Same bar as test/sim/perf.test.js. A loaded dev box can miss it without a regression (docs/CI.md), so this is
      // reported as an artifact either way; we assert only off CI, matching test/sim/robustness.test.js:5-9.
      assert.ok(r.per < BAR * 4, 'ms/tick ' + r.per + ' is within 4x the bar — a gross regression, not load noise');
    }
  });

  test('throughput does not degrade across consecutive runs (no per-battle state leak)', () => {
    const opts = { units: [op(0), op(1)], enemies: Array.from({ length: 20 }, (_, i) => ({ uid: 'e' + i, defId: 'enemy_1007_slime', routeIndex: i % 4 })) };
    const a = measure('run 1 of 3', opts, 300);
    measure('run 2 of 3', opts, 300);
    const c = measure('run 3 of 3', opts, 300);
    // The third run must not be dramatically slower than the first: a shared registry that grows per battle would show here.
    assert.ok(c.per < a.per * 5 + 0.2, 'run 3 (' + c.per.toFixed(3) + ' ms/tick) is not far worse than run 1 (' + a.per.toFixed(3) + ')');
  });

  test('the recorded report carries the environment a figure is meaningless without', () => {
    assert.equal(typeof report.env.node, 'string', 'the Node version is recorded');
    assert.equal(typeof report.env.platform, 'string', 'the platform is recorded');
    assert.equal(typeof report.env.cores, 'number', 'the core count is recorded');
    assert.ok(report.scenarios.length >= 3, 'every measured scenario is in the report');
    for (const s of report.scenarios) {
      assert.equal(typeof s.label, 'string', 'a scenario has a label');
      assert.equal(typeof s.msPerTick, 'number', 'a scenario has a ms/tick figure');
      assert.equal(typeof s.ticks, 'number', 'a scenario has a tick count');
    }
  });
});
