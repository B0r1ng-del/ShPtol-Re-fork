import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('第 184 轮批次 1 项 4: equipReplace.js 改用 NativeEquipReplace，手绘 .modal__box.eqr 已删除', () => {
  const nat = read('public/js/ui/nativeAutocheUi.js');
  assert.match(nat, /export function NativeEquipReplace/);
  assert.match(nat, /m\.layouts\.equip_replace_dialog/);
  const eqr = read('public/js/ui/equipReplace.js');
  assert.match(eqr, /NativeEquipReplace/);
  assert.doesNotMatch(eqr, /localAsset\('ui\/battle'/);
  const css = stripCssComments(read('public/css/screens/game-panels.css'));
  assert.doesNotMatch(css, /\.modal__box\.eqr/);
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'game-panels.css 括号平衡');
});

test('第 184 轮批次 1 项 5/6 已回退：盟约弹层不再挂原版底板/头像框（用户 2026-12-03 要求回退）', () => {
  // 用户当轮原话（逐字）：「回退"盟约详情弹层 + 卡片头像"」
  // ★ 反向守卫：这一项已经按用户要求撤销，不许被后人「顺手」加回来。
  const bs = read('public/js/ui/bondStrip.js');
  assert.doesNotMatch(bs, /NativeBondDetailBackdrop/);
  assert.doesNotMatch(bs, /NativeCardAvatar/);
  // 成员格回到朴素的 UnitThumb 直出（不再套 49×49 官方头像框）
  assert.ok(bs.includes('<' + '$' + '{UnitThumb} kind="chess" id=' + '$' + '{mb.id}'), 'members render the plain thumbnail again');
  const css = stripCssComments(read('public/css/screens/game-panels.css'));
  assert.doesNotMatch(css, /.native-card-avatar/);
  assert.equal((css.match(/{/g) || []).length, (css.match(/}/g) || []).length, 'game-panels.css 括号平衡');
});

test('第 184 轮批次 1 项 7/8: shopBar.js 接入 NativeBottomTipsBg 与 NativeShopBondItem', () => {
  const nat = read('public/js/ui/nativeAutocheUi.js');
  assert.match(nat, /export function NativeBottomTipsBg/);
  assert.match(nat, /export function NativeShopBondItem/);
  const sb = read('public/js/ui/shopBar.js');
  assert.match(sb, /NativeBottomTipsBg/);
  assert.match(sb, /NativeShopBondItem/);
  const css = stripCssComments(read('public/css/screens/game-shop.css'));
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'game-shop.css 括号平衡');
});
