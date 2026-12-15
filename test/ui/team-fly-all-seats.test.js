import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeFlyOps } from '../../public/js/ui/teamPanel.js';

// 用户 2026-12-13：「队友信息面板打开后，所有人的盟约信息和干员信息都展示出来，
// 不要点那个展示哪个。」
//
// ★ 渲染层没有「点谁显示谁」的开关：PlayerDetailBanner 的 row() 对每一行都无条件调用
//   renderBonds / renderOps，game.css 里也没有按点击显隐的规则。缺陷全在数据源：
//   mergeFlyOps 把「屏上那张战场」当优先层，peek 只补缺 —— 而 flyOpsFor 的 onField 只认
//   屏上那一张战场，天然最多给一个队友。于是 peek 缺席时结果恰好是「看谁的战场就显示谁的干员」。
//
// ★ 服务端这半本来就是常开的：server/match/match/peek.js 的 _peekVisible 返回
//   `ps.playerId !== viewer.playerId`，_peekSnapshot 一次就回「除自己外全部座位」。

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = rel => readFileSync(path.join(ROOT, rel), 'utf8');

test('peek wins for every seat it names', () => {
  // 关键在于**两层都非空**时谁说了算：旧实现 base 在后 ⇒ 屏上那一份覆盖 peek。
  const out = mergeFlyOps(
    { p1: [{ id: 'A' }], p2: [{ id: 'B' }] },
    { p2: [{ id: 'B2' }], p3: [{ id: 'C' }] },
  );
  assert.deepEqual(out.p2, [{ id: 'B2' }], 'peek must win over the on-screen board');
  assert.deepEqual(out.p3, [{ id: 'C' }], 'a seat only peek knows must still appear');
  assert.deepEqual(out.p1, [{ id: 'A' }], 'a seat only base knows is filled from base');
});

test('an empty peek list is a conclusion, not missing data', () => {
  // m.peek 在座位淘汰 / 准备期空场时发 []。旧实现用 `list.length` 过滤，
  // 等于把「确认没有干员」当成「没有值」丢掉，于是该行退回 base 的旧布局。
  const out = mergeFlyOps({ p2: [{ id: 'stale' }] }, { p2: [] });
  assert.deepEqual(out.p2, [], 'peek [] must be kept as the answer');
});

test('base only fills the keys peek does not name', () => {
  const out = mergeFlyOps({ p1: [{ id: 'A' }], p2: [{ id: 'B' }] }, { p1: [] });
  assert.deepEqual(out.p1, [], 'peek owns p1 even when empty');
  assert.deepEqual(out.p2, [{ id: 'B' }], 'base fills the seat peek omits');
});

test('neither layer naming a seat leaves the key absent', () => {
  const out = mergeFlyOps({}, {});
  assert.deepEqual(Object.keys(out), [], 'no phantom seats');
  const out2 = mergeFlyOps({ p1: [] }, null);
  assert.deepEqual(Object.keys(out2), [], 'an empty base list is not a seat either');
});

test('the client sends g.peek for every seat, spectators included', () => {
  // 观战 / 回放席原来传 onFlyToggle=null ⇒ 浮窗展开时 g.peek 永不发出 ⇒ 干员列必然全空。
  const game = read('public/js/screens/game.js');
  assert.doesNotMatch(game, /onFlyToggle=\$\{spectator \? null : actions\.peek\}/, 'spectators must subscribe too');
  assert.match(game, /onFlyToggle=\$\{actions\.peek\}/, 'the flyout toggle is always wired');
  // 服务端要放行，否则回 fail(ERR.SPECTATOR) 且浮窗仍然空着
  const platform = read('server/match/match/platform.js');
  assert.match(platform, /msg\.t === 'g\.peek'/, 'the spectator seat must be allowed to subscribe');
});

test('the detail card stacks above the expanded teammate panel', () => {
  // .dpanel 基础 z-index 是 9（game-panels.css），.team.has-fly 是 12 ⇒ 从浮窗点开的干员卡被压住。
  // 这不只是视觉：盟约 chip 的入口就在 .dpanel 里，实测重叠面积占其自身 54.4%，真实鼠标点不进去。
  const GAME_CSS = read('public/css/screens/game.css');
  const PANELS_CSS = read('public/css/screens/game-panels.css');
  const at = GAME_CSS.indexOf('.team.has-fly ~ .dpanel');
  assert.ok(at >= 0, 'a .dpanel override must exist beside the .bpop one');
  const selLine = GAME_CSS.slice(GAME_CSS.lastIndexOf('\n', at) + 1, GAME_CSS.indexOf('{', at)).trim();
  const open = GAME_CSS.indexOf('{', at);
  const rule = GAME_CSS.slice(open + 1, GAME_CSS.indexOf('}', open));
  const z = /z-index:\s*(\d+)/.exec(rule);
  assert.ok(z, 'the override must set a z-index');
  assert.equal(Number(z[1]), 13, 'must match the .bpop override, one above .team.has-fly (12)');
  // ★ :not(.has-sp) 必需：.gm.has-sp .dpanel 是 28 但只有 3 个类，本条 4 个类会把它压成 13
  assert.match(selLine, /:not\(\.has-sp\)/, 'must exclude the spectator ladder');
  assert.match(PANELS_CSS, /\.gm\.has-sp[^{]*\.dpanel[^{]*\{[^}]*z-index:\s*28/, 'the spectator ladder must still be 28');
  // 基础值不动，未展开时仍走原阶梯
  assert.match(PANELS_CSS, /\.dpanel \{[^}]*z-index:\s*9/, 'the base .dpanel z-index must stay 9');
  // 13 仍是上界内：不得压住整屏覆盖层
  assert.ok(Number(z[1]) < 20, 'must stay below .spov (20)');
});
