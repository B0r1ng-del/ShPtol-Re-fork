// Player report after the public 0.1.0 release (relayed, untested by the user): "奥术盟约不生效".
// The bond works in battle (test/sim/feedback1b-arcane.test.js). The report was about the old fixed list: 标准模拟 (FUNNY)
// used to carry modeDataDict's inactiveBondIdList (拉特兰 阿戈尔 卡西米尔 灵巧 奇迹 投资人 突袭 独行 绝技), so a bond the mode
// never activated could still have members on the board — the card chip read "奥术 0/2 未激活" while three 奥术 operators
// stood there, and the popup said the same. The client answers that with gameLogic modeOffBonds over
// config.modes[modeId].inactiveBondIds: such a bond is marked 本局禁用 on the cards / chips / shop tags / popup, and
// since 0.1.3 the view lists it (`off: true`) so the strip can draw the grey disc (never in ps.bonds).
//
// The data no longer triggers it. 官方 modeDataDict 10443 (the current table) ships an EMPTY inactiveBondIdList for every
// 普通 mode — "ordinary modes draw these totals randomly; practice keeps fixed exclusions" — so 标准 switches off no bond
// and 奥术 activates like any other (the maintainer's 2026-11-25 decision, tools/build-data.mjs near inactiveBondIds).
// These tests therefore split in two: the REAL data must switch nothing off, and the MARKING path is still exercised —
// over a synthetic mode record, so the grey disc / struck tag / popup note keep their coverage if a mode ever lists one.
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
const { BondChips } = await import('../../public/js/ui/detailPanel.js');
const { ChessCard } = await import('../../public/js/ui/shopBar.js');
const { BondPopup, BondStrip } = await import('../../public/js/ui/bondStrip.js');
const { data, getMode, getConfig } = await import('../../public/js/data.js');
const { DATA, makeMatch, give, legalTileFor } = await import('../match/harness.js');
const { tileKey } = await import('../../server/match/board.js');

await data.loadAll('chess', 'bonds', 'assets', 'config');

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  if (typeof v.type === 'function' && !v.props?.children) return;
  yield* walk(v.props?.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const textOf = (v) => [...walk(v)].flatMap((n) => (Array.isArray(n.props?.children) ? n.props.children : [n.props?.children])).filter((x) => typeof x === 'string' || typeof x === 'number').join('');
const chipOf = (vnode, bondId) => [...walk(vnode)].find((v) => v.props?.['data-bond'] === bondId);

// The marking path's fixture: a mode record shaped like config.json's modes[modeId]. Never data — only what the UI
// must do IF a mode lists bonds (the official 10443 table lists none for 普通 modes).
const SYNTHETIC_OFF = ['lateranoShip', 'egirShip', 'kazimierzShip', 'skillfulShip', 'arcaneShip', 'miraShip', 'investShip', 'raidShip', 'soloShip', 'suntShip'];
const syntheticMode = { inactiveBondIds: SYNTHETIC_OFF };

test('modeOffBonds: the real data switches no bond off in any mode; a mode that lists bonds still reads through', () => {
  // 官方 10443 ships an empty inactiveBondIdList for every 普通 mode (maintainer 2026-11-25), so nothing is 本局禁用.
  for (const id of Object.keys(getConfig().modes)) assert.equal(modeOffBonds(getMode(id)).size, 0, id);
  // The reader itself still works — that is what the marking tests below drive.
  assert.deepEqual([...modeOffBonds(syntheticMode)].sort(), [...SYNTHETIC_OFF].sort(), 'a mode that lists bonds');
  assert.equal(modeOffBonds({ inactiveBondIds: [] }).size, 0, 'a mode that lists none');
  assert.equal(modeOffBonds(null).size, 0);
  assert.equal(modeOffBonds(syntheticMode, { noBondBan: true }).size, 0, '关闭盟约禁用 empties it');
  assert.equal(modeOffBonds({ inactiveBondIds: 'nope' }).size, 0, 'a malformed field: nothing');
});

test('a real 标准 match: 奥术 operators activate the bond (官方 10443 switches nothing off) and the chips stay normal', () => {
  const h = makeMatch({ mode: 'solo', difficulty: 'FUNNY', humans: 1, seed: 7 }).start();
  h.toPrep(1);
  const m = h.m, ps = h.ps('p_0');
  const members = DATA.bonds.arcaneShip.visibleMembers.filter((id) => m.pool.has(id) && !m.bannedChess.includes(id));
  assert.ok(members.length >= 3, 'members kept in the pool by their other bond');
  ps.board.clear();
  const used = new Set();
  for (const id of members.slice(0, 3)) { const t = legalTileFor(m, ps, id, used); used.add(tileKey(t[0], t[1])); give(m, ps, id, 'board', t); }
  ps.recompute();
  // 官方 10443: 标准 lists no inactive bond, so 奥术 counts and activates like any other bond.
  assert.deepEqual(ps.bonds.arcaneShip, { count: 3, active: true, tier: 2, layers: 0 }, 'the mode activates 奥术');
  const priv = ps.privateView();
  const arc = priv.bonds.find((b) => b.bondId === 'arcaneShip');
  assert.ok(arc && !arc.off, 'no grey 本局禁用 disc');
  assert.equal(priv.bonds.filter((b) => b.off).length, 0, 'nothing in this match is 本局禁用');
  // the marking path still works: a mode that DOES list 奥术 greys it out on the same view
  const synth = modeOffBonds({ inactiveBondIds: ['arcaneShip'] });
  assert.ok(synth.has('arcaneShip'));
  const off = modeOffBonds(getMode(m.modeId));
  assert.equal(off.size, 0, 'the real mode switches nothing off');
  // the real match's chip is a normal active one — no 本局禁用 title, no grey class
  const live = chipOf(BondChips({ bondIds: DATA.chess[members[0]].bonds, bonds: priv.bonds, off }), 'arcaneShip');
  assert.ok(!hasClass(live, 'is-off'), 'not greyed in the real mode');
  assert.ok(hasClass(live, 'is-active'), 'active, like any bond');
  assert.doesNotMatch(textOf(live), /本局禁用/);
  // the operator's enabled bond (精准) keeps its normal chip too
  const preci = chipOf(BondChips({ bondIds: DATA.chess[members[0]].bonds, bonds: priv.bonds, off }), 'preciShip');
  assert.ok(!hasClass(preci, 'is-off'));
  // …while a mode that DOES list 奥术 still greys the very same chip: that path keeps its coverage
  const greyed = chipOf(BondChips({ bondIds: DATA.chess[members[0]].bonds, bonds: priv.bonds, off: synth }), 'arcaneShip');
  assert.ok(hasClass(greyed, 'is-off') && !hasClass(greyed, 'is-active'));
  assert.equal(greyed.props.title, '奥术：本局禁用（该盟约不会激活）');
  assert.match(textOf(greyed), /本局禁用/);
  assert.ok(![...walk(greyed)].some((v) => hasClass(v, 'dbond__count')), 'no member count');
  m.dispose();
});

test('shop / reward card: a mode-disabled bond tag is struck through with the 本局禁用 title; others unchanged', () => {
  const id = 'chess_char_1_17_a'; // 深靛: 奥术 / 精准
  const slot = { kind: 'chess', id, price: 1, basePrice: 1 };
  const tags = (offBonds) => [...walk(ChessCard({ slot, idx: 0, priv: { funds: 9, hand: [], board: [], temp: [] }, onBuy() {}, onDetail() {}, offBonds }))].filter((v) => hasClass(v, 'scard__bond'));
  // the real data lists no inactive bond, so both tags render normally in 标准
  const real = tags(modeOffBonds(getMode('mode_single_funny')));
  assert.equal(real.length, 2);
  assert.ok(real.every((v) => !hasClass(v, 'is-off')), '官方 10443: nothing struck');
  // a mode that lists 奥术 still strikes that one tag and leaves 精准 alone
  const on = tags(new Set(['arcaneShip']));
  assert.equal(on.length, 2);
  assert.ok(hasClass(on[0], 'is-off'), '奥术 struck');
  assert.equal(on[0].props.title, '奥术：本局禁用（该盟约不会激活）');
  assert.ok(!hasClass(on[1], 'is-off'), '精准 enabled');
  assert.ok(tags(modeOffBonds(getMode('mode_single_normal'))).every((v) => !hasClass(v, 'is-off')), '险境: nothing off');
  assert.ok(tags(null).every((v) => !hasClass(v, 'is-off')), 'no set: as before');
});

test('bond popup: 本局禁用 instead of 未激活, a note, and no misleading member count or 当前效果 numbers', () => {
  const pop = BondPopup({ bondId: 'arcaneShip', entry: null, priv: { board: [], hand: [] }, onClose() {}, off: true });
  const text = textOf(pop);
  assert.match(text, /本局禁用/);
  assert.match(text, /本模式下该盟约不会激活/);
  assert.doesNotMatch(text, /在场/);
  // the 当前效果 block ("提升20% … 68%") would promise an effect the mode never gives; the bond text (盟约效果) stays
  assert.doesNotMatch(text, /当前效果/);
  assert.ok(![...walk(pop)].some((v) => hasClass(v, 'bpop__sec--now')), 'no current-effect section');
  assert.match(text, /盟约效果/);
  const plain = textOf(BondPopup({ bondId: 'arcaneShip', entry: null, priv: { board: [], hand: [] }, onClose() {} }));
  assert.match(plain, /未激活/);
  assert.match(plain, /在场/);
  assert.match(plain, /当前效果/, 'an enabled bond keeps its current-effect block');
});

test('the game screen hands the mode-disabled set to the shop bar, the detail card and the bond popup', () => {
  const src = read('public/js/screens/game.js');
  // Mod 开关 关闭盟约禁用 (m.public.mods.noBondBan) is passed with the mode record: with it on the set is empty, so
  // nothing is greyed as 本局禁用 even though config.json still lists the mode's own inactiveBondIds.
  assert.match(src, /const offBonds = modeOffBonds\(getMode\(pub\?\.modeId\), pub\?\.mods\)/);
  assert.match(src, /<\$\{ShopBar\}[\s\S]*?offBonds=\$\{offBonds\}/);
  assert.match(src, /<\$\{DetailPanel\}[\s\S]*?offBonds=\$\{offBonds\}/);
  assert.match(src, /<\$\{BondPopup\}[\s\S]*?off=\$\{offBonds\.has\(bondPop\.bondId\)\}/);
});

test('the bond popup closes on outside presses, while its own region and toggle triggers handle themselves', () => {
  const src = read('public/js/screens/game.js');
  assert.match(src, /const screen = hudElRef\.current\?\.parentElement/);
  assert.match(src, /if \(!live\.current\.bondOpen \|\| e\.target\?\.closest\?\.\('\.bpop, \.bslot, \.dbond'\)\) return;\s+setBondOpen\(null\)/);
  assert.match(src, /screen\.addEventListener\('pointerdown', onDown, true\)/);
  assert.match(src, /screen\.removeEventListener\('pointerdown', onDown, true\)/);
});

test('hidden-layer bonds show activation and tiers without a stack badge or layer count', () => {
  for (const bondId of ['maniShip', 'emptyShip', 'soloShip', 'suntShip']) {
    const entry = { bondId, active: true, count: 2, tier: 1, layers: 99 };
    const pop = BondPopup({ bondId, entry, priv: { board: [], hand: [] }, onClose() {} });
    assert.match(textOf(pop), /层数不显示/);
    assert.doesNotMatch(textOf(pop), /99|99 层/);
    const strip = BondStrip({ bonds: [entry], onOpen() {} });
    const disc = [...walk(strip)].find((v) => v.props?.name === DATA.bonds[bondId].name);
    assert.ok(disc);
    assert.equal(disc.props.layers, undefined);
    assert.equal(disc.props.active, true);
    assert.equal(disc.props.tier, 1);
  }
  const disc = [...walk(BondStrip({ bonds: [{ bondId: 'yanShip', active: true, layers: 12 }], onOpen() {} }))]
    .find((v) => v.props?.name === DATA.bonds.yanShip.name);
  assert.equal(disc.props.layers, 12, 'stacking bonds keep their badge');
});

test('in-match bond strip hides disabled (off) bonds completely', () => {
  const mixed = BondStrip({
    bonds: [
      { bondId: 'arcaneShip', count: 2, active: false, off: true },
      { bondId: 'yanShip', count: 3, active: true, tier: 1, layers: 8 },
    ],
    onOpen() {},
  });
  assert.equal([...walk(mixed)].some((v) => v.props?.['data-off'] === '1'), false, 'off bond disc must not render');
  assert.doesNotMatch(textOf(mixed), /本局禁用/);
  assert.equal([...walk(mixed)].some((v) => v.props?.['data-bond'] === 'yanShip'), true, 'enabled bonds stay');

  const onlyOff = BondStrip({
    bonds: [{ bondId: 'arcaneShip', count: 2, active: false, off: true }],
    onOpen() {},
  });
  assert.equal(onlyOff.props?.['data-empty'], '1', 'only off bonds renders empty strip');
});
