// test/ui/showTags.test.js — Regression tests ensuring {showtag_value_N} never leaks into UI copy.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { loadData, versionDataDir } from '../../server/data.js';
import { fillShowTags, itemText, garrisonText, itemShowStart, garrisonShowStart } from '../../public/js/ui/showTags.js';
import { itemEntry } from '../../public/js/ui/codexData.js';

const quiet = { warn() {}, info() {}, error() {}, debug() {} };
const v311 = loadData(versionDataDir('act3autochess@V3_1_1'), { log: quiet });

describe('showTags placeholder replacement', () => {
  test('fillShowTags prefers live integer values, falls back to start values, then 0', () => {
    assert.equal(fillShowTags('获得{showtag_value_1}次免费刷新', [3], [1]), '获得3次免费刷新');
    assert.equal(fillShowTags('获得{showtag_value_1}次免费刷新', null, [1]), '获得1次免费刷新');
    assert.equal(fillShowTags('获得{showtag_value_1}次免费刷新', undefined, null), '获得0次免费刷新');
    assert.equal(fillShowTags('无占位符', [9], [1]), '无占位符');
    assert.equal(fillShowTags(null, null, null), '');
  });

  test('V3.1.1 奥斯塔 garrison_74_a renders integers with and without live piece.garrisonTags', () => {
    const g = v311.garrisons.garrison_74_a;
    assert.ok(g && String(g.desc).includes('{showtag_value_1}'));
    assert.deepEqual(garrisonShowStart(g), [1]);

    const plain = (s) => s.replace(/<[^>]+>/g, '');
    const fallback = garrisonText(g, null);
    assert.ok(!fallback.includes('{showtag_value_'), `leaked placeholder: ${fallback}`);
    assert.ok(plain(fallback).includes('获得1次免费刷新'), fallback);

    const live = garrisonText(g, { garrisonTags: { garrison_74_a: [3] } });
    assert.ok(!live.includes('{showtag_value_'), `leaked placeholder: ${live}`);
    assert.ok(plain(live).includes('获得3次免费刷新'), live);
  });

  test('V3.1.1 定期存折 renders integers across itemText and codex itemEntry', () => {
    const it = Object.values(v311.items).find((x) => x.name === '定期存折');
    assert.ok(it && String(it.desc).includes('{showtag_value_1}'));
    assert.deepEqual(itemShowStart(it), [1]);

    const fallback = itemText(it, null);
    assert.ok(!fallback.includes('{showtag_value_'), fallback);
    assert.ok(fallback.includes('获得1资金'), fallback);

    const live = itemText(it, { showTag: [5] });
    assert.ok(!live.includes('{showtag_value_'), live);
    assert.ok(live.includes('获得5资金'), live);

    const codex = itemEntry(it);
    assert.ok(!codex.desc.includes('{showtag_value_'), codex.desc);
    assert.ok(codex.desc.includes('获得1资金'), codex.desc);
  });

  test('all V3.1.1 garrisons and items with {showtag_value_} render with zero leaked placeholders', () => {
    let checked = 0;
    for (const g of Object.values(v311.garrisons || {})) {
      if (!String(g?.desc || '').includes('{showtag_value_') && !String(g?.descRaw || '').includes('{showtag_value_')) continue;
      checked++;
      const out = garrisonText(g, null);
      assert.ok(!out.includes('{showtag_value_'), `${g.garrisonId}: ${out}`);
    }
    for (const it of Object.values(v311.items || {})) {
      if (!String(it?.desc || '').includes('{showtag_value_') && !String(it?.descRaw || '').includes('{showtag_value_')) continue;
      checked++;
      const out = itemText(it, null);
      assert.ok(!out.includes('{showtag_value_'), `${it.itemId}: ${out}`);
      const c = itemEntry(it);
      assert.ok(!c.desc.includes('{showtag_value_'), `codex ${it.itemId}: ${c.desc}`);
    }
    assert.ok(checked >= 17, `expected at least 17 placeholder records in V3.1.1, got ${checked}`);
  });
});
