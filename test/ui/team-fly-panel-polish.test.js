import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 队友面板浮窗（同盟盟约速查）三条「继续修缮」要求，全部是用户圈图指出的实际问题：
// ① 每列队友信息后面都有黑块 → 删去；
// ② 盟约圆盘可以用鼠标滚轮左右滚动；
// ③ 点开的信息面板要盖在队友信息面板之上。
//
// ★ ① 第二轮修正（用户：「你改错了，补回左侧背景，真正要改的在图里标注了」）：
//   上一轮把这层暗底缩成 `left: var(--fly-left)` + `width: var(--fly-w)`，花名册因此失去深色底、
//   直接透出战场 —— 那是**改错了**。这块暗底本来就该覆盖花名册与浮窗、连成一片，现已还原成
//   `left: calc(-1 * var(--fly-x0))` + `width: calc(--fly-x0 + --fly-left + --fly-w)`。
//
// ★ 用户圈出的黑块是**等级徽标那一列**（.team__fly-meta），不是花名册：
//   行底图 player_clum_back 实测近似均匀（rgb 10/10/10、alpha 163–168），不产生列间差异；
//   而列 2/3 各有 .team__fly-cell 的 rgba(47,47,47,.6) 把底提亮，列 1 什么都没有 ⇒
//   实测列亮度 等级列 6 / 盟约格 30 / 战术格 30（.cache/fly84/E-flybg-original-wide.png）。
//   修法：给该列补同款底色（并 align-self: stretch 拉满行高，否则只盖住一颗小牌），
//   同时去掉 .team__fly-shop 自带的底色，避免「块中块」。
//   ★ 上一轮之所以误判，是因为 A/B 在**花名册那一侧**做：A/B 必须在用户圈出的像素范围里做。
//
// ★ ②此前只有指针拖拽（down/move/up 绑在 .team__fly-rows），滚轮完全没有处理。
//
// ★ ③.bpop 与 .team 都是 .gm__hud 的兄弟（实测 sibling 顺序 … team(2) … bpop(9)），
//   .team.has-fly 是 12、.bpop 基础值 8（game-panels.css:310）⇒ 浮窗一展开就压住详情面板。

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = rel => readFileSync(path.join(ROOT, rel), 'utf8');
const GAME_CSS = read('public/css/screens/game.css');
const PANELS_CSS = read('public/css/screens/game-panels.css');
const BANNER_JS = read('public/js/ui/dynamicUi/PlayerDetailBanner.js');

function ruleText(css, selector) {
  const at = css.indexOf(selector + ' {');
  assert.ok(at >= 0, 'missing rule: ' + selector);
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('① the flyout backdrop covers the roster and the flyout as one sheet', () => {
  const body = ruleText(GAME_CSS, '.team__fly-bg');
  // 左缘必须从花名册左沿往回量，宽度必须是「花名册 + 浮窗」三段拼接 —— 两者合起来才连成一片
  assert.match(body, /left:\s*calc\(-1 \* var\(--fly-x0/, 'the backdrop must start at the roster left edge');
  assert.match(body, /width:\s*calc\(var\(--fly-x0[^)]*\)[^;]*var\(--fly-left[^)]*\)[^;]*var\(--fly-w/, 
    'the backdrop must span roster + flyout');
  // ★ 反向守卫：缩回「只从浮窗起点铺」就是上一轮那次改错 —— 花名册会整列透出战场。
  assert.doesNotMatch(body, /left:\s*var\(--fly-left/, 'the backdrop must not start at the flyout edge');
  assert.doesNotMatch(body, /width:\s*var\(--fly-w,\s*0px\)/, 'the backdrop must not be flyout-only');
});

// ★ 等级列（.team__fly-meta）必须与两侧 .team__fly-cell 取同一种底 —— 这正是用户圈出的那一列。
test('① the level column matches its neighbouring cells', () => {
  const UI_CSS = read('public/css/dynamic-ui.css');
  const cell = ruleText(UI_CSS, '.team__fly-row--banner .team__fly-cell');
  const meta = ruleText(UI_CSS, '.team__fly-row--banner .team__fly-meta');
  const bg = r => /background:\s*([^;]+);/.exec(r)?.[1]?.trim();
  const border = r => /border:\s*([^;]+);/.exec(r)?.[1]?.trim();
  assert.equal(bg(meta), bg(cell), 'the level column must share the cell background');
  assert.equal(border(meta), border(cell), 'the level column must share the cell border');
  // 行是 align-items:center，不拉满就只盖住一颗小牌（实测 19.1px 对 70px），下方仍是黑的
  assert.match(meta, /align-self:\s*stretch/, 'the level column must fill the row height');
  // ★ 反向守卫：不得把两侧格的底去掉（那会让整行退回成一条纯黑带，黑块更大）
  assert.match(cell, /background:\s*rgba\(47, 47, 47, 0\.6\)/, 'the cell background must stay');
});

// ★ 列一补底之后，徽标自己那层底会变成「块中块」，必须交还给列。
test('① the level badge does not repaint a second plate inside the column', () => {
  const UI_CSS = read('public/css/dynamic-ui.css');
  const shop = ruleText(UI_CSS, '.team__fly-row--banner .team__fly-shop');
  assert.match(shop, /background:\s*none/, 'the badge background must be cleared');
  assert.match(shop, /border:\s*0/, 'the badge border must be cleared');
  // 排版仍由基础规则提供，不能被抹掉
  const base = ruleText(UI_CSS, '.team__fly-shop');
  assert.match(base, /inline-flex/, 'the badge layout must survive');
});

test('① --fly-x0 is still written by layout() for other consumers', () => {
  // 我们只让暗底不再消费它，没有删掉测量语义 —— 删掉会动到 teamPanel 的 layout
  const panel = read('public/js/ui/teamPanel.js');
  assert.match(panel, /'--fly-x0'/ , 'layout() must keep writing --fly-x0');
});

test('② the bond row scrolls sideways with the wheel', () => {
  assert.match(BANNER_JS, /onWheel=\$\{wheel\}/, 'the rows container must bind onWheel');
  const fnAt = BANNER_JS.indexOf('const wheel = (e) => {');
  assert.ok(fnAt >= 0, 'the wheel handler must exist');
  const body = BANNER_JS.slice(fnAt, BANNER_JS.indexOf('\n  };', fnAt));
  // 只对真的能横向滚的格子接管：没有溢出就必须把事件让出去
  assert.match(body, /scrollWidth - cell\.clientWidth/, 'must test for real horizontal overflow');
  assert.match(body, /max <= 1\)?\s*return/, 'must bail out when there is nothing to scroll');
  // deltaMode 三种都要归一成像素，否则行/页模式的鼠标滚轮会滚错量级
  assert.match(body, /deltaMode === 1/, 'must handle line-mode delta');
  assert.match(body, /deltaMode === 2/, 'must handle page-mode delta');
  // 触控板横向优先
  assert.match(body, /Math\.abs\(e\.deltaX\) > Math\.abs\(e\.deltaY\)/, 'trackpad horizontal must win');
  assert.match(body, /preventDefault\(\)/, 'must prevent the page from also scrolling');
  // ★ 反向守卫：不得用 onClick 之类的取巧路径，也不得改成整窗滚动
  assert.doesNotMatch(BANNER_JS, /onClick=\$\{wheel\}/, 'the wheel must not be bound as a click');
});

test('③ the bond popup stacks above the expanded teammate panel', () => {
  // 基础值仍是 8，不动既有阶梯
  const base = ruleText(PANELS_CSS, '.bpop');
  assert.match(base, /z-index:\s*8/, 'the base .bpop z-index must stay 8');
  // 展开时抬到 13（高于 .team.has-fly 的 12）
  const at = GAME_CSS.indexOf('.team.has-fly ~ .bpop');
  assert.ok(at >= 0, 'the override for an expanded flyout must exist');
  const selStart = GAME_CSS.lastIndexOf('\n', at) + 1;
  const selLine = GAME_CSS.slice(selStart, GAME_CSS.indexOf('{', at)).trim();
  const rule = ruleText(GAME_CSS, selLine);
  const z = /z-index:\s*(\d+)/.exec(rule);
  assert.ok(z, 'the override must set a z-index');
  assert.equal(Number(z[1]), 13, 'must sit exactly one above .team.has-fly (12)');
  // ★ :not(.has-sp) 是必需的：.gm.has-sp .bpop 是 28 但只有 3 个类，
  //   本选择器 4 个类会把它压成 13 —— 观战/回放模式的详情面板会被压到浮窗之下。
  assert.match(selLine, /:not\(\.has-sp\)/, 'must exclude the spectator ladder (28)');
  assert.match(read('public/css/screens/game-panels.css'), /\.gm\.has-sp[^{]*\.bpop[^{]*\{[^}]*z-index:\s*28/, 'the spectator ladder must still be 28');
});
