import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// 第 184 轮：商店 LEVEL 卡的三态改为原版 prefab（group_max / group_disable / group_normal）。
// 这条守卫钉住「三态各自选对子树」与「手绘外观不许长回来」两个契约。

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const NATIVE = read('public/js/ui/nativeAutocheUi.js');
const BAR = read('public/js/ui/shopBar.js');
const SHOP_CSS = read('public/css/battle-shop-ui/20261030-r1/battle-shop.css');
const GAME_SHOP_CSS = read('public/css/screens/game-shop.css');

test('LV 卡三态取自原版 prefab 的三个 group_* 子树', () => {
  assert.match(NATIVE, /const sourceKey=max\?'group_max':reason\?'group_disable':'group_normal';/,
    'the state picks the matching original subtree');
  assert.match(NATIVE, /nativeFind\(m\.layouts\.autochess_shop,'\/group_upgrade\/'\+sourceKey\)/,
    'and looks it up under group_upgrade');
});

test('group_max / group_disable 各自驱动自己的节点名', () => {
  // 原版 group_max 只有 bg + text_num + text_tip；group_disable 只有 bg + text_level + text_tip + hotspot。
  assert.match(NATIVE, /sourceKey==='group_max'/, 'max branch exists');
  assert.match(NATIVE, /sourceKey==='group_disable'/, 'disable branch exists');
  assert.match(NATIVE, /n\.name==='text_num'\)return\{content:digits\}/, 'max writes the numeral into text_num');
  assert.match(NATIVE, /n\.name==='text_level'\)return\{content:digits\}/, 'disable writes the numeral into text_level');
});

test('禁买原因真的传进了 NativeShopUpgrade', () => {
  // 用 includes 而不是正则：JSX 里满是 ${ 与尖括号，写进正则就是一堆转义地雷。
  assert.ok(BAR.includes('NativeShopUpgrade} level=${lv} max=${max} armed=${armed} reason=${reason} />'),
    'LevelCard hands shopBlockReason() down; without it group_disable is unreachable');
  assert.ok(BAR.includes('function LevelCard({ shop, reason, armed = false, onTap, onDisarm })'),
    'and LevelCard still receives it');
});

test('LEVEL 卡不再用手绘渐变/四角边框冒充三态', () => {
  for (const css of [SHOP_CSS, GAME_SHOP_CSS]) {
    assert.doesNotMatch(css, /\.lvcard\.is-max\s*\{[^}]*background:/, 'is-max must not paint its own background');
    assert.doesNotMatch(css, /\.lvcard\.is-disabled\s*\{[^}]*background:/, 'is-disabled must not paint its own background');
    assert.doesNotMatch(css, /\.lvcard\.is-armed\s*\{[^}]*background:/, 'is-armed must not paint its own gold plate');
    assert.doesNotMatch(css, /\.lvcard__frame\s*\{/, 'the hand-drawn frame is gone (the prefab carries it)');
  }
});

test('状态差别靠原版贴图本身，不靠二次 CSS 降饱和', () => {
  // 实测：upgrade_max rgb(29,52,51) sat .451；upgrade_disable rgb(73,73,74) sat .017 —— 图已经区分开了。
  assert.doesNotMatch(SHOP_CSS, /\.lvcard\.is-max \.lvcard__native\{filter:/, 'no double-fade on max');
  assert.doesNotMatch(SHOP_CSS, /\.lvcard\.is-disabled \.lvcard__native\{filter:/, 'no double-fade on disable');
});

test('layouts.json 真带着这两张贴图（否则三态会静默退化成同一张）', () => {
  const m = JSON.parse(read('public/assets/ui/native-autochess/layouts.json'));
  const up = Object.keys(m.sprites).filter((k) => /^upgrade_/.test(k));
  assert.deepEqual(up.sort(), ['upgrade_disable_471695275562259107', 'upgrade_max_-1129986631095555855']);
  assert.deepEqual(m.sprites['upgrade_max_-1129986631095555855'].size, [111, 175]);
  assert.deepEqual(m.sprites['upgrade_disable_471695275562259107'].size, [111, 175]);
});

test('layouts.json 真带着这三个 group 子树', () => {
  const m = JSON.parse(read('public/assets/ui/native-autochess/layouts.json'));
  const paths = [];
  const walk = (n) => { paths.push(n.path); for (const c of n.children || []) walk(c); };
  walk(m.layouts.autochess_shop);
  for (const key of ['group_normal', 'group_max', 'group_disable']) {
    assert.ok(paths.some((p) => p.endsWith('/group_upgrade/' + key)), key + ' must exist in the prefab');
  }
});
