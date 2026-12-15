// 局内阶段交接动画：**已全部删除**（第 183 轮）。
//
// 用户原话：「还是残留有旧版本的，先统一工作线，把所有阶段交接动画都删除，话说你理解交接动画是哪些吗」
//
// 本文件是「删掉的东西不许长回来」的**反向守卫**。它守两批：
//   ① 第 181 轮删的：协议启动 ProtocolBoot / 首领交接板 FinalAssaultPlate+HiddenCorePlate / PhaseBanner overlay /
//      胶囊过场 capsuleFxKind+CapsuleScene / 总开关 phaseTransitions.js
//   ② 第 183 轮删的：RoundPopup / PhasePopup / ResultDialog / EndPlate / TurnPopup 及其模块、样式、挂载点
//
// ★ 判据只看**代码**：解释「为什么删」的注释是允许的（而且应该留着），所以断言前先剥掉注释。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
// strip /* … */ and // … so a comment may still explain the deletion
const code = (p) => read(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const gone = (p) => assert.equal(existsSync(path.join(ROOT, p)), false, p + ' 已删除');

test('第 181 轮删的那一批：模块与开关必须不存在', () => {
  gone('public/js/ui/phaseTransitions.js');
  assert.doesNotMatch(code('public/js/ui/hud.js'), /capsuleFxKind|CapsuleScene|useCapsuleFx|preloadCapsuleArt|PHASE_TRANSITIONS_ENABLED/, 'hud.js 不再有胶囊过场');
  assert.doesNotMatch(code('public/js/ui/adapters/nativeTopBar.js'), /CapScene|PHASE_TRANSITIONS_ENABLED|playScene|data-scene/, 'nativeTopBar 不再有场景层');
});

test('协议启动！的画面层已删除，但它的素材预载与 ready 钩子仍保留（请选择策略要用）', () => {
  const boot = code('public/js/ui/protocolBoot.js');
  assert.doesNotMatch(boot, /export function ProtocolBoot/, 'ProtocolBoot 组件已删除');
  for (const fn of ['bootArtReady', 'preloadBootArt', 'onBootArt', 'bootLayout']) assert.match(boot, new RegExp('export (function|const) ' + fn), fn + ' 仍在');
  assert.doesNotMatch(code('public/js/screens/game.js'), /\bProtocolBoot\b|preloadBootArt|bootArtReady|BOOT_LEAVE_MS|BOOT_MIN_MS/, 'game.js 不再引用协议启动');
});

test('第 183 轮：五个交接浮层的模块、样式、测试文件全部消失', () => {
  for (const f of [
    'public/js/ui/matchPopups.js',
    'public/js/ui/turnPopup.js',
    'public/js/ui/bossPlates.js',
    'public/css/screens/match-popups.css',
    'public/css/screens/boss-plates.css',
    'test/ui/match-popups.test.js',
    'test/ui/turn-popup.test.js',
    'test/ui/turn-popup.e2e.test.js',
    'test/ui/boss-plates.test.js',
    'test/ui/boss-plates.e2e.test.js',
    'test/ui/resultbox.e2e.test.js',
  ]) gone(f);
});

test('第 183 轮：game.js 不再 import / 渲染 / 持有这五样的任何状态', () => {
  const g = code('public/js/screens/game.js');
  // 模块与组件
  for (const sym of ['RoundPopup', 'PhasePopup', 'ResultDialog', 'EndPlate', 'TurnPopup',
    'phasePopupOf', 'roundsToBoss', 'endPlateOf', 'preloadPopupArt', 'preloadBossPlateArt',
    'preloadTurnPopupArt', 'turnPopupArtReady', 'bossPlateArtReady',
    'uniteResultBox', 'battleResultBox', 'roundResultBox', 'RESULT_BOX_MS',
    'TURN_CUE_WAIT_MS', 'TURN_CUE_PLATE_WAIT_MS']) {
    assert.doesNotMatch(g, new RegExp('\\b' + sym + '\\b'), sym + ' 已从 game.js 移除');
  }
  // 承载它们的 state
  for (const sym of ['roundPop', 'setRoundPop', 'banner', 'setBanner', 'resultBox', 'setResultBox',
    'bossPlate', 'setBossPlate', 'turnPop', 'setTurnPop', 'turnDue', 'setTurnDue', 'roundGain', 'resultSeq']) {
    assert.doesNotMatch(g, new RegExp('(?<!-)\\b' + sym + '\\b(?!-)'), sym + ' 这个 state 已删除');
  }
});

test('第 183 轮：样式与两处 <link> 一并清干净（不留死链、不留死规则）', () => {
  for (const html of ['public/index.html', 'public/dev/game-mock.html']) {
    assert.doesNotMatch(read(html), /match-popups\.css|boss-plates\.css/, html + ' 不再引这两张表');
  }
  assert.doesNotMatch(code('public/css/screens/game-panels.css'), /\.sptp/, '轮到你选光盘的样式已删除');
  assert.doesNotMatch(code('public/css/components.css'), /\.rdialog/, '作战结束框的样式已删除');
});

test('音效没有跟着一起被删 —— 「删动画」不等于「静音」', () => {
  const g = code('public/js/screens/game.js');
  for (const sfx of ["'roundStart'", "'rest'", "'battleStart'", "'defenceUnite'", "'bossRoundSecret'", "'draft'"]) {
    assert.ok(g.includes("audio.sfx(" + sfx), sfx + ' 音效仍在');
  }
  assert.match(g, /battleOverSfx\(/, 'BATTLEOVER 音效仍在 SETTLE 里');
  assert.match(g, /audio\.sfx\('yourTurn'\)/, '轮到你选的提示音仍在');
});

test('干员阵亡与连接提示**不是**交接动画，必须留着（用户本轮明确）', () => {
  assert.ok(existsSync(path.join(ROOT, 'public/js/ui/downedPlate.js')), 'downedPlate.js 保留');
  assert.ok(existsSync(path.join(ROOT, 'public/js/ui/connBanner.js')), 'connBanner.js 保留');
  const g = code('public/js/screens/game.js');
  assert.match(g, /DownedPlate|downedPlate/, 'game.js 仍挂载阵亡板');
});
