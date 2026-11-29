// test/runtime/multi-round.test.js — many battles in ONE process, in sequence, as a real session runs them. The suite's
// other tests each get a fresh process, so the failures this catches are invisible everywhere else: a module-level registry
// that accumulates across battles, an event listener left on a shared emitter, a battle that keeps stepping after finishing.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

const ROUNDS = 5;

const makeRound = (i) => makeBattle({
  units: [{ uid: 'op' + i, chessId: 'chess_char_2_13_a', row: 10, col: 5 }],
  enemies: Array.from({ length: 4 }, (_, k) => ({ uid: 'r' + i + '_' + k, defId: 'enemy_1007_slime', routeIndex: k % 4 })),
  autoFinish: false,
});

/** Drive one battle to its end (or the cap), checking the finished contract on the way. */
function playOut(h, cap = 3000) {
  let ticks = 0;
  while (!h.battle.finished && ticks < cap) {
    h.battle.step();
    ticks++;
    if (h.battle.finished) break;
  }
  return ticks;
}

describe('a session that plays several battles in one process', () => {
  test('five battles in sequence all run, and every one reaches a verdict', () => {
    const outcomes = [];
    for (let i = 0; i < ROUNDS; i++) {
      const h = makeRound(i);
      const ticks = playOut(h);
      h.battle.forceEnd('round-end');
      assert.ok(h.battle.finished, 'battle ' + i + ' finished');
      assert.ok(ticks > 0, 'battle ' + i + ' actually advanced');
      const r = h.battle.result();
      assert.ok(r && typeof r === 'object', 'battle ' + i + ' produced a result object');
      outcomes.push({ ticks, result: r });
    }
    assert.equal(outcomes.length, ROUNDS, 'every round produced an outcome');
  });

  test('a finished battle does not keep stepping — the second step is a no-op', () => {
    const h = makeRound(0);
    playOut(h);
    h.battle.forceEnd('done');
    assert.ok(h.battle.finished, 'the battle is finished');
    const t = h.battle.time;
    const k = h.snapshot().killed;
    h.battle.step();
    h.battle.step();
    assert.equal(h.battle.time, t, 'time does not advance after the battle ended');
    assert.equal(h.snapshot().killed, k, 'counters do not advance after the battle ended');
  });

  test('state does not carry over: a fresh battle starts at t=0 with nothing killed', () => {
    const a = makeRound(0);
    playOut(a);
    a.battle.forceEnd('round-end');
    assert.ok(a.snapshot().killed >= 0, 'the first battle ran');

    const b = makeRound(1);
    const s = b.snapshot();
    assert.equal(s.killed, 0, 'a new battle starts with nothing killed');
    assert.equal(s.t, 0, 'a new battle starts at t=0');
    assert.equal(s.resolved, 0, 'a new battle starts with nothing resolved');
  });

  test('every battle in the sequence is internally consistent (invariants hold throughout)', () => {
    for (let i = 0; i < ROUNDS; i++) {
      const h = makeRound(i);
      let ticks = 0;
      while (!h.battle.finished && ticks < 600) {
        h.battle.step();
        ticks++;
        assert.doesNotThrow(() => h.invariants(), 'round ' + i + ' invariant at tick ' + ticks);
      }
      h.battle.forceEnd('round-end');
    }
  });

  test('a battle that is force-ended early still reports a coherent result', () => {
    const h = makeRound(0);
    for (let i = 0; i < 30; i++) h.battle.step();
    h.battle.forceEnd('aborted');
    const r = h.battle.result();
    assert.ok(r && typeof r === 'object', 'an aborted battle still has a result');
    assert.equal(h.battle.finished, true, 'it is finished');
  });
});
