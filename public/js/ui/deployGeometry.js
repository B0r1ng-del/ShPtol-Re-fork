// Project the native 426px direction-selector plane through the same tile homography as the board.
// The UI-to-tile scale is fitted to the owner's 2026-10-26 recording (7.0s / 20.5s); asset layout is native.
export const DEPLOY_UI_PER_TILE = 128;
export const DEPLOY_FRAME = 426;
export const DEPLOY_DIAGONAL = DEPLOY_FRAME / Math.SQRT2;
// Owner's reference: the thumb may project about one fifth of a frame radius beyond the outer corner.
export const DEPLOY_THUMB_LIMIT = DEPLOY_DIAGONAL * .70;

export function deploymentThumb(dx, dy) {
  const distance = Math.hypot(dx, dy), scale = distance > DEPLOY_THUMB_LIMIT ? DEPLOY_THUMB_LIMIT / distance : 1;
  return [dx * scale, dy * scale];
}

export function deploymentPlane(geometry) {
  const p = geometry?.poly;
  if (!p || p.length !== 4) return null;
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-9) return null;
  const g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3;
  const d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  const k = (g + h) / 2 + 1, u = DEPLOY_UI_PER_TILE;
  const m = [a / u / k, b / u / k, ((a + b) / 2 + x0) / k,
    d / u / k, e / u / k, ((d + e) / 2 + y0) / k, g / u / k, h / u / k, 1];
  return { m, css: `matrix3d(${[m[0], m[3], 0, m[6], m[1], m[4], 0, m[7], 0, 0, 1, 0, m[2], m[5], 0, 1].join(',')})` };
}

export function deployPoint(plane, x, y) {
  const m = plane.m, w = m[6] * x + m[7] * y + 1;
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

export function deployLocal(plane, x, y) {
  const m = plane.m, a = m[0] - x * m[6], b = m[1] - x * m[7];
  const d = m[3] - y * m[6], e = m[4] - y * m[7], det = a * e - b * d;
  if (Math.abs(det) < 1e-9) return [0, 0];
  const c = x - m[2], f = y - m[5];
  return [(c * e - b * f) / det, (a * f - c * d) / det];
}

export function deployOutline(plane) {
  return [[0, -DEPLOY_DIAGONAL], [DEPLOY_DIAGONAL, 0], [0, DEPLOY_DIAGONAL], [-DEPLOY_DIAGONAL, 0]]
    .map(([x, y]) => deployPoint(plane, x, y));
}
