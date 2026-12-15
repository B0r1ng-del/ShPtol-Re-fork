// tools/local-extract/sync-chibi-manifest.mjs
// 解析 chibis.py 与 fix-missing-assets.py 提取的高清 Spine 模型与资源，
// 同步更新 data/assets.json（不新增 diy.excluded 联动干员）与 data/local-assets.json（登记夜刀/祥子本地资源）。
import { readFile, readdir, writeFile, rename, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAtlas, atlasInfo } from '../assets/atlas.mjs';
import { pngSize } from '../assets/formats.mjs';
import { parseSkel } from '../assets/skel.mjs';
import { resolveRoles } from '../assets/anim-roles.mjs';
import { applyRoleFix, PREFAB_SPINE_ROLES } from '../assets/spine.mjs';
import { skillIndicesByChar } from '../assets/plan.mjs';
import { contentHash, totalBytes, MANIFEST_VERSION } from '../assets/manifest.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ASSETS = path.join(ROOT, 'public', 'assets');
const MANIFEST_PATH = path.join(ROOT, 'data', 'assets.json');
const LOCAL_MANIFEST_PATH = path.join(ROOT, 'data', 'local-assets.json');
const OPS03_PATH = path.join(ROOT, 'docs', 'research', '03-operators.json');
const SKIN_TABLE_CACHE = path.join(ROOT, '.cache', 'gamedata', 'excel', 'skin_table.json');

const COLLAB_LOCAL_SKINS = {
  char_4182_oblvns: [
    { skinId: 'char_4182_oblvns@avemujica#1', name: '旋律的主人', group: 'Ave Mujica' },
  ],
};

const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));

async function writeJsonAtomic(file, data, indent) {
  const tmp = `${file}.tmp.${process.pid}`;
  const text = indent !== undefined ? `${JSON.stringify(data, null, indent)}\n` : JSON.stringify(data);
  await writeFile(tmp, text);
  await rename(tmp, file);
}

/** 从 ops03、chess.json、backups.json 与所有官方版本收集每位干员所需技能槽位索引 */
async function buildSkillIndexMap() {
  const out = new Map();
  const add = (cid, idx) => {
    if (typeof cid !== 'string' || !Number.isInteger(idx) || idx < 0) return;
    if (!out.has(cid)) out.set(cid, new Set());
    out.get(cid).add(idx);
  };
  try {
    const ops03 = await readJson(OPS03_PATH);
    for (const [cid, list] of skillIndicesByChar(ops03)) {
      for (const i of list) add(cid, i);
    }
  } catch { /* ignore */ }

  const roots = [path.join(ROOT, 'data')];
  try {
    const dirs = await readdir(path.join(ROOT, 'data', 'versions'), { withFileTypes: true });
    for (const d of dirs) if (d.isDirectory()) roots.push(path.join(ROOT, 'data', 'versions', d.name));
  } catch { /* ignore */ }

  for (const dir of roots) {
    try {
      const chess = await readJson(path.join(dir, 'chess.json'));
      for (const r of Object.values(chess)) {
        if (!r?.charId) continue;
        if (Number.isInteger(r.backup?.skillIndex)) add(r.charId, r.backup.skillIndex);
        for (const s of r.skills || []) if (Number.isInteger(s?.index)) add(r.charId, s.index);
      }
    } catch { /* ignore */ }
    try {
      const bk = await readJson(path.join(dir, 'backups.json'));
      for (const [cid, u] of Object.entries(bk.units || {})) {
        for (const f of Object.values(u?.forms || {})) {
          for (const s of f?.skills || []) if (Number.isInteger(s?.index)) add(cid, s.index);
        }
      }
    } catch { /* ignore */ }
  }
  return out;
}

/** 解析单个磁盘上的 Spine 目录，返回符合 assets.json SpineEntry 规范的对象 */
async function parseModelEntry(skelUrl, existingEntry, { charId = null, skillSet = null, isEnemy = false } = {}) {
  const skelRel = skelUrl.replace(/^\/assets\//, '');
  const atlasRel = skelRel.replace(/\.skel$/, '.atlas');
  const dirRel = path.posix.dirname(atlasRel);
  const skelAbs = path.join(ASSETS, skelRel);
  const atlasAbs = path.join(ASSETS, atlasRel);

  const atlasText = await readFile(atlasAbs, 'utf8');
  const info = atlasInfo(atlasText);
  if (!info.pages.length) throw new Error(`atlas without pages: ${atlasRel}`);
  if (!info.hasSize) throw new Error(`atlas missing size: ${atlasRel}`);

  for (const page of info.pages) {
    const pBuf = await readFile(path.join(ASSETS, dirRel, page));
    const sz = pngSize(pBuf);
    if (!sz) throw new Error(`invalid PNG page ${dirRel}/${page}`);
  }
  const { pages } = parseAtlas(atlasText);
  for (const p of pages) {
    if (Boolean(p.fields.pma === 'true') !== info.hasPma) {
      throw new Error(`inconsistent page pma flags in ${atlasRel}`);
    }
  }

  const sk = parseSkel(await readFile(skelAbs), info.regions);
  if (!sk.animations.length) throw new Error(`skeleton has no animations: ${skelRel}`);

  const indices = new Set(skillSet || []);
  for (const k of Object.keys(existingEntry?.anims?.skills || {})) {
    const n = Number(k);
    if (Number.isInteger(n) && n >= 0) indices.add(n);
  }
  if (!indices.size) indices.add(0);

  const resolved = resolveRoles(sk.animations, {
    skillIndices: [...indices].sort((a, b) => a - b),
    numberedSkills: isEnemy,
    durations: sk.durations,
  });
  const roleFix = charId ? PREFAB_SPINE_ROLES[charId] : undefined;
  const fixed = applyRoleFix(resolved, roleFix, sk.durations);
  if (fixed.missing.length) {
    throw new Error(`${skelRel}: role fix clip missing for ${fixed.missing.join(', ')}`);
  }

  return {
    skel: `/assets/${skelRel}`,
    atlas: `/assets/${atlasRel}`,
    textures: info.pages.map((p) => `/assets/${dirRel}/${p}`),
    pma: info.hasPma,
    anims: fixed.roles,
    animations: sk.durations,
    events: sk.events,
    hits: sk.hits,
    bounds: sk.bounds,
  };
}

function collectAssetFiles(manifest) {
  const { version, hash, generator, stats, ...body } = manifest;
  const files = new Set();
  const walk = (v) => {
    if (typeof v === 'string' && v.startsWith('/assets/')) files.add(v.slice('/assets/'.length));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(body);
  return { body, files };
}

function recomputeStats(manifest) {
  const vals = (o) => Object.values(o || {});
  const spines = new Set();
  for (const c of vals(manifest.chars)) {
    for (const s of vals(c.spine)) if (s?.skel) spines.add(s.skel);
    for (const sk of vals(c.skins)) for (const s of vals(sk.spine)) if (s?.skel) spines.add(s.skel);
  }
  for (const e of vals(manifest.enemies)) if (e?.spine?.skel) spines.add(e.spine.skel);
  for (const t of vals(manifest.tokens)) if (t?.spine?.skel) spines.add(t.spine.skel);
  const { files } = collectAssetFiles(manifest);
  const bytes = totalBytes(ASSETS, files);
  const prevSkins = manifest.stats?.skins !== undefined;
  manifest.stats = {
    files: files.size,
    bytes,
    chars: Object.keys(manifest.chars || {}).length,
    charsWithBack: vals(manifest.chars).filter((c) => c.spine?.back).length,
    enemies: Object.keys(manifest.enemies || {}).length,
    enemiesWithSpine: vals(manifest.enemies).filter((e) => e.spine).length,
    tokens: Object.keys(manifest.tokens || {}).length,
    tokensWithSpine: vals(manifest.tokens).filter((t) => t.spine).length,
    spineModels: spines.size,
    ...(prevSkins ? {
      skins: vals(manifest.chars).reduce((n, c) => n + vals(c.skins).length, 0),
      charsWithSkins: vals(manifest.chars).filter((c) => c.skins).length,
    } : null),
    bonds: Object.keys(manifest.bonds || {}).length,
    items: Object.keys(manifest.items || {}).length,
    bands: Object.keys(manifest.bands || {}).length,
    relics: Object.keys(manifest.relics || {}).length,
    skills: Object.keys(manifest.skills || {}).length,
    modules: Object.keys(manifest.modules || {}).length,
    ui: Object.keys(manifest.ui || {}).length,
    sfxUnits: Object.keys(manifest.audio?.sfx?.units || {}).length,
    voiceChars: Object.keys(manifest.audio?.voice || {}).length,
    voiceJpChars: Object.keys(manifest.audio?.voiceJp || {}).length,
    voiceEnChars: Object.keys(manifest.audio?.voiceEn || {}).length,
    voiceKrChars: Object.keys(manifest.audio?.voiceKr || {}).length,
    voiceNativeChars: Object.keys(manifest.audio?.voiceNative || {}).length,
  };
}

/** 将本地目录的文件登记进 local-assets.json 的 groups */
async function registerLocalDir(groups, groupSub) {
  const dir = path.join(ASSETS, 'local', groupSub);
  if (!existsSync(dir)) return;
  const g = {};
  for (const fn of (await readdir(dir)).sort()) {
    const fp = path.join(dir, fn);
    const st = await stat(fp);
    if (!st.isFile()) continue;
    const url = `/assets/local/${groupSub}/${fn}`;
    if (fn.endsWith('.skel') || fn.endsWith('.atlas')) {
      g[fn] = { path: url, kind: 'TextAsset' };
    } else if (fn.endsWith('.png')) {
      const sz = pngSize(await readFile(fp));
      g[fn.slice(0, -4)] = { path: url, ...(sz ? { w: sz.width, h: sz.height } : null), kind: 'Sprite' };
    }
  }
  if (Object.keys(g).length) groups[groupSub] = g;
}

async function syncCollabLocalAssets(skillMap) {
  if (!existsSync(LOCAL_MANIFEST_PATH)) return;
  const la = await readJson(LOCAL_MANIFEST_PATH);
  const groups = la.groups || (la.groups = {});
  const chars = la.chars || (la.chars = {});
  let skinTable = null;
  try { skinTable = (await readJson(SKIN_TABLE_CACHE))?.charSkins || null; } catch { /* ignore */ }

  for (const cid of ['char_1029_yato2', 'char_4182_oblvns']) {
    const av = `/assets/local/char/avatar/${cid}/${cid}.png`;
    const av2 = `/assets/local/char/avatar/${cid}/${cid}_2.png`;
    const po = `/assets/local/char/portrait/${cid}/${cid}_1.png`;
    const po2 = `/assets/local/char/portrait/${cid}/${cid}_2.png`;
    await registerLocalDir(groups, `char/avatar/${cid}`);
    await registerLocalDir(groups, `char/portrait/${cid}`);
    await registerLocalDir(groups, 'module');
    const entry = {};
    if (existsSync(path.join(ROOT, 'public', av))) entry.avatar = av;
    if (existsSync(path.join(ROOT, 'public', av2))) entry.avatarE2 = av2;
    if (existsSync(path.join(ROOT, 'public', po))) entry.portrait = po;
    if (existsSync(path.join(ROOT, 'public', po2))) entry.portraitE2 = po2;

    const spine = {};
    for (const side of ['front', 'back']) {
      const skelUrl = `/assets/local/spine/char/${cid}/${side}/${cid}.skel`;
      if (existsSync(path.join(ROOT, 'public', skelUrl))) {
        await registerLocalDir(groups, `spine/char/${cid}/${side}`);
        spine[side] = await parseModelEntry(skelUrl, null, {
          charId: cid,
          skillSet: skillMap.get(cid) || new Set([0, 1, 2]),
        });
      }
    }
    if (Object.keys(spine).length) entry.spine = spine;

    const skinEntries = {};
    for (const meta of COLLAB_LOCAL_SKINS[cid] || []) {
      const stem = meta.skinId.replace('@', '_').replace('#', '_');
      const sAv = `/assets/local/char/avatar/${stem}/${stem}.png`;
      const sPo = `/assets/local/char/portrait/${stem}/${stem}.png`;
      await registerLocalDir(groups, `char/avatar/${stem}`);
      await registerLocalDir(groups, `char/portrait/${stem}`);
      const sSpine = {};
      for (const side of ['front', 'back']) {
        const skelUrl = `/assets/local/spine/char/${stem}/${side}/${stem}.skel`;
        if (existsSync(path.join(ROOT, 'public', skelUrl))) {
          await registerLocalDir(groups, `spine/char/${stem}/${side}`);
          sSpine[side] = await parseModelEntry(skelUrl, null, {
            charId: cid,
            skillSet: skillMap.get(cid) || new Set([0, 1, 2]),
          });
        }
      }
      if (!sSpine.front && !existsSync(path.join(ROOT, 'public', sAv)) && !existsSync(path.join(ROOT, 'public', sPo))) continue;
      const tbl = skinTable?.[meta.skinId]?.displaySkin;
      const sk = {
        ...(existsSync(path.join(ROOT, 'public', sAv)) ? { avatar: sAv } : null),
        ...(existsSync(path.join(ROOT, 'public', sPo)) ? { portrait: sPo } : null),
        name: tbl?.skinName || meta.name || meta.skinId,
        group: tbl?.skinGroupName || meta.group || '',
        ...(Object.keys(sSpine).length ? { spine: sSpine } : null),
      };
      skinEntries[meta.skinId] = sk;
    }
    if (Object.keys(skinEntries).length) entry.skins = skinEntries;
    chars[cid] = entry;
  }

  la.count = Object.values(groups).reduce((n, g) => n + (g && typeof g === 'object' ? Object.keys(g).length : 0), 0);
  await writeJsonAtomic(LOCAL_MANIFEST_PATH, la);
  console.log(`[sync] local-assets.json updated (chars=${Object.keys(chars).join(',')}, count=${la.count})`);
}

async function main() {
  const args = process.argv.slice(2);
  let only = null;
  const idx = args.indexOf('--only');
  if (idx >= 0 && args[idx + 1]) {
    only = new Set(args[idx + 1].split(',').map((s) => s.trim()).filter(Boolean));
  }

  const manifest = await readJson(MANIFEST_PATH);
  const skillMap = await buildSkillIndexMap();
  let updated = 0;

  for (const [cid, rec] of Object.entries(manifest.chars || {})) {
    if (only && !only.has(cid)) continue;
    for (const side of ['front', 'back']) {
      const sp = rec.spine?.[side];
      if (!sp?.skel) continue;
      rec.spine[side] = await parseModelEntry(sp.skel, sp, { charId: cid, skillSet: skillMap.get(cid) });
      updated++;
    }
    for (const sk of Object.values(rec.skins || {})) {
      for (const side of ['front', 'back']) {
        const ssp = sk.spine?.[side];
        if (!ssp?.skel) continue;
        sk.spine[side] = await parseModelEntry(ssp.skel, ssp, { charId: cid, skillSet: skillMap.get(cid) });
        updated++;
      }
    }
  }

  if (!only) {
    // 补充 enemy_1111_ucommd_2 与 token_10073_morphs_ghost 资源
    if (existsSync(path.join(ASSETS, 'enemy/enemy_1111_ucommd_2.png'))) {
      const prev = manifest.enemies.enemy_1111_ucommd_2 || {};
      const eObj = { ...prev, icon: '/assets/enemy/enemy_1111_ucommd_2.png' };
      const eSkel = '/assets/spine/enemy/enemy_1111_ucommd_2/enemy_1111_ucommd_2.skel';
      if (existsSync(path.join(ASSETS, eSkel.slice('/assets/'.length)))) {
        eObj.spine = await parseModelEntry(eSkel, prev.spine, { charId: 'enemy_1111_ucommd_2', isEnemy: true });
      }
      manifest.enemies.enemy_1111_ucommd_2 = eObj;
    }
    if (existsSync(path.join(ASSETS, 'token/avatar/token_10073_morphs_ghost.png'))) {
      const prev = manifest.tokens.token_10073_morphs_ghost || {};
      manifest.tokens.token_10073_morphs_ghost = {
        ...prev,
        avatar: '/assets/token/avatar/token_10073_morphs_ghost.png',
      };
    }
    if (existsSync(path.join(ASSETS, 'module/alc-y.png'))) {
      manifest.modules = manifest.modules || {};
      manifest.modules['alc-y'] = '/assets/module/alc-y.png';
    }
  }

  recomputeStats(manifest);
  manifest.version = MANIFEST_VERSION;
  const { body } = collectAssetFiles(manifest);
  manifest.hash = contentHash(body);
  await writeJsonAtomic(MANIFEST_PATH, manifest, 2);
  console.log(`[sync] data/assets.json updated (${updated} operator/skin models parsed, total spineModels=${manifest.stats.spineModels}, hash=${manifest.hash})`);

  await syncCollabLocalAssets(skillMap);
}

main().catch((err) => {
  console.error('[sync] FAILED:', err);
  process.exitCode = 1;
});
