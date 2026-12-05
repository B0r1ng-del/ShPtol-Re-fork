// The native selection menu is a camera-facing UI canvas, not a decal flattened onto the board.
export const SELECTION_FRAME_SIZE = 560 * 1.62;
// [ASSUMED] Screen-space scale fitted to the owner's mode-specific selection screenshots.
const UI_PER_TILE = 192;

export function selectionLayout(g, { board = true, vw = Infinity, vh = Infinity } = {}) {
  if (!g || !Number.isFinite(g.x) || !Number.isFinite(g.y)) return null;
  const s = g.s > 0 ? g.s : 64, scale = s / UI_PER_TILE;
  const x = g.x, y = g.y;
  const place = (cx, cy, top = 95, bottom = 95, left = 100, right = 100) => {
    // Keep actions reachable at the viewport edges without moving the frame off the operator.
    const sx = Math.max(6 + left * scale, Math.min(vw - 6 - right * scale, x + cx * scale));
    const sy = Math.max(6 + top * scale, Math.min(vh - 6 - bottom * scale, y + cy * scale));
    return { x: (sx - x) / scale, y: (sy - y) / scale };
  };
  const retreat = place(-195, -195);
  const sell = place(board ? 195 : 0, board ? -195 : -300, 145, 110, 110, 125);
  const skill = place(195, 195, 102, 190, 106, 106);
  const h = SELECTION_FRAME_SIZE / 2;
  const boxes = board ? [[-h, -h, h, h], [retreat.x - 95, retreat.y - 95, retreat.x + 95, retreat.y + 95],
    [sell.x - 110, sell.y - 145, sell.x + 120, sell.y + 110], [skill.x - 106, skill.y - 102, skill.x + 106, skill.y + 190]]
    : [[sell.x - 110, sell.y - 145, sell.x + 120, sell.y + 110]];
  return { x, y, scale, retreat, sell, skill, bounds: {
    left: x + Math.min(...boxes.map(b => b[0])) * scale,
    top: y + Math.min(...boxes.map(b => b[1])) * scale,
    right: x + Math.max(...boxes.map(b => b[2])) * scale,
    bottom: y + Math.max(...boxes.map(b => b[3])) * scale,
  } };
}
