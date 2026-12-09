// 临时整备区 (temp overflow) lifetime (PlayerState tempDue, research 06 §4.3 "直到溢出情况排除才可开始进行作战" /
// "处于临时整备区的调度资源，在进入下一回合后会自动销毁"): a temp piece is resolved at the deadline of the first prep in
// which its player could act on it. What overflows after that — battle-result grants, SETTLE merges, returned
// equipment, <休整期结束时> grants after Ready — survives the round start and is shown and usable in the next prep.
// FakeBattle; the rule auditor (server/match/audit.js) watches every match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERR, GEO, PHASE } from '../../shared/constants.js';
import { getVersionData } from '../../server/data.js';
import { MetaRegistry } from '../../server/match/effectsMeta.js';
import { registerBuiltins } from '../../server/match/builtinMeta.js';
import { attachAudit } from '../../server/match/audit.js';
import { DATA, makeMatch, give, giveItem, fillChessHand, checkInvariants, chessOfTier, legalTileFor } from './harness.js';

/** Plain equipment (no equip / merge side effects): fillers for the visible 5-slot equipment row and grants. */
const PLAIN = Object.values(DATA.items)
  .filter((i) => i.itemType === 'EQUIP' && !i.isGolden && i.kind === 'passive' && !i.packId) // the room is all-off
  .map((i) => i.itemId ?? i.id).filter(Boolean);
const GRANTS = PLAIN.slice(-3);
const FILL = PLAIN.slice(0, GEO.TEMP_SIZE);

/**
 * Co-op match (2 humans: timed prep, FakeBattle) in PREP R1 with p_0's character hand (10) and top-5 equipment row
 * (temp[0..4]) both full of non-merging plain pieces, and one carrier on the board. Audited from the start.
 */
function setup({ seed = 1500, hook = 'onBattleResult', grants = (ctx) => { for (const id of GRANTS.slice(0, 2)) ctx.grantItem(id); } } = {}) {
  const reg = registerBuiltins(new MetaRegistry(), DATA);
  let armed = false;
  reg.global('temp_test', { [hook](ctx) { if (armed && ctx.playerId === 'p_0') { armed = false; grants(ctx); } } });
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 2, seed, fake: true, registry: reg }).start();
  const audit = attachAudit(h.m);
  h.toPrep(1);
  const m = h.m;
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.recompute();
  const carrierId = chessOfTier(2, (c) => !m.gd.placeableTokens(c.chessId).length).find((id) => m.pool.has(id));
  const carrier = give(m, ps, carrierId, 'board', legalTileFor(m, ps, carrierId));
  fillChessHand(m, ps, { skip: [carrierId] });
  for (let i = 0; i < GEO.TEMP_SIZE; i++) giveItem(m, ps, FILL[i], 'temp', i);
  return { h, m, ps, audit, carrier, arm: () => { armed = true; } };
}

test('equipment granted after the battle overflows into temp, survives the round start and is usable in the next prep', () => {
  const { h, m, ps, audit, carrier, arm } = setup();
  arm();
  h.drive(() => m.phase === PHASE.SETTLE && m.round === 1);
  const got = ps.tempPieces().map((p) => p.id);
  assert.deepEqual(got.sort(), GRANTS.slice(0, 2).sort(), 'the battle-result grants overflowed into stash (top-5 equipment row full)');
  h.toPrep(2);
  const kept = ps.tempPieces();
  assert.deepEqual(kept.map((p) => p.id).sort(), GRANTS.slice(0, 2).sort(), 'not wiped at the round start');
  const view = ps.privateView();
  assert.equal(view.temp.filter(Boolean).length, GEO.TEMP_SIZE, 'top-5 equipment row stays visible');
  assert.equal(view.stashCount, 2, 'overflow count reported');
  assert.equal(view.stashItems, 2, 'overflow item count reported');
  assert.equal(view.canReady, false);
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { error: ERR.TEMP_NOT_EMPTY }, 'Ready is blocked until the overflow is cleared');
  // usable: equip one straight from temp, destroy the other (each vacancy promotes one overflow item into temp[0..4])
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: kept[0].uid, targetUid: carrier.uid }), { ok: true });
  assert.ok(carrier.items.some((it) => it.uid === kept[0].uid), 'equipped from temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.destroy', uid: kept[1].uid }), { ok: true });
  assert.ok(ps.tempEmpty && ps.privateView().canReady);
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  checkInvariants(m);
  h.drive(() => m.phase === PHASE.COMBAT && m.round === 2);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

/** A plain chess of this match's pool without summons (not held by `ps` so pool copy checks stay exact). */
const plainChess = (m, ps = null) => [1, 2, 3, 4]
  .flatMap((t) => chessOfTier(t, (c) => !m.gd.placeableTokens(c.chessId).length))
  .find((id) => m.pool.has(id) && m.pool.left(id) > 0 && (!ps || !ps.allChess().some((p) => m.gd.baseIdOf(p.id) === m.gd.baseIdOf(id))));

test('a chess granted after the battle can be moved into a freed hand slot; what is left at the next deadline is resolved', () => {
  let T = null;
  const { h, m, ps, audit, arm } = setup({ seed: 1501, grants: (ctx) => { ctx.grantChess(T); ctx.grantItem(GRANTS[2]); } });
  T = plainChess(m, ps);
  const cap = m.pool.cap(T);
  arm();
  h.toPrep(2);
  const chess = ps.tempPieces().find((p) => p && p.kind === 'chess');
  const item = ps.tempPieces().find((p) => p && p.kind === 'item');
  assert.ok(chess && chess.id === T && item && item.id === GRANTS[2], 'both grants waited in stash');
  assert.equal(m.pool.left(T), cap - 1, 'the temp chess holds its pool copy');
  // free a character hand slot (sell a filler): _fillSplitHand pulls the waiting chess into it automatically
  const filler = ps.hand.findIndex((p) => p && p.kind === 'chess');
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: ps.hand[filler].uid }), { ok: true });
  assert.equal(ps.find(chess.uid).area, 'hand');
  // the item stays unhandled: the R2 deadline (co-op prep is timed) destroys it
  const p1 = h.ps('p_1');
  assert.deepEqual(m.handle('p_1', { t: 'g.ready', ready: true }), { ok: true });
  assert.ok(m.deadline > h.sched.now());
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(p1.ready && ps.ready);
  assert.ok(ps.tempEmpty, 'resolved at the deadline of the prep it was shown in');
  assert.ok(!ps.find(item.uid), 'the item was destroyed');
  assert.equal(ps.find(chess.uid).area, 'hand', 'the chess taken out of temp is kept');
  assert.equal(m.pool.left(T), cap - 1);
  checkInvariants(m);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('a chess still in temp at the next deadline is sold back: its pool copy returns', () => {
  let T = null;
  const { h, m, ps, audit, arm } = setup({ seed: 1502, grants: (ctx) => { ctx.grantChess(T); } });
  T = plainChess(m, ps);
  const cap = m.pool.cap(T);
  arm();
  h.toPrep(2);
  assert.ok(ps.temp.some((p) => p && p.id === T));
  m.handle('p_1', { t: 'g.ready', ready: true });
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(ps.tempEmpty);
  assert.equal(m.pool.left(T), cap, 'copy back in the shared pool');
  checkInvariants(m);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('<休整期结束时> grants after Ready overflow into temp and are kept for the next prep (never wiped unseen)', () => {
  const { h, m, ps, audit, arm } = setup({ seed: 1503, hook: 'onPrepEnd' });
  arm();
  // both players ready with empty overflow stash → the prep ends → onPrepEnd grants overflow into p_0's stash
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  assert.deepEqual(m.handle('p_1', { t: 'g.ready', ready: true }), { ok: true });
  h.run(() => m.phase !== PHASE.PREP);
  assert.equal(ps.tempPieces().length, 2, 'the prep-end grants are in stash');
  const uids = ps.tempPieces().map((p) => p.uid).sort();
  assert.ok(ps.tempPieces().every((p) => ps.tempDue(p) === ps.prepsEnded), 'due at the next prep');
  h.toPrep(2);
  assert.deepEqual(ps.tempPieces().map((p) => p.uid).sort(), uids, 'kept through COMBAT, SETTLE and the round start');
  assert.equal(ps.privateView().canReady, false);
  // left alone they expire at this prep's deadline
  m.handle('p_1', { t: 'g.ready', ready: true });
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(ps.tempEmpty);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('an overflow while ready waits for the next prep; un-readying makes it due at this prep', () => {
  for (const unready of [false, true]) {
    const { h, m, ps, audit } = setup({ seed: 1504 });
    assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
    // a passive gain while p_0 is ready (a teammate's effect, a delayed grant …)
    const got = ps.acquireItem(GRANTS[0], { source: 'test' });
    assert.equal(ps.find(got.uid).area, 'temp');
    assert.equal(ps.tempDue(got), ps.prepsEnded + 1, 'the player could not act on it any more: due at the next prep');
    if (unready) {
      assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: false }), { ok: true });
      assert.equal(ps.tempDue(got), ps.prepsEnded, 'un-ready: it can be handled now, so it is due at this prep');
    }
    m.handle('p_1', { t: 'g.ready', ready: true });
    // still ready: everybody is, so the prep ends at once; un-readied: the deadline ends it
    if (unready) h.sched.advance(m.deadline - h.sched.now() + 1);
    else h.run(() => m.phase !== PHASE.PREP);
    assert.notEqual(m.phase, PHASE.PREP);
    if (unready) assert.ok(!ps.find(got.uid), 'resolved at this deadline');
    else assert.equal(ps.find(got.uid)?.area, 'temp', 'kept for the next prep');
    checkInvariants(m);
    assert.deepEqual(audit.violations, [], `${unready}:\n${audit.violations.join('\n')}`);
    m.dispose();
  }
});

test('an overflow during the prep before Ready expires at that prep\'s deadline (and is due now)', () => {
  const { h, m, ps, audit } = setup({ seed: 1505 });
  const got = ps.acquireItem(GRANTS[1], { source: 'test' });
  assert.equal(ps.find(got.uid).area, 'temp');
  assert.equal(ps.tempDue(got), ps.prepsEnded);
  m.handle('p_1', { t: 'g.ready', ready: true });
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(!ps.find(got.uid) && ps.tempEmpty);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('the rule auditor flags a temp piece kept past its prep deadline (engine regression guard)', () => {
  const { h, m, ps, audit } = setup({ seed: 1506 });
  ps.resolveTemp = () => {}; // simulated engine bug: the deadline never resolves temp
  ps.acquireItem(GRANTS[1], { source: 'test' });
  m.handle('p_1', { t: 'g.ready', ready: true });
  h.sched.advance(m.deadline - h.sched.now() + 1);
  assert.notEqual(m.phase, PHASE.PREP);
  assert.ok(audit.violations.some((v) => /p_0: temp piece .* survived its prep end/.test(v)), audit.violations.join('\n'));
  assert.ok(!audit.violations.some((v) => v.includes('p_1')));
  m.dispose();
});

test('a bot clears the temp contents it finds at the start of its prep and readies before the deadline', () => {
  const reg = registerBuiltins(new MetaRegistry(), DATA);
  let armed = true;
  reg.global('temp_test', {
    onBattleResult(ctx) {
      if (!armed || ctx.playerId !== 'ai_0') return;
      armed = false;
      for (let i = 0; i < 12; i++) ctx.grantItem(PLAIN[i % PLAIN.length]);
    },
  });
  // two humans: the prep stays timed (a single human is untimed, Match.soloUntimed — user playtest #4 item 3)
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 2, bots: 1, seed: 1507, fake: true, registry: reg }).start();
  const audit = attachAudit(h.m);
  const m = h.m;
  h.toPrep(2);
  const bot = h.ps('ai_0');
  assert.ok(!bot.tempEmpty, 'the bot starts its prep with an overflow');
  const deadline = m.deadline;
  assert.ok(h.run(() => bot.ready || m.phase !== PHASE.PREP));
  assert.ok(bot.ready && h.sched.now() < deadline, 'ready before the deadline');
  assert.ok(bot.tempEmpty);
  checkInvariants(m);
  h.drive(() => m.phase === PHASE.COMBAT && m.round === 2);
  assert.deepEqual(audit.violations, [], audit.violations.join('\n'));
  m.dispose();
});

test('all three versions place purchased/acquired items in top-5 temp[0..4]; 4/5 allow Ready, >=6 hard-blocks Ready until <=5', () => {
  for (const versionId of ['act2autochess', 'act2autochess@V2_1', 'act3autochess@V3_1']) {
    const vData = getVersionData(versionId);
    const items = Object.values(vData.items)
      .filter((i) => i.itemType === 'EQUIP' && !i.isGolden && i.kind === 'passive' && !i.packId)
      .map((i) => i.itemId ?? i.id).filter(Boolean).slice(0, 7);
    assert.ok(items.length >= 6, `${versionId}: need 6 distinct plain items`);
    const band = vData.bands.band_bldsk ? 'band_bldsk' : Object.keys(vData.bands)[0];
    const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 1510, data: vData }).start().toPrep(1, { band });
    const m = h.m;
    const ps = h.ps('p_0');
    ps.funds = 100;
    assert.equal(ps.equipHand, true, `${versionId}: equipHand enabled uniformly`);
    for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
    ps.board.clear();
    ps.hand.fill(null);
    ps.temp.fill(null);
    ps.recompute();

    // 4 items bought from shop land in temp[0..4], hand stays empty of items, Ready succeeds
    for (let i = 0; i < 4; i++) {
      ps.shop.slots[0] = { kind: 'item', id: items[i], basePrice: 1, sold: false };
      assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true }, `${versionId}: buy #${i + 1}`);
    }
    assert.equal(ps.hand.some((p) => p?.kind === 'item'), false, `${versionId}: no item placed in character hand`);
    assert.equal(ps.temp.slice(0, GEO.TEMP_SIZE).filter(Boolean).length, 4);
    assert.equal(ps.privateView().stashCount, 0);
    assert.equal(ps.privateView().canReady, true, `${versionId}: 4 items allow Ready`);
    // item rearrangement inside temp[0..4] works, moving item to character hand is rejected
    const firstItem = ps.temp.find(Boolean);
    const freeIdx = ps.temp.slice(0, GEO.TEMP_SIZE).findIndex((x) => x == null);
    assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: firstItem.uid, to: { area: 'temp', idx: freeIdx } }), { ok: true });
    assert.equal(m.handle('p_0', { t: 'g.move', uid: firstItem.uid, to: { area: 'hand', idx: 0 } }).error, ERR.BAD_TILE);
    assert.deepEqual(ps.setReady(true), { ok: true });
    assert.deepEqual(ps.setReady(false), { ok: true });

    // Buying the 5th item still lands in temp[0..4]; Ready STILL succeeds directly (no overflow!)
    ps.shop.slots[0] = { kind: 'item', id: items[4], basePrice: 1, sold: false };
    assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true }, `${versionId}: buy 5th item`);
    assert.equal(ps.temp.slice(0, GEO.TEMP_SIZE).filter(Boolean).length, 5);
    assert.equal(ps.privateView().stashCount, 0);
    assert.equal(ps.privateView().canReady, true, `${versionId}: 5 items allow Ready directly`);
    assert.deepEqual(ps.setReady(true), { ok: true });
    assert.deepEqual(ps.setReady(false), { ok: true });

    // Buying a 6th item is refused by shop (HAND_FULL); forced acquireItem overflows to temp[5] and hard-blocks Ready
    ps.shop.slots[0] = { kind: 'item', id: items[5], basePrice: 1, sold: false };
    assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { error: ERR.HAND_FULL }, `${versionId}: 6th shop item refused`);
    const extra = ps.acquireItem(items[5], { source: 'test' });
    assert.equal(ps.find(extra.uid).idx, GEO.TEMP_SIZE, `${versionId}: 6th item waits in overflow temp[5]`);
    assert.equal(ps.privateView().stashCount, 1);
    assert.equal(ps.privateView().stashItems, 1);
    assert.equal(ps.privateView().canReady, false, `${versionId}: 6 items hard-block Ready`);
    assert.deepEqual(ps.setReady(true), { error: ERR.TEMP_NOT_EMPTY }, `${versionId}: g.ready refused at 6 items`);

    // Removing 1 item from temp[0..4] (equip or destroy) pulls the 6th item into temp[0..4] and restores Ready
    assert.deepEqual(m.handle('p_0', { t: 'g.destroy', uid: ps.temp[0].uid }), { ok: true });
    assert.equal(ps.find(extra.uid).area, 'temp');
    assert.ok(ps.find(extra.uid).idx < GEO.TEMP_SIZE, `${versionId}: 6th item promoted to temp[0..4]`);
    assert.equal(ps.privateView().stashCount, 0);
    assert.equal(ps.privateView().canReady, true, `${versionId}: back to 5 items allows Ready`);
    assert.deepEqual(ps.setReady(true), { ok: true });
    checkInvariants(m);
    m.dispose();
  }
});
