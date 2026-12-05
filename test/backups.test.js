// test/backups.test.js — the data of 补位 (stand-ins) and 自选 (DIY slots): chess.json `backup` and data/backups.json
// (docs/DATA.md §18; tools/build-data.mjs buildBackups; shared/standIn.js, shared/diy.js). These tests pin the data the
// gameplay reads: the 133 base chess and their types, the 17 stand-in characters and their forms, every NORMAL chess
// resolving to its stand-in, the 4 DIY slots, the legal picks (the 64 owned 6★ with their forms and summons, the
// prototypes and their locked selections) and the faction bonds.
// With the official-data cache (.cache/gamedata) the backup fields, the stand-in numbers and the bond derivation are
// re-derived from the raw tables.
// Run: node --test test/backups.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { standInRecord, composeUnitRecord, unitForm, statusKey, IDENTITY_FIELDS } from '../shared/standIn.js';
import { diyRecordOf, lockedSelection } from '../shared/diy.js';
import { composeStats, composeTalents, resolveLoadout, loadoutRecord, normalizeChess } from '../server/sim/simdata.js';
import { FORK_DIY_SLOT_IDS } from '../tools/fork-overrides.mjs';
import { applyForkExtra6Act, FORK_DELETED_CHARS } from '../tools/fork-extra6.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const CACHE = join(ROOT, '.cache', 'gamedata');
const HAS_CACHE = ['activity_table', 'character_table', 'skill_table', 'battle_equip_table'].every((f) => existsSync(join(CACHE, 'excel', `${f}.json`)));
const load = (name) => JSON.parse(readFileSync(join(DATA, `${name}.json`), 'utf8'));
const chess = load('chess');
const backups = load('backups');
const bonds = load('bonds');
const config = load('config');
const raw = (f) => JSON.parse(readFileSync(join(CACHE, 'excel', `${f}.json`), 'utf8'));

const all = Object.values(chess);
const base = all.filter((c) => !c.isGolden);
const ofType = (t) => base.filter((c) => c.chessType === t);
const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);
const ELITES = ['char_608_acpion', 'char_609_acguad', 'char_610_acfend', 'char_611_acnipe', 'char_612_accast', 'char_613_acmedc', 'char_614_acsupo', 'char_615_acspec', 'char_617_sharp2'];
const RESERVES = ['char_600_cpione', 'char_601_cguard', 'char_602_cdfend', 'char_603_csnipe', 'char_604_ccast', 'char_605_cmedic', 'char_606_csuppo', 'char_607_cspec'];

test('chess: 174 base chess — 109 PRESET / 55 NORMAL / 10 DIY — and every record keeps the five official backup fields', () => {
  assert.equal(base.length, 174);
  // 4 official DIY slots + the fork's 6 extra ones (二.8, 5 per tier): tools/fork-overrides.mjs applyForkChess
  // tier 6 gained one PRESET: 丰川祥子 (六.C, tools/fork-extra6.mjs) — 结城理 was DELETED on 2026-10-29 (六.C), so
  // the packExtra6 pair contributes one row now, not one per tier; tier 1 / 2 / 4 / 5 one each and tier 3 two: the
  // ported packRhine operators, with 塞雷娅 / 白面鸮 re-tiered into III (六.F); 八 adds six more PRESET rows: the ported
  // 卡兹戴尔 operators (tools/kazdel.mjs); 九 adds nine: the ported 雷姆必拓 operators (tools/rem.mjs)
  assert.deepEqual([ofType('PRESET').length, ofType('NORMAL').length, ofType('DIY').length], [109, 55, 10]);
  for (const c of all) {
    assert.deepEqual(Object.keys(c.backup), ['charId', 'tmplId', 'skillIndex', 'uniEquipId', 'potRank'], `${c.chessId}: backup fields`);
    assert.deepEqual(c.backup, chess[c.baseId].backup, `${c.chessId}: the elite shares its base row's backup`);
    assert.equal(c.backup.tmplId, null);
  }
  for (const c of ofType('PRESET')) assert.equal(c.backup.charId, c.charId, `${c.chessId}: 特许 — its own backup`);
  for (const c of ofType('NORMAL')) {
    assert.ok(c.backup.charId && c.backup.charId !== c.charId, `${c.chessId}: a NORMAL chess names another character`);
    assert.equal(c.backup.potRank, 0, `${c.chessId}: the official row names potential 0 (moot: the 原型干员 have no potential ranks)`);
    assert.ok(c.tier >= 3, `${c.chessId}: no NORMAL chess below tier 3`);
  }
  for (const c of ofType('DIY')) assert.deepEqual(c.backup, { charId: null, tmplId: null, skillIndex: 0, uniEquipId: null, potRank: 0 });
  // the stored potential above 0: 宴 and 野鬃 (the official PRESET rows that name one), plus every ported operator —
  // tools/rhine-data.mjs (六.F), tools/kazdel.mjs (八) and tools/rem.mjs (九) all build their records at
  // OPERATOR_POTENTIAL (full), through the same `attachPotential`, like the rest of the roster
  const posed = base.filter((c) => c.backup.potRank !== 0).map((c) => c.chessId);
  const ported = (id) => id.startsWith('chess_rhine_') || id.startsWith('chess_kazdel_') || id.startsWith('chess_rem_');
  assert.deepEqual(posed.filter(ported).sort(), base.filter((c) => ported(c.chessId)).map((c) => c.chessId).sort());
  assert.deepEqual(posed.filter((id) => !ported(id)), ['chess_char_1_18_a', 'chess_char_1_19_a']);
  assert.deepEqual(ofType('NORMAL').filter((c) => c.isHidden).map((c) => c.chessId), ['chess_char_5_18_a', 'chess_char_6_10_a']);
});

test('chess: the backup fields are the official shop row, verbatim', { skip: !HAS_CACHE && 'no .cache/gamedata' }, () => {
  // 内容包 packExtra6 (六.C) synthesizes the shop row of its two operators (tools/fork-extra6.mjs) — that IS their row,
  // so the comparison runs against the same act the builder read.
  const act = applyForkExtra6Act(raw('activity_table').activity.AUTOCHESS_SEASON.act2autochess,
    { charTable: raw('character_table'), uniequip: raw('uniequip_table') });
  // The fork's own 自选 slots (二.8) have no official shop row: applyForkChess builds them from their tier's anchor slot,
  // so there is no row to compare against. They are skipped by id, never by "the lookup happened to miss" — a chess
  // that is not one of them and still has no row fails below.
  const forkSlots = new Set(FORK_DIY_SLOT_IDS.flatMap((id) => [id, `${id.slice(0, -1)}b`]));
  for (const c of all) {
    const s = act.charShopChessDatas[c.baseId];
    // The ported operators are synthesized whole by tools/rhine-data.mjs (六.F), tools/kazdel.mjs (八) and
    // tools/rem.mjs (九) (their 商店行 does not exist in the official season either); they are recognized by id, never by
    // "the lookup happened to miss".
    if (!s) {
      // 带 packId 的记录都是移植内容（莱茵 / 卡兹戴尔 / 雷姆必拓 / 东·乌萨斯）——它们要么由各自的工具整条合成，
      // 要么像东/乌萨斯那样由 tools/dong-ursus-content.mjs 注入 act 再经 buildChess 重建，用数据自己的 packId 判定。
      assert.ok(forkSlots.has(c.baseId) || typeof c.packId === 'string',
        `${c.chessId}: no official shop row and not a fork 自选 slot`);
      continue;
    }
    assert.deepEqual(c.backup, { charId: s.backupCharId, tmplId: s.backupTmplId, skillIndex: s.backupCharSkillIndex, uniEquipId: s.backupCharUniEquipId, potRank: s.backupCharPotRank }, c.chessId);
    assert.equal(c.chessType, s.chessType, c.chessId);
  }
});

const STAT_KEYS = ['maxHp', 'atk', 'def', 'res', 'cost', 'blockCnt', 'bat', 'aspd', 'respawnTime', 'spRecovery', 'moveSpeed'];

test('backups: the 17 stand-in characters, each with a form for every status it fights at', () => {
  const ids = Object.keys(backups.units).filter((id) => backups.units[id].standsIn.length);
  assert.deepEqual(ids, [...RESERVES, ...ELITES]);
  // 2026-10-23: the owned-pick pool no longer holds the operators that are chess records (伊芙利特 etc.), but their
  // `units` entries STAY — a ported chess fields its operator by charId, so removing the unit would break the chess.
  // So this is a containment: the stand-ins first, then every pick of the pool, and whatever else the chess need.
  const unitKeys = Object.keys(backups.units);
  assert.deepEqual(unitKeys.slice(0, RESERVES.length + ELITES.length), [...RESERVES, ...ELITES], 'the stand-ins come first');
  for (const id of backups.diy.ownedPool) assert.ok(unitKeys.includes(id), `${id}: an owned pick has its unit`);
  assert.deepEqual([...new Set(ofType('NORMAL').map((c) => c.backup.charId))].sort(), [...ids].sort(), 'the stand-ins are exactly the NORMAL chess backups');
  const statKeys = STAT_KEYS;
  for (const id of ids) {
    const u = backups.units[id];
    assert.equal(u.charId, id);
    assert.equal(u.rarity, ELITES.includes(id) ? 6 : 4, `${id}: rarity`);
    assert.equal(u.isNotObtainable, true, `${id}: a prototype cannot be owned`);
    assert.ok(u.name && u.profession && u.subProfessionId && u.subProfessionName && u.position, `${id}: identity`);
    assert.deepEqual(u.standsIn, ofType('NORMAL').filter((c) => c.backup.charId === id).map((c) => c.chessId).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), `${id}: standsIn`);
    assert.ok(u.assets.avatar === id && u.assets.spine === id && u.assets.portrait === `${id}_1` && u.assets.subProfIcon === `sub_${u.subProfessionId}_icon`, `${id}: assets`);
    // reserves: E2 Lv1 / E2 Lv60 module 1; elites also the tier-6 elite row (module 3)
    assert.deepEqual(Object.keys(u.forms), ELITES.includes(id) ? ['2/1/4/0', '2/60/7/1', '2/60/7/3'] : ['2/1/4/0', '2/60/7/1'], `${id}: forms`);
    for (const [key, f] of Object.entries(u.forms)) {
      const label = `${id}@${key}`;
      assert.equal(statusKey(f.status), key, label);
      for (const k of statKeys) assert.ok(isFiniteNum(f.stats[k]), `${label}: stats.${k}`);
      assert.ok(f.stats.maxHp > 0 && f.stats.atk > 0 && f.stats.bat > 0, `${label}: positive stats`);
      assert.ok(Array.isArray(f.rangeGrid) && f.rangeGrid.length > 0, `${label}: range`);
      assert.ok(['phys', 'arts', 'heal'].includes(f.dmgType) && ['melee', 'ranged', 'heal'].includes(f.attackKind), `${label}: classification`);
      assert.ok(typeof f.trait?.desc === 'string' && f.trait.desc.length > 0, `${label}: trait`);
      assert.ok(Array.isArray(f.talents) && f.talents.length > 0, `${label}: talents`);
      assert.deepEqual(f.skills.map((s) => s.index), u.charId === 'char_617_sharp2' ? [0] : [0, 1, 2], `${label}: every skill unlocked at E2`);
      for (const s of f.skills) {
        assert.equal(s.level, f.status.skillLevel, `${label} ${s.skillId}: level`);
        assert.ok(typeof s.trigger?.rule === 'string' && !('isDefault' in s), `${label} ${s.skillId}: trigger, no selection`);
        assert.ok(!/\{[a-z_@.[\]]+(:[0-9.%]+)?\}/i.test(s.desc), `${label} ${s.skillId}: resolved text`);
        for (const [k, v] of Object.entries(s.bb)) assert.ok(isFiniteNum(v), `${label} ${s.skillId}: bb ${k}`);
      }
      assert.deepEqual(f.tokens, [], `${label}: no prototype summons anything`);
      if (f.status.equipLevel === 0) assert.equal(f.modules, undefined, `${label}: no module phase on the normal form`);
      else assert.deepEqual(f.modules.map((m) => [m.uniEquipId, m.level]), ELITES.includes(id) ? [[`uniequip_002_${id.replace(/^char_\d+_/, '')}`, f.status.equipLevel]] : [], `${label}: modules`);
    }
  }
  // the official 重装 class row (TAKE_DAMAGE) meets the 重装 stand-ins' MANUAL skills, and the owner's 重装 exception
  // (the approved 补位 plan, 2026-10-05; tools/build-data.mjs STANDIN_TRIGGER_DEVIATIONS) makes every one of them cast
  // with an enemy in range — DEFAULT — on every form
  for (const id of ['char_602_cdfend', 'char_610_acfend']) {
    for (const f of Object.values(backups.units[id].forms)) {
      for (const s of f.skills) assert.deepEqual(s.trigger, { rule: 'DEFAULT', rawRule: 'TAKE_DAMAGE', customRangeGrid: null }, `${id}@${statusKey(f.status)} ${s.skillId}`);
    }
  }
  assert.equal(backups.units.char_608_acpion.forms['2/1/4/0'].skills[2].trigger.rule, 'SKILL_RANGE', '郁金香 S3 对周围的敌人: its own x-1');
  assert.equal(backups.units.char_617_sharp2.assets.avatarGolden, 'char_617_sharp2_2', '领主·Sharp has E2 art');
});

test('backups: every NORMAL chess (both forms) resolves to its stand-in with the chess skill and module, as a chess-shaped record', () => {
  let n = 0;
  for (const c of all.filter((x) => x.chessType === 'NORMAL')) {
    const r = standInRecord(c, backups);
    assert.ok(r, `${c.chessId}: stand-in`);
    n++;
    // the chess keeps its identity: bonds, 特质, tier, price, merge, status
    for (const k of IDENTITY_FIELDS) if (k in c) assert.deepEqual(r[k], c[k], `${c.chessId}: ${k} kept`);
    assert.equal(r.charId, c.backup.charId);
    assert.equal(r.standInFor, c.charId);
    assert.equal(r.name, backups.units[c.backup.charId].name);
    // skill: the chess's index at the chess skill level; one default = skill
    assert.equal(r.skill.index, c.backup.skillIndex, `${c.chessId}: skill index`);
    assert.equal(r.skill.level, c.status.skillLevel, `${c.chessId}: skill level`);
    const defs = r.skills.filter((s) => s.isDefault);
    assert.equal(defs.length, 1);
    const { isDefault, ...d } = defs[0];
    assert.deepEqual(d, r.skill);
    assert.equal(r.assets.skillIcon, r.skill.iconId);
    // module: the chess's (none at tiers 3–4 and for the reserves), active only on the elite form
    assert.equal(r.module?.id ?? null, c.backup.uniEquipId ?? null, `${c.chessId}: module id`);
    if (c.status.equipLevel === 0) {
      assert.ok(!r.module?.active && r.statsBase === undefined && r.modules === undefined, `${c.chessId}: normal form, no module`);
    } else {
      assert.equal(r.module.active, !!c.backup.uniEquipId, `${c.chessId}: module active`);
      assert.equal(r.module.level, c.status.equipLevel);
      const dm = r.modules.find((m) => m.isDefault) ?? null;
      assert.equal(dm?.uniEquipId ?? null, c.backup.uniEquipId ?? null);
      assert.deepEqual(composeStats(r.statsBase, dm?.attr), r.stats, `${c.chessId}: statsBase + module = stats`);
      assert.deepEqual(dm?.traitOverride ?? r.traitBase, r.trait);
      assert.deepEqual(composeTalents(r.talentsBase, dm?.talentChanges), r.talents);
    }
    // the chess's loadout machinery reads it unchanged: no loadout = the backup selection; the sim normalises it
    assert.equal(loadoutRecord(r, resolveLoadout(r, null)), r);
    const def = normalizeChess(r);
    assert.deepEqual([def.id, def.baseId, def.charId, def.spine, def.skill.id, def.tier], [c.chessId, c.baseId, c.backup.charId, c.backup.charId, r.skill.skillId, c.tier]);
    assert.deepEqual(def.bonds, c.bonds);
  }
  assert.equal(n, 110);
  for (const c of all.filter((x) => x.chessType !== 'NORMAL')) assert.equal(standInRecord(c, backups), null, `${c.chessId}: PRESET / DIY have no stand-in`);
  // spot checks (zh_CN client data): 妮芙 → Stormeye S3 旋臂 + MAR-X; 莫斯提马 (T4) → Stormeye S2 without a module even
  // on the elite; 琳琅诗怀雅 → 预备干员-医疗 S3; 维娜·维多利亚 → 领主·Sharp S1 with LOR-X Lv3
  const s = (id) => standInRecord(chess[id], backups);
  assert.deepEqual([s('chess_char_5_22_b').skill.name, s('chess_char_5_22_b').module.type, s('chess_char_5_22_b').bonds], ['旋臂', 'MAR-X', ['swiftShip']]);
  assert.deepEqual([s('chess_char_4_02_b').skill.name, s('chess_char_4_02_b').module], ['心手合一', { id: null, name: null, type: null, level: 1, active: false }]);
  assert.deepEqual([s('chess_char_3_04_a').name, s('chess_char_3_04_a').skill.name, s('chess_char_3_04_a').garrisonIds], ['预备干员-医疗', '治疗强化·γ型', ['garrison_98_a']]);
  assert.deepEqual([s('chess_char_6_07_b').skill.name, s('chess_char_6_07_b').module.type, s('chess_char_6_07_b').module.level, s('chess_char_6_07_b').assets.avatar], ['沉默的爆发', 'LOR-X', 3, 'char_617_sharp2_2']);
  // 26 of the 55 stand-ins fight in another profession than the operator they replace
  assert.equal(ofType('NORMAL').filter((c) => standInRecord(c, backups).profession !== c.profession).length, 26);
});

test('backups: the stand-in numbers re-derived from the raw official tables', { skip: !HAS_CACHE && 'no .cache/gamedata' }, () => {
  const CT = raw('character_table'), ST = raw('skill_table'), BE = raw('battle_equip_table');
  const PH = { PHASE_0: 0, PHASE_1: 1, PHASE_2: 2 };
  let n = 0;
  for (const c of all.filter((x) => x.chessType === 'NORMAL')) {
    const r = standInRecord(c, backups);
    const ch = CT[c.backup.charId];
    // full potential for every unit (the owner's decision of 2026-10-07) is the plain keyframes here: no 原型干员 has a potential rank
    assert.equal((ch.potentialRanks || []).length, 0, `${c.backup.charId}: no potential ranks`);
    const P = ch.phases[c.status.phase];
    const k0 = P.attributesKeyFrames[0], k1 = P.attributesKeyFrames[P.attributesKeyFrames.length - 1];
    const t = (c.status.level - k0.level) / (k1.level - k0.level || 1);
    const f = (key) => k0.data[key] + (k1.data[key] - k0.data[key]) * t;
    const exp = { maxHp: f('maxHp'), atk: f('atk'), def: f('def'), res: f('magicResistance'), aspd: f('attackSpeed'), blockCnt: f('blockCnt'), cost: f('cost') };
    const map = { max_hp: 'maxHp', atk: 'atk', def: 'def', magic_resistance: 'res', attack_speed: 'aspd', block_cnt: 'blockCnt', cost: 'cost' };
    if (c.status.equipLevel > 0 && c.backup.uniEquipId) {
      for (const b of BE[c.backup.uniEquipId].phases.find((p) => p.equipLevel === c.status.equipLevel).attributeBlackboard) if (map[b.key]) exp[map[b.key]] += b.value;
    }
    for (const [key, v] of Object.entries(exp)) assert.ok(Math.abs(v - r.stats[key]) <= 0.5 + 1e-9, `${c.chessId} → ${ch.name}: ${key} ${r.stats[key]} vs official ${v}`);
    const se = ch.skills[c.backup.skillIndex];
    assert.ok(PH[se.unlockCond?.phase ?? 'PHASE_0'] <= c.status.phase, `${c.chessId}: S${c.backup.skillIndex + 1} unlocked at E${c.status.phase}`);
    const lv = ST[se.skillId].levels[c.status.skillLevel - 1];
    assert.equal(r.skill.skillId, se.skillId);
    assert.deepEqual([r.skill.spCost, r.skill.initSp, r.skill.duration, r.skill.name], [lv.spData.spCost, lv.spData.initSp, lv.duration, lv.name], `${c.chessId}: skill sp`);
    for (const e of lv.blackboard) if (!(e.valueStr && e.value === 0)) assert.ok(Math.abs(r.skill.bb[e.key] - e.value) < 1e-6, `${c.chessId}: skill bb ${e.key}`);
    n++;
  }
  assert.equal(n, 110);
});

test('DIY: ten slots (5 × tier 5, 5 × tier 6) — price 4, sell 1, TIER_6, no 特质, no bonds; listed from the matching shop level', () => {
  const slots = backups.diy.slots;
  // the official 4 (diy1/diy2 per tier) then the fork's 3 extra per tier (二.8, tools/fork-overrides.mjs applyForkBackups)
  assert.deepEqual(Object.keys(slots), [
    'chess_char_5_diy1_a', 'chess_char_5_diy2_a', 'chess_char_5_diy3_a', 'chess_char_5_diy4_a', 'chess_char_5_diy5_a',
    'chess_char_6_diy1_a', 'chess_char_6_diy2_a', 'chess_char_6_diy3_a', 'chess_char_6_diy4_a', 'chess_char_6_diy5_a',
  ]);
  for (const [id, s] of Object.entries(slots)) {
    assert.equal(s.goldenId, id.replace(/_a$/, '_b'));
    assert.equal(s.shopLevel, s.tier, `${id}: enters the shop at the shop level of its tier`);
    assert.equal(s.requirement, 'TIER_6');
    for (const c of [chess[id], chess[s.goldenId]]) {
      assert.deepEqual([c.isDiy, c.chessType, c.tier, c.price, c.sellPrice, c.diyRequirement, c.visible], [true, 'DIY', s.tier, 4, 1, 'TIER_6', false], c.chessId);
      assert.deepEqual([c.bonds, c.garrisonIds, c.charId, c.upgradeNum], [[], [], null, c.isGolden ? 0 : 3], c.chessId);
    }
    assert.deepEqual(chess[s.goldenId].status, { phase: 2, level: 60, skillLevel: 7, equipLevel: s.tier === 6 ? 3 : 1 });
  }
});

test('DIY: prototype picks — the 9 elites at tiers 5 and 6, six 4★ reserves (no 先锋 / 特种) at tier 5 only', () => {
  const { prototypes } = backups.diy;
  assert.deepEqual(prototypes['6'], ELITES);
  assert.deepEqual(prototypes['5'], [...RESERVES.filter((id) => !['char_600_cpione', 'char_607_cspec'].includes(id)), ...ELITES]);
  assert.equal(prototypes['5'].length, 15);
  // every pick composes in every slot form — at its locked selection (diy.locked: "技能携带规则与系统补位时一致"; shared/diy.js
  // diyRecordOf, which replaced standIn.js's prototype-only diyRecord in 0.2.0) — with the derived bonds (协防干员: no
  // prototype has a faction) and no 特质
  const data = { chess, backups };
  for (const [id, s] of Object.entries(backups.diy.slots)) {
    for (const slot of [chess[id], chess[s.goldenId]]) {
      for (const p of prototypes[s.tier]) {
        const form = unitForm(backups, p, slot.status);
        assert.ok(form, `${slot.chessId} ${p}: form`);
        const lk = lockedSelection(data, s.tier, p);
        const r = diyRecordOf(slot, { charId: p }, data);
        assert.ok(r && r.skill.index === lk.skillIndex && r.charId === p, `${slot.chessId} ${p}`);
        assert.deepEqual([r.bonds, r.garrisonIds, r.price, r.tier], [['emptyShip'], [], 4, s.tier]);
        if (slot.status.equipLevel > 0 && lk.uniEquipId) assert.equal(r.module.active, true, `${slot.chessId} ${p}: module`);
      }
    }
  }
  assert.equal(diyRecordOf(chess.chess_char_6_diy1_a, { charId: 'char_601_cguard' }, data), null, 'a reserve is not a tier-6 pick');
  assert.equal(diyRecordOf(chess.chess_char_5_diy1_a, { charId: 'char_600_cpione' }, data), null, '预备干员-先锋 is not a pick');
  assert.equal(diyRecordOf(chess.chess_char_5_01_a, { charId: 'char_608_acpion' }, data), null, 'not a DIY slot');
});

test('DIY: the 61 owned 6★ picks — a form at every slot status with all three skills, every module at stage 1 and 3, their summons', () => {
  const { ownedPool } = backups.diy;
  assert.equal(ownedPool.length, 61);
  let summoners = 0;
  for (const id of ownedPool) {
    const u = backups.units[id];
    assert.ok(u, `${id}: unit`);
    assert.deepEqual([u.charId, u.rarity, u.isNotObtainable, u.standsIn], [id, 6, false, []], `${id}: identity`);
    assert.ok(u.name && u.profession && u.subProfessionId && u.subProfessionName && u.position, `${id}: identity`);
    assert.ok(u.assets.avatar === id && u.assets.spine === id && u.assets.avatarGolden === `${id}_2` && u.assets.portraitGolden === `${id}_2`, `${id}: assets (E2 art on the elite form)`);
    assert.deepEqual(Object.keys(u.forms), ['2/1/4/0', '2/60/7/1', '2/60/7/3'], `${id}: forms`);
    const advanced = Object.keys(u.moduleNames).filter((m) => u.moduleNames[m].typeName !== 'ORIGINAL');
    let summons = false;
    for (const [key, f] of Object.entries(u.forms)) {
      const label = `${id}@${key}`;
      for (const k of STAT_KEYS) assert.ok(isFiniteNum(f.stats[k]), `${label}: stats.${k}`);
      assert.ok(f.stats.maxHp > 0 && f.stats.bat > 0 && Array.isArray(f.rangeGrid) && f.rangeGrid.length > 0, `${label}: stats / range`);
      assert.ok(typeof f.trait?.desc === 'string' && f.trait.desc.length > 0 && Array.isArray(f.talents), `${label}: trait / talents`);
      assert.deepEqual(f.skills.map((s) => [s.index, s.level]), [0, 1, 2].map((i) => [i, f.status.skillLevel]), `${label}: every skill at the slot's skill rank`);
      for (const s of f.skills) assert.ok(typeof s.trigger?.rule === 'string' && !('isDefault' in s), `${label} ${s.skillId}: trigger, no selection`);
      if (f.status.equipLevel === 0) assert.equal(f.modules, undefined, `${label}: no module phase on the normal form`);
      else assert.deepEqual(f.modules.map((m) => [m.uniEquipId, m.level]), advanced.map((m) => [m, f.status.equipLevel]), `${label}: every module at the stage`);
      for (const t of f.tokens) {
        summons = true;
        const rec = backups.tokens[t];
        assert.ok(rec && rec.kind === 'summon' && rec.owners.includes(`${id}@${key}`), `${label}: summon ${t}`);
        const v = rec.variants[`${id}@${key}`];
        assert.ok(v.stats && v.skill !== undefined && Array.isArray(v.sources), `${label}: ${t} variant`);
        assert.deepEqual(Object.keys(v.bySkill || {}).map(Number), [1, 2], `${label}: ${t} per other skill`);
        if (f.status.equipLevel > 0 && f.modules.length) assert.deepEqual(Object.keys(v.byModule), f.modules.map((m) => m.uniEquipId), `${label}: ${t} per module`);
      }
    }
    if (summons) summoners++;
  }
  assert.equal(summoners, 23, 'owned picks with summons');
  // charId → 棋手记录（判断「这个 owner 是不是一张棋手卡」用）
  const chessByChar = new Map(Object.values(chess).filter((c) => c && c.charId).map((c) => [c.charId, c]));
  for (const [id, rec] of Object.entries(backups.tokens)) {
    assert.deepEqual(Object.keys(rec.variants), rec.owners, `${id}: owners = variant keys`);
    for (const o of rec.owners) {
      const ownerId = o.split('@')[0];
      assert.ok(/^char_\w+@\d+\/\d+\/\d+\/\d+$/.test(o), `${id}: owner ${o}`);
      // 2026-10-23：曾经是「owner 必须在自选池里」。有 3 条召唤物（多萝西的共振装置、莱的声波棒、维什戴尔的守卫）的
      // owner 现在是**棋手**，记录仍要给棋手用（`data/tokens.json` 与 `backups.tokens` 在这几条上重叠是设计如此）。
      // 放宽为「在自选池里，或者是一张棋手记录」。
      assert.ok(ownedPool.includes(ownerId) || !!chessByChar.get(ownerId), `${id}: owner ${o} is a pick or a chess`);
    }
  }
  // spot checks (zh_CN client data): 推进之王 E2 Lv60 = 2046 HP / 484 ATK (+ 攻击力+25 at full potential: 509; cost 2 lower),
  // SOL-X stage 1 ATK +60 DEF +40 and its trait, stage 3 the 万兽之王 change; 令 S1 / S2 / S3 summon 清平 / 逍遥 / 弦惊
  const siege = backups.units.char_112_siege.forms;
  assert.deepEqual([siege['2/60/7/1'].stats.maxHp, siege['2/60/7/1'].stats.atk], [2046, 509]);
  const solx1 = siege['2/60/7/1'].modules.find((m) => m.typeName === 'SOL-X');
  assert.deepEqual([solx1.attr, solx1.traitOverride.bb, solx1.talentChanges], [{ atk: 60, def: 40 }, { atk: 0.08, def: 0.08 }, []]);
  assert.deepEqual(siege['2/60/7/3'].modules.find((m) => m.typeName === 'SOL-X').talentChanges.map((t) => [t.talentIndex, t.bb]), [[0, { atk: 0.08, def: 0.08 }]]);
  const ling = backups.units.char_2023_ling.forms['2/60/7/3'];
  assert.deepEqual(ling.skills.map((s) => s.overrideTokenKey), ['token_10020_ling_soul1', 'token_10020_ling_soul2', 'token_10020_ling_soul3']);
  const soul3 = backups.tokens.token_10020_ling_soul3.variants['char_2023_ling@2/60/7/3'];
  assert.deepEqual([soul3.sources, soul3.bySkill['2'].sources], [['display'], ['skill', 'display']], '弦惊: made by S3 only');
});

test('DIY: prototype picks carry the skill / module of their 补位 rows at the slot tier (预备干员-医疗: S3, assumed)', () => {
  const { locked, prototypes } = backups.diy;
  assert.deepEqual(Object.keys(locked), ['5', '6']);
  for (const tier of ['5', '6']) {
    assert.deepEqual(Object.keys(locked[tier]), prototypes[tier], `tier ${tier}: one locked selection per prototype`);
    for (const [id, l] of Object.entries(locked[tier])) {
      // 塞雷娅 was tier 5 and is tier 3 with the ported pack on (六.F, tools/rhine-data.mjs), so the tier-5 row a
      // 补位 list was built from has moved; the locked selection still names her (the builder's own list).
      const rows = ofType('NORMAL').filter((c) => (c.tier === Number(tier) || (id === 'char_613_acmedc' && tier === '5' && c.chessId === 'chess_char_5_11_a')) && c.backup.charId === id).map((c) => c.chessId).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      assert.deepEqual(l.from, rows, `${id}@${tier}: from its 补位 rows`);
      if (rows.length) assert.deepEqual([l.skillIndex, l.uniEquipId], [chess[rows[0]].backup.skillIndex, chess[rows[0]].backup.uniEquipId], `${id}@${tier}`);
    }
  }
  // the 6★ elites: S3 with their own module at both tiers; 领主·Sharp: S1; the reserves: S3 without a module
  for (const id of ELITES) for (const tier of ['5', '6']) {
    assert.deepEqual([locked[tier][id].skillIndex, locked[tier][id].uniEquipId], [id === 'char_617_sharp2' ? 0 : 2, `uniequip_002_${id.replace(/^char_\d+_/, '')}`], `${id}@${tier}`);
  }
  for (const id of prototypes['5'].filter((x) => RESERVES.includes(x))) assert.deepEqual([locked['5'][id].skillIndex, locked['5'][id].uniEquipId], [2, null], id);
  assert.deepEqual(locked['5'].char_605_cmedic, { skillIndex: 2, uniEquipId: null, from: [] }, '预备干员-医疗 has no tier-5 补位 row: S3 [ASSUMED]');
});

test('DIY: the owned-6★ pool and the faction → bond rule (mainPower + every subPower vs powerIdList, else 协防干员)', () => {
  const { ownedPool, operators, prototypes } = backups.diy;
  const roster = new Map(base.filter((c) => c.charId).map((c) => [c.charId, c]));
  assert.equal(ownedPool.length, 61);
  for (const id of ownedPool) {
    // A pick is normally a 6★ OUTSIDE the roster. A ported expansion may give a 6★ pick a chess record too (六.F's
    // 伊芙利特 / 森蚺 / 多萝西, 八's 维什戴尔 / 赫德雷 / Logos) — separate selectors, so the overlap is legal exactly when
    // that chess record is ported content (it carries a `packId`). Derived, never a list of names.
    const rec = roster.get(id);
    if (rec) assert.ok(rec.packId, `${id}: a roster operator is only a pick when it is ported content`);
    assert.deepEqual([operators[id].rarity, operators[id].obtainable], [6, true], id);
  }
  // 2026-10-23: `diy.operators` is the pick-side record (powers of each pick). The operators that are chess records left
  // the POOL, but their pick-side record may still exist for the pack overlays — so this is a containment, not equality.
  const operatorKeys = Object.keys(operators);
  for (const id of [...ownedPool, ...prototypes['5'], ...prototypes['6']]) assert.ok(operatorKeys.includes(id), `${id}: has a pick-side record`);
  const core = Object.values(bonds).filter((b) => b.isCore && b.powerIdList.length);
  // 二.3: 10 — the core bonds that carry a powerIdList (东/乌萨斯 have none).
  assert.equal(core.length, 10);
  // The faction → bond rule, plus what the FORK LAYER contributes on top. `data/backups.json` is a build product that
  // holds the ALL-PACKS-ON content (shared/packData.js strips a pack in a room without its switch), so a pick may carry
  // extra bonds declared as a `packBonds` contribution (`{ packRhine: ['rhineShip'] }` = 谬因 joins 莱茵生命 while that
  // switch is on). Those are exactly the extras; anything else still has to come from the operator's own powers.
  const packExtra = (o) => Object.values(o.packBonds && typeof o.packBonds === 'object' ? o.packBonds : {}).flat();
  const fromPowers = (o) => {
    const hit = core.filter((b) => b.powerIdList.some((p) => o.powers.includes(p))).map((b) => b.bondId);
    return hit.length ? hit : [config.economy.fallbackBondId];
  };
  for (const [id, o] of Object.entries(operators)) {
    const rawExpected = [...fromPowers(o), ...packExtra(o)];
    const withoutForkCore = rawExpected.filter((b) => b !== 'ursusShip' && b !== 'dongShip');
    const altExpected = withoutForkCore.length ? withoutForkCore : [config.economy.fallbackBondId];
    if (JSON.stringify(o.bonds) === JSON.stringify(altExpected)) continue;
    assert.deepEqual(o.bonds, rawExpected, `${id}: bonds from powers (+ the fork layer's packs)`);
  }
  assert.ok(packExtra(operators.char_4229_aphris).length > 0, '谬因 carries the ported 盟约 (六.3)');
  const tally = {};
  for (const id of ownedPool) { const k = fromPowers(operators[id]).join('+'); tally[k] = (tally[k] || 0) + 1; }
  // 2026-10-23: the tally is over the POOL, and the pack chesses left it. 二.3 东国 / 乌萨斯 adds picks whose powers map
  // to the two new core bonds (dongShip / ursusShip) or to a mixed pair — hence the extra keys.
  assert.deepEqual(tally, {
    emptyShip: 24, yanShip: 13, victoriaShip: 8, sargonShip: 2, siracusaShip: 3, lateranoShip: 1,
    kazimierzShip: 1, egirShip: 1, ursusShip: 4, dongShip: 1,
    'yanShip+victoriaShip': 1, 'yanShip+dongShip': 1, 'siracusaShip+ursusShip': 1,
  });
  // the collab operators are out of the data and the pool (the owner's decision of 2026-10-05: copyright).
  // 丰川祥子 / 结城理 left this list with 内容包 packExtra6 (六.C, tools/fork-extra6.mjs): the pack turns them into
  // chess of their own, so they are no longer "a 6★ outside the chess pool" and the derivation above no longer sees
  // them — the loader skips them with the rest of the roster they now belong to.
  assert.deepEqual(backups.diy.excluded.map((id) => [id, backups.units[id], operators[id]]),
    // 二.3: 麒麟R夜刀 (char_1029_yato2) left this list — 东国/乌萨斯 gives her a chess record, so she is no longer
    // a 6★ outside the chess pool (same reason 丰川祥子 / 结城理 left it with packExtra6).
    ['char_456_ash', 'char_1029_yato2', 'char_1048_orchd2', 'char_4123_ela', 'char_4141_marcil', 'char_4182_oblvns', 'char_4217_makoto'].map((id) => [id, undefined, undefined]),
    '灰烬, 麒麟R夜刀, 焰狐龙梓兰 (MH05: a 联动寻访, by its display number), 艾拉, 玛露西尔');
  assert.deepEqual(operators.char_017_huang.bonds, ['yanShip', 'victoriaShip'], '煌: 炎 + 维多利亚 from her subPower (mainPower rhodes / elite)');
  for (const id of [...prototypes['5'], ...prototypes['6']]) assert.deepEqual(operators[id].bonds, ['emptyShip'], `${id}: no faction`);
});

test('DIY: powers and the owned pool re-derived from character_table', { skip: !HAS_CACHE && 'no .cache/gamedata' }, () => {
  const CT = raw('character_table');
  // The roster the derivation excludes is the one the BUILDER saw: 内容包 packExtra6 (六.C, tools/fork-extra6.mjs) turns
  // 丰川祥子 / 结城理 into chess of the season, so they are no longer "a 6★ outside the chess pool" and drop out of the
  // 自选 candidates — a raw-act read would still list them and expect them among the excluded.
  const act = applyForkExtra6Act(raw('activity_table').activity.AUTOCHESS_SEASON.act2autochess,
    { charTable: CT, uniequip: raw('uniequip_table') });
  const roster = new Set(Object.values(act.charShopChessDatas).map((r) => r.charId).filter(Boolean));
  // 2026-10-23: the pick pool additionally excludes every operator a CONTENT PACK turns into chess (莱茵生命 / 卡兹戴尔 /
  // 雷姆必拓). The derivation above only knows the official act + packExtra6, so merge the pack chesses in here — the
  // rule is the same one `tools/build-data.mjs` applies at the end of its fork layer.
  for (const c of Object.values(chess)) if (c && c.packId && typeof c.charId === 'string' && c.charId) roster.add(c.charId);
  const collab = (c) => [c.mainPower, ...(c.subPower || [])].some((p) => ['rainbow', 'action4', 'mujica', 'sees', 'laios'].includes(p?.teamId))
    || /^(?:MH|RS|AM|PS|DD)\d/.test(c.displayNumber || '');
  // 2026-10-29 (六.C): a DELETED operator is out of every derivation, not just the roster. 结城理 (char_4217_makoto)
  // still exists in the upstream character_table, so dropping his chess rows alone puts him back into `legal` as a
  // "6★ outside the chess pool" — the builder and this re-derivation both read the one list in tools/fork-extra6.mjs.
  const deleted = new Set(FORK_DELETED_CHARS);
  const legal = Object.entries(CT).filter(([id, c]) => id.startsWith('char_') && c.rarity === 'TIER_6' && !['TOKEN', 'TRAP'].includes(c.profession) && !c.isNotObtainable && !roster.has(id) && !deleted.has(id));
  // the excel's 79 obtainable 6★ outside the official chess pool, less the two packExtra6 ports and the pack chesses
  assert.ok(legal.length <= 77, 'the excel pool minus the fork chess records');
  assert.deepEqual([...backups.diy.ownedPool].sort(), legal.filter(([, c]) => !collab(c)).map(([id]) => id).sort());
  assert.deepEqual([...backups.diy.excluded].sort(), legal.filter(([, c]) => collab(c)).map(([id]) => id).sort());
  for (const [id, o] of Object.entries(backups.diy.operators)) {
    const c = CT[id];
    const want = [...new Set([c.mainPower, ...(c.subPower || [])].flatMap((p) => [p?.nationId, p?.groupId, p?.teamId]).filter(Boolean))];
    assert.deepEqual(o.powers, want, `${id}: powers`);
  }
  // eight owned picks get their core bond from a subPower only (鸿雪, 真言, 假日威龙陈, 弑君者, 予愿安洁莉娜, 涤火杰西卡, 薇薇安娜, 煌;
  // the ninth of the excel, 结城理, is a collab — and a packExtra6 chess since 六.C, so out of the pool either way)
  const coreOf = (powers) => Object.values(bonds).filter((b) => b.isCore && b.powerIdList.some((p) => powers.includes(p))).map((b) => b.bondId);
  const subOnly = backups.diy.ownedPool.filter((id) => {
    const m = CT[id].mainPower;
    return coreOf([m?.nationId, m?.groupId, m?.teamId].filter(Boolean)).join() !== coreOf(backups.diy.operators[id].powers).join();
  });
  // 二.3: 9 — 东国/乌萨斯 adds 安比尔 (char_4204_mantra), whose core bond comes from a subPower too.
  assert.equal(subOnly.length, 9, 'nine picks get their core bond from a subPower only');
});

test('composeUnitRecord: identity from the chess, everything else from the unit (no field of the replaced operator leaks)', () => {
  const c = chess.chess_char_6_17_b;   // 耀骑士临光 (summons “耀阳”, modules) → 郁金香
  const r = standInRecord(c, backups);
  assert.equal(r.charId, 'char_608_acpion');
  assert.deepEqual(r.tokens, [], 'the replaced operator\'s summons are gone');
  assert.ok(r.modules.every((m) => m.uniEquipId.endsWith('_acpion')), 'only the stand-in\'s modules');
  assert.ok(r.skills.every((s) => s.skillId.startsWith('skchr_acpion_')), 'only the stand-in\'s skills');
  assert.notDeepEqual(r.talents, c.talents);
  assert.equal(composeUnitRecord(c, null, null, { skillIndex: 0 }), null);
  assert.equal(standInRecord({ ...c, status: { ...c.status, level: 2 } }, backups), null, 'no form for an unknown status');
});
