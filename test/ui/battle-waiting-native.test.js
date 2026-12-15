import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('第 184 轮批次 1 项 3: NativeBattleWaiting 走 battle_waiting_dialog + battle_waiting_loop_anim', () => {
  const src = read('public/js/ui/nativeAutocheUi.js');
  const start = src.indexOf('export function NativeBattleWaiting');
  assert.ok(start > 0, 'NativeBattleWaiting 已导出');
  const body = src.slice(start, start + 1100);
  assert.match(body, /m\.layouts\.battle_waiting_dialog/, '读取原版 battle_waiting_dialog 布局');
  assert.match(body, /useNativeAnimation\('waiting','battle_waiting_loop_anim',true\)/, '接入原版沙漏循环动画');
  assert.match(body, /n\.name==='text_continue'/, '绑定主标题 text_continue');
  assert.match(body, /n\.name==='text_waiting'/, '绑定副标题 text_waiting');
  assert.match(body, /BOX_H=140/, '外盒高度收紧为实体底板高度，避免撑开 ProgressList 间距');
});

test('combatHud.js 在 myDone 时挂载 NativeBattleWaiting，不再手绘沙漏胶囊', () => {
  const src = read('public/js/ui/combatHud.js');
  assert.match(src, /import \{ NativeBattleWaiting \} from '\.\/nativeAutocheUi\.js';/);
  const matches = src.match(/<div class="chud__wait" role="status"><\$\{NativeBattleWaiting\}/g) || [];
  assert.equal(matches.length, 2, 'legacy 与 client 两条路径均已改用 NativeBattleWaiting');
  assert.doesNotMatch(src, /name="hourglass"/, '手绘 hourglass 图标已删除');
});

test('game.css .chud__wait 仅保留容器居中语义，不再手绘边框', () => {
  const css = stripCssComments(read('public/css/screens/game.css'));
  const m = css.match(/\.chud__wait\s*\{[^}]*\}/);
  assert.ok(m, '.chud__wait 规则存在');
  assert.doesNotMatch(m[0], /border-color|background/, '.chud__wait 不再手绘边框或底色');
  const open = (css.match(/\{/g) || []).length;
  const close = (css.match(/\}/g) || []).length;
  assert.equal(open, close, 'game.css 括号平衡');
});

test('第 129 轮: battle_waiting_loop_anim 的 animations 必须带 loop:true（否则只播一次）', () => {
  // 用户图二标注 1：「动画只会播放一次，改成循环播放」。
  // useNativeAnimation('waiting','battle_waiting_loop_anim',true) 只让**外层定时器**继续跑；
  // 真正把 time 折回 clip 内部的判据在 nativeUiAnimation.js:241
  //   at = loop && duration > 0 ? time % duration : time
  // 而 animations 数组项缺 loop:true 时解构默认 false ⇒ at 一直增大、过了 duration 就停在末帧。
  const src = read('public/js/ui/nativeAutocheUi.js');
  const start = src.indexOf('export function NativeBattleWaiting');
  assert.ok(start > 0);
  const body = src.slice(start, start + 1100);
  const line = body.split('\n').find((l) => l.includes('battle_waiting_loop_anim?')) || '';
  assert.ok(line, '找到 animations 定义行');
  assert.match(line, /loop:\s*true/, 'animations 项必须带 loop:true，循环才真正生效');
});

test('nativeUiAnimation.nativeAnimatedNode 的 loop 解构默认值是 false（固定本次判据）', () => {
  const src = read('public/js/ui/nativeUiAnimation.js');
  assert.match(src, /for \(const \{ clip, time, root, loop = false \} of animations \|\| \[\]\)/, 'loop 默认 false 是缺省不循环的原因');
  assert.match(src, /loop && duration > 0 && Number\.isFinite\(time\) \? time % duration : time/, '循环靠 time % duration 折回');
});
