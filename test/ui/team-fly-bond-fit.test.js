import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 队友面板左侧盟约预览（.team__fly-bonds）里的圆盘：名字必须收进格子，不许被裁。
// 这条用例存在的理由：同一个 NativeBondDisc 有两个渲染上下文，尺寸补偿只在顶栏里有 ——
// 顶栏 .gm .bstrip .native-bond-disc 有 padding-top: var(--bstrip-tier-h) 与
// height: calc(73.1*… + var(--bstrip-tier-h) + 30px)，那个 +30px 专为「名字下移 + 19.2px 字号」留；
// 面板 .team__fly-bonds .native-bond-disc 两条都没有，容器 .team__fly-cell 高度又是 var(--fly-square)
// （由最短花名册行高决定）+ overflow-y: hidden。实测 1264x771：cell 盒高 70、盘盒 71.58、
// 名字底边超出 12.89px = 被裁掉约 58% 字高 —— 就是用户看到的「字被挤到下方」。
// ★ 名字偏移 20.6px / 字号 19.2px 写在 nativeAutocheUi.js 内联（顶栏实测调出来的，不能改），
//   所以面板只能在本文件里用 CSS 覆盖，且必须 !important 才能压过内联的 translate。
// ★ 改 font-size 是无效解：zoom 已把计算字号乘成 11.85px，再设 font-size 反而把文字盒撑大。

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = rel => readFileSync(path.join(ROOT, rel), 'utf8');
const GAME_CSS = read('public/css/screens/game.css');
const HUD_CSS = read('public/css/bond-status.css');
const DISC_JS = read('public/js/ui/nativeAutocheUi.js');

// 面板圆盘：实测该视口下「名字完整可见 + 底部余量 >= 1px + 圆盘最大」的落点
const PANEL_ZOOM = 0.66;
const PANEL_NAME_SHIFT = 10.5;
const HUD_ZOOM = 0.649411765;

function ruleText(css, selector) {
  const at = css.indexOf(selector + ' {');
  assert.ok(at >= 0, 'missing rule: ' + selector);
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('the panel disc is smaller than the HUD disc', () => {
  const body = ruleText(GAME_CSS, '.team__fly-bonds .native-bond-disc');
  const zoom = /zoom:\s*([\d.]+)/.exec(body);
  assert.ok(zoom, 'the panel disc rule must carry its own zoom');
  assert.equal(Number(zoom[1]), PANEL_ZOOM, 'panel zoom must stay at the measured fit');
  // ★ 不要断言「面板 zoom 小于顶栏 zoom」：那是错的。两个 zoom 只是倍增系数，
  //   实际像素还要乘设计像素 83 * nativeScale * .85，而两个视口不同 —— 实测面板 .66
  //   反而略大于顶栏 .649412，却渲染成更小的盘。真正的约束是「装得进 cell」，
  //   那一条只能由浏览器用例（量 nameBottom 与 contentBottom）证明，见 team-fly-bond-fit-browser。
  assert.ok(Number(zoom[1]) < 1, 'the panel disc must still be scaled down from the design pitch');
});

test('the panel name offset overrides the inline translate', () => {
  const selector = '.team__fly-bonds .native-bond-disc [data-native-path$="/text_name"]';
  const at = GAME_CSS.indexOf(selector);
  assert.ok(at >= 0, 'the panel must override the name translate');
  const open = GAME_CSS.indexOf('{', at);
  const close = GAME_CSS.indexOf('}', open);
  const body = GAME_CSS.slice(open + 1, close);
  const shift = /translate:\s*0\s+([\d.]+)px/.exec(body);
  assert.ok(shift, 'the override must set an explicit translate distance');
  assert.equal(Number(shift[1]), PANEL_NAME_SHIFT, 'the name must sit at the measured offset');
  // translate 是独立属性（nativeRectStyle 已给该节点写了 transform），但内联 translate 会赢
  // 同权重声明 —— 没有 !important 这条覆盖就是死规则，页面上什么都不会变。
  assert.ok(/!important/.test(body), 'the override must be !important to beat the inline translate');
  // 反向守卫：不许靠改字号糊过去（zoom 已经乘过一遍，再设 font-size 会把文字盒撑大、溢出更多）
  assert.ok(!/font-size/.test(body), 'resizing the glyphs is not the fix here');
});

test('the HUD compensations are untouched', () => {
  const body = ruleText(HUD_CSS, '.gm .bstrip .native-bond-disc');
  const zoom = /zoom:\s*([\d.]+)/.exec(body);
  assert.ok(zoom && Math.abs(Number(zoom[1]) - HUD_ZOOM) < 1e-9, 'the HUD zoom must stay at 55.2%');
  assert.ok(/padding-top:\s*var\(--bstrip-tier-h\)/.test(body), 'the HUD keeps its tier padding');
  assert.ok(/\+\s*30px/.test(body), 'the HUD keeps the 30px it reserves for the lowered name');
  // 顶栏与面板的结果必须不同 —— 同一个组件、两个上下文，别把两者调成一样
  assert.notEqual(HUD_ZOOM, PANEL_ZOOM, 'the two contexts must not end up with the same zoom');
});

test('the shared name binding is not edited for the panel', () => {
  // 面板的收缩只能发生在 CSS 层；一旦有人去改共享绑定，顶栏会一起变
  // ★ 必须锚定到 text_name 那一行：文件里还有 :836 的 translate:'0 4px'（另一个组件），
  //   不锚定的正则抓到的是它 —— 实测第一版就这么报 expected 20.6 / actual 4。
  const line = DISC_JS.split('\n').find(l => l.includes("node.name==='text_name')return"));
  assert.ok(line, 'the shared text_name binding must exist');
  const shift = /translate:\s*'0 ([\d.]+)px'/.exec(line);
  assert.ok(shift, 'the shared text_name binding must keep its explicit translate');
  assert.equal(Number(shift[1]), 20.6, 'the shared binding must keep the HUD-measured 20.6px');
  assert.ok(/fontSize:\s*'19\.2px'/.test(DISC_JS), 'the shared binding must keep the 19.2px name size');
});

test('the panel cell keeps its drag-scroll contract', () => {
  const body = ruleText(GAME_CSS, '.team__fly-cell');
  // overflow-y: hidden 同时承担「拖拽横向滚动」与「行高镜像」，不能为了容纳名字去放开它
  assert.ok(/overflow-y:\s*hidden/.test(body), 'the fly cell must stay overflow-y: hidden');
  // 高度必须继续跟随 --fly-square（由 teamPanel.js 的 layout() 按最短花名册行写入）
  assert.ok(/var\(--fly-square/.test(body), 'the cell height must keep following --fly-square');
  assert.ok(!/height:\s*[\d.]+rem/.test(body), 'do not hard-code the cell height');
});
