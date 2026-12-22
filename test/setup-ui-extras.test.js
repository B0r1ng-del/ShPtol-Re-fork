// tools/local-extract/extract-all.py writes four extra UI trees (ui/native-autochess, ui/native-selection,
// ui/prepare-native, ui/battleHud). setup.mjs assessUiExtras() checks them against EXPECTED_UI_EXTRAS;
// these tests build a minimal fake assets tree in a temp directory and never touch public/assets.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { EXPECTED_UI_EXTRAS } from '../tools/local-extract/expected.mjs';
import { assessUiExtras, auditLocalFiles, ROOT } from '../tools/setup.mjs';
import { GUIDE_PAGES } from '../tools/assets/plan.mjs';
import { alternatePortrait } from '../shared/assistantPaths.js';
import { ensureLobbyIndex } from '../tools/assets/lobby-index.mjs';

test('lobby index can start from a static portrait, discover a model later and preserve edits', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-lobby-index-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const plan = { actors: [{ id: 'char_1_a', name: 'A', image: '/assets/old.webp',
    dynamic: '/assets/local/assistant/char_1_a/dyn_illust_char_1_a.skel' }], backgrounds: [] };
  const generate = () => ensureLobbyIndex(root, { chars: { char_1_a: { portrait: '/assets/a.png' } } }, plan);
  const file = path.join(root, 'lobby/catalog.json');
  fs.writeFileSync(path.join(root, 'a.png'), 'fixture');
  assert.equal(generate().actors, 1);
  assert.equal(JSON.parse(fs.readFileSync(file)).actors[0].image, '/assets/a.png');
  const dir = path.join(root, 'local/assistant/char_1_a_2');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'dyn_illust_char_1_a.skel'), 'fixture');
  fs.writeFileSync(path.join(dir, 'dyn_illust_char_1_a.atlas'), 'a.png\nsize: 1,1\n');
  assert.equal(generate().status, 'unchanged');
  fs.writeFileSync(path.join(dir, 'a.png'), 'fixture');
  assert.equal(generate().status, 'generated');
  assert.match(JSON.parse(fs.readFileSync(file)).actors[0].dynamic, /char_1_a_2\//);
  fs.writeFileSync(file, '{"custom":true}');
  assert.equal(generate().status, 'preserved');
  assert.equal(fs.readFileSync(file, 'utf8'), '{"custom":true}');
});

test('local audit checks guide fallback, file size, half textures and atlas pages', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-audit-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (rel, data) => {
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
  };
  const web = { ui: {} };
  for (const key of GUIDE_PAGES) {
    web.ui['guide/' + key] = '/assets/' + key;
    put(key, 'x');
  }
  const local = { groups: { map: { a: { path: '/assets/a', bytes: 3 } } } };
  const fx = { groups: { tex: { b: { path: '/assets/b', half: '/assets/half' } } } };
  const src = '/assets/local/assistant/char_1_a/dyn_illust_char_1_a.skel?v=7';
  const catalog = { actors: [{ dynamic: src }] };
  const audit = () => auditLocalFiles(dir, local, fx, web, catalog);
  const base = 'local/assistant/char_1_a_2/';
  put(base + 'dyn_illust_char_1_a.skel', 'x');
  put(base + 'dyn_illust_char_1_a.atlas', 'page.png\nsize: 1,1\n');
  put('a', 'xy'); put('b', 'x'); put('half', '');
  assert.equal(audit().invalid.length, 2);
  assert.deepEqual(audit().invalidFx, ['tex/b/half']);
  assert.equal(audit().guideFallbacks, 19);
  put('a', 'xyz'); put('half', 'x'); put(base + 'page.png', 'x');
  assert.deepEqual(audit().invalid, []);
  assert.equal(audit().alternateModels, 1);
  assert.equal(alternatePortrait(src), '/assets/' + base + 'dyn_illust_char_1_a.skel?v=7');
  assert.equal(alternatePortrait(src.replace('illust_char_1', 'illust_char_2')), null);
  put(GUIDE_PAGES[0], '');
  assert.deepEqual(audit().guideMissing, [GUIDE_PAGES[0]]);
});

const dict = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${String(i).padStart(5, '0')}`, { a: 1 }]));

/** A minimal public/assets tree that passes assessUiExtras. Returns its root. */
function makeAssets() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-ui-extras-'));
  const at = (...p) => path.join(root, ...p);
  const write = (rel, text) => { fs.mkdirSync(path.dirname(at(...rel.split('/'))), { recursive: true }); fs.writeFileSync(at(...rel.split('/')), text); };
  const put = (rel) => write(rel, 'x');
  for (let i = 0; i < EXPECTED_UI_EXTRAS.bossPrompt; i++) put(`ui/native-autochess/boss-prompt/p${i}.png`);
  for (const m of EXPECTED_UI_EXTRAS.vehicleModes) put(`ui/native-autochess/vehicle-avatar-${m}.png`);
  write('ui/native-autochess/vehicle-fx.json', JSON.stringify({ sha256: '8d959e02744d500b8469854c86361382d7cc67b937acf72a43de7139cf58de8d', modes: Object.fromEntries(EXPECTED_UI_EXTRAS.vehicleModes.map((m) => [m, { url: `/assets/ui/native-autochess/vehicle-avatar-${m}.png` }])) }));
  const fm = [{ name: 'auto_chess_num_font', bundle: 'x.ab', bytes: 0, atlas: '/assets/ui/native-autochess/fonts/auto_chess_num_font.png' }];
  for (let i = 0; i < EXPECTED_UI_EXTRAS.fonts; i++) { const name = i === 0 ? 'FangZheng.ttf' : `font_${i}.ttf`; put(`ui/native-autochess/fonts/${name}`); fm.push({ name: `f${i}`, url: `/assets/ui/native-autochess/fonts/${name}` }); }
  write('ui/native-autochess/fonts/manifest.json', JSON.stringify(fm));
  write('ui/native-autochess/fonts/auto_chess_num_font.json', JSON.stringify({ m_Name: 'auto_chess_num_font', m_CharacterRects: [] }));
  put('ui/native-autochess/fonts/auto_chess_num_font.png');
  for (let c = EXPECTED_UI_EXTRAS.numGlyphMin; c <= EXPECTED_UI_EXTRAS.numGlyphMax; c++) put(`ui/native-autochess/fonts/auto_chess_num_font-${c}.png`);
  const layouts = dict(EXPECTED_UI_EXTRAS.nativeAutochessLayoutsMin);
  for (const [id, children] of Object.entries({ home_page: ['home_state_engine'], panel_prep_ready: ['btn_ready'],
    autochess_hud_panel: ['player_info_view'], autochess_shop: ['main_view'], round_start_dialog: ['container'],
    round_result_dialog: ['panel_perfect', 'panel_miss'], help_battle_dialog: ['container'] })) {
    layouts[id] = { children: children.map(name => ({ name, children: [{}] })) };
  }
  const sprites = dict(EXPECTED_UI_EXTRAS.nativeAutochessSpritesMin);
  for (const s of Object.values(sprites)) s.url = '/assets/ui/native-autochess/test.png';
  put('ui/native-autochess/test.png');
  write('ui/native-autochess/layouts.json', JSON.stringify({ layouts, sprites }));
  const animations = dict(EXPECTED_UI_EXTRAS.animationsMin);
  for (const k of ['round_start_dialog_in', 'round_start_dialog_out', 'round_result_dialog_miss', 'round_result_dialog_perfect',
    'help_battle_dialog', 'btn_ready_switch', 'btn_ready_frame_loop']) animations[k] = {};
  write('ui/native-autochess/animations.json', JSON.stringify(animations));
  write('ui/native-autochess/difficulty-layouts.json', JSON.stringify({ layouts: dict(EXPECTED_UI_EXTRAS.difficultyLayouts), sprites }));
  write('ui/native-autochess/difficulty-animations.json', JSON.stringify(dict(EXPECTED_UI_EXTRAS.difficultyAnimations)));
  const selSprites = {};
  for (let i = 0; i < EXPECTED_UI_EXTRAS.selectionSpritesMin; i++) { const k = `sel_${i}`; selSprites[k] = { url: `/assets/ui/native-selection/${k}.png` }; put(`ui/native-selection/${k}.png`); }
  write('ui/native-selection/layouts.json', JSON.stringify({ layouts: dict(EXPECTED_UI_EXTRAS.selectionLayouts), sprites: selSprites }));
  const prepSprites = {};
  for (let i = 0; i < EXPECTED_UI_EXTRAS.prepareSpritesMin; i++) { const k = `prep_${i}`; prepSprites[k] = { url: `/assets/ui/prepare-native/sprites/${k}.webp` }; put(`ui/prepare-native/sprites/${k}.webp`); }
  write('ui/prepare-native/prepare-layouts.json', JSON.stringify({ layouts: dict(EXPECTED_UI_EXTRAS.prepareLayouts), sprites: prepSprites }));
  const hud = {};
  for (let i = 0; i < EXPECTED_UI_EXTRAS.battleHud; i++) { hud[`hud_${i}`] = { w: 1 }; put(`ui/battleHud/hud_${i}.png`); }
  write('ui/battleHud/manifest.json', JSON.stringify({ version: 1, count: EXPECTED_UI_EXTRAS.battleHud, sprites: hud }));
  return root;
}

const rm = (root) => fs.rmSync(root, { recursive: true, force: true });

describe('assessUiExtras: extra UI trees from extract-all.py', () => {
  test('EXPECTED_UI_EXTRAS is a frozen contract with the measured counts', () => {
    assert.ok(Object.isFrozen(EXPECTED_UI_EXTRAS));
    assert.equal(EXPECTED_UI_EXTRAS.bossPrompt, 19);
    assert.equal(EXPECTED_UI_EXTRAS.vehicleAvatars, 4);
    assert.deepEqual([...EXPECTED_UI_EXTRAS.vehicleModes], ['funny', 'normal', 'hard', 'abyss']);
    assert.equal(EXPECTED_UI_EXTRAS.fonts, 20);
    assert.equal(EXPECTED_UI_EXTRAS.fontManifest, 21);
    assert.equal(EXPECTED_UI_EXTRAS.difficultyLayouts, 3);
    assert.equal(EXPECTED_UI_EXTRAS.difficultyAnimations, 12);
    assert.equal(EXPECTED_UI_EXTRAS.selectionLayouts, 2);
    assert.equal(EXPECTED_UI_EXTRAS.prepareLayouts, 34);
    assert.equal(EXPECTED_UI_EXTRAS.battleHud, 19);
  });

  test('a complete tree passes; an empty tree names every missing tree', () => {
    const root = makeAssets();
    try {
      assert.deepEqual(assessUiExtras(root), { ok: true, missing: [] });
    } finally { rm(root); }
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-ui-extras-empty-'));
    try {
      const r = assessUiExtras(empty);
      assert.equal(r.ok, false);
      for (const k of ['boss-prompt', 'vehicle-avatar', 'fonts', 'num-font-glyphs', 'native-autochess/layouts', 'native-autochess/animations', 'difficulty-layouts', 'difficulty-animations', 'native-selection', 'prepare-native', 'battleHud']) assert.ok(r.missing.includes(k), k);
    } finally { rm(empty); }
  });

  test('empty dialog trees and empty PNGs fail even if aggregate counts are high', t => {
    const root = makeAssets();
    t.after(() => rm(root));
    const file = path.join(root, 'ui/native-autochess/layouts.json');
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    doc.layouts.round_start_dialog.children = [];
    fs.writeFileSync(file, JSON.stringify(doc));
    fs.writeFileSync(path.join(root, 'ui/native-autochess/test.png'), '');
    const report = assessUiExtras(root);
    assert.ok(report.missing.includes('layout/round_start_dialog'));
    assert.ok(report.missing.includes('native-autochess/layouts'));
  });

  test('each removed file or broken JSON makes exactly its tree fail', () => {
    const cases = [
      ['ui/native-autochess/boss-prompt/p0.png', 'boss-prompt'],
      ['ui/native-autochess/vehicle-avatar-hard.png', 'vehicle-avatar'],
      ['ui/native-autochess/fonts/manifest.json', 'fonts'],
      ['ui/native-autochess/fonts/font_3.ttf', 'fonts'],
      ['ui/native-autochess/fonts/auto_chess_num_font-48.png', 'num-font-glyphs'],
      ['ui/native-autochess/fonts/auto_chess_num_font-57.png', 'num-font-glyphs'],
      ['ui/native-autochess/layouts.json', 'native-autochess/layouts'],
      ['ui/native-autochess/animations.json', 'native-autochess/animations'],
      ['ui/native-autochess/difficulty-layouts.json', 'difficulty-layouts'],
      ['ui/native-autochess/difficulty-animations.json', 'difficulty-animations'],
      ['ui/native-selection/layouts.json', 'native-selection'],
      ['ui/native-selection/sel_0.png', 'native-selection'],
      ['ui/prepare-native/prepare-layouts.json', 'prepare-native'],
      ['ui/prepare-native/sprites/prep_0.webp', 'prepare-native'],
      ['ui/battleHud/manifest.json', 'battleHud'],
      ['ui/battleHud/hud_0.png', 'battleHud'],
    ];
    for (const [rel, tree] of cases) {
      const root = makeAssets();
      try {
        fs.rmSync(path.join(root, ...rel.split('/')));
        const r = assessUiExtras(root);
        assert.equal(r.ok, false, rel);
        assert.ok(r.missing.includes(tree), `${rel} -> ${tree} (got ${r.missing.join(', ')})`);
      } finally { rm(root); }
    }
    // broken JSON is treated like a missing file, never a throw
    for (const [rel, tree] of [['ui/native-autochess/layouts.json', 'native-autochess/layouts'], ['ui/native-autochess/fonts/manifest.json', 'fonts'], ['ui/native-autochess/vehicle-fx.json', 'vehicle-avatar'], ['ui/native-selection/layouts.json', 'native-selection'], ['ui/prepare-native/prepare-layouts.json', 'prepare-native'], ['ui/battleHud/manifest.json', 'battleHud']]) {
      const root = makeAssets();
      try {
        fs.writeFileSync(path.join(root, ...rel.split('/')), 'not json{');
        const r = assessUiExtras(root);
        assert.equal(r.ok, false, rel);
        assert.ok(r.missing.includes(tree), `${rel} -> ${tree}`);
      } finally { rm(root); }
    }
  });

  test('vehicle-fx.json needs a 64-hex sha256 and all four modes', () => {
    const root = makeAssets();
    try {
      const p = path.join(root, 'ui', 'native-autochess', 'vehicle-fx.json');
      const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
      fs.writeFileSync(p, JSON.stringify({ ...doc, sha256: 'short' }));
      assert.ok(assessUiExtras(root).missing.includes('vehicle-avatar'));
      fs.writeFileSync(p, JSON.stringify({ ...doc, modes: { funny: {}, normal: {}, hard: {} } }));
      assert.ok(assessUiExtras(root).missing.includes('vehicle-avatar'));
      fs.writeFileSync(p, JSON.stringify(doc));
      assert.equal(assessUiExtras(root).ok, true);
    } finally { rm(root); }
  });

  test('autochess_shop without main_view subtree fails assessUiExtras', () => {
    const root = makeAssets();
    try {
      const p = path.join(root, 'ui', 'native-autochess', 'layouts.json');
      const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
      doc.layouts.autochess_shop = { children: [{ name: 'main_view', children: [] }] };
      fs.writeFileSync(p, JSON.stringify(doc));
      const r = assessUiExtras(root);
      assert.equal(r.ok, false);
      assert.ok(r.missing.includes('layout/autochess_shop'));
    } finally { rm(root); }
  });
});

describe('extract-all.py: orchestrator contract (no game client needed)', { skip: !['python3', 'python'].some((b) => spawnSync(b, ['--version']).status === 0) && 'no python3' }, () => {
  const PY = ['python3', 'python'].find((b) => spawnSync(b, ['--version']).status === 0);
  const SCRIPT = path.join(ROOT, 'tools/local-extract/extract-all.py');

  test('--help lists the eight steps and the isolation flags', () => {
    const r = spawnSync(PY, ['-B', SCRIPT, '--help'], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    assert.equal(r.status, 0, r.stderr);
    for (const s of ['--assets', '--manifest', '--fx-manifest', '--report', '--skip', '--dry-run', '--plugin-art', '--game']) assert.ok(r.stdout.includes(s), s);
    for (const s of ['core', 'fx', 'assistants', 'fix', 'prepare', 'battlehud', 'dynamic', 'extras']) assert.ok(r.stdout.includes(s), s);
  });

  test('an unknown --skip step exits 2 before touching the client', () => {
    const r = spawnSync(PY, ['-B', SCRIPT, '--skip', 'nope'], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /unknown --skip step/);
  });

  test('a missing client exits 2 with the --game hint', () => {
    const r = spawnSync(PY, ['-B', SCRIPT, '--game', path.join(os.tmpdir(), 'no-such-arknights-client'), '--dry-run'], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /No Arknights install found/);
  });
});
