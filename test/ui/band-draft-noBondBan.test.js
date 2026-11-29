// 策略 draft 页的「本局禁用」标记必须跟着 Mod 开关 关闭盟约禁用 (m.public.mods.noBondBan)：
// the server empties its own static inactive list when the switch is on (server/match/gamedata.js modeInactiveBonds),
// so the client must not re-derive config.modes[modeId].inactiveBondIds behind its back — that greys ten bonds the
// match actually plays with (标准: 拉特兰 阿戈尔 卡西米尔 灵巧 奥术 奇迹 投资人 突袭 独行 绝技).
//
// screens/bandDraft.js used to call modeOffBonds(mode) with no `mods`, the one call site that ignored the switch;
// screens/game.js (offBonds for the shop bar / detail card / bond popup) and ui/matchInfo.js (the briefing) both pass it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { modeOffBonds } = await import('../../public/js/ui/gameLogic.js');

// 标准模拟's official inactiveBondIdList (modeDataDict): the ten bonds that mode never activates. Held here literally so
// the assertions below do not depend on the data store having been loaded first — the point is the `mods` argument.
const STATIC_INACTIVE = ['laterano', 'aegir', 'kazimierz', 'dexterity', 'arcane', 'miracle', 'investor', 'raid', 'solo', 'ultimate'];
const MODE = { modeId: 'mode_multi_funny', inactiveBondIds: STATIC_INACTIVE };

test('modeOffBonds: the switch empties the set, its absence keeps the mode static list', () => {
  const off = modeOffBonds(MODE, null);
  assert.deepEqual([...off].sort(), [...STATIC_INACTIVE].sort(), 'no mods given: the mode static list');
  assert.equal(off.size, 10, 'standard mode leaves ten of 23 bonds off');

  assert.equal(modeOffBonds(MODE, {}).size, off.size, 'mods without the key change nothing');
  assert.equal(modeOffBonds(MODE, { noBondBan: false }).size, off.size, 'switch off: unchanged');

  assert.equal(modeOffBonds(MODE, { noBondBan: true }).size, 0, 'switch on: nothing is 本局禁用');
  assert.equal(modeOffBonds(MODE, { noBondBan: true, untimedSp: true }).size, 0, 'an unrelated switch does not resurrect the list');
});

/** Argument text of every `modeOffBonds(...)` call, matched by balancing parentheses (`getMode(pub?.modeId)` nests one). */
function modeOffBondsArgs(src) {
  const out = [];
  for (const { index } of src.matchAll(/\bmodeOffBonds\(/g)) {
    let depth = 0;
    let i = index + 'modeOffBonds'.length;
    const start = i + 1;
    for (; i < src.length; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')' && --depth === 0) break;
    }
    out.push(src.slice(start, i));
  }
  return out;
}

test('every screen that marks 本局禁用 passes the match mods to modeOffBonds', () => {
  for (const file of ['public/js/screens/bandDraft.js', 'public/js/screens/game.js']) {
    const calls = modeOffBondsArgs(read(file));
    assert.ok(calls.length > 0, `${file}: no modeOffBonds call to check`);
    for (const args of calls) {
      assert.match(args, /\bmods\b/, `${file}: modeOffBonds(${args}) must be given the match mods — without it the switch is ignored`);
    }
  }
});

test('the draft screen reads the mods off the match public view it already reads the mode from', () => {
  const src = read('public/js/screens/bandDraft.js');
  // `pub` is `held || store.match.public`; mods ship on m.public (server/match/match/views.js), so the same object carries both.
  assert.match(src, /const pub = held \|\| livePub;/, 'the draft screen still takes pub from m.public');
  assert.match(src, /modeOffBonds\(mode,\s*pub\?\.mods\)/, 'the draft screen hands pub.mods to modeOffBonds');
});
