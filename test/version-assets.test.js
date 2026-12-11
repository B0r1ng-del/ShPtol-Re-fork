import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { assetCoverage } from '../tools/assets/coverage.mjs';
import { addManifestEntries, presentationUnion, versionAssetData } from '../tools/assets/versions.mjs';
import { fxFixture } from './helpers/fxFixtures.js';

const root = path.resolve(import.meta.dirname, '..');
const assets = JSON.parse(readFileSync(path.join(root, 'data/assets.json'), 'utf8'));
/** The same probe the other local-extract suites use: Windows has no python3 alias, only python / py. */
const PY = ['python3', 'python'].find((bin) => spawnSync(bin, ['--version']).status === 0);

// The fork's content packs (东国 / 莱茵 / REM / 喀兹戴尔) add tokens and items whose Spine models and icons were
// never shipped with the repository — packs/ now holds only its README, and no source art exists for
// token_rhine_{medical,energy,laser} or chess_item_9_0*_e_*. They are declared by the content data, so coverage
// reports them; that is a known content-pack gap, not a version-data regression. This test guards the OFFICIAL
// version corpus, so it filters those ids out and pins the remainder at zero.
const PACK_ONLY = /^token_rhine_(medical|energy|laser)$|^chess_item_9_\d+_e_[ab]$/;
// Upstream act3autochess@V3_1 uses procedural 3D scenes (act3autochess_m*) and omits back spine for char_618_acrbot / enemy_9036_acweb art.
const KNOWN_V3_GAPS = /^(act3autochess_m\d+|char_618_acrbot|chess_char_5_22_[ab]|enemy_9036_acweb|enemy_1111_ucommd_2|token_10073_morphs_ghost)$/;
// Both act3autochess profiles ship the same procedural 3D scenes and the same Artless ids; V3_1_1 adds two more
// (a summon token and a boss enemy swap) that upstream also leaves procedural.
const V3_WITH_PROCEDURAL_GAPS = /^act3autochess@V3_1(_1)?$/;
const EXCLUDED_COLLAB = /^(char_1029_yato2|char_4182_oblvns|chess_char_6_97_[ab]|chess_char_6_oblvns_[ab])$/;

test('every official version declares comparable pictures, models, clips, icons and scenes without installed art', () => {
  const result = assetCoverage({ root, local: { groups: {} } });
  // 四份官方版本：默认 + act2autochess-v2_1 + act3autochess-v3_1 + act3autochess-v3_1_1（规程·序列Ⅱ）。
  assert.equal(result.versions.length, 4);
  const official = result.missing
    .filter((r) => !PACK_ONLY.test(r.id) && !EXCLUDED_COLLAB.test(r.id) && !(V3_WITH_PROCEDURAL_GAPS.test(r.version) && KNOWN_V3_GAPS.test(r.id)))
    .map((r) => `${r.version} ${r.id}: ${r.missing}`);
  assert.deepEqual(official, []);
  const known = result.missing.filter((r) => PACK_ONLY.test(r.id) || EXCLUDED_COLLAB.test(r.id) || (V3_WITH_PROCEDURAL_GAPS.test(r.version) && KNOWN_V3_GAPS.test(r.id)));
  assert.equal(known.length, result.missing.length, 'only the known content-pack / V3_1 procedural gaps may be missing');
});

test('coverage fails for missing non-default-version pictures, model, skill icon, enemy and strategy art', () => {
  for (const [kind, id, field] of [
    ['chars', 'char_185_frncat', 'avatar'], ['chars', 'char_185_frncat', 'portraitE2'],
    ['chars', 'char_185_frncat', 'spine'], ['skills', 'skchr_frncat_1'],
    ['enemies', 'enemy_1064_snsbr'], ['bands', 'band_survive'],
  ]) {
    const broken = structuredClone(assets);
    if (field) delete broken[kind][id][field];
    else delete broken[kind][id];
    const result = assetCoverage({ root, assets: broken, local: { groups: {} } });
    assert.ok(result.missing.some((r) => r.version === 'act3autochess@V3_1'), `${kind}.${id}.${field}`);
    const v3Rows = result.missing.filter((r) => r.version === 'act3autochess@V3_1');
    assert.ok(v3Rows.length > 0, `${kind}.${id}.${field} is detected on 规程·序列Ⅰ`);
    assert.ok(v3Rows.every((r) => !PACK_ONLY.test(r.id)), `${kind}.${id}.${field}: only real ids break`);
  }
});

test('presentation union retains the operators behind reused chess ids and their skills', () => {
  const sets = versionAssetData(root), all = presentationUnion(sets);
  // 273 = 四份版本的 chess / backups.units 干员并集（v3_1_1 带来的镜匠、截云、莫菲丝在内）。
  // 计划层再按 data/backups.json 的 diy.excluded 做减法，因此清单里是 284 条 chars，两者不需要相等。
  assert.equal(Object.keys(all.operators).length, 273);
  assert.ok(all.operators.char_185_frncat.skills.some((s) => s.skillId === 'skchr_frncat_1'));
  assert.ok(all.enemies.enemy_1064_snsbr);
  assert.ok(all.bands.band_survive);
  // 67 = 四份版本的召唤物并集；V3_1_1 的 char_4152_morphs 带来 token_10073_morphs_ghost。
  assert.equal(Object.keys(all.tokens).length, 67, 'including enemy/char-backed summons');
});

test('add-only keeps existing nested values, arrays and null while admitting new identities', () => {
  const old = { chars: { old: { avatar: '/old.png', events: ['a'], optional: null } }, audio: { hit: '/hit.mp3' } };
  const next = { chars: { old: { avatar: '/new.png', events: ['b'], optional: 'new' }, added: { avatar: '/added.png' } } };
  assert.deepEqual(addManifestEntries(old, next), { ...old, chars: { ...old.chars, added: next.chars.added } });
  assert.deepEqual(old.chars.old.events, ['a']);
});

test('fx discovery includes each season even when their chess ids collide', (t) => {
  const f = fxFixture(t);
  f.put('data/chess.json', { shared: { charId: 'char_9001_current', skills: [{ skillId: 'sk_current' }] } });
  f.put('data/versions/earlier/chess.json', { shared: { charId: 'char_9002_earlier', skills: [{ skillId: 'sk_earlier' }] } });
  f.put('.cache/gamedata/excel/character_table.json', {
    char_9001_current: { skills: [{ skillId: 'sk_shared[3]' }] },
    char_9002_earlier: { skills: [{ skillId: 'sk_shared[3]', overridePrefabKey: 'skchr_earlier_1' }] },
  });
  const r = spawnSync(PY ?? 'python3', ['-B', '-c', `import sys,json\nsys.path.insert(0,${JSON.stringify(path.join(root, 'tools/local-extract'))})\nimport fx\nprint(json.dumps(fx.game_data(${JSON.stringify(f.root)})))`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const gd = JSON.parse(r.stdout);
  assert.deepEqual(gd.chars, ['char_9001_current', 'char_9002_earlier']);
  assert.deepEqual(gd.skills.char_9002_earlier, ['sk_earlier']);
  assert.deepEqual(gd.skillOverrides, { char_9002_earlier: { sk_shared: 'skchr_earlier_1' } }, 'official art overrides stay scoped to their operator');
});

test('add-only FX extraction retains shared metadata and old files while crawling only new units', (t) => {
  const f = fxFixture(t);
  const script = `import sys,json,pathlib
from unittest.mock import patch
sys.path.insert(0,${JSON.stringify(path.join(root, 'tools/local-extract'))})
import fx
root=pathlib.Path(${JSON.stringify(f.root)})
out=root/'local'; dest=out/'fx'; dest.mkdir(parents=True)
manifest=root/'local-fx.json'
old={'format':'fx-index','version':fx.INDEX_VERSION,'set':'used',
 'units':{'char_old':{'keep':1}},'projectiles':{'shared':{'keep':2}},
 'skills':{'shared':{'keep':3}},'skins':{'char_old':{'keep':4}},
 'prefabs':{'old':{'file':'prefabs/old.json'}}}
texture={'file':'tex/shared.png','w':2,'h':2}
groups={'fx/tex':{'shared':{'path':'/assets/local/fx/tex/shared.png','kind':'Texture2D','w':2,'h':2}}}
(dest/'index.json').write_text(json.dumps(old))
(dest/'textures.json').write_text(json.dumps({'textures':{'shared':texture}}))
manifest.write_text(json.dumps({'groups':groups}))
(dest/'untouched.bin').write_bytes(b'keep')
def crawl(ab,cabs,ids,*args):
 assert ids==['char_new'],ids
 return ({'char_new':{'added':1}}, {'shared':{'replace':True},'new':{}},
         {'shared':{'replace':True},'new':{}}, {'char_new':{}}, {'old','new'})
def worker(work,*args):
 assert work[4]==['new'],work
 return ({'new':{'file':'prefabs/new.json','refs':['old']}},
         {'shared':{'file':'tex/shared.webp','w':4,'h':4}}, {}, [])
with patch.object(fx,'scan_cabs',return_value={}), \\
 patch.object(fx,'container_index',return_value={'old':'bundle','new':'bundle'}), \\
 patch.object(fx,'client_version',return_value='fixture'), \\
 patch.object(fx,'game_data',return_value={'chars':['char_old','char_new'],'enemies':[],'tokens':[]}), \\
 patch.object(fx,'crawl_units',side_effect=crawl), patch.object(fx,'_export_worker',side_effect=worker):
 fx.export_fx(root,out,{},lambda line:None,selection='used',jobs=1,root=root,fx_manifest=manifest,add_only=True)
new=json.loads((dest/'index.json').read_text())
for group in ['units','projectiles','skills','skins','prefabs']:
 for key,value in old[group].items(): assert new[group][key]==value,(group,key)
assert 'char_new' in new['units'] and 'new' in new['prefabs']
assert json.loads((dest/'textures.json').read_text())['textures']['shared']==texture
assert json.loads(manifest.read_text())['groups']['fx/tex']==groups['fx/tex']
assert (dest/'untouched.bin').read_bytes()==b'keep'
`;
  const r = spawnSync(PY ?? 'python3', ['-B', '-c', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});
