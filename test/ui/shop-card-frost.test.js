import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CSS = readFileSync(join(ROOT, 'public/css/battle-shop-ui/20261030-r1/battle-shop.css'), 'utf8');
const SHOP = readFileSync(join(ROOT, 'public/js/ui/shopBar.js'), 'utf8');

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, String());
const BARE = stripComments(CSS);

/** The LAST `.scard.is-frozen::after{...}` block — later rules win at equal specificity. */
function lastAfterRule() {
  const at = BARE.lastIndexOf('.scard.is-frozen::after{');
  assert.ok(at > 0, 'the frozen-card ::after rule must exist');
  const end = BARE.indexOf('}', at);
  return BARE.slice(at, end);
}

/** Grab the last rule body for one frozen-card child. */
function lastFrozenRule(sel) {
  const at = BARE.lastIndexOf('.scard.is-frozen ' + sel + '{');
  assert.ok(at > 0, 'missing rule for ' + sel);
  return BARE.slice(at, BARE.indexOf('}', at));
}

const zOf = (rule) => Number(/z-index:\s*(\d+)/.exec(rule)?.[1] ?? NaN);

test('the frost layer stack is frost < badge < confirm', () => {
  // 第 78 轮：霜提到 7 之后，同层的雪花角标被伪元素盖住了（::after 在所有同级子元素之后绘制）。
  // 这三个值是同一组，改任一个都要重算：霜 7 < 角标 8 < 确认 9。
  const frost = zOf(lastAfterRule());
  const ice = zOf(lastFrozenRule('.scard__ice'));
  const confirm = zOf(lastFrozenRule('.scard__confirm'));
  assert.equal(frost, 7, 'the frost sits above .scard__top (6) and .scard__body (5)');
  assert.ok(ice > frost, 'the snowflake badge must stay above the frost, got ' + ice + ' vs ' + frost);
  assert.ok(confirm > ice, 'the confirm strip must stay above the badge, got ' + confirm + ' vs ' + ice);
});

test('the frost is one full-card layer carved by a mask, not stacked bands', () => {
  // 两条带（bottom 46% + top 24%）在图片自身边界上是硬切边 —— mask 的羽化作用在合成层上，
  // 图片在 24% 处就没了，羽化作用在空白上 ⇒ 顶部留一块方角矩形（用户：「顶上多了一块」）。
  const rule = lastAfterRule();
  const iceHeights = [...rule.matchAll(/ice_matte\.png"\)\s*center\s*\/\s*100%\s*(\d+)%/g)].map((m) => Number(m[1]));
  assert.ok(iceHeights.length >= 1, 'the ice layer must be present');
  assert.ok(iceHeights.every((v) => v === 100), 'every ice layer must span the full card height, got ' + iceHeights.join(','));
  assert.ok(/ice_matte\.png"\)\s*center\s*\/\s*100%\s*100%/.test(rule), 'the ice must be one full-card layer');
  assert.doesNotMatch(rule, /\bbottom\/\s*100%\s*\d+%/, 'a bottom-anchored band would reintroduce the seam');
});

test('the frost masks the upper half so the portrait stays readable', () => {
  const rule = lastAfterRule();
  assert.match(rule, /mask-image:\s*linear-gradient\(to bottom/, 'the coverage must come from a vertical mask');
  // 上半段必须透明（立绘 + 等阶清晰），名字带 85%–97% 必须落在实霜区。
  assert.match(rule, /rgba\(0,0,0,0\)\s*0%,\s*rgba\(0,0,0,0\)\s*\d+%/, 'the top must start fully transparent');
  assert.match(rule, /#000\s*\d+%,\s*#000\s*100%/, 'the bottom must finish fully opaque');
});

test('the frost no longer cuts a hole for the name band', () => {
  // 旧 :1170 用 --ice-hole 在 84%-99% 把霜压到 0（给名字挖洞）—— 第 77 轮作废。
  const rule = lastAfterRule();
  assert.doesNotMatch(rule, /ice-hole/, 'the name-band hole must be gone');
});

test('the name stays legible under the frost', () => {
  const rule = lastFrozenRule('.scard__name');
  assert.match(rule, /text-shadow/, 'the name needs a glow/shadow to stay legible');
  assert.match(rule, /text-stroke/, 'the name needs an outline against white frost');
});

test('the dead canvas overlay is gone from the card component', () => {
  // FrostOverlay 定义了却从未渲染 —— canvas.scard__frost 在页面里不存在。
  assert.doesNotMatch(SHOP, /FrostOverlay/, 'the never-rendered FrostOverlay must not come back');
  assert.doesNotMatch(SHOP, /paintFrost/, 'the unused paintFrost import must be gone');
});
