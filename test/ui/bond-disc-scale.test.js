import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 局内盟约圆盘的显示比例：zoom 是唯一开关，min-width 与 ::after 只负责把触控区兜回 44px。
// 这条用例存在的理由：.941176 = .8/.85（80%）→ .752941 = .64/.85（64%）→ .470588 = .40/.85（40%）
// → .541176471 = .46/.85（46%）→ .649411765 = .552/.85（55.2%），改比例时很容易只改一半 ——
// 要么 zoom 改了 min-width 没跟着改（55.2% 下 81.5 会掉到 52.9px 但也就不再是 44 的下限），要么把设计像素 73.1 / 18 也一起缩放（盘被压扁）。
// 字体与【】还要除以容器的 1.15 —— 写成 1.2 会渲染成 1.38 倍。
// ★ 那个 1.2/1.15 是「字体/框相对圆盘」的固定比值，不随 zoom 换档而变 —— 本轮 zoom 又乘了 1.2，
// 它仍然是 1.043478。别把它改成 1.2/1.38，那会让字体相对圆盘缩回去。

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CSS = readFileSync(path.join(ROOT, 'public/css/bond-status.css'), 'utf8');
const INDEX = readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const DISC_JS = readFileSync(path.join(ROOT, 'public/js/ui/nativeAutocheUi.js'), 'utf8');

const ZOOM = 0.649411765;
const NATIVE_SCALE = 0.85;
const MIN_TOUCH = 44;
const PREV_ZOOM = 0.541176471; // 上一档 46%
const BASE_40 = 0.470588235;   // 40% 档，字体/框的 1.043478 就是相对它算出来的
const GROWTH = 1.2;         // 用户要求「整体放大 20%」：zoom 直接乘 1.2，三样同比
const INNER_GROWTH = 1.2 / 1.15; // 字体在 nativeLayer 内部，容器已带过 1.15（固定比值，不随 zoom 换档变）
const BRACKET_GROWTH = 1.3;      // 用户又要求「单独把括号放大 30%」
const BRACKET_SCALE = INNER_GROWTH * BRACKET_GROWTH; // 1.043478 x 1.3 = 1.356521

function rule(selector) {
  const at = CSS.indexOf(selector + ' {');
  assert.ok(at >= 0, 'missing rule: ' + selector);
  const open = CSS.indexOf('{', at);
  const close = CSS.indexOf('}', open);
  return CSS.slice(open + 1, close);
}

test('the disc zoom is 55.2% of the native pitch', () => {
  const body = rule('.gm .bstrip .native-bond-disc');
  const zoom = /zoom:\s*([\d.]+)/.exec(body);
  assert.ok(zoom, 'the disc rule must carry a zoom');
  assert.equal(Number(zoom[1]), ZOOM, 'zoom must be .552 / .85');
  assert.ok(Math.abs(Number(zoom[1]) * NATIVE_SCALE - 0.552) < 1e-6, 'zoom * native .85 must land on 55.2%');
  assert.ok(Math.abs(zoom[1] / PREV_ZOOM - GROWTH) < 1e-4, 'this step must be exactly 1.2x the 46% step');
  assert.ok(Math.abs(zoom[1] / BASE_40 - 1.15 * 1.2) < 1e-4, 'and 1.15 x 1.2 = 1.38x the 40% step');
});

test('min-width is scaled so the rendered hit area stays at 44px or more', () => {
  const body = rule('.gm .bstrip .native-bond-disc');
  for (const side of ['min-width', 'min-height']) {
    const m = new RegExp(side + ':\\s*([\\d.]+)px').exec(body);
    assert.ok(m, side + ' must be declared in px');
    const rendered = Number(m[1]) * ZOOM;
    assert.ok(rendered >= MIN_TOUCH, side + ' renders ' + rendered.toFixed(2) + 'px, below the ' + MIN_TOUCH + 'px touch floor');
  }
});

test('a ::after touch layer keeps small screens tappable without changing the visual box', () => {
  const body = rule('.gm .bstrip .native-bond-disc::after');
  assert.match(body, /content:\s*''/, 'the layer needs content to exist');
  assert.match(body, /pointer-events:\s*auto/, '.gm__bonds > * is pointer-events:none, the layer must opt back in');
  assert.match(body, /position:\s*absolute/, 'it must overlay the disc, not add to the flex row');
  const size = /width:\s*max\(100%,\s*([\d.]+)px\)/.exec(body);
  assert.ok(size, 'the width must be max(100%, Npx)');
  assert.ok(Number(size[1]) * ZOOM >= MIN_TOUCH, 'the touch layer floor must survive the zoom');
});

test('the design pixels are not scaled a second time', () => {
  const body = rule('.gm .bstrip .native-bond-disc');
  // 73.1 是盘面设计高度、18 是徽标净高。zoom 已经统一缩过它们，再改这两个数就是二次缩放。
  assert.match(body, /--bstrip-tier-h:\s*calc\(18 \*/, 'the tier height must stay at 18 design px');
  assert.match(body, /height:\s*calc\(73\.1 \*/, 'the disc height must stay at 73.1 design px');
});

test('the popup disc is not caught by the strip rule', () => {
  // 弹窗走 --bond-unit 自己的尺寸；若哪天把 zoom 提到 .native-bond-disc 全局，弹窗会一起缩。
  const popup = rule('.bond-status-popup .bpop__disc');
  assert.match(popup, /width:\s*calc\(80 \* var\(--bond-unit\)\)/);
  assert.doesNotMatch(popup, /zoom:/, 'the popup disc must not inherit the strip zoom');
});

test('index.html busts the cache for bond-status.css', () => {
  const m = /href="\/css\/bond-status\.css\?v=([^"]+)"/.exec(INDEX);
  assert.ok(m, 'bond-status.css must carry a ?v= query');
  assert.notEqual(m[1], '20261207rework1', 'the cache stamp must move when the scale changes');
});

test('the disc text keeps its 20% lead over the disc, whatever the zoom step', () => {
  // 字体写在 nativeLayer 的 transform: scale() 内部。设计值 16.7 = 16 x (1.2 / 1.15) = 16.6956 的四舍五入，容差 1e-3 容纳这 0.03px。这个比值是
  // 「字体相对圆盘」的固定关系 —— 本轮 zoom 又乘了 1.2，它不变。
  const sizes = [...DISC_JS.matchAll(/fontSize:'([0-9.]+)px'/g)].map(m => Number(m[1]));
  // text_num (stack count) keeps the 16.7px container-compensated size; text_name (the bond name)
  // is deliberately 15% larger on top of it, per the owner's request, so they are no longer equal.
  // Anchor on the binding line itself (`if(node.name==='text_name')...`) so a later node that
  // happens to mention the name cannot be picked up.
  const numSize = Number(/node\.name==='text_num'\)return[^\n]*fontSize:'([0-9.]+)px'/.exec(DISC_JS)?.[1] ?? 0);
  const nameSize = Number(/node\.name==='text_name'\)return[^\n]*fontSize:'([0-9.]+)px'/.exec(DISC_JS)?.[1] ?? 0);
  assert.ok(numSize > 16 && numSize < 18, 'text_num must keep the grown 16.7px size, saw ' + numSize);
  assert.ok(nameSize > numSize, 'text_name must be larger than text_num, saw ' + nameSize + ' vs ' + numSize);
  assert.ok(
    Math.abs(nameSize / numSize - 1.15) < 0.02,
    'text_name must be 15% larger than text_num, saw ' + (nameSize / numSize).toFixed(3),
  );
  // Only text_num is anchored to the 16.7px container-compensated value; text_name rides 15% above
  // it and is checked by the ratio assertions above.
  for (const n of [numSize]) {
    assert.ok(Math.abs(n / 16 - INNER_GROWTH) < 1e-3, n + 'px is not 16 x (1.2/1.15) - the font-to-disc ratio moved');
    const vsBase40 = (n / 16) * (ZOOM / BASE_40);
    assert.ok(Math.abs(vsBase40 - 1.2 * GROWTH) < 5e-3, n + 'px renders at ' + vsBase40.toFixed(3) + 'x the 40% base, not ' + (1.2 * GROWTH).toFixed(2) + 'x');
  }
});

test('the [ ] brackets keep their 20% lead over the disc through the standalone scale property', () => {
  // frame_left / frame_right 是 21x61 的官方括号，就在 nativeLayer 里，跟着 zoom 一起缩过。
  // 必须用 CSS scale 独立属性：nativeRectStyle 已给它们写了 transform（右边是 scale(-1,1) 镜像）。
  // ★ 第74轮起两个节点各占一行（要带各自的 --bond-bracket-push 符号），所以逐条抓。
  const grab = name => {
    const re = new RegExp("if[(]node[.]name==='" + name + "'[)]return [{]style:[{]scale:'([0-9.]+)'");
    const m = re.exec(DISC_JS);
    assert.ok(m, name + ' must be bound to a scale value');
    return Number(m[1]);
  };
  for (const name of ['frame_left', 'frame_right']) {
    const got = grab(name);
    assert.ok(Math.abs(got - BRACKET_SCALE) < 1e-3, name + ' scale must be 1.2/1.15 x 1.3 = 1.356521, got ' + got);
    assert.ok(Math.abs(got * (ZOOM / BASE_40) / (1.2 * GROWTH) - BRACKET_GROWTH) < 5e-3, name + ' must be 1.3x above the disc again, got ' + (got * (ZOOM / BASE_40) / (1.2 * GROWTH)).toFixed(3) + 'x');
  }
  assert.doesNotMatch(DISC_JS, /frame_left'?[)]return [{]style:[{]transform:/, 'the brackets must not take over transform - nativeRectStyle owns the mirror');
});

test('the two [ ] brackets sit 50px apart, measured as the clear gap between them', () => {
  // 50px 是「左右括号内缘之间的净空」。位移是固定设计单位 —— --bond-native-scale 报的是设计基准，不是渲染后的有效缩放。
  const at = CSS.indexOf('.gm .bstrip .native-bond-disc [data-native-path$="/frame_left"]');
  assert.ok(at >= 0, 'the bracket rule must exist');
  const open = CSS.indexOf('{', at), close = CSS.indexOf('}', open);
  const body = CSS.slice(open + 1, close);
  assert.match(body, /translate:\s*calc\(/, 'the push must be a calc() so it follows the viewport');
  assert.doesNotMatch(body, /--bond-native-scale/, 'the push must NOT read --bond-native-scale: it reports the design base, not the staged render scale');
  assert.match(body, /var\(--bond-bracket-push/, 'the left/right sign comes from --bond-bracket-push');
  assert.match(body, /15\.75px/, 'the push is 30/u + half-bracket - 34.5 = ~22.7 design units, rounded to 15.75 so both viewports land in 50+-0.5');
  // 符号必须左右相反，否则两个括号会一起往同一边跑
  const pushL = /frame_left'\)return [{]style:[{]scale:'[0-9.]+','--bond-bracket-push':'(\d+)'/.exec(DISC_JS);
  const pushR = /frame_right'\)return [{]style:[{]scale:'[0-9.]+','--bond-bracket-push':'(-?\d+)'/.exec(DISC_JS);
  assert.ok(pushL, 'frame_left must carry its push sign');
  assert.ok(pushR, 'frame_right must carry its push sign');
  assert.notEqual(Number(pushL[1]), Number(pushR[1]), 'the two brackets must be pushed in opposite directions');
});

test('the strip no longer clips horizontally, or the outermost bracket is cut off', () => {
  // 括号外缘离盘心 49.89px 而半盘距只有 36.48px，clip 会把最外侧那块切掉。
  const at = CSS.indexOf('.gm .bstrip, .gm .bstrip-scroll {');
  assert.ok(at >= 0, 'the strip overflow rule must exist');
  const open = CSS.indexOf('{', at), close = CSS.indexOf('}', open);
  const body = CSS.slice(open + 1, close);
  assert.match(body, /overflow:\s*visible/, 'the strip must let the pushed brackets overflow');
  assert.doesNotMatch(body, /overflow-x:\s*clip/, 'overflow-x:clip would cut the outermost bracket');
});



test('the bond discs are spaced 15px apart', () => {
  // gap 必须在 .bstrip（盘的父亲）上：写在 .native-bond-disc 上会被 zoom 乘成 9.74px。
  const at = CSS.indexOf('.gm .bstrip {');
  assert.ok(at >= 0, 'a .gm .bstrip rule must exist to carry the gap');
  const open = CSS.indexOf('{', at), close = CSS.indexOf('}', open);
  const body = CSS.slice(open + 1, close);
  assert.match(body, /gap:\s*15px/, 'the strip must declare a 15px gap');
  assert.match(body, /gap:\s*15px\s*!important/, '!important is required: topbar-reference.css:38 sets gap:0!important');
  const disc = rule('.gm .bstrip .native-bond-disc');
  assert.doesNotMatch(disc, /gap:/, 'gap on the disc would be multiplied by its own zoom');
});

test('the selected disc renders no mint glow wash over the face', () => {
  // select_glow_-1780358939882778457.png 实测最大 alpha 仅 56/255（22%），颜色 rgb(14,227,190) —— 贴图本身就是薄荷绿。
  // 它没有 material，默认 normal + opacity 1 直接盖在盘面上；改 screen 也只是换成提亮，深灰盘依旧被推成浅绿。
  // 两次实测（normal 色罩 / screen 提亮）用户都判定「还是盖着一层」，所以最终做法是**不渲染这一层**。
  // 选中态由括号 frame_left/right 与盘面自身的 active 亮绿表达，不依赖这层雾。
  const hide = /node\.path\.endsWith\('\/group_select\/glow'\)\]?\)?return [{]show:false[}]/.exec(DISC_JS);
  assert.ok(hide, 'the group_select glow must not be rendered at all');
  // 必须按完整路径匹配：group_fx/glow_active、group_fx/glow_increase、group_main/fx_glow1 都叫 glow*
  assert.match(DISC_JS, /group_select\/glow/, 'the match must pin the full path, not a bare name');
  assert.doesNotMatch(DISC_JS, /node\.name==='glow'\]?\)?return/, 'a bare name match would hide the other glow nodes');
  // 不许退回「调混合/调透明度」这两种被实测否掉的写法
  assert.doesNotMatch(DISC_JS, /group_select\/glow'\)\]?\)?return [{](?:style:[{][^}]*mixBlendMode|imageBlend)/, 'blending was tried and still leaves a green tint on the face');
  // show:false 不得带在 group_select 上 —— 那会连括号一起关掉
  const grp = /node\.name==='group_select'\)return [{]([^}]*)[}]/.exec(DISC_JS);
  assert.ok(grp, 'the group_select binding must exist');
  assert.equal(grp[1].trim(), 'show:selected', 'group_select must still follow selection, or the brackets vanish too');
  // imageBlend 入口已随 glow 一起撤掉，不留死代码
  assert.doesNotMatch(DISC_JS, /imageBlend/, 'the imageBlend hook has no user left; remove it with the glow');
});
