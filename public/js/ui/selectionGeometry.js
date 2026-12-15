// The native selection menu sits on the same board-projected perspective plane as the direction selector.
export const SELECTION_FRAME_SIZE = 560 * 1.82;
// [ASSUMED] Screen-space scale fitted to the owner's mode-specific selection screenshots.
const UI_PER_TILE = 192;

/** Project the selection UI plane through the same tile homography as the board (`g.poly` = [TL, TR, BR, BL]). */
export function selectionPlane(g, uiPerTile = UI_PER_TILE) {
  const p = g?.poly;
  if (!Array.isArray(p) || p.length !== 4) return null;
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  if (![x0, y0, x1, y1, x2, y2, x3, y3].every(Number.isFinite)) return null;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(det) < 1e-9) return null;
  const g1 = (dx3 * dy2 - dx2 * dy3) / det, h1 = (dx1 * dy3 - dx3 * dy1) / det;
  const a = x1 - x0 + g1 * x1, b = x3 - x0 + h1 * x3;
  const d = y1 - y0 + g1 * y1, e = y3 - y0 + h1 * y3;
  const k = (g1 + h1) / 2 + 1, u = uiPerTile > 0 ? uiPerTile : UI_PER_TILE;
  if (Math.abs(k) < 1e-9) return null;
  const m = [a / u / k, b / u / k, ((a + b) / 2 + x0) / k,
    d / u / k, e / u / k, ((d + e) / 2 + y0) / k, g1 / u / k, h1 / u / k, 1];
  return { m, css: `matrix3d(${[m[0], m[3], 0, m[6], m[1], m[4], 0, m[7], 0, 0, 1, 0, m[2], m[5], 0, 1].join(',')})` };
}

/** Map a selection-plane point (x, y) to screen CSS pixels. */
export function selectionPoint(plane, x, y) {
  const m = plane.m, w = m[6] * x + m[7] * y + 1;
  if (Math.abs(w) < 1e-9) return [m[2], m[5]];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

/** Inverse-map a screen CSS point (sx, sy) back onto the selection plane. */
export function selectionLocal(plane, sx, sy) {
  const m = plane.m, a = m[0] - sx * m[6], b = m[1] - sx * m[7];
  const d = m[3] - sy * m[6], e = m[4] - sy * m[7], det = a * e - b * d;
  if (Math.abs(det) < 1e-9) return [0, 0];
  const c = sx - m[2], f = sy - m[5];
  return [(c * e - b * f) / det, (a * f - c * d) / det];
}

export function selectionLayout(g, { board = true, vw = Infinity, vh = Infinity } = {}) {
  if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) return null;
  const s = g.s > 0 ? g.s : 64, scale = s / UI_PER_TILE;
  const x = g.x, y = g.y;
  const plane = selectionPlane(g);
  const place = (cx, cy, top = 95, bottom = 95, left = 100, right = 100) => {
    // Keep actions reachable at the viewport edges without moving the frame off the operator.
    if (plane) {
      const [px, py] = selectionPoint(plane, cx, cy);
      const sx = Math.max(6 + left * scale, Math.min(vw - 6 - right * scale, px));
      const sy = Math.max(6 + top * scale, Math.min(vh - 6 - bottom * scale, py));
      if (sx === px && sy === py) return { x: cx, y: cy };
      const [lx, ly] = selectionLocal(plane, sx, sy);
      return { x: lx, y: ly };
    }
    const sx = Math.max(6 + left * scale, Math.min(vw - 6 - right * scale, x + cx * scale));
    const sy = Math.max(6 + top * scale, Math.min(vh - 6 - bottom * scale, y + cy * scale));
    return { x: (sx - x) / scale, y: (sy - y) / scale };
  };
  const retreat = place(-222, -214, 116, 96, 122, 100);
  const sell = place(board ? 222 : 0, board ? -214 : -345, 145, 110, 118, 154);
  const skill = place(232, 216, 102, 190, 106, 106);
  const h = SELECTION_FRAME_SIZE / 2;
  const boxes = board ? [[-h, -h, h, h], [retreat.x - 95, retreat.y - 95, retreat.x + 95, retreat.y + 95],
    [sell.x - 118, sell.y - 145, sell.x + 154, sell.y + 110], [skill.x - 106, skill.y - 102, skill.x + 106, skill.y + 190]]
    : [[sell.x - 118, sell.y - 145, sell.x + 154, sell.y + 110]];
  let bounds;
  if (plane) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const [x0, y0, x1, y1] of boxes) {
      for (const [cx, cy] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
        const [px, py] = selectionPoint(plane, cx, cy);
        if (px < left) left = px;
        if (px > right) right = px;
        if (py < top) top = py;
        if (py > bottom) bottom = py;
      }
    }
    bounds = { left, top, right, bottom };
  } else {
    bounds = {
      left: x + Math.min(...boxes.map(b => b[0])) * scale,
      top: y + Math.min(...boxes.map(b => b[1])) * scale,
      right: x + Math.max(...boxes.map(b => b[2])) * scale,
      bottom: y + Math.max(...boxes.map(b => b[3])) * scale,
    };
  }
  return { x, y, scale, plane, retreat, sell, skill, bounds };
}
