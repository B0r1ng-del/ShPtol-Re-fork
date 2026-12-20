#!/usr/bin/env node
// tools/prune-assets.mjs — delete public/assets files that nothing references.
//
// Why not \`fetch-assets.mjs --prune\`: its orphanFiles() compares against data/assets.json ONLY, so it treats every
// file the other registries own as an orphan. Measured on this install, that would delete 2068 live files (43.4 MB) —
// including all 251 \`audio/bgm/faction_*.ogg\`, which public/js/factionMusicCatalog.js references by literal name and
// data/assets.json never lists. This script therefore requires a file to be unreferenced by EVERY registry:
//
//   data/assets.json                     full /assets/... paths
//   data/local-assets.json               local/* (written by tools/local-extract)
//   data/local-fx.json                   local/fx/* (10861 entries)
//   public/assets/ui/native-autochess/*.json   bare .png names (that tree is referenced by name, not path)
//   public/assets/lobby/native/files.json      bare names
//   every tracked source file            asset basenames + absolute paths (catches hard-coded lists)
//
// public/assets/local/** is excluded by default: it belongs to tools/local-extract, and the only part worth pruning
// there is the _backup_unrotate/ directories, which --backups handles on their own.
//
//   node tools/prune-assets.mjs                  # dry run: print the plan and the total size
//   node tools/prune-assets.mjs --yes            # delete
//   node tools/prune-assets.mjs --yes --backups  # also delete local/**/_backup_unrotate/
//
// Read-only without --yes.

import { readFileSync, readdirSync, statSync, unlinkSync, rmdirSync, existsSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'public', 'assets');
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';

const argv = process.argv.slice(2);
const YES = argv.includes('--yes');
const BACKUPS = argv.includes('--backups');

/** @param {string} dir @param {string} [base] @param {string[]} [out] */
function listFiles(dir, base = dir, out = []) {
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) listFiles(p, base, out);
    else if (e.isFile()) out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

// --- referenced: absolute /assets/ paths -----------------------------------
const paths = new Set();
function walkJson(v) {
  if (v == null) return;
  if (typeof v === 'string') {
    if (v.startsWith('/assets/')) paths.add(v.slice('/assets/'.length).split('?')[0]);
    return;
  }
  if (Array.isArray(v)) { for (const x of v) walkJson(x); return; }
  if (typeof v === 'object') { for (const x of Object.values(v)) walkJson(x); }
}
for (const rel of ['data/assets.json', 'data/local-assets.json', 'data/local-fx.json']) {
  const p = join(ROOT, rel);
  if (existsSync(p)) walkJson(JSON.parse(readFileSync(p, 'utf8')));
}

// --- referenced: bare file names (trees addressed by name) ------------------
const names = new Set();
for (const f of ['layouts.json', 'animations.json', 'difficulty-layouts.json', 'difficulty-animations.json', 'vehicle-fx.json']) {
  const p = join(ASSETS, 'ui', 'native-autochess', f);
  if (!existsSync(p)) continue;
  for (const m of readFileSync(p, 'utf8').matchAll(/[A-Za-z0-9_.\-]+\.png/g)) names.add(m[0]);
}
const lobbyIndex = join(ASSETS, 'lobby', 'native', 'files.json');
if (existsSync(lobbyIndex)) {
  const t = readFileSync(lobbyIndex, 'utf8');
  for (const m of t.matchAll(/\/assets\/lobby\/native\/([^"?]+)/g)) paths.add('lobby/native/' + m[1]);
  for (const m of t.matchAll(/[A-Za-z0-9_.\-]+\.(?:png|json)/g)) names.add(m[0]);
}

// --- referenced: skin assets, addressed by "charId@skinId" ------------------
// data/skins-installed.json lists skins as identifiers, not paths (tools/assets/plan.mjs:500 plans only those), so a
// skins/ tree whose name matches a listed skin must survive. The file name is <charId>_<skinName>_<index>, and the
// identifier is <charId>@<skinName>#<index>.
const skinIds = new Set();
const skinPath = join(ROOT, 'data', 'skins-installed.json');
if (existsSync(skinPath)) {
  let installed = [];
  try { installed = JSON.parse(readFileSync(skinPath, 'utf8')).installed || []; } catch { installed = []; }
  for (const id of installed) {
    const m = /^([^@]+)@([^#]+)#(\d+)$/.exec(String(id));
    if (m) skinIds.add(m[1] + '_' + m[2] + '_' + m[3]);
  }
}
const skinDirs = new Set();
try {
  for (const e of readdirSync(join(ASSETS, 'skins'), { withFileTypes: true })) if (e.isDirectory()) skinDirs.add(e.name);
} catch { /* no skins yet */ }

// --- referenced: whatever the source mentions ------------------------------
let src = [];
try {
  src = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n')
    .filter((f) => /\.(?:m?js|cjs|md|json|html|css|ya?ml|sh|bat|ps1|py|txt)$/.test(f)
      && !f.startsWith('public/assets/') && f !== 'data/assets.json' && !f.startsWith('test/golden/'));
} catch { /* not a git checkout: fall back to the registries alone */ }
for (const f of src) {
  let t; try { t = readFileSync(join(ROOT, f), 'utf8'); } catch { continue; }
  for (const m of t.matchAll(/[A-Za-z0-9_.\-/]+\.(?:png|webp|jpg|jpeg|mp3|ogg|skel|atlas|json)/g)) {
    names.add(m[0].split('/').pop());
    const i = m[0].indexOf('/assets/');
    if (i >= 0) paths.add(m[0].slice(i + '/assets/'.length));
  }
}

// --- referenced: lobby catalog and other in-place indexes ------------------
// public/js/ui/lobbyBackdrop.js reads /assets/lobby/catalog.json (41 backdrops, 418 operators) and lobbyScene.js builds
// '/assets/lobby/' + weather + '.webp', so the lobby art is addressed through that index rather than a manifest.
for (const rel of ['lobby/catalog.json', 'ui/prepare-native/prepare-layouts.json', 'lobby/native/files.json',
  'ui/native-autochess/fonts/manifest.json', 'ui/native-autochess/fonts/auto_chess_num_font.json']) {
  const p = join(ASSETS, rel);
  if (!existsSync(p)) continue;
  const t = readFileSync(p, 'utf8');
  for (const m of t.matchAll(/[A-Za-z0-9_.\-/]+\.(?:png|webp|jpg|ogg|mp3|json)/g)) {
    names.add(m[0].split('/').pop());
    paths.add(m[0].replace(/^\//, ''));
  }
}

// --- protected: art of every operator the game can field -------------------
// This is the guard the first run lacked, and it cost 12 files of two playable 6★ operators (麒麟R夜刀, 丰川祥子):
// data/assets.json holds no chars entry for either, so "not in the manifest" looked like "unused". It is not — a chess
// record fields the operator, and data/chess.json is what the shop and the board actually read
// (tools/fetch-assets.mjs:225-238 says the same about extraOperators). Any file whose name starts with a fieldable charId
// stays, whether or not the manifest lists it.
const playable = new Set();
try {
  const chess = JSON.parse(readFileSync(join(ROOT, 'data', 'chess.json'), 'utf8'));
  const seen = (v) => {
    if (v == null) return;
    if (typeof v === 'string') { if (/^char_\d+_[a-z0-9]+$/i.test(v)) playable.add(v); return; }
    if (Array.isArray(v)) { for (const x of v) seen(x); return; }
    if (typeof v === 'object') { for (const x of Object.values(v)) seen(x); }
  };
  seen(chess);
} catch { /* no chess.json: fall back to the registries */ }
// An operator's short name (char_1029_yato2 -> yato2) names its skill icons (skchr_yato2_1.png) and skins.
const shorts = new Set([...playable].map((id) => id.replace(/^char_\d+_/, '')));
const isPlayable = (rel) => {
  const base = rel.split('/').pop();
  for (const id of playable) if (base.startsWith(id)) return true;
  if (!/^(?:char|skill)\//.test(rel)) return false;
  const stem = base.replace(/^skchr_/, '').replace(/^chr_/, '');
  for (const s of shorts) if (stem === s || stem.startsWith(s + '_')) return true;
  return false;
};

// --- protected: trees addressed by a computed name, never listed anywhere --
// Each of these builds the URL at runtime from an id (namecardSrc: \`/assets/ui/namecard/<cardId>.webp\`, valBadge
// likewise, prepare-native via prepare-layouts.json), so "not in a manifest" says nothing about whether it is used.
// The comments in public/js/ui/namecards.js:9-10,96 say so outright ("不进 assets.json", "沿用 valBadge 先例").
// @font-face in public/css/** addresses fonts by family name; the url() there and the family both count as a
// reference, so the ttf a face declares is never an orphan.
for (const m of readFileSync(join(ASSETS, 'ui/native-autochess/fonts/manifest.json'), 'utf8').matchAll(/[A-Za-z0-9_.\-]+\.ttf/g)) names.add(m[0]);

const PROTECTED = [
  'ui/namecard/',      // 121 cards, path built in namecardSrc()
  'ui/valBadge/',      // 19 VALORANT plates, assetKey built in namecards.js
  'ui/prepare-native/',// sprites indexed by prepare-layouts.json (278 webp)
  'char/',             // operator pictures: a chess record or the local client names them, never a manifest field
  'skill/skchr_',      // operator skill icons, named skchr_<shortName>_<n>.png
  'spine/op/',         // operator battle Spine
  'ui/native-autochess/fonts/',       // TTFs + auto_chess_num_font atlas/glyphs, read by name in nativeAutocheUi/font manifest
  'ui/native-autochess/boss-prompt/', // 19 boss-prompt PNGs referenced by name from layouts/native code
  'ui/native-selection/',             // layouts.json + glyph PNGs; key names built at runtime
  'ui/battleHud/',                    // manifest.json + 19 sprites read by battleHudAssets
  'ui/native-autochess/vehicle-avatar-', // vehicle-avatar-<mode>.png, mode from vehicle-fx.json
  'ui/native-autochess/difficulty-',     // difficulty-layouts.json / difficulty-animations.json
];

// --- decide ----------------------------------------------------------------
const onDisk = listFiles(ASSETS).filter((r) => !r.startsWith('local/') || BACKUPS);
const doomed = [];
let bytes = 0;
for (const r of onDisk) {
  if (!BACKUPS && r.includes('/_backup_unrotate/')) continue;
  if (PROTECTED.some((p) => r.startsWith(p))) continue;
  if (isPlayable(r)) continue;   // art of a fieldable operator is never an orphan
  if (paths.has(r) || names.has(r.split('/').pop())) continue;
  // a skin tree that skins-installed.json lists is in use, whatever the other registries say
  if (r.startsWith('skins/') && skinDirs.has(r.split('/')[1]) && [...skinIds].some((s) => r.split('/')[1].includes(s))) continue;
  const sz = statSync(join(ASSETS, r)).size;
  doomed.push([r, sz]);
  bytes += sz;
}
doomed.sort((a, b) => b[1] - a[1]);

// group for the report
const groups = new Map();
for (const [r, s] of doomed) {
  const seg = r.split('/');
  const k = seg.length > 1 ? seg[0] + '/' + seg[1] : seg[0];
  const g = groups.get(k) || { n: 0, b: 0 };
  g.n++; g.b += s;
  groups.set(k, g);
}
console.log((YES ? 'pruning' : 'dry run — would prune') + ' ' + doomed.length + ' files, ' + mb(bytes));
for (const [k, g] of [...groups].sort((a, b) => b[1].b - a[1].b)) {
  console.log('  ' + k.padEnd(30) + String(g.n).padStart(6) + '  ' + mb(g.b));
}
if (!YES) {
  console.log('\nlargest:');
  for (const [r, s] of doomed.slice(0, 10)) console.log('  ' + mb(s).padStart(9) + '  ' + r);
  console.log('\nnothing was deleted (pass --yes).');
  process.exit(0);
}

let gone = 0;
for (const [r] of doomed) {
  try { unlinkSync(join(ASSETS, r)); gone++; } catch { /* a locked file stays */ }
}
// drop the now-empty _backup_unrotate/ directories
for (const dir of listFiles(ASSETS)) void dir;
const dirs = new Set(doomed.filter(([r]) => r.includes('/_backup_unrotate/')).map(([r]) => dirname(join(ASSETS, r))));
for (const d of dirs) { try { rmdirSync(d); } catch { /* not empty */ } }
console.log('deleted ' + gone + ' files (' + mb(bytes) + ')');