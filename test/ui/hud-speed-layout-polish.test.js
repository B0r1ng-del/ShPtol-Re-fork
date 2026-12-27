import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { BATTLE_SPEED_NORMAL, BATTLE_SPEED_FAST } from '../../shared/constants.js';
import { validateC2S } from '../../shared/protocol.js';
import { GAME_SPEED } from '../../server/match/fields.js';
import { buildPatches } from '../../public/js/ui/adapters/nativeTopBar.js';
import { HUD_FRAME_LEFT_H, HUD_FRAME_LEFT_Y, nativeSliceRects } from '../../public/js/ui/nativeHudFrame.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

test('battle speed remapping: UI 1× = sim 2× (default), UI 2× = sim 2.6× (1.3× of UI 1×)', () => {
  assert.equal(GAME_SPEED, BATTLE_SPEED_NORMAL);
  assert.equal(BATTLE_SPEED_NORMAL, 2);
  assert.equal(BATTLE_SPEED_FAST, 2.6);
  assert.equal(validateC2S({ t: 'g.speed', speed: BATTLE_SPEED_NORMAL }), null);
  assert.equal(validateC2S({ t: 'g.speed', speed: BATTLE_SPEED_FAST }), null);
  assert.notEqual(validateC2S({ t: 'g.speed', speed: 1 }), null);
  assert.notEqual(validateC2S({ t: 'g.speed', speed: 3 }), null);
  assert.notEqual(validateC2S({ t: 'g.speed', speed: 4 }), null);

  const pauseSrc = read('server/match/match/pause.js');
  assert.match(pauseSrc, /if \(speed !== BATTLE_SPEED_NORMAL && speed !== BATTLE_SPEED_FAST\) return fail\(ERR\.BAD_MSG\)/);
  assert.match(pauseSrc, /this\.gameSpeed === BATTLE_SPEED_FAST \? BATTLE_SPEED_NORMAL : BATTLE_SPEED_FAST/);

  const runnerSrc = read('public/js/battle/runner.js');
  assert.match(runnerSrc, /pub\?\.gameSpeed === BATTLE_SPEED_NORMAL \|\| pub\?\.gameSpeed === BATTLE_SPEED_FAST/);

  const gameSrc = read('public/js/screens/game.js');
  assert.match(gameSrc, /L\.pub\?\.gameSpeed === BATTLE_SPEED_FAST \? BATTLE_SPEED_FAST : BATTLE_SPEED_NORMAL/);
  assert.match(gameSrc, /cur === BATTLE_SPEED_FAST \? BATTLE_SPEED_NORMAL : BATTLE_SPEED_FAST/);

  const hudSrc = read('public/js/ui/hud.js');
  assert.match(hudSrc, /const isFast = speedCtl\?\.value === BATTLE_SPEED_FAST;/);
  assert.match(hudSrc, /!isFast \? '\/assets\/ui\/battleUi\/btn_speed_1x\.png' : '\/assets\/ui\/battleUi\/btn_speed_2x\.png'/);
});

test('PREP hides pause icon and non-ready top-right places controls beside countdown', () => {
  const gameSrc = read('public/js/screens/game.js');
  assert.match(gameSrc, /pause=\$\{!spectator \? \{ show: phase !== PHASE\.PREP \|\| paused,/);

  const hudSrc = read('public/js/ui/hud.js');
  assert.match(hudSrc, /showPause = !spectator && !!\(pause && pause\.show !== false && \(phase !== PHASE\.PREP \|\| pause\.paused\)\);/);
  assert.match(hudSrc, /<div class="gtop__right-top is-inline-clock">/);

  const topbarCss = read('public/css/topbar-reference.css');
  assert.match(topbarCss, /\.gm \.gtop__right-top\.is-inline-clock\s*\{/);
});

test('topbar root_frame hides group_boss outside boss rounds and aligns frame_left to frame_mid_normal wings', () => {
  const packet = JSON.parse(read('public/assets/regulation-ui-20261110/battle-themes/ac_n_initial.json'));
  const rfEntry = Object.values(packet.nodes).find((n) => n.name === 'root_frame');
  const gnId = rfEntry.children.find((id) => packet.nodes[id]?.name === 'group_normal');
  const gbId = rfEntry.children.find((id) => packet.nodes[id]?.name === 'group_boss');

  for (const status of ['hud_rest', 'hud_rest_settled', 'hud_battle', 'hud_battle_settled', 'hud_coop']) {
    const out = buildPatches(packet, status);
    assert.equal(out[gnId]?.active, true, `${status} keeps group_normal active`);
    assert.equal(out[gbId]?.active, false, `${status} hides group_boss`);
  }
  for (const status of ['hud_boss', 'hud_boss_settled']) {
    const out = buildPatches(packet, status);
    assert.equal(out[gnId]?.active, false, `${status} hides group_normal`);
    assert.equal(out[gbId]?.active, true, `${status} keeps group_boss active`);
  }

  // frame_left (7x19, border [5,8,1,10]) stretched to height HUD_FRAME_LEFT_H at y=HUD_FRAME_LEFT_Y;
  // frame_mid_normal (183x34, border [0,12,0,18]) stretched to height 51 at y=2.5
  const leftSlices = nativeSliceRects(7, 19, [5, 8, 1, 10], 0, HUD_FRAME_LEFT_Y, 149.5, HUD_FRAME_LEFT_H);
  const midSlices = nativeSliceRects(183, 34, [0, 12, 0, 18], 149.5, 2.5, 183, 51);
  assert.ok(leftSlices.length >= 6 && midSlices.length >= 2);
  // Check top and bottom rail alignment using decoded PNG alpha centroids within 0.01 design px.
  const leftTopRail = HUD_FRAME_LEFT_Y + 1.289;
  const midTopRail = 2.5 + 15.164;
  const leftBotRail = (HUD_FRAME_LEFT_Y + HUD_FRAME_LEFT_H) - 1.393;
  const midBotRail = (2.5 + 51) - 8.670;
  assert.ok(Math.abs(leftTopRail - midTopRail) < 0.01, `top rail diff=${leftTopRail - midTopRail}`);
  assert.ok(Math.abs(leftBotRail - midBotRail) < 0.01, `bot rail diff=${leftBotRail - midBotRail}`);

  const topBarSrc = read('public/js/ui/adapters/nativeTopBar.js');
  assert.match(topBarSrc, /import \{ NativeHudFrame \} from '\.\.\/nativeHudFrame\.js';/);
  assert.match(topBarSrc, /if \(parentName === 'root_frame' && n\.name === 'group_normal'\)/);
});

test('strategy cost badge reuses NativeShopPrice and battle anchor clears dpbox', () => {
  const skillSrc = read('public/js/ui/nativeBandSkill.js');
  assert.match(skillSrc, /import \{[^}]*NativeShopPrice[^}]*\} from '\.\/nativeAutocheUi\.js';/);
  assert.match(skillSrc, /<\$\{NativeShopPrice\}[\s\S]*?value=\$\{info\.cost\}[\s\S]*?scale=\$\{panelScale \* 0\.85\}/);

  const skillCss = read('public/css/native-band-skill.css');
  assert.match(skillCss, /\.native-band-skill\.is-battle\s*\{[^}]*bottom:\s*calc\(18\.5%\s*\+\s*68px\s*\+\s*20px \* var\(--nbs-s\)\);/);
  assert.doesNotMatch(skillCss, /\.nbs-cost\s*\{[^}]*background:\s*linear-gradient/);
});
