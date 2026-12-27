import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  computeNineSliceDrawRects,
  shouldUseSeamlessNineSlice,
} from '../../public/js/ui/nativeAutocheUi.js';
import {
  bloodGlowOutOpacity,
  bloodLineAddClipPath,
  compileClipFrames,
} from '../../public/js/ui/nativeVehicleMotion.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const layoutsDoc = JSON.parse(read('public/assets/ui/native-autochess/layouts.json'));
const clipsDoc = JSON.parse(read('public/assets/ui/native-autochess/animations.json'));

function walkNodes(node, cb) {
  if (!node) return;
  cb(node);
  for (const child of node.children || []) walkNodes(child, cb);
}

function findPath(root, targetPath) {
  let hit = null;
  walkNodes(root, (n) => {
    if (!hit && n.path === targetPath) hit = n;
  });
  return hit;
}

function assertExactTileCoverage(rects, w, h) {
  assert.ok(rects.length > 0, 'expected non-empty slice rects');
  let area = 0;
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    assert.ok(a.sw > 0 && a.sh > 0 && a.dw > 0 && a.dh > 0, `non-positive rect: ${JSON.stringify(a)}`);
    assert.ok(a.dx >= 0 && a.dy >= 0 && a.dx + a.dw <= w && a.dy + a.dh <= h, `out of bounds: ${JSON.stringify(a)}`);
    area += a.dw * a.dh;
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      const overlapX = a.dx < b.dx + b.dw && b.dx < a.dx + a.dw;
      const overlapY = a.dy < b.dy + b.dh && b.dy < a.dy + a.dh;
      assert.equal(overlapX && overlapY, false, `overlapping slices: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
    }
  }
  assert.equal(area, w * h, 'slices must exactly cover destination rectangle with zero gaps');
}

describe('Phase transition popup seamless 9-slice rendering', () => {
  test('all non-tinted 9-slice nodes across phase transition popups use seamless canvas rendering', () => {
    const transitionLayouts = [
      'help_battle_dialog',
      'help_battle',
      'round_result_dialog',
      'round_result',
      'round_start_dialog',
      'round_start',
      'game_start',
      'multi_boss_prepare_dialog',
      'single_boss_prepare_dialog',
      'hidden_boss_prepare_dialog',
      'battle_waiting_dialog',
      'self_dead_dialog',
      'panel_win_all_boss',
      'panel_lose_all_out',
      'broadcast_panel',
      'auto_chess_matching',
      'auto_chess_cancel_match_dialog',
      'auto_chess_band_choose_self_dialog',
    ];

    let checkedCount = 0;
    for (const layoutName of transitionLayouts) {
      const root = layoutsDoc.layouts[layoutName];
      assert.ok(root, `missing layout ${layoutName}`);
      walkNodes(root, (n) => {
        const img = n.image;
        if (!img || img.type !== 1) return;
        const sp = layoutsDoc.sprites[img.key];
        if (!sp?.border?.some(Boolean)) return;
        const c = img.color;
        const tinted = c && (c.r !== 1 || c.g !== 1 || c.b !== 1);
        if (tinted || img.material?.imageControl) return;
        checkedCount++;
        assert.equal(
          shouldUseSeamlessNineSlice(n.path),
          true,
          `transition popup 9-slice node not covered: ${n.path}`,
        );
      });
    }

    assert.ok(checkedCount >= 35, `expected >= 35 audited 9-slice popup nodes, got ${checkedCount}`);
    assert.equal(shouldUseSeamlessNineSlice('/panel_prep_ready/btn_ready/group_ready/panel_btn/bg'), true);
    assert.equal(shouldUseSeamlessNineSlice('/panel_prep_ready/btn_ready/group_cancel/panel_btn/bg'), true);
    assert.equal(shouldUseSeamlessNineSlice('/autochess_shop/bg'), false);
  });

  test('computeNineSliceDrawRects handles standard, 1:1, zero-border, and clamped 9-slices cleanly', () => {
    // help_battle_dialog/container/bg (round_bg)
    const unite = computeNineSliceDrawRects(185, 173, 632, 299, [79, 75, 82, 79]);
    assert.equal(unite.length, 9);
    assertExactTileCoverage(unite, 632, 299);

    // round_result_dialog/panel_perfect/bg (bg_all)
    const perfect = computeNineSliceDrawRects(195, 176, 619, 292, [95, 86, 95, 85]);
    assert.equal(perfect.length, 9);
    assertExactTileCoverage(perfect, 619, 292);

    // assist_emoji_01 (1:1 size fast path)
    const emoji = computeNineSliceDrawRects(64, 71, 64, 71, [0, 20, 0, 50]);
    assert.deepEqual(emoji, [{ sx: 0, sy: 0, sw: 64, sh: 71, dx: 0, dy: 0, dw: 64, dh: 71 }]);

    // common_frame (zero left/right borders)
    const frame = computeNineSliceDrawRects(17, 14, 9, 78, [0, 4, 0, 4]);
    assert.equal(frame.length, 3);
    assertExactTileCoverage(frame, 9, 78);

    // battle_waiting_dialog/banner_back (t+b = 339 > dstH = 284 -> vertical clamp)
    const waiting = computeNineSliceDrawRects(355, 355, 584, 284, [169, 170, 170, 169]);
    assert.equal(waiting.length, 6);
    assertExactTileCoverage(waiting, 584, 284);

    // self_dead_dialog/group_main/icon_shadow (l+r = 188 > dstW = 150 -> horizontal clamp)
    const downed = computeNineSliceDrawRects(234, 166, 150, 186, [94, 68, 94, 68]);
    assert.equal(downed.length, 6);
    assertExactTileCoverage(downed, 150, 186);

    assert.deepEqual(computeNineSliceDrawRects(0, 100, 100, 100, [10, 10, 10, 10]), []);
    assert.deepEqual(computeNineSliceDrawRects(100, 100, 0, 100, [10, 10, 10, 10]), []);
  });
});

describe('Leader round entry popup (multi_boss_prepare_dialog) fixes', () => {
  test('blood_glow_out starts invisible, bursts mid-transfer, and dissolves completely to 0', () => {
    const playerRoot = layoutsDoc.layouts.boss_prepare_player_item;
    const glowOut = findPath(playerRoot, '/boss_prepare_player_item/view_root/glow_out');
    const clip = clipsDoc.panel_team_boss_player_show;
    assert.ok(glowOut && clip, 'missing boss_prepare_player_item/view_root/glow_out or clip');

    // Static initial state (before 633ms delay) must be invisible.
    assert.equal(bloodGlowOutOpacity(glowOut.image.color), 0);

    const compiled = compileClipFrames(glowOut, clip, playerRoot.path);
    assert.ok(compiled && compiled.imageFrames.length >= 5, 'expected compiled imageFrames for glow_out');

    const first = compiled.imageFrames[0];
    const last = compiled.imageFrames.at(-1);
    const peak = Math.max(...compiled.imageFrames.map((f) => f.opacity));

    assert.equal(first.opacity, 0, 'glow_out must be invisible at clip start (t=0)');
    assert.ok(peak > 0.95, `glow_out should still flash brightly mid-transfer, got peak=${peak}`);
    assert.equal(last.opacity, 0, 'glow_out must fully dissolve to opacity 0 at clip end (no leftover green line)');

    // blood_line_add starts and ends completely clipped out.
    assert.equal(bloodLineAddClipPath({ r: 1, g: 0 }), 'inset(0 100% 0 0%)');
    assert.equal(bloodLineAddClipPath({ r: 0.549, g: 0.942 }), 'inset(0 0% 0 100%)');

    const hostSrc = read('public/js/ui/dynamicUi/BattlePromptHost.js');
    assert.match(hostSrc, /\{\s*clip,\s*delay:\s*633,\s*fill:\s*'both'\s*\}/);
  });

  test('boss player slots keep overflow visible for mine badge and lock .pavatar to 59px container size', () => {
    const css = read('public/css/dynamic-ui.css');
    assert.match(css, /\.native-boss-player-slot,\s*\.native-boss-player\s*\{[^}]*overflow:\s*visible;/);
    assert.match(css, /\.native-boss-player-slot\s+\[data-native-path\$="\/avatar_container"\][\s\S]*?overflow:\s*hidden;/);
    assert.match(css, /\.native-boss-player-slot\s+\.pavatar[\s\S]*?--pa:\s*59px;[\s\S]*?width:\s*100%;[\s\S]*?height:\s*100%;/);
    assert.equal(css.includes('!important'), false);
    assert.equal(css.includes(':has('), false);
  });
});
