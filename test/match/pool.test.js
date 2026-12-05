// Shared pool accounting, copy-weighted odds, per-match bans (research 00-INDEX §3, §6).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameData } from '../../server/match/gamedata.js';
import { SharedPool, drawDisabledBonds } from '../../server/match/pool.js';
import { createRng } from '../../server/sim/rng.js';
import { DATA, makeMatch, give, checkInvariants, chessOfTier } from './harness.js';

const gdOf = (modeId = 'mode_multi_normal') => new GameData(DATA, modeId);

test('co-op pool doubles the measured single-player capacities; only visible, unbanned chess enter', () => {
  const gd = gdOf();
  const pool = new SharedPool(gd, { banned: [] });
  const caps = { 1: 12, 2: 14, 3: 18, 4: 16, 5: 8, 6: 5 };
  assert.equal(pool.entries.size, gd.visibleChess.length);
  // 113 = 112 official + 丰川祥子, embedded since 2026-10-15 (owner) instead of a 内容包开关.
  // 结城理 (char_4217_makoto) was DELETED on 2026-10-29 (六.C, docs/FORK.md), so the embedded pair contributes one
  // visible chess now, not two — the 114 in this line was the pre-deletion count.
  assert.equal(pool.entries.size, 113);
  for (const [id, e] of pool.entries) {
    const expect = 2 * (DATA.config.economy.poolCopiesOverrides[id] ?? caps[e.tier]);
    assert.equal(e.cap, expect, id);
    assert.equal(e.left, e.cap);
    assert.ok(DATA.chess[id].visible && !DATA.chess[id].isGolden);
  }
  const banned = [gd.visibleChess[0], gd.visibleChess[5]];
  const p2 = new SharedPool(gd, { banned });
  assert.equal(p2.entries.size, 111);
  assert.ok(!p2.has(banned[0]) && p2.left(banned[0]) === 0 && p2.take(banned[0]) === 0);
});

test('take/give never go below 0 or above the cap', () => {
  const pool = new SharedPool(gdOf());
  const id = chessOfTier(6)[0];
  const cap = pool.cap(id);
  assert.equal(pool.take(id, 3), 3);
  assert.equal(pool.left(id), cap - 3);
  assert.equal(pool.take(id, 100), cap - 3, 'take clamps at what is left');
  assert.equal(pool.left(id), 0);
  assert.equal(pool.take(id, 1), 0);
  assert.equal(pool.give(id, 100), cap, 'give clamps at the cap');
  assert.equal(pool.left(id), cap);
  assert.equal(pool.give(id, 1), 0);
  assert.equal(pool.take('nope', 1), 0);
  assert.equal(pool.give('nope', 1), 0);
  assert.equal(pool.take(id, -1), 0);
  assert.equal(pool.take(id, NaN), 0);
});

test('odds sanity: level L rolls only tiers ≤ L; level 1 only tier 1; shares ≈ research table', () => {
  const pool = new SharedPool(gdOf());
  const rng = createRng(12345);
  for (let level = 1; level <= 6; level++) {
    const seen = {};
    for (let i = 0; i < 4000; i++) {
      const id = pool.roll(rng, { maxTier: level });
      const t = DATA.chess[id].tier;
      assert.ok(t <= level, `level ${level} rolled tier ${t}`);
      seen[t] = (seen[t] || 0) + 1;
    }
    if (level === 1) assert.deepEqual(Object.keys(seen), ['1']);
    const shares = pool.tierShares(level);
    for (const [t, n] of Object.entries(seen)) assert.ok(Math.abs(n / 4000 - shares[t]) < 0.035, `L${level} T${t} ${n / 4000} vs ${shares[t]}`);
  }
  // research table (full pools, no bans): L6 ≈ 14.0 / 17.4 / 25.0 / 25.7 / 11.1 / 6.9 %. The two embedded
  // operators (结城理 T5 / 丰川祥子 T6, 2026-10-15) shift the shares slightly off the official figures: re-measured.
  const s6 = pool.tierShares(6);
  const want = { 1: 0.134, 2: 0.1635, 3: 0.2518, 4: 0.2592, 5: 0.1178, 6: 0.0736 };
  for (const t of Object.keys(want)) assert.ok(Math.abs(s6[t] - want[t]) < 0.01, `T${t} ${s6[t]}`);
  const s2 = pool.tierShares(2);
  assert.ok(Math.abs(s2[1] - 0.4505) < 0.01 && Math.abs(s2[2] - 0.5495) < 0.01);
});

test('rolls are copy-weighted: an exhausted chess never rolls; tier/filter options work', () => {
  const pool = new SharedPool(gdOf());
  const rng = createRng(7);
  const t1 = chessOfTier(1);
  for (const id of t1.slice(1)) pool.take(id, 100);
  for (let i = 0; i < 200; i++) assert.equal(pool.roll(rng, { maxTier: 1 }), t1[0]);
  pool.take(t1[0], 100);
  assert.equal(pool.roll(rng, { maxTier: 1 }), null, 'empty tier → null');
  for (let i = 0; i < 100; i++) assert.equal(DATA.chess[pool.roll(rng, { tier: 3 })].tier, 3);
  const f = pool.roll(rng, { maxTier: 6, filter: (id) => id === chessOfTier(5)[2] });
  assert.equal(f, chessOfTier(5)[2]);
});

test('item slot: tier ≤ level, shop-eligible normal equipment only', () => {
  const gd = gdOf();
  const pool = new SharedPool(gd);
  const rng = createRng(99);
  for (let level = 1; level <= 6; level++) {
    for (let i = 0; i < 300; i++) {
      const id = pool.rollItem(rng, level);
      const it = DATA.items[id];
      assert.ok(it && it.itemType === 'EQUIP' && !it.isGolden && !it.hideInShop && !it.shopExcluded, id);
      assert.ok(it.tier <= level, `L${level} item tier ${it.tier}`);
    }
  }
});

// user playtest #4 item 5: the special 维式重锤 (维多利亚 25-layer reward / 洛洛's 定制品) and 突变细胞 (strategy 昆图斯)
// are never sold although the official shop table lists them (tools/build-data.mjs SHOP_EXCLUDED_ITEMS)
const EFFECT_ONLY = ['chess_item_2_03_e_a', 'chess_item_3_09_e_a', 'chess_item_3_10_e_a', 'chess_item_4_09_e_a', 'chess_item_5_08_e_a'];

test('effect-only items are never shop items: not in shopItemsByTier, never in the item slot, the pools or the 机变 supply', () => {
  for (const id of EFFECT_ONLY) {
    assert.equal(DATA.items[id].shopExcluded, true, `${id} (${DATA.items[id].name}) marked`);
    assert.equal(DATA.items[id].hideInShop, false, `${id}: the official table does not hide it`);
    assert.ok(DATA.items[id.replace(/_a$/, '_b')].shopExcluded, `${id}: the golden too`);
  }
  assert.equal(DATA.items.chess_item_1_01_e_a.shopExcluded, false, 'the plain 维式重锤 is sold');
  const gd = gdOf();
  const listed = new Set(Object.values(gd.shopItemsByTier).flat());
  assert.equal(listed.size, 51, '56 normal equipment − 5 effect-only');
  for (const id of EFFECT_ONLY) assert.ok(!listed.has(id), `${id} not a shop item`);
  assert.ok(listed.has('chess_item_1_01_e_a'));
  // the shop item slot at every level
  const pool = new SharedPool(gd);
  const rng = createRng(4);
  for (let level = 1; level <= 6; level++) for (let i = 0; i < 400; i++) assert.ok(!EFFECT_ONLY.includes(pool.rollItem(rng, level)));
  // shop-eligible pools other than 凯瑟琳, and the plain "random item" roll, never draw an effect-only item.
  // 凯瑟琳's pool is shop-eligible equipment plus 突变细胞 (maintainer 2026-10-14, #631); the four hammers stay out.
  const CELL = 'chess_item_5_08_e_a';
  const HAMMERS = EFFECT_ONLY.filter((id) => id !== CELL);
  const m = makeMatch({ mode: 'coop', seed: 3, fake: true }).m;
  for (const pid of ['pool_equip_normal', 'pool_equip_shop_1', 'pool_equip_narant']) {
    for (let i = 0; i < 300; i++) assert.ok(!EFFECT_ONLY.includes(m.rollItemId({ pool: pid, shopLevel: 6 })), pid);
  }
  for (let i = 0; i < 300; i++) {
    const id = m.rollItemId({ pool: 'pool_equip_kathe', shopLevel: 1 });
    assert.ok(id && !HAMMERS.includes(id), id);
  }
  for (let i = 0; i < 300; i++) assert.ok(!EFFECT_ONLY.includes(m.rollItemId({ maxTier: 6 })));
  const kathe = DATA.choices.pools.pool_equip_kathe;
  assert.equal(kathe.rule, 'shopEligible');
  assert.equal(kathe.maxTier, undefined);
  assert.deepEqual(kathe.also, [CELL]);
  const orig = m.itemPool.canGain.bind(m.itemPool);
  m.itemPool.canGain = (id) => m.gd.baseIdOf(id) === CELL;
  try {
    assert.equal(m.rollItemId({ pool: 'pool_equip_kathe', shopLevel: 1 }), CELL, '定向投放 can draw 突变细胞 at shop level 1');
    assert.equal(m.rollItemId({ pool: 'pool_equip_narant', shopLevel: 6 }), null);
    assert.equal(m.rollItemId({ maxTier: 6 }), null);
    assert.equal(m.pool.rollItem(createRng(1), 6, m.itemPool), null, 'the shop item slot still cannot roll it');
  } finally {
    m.itemPool.canGain = orig;
  }
  m.dispose();
});

test('维多利亚 25-layer reward: the 4 special 维式重锤 (and nothing else)', () => {
  const special = ['chess_item_2_03_e_a', 'chess_item_3_09_e_a', 'chess_item_3_10_e_a', 'chess_item_4_09_e_a'];
  const m = makeMatch({ mode: 'coop', seed: 3, fake: true }).m;
  for (const pid of ['pool_equip_vict']) {
    assert.deepEqual([...DATA.choices.pools[pid].items].sort(), special, pid);
    const seen = new Set();
    for (let i = 0; i < 200; i++) seen.add(m.rollPool(pid).id);
    assert.deepEqual([...seen].sort(), special, `${pid}: every special hammer can come, nothing else`);
  }
  m.dispose();
});

test('洛洛 and 焰尾 use the measured eight-item and 10/10/3 subsets; exhausted shop items are excluded', () => {
  const m = makeMatch({ mode: 'coop', seed: 3, fake: true }).m;
  const rock = DATA.choices.pools.pool_equip_rockr.weighted;
  assert.deepEqual(rock.map(([id, n]) => [m.gd.item(id).name, n]), [
    ['维式重锤', 10], ['战栗维式重锤', 2], ['坚固维式重锤', 2], ['加速维式重锤', 2], ['灼燃维式重锤', 2],
    ['有限加速器', 1], ['护盾无人机', 4], ['激光发射器', 4],
  ]);
  assert.deepEqual(DATA.choices.pools.pool_char_pinus.weighted.map(([id, n]) => [m.gd.chess(id).name, n]), [['野鬃', 10], ['灰毫', 10], ['远牙', 3]]);
  const seen = new Set();
  for (let i = 0; i < 300; i++) seen.add(m.rollPool('pool_equip_rockr').id);
  assert.deepEqual([...seen].sort(), rock.map(x => x[0]).sort());
  const normal = rock[0][0], ps = m.order[0];
  for (let i = 0; i < m.itemPool.cap(normal); i++) assert.ok(ps.acquireItem(normal));
  assert.equal(m.itemPool.left(normal), 0);
  for (let i = 0; i < 100; i++) assert.notEqual(m.rollPool('pool_equip_rockr').id, normal);
  m.dispose();
});

test('per-match disabled bonds: the official totals in every ordinary mode; weight-0 never drawn; core-surviving ban rule', () => {
  // config.bans (10443 / its offline copy + the owner's rule, 2026-11-25): 主盟约是「保留 coreKeep 个」，
  // 不是「禁 N 个」。官方 10 个核心禁 5 ⇒ 保留 5；本项目默认 8 个禁 3 ⇒ 保留 5。
  // 因此这里断言的是「保留数恒为 5」，而不是「禁 5 个」—— 后者是把推算值当成了常量。
  for (const modeId of ['mode_multi_hard', 'mode_single_abyss', 'mode_multi_funny', 'mode_single_normal']) {
    const gd = new GameData(DATA, modeId);
    assert.equal(gd.modeInactiveBonds.size, modeId.endsWith('_funny') ? 10 : 0, `${modeId}: upstream static inactive bonds`);
    // 本局可用主盟约数（已按启用的内容包过滤）与表里的 coreKeep
    const availCore = gd.bondIds.filter((b) => gd.bond(b)?.isCore && gd.bond(b).weight > 0 && !gd.modeInactiveBonds.has(b)).length;
    const coreKeep = gd.bans(gd.difficulty).coreKeep;
    for (let seed = 1; seed <= 20; seed++) {
      const { drawn, staticOff, banned, extraBanned } = drawDisabledBonds(gd, createRng(seed));
      const nCore = drawn.filter((b) => DATA.bonds[b].isCore).length;
      assert.equal(availCore - nCore, coreKeep, `${modeId}: 保留 coreKeep 个主盟约`);
      assert.equal(drawn.length - nCore, 5, `${modeId} addon`);
      // ★ 第 114 轮：extraChess 5 → 0（用户选定方案 A，对齐 ban 模拟器 by哲三的 two-step randomBan）。
      assert.equal(extraBanned.length, 0, `${modeId} extraChess is off (plan A)`);
      for (const b of drawn) {
        assert.ok(DATA.bonds[b].weight > 0, `${b} has weight 0`);
        assert.ok(!staticOff.includes(b));
      }
      const off = new Set([...drawn, ...staticOff]);
      for (const id of gd.visibleChess) {
        // the match's OWN bonds (`chessBondIds` = effectiveBonds): the raw file carries the all-packs-on set, so a
        // 盟约 a 内容包 contributes is not a reason to ban the piece in a room without that pack
        const bonds = gd.chessBondIds(id);
        if (bonds.length === 0) { assert.ok(!banned.includes(id), id); continue; }
        const cores = bonds.filter((b) => DATA.bonds[b].isCore);
        // every bond off, OR a core member with no surviving core (`config.bans.rule`), OR an extra ban
        const expected = bonds.every((b) => off.has(b))
          || (cores.length > 0 && cores.every((b) => off.has(b)))
          || extraBanned.includes(id);
        assert.equal(banned.includes(id), expected, id);
      }
    }
  }
  // 特训 bans nothing at all, and no mode carries a static list to make up for it
  const t = drawDisabledBonds(new GameData(DATA, 'mode_training_1'), createRng(1));
  assert.deepEqual(t.staticOff, []);
  assert.deepEqual(t.banned, []);
  // 一个普通模式确实把很大一部分干员剔除了（owner 的抱怨是「固定只禁 42 个」）。
  // ★ 新机制下附加盟约禁 5 个、主盟约保留 5 个，数量随种子浮动（同一份数据 40~52），
  // 所以不能拿一个写死的下限去卡；断言的是「远大于一个零头」这件事。
  const f = drawDisabledBonds(new GameData(DATA, 'mode_multi_funny'), createRng(1), { seats: 4 });
  assert.ok(f.banned.length > 30, `标准模拟 bans many, not a fixed handful: ${f.banned.length}`);
});

test('the match pool excludes banned chess; m.public lists disabled bonds and banned chess', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'HARD', humans: 1, bots: 1, seed: 3 }).start();
  const pub = h.lastBc('m.public');
  // 1 human + 1 bot = 2 seats. 主盟约是「保留 5 个」，与座位数无关（底图 8 核心 ⇒ 禁 3），
  // 所以就是 3 个主盟约 + 5 个附加盟约 = 8；旧的 11 是「低于十二座禁 6 核心」那把旧尺子量出来的。
  assert.equal(pub.drawnDisabledBonds.length, 8);
  assert.ok(pub.bannedChess.length > 0);
  for (const id of pub.bannedChess) assert.ok(!h.m.pool.has(id), `${id} should not be in the pool`);
  // 113 = the visible chess count (see the first test in this file): 丰川祥子 is in, 结城理 was deleted (六.C).
  assert.equal(h.m.pool.entries.size + pub.bannedChess.length, 113);
  checkInvariants(h.m);
  h.m.dispose();
});

test('selling and elimination return copies; elites return 3', () => {
  const h = makeMatch({ mode: 'coop', humans: 1, bots: 1, seed: 5 }).start();
  h.toPrep(1);
  const m = h.m;
  const ps = h.ps('p_0');
  const id = chessOfTier(2).find((c) => m.pool.has(c));
  const cap = m.pool.cap(id);
  const a = give(m, ps, id);
  assert.equal(m.pool.left(id), cap - 1);
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: a.uid }), { ok: true });
  assert.equal(m.pool.left(id), cap);
  const golden = DATA.chess[id].goldenId;
  const e = give(m, ps, golden);
  assert.equal(e.poolCopies, 3);
  assert.equal(m.pool.left(id), cap - 3);
  checkInvariants(m);
  m.handle('p_0', { t: 'g.sell', uid: e.uid });
  assert.equal(m.pool.left(id), cap);
  // elimination returns everything
  const ids = chessOfTier(1).filter((c) => m.pool.has(c)).slice(0, 4);
  for (const c of ids) give(m, ps, c);
  const before = ids.map((c) => m.pool.left(c));
  ps.eliminate(1);
  ids.forEach((c, i) => assert.equal(m.pool.left(c), before[i] + 1));
  checkInvariants(m);
  m.dispose();
});
