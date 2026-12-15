const PATH_ATTACHMENT = 4;
const FIXED_POSITION = 0;
const LENGTH_SPACING = 0;
const PERCENT_SPACING = 2;
const TANGENT = 0;
const CHAIN = 1;
const CHAIN_SCALE = 2;
const EPSILON = 1e-5;

function wrapRadians(angle) {
  const turn = Math.PI * 2;
  const partial = angle % turn;
  if (partial > Math.PI) return partial - turn;
  if (partial < -Math.PI) return partial + turn;
  return partial;
}

/** Solve the two chain modes using the runtime's own sampled path positions. */
export function updateAssistantPathChain() {
  const path = this.target.getAttachment();
  const { bones, data, spaces, lengths, rotateMix, translateMix } = this;
  if (path?.type !== PATH_ATTACHMENT || (rotateMix <= 0 && translateMix <= 0)) return;

  const chainScale = data.rotateMode === CHAIN_SCALE;
  const lengthSpacing = data.spacingMode === LENGTH_SPACING;
  const samples = bones.length + 1;
  spaces.length = samples;
  spaces[0] = 0;
  for (let i = 0; i < bones.length; i++) {
    const { matrix, data: bone } = bones[i];
    if (chainScale || lengthSpacing) {
      const size = bone.length;
      const length = size < EPSILON ? 0 : Math.hypot(matrix.a * size, matrix.b * size);
      if (chainScale) lengths[i] = length;
      spaces[i + 1] = size < EPSILON ? 0 : length / size * (this.spacing + (lengthSpacing ? size : 0));
    } else spaces[i + 1] = this.spacing;
  }
  const positions = this.computeWorldPositions(path, samples, false, data.positionMode !== FIXED_POSITION, data.spacingMode === PERCENT_SPACING);
  const { a, b, c, d } = this.target.bone.matrix;
  const offset = data.offsetRotation * Math.PI / 180 * (a * d - b * c > 0 ? 1 : -1);
  const followTip = data.rotateMode === CHAIN && data.offsetRotation === 0;
  let x = positions[0], y = positions[1];

  for (const [i, bone] of bones.entries()) {
    const matrix = bone.matrix;
    matrix.tx += (x - matrix.tx) * translateMix;
    matrix.ty += (y - matrix.ty) * translateMix;
    const next = (i + 1) * 3;
    const dx = positions[next] - x;
    const dy = positions[next + 1] - y;
    x = positions[next];
    y = positions[next + 1];
    if (chainScale && lengths[i] > 0) {
      const scale = 1 + (Math.hypot(dx, dy) / lengths[i] - 1) * rotateMix;
      matrix.a *= scale;
      matrix.b *= scale;
    }
    if (rotateMix > 0) {
      const heading = spaces[i + 1] === 0 ? positions[next + 2] : Math.atan2(dy, dx);
      let angle = heading - Math.atan2(matrix.b, matrix.a);
      if (followTip) {
        const cos = Math.cos(angle), sin = Math.sin(angle);
        x += (bone.data.length * (cos * matrix.a - sin * matrix.b) - dx) * rotateMix;
        y += (bone.data.length * (sin * matrix.a + cos * matrix.b) - dy) * rotateMix;
      } else angle += offset;
      angle = wrapRadians(angle) * rotateMix;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const { a, b, c, d } = matrix;
      matrix.a = cos * a - sin * b;
      matrix.b = sin * a + cos * b;
      matrix.c = cos * c - sin * d;
      matrix.d = sin * c + cos * d;
    }
    bone.appliedValid = false;
  }
}

/** Keep the compatibility change on 3.8 portraits. Tangent already works. */
export function fixAssistantPathChains(spine) {
  if (!/^3\.8(?:\.|$)/.test(spine.spineData.version)) return;
  for (const constraint of spine.skeleton.pathConstraints) {
    if (constraint.data.rotateMode === TANGENT) continue;
    // pixi-spine 4.0.6 nests the Chain/ChainScale heading branches under a
    // duplicate tangent condition. In either chain mode the heading stays 0°.
    constraint.update = updateAssistantPathChain;
  }
}
