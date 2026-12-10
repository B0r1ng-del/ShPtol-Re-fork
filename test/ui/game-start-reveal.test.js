// 开局 HUD 入场：横幅（全局作战目标）播完，其他 UI 才开始显现。
//
// 用户的报告：进入游戏后，「全局作战目标」横幅还在播，顶栏/商店/队伍栏已经在那儿了。
// 现在的契约是 screens/game.js 的 hudIn 三态：
//   'wait'  → 挂载即等待（横幅在播），.gm__hud.is-wait 把整组藏起来
//   'enter' → BattlePromptHost 的 onCenterIdle（中央提示轨道走空）触发，CSS 错峰入场
//   null    → 入场播完（或用户关了动画），回到常态
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('the HUD starts in wait, not enter, and only when motion is allowed', () => {
  const src = read('public/js/screens/game.js');
  assert.match(src, /const \[hudIn, setHudIn\] = useState\(\(\) => \(reducedMotion\(\) \? null : 'wait'\)\)/);
  // 三个状态都要能表达：wait（横幅在播）/ enter（入场动画）/ null（常态）
  assert.match(src, /\/\/ null \| 'wait' \| 'enter'/, 'the state machine documents all three');
});

test('the banner finishing is what starts the entrance', () => {
  const src = read('public/js/screens/game.js');
  // onCenterIdle 来自 BattlePromptHost，且只把 wait 推进到 enter —— 已经进过场就不重播
  assert.match(src, /const onBannerIdle = useCallback\(\(\) => \{\s*setHudIn\(\(s\) => \(s === 'wait' \? 'enter' : s\)\);/);
  assert.match(src, /onCenterIdle=\$\{onBannerIdle\}/, 'the host is given the callback');
});

test('the entrance runs once and clears to null', () => {
  const src = read('public/js/screens/game.js');
  assert.match(src, /if \(hudIn !== 'enter'\) return undefined;\s*const id = setTimeout\(\(\) => setHudIn\(null\), 1200\)/);
});

test('a reconnect with no banner cannot hide the HUD forever', () => {
  const src = read('public/js/screens/game.js');
  // 兜底定时器：横幅永远不会报 idle 时也要放行（正常路径上 onCenterIdle 先到）
  assert.match(src, /if \(hudIn !== 'wait'\) return undefined;\s*const id = setTimeout\(\(\) => setHudIn\(\(s\) => \(s === 'wait' \? 'enter' : s\)\), 4000\)/);
  // 中央轨道从第一帧就是空的（重连已过 R1）→ host 立刻通知，不靠超时
  const host = read('public/js/ui/dynamicUi/BattlePromptHost.js');
  assert.match(host, /if \(!after\.center && !after\.centerQueue\.length\) idleRef\.current\?\.\(\);\s*\}, \[\]\)/);
});

test('the host reports idle only when the centre track is genuinely empty', () => {
  const host = read('public/js/ui/dynamicUi/BattlePromptHost.js');
  // 后面还有横幅排队时不能报 idle，否则下一个横幅会盖在已经出场的 HUD 上
  assert.match(host, /const after = queueRef\.current\.snapshot\(\);\s*if \(!after\.center && !after\.centerQueue\.length\) idleRef\.current\?\.\(\);/);
  assert.match(host, /onCenterIdle = null,/, 'the prop has a default so other callers are unaffected');
});

test('the wait state hides the HUD and the entrance staggers the parts', () => {
  const css = read('public/css/screens/game.css');
  assert.match(css, /\.gm__hud\.is-wait > \* \{ visibility: hidden; opacity: 0; \}/);
  // 整组先浮起，再接 8 段错峰 —— 否则会出现「全都同时出现」的一帧
  assert.match(css, /\.gm__hud\.is-enter \{ animation: gtop-hud-in 160ms ease-out both; \}/);
  assert.match(css, /@keyframes gtop-hud-in \{ from \{ opacity: 0; \} \}/);
  for (const part of ['gtop__cap', 'gtop__half', 'gtop__left', 'gtop__right', 'team', 'shopbar']) {
    const re = new RegExp('\\.gm__hud\\.is-enter \\.' + part + ' \\{ animation:');
    assert.match(css, re, part);
  }
});

test('reduced motion shows the HUD at once and animates nothing', () => {
  const css = read('public/css/screens/game.css');
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {'));
  assert.match(block, /\.gm__hud\.is-wait > \* \{ visibility: visible; opacity: 1; \}/);
  assert.match(block, /\.gm__hud\.is-enter \{ animation: none; \}/);
  // 而且 JS 侧根本不会进 wait
  assert.match(read('public/js/screens/game.js'), /reducedMotion\(\) \? null : 'wait'/);
});
