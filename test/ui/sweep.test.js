// S.W.E.E.P.报告 (screens/sweep.js) and the enemy codex's letter grades:
//   - factions.json `handbookLevels` is the official enemy handbook table (enemy_handbook_table levelInfoList, generated
//     by tools/build-data.mjs): ten grades E … SS, weakest first, every graded stat with a [min, max) band
//   - enemyGrade puts a value in its band (an edge belongs to the band that starts there; the attack interval runs the
//     other way); no value or no table reads '—'
//   - the codex lists one enemy per 图鉴 number and no summon-only enemy; a leader's keys are the leader, then its escorts
//   - the report is read-only and a full-screen Modal (focus trap, Esc, focus restored); the lobby opens it

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const factions = JSON.parse(read('data/factions.json'));
const enemies = JSON.parse(read('data/enemies.json'));

const { enemyGrade, codexEnemies, bossEnemyKeys } = await import('../../public/js/screens/sweep.js');

const LEVELS = factions.handbookLevels;
const STATS = ['maxHp', 'atk', 'def', 'res', 'moveSpeed', 'interval', 'elementRes', 'elementDmgRes'];

test('handbookLevels: the official ten grades, weakest first, each stat a [min, max) band that meets the next', () => {
  assert.deepEqual(LEVELS.map((l) => l.level), ['E', 'D', 'C', 'B', 'B+', 'A', 'A+', 'S', 'S+', 'SS']);
  for (const l of LEVELS) for (const k of STATS) assert.ok(Array.isArray(l[k]) && l[k].length === 2, `${l.level} ${k}`);
  for (const k of STATS) {
    const bands = LEVELS.map((l) => l[k]);
    if (k === 'interval') {
      // shorter is stronger: SS starts at 0, E is open-ended
      assert.equal(bands.at(-1)[0], 0);
      assert.equal(bands[0][1], null);
      for (let i = 1; i < bands.length; i++) assert.equal(bands[i][1], bands[i - 1][0], `${k} ${LEVELS[i].level}`);
    } else {
      assert.equal(bands[0][0], 0);
      assert.equal(bands.at(-1)[1], null);
      for (let i = 1; i < bands.length; i++) assert.equal(bands[i][0], bands[i - 1][1], `${k} ${LEVELS[i].level}`);
    }
  }
  // spot checks against the table (enemy_handbook_table.json levelInfoList)
  assert.deepEqual(LEVELS.find((l) => l.level === 'B').maxHp, [5000, 8000]);
  assert.deepEqual(LEVELS.find((l) => l.level === 'A+').def, [1200, 2000]);
  assert.deepEqual(LEVELS.find((l) => l.level === 'S+').interval, [0.5, 0.8]);
});

test('enemyGrade: the band a value falls in; an edge starts the next band; the interval runs the other way', () => {
  assert.equal(enemyGrade('maxHp', 999, LEVELS), 'E');
  assert.equal(enemyGrade('maxHp', 1000, LEVELS), 'D');
  assert.equal(enemyGrade('maxHp', 7999, LEVELS), 'B');
  assert.equal(enemyGrade('maxHp', 500000, LEVELS), 'SS');
  assert.equal(enemyGrade('atk', 0, LEVELS), 'E');
  assert.equal(enemyGrade('res', 50, LEVELS), 'A');
  assert.equal(enemyGrade('moveSpeed', 1.9, LEVELS), 'S+');
  assert.equal(enemyGrade('interval', 0.4, LEVELS), 'SS');
  assert.equal(enemyGrade('interval', 1.7, LEVELS), 'B+');
  assert.equal(enemyGrade('interval', 9, LEVELS), 'E');
  assert.equal(enemyGrade('atk', null, LEVELS), '—', 'never attacks');
  assert.equal(enemyGrade('moveSpeed', undefined, LEVELS), '—');
  assert.equal(enemyGrade('atk', -5, LEVELS), '—', 'in no band');
  assert.equal(enemyGrade('atk', 300, undefined), '—', 'no table loaded');
  assert.equal(enemyGrade('nope', 300, LEVELS), '—');
});

test('enemyGrade grades every codex enemy\'s numbers (no gaps in the table)', () => {
  for (const e of codexEnemies(Object.values(enemies))) {
    for (const k of ['maxHp', 'atk', 'def', 'res', 'elementRes', 'elementDmgRes']) {
      const v = e.stats?.[k] ?? 0;
      assert.notEqual(enemyGrade(k, v, LEVELS), '—', `${e.key} ${k}=${v}`);
    }
  }
});

test('codexEnemies: one per 图鉴 number, no summon-only enemy, by number; bossEnemyKeys: the leader, then its escorts', () => {
  const list = codexEnemies(Object.values(enemies));
  assert.ok(list.length > 50);
  assert.ok(list.every((e) => !e.tokenOnly));
  const ids = list.map((e) => (e.handbookIndex ? `${e.handbookIndex}|${e.name}` : e.key));
  assert.equal(new Set(ids).size, ids.length);
  const boss = { enemyKey: 'a', escortsByTemplate: { t1: [{ key: 'b' }, { key: 'a' }], t2: [{ key: 'c' }, null] } };
  assert.deepEqual(bossEnemyKeys(boss), ['a', 'b', 'c']);
  assert.deepEqual(bossEnemyKeys(null), []);
});

test('the report is read-only and a full-screen Modal; the lobby opens it (source contract)', () => {
  const src = read('public/js/screens/sweep.js');
  // The report's container class is `sw`, and it HAS to be: both official-art layers key every rule on
  // `.sw.sw--progressive.sw--regulation20261110 …` (report-reference.css, regulation-reports20261110.css). An earlier
  // pass moved the container to `swp` to dodge components.css's 44×24 switch button, which shares the name; commit
  // 82538cb75 moved it back and scoped the switch rule to its own control, so the art layers match again. What still
  // matters — and what this test now guards — is that `.sw` is never the container's ONLY class (a bare `sw` would be
  // the switch), and that sweep.css sizes the container it actually names.
  assert.match(src, /<\$\{Modal\} open=\$\{true\} onClose=\$\{onClose\} leaving=\$\{leaving\} class="sweep sw sw--progressive sw--regulation20261110"/,
    'the report root carries the art layers\' sw root beside its own modifiers');
  assert.match(src, /<\$\{Modal\} open=\$\{true\} onClose=\$\{onClose\} class="sw-codex sw-codex--progressive"/);
  assert.doesNotMatch(src, /<\$\{Modal\} open=\$\{true\} onClose=\$\{onClose\} class="sw"/, 'never the bare switch class');
  // Read-only means the report itself writes nothing: the only savePref is the remembered tab, and nothing goes through
  // the network or a room. openLoadout is its 「前往物资调配处查看」 button — it closes the report and opens the (read-only
  // for this screen) 干员调配 overlay, which is a navigation, not a write (sweep.js:246, already in HEAD).
  assert.doesNotMatch(src, /savePref\((?!TAB_PREF)|\bnet\.|\broom\./, 'nothing but the remembered tab is written');
  assert.doesNotMatch(src, /\bnet\.(send|create|join|emit)|room\.(create|join|leave)/, 'no network or room mutator');
  assert.doesNotMatch(src, /name="box"|name="dice"/, 'only icons of the project\'s set');
  const lobby = read('public/js/screens/lobby.js');
  assert.match(lobby, /import \{ SweepReport \} from '\.\/sweep\.js';/);
  // the report is mounted while its leave animation runs (sweepLeave.show), so closing it can fade out instead of
  // vanishing; the callback is still the lobby's own setSweepOpen(false)
  assert.match(lobby, /\$\{sweepLeave\.show \? html`<\$\{SweepReport\} onClose=\$\{\(\) => setSweepOpen\(false\)\} leaving=\$\{sweepLeave\.leaving\} \/>` : null\}/);
  assert.match(read('public/index.html'), /<link rel="stylesheet" href="\/css\/screens\/sweep\.css\?v=[^"]+" \/>/, 'sweep.css is loaded (cache-busted)');
  // both sides must agree: the JS container class and the CSS rules that size it
  const css = read('public/css/screens/sweep.css');
  assert.match(css, /\.modal__box\.sweep, \.modal__box\.sw-codex \{ position: fixed; inset: 0;/);
  assert.match(css, /^\.sweep > \.modal__body, \.sw-codex > \.modal__body \{/m);
  assert.doesNotMatch(css, /^\.sw \{/m, 'the report must not restyle the switch button');
  assert.doesNotMatch(css, /^\.modal__box\.sw, /m, 'nor size the switch as its container');
});
