// test/ui/ui-leftovers-3533.test.js — the §35.18 UI leftovers fixed in 0.3.2 (DESIGN §35.51), pinned in the stylesheets
// and the markup; the browser checks are test/ui/room-fit.e2e.test.js and lobby-hub.e2e.test.js (text-fit) and the
// measurements in §35.51.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const css = (rel) => readFileSync(path.join(ROOT, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const block = (text, head) => {
  const i = text.indexOf(head);
  assert.ok(i >= 0, head);
  let depth = 0;
  for (let j = text.indexOf('{', i); j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}' && --depth === 0) return text.slice(i, j + 1);
  }
  return text.slice(i);
};

test('the 机变 overlay leaves the corner\'s buttons uncovered: they wrap within its 2.8rem column, a phone\'s overlay starts past them', () => {
  const panels = css('public/css/screens/game-panels.css');
  assert.match(panels, /\.spov \{ position: absolute; inset: 0 0 0 2\.8rem;/);
  assert.match(block(panels, '@media (min-width: 768px) {\n  .gm.has-sp .gm__corner'),
    /\.gm\.has-sp \.gm__corner \{ flex-wrap: wrap-reverse; align-content: flex-start; max-width: calc\(2\.8rem - \.24rem - \.1rem\); \}/);
  const dev = css('public/css/devices.css');
  // the coarse phone's overlay starts past the corner's wrapped width (measured in the browser: mock.e2e's 「the 机变
  // overlay leaves every corner button clickable」, elementFromPoint at each button's centre, wide windows and a phone)
  assert.match(dev, /\.gm\.has-sp > \.spov \{ left: calc\(max\(2\.8rem,/);
  assert.match(dev, /\.gm\.is-collapsed\.has-sp \.gm__corner \{ flex-wrap: wrap-reverse;/);
});

test('选择模拟协议 in a portrait window keeps the .5rem the chosen card slides into', () => {
  const lobby = css('public/css/screens/lobby.css');
  assert.match(lobby, /\.proto-list \{[^}]*padding: \.07rem \.06rem \.07rem \.5rem;/);
  assert.match(lobby, /\.pcard\.is-on \{ transform: translateX\(-\.44rem\);/);
  const portrait = block(lobby, '@media (max-aspect-ratio: 1/1) {');
  assert.doesNotMatch(portrait, /\.proto-list[^{]*\{[^}]*padding-left/);
  assert.match(portrait, /\.proto-foot \{ padding-left: \.1rem; \}/);
});

test('short screens: the empty key field takes the placeholder\'s size; 同盟模拟\'s line above its entry keeps 「1–4 名博士」', () => {
  const lobby = css('public/css/screens/lobby.css');
  const short = lobby.slice(lobby.indexOf('@media (max-height: 520px) {'));
  const ph = /\.ally-key input::placeholder \{ font-size: (clamp\([^;]+\)); \}/.exec(short)?.[1];
  assert.ok(ph, 'the placeholder\'s size');
  assert.ok(short.includes(`.ally-key input:placeholder-shown { font-size: ${ph}; }`), 'the empty field at the same size');
  assert.match(lobby, /\.hub-entry__short \{ display: none; \}/);
  assert.match(short, /\.hub-entry__long \{ display: none; \}\s*\.hub-entry__short \{ display: inline; \}/);
  const js = readFileSync(path.join(ROOT, 'public/js/screens/lobby.js'), 'utf8');
  assert.match(js, /pointShort: N_\('1–\{n\} 名博士'\)/);
  assert.match(js, /<span class="hub-entry__long">\$\{t\(card\.points\[0\], card\.pointParams\)\}<\/span><span class="hub-entry__short">\$\{t\(card\.pointShort, card\.pointParams\)\}<\/span>/);
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) {
    const pack = JSON.parse(readFileSync(path.join(ROOT, `public/i18n/${lang}.json`), 'utf8'));
    assert.match(pack['1–{n} 名博士'], /\{n\}/, lang);
  }
});

test('text-fit: ellipsis exceptions stay scoped; only player names may break inside a word', () => {
  const src = readFileSync(path.join(ROOT, 'test/e2e/text-fit.mjs'), 'utf8');
  assert.match(src, /webkitLineClamp/);
  // §35.23.12: callers may allow the compact version pill while checking its accessible name and bounds.
  assert.ok(src.includes("export function textProblems(rootSel, extraEllipsis = '')"));
  assert.ok(src.includes("if (!cut.matches(`.seat__name, .specbar__who, .room-mode${extraEllipsis ? `, ${extraEllipsis}` : ''}`)) out.push(`ellipsis ${label}`);"));
  assert.match(src, /!breakOk\(p, c\) && !el\.closest\('\.seat__name'\)/);
});

test('the room: a 确认 that drops a plugin mode says so to the host', () => {
  const js = readFileSync(path.join(ROOT, 'public/js/screens/room.js'), 'utf8');
  assert.match(js, /if \(!\(await setDifficulty\(d\)\)\) return;\n\s+savePref\('lobby\.difficulty', d\);\n[^\n]*\n\s+if \(pluginMode\) toast\(t\('已退出插件模式「\{name\}」', \{ name: pluginMode \}\), 'info'\);/);
});

test('the other event screens at a big 文字大小: 成就统计\'s banner, the briefing\'s header, 已被选择, the top bar\'s ping, the loadout card view', () => {
  const stats = css('public/css/screens/stats.css');
  assert.match(stats, /\.achv__banner \{[^}]*min-height: \.74rem;/);
  assert.doesNotMatch(stats, /\.achv__banner \{[^}]*[^-]height: \.74rem/);
  assert.match(stats, /\.achv__title \{[^}]*grid-template-areas: "mark en" "mark name";/);
  assert.doesNotMatch(stats, /margin: 0 0 0 -\.9rem/, 'the name no longer slides under the decorative ALLIANCE');
  const brief = css('public/css/screens/briefing.css');
  const briefShort = block(brief, '@media (max-height: 520px) {');
  for (const r of [/\.stephead__micro \{ display: none; \}/, /\.stephead__guide \.btn__label \{ display: none; \}/]) assert.match(briefShort, r);
  // the review: the bars grow at every height (1024×600 at 特大 too), the micro gives way at 大 / 特大 up to 640 px
  assert.match(brief, /\.brief \.brief-h \{[^}]*height: auto; min-height: \.66rem;/);
  assert.match(block(brief, '@media (max-height: 640px) {'), /:root\[data-text="xl"\] \.stephead__micro \{ display: none; \}/);
  assert.match(readFileSync(path.join(ROOT, 'public/js/ui/matchEnemies.js'), 'utf8'), /<b>\$\{slashBreaks\(name\)\}<\/b>/);
  // ★ 2026-11-24 更新（依据 §125，源码改动有意且功能正确，不恢复旧结构）：
  // draft.css 在 2026-11-21 的改写里撤掉了整页的 draft 专属 stephead / dturn / draft-skip 规则，
  // 改为由 decision-fit.css 接管（.screen.draft .stephead__right 用 grid，短屏断点 500px）；
  // matchChrome.js 的 StepHeader 也早已去掉 head 参数与 has-status 类（状态改走 status prop 渲染 .stephead__status），
  // 而 bandDraft.js:449 / briefing.js:62 都不传 head ⇒ .has-status 在当前实现里根本不会出现。
  // 因此这里改钉「短屏自适应已在 decision-fit.css 生效」这个当前事实，并保留仍然成立的 文字大小 与语言断行契约。
  const draftFit = css('public/css/decision-fit.css');
  assert.match(draftFit, /\.screen\.draft \.stephead__right \{ display:grid;grid-template-columns:auto auto auto;grid-template-rows:30px 30px;/);
  assert.match(draftFit, /@media\(max-height:500px\) \{ \.screen\.draft \.stephead__right \{ grid-template-rows:28px 28px;/);
  const draftCss = css('public/css/screens/draft.css');
  // 姓名卡在 2026-11-21 的改写里改成**单行 + 省略**（原来是 520px 断点下的两行 clamp，
  // 以及 :lang(ja)/:lang(ko) 的断行特例；JS 侧 .dband__name 已不参与多行排版）。
  // 这里钉当前口径：nowrap 单行，且 tile 被占用时让位给 .dband__taken。
  assert.match(draftCss, /\.dband__name \{ font-size: calc\(\.16 \* var\(--t\)\); font-weight: 700; color: var\(--text-hi\); white-space: nowrap; \}/);
  assert.match(draftCss, /\.dband__taken \{[^}]*white-space: nowrap;/);
  // §35.56: the step's name gives way by text size (大 / 特大), not by window width
  assert.doesNotMatch(draftCss, /@media \(max-width: 1440px\)/);
  assert.match(brief, /margin: \.1rem \.5rem max\(1\.6rem, calc\(\.76rem \+ \.58 \* var\(--t\)\)\);/);
  assert.match(briefShort, /\.brief \.stephead__name \{ min-width: 0; white-space: normal; text-wrap: balance;/);
  const panels = css('public/css/screens/game-panels.css');
  assert.match(panels, /\.spov \.rt:lang\(ko\), \.spov \.rt-note:lang\(ko\), \.spov \.rt-vup:lang\(ko\) \{ word-break: keep-all; overflow-wrap: break-word; \}/);
  assert.match(block(panels, '@media (max-height: 520px) {\n  .spov__titles'), /\.spov__sub \{ grid-row: 3; grid-column: 1 \/ -1;/);
  // ★ 策略页已整体换成原生外壳：stephead 那套（含 StepHeader / has-status）在 bandDraft.js 里一个都不剩，
  //   顶栏由 ui/nativePrepareShell.js 的 NativePrepareTopBar 画。这里钉当前的两项事实：
  //   ① 持牌态 is-held 仍挂在屏幕根节点上；② 顶栏用的是 NativePrepareTopBar。
  const bdJs = readFileSync(path.join(ROOT, 'public/js/screens/bandDraft.js'), 'utf8');
  assert.match(bdJs, /\$\{held \? ' is-held' : ''\}/);
  assert.match(bdJs, /<\$\{NativePrepareTopBar\}/);
  assert.doesNotMatch(bdJs, /StepHeader|stephead/, 'the native shell replaced the step header');
  assert.match(css('public/css/screens/game.css'), /\.gtop__net \.ping \{ height: auto; min-height: \.32rem; padding-top: 1px; padding-bottom: 1px; \}/);
  const lo = css('public/css/screens/loadout.css');
  assert.match(lo, /\.lo-top__note \{ margin: 0; max-width: min\(8\.4rem, 100%\);/);
  assert.match(lo, /\.lo-bbar__tiers \{[^}]*padding-top: max\(\.24rem, calc\(17px \* var\(--sp-ui, 1\)\)\); \}/);
  assert.match(block(lo, '@media (max-height: 520px) {\n  .lo-deck'), /\.lo-diy__frame \{ width: 46%; \}/);
  const lobby = css('public/css/screens/lobby.css');
  assert.match(lobby, /\.ally-card__bar small \{[^}]*min-width: min\(100%, 10em\); white-space: normal; text-align: right;/);
  assert.match(lobby, /\.ally-card--create \.ally-card__bar \{ flex-wrap: wrap;/);
  assert.match(lobby, /\.ally-card__bar small:lang\(ko\) \{ word-break: keep-all;/);
});
test('the draft\'s name cards fall back to the default picture when an outfit\'s fails, as the seat cards do', () => {
  const js = readFileSync(path.join(ROOT, 'public/js/screens/bandDraft.js'), 'utf8');
  // ★ 决策顺序改成原生 prep-pcard 后，头像不再走 seatArtSrc（那是房间座位卡的取图函数）；
  //   名片底图改走 ui/namecards.js 的 NameCardLayer + namecardOf，失效回退由该组件自己负责。
  //   这里钉当前事实：名片层仍在、只在「自己那一行且有卡」时挂、且不吃 seatArtSrc。
  assert.match(js, /import \{ NameCardLayer, namecardOf \} from '\.\.\/ui\/namecards\.js';/);
  assert.match(js, /const myHasCard = !!namecardOf\(myBg\);/);
  assert.match(js, /myHasCard && isSelf \? html`<\$\{NameCardLayer\} card=\$\{myBg\} y=\$\{myBgY\} \/>` : null/);
  assert.doesNotMatch(js, /seatArtSrc/, 'the native order list has no seat-card art path');
  assert.match(css('public/css/screens/prepare-native.css'), /\.prep-pcard\.is-self,\n\.prep-pcard\.is-cur \{/);
});