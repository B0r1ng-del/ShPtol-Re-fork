// Native four-direction placement selector: the owned client's 426px layout and sprites,
// projected through the board plane (including SideBy perspective and mirrored boss halves).
// The pending piece stays pinned until confirmation or cancellation; a release outside the
// centre commits once, return to centre / the native cancel tag / Esc cancels. Arrow keys and
// Enter remain available. The range is rendered under the operators by the field renderer.
// Optional view hooks preserve the DOM fallback and lightweight test views.

import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { deploymentPlane, deployLocal, deployOutline, deploymentThumb, DEPLOY_DIAGONAL, DEPLOY_UI_PER_TILE } from './deployGeometry.js';
import { DIRS, DIR_LABEL, DEAD_ZONE_TILES, dirFromDelta, dirFromKey, rangeTiles, normDir, boardDir, viewMirrored } from './facing.js';
import { facingSwallows, facingEnter } from './gameLogic/shortcuts.js';
import { settingsStore } from './settings.js';
import { t } from '../../../shared/i18n.js';
import { GEO } from '../../../shared/constants.js';
import { getLogicalViewport, toLogicalPoint, toLogicalRect } from './viewportScale.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const rawOf = (view) => (view && view.raw) || view || null;

/** Range highlight of the wheel / a selected unit (orange, drawn under the units by the render engine). */
export const FACING_STYLE = Object.freeze({ group: 'facing', color: 0xff951b, fill: .24, line: .12 });

// ---- view bridge ---------------------------------------------------------------------------------------------------

/**
 * Screen geometry of a tile's top face, in client px: centre, px per tile at that depth, the 4 corners.
 * @returns {{ x: number, y: number, s: number, poly: Array<[number, number]> } | null}
 */
export function tileScreen(view, row, col) {
  const raw = rawOf(view);
  if (!raw || !Number.isInteger(row) || !Number.isInteger(col)) return null;
  try {
    if (typeof raw.tileScreen === 'function') {
      const r = raw.tileScreen(row, col);
      if (r && Number.isFinite(r.x) && Number.isFinite(r.y)) return r;
    }
    const dbg = raw.debug;
    const cam = dbg && dbg.cam;
    const canvas = dbg && dbg.app && dbg.app.view;
    if (cam && typeof cam.project === 'function' && canvas && typeof canvas.getBoundingClientRect === 'function') {
      const z = dbg.tiles && typeof dbg.tiles.heightAt === 'function' ? dbg.tiles.heightAt(row, col) : 0;
      const cr = toLogicalRect(canvas);
      if (!cr) return null;
      const c = cam.project(col, row, z);
      const corner = (dx, dy) => { const p = cam.project(col + dx, row + dy, z); return [cr.left + p.x, cr.top + p.y]; };
      return { x: cr.left + c.x, y: cr.top + c.y, s: c.s, poly: [corner(-0.5, 0.5), corner(0.5, 0.5), corner(0.5, -0.5), corner(-0.5, -0.5)] };
    }
  } catch { /* no geometry: the caller hides its visuals */ }
  return null;
}

/** Per-view pins of the engine fallback (dev hooks): uid → { row, col }. */
const pins = new WeakMap();

function pinLoop(raw) {
  const st = pins.get(raw);
  if (!st || st.raf) return;
  const step = () => {
    st.raf = 0;
    if (!st.map.size) return;
    try {
      const views = raw.debug && raw.debug.views;
      const heightAt = raw.debug && raw.debug.tiles && raw.debug.tiles.heightAt ? (r, c) => raw.debug.tiles.heightAt(r, c) : () => 0;
      for (const [uid, t] of st.map) {
        const v = views && views.get('p:' + uid);
        if (!v || v.destroyed) continue;
        const w = { x: t.col, y: t.row, z: heightAt(t.row, t.col) };
        v._home = w;
        if (!v._tween || v._tween.tx !== w.x || v._tween.ty !== w.y) {
          if (Math.abs(v.x - w.x) + Math.abs(v.y - w.y) > 1e-3) v._tween = { fx: v.x, fy: v.y, fz: v.z, tx: w.x, ty: w.y, tz: w.z, t: 0 };
          else v._tween = null;
        }
        v.lift = 0;
      }
    } catch { /* view torn down */ }
    st.raf = requestAnimationFrame(step);
  };
  st.raf = requestAnimationFrame(step);
}

/**
 * Keep a dropped piece standing on `tile` while its direction is being chosen / the move is in flight (`tile` null
 * releases it; the caller re-applies the prep state so the piece settles where the server says).
 */
export function holdPiece(view, uid, tile) {
  const raw = rawOf(view);
  if (!raw || !Number.isInteger(uid)) return;
  try {
    if (typeof raw.holdPiece === 'function') { raw.holdPiece(uid, tile || null); return; }
  } catch { return; }
  if (!raw.debug || !raw.debug.views) return;
  let st = pins.get(raw);
  if (!st) { st = { map: new Map(), raf: 0 }; pins.set(raw, st); }
  if (tile && Number.isInteger(tile.row) && Number.isInteger(tile.col)) {
    st.map.set(uid, { row: tile.row, col: tile.col });
    pinLoop(raw);
  } else {
    st.map.delete(uid);
    if (!st.map.size && st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
  }
}

/** Show a piece facing `dir` (live wheel preview, or the stored m.private `dir`). */
export function setPieceDir(view, uid, dir) {
  const raw = rawOf(view);
  if (!raw || !Number.isInteger(uid)) return;
  try {
    if (typeof raw.setPieceDir === 'function') { raw.setPieceDir(uid, normDir(dir)); return; }
    const v = raw.debug && raw.debug.views && raw.debug.views.get('p:' + uid);
    if (v && typeof v.setDir === 'function') v.setDir(normDir(dir));
  } catch { /* cosmetic only */ }
}

/**
 * Apply the stored facing of every own piece (board: `piece.dir`, default RIGHT; bench: RIGHT) to the view, except
 * `skip` (the piece whose direction the wheel is previewing).
 */
export function syncPieceDirs(view, priv, skip = null) {
  if (!view || !priv) return;
  for (const p of Array.isArray(priv.board) ? priv.board : []) if (p && p.uid !== skip) setPieceDir(view, p.uid, p.dir);
  for (const list of [priv.hand, priv.temp]) for (const p of Array.isArray(list) ? list : []) if (p && p.uid !== skip && p.kind !== 'item') setPieceDir(view, p.uid, 'RIGHT');
}

/** Light the rotated range of a piece on (row, col) facing `dir` (no grid / dir clears the style's group). */
export function showRange(view, grid, row, col, dir, style = FACING_STYLE, radius = null) {
  if (!view || typeof view.highlightTiles !== 'function') return [];
  const radial = Number.isFinite(radius) && radius > 0;
  const global = radius === 0 && Array.isArray(grid) && grid.length === 0;
  const tiles = global ? Array.from({ length: GEO.ROWS }, (_, r) => Array.from({ length: GEO.COLS }, (_, c) => [r, c])).flat()
    : grid && (dir || radial) ? rangeTiles(grid, row, col, radial ? 'RIGHT' : dir) : [];
  const nextStyle = radial || global
    ? { ...style, researchRange: true, ...(global ? { researchGlobal: true } : {}) }
    : (grid && dir && Number.isInteger(row) && Number.isInteger(col) ? { ...style, origin: { row, col, dir } } : style);
  try { view.highlightTiles(tiles, nextStyle); } catch { /* cosmetic */ }
  return tiles;
}

/** Follow a tile's screen position (the camera may still be moving, the window may resize). */
export function useTileScreen(view, row, col, { settled = false } = {}) {
  const [g, setG] = useState(() => tileScreen(view, row, col));
  const last = useRef('');
  useEffect(() => {
    let raf = 0;
    let alive = true;
    // no tile (nothing selected): nothing to follow
    if (!view || !Number.isInteger(row) || !Number.isInteger(col)) { last.current = ''; setG(null); return undefined; }
    last.current = '';
    const tick = () => {
      // Panel docking needs the settled position, not a full game-screen render on every camera frame.
      // The small underframe / direction components keep their own frame-rate followers.
      if (settled && last.current && rawOf(view)?.cameraMoving?.()) return;
      let t = tileScreen(view, row, col);
      if (t?.menuS > 0) t = { ...t, s: t.menuS };
      const key = t ? JSON.stringify([Math.round(t.s * 100), t.poly?.map(p => p.map(v => Math.round(v * 10)))]) : '';
      if (key !== last.current) { last.current = key; setG(t); }
    };
    const loop = () => {
      if (!alive) return;
      tick();
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [view, row, col, settled]);
  return g;
}

// ---- the wheel -------------------------------------------------------------------------------------------------------

const SIDE_ROT = { DOWN: 0, LEFT: 90, UP: 180, RIGHT: 270 };
const NATIVE_DEPLOY = '/assets/ui/native-deploy/';

/** Native direction-selector layout on the board plane; no move is sent until release confirms a direction. */
export function FacingWheel({ view, row, col, grid, radius = null, legal = null, name = '', onPreview, onCommit, onCancel }) {
  const g = useTileScreen(view, row, col);
  const plane = deploymentPlane(g);
  const [dir, setDir] = useState(null);
  const [drag, setDrag] = useState(null);
  const [thumb, setThumb] = useState([0, 0]);
  const live = useRef({}), pointer = useRef(null), origin = useRef(null), finished = useRef(false);
  const rootRef = useRef(null);
  const mirror = viewMirrored(view) || !!g?.mirror;
  const bdir = boardDir(dir, mirror);
  live.current = { g, plane, dir, bdir, mirror, onCommit, onCancel };
  useLayoutEffect(() => {
    showRange(view, grid, row, col, bdir, FACING_STYLE, radius);
    return () => showRange(view, null, row, col, null);
  }, [view, grid, row, col, bdir, radius]);
  useEffect(() => { onPreview?.(bdir); }, [bdir]);

  useEffect(() => {
    if (!legal?.length) return;
    const style = { group: 'facingLegal', color: 0x83ed43, fill: .56, line: .15 };
    view.highlightTiles(legal, style);
    return () => view.highlightTiles([], style);
  }, [view, legal]);

  const finish = (direction) => {
    if (finished.current) return;
    finished.current = true;
    pointer.current = null;
    if (direction) live.current.onCommit(boardDir(direction, live.current.mirror));
    else live.current.onCancel();
  };
  const local = (x, y) => {
    const L = live.current;
    if (L.plane) return deployLocal(L.plane, x, y);
    return [(x - (L.g?.x || 0)) / (L.g?.s || 64) * DEPLOY_UI_PER_TILE,
      (y - (L.g?.y || 0)) / (L.g?.s || 64) * DEPLOY_UI_PER_TILE];
  };
  const choose = (x, y) => {
    let [dx, dy] = local(x, y);
    if (origin.current) { dx -= origin.current[0]; dy -= origin.current[1]; }
    const d = dirFromDelta(dx, dy, DEPLOY_UI_PER_TILE * DEAD_ZONE_TILES);
    setDir(d);
    setThumb(deploymentThumb(dx, dy));
    return d;
  };
  const onDown = (e) => {
    if (e.button != null && e.button !== 0) { e.preventDefault(); return; }
    if (pointer.current != null || e.target.closest?.('.fwheel__cancel')) return;
    e.preventDefault();
    const pt = toLogicalPoint(e.clientX, e.clientY);
    const p = local(pt.x, pt.y);
    origin.current = Math.abs(p[0]) + Math.abs(p[1]) > DEPLOY_DIAGONAL * 1.18 ? p : null;
    pointer.current = e.pointerId;
    setDrag(e.pointerId);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* older browsers */ }
    choose(pt.x, pt.y);
  };
  const onMove = (e) => {
    if (pointer.current === e.pointerId) {
      const pt = toLogicalPoint(e.clientX, e.clientY);
      choose(pt.x, pt.y);
    }
  };
  const onUp = (e) => {
    if (pointer.current !== e.pointerId) return;
    const pt = toLogicalPoint(e.clientX, e.clientY);
    const d = choose(pt.x, pt.y);
    setDrag(null); origin.current = null;
    finish(d);
  };
  const onCancelPointer = (e) => {
    if (pointer.current === e.pointerId) finish(null);
  };
  useEffect(() => {
    const onKey = (e) => {
      const L = live.current;
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); finish(null); return; }
      const k = dirFromKey(e.key);
      if (k) { e.preventDefault(); e.stopImmediatePropagation(); setDir(k); return; }
      const enter = facingEnter(e, !!L.dir);
      if (enter) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (enter === 'cancel') finish(null);
        else if (enter === 'commit') finish(L.dir);
        return;
      }
      if (facingSwallows(e, settingsStore.get().keys)) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    const onBlur = () => finish(null);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    rootRef.current?.focus({ preventScroll: true });
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('blur', onBlur); };
  }, []);

  const outline = plane ? deployOutline(plane) : null;
  const vp = outline ? getLogicalViewport() : null;
  const shade = outline ? `M0 0H${vp.width}V${vp.height}H0Z M${outline.map(p => p.join(' ')).join('L')}Z` : null;
  return html`<div ref=${rootRef} tabIndex="-1" class=${cx('fwheel', 'fwheel--native', drag != null && 'is-pressed', dir && ['has-direction', `is-${dir.toLowerCase()}`])}
    role="dialog" aria-label=${name ? t('选择「{name}」的朝向', { name }) : t('选择朝向')}
    onPointerDown=${onDown} onPointerMove=${onMove} onPointerUp=${onUp} onPointerCancel=${onCancelPointer} onLostPointerCapture=${onCancelPointer}
    onContextMenu=${e => { e.preventDefault(); finish(null); }}>
    ${shade ? html`<svg class="fwheel__shade" aria-hidden="true"><path d=${shade} fill-rule="evenodd" /></svg>` : null}

    ${plane ? html`<div class="fwheel__plane" data-testid="deploy-direction-plane" style=${`transform:${plane.css}`}>
      <div class="fwheel__native-offset">
        ${DIRS.map(d => html`<div key=${d} class=${cx('fwheel__native-side', dir === d && 'is-on')} data-direction=${d} style=${`--side-rotation:${SIDE_ROT[d]}deg`}>
          <div class="fwheel__native-edge"></div><img class="fwheel__native-arrow" src=${NATIVE_DEPLOY + 'direction-arrow.png'} alt="" />
        </div>`)}
      </div>
      <img class="fwheel__native-thumb" src=${NATIVE_DEPLOY + 'direction-thumb.png'} alt="" style=${`transform:translate(${thumb[0]}px,${thumb[1]}px)`} />
      <img class="fwheel__cancel-art" src=${NATIVE_DEPLOY + 'cancel.png'} alt="" />
      <button type="button" class="fwheel__cancel" aria-label=${t('点击取消')} onPointerDown=${e => e.stopPropagation()} onClick=${e => { e.stopPropagation(); finish(null); }}></button>
      <img class="fwheel__native-tip" src=${NATIVE_DEPLOY + 'drag-back.png'} alt=${t('拖回中心区域取消')} />
    </div>` : null}
    <span class="fwheel__sr" aria-live="polite">${dir ? t('朝向：{dir}', { dir: t(DIR_LABEL[dir]) }) : t('拖动以选择朝向')}</span>
  </div>`;
}
