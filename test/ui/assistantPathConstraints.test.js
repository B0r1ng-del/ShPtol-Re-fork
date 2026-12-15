import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixAssistantPathChains, updateAssistantPathChain } from '../../public/js/ui/assistant/pathConstraints.js';
import { portraitActionDescriptor } from '../../public/js/ui/assistantEffects.js';

const matrix = () => ({ a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`);

function chain({ rotateMode = 2, spacing = 3, angles = [0, 0], points = [1, 2, 1, 8] } = {}) {
  const bone = { matrix: matrix(), data: { length: 3 }, appliedValid: true };
  const data = { rotateMode, spacingMode: 1, positionMode: 0, offsetRotation: 0 };
  return {
    bone, data, target: { getAttachment: () => ({ type: 4 }), bone: { matrix: matrix() } },
    bones: [bone], spaces: [], lengths: [], rotateMix: 1, translateMix: 1, spacing,
    computeWorldPositions(path, samples, tangents) {
      assert.equal(path.type, 4);
      assert.equal(samples, 2);
      assert.equal(tangents, false);
      return [points[0], points[1], angles[0], points[2], points[3], angles[1]];
    },
  };
}

test('chain scale follows the sampled segment and length instead of rotating to world zero', () => {
  const constraint = chain();
  updateAssistantPathChain.call(constraint);
  const { matrix: m, appliedValid } = constraint.bone;
  close(m.a, 0);
  close(m.b, 2);
  close(m.tx, 1);
  close(m.ty, 2);
  assert.equal(appliedValid, false);
});

test('a zero-spaced chain uses the sampled tangent', () => {
  const constraint = chain({ rotateMode: 1, spacing: 0, points: [1, 2, 1, 2], angles: [0, -Math.PI / 2] });
  updateAssistantPathChain.call(constraint);
  close(constraint.bone.matrix.a, 0);
  close(constraint.bone.matrix.b, -1);
});

test('the compatibility adapter leaves Tangent constraints and newer spine versions alone', () => {
  const stock = () => {};
  const tangent = { data: { rotateMode: 0 }, update: stock };
  const nonTangent = { data: { rotateMode: 2 }, update: stock };
  const skeleton = { pathConstraints: [tangent, nonTangent] };
  fixAssistantPathChains({ spineData: { version: '4.1.0' }, skeleton });
  assert.equal(nonTangent.update, stock);
  fixAssistantPathChains({ spineData: { version: '3.8.99' }, skeleton });
  assert.equal(tangent.update, stock);
  assert.equal(nonTangent.update, updateAssistantPathChain);
});

test('portrait effects omit scene-capture masks without reindexing supported materials', () => {
  const source = { nodes: [{ id: 0 }], materials: [
    { shader: 'Torappu/Particles-L2D/Disturb/Disturb GrabPassOnce' },
    { shader: 'Torappu/Particles/AlphaBlend' },
  ] };
  const action = portraitActionDescriptor(source, 3);
  assert.deepEqual(action.materials, [null, source.materials[1]]);
  assert.equal(source.materials[0].shader.endsWith('GrabPassOnce'), true);
});
