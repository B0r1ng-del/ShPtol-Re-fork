// test/pack-runtime-matrix.test.js — Cross-version content pack runtime matrix & regression guards.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { loadData, versionDataDir, getData, setData, resetData } from '../server/data.js';
import { DataSource } from '../server/sim/simdata.js';
import { Battle } from '../server/sim/Battle.js';
import { buildBattleSpec, createBattleFromSpec } from '../server/sim/spec.js';
import { Match } from '../server/match/Match.js';
import { extractPackCatalog, overlayPackData, filterRawData } from '../shared/packData.js';
import { coreBondIds, setGameData, gameData, withGameData, itemRecord, garrisonRecord } from '../server/sim/content/support/index.js';
import { officialKitKey } from '../server/sim/content/index.js';
import { KITS } from '../server/sim/content/kits/index.js';
import { makeBattle, chessRec, enemyRec } from './helpers/battleHarness.js';

const quiet = { warn() {}, info() {}, error() {}, debug() {} };
const V311_ID = 'act3autochess@V3_1_1';
const defaultData = getData();
const catalog = extractPackCatalog(defaultData);
const v311Raw = loadData(versionDataDir(V311_ID), { log: quiet });

const PACKS = ['packRhine', 'packKazdel', 'packRem', 'packDong', 'packUrsus'];

function buildPackData(raw, packsObj) {
  return filterRawData(packsObj, overlayPackData(packsObj, raw, catalog));
}

describe('pack runtime matrix & cross-version guards', () => {
  test('(a) Battle passed a DataSource stores ds.raw in battle.gameData', () => {
    const ds = new DataSource(v311Raw, null);
    const b = new Battle({ data: ds, seed: 1, stageId: Object.keys(v311Raw.stages)[0], quiet: true });
    assert.equal(b.gameData, ds.raw, 'battle.gameData must unwrap DataSource.raw');
    assert.equal(b.gameData.config?.version?.id, V311_ID);
  });

  test('(b) Match.ds wraps gd.raw (including items/garrisons) and buildBattleSpec omits/includes dataPacks correctly', () => {
    const noop = () => {};
    const mOff = new Match({
      mode: 'solo', modeId: 'mode_single_funny', difficulty: 'FUNNY',
      seats: [{ seat: 0, playerId: 'p1', name: 'P1', isBot: false }],
      data: v311Raw, seed: 101, mods: {}, log: quiet,
      send: noop, broadcast: noop, onEnd: noop,
    });
    assert.equal(mOff.ds.raw.chess, mOff.gd.raw.chess);
    assert.equal(mOff.ds.raw.bonds, mOff.gd.raw.bonds);
    assert.equal(mOff.ds.raw.items, mOff.gd.raw.items);
    assert.equal(mOff.ds.raw.garrisons, mOff.gd.raw.garrisons);
    mOff.dispose();

    // Regression: childHost holds un-overlaid v311Raw in server/data.js while Match.ds holds overlaid data
    const mods = { packDong: true, packUrsus: true };
    const ov = buildPackData(v311Raw, mods);
    setData(v311Raw);
    try {
      const mOn = new Match({
        mode: 'solo', modeId: 'mode_single_funny', difficulty: 'FUNNY',
        seats: [{ seat: 0, playerId: 'p1', name: 'P1', isBot: false }],
        data: ov, seed: 102, mods, log: quiet,
        send: noop, broadcast: noop, onEnd: noop,
      });
      const b = new Battle({ data: mOn.ds, stageId: Object.keys(v311Raw.stages)[0], seed: 1, quiet: true });
      withGameData(b.gameData, () => {
        assert.ok(itemRecord('chess_item_9_01_e_a'), 'Battle sees pack item via DataSource.raw');
        assert.ok(garrisonRecord('garrison_980_a'), 'Battle sees pack garrison via DataSource.raw');
      });
      mOn.dispose();
    } finally {
      resetData();
    }

    const specOff = buildBattleSpec({
      battleId: 'b1', fieldId: 'f1', round: 1, kind: 'normal', seed: 1,
      stageId: Object.keys(v311Raw.stages)[0], players: [], dataPacks: {},
    });
    assert.equal('dataPacks' in specOff, false, 'empty dataPacks must be omitted');

    const specOn = buildBattleSpec({
      battleId: 'b2', fieldId: 'f2', round: 1, kind: 'normal', seed: 1,
      stageId: Object.keys(v311Raw.stages)[0], players: [],
      dataPacks: { packKazdel: true, packRhine: false },
    });
    assert.deepEqual(specOn.dataPacks, { packKazdel: true });
  });

  test('(c) V3.1.1 + each pack spawns deployed Mod operators without vanishing or errors', () => {
    const stageId = Object.keys(v311Raw.stages)[0];
    const stage = v311Raw.stages[stageId];
    const deployTiles = [];
    for (let r = 0; r < (stage.height ?? 10); r++) {
      for (let c = 0; c < (stage.width ?? 10); c++) {
        const t = stage.tiles?.[r]?.[c];
        if (t && (t.buildable === 'MELEE' || t.buildable === 'ALL' || t.buildable === 'RANGED')) {
          deployTiles.push({ row: r, col: c, h: t.buildable });
        }
      }
    }
    const meleeTiles = deployTiles.filter((t) => t.h === 'MELEE' || t.h === 'ALL');
    const rangedTiles = deployTiles.filter((t) => t.h === 'RANGED' || t.h === 'ALL');

    for (const pk of PACKS) {
      const mods = { [pk]: true };
      const ov = buildPackData(v311Raw, mods);
      const packOps = Object.values(ov.chess).filter((c) => !c.isGolden && (c.packId === pk || (Array.isArray(c.packBonds) && c.packBonds.length > 0))).slice(0, 4);
      assert.ok(packOps.length > 0, `${pk} must expose at least one operator on V3.1.1`);

      const units = packOps.map((c, idx) => {
        const tile = (c.position === 'RANGED' ? rangedTiles : meleeTiles)[idx % Math.max(1, (c.position === 'RANGED' ? rangedTiles : meleeTiles).length)] ?? { row: 4, col: 4 + idx };
        return { uid: 100 + idx, defId: c.chessId, chessId: c.chessId, row: tile.row, col: tile.col, dir: 'RIGHT', skillIndex: 0 };
      });
      const spec = buildBattleSpec({
        battleId: `test-${pk}`, fieldId: `f-${pk}`, round: 1, kind: 'normal', seed: 42,
        stageId, dataPacks: mods,
        players: [{ playerId: 'p1', name: 'P1', ownerId: 'p1', units, bonds: {} }],
      });
      const b = createBattleFromSpec(spec, new DataSource(ov, null), { quiet: true, recordEvents: false });
      b.start();
      const spawned = b.allyUnits.filter((u) => u.kind === 'op');
      assert.equal(spawned.length, units.length, `${pk}: all ${units.length} deployed operators must spawn (got ${spawned.length})`);
    }
  });

  test('(d) coreBondIds does not leak stale cache across different gameData objects', () => {
    const prev = gameData();
    try {
      setGameData({ bonds: { a: { isCore: true }, b: { isCore: false } } });
      assert.deepEqual([...coreBondIds()], ['a']);
      setGameData({ bonds: { c: { isCore: true }, a: { isCore: false } } });
      assert.deepEqual([...coreBondIds()], ['c']);
    } finally {
      setGameData(prev === defaultData ? null : prev);
    }
  });

  test('(e) all 4 Dong / Ursus items (9_01..9_04) load and trigger on default and V3.1.1', () => {
    const ids = ['chess_item_9_01_e_a', 'chess_item_9_02_e_a', 'chess_item_9_03_e_a', 'chess_item_9_04_e_a'];
    for (const [label, data] of [['default', defaultData], ['v311+packs', buildPackData(v311Raw, { packDong: true, packUrsus: true })]]) {
      for (const id of ids) {
        assert.ok(data.items[id], `${label}: missing ${id}`);
      }
      const defs = {
        chess: {
          dongOp: chessRec({ id: 'dongOp', bonds: ['dongShip'], skill: { spCost: 1, initSp: 1, duration: 5, spType: 'INCREASE_WITH_TIME', skillType: 'AUTO' } }),
          ursusOp: chessRec({ id: 'ursusOp', bonds: ['ursusShip'], stats: { maxHp: 2000, atk: 500, def: 100 } }),
          ursusAlly: chessRec({ id: 'ursusAlly', bonds: ['ursusShip'] }),
        },
        enemies: { e1: enemyRec({ key: 'e1', hp: 50000, def: 2000, res: 0, speed: 0 }) },
      };
      const merged = {
        ...data,
        chess: { ...data.chess, ...defs.chess },
        enemies: { ...data.enemies, ...defs.enemies },
      };
      const h = makeBattle({
        data: new DataSource(merged, null),
        units: [
          { chessId: 'dongOp', row: 10, col: 4, items: ['chess_item_9_01_e_a', 'chess_item_9_02_e_a'] },
          { chessId: 'ursusOp', row: 10, col: 5, items: ['chess_item_9_03_e_a', 'chess_item_9_04_e_a'] },
          { chessId: 'ursusAlly', row: 10, col: 6 },
        ],
        enemies: [{ key: 'e1', pos: [10, 5] }],
        bonds: { dongShip: { count: 3, active: true, tier: 1, layers: 0 }, ursusShip: { count: 3, active: true, tier: 1, layers: 0 } },
        autoFinish: false,
      });
      const uUrsus = h.unit('ursusOp');
      const uDong = h.unit('dongOp');
      assert.ok(uUrsus && uDong, `${label}: operators spawned`);
      h.b.loseHp(uUrsus, 500);
      const hpBefore = uUrsus.hp;
      let sawWeakness = false;
      h.b.on('damaged', (c) => { if (c.source === uDong && c.dmg?.type === 'arts') sawWeakness = true; });
      const hpDongBefore = uDong.hp;
      h.step(120); // 6s: triggers 9_04 roar poll, 9_01 skillStart, 9_02 hit retype, and 9_03 5s regen
      const roarBuff = uUrsus.buffs?.find((bf) => String(bf.key).includes('roar'));
      assert.ok(roarBuff, `${label}: 9_04 roar buff should activate with another Ursus ally`);
      assert.ok(uUrsus.hp > hpBefore, `${label}: 9_03 regen should heal after 5s (${hpBefore} -> ${uUrsus.hp})`);
      assert.ok(uDong.hp < hpDongBefore || uDong.buffs?.some((bf) => String(bf.key).includes('maskAtk')), `${label}: 9_01 should trigger on skillStart`);
      assert.equal(sawWeakness, true, `${label}: 9_02 weakness retype should trigger on hit`);
    }
  });

  test('(f) vanilla V3.1.1 怒潮凛冬 without packUrsus does NOT get garrison_980 bonus rider; with packUrsus she does', () => {
    const offRec = Object.values(v311Raw.chess).find((c) => c.charId === 'char_1051_headb2' && !c.isGolden);
    const onData = buildPackData(v311Raw, { packUrsus: true });
    const onRec = Object.values(onData.chess).find((c) => c.charId === 'char_1051_headb2' && !c.isGolden);
    assert.ok(offRec && onRec, '怒潮凛冬 exists in V3.1.1');
    assert.ok(Array.isArray(onRec.garrisonIds) && onRec.garrisonIds.some((id) => /garrison_980_[ab]$/.test(id)), 'packUrsus adds garrison_980');

    const runHit = (data, rec) => {
      const merged = { ...data, enemies: { ...data.enemies, e1: enemyRec({ key: 'e1', hp: 50000, speed: 0 }) } };
      const h = makeBattle({
        data: new DataSource(merged, null),
        units: [{ chessId: rec.chessId, row: 10, col: 4 }],
        enemies: [{ key: 'e1', pos: [10, 5] }],
        autoFinish: false,
      });
      const events = [];
      h.b.on('damaged', (c) => events.push(c));
      h.step(1);
      const op = h.b.allyUnits[0];
      const en = h.b.enemies[0];
      assert.ok(op && en, 'op and enemy present on field');
      h.b.dealDamage(op, en, { amount: 100, type: 'phys', isAttack: true });
      return events.some((e) => Array.isArray(e.dmg?.tags) && e.dmg.tags.includes('headb2Rider'));
    };

    assert.equal(runHit(v311Raw, offRec), false, 'packUrsus OFF: no garrison_980 rider');
    assert.equal(runHit(onData, onRec), true, 'packUrsus ON: garrison_980 rider fires');
  });

  test('(g) V3.1.1 officialKitKey resolves native operators and merged Rhine/Kazdel operators properly', () => {
    const ovAll = buildPackData(v311Raw, { packRhine: true, packKazdel: true, packRem: true, packDong: true, packUrsus: true });
    assert.ok(KITS.chess_char_5_99_a, 'veen kit must load without syntax errors');
    const c421 = ovAll.chess.chess_char_4_21_a;
    assert.equal(officialKitKey({ id: c421.chessId, baseId: c421.chessId, charId: c421.charId, tier: c421.tier, raw: c421 }, ovAll), 'char_4088_hodrer');
    const c516 = ovAll.chess.chess_char_5_16_a;
    assert.equal(officialKitKey({ id: c516.chessId, baseId: c516.chessId, charId: c516.charId, tier: c516.tier, raw: c516 }, ovAll), 'chess_char_5_06_a');
    for (const [cid, expected] of [
      ['char_135_halo', 'char_135_halo'],
      ['char_416_zumama', 'char_416_zumama'],
      ['char_4224_turdus', 'chess_char_5_98_a'],
      ['char_219_meteo', 'char_219_meteo'],
    ]) {
      const rec = Object.values(ovAll.chess).find((c) => c.charId === cid && !c.isGolden);
      assert.ok(rec, `${cid} exists`);
      assert.equal(officialKitKey({ id: rec.chessId, baseId: rec.chessId, charId: rec.charId, tier: rec.tier, raw: rec }, ovAll), expected);
    }
  });
});
