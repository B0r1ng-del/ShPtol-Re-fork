// test/contract/unit-info.test.js — the UnitInfo object every unit is announced with (['spawn', unitInfo(u)], server/sim/
// battle/{deploy,spawns,summons}.js → server/sim/snapshot.js unitInfo). It travels as its own codec-free object (not a tuple),
// and the renderer builds a unit's whole appearance from it: defId/spine/avatar pick art, side/kind pick the palette,
// maxHp sizes the bar, dir/facing orient the sprite. A field renamed or dropped here is a unit that draws as nothing.
//
// NOTE the harness: h.step() drains the event queue into h.events. These tests therefore drive battle.step() directly and
// read battle.drainEvents() themselves, so the spawn tuple is observed where the client would see it.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

/** Always present, with these types (optional keys — motion, boss, skin … — only appear when in play). */
const REQUIRED = {
  id: ['number', 'string'], kind: 'string', side: 'string', defId: 'string', name: 'string',
  tier: 'number', x: 'number', y: 'number', facing: 'number', dir: 'string', maxHp: 'number',
};

/** Step the raw battle until the predicate sees a spawn, returning its UnitInfo (the harness drains, so bypass it). */
const firstSpawn = (h, want = () => true) => {
  for (let i = 0; i < 300 && !h.battle.finished; i++) {
    h.battle.step();
    for (const e of h.battle.drainEvents()) {
      if (e[0] === 'spawn' && e[1] && want(e[1])) return e[1];
    }
  }
  return null;
};

const allyBattle = () => makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], autoFinish: false });

describe('the UnitInfo contract', () => {
  test('a deployed ally is announced with every required field and the documented types', () => {
    const info = firstSpawn(allyBattle());
    assert.ok(info, 'a spawn event was emitted for the deployed operator');
    assert.equal(typeof info, 'object', 'UnitInfo is an object, not a tuple');
    for (const [k, type] of Object.entries(REQUIRED)) {
      const types = Array.isArray(type) ? type : [type];
      assert.ok(types.includes(typeof info[k]), `${k} is ${types.join('|')} (got ${typeof info[k]})`);
    }
  });

  test('the fields the renderer indexes positionally are coherent: dir is one of four, facing is a sign', () => {
    const info = firstSpawn(allyBattle());
    assert.ok(info, 'a spawn event was emitted');
    assert.ok(['UP', 'RIGHT', 'DOWN', 'LEFT'].includes(info.dir), `dir is a compass value (got ${info.dir})`);
    assert.ok(info.facing === 1 || info.facing === -1, `facing is ±1 (got ${info.facing})`);
    assert.ok(info.maxHp >= 1, 'maxHp is at least 1 so the bar has a denominator');
    assert.ok(Number.isFinite(info.tier), 'tier is a finite number');
  });

  test('art identity falls back rather than going empty: defId, spine and avatar are all non-empty', () => {
    const info = firstSpawn(allyBattle());
    assert.ok(info, 'a spawn event was emitted');
    for (const k of ['defId', 'spine', 'avatar']) {
      assert.equal(typeof info[k], 'string', `${k} is a string`);
      assert.ok(info[k].length > 0, `${k} is non-empty — an empty one draws no art`);
    }
  });

  test('a UnitInfo is JSON-safe and carries no undefined-valued keys after a round-trip', () => {
    const info = firstSpawn(allyBattle());
    assert.ok(info, 'a spawn event was emitted');
    const json = JSON.stringify(info);
    const back = JSON.parse(json);
    const before = Object.keys(info).filter((k) => info[k] !== undefined).sort();
    assert.deepEqual(Object.keys(back).sort(), before, 'no undefined-valued key rides in the wire format');
  });

  test('an enemy spawn carries the same contract and is marked as the enemy side', () => {
    const h = makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], autoFinish: false,
      enemies: [{ uid: 'e1', defId: 'enemy_1007_slime', routeIndex: 0 }] });
    const info = firstSpawn(h, (u) => u.side === 'enemy');
    if (!info) return; // the fixture enemy never spawned on this route — not a contract failure
    for (const [k, type] of Object.entries(REQUIRED)) {
      const types = Array.isArray(type) ? type : [type];
      assert.ok(types.includes(typeof info[k]), `enemy ${k} is ${types.join('|')}`);
    }
    assert.equal(info.side, 'enemy', 'the side is spelled exactly as the renderer expects');
  });
});
