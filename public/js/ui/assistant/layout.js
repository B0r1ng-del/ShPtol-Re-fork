/**
 * Lobby assistant layout: pure functions, no DOM, no PIXI.
 *
 * ★ The defect this module exists for (measured 2026-12-12, session [958b]):
 * the lobby used to scale by the WHOLE skeleton bounds and centre those bounds on the pose
 * anchor. A dynamic illustration's bounds include its painted backdrop, which is often far
 * wider than the operator. 源远流长: bounds (-2077, 498, 3104, 1336) put the torso bone at
 * screen x≈1050 while the lobby menu panel starts at x=657 on a 1264 wide screen — the head
 * and body were simply behind the menu, not missing. 青玉砚's head bone landed on the panel
 * edge at x=640. So the layout aligns the SUBJECT box (the operator), and keeps the subject
 * out of the region the menu owns.
 *
 * Coordinates are skeleton units (the Spine's local space, y up). The caller converts the
 * result to a transform: scale.set(s, -s) flips y, so screen = anchor + world * s with the
 * y axis reversed (see computeAssistantLayout → toScreen).
 */

/** Bones whose world positions mark the operator. Names come from the official rigs
 *  (O_* on 黍, Xi_* on 夕, Angel_* on 新约能天使, Ling_* on 令), and O_<operator>_… (令 rigs
 *  are named O_Ling_head_Up10 / O_Ling_waist_body4: the operator name may follow the prefix). */
const SUBJECT_BONE = /^(?:O|Xi|Angel|Ling)(?:_[A-Za-z]+)?_?(?:HD|Head|BODY|Body|waist|chest|Neck)/i;
/** Slots that paint scenery; they must not define where the operator is. */
const SCENERY_SLOT = /(^|_)(?:BG|Background|Scene)(_|$)|^A_BG|^BG_|_bg\d*$|_bg_\d+$/i;

const finite = (v) => Number.isFinite(v);
const union = (a, b) => (!a ? b : !b ? a : {
  minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY),
  maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY),
});

/** World box of the bones that name the operator (null when the rig names none).
 *
 *  Only the MAIN CLUSTER of those bones counts. The name pattern also catches long trailing
 *  ribbons and effect chains — on 新约能天使, 32 of 34 matches sit within x 40…152 while
 *  Angel_Chest_TB (x -1191) and Angel_Chest_TF (x +1317) are far out; their union is 2782 wide,
 *  which moved her a thousand pixels off screen. Bones further from the median than the
 *  cluster is tall are dropped before the box is taken. */
export function subjectBoneBox(bones) {
  if (!Array.isArray(bones)) return null;
  const hits = [];
  for (const b of bones) {
    const name = b && b.data && b.data.name;
    if (!name || !SUBJECT_BONE.test(name)) continue;
    if (!finite(b.worldX) || !finite(b.worldY)) continue;
    hits.push(b);
  }
  if (!hits.length) return null;
  if (hits.length < 4) return boxOf(hits);
  const median = (xs) => { const v = xs.slice().sort((p, q) => p - q); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
  const mx = median(hits.map(b => b.worldX)), my = median(hits.map(b => b.worldY));
  // A first, generous box around the median gives the scale of the body.
  const near = hits.filter(b => Math.abs(b.worldX - mx) <= 400 && Math.abs(b.worldY - my) <= 400);
  const core = boxOf(near.length >= 4 ? near : hits);
  const reach = Math.max(160, core.maxY - core.minY, (core.maxX - core.minX) / 2);
  const kept = hits.filter(b => Math.abs(b.worldX - mx) <= reach && Math.abs(b.worldY - my) <= reach);
  return boxOf(kept.length >= 4 ? kept : hits);
}

const boxOf = (list) => {
  let box = null;
  for (const b of list) box = union(box, { minX: b.worldX, minY: b.worldY, maxX: b.worldX, maxY: b.worldY });
  return box;
};

/** Box of the vertices the non-scenery slots draw (fallback when no bone names match). */
export function subjectVertexBox(slots) {
  let box = null;
  if (!Array.isArray(slots)) return null;
  for (const slot of slots) {
    if (!slot || slot.attachment == null || !slot.attachment.computeWorldVertices) continue;
    if (SCENERY_SLOT.test(slot.data?.name || '')) continue;
    const n = slot.attachment.worldVerticesLength;
    if (!(n > 0)) continue;
    const out = new Float32Array(n);
    try { slot.attachment.computeWorldVertices(slot, 0, n, out, 0, 2); } catch { continue; }
    for (let i = 0; i + 1 < n; i += 2) {
      const x = out[i], y = out[i + 1];
      if (!finite(x) || !finite(y)) continue;
      box = union(box, { minX: x, minY: y, maxX: x, maxY: y });
    }
  }
  return box;
}

/** Which box stands for the operator: the subject bones, else the drawn vertices, else the bounds. */
export function subjectBox({ bounds, bones, slots, focusBones } = {}) {
  if (bounds && (!finite(bounds.x) || !finite(bounds.y) || !(bounds.width > 0) || !(bounds.height > 0))) return null;
  const bone = focusBones ? boxOf(focusBones) : subjectBoneBox(bones);
  if (bone && bone.maxX - bone.minX > 0 && bone.maxY - bone.minY > 0) return bone;
  return subjectVertexBox(slots) || bounds || null;
}

/**
 * Layout of one assistant.
 * @param {object} o
 * @param {number} o.hostW host width (CSS px)
 * @param {number} o.hostH host height (CSS px)
 * @param {{x:number,y:number,scale:number}} o.pose the saved position {x: % of width, y: % of height, scale}
 * @param {{x:number,y:number,width:number,height:number}} o.bounds whole skeleton bounds (skeleton units)
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} [o.focus] subject box (skeleton units)
 * @param {number} [o.safeRight] the left edge of the menu panel (CSS px); the subject stays left of it
 * @param {number} [o.safePad] margin kept between the subject and the panel
 * @returns {{scale:number,x:number,y:number,clamped:boolean,overflow:boolean,anchorX:number,anchorY:number,subjectX:number}}
 *   x/y is the PIXI position for scale.set(scale, -scale); clamped = shifted to clear the panel;
 *   overflow = the subject is wider than the free area (it then keeps its head left of the panel).
 */
export function computeAssistantLayout({ hostW, hostH, pose, bounds, focus, safeRight, safePad = 16 }) {
  const w = Math.max(1, hostW || 0), h = Math.max(1, hostH || 0);
  const p = pose || {};
  const px = finite(p.x) ? p.x : 29, py = finite(p.y) ? p.y : 2, ps = finite(p.scale) && p.scale > 0 ? p.scale : 1;
  const b = focus && focus.maxX > focus.minX && focus.maxY > focus.minY
    ? { x: focus.minX, y: focus.minY, width: focus.maxX - focus.minX, height: focus.maxY - focus.minY }
    : bounds;
  const scale = h * 1.04 * ps / Math.max(1, bounds.height);
  // The pose anchor names the subject's centre; the scale still comes from the whole bounds so the
  // painted backdrop keeps the size the player chose.
  const cx = b.x + b.width / 2;
  const anchorX = w * px / 100, anchorY = h * py / 100;
  let x = anchorX - cx * scale;
  const y = anchorY + (bounds.y + bounds.height) * scale;
  let clamped = false, overflow = false;
  if (finite(safeRight) && safeRight > 0) {
    const limit = safeRight - safePad;
    // Right edge of the SUBJECT when it is centred on the pose anchor (before any shift).
    const subjectRight = x + b.x * scale + b.width * scale;
    const shift = subjectRight - limit;
    if (shift > 0) {
      // Shift left by what the subject needs: the subject is what the player looks at, and
      // the painted scenery around it may run off-stage as far as it likes. The only
      // limit keeps some of the artwork on screen (its right edge does not pass x = 0).
      const artRightNow = x + (bounds.x + bounds.width) * scale;
      const maxShift = Math.max(0, artRightNow - 8);
      const dx = Math.min(shift, maxShift);
      x -= dx;
      clamped = dx > 0;
      overflow = shift - dx > 0.5;
    }
  }
  return { scale, x, y, clamped, overflow, anchorX, anchorY, subjectX: x + cx * scale };
}

/** Screen point of a skeleton-space point under a layout (for tests and the drag editor). */
export function toScreen(layout, px, py) {
  return { x: layout.x + px * layout.scale, y: layout.y - py * layout.scale };
}
