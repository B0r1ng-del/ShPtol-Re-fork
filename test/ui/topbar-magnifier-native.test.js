
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 第 185 轮：顶栏两个放大镜改用原版 hudPanel 的完整三态（用户 2026-12-03 原话：
// 「dev 里的 hudPanel 能替换掉很多顶栏的自制素材，就好比放大镜有了点击和回退两种效果」）。
//
// 为什么会有这一轮：packet（ac_n_initial.json）只导出了默认态那张 ——
// btn_check_player 只有 img_normal，btn_check_enemy 只有 img_normal；
// img_grey / img_back / bg 三个子节点根本没导。所以原生画布上的放大镜是一张静态图，
// 点开不换态、进了面板也没有返回箭头，只能靠 hud.js 那套本地 DOM 兜底。
// 原版 prefab（autochess_hud_panel）四态是齐的，图也都在 native-autochess/ 里。

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const NATIVE_TOPBAR = read('public/js/ui/adapters/nativeTopBar.js');
const HUD = read('public/js/ui/hud.js');

test('放大镜三态贴图取自原版 native-autochess（不是自制素材）', () => {
  assert.match(NATIVE_TOPBAR, /export const MAG_SPRITES = \{/,
    'the state table exists');
  for (const key of ['player-normal', 'player-unfold', 'player-back', 'enemy-normal', 'enemy-unfold']) {
    assert.ok(NATIVE_TOPBAR.includes("'" + key + "'"), 'state key ' + key + ' is declared');
  }
  // 五张图都必须指向 native-autochess 目录（原版 prefab 的提取物），不许指向自制素材目录
  assert.match(NATIVE_TOPBAR, /const MAG_DIR = '\/assets\/ui\/native-autochess\/';/);
  assert.doesNotMatch(NATIVE_TOPBAR, /MAG_DIR\s*=\s*'\/assets\/ui\/battle/,
    'never fall back to the hand-drawn sprite dir');
});

test('态图贴在图标子节点上，不覆盖 90x55 命中容器', () => {
  // ★ 实测踩到的坑：第一版把态图贴在 btn_check_player 容器上，连容器的 left/top
  //   一起覆盖掉 ⇒ 左右两个放大镜叠到同一点（l.x=582.5 / r.x=569.5）。
  //   正确受力点是容器里那张 img_normal。
  assert.match(NATIVE_TOPBAR, /const magOwner = parentName === 'btn_check_player'/);
  assert.match(NATIVE_TOPBAR, /n\.name === 'img_normal'/,
    'the state swap targets the img_normal child');
  assert.doesNotMatch(NATIVE_TOPBAR, /n\.name === 'btn_check_player' \? \(magOverride/,
    'the container itself must not be restyled');
});

test('状态判据只有一份：hud.checkButtons() 的 sprite 名翻译成态键', () => {
  // hud.js 早就把 pen / infoOpen / penAvail 算成了三态贴图名（checkButtons）。
  // 原生路径直接翻译那张表，不重复一遍判断 —— 两条路径将来才不会判据漂移。
  assert.match(HUD, /const spriteToState = \{/);
  assert.match(HUD, /btn_check_player_back: 'player-back'/);
  assert.match(HUD, /btn_check_enemy_unfold: 'enemy-unfold'/);
  assert.match(HUD, /magnifier=\$\{magnifierState\}/,
    'the state is handed to NativeTopBar');
  // 判据不许在 hud 里再写一遍
  assert.doesNotMatch(HUD, /magnifier:\s*pen\s*\?/,
    'no second copy of the pen judgement');
});

test('NativeTopBar 把 magnifier 一路传到根节点渲染', () => {
  assert.match(NATIVE_TOPBAR, /capSlot = null, magnifier = null \}/,
    'the prop exists on NativeTopBar');
  assert.match(NATIVE_TOPBAR, /function renderNode\(packet, id, patches, keyPrefix, inFlex = false, onNodeClick = null, fxSeq = 0, capSlot = null, parentName = '', magOverride = null\)/,
    'renderNode accepts the override');
  assert.match(NATIVE_TOPBAR, /n\.name, magOverride\)/,
    'and passes it down the tree');
  assert.match(NATIVE_TOPBAR, /'', magnifier\)\}/,
    'the root call feeds it in');
});
