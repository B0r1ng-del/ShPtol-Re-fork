import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveBandSkillState, dragArrowGeometry, resolveDragTipText, nineSliceStyle } from '../../public/js/ui/nativeBandSkill.js';
import { EffectsList } from '../../public/js/ui/effectsList.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('resolveBandSkillState maps passive, locked, cooldown, active usable and unavailable states', () => {
  const band = { bandId: 'band_test', name: '测试策略' };
  assert.equal(resolveBandSkillState({ band: null, command: null, editable: true }), null);

  assert.equal(resolveBandSkillState({ band, command: null, editable: true }).variant, 'passive');

  const locked = resolveBandSkillState({
    band,
    command: { type: 'ACTIVE', reason: 'locked', unlockType: 'band_skill_load_by_round', unlockParam: [4], usable: false },
    editable: true,
  });
  assert.equal(locked.variant, 'invalid');
  assert.equal(locked.counterKind, 'lock');
  assert.equal(locked.counterText, '4');

  const cd = resolveBandSkillState({
    band,
    command: { type: 'ACTIVE', cooldown: 2, usable: false, currentCost: 3 },
    editable: true,
  });
  assert.equal(cd.variant, 'invalid');
  assert.equal(cd.counterKind, 'cooldown');
  assert.equal(cd.counterText, '2');
  assert.equal(cd.cost, 3);

  const usable = resolveBandSkillState({
    band,
    command: { type: 'ACTIVE', usable: true, currentCost: 2, usesLeft: 1, targetType: 'COMMON_CHESS' },
    editable: true,
  });
  assert.equal(usable.variant, 'active');
  assert.equal(usable.usable, true);
  assert.equal(usable.noTarget, false);
  assert.equal(usable.counterKind, 'uses');
  assert.equal(usable.counterText, '1');

  const combatActive = resolveBandSkillState({
    band,
    command: { type: 'ACTIVE', usable: true, currentCost: 1 },
    editable: false,
  });
  assert.equal(combatActive.variant, 'invalid');
  assert.equal(combatActive.usable, false);
});

test('dragArrowGeometry computes stable length and pointing angle', () => {
  const right = dragArrowGeometry(100, 100, 200, 100);
  assert.equal(Math.round(right.len), 100);
  assert.equal(Math.round(right.deg), 180);

  const up = dragArrowGeometry(100, 200, 100, 100);
  assert.equal(Math.round(up.len), 100);
  assert.equal(Math.round(up.deg), 90);

  const short = dragArrowGeometry(100, 100, 110, 100);
  assert.equal(short.len, 75, 'minimum arrow width matches official _minWidth = 75');
});

test('resolveDragTipText maps official targetTip keys and nineSliceStyle clamps overflowing Unity border', () => {
  assert.match(resolveDragTipText({ targetTip: 'AUTO_CHESS_BANDSKILL_TIPS_OPEARTOR_BATTLE' }), /战场或整备区/);
  assert.match(resolveDragTipText({ targetTip: 'AUTO_CHESS_BANDSKILL_TIPS_OPEARTOR_SHOP' }), /商店.*干员/);
  assert.match(resolveDragTipText({ targetTip: 'AUTO_CHESS_BANDSKILL_TIPS_BATTLEFIELD' }), /地块/);
  assert.match(resolveDragTipText({ targetTip: 'AUTO_CHESS_BANDSKILL_TIPS_EQUIP_SHOP' }), /装备/);
  assert.match(resolveDragTipText({ targetType: 'SHOP_SLOT' }), /商店/);
  assert.equal(resolveDragTipText(null), '拖动指令到高亮目标');

  const sliced = nineSliceStyle({ url: '/x.png', size: [200, 59], border: [35, 0, 256, 0] });
  assert.equal(sliced.borderImageSlice, '0 0 0 35 fill');
  const tip = nineSliceStyle({ url: '/t.png', size: [102, 75], border: [44, 0, 44, 0] });
  assert.equal(tip.borderImageSlice, '0 44 0 44 fill');
});

test('EffectsList suppresses band entry when hideBand is true', () => {
  const effects = [
    { id: 'b1', iconKind: 'band', name: '策略' },
    { id: 'i1', iconKind: 'item', name: '道具' },
  ];
  const hidden = EffectsList({ effects, hideBand: true });
  const jsonHidden = JSON.stringify(hidden);
  assert.ok(!jsonHidden.includes('策略'));
  assert.ok(jsonHidden.includes('道具'));

  const onlyBand = EffectsList({ effects: [{ id: 'b1', iconKind: 'band', name: '策略' }], hideBand: true });
  assert.equal(onlyBand, null);
});

test('game.js mounts NativeBandSkill with hideBand and no duplicate BandCommand', () => {
  const game = read('public/js/screens/game.js');
  assert.match(game, /<\$?\{NativeBandSkill\}/);
  assert.match(game, /hideBand=\$\{!watchingOther && !!priv\?\.bandId && !spectator\}/);
  assert.doesNotMatch(game, /<\$?\{BandCommand\}/);
});
