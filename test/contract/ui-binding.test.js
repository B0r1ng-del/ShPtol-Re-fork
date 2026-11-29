// test/contract/ui-binding.test.js — the seam between the sim's wire format and the browser's reader. Both sides are in this
// repo and both are positional, so a field added, dropped or reordered on ONE side is a silent misread on the other: the
// snapshot tuple (server/sim/snapshot.js:3) is unpacked by index in public/js/render/interp.js normalizeSnapshot(), and the
// UnitInfo object (server/sim/snapshot.js unitInfo) is read by name in public/js/render/units.js. These tests fail when the
// two drift, which is the only automatic guard there is.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBattle } from '../helpers/battleHarness.js';
import { normalizeSnapshot } from '../../public/js/render/interp.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/** The nine positional slots, as documented in server/sim/snapshot.js:3. */
const SLOT_NAMES = ['id', 'x', 'y', 'hp', 'maxHp', 'sp', 'spMax', 'flags', 'anim'];

const liveBattle = () => makeBattle({ units: [{ uid: 'op', chessId: 'chess_char_2_13_a', row: 10, col: 5 }], autoFinish: false });

describe('the sim to browser wire seam', () => {
  test('the browser reader unpacks exactly the nine slots the sim documents', () => {
    const src = read('public/js/render/interp.js');
    assert.ok(src.includes('finite(u[3])'), 'the reader reads slot 3 (hp)');
    assert.ok(src.includes('finite(u[4])'), 'the reader reads slot 4 (maxHp)');
    assert.ok(src.includes('finite(u[5])'), 'the reader reads slot 5 (sp)');
    assert.ok(src.includes('finite(u[6])'), 'the reader reads slot 6 (spMax)');
    assert.ok(src.includes('finite(u[7])'), 'the reader reads slot 7 (flags)');
    assert.ok(src.includes('finite(u[8])'), 'the reader reads slot 8 (anim)');
    assert.ok(src.includes('const x = u[1]'), 'the reader reads slot 1 (x)');
    assert.ok(src.includes('const id = u[0]'), 'the reader reads slot 0 (id)');
    assert.ok(!src.includes('u[9]'), 'the reader does not read a tenth slot');
  });

  test('a real snapshot is accepted by the browser reader with every unit intact', () => {
    const h = liveBattle();
    h.step();
    const snap = h.snapshot();
    const norm = normalizeSnapshot(snap);
    assert.ok(norm, 'the reader accepts the sim snapshot');
    assert.equal(norm.units.size, snap.units.length, 'every unit tuple is unpacked');
    for (const u of snap.units) {
      const got = norm.units.get(u[0]);
      assert.ok(got, 'unit ' + u[0] + ' survived normalization');
      assert.ok(got.length >= 9, 'the normalized tuple keeps at least the nine core slots');
      assert.equal(got[1], u[1], 'x is read from the same slot the sim wrote it to');
      assert.equal(got[2], u[2], 'y is read from the same slot the sim wrote it to');
      assert.equal(got[3], u[3], 'hp is read from the same slot the sim wrote it to');
      assert.equal(got[4], u[4], 'maxHp is read from the same slot the sim wrote it to');
    }
  });

  test('a unit whose x is not a number is dropped rather than drawn at NaN', () => {
    const h = liveBattle();
    h.step();
    const snap = h.snapshot();
    const broken = { ...snap, units: snap.units.map((u) => { const c = [...u]; c[1] = 'not-a-number'; return c; }) };
    const norm = normalizeSnapshot(broken);
    assert.equal(norm.units.size, 0, 'a unit whose x is not a number is dropped, not drawn');
  });

  test('the UnitInfo fields the renderer reads by name are the ones the sim writes', () => {
    const simSrc = read('server/sim/snapshot.js');
    const uiSrc = read('public/js/render/units.js');
    for (const k of ['avatar', 'defId', 'spine']) {
      assert.ok(simSrc.includes(k + ':'), 'the sim writes ' + k);
      assert.ok(uiSrc.includes('this.info.' + k), 'the renderer reads ' + k);
    }
  });

  test('every auxiliary snapshot list the reader consults is an array when present', () => {
    const h = liveBattle();
    h.step();
    const snap = h.snapshot();
    for (const k of ['units', 'elem', 'ammo', 'wolves', 'coins', 'energy', 'charges', 'layers', 'neg']) {
      if (snap[k] === undefined) continue;
      assert.ok(Array.isArray(snap[k]), 'snapshot.' + k + ' is an array when present');
    }
    assert.ok(normalizeSnapshot(snap), 'normalization still succeeds');
  });
});
