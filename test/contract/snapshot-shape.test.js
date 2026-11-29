// test/contract/snapshot-shape.test.js — the §8.2 client contract of b.snapshot(): the compact wire format both the server
// and the browser read. The source of truth is server/sim/snapshot.js:3 —
//   { fieldId, t, units: [[id, x, y, hp, maxHp, sp, spMax, flags, anim]], dp, killed, total, resolved }
// A change to that tuple is a protocol change: the browser's render/units.js indexes it positionally, so a field added,
// dropped or reordered on one side is a silent misread on the other. These tests pin the shape, not the values (values
// belong to the golden corpus).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, checkInvariants } from '../helpers/battleHarness.js';

/** Every top-level key b.snapshot() must carry, with its type. */
const TOP = { fieldId: 'string', t: 'number', units: 'array', dp: 'number', killed: 'number', total: 'number', resolved: 'number' };

/** The nine positional slots of a unit tuple, in order. */
const UNIT_SLOTS = 9;

const liveBattle = () => makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], autoFinish: false });

describe('the §8.2 snapshot wire format', () => {
  test('a snapshot carries exactly the documented top-level keys, each with its documented type', () => {
    const h = liveBattle();
    h.step();
    const s = h.snapshot();
    assert.deepEqual(Object.keys(s).sort(), Object.keys(TOP).sort(), 'top-level key set');
    for (const [k, type] of Object.entries(TOP)) {
      if (type === 'array') assert.ok(Array.isArray(s[k]), `${k} is an array`);
      else assert.equal(typeof s[k], type, `${k} is a ${type}`);
    }
  });

  test('every unit is a nine-slot array with finite numbers — the browser reads it positionally', () => {
    const h = liveBattle();
    h.step();
    const { units } = h.snapshot();
    assert.ok(units.length > 0, 'the deployed operator appears');
    for (const u of units) {
      assert.ok(Array.isArray(u), 'a unit is an array, not an object');
      assert.equal(u.length, UNIT_SLOTS, 'exactly nine slots: id, x, y, hp, maxHp, sp, spMax, flags, anim');
      for (let i = 0; i < UNIT_SLOTS; i++) {
        assert.equal(typeof u[i], 'number', `slot ${i} is a number`);
        assert.ok(Number.isFinite(u[i]), `slot ${i} is finite (got ${u[i]})`);
      }
    }
  });

  test('hp never exceeds maxHp and neither is negative, for every unit of every snapshot of a run', () => {
    const h = liveBattle();
    let seen = 0;
    for (let i = 0; i < 400 && !h.battle.finished; i++) {
      h.step();
      for (const u of h.snapshot().units) {
        const [, , , hp, maxHp] = u;
        assert.ok(maxHp > 0, 'maxHp is positive');
        assert.ok(hp >= 0 && hp <= maxHp + 1e-6, `hp ${hp} within [0, ${maxHp}]`);
        seen++;
      }
    }
    assert.ok(seen > 0, 'the run produced unit samples');
  });

  test('the counters never go backwards: t climbs, killed and total are non-negative counts', () => {
    const h = liveBattle();
    let lastT = -Infinity;
    let lastKilled = 0;
    for (let i = 0; i < 200 && !h.battle.finished; i++) {
      h.step();
      const s = h.snapshot();
      assert.ok(s.t >= lastT, `t monotonic (${lastT} -> ${s.t})`);
      assert.ok(s.killed >= lastKilled, `killed monotonic (${lastKilled} -> ${s.killed})`);
      assert.ok(s.killed >= 0 && s.total >= 0, 'counters are non-negative');
      assert.ok(s.resolved >= 0, 'resolved is non-negative');
      lastT = s.t;
      lastKilled = s.killed;
    }
  });

  test('a snapshot is plain JSON — it round-trips unchanged, with no undefined or class instances', () => {
    const h = liveBattle();
    h.step();
    const s = h.snapshot();
    const back = JSON.parse(JSON.stringify(s));
    assert.deepEqual(back, s, 'JSON round-trip is lossless');
  });

  test('the sim invariants hold across a whole battle, checked every step', () => {
    const h = liveBattle();
    for (let i = 0; i < 600 && !h.battle.finished; i++) {
      h.step();
      assert.doesNotThrow(() => checkInvariants(h.battle), `invariants at step ${i}`);
    }
  });
});
