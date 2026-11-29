// Display rate cap (render/frameRate.js).
//
// The setting is a page preference: PIXI's Ticker.maxFPS decides only how often a frame may be DRAWN. The battle sim
// keeps its own 30 Hz clock inside the same ticker callback, so nothing here can change what happens in a match. What
// these tests pin down is the FAILURE MODE: every value that is not one of the four labels must resolve to 0 (no cap),
// because a settings file written by another build, hand-edited, or saved before this key existed must never be able to
// stall the renderer. 'No cap' is also exactly what every build before this one did, so an unrecognised value degrades
// to the old behaviour rather than to a freeze.
//
// `node --test test/render/frame-rate.test.js`
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { frameRateCap, frameRateChanged, FRAME_RATE_CHOICES, NO_CAP } from '../../public/js/render/frameRate.js';

test('the four labels map to their ceilings', () => {
  assert.equal(frameRateCap('60'), 60);
  assert.equal(frameRateCap('120'), 120);
  assert.equal(frameRateCap('240'), 240);
  assert.equal(frameRateCap('off'), NO_CAP);
});

test('the choice list is the one settings.js sanitises against', () => {
  // ui/gameLogic/settings.js FRAME_RATES owns the stored values; this is the renderer's copy of the order for the panel.
  assert.deepEqual([...FRAME_RATE_CHOICES], ['60', '120', '240', 'off']);
  for (const v of FRAME_RATE_CHOICES) assert.equal(typeof frameRateCap(v), 'number');
});

test('anything unrecognised means no cap, never a stall', () => {
  for (const bad of ['', 'xyz', '0', '-5', 'NaN', 'Infinity', '30fps', ' 60 ', null, undefined, 60, 60.5, {}, [], true]) {
    assert.equal(frameRateCap(bad), NO_CAP, `frameRateCap(${JSON.stringify(bad)}) must be no cap`);
  }
});

test('the result is always an integer, because PIXI compares maxFPS against an accumulated delta', () => {
  for (const v of FRAME_RATE_CHOICES) assert.ok(Number.isInteger(frameRateCap(v)), `${v} must resolve to an integer`);
  // A decimal is not one of the labels, so it is refused rather than rounded: the panel cannot produce one.
  assert.equal(frameRateCap('59.9'), NO_CAP);
});

test('a change is reported only when the resolved ceiling differs', () => {
  assert.equal(frameRateChanged('120', '60'), true);
  assert.equal(frameRateChanged('off', '60'), true);
  assert.equal(frameRateChanged('60', '60'), false);
  // Same label again is the common case (every broadcast carries the current value) and must not touch the ticker.
  assert.equal(frameRateChanged('off', 'off'), false);
});

test('a broadcast without the key leaves the ticker alone', () => {
  // setSettings runs on EVERY settings broadcast; most carry no frameRate at all.
  assert.equal(frameRateChanged(undefined, '60'), false);
  assert.equal(frameRateChanged(null, '60'), false);
  assert.equal(frameRateChanged(120, '60'), false, 'a number is not a stored label');
});
