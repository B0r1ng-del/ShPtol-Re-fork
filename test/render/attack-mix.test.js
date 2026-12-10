// 攻击 ↔ 待机切换的柔化：交叉淡入按 clip 自身长度缩放，替换原来写死的 0.06 / 0.15。
//
// 报的问题是「攻击动作和待机动作切换很生硬」：0.06 s 的淡入对一个 1.33 s 的大挥砍等于硬切，而 0.15 s 对一段
// 0.3 s 的短 clip 又占了一半。现在 `_mixFor(name, base)` 以 1.33 s 为基准等比缩放，下限 35 % 的 base（短 clip 不糊），
// 上限 0.28 s（长待机不拖沓）；同一个调用点仍用同一个 base，所以调用点之间的先后关系不变。
//
// `node --test test/render/attack-mix.test.js`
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
const DUR = { Attack: 1.333, Combat: 1.167, Idle: 2, Skill: 1.333, Start: 0.833, Short: 0.2 };

function store(durations = DUR) {
  const entry = {
    skel: '/s/front.skel', atlas: '/s/front.atlas',
    anims: { idle: 'Idle', attack: { loop: 'Attack' }, skill: { loop: 'Skill' }, deploy: 'Start' },
    animations: durations, hits: { Attack: [0.6] },
  };
  const names = Object.keys(durations).filter((n) => n !== 'Short');
  return {
    picture: () => null, image: async () => null, hasBack: () => false,
    spineEntry: () => entry,
    spine: { acquire: async () => ({ animations: names.map((name) => ({ name })) }), release: () => {} },
  };
}

const unit = (extra = {}) => ({
  id: 1, kind: 'op', side: 'ally', defId: 'char_test', spine: 'char_test', name: 'test', tier: 1,
  x: 4, y: 9, facing: 1, maxHp: 1000, dir: 'RIGHT', bat: 1.2, aspd: 100, ...extra,
});

const tick = () => new Promise((r) => setImmediate(r));
async function actor(durations) {
  const info = renderInfo(unit());
  const ctx = fakeViewCtx(fake.P, { assets: store(durations), cam });
  const v = new UnitView(ctx, info);
  await tick(); await tick();
  return v.actor;
}

describe('the crossfade follows the clip', () => {
  test('the 1.333 s reference clip keeps the base exactly', async () => {
    const a = await actor();
    const m = a._mixFor('Attack', 0.06);
    assert.ok(Math.abs(m - 0.06) < 1e-9, `the reference length is the base itself, got ${m}`);
  });

  test('a clip longer than the reference gets a longer fade than the base', async () => {
    const a = await actor({ ...DUR, Idle: 6 });
    const m = a._mixFor('Idle', 0.06);
    assert.ok(m > 0.06, `a 6 s clip should fade longer than 0.06 s, got ${m}`);
    assert.ok(m <= 0.28 + 1e-9, 'but never past the cap');
  });

  test('a short clip is floored at 35 % of the base, never mushy', async () => {
    const a = await actor();
    const m = a._mixFor('Combat', 0.15);       // 1.167 s — just under the reference
    assert.ok(m >= 0.15 * 0.35 - 1e-9 && m <= 0.28, `expected the floor+cap window, got ${m}`);

    const tiny = await actor({ ...DUR, Idle: 0.05 });
    const t = tiny._mixFor('Idle', 0.06);
    const floor = 0.06 * 0.35;
    assert.ok(Math.abs(t - floor) < 1e-9, `a 0.05 s clip sits on the floor ${floor}, got ${t}`);
  });

  test('an ordinary 2 s idle fades LONGER than the old flat 0.15 (that is the softening)', async () => {
    const a = await actor();
    const m = a._mixFor('Idle', 0.15);
    // 0.15 × 2 / 1.333 ≈ 0.225: a 2 s idle used to snap back in a flat 0.15 s
    assert.ok(m > 0.15, `expected more than the old flat 0.15 s, got ${m}`);
    assert.ok(m <= 0.28 + 1e-9, 'but never past the cap');
  });

  test('the cap is 0.28 s even for a very long clip', async () => {
    const a = await actor({ ...DUR, Idle: 12 });
    assert.ok(a._mixFor('Idle', 0.15) <= 0.28 + 1e-9);
  });

  test('an unknown or unmeasured clip falls back to the base (no NaN)', async () => {
    const a = await actor();
    assert.equal(a._mixFor(null, 0.06), 0.06);
    assert.equal(a._mixFor('Nope', 0.15), 0.15);
    assert.ok(Number.isFinite(a._mixFor('Attack', 0.06)));
  });

  test('the ordering between call sites is preserved (attack fade stays shorter than the return to idle)', async () => {
    const a = await actor();
    assert.ok(a._mixFor('Attack', 0.06) < a._mixFor('Idle', 0.15));
  });
});