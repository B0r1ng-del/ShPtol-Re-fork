import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseStaleClipping } from '../../public/js/ui/assistant/clipping.js';

/** A slot as pixi-spine leaves it: the stale fields are currentGraphics + clippingContainer. */
const slot = (name, attachment, extra = {}) => ({
  data: { name },
  getAttachment: () => attachment,
  currentGraphics: { renderable: false },
  clippingContainer: { renderable: true, mask: { stale: true }, children: [{}, {}] },
  ...extra,
});
const skeleton = (slots) => ({ slots });

test('a slot swapped from a clipping attachment to a mesh loses its stale clip', () => {
  // Measured on 夕·青玉砚: setup pose Xi_R_EyeWhite2 (clipping, type 6); the Idle timeline swaps
  // the slot to Xi_R_EyeWhite (a mesh, type 2). pixi-spine keeps the clipping container, so the
  // 452 following slots — the face included — stay behind a mask whose polygon has 0 points.
  const meshSlot = slot('Xi_R_EyeWhite', { name: 'Xi_R_EyeWhite', type: 2 });
  const healthy = slot('Xi_Mouth_Oral_In', { name: 'Xi_Mouth_Oral_In', type: 6 });
  const sp = { skeleton: skeleton([meshSlot, healthy]) };
  const released = releaseStaleClipping(sp);
  assert.equal(released, 1, 'only the stale slot is released');
  assert.equal(meshSlot.currentGraphics, null, 'the stale graphics is dropped');
  assert.equal(meshSlot.clippingContainer, null, 'the stale container is dropped');
  assert.equal(healthy.clippingContainer.mask.stale, true, 'a slot still showing a clipping attachment is untouched');
  assert.equal(healthy.clippingContainer.children.length, 2, 'its clipped slots stay where they are');
});

test('a clipping slot whose attachment is gone (null) is released too', () => {
  // getAttachment() returns null between keys; the container must not survive that either.
  const empty = slot('Xi_R_EyeWhite', null);
  assert.equal(releaseStaleClipping({ skeleton: skeleton([empty]) }), 1);
  assert.equal(empty.clippingContainer, null);
});

test('a slot that never clipped is left alone', () => {
  const plain = { data: { name: 'Xi_Hair' }, getAttachment: () => ({ type: 0 }), currentGraphics: null, clippingContainer: null };
  assert.equal(releaseStaleClipping({ skeleton: skeleton([plain]) }), 0);
});

test('a region attachment swapped in place of a clipping one is released (not only meshes)', () => {
  const region = slot('BG_Scroll', { type: 0 });
  assert.equal(releaseStaleClipping({ skeleton: skeleton([region]) }), 1);
});
