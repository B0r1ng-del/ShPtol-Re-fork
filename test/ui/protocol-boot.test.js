// The pre-game screens (ui/protocolBoot.js 协议启动！, ui/turnBanner.js 请选择策略, css/screens/protocol-boot.css): the
// card layout, the official sprites they draw, the wiring (screens/game.js: the screen once its art is in, else the
// 0.3.0 banner, fading when BATTLE_CHECK ends; screens/bandDraft.js: the band) and the stylesheet's rules. In a browser:
// test/ui/protocol-boot.e2e.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const B = await import('../../public/js/ui/protocolBoot.js');

test('bootLayout: 01 / 03 left, 02 / 04 right with a line each into the ship; a solo run one card in the middle', () => {
  const four = B.bootLayout(4);
  assert.deepEqual(four.map((s) => s.side), ['l', 'r', 'l', 'r']);
  assert.deepEqual(four.map((s) => [s.x, s.y]), [[172, 414], [1233, 414], [172, 580], [1233, 580]]);
  for (const s of four) {
    assert.equal(s.from[1], s.y + 63, 'the line leaves the card at its middle');
    assert.ok(s.to[0] > 880 && s.to[0] < 1040 && s.to[1] > 480 && s.to[1] < 640, 'into the ship');
  }
  assert.deepEqual(B.bootLayout(1), [{ x: 703, y: 645, side: 'c' }]);
  assert.equal(B.bootLayout(3).length, 3);
  assert.equal(B.bootLayout(0).length, 1);
});

test('the official sprites, all in the asset list; no drawn stand-ins; not ready without them', () => {
  const ui = JSON.parse(read('data/assets.json')).ui;
  const js = read('public/js/ui/protocolBoot.js');
  const keys = js.match(/const ART = \[([^\]]+)\]/)[1].match(/'([A-Za-z_0-9/]+)'/g).map((s) => s.slice(1, -1));
  assert.deepEqual(keys.sort(), ['battleReady/bg_mountain1', 'battleReady/bg_mountain2', 'battleReady/bg_ring', 'battleReady/bg_terrain',
    'battleReady/rhodes', 'battleReady/rhodes_outline', 'roundStartDialog/round_emoji_head', 'settle/common_logo']);
  for (const k of keys) assert.ok(k in ui, k);
  const banner = read('public/js/ui/turnBanner.js');
  for (const src of [js, banner]) for (const m of src.matchAll(/<\$\{Art\} k="([^"]+)"/g)) assert.ok(keys.includes(m[1]), m[1]);
  assert.doesNotMatch(banner, /<svg/, 'no drawn mark');
  assert.doesNotMatch(js, /<svg[^>]*>\s*<path/, 'no drawn logo');
  assert.equal(B.bootArtReady(), false, 'in Node (no Image) it never turns ready');
});

test('screens/game.js: 协议启动！ 的画面层已删除（第 181 轮），回合板不再等它', () => {
  const g = read('public/js/screens/game.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  // 旧的一套删掉之后，game.js 里不应再有协议启动的任何引用
  for (const sym of ['ProtocolBoot', 'preloadBootArt', 'bootArtReady', 'BOOT_LEAVE_MS', 'BOOT_MIN_MS', 'setBoot', 'bootLeaving']) {
    assert.doesNotMatch(g, new RegExp('\\b' + sym + '\\b'), sym + ' 已从 game.js 移除');
  }
  // ★ 第 183 轮：回合板 RoundPopup 也已删除 —— 局内不再有任何居中交接浮层。
  assert.doesNotMatch(g, /RoundPopup|roundPop/);
});

test('the pre-game end fits the official 3 s BATTLE_CHECK: only the draft hold is left (第 181 轮删掉协议启动！)', () => {
  const g = read('public/js/screens/game.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  const hold = Number(g.match(/export const DRAFT_HOLD_MS = (\d+);/)[1]);
  // activity_table autoChessData.enterStepList BATTLE_CHECK (协议启动) time 3 → data/config.json timers.battleCheck
  const config = JSON.parse(read('data/config.json'));
  assert.equal(config.timers.battleCheck, 3);
  assert.deepEqual(config.timers.enterSteps.find((s) => s.step === 'BATTLE_CHECK'), { step: 'BATTLE_CHECK', time: 3, hint: 0, title: '协议启动' });
  // 协议启动！ 的画面层已删除 ⇒ BATTLE_CHECK 的等待只剩「已选定策略」这一屏，必须装得进官方 3 s
  assert.ok(hold <= config.timers.battleCheck * 1000, hold + ' ms inside BATTLE_CHECK');
  assert.ok(hold >= 500, 'the last pick still lands on screen');
  assert.doesNotMatch(g, /BOOT_MIN_MS|BOOT_LEAVE_MS/, 'no splash timing left');
  // The held draft no longer fades out: 第72轮 (the owner) removed the 收起/淡出 pass, and .draft.is-held carries no
  // animation any more — it stays fully on screen for the whole hold and is only made inert (bandDraft.js).
  const draft = read('public/css/screens/draft.css');
  assert.doesNotMatch(draft, /\.draft\.is-held \{[^}]*animation:/, 'the held draft does not fade (it is held, not dismissed)');
  assert.equal(hold, 700, 'DRAFT_HOLD_MS is the whole hold');
  // the held screen is only to look at
  assert.match(read('public/js/screens/bandDraft.js'), /inert=\$\{held \? true : undefined\}/);
});

test('screens/bandDraft.js: the 请选择策略 band and the 轮到你 sound, co-op and solo alike (the maintainer, 2026-10-21), once the art is in — at most TURN_BANNER_LATE_MS late — never with reduced motion', () => {
  const d = read('public/js/screens/bandDraft.js');
  // (§35.18's leftover: a cold cache skipped the solo band at 1 s — the sprites are fetched early, the band waits for them)
  assert.match(d, /useEffect\(\(\) => \{ preloadBootArt\(\); \}, \[\]\);\n\s+const \[turnBanner, setTurnBanner\] = useState\(0\);/, 'fetched as the draft mounts');
  // ★ setPeek 随旧版详情面板一起删掉了（现在用 detailOpen/setDetailOpen），所以这里不再钉它 ——
  //   钉的是这条真正的契约：我的回合一到就响 yourTurn，然后等美术就位再放 请选择策略。
  assert.match(d, /if \(!myTurn\) return undefined;\n\s+audio\.sfx\('yourTurn'\);\n\s+if \(reducedMotion\(\)\) return undefined;\n\s+const since = Date\.now\(\);\n\s+return onBootArt\(\(\) => \{ if \(Date\.now\(\) - since <= TURN_BANNER_LATE_MS\) setTurnBanner\(\(n\) => n \+ 1\); \}\);/);
  assert.doesNotMatch(d, /setPeek\b/, 'the deleted peek state must never come back (it crashed the draft screen)');
  assert.doesNotMatch(d, /if \(!solo\) audio\.sfx\('yourTurn'\)/, 'no co-op-only sound');
  const banner = read('public/js/ui/turnBanner.js');
  assert.match(banner, /export const TURN_BANNER_LATE_MS = 5000;/, 'a bounded wait [ASSUMED], not the 1 s that skipped a cold cache');
  assert.match(banner, /pointer-events none/);
  // the band never takes a click while it plays late over a turn under way
  assert.match(read('public/css/screens/protocol-boot.css'), /\.tbanner \{[^}]*pointer-events: none;/);
  assert.doesNotMatch(banner, /co-op only/);
  assert.match(banner, /\[ASSUMED\] for solo/);
  const boot = read('public/js/ui/protocolBoot.js');
  assert.match(boot, /export function onBootArt\(fn\) \{/);
  // an early call before the art list is in starts nothing and leaves the next call free to start it
  assert.match(boot, /if \(bootArt !== null \|\| typeof Image !== 'function'\) return;\n\s+const assets = data\.get\('assets'\);\n\s+if \(!assets\) return;[^\n]*\n\s+bootArt = false;/);
  // main.js: a room entered (a match is near) starts them once the art list is in
  assert.match(read('public/js/main.js'), /data\.loadAll\(GAME_FILES\)\.then\(\(\) => preloadBootArt\(\), \(\) => \{\}\);/);
  assert.match(d, /<\$\{TurnBanner\} key=\$\{turnBanner\} onDone=\$\{\(\) => setTurnBanner\(0\)\} \/>/);
});

test('the stylesheet keeps only 请选择策略（.tbanner）; the .pboot rules left with the screen（第 181 轮）', () => {
  const css = read('public/css/screens/protocol-boot.css');
  // ★ 第 181 轮：协议启动！的画面层已删除，.pboot* 与 pboot-* keyframes 一并移除。
  //   本文件现在只剩「请选择策略」横幅（ui/turnBanner.js）的 .tbanner*。
  assert.doesNotMatch(css, /\.pboot\b/, '.pboot 规则已删除');
  assert.doesNotMatch(css, /@keyframes pboot-/, 'pboot-* keyframes 已删除');
  assert.match(css, /\.tbanner \{/, '.tbanner 保留（请选择策略仍要用）');
  // every keyframe it uses is defined
  const used = new Set([...css.matchAll(/animation:\s*([^;]+);/g)]
    .flatMap((m) => m[1].split(',').map((p) => p.trim().split(/\s+/)[0]))
    .filter((n) => n.startsWith('tbanner-')));
  for (const n of used) assert.match(css, new RegExp('@keyframes ' + n + ' \\{'), n);
  assert.ok(used.size >= 3, [...used].join(','));
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /:has\(/);
  assert.doesNotMatch(css, /--t\s*:/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n\s+\.tbanner \{ display: none; \}/);
  // ★ 第 181 轮：本文件被裁到只剩 .tbanner*，所以 index.html 上带了 ?v= 让浏览器重新取；断言只钉路径。
  for (const page of ['public/index.html', 'public/dev/game-mock.html']) assert.match(read(page), /href="\/css\/screens\/protocol-boot\.css(\?v=[^"\s]*)?"/, page);
});
