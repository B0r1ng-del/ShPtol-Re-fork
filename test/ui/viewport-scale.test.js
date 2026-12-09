import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  REF_W,
  REF_H,
  computeViewportStage,
  evalMediaQueryForStage,
  rewriteViewportUnitsValue,
  getViewportScale,
  getLogicalViewport,
  toLogicalPoint,
  toLogicalRect,
  toLogicalDelta,
  matchLogicalMedia,
  __setViewportStageForTest,
} from '../../public/js/ui/viewportScale.js';

afterEach(() => {
  __setViewportStageForTest(null);
});

describe('computeViewportStage', () => {
  test('1920x916 and 1920x1080 stay at scale=1 with zero letterboxing', () => {
    const base = computeViewportStage(1920, 916);
    assert.deepEqual(base, {
      scale: 1,
      stageW: 1920,
      stageH: 916,
      offsetX: 0,
      offsetY: 0,
      letterboxed: false,
    });

    const f11 = computeViewportStage(1920, 1080);
    assert.deepEqual(f11, {
      scale: 1,
      stageW: 1920,
      stageH: 1080,
      offsetX: 0,
      offsetY: 0,
      letterboxed: false,
    });
  });

  test('normal landscape viewports scale proportionally without black bars', () => {
    // 图二 954x397 (aspect 2.403 <= 2.45)
    const small = computeViewportStage(954, 397);
    assert.equal(small.letterboxed, false);
    assert.equal(small.offsetX, 0);
    assert.equal(small.offsetY, 0);
    assert.ok(Math.abs(small.scale - (397 / 916)) < 1e-6);
    assert.ok(Math.abs(small.stageH - 916) < 1e-4);
    assert.ok(Math.abs(small.stageW - (954 / small.scale)) < 1e-4);

    // 1280x720 -> 1920x1080 @ 0.6667
    const hd = computeViewportStage(1280, 720);
    assert.equal(hd.letterboxed, false);
    assert.ok(Math.abs(hd.scale - (1280 / 1920)) < 1e-6);
    assert.ok(Math.abs(hd.stageW - 1920) < 1e-4);
    assert.ok(Math.abs(hd.stageH - 1080) < 1e-4);

    // 1536x740 (125% Windows DPI)
    const dpi125 = computeViewportStage(1536, 740);
    assert.equal(dpi125.letterboxed, false);
    assert.ok(Math.abs(dpi125.scale - 0.8) < 1e-6);
    assert.ok(Math.abs(dpi125.stageW - 1920) < 1e-4);
    assert.ok(Math.abs(dpi125.stageH - 925) < 1e-4);

    // 2560x1440 (2K scale up)
    const qhd = computeViewportStage(2560, 1440);
    assert.equal(qhd.letterboxed, false);
    assert.ok(Math.abs(qhd.scale - (2560 / 1920)) < 1e-6);
    assert.ok(Math.abs(qhd.stageW - 1920) < 1e-4);
    assert.ok(Math.abs(qhd.stageH - 1080) < 1e-4);
  });

  test('narrow/portrait viewports clamp to 1920x1200 centered with letterbox', () => {
    const fourThree = computeViewportStage(800, 600);
    assert.equal(fourThree.letterboxed, true);
    assert.equal(fourThree.stageW, 1920);
    assert.equal(fourThree.stageH, 1200);
    assert.ok(Math.abs(fourThree.scale - (800 / 1920)) < 1e-6);
    assert.equal(fourThree.offsetX, 0);
    assert.ok(Math.abs(fourThree.offsetY - 50) < 1e-4);

    const portrait = computeViewportStage(500, 800);
    assert.equal(portrait.letterboxed, true);
    assert.equal(portrait.stageW, 1920);
    assert.equal(portrait.stageH, 1200);
    assert.ok(Math.abs(portrait.scale - (500 / 1920)) < 1e-6);
    assert.equal(portrait.offsetX, 0);
    assert.ok(Math.abs(portrait.offsetY - ((800 - 1200 * portrait.scale) / 2)) < 1e-4);
  });

  test('ultra-flat strips clamp width to 2244x916 centered with pillarbox', () => {
    const strip = computeViewportStage(1600, 300);
    assert.equal(strip.letterboxed, true);
    assert.equal(strip.stageH, 916);
    assert.equal(strip.stageW, Math.round(916 * 2.45));
    assert.ok(Math.abs(strip.scale - (300 / 916)) < 1e-6);
    assert.equal(strip.offsetY, 0);
    assert.ok(strip.offsetX > 400);
  });

  test('invalid dimensions fall back to REF_W x REF_H', () => {
    const inv = computeViewportStage(0, -10);
    assert.deepEqual(inv, {
      scale: 1,
      stageW: REF_W,
      stageH: REF_H,
      offsetX: 0,
      offsetY: 0,
      letterboxed: false,
    });
  });
});

describe('evalMediaQueryForStage', () => {
  test('activates desktop breakpoints and disables compact breakpoints for 2201x916', () => {
    assert.equal(evalMediaQueryForStage('(max-width:1099px),(max-height:649px)', 2201, 916), 'not all');
    assert.equal(evalMediaQueryForStage('(min-width:1100px) and (min-height:650px)', 2201, 916), 'all');
    assert.equal(evalMediaQueryForStage('(min-width:2001px)', 2201, 916), 'all');
    assert.equal(evalMediaQueryForStage('(min-width:2001px)', 1920, 916), 'not all');
    assert.equal(evalMediaQueryForStage('(max-aspect-ratio: 1/1)', 1920, 1200), 'not all');
    assert.equal(evalMediaQueryForStage('(orientation: portrait)', 1920, 1200), 'not all');
    assert.equal(evalMediaQueryForStage('(orientation: landscape)', 1920, 1200), 'all');
  });

  test('preserves non-dimension queries and mixed queries', () => {
    assert.equal(evalMediaQueryForStage('(prefers-reduced-motion: reduce)', 1920, 916), '(prefers-reduced-motion: reduce)');
    assert.equal(evalMediaQueryForStage('(prefers-reduced-motion: reduce) and (max-width: 700px)', 1920, 916), 'not all');
    assert.equal(
      evalMediaQueryForStage('(prefers-reduced-motion: reduce) and (min-width: 1100px)', 1920, 916),
      '(prefers-reduced-motion: reduce)',
    );
    assert.equal(
      evalMediaQueryForStage('(prefers-reduced-motion: reduce), (max-width: 700px)', 1920, 916),
      '(prefers-reduced-motion: reduce)',
    );
  });

  test('supports Media Queries Level 4 range syntax', () => {
    assert.equal(evalMediaQueryForStage('(width <= 1000px)', 1920, 916), 'not all');
    assert.equal(evalMediaQueryForStage('(width >= 1100px) and (height >= 650px)', 1920, 916), 'all');
    assert.equal(evalMediaQueryForStage('(900px <= width <= 2000px)', 1920, 916), 'all');
  });
});

describe('rewriteViewportUnitsValue', () => {
  test('rewrites vw/vh/dvh/svh to calc with logical custom properties and stays idempotent', () => {
    assert.equal(rewriteViewportUnitsValue('100vw'), 'calc(100 * var(--vp-vw, 1vw))');
    assert.equal(
      rewriteViewportUnitsValue('min(calc(100vw / 1280), calc(100dvh / 720))'),
      'min(calc(calc(100 * var(--vp-vw, 1vw)) / 1280), calc(calc(100 * var(--vp-vh, 1vh)) / 720))',
    );
    const clamped = rewriteViewportUnitsValue('clamp(13px, 1.9vw, 20px)');
    assert.equal(clamped, 'clamp(13px, calc(1.9 * var(--vp-vw, 1vw)), 20px)');
    // Idempotent: second call must not wrap fallback 1vw again
    assert.equal(rewriteViewportUnitsValue(clamped), clamped);
  });
});

describe('coordinate helpers', () => {
  test('normal scaled mode converts points, rects and deltas by scale', () => {
    __setViewportStageForTest({
      scale: 0.5,
      stageW: 1920,
      stageH: 1080,
      offsetX: 0,
      offsetY: 0,
      letterboxed: false,
      active: true,
    });
    assert.equal(getViewportScale(), 0.5);
    assert.deepEqual(getLogicalViewport(), { width: 1920, height: 1080 });
    assert.deepEqual(toLogicalPoint(100, 50), { x: 200, y: 100 });
    assert.equal(toLogicalDelta(35), 70);
    assert.deepEqual(
      toLogicalRect({ left: 50, top: 20, width: 350, height: 45 }),
      { left: 100, top: 40, right: 800, bottom: 130, x: 100, y: 40, width: 700, height: 90 },
    );
    assert.equal(matchLogicalMedia('(max-height: 520px)'), false);
    assert.equal(matchLogicalMedia('(min-width: 1100px)'), true);
  });

  test('letterboxed mode subtracts offsetX/offsetY before dividing by scale', () => {
    __setViewportStageForTest({
      scale: 0.25,
      stageW: 1920,
      stageH: 1200,
      offsetX: 10,
      offsetY: 250,
      letterboxed: true,
      active: true,
    });
    assert.deepEqual(toLogicalPoint(110, 300), { x: 400, y: 200 });
    assert.deepEqual(
      toLogicalRect({ left: 10, top: 250, width: 480, height: 300 }),
      { left: 0, top: 0, right: 1920, bottom: 1200, x: 0, y: 0, width: 1920, height: 1200 },
    );
  });
});
