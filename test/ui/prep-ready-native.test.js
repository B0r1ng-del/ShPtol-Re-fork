import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// 第 184 轮批次 1：准备就绪按钮改由原版 panel_prep_ready 承载。
// 原版 prefab 里 group_ready / group_cancel 是两套完整美术（含各自的勾/叉图标与底图），
// 之前 CSS 里那套「薄荷绿描边 + 方框勾」是照着原版描的仿件。这条守卫钉三件事：
//   ① 两态各取各的子树；② 布局组用 flex 还原（不是逐个挪像素）；③ 手绘外观不许长回来。

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const NATIVE = read('public/js/ui/nativeAutocheUi.js');
const HUD = read('public/js/ui/hud.js');
const GAME_CSS = read('public/css/screens/game.css');

test('准备按钮两态取自原版 panel_prep_ready 的 group_ready / group_cancel', () => {
  assert.match(NATIVE, /export function NativePrepReady\(\{ready=false,multi=false,label=null\}\)/,
    'the component exists with the documented props');
  assert.match(NATIVE, /ready\?'\/btn_ready\/group_cancel':'\/btn_ready\/group_ready'/,
    'ready=true shows group_cancel, ready=false shows group_ready');
});

test('group_cancel 的 alpha:0 被显式抬到 1', () => {
  // 原版 prefab 里 group_cancel 出厂就是 alpha:0（运行时淡入）。只 show:true 会渲染成一块空白板。
  assert.match(NATIVE, /if\(n===source\)return\{show:true,style:\{opacity:1\}\};/,
    'the active subtree needs both show and opacity');
});

test('文字与图标用 flex 还原布局组，不靠逐个挪像素', () => {
  // panel_content 的 sizeDelta.x 是 0（HorizontalLayoutGroup 运行时撑开），
  // 提取出的 text_title(x=0) 与 icon(x=-19.7) 会塌到同一点。修法是还原布局组。
  assert.match(NATIVE, /display:'flex',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:'4px'/,
    'a real flex row replaces the collapsed layout group');
  assert.match(NATIVE, /if\(n\.name==='icon'\)return\{style:\{position:'static',order:1/,
    'the glyph is a flex item, order 1 (it sits at -19.7, i.e. left of the label)');
  assert.match(NATIVE, /if\(n\.name==='text_title'\)return\{text,style:\{position:'static',order:2/,
    'the label is a flex item, order 2');
});

test('stage 显式给出 prefab 画布尺寸（三个锚点都是 (1,1) 固定点锚）', () => {
  assert.match(NATIVE, /const W=195\.44,H=68\.23;/, 'the real prefab canvas');
  assert.ok(NATIVE.includes('width:W+\'px\',height:H+\'px\',transform:'),
    'without it nativeRectStyle yields calc(100% …) against a 0-sized parent and the button collapses');
});

test('准备按钮不再用手绘外观冒充两态', () => {
  // 手绘件：方框勾、独立文字层、is-on 反色底。
  assert.doesNotMatch(GAME_CSS, /\.readybtn__box/, 'the hand-drawn tick box is gone');
  assert.doesNotMatch(GAME_CSS, /\.readybtn__label/, 'the hand-drawn label layer is gone');
  assert.doesNotMatch(GAME_CSS, /\.readybtn\.is-on\s*\{[^}]*background:/, 'is-on must not paint its own background');
  assert.doesNotMatch(GAME_CSS, /\.readybtn:disabled \.readybtn__box/, 'and the disabled restyle of that box too');
});

test('尺寸盒留下来当量具（prefab 的 196x68 是它的出图基准）', () => {
  // ★ 外观与量具分离：.readybtn 的宽高不是外观，是 NativePrepReady 的容器盒。
  assert.match(GAME_CSS, /\.readybtn \{[^}]*width: 3\.27rem; height: 1\.13rem;/,
    'the box sizes the native layer; deleting it collapses the button to a sliver');
  assert.match(GAME_CSS, /\.readybtn__native \{ position: absolute; inset: 0; pointer-events: none; \}/,
    'and the native layer fills it without eating clicks');
});

test('hud 的 ReadyToggle 走 NativePrepReady', () => {
  assert.ok(HUD.includes("import { NativePrepReady } from './nativeAutocheUi.js';"), 'imported');
  assert.ok(HUD.includes('<${NativePrepReady} ready=${ready} multi=${Number.isFinite(total) && total > 1} label=${label} />'),
    'mounted with both state and the multi flag');
});


test('按钮下方不多出第二行「取消准备」（用户 2026-12-03 截图报的）', () => {
  // ★ 实测证据（headless Edge + 真机 DOM）：group_cancel 下有两个会写字的节点 ——
  //   panel_btn/panel_content/text_title（正确的那行）
  //   panel_player/container_player（那是「已就绪人数」头像行的内容格子）
  // 曾把 label 也塞进 container_player，于是按钮下方多出一行一样的「取消准备」。
  assert.doesNotMatch(NATIVE, /if\(n\.name==='container_player'\)return\{content:label\}/,
    'the avatar row must not carry the label');
  assert.match(NATIVE, /if\(n\.name==='container_player'\)return null;/,
    'the avatar row stays empty (the original fills it with avatars at runtime)');
  // 而且它只该在多人局 + 已就绪时出现
  // 头像行连空框也隐掉（实测它只剩三块空美术，露出来是个空括号）
  assert.match(NATIVE, /if\(n\.name==='panel_player'\)return\{show:false\};/);
});

test('按钮不再叠一层四角焦点框（用户 2026-12-03 截图报的）', () => {
  // 本按钮外观已经是原版 panel_prep_ready 的完整美术（自带底板/描边），再叠一层角框就是两套边框打架。
  assert.match(GAME_CSS, /\.readybtn:focus-visible::after \{ content: none !important; \}/,
    'the corner frame is suppressed on this one control');
  // ★ 原先这里还断言 theme.css 有一条 `:where(button, [role="button"], a[href]…):focus-visible::after` 的全局角框规则。
  //   那条规则在本仓库**从未存在过**（HEAD 与当前 theme.css 里 `:where(` 零命中；全局焦点样式只有
  //   `:focus-visible { outline: none; }\`），所以该断言从落地起恒假 —— 钉一个不存在的东西不是守卫。
  //   全局角框的真实载体是 .brackets::after；本轮按需求方要求去掉了这类四角框，.brackets::after 已是 content: none。
  assert.match(read('public/css/theme.css'), /\.brackets::after \{\s*content: none;/,
    'the global bracket corners are off (the rule that draws them, not a phantom :where() one)');
});
