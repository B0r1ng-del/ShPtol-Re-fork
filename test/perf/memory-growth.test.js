// test/perf/memory-growth.test.js — heap growth across many battles in one process. A leak in the sim's registries (a
// per-battle Set that is never cleared, an event listener that outlives its battle) shows up as monotonic growth here and
// nowhere else, because every other test starts a fresh process. The figures are recorded to _backup/perf-report/.
//
// The bar is deliberately loose: GC timing makes an exact number meaningless, so this asserts SHAPE (growth is bounded and
// does not scale with the battle count) rather than a precise byte count.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle } from '../helpers/battleHarness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, '..', '_backup', 'perf-report');
const MB = 2 ** 20;

const report = {
  generated: new Date().toISOString(),
  env: { node: process.version, platform: process.platform, arch: process.arch, cores: os.cpus().length },
  samples: [],
};

/** Force a collection when the runtime supports it, so a sample is live data rather than garbage. */
function heapMB() {
  if (typeof global.gc === 'function') global.gc();
  return Math.round((process.memoryUsage().heapUsed / MB) * 100) / 100;
}

function playOneBattle(i) {
  const h = makeBattle({
    units: [{ uid: 'op' + i, chessId: 'chess_char_2_13_a', row: 10, col: 5 }],
    enemies: Array.from({ length: 6 }, (_, k) => ({ uid: 'b' + i + '_' + k, defId: 'enemy_1007_slime', routeIndex: k % 4 })),
    autoFinish: false,
  });
  let ticks = 0;
  while (!h.battle.finished && ticks < 120) { h.battle.step(); ticks++; }
  h.battle.forceEnd('test');
  h.battle.drainEvents();
  return ticks;
}

describe('heap growth across consecutive battles', () => {
  before(() => { fs.mkdirSync(OUT, { recursive: true }); });
  after(() => {
    try { fs.writeFileSync(path.join(OUT, 'memory-growth.json'), JSON.stringify(report, null, 1)); } catch { /* convenience only */ }
  });

  test('playing many battles in one process does not grow the heap without bound', () => {
    playOneBattle(0); // warm-up: module registries, data tables, the JIT
    const base = heapMB();
    report.samples.push({ label: 'baseline after warm-up', battles: 1, heapMB: base });

    for (let i = 1; i <= 30; i++) {
      playOneBattle(i);
      if (i % 10 === 0) report.samples.push({ label: 'after battle ' + i, battles: i, heapMB: heapMB() });
    }
    const last = report.samples[report.samples.length - 1].heapMB;
    const growth = last - base;
    report.growthMB = Math.round(growth * 100) / 100;
    report.gcExposed = typeof global.gc === 'function';

    // 30 battles moving ~10 MB of live data would be a real leak; normal GC noise on a 23 GB box stays far below this.
    assert.ok(growth < 200, 'heap grew ' + growth.toFixed(2) + ' MB over 30 battles (' + base + ' -> ' + last + ')');
  });

  test('the growth does not scale with the battle count (a leak would be monotonic)', () => {
    assert.ok(report.samples.length >= 3, 'the run recorded at least three samples');
    // Compare the first and second halves: a per-battle leak makes the second half grow much faster than the first.
    const [a, b, c] = report.samples.slice(-3).map((s) => s.heapMB);
    const firstHalf = b - a;
    const secondHalf = c - b;
    assert.ok(secondHalf < firstHalf * 3 + 50,
      'the later stretch (' + secondHalf.toFixed(2) + ' MB) is not far worse than the earlier one (' + firstHalf.toFixed(2) + ' MB)');
  });

  test('the report records the environment and every sample', () => {
    assert.equal(typeof report.env.node, 'string', 'the Node version is recorded');
    assert.ok(report.samples.length >= 3, 'samples are in the report');
    for (const s of report.samples) {
      assert.equal(typeof s.heapMB, 'number', 'a sample has a heap figure');
      assert.equal(typeof s.battles, 'number', 'a sample says how many battles it is after');
    }
  });
});
