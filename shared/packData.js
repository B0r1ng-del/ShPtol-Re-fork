// shared/packData.js — 内容包开关 gating for the ported content packs (shared/constants.js PACK_KEYS `packEnabled`).
//
// The ported packs add records to the fork's data files, and a record carries the pack it belongs to in its own `packId`.
// The committed data holds the ALL-PACKS-ON content — so `test/data.test.js` still checks a self-consistent data set
// (every 盟约 member lists its bond, every bond has an effect record) — and the switches STRIP what a room left off:
// with a pack's switch OFF its records are not merely unused, they are invisible, and a room created without it is the
// original content. One pure rule here, applied at both ends of the wire:
//
//   * the server filters the match's data when `GameData` is built (`filterRawData`), so every accessor — the shop
//     pool, the reels, the 盟约 lists, the detail cards, the client-result checks — sees only what the room contains;
//   * the client filters what it indexes (`public/js/data.js setPacks`), so the 干员调配 roster and every preview agree
//     with the server instead of listing a pack the host did not turn on.
//
// A pack may also contribute to a record that is NOT its own — 谬因 is an official operator, but 谬因·并入莱茵 makes her
// a member of 莱茵生命. That is `packBonds`: `{ <packKey>: [bondId, …] }` on the record, naming the contributions to
// take BACK OUT while that pack is off.
//
// Pure ESM, no Node APIs (the simulation and the browser share it), and no allocation when nothing is stripped: a room
// with every pack off (the default, every test, every golden scenario) gets the very same objects back.

import { packEnabled } from './constants.js';

/** 需从默认数据 Root 抽取并跨版本叠加的 6 个内容包键名（packRelic 为对局规则，packColumbia 为动态预览）。 */
export const DATA_PACK_KEYS = Object.freeze([
  'packRhine', 'packBeanstalk', 'packDong', 'packUrsus', 'packKazdel', 'packRem',
]);

/** 跨版本内容包叠加涉及的 7 张数据表。 */
export const PACK_DATA_FILES = Object.freeze([
  'chess', 'bonds', 'items', 'effects', 'garrisons', 'tokens', 'backups',
]);

const DATA_PACK_SET = new Set(DATA_PACK_KEYS);

/** The field a data record uses to name the pack it belongs to (`data/*.json`; absent = the original content). */
export const PACK_ID_FIELD = 'packId';
/** The field a record uses for content a pack contributes to it: `{ <packKey>: [bondId, …] }`. */
export const PACK_BONDS_FIELD = 'packBonds';
/**
 * The field a BOND uses for the chess a pack added to its member lists: `{ <packKey>: [chessId, …] }`.
 *
 * `packBonds` in reverse: a record names what a pack contributed TO it, here the record names what a pack added to its
 * own lists. Dropping a chess record does not drop what points at it, so without this a bond that outlives its ported
 * member would keep listing it and the 盟约 member list would draw a row for a piece this room does not contain.
 */
export const PACK_MEMBERS_FIELD = 'packMembers';
/**
 * The field a record uses for what a pack CHANGED on it: `{ <packKey>: { <field>: <value before the pack> } }`.
 *
 * `packBonds`/`packMembers` record what a pack ADDED to a record (a bond, a member). This records what it REPLACED —
 * 六.F's 莱茵生命 expansion re-tiers 白面鸮 and 塞雷娅 (V → III, with the status/price that implies) and swaps their
 * 特质, and the ported content is supposed to be invisible while `packRhine` is off. Without this the record keeps the
 * expansion's tier in a room that never turned the pack on, which is exactly the "off must equal the official mode"
 * guarantee. `filterFile` restores these when the pack is off.
 */
export const PACK_RESTORE_FIELD = 'packRestore';

const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * `map` with every field a DISABLED pack replaced put back to the value it had before, or `map` itself when no record
 * loses anything (so an all-off room shares the original object).
 *
 * `packBonds` / `packMembers` are about LISTS a pack appended to; this is about VALUES it overwrote. 六.F's 莱茵生命
 * expansion re-tiers 白面鸮 (IV → III) and 塞雷娅 (V → III) — with the status and price that implies — and swaps their
 * 特质 for its own; it also rewrites a few item/effect descriptions and a garrison's bond list. Those are existing
 * OFFICIAL records, so dropping the pack's own records is not enough: the survivors must go back to their original
 * values or a room that never turned `packRhine` on still plays a III-cost 白面鸮.
 *
 * The pack records the originals itself (`{ packRhine: { tier: 4, price: 4, … } }`), the same way `packBonds` records
 * what it added, so this needs no cross-file knowledge. Returns the original object when there is nothing to restore.
 * @param {Record<string, boolean>|null|undefined} mods
 * @param {Record<string, any>|null|undefined} map
 */
export function withPackRestore(mods, map) {
  if (!isPlain(map)) return map;
  let out = null;
  for (const [id, rec] of Object.entries(map)) {
    if (!isPlain(rec) || !isPlain(rec[PACK_RESTORE_FIELD])) continue;
    let next = null;
    for (const [key, fields] of Object.entries(rec[PACK_RESTORE_FIELD])) {
      if (packEnabled(mods, key) || !isPlain(fields)) continue;
      // A fresh map on first use: deleting from `rec`'s own object would mutate the input.
      if (!next) next = { ...rec, [PACK_RESTORE_FIELD]: { ...rec[PACK_RESTORE_FIELD] } };
      for (const [field, value] of Object.entries(fields)) next[field] = value;
      // The pack's own bookkeeping leaves with it: a room that never turned the switch on carries no trace of it.
      delete next[PACK_RESTORE_FIELD][key];
    }
    if (next) {
      if (!Object.keys(next[PACK_RESTORE_FIELD]).length) delete next[PACK_RESTORE_FIELD];
      if (!out) out = { ...map };
      out[id] = next;
    }
  }
  return out ?? map;
}

/** Whether a data record may be used under these switches. A record with no pack is always available. */
export const recordAvailable = (mods, rec) => !isPlain(rec) || packEnabled(mods, rec[PACK_ID_FIELD]);

/**
 * `map` without the records of the packs these switches leave off, or `map` itself when nothing was dropped (so the
 * common all-off room shares the original object).
 * @param {Record<string, boolean>|null|undefined} mods
 * @param {Record<string, any>|null|undefined} map
 */
export function filterRecords(mods, map) {
  if (!isPlain(map)) return map;
  let out = null;
  for (const [id, rec] of Object.entries(map)) {
    if (recordAvailable(mods, rec)) continue;
    if (!out) out = { ...map };
    delete out[id];
  }
  return out ?? map;
}

/**
 * The bonds of a record under these switches: its own `bonds` minus what every DISABLED pack contributed through
 * `packBonds` (`{ packRhine: ['rhineShip'] }` = 谬因 is a 莱茵生命 member only while that pack is on). Never mutates
 * its input and returns the original array when there is nothing to take out, so an unmodded match is byte-identical.
 * @param {Record<string, boolean>|null|undefined} mods
 * @param {any} rec
 */
export function effectiveBonds(mods, rec) {
  const own = isPlain(rec) && Array.isArray(rec.bonds) ? rec.bonds : null;
  const extra = isPlain(rec) && isPlain(rec[PACK_BONDS_FIELD]) ? rec[PACK_BONDS_FIELD] : null;
  if (!own || !own.length || !extra) return own || [];
  let drop = null;
  for (const [key, ids] of Object.entries(extra)) {
    if (packEnabled(mods, key) || !Array.isArray(ids)) continue;
    for (const id of ids) {
      if (typeof id !== 'string' || !own.includes(id)) continue;
      (drop ||= new Set()).add(id);
    }
  }
  if (!drop) return own;
  return own.filter((id) => !drop.has(id));
}

/** The fields a bond record names its chess members in (tools/build-data.mjs buildBonds `members` / `visibleMembers`). */
const MEMBER_FIELDS = Object.freeze(['members', 'visibleMembers']);

/**
 * `map` with every member list cleared of the chess a DISABLED pack added to it, or `map` itself when nothing is
 * removed (so an all-off room shares the original object, not one copied record).
 *
 * `packBonds` (= what a pack contributed TO a record) is the other direction of the same idea; this is what a pack added
 * INSIDE a record of its own. A bond's `members` / `visibleMembers` name chess ids, and a dropped chess record does not
 * drop what points at it: a pack's operator leaves `chess.json`, but a bond that outlives it — an official 盟约 the
 * ported operator joins — would keep listing it, and the 盟约 member list would draw a row for a piece this room does
 * not contain. The switch makes a pack's content invisible; it must not leave a phantom in a list.
 *
 * The record names its own additions, so this needs no cross-file knowledge and no reference validation (that is
 * `test/data.test.js`'s job, against the committed all-packs-on data).
 * @param {Record<string, boolean>|null|undefined} mods
 * @param {Record<string, any>|null|undefined} map
 */
export function withPackMembers(mods, map) {
  if (!isPlain(map)) return map;
  let out = null;
  for (const [id, rec] of Object.entries(map)) {
    if (!isPlain(rec) || !isPlain(rec[PACK_MEMBERS_FIELD])) continue;
    let next = null;
    // Which packs contributed to this record is itself pack bookkeeping: while a pack is off its entry leaves with it,
    // so the stripped record carries no trace of a switch the room never turned on.
    const contributions = Object.entries(rec[PACK_MEMBERS_FIELD]).filter(([key]) => packEnabled(mods, key));
    if (contributions.length !== Object.keys(rec[PACK_MEMBERS_FIELD]).length) {
      next = { ...rec, [PACK_MEMBERS_FIELD]: Object.fromEntries(contributions) };
      if (!contributions.length) delete next[PACK_MEMBERS_FIELD];
    }
    for (const field of MEMBER_FIELDS) {
      const list = rec[field];
      if (!Array.isArray(list) || !list.length) continue;
      const drop = new Set();
      for (const [key, ids] of Object.entries(rec[PACK_MEMBERS_FIELD])) {
        if (packEnabled(mods, key) || !Array.isArray(ids)) continue;
        for (const x of ids) if (typeof x === 'string') drop.add(x);
      }
      const trimmed = drop.size ? list.filter((m) => !drop.has(m)) : list;
      if (trimmed.length === list.length) continue;
      if (!next) next = { ...rec };
      next[field] = trimmed;
    }
    if (next) { if (!out) out = { ...map }; out[id] = next; }
  }
  return out ?? map;
}

/**
 * One data FILE of `data/*.json` without the content the switches leave off. `backups.json` is the only file whose
 * records are nested (its `units` are 补位 bodies and its `diy.operators` are 自选 picks, and a pack may make one of
 * those EXISTING operators join a new 盟约 through `packBonds`); every other file is an id → record map.
 *
 * Returns `json` itself when nothing is dropped, so the all-off room (the default, every test, every golden scenario)
 * holds the very same object.
 * @param {Record<string, boolean>|null|undefined} mods
 * @param {string} name the file's data name ('chess', 'bonds', …, or a path-less basename)
 * @param {any} json
 */
export function filterFile(mods, name, json) {
  if (!isPlain(json)) return json;
  if (name !== 'backups') {
    // chess / items / bonds / … : drop the packs' own records, then put back any VALUE a disabled pack replaced
    // (packRestore — 六.F's re-tiered 白面鸮 / 塞雷娅), and only THEN take back what a disabled pack contributed to the
    // survivors (packBonds) and clear its additions out of their lists (packMembers). Restore must come first: the
    // value it puts back is the all-packs-on one, so a `rhineShip` inside it still has to be stripped afterwards.
    const kept = withPackRestore(mods, filterRecords(mods, json));
    return withPackMembers(mods, withPackBonds(mods, kept));
  }
  const units = withPackBonds(mods, filterRecords(mods, json.units));
  const diy = json.diy;
  const operators = diy && isPlain(diy.operators) ? withPackBonds(mods, filterRecords(mods, diy.operators)) : null;
  if (units === json.units && operators === diy?.operators) return json;
  return { ...json, units, ...(operators ? { diy: { ...diy, operators } } : {}) };
}

/**
 * `map` with each record's `bonds` replaced by `effectiveBonds` where a DISABLED pack contributed one, or `map` itself
 * when no record loses anything (so an all-off room shares the original object and does not copy a single record).
 * @param {Record<string, boolean>|null|undefined} mods
 * @param {Record<string, any>|null|undefined} map
 */
export function withPackBonds(mods, map) {
  if (!isPlain(map)) return map;
  let out = null;
  for (const [id, rec] of Object.entries(map)) {
    if (!isPlain(rec) || !isPlain(rec[PACK_BONDS_FIELD])) continue;
    const bonds = effectiveBonds(mods, rec);
    if (bonds === rec.bonds) continue;
    if (!out) out = { ...map };
    out[id] = { ...rec, bonds };
  }
  return out ?? map;
}

/**
 * A whole loaded data set (`{ chess, bonds, …, backups }`) without the content the switches leave off — what the server
 * builds `GameData` from; the client calls `filterFile` per file instead.
 * @param {Record<string, boolean>|null|undefined} mods
 * @param {Record<string, any>|null|undefined} data
 */
export function filterRawData(mods, data) {
  if (!isPlain(data)) return data;
  let out = null;
  for (const [name, json] of Object.entries(data)) {
    const filtered = filterFile(mods, name, json);
    if (filtered === json) continue;
    if (!out) out = { ...data };
    out[name] = filtered;
  }
  return out ?? data;
}

const clonePlain = (v) => (v == null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v)));

function collectDataPackTags(rec) {
  if (!isPlain(rec)) return [];
  const tags = new Set();
  const add = (v) => {
    if (typeof v === 'string' && DATA_PACK_SET.has(v)) tags.add(v);
    else if (Array.isArray(v)) for (const x of v) if (typeof x === 'string' && DATA_PACK_SET.has(x)) tags.add(x);
  };
  add(rec[PACK_ID_FIELD]);
  for (const field of [PACK_BONDS_FIELD, PACK_MEMBERS_FIELD, PACK_RESTORE_FIELD]) {
    if (isPlain(rec[field])) for (const k of Object.keys(rec[field])) if (DATA_PACK_SET.has(k)) tags.add(k);
  }
  return [...tags];
}

function activeDataPacks(mods, rec) {
  if (!isPlain(rec)) return [];
  const out = [];
  for (const k of collectDataPackTags(rec)) if (packEnabled(mods, k)) out.push(k);
  return out;
}

function recordOwningPackEnabled(mods, rec) {
  if (!isPlain(rec) || rec[PACK_ID_FIELD] == null) return false;
  return packEnabled(mods, rec[PACK_ID_FIELD]);
}

function uniqPush(arr, items) {
  if (!Array.isArray(items) || !items.length) return Array.isArray(arr) ? arr : [];
  const base = Array.isArray(arr) ? arr.slice() : [];
  const seen = new Set(base);
  for (const x of items) {
    if (typeof x === 'string' && !seen.has(x)) { seen.add(x); base.push(x); }
  }
  return base;
}

/**
 * 判断 mods 中是否开启了至少一个跨版本数据包（6 个需要数据表叠加的内容包之一）。
 * @param {Record<string, boolean>|null|undefined} mods
 */
export function hasDataPacksOn(mods) {
  if (!isPlain(mods)) return false;
  return DATA_PACK_KEYS.some((k) => packEnabled(mods, k));
}

/**
 * 从默认版本数据中抽取所有属于各内容包的增量目录（棋子、盟约、装备、效果、特质、召唤物与自选/补位条目）。
 * 返回纯 JSON 可序列化对象，可安全通过 Worker / Child IPC 传给非默认版本对局宿主。
 * @param {Record<string, any>|null|undefined} defaultData
 */
export function extractPackCatalog(defaultData) {
  if (!isPlain(defaultData) || !isPlain(defaultData.chess)) return null;
  const chess = {};
  const bonds = {};
  const items = {};
  const effects = {};
  const garrisons = {};
  const tokens = {};
  const diyOperators = {};
  const backupUnits = {};

  const srcChess = defaultData.chess;
  const srcBonds = isPlain(defaultData.bonds) ? defaultData.bonds : {};
  const srcItems = isPlain(defaultData.items) ? defaultData.items : {};
  const srcEffects = isPlain(defaultData.effects) ? defaultData.effects : {};
  const srcGarrisons = isPlain(defaultData.garrisons) ? defaultData.garrisons : {};
  const srcTokens = isPlain(defaultData.tokens) ? defaultData.tokens : {};

  const wantedChess = new Set();
  for (const [bid, bRec] of Object.entries(srcBonds)) {
    if (!collectDataPackTags(bRec).length) continue;
    bonds[bid] = clonePlain(bRec);
    if (bRec[PACK_ID_FIELD] != null) {
      for (const m of [...(bRec.members || []), ...(bRec.visibleMembers || [])]) {
        if (typeof m === 'string' && Object.hasOwn(srcChess, m)) wantedChess.add(m);
      }
    }
    if (isPlain(bRec[PACK_MEMBERS_FIELD])) {
      for (const list of Object.values(bRec[PACK_MEMBERS_FIELD])) {
        if (Array.isArray(list)) for (const m of list) if (typeof m === 'string' && Object.hasOwn(srcChess, m)) wantedChess.add(m);
      }
    }
    if (isPlain(bRec[PACK_RESTORE_FIELD])) {
      for (const prev of Object.values(bRec[PACK_RESTORE_FIELD])) {
        if (!isPlain(prev)) continue;
        const oldSet = new Set(Array.isArray(prev.members) ? prev.members : []);
        for (const m of [...(bRec.members || []), ...(bRec.visibleMembers || [])]) {
          if (typeof m === 'string' && !oldSet.has(m) && Object.hasOwn(srcChess, m)) wantedChess.add(m);
        }
      }
    }
  }

  for (const [cid, cRec] of Object.entries(srcChess)) {
    if (collectDataPackTags(cRec).length) wantedChess.add(cid);
  }
  const queue = [...wantedChess];
  while (queue.length) {
    const cid = queue.pop();
    const cRec = srcChess[cid];
    if (!isPlain(cRec) || Object.hasOwn(chess, cid)) continue;
    chess[cid] = clonePlain(cRec);
    for (const ref of [cRec.goldenId, cRec.baseId, cRec.upgradeChessId]) {
      if (typeof ref === 'string' && Object.hasOwn(srcChess, ref) && !Object.hasOwn(chess, ref)) {
        wantedChess.add(ref);
        queue.push(ref);
      }
    }
  }

  for (const [id, rec] of Object.entries(srcItems)) {
    if (!collectDataPackTags(rec).length) continue;
    items[id] = clonePlain(rec);
    if (typeof rec.effectId === 'string' && Object.hasOwn(srcEffects, rec.effectId) && !Object.hasOwn(effects, rec.effectId)) {
      effects[rec.effectId] = clonePlain(srcEffects[rec.effectId]);
    }
  }
  for (const bRec of Object.values(bonds)) {
    if (typeof bRec.effectId === 'string' && Object.hasOwn(srcEffects, bRec.effectId) && !Object.hasOwn(effects, bRec.effectId)) {
      effects[bRec.effectId] = clonePlain(srcEffects[bRec.effectId]);
    }
  }
  for (const [id, rec] of Object.entries(srcEffects)) {
    if (collectDataPackTags(rec).length && !Object.hasOwn(effects, id)) effects[id] = clonePlain(rec);
  }
  for (const [id, rec] of Object.entries(srcGarrisons)) {
    if (collectDataPackTags(rec).length) garrisons[id] = clonePlain(rec);
  }
  for (const [id, rec] of Object.entries(srcTokens)) {
    if (collectDataPackTags(rec).length) tokens[id] = clonePlain(rec);
  }
  for (const cRec of Object.values(chess)) {
    for (const gid of Array.isArray(cRec.garrisonIds) ? cRec.garrisonIds : []) {
      if (typeof gid === 'string' && Object.hasOwn(srcGarrisons, gid) && !Object.hasOwn(garrisons, gid)) {
        garrisons[gid] = clonePlain(srcGarrisons[gid]);
      }
    }
    for (const tk of Array.isArray(cRec.tokens) ? cRec.tokens : []) {
      const tid = typeof tk === 'string' ? tk : tk?.id;
      if (typeof tid === 'string' && Object.hasOwn(srcTokens, tid) && !Object.hasOwn(tokens, tid)) {
        tokens[tid] = clonePlain(srcTokens[tid]);
      }
    }
    const skToks = [cRec.skill?.overrideTokenKey, ...(Array.isArray(cRec.skills) ? cRec.skills.map((s) => s?.overrideTokenKey) : [])];
    for (const tid of skToks) {
      if (typeof tid === 'string' && Object.hasOwn(srcTokens, tid) && !Object.hasOwn(tokens, tid)) {
        tokens[tid] = clonePlain(srcTokens[tid]);
      }
    }
  }

  const diySrc = isPlain(defaultData.backups?.diy?.operators) ? defaultData.backups.diy.operators : {};
  for (const [k, rec] of Object.entries(diySrc)) {
    if (collectDataPackTags(rec).length) diyOperators[k] = clonePlain(rec);
  }
  const unitsSrc = isPlain(defaultData.backups?.units) ? defaultData.backups.units : {};
  for (const [k, rec] of Object.entries(unitsSrc)) {
    if (collectDataPackTags(rec).length) backupUnits[k] = clonePlain(rec);
  }

  return { chess, bonds, items, effects, garrisons, tokens, diyOperators, backupUnits };
}

/**
 * 将已开启的内容包目录叠加到非默认官方版本（V2_1 / V3_1 / V3_1_1）的数据表上。
 * - 默认版本（无 config.version 或等于 'act2autochess'）或未开启任何数据包时原样返回，保证零开销与逐字节一致。
 * - 按 (charId, isGolden) 合并目标版本已存在的干员，避免商店与图鉴出现重复干员；对冲突的旧 ID 安全重命名为 pack_<origId>。
 * @param {Record<string, boolean>|null|undefined} mods
 * @param {Record<string, any>|null|undefined} data
 * @param {ReturnType<extractPackCatalog>|null|undefined} catalog
 */
export function overlayPackData(mods, data, catalog) {
  if (!isPlain(data) || !isPlain(catalog) || !hasDataPacksOn(mods)) return data;
  const ver = data.config?.version;
  if (!ver || ver === 'act2autochess') return data;

  const chess = isPlain(data.chess) ? { ...data.chess } : {};
  const bonds = isPlain(data.bonds) ? { ...data.bonds } : {};
  const items = isPlain(data.items) ? { ...data.items } : {};
  const effects = isPlain(data.effects) ? { ...data.effects } : {};
  const garrisons = isPlain(data.garrisons) ? { ...data.garrisons } : {};
  const tokens = isPlain(data.tokens) ? { ...data.tokens } : {};
  let backups = data.backups;

  // 只用目标版本原生棋子建索引，防止后续新增棋子反向误合并
  const targetByChar = new Map();
  for (const [tid, tRec] of Object.entries(data.chess || {})) {
    if (!isPlain(tRec) || typeof tRec.charId !== 'string') continue;
    const ck = `${tRec.charId}\u0000${tRec.isGolden ? 1 : 0}`;
    if (!targetByChar.has(ck) || (tRec.visible !== false && !tRec.isHidden)) targetByChar.set(ck, tid);
  }

  const catBonds = isPlain(catalog.bonds) ? catalog.bonds : {};
  const activeOwnBondIds = new Set(
    Object.entries(catBonds)
      .filter(([, bRec]) => bRec?.[PACK_ID_FIELD] != null && packEnabled(mods, bRec[PACK_ID_FIELD]))
      .map(([bid]) => bid),
  );

  const idMap = new Map();
  const copiedByChar = new Map();
  const addedChessIds = [];
  const wantedGarrisons = new Set();
  const wantedTokens = new Set();
  const skippedHidden = [];

  for (const [origId, rec] of Object.entries(catalog.chess || {})) {
    if (!isPlain(rec) || typeof rec.charId !== 'string') continue;
    const ck = `${rec.charId}\u0000${rec.isGolden ? 1 : 0}`;
    const active = activeDataPacks(mods, rec);
    const existingId = targetByChar.get(ck);

    if (existingId) {
      idMap.set(origId, existingId);
      if (!active.length) continue;
      const cur = chess[existingId];
      const next = { ...cur };
      let addedBonds = [];
      let addedGarrisons = [];
      const nextPackBonds = isPlain(next[PACK_BONDS_FIELD]) ? { ...next[PACK_BONDS_FIELD] } : {};

      for (const pk of active) {
        const pb = isPlain(rec[PACK_BONDS_FIELD]) && Array.isArray(rec[PACK_BONDS_FIELD][pk]) ? rec[PACK_BONDS_FIELD][pk] : null;
        if (pb) {
          addedBonds = uniqPush(addedBonds, pb);
          nextPackBonds[pk] = uniqPush(nextPackBonds[pk], pb);
        }
        if (packEnabled(mods, pk) && rec[PACK_ID_FIELD] != null && ((Array.isArray(rec[PACK_ID_FIELD]) && rec[PACK_ID_FIELD].includes(pk)) || rec[PACK_ID_FIELD] === pk)) {
          const packBondsOnly = (Array.isArray(rec.bonds) ? rec.bonds : []).filter((b) => activeOwnBondIds.has(b));
          if (packBondsOnly.length) {
            addedBonds = uniqPush(addedBonds, packBondsOnly);
            nextPackBonds[pk] = uniqPush(nextPackBonds[pk], packBondsOnly);
          }
          if (Array.isArray(rec.garrisonIds) && rec.garrisonIds.length) {
            addedGarrisons = uniqPush(addedGarrisons, rec.garrisonIds);
          }
        }
        const pr = isPlain(rec[PACK_RESTORE_FIELD]) && isPlain(rec[PACK_RESTORE_FIELD][pk]) ? rec[PACK_RESTORE_FIELD][pk] : null;
        if (pr) {
          if (Object.hasOwn(pr, 'visible')) next.visible = rec.visible;
          if (Object.hasOwn(pr, 'isHidden')) next.isHidden = rec.isHidden;
          if (Array.isArray(pr.bonds)) {
            const oldB = new Set(pr.bonds);
            const deltaB = (Array.isArray(rec.bonds) ? rec.bonds : []).filter((b) => !oldB.has(b) && (activeOwnBondIds.has(b) || Object.hasOwn(bonds, b)));
            if (deltaB.length) {
              addedBonds = uniqPush(addedBonds, deltaB);
              nextPackBonds[pk] = uniqPush(nextPackBonds[pk], deltaB);
            }
          }
          if (Array.isArray(pr.garrisonIds)) {
            const oldG = new Set(pr.garrisonIds);
            const deltaG = (Array.isArray(rec.garrisonIds) ? rec.garrisonIds : []).filter((g) => !oldG.has(g));
            if (deltaG.length) addedGarrisons = uniqPush(addedGarrisons, deltaG);
          }
        }
      }
      if (addedBonds.length) {
        next.bonds = uniqPush(next.bonds, addedBonds);
        next[PACK_BONDS_FIELD] = nextPackBonds;
      }
      if (addedGarrisons.length) {
        next.garrisonIds = uniqPush(next.garrisonIds, addedGarrisons);
        for (const gid of addedGarrisons) wantedGarrisons.add(gid);
      }
      chess[existingId] = next;
      continue;
    }

    if (!active.length) continue;
    // 如 5 费白面鸮这类只作 packRestore 隐藏替身的记录，在无该角色的目标版本里不再制造隐藏幽灵格
    if (rec.isHidden === true && rec.visible === false && rec[PACK_ID_FIELD] == null) {
      skippedHidden.push([origId, ck]);
      continue;
    }

    const newId = Object.hasOwn(chess, origId) ? `pack_${origId}` : origId;
    idMap.set(origId, newId);
    if (!copiedByChar.has(ck) || (rec.visible !== false && !rec.isHidden)) copiedByChar.set(ck, newId);
    const copy = clonePlain(rec);
    copy.chessId = newId;
    if (newId !== origId) copy.origChessId = origId;
    chess[newId] = copy;
    addedChessIds.push(newId);
    for (const gid of Array.isArray(copy.garrisonIds) ? copy.garrisonIds : []) wantedGarrisons.add(gid);
    for (const tk of Array.isArray(copy.tokens) ? copy.tokens : []) wantedTokens.add(typeof tk === 'string' ? tk : tk?.id);
    if (copy.skill?.overrideTokenKey) wantedTokens.add(copy.skill.overrideTokenKey);
    for (const sk of Array.isArray(copy.skills) ? copy.skills : []) if (sk?.overrideTokenKey) wantedTokens.add(sk.overrideTokenKey);
  }

  for (const [origId, ck] of skippedHidden) {
    const mapped = copiedByChar.get(ck);
    if (mapped) idMap.set(origId, mapped);
  }

  // 安全拷贝所需特质（遇到目标版本不同用途的同名 id 时重命名为 pack_<gid>）
  const garrisonMap = new Map();
  for (const gid of wantedGarrisons) {
    if (typeof gid !== 'string' || !Object.hasOwn(catalog.garrisons || {}, gid)) continue;
    const gRec = catalog.garrisons[gid];
    if (!Object.hasOwn(garrisons, gid)) {
      garrisons[gid] = clonePlain(gRec);
      garrisonMap.set(gid, gid);
    } else if (garrisons[gid]?.desc === gRec?.desc) {
      garrisonMap.set(gid, gid);
    } else {
      const alt = `pack_${gid}`;
      const gCopy = clonePlain(gRec);
      gCopy.garrisonId = alt;
      garrisons[alt] = gCopy;
      garrisonMap.set(gid, alt);
    }
  }
  for (const tid of wantedTokens) {
    if (typeof tid === 'string' && !Object.hasOwn(tokens, tid) && Object.hasOwn(catalog.tokens || {}, tid)) {
      tokens[tid] = clonePlain(catalog.tokens[tid]);
    }
  }

  // 盟约叠加：新增整条内容包盟约，及向已有盟约补充成员
  const mapMemberList = (list) => {
    const out = [];
    const seen = new Set();
    for (const mid of Array.isArray(list) ? list : []) {
      const resolved = idMap.get(mid) ?? (Object.hasOwn(chess, mid) ? mid : null);
      if (typeof resolved === 'string' && Object.hasOwn(chess, resolved) && !seen.has(resolved)) {
        seen.add(resolved);
        out.push(resolved);
      }
    }
    return out;
  };

  for (const [bid, bRec] of Object.entries(catBonds)) {
    if (!isPlain(bRec)) continue;
    if (bRec[PACK_ID_FIELD] != null && packEnabled(mods, bRec[PACK_ID_FIELD])) {
      const existingBond = Object.hasOwn(bonds, bid) && isPlain(bonds[bid]) ? bonds[bid] : null;
      const nextB = clonePlain(bRec);
      const mappedMembers = Array.isArray(nextB.members) ? mapMemberList(nextB.members) : [];
      const mappedVisible = Array.isArray(nextB.visibleMembers) ? mapMemberList(nextB.visibleMembers) : [];
      if (Array.isArray(nextB.members) || Array.isArray(existingBond?.members)) {
        nextB.members = uniqPush(existingBond?.members, mappedMembers);
      }
      if (Array.isArray(nextB.visibleMembers) || Array.isArray(existingBond?.visibleMembers)) {
        nextB.visibleMembers = uniqPush(existingBond?.visibleMembers, mappedVisible);
      }
      bonds[bid] = nextB;
      if (typeof bRec.effectId === 'string' && Object.hasOwn(catalog.effects || {}, bRec.effectId)) {
        effects[bRec.effectId] = clonePlain(catalog.effects[bRec.effectId]);
      }
      continue;
    }
    if (!Object.hasOwn(bonds, bid)) continue;
    const active = activeDataPacks(mods, bRec);
    if (!active.length) continue;
    let addedM = [];
    let addedV = [];
    const curB = { ...bonds[bid] };
    const nextPackMembers = isPlain(curB[PACK_MEMBERS_FIELD]) ? { ...curB[PACK_MEMBERS_FIELD] } : {};
    for (const pk of active) {
      const pm = isPlain(bRec[PACK_MEMBERS_FIELD]) && Array.isArray(bRec[PACK_MEMBERS_FIELD][pk]) ? bRec[PACK_MEMBERS_FIELD][pk] : null;
      if (pm) {
        const mapped = mapMemberList(pm);
        addedM = uniqPush(addedM, mapped);
        addedV = uniqPush(addedV, mapped);
        nextPackMembers[pk] = uniqPush(nextPackMembers[pk], mapped);
      }
      const pr = isPlain(bRec[PACK_RESTORE_FIELD]) && isPlain(bRec[PACK_RESTORE_FIELD][pk]) ? bRec[PACK_RESTORE_FIELD][pk] : null;
      if (pr && Array.isArray(pr.members)) {
        const oldSet = new Set(pr.members);
        const deltaM = mapMemberList((bRec.members || []).filter((m) => !oldSet.has(m)));
        const deltaV = mapMemberList((bRec.visibleMembers || bRec.members || []).filter((m) => !oldSet.has(m)));
        addedM = uniqPush(addedM, deltaM);
        addedV = uniqPush(addedV, deltaV);
        nextPackMembers[pk] = uniqPush(nextPackMembers[pk], deltaM);
      }
    }
    if (addedM.length || addedV.length) {
      curB.members = uniqPush(curB.members, addedM);
      curB.visibleMembers = uniqPush(curB.visibleMembers, addedV);
      if (Object.keys(nextPackMembers).length) curB[PACK_MEMBERS_FIELD] = nextPackMembers;
      bonds[bid] = curB;
    }
  }

  // 回写新增棋子的 goldenId / baseId / upgradeChessId / garrisonIds（且更新既有棋子新增重命名特质 id）
  for (const newId of addedChessIds) {
    const c = chess[newId];
    if (c.goldenId && idMap.has(c.goldenId)) c.goldenId = idMap.get(c.goldenId);
    if (c.baseId && idMap.has(c.baseId)) c.baseId = idMap.get(c.baseId);
    if (c.upgradeChessId && idMap.has(c.upgradeChessId)) c.upgradeChessId = idMap.get(c.upgradeChessId);
    if (Array.isArray(c.garrisonIds)) c.garrisonIds = c.garrisonIds.map((g) => garrisonMap.get(g) ?? g);
  }
  for (const tid of Object.values(targetByChar.size ? Object.fromEntries(targetByChar) : {})) {
    const c = chess[tid];
    if (c && Array.isArray(c.garrisonIds) && garrisonMap.size) {
      const remapped = c.garrisonIds.map((g) => garrisonMap.get(g) ?? g);
      if (remapped.some((g, i) => g !== c.garrisonIds[i])) chess[tid] = { ...c, garrisonIds: remapped };
    }
  }

  // 装备 / 效果 / 独立召唤物
  for (const [id, rec] of Object.entries(catalog.items || {})) {
    if (!isPlain(rec)) continue;
    if (recordOwningPackEnabled(mods, rec)) {
      if (!Object.hasOwn(items, id) || items[id]?.name === rec.name) {
        items[id] = clonePlain(rec);
        if (typeof rec.effectId === 'string' && Object.hasOwn(catalog.effects || {}, rec.effectId)) {
          effects[rec.effectId] = clonePlain(catalog.effects[rec.effectId]);
        }
      }
    } else if (Object.hasOwn(items, id) && items[id]?.name === rec.name) {
      const active = activeDataPacks(mods, rec);
      if (active.length) items[id] = clonePlain(rec);
    }
  }
  for (const [id, rec] of Object.entries(catalog.effects || {})) {
    if (!isPlain(rec)) continue;
    if (recordOwningPackEnabled(mods, rec) && (!Object.hasOwn(effects, id) || effects[id]?.name === rec.name)) {
      effects[id] = clonePlain(rec);
    } else if (Object.hasOwn(effects, id) && rec.name && effects[id]?.name === rec.name && activeDataPacks(mods, rec).length) {
      effects[id] = clonePlain(rec);
    }
  }
  for (const [id, rec] of Object.entries(catalog.tokens || {})) {
    if (!isPlain(rec)) continue;
    if (recordOwningPackEnabled(mods, rec) && !Object.hasOwn(tokens, id)) tokens[id] = clonePlain(rec);
  }
  for (const [id, rec] of Object.entries(catalog.garrisons || {})) {
    if (!isPlain(rec)) continue;
    if (recordOwningPackEnabled(mods, rec) && !Object.hasOwn(garrisons, id)) garrisons[id] = clonePlain(rec);
  }

  // 自选 / 补位中的包贡献（如 谬因 加入 莱茵生命）
  const catDiy = isPlain(catalog.diyOperators) ? catalog.diyOperators : {};
  const catUnits = isPlain(catalog.backupUnits) ? catalog.backupUnits : {};
  if (isPlain(backups)) {
    let diyOps = backups.diy?.operators;
    let units = backups.units;
    for (const [k, rec] of Object.entries(catDiy)) {
      const active = activeDataPacks(mods, rec);
      if (!active.length || !isPlain(diyOps)) continue;
      if (Object.hasOwn(diyOps, k)) {
        const cur = diyOps[k];
        let merged = cur.bonds;
        const pb = isPlain(cur[PACK_BONDS_FIELD]) ? { ...cur[PACK_BONDS_FIELD] } : {};
        for (const pk of active) {
          const add = rec[PACK_BONDS_FIELD]?.[pk];
          if (Array.isArray(add) && add.length) {
            merged = uniqPush(merged, add);
            pb[pk] = uniqPush(pb[pk], add);
          }
        }
        if (merged !== cur.bonds) {
          if (diyOps === backups.diy.operators) diyOps = { ...diyOps };
          diyOps[k] = { ...cur, bonds: merged, [PACK_BONDS_FIELD]: pb };
        }
      } else if (recordOwningPackEnabled(mods, rec)) {
        if (diyOps === backups.diy.operators) diyOps = { ...diyOps };
        diyOps[k] = clonePlain(rec);
      }
    }
    for (const [k, rec] of Object.entries(catUnits)) {
      if (recordOwningPackEnabled(mods, rec) && isPlain(units) && !Object.hasOwn(units, k)) {
        if (units === backups.units) units = { ...units };
        units[k] = clonePlain(rec);
      }
    }
    if (diyOps !== backups.diy?.operators || units !== backups.units) {
      backups = {
        ...backups,
        ...(diyOps !== backups.diy?.operators ? { diy: { ...backups.diy, operators: diyOps } } : {}),
        ...(units !== backups.units ? { units } : {}),
      };
    }
  }

  return { ...data, chess, bonds, items, effects, garrisons, tokens, ...(backups !== undefined ? { backups } : {}) };
}

