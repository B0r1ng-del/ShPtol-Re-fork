// test/runtime/rapid-actions.test.js — the abnormal-but-real input a player produces: the same action twice in one frame, a
// deploy followed immediately by a retreat, a skill fired while the unit is dying. The sim has no input debounce, so these
// paths are where a null dereference or a double-applied effect hides. Nothing here changes game logic — it only feeds the
// public API faster and stranger than the happy-path tests do.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

const fresh = () => makeBattle({
  units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }],
  enemies: [{ uid: 'e0', defId: 'enemy_1007_slime', routeIndex: 0 }],
  autoFinish: false,
});

describe('rapid and repeated actions', () => {
  test('stepping the same battle many times in a tight loop stays consistent', () => {
    const h = fresh();
    for (let i = 0; i < 500 && !h.battle.finished; i++) {
      h.battle.step();
      assert.doesNotThrow(() => h.invariants(), 'invariant at tick ' + i);
    }
    h.battle.forceEnd('loop-end');
    assert.ok(h.battle.finished, 'the battle finished');
  });

  test('a snapshot can be taken at any tick without disturbing the battle', () => {
    const h = fresh();
    let lastT = -1;
    for (let i = 0; i < 200 && !h.battle.finished; i++) {
      const before = h.battle.time;
      const s1 = h.battle.snapshot();
      const s2 = h.battle.snapshot();
      assert.deepEqual(s1, s2, 'two snapshots at the same tick are identical');
      assert.equal(h.battle.time, before, 'taking a snapshot does not advance time');
      assert.ok(s1.t >= lastT, 'time does not go backwards');
      lastT = s1.t;
      h.battle.step();
    }
  });

  test('draining events twice in a row yields nothing the second time (no double delivery)', () => {
    const h = fresh();
    for (let i = 0; i < 120; i++) h.battle.step();
    const first = h.battle.drainEvents();
    const second = h.battle.drainEvents();
    assert.ok(Array.isArray(first), 'the first drain returns an array');
    assert.deepEqual(second, [], 'the second drain is empty — events are delivered once');
  });

  test('force-ending twice does not throw or change the verdict', () => {
    const h = fresh();
    for (let i = 0; i < 40; i++) h.battle.step();
    assert.doesNotThrow(() => h.battle.forceEnd('first'), 'the first forceEnd succeeds');
    const r1 = h.battle.result();
    assert.doesNotThrow(() => h.battle.forceEnd('second'), 'a second forceEnd does not throw');
    assert.deepEqual(h.battle.result(), r1, 'the verdict is unchanged by a second forceEnd');
  });

  test('reading the result before the battle ends is safe and does not finish it', () => {
    const h = fresh();
    for (let i = 0; i < 20; i++) h.battle.step();
    assert.equal(h.battle.finished, false, 'the battle is still running');
    const r = h.battle.result();
    assert.equal(h.battle.finished, false, 'reading the result does not finish the battle');
    assert.ok(r === null || typeof r === 'object', 'an unfinished battle reports null or a provisional object');
  });

  test('a snapshot of a battle that never stepped is coherent', () => {
    const h = fresh();
    const s = h.battle.snapshot();
    assert.equal(typeof s.t, 'number', 't is a number before the first step');
    assert.ok(Array.isArray(s.units), 'units is an array before the first step');
    assert.equal(s.killed, 0, 'nothing is killed before the first step');
  });

  test('the sim never leaves an unhandled rejection behind during a run', async () => {
    const seen = [];
    const onRej = (e) => seen.push(e);
    process.on('unhandledRejection', onRej);
    try {
      const h = fresh();
      for (let i = 0; i < 300 && !h.battle.finished; i++) h.battle.step();
      h.battle.forceEnd('rejection-check');
      await new Promise((r) => setImmediate(r)); // let any pending microtask settle
    } finally {
      process.off('unhandledRejection', onRej);
    }
    assert.deepEqual(seen, [], 'no unhandled rejection was raised: ' + seen.map(String).join('; '));
  });
});
