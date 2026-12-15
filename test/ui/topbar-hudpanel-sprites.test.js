
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 第 187 轮：顶栏素材全量改取 hudPanel 版（用户 2026-12-03 原话：
// 「不止要改放大镜，我项目里的顶栏和 hudPanel 里很多素材雷同，都替换成 hudPanel 的」）。
//
// 查证（逐张解码像素比对，不是猜）：
//   packet 引用 47 张贴图，43 张在 assets/ui/hudPanel/ 有同基名对应图；
//   42 张尺寸完全相同（battle_repeatline 差 1px），形状/配色一致、只有抗锯齿边缘差异
//   ⇒ 同一套官方美术的两个提取批次。hudPanel 版合计 96191B vs packet 版 90958B，37/43 张更饱满。
//   剩下 4 张换不了：2 张 img_uifx_* 特效图（packet 自带）、2 张放大镜（由 MAG_SPRITES 三态接管）。

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const NATIVE_TOPBAR = read('public/js/ui/adapters/nativeTopBar.js');

test('hudPanel 替换表覆盖 packet 的 43 个贴图基名', () => {
  assert.match(NATIVE_TOPBAR, /const HUD_PANEL_URL = \{/, 'the mapping table exists');
  assert.match(NATIVE_TOPBAR, /const HUD_PANEL_DIR = '\/assets\/ui\/hudPanel\/';/);
  const start = NATIVE_TOPBAR.indexOf('const HUD_PANEL_URL = {');
  const body = NATIVE_TOPBAR.slice(start, NATIVE_TOPBAR.indexOf('\n};', start));
  const total = (body.match(/^\s+[a-z0-9_]+:/gm) || []).length;
  const hudPanelRows = (body.match(/HUD_PANEL_DIR \+ '/g) || []).length;
  assert.equal(total, 43, 'exactly the 43 swappable bases, no more no less');
  assert.equal(hudPanelRows, 42, '42 hudPanel sprites plus frame_mid_boss boss-prompt override');
  assert.match(body, /frame_mid_boss:\s*'\/assets\/ui\/native-autochess\/boss-prompt\/hud-frame_mid_boss\.png'/);
});

test('替换只换 url，几何一律保留 packet 原值', () => {
  // ★ 放大镜那轮踩过的坑：换图时连带改 w/h/left/top，导致两个按钮叠到同一点。
  //   这里钉死：hudPanelSprite 只改 url，不动任何几何字段。
  assert.match(NATIVE_TOPBAR, /return next \? \{ \.\.\.sprite, url: next \} : sprite;/,
    'only the url is replaced; w/h/border survive');
});

test('推不出基名时原样返回，不猜', () => {
  assert.match(NATIVE_TOPBAR, /if \(!base \|\| base === file\.replace/, 'no-hash guard');
});

test('放大镜那对细白角括号框在（bg_check_btn 是括号，不是底板）', () => {
  // ★★ 第 188 轮纠正了第 187 轮的误判：bg_check_btn 这张图**不是「圆角底板」**，
  //   它本身就是左右两个细白角括号 `[ ]`（81x44，中间镂空）。
  //   第 187 轮把它当底板、铺进被缩成 35x29 的图标盒 ⇒ 括号被挤扁后藏在图标背后，
  //   所以用户看到「原版有细白线框、我的没有」。
  assert.match(NATIVE_TOPBAR, /export const MAG_PLATE = \{ url: MAG_DIR \+ 'bg_check_btn/,
    'the bracket sprite is declared');
  assert.match(NATIVE_TOPBAR, /style\.width = MAG_PLATE\.w \+ 'px'/,
    'the box takes the bracket size, not the icon size');
  assert.match(NATIVE_TOPBAR, /backgroundSize = magSprite\.w \+ 'px ' \+ magSprite\.h \+ 'px, 100% 100%'/,
    'icon at its own size, bracket stretched to the box');
});

test('放大镜不许自己重算 left/top（那会丢掉 packet 的 -6 位移）', () => {
  // ★★ 「位置还偏了」的真因：imageStyle 已按 packet 算好 left/top，img_normal 是 pos(0,-6)，
  //   那个 -6 是 Unity y-up 的向下 6px。第 187 轮用 calc(50% - h/2) 重算 ⇒ 把 -6 丢了 ⇒ 下移 6px。
  //   ⇒ 只能用负 margin 向外扩，中心点必须由 packet 决定。
  assert.doesNotMatch(NATIVE_TOPBAR, /style\.left = 'calc\(50% - ' \+ \(boxW \/ 2\)/,
    'never recompute left; the packet rect owns the position');
  assert.match(NATIVE_TOPBAR, /style\.marginLeft = -padX \+ 'px'/,
    'expand outward with negative margin instead');
  assert.match(NATIVE_TOPBAR, /const padX = Math\.max\(0, \(MAG_PLATE\.w - srcW\) \/ 2\)/,
    'padding derived from the packet rect, not hardcoded');
});

test('没有 override 时也走双层画法（默认态也要底板）', () => {
  assert.match(NATIVE_TOPBAR, /\|\| \(magOwner === 'player' \? 'player-normal' : 'enemy-normal'\)/,
    'defaults to the normal-state icon so the plate layer still applies');
});
