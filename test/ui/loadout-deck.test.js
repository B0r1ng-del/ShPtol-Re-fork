// 物资调配处 deck（卡片视图）：干员调配 tab 的另一种排法。
//
// 来自旧 UI PR #643 的 keep 清单（`docs/history/0.3.1.md` §34.34 里「the 物资调配处 card view」）。#643 本身从未合并；
// 它的界面由维护者拆成 7 个 PR 进 0.3.1，卡片视图是留到最后的那块之一。
//
// 这里钉五件事：
//   1. 两个视图都在、可切换，选择记在本机（`loadout.view`）；
//   2. 卡片按 tier 分组，组头是罗马数字 + 数量；
//   3. 卡片上的技能 / 模组 / 潜能 / 替补标记来自与列表**同一套** handler 与数据；
//   4. 甄选干员卡只在 5 / 6 阶出现，且**筛选时不出现**（筛选后只剩真正命中的干员）；
//   5. 卡片视图不新增协议消息、不写服务端 —— 它只是同一份状态的另一种画法。
//
// Run: node --test test/ui/loadout-deck.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('两个视图都在，且选择记在本机', () => {
  const src = read('public/js/screens/loadout.js');
  assert.match(src, /const VIEW_PREF = 'loadout\.view'/);
  assert.match(src, /export const loadoutViewPref = \(\) => \(loadPref\(VIEW_PREF, 'deck'\) === 'list' \? 'list' : 'deck'\)/);
  // the deck branch holds two tabs: 干员 (DeckView) and 道具 (ItemCodex)
  assert.match(src, /deckTab === 'items'/, '道具 tab 的分支');
  assert.match(src, /<\\?\$\{DeckView\}/);
  assert.match(src, /<\\?\$\{ItemCodex\}/, '道具 tab');
  assert.match(src, /<\\?\$\{RosterRow\}/);
  // ★ 需求方 2026-10-24: the 卡片 / 列表 toggle is gone — the deck is the only view offered
  assert.doesNotMatch(src, /class="lo-viewtoggle"/, '列表切换按钮已删除');
  // ★ 2026-11-21 第 9 轮：底部阶位栏 DeckBar 已按用户要求整块删除（离线演示版对 .lo-bbar / .lo-tmark 零命中），
  // 组件不在，『底栏与滚动容器同级』那条结构约束随之消失；它的三项功能迁到了 header 的 .lo-top__actions。
  assert.doesNotMatch(src, /function DeckBar\(/, '底部阶位栏已删除');
});

test('卡片按 tier 分组，组头是罗马数字 + 数量', () => {
  const src = read('public/js/screens/loadout.js');
  assert.match(src, /const TIERS = \[1, 2, 3, 4, 5, 6\]/);
  assert.match(src, /TIERS\.map\(\(tier\) => \(\{ tier, items: list\.filter\(\(c\) => c\.tier === tier\) \}\)\)/);
  // the marker is the TierMark component (official shopLevelSprite, the CSS NO. + numeral as its fallback); the numeral
  // and the count are pinned there by loadout-cards.test.js, so this one pins that the group draws it with its count
  assert.match(src, /<\\?\$\{TierMark\} m=\$\{m\} tier=\$\{g\.tier\} count=\$\{g\.items\.length\}/, '组头带阶位与数量');
  assert.match(src, /data-tier=\$\{g\.tier\}/);
});

test('卡片与列表用同一套 handler 与数据（技能 / 模组 / 潜能 / 替补）', () => {
  const src = read('public/js/screens/loadout.js');
  // upstream v0.3.2 renamed the fork's OpCard to DeckCard (and added the 快速配置 columns); the card's data and handlers
  // are the point, and they are still the list's own
  const i = src.indexOf('export function DeckCard(');
  assert.ok(i > 0, 'DeckCard 在');
  const body = src.slice(i, src.indexOf('function DiyDeckCard(', i));
  // 同一套解析函数
  assert.match(body, /const choice = effectiveChoice\(entries, chess, golden\)/);
  assert.match(body, /const opt = chessOptions\(chess, golden\)/);
  assert.match(body, /const cv = cultivationView\(chess\.charId, ops\)/);
  // 技能 / 模组 / 潜能 / 替补
  // #103：立绘角上那两个方块图标（.lo-op__kit）按所有者要求删掉了，技能与模组改由卡片右侧的
  // 快捷列渲染 —— QuickSkill / QuickModule 内部仍是同一个 SkillIcon / ModuleGlyph，数据同源。
  assert.match(body, /<\\?\$\{QuickSkill\} key=\$\{s\.index\} m=\$\{m\} opt=\$\{s\}/);
  assert.match(body, /<\\?\$\{QuickModule\} key=\$\{mo\.id\} m=\$\{m\} opt=\$\{mo\}/);
  assert.match(body, /onPick=\$\{\(skill\) => onChange\(chess\.chessId, \{ skill \}\)\}/);
  assert.match(body, /onPick=\$\{\(module\) => onChange\(chess\.chessId, \{ module \}\)\}/);
  assert.match(body, /<\\?\$\{PotPips\} n=\$\{cv\.potential\}/);
  assert.match(body, /notOwned \? html`<span class="lo-op__ribbon"/);
  // 已调整的标记与列表同源
  assert.match(body, /const changed = choice\.changed \|\| cv\.changed/);
  // 点卡片 = 选中（与列表同一个 pick）
  assert.match(body, /onClick=\$\{\(\) => onPick\(chess\.chessId\)\}/);
});

test('甄选干员卡只在 5 / 6 阶，筛选时不出现', () => {
  const src = read('public/js/screens/loadout.js');
  const i = src.indexOf('function DiyDeckCard(');
  const body = src.slice(i, src.indexOf('function useDragScroll(', i));
  assert.match(body, /const mine = slots\.filter\(\(s\) => s\.tier === tier\)/, '按阶位取名额');
  assert.match(body, /if \(!mine\.length\) return null/, '没有名额就不画');
  // 组过滤：筛选后只留真正有干员的组，且不补甄选卡
  assert.match(src, /\.filter\(\(g\) => g\.items\.length \|\| \(!filtered && diySlots\.some\(\(s\) => s\.tier === g\.tier\)\)\)/);
  assert.match(src, /\$\{!filtered \? html`<\\?\$\{DiyDeckCard\}/);
});

test('道具图鉴：只列可买的装备，按阶位分组，点开看基础 / 进阶效果', async () => {
  const { codexItems } = await import('../../public/js/screens/loadout.js');
  const items = {
    a: { id: 'a', itemType: 'EQUIP', tier: 1, price: 2, name: 'A' },
    hidden: { id: 'hidden', itemType: 'EQUIP', tier: 1, hideInShop: true },
    golden: { id: 'golden', itemType: 'EQUIP', tier: 2, isGolden: true },
    consume: { id: 'consume', itemType: 'CONSUME', tier: 1 },
    b: { id: 'b', itemType: 'EQUIP', tier: 2, price: 4, name: 'B' },
  };
  assert.deepEqual(codexItems(items).map((x) => x.id), ['a', 'b'], '只留可买的装备，按阶位排序');
  assert.deepEqual(codexItems(null), [], '没有数据时是空列表');

  const src = read('public/js/screens/loadout.js');
  const i = src.indexOf('function ItemCodex(');
  const body = src.slice(i, src.indexOf('function ItemDetail(', i));
  assert.match(body, /TIERS\.map\(\(tier\) => \(\{ tier, items: items\.filter\(\(x\) => x\.tier === tier\) \}\)\)/, '按阶位分组');
  assert.match(body, /onClick=\$\{\(\) => onOpen\(idx\)\}/, '点开详情');
  const d = src.indexOf('function ItemDetail(');
  const detail = src.slice(d, src.indexOf('function DeckBar(', d));
  assert.match(detail, /基础 & 进阶效果|基础效果/, '基础效果标题');
  assert.match(detail, /进阶效果/, '进阶效果');
  assert.match(detail, /it\.goldenId \? all\?\.\[it\.goldenId\]/, '进阶形态按 goldenId 取');
});

// ★ 2026-11-21 第 9 轮 + 第 12 轮 F1：底部阶位栏（DeckBar）与迁到 .lo-top__seg 的「干员 / 道具」切页都已按用户要求
// 删除 —— 离线演示版对 .lo-bbar / .lo-tmark / deckTab / lo-top__seg 全部零命中。道具的真正入口是 lo-tab →
// setTab('items')。这里改为守护「删干净了」+「业务分支还在」（只删视觉入口，不删业务）。
test('底部阶位栏与顶部切页都已删除，但道具分支保留', () => {
  const src = read('public/js/screens/loadout.js');
  assert.doesNotMatch(src, /function DeckBar\(/, 'DeckBar 已删除');
  assert.doesNotMatch(src, /onDeckTab\(/, '切页回调已删除');
  // the deleted entry only survives in the explanatory comment (loadout.js:1305) — no rendered class, no CSS rule
  assert.doesNotMatch(src, /class="lo-top__seg"/, '顶部切页视觉入口已删除');
  assert.doesNotMatch(read('public/css/screens/loadout.css'), /\.lo-top__seg/, '切页的样式也已删除');
  assert.match(src, /deckTab === 'items'/, '道具分支保留（只删视觉入口，不删业务）');
  assert.match(src, /<\\?\$\{ItemCodex\}/, 'ItemCodex 仍在渲染');
});

test('★ 卡片视图不碰服务端：没有新协议消息，也不发请求', () => {  const src = read('public/js/screens/loadout.js');
  const i = src.indexOf('// ---- 物资调配处 deck');
  assert.ok(i > 0, 'deck 段在');
  const deck = src.slice(i, src.indexOf('// ---- detail', i));
  assert.doesNotMatch(deck, /net\.request|msgType|'room\./, '卡片视图只是另一种画法，不新增消息');
  assert.doesNotMatch(deck, /fetch\(/, '不发请求');
});

// ★ 2026-11-21 第 9 轮删 DeckBar 时，`onJump=${jumpTier}` 的调用点一并去掉，`jumpTier` 因此不再被调用；
// `jumpTo` 初值是 null 且再无 setter 被调用 ⇒ DeckView 里那段「滚到该阶位」的 effect 是**不可达的死链路**。
// 原先这条测试钉的是 `onJump=${jumpTier}` 这个早已消失的调用点。保留仍然活着的那一半：DeckView 的偏移量必须按
// **滚动容器**用 getBoundingClientRect 量（offsetLeft 会被 .lo-deck 自己的 padding 带偏 —— 这是当年修过的真 bug）。
test('★ 卡片视图滚动偏移按容器量（不许用 offsetLeft）', () => {
  const src = read('public/js/screens/loadout.js');
  const i = src.indexOf('function DeckView(');
  assert.ok(i > 0, 'DeckView 在');
  const end = src.indexOf('function DiyDeckCard(', i);
  const body = src.slice(i, end > 0 ? end : i + 6000);
  assert.match(body, /const secR = toLogicalRect\(sec\), elR = toLogicalRect\(el\);/);
  assert.match(body, /const left = secR\.left - elR\.left \+ el\.scrollLeft;/,
    '按滚动容器量偏移');
  assert.doesNotMatch(body, /\.offsetLeft\b/, '不许用 .offsetLeft');
  assert.match(body, /el\.scrollTo\(\{ left: Math\.max\(0, left - 12\)/, '真的滚动容器');
  // the scroll targets the tier section by data-tier, not by DOM order
  assert.match(body, /querySelector\(`\.lo-tgroup\[data-tier="\$\{jumpTo\.tier\}"\]`\)/, '按阶位找 section');
  // ★ 已知死代码（不在本轮修）：jumpTier 无调用者、jumpTo 无 setter。留一条显式记录，将来清理时一眼看到。
  assert.doesNotMatch(src, /onJump=\$\{jumpTier\}/, 'onJump 调用点已随 DeckBar 删除');
});
