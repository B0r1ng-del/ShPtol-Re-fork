// server/versions.js — the official versions this server offers (DESIGN §35.23, M1; the registry: shared/versions.js;
// which ones: server/http/config.js versionsFrom). One service per server, built at boot:
//
//   * at boot, each enabled non-default version's content identity: its data/versions/<slug>/ files hashed (bytes only,
//     no JSON parse; server/plugins/identity.js versionContentOf) beside the vanilla code — a `cs` of its own — and its
//     config.json's modes read (small: offered() and the welcome need no full load). A version whose directory is missing
//     or unreadable is warned about and stays disabled;
//   * on first use (a room of that version, its manifest, its match host), its data — loadData of its directory,
//     deep-frozen, kept for the process —, its official-bounds snapshot (shared/plugins/officialBounds.js
//     officialBoundsOf: its own maxima, never the main process's cache) and its manifest (contentIndexOf: data URLs under
//     /data/versions/<slug>/, `version`, `bounds`);
//   * the default version (act2autochess) is the server's vanilla content: content(DEFAULT) is the vanilla shape, its
//     data the server's own; nothing of it changes.
//
// API (the lobby, the static server, the match hosts, /healthz):
//   ids / defaultId / nonDefault           enabled ids in registry order, the server's default, the enabled others
//   isEnabled(id), entry(id)               the registry entry of an enabled id, else null
//   available(id)                          enabled and playable: another version's data loads (loaded on first use; a
//                                          failed load is remembered — create / proposeVersion refuse it, welcome omits it)
//   csOf(id), idOfCs(cs)                   a version's cs (the vanilla cs for the default) and back
//   content(id)                            the room content base: frozen { cs, vanilla: true, version, plugins: [] }
//                                          (the default: { cs, vanilla: true, plugins: [] }, no `version`)
//   data(id), dataOfCs(cs)                 the version's data (lazy), null for a disabled id
//   offered(id, roomMode)                  the DIFFICULTIES whose official mode the version has for that room mode
//   welcome()                              welcome.versions (DESIGN §35.23), or null when only act2autochess is enabled
//   file(cs16, rel)                        GET /cs/<cs16>/index.json and /cs/<cs16>/bounds/official.json of a version
//   servedDirs()                           the absolute data directories /data/versions/ may serve (static.js, buildTag)
//   stats()                                { enabled, default, loaded }
//   get(cs), dataBytes(cs)                 the match hosts' contents interface (server/match/host/index.js kind
//                                          'version'): the hash input, the bounds snapshot and the data bytes, read from
//                                          disk at each host start (the host checks every sha256 against the hash input)

import fs from 'node:fs';
import path from 'node:path';
import { DIFFICULTIES, modeIdFor } from '../shared/constants.js';
import { DEFAULT_VERSION, VERSIONS, versionById, versionSlug } from '../shared/versions.js';
import { canonicalJson, csUrlPart } from '../shared/plugins/identity.js';
import { officialBoundsOf } from '../shared/plugins/officialBounds.js';
import { DATA_DIR, VERSION_DATA_FILES, getData, loadData, versionDataDir } from './data.js';
import { extractPackCatalog } from '../shared/packData.js';
import { contentIndexOf, nodeSha256, versionContentOf } from './plugins/identity.js';
import { workshopTouchedFiles } from './workshop.js';

const noopLog = { info() {}, warn() {}, error() {}, debug() {} };
const JSON_TYPE = 'application/json; charset=utf-8';

/**
 * The version service of one server (see the header).
 * @param {{ enabled: string[], defaultId?: string, dataDir?: string,
 *   vanilla: { cs: string, app: string, sim: string, simFiles: Record<string, string> },
 *   defaultData?: Readonly<Record<string, any>> | null, log?: { info?: Function, warn: Function, error?: Function } }} opts
 *   enabled / defaultId: versionsFrom's; dataDir: the server's data directory (versions/<slug>/ under it); vanilla: the
 *   server's vanilla content (server/plugins/identity.js); defaultData: the server's data (the default version's)
 */
/** @typedef {{ id: string, type: string, difficulty: string, name: string, code: string, sortId: number }} ModeInfo */

/**
 * The compact mode list of a config.json (the room modes the lobby offers; never the LOCAL tutorial), sortId order.
 * @param {any} config
 * @returns {ModeInfo[]}
 */
function modeInfoOf(config) {
  const modes = config?.modes && typeof config.modes === 'object' ? config.modes : {};
  return Object.entries(modes)
    .filter(([, m]) => m && (m.type === 'SINGLE' || m.type === 'MULTI'))
    .map(([id, m]) => ({ id, type: m.type, difficulty: m.difficulty, name: m.name, code: m.code ?? '', sortId: Number.isFinite(m.sortId) ? m.sortId : 0 }))
    .sort((a, b) => a.sortId - b.sortId || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function createVersionSets({ enabled, defaultId = DEFAULT_VERSION, dataDir = DATA_DIR, vanilla, defaultData = null, packs = null, log = noopLog }) {
  // ★ 规程 / 第二期上半这些「非默认版本」是**第二份数据根**，所以创意工坊的包必须像叠加默认数据那样叠加它们（DESIGN
  // §36 / §35.22）。`packs` 是装配路径**裁剪之后**那一份（server/index.js 的 `pruned.packs`），与喂给 `loadData` 的
  // 是同一个数组 —— 传包时 `loadData` 不再自己读盘，因此被 `applyModRegistry` / `adjudicatePackGraph` /
  // `dropUnavailablePreDispatchPacks` 裁掉的包不会从版本这条支路偷偷回来。没有包时它是 `null` / `[]`，
  // 下面每一次判断都短路 ⇒ 版本的身份、字节、行为与从前逐字节相同。
  const packList = Array.isArray(packs) ? packs : [];
  /** The data files any pack touches (merged bodies only exist for these; `units` already mapped to `backups`). */
  const touched = packList.length ? workshopTouchedFiles({ packs: packList }) : new Set();

  let packCatalogMemo = undefined;
  const packCatalog = () => {
    if (packCatalogMemo === undefined) {
      const base = defaultData || getData();
      packCatalogMemo = base ? extractPackCatalog(base) : null;
    }
    return packCatalogMemo;
  };
  /** @type {Map<string, { entry: import('../shared/versions.js').OfficialVersion, dir: string, slug: string,
   *   content: NonNullable<ReturnType<typeof versionContentOf>>, modes: Set<string>, modeInfo: ModeInfo[], data?: any, bounds?: any,
   *   boundsBody?: Buffer, index?: Buffer }>} */
  const others = new Map();
  const wanted = VERSIONS.map((v) => v.id).filter((id) => enabled.includes(id));
  for (const id of wanted) {
    if (id === DEFAULT_VERSION) continue;
    const entry = versionById(id);
    const dir = versionDataDir(id, dataDir);
    if (!entry || !dir) continue;
    const slug = versionSlug(entry);
    let modes, modeInfo;
    try {
      const config = JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'));
      modes = new Set(Object.keys(config?.modes && typeof config.modes === 'object' ? config.modes : {}));
      modeInfo = modeInfoOf(config);
    } catch (e) {
      log.warn(`[versions] ${id} disabled: cannot read ${path.join(dir, 'config.json')} (${e?.code || e?.message || e})`);
      continue;
    }
    // ★ 装了包时**不能**在这里定 `cs`：身份必须哈希**合并之后**那 16 张表（那才是对局里跑的、也是 HTTP 送出的字节），
    // 而合并要等数据加载。所以有包时先只做「目录里确有这些文件」的校验，`content` 留到第一次 `load()` 里算。
    // 没包时走原来的路径 —— 逐字节不变，且启动期不做 JSON 序列化。
    const bootContent = packList.length
      ? null
      : versionContentOf({ vanilla, dataDir: dir, dataUrl: `/data/versions/${slug}/`, version: id, log });
    if (bootContent) {
      const missing = VERSION_DATA_FILES.filter((f) => !bootContent.data[f]);
      if (missing.length) {
        log.warn(`[versions] ${id} disabled: ${missing.map((f) => `${f}.json`).join(', ')} missing in ${dir}`);
        continue;
      }
    } else if (packList.length) {
      const absent = VERSION_DATA_FILES.filter((f) => !fs.existsSync(path.join(dir, `${f}.json`)));
      if (absent.length) {
        log.warn(`[versions] ${id} disabled: ${absent.map((f) => `${f}.json`).join(', ')} missing in ${dir}`);
        continue;
      }
    } else {
      log.warn(`[versions] ${id} disabled: no data file in ${dir}`);
      continue;
    }
    others.set(id, { entry, dir, slug, content: bootContent, modes, modeInfo });
  }
  const ids = wanted.filter((id) => id === DEFAULT_VERSION || others.has(id));
  if (!ids.length) ids.push(DEFAULT_VERSION);
  const def = ids.includes(defaultId) ? defaultId : ids[0];
  if (def !== defaultId) log.warn(`[versions] default version "${defaultId}" is not available, using ${def}`);
  // ★ `cs` 现在是惰性的（装了包时要等合并后的数据），所以这张反查表也只能按需算 —— 提前建 Map 会在构造期解引用 null。
  const idOfCsLazy = (cs) => { for (const id of others.keys()) { const c = contentOf(id); if (c && c.cs === cs) return id; } return null; };
  const defaultModes = () => {
    const modes = (defaultData || getData())?.config?.modes;
    return new Set(Object.keys(modes && typeof modes === 'object' ? modes : {}));
  };
  const modesOf = (id, roomMode) => {
    const checkMode = (roomMode === 'crisis' || roomMode === 'ultimate') ? 'coop' : roomMode;
    const entry = ids.includes(id) ? versionById(id) : null;
    if (!entry || !entry.roomModes.includes(checkMode)) return [];
    const info = id === DEFAULT_VERSION ? modeInfoOf((defaultData || getData())?.config) : /** @type {any} */ (others.get(id)).modeInfo;
    const type = checkMode === 'solo' ? 'SINGLE' : 'MULTI';
    return info.filter((m) => m.type === type);
  };
  const laddered = (id, roomMode) => (roomMode === 'solo' || roomMode === 'coop') && modesOf(id, roomMode).some((m) => m.id !== modeIdFor(roomMode, m.difficulty));
  /** @type {Map<string, Readonly<Record<string, any>>>} */
  const contents = new Map();

  /**
   * The version's data, loaded once (deep-frozen by loadData). A load that throws or leaves a data file out (it passed the
   * boot checks: those hash the files and parse config.json only) is remembered: logged once, null from then on — the
   * 4.6–5.2 MB directory is never read again on the event loop at every room message.
   */
  /**
   * The version's content identity (`cs`, per-file sha256/bytes), computed once. When packs are installed the hash is
   * taken over the MERGED tables — the ones the match actually runs and `/data/versions/<slug>/` actually serves — so
   * the browser's own sha256 check (public/js/content.js loadVersionSet) agrees with what it downloaded. With no packs
   * this is the boot-time disk hash, unchanged.
   */
  const contentOf = (id) => {
    const v = others.get(id);
    if (!v) return null;
    if (v.content) return v.content;
    const data = load(id);
    if (!data) return null;
    // ★ 只把**被包触及**的表交给哈希器 — 与 HTTP 实际送出的字节一一对应（touched 走合并视图、其余走磁盘原文）。
    // 全都传进来会让未被触及的文件也被 `JSON.stringify` 一遍：那份字节和磁盘原文不同，于是 `cs` 说的和 HTTP 送的
    // 对不上，客户端（public/js/content.js loadVersionSet）会逐文件校验失败 —— 修 mod 反而把版本弄成打不开。
    const touchedData = {};
    for (const name of touched) if (Object.hasOwn(data, name)) touchedData[name] = data[name];
    v.content = versionContentOf({
      vanilla, dataDir: v.dir, dataUrl: `/data/versions/${v.slug}/`, version: id,
      merged: Object.keys(touchedData).length ? touchedData : null, log: /** @type {any} */ (log),
    });
    return v.content;
  };
  const load = (id) => {
    const v = others.get(id);
    if (!v || v.failed) return null;
    if (!v.data) {
      try {
        // ★ `workshopDir: null` 是**纪律**不是优化：不传它，`loadData` 会退回默认的 WORKSHOP_DIR 自己再扫一遍盘，
        // 拿到的是**未裁剪**的包集 —— 装配路径刚裁掉的那些会从这条支路整包回来，那道闸门对版本等于不存在。
        const data = loadData(v.dir, { log: /** @type {any} */ (log), expected: VERSION_DATA_FILES, workshopDir: null, packs: packList });
        const missing = VERSION_DATA_FILES.filter((f) => !(f in data));
        if (missing.length) throw new Error(`${missing.map((f) => `${f}.json`).join(', ')} not loaded`);
        const base = defaultData || getData();
        const extras = {};
        for (const k of ['stages-crisis', 'enemies-crisis']) {
          if (!(k in data) && base && k in base) extras[k] = base[k];
        }
        v.data = Object.keys(extras).length ? Object.freeze({ ...data, ...extras }) : data;
      } catch (e) {
        v.failed = e;
        log.error(`[versions] ${id} data failed to load from ${v.dir} — unavailable until the server restarts`, e);
        return null;
      }
      log.info?.(`[versions] ${id} data loaded (${Object.keys(v.data).length} files)`);
    }
    return v.data;
  };
  /** Its official-bounds snapshot and the served body (canonical JSON); null when its data failed to load. */
  const boundsOf = (id) => {
    const v = others.get(id);
    if (!v) return null;
    if (!v.bounds) {
      const data = load(id);
      if (!data) return null;
      v.bounds = officialBoundsOf(data);
      v.boundsBody = Buffer.from(canonicalJson(v.bounds));
    }
    return v.bounds;
  };
  const indexOf = (id) => {
    const v = others.get(id);
    if (!v) return null;
    if (!v.index) {
      if (!boundsOf(id)) return null;
      const body = /** @type {Buffer} */ (v.boundsBody);
      const content = /** @type {any} */ (contentOf(id));
      if (!content) return null;
      const cs16 = csUrlPart(content.cs);
      v.index = Buffer.from(JSON.stringify(contentIndexOf(content, {
        dataUrl: content.dataUrl, version: id,
        bounds: { url: `/cs/${cs16}/bounds/official.json`, sha256: nodeSha256(body), bytes: body.length },
      })));
    }
    return v.index;
  };

  return {
    ids: Object.freeze(ids),
    defaultId: def,
    nonDefault: Object.freeze(ids.filter((id) => id !== DEFAULT_VERSION)),
    /** @param {unknown} id */
    isEnabled: (id) => typeof id === 'string' && ids.includes(id),
    /** Enabled, and (another version) its data loads — a failed load stays failed (see `load`). @param {unknown} id */
    available: (id) => typeof id === 'string' && ids.includes(id) && (id === DEFAULT_VERSION || load(id) != null),
    /** @param {unknown} id */
    entry: (id) => (typeof id === 'string' && ids.includes(id) ? versionById(id) : null),
    /** @param {string} id */
    csOf: (id) => (id === DEFAULT_VERSION ? (ids.includes(id) ? vanilla.cs : null) : contentOf(id)?.cs ?? null),
    /** @param {string} cs */
    idOfCs: (cs) => (cs === vanilla.cs && ids.includes(DEFAULT_VERSION) ? DEFAULT_VERSION : idOfCsLazy(cs)),
    /** @param {string} id */
    content(id) {
      if (!ids.includes(id)) return null;
      let c = contents.get(id);
      if (!c) {
        c = id === DEFAULT_VERSION
          ? Object.freeze({ cs: vanilla.cs, vanilla: true, plugins: Object.freeze([]) })
          : Object.freeze({ cs: /** @type {any} */ (contentOf(id))?.cs ?? null, vanilla: true, version: id, plugins: Object.freeze([]) });
        contents.set(id, c);
      }
      return c;
    },
    /** @param {string} id */
    data: (id) => (id === DEFAULT_VERSION ? (ids.includes(id) ? defaultData || getData() : null) : load(id)),
    /** @param {string} cs */
    dataOfCs(cs) {
      const id = cs === vanilla.cs && ids.includes(DEFAULT_VERSION) ? DEFAULT_VERSION : idOfCsLazy(cs);
      return id ? (id === DEFAULT_VERSION ? defaultData || getData() : load(id)) : null;
    },
    /**
     * The difficulties the version offers a room mode (DIFFICULTIES order): those whose official mode is in its config.
     * @param {string} id @param {'solo' | 'coop' | 'crisis' | 'ultimate'} roomMode
     * @returns {string[]}
     */
    offered(id, roomMode) {
      const entry = ids.includes(id) ? versionById(id) : null;
      if (!entry) return [];
      const checkMode = (roomMode === 'crisis' || roomMode === 'ultimate') ? 'coop' : roomMode;
      if (!entry.roomModes.includes(checkMode)) return [];
      if (laddered(id, roomMode)) { const list = modesOf(id, roomMode); return DIFFICULTIES.filter((d) => list.some((m) => m.difficulty === d)); }
      const modes = id === DEFAULT_VERSION ? defaultModes() : /** @type {any} */ (others.get(id)).modes;
      if (roomMode === 'ultimate') {
        return (modes.has('mode_ultimate_abyss') || modes.has('mode_multi_abyss') || modes.has('mode_multi_hard')) ? ['ABYSS'] : [];
      }
      return DIFFICULTIES.filter((d) => modes.has(modeIdFor(checkMode, d)));
    },
    modesOf,
    laddered,
    /**
     * welcome.versions, or null when the server offers act2autochess alone (that welcome carries no `versions`). A
     * version whose data failed to load is left out (no page could load it; known once a room or its manifest tried);
     * when that is the configured default, 第二期下半 (if enabled, else the first one left) is marked the default
     * instead, as the lobby's defaultVersion picks it.
     */
    welcome() {
      const live = ids.filter((id) => !others.get(id)?.failed);
      if (live.length === 1 && live[0] === DEFAULT_VERSION) return null;
      const shownDef = live.includes(def) ? def : live.includes(DEFAULT_VERSION) ? DEFAULT_VERSION : live[0];
      return live.map((id) => {
        const entry = /** @type {import('../shared/versions.js').OfficialVersion} */ (versionById(id));
        return { id, cs: id === DEFAULT_VERSION ? vanilla.cs : /** @type {any} */ (contentOf(id))?.cs ?? null, family: entry.family,
          label: entry.label, roomModes: [...entry.roomModes], ...(id === shownDef ? { default: true } : {}) };
      });
    },
    /**
     * /cs/<cs16>/index.json and /cs/<cs16>/bounds/official.json of an enabled non-default version, else null.
     * @param {string} cs16 @param {string} rel
     * @returns {{ body: Buffer, sha256: string, type: string } | null}
     */
    file(cs16, rel) {
      const id = [...others.keys()].find((k) => { const c = contentOf(k); return !!c && csUrlPart(c.cs) === cs16; });
      if (!id) return null;
      let body = null;
      if (rel === 'index.json') body = indexOf(id);
      else if (rel === 'bounds/official.json') { boundsOf(id); body = /** @type {any} */ (others.get(id)).boundsBody; }
      return body ? { body, sha256: nodeSha256(body), type: JSON_TYPE } : null;
    },
    /**
     * The merged, browser-facing bytes of a version's data file, or null.
     *
     * `static.js` asks this for a `/data/versions/<slug>/<file>.json` it is about to serve. Only files a pack actually
     * TOUCHED have a merged body (`workshopTouchedFiles`, which already maps `units` → `backups`): an untouched file keeps
     * the plain static path, byte for byte — the same rule the default version's `/data/` overlay follows. Returning the
     * very bytes `versionContentOf` hashed is what lets the browser verify what it downloaded.
     * @param {string} slug the version's directory name
     * @param {string} name the data file's base name (no .json)
     * @returns {Buffer | null}
     */
    mergedFile(slug, name) {
      if (!packList.length) return null;
      const id = [...others.keys()].find((k) => /** @type {any} */ (others.get(k)).slug === slug);
      if (!id) return null;
      if (!touched.has(name)) return null;
      const data = load(id);
      if (!data || !Object.hasOwn(data, name) || data[name] == null) return null;
      return Buffer.from(JSON.stringify(data[name]), 'utf8');
    },
    /**
     * The ids a version's table declares — the two key spaces `loadWorkshopKits` arbitrates a pack's `kits/<id>.js` in
     * (server/workshop.js Gate 1). A kit whose id is in NEITHER space is dropped as KIT_NO_TARGET, so the assembly path
     * must hand over every enabled version's ids: a 规程-only operator used to have no kit at all, which is half of
     * "the pack works in 第二期下半 but loses its behaviour in 规程".
     *
     * Reads `<dir>/<file>.json` keys only — never a full `load()` (4.6–5.2 MB × versions at boot). An unreadable table
     * contributes nothing rather than failing the boot: the version itself already warned about it.
     * @param {string} file 'chess' | 'tokens'
     * @returns {Set<string>}
     */
    keySpace(file) {
      const out = new Set();
      for (const v of others.values()) {
        try {
          const table = JSON.parse(fs.readFileSync(path.join(v.dir, `${file}.json`), 'utf8'));
          for (const k of Object.keys(table && typeof table === 'object' ? table : {})) out.add(k);
        } catch { /* unreadable table: this version contributes no ids */ }
      }
      return out;
    },
    /** The data directories of the enabled non-default versions (absolute). */
    servedDirs: () => [...others.values()].map((v) => path.resolve(v.dir)),
    stats: () => ({ enabled: [...ids], default: def, loaded: [...others.values()].filter((v) => v.data).length }),
    /**
     * The match hosts' view of a version (server/match/host/index.js, kind 'version'), else null.
     * @param {string} cs
     */
    get(cs) {
      const id = idOfCsLazy(cs);
      if (!id) return null;
      const content = /** @type {any} */ (contentOf(id));
      if (!content) return null;
      const base = defaultData || getData();
      /** @type {Record<string, any>} */
      const extraTables = {};
      for (const k of ['stages-crisis', 'enemies-crisis']) {
        if (!Object.hasOwn(content.data, k) && base && Object.hasOwn(base, k) && base[k] != null) {
          extraTables[k] = base[k];
        }
      }
      return {
        cs, name: id,
        hashInput: { app: content.app, sim: content.sim, data: Object.fromEntries(Object.entries(content.data).map(([k, f]) => [k, /** @type {any} */ (f).sha256])) },
        plugins: [], scripts: [], offers: [], bounds: boundsOf(id),
        extras: { tables: extraTables, packCatalog: packCatalog() },
      };
    },
    packCatalog,
    /**
     * The bytes of every data file of a version, read from disk now (a host checks them against the hash input), else null.
     * @param {string} cs
     * @returns {Record<string, Buffer> | null}
     */
    dataBytes(cs) {
      const id = idOfCsLazy(cs);
      if (!id) return null;
      const v = /** @type {any} */ (others.get(id));
      const content = /** @type {any} */ (contentOf(id));
      if (!content) return null;
      // ★ 装了包时必须是**合并之后**的字节：hash input 是对合并结果算的（versionContentOf merged），而 host 会逐文件
      // 核对 sha256 —— 这里若还读磁盘原文，每个被包触及的文件都会对不上，规程版本的每一局都开不起来。
      const data = packList.length ? load(id) : null;
      const out = {};
      for (const [name, f] of Object.entries(content.data)) {
        try {
          // the same split contentOf hashes: a touched table is the merged one, everything else is the on-disk file
          out[name] = data && touched.has(name) && Object.hasOwn(data, name) && data[name] != null
            ? Buffer.from(JSON.stringify(data[name]), 'utf8')
            : fs.readFileSync(path.join(v.dir, /** @type {any} */ (f).file));
        } catch (e) { log.warn(`[versions] cannot read ${id} ${/** @type {any} */ (f).file}: ${e?.code || e?.message || e}`); }
      }
      return out;
    },
  };
}
