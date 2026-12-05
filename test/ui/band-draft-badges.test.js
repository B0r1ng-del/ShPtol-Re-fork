// PR #828 review (must-fix F2): the strategy wall's orange corner badge follows the official bands victorCount — the
// stats page's own rule, ui/stats.js strategyBadgeIds (3 clears for all 40 strategies) — not a single local win; the
// detail pane's 已通过模拟 N 次 keeps counting every win. screens/bandDraft.js draftRecords, read after the screen is up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

const { buildRecord } = await import('../../public/js/ui/stats.js');
const { draftRecords } = await import('../../public/js/screens/bandDraft.js');

const BANDS = JSON.parse(read('data/bands.json'));

function record(seed, { bandId = 'band_amiya', victory = true, difficulty = 'HARD', modeId = 'mode_multi_hard' } = {}) {
  return buildRecord({ seed, victory, roundsPassed: 14, difficulty, modeId, hiddenReached: false, hiddenCleared: false,
    players: [{ playerId: 'self', bandId, victory, alive: victory, roundsPassed: 14, stats: {} }],
  }, { myId: 'self', now: seed + 1 });
}

test('every strategy needs 3 clears for its badge (data/bands.json victorCount, from activity_table)', () => {
  const list = Object.values(BANDS);
  // 40 条官方策略 + 5 条自制策略（东国 / 乌萨斯，build-data 给它们写了 iconChar —— 官方没有对应 bandicon）。
  // 自制行同样来自 bandDataListDict，victorCount 也是 3，所以断言按总数走，官方那 40 条单独数一遍。
  assert.equal(list.length, 45);
  assert.equal(list.filter((b) => b.iconChar).length, 5, 'the 5 self-made strategies carry iconChar');
  assert.equal(list.filter((b) => !b.iconChar).length, 40, 'the 40 official strategies');
  assert.ok(list.every((b) => b.victorCount === 3), 'victorCount 3 for all 45');
});

test('draftRecords: one win counts (已通过模拟 1 次) but gives no badge; the third clear does; training and quits never do', () => {
  const one = draftRecords([record(1)], BANDS);
  assert.deepEqual(one.won, { band_amiya: 1 });
  assert.deepEqual([...one.badges], [], 'a single local win is not the badge');
  const two = draftRecords([record(1), record(2), record(3, { difficulty: 'TRAINING', modeId: 'mode_training_1' }), { ...record(4), end: 'quit' }], BANDS);
  assert.deepEqual([...two.badges], [], 'training and a quit run are no clears');
  const three = draftRecords([record(1), record(2), record(5)], BANDS);
  assert.deepEqual(three.won, { band_amiya: 3 });
  assert.deepEqual([...three.badges], ['band_amiya']);
  const lost = draftRecords([record(1), record(2), record(6, { victory: false })], BANDS);
  assert.deepEqual([...lost.badges], [], 'a lost run is no clear');
  assert.deepEqual(draftRecords([], BANDS), { won: {}, badges: new Set(), trophies: 0 });
});

test('the wall gates the badge on draftRecords().badges with the official sprite; the records are read after mount', () => {
  const src = read('public/js/screens/bandDraft.js');
  assert.match(src, /const badged = local\.badges\.has\(b\.bandId\);/);
  assert.match(src, /\$\{badged \? html`<span class="prep-band-tile__badge" data-testid="band-badge"/);
  assert.match(src, /<\$\{Sprite\} k="statistics\/strategyBadge" class="prep-band-tile__badge-art"/);
  assert.doesNotMatch(src, /dband__medal/, 'no badge after one win');
  // the detail pane's count stays plain text
  assert.match(src, /local\.won\[band\.bandId\] \? html`<p class="prep-band-detail__clear">\$\{t\('已通过模拟\{n\}次'/);
  // not parsed while the screen mounts (the stats store can be large): an idle callback after it is up
  assert.match(src, /const \[local, setLocal\] = useState\(NO_RECORDS\);/);
  assert.match(src, /setLocal\(draftRecords\(peekStatsRecords\(\), data\.get\('bands'\)\)\)/);
  assert.ok(JSON.parse(read('data/assets.json')).ui['statistics/strategyBadge'], 'the official badge sprite is in the asset list');
  const css = read('public/css/screens/prepare-native.css');
  assert.match(css, /\.prep-band-tile__badge \{/, 'the corner badge is placed by the native sheet');
  assert.match(css, /\.prep-band-detail__clear \{/, 'the count is styled there too');
  // the old non-native classes are gone from both sides
  assert.doesNotMatch(css, /\.dband__badge/, 'no leftover of the old wall');
});

test('the order rows\' name cards wear the doctor\'s outfit (B6, docs/SKINS.md): ui/namecards.js NameCardLayer on one\'s own row', () => {
  const src = read('public/js/screens/bandDraft.js');
  // 决策顺序改成原生 prep-pcard 后，头像由 <PlayerAvatar> 画，名片底图由 NameCardLayer 铺在卡片底层：
  // seatArtSrc / chessPortraitUrl 那套只属于房间座位卡与旧的 .dorder 列表，这里改钉当前的挂载点。
  assert.match(src, /import \{ NameCardLayer, namecardOf \} from '\.\.\/ui\/namecards\.js';/);
  assert.match(src, /const myBg = useStore\(\(s\) => s\.bg, Object\.is, cardStore\);/);
  assert.match(src, /const myHasCard = !!namecardOf\(myBg\);/);
  assert.match(src, /myHasCard && isSelf \? html`<\$\{NameCardLayer\} card=\$\{myBg\} y=\$\{myBgY\} \/>` : null/);
  assert.match(src, /class=\$\{cx\('prep-pcard', myHasCard && isSelf && 'has-nc'/);
  assert.match(read('docs/SKINS.md'), /strategy draft's name cards/);
});
