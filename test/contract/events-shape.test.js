// test/contract/events-shape.test.js — the client-event contract of b.drainEvents() (DESIGN §8.2 tuples, server/sim/battle/
// events.js). Events are TUPLE arrays, not objects: the first slot is the kind, the rest are positional. The buffer is
// bounded (EVENT_BUFFER_CAP) and only fills while recordEvents is on. A consumer that reads a tuple by name, or a producer
// that reorders it, misreads silently — so these tests pin kind, arity and the drain semantics.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';
import { EVENT_BUFFER_CAP } from '../../server/sim/constants.js';

const liveBattle = (opts = {}) => makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], autoFinish: false, ...opts });

describe('the client-event tuple stream', () => {
  test('every event is a non-empty array whose first slot is a string kind', () => {
    const h = liveBattle();
    for (let i = 0; i < 120 && !h.battle.finished; i++) h.step();
    const ev = h.battle.drainEvents();
    assert.ok(Array.isArray(ev), 'a drain returns an array');
    for (const e of ev) {
      assert.ok(Array.isArray(e), `an event is a tuple, not an object (got ${JSON.stringify(e)})`);
      assert.ok(e.length >= 2, 'a tuple carries a kind and at least one argument');
      assert.equal(typeof e[0], 'string', 'slot 0 is the kind');
      assert.ok(e[0].length > 0, 'the kind is not empty');
    }
  });

  test('draining empties the buffer — a second drain right after returns nothing new', () => {
    const h = liveBattle();
    for (let i = 0; i < 120 && !h.battle.finished; i++) h.step();
    h.battle.drainEvents();
    assert.deepEqual(h.battle.drainEvents(), [], 'the buffer is empty after a drain');
  });

  test('the fx tuple keeps its positional shape: kind, name, rounded x, rounded y, params object', () => {
    const h = liveBattle();
    h.battle.fx('hit', { x: 1.239, y: -2.567, damage: 12 });
    const ev = h.battle.drainEvents();
    const fx = ev.find((e) => e[0] === 'fx');
    assert.ok(fx, 'the fx event was recorded');
    assert.equal(typeof fx[1], 'string', 'slot 1 is the fx name');
    assert.equal(fx[2], 1.24, 'slot 2 is x rounded to 2 decimals');
    assert.equal(fx[3], -2.57, 'slot 3 is y rounded to 2 decimals');
    assert.equal(typeof fx[4], 'object', 'slot 4 is the params object');
    assert.equal(fx[4].damage, 12, 'extra params ride in slot 4');
  });

  test('an event stream carries only JSON-safe values — no undefined, no NaN in the flat slots', () => {
    const h = liveBattle();
    for (let i = 0; i < 200 && !h.battle.finished; i++) h.step();
    const ev = h.battle.drainEvents();
    assert.deepEqual(JSON.parse(JSON.stringify(ev)), ev, 'the stream round-trips through JSON');
    for (const e of ev) {
      for (let i = 1; i < e.length; i++) {
        if (typeof e[i] === 'number') assert.ok(Number.isFinite(e[i]), `tuple slot ${i} of ${e[0]} is finite`);
      }
    }
  });

  test('the buffer is bounded by EVENT_BUFFER_CAP — an unread stream cannot grow without limit', () => {
    assert.ok(Number.isInteger(EVENT_BUFFER_CAP) && EVENT_BUFFER_CAP > 0, 'the cap is a positive integer');
    const h = liveBattle();
    // Never drain: the sim must keep the queue bounded on its own.
    for (let i = 0; i < 4000 && !h.battle.finished; i++) {
      h.step();
      h.battle.fx('filler', { x: i, y: i });
    }
    const ev = h.battle.drainEvents();
    assert.ok(ev.length <= EVENT_BUFFER_CAP, `queue length ${ev.length} stays within cap ${EVENT_BUFFER_CAP}`);
  });

  test('a battle with recordEvents off records no events at all', () => {
    const h = liveBattle({ recordEvents: false });
    for (let i = 0; i < 60 && !h.battle.finished; i++) h.step();
    h.battle.fx('should-not-appear', { x: 1, y: 1 });
    assert.deepEqual(h.battle.drainEvents(), [], 'nothing is recorded when the flag is off');
  });
});
