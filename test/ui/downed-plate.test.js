// 「协议已失效」 (ui/downedPlate.js + ui/nativeAutocheUi.js NativeDownedPlate): the prefab that draws it,
// the semantics that decide when it opens, and the stylesheet's remaining container rules.
// In a browser: test/ui/downed-plate.e2e.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const D = await import('../../public/js/ui/downedPlate.js');

const pub = (others) => ({ players: [{ playerId: 'me', alive: false }, ...others] });

test('downedDue: the own alive turning false with a teammate still in; not a reload, a spectator seat or the team\'s end', () => {
  const mate = [{ playerId: 'b', alive: true }];
  assert.equal(D.downedDue({ was: true, alive: false, spectator: false, pub: pub(mate), myId: 'me' }), true);
  assert.equal(D.downedDue({ was: undefined, alive: false, spectator: false, pub: pub(mate), myId: 'me' }), false, 'a reload that finds me out');
  assert.equal(D.downedDue({ was: false, alive: false, spectator: false, pub: pub(mate), myId: 'me' }), false, 'already out');
  assert.equal(D.downedDue({ was: true, alive: true, spectator: false, pub: pub(mate), myId: 'me' }), false);
  assert.equal(D.downedDue({ was: true, alive: false, spectator: true, pub: pub(mate), myId: 'me' }), false, 'a spectator seat');
  assert.equal(D.downedDue({ was: true, alive: false, spectator: false, pub: pub([{ playerId: 'b', alive: false }]), myId: 'me' }), false, 'nobody left: the match ends');
});

test('第 184 轮批次 1: the face is the official icon_04 sprite, so the hand-drawn pixel face is gone', () => {
  // 原版 icon_1_mask 下就有 icon_04 的「X 眼」脸，画一套 PIX 出来是仿件
  assert.equal(D.PIX, undefined, 'PIX 像素脸已删除');
  assert.equal(D.pixPath, undefined, 'pixPath 已删除');
  // 注释会点名 PIX 说明它去哪了 —— 判据只看真正的代码正文
  const code = read('public/js/ui/downedPlate.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(code, /PIX|pixPath|PixFace|svg/, '代码里不许再画像素脸');
});

test('the panel is the prefab, not the project Modal: NativeDownedPlate over self_dead_dialog', () => {
  const js = read('public/js/ui/downedPlate.js');
  const nat = read('public/js/ui/nativeAutocheUi.js');
  assert.match(js, /NativeDownedPlate/, '走原版 prefab 组件');
  assert.doesNotMatch(js, /<\$\{Modal\}/, '不再用项目 Modal');
  assert.doesNotMatch(js, /uiUrl|settle\/settlemen_personal_fail/, '不再拼那张地图底图');
  assert.match(nat, /m\.layouts\.self_dead_dialog/, '组件读 self_dead_dialog');
  assert.equal(D.downedArtReady(), false, 'in Node (no fetch) it never turns ready');
});

test('screens/game.js: the dialog once the own alive turns false from real data; 离开模拟 opens the exit dialog', () => {
  const g = read('public/js/screens/game.js');
  assert.match(g, /if \(!spectator && !priv && !meP\) return;/);
  assert.match(g, /if \(downedArtReady\(\) && downedDue\(\{ was, alive, spectator, pub, myId \}\)\) setDowned\(true\);/);
  assert.match(g, /<\$\{DownedPlate\} open=\$\{downed\} onWatch=\$\{\(\) => setDowned\(false\)\} onLeave=\$\{\(\) => \{ setDowned\(false\); setExitOpen\(true\); \}\} \/>/);
});

test('the stylesheet keeps only container semantics — every hand-drawn piece is gone', () => {
  const css = read('public/css/screens/game.css');
  const block = css.slice(css.indexOf('/* 协议已失效'));
  const stop = block.indexOf('/* ---- 进场');
  // 注释里会点名那些已删除的类（说明它们去哪了），判据必须只看真正的规则正文。
  const rules = (stop > 0 ? block.slice(0, stop) : block).replace(/\/\*[\s\S]*?\*\//g, '');
  // 手绘仿件的每一件都不许回来
  for (const dead of ['.downm__panel', '.downm__x', '.downm__face', '.downm__title', '.downm__sub', '.downm__btn', '.downm__map', '.modal.downm-veil']) {
    assert.ok(!rules.includes(dead), dead + ' 已删除');
  }
  for (const kf of ['@keyframes downm-shake', '@keyframes downm-in']) {
    assert.ok(!css.includes(kf), kf + ' 已删除');
  }
  // 留下的必须只是容器 + 缩放舞台
  assert.match(rules, /\.downm-root \{/, '容器语义保留');
  assert.match(rules, /\.downm-root \.native-downed \{/, '面板铺满视口');
  assert.doesNotMatch(rules, /!important|:has\(/);
});
