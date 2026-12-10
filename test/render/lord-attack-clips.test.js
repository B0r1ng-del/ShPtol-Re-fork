// 领主 (lord) 的两套普攻动作：`Attack` 是远程那一套（官方把领主归为 attackKind: 'ranged'），`Combat` 是近身那一套。
//
// 数据里两套一直在（281 个前骨架里 7 个同时有 Attack 和 Combat），但清单只解析出一套，`Combat` 从未被播放过。
// 现在：
//   server/sim/ai.js      'atk' 事件第 5 位 = 这一击是否近身（与 SUB.lord 的 dmgMul 同一几何判据）
//   render/app.js         case 'atk' 传 e[4] 给 onAttack
//   render/app/windup.js  前瞻同样传 e[4]（否则起手与正式攻击用不同 clip，动作回抽）
//   render/units.js       onAttack / windUp → actor.setAttackMode(melee)
//   render/spine.js       SpineActor.meleeClip / _attackRole()：近身那一击播 Combat
//
// `node --test test/render/lord-attack-clips.test.js`
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { renderInfo } from '../../public/js/render/app/info.js';

let fake, UnitView, SpineActor;
before(async () => {
  fake = installFakePixi();
  ({ UnitView } = await import('../../public/js/render/units.js'));
  ({ SpineActor } = await import('../../public/js/render/spine.js'));
});
after(() => fake.restore());

const cam = () => presetCamera('prep', { width: 1280, height: 720 });

/** 拉普兰德 (char_140_whitew) 的真实清单：两套动作、各自的命中帧。 */
const LORD = {
  idle: 'Idle', deploy: 'Start',
  attack: { begin: null, loop: 'Attack', end: null },
  skill: { begin: null, loop: 'Skill', end: null },
  die: 'Die',
};
const LORD_ANIMS = ['Attack', 'Combat', 'Default', 'Die', 'Idle', 'Skill', 'Start'];
const LORD_DUR = { Attack: 1.333, Combat: 1.167, Default: 0, Die: 1, Idle: 2, Skill: 1.333, Start: 0.833 };
const LORD_HITS = { Attack: [0.6], Combat: [0.467], Skill: [0.567] };

/** 单套动作的普通干员：只有 Attack。 */
const PLAIN = { ...LORD };
const PLAIN_ANIMS = ['Attack', 'Default', 'Die', 'Idle', 'Skill', 'Start'];
const PLAIN_DUR = { Attack: 1.333, Default: 0, Die: 1, Idle: 2, Skill: 1.333, Start: 0.833 };

function store({ anims = LORD, names = LORD_ANIMS, durations = LORD_DUR, hits = LORD_HITS } = {}) {
  const entry = { skel: '/s/front.skel', atlas: '/s/front.atlas', anims, animations: durations, hits };
  return {
    picture: () => null, image: async () => null, hasBack: () => false,
    spineEntry: () => entry,
    spine: { acquire: async () => ({ animations: names.map((name) => ({ name })) }), release: () => {} },
  };
}

const unit = (extra = {}) => ({
  id: 1, kind: 'op', side: 'ally', defId: 'char_140_whitew', spine: 'char_140_whitew', name: '拉普兰德', tier: 1,
  x: 4, y: 9, facing: 1, maxHp: 1000, dir: 'RIGHT', bat: 1.2, aspd: 100, ...extra,
});

const tick = () => new Promise((r) => setImmediate(r));
async function view(opts, extra) {
  const info = renderInfo(unit(extra));
  const ctx = fakeViewCtx(fake.P, { assets: store(opts), cam });
  const v = new UnitView(ctx, info);
  await tick(); await tick();
  return v;
}

describe('the two-clip set is resolved from the skeleton', () => {
  test('a model with both Attack and Combat gets a melee clip; the plain one does not', async () => {
    const lord = await view({});
    assert.deepEqual(lord.actor.meleeClip, { begin: null, loop: 'Combat', end: null });
    assert.equal(lord.actor.roles.attack.loop, 'Attack', 'the default attack role stays the ranged one');
    const plain = await view({ anims: PLAIN, names: PLAIN_ANIMS, durations: PLAIN_DUR, hits: {} });
    assert.equal(plain.actor.meleeClip, null, 'the other 274 models are unchanged');
  });

  test('a Combat clip without Attack is not a second set (that model already plays Combat)', async () => {
    const info = renderInfo(unit());
    const ctx = fakeViewCtx(fake.P, { assets: store({ names: ['Combat', 'Default', 'Idle'], anims: { idle: 'Idle', attack: { loop: 'Combat' } }, durations: { Combat: 1.1, Idle: 2 }, hits: {} }), cam });
    const v = new UnitView(ctx, info);
    await tick(); await tick();
    assert.equal(v.actor.meleeClip, null);
    assert.equal(v.actor.roles.attack.loop, 'Combat');
  });
});

describe('the melee flag picks the clip', () => {
  test('melee true → Combat, false/absent → Attack', async () => {
    const v = await view({});
    v.actor.setAttackMode(true);
    assert.equal(v.actor._attackClip().loop, 'Combat');
    v.actor.setAttackMode(false);
    assert.equal(v.actor._attackClip().loop, 'Attack');
  });

  test('onAttack(…, melee) drives it, and the strike frame is the clip\'s own', async () => {
    const v = await view({});
    v.onAttack(null, 1, 'arrow', 1);
    assert.equal(v.actor._attackClip().loop, 'Combat');
    assert.equal(v.actor._hitTime('Combat', 1.167), 0.467, 'hits.Combat');
    v.onAttack(null, 2, 'arrow', 0);
    assert.equal(v.actor._attackClip().loop, 'Attack');
    assert.equal(v.actor._hitTime('Attack', 1.333), 0.6, 'hits.Attack');
  });

  test('a single-clip model ignores the flag entirely', async () => {
    const v = await view({ anims: PLAIN, names: PLAIN_ANIMS, durations: PLAIN_DUR, hits: {} });
    v.onAttack(null, 1, 'arrow', 1);
    assert.equal(v.actor._attackClip().loop, 'Attack');
  });

  test('windUp passes the flag through too (the look-ahead must not pick the other clip)', async () => {
    const v = await view({});
    assert.equal(v.windUp(0.2, 'arrow', null, 1.2, 1), true);
    assert.equal(v.actor._attackClip().loop, 'Combat');
  });
});