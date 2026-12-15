// 交替连击：25 位干员的普通攻击是两段，清单只能记住一段，另一半从未被画出来。
//
// 实测（data/assets.json 全量）：100 个干员模型 / 52 个干员存在未被任何角色引用的攻击片段。敌人与 token 为 0。
// 分类后真正属于「第二段普攻」的是 25 个：
//   Attack_A beside Attack_B   （1502_crosly … 4230_mcnist）
//   Attack_1 beside Attack_2   （1019_siege2 … 4133_logos）
//   Attack      beside Attack_2（112_siege / 202_demkni / 250_phatom / 4048_doroth / 185_frncat）
//   Attack_B + Attack_C        （1035_wisdel / 1045_svash2）
// 其余是形态片段（FORMS 表已播）与技能招式（skills 槽已播），不算缺失。
//
// 判据：两段都必须有自己的命中帧。这正是「第二段」与「形态片段」的区别 —— 185_frncat 的 Attack_2 有两次命中
// （0.367 / 0.633），而形态片段没有独立命中帧，且已由 render/units.js FORMS 播放。
// [ASSUMED] 哪一段是第几下没有任何数据表说明；官方客户端是两段轮换，所以这里按命中帧成对识别后轮换。
//
// `node --test test/render/alternate-attack-clips.test.js`
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { renderInfo } from '../../public/js/render/app/info.js';

let fake, UnitView;
before(async () => {
  fake = installFakePixi();
  ({ UnitView } = await import('../../public/js/render/units.js'));
});
after(() => fake.restore());

const cam = () => presetCamera('prep', { width: 1280, height: 720 });

/** 4039_horn 的真实形状：Attack_A / Attack_B，两段各有命中帧。 */
const COMBO = [
  { anims: { idle: 'Idle', attack: { loop: 'Attack_A' }, deploy: 'Start', die: 'Die' },
    names: ['Attack_A', 'Attack_B', 'Default', 'Die', 'Idle', 'Start'],
    durations: { Attack_A: 1.067, Attack_B: 1.2, Default: 0, Die: 1, Idle: 2, Start: 0.833 },
    hits: { Attack_A: [0.3], Attack_B: [0.3] } },
];

function store({ anims, names, durations, hits, events = ['OnAttack'] }) {
  const entry = { skel: '/s/front.skel', atlas: '/s/front.atlas', anims, animations: durations, hits, events };
  return {
    picture: () => null, image: async () => null, hasBack: () => false,
    spineEntry: () => entry,
    spine: { acquire: async () => ({ animations: names.map((name) => ({ name })) }), release: () => {} },
  };
}

const unit = (extra = {}) => ({
  id: 1, kind: 'op', side: 'ally', defId: 'char_4039_horn', spine: 'char_4039_horn', name: '号角', tier: 1,
  x: 4, y: 9, facing: 1, maxHp: 1000, dir: 'RIGHT', bat: 1.2, aspd: 100, ...extra,
});

const tick = () => new Promise((r) => setImmediate(r));
async function actor(opts) {
  const info = renderInfo(unit());
  const ctx = fakeViewCtx(fake.P, { assets: store(opts), cam });
  const v = new UnitView(ctx, info);
  await tick(); await tick();
  return v;
}

describe('a two-swing operator alternates its attack clips', () => {
  test('the partner clip is found by its own hit frame, and it is not the clip the roles name', async () => {
    const v = await actor(COMBO[0]);
    const alt = v.actor._alternateFor('Attack_A');
    assert.equal(alt && alt.loop, 'Attack_B');
    // The pairing is symmetric: whichever half the roles name, the other is the partner.
    assert.equal(v.actor._alternateFor('Attack_B')?.loop, 'Attack_A');
  });

  test('successive swings play the two clips in turn', async () => {
    const v = await actor(COMBO[0]);
    const seen = [];
    for (let i = 0; i < 4; i++) {
      seen.push(v.actor._attackClip().loop);
      v.actor.attack(1.2);
    }
    assert.deepEqual(seen, ['Attack_A', 'Attack_B', 'Attack_A', 'Attack_B']);
  });

  test('a wind-up that draws nothing does not consume a combo step', async () => {
    const v = await actor(COMBO[0]);
    const before = v.actor._attackClip().loop;
    assert.equal(v.actor.windUp(1.2, 5, false), false, 'lead past the hit frame: no wind-up');
    assert.equal(v.actor._attackClip().loop, before, 'the failed wind-up left the combo untouched');
  });

  test('the wind-up flips the combo, so the look-ahead and the strike agree', async () => {
    const v = await actor(COMBO[0]);
    const first = v.actor._attackClip().loop;
    assert.equal(v.actor.windUp(1.2, 0.1, false), true);   // actor.windUp(interval, lead): 0.1 s of lead fits before the 0.3 s hit
    const second = v.actor._attackClip().loop;
    assert.notEqual(first, second, 'the next swing must be the other clip');
    // attack() must not flip again on top of the wind-up: this strike plays the clip the look-ahead picked
    v.actor.attack(1.2);
    assert.equal(v.actor._attackClip().loop, second, 'the attack that follows its own wind-up keeps that clip');
    // ...and the one after it is back to the first, so the pair keeps alternating
    v.actor.attack(1.2);
    assert.equal(v.actor._attackClip().loop, first);
  });
});

describe('it stays out of the way of everything else', () => {
  test('a single-clip operator gets no partner', async () => {
    const v = await actor({
      anims: { idle: 'Idle', attack: { loop: 'Attack' }, deploy: 'Start', die: 'Die' },
      names: ['Attack', 'Default', 'Die', 'Idle', 'Start'],
      durations: { Attack: 1.333, Default: 0, Die: 1, Idle: 2, Start: 0.833 },
      hits: { Attack: [0.6] },
    });
    assert.equal(v.actor._alternateFor('Attack'), null);
    assert.equal(v.actor._attackClip().loop, 'Attack');
  });

  test('framing and directional clips are never a second swing', async () => {
    const v = await actor({
      anims: { idle: 'Idle', attack: { loop: 'Attack' }, deploy: 'Start', die: 'Die' },
      names: ['Attack', 'Attack_Begin', 'Attack_End', 'Attack_Pre', 'Attack_Charge', 'Attack_Up', 'Attack_Idle', 'Attack_Down', 'Default', 'Die', 'Idle', 'Start'],
      durations: { Attack: 1.3, Attack_Begin: 0.2, Attack_End: 0.2, Attack_Pre: 0.2, Attack_Charge: 0.2, Attack_Up: 0.2, Attack_Idle: 1, Attack_Down: 1.3, Default: 0, Die: 1, Idle: 2, Start: 0.8 },
      // every one of them carries a hit frame — the name filter has to do the work
      hits: { Attack: [0.6], Attack_Begin: [0.1], Attack_End: [0.1], Attack_Pre: [0.1], Attack_Charge: [0.1], Attack_Up: [0.1], Attack_Idle: [0.5], Attack_Down: [0.6] },
    });
    assert.equal(v.actor._alternateFor('Attack'), null);
  });

  test('a clip without its own hit frame is not a swing (that is a form clip)', async () => {
    const v = await actor({
      anims: { idle: 'Idle', attack: { loop: 'Attack' }, deploy: 'Start', die: 'Die' },
      names: ['Attack', 'Attack_B', 'Default', 'Die', 'Idle', 'Start'],
      durations: { Attack: 1.3, Attack_B: 1.3, Default: 0, Die: 1, Idle: 2, Start: 0.8 },
      hits: { Attack: [0.6] },
    });
    assert.equal(v.actor._alternateFor('Attack'), null);
  });

  test('the melee clip is excluded — 领主 Combat is the close swing, not the second one', async () => {
    const v = await actor({
      anims: { idle: 'Idle', attack: { loop: 'Attack' }, deploy: 'Start', die: 'Die' },
      names: ['Attack', 'Combat', 'Default', 'Die', 'Idle', 'Start'],
      durations: { Attack: 1.333, Combat: 1.167, Default: 0, Die: 1, Idle: 2, Start: 0.833 },
      hits: { Attack: [0.6], Combat: [0.467] },
    });
    assert.equal(v.actor._alternateFor('Attack'), null);
  });

  test('fortress Attack01 + Attack02 (灰毫): remote swings stay on Attack01, melee swings use Attack02', async () => {
    const v = await actor({
      anims: { idle: 'Idle', attack: { loop: 'Attack01', via: 'attackAny' }, deploy: 'Start', die: 'Die' },
      names: ['Attack01', 'Attack02', 'Default', 'Die', 'Idle', 'Start'],
      durations: { Attack01: 1.167, Attack02: 1.467, Default: 0, Die: 0.933, Idle: 1.333, Start: 1 },
      hits: { Attack01: [0.533], Attack02: [0.7] },
    });
    assert.deepEqual(v.actor.meleeClip, { begin: null, loop: 'Attack02', end: null });
    assert.equal(v.actor._alternateFor('Attack01'), null);
    v.actor.setAttackMode(false);
    for (let i = 0; i < 4; i++) {
      assert.equal(v.actor._attackClip().loop, 'Attack01');
      v.actor.attack(1.2);
    }
    v.actor.setAttackMode(true);
    assert.equal(v.actor._attackClip().loop, 'Attack02');
  });
});