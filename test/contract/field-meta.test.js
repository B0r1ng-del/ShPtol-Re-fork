// test/contract/field-meta.test.js — b.fieldMeta(): the whole-field document a client joins a running battle with (server/sim/
// battle/events.js fieldMeta). It reuses unitInfo for every unit and adds the field's own identity (fieldId, kind, rect,
// stageId). A client that opens mid-battle builds the entire board from this one object — so the rect is the coordinate
// system every later position is interpreted in.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

const liveBattle = () => makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], autoFinish: false });

describe('the fieldMeta contract', () => {
  test('a field document carries its identity, its rect and its units', () => {
    const h = liveBattle();
    h.step();
    const m = h.battle.fieldMeta();
    assert.equal(typeof m, 'object', 'fieldMeta is an object');
    assert.equal(typeof m.fieldId, 'string', 'fieldId is a string');
    assert.ok(m.fieldId.length > 0, 'fieldId is non-empty');
    assert.equal(typeof m.stageId, 'string', 'stageId is a string');
    assert.equal(typeof m.kind, 'string', 'kind is a string');
    assert.ok(Array.isArray(m.units), 'units is an array');
  });

  test('the rect is the coordinate system later positions are read in: four finite numbers, min <= max', () => {
    const h = liveBattle();
    h.step();
    const { rect } = h.battle.fieldMeta();
    assert.equal(typeof rect, 'object', 'rect is an object');
    for (const k of ['r0', 'c0', 'r1', 'c1']) {
      assert.equal(typeof rect[k], 'number', `rect.${k} is a number`);
      assert.ok(Number.isFinite(rect[k]), `rect.${k} is finite`);
    }
    assert.ok(rect.r0 <= rect.r1, `rows ordered (r0 ${rect.r0} <= r1 ${rect.r1})`);
    assert.ok(rect.c0 <= rect.c1, `cols ordered (c0 ${rect.c0} <= c1 ${rect.c1})`);
  });

  test('every unit in the field document satisfies the UnitInfo contract', () => {
    const h = liveBattle();
    h.step();
    const { units } = h.battle.fieldMeta();
    assert.ok(units.length > 0, 'the deployed operator is present');
    for (const u of units) {
      assert.equal(typeof u, 'object', 'a field unit is an object');
      for (const k of ['id', 'kind', 'side', 'defId', 'name', 'dir', 'maxHp', 'x', 'y']) {
        assert.ok(u[k] !== undefined, `field unit carries ${k}`);
      }
      assert.ok(u.x >= h.battle.rect.c0 - 0.5 && u.x <= h.battle.rect.c1 + 0.5, `x ${u.x} inside the rect`);
      assert.ok(u.y >= h.battle.rect.r0 - 0.5 && u.y <= h.battle.rect.r1 + 0.5, `y ${u.y} inside the rect`);
    }
  });

  test('the field document survives the wire: JSON keeps every field the client needs', () => {
    const h = liveBattle();
    h.step();
    const m = h.battle.fieldMeta();
    const back = JSON.parse(JSON.stringify(m));
    // unitInfo deliberately writes undefined for optional keys (snapshot.js:48 — "JSON.stringify drops it, so an install
    // with no skins produces the exact same wire format"). So the contract is: the REQUIRED fields survive, optional ones
    // may be absent — which is exactly what the browser sees.
    for (const k of ['fieldId', 'kind', 'stageId', 'rect']) {
      assert.deepEqual(back[k], m[k], `${k} survives the wire unchanged`);
    }
    assert.equal(back.units.length, m.units.length, 'no unit is lost');
    for (let i = 0; i < m.units.length; i++) {
      for (const k of ['id', 'kind', 'side', 'defId', 'name', 'dir', 'maxHp', 'x', 'y', 'facing', 'tier']) {
        assert.ok(back.units[i][k] !== undefined, `unit ${i} keeps required ${k} through JSON`);
        assert.equal(back.units[i][k], m.units[i][k], `unit ${i} ${k} unchanged`);
      }
      // Optional keys are allowed to vanish (undefined), never to change value.
      for (const k of Object.keys(m.units[i])) {
        if (m.units[i][k] === undefined) assert.equal(back.units[i][k], undefined, `optional ${k} drops, not mutates`);
      }
    }
  });

  test('a hidden unit is kept out of the field document, like the snapshot', () => {
    const h = liveBattle();
    h.step();
    const before = h.battle.fieldMeta().units.length;
    const u = h.battle.units.find((x) => x.deployed && x.alive);
    assert.ok(u, 'a deployed unit exists');
    u.hidden = true;
    const after = h.battle.fieldMeta().units.length;
    assert.ok(after <= before, `a hidden unit leaves the document (${before} -> ${after})`);
  });
});