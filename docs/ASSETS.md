# Assets: sources, layout, manifest, credits

Owner: `tools/fetch-assets.mjs` and `tools/assets/*`. Research background: `docs/research/07-assets.md`.

Run `node tools/verify-local-assets.mjs [staging-directory]` for a read-only inventory of local manifests, scene sizes, FX textures, assistant atlas pages and HUD layouts. The 19 guide pages can come from either the local manifest or the bundled guide URLs. A missing or empty page in both locations fails the check. The assistant loader prefers the catalog path and can retry the same model under its promotion directory. A different costume never substitutes for a missing model.

All official game art, Spine models and audio are **downloaded at install time**. They are never committed; `public/assets/` is git-ignored.

Setup and explicit Forge imports also fetch official JSON tables on demand for plugin operators outside the shipped
roster (maintainer decision 2026-10-17, DESIGN §34.33): `character_table`, `skill_table`, `range_table`, `uniequip_table`,
`battle_equip_table`, `activity_table` (`.json`, about 50 MB uncompressed together). They share `cachedJson`,
`RAW.gamedata`, jsDelivr fallback, `MirrorPolicy` and source/proxy options with `audio_data` / `charword_table`.
Existing tables are reused unless `--refresh-index` is set. JSON, per-table shape and decoded-size checks precede
an atomic cache write under `.cache/gamedata/excel/`. Offline/no-network or setup's `--check` / `--no-assets` refuse
fetches; failures preserve the current local fallback. These tables are never requested by gameplay or served as
plugin assets. Setup's bounded plugin reference discovery runs before the W5/P10 gap checks; art extraction still
requires its existing consent. See [DEPLOY](DEPLOY.md#11-安装与首次启动) and [Forge import](PLUGINS.md#16-forge-import).

The UI sound `audio.sfx.ui.bondUp` is the official `ON_ACT1AUTOCHESS_ADD_BOND` bank's
`act1autochess_b_ui_buffup`. Live prep/battle layer gains use it as well as bond activation. Its bank settings are
`maxSoundAllowed: 1` and `popOldest: true`: one dedicated SFX channel, replacing the previous sound without an extra
cooldown. It respects the SFX/mute settings; a stale asynchronous decode cannot restart a replaced cue (#482).
All downloaded game assets the client needs are listed in **`data/assets.json`**. Game-art requests must use that manifest.
The original project icons below are shipped static files, not downloaded game assets.

## Original project application icons (#413)

By the maintainer's revised decision of 2026-10-10, **沿用 0.2.x 的薄荷绿城堡并精修**.
`public/icons/app.svg` retains the existing mint rook's three battlements, inset tower and splayed base.
The selected refinement (B) narrows the tower, balances the battlements, reduces the base thickness and adds breathing
room. On the 512 px canvas the mark spans x=128–384 and y=88–424; the tower is 176 px wide and the base is 32 px thick.
The original colours remain mint `#4ed8af` and dark `#0c0f0e`, with no text, gradients, gloss or texture.

**Provenance / originality statement (2026-10-10):** this is a proportion refinement of this project's existing
`public/icons/app.svg` from before `ba5b998a`, expressed as basic rectangles and polygons.
No official logo, artwork, icon or font was used, downloaded, embedded, traced or redrawn for this refinement.
The vector and exports are project-owned work under the repository's GPL-3.0-or-later licence, separate from the
Hypergryph / Yostar game assets below. The castle mark does not assert official branding.

Rebuild offline with Python 3 and Pillow (the same image library used by local-extract):

```bash
python3 tools/export-app-icons.py
# Optional review export without replacing shipped files:
python3 tools/export-app-icons.py --out /tmp/stronghold-icons
```

The script reads only the master SVG's flat rectangle / polygon geometry, renders at 8× and downsamples; unsupported
SVG elements fail rather than silently disappearing. It needs no game art, fonts, browser or network.
ICO frames use the same native-size renders as the PNG favicons, with explicit 24-bit DIBs and opaque 1-bit masks
whose rows are padded to 4 bytes. This avoids malformed transparency masks in Pillow's RGB ICO export.

| Files in `public/icons/` | Use |
|---|---|
| `app-192.png`, `app-512.png` | Manifest `purpose: any`, 192 / 512 px |
| `app-maskable-192.png`, `app-maskable-512.png` | Manifest `purpose: maskable`, opaque full-bleed background |
| `favicon-16.png`, `favicon-32.png`, `favicon-48.png`, `favicon.ico` | Tab / legacy favicon; ICO contains 16 / 32 / 48 px frames |
| `apple-touch-icon.png` | 180 px home-screen icon |
| `app.svg` | Scalable favicon and editable source |

The maskable mark is scaled to 87.5% around the canvas centre. Its outermost vertex is about 36.1% of the canvas
width from that centre; even antialiased edge pixels stay inside the **40%-radius safe circle** specified by
[Web Application Manifest §2.3](https://www.w3.org/TR/appmanifest/#icon-masks).
The background remains opaque to every edge; launcher masks may remove the background outside the safe zone.
Normal icons and favicons retain the larger mark for readability. `public/index.html` links the SVG / ICO / PNG
favicons and Apple icon; `public/manifest.json` lists all four install icons. All these static files must be tracked
and included by the full and lite package allowlist; no changes to `data/assets.json` are needed.

`test/ui/pwa-install-023.test.js` checks decoded pixels, mask safety and references; `test/package.test.js` checks
packaging inclusion. The local handoff `claude-review-023/icon-v2/` holds the original and A/B/C SVGs, light/dark
256 px and 16/32/48/96 px comparisons, and phone-layout / mask previews with their render script.
These are offline review renders, not evidence of browser or native OS installation.

## Running

```bash
npm install          # also vendors pixi / pixi-spine / preact / three (tools/vendor.mjs; three.js is fetched by
                     # browsers only when data/local-assets.json lists the board atlas — the 3D board, DESIGN §15)
npm run assets       # = node tools/vendor.mjs && node tools/fetch-assets.mjs
```

| Option | Effect |
|---|---|
| `--concurrency=N` | Parallel downloads (default 16). |
| `--force` | Re-download everything. |
| `--source-snapshot=PATH` | Verify raw upstream bytes against pinned Git trees; see "Source snapshot verification" below. |
| `--offline` | No network. Re-runs post-processing (atlas fixes, skeleton parsing, WOFF2) on what is already on disk, then rebuilds `data/assets.json`. |
| `--dry-run` | Print the plan (file and model counts, alias notes) and exit. |
| `--refresh-index` | Re-download the upstream indexes: `audio_data.json`, `charword_table.json` (the 干员战斗语音 slots) and `models_data.json`. |
| `--voice-lang=cn` | The dub of `audio.voice` (the 中文 voice setting): `cn` (default) | `jp` — the same file names under `voice_cn/`, `voice/`. `audio.voiceJp` (the 日本語 setting) is always the JP dub: every run plans both trees. Only Chinese and Japanese dubs are supported. |
| `--voice-all` | Plan every official voice slot, including the prep-only lines no battle plays (干员报到 / 编入队伍 / 任命队长 — 360 files, one per operator and slot). Off by default: nothing requests them, so planning them only makes every run download more. |
| `--prune` | Delete files under `public/assets/` that the manifest no longer references, for example after a mapping change. Without this flag they are only listed in the report. `public/assets/local/` (written by `tools/local-extract`) is never pruned. Implies `--allow-shrink`. **Read the warning below first**: this compares against `data/assets.json` only. |
| `--allow-shrink` | Write `data/assets.json` even when it loses entries the current one has (see "The manifest never shrinks by accident" below). |
| `--strict` | Exit 1 when a leaf was dropped for having no file on disk, instead of only reporting it (see "A dropped leaf is reported" below). The same as the environment variable `SP_ASSETS_STRICT=1` — for CI and packaging builds. |
| `--add-only` | For a checkout whose `public/assets/` and `public/fonts/` are shared with another one (a git worktree with symlinked asset folders): download only the files missing on disk and never re-download, rewrite or delete an existing file — atlases already on disk are left as they are, the fonts are not rebuilt (the manifest keeps its current `fonts`). Not with `--prune` / `--force`. |
| `--local-spines` | Rewrite `tools/assets/local-enemy-spines.json` and `tools/assets/local-token-spines.json` (the metadata of the enemy and token models only the local client has, see "Enemy aliases" and "Token models from the local client") from the models `tools/local-extract/extract.py` extracted to `public/assets/local/spine/enemy/` and `public/assets/local/spine/token/`. Run it after a game update changed them; without it the committed files are used and a differing extraction only gets a warning. |

### Deleting unreferenced art (`tools/prune-assets.mjs`)

`fetch-assets.mjs --prune` decides `orphan` from `data/assets.json` alone (`orphanFiles()`, line ~309). That manifest
is not the only registry, so the flag answers the wrong question and deletes live files. Measured on one install it
would have removed **2068 files (43 MB) that are in use**, including:

- all **251 `audio/bgm/faction_*.ogg`** — `public/js/factionMusicCatalog.js` lists them by literal name and
  `data/assets.json` never does;
- **30 installed skin trees** (~1.2 GB) — `data/skins-installed.json` records skins as `charId@skinId#n`, not paths;
- **121 namecards + 19 VALORANT plates + 272 prepare sprites** — `namecardSrc()` builds `/assets/ui/namecard/<id>.webp`
  at runtime and `public/js/ui/namecards.js:9-10,96` says outright that they are not in `assets.json`;
- the **native fonts** — `ui/native-autochess/fonts/manifest.json` registers them under `url`, not under a path the
  manifest scan reads.

`tools/prune-assets.mjs` therefore requires a file to be unreferenced by **every** registry before it goes:
`data/assets.json`, `data/local-assets.json`, `data/local-fx.json`, `data/skins-installed.json`, the native UI
`layouts`/`animations`/`fonts/manifest` JSON, `public/assets/lobby/{catalog,native/files}.json`,
`ui/prepare-native/prepare-layouts.json`, plus every tracked source file (basenames and `/assets/…` paths, which is
what catches the hard-coded lists). Trees addressed by a computed name (`ui/namecard/`, `ui/valBadge/`,
`ui/prepare-native/`) are protected outright.

**Operator art is exempt outright** — `char/`, `spine/op/`, and `skill/skchr_*`. That guard exists because the first
version of this tool lacked it and deleted 12 files belonging to two **playable** 6★ operators (麒麟R夜刀
`char_1029_yato2`, 丰川祥子 `char_4182_oblvns`): both are in `data/chess.json`, which is what the shop and the board
field, but neither has a `chars` entry in `data/assets.json`, so "not in the manifest" looked like "unused". Every file
was restored from the local client's `spritepack/{ui_char_avatar,char_portrait,skill_icons}_*.ab`, so the recovery path
is real — but the lesson is that a manifest is not a roster, and a roster is not a manifest.

```bash
node tools/prune-assets.mjs                  # dry run: the plan, per directory, and the total
node tools/prune-assets.mjs --yes            # delete
node tools/prune-assets.mjs --yes --backups  # also delete local/**/_backup_unrotate/ (the unrotate backups)
```

`public/assets/local/**` stays out unless `--backups` is passed, because it belongs to `tools/local-extract`. The
`_backup_unrotate/` directories are that tool's restore copies (`unrotate_atlas.py:84,101`): deleting them saves
~124 MB and means re-running `local-extract` to undo a rotation fix.

Everything it removes is downloadable again (`node tools/setup.mjs`), except those unrotate backups.
### Behind a TLS-intercepting proxy

A local proxy or accelerator (Clash, a capture tool, a corporate MITM box) replaces the TLS chain with its own
root. `curl` and browsers read the Windows certificate store, Node does not, so every HTTPS download fails with
`UNABLE_TO_GET_ISSUER_CERT_LOCALLY` and each file shows up as a transient error (`err=…`) instead of a 404: the
downloads look permanently broken while the server is fine. Nothing is wrong with the machine — it just trusts
one more root than Node ships with.

`tools/setup.mjs` and `tools/fetch-assets.mjs` handle this themselves before the first download, and print nothing
when they succeed: a machine behind a proxy is the normal case here, not a warning.

1. **Already configured** — `NODE_EXTRA_CA_CERTS` is set, so there is nothing to do.
2. **Healthy chain** — a handshake to `raw.githubusercontent.com` succeeds, so there is nothing to do.
3. **Intercepted** — the handshake fails with a certificate error, so the store's roots are exported to
   `.cache/certs/windows-roots.pem` (git-ignored, local-only state) and added to this process with
   `tls.setDefaultCACertificates()` (Node ≥ 22.15); the handshake is then retried. A cached bundle from an earlier
   run is tried first, and if the proxy's root rotated it is exported again once.
4. **Older Node** (22.0–22.14, no such API) — the bundle is handed over through `NODE_EXTRA_CA_CERTS`, which is
   read at startup, so the script restarts itself once; the parent waits for that child and returns its exit code.
5. **A real network problem** (DNS, refused connection, timeout) is reported as such and never answered with a
   certificate export. A bundle that does not fix verification is stated instead of being swallowed.

`node tools/doctor.mjs` shows a 「本地根证书」 row when interception is detected, so the diagnosis stays available
without every launch opening with a red paragraph about a condition that is corrected a moment later.

### Source snapshot verification

`node tools/fetch-assets.mjs --source-snapshot=/path/to/sources.json` enables content verification for upstream
downloads and cached JSON indexes. Without it, the existing size/format reuse policy is unchanged.
The snapshot is supplied by the caller, with one entry for each source repository and branch used by the current plan:

```json
{
  "owner/repo@branch": {
    "commit": "1111111111111111111111111111111111111111",
    "tree": "2222222222222222222222222222222222222222"
  }
}
```

Both identifiers must be full 40-character hexadecimal Git SHAs. The caller must supply the root tree belonging to
that commit. Candidate URLs and their order still come from the generator, not from an old ledger. GitHub's tree API
resolves each candidate to a blob at the supplied tree; truncated recursive results are discarded and lookup walks
complete nonrecursive subtrees (at most 64 path segments). Complete trees are memoized within the run.
Failed nonrecursive lookups can retry on the next lookup; failed recursive probes remain cached and use the subtree fallback.
Payload requests use the pinned commit through the selected direct/mirror policy. A payload must pass both existing
format checks and `SHA1("blob " + byteLength + "\0" + rawBytes)` comparison with the authoritative blob. A same-size
stale mirror response is rejected and the next transport is tried. Matching untransformed local bytes are reused,
including across source revisions, and the ledger is updated even on a skip. Ledger URLs retain the logical source
branch for cache grouping and Spine page lookup, rather than the mirror or pinned transport URL.

JSON indexes are verified before parsing or planning. Missing snapshot entries, unsupported source URLs, malformed
API responses and API failures fail closed; they do not allow stale indexes to drive the plan. Failed asset replacements,
including confirmed source absence and HTTP 404/410, preserve existing bytes and ledger records. `--prune` protects
these paths across all consumers, even when an older ledger has no blob record. Preservation alone does not authorize
publication: only files matching the current source blob or revalidated against a previous ledger blob can enter the
rebuilt manifest. Legacy files without that proof remain on disk for retry, excluded from the manifest and post-processing.
When a transient error blocks later alternatives, `--prune` preserves their cached files without publication approval.
Unattempted cached alternatives cannot enter the rebuilt manifest. A verified run exits 1 on
download errors or font-generation errors; missing optional sources still follow the existing fallback/drop rules,
and `--strict` rejects dropped leaves. The manifest shrink guard remains in effect.

Mutable atlases are downloaded and verified in raw form on each verified run, then normalized by the existing Spine
pipeline. Atlas page discovery, normalization and skeleton parsing (including parse-cache reuse) require accepted inputs;
every texture page must also be accepted. A previously normalized atlas that no longer matches its raw blob is preserved
on failure but cannot be used until a verified raw replacement arrives. Pruning defers deletion within a failed model's
directory, preserving old extra pages without using a rejected atlas for page discovery.
Font originals use the same verifier and accepted file set. Accepted originals reuse matching WOFF2 outputs;
rejected originals keep existing WOFF2 files on disk but do not enter the new font manifest or generated CSS.
If no font is accepted, the existing `fonts.css` is left untouched and no CSS is published in the new manifest.
When accepted fonts generate CSS, replacement is atomic and includes only those fonts.
Local-client extraction overlays are not upstream downloads and are outside this check.

`--offline`, `--add-only` and `--local-spines` are incompatible with verification. `--dry-run` still verifies the indexes
needed to produce the plan, but does not verify asset payloads. `GH_TOKEN`, when set, authenticates only requests to
`api.github.com`; API redirects are rejected and the token is never sent to raw sources or mirrors.

### Manifest guards and default download policy

**The manifest never shrinks by accident.** An entry whose files are missing on this machine is left out of a rebuilt
manifest, so a run where some downloads failed (or whose upstream audio / model index lost them) would drop entries that
every other install still has from the committed `data/assets.json` (a pull request once carried such a manifest, 42
audio entries short — all 42 still resolve upstream; PR #7). When the rebuilt manifest lacks an entry of the current
one, the run keeps the current file, prints the entries it would drop (also in the report: `droppedEntries`,
`manifestWritten: false`) and exits 1. Re-run to retry the downloads, or pass `--allow-shrink` (or `--prune`) when the
smaller manifest is intended, for example after a mapping change. Build fields (`version`, `hash`, `generator`,
`stats`), new entries and a changed value are never a drop (`tools/assets/manifest.mjs droppedEntries`). A run whose
plan legitimately narrows — like the 干员战斗语音 default, which no longer plans the three prep-only slots (360 entries,
DESIGN §21.30) — reports exactly those entries and needs `--allow-shrink` once; the list it prints is the check.

**A dropped leaf is reported, never silent.** `resolveTemplate` leaves out every entry none of whose alternative files
is on disk — for a leaf that is an entry the client loses outright: a unit whose `attack` sound was never downloaded has
no `audio.sfx.units[charId].attack` at all, so the sound is simply missing (nothing falls back; there is no URL to
retry). That is a different thing from an entry whose *fallback* was used. The run therefore prints a summary naming at most eight such leaves
and records the complete list as `droppedLeaves` (a subset of `misses`, which also lists the
unresolved Spine models):

```
[assets] 1 leaf dropped: no alternative on disk (audio.sfx.units.some_char.attack)
```

A run with nothing dropped prints `[assets] no leaf dropped: every planned leaf has a file on disk`. This is only
observability: which files are planned, downloaded and written does not change. `--strict` (or `SP_ASSETS_STRICT=1`)
turns those drops into a failure (exit 1, the leaves named) so a CI or packaging run cannot ship a manifest with such
holes — the committed manifest's shrink guard cannot see them once the entry is already gone. The manifest may
already have been written before this check returns failure; strict mode does not roll it back.

The script is **idempotent**. A file on disk is kept, not re-downloaded, when any one of these holds:
- its size matches the ledger entry from a previous download (`.cache/assets-ledger.json`);
- its size matches the byte count recorded in research;
- no size is known, but the file passes format validation. Validation checks the PNG signature and `IEND`, the MP3 header, the sfnt header, the atlas page line, and that a skel is not an HTML error page.

Every download is written to a temp file, then renamed into place. A partial download therefore never reaches its final path.

How downloads are fetched:
- 16 connections at a time.
- Each source gets 3 attempts with exponential backoff.
- If `raw.githubusercontent.com` fails, the jsDelivr mirror (`cdn.jsdelivr.net/gh/…`) is tried.
- There is no mirror for the ArknightsAssets2 `voice` branch, because jsDelivr returns 404 for it.
- A manifest entry with fallbacks (for example an enemy icon that falls back to its base enemy's icon) only moves on to the next alternative after a **definitive 404**. When the primary fails transiently (network error, 5xx or an invalid payload after all retries), no fallback is fetched. The path is listed under `downloadErrors` in the report, and the next run retries the primary.
- A skeleton that fails to parse is deleted and removed from the ledger, so the next online run downloads it again.

The first run downloads about **548 MiB in 10,643 files** (`stats` of `data/assets.json` in 0.2.2: 574,449,900 bytes). The two 干员战斗语音 dubs are 2,674 files each, the twelve slots a battle plays for 191 operators: the Chinese one 65.6 MiB, the Japanese one 85.2 MiB (89,388,041 bytes; adding it took 107 s at about 1 MB/s from raw.githubusercontent.com). A re-run takes about 1 s. The three prep-only slots the official client uses elsewhere (干员报到 / 编入队伍 / 任命队长, 360 more files per dub, 18.4 MiB of them Chinese) are left out unless `--voice-all` is passed.

Outputs:
- `data/assets.json`: the manifest (committed).
- `public/assets/**`: art and audio (git-ignored).
- `public/fonts/*`: fonts and `fonts.css`.
- `.cache/assets-report.json`: misses, fallbacks, `droppedLeaves` (the leaves left out of the manifest for having no file
  on disk) and notes from the last run.
- `.cache/spine-info.json`: skeleton parse cache.

The run exits with code 1 if any pool operator is missing its avatar, its portrait or its Front Spine, and — with
`--strict` / `SP_ASSETS_STRICT=1` — if any leaf was dropped for having no file on disk.

Upstream indexes are cached under `.cache/`. They are downloaded when missing:
- `.cache/gamedata/excel/audio_data.json`, from `Kengxxiao/ArknightsGameData` (zh_CN).
- `.cache/ark-models/models_data.json`, from `isHarryh/Ark-Models`.

The research JSONs in `docs/research/` (03, 05, 07) define **which** ids are needed.

## What is downloaded

| Class | Source | Local path (under `public/assets/`) |
|---|---|---|
| Operator avatars, 180×180. Base, plus E2 when it exists. | yuanyan3060/ArknightsGameResource `avatar/` | `char/avatar/{charId}.png`, `char/avatar/{charId}_2.png` |
| Operator half-body portraits, 180×360 | yuanyan `portrait/` | `char/portrait/{charId}_1.png`, `_2.png` |
| Skill icons: every skill index of every planned operator (DESIGN §16 loadouts, 自选 picks) | yuanyan `skill/` | `skill/{iconId sanitized}.png` |
| Module type icons: the `typeIcon` of every module of `data/chess.json` and `data/backups.json` (the 干员调配 / 自选 module tiles when the local-client art lacks them) | AA2 `cn` `arts/ui/uniequiptype/{typeIcon}.png` (else its lower-case name: `WAH-Y` → `wah-y.png`) | `module/{typeIcon in lower case}.png` — one file per type: the official data spells one DEC X module `dec-X` and the others `dec-x`, and paths that differ only in case are one file on Windows / macOS and in a release zip |
| Enemy icons | yuanyan `enemy/`. Fallbacks: the handbook id, then the base id. | `enemy/icon/{enemyId}.png` |
| Token avatars | yuanyan `avatar/` | `token/avatar/{tokenId}.png` |
| Bond icons (the real autochess glyphs) | ArknightsAssets2 `cn` `ui/autochess/[uc]autochesscommon/arts/bondicon/`. Fallback: the camp logo. | `bond/{bondId}.png` |
| Shop item icons | AA2 `…/arts/shopitemicon/` | `item/{trapId}.png` |
| Band (strategy) icons | AA2 `…/arts/bandicon/` | `band/{bandId}.png` |
| Profession, sub-profession and battle-card icons | AA2 `arts/profession_hub`, `arts/ui/subprofessionicon`, `ui_battle_new/battlecard` | `prof/icon_{p}.png`, `prof/large_{p}.png`, `prof/battlecard_{p}.png`, `prof/sub/{subProfessionId}.png` |
| UI sprites (see below) | AA2 `ui/autochess/**`, `arts/**`, `activity/[uc]act2autochess/**`, `battle/[pack]common/sprites` | `ui/{group}/{key}.png` |
| Statistics artwork and fonts | [Official statistics template](https://ak-webview.hypergryph.com/autoChess/act1autochess) | `ui/statistics/`; fetched by asset setup, or separately with `node tools/fetch-stats-assets.mjs` |
| The 36 battle emotes and the 19 玩法说明 (tutorial) pages, which `tools/local-extract` also extracts (GitHub issue #42: without the local client a server showed default emote icons) | AA2 `cn` `ui/emoticon/theme/[uc]{themeId}/icon/{picId}.png` (`shared/constants.js EMOTE_CATALOG`) and `arts/guidebookpages/[pack]autochess/{key}.png` (1024², shown at 16:9 like the local copies) | `ui/emoticon/{dir}/{picId}.png`, `ui/guide/{key}.png` |
| Operator battle Spine (Front, Back) | fexli/ArknightsResource `spine/{id}/{id}/{Front,Back}/` | `spine/op/{charId}/{front,back}/{stem}.{skel,atlas,png}` |
| Token Spine | fexli: the default model, or else the first skin variant (`spine/{tokenId}/{variant}/Spine/`) | `spine/token/{tokenId}/{stem}.*` |
| Enemy Spine (PC build, premultiplied alpha) | isHarryh/Ark-Models `models_enemies/{key}/`, file names from `models_data.json` | `spine/enemy/{enemyId}/{stem}.*` |
| Enemy Spine that no dump carries (灼热源石虫 / 炽焰源石虫) | the local client only (`tools/local-extract/extract.py ENEMY_SPINES`, optional); never downloaded and never required: an overlay of the web alias (`enemies[id].spineLocal`) | `local/spine/enemy/{enemyId}/{stem}.*` (listed in `data/local-assets.json`) |
| Original token Spine overlays (40 summons: most 自选 summons, 凯瑟琳's 爬行号·防护单元, 凛御银灰's 风雪之眼, 香槟炸弹) | local-client extraction (`tools/local-extract/extract.py TOKEN_SPINES`, optional); the original overlay is preferred, with any listed web model retained as fallback | `local/spine/token/{tokenId}/{stem}.*` (listed in `data/local-assets.json`) |
| Official trap models: 射击台 and 阻隔工事 (`trap_1105_accrate` = renderer `crate`, #663) | `arts/maps/common/trap/trap_110.ab`, `tools/local-extract/extract.py --only mesh/trap_110`; only `trap_1106_achplat` and `trap_1105_accrate`, their materials and textures. Crate: 636 vertices / 344 triangles, own UVs, 1024² DXT1 texture; battle prefab scale 0.01, X rotation −90°. Texture copies use lossy WebP quality 95. Without the crate mesh or texture the 3D board keeps `s_common_box_01` + atlas (procedural box if that mesh is absent); 2D keeps its atlas crops | `local/mesh/trap_110/{trap_1106_achplat,trap_1105_accrate}.obj`, `TX_*.png` / `.webp`, `materials.json`, `prefab.json` (listed in `data/local-assets.json`) |
| Official battlefield scenes (one per battlefield: meshes, lightmaps, albedo textures; DESIGN §15, DESIGN §30.21) | the scene bundles `scenes/activities/<season>/level_<stage>/…` (`tools/local-extract/extract.py --only scene`, optional). The client carries them only while the season runs; off season `tools/local-extract/fetch_scenes.py` downloads the bundles of the in-season version `26-04-13-12-31-42_e9b560` from the official CDN into `.cache/official-scenes/` (33 bundles, 22,801,308 bytes compressed on the Android list, md5-checked), and the materials / textures still come from the local client's theme bundles. The 0.2.5 full release zip includes the extracted files under `public/assets/local/scene/` when the maintainer extracted them before packaging; a lite zip and a source install may fetch and extract them (`node tools/setup.mjs --scenes`). The repository never stores the bundles or the extracted files. Normal, metallic-gloss and emission copies are lossless WebP (emission only when the material's `_EMISSION` keyword is on; lossy 4:2:0 was turning saturated lights grey); albedo and lightmaps stay lossy quality 95; `env` stays PNG. An extract whose manifest `scene` record is older than this version, including the previous lossless normal/gloss extract, is stale, and setup asks once. Answering yes on that version-only prompt runs `extract.py --only scene`, the same as a first extract; answering no is remembered. A partial set (some battlefields missing) still does not start that extract from a typed yes. Without a scene the 3D board draws its procedural metal tiles | `local/scene/{stageId}/scene.json`, `scene.bin`, `lm{i}.*`; `local/scene/tex/{texture}.*` (listed in `data/local-assets.json`) |
| Official battle effects (特效: the particle systems, meshes and textures of hits, projectiles, casts, status loops and skills; DESIGN §33) | the local client only (`tools/local-extract/extract.py --only fx --fx-set used`, opt-in: a plain extraction leaves them out); WebP quality 90 by default, optional `--fx-texture-format png` for lossless textures (§35.96); never downloaded; inclusion in full release zips follows `tools/package.mjs FULL_ZIP_FX` (currently on) | `local/fx/index.json`, `local/fx/textures.json`, `local/fx/prefabs/{key}.json`, `local/fx/tex/{key}.webp` or `.png` (and `tex/half/`), `local/fx/mesh/{key}.json` (listed in their own `data/local-fx.json`, not in `data/local-assets.json`) |
| BGM | AA2 `voice` branch `audio/sound_beta_2/music/**` (大厅/休整期 `act1autochess`, 开战 `act13side/m_bat_kazimierz2_{1,2}` — 骑士之日 / 无畏者; the 开战 track follows the round: `_2` 无畏者 rounds 1–7, `_1` 骑士之日 from round 8) | `audio/bgm/{file}.mp3` |
| SFX (UI, battle, per unit) | AA2 `voice` `audio/sound_beta_2/**`, mapped from `audio_data.json` banks | `audio/sfx/{same sub-path}.mp3` |
| 干员战斗语音 | AA2 `voice` `audio/sound_beta_2/voice_cn/{charId}/cn_nn.mp3` (Chinese, `audio.voice`) and `voice/{charId}/cn_nn.mp3` (Japanese, `audio.voiceJp`). Same file names in both dumps. `--voice-lang=jp` fills `audio.voice` from `voice/` instead; the game ships only Chinese and Japanese dubs. | `audio/voice/cn/{charId}/{cn_nn}.mp3`, `audio/voice/jp/{charId}/{cn_nn}.mp3` |
| Fonts: Bender Regular and Light, Novecento Wide | TimWangZi/The-font-of-Arknights | `public/fonts/*.{otf,ttf,woff2}`, `public/fonts/fonts.css` |

The `stem` of a Spine model is the upstream file name. Two examples: `char_107_liskam` has the stem `char_107_liskarm`, and `enemy_9032_aclionk` uses `enemy_1559_vtlionk`. The skel and atlas of a model always share one stem. pixi-spine locates the atlas by swapping the extension, so this matters.

### Official operator art referenced by plugins (0.3.1)

`node tools/setup.mjs --local` also extracts official operators referenced by installed plugins but absent from
`data/chess.json` and `data/backups.json.units`. It reuses the bounded, JSON-only W5 discovery (`fx.unit`,
`origin.charId`, `art.ref`, `art.assets`, official-format ids/keys, including Forge-derived records), including
disabled plugins. Each id must also exist in `.cache/gamedata/excel/character_table.json`; a missing/unreadable
table discovers nothing. [ASSUMED] At most 256 distinct operators per installation/run, sorted by id after
deduplication and roster exclusion; the Python planner independently enforces the same cap. Other discovery limits
are documented in [PLUGINS.md](PLUGINS.md). Art-only `_1`/`_2` references resolve to the base character, as in the renderer; effect unit
ids retain exact matching. A normal startup/update setup offers a re-extraction when references or files are missing;
the answer defaults to **no**. Typed yes, `--local` or `--yes` authorizes it; `--check` and `--no-local` never extract.
A declined gap set is remembered; a changed set may ask again [ASSUMED].
The art gate runs before full extraction too: the ordinary default-yes local-client prompt does not authorize
plugin art. A direct `extract.py` full run excludes plugin art unless `--plugin-art` is passed; `--only plugin-art`
explicitly selects it. Setup adds `--plugin-art` only with the art authorization above.

The local client's `spritepack/ui_char_avatar_*.ab` supplies base/`_2` avatars; `spritepack/char_portrait_*.ab`
supplies `_1`/`_2` portraits. `chararts/<charId>.ab` supplies the `defaultskin.prefab` Front and Back renderers,
their skeletons, atlases and every page (the existing alpha merge and atlas normalization). The existing Spine
parser supplies animation roles, durations, hits and bounds. No building models, alternate skins, illustrations,
voices or gameplay records are extracted by this path.

Files go to ignored `public/assets/local/char/{avatar,portrait}/<charId>/` and
`public/assets/local/spine/char/<charId>/{front,back}/`. `data/local-assets.json` lists them in `groups` and adds
`chars[charId]` using the existing asset-record shape (`avatar`, `avatarE2`, `portrait`, `portraitE2`, `spine`).
The server merges these records into the **served** `/data/assets.json` before cosmetic layers apply. Shop cards,
details, 自选 and board models use the ordinary asset helpers; references can borrow the newly available art too.
Existing base slots win [ASSUMED]; room/personal plugin art keeps its usual priority. `data/assets.json` on disk,
gameplay data and all content hashes stay untouched. With no local operator art, the served content stays unchanged.
Registry checks and packing classify `assets.add`/`assets.override` against the original `data/assets.json`, while
resolving references against the merged manifest. Extracting an optional operator never adds an override requirement.

[ASSUMED] The gap check requires base pictures and both battle directions, plus E2 pictures when the cached official
table declares three phases; it checks the actual files too. Partial re-extraction retains earlier successful slots
and unrelated groups. Unavailable bundles leave gaps and existing fallbacks: a missing card picture or a generic
board marker if neither the plugin nor the installation supplies art. E2 helpers already fall back to base pictures.
Sprite read/decode/write failures are logged per object; later valid sprites in the same bundle are still extracted.
Restart/reload after extraction to refresh the page's cached manifest. A static host without the Node manifest view
does not merge these extra operator records.

For an isolated extraction (no writes to the installation), supply **both** output paths and an installation root
containing the plugin JSON and roster; `--only plugin-art/<charId>` narrows the discovered references:

```bash
.venv-extract/bin/python -B tools/local-extract/extract.py --only plugin-art \
  --plugin-root /tmp/operator-check/install --out /tmp/operator-check/art \
  --manifest /tmp/operator-check/local-assets.json
```

`--game <install dir or AB root>` selects a local game explicitly; otherwise the existing local-install detection applies.

### Re-extracting scenes after an update

Scene extraction version **4** removes complete, exact redundant renderers (GitHub #684, DESIGN §34.24).
The official Android `26-04-13-12-31-42_e9b560` m03 scene contains both a base rock (renderer 2048) and its
`HIDDEN@1` copy (2193); static batching gives the base a different mesh buffer and lightmap UVs. **[ASSUMED]**
The maintainer's 2026-10-17 correction keeps the normal bake: all submeshes, oriented triangles, UV0, colours,
materials/textures, extra UV channels and other renderer state must agree; world matrices, positions, normals
and tangents use an absolute
`1e-6` tolerance for float32 baking. Partial overlaps and different objects stay. A surviving renderer must also
cover the removed copy's visibility (the same group or the always-visible base). Bake preference and stable-id
ties are described in §34.24; deletion is a remake art correction, not an official activation rule.

After updating, run `node tools/setup.mjs --scenes`, or answer a typed **yes** to setup's existing version-only
re-extraction prompt. Version-3 scenes still load but contain the redundant geometry; replacing code alone does
not repair already extracted files. A missing-scene/partial set retains the existing explicit `--scenes` / `--yes`
gate. `scene.json` mesh version remains 1; the manifest's `scene` record is version 4.

For inspection without replacing installed assets, the local extractor already supports **both** output options:

```sh
.venv-extract/bin/python -I -B tools/local-extract/extract.py --only scene \
  --out /tmp/grok-r48-p2/scene-extract/local \
  --manifest /tmp/grok-r48-p2/scene-extract/local-assets.json
```

Use the project's existing extractor venv (on Windows, `.venv-extract/Scripts/python.exe`). `--game <install dir or AB root>`
overrides the local-install discovery (including the configured CrossOver Arknights bottle); `--scenes <AB root>`
overrides the archived scene-bundle search before `.cache/official-scenes/*`. **Both** `--out` and `--manifest`
must point into scratch: `--out` alone still writes the default `data/local-assets.json`. Each scene logs its
drop count, and every deletion names both renderer ids, object paths, groups and triangle count. These files
remain local; no official scene bytes belong in git or fixtures.

### Id scope

Since 0.3.2, `tools/assets/versions.mjs` reads every installed official build in `shared/versions.js` and plans their
union by charId / enemyKey / iconId. A chess id is not an art identity: the same id can name different operators in
different seasons. Backups, DIY forms, summons, all skill icons, modules, items, bands and bonds participate too.
The required avatar / portrait / Front check covers the whole union. `--add-only` preserves existing manifest values
as well as files; only new entries, the content hash and statistics change. This keeps today's presentation stable
when filling an earlier season's gaps (history §35.109).

To fill gaps from an installed official client without downloading art:

```bash
python tools/local-extract/extract.py --only versions --game <client-or-bundle-root>
python tools/local-extract/extract.py --only fx --fx-set used --fx-add-only --game <client-or-bundle-root>
node tools/fetch-assets.mjs --offline --add-only --local-spines
node tools/assets/coverage.mjs --files --fx
```

`--only versions` stages missing portraits/avatars, default Front/Back models, enemy models and icons, skill/module
icons and strategy/item/bond icons; it copies only absent files into the shared asset tree. A full local extraction
also runs this job. The six earlier-only enemy models are part of the regular local enemy extraction and freshness
contract. FX discovery reads every version's roster. `--fx-add-only` crawls units absent from the existing index,
adds their missing effect prefabs and keeps the existing units/skills/projectiles/prefabs; it never prunes the set.
It can retain legacy projectile records beside current records (`rolesVersion: 1` marks newly extracted projectile
role metadata); the runtime continues to read legacy behaviours. When working in a shared asset tree, stage the FX
output with copies of the existing `fx/index.json`, `fx/textures.json` and `data/local-fx.json`, then publish absent
files and the merged indexes. The full package and asset pack read the resulting three manifests normally.
The official `character_table.skills[].overridePrefabKey` is recorded as a unit-local skill alias, so 万顷's shared
S1 skill id selects `skchr_wanqin_1` without replacing that shared skill for another operator.

`node tools/assets/coverage.mjs` checks declarations without requiring official files, suitable for CI.
`--files --fx` additionally checks local files and the extracted effect index. `--json=<file>` and
`--markdown=<file>` write the full per-record inventory. Documented current-version fallbacks (effect-only summons,
one-facing models, the `enemy_9016_acstmr` icon and escaped-stage shared boards) are explicitly labelled, not counted
as newly missing assets. Full illustrations and alternate outfits remain optional cosmetic-plugin art for every
version; base/E2 avatars and half-body portraits are mandatory where the data selects them.

- **Operators:** the pool, hidden chess, backups and DIY picks of all installed official versions, keyed by charId (`tools/assets/versions.mjs`). The current union has 229 operators (210 in today’s data and 19 earlier-only), all with Front models and 225 with Back models. Three bards and 安洁莉娜 use one facing. The plan supplies base/E2 avatars and half-body portraits, default battle Spine, every skill icon and skill sound, and sub-profession icons. Extra identities use the established `patternOperator` URL patterns.
- **Tokens:** the union of each version’s `tokens.json` and backup/DIY summons. The manifest has 58 `token_*` entries; char/enemy-backed summons resolve through those identity tables. Pictures and available default models come from the normal plan, supplemented by the official local-client overlay ("Token models from the local client"). Five effect/marker tokens have no separate Spine and keep that documented presentation.
- **Enemies:** 258 manifest identities: the existing 252 plus six earlier-only enemies. 心烛 remains without an entry. The set is the union of:
  - the 07 enemy list;
  - every enemy in the `act1autochess_*` wave, boss and 联防 levels that act2 modes use (from `05-maps.json`; the tutorial is excluded);
  - the bosses (`boss_1..10`);
  - the closure of their summons (`randomEnemyAttribute` spawns and blackboard `enemy_key` references);
  - every key of the installed versions’ `enemies.json` (built by `tools/build-data.mjs`, when present), which adds for example the enemies swapped in by 机变 effects;
  - the bosses' handbook/model ids, such as `enemy_1559_vtlionk`;
  - enemy units spawned by operator kits (research 03 skills/talents). For example, 隐德来希's default S3 summons 心烛 `enemy_5601_entlec` through the talent key `take_extra_enemy_key`. 心烛 has no icon and no Spine in any dump, so it has no manifest entry: it is reported as a miss, and the client must draw a glyph.
- **Extra tokens:** any `token_*` key of an installed version’s `tokens.json` that research does not list gets the default avatar and Spine locations.
  - The non-token summons in that file (`enemy_9012_acloon` 炎佑, `char_605_cmedic`, `char_613_acmedc`) are found under `enemies` and `chars`.
- **Skill icons:** every skill index of every planned operator (the default one first; DESIGN §16 loadouts, the 自选 picks' three skills): 557 icons across the four versions.
- **UI:**
  - every group from `07-assets.json → autochessUi`: rarity, elite and chess-level sprites, the shop panel and cards, HUD, bond board, equip slot, round dialog, band choose, settlement, prepare backdrop;
  - `arts` (rarity stars, elite icons, the camp logos of pool nations, the loading illustrations used by the act2 modes, battle common sprites, act2 entry backdrops and season logo, item rarity frames);
  - extras (`tools/assets/plan.mjs UI_EXTRAS`): mode choice art, battle-ready backdrops, battle UI (speed, pause, HP slider, attack range, boss avatar frame, skill ready), `empty_skill`, the 机变 panel and cards, the equip-replace dialog, the bond detail dialog, the prep-ready panel, stage-info titles, the 36 battle emotes (`emoticon/{dir}/{picId}`) and the 19 玩法说明 pages (`guide/{key}`) — these two keyed by the group and name of `data/local-assets.json`.

## Post-processing

- **Atlases** (research 07 §5.3):
  - Insert `size: W,H` right after each page name. fexli atlases omit it; the value is read from the PNG header. An existing size that disagrees with the PNG is corrected.
  - Ark-Models enemy atlases get `pma: true`, because their textures are premultiplied. pixi-spine reads this and sets `ALPHA_MODES.PMA`.
  - Page names are sanitized to safe file names.
  - All of this is idempotent.
- **Skeletons:** every `.skel` (Spine 3.8.99 binary) is parsed in Node with `@pixi-spine/runtime-3.8`, the parser the client ships.
  - The parse extracts animation names and durations, event names, `OnAttack` times per animation, and bounds.
  - Attachment paths are checked against the atlas regions.
  - Then the animation-role resolver runs. See `tools/assets/anim-roles.mjs` and research 07 §5.4.
  - Runtime skill attacks (§34.31) distinguish a cast from a strike. Blemishine S2 uses the verified official
    mode's Attack / Attack_Down, S3 Skill_3; this does not request the optional effects index. Her Skill_2 has
    OnAttack and therefore needs that verified mapping even without the index. §35.20 also verifies normal attacks
    for Texas S1/S2, Vigil S1/S2, Specter the Unchained S1, Reed the Flame Shadow S2 and Nearl the Radiant Knight S2.
    They select the installed model's attack role (including Begin/End and downward variant), with or without the
    index. Held loops, own strikes and skill idles retain their existing logic. The alleged Tulip S2 is not an
    official skill in the local tables (§35.21); no mapping is added for it.
    Raw effects-index animKey values are not generally skeleton clip names: mode `_replaceAnimPairs` and skin
    `_animations` are not exported by the current index. Other indexed skills retain their existing roles until
    those mappings are available [ASSUMED]. No manifest or skeleton metadata is rewritten.
  - A web enemy model whose clip names mislead the resolver gets the roles of its official battle prefab
    (`tools/assets/spine.mjs PREFAB_SPINE_ROLES`, read from the local client's `battle/enm_pfb_*.ab`: the prefab's anim
    key → clip table and the clip its Spine starts on): 普通囚犯 / 老练囚犯 start on their grey `*3` set (【禁锢】), not
    the unnumbered red one (【解放】) the names point to. 盐风主教昆图斯, 假想敌：胄 (both records) and 阿利斯泰尔 get
    `skills` per data slot from their EnemySkill abilities' `_animKey` (fx/index.json `units.<key>.skills.*.abilities`):
    the resolver's "Skill_n = slot n−1" swapped 大潮 / 崩坍 and gave 死亡集群 `Skill_2` for `Skill_3` (0.3.2, history
    §35.19). The same table covers 泥岩 (its two slots swapped), “自在” (CrossAttack `Skill_01_02`), “斩胄之剑” / “破胄之锤”
    (`Launch_Begin` / `Back_End`), 锏 (`A_Skill2` / `B_Skill2`) and, as `strike` slots (an attack-class skill whose
    attack plays the clip, design/client.md §9), 杰斯顿·威廉姆斯 (`C1_Skill` / `C2_Skill`) and “碎铳之簧” (`Skill_b` /
    `Skill_c`) (history §35.48). A slot whose ability names no clip keeps the resolved one, marked in the table
    ([ASSUMED] for 自在's 破桎而出). `test/enemy-skill-clips.test.js` compares every enemy slot the sim casts with the
    official animKey when the effects index is extracted. `applyRoleFix` checks every clip of a `skills` map; a fix naming
    a missing clip keeps the resolved roles.
- **Fonts:** OTF/TTF files are converted to WOFF2 by a built-in encoder (`tools/assets/woff2.mjs`: Brotli with null transforms).
  - Its output was verified lossless against Google's reference `woff2` decoder.
  - `fonts.css` lists WOFF2 first and falls back to the original file.
- Images stay PNG. WebP conversion is not done: it would need a native dependency. The local-client board textures are the exception: `tools/local-extract/extract.py` (Python, where Pillow is already a dependency) writes WebP copies of the 14 textures the 3D board downloads (`WEBP`: colour maps lossy at quality 95 with the alpha and the RGB under transparent texels kept, normal and data maps lossless) and `data/local-assets.json` lists the copies; the PNGs stay beside them for `tools/crop-board-atlas.mjs`. The 19 local 玩法说明 pages get a WebP copy too (`GUIDE_WEBP_MODE`, lossy quality 90 since the maintainer's side-by-side look of 2026-10-12: 25.6 MB → 4.2 MB on the CN client's pages; lossless would be 17.4 MB), listed in place of the PNG, which stays beside it; the mirror copies under `ui/guide/` stay PNG. `extract.py --webp` adds the copies to an existing extraction without the client. Scene maps (`tools/local-extract/scenes.py`) use the same split: normal, metallic-gloss and emission are lossless WebP, albedo and lightmaps stay lossy at quality 95, and the reflection atlas stays PNG.

## Manifest schema (`data/assets.json`)

All paths are URL paths relative to the site root, for example `/assets/char/avatar/char_002_amiya.png` — in the committed file; a server hands them out with a content-hash segment ("The committed manifest and the served manifests" below). **Only entries whose files exist on disk are emitted.** When a key is missing, the client should use its fallback (research 07 §5.6).

```js
{
  version: 1,                       // schema version
  hash: 'a1b2c3d4e5f6',             // content hash (cache busting)
  generator: 'tools/fetch-assets.mjs',
  stats: { files, bytes, chars, charsWithBack, enemies, enemiesWithSpine, tokens, tokensWithSpine,
           spineModels, bonds, items, bands, skills, modules, ui, sfxUnits, voiceChars, voiceJpChars },
           // voiceChars / voiceJpChars count the two dubs (Chinese and Japanese); there are no other dub trees
  chars:   { [charId]: { avatar, avatarE2?, portrait, portraitE2?, illust?, spine: { front: Spine, back?: Spine },
                         skins?: { [skinId]: { name, group?, avatar?, avatarE2?, portrait?, portraitE2?, illust?,
                                               spine?: { front: Spine, back?: Spine } } } } },
                         // illust: the full illustration (立绘) a detail view shows; skins: one record per appearance,
                         // keyed by the installation's own skin id (char_4058_pepe@sightseer#2; a cosmetic plugin writes
                         // the same map, docs/PLUGINS.md §9). Neither is emitted today: the committed manifest has no
                         // such picture and no per-skin art, so a plugin's write and not a build fills them
  enemies: { [enemyId]: { icon, spine?: Spine, spineAliasOf?: enemyId,
                          spineLocal?: { group, skel, atlas, textures, …Spine } } },
                          // spineLocal: an optional local-client model; file names in a data/local-assets.json group,
                          // not URLs, and always emitted (independent of the disk) — "Enemy aliases" below
  tokens:  { [tokenId]: { owner: charId|null, avatar?, spine?: Spine, spineVariant?: string,
                          spineLocal?: { group, skel, atlas, textures, …Spine } } },
                          // spineLocal: as for enemies — "Token models from the local client" below
  bonds:   { [bondId]: url },       // white glyphs; tint in CSS/canvas
  items:   { [trapId]: url },
  bands:   { [bandId]: url },
  skills:  { [iconId]: url },       // iconId = skill_table iconId ?? skillId
  skillsById: { [skillId]: iconId },
  modules: { [typeIcon]: url },     // module type icon (uniequip typeIcon, e.g. 'sol-x'): public/js/screens/loadout.js
                                    // moduleIconOf after the local-client art
  ui:      { ['group/key']: url },  // e.g. 'hudPanel/icon_hp', 'shopCard/frame_lv1', 'loading/loading_ac_core';
                                    // 'emoticon/basic/pic_happy_battle', 'guide/autochess_home_1': the data/local-assets.json
                                    // group + name of the same picture (the client takes the local one first)
  prof:    { icon: {caster…warrior}, large: {…}, battlecard: {…, token}, sub: {[subProfessionId]: url} },
  audio: {
    bgm:     { lobby, prep, combat, combatAlts?: [{ intro?, loop }, …], unite?: { intro?, loop }, boss: { intro?, loop } },
             // intro then crossfade to loop (1 s); combatAlts = the 开战 tracks of the mode's own act, chosen by the
             // round, not drawn: [0] = m_bat_kazimierz2_1 骑士之日 (rounds 8–13), [1] = m_bat_kazimierz2_2 无畏者
             // (rounds 1–7) — audio.js combatTrackFor / bgmKeyFor 'combat:<i>', the same on every client;
             // `unite` = 联防's own track — the official escaped_single / escaped_multi levels declare
             // `bgmEvent = corrosion` (卡西米尔 act13d5d0), so the rescue phase does not reuse the 作战's track
             // (audio.js bgmKeyFor 'unite', falling back to `bgm.combat` for a manifest that lacks it)
    bossBgm: { [bossId]: { intro?, loop } },                   // per-boss track of its R14/R15 level
    voice:   { [charId]: { start, faceEnemy, select, place, skill1…skill4,
                           resultFour, resultThree, resultTwo, resultLose } },
                           // 干员战斗语音: an operator's official battle lines (charword_table.json placeType → slot,
                           // tools/assets/audio.mjs VOICE_SLOTS); a slot with several lines is an array and the client
                           // draws one (public/js/audio.js voice); a slot whose lines are all missing on disk is left
                           // out (an operator with none has no entry), never an empty array. Only these twelve ever play (DESIGN §21.30): the
                           // prep-only slots 干员报到 / 编入队伍 / 任命队长 are left out of the plan by default —
                           // nothing requests them and they cost 360 files (19.3 MB) per run — and `--voice-all` adds
                           // them (audio.mjs VOICE_PREP_SLOTS) for the complete official set
    voiceJp: { [charId]: { …the slots of `voice` } },
                           // the Japanese dub (0.2.2, the owner's request 「全套的日配语音」): the same slots, lines and file
                           // names as `voice`, under /assets/audio/voice/jp/ (AA2 `voice/`). The client plays it when the
                           // player picks 日本語 (settings 语音语言, not tied to the interface language) and falls back to
                           // `voice` for a slot it lacks or a file the host does not have (public/js/audio.js voiceLine);
                           // the full zip ships it unless tools/package.mjs FULL_ZIP_JP_VOICE is off
    voiceLang: 'cn',       // default dub: 'cn' | 'jp'
    voiceLangs: { jp: { [charId]: { …the slots of `voice` } } },
                           // multi-dub tables (workshop mod layer): only 'jp' (same content as voiceJp) besides the default
                           // `audio.voice`; a missing line falls back to the Chinese file of the same name. No other
                           // dubs exist: English / Korean / own-language trees are no longer planned or shipped.
    sfx: {
      ui:     { click, back, confirm, tab, pick, drop, error, buy, sell, income, refresh, freeze, levelup,
                merge, equip, itemMerge, bondUp, artPlace, ready, timer, draft, yourTurn, yourTurnCircle,
                target, broadcast, danger, emote, roundStart, rest, battleStart, battleStartBoss,
                bossRoundTeam, bossRoundSingle, bossRoundSecret, killBoss, killBossAll, killBossNormal,
                defenceStart, defenceUnite, battleOverReduce, battleOverNoReduce, battleOverNormal, goFirst,
                disconnect, settlementSucceed, settlementFail, settlementTeam, settlementBossSign,
                goodEvaluation, load, start, matchSucceed, matchFail, matchCancel, joinRoom },
      battle: { deploy, tokenDeploy, charDie, enemyDie, enemyDieHeavy, enemyHit, heal, leak, win, lose, killCoin },
      units:  { [charId|tokenId|enemyId]: { attack?, hit?, skill?, skills?: {[skillIndex]: url}, attacks?: {[skillIndex]: url}, hits?: {[skillIndex]: url}, die?, born?,
                attackMix?: {[skillIndex]: {p?, vol?}}, hitMix?: {[skillIndex]: {p?, vol?}},
                mix?: { [attack|hit|die|born]: { p?, vol? } },
                pools?: { [attack|hit]: bankId }, attackPools?: {[skillIndex]: bankId}, hitPools?: {[skillIndex]: bankId} } },
      pools: { [bankId]: { maxSoundAllowed, popOldest,
                sounds: { [pathUnderSoundBeta2]: { minPitch, maxPitch, delay } } } }
    }
  },
  // units' mix (tools/assets/audio.mjs bankMix; community report #30): the official bank of a role's sound — `p` = the weight
  // of its sounds that have a file over all weights (an empty asset is a chance of silence: 猎狗pro / 深池侦察犬 0.2), `vol` =
  // the played file's volume (妖怪 0.7); only values other than 1. public/js/audio.js plays the role with chance p at its
  // base gain × min(1, vol)
  // units' attack / hit (tools/assets/audio.mjs pickUnitSfx): operators get normal-mode banks only — the plain
  // `attack` / `combat` ability first, never a bank holding a skill-mode file (`_d` / `_h` / `_s`; the normal attack's end
  // in `_n`) — with their own projectile banks (ON_PROJECTILE_BORN / _HIT.projectile_chr_<name>) as fallbacks
  // (DESIGN §18.4: 纯烬艾雅法拉's S3 impact used to be her `hit`); an operator with such a plain bank (its default mode is
  // the unsuffixed ability) never takes a numbered variant `attack.N` — a skill mode's, whatever its file name (银灰's S3
  // swing p_atk_silver_n, community report of 2026-10-06); one that numbers its default mode takes those banks (`attack.0`,
  // `attack.0.1` …, START before ON) before any other number, so a shallower skill bank never wins (弑君者's S3 `attack.3`
  // smoke impact was her normal one until 0.3.2, DESIGN §35.38); enemies and tokens take the first attack-like bank
  fonts: { css: '/fonts/fonts.css', faces: { [name]: { family, weight, woff2?, original } } }
}
```

Attack/hit pool metadata is generated by `tools/assets/audio.mjs indexAudio().poolOf` → `tools/assets/plan.mjs`
from `excel/audio_data.json soundFXBanks` (GitHub #680, DESIGN §34.25). Bank aliases retain the canonical bank id;
different banks sharing a file remain separate. `sounds` keys are lower-case paths under `sound_beta_2`, with `.mp3`,
not download URLs; the actual selected alternative supplies its pitch range and delay (seconds). Only
`data/assets.json` grows; no game media is added. The client uses the selected normal/mode reference, draws the
pitch in that range and schedules the delay on Web Audio's clock. Limits/takeover and the retained [ASSUMED]
remake anti-spam rules are specified in [design/client.md](design/client.md#skill-mode-sound-and-delayed-models-2817-2822).

### The `Spine` object

```js
{
  skel, atlas, textures: [url],       // load with PIXI.Assets.load(skel); atlas/png sit next to it
  pma: boolean,                       // true only for the fetched Ark-Models enemies; false for the extracted models,
                                      // whose straight pages carry no `pma` field
  anims: Roles,                       // resolved roles, below
  animations: { [name]: seconds },    // every animation with its duration
  events: [name],                     // e.g. ['OnAttack', 'OnStart']
  hits: { [animName]: [seconds] },    // OnAttack event times (apply damage / spawn projectile)
  bounds: { x, y, width, height } | null  // skeleton AABB (setup pose, skeleton units)
}
```

The enemies' attack clip lengths are also a data input: `tools/build-data.mjs` copies each enemy model's
`anims.attack.loop` length and first `hits` time into data/enemies.json `attackAnim` (the sim stands an unblocked
ranged enemy for that clip, GitHub #58, and strikes every enemy attack at that frame, 0.2.0; docs/DATA.md §9) — rebuild the data after a manifest change that touches them.

### The `Roles` object

```js
Clip      = { begin: string|null, loop: string, end: string|null, via?: 'combat'|'attackAny'|'skill'|'idle'|'attack' }
SkillClip = Clip & { index: number /* 0-based skill index */, idle: string|null /* Skill_n_Idle */,
                     strike?: true /* an enemy's attack-class slot: the attack it is cast in plays this clip */ }
Roles = {
  idle: string, deploy: string,
  attack: Clip,            // play begin once, loop per attack, end when stopping; `via:'idle'` ⇒ add a flash
  attackDown: Clip|null,   // _Down variants (target below the unit)
  skill: SkillClip|null,   // for the chess's default skill (primary index)
  skills?: { [index]: SkillClip },   // when the char is used with several default skills (backups); an enemy: every
                           //   numbered skill clip as slot n−1 (the slot a sim `cast` event names, PR #275) — or, from
                           //   PREFAB_SPINE_ROLES, the clip of each data slot's official ability (盐风主教昆图斯, 胄, 阿利斯泰尔,
                           //   泥岩, 自在, the 胄's hands, 锏, 杰斯顿, 碎铳之簧 — history §35.48)
  die: string|null,        // null ⇒ a Back model gives way to the Front model's Die (DESIGN §22.1); any other
                           //   skeleton holds its idle's first frame while it fades out
  move: Clip|null,         // enemies: Move_Begin|Move_Start + Move_Loop|Move + Move_End → Run_*
  run?: Clip,              // the model's own Run cycle (Run_Begin/Loop/End): an enemy faster than moveSpeed 1 moves on it
  stun: Clip|null          // Stun | Stun_1 | Dizzy_Loop (+ *_Begin / *_End); null ⇒ freeze the track (timeScale 0)
}
```

`via` marks a fallback:

| `via` | The attack is actually… |
|---|---|
| `combat` | `Combat` |
| `attackAny` | a numbered attack such as `Attack_01`, possibly framed by `Attack_Begin`/`Attack_End` (`char_1045_svash2`) |
| `skill` | `Skill_1_Loop` (pure supporters) |
| `idle` | `Idle` (no attack animation at all) |

On a skill clip, `via: 'attack'` means the model has no skill animation, so the attack clip is reused.
A skill clip may also come from directional-only animations when a model has no undirected ones: for example `Skill_Right_Loop` (`char_279_excu`) or `Skill_Loop_Up` (the Back model of `char_431_ashlok`).

The resolver's full precedence list is in the header of `tools/assets/anim-roles.mjs`.

The manifest roles describe a unit's first form. Units whose skeleton holds another form's clip set get it from
`public/js/render/units.js FORMS` (keyed by Spine id, switched by the `form` of the sim's 'phase' / 'ember' / 'revive'
/ 'telegraph' / 'stone' / 'liberate' / 'substitute' / 'swap' / 'dollEnd' fx — `shared/protocol.js fxForm`; no client stage drops these fx: the runner keeps them through
catch-up frames and hidden tabs (`keepsState`), the game screen's pre-entry buffer (`keepEarly`) and the render engine's
event queue (`render/interp.js isCosmeticEvent`) too — or, for a view built mid-battle, UnitInfo `form`, which `render/app/info.js renderInfo` passes to the view; a
`change` clip plays once first, an `end` clip is timed from the fx's `dur` to finish as that state ends, keeping the
current form's death clip until the next form's fx). A blocked or revealed 隐匿 enemy is drawn solid: the sim sends the
stealth bit only while its 隐匿 is on — and 假想敌：骨刺 changes model with that bit, not with an fx (`STEALTH_FORMS`, GitHub
#296, PR #365): the manifest's `*_A` (the three-headed snake) while the bit is on, its `*_B` set (form `revealed`) the
moment it is blocked or revealed, `*_A` again when its 隐匿 is back; no change clip, a running attack, stun or freeze
pose carried over (`render/spine.js syncFormPose`). The forms:
- 掠海漂移体's crawl (`Change`, then `*_02`);
- 假想敌：骨刺 (`*_A` / `*_B`, above);
- 转译基底·α's three forms (`A_Die_B` / `_C` / `_D`, 2 s each, then `B_*` 寻仇者, `C_*` 幽灵, `D_*` 特战术师);
- the 深池逐火 embers (`Die`, then `Idle_2` / `Move_2` / `Die_2`; `Revive` ends as it stands up) and 假想敌：再生's puppet
  (`A_Die`, then `B_*`; `B_Revive`);
- the leaders' 重生: 锏 (`Revive1`, `Revive2` held, `Revive3`, then `B_*`), 扎罗 (`A_revive_1` / `_2` / `_3`, then `B_*`),
  “复仇者” (`Revive_Begin` / `_Loop` / `_End`), 杰斯顿 (`C1_Die`, then `C2_*`);
- 守墓石像 (the statue on `Sleep` [ASSUMED by name], then the flyer's `*_2`).
- the 孤岛风云 prisoners, as their official prefabs' modes: confined on the manifest's grey set, `warning` (mode R, the
  warning before the last confined attack) on the blinking orange set, `liberty` (【解放】) on the red set — 普通囚犯 /
  老练囚犯 `Idle3` → `Idle2` → `Idle`, 强壮囚犯 `Idle` → `Idle2` → `Idle3`, 拳师囚犯 / 重犯 / 传奇重犯 `*_grey` → `*_orange` →
  `*_red` (Move / Attack / Die alike; no change clip).
- the 傀儡师 operators' <替身> (form `doll` of the sim's 'substitute' / 'swap' / 'dollEnd' fx, DESIGN §22.11; the `*_B`
  clips draw the 替身's own slots and hide the 本体's): 归溟幽灵鲨 `Start_B` (it fades in), `Idle_B`, `Die_B` over its last
  second (it breaks apart and fades), `Die_B_2` when it is knocked out (it collapses), and the 本体 back on `Start_2` (a
  form's `leave` clip); 风丸 `Start_B`, `Idle_B` / `Attack_B` / `Die_B`, the 本体 back on `Start`. Facing up, 归溟幽灵鲨's
  Back skeleton has only `Idle_B` and `Start_2`, 风丸's `Start_B`, `Idle_B` and `Attack_B`: the missing clips are skipped.
  Neither Back skeleton has the 替身's death clip, so a 替身 knocked out lies on the Front model (like every knocked-out
  operator facing up, DESIGN §22.1) with its `Die_B_2` / `Die_B`: the view keeps the form it died in for that model and
  for one rebuilt while it lies down, although the sim resets the form right after the knock-out.

Not mapped (clip names ambiguous): “自在”, “巨大的丑东西”, 主角阵营角色 and “余音” (`*_A` / `*_B`: which of its two forms is A
is not known) keep their manifest clips.

Other renderer rules from research 07 §5.4–5.5:
- **Choosing the model:** Front when the unit faces right or down; Front mirrored when facing left; Back when facing up — while it stands: a dead or knocked-out operator falls and lies with the Front model unless its Back skeleton has a Die clip of its own (131 of the 135 have none; DESIGN §22.1, GitHub issue #25). A cast follows the same reasoning when the skill's animation exists only on the Front skeleton (the Back model's role for it is `via: 'attack'`, borrowed from the attack triple): the Front model is shown while the skill runs and until its clip ends (10 of the 209 operators, 德克萨斯 S2 剑雨 among them; DESIGN §35.90; [ASSUMED] the official client's choice).
- **Attack speed:** set the attack `timeScale` to `duration / attackInterval`.
- **Model size:** every skeleton is drawn at one `UNIT.modelScale` (render/style.js, 320 skeleton units per tile), which stands for the official standard. The official client also scales each enemy model in its battle prefab: the Graphic / FaceSwitcher / Spine transforms multiply to 0.27 for most enemies and for the operators' battle skins, but not for all of them. For example, 威龙 is 0.16, 妖怪 0.20 and 青铜镜 0.6. The skeletons themselves carry no such scale, because every enemy SkeletonDataAsset uses 0.01. So an enemy is drawn × data/enemies.json `modelScale` (its prefab's product ÷ 0.27, see docs/DATA.md; user playtest #6: 威龙 used to be drawn 1.35× a 妖怪 instead of 1.08×), and its HP bar sits on that model: at its setup-pose bounds' height × the same factors, or, for a skeleton without bounds, at the chibi headroom × `modelScale` (bosses 2.2 tiles). `tools/local-extract/enemy_scales.py` reads the products from a local client, and `tools/build-data.mjs MODEL_SCALES` keeps them. Two prefab quirks on top (PR #211 by @xcdoge; the owner's decision of 2026-10-06; docs/research/12 §3.1): the two 帝国炮火先兆者 are stretched vertically (`modelScaleY` 1.263: their Graphic scale is (0.19, 0.24, 0.24)) and 木制瑞印 is mirrored (`mirrorX`: a negative Graphic X scale) — `tools/local-extract/enemy_model_offsets.py` reads them, `tools/build-data.mjs MODEL_STRETCH_Y` / `MIRRORED_PREFABS` keep them.
- **Flying units** hover `FLY_HOVER` = 1.3 tiles up (render/units.js; the client's single fly offset 0.35 in its character space, whose unit is the standard prefab scale 0.27 — docs/research/12) — an enemy flyer above the road whatever tile it crosses (a high-ground or forbidden block under it is no step, GitHub #277), an operator or summon above its tile: the body, its HP bar, damage numbers and hits ride the lift, the shadow stays on the ground tile (the block top under an enemy flyer crossing one), on the 2D and the 3D board alike (one camera drives both).
- **Enemy aliases:** `enemies[id].spineAliasOf` means the model belongs to another enemy. Two cases:
  - `_2` variants whose official prefab is the base one (鸭爵, 高普尼克, 流泪小子, 圆仔, 假想敌：胄, 假想敌：铳): the base model, as in the game.
  - an enemy whose own model no dump carries: 灼热源石虫 / 炽焰源石虫 (`enemy_1305_mhslim` / `_2`) use the plain 源石虫 on
    the web (`plan.mjs ENEMY_SPINE_ALIAS`). The reason is upstream: isHarryh/Ark-Models *indexes* `1305_mhslim` /
    `1305_mhslim_2` but with an **empty `assetList`** — registered, never uploaded — so `arkModel()` finds no files for
    them and the alias chain drops to `enemy_1007_slime`, a different enemy rather than a variant of it, which is why
    the renderer tints that alias toward the slug's own colours. Their official skeletons only exist in the client's
    enemy art bundles (`refs/arts/enm_art_*.ab`); the *mobile* build also ships them as
    `enemy_spine/<enemyId>/<enemyId>.{skel,atlas,png}` (straight-alpha pages: no `pma: true` line), but its only public
    mirror is a community wiki rather than a GitHub dump, so it is deliberately **not** an asset source — a third-party
    site is not added to `sources.mjs` for two models, and the tinted alias stays the web model until a GitHub dump
    carries them. The same official model from the local client is the optional **overlay**,
    `enemies[id].spineLocal` = `{ group, skel, atlas, textures, pma, anims, animations, events, hits, bounds }` (file
    names in the `data/local-assets.json` group `spine/enemy/{enemyId}`; the rest as a `spine` entry):
    - `tools/local-extract/extract.py` writes the model to `public/assets/local/spine/enemy/{enemyId}/` (page textures
      with their `[alpha]` texture merged in: straight RGBA, the main texture's RGB untouched; the atlas gets `size:` and
      no `pma` field) and lists its files in `data/local-assets.json`.
    - An extraction from before this change wrote premultiplied pages (`pma: true`, RGB clamped to A); the `min(RGB, A)`
      clamp lost colour and cannot be converted back. Re-extraction is still required for that reason, not because of the
      manifest: the loader reads the atlas's `pma`, not `spineLocal.pma` in `data/assets.json`, and an old page with its
      old atlas stays a matched pair — changing the manifest alone does not premultiply it again. Re-run
      `node tools/setup.mjs --local` once after upgrading (`--local` re-extracts even when the art is already there) and
      update the page and atlas as a set: a straight page with an atlas that carries no `pma`; never mix an old page or
      an old atlas. Refresh the metadata with `fetch-assets --local-spines` (and `data/assets.json`) and repackage the
      affected skin plugins. Legacy `pma: true` assets remain readable; the new extraction writes straight pages.
    - The metadata comes from the committed `tools/assets/local-enemy-spines.json` (`fetch-assets --local-spines`
      parses the extracted models into it), never from the disk: `data/assets.json` is byte-identical with or without
      the extraction, it has no `/assets/local/` URL, and setup / doctor / the manifest tests never miss these files.
    - The client (`assets.js spineEntry`, with `assets.local()`, which `createFieldView` awaits with the manifest) draws
      the official model when the local manifest lists every file of it; otherwise, or when it fails to load
      (`UnitView`: the entry's `fallback`), the web alias, tinted toward the slug's own lava colours
      (`render/units.js ALIAS_TINT`: 灼热 orange, 炽焰 red-orange; research 07 §5.6 "a hue shift", [ASSUMED] look) so a
      source install without the extraction still tells them from the plain 源石虫. A release bundle carries the
      models only when it is zipped from a checkout where the extraction ran with the `spine/enemy` job (an extraction
      made with 0.1.0 lacks it: `node tools/setup.mjs --local` again, then check that `data/local-assets.json` lists
      `spine/enemy/enemy_1305_mhslim` and `spine/enemy/enemy_1305_mhslim_2`).
    User feedback after 0.1.0 (D3: "所有特殊源石虫的模型全表现为普通源石虫"): the ELEMENT faction spawns up to ten of them a
    round. A 2026-10-03 audit of every enemy of `data/enemies.json` (249) against the client's battle prefabs (the
    skeleton each prefab's Spine renderer draws) found no other enemy drawn with another enemy's model; 伊利昂的木驮兽
    (`enemy_10159_mntrjn`) starts on its `Full` skin (five passengers) in the game and is drawn with the `default` one.
- **Token models from the local client** (0.2.0): no dump carries the battle Spine of most 自选 summons (fetch-assets:
  "missing skel"), nor of 凯瑟琳's 爬行号·防护单元 and 凛御银灰's 风雪之眼, so they were drawn as the avatar diamond. The
  local client has them in its battle token packs (`pkgrps/btl_pfb_tokens_*.ab`, the Windows build carries all of them;
  the iOS build lacks `btl_pfb_tokens_0` and has ASTC pages), the same overlay as the enemies above:
  - `tools/local-extract/extract.py TOKEN_SPINES` (40 ids; `--only spine/token`) reads each token's battle prefab
    (`dyn/battle/prefabs/[uc]tokens/<id>.prefab`), takes the skeleton of its Front renderer — a directional token has
    Front / Back (/ Down) renderers, each with its own skeleton of the same name; the web tokens use Front too — and
    writes it to `public/assets/local/spine/token/{tokenId}/` like an enemy model (skeleton, straight pages with the
    older tokens' `[alpha]` texture merged in, the newer RGBA pages kept with their own alpha, and an atlas with `size:`
    and no `pma` field).
  - `tokens[id].spineLocal` = `{ group: 'spine/token/{tokenId}', skel, atlas, textures, pma, anims, … }` from the
    committed `tools/assets/local-token-spines.json` (`fetch-assets --local-spines`), never from the disk;
    `assets.js spineEntry` draws the model when `data/local-assets.json` lists every file of it, else (or when it fails
    to load) the avatar diamond as before. The models are drawn like the web tokens: one `UNIT.modelScale`, no
    per-prefab factor (the official prefabs scale most tokens by the standard 0.27; W's 此面向敌 0.4, 令's “清平” 0.25 and
    “弦惊” 0.3, 傀影's 镜中虚影 0.26, 风雪之眼 and 淬羽赫默's 夜灯 0.25 — like the web tokens' 医疗探机 / 诅咒娃娃 0.4 and
    香槟炸弹 0.25).
  - Clip names the resolver cannot read are mapped in `tools/assets/spine.mjs LOCAL_SPINE_ROLES`: 电弧's 戴乌
    (`C_Skill1_*`, beside a 0 s `C_Default` pose), 酒神's 本能的召唤 (`Loop` / `End`) and 白铁's 多功能平台 (`End` as it
    goes) [ASSUMED: by the clip names], and 凯尔希·思衡托's 战术锚点, whose Start / Idle / Die clips hide its only
    attachment: it stays on its `Default` pose (a white anchor mark) [ASSUMED].
  - Not extracted: the tokens whose prefab draws nothing (an `EmptyAnimator` instead of a Spine renderer; no avatar in
    either install's asset index either): 乌尔比安's 从不混淆的方向, 圣聆初雪's 保护目标（冻结状态）, 酒神's 迷狂牢笼, 贝洛内's
    牵绊 and 予愿安洁莉娜's “一会儿见！” — the last three keep the token fallback picture (`tokenAvatarUrl`: no avatar, no
    owner in the manifest → the 召唤物 battle-card icon).

### Other fallbacks

- **Emotes and 玩法说明 pages** (`public/js/data.js artUrls / nextArtUrl`, `ui/guide.js guideStage`): the local-client picture (`data/local-assets.json`) first, then the mirror copy (`ui['emoticon/…']`, `ui['guide/…']`), each tried in turn when one fails to load; when none is left — none listed, or every copy failed (for example data/assets.json lists the downloaded pages but the files are not on disk yet: a `git pull` and restart without setup) — the neutral emote glyph, and for a page the official tips text (`config.tips`). The rest of the local-client art (the 3D board, the official HUD sprites, module type icons, the two enemy models and the 40 token models above) is not downloaded: the client looks it up in `data/local-assets.json` only (most of the HUD sprites are on the mirror too, DESIGN §22.5); docs/DEPLOY.md §6 lists what falls back without it.
- **Tokens:**
  - Without an avatar, use `chars[owner].avatar` with a 召唤物 badge, or `prof.battlecard.token` — except 圣聆初雪's 保护目标（冻结状态） (PRTS 无头像; the frozen gate), drawn as a procedural ice diamond (`render/units.js ICE_TOKENS`).
  - Without a Spine (and without its local-client model, "Token models from the local client"), draw the avatar sprite with a bob tween.
  - `spineVariant` names the skin-variant model that stands in for the missing default model.
- **Enemies without a spine** (for example `enemy_9016_acstmr`): draw `icon` in a diamond. Enemies with no manifest entry at all (`enemy_5601_entlec` 心烛): draw a procedural glyph.
- **Battle effects** (projectiles per kind, hit sparks and slashes, skill bursts and auras, 蕾缪安's lock reticles and shells, 回环射手 boomerangs — DESIGN §17.3) are procedural by default: the FX atlas is drawn at run time (`public/js/render/textures.js`), so they need no downloaded or local art. Since 0.3.0 the official battle effects can be extracted from the local client (`tools/local-extract/extract.py --only fx --fx-set used`, opt-in; the files under `public/assets/local/fx/` with their own file list `data/local-fx.json`, DESIGN §33). When the served list names effects, 设置「官方特效」 appears and the 3D board draws them in WebGL2 (`public/js/render/vfx/`, DESIGN §9 "Official battle effects"): normal attacks' casts, projectiles and hits (a multi-hit attack's hit groups, an enemy's blow on a blocker), heals, status loops, deaths and deploys, the operators' and summons' skills, passive ones included (their start, loop, end, ready and range effects, the skill attacks' casts, hit groups and projectiles, the buffs on their targets), the enemies' skills (the sim names each use), the units' talents and abilities (deploy, passive, toggled and 重生 effects) and 深靛's stored energies. They come from the server's files, so every player of that server sees them, whatever client they have. Effects the battle gives no moment for (a buff template's cast at an event the client never sees), a unit the effects' index does not list, the 2D and simplified boards, a browser without WebGL2 and an install without the files keep the procedural effects; a missing texture or mesh leaves that part of an effect undrawn. The older sprites of `battle/[pack]common.ab` (`projectile_arrow(_new)`, `projectile_crossbow(_new)`, `projectile_yuki`, `img_fx_light_01/02`, `trail_11`) are still not extracted: the sim's `arrow` also covers gun snipers.
- **Spine memory** (`public/js/assets.js`): skeletons are refcounted in an LRU with an idle budget (`SPINE_IDLE_BYTES`, 28 MB desktop / 14 MB low-memory) and a 15 s grace; eviction runs `SPINE_EVICT_DELAY_MS` (1 s) after a release, the "no scene on screen" budget (0 bytes) applies after `SPINE_QUIET_DELAY_MS` (1.5 s) with nothing referenced, and a skeleton whose unload is still in flight is never handed out again — a new load waits for the unload (DESIGN §17.1; it used to leave operators invisible after a battle → prep switch).

### Looking up `data/chess.json` asset ids

`data/chess.json` stores asset **ids** in `chess[*].assets` (docs/DATA.md). They map onto this manifest as follows (checked for all 258 chess):

| `assets` field | Example id | Manifest URL |
|---|---|---|
| `avatar` | `char_498_inside` / `char_498_inside_2` | `chars[id].avatar` / `chars[id minus "_2"].avatarE2` |
| `portrait` | `char_498_inside_1` / `char_498_inside_2` | `chars[id minus "_1"].portrait` / `chars[id minus "_2"].portraitE2` |
| `spine` | `char_498_inside` | `chars[id].spine.front` (and `.back`) |
| `skillIcon` | `skchr_inside_2` | `skills[id]` (the id is the skill's `iconId`) |
| `subProfIcon` | `sub_fastshot_icon` | `prof.sub[id minus "sub_" and "_icon"]` |
- **Missing unit SFX:** use `audio.sfx.battle.enemyHit` or a WebAudio blip (research 07 §6.4).
- **Bond icons:** if the real glyph ever fails, the stored file is the nation camp logo.

### A version-only operator needs its art planned, not just its chess record

**A roster is not a manifest, and a manifest is not a roster.** The manifest is built from the operator roster the
*plan* knows about, and that roster never comes from a single file:

| Source | Fills | Read by |
|---|---|---|
| `docs/research/07-assets.json` | the official pool (138 operators) | `plan.mjs` `known` |
| the content packs (莱茵 / 卡兹戴尔 / 雷姆必拓) | their own six-to-seven operators | `assets/{rhine,kazdel,rem}-plan.mjs` |
| `backups.units` + `FORK_EXTRA6_CHARS` | fork-only operators | `fetch-assets.mjs` `dataExtras()` |
| **every `data/versions/*/backups.json`** | operators a version introduces | `versions.mjs` `presentationUnion()` |
| **every `data/versions/*/chess.json`** | version-only fieldable operators | same |

So a new official version grows the roster without anyone touching `data/assets.json`. The union is then reduced by
`data/backups.json`'s `diy.excluded` (the collab picks 焰狐龙梓兰 / 丰川祥子 / 麒麟R夜刀 …) at the one point the plan
receives the operator list, so an excluded operator keeps a stand-in unit but ships **no art** — that is deliberate,
not a gap (`tools/package.mjs` would otherwise pack its Spine back into the release zip).

**`data/versions/*/` has no `assets.json`.** `server/data.js` `VERSION_DATA_FILES` drops it — the art manifest
"stays top-level only", one file for every version. Combined with the union above, the consequence is:
**registering the chess record is necessary but not sufficient — the art has to be planned, fetched and on disk, or
the client draws the operator's name glyph.**

2026-12-11 (规程·序列Ⅱ): 镜匠 `char_4169_caledo` and 截云 `char_4078_bdhkgt` fielded correctly and their chess records
were valid, but `data/assets.json` had no `chars` entry for either — the manifest predated the v3_1_1 data. Both cards
rendered as the single glyph 镜 / 截 (`public/js/assets.js` `avatarUrl` returns `null` for an unrecorded id, and the
caller then falls back to the name glyph), while every automated check was green: `setup --check`, CI and the
"0 missing" audit all compare the manifest **against the disk**, and neither side ever named those ids.

Check the roster side, not only the file side:

```bash
node -e "const m=require('./data/assets.json'),fs=require('fs');
for(const d of ['','versions/act2autochess-v2_1/','versions/act3autochess-v3_1/','versions/act3autochess-v3_1_1/']) {
  const p='./data/'+d+'chess.json'; if(!fs.existsSync(p)) continue;
  for(const r of Object.values(require(p))) if(r&&r.charId&&!m.chars[r.charId]) console.log(d||'default',r.charId);
}"
```

Adding the missing art is then two steps, in this order:

1. **Extract the pictures and the Spine from the local client** (`public/assets/` is git-ignored and the manifest has
   no entry to download either) — screen pictures from `spritepack/{ui_char_avatar,char_portrait,skill_icons}_*.ab`,
   the battle models from `chararts/<charId>.ab` → `defaultskin.prefab` → `Front` / `Back`:
   `tools/local-extract/extract.py` has `prefab_spine_nodes` + `write_spine` for exactly this (`operators.py` uses them).
2. **Merge into the manifest with `--add-only`**, never a plain rebuild:
   `node tools/fetch-assets.mjs --offline --add-only`. `--add-only` runs `addManifestEntries()`, so entries the rebuild
   cannot resolve on this machine stay put; a plain rebuild drops thousands of them and the shrink guard then refuses
   to write the manifest at all.

`fetch-assets.mjs` ends with `ERROR: N required assets missing: <id>.avatar, …` when a planned operator has no file
(`requiredMisses()`: avatar, portrait and spine.front are mandatory for every id in the plan). That line is the
authoritative "this operator will render as a glyph" signal — a green "0 missing on disk" audit is not.

**The coverage audit behind that incident, re-run 2026-12-11.** `assetCoverage({ files: true })` over all four official
versions reports 27 records with a gap, and **every one of them is already accounted for** — do not "helpfully" fill them:

| Group | Ids | Why it stays empty |
|---|---|---|
| `diy.excluded` collab | `char_1029_yato2`, `char_4182_oblvns`, `chess_char_6_97_[ab]`, `chess_char_6_oblvns_[ab]` | deliberately art-less (see above): `tools/package.mjs` would ship their Spine |
| upstream-procedural | `act3autochess_m01…m12`, `char_618_acrbot`, `chess_char_5_22_[ab]`, `enemy_9036_acweb`, `enemy_1111_ucommd_2`, `token_10073_morphs_ghost` | the official client ships no art for them (procedural 3D scenes / art-less ids). Confirmed against `H:\Arknights`: none of these ids exists there |
| content-pack only | `token_rhine_*`, `chess_item_9_0*_e_[ab]` | `PACK_ONLY` ids, outside the manifest's scope |

`test/version-assets.test.js` filters those three groups and then asserts that **nothing outside them is missing**
(`only the known content-pack / V3_1 procedural gaps may be missing`). That assertion is the guard — if a future version
adds an id that is a real gap, it fails there rather than shipping a glyph. When it does fail, add art or a deliberate
exemption; never widen the regex to make it green.


## The committed manifest and the served manifests

`data/assets.json` in git (and as `tools/fetch-assets.mjs` writes it), `data/local-assets.json` (as
`tools/local-extract` writes it) and `data/local-fx.json` (0.3.0: the official battle effects' files, written by
`extract.py --only fx` next to `data/local-assets.json` — about 8,800 entries for the full set, kept in a file of their
own so that the local-art manifest every page loads stays small; DESIGN §33.1) hold plain URLs. Since 0.2.6 (host
bandwidth, layer 1) the server hands out a view of each (`server/http/assetIndex.js`, `server/http/assetViews.js`):

- Shortly after the start (1 s) the server hashes every file under `public/assets/` and `public/fonts/` in the
  background: SHA-256, the first 16 hex digits. The hashes are kept in `.cache/asset-hashes.json` by path + size +
  mtime, so a restart only stats the files and reads none of the unchanged ones (12,691 files / 724 MB on the
  maintainer's machine: 1.3 s for the first build, 0.25 s after that). A file whose size or mtime changed is hashed
  again; a re-extraction, `setup --force` or a Docker rebuild then costs the players only the files whose bytes changed.
- `GET /data/assets.json`, `GET /data/local-assets.json` and `GET /data/local-fx.json` answer with every art URL carrying
  its file's hash as the first segment: `/assets/char/avatar/char_003_kalts.png` → `/assets/~398f32e2ff78d9e6/char/avatar/char_003_kalts.png`,
  `/fonts/~<hash>/…`. Audio keeps its `/assets/~<hash>/audio/….mp3` form; `public/js/media.js` asks for it as
  `/media/~<hash>/…` (the download-manager route, `shared/media.js`).
- A Spine model's skeleton, atlas and pages carry one hash, the model's (SHA-256 of the files' hashes): pixi-spine finds
  the atlas by the skeleton's name and the pages next to the atlas, so the URLs share a folder. In `data/assets.json`
  every `{ skel, atlas, textures }` object is a model; in `data/local-assets.json` every `spine/…` group (the files a
  `spineLocal` record names).
- The server strips the segment and serves the file at the plain path. When the segment names the file's current bytes
  (its own hash, or its model's) the answer is `Cache-Control: public, max-age=31536000, immutable`; any other segment —
  a page loaded before an update, a URL derived from another file's — gets the current file with `no-cache`, so an old
  page keeps working. The ETag of every indexed file is its content hash (`"398f32e2ff78d9e6"`, plus `-br` / `-gz` when
  compressed), on the plain URL too.
- A path segment, never `?v=`: `assets.js validSpine` matches `/\.skel$/`, `audio.js SKILL_MODE_FILE` the `.mp3` ending,
  pixi-spine takes the atlas name from the skeleton's basename and resolves the pages against the atlas's folder — a
  query string survives none of that.
- A URL the index has no hash for (the file is missing, or not hashed yet) stays plain; plain URLs work as before
  (`public, max-age=86400`, revalidated after a day).
- An install without `data/local-assets.json` or `data/local-fx.json` gets an empty manifest (`groups: {}`) for it, not a
  404. The server itself never loads `data/local-fx.json` (`server/data.js UNLOADED_DATA`) and no presentation file
  enters the content hash (`server/plugins/identity.js PRESENTATION_DATA`).
- Until the index is ready or with `SP_ASSET_INDEX=0`, URLs remain plain; the optional operator records above still
  merge into the served asset manifest. Without those records, or on a static host, manifests go out as committed.
  The views are rebuilt in memory when either manifest or the hashes change; neither file is ever written by the
  server, and the `hash` field is the committed one. The index lives in `.cache/` only and is never packaged.
- **Cosmetic plugins** (0.3.0, docs/PLUGINS.md §9, DESIGN §32): a room whose host switched cosmetic plugins on draws with
  the served `data/assets.json` above and the room's visual set over it, composed by the page itself
  (`public/js/assets.js` cosmetic layers, `public/js/content.js`): `GET /vs/<vs16>/overlay.json`
  (`server/plugins/visualSet.js`) carries only the set's composition — each plugin's id, version and file table, what
  `vs` hashes — and each plugin's writes (paths of its folder and references, no URL, no copy of this manifest). Every
  entry no plugin changes keeps its `/assets/~<hash>/…` URL; a whole-record or field reference (`{ "ref": "<key>" }`)
  copies the page's own entry; a plugin's own files are `/p/<id>/<hash8>/<path>`, built by the page from the file table:
  the first 8 hex digits of the file's SHA-256 — for a Spine model's skeleton, atlas and pages one hash, of the model's
  files' SHA-256s, for the same reason as above —, `immutable` at that hash, the current file with `no-cache` at another;
  nothing of a plugin folder but the files its overlay names is served. A player's personal plugins come the same way
  and are laid over whatever the page draws. Neither committed manifest, nor the views above, ever change with a plugin:
  without one a page loads exactly what it loaded before.

## Player-initiated predownload

The title screen's **下载完整素材** button (`public/js/ui/assetDownload.js`, queue in
`public/js/assetDownload.js`) downloads every unique art/font URL in the server's current `assets.json` and optional
`local-assets.json`, including Spine skeletons, atlases, pages, scene files, and audio. Audio uses the same `/media/`
URLs as playback. Four concurrent requests consume complete response bodies without decoding them or retaining
all files in memory. This warms the existing browser HTTP cache and works over HTTP as well as HTTPS; it does not
require a service worker. Freshness and eviction remain under the browser's control, so completion is not persisted
as a permanent/offline guarantee. A later check reads current manifests and uses ordinary HTTP cache validation.

The dialog shows successful file count, progress, and bytes read (including cache hits). Closing it or leaving the
title screen pauses and aborts pending requests. Resume keeps completed files for this page; retry requests only
unfinished files. Network errors/timeouts/5xx/408/429 receive at most two retries; a 404, HTML fallback, empty body,
or partial response is never counted as successful. A missing optional local manifest is disclosed, while a failed
base manifest or any listed missing file prevents successful completion. Server owners still install missing art
with setup; this button only transfers files already supplied by the server.

## Importing a local asset pack

The title screen's **导入素材包** button (`public/js/ui/assetImport.js`), beside 下载完整素材, opens its own dialog. Opening it requests nothing from the server and never starts the download queue; the manifests are read once an import starts. It imports art the player already has: the example asset pack `node tools/package.mjs --assets` writes (one folder holding `public/assets/…`, `public/fonts/…` and a `README.txt`; the maintainer offers it for download outside the GitHub release), a setup `public/assets` folder, or a published full zip whose paths contain `public/assets/`. The page reads a zip's central directory in the browser, and a picked or dropped zip File slice by slice, so a whole pack (some 700 MB) is never held in memory at once. Method 0 (stored) is copied. Method 8 is inflated with `DecompressionStream('deflate-raw')`. Any other method, and an encrypted entry, is counted and skipped. Nothing is uploaded.

Verification uses the served manifests (`GET /data/assets.json`, and `GET /data/local-assets.json` and `GET /data/local-fx.json` when the server has them). A hashed URL maps back to a plain `assets/…` or `fonts/…` path. A file is stored only when the first 16 hex digits of its SHA-256 equal the hash in that URL. A Spine model is accepted only as a whole group, with the same model hash the server uses: SHA-256 of the members' file hashes joined by newlines (skeleton, atlas, then pages — the default `<skel>.png` when the manifest lists no textures). A mismatch, or a file the manifest does not list, is not stored. A path with no hash segment cannot be checked, so it is not imported; the download queue can still fetch it.

Accepted bytes go into Cache Storage under the name `sp-imported-assets-v1`, at the hashed `/assets/` or `/fonts/` URL and, for audio, also at the `/media/~<hash>/…` URL playback requests. As an import ends, the pathnames it stored are added to one JSON entry of that cache, `/sp-imported-index.json`, which the dialog's count and the download queue read: Chrome refuses `Cache.keys()` for a cache of more than about 15,000 entries ("Operation too large"), and a whole pack stores some 43,000. Import completion and old-version pruning hold the same exclusive Web Lock (`sp-imported-assets-v1:index`) from reading the index through writing its replacement, so cooperating same-origin tabs cannot overwrite each other's index updates. The cache name and JSON format are unchanged. `public/sw.js` is a classic service worker (not a module, so the browsers this project already supports can register it). `public/js/main.js` registers it on a secure context only (`updateViaCache: 'none'`, scope `/`). It intercepts same-origin GET whose path matches `/assets/~<16 hex>/`, `/fonts/~<16 hex>/` or `/media/~<16 hex>/`. A cache hit is returned. A miss is fetched from the network and is not written into this cache. A request with a `Range` header is not intercepted. HTML, scripts, `/data/`, `/sim/` and `/ws` are never handled.

A browser without Web Locks (`navigator.locks`) keeps the previous sequential behaviour: the same updates, without cross-tab serialization. The project lists no browser minimums (DEPLOY.md: Firefox and Safari have not been specifically tested). Already-open pages running older code do not participate in the lock; refresh those pages. This lock covers index mutations only: it does not coordinate clearing the entire cache, recover earlier orphan entries, or make an in-progress import's asset writes atomic with pruning.

`worker-src 'self' blob:` was already the site policy (`server/http/csp.js`). `'self'` is what `/sw.js` needs. `blob:` stays for the simulation worker the page already starts. No remote worker origin is added, and `SIM_WORKER_CSP` does not gain this worker.

On `http://` to a LAN IP, `isSecureContext` is false. The import controls explain why and do not throw. Download still works over plain HTTP. The download queue does not request a URL already present in the import cache. Closing the import dialog cancels an in-progress import; closing the download dialog pauses the download. Clear deletes only this cache. `navigator.storage.estimate()` is the whole origin, and `navigator.storage.persist()` is a request the browser may refuse. The dialog asks once, as an import ends; 设置 → 素材存储 (`public/js/ui/settings.js` StorageSection, 0.3.1) shows the current answer (`navigator.storage.persisted()`) and asks again on demand. A changed file gets a new hash, so its imported copy is never served again, but it stays in the cache until 设置 → 素材存储 → 清理旧版本素材 (0.3.1; `public/js/assetPack.js` pruneImportedAssets) deletes every entry a fresh import from the current manifests would not store — the same three manifests an import reads, a plan file's alternative hashes and the /media alias included; a manifest it cannot read deletes nothing — or 清除已导入的素材 deletes them all. The index is rewritten to what remains.

## Verification

`node --test test/assets.test.js` covers the pure helpers: the resolver, the atlas normalizer, the format sniffers, WOFF2, audio banks, the plan id sets, the downloader against a fake network, and the self-heal of corrupt skeletons.
When `public/assets` exists, the same file also checks the generated output:
- Every manifest path exists on disk.
- Every pool operator has an avatar, a portrait and a Front model.
- Every atlas has `size:` lines, plus `pma: true` for the fetched Ark-Models enemies (their pages are premultiplied). An
  extracted page is straight and carries no `pma` field.
- Every Spine model loads the way the client loads it — the local-client enemy and token models too, when `data/local-assets.json` lists them. That means pixi-spine's atlas reader with real page sizes, where a region outside its page throws, then `SkeletonBinary` with `AtlasAttachmentLoader`, where a missing region throws. Every resolved role is then posed.

`test/feedback1d-models.test.js` (enemies) and `test/local-token-models.test.js` (tokens) check the local-client overlays: the plan, the committed metadata, the manifest without `/assets/local/` URLs, the client's choice of model; `test/local-extract.test.js` the extractor's job table and helpers.

The 2026-09-27 verification pass also checked:
- **PNG:** all 2,211 PNGs pass a full CRC and inflate check.
- **Audio:** all 467 MP3s decode with ffmpeg without errors.
- **Browser:** headless Chrome loads and animates all 529 Spine models with the vendored PixiJS 7.4.2 and pixi-spine 4.0.6, with no console errors. Chrome's font sanitizer also accepts the three WOFF2 files.
- **Official data:** 771 provenance checks against the official data (`activity_table`, `skill_table`, `models_data.json`) all match: avatars, portraits, E2 art, bond, band and item icons, and enemy skeleton files.

## Licensing and credits

The project's code is GPL-3.0-or-later (`LICENSE`); none of the items below is covered by it. Details: `NOTICE.md` (scope, non-commercial terms) and `THIRD-PARTY-NOTICES.md` (libraries, fonts, licence texts).

- **Game assets.** All images, Spine models, audio and game data are © **Hypergryph (上海鹰角网络)**. The overseas publisher is **Yostar**.
  - This is an **unofficial, non-commercial fan project**: no ads, donations or paywall.
  - Assets are fetched from public community dumps at install time and are not redistributed in this repository. The plug-and-play bundle attached to a GitHub release does carry them (with the local-client art) under the same non-commercial terms, with `NOTICE.md` inside.
  - Assets will be removed on request from the rights holders.
  - The client must show a credits screen: "Arknights © Hypergryph / Yostar. This is an unofficial fan project; all game assets belong to their owners."
- **Asset dumps and tools.** Credit to:
  - [yuanyan3060/ArknightsGameResource](https://github.com/yuanyan3060/ArknightsGameResource)
  - [fexli/ArknightsResource](https://github.com/fexli/ArknightsResource) (ArkResourceAutoUpdateBot)
  - [isHarryh/Ark-Models](https://github.com/isHarryh/Ark-Models) (ArkUnpacker). Not for commercial use.
  - [ArknightsAssets/ArknightsAssets2](https://github.com/ArknightsAssets/ArknightsAssets2) (ArknightsStudio)
  - [Kengxxiao/ArknightsGameData](https://github.com/Kengxxiao/ArknightsGameData)
- **Spine runtime.** pixi-spine is MIT-licensed. It embeds Spine Runtime code under the [Spine Runtimes License](http://esotericsoftware.com/spine-runtimes-license), which formally expects a Spine Editor licence. This is commonly tolerated for non-commercial fan tools, and the Spine Runtimes License must be credited (`THIRD-PARTY-NOTICES.md`). The project's GPL carries an additional permission (section 7) to combine it with the Spine Runtimes (`NOTICE.md`).
- **Fonts.**
  - **Bender:** © Jovanny Lemonad (Oleg Zhuravlev, Ivan Gladkikh). Free for personal and commercial use.
  - **Novecento Wide:** © Jan Tonellato / Synthview. Free licence.
  - Both are mirrored from TimWangZi/The-font-of-Arknights.
  - Noto Sans SC and Noto Serif SC (SIL OFL) are loaded from Google Fonts, not self-hosted.

### Rotated atlas regions stretch thin limbs in the lobby assistant

**A legacy Spine atlas can store a region rotated 90° in its page image** (`rotate: true`) and stretch it back at
load time. pixi-spine 4.0.6 mismatches the vertex size and the UV quad for that case: `region.width/height` is the
upright `(w, h)` while `texture.frame` is the rotated `(h, w)`. Nearly-square attachments swap almost invisibly —
**elongated ones do not**, and a limb turns into a pale slanted column. In `char_1041_angel2` the left leg is
`rotate: true` (`Angel_L_Leg` 202×478, `Angel_L_Calf` 125×419) while the right leg is `rotate: false` — which is
why exactly one leg of the lobby assistant looked broken.

`public/vendor/pixi-spine.js` is **a verbatim copy of `node_modules`** (identical sha256, `tools/vendor.mjs` only
copies), so there is no runtime patch to lean on. The fix is data-side, in `tools/local-extract/unrotate_atlas.py`:
it lifts every rotated region out of the page, rotates it back upright, appends it below the existing image and
flips the flag to `false`, so pixi takes the non-rotated branch it always handled correctly.

```bash
python tools/local-extract/unrotate_atlas.py public/assets/local/assistant/char_1041_angel2
python tools/local-extract/unrotate_atlas.py --all --dry-run   # summary only, writes nothing
python tools/local-extract/unrotate_atlas.py --all             # every bundle
python tools/local-extract/unrotate_atlas.py --all --restore    # from _backup_unrotate/
```

Things worth knowing before running it:

- **The page only grows downward.** The original pixels stay in place and upright regions are appended below
  (re-packing in place would drop the pixels of regions nobody asked about). So the page height grows —
  measure it first: `char_249_mlyss` projects to 4447 px and `char_1045_svash2` to 4127 px, above the 4096 WebGL
  ceiling many drivers enforce. `char_1041_angel2` lands on 1964×4076.
- **`pixels_intact` is the guard that matters.** Before writing, the script compares the untouched top half
  against the original byte for byte and refuses to write on a mismatch (`FATAL 原图上半部分不一致，未写盘`).
  After a run, the page's `size:` line must equal the real image dimensions or pixi rejects the atlas with
  `Something went terribly wrong loading a spine .atlas file`.
- **11 of the 30 assistant pages are `.webp`.** The script now saves those with `lossless=True`; a default save
  would re-compress the artwork on every pass.
- **`_backup_unrotate/` is what `--restore` reads** — and `tools/prune-assets.mjs --backups` deletes it. Do not
  combine the two in one go if you might need to roll back.
- **Two of the 30 atlases have two pages** (`char_2014_nian`, `char_2023_ling`). Only the page that
  actually holds rotated regions is rewritten and only that page's `size:` line is updated. An earlier
  revision got this wrong twice: it saved the same canvas into *every* page (both images ended up
  byte-identical, 2990325 B, so page 2's artwork was lost) and it stopped at the *first* `size:` line
  (which belongs to the other page), leaving page 2 upscaled but still declaring its old height. Both
  break the load with `frame does not fit inside the base Texture dimensions`. After any run, compare
  every page's declared `size:` against the real file — `rotate: true` reaching zero is *not* enough.
- **Never rotate a region in place, even at 180° where the box keeps its size.** A Spine atlas packs
  regions so that **the same pixels belong to several regions at once**; in
  `char_1046_sbell2@ambienceSynesthesia#8` the page holds 340 regions with **1024 intersecting pairs**
  (summed region area = 2.07× the page area). Rotating one region inside the page therefore overwrites
  whatever else lives under that box. Measured case: `A_R_hand_pp_R4` (box 1556,1123–2230,1710) fully
  covers `A_O_Hair_F5`, so an in-place 180° pass left `A_O_Hair_F5` **byte-identical in every atlas field**
  while its pixels were alpha 255 / rgb 255 — the forehead hair rendered as a solid block. An audit of the
  262 position-unchanged regions found **144 damaged, 118 clean**. The fix is that *every* rotation angle
  (90, 180, 270, `true`) leaves the original page untouched and moves the region to a freshly grown page,
  which bounds the extra area at the rotated total only (here 78 regions / 5.4 Mpx, under a 2019×4096 page).
- **A pixel guard that is a constant is worse than none.** The script used to set `pixels_intact = True`
  unconditionally, so every run reported success over damaged art. It now keeps a pristine copy of each page
  at load and, before writing, compares **every non-moved region** against it, refusing the write on any byte
  difference. Verify independently too, and distrust a quick checker: one version forgot to reset the current
  region when it crossed a page header, so the next page's `size:` line was absorbed into the previous region
  and a region looked corrupt for no reason.

  ```bash
  python tools/local-extract/unrotate_atlas.py --all --restore   # back to the client original
  python tools/local-extract/unrotate_atlas.py --all             # move every rotated region out
  ```

  The `--all` run must end with `失败 0`, and afterwards every directory must satisfy all four checks:
  region-name parity with the client atlas, `rotate` at zero, each page's `size:` equal to the real image,
  and every unmoved region byte-identical to the client texture. Current state: **35 directories, 73 pages,
  12359 regions, 0 defects**.

- **A backdrop is decided by looking, not by a naming rule.** `backdrop` is an optional catalog field:
  `public/js/ui/assistant/AssistantStage.js` appends it as a plain `<img>` under the canvas (`object-fit: fill`). Every
  naming rule I tried failed on a real bundle: `nian_nian#4` (乐逍遥) paints its whole scene with a region
  called `A/Background` and needs no backdrop, while `ling_nian#9` (濯缨) has a `BG_BLACK` that is a plain
  black rectangle and very much does. Area ratios mislead too - the same `ling_nian#9` scores 1.00.

  Evidence is an A/B screenshot of the real lobby: render the skin with its backdrop, hide the layer with
  `visibility:hidden`, screenshot again, and measure the pixel delta over the character half of the frame.
  A backdrop that does nothing shows ~0 %, an animated skin alone moves a few %, and a backdrop doing its
  job moves tens of percent. Measured 2026-12-12 at 1918x911, left 52 % of the frame:

  | skin | with / without the backdrop | verdict |
  |---|---|---|
  | 归溟幽灵鲨·生而为一 `ghost2_boc#6` | 55.6 % changed, mean delta 29.8 | backdrop is the scene |
  | 夕·染尘烟 `dusk_nian#7` | 51.3 % changed, mean delta 36.4 | backdrop is the scene |
  | 黍·春日宴 `shu_nian#11` | 48.7 % changed, mean delta 22.5 | backdrop is the scene |
  | 浊心斯卡蒂·升华 `skadi2_boc#4` | 41.6 % changed, mean delta 16.2 | backdrop is the scene |
  | 令·濯缨 `ling_nian#9` | 38.2 % changed, mean delta 17.4 | backdrop is the scene |
  Skins that legitimately get **no** plate fall in two groups. One draws its own scene in the Spine layer
  and a plate would double-paint it (乐逍遥 `nian_nian#4`, whose largest region is `A/Background`, plus
  霹雳导演 `nian_cfa#1`, 愿清晓 `yu_nian#12`, 何处栖 `chyue_nian#10`, 青玉砚
  `dusk_nian#12`). The other already had a plate before this pass (纯烬艾雅法拉·后来的故事
  `agoat2_epoque#57`).

  > **★ Corrected 2026-12-12 (second pass): the first pass listed 超新星 `wisdel_sale#14` and 令·崖高梦远**
  > **`ling_ncg#1` as "no scene texture" - both were wrong.** They are the same bundle's textures that the
  > atlas does not name, and one of them is the scene. Turning "no atlas region draws a scene" into "the
  > bundle has no scene" is the mistake; **enumerate every Texture2D, look at each one, then measure.**

  | skin | plate (Texture2D) | size | lum / white / coverage | result |
  |---|---|---|---|---|
  | 维什戴尔·超新星 `wisdel_sale#14` | `l2d_wisdel_01` | 1024² | 170.8 / 2.7 / 54.0 | + the white-and-red blast of the preview |
  | 圣聆初雪·曙光祝颂 `sbell2@ambienceSynesthesia#8` | illustration cloud band (see below) | 1024x488 | 62.5 / 0.0 / 100.0 | + the purple cloud ring; needed four attempts |
  | 令·崖高梦远 `ling_ncg#1` | `bg_01` | 1024² | 170.0 / 0.6 / 59.9 | + the snow mountain and cloud bank |


  > **Corrected 2026-12-12 (third pass): `l2d_sbell2__009` was the wrong plate for 曙光祝颂.** Its
  > alpha coverage is **29.6 %** - it is the golden starburst alone, so 70 % of the plate is
  > transparent and the Rhodes Island base layer showed straight through the gaps. Attaching a plate
  > is not the same as completing the background: **coverage is the fourth criterion, and it is the
  > one that decides whether the result looks right.**

  The spine skeleton does not paint the cloud ring either. Its `背景` slot has **no `bone` field**
  in the shipped `dyn_illust_*.skel` and no attachment in any skin, and `getBounds()` reports
  `1062x953` while the union of every attachment vertex is `1221x1219` - the ring lives outside the
  bounds the layout fits to. Measured directly: with the skeleton scaled to 0.34 so its whole bounds
  fit on screen, the ring still does not appear. **The official dynamic illustration simply drops
  the ring the static art has.**

  So the plate is composited offline from the bundle's own unused cloud textures -
  `l2d_sbell2__013/035/037/038/039/041`, all `free` (the atlas never paints them), all purple cloud
  bands. They are stacked over a dark purple wash into one opaque 1024x488 webp. **`backdrop` takes
  exactly one URL per actor, so any multi-layer result has to be baked into a single file.**

  Two rendering defects surfaced while wiring it, both in `placeBackdrop()`:

  - **The plate could be sized before its bitmap decoded**, so `naturalWidth/naturalHeight` read a
    stale ratio and the cover box locked to the wrong shape (a 1024x768 plate covered only 1918 of
    2359 px). Fixed by re-placing on `load`, on `error` and after `decode()`.
  - **The plate was centred on the pose anchor (`w*p.x/100`), not the viewport**, so a box wider than
    the host left a bare strip on the far side. Fixed by centring on `w/2` and clamping the box to at
    least the host box.


  **Attempts 2-4 failed, and each failure is a rule worth keeping:**

  - *Compositing the bundle's own `l2d_sbell2__013/035/037/038/039/041` cloud bands* looks like the
    obvious answer and does not work: those textures carry **atlas bleed** (neighbouring regions
    smeared into the margins). Tiled or stretched, the bleed reads as hard vertical streaks.
  - *Tiling the illustration's pure-cloud strips* (left band, mirrored) produces a **kaleidoscope** --
    mirror symmetry is immediately visible at this width.
  - *Horizontal lerp-filling the figure zone* streaks for the same reason: the fill inherits the
    column colours, which vary vertically.
  - *Radial (polar) remapping* of the ring annulus into a rectangle turns the clouds into a
    **starburst of thin spikes** -- it only works when the source band is genuinely rotationally
    uniform, and this one is not.

  What works is the least clever thing: take the illustration band, **blur only the rectangle the
  figure occupies** (x 0.22-0.88), tint it violet so it reads as depth, and add a darker pool under
  where the spine character stands. The outer ring stays pixel-sharp, nothing is duplicated, and no
  texture from the bundle is used at all.

  **A backdrop made from the illustration must not contain the figure.** The spine draws the
  character again on top, so any recognisable body in the plate shows up as a ghost -- a second
  head, a second skirt. Blur or remove the figure's rectangle; never tile or mirror strips across a
  width where the character repeats.

  Verified by pixel delta against the run without the plate: left 0-25 % mean 36.7 (59.8 % of pixels
  changed by >12), left 25-50 % mean 53.8 (74.7 %), right 75-100 % mean 3.4 (UI panels only).

  **`start_` textures are entrance effects, not scenes.** `l2d_wisdel_start_01` sits next to
  `l2d_wisdel_01` in the same bundle and is a white corridor (lum 214.6, 17.5 % pure white by this
  script's measure, 28.7 % by the baseline's): wiring it produced the full-screen white block the user
  reported. `l2d_wisdel_start_02` is a red speed streak with no structure at all. **A name that differs by
  one segment is a different picture - read the file, do not infer it from the name.** Same trap of
  another shape: `l2d_sbell2__008` is a white starburst on black, 100 % opaque by alpha, and `bg_02` in
  the `ling_ncg#1` bundle is near-white (lum 248.3) while `bg_01` is the scene.

  The three-step check, in order - each step catches what the previous one cannot:

```
python tools/local-extract/backdrop-plate.py --list 'char_1035_wisdel_sale#14'   # 1. enumerate + measure
                                                                                #    (DRAWN / free / near-white)
                                                                                # 2. open the plate and look at it
python tools/local-extract/backdrop-plate.py 'char_1035_wisdel_sale#14' \
    l2d_wisdel_01 char_1035_wisdel_sale_14                                      # 3. copy the one you chose
node tools/backdrop-baseline.mjs                                                #    then regenerate the baseline
```

  `--list` marks a texture `DRAWN` when an atlas page is it, because a page name is not the texture
  name - the exporter re-spells `..._sale#14` into the page `..._sale_14-straight-rgba`, so the match is
  a prefix test on the normalised forms. Shipping a `DRAWN` texture as a plate paints the same art twice.
  `test/ui/assistantBackdrop.test.js` guards what a machine can still check: every backdrop a catalog actor
  points at exists on disk, every file on disk is accounted for in the baseline, and no shipped backdrop is
  near-white (limits live in `test/fixtures/backdrop-baseline.json`, regenerated by
  `node tools/backdrop-baseline.mjs`, which decodes in Chrome and prints a `WOULD FAIL` marker). It
  deliberately does **not** assert that "no scene texture means a backdrop must exist" - that rule was
  wrong, and 乐逍遥 is the counterexample that made it wrong. Whether a backdrop belongs there stays a
  judgement call, and the A/B screenshot above is how to make it.

- **A skin entry's preview must be the skin's own illustration.** `image` is drawn in the picker at
  `lobbyScene.js:240` and as the assistant itself at `:125`, so pointing it at the base operator
  (`/assets/lobby/<id>.webp`) shows the wrong character. The skin art lives in `skinpack/char_<id>.ab` as a
  texture named `char_<id>_<skin>#<n>` at full resolution (2448² here) — not in `chararts/`, which only
  carries the default skin. Ship it under `public/assets/char/skin_illust/char_<id>_<skin>_<n>.webp` **in
  lower case**: the existing skin illustrations are all lower case while atlas page names keep the client
  mixed case, so the two namespaces differ on purpose.
- **A manifest audit will never report this.** The lobby assistant models live in `public/assets/local/assistant/`
  and are not listed in `data/assets.json`, so `setup --check` and the 0-missing manifest audits stay green with
  every limb broken. Verify by rendering, not by auditing.
### Lobby assistant dynamic illustrations (2026-12-12)

`public/assets/lobby/catalog.json` drives the main-screen assistant picker, and until this change nothing in the
repository produced it or the models under `public/assets/local/assistant/`: both were written by hand. The missing
half of that pair is now `tools/local-extract/assistants.py`.

The client keeps every dynamic illustration in one directory — `H:/Arknights/Arknights_Data/StreamingAssets/AB/
Windows/arts/dynchars/`, 102 `.ab` bundles (~773 MB) as of this writing, `effect.ab` being a shared shader bundle
rather than an illustration. Each bundle holds **four** skeletons, and taking the alphabetically first is wrong:

| Skeleton | What it is | Use it? |
| --- | --- | --- |
| `dyn_illust_<stem>` | the full illustration | **yes** |
| `dyn_illust_<stem>_Start` | a short entrance variant | no |
| `sp_dyn_illust_<stem>` | the same art split over more pages for a low-memory build | no |
| `dyn_portrait_<stem>` | a half-body portrait | no |

`pick_illustration()` selects the exact `dyn_illust_<stem>_SkeletonData`, so `char_1045_svash2_sale#20` gets its
929 KB illustration instead of the 465 KB `_Start` one.

```
python tools/local-extract/assistants.py --list
python tools/local-extract/assistants.py 'char_1046_sbell2_ambiencesynesthesia#8'
python tools/local-extract/assistants.py --all --dry-run
```

Three naming rules matter, and the script enforces all of them:

- The directory is the stem with `#` replaced by `_` (`char_1046_sbell2_ambiencesynesthesia_8`), matching every
  assistant already on disk.
- The **page** name inside the bundle keeps a `#` (`..._ambienceSynesthesia#8.png`). A `#` in a URL starts a
  fragment, so the lobby could never fetch that page; the script renames the file to `_` and rewrites the atlas
  page line to agree with it. A page line that disagrees with the file name leaves pixi-spine with no texture.
- Page pixels are **straight** (not premultiplied), same as the pages already installed. Measured on this bundle:
  27 % of the semi-transparent pixels have `max(RGB) > A`, which premultiplied data cannot. Do not unpremultiply,
  and do not add `pma: true` — `write_spine()` writes no `pma` line, which is correct.

**Always follow it with the rotation pass.** `assistants.py` does not flatten rotated regions:

```
python tools/local-extract/unrotate_atlas.py public/assets/local/assistant/<dir>
```

`--all` runs that pass itself; a single-stem run prints the command to copy. Skipping it ships the sliver-limb
defect described in the section above. Then compare every page's declared `size:` against the real image and check
the page stays under 4096 (the WebGL texture ceiling) — the five bundles added on 2026-12-12 came out at
2019×2317, 2013×1443, 1962×1343, 2035×2375 and 2043×1877 with `rotate` at zero and no size mismatch.

Two things the client does **not** have, so do not go looking for them:

- **「绝对主角」 (`char_1035_wisdel@game#9`, 成就之星/IX) has no dynamic illustration.** 维什戴尔 has exactly two
  dynamic bundles (`char_1035_wisdel_2` default and `char_1035_wisdel_sale#14` 忒斯特收藏/XV), and the remote
  `models_illust` index agrees. A skin existing in `data/assets.json` says nothing about a dynamic version.
- **圣聆初雪 has no *default* dynamic illustration.** The client ships exactly one dynchars bundle for her,
  `char_1046_sbell2_ambiencesynesthesia#8.ab`, which is the *skin*. The default naming is `char_<id>_2.ab`
  (`char_1012_skadi2_2.ab`, `char_1023_ghost2_2.ab`); `char_1046_sbell2_2.ab` does not exist. So she enters the
  lobby as **one** assistant whose tile comes from the skin, not as a base assistant plus a skin entry.
- **圣聆初雪 has no native portrait effect.** `nativeFx` resolves through `public/assets/lobby/native/files.json`,
  which contains no `sbell2` entry, so her catalog entry omits `nativeFx`: she renders and animates, just without
  the particle layer. `dynamicBundle` is recorded for provenance but no code reads it.

`catalog.json` is git-ignored and has no generator, so editing it is local-data work: copy it to `.cache/` first,
keep the file's `indent=1` **and its CRLF line endings** (`json.dumps` writes LF and will otherwise rewrite all
25 000 lines), and re-read the diff — the only change should be the entry you added.


### A catalog skin id must match `data/assets.json` byte for byte (2026-12-12)

The lobby reproduces a skin through two ids that have to agree exactly:

- `lobbyScene.js` keeps `actorId` = the **base operator** and `chosenSkinId` = the skin, and renders
  `assistantActorFor(catalog.actors, actorId, chosenSkinId)`.
- The skin sub-tab is fed by `availableSkins(actorId)`, which reads `data/assets.json` →
  `chars[<id>].skins`. Clicking a row calls `setSkin(actorId, skinId)` with **that** id.
- `assistantActorFor` resolves the skin with `actors.find(a => a.id === skinId)` — an **exact**
  string compare against the catalog.

So a catalog entry that differs from the manifest by even one character never matches. There is no
error: the base operator's own art is returned instead, the sub-tab keeps highlighting nothing, and
the report sounds like "the skin does nothing". This shipped once — 圣聆初雪's skin was written as
`@ambiencesynesthesia#8` (all lower-case) while the manifest says `@ambienceSynesthesia#8`; the
operator's own name was also taken from the skin **group** (`音律联觉`) rather than the skin
(`曙光祝颂`, group `音律联觉/IX`).

Before adding a skin row, copy the id and the `name` out of the manifest, never retype them:

```
python - <<'PY'
import json; a=json.load(open('data/assets.json',encoding='utf-8'))
for cid,rec in a['chars'].items():
    for sid,s in (rec.get('skins') or {}).items():
        print(sid, '|', s.get('name'), '|', s.get('group'))
PY
```

and then assert that every `char_x@skin#n` in the catalog is an exact key of that set — twelve out of
twelve matched after this fix, and the one mismatch was the only skin whose dynamic never played.

### The assistant grid holds operators, not skins (2026-12-12)

`listActors` in `lobbyScene.js` filters `!a.id.includes('@')`: a skin is a sub-choice of its operator,
reached through the 皮肤 sub-tab, so it never takes a grid tile of its own. Without that filter one
operator occupies as many tiles as it has dynamic skins — 圣聆初雪 appeared **twice**, once as herself
and once as `…@ambienceSynesthesia#8` labelled 圣聆初雪 · 音律联觉.

`dynamicSkinBases` must stay, and it is easy to delete by mistake: an operator with **no** default
dynamic (圣聆初雪, 魔王) reaches the grid only because one of its skins has a dynamic. Remove that set
and those operators disappear from the picker entirely while their art sits on disk unused.

After the filter the grid is 16 operators, every one of them animating; the count is history, not a
constant — re-count it after any catalog edit instead of asserting it.


### Assistant removal is a policy list, not a deletion (`assistantPolicy.js`, 2026-12-12)

`REMOVED_ASSISTANTS` used to hold only `char_x@skin#n` ids, so it read as de-duplication. It now also holds whole
operators, which changes what it has to guarantee:

- Art is **never deleted**. `public/assets/` is git-ignored, so a deleted bundle can only be re-extracted from the
  client; a constant is reversible and an `rm` is not.
- A removed id must be **unreachable**, and that takes two steps. `assistantAllowed` filters the picker list, but
  `assistantActorFor` reads the unfiltered catalog on purpose (a skin has to resolve back to its operator), so a
  saved selection would keep rendering. `resolveAssistantId` is the second gate: it runs on load and falls back to
  `FALLBACK_ASSISTANT` when the saved id — or its base — is removed.
- Removing an operator means listing **its skin ids too**. `char_4064_mlynar@epoque#28` was already absent from the
  picker as a skin entry, but a base operator that goes away has to take its skins with it.

Measured effect of the 2026-12-12 list: the candidate pool drops from 32 entries to 16 (base-dynamic 19 → 15,
skin entries 11 → 0, skin-only bases 2 → 1, 魔王 left). Those counts belong in a comment as history, not as an
assertion — they move with every catalog edit.

### A lobby skin option exists only if it can animate (2026-12-12)

Rule (user, 2026-12-12): 「没有动态皮肤的皮肤选项就补全动态实在补不全的就删除选项」 — fill in the dynamic
illustration, and where it genuinely cannot be filled, drop the option. Named exemplars that **can** be filled:
归溟幽灵鲨 · 生而为一 (`char_1023_ghost2@boc#6`), 年 · 霹雳导演 (`char_2014_nian@cfa#1`), 年 · 乐逍遥
(`char_2014_nian@nian#4`).

**Whether a skin animates is decided by the client, not by the manifest.** `data/assets.json` lists the skin —
`avatar`, `portrait`, `spine`, `name`, `group` — and none of that implies a dynamic illustration. The mapping is
mechanical:

```
char_XXX_yyy_2.ab            -> the default illustration  (char_XXX@<no skin>)
char_XXX_yyy_skin#n.ab       -> the skin illustration     (char_XXX_yyy@skin#n)
```

维什戴尔 is the counter-example that makes the distinction concrete: `H:/Arknights/…/arts/dynchars` holds
`char_1035_wisdel_2.ab` and `char_1035_wisdel_sale#14.ab` and **nothing else for 1035** — a directory-wide search
for `_game` returns zero hits. 「绝对主角」(`char_1035_wisdel@game#9`, 成就之星/IX/IX) is a real owned skin with
avatar and portrait, and it has no dynamic anywhere. It therefore cannot be filled and is dropped instead:
`NO_DYNAMIC_SKINS` in `assistantPolicy.js`.

**The drop must be done in the lobby, never in `availableSkins()`.** `skins.js`'s `availableSkins` is shared with
物资搭配处's skin picker (`skinPicker.js`) and the studio (`studio/js/editors/skins.js`), where a skin without a
dynamic illustration is entirely normal — it is a still image and the UI expects exactly that. The lobby-only
filter is `assistantSkinAllowed(s.id)` inside `lobbyScene.js`'s `skinsOfActor`, applied after the older
`s.playable !== false` filter. Keep the `!s.id` branch: the 默认 row's id is the empty string.

Extracting the fillable ones, per skin:

```bash
python tools/local-extract/assistants.py char_2014_nian#1        # 霹雳导演 … and the other 11
python tools/local-extract/unrotate_atlas.py public/assets/local/assistant/char_2014_nian_cfa_1
```

and the preview illustration from the **skinpack**, not `chararts/` (which holds only the default art):

```
H:/Arknights/Arknights_Data/StreamingAssets/AB/Windows/skinpack/char_<base>.ab
  texture  char_<base>_<skin>#<n>     at full resolution (1792²-2560² for the 12 skins added here)
  -> public/assets/char/skin_illust/<lower_snake_case>.webp
```

A skinpack bundle holds the **same texture name at several sizes** (`char_2026_yu_nian#12` appears at 388² and
2252²; `char_2015_dusk_nian#12` at 500² and 2560²). Taking the first match silently yields a thumbnail, so pick the
largest area per name and skip the `…[alpha]` and `…b` companions. Lower-case the destination filename: every
existing entry in `skin_illust/` is lower case, while atlas page names keep the client's mixed case on purpose.

One trap when a bundle's atlas has more than one page: the client spells the second page `…_nian#7.png` +
`…_nian#72.png` (the page index is appended **after** the `#`), and `extract.py` sanitises the texture names to
`_` while the atlas keeps `#`. Single-page bundles hide this — the one-page fallback renames the page — but a
two-page bundle fails outright with `atlas pages … do not match the textures …`. `write_spine` now normalises the
atlas names the same way before giving up; the pages are then saved under the atlas spelling.

See also the rotated-region section above: every extracted assistant directory **must** go through
`unrotate_atlas.py`, and the acceptance is per directory — `rotate` back to zero, every page `size:` equal to the
real image, no page over 4096.
### Skill attack banks (0.2.3, PR #410)

`pickModeAttacks` / `pickModeHits` still group a uniform d/h/s bank by filename letter. `assignSkillModeSfx` (#679) places
that bank on a skill from the operator's own mode list when `public/assets/local/fx/index.json` is present (a local
extract, not committed): the first number of the attack/combat key is the mode index, and `skills[id].mode` is the mode
that skill switches to. A mode named exactly `S<n>` that no skill switches to is skill n's bank instead of a differently
named link [ASSUMED]; a mode another skill already links is not taken (§34.3). It is not skill N−1 (银灰's `attack.2` is his S3 mode; 司霆惊蛰's keys are dotted). Without the
index, a skill's activation sound supplies the letter, and otherwise d/h/s = slots 1/2/3 is [ASSUMED]. Competing banks
prefer START over ON, then plain/numeric order; this is a deterministic approximation, not proof of every operator's
runtime ability graph. Mixed-letter banks are skipped, and so is a bank of plain `_n` files — except a numbered mode bank that plays a file the unit's
normal attack (the bare ability bank, or a numbered default `attack.0`) never does: 宴's S2 impact `p_imp_darksword_n` beside her
normal `p_imp_sword_n` is that mode's sound, while 银灰's S3 swing `p_atk_silver_n` (no plain swing bank to compare with) stays
out. Judged per kind (swing / impact), so a mode may keep the normal swing and only replace the impact. The normal files
are the bare bank and every mode 0 bank (`attack.0`, `combat.0.1`, …). Such a plain bank only fills a skill that no
lettered bank fills (假日威龙陈's START `p_atk_watergun_d_cast` never displaces her ON `p_atk_watergun_d`), and only for
the mode the skill itself links, never as a phase fill (乌尔比安's `S3_Respawn_A`). The rule reaches beyond 宴: on the
official banks it adds 26 swing / impact slots on 19 operators (DESIGN §35.38 lists them). Preserve `mixOf` for
each selected bank separately; `attacks`/`hits` and `attackMix`/`hitMix` use matching skill keys. Regenerate the current
manifest instead of importing an older PR's full JSON, preserving JP voices and current operators. See DESIGN §34.3.

The 40th local token model is the original champagne bomb (`token_10031_swire2_gdtrap`, §29.5), extracted from the official `btl_pfb_tokens_0.ab` through `TOKEN_SPINES`. Its web fallback is retained. Failed board-pack/image requests can retry after connectivity/visibility recovers; a failed three.js module gets at most two fresh-URL retries per page because browser module failures are cached. Successful resources remain cached.
### Register and preview a lobby assistant

Use `node tools/assistant-catalog.mjs check` to check installed dynamic entries, or append an actor ID to check one entry. To register files that are already present under `public/assets/`, save an entry JSON with this shape. IDs and paths below are examples.

```json
{
 "id": "example",
 "name": "Example assistant",
 "portrait": {
  "image": "/assets/local/assistant/example/preview.webp",
  "skeleton": "/assets/local/assistant/example/idle.skel?v=1",
  "scene": { "src": "/assets/local/assistant/example/scene.webp", "mode": "cover" }
 }
}
```

1. Run `node tools/assistant-catalog.mjs register entry.json` to validate the entry. The command checks the files, atlas pages and binary skeleton animation table, and reports missing regions or an unregistered effects prefab.
2. Add `--apply` to update the local catalog. Reload the game, open **背景替换 → 主界面助理**, and select the entry to preview it in the real stage. An ID of the form `base@skin` attaches a skin to an existing assistant. A skin registered only in this catalog has its own lobby preference.
3. Inspect the idle pose, interaction, and a switch back to this assistant. The picker reports the resource error if the stage uses the static preview. Refresh the skeleton URL version when replacing atlas pages.

`scene` is optional. A `cover` is a full-scene image with at least 99% average opacity. An `overlay` is a decoration and may contain transparency. It keeps its native aspect ratio, fits within the rendered artwork's dimensions, and follows the subject's final horizontal position after menu avoidance. Existing flat catalog entries still load through the legacy adapter. `effects` is optional and takes `{ "key": "registered-prefab", "idle": "authored" }`. Set `idle` to `behind` for an idle decoration that must sit behind the character. This leaves the interaction effect's ordering intact.

For a rig whose subject uses unusual bone names, `focusBones` can list the exact names of its framing bones. Use stable bones around the head and torso. The stage reports a missing name during preview.

The two 黍 skins use the scenery meshes from their optional local effect prefabs. Run `python tools/local-extract/assistant-effects.py 'char_2025_shu@nian#11' 'char_2025_shu@nlc#1'` to register them in a fresh installation with a local client. 春日宴 keeps its fallback plate until the scene textures have loaded. 源远流长 gets its scroll, waterwheel and riverbank from the prefab.

The stage reuses its canvas and WebGL context across selection changes. It retains the previous portrait until the next skeleton is usable. See `test/ui/assistant-lobby.e2e.test.js` for a real-browser check using local packs and `SP_E2E=1` with `CHROME_PATH` set.

### Spine 3.8 path chains and portrait refraction

The installed pixi-spine 4.0.6 runtime places the Chain and ChainScale heading branches inside a duplicate Tangent check. Chain bones consequently use a zero-degree heading before any configured rotation offset. This folds the leg meshes of 新约能天使 and 浊心斯卡蒂’s 升华 and 红女爵, and flattens the right-hand dragon in 令·方遒卷. The portrait adapter uses the original path samples and evaluates the chain heading from the segment between them. A zero-spaced chain uses the sampled tangent. The browser test fixes the idle timeline at 1.5 seconds and checks bones in all four rigs.

方遒卷’s `disturb_01` interaction particle uses a GrabPass shader that samples the scene framebuffer. Its ordinary fallback produced an opaque black disc over the artwork. Portrait effects skip GrabPass materials until scene refraction is supported. The other parts of the interaction continue rendering.

### Previous lobby assistant investigation (2026-12-12)

Four assistants were reported broken in one breath — 新约能天使 "legs twisted", 夕·青玉砚 "no face",
黍·源远流长 "the operator is missing", 令·方遒卷 "no background". Several repair rounds had already
passed the atlas audits (every page the size it declares, every region inside its page, `rotate`
flat). They were correct and irrelevant: none of the four is an art defect. They are two runtime
defects, and the fix for both lives in `public/js/ui/assistant/`.

**1. Layout centred the whole skeleton, backdrop included (`layout.js`).**
`place()` aligned the *bounds* centre on the saved pose. 源远流长's bounds are `x −2077 … 1027`
(3104 wide) while her 165 body bones occupy `x −173 … 88`: the two centres are 485 units apart,
so the body landed at screen x ≈ 1050 — behind the menu panel, which starts at x 657 on a 1264
viewport. Nothing was missing; it was covered. 青玉砚's head sat on the panel edge for the same
reason. The new layout centres the **subject** (bone union → slot vertices → bounds, in that order
of preference) on the pose, then shifts it left until it clears the panel's measured left edge,
capped so the artwork's right edge stays on screen. 方遒卷 caught the fallback: her rigs are named
`O_Ling_head_Up10`, which the first bone pattern did not match, so one bone — a single point — was
taken as the subject and she was pushed off the left edge (x −848). The pattern now accepts the
operator's name after the prefix; 84 bones match.

**2. pixi-spine 4.0.6 never retires a slot's clipping when an attachment timeline replaces it
(`clipping.js`).**
A slot's `clippingContainer` is created the first time it shows a ClippingAttachment and is never
removed. In `SpineBase.update`'s grouping loop the condition is `slot.currentGraphics &&
slot.getAttachment()` — not "the attachment is a clipping attachment". So once a timeline swaps the
slot to a mesh, every *following* slot keeps being parented into the stale container, while its mask
polygon is no longer written (only the Clipping branch calls `updateGraphics`).
Measured on 青玉砚: the setup pose gives `Xi_R_EyeWhite2` (type 6); the Idle timeline swaps in
`Xi_R_EyeWhite` (type 2, the eye white). The stale container then held **452 of 677 slots — the whole
face — behind a mask with 0 points**. With the animation frozen (`state.timeScale = 0`), removing the
four masks changed 147583 px (6.56 % of the framebuffer) and the face returned; calling
`updateGraphics` by hand on that one slot filled 8 points that the library's own update never wrote.
`releaseStaleClipping` drops `currentGraphics`/`clippingContainer` from every slot whose current
attachment is not type 6, after each update; the next update re-parents the swallowed slots.

A census of all 43 dynamic bundles (every animation, five points each) finds the stale state in
**five**: `dusk_nian_12` (Idle, 1 slot), `chyue_cfa_1` (Idle, 3), `hsgma2`, `wang`, `pepe`
(Interact, 1 each). Four of them had not been reported.

**Why earlier rounds missed both.** The pixel A/B that "proved" a mask defect was taken without
freezing the animation: the 122392 px it measured were the skeleton moving between two reads, and
the same test frozen measures **0 px**. A second reading — "the mask polygon is empty, so the
attachment has no vertices" — was wrong too: the vertices are fine (a 4-point rectangle over the
eye); it is the *write* that stops. Rule for this surface: freeze `state.timeScale`, call
`update(0)` once, change exactly one thing, render and read pixels.

**What else moved.**
- `renderer.js` reuses one PIXI Application and a dedicated `RefLru` for lobby portraits.
  The visible skeleton stays referenced until its replacement is ready. Idle entries release
  their skeletons and texture pages after a 350 ms grace period or earlier under capacity pressure.
  Returning to an evicted portrait requires decoding its cached files again.
- The layout is recomputed on resize, pose and skeleton change, never per frame.
- The follow transform is written on the container once. The old rule wrote it on the container
  *and* its canvas (2.8× the parallax) and left the backdrop `<img>` out, so the plate did not
  follow the art.
- `dynamicAssistant.js` and the unreferenced `lobbyBackdrop.js` are deleted;
  `test/perf/lifecycle-leaks.test.js` now reads `assistant/renderer.js` for the same
  `releaseGl(` before `app.destroy(` contract. `shopPresentation.js` keeps using the shared loader.
- `assistantSpine.js` is unchanged from its committed form: a mask-restore patch written on the
  unfrozen reading was reverted byte for byte.

Tests: `test/ui/assistantLayout.test.js` (8), `test/ui/assistantClipping.test.js` (4).

### The boss top bar has no round, and the packet never says so (2026-12-12)

During a leader fight the top bar still showed `回合 N`. The state machine was right; the packet
simply has no row that hides it.

- `回合` lives in `/group_hud/root_round`, a subtree of its own with two children
  (`text_title`, `round/text_num`). It is **not** inside any of the five `group_normal` nodes.
- `buildPatches(packet, status)` folds `statuses[status]` into node patches. Checked against
  `ac_n_initial.json`: **none of the eight statuses ever touches `root_round`**. `hud_boss`'s 64
  rows only close `group_rest` / `group_battle` / `group_coop` and open `group_boss`, so
  `root_round` stays `active: true` straight through a leader fight.
- The fix belongs in JS, not the packet: `NO_ROUND_STATUSES` (`hud_boss`, `hud_boss_settled`) adds
  one `active: false` on `root_round` before the existing `hideSubtree` pass runs, so the two
  children are hidden by the same propagation as everything else. The packet is a client export —
  hand-editing it would be overwritten by the next export.
- Guarded by `test/ui/native-topbar-boss-round.test.js`: boss statuses must hide it, the other five
  must not, and the packet itself must keep `active: true`.

### A loop animation needs `loop: true` on the animations entry, not only on the timer (2026-12-12)

The waiting-for-teammates animation played once and froze on its last frame. The timer looked
correct, which is why this was missed.

- `useNativeAnimation('waiting','battle_waiting_loop_anim',true)` keeps the **outer timer**
  running forever. That third argument is not what makes the clip repeat.
- The real fold-back is in `nativeUiAnimation.js`: `for (const { clip, time, root, loop = false }
  of animations || [])` and then `at = loop && duration > 0 ? time % duration : time`. With no
  `loop` on the entry, `at` keeps growing past `duration` and the pose sticks at the end.
- So `NativeBattleWaiting` now passes `loop: true` on its `animations` entry. The default of
  `false` in the destructure is deliberate — entry-level, not global.
- Guarded by `test/ui/battle-waiting-native.test.js`: both the entry flag and the fold-back
  expression are asserted, so dropping either fails.

### A bond disc needs a file that exists — and the theme skins are not it (2026-12-12)

Every un-activated covenant disc rendered as an empty cell. Two independent causes stacked:

1. **The board file was a 404.** `NativeBondDisc` composed
   `bond_<a>_<b>.png` from `active/need/partial`, but `native-autochess/` held only `bond_2_2.png`
   — `1_0`, `1_1`, `2_1`, `3_2`, `3_3`, `4_3`, `4_4` all returned **404** (verified by HEAD). An
   idle disc asks for `1_0`, so the common case was broken. The eleven boards now exist as
   **77×77** canvases generated from `/assets/ui/bondBoardIcon/*.png`; partial-progress sources
   (`27×55`, `27×40`, `27×27`) are scaled against the **full-disc canvas (55 px)** and centred, so
   the ring diameter is identical across all eleven. Never normalise a partial disc by its own
   bounding box — that inflates it.
2. **CSS hid the only fallback.** `.native-bond-disc__theme-art img` was
   `visibility: hidden` unconditionally, deferring to `--terminal-bond-inactive`. All six
   `regulation-ui-20261110/bond-status/ac_*-active/inactive.png` are **404** too, so the element
   had neither theme art nor fallback image. The rule is now scoped to `[data-skin="1"]`,
   so the `<img>` stays visible until a theme art file is actually confirmed.
- `NativeBondDisc` also carries an `onError` that falls back once (guarded by `data-fellBack`) to
  `BOND_BOARD_FALLBACK`, so a future missing file degrades to a real disc instead of a blank cell.
- Guarded by `test/ui/bond-disc-assets.test.js`: every name in `BOND_BOARD_FILES` must exist on
  disk, the fallback must be inside that set, the `onError` guard must be present, and the CSS
  hide rule must carry `[data-skin="1"]`.

## Tier chips: one authoritative sprite set, `img_chess_level_1..6`

The shop card's tier badge, the field's unit-head chip and the item badge all read from a single
function, `public/js/tierChipUrl.js`. It must return
`/assets/ui/shopCard/img_chess_level_<n>.png` for `n` in 1..6 and nothing else.

These six files are extracted from the installed client: bundle
`ui/autochess/[uc]autochesscommon.d7aa48.ab` in `<install>/Arknights_Data/StreamingAssets/AB/Windows`,
Unity object names `img_chess_level_1` .. `img_chess_level_6` (Texture2D, 40x40). Re-extract with
`tools/local-extract/` (its `aklz4.py` registers the client's LZ4AK decoder for UnityPy).

**The installed sprites are the client's 40x40 textures re-laid onto the 45px canvas the shop bar
was sized against** (`assets/local/ui/battle|common|outer/img_chess_level_<n>.png`, identical
copies, 45x45 with the octagon border). Installing the raw 40x40 extraction directly makes the
chips read visibly smaller than the version before it, because the client artwork only fills ~78%
of its canvas while the bordered set fills it edge to edge.

**There is a second copy of the same artwork at `shopCard/cardLevel/cardLevel_<n>.png`, and it is
incomplete — it only contains 0/1/3/4/6.** Pointing the resolver at it produces two distinct defects:

- tier 2 has no `cardLevel_2`, which is why the old code carried a one-off
  `if (n === 2) return img_chess_level_2` special case;
- tier 5 has no `cardLevel_5`, so its `<img>` errored, `TierChip` dropped `tier--img`, and the
  chip fell back to the grey hand-drawn CSS octagon — visibly different from its coloured
  neighbours (the "五级标志被换了" report).

Do not re-point the resolver at `cardLevel/` unless that directory is filled in first, and do not
delete it either: it is unreferenced but harmless.

Two invariants ride on this set:

1. `theme.css` samples `--tier-1` .. `--tier-6` **from these six sprites**, so the bitmap and the
   CSS tier colours are one palette. Swapping the sprite set silently breaks that tie.
2. `css/.../battle-shop.css` greys out **only** the fallback: `.tier:not(.tier--img){filter:grayscale(1)}`.
   A chip that loses `tier--img` therefore turns grey as well as losing its artwork — which is how
   the tier-5 defect read on screen.

`ensureChipImages()` in `public/js/render/textures.js` preloads 1..6 only. There is no level-0
sprite, so loading 0 would just 404 on every boot.

## Runtime memory budget tiers (`low` / `balanced` / `high`)

Player-selectable via 设置 → 游戏 → **内存占用** (`settings.memoryTier`, default `'balanced'`),
defined in the zero-dependency module `public/js/memoryBudget.js` (`globalThis.__SP_MEM__`):

- **Runtime assistant atlas scaling (`public/js/ui/assistantSpine.js`)**: when a lobby Spine sheet's
  PNG/WebP page exceeds `profile.assistantMaxDim` (`1024` / `2048` / `4096`), pages are resized in
  the browser via `createImageBitmap(..., { resizeWidth, resizeHeight, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })`,
  atlas coordinates (`size`, `xy`, `orig`, `offset`, `bounds`, `offsets`, with `rotate` bounds
  clamped inside target bounds) are scaled proportionally via `scaleAtlasText`, and each scaled
  `BaseTexture` / `ImageBitmap` is tracked and explicitly destroyed/closed on `RefLru` unload.
  Viewport DPR is capped per tier across the lobby assistant (`assistantMaxDpr`), 2D Pixi stage
  (`fieldMaxDpr`), and 3D board (`boardMaxDpr`).
- **Bounded subsystem caches**: 2D image decode cache (count + RGBA8 byte budget in `public/js/assets.js`),
  Spine LRU (`spineIdleBytes`), procedural Pixi caches (`_groundTex`, `_downLabels`, `_diamonds` in
  `public/js/render/textures.js`), 3D scene/theme packs (`board3d/load.js`, `board3d/scene.js`),
  official VFX texture memory (`vfx/system.js`), decoded audio PCM buffers (`audio.js`), and idle
  rehearsal/simulation Workers (`battle/rehearsal.js`, `battle/runner.js`).
- **Scene isolation & background reclaim (`public/js/main.js`)**: entering `'game'` calls
  `memoryBudget.purge('lobby')`; leaving `'game'` calls `memoryBudget.purge('match')`; tab
  `visibilitychange` (hidden > 1.5 s) triggers `trim('background', { aggressive: true })`; and
  `pagehide` triggers `purge('background')`. Custom lobby music (`LOCAL_BGM`) streams from
  `URL.createObjectURL(blob)` when `Audio` + `createMediaElementSource` are available, revoking
  the object URL on cleanup.


### One-shot local extraction (extract-all.py)

`tools/local-extract/extract-all.py` runs every local-client extractor in one pass, so a fresh clone with a
local Arknights client does not need a list of commands. `tools/setup.mjs` step 6 (and `--local`) runs it
with the project venv; an isolated run passes explicit paths so nothing under `data/` or `public/assets` is touched:

```
.venv-extract/Scripts/python.exe tools/local-extract/extract-all.py --game <client-or-bundle-root> \
  --assets <dir>/assets --manifest <dir>/local-assets.json --fx-manifest <dir>/local-fx.json --report <dir>/report.json
```

| # | Step | Writer | Output (under `public/assets`) |
| --- | --- | --- | --- |
| 1 | core | `extract.py` | `local/` groups: art, emotes, guide, meshes, module, projectiles, spines, `cc4-arclight/{rune,sanctum}`, `map/airship`, 21 battlefield scenes + `scene/tex`; `data/local-assets.json` |
| 2 | fx | `extract.py --only fx --fx-set used` | `local/fx/**`; `data/local-fx.json` (4 groups, index version 3) |
| 3 | assistants | `assistants.py --all` (+ `unrotate_atlas`) | `local/assistant/<dir>/` (101 client bundles) |
| 4 | fix | `fix-missing-assets.py --skip-assistants` | HD skill icons, collab avatars/portraits, missing modules, `ui/native-dispatch` etc. |
| 5 | prepare | `tools/extract-prepare-ui.py` | `ui/prepare-native/`: `prepare-layouts.json` (34 layouts) + `sprites/*.webp` (278) |
| 6 | battlehud | `battle_hud.py` | `ui/battleHud/`: 19 PNG + `manifest.json` |
| 7 | dynamic | `extract-dynamic-ui.py` | `ui/native-autochess/`: `layouts.json` (392 layouts here), `animations.json` (309 clips), `difficulty-layouts.json` (3), `difficulty-animations.json` (12), sprite PNGs; `ui/native-selection/`: `layouts.json` (2) + PNGs |
| 8 | extras | `extract-ui-extras.py` | `ui/native-autochess/`: `boss-prompt/` 19 PNG, 4 `vehicle-avatar-*.png` + `vehicle-fx.json`, `fonts/` 20 TTF + `manifest.json`, `auto_chess_num_font.json/.png` + 10 glyph PNG (`-48`..`-57`, 32x68) |

`--skip core,fx,...` reruns only some steps; `--dry-run` prints the commands. `--plugin-art` adds the optional official
operator art referenced by installed plugins. The JSON report (`--report`, default `.cache/local-extract-report.json`) records
each step command, exit code, seconds, output tail and the final counts; a failed step stops the run and prints the single
command to retry. `tools/setup.mjs --check` validates the four UI trees against `EXPECTED_UI_EXTRAS` in
`tools/local-extract/expected.mjs` and reports missing trees with `--local` as the repair.

Notes and known limits of a client-fresh extraction:
* The counts above are the measured result of a full run on the 2026-11-22 client; sprite/layout/clip counts are minimums in `EXPECTED_UI_EXTRAS` and grow when the client adds UI.
* `native-autochess/layouts.json` is bootstrapped from the client when absent (outer + 6 bundles, 11 packages), so a fresh clone writes 392 layout roots instead of the 89 keys of the earlier hand-updated file. `native-selection` has 2 layouts and 15 sprites; 5 keys of the old 18-sprite set are not in the current client or no longer referenced (`sprite_free_retrigger_-2198247561878588597`, `sprite_skill_bullet_-6090494504076354658`, `sprite_skill_ready_-6204011198502901186`, `sprite_skill_ready_not_full_-2013988942288989705`, `btn_escape_-1417266673511758763`).
* 43 unresolved external prefab placeholders are reported by the dynamic extractor on this client (decorative/tool-only prefabs); they are not invented.
* `fonts/manifest.json` lists 20 client TTFs + the `auto_chess_num_font` atlas. `SourceHanSansCN-Heavy.ttf` comes from the current client bytes (2,566,652 B) and differs from the older copy; `方正特雅宋_GBK.ttf` (11,246,520 B) was absent from the older tree.
* `assistants.py --all` extracts every illustration in `arts/dynchars` (101 dirs); `data/local-assets.json` carries only the subset of assistant groups earlier manifests listed, because the lobby catalog (`public/assets/lobby/catalog.json`) is hand-maintained and has no tracked generator.
* No extractor exists in this repository for `cc4-arclight/settle`, `cc4-arclight/audio`, `sp-crisis-*/ui` or `lobby/catalog.json` / `lobby/native`: those trees are not part of the expected set and a fresh client extraction does not create them (the UI falls back or keeps the shipped subset).
