// BOSS 胶囊红色横幅两端 boss_frame 的镜像。
// 静态用例：钉住「右端两个必须镜像、左端两个不得镜像」。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ENGINE = new URL('../../public/js/ui/capsule/bossEngine.js', import.meta.url);
const DATA = new URL('../../public/js/ui/capsule/boss.js', import.meta.url);
const engine = readFileSync(ENGINE, 'utf8');
const data = readFileSync(DATA, 'utf8');

const RIGHT_NUM = 'group_boss/group_normal/root_num/frame_right';
const RIGHT_HP = 'group_boss/group_normal/root_hp/frame_right';
const LEFT_NUM = 'group_boss/group_normal/root_num/frame_left';
const LEFT_HP = 'group_boss/group_normal/root_hp/frame_left';

test('两个 frame_right 都在镜像表里，且镜像值为 -1', () => {
  const table = engine.slice(engine.indexOf('const FRAME_MIRROR'), engine.indexOf('};', engine.indexOf('const FRAME_MIRROR')));
  assert.ok(table.includes(RIGHT_NUM), 'num 的 frame_right 必须在 FRAME_MIRROR 里');
  assert.ok(table.includes(RIGHT_HP), 'hp 的 frame_right 必须在 FRAME_MIRROR 里');
  const negCount = (table.match(/\[-1, 1, 1\]/g) || []).length;
  assert.equal(negCount, 2, '两条镜像值必须都是 [-1, 1, 1]，实际 ' + negCount);
});

test('frame_left 不得出现在镜像表里 —— 它本来就是 [', () => {
  const table = engine.slice(engine.indexOf('const FRAME_MIRROR'), engine.indexOf('};', engine.indexOf('const FRAME_MIRROR')));
  assert.ok(!table.includes(LEFT_NUM), 'num 的 frame_left 不该被镜像');
  assert.ok(!table.includes(LEFT_HP), 'hp 的 frame_left 不该被镜像');
});

test('镜像必须经 FRAME_MIRROR 兜底读取，而不是写在 DEF 里', () => {
  // DEF 会被 play()/reset() 的 `delete DEF[p]._sc` 清空，所以静态值只能住在引擎常量表。
  assert.ok(/d\._sc \|\| FRAME_MIRROR\[p\] \|\| \[1, 1, 1\]/.test(engine),
    '读取行必须是 d._sc || FRAME_MIRROR[p] || [1,1,1] —— 动画曲线优先于静态镜像');
  assert.ok(/delete DEF\[p\]\._sc/.test(engine), 'play() 清理 _sc 的逻辑必须还在（这是选常量表的理由）');
});

test('boss.js 仍是手工移植的数据，不是生成物', () => {
  // 若哪天它变成生成物，镜像值写进 DEF 才合理，本用例会提醒重新评估。
  assert.ok(data.includes('移植自'), 'boss.js 头部必须保留「移植自」注释');
  assert.ok(data.includes('原文数据，未改数值'), 'boss.js 必须仍是原样数据');
});