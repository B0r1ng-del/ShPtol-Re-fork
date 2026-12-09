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
export const FACING_STYLE = Object.freeze({ group: 'facing', color: 0xffa000, fill: 0.1, line: .3 });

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
  const tiles = useRangeHighlight(view, grid, row, col, bdir, radius);
  useEffect(() => { onPreview?.(bdir); }, [bdir]);
  useEffect(() => () => { showRange(view, null, row, col, null); }, []);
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
    <${Stripes} tiles=${tiles} view=${view} row=${row} col=${col} />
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

/** Keep the view's 'facing' highlight group on the rotated range; returns the tiles. */
function useRangeHighlight(view, grid, row, col, dir, radius) {
  const [tiles, setTiles] = useState([]);
  useLayoutEffect(() => { setTiles(showRange(view, grid, row, col, dir, FACING_STYLE, radius)); }, [view, grid, row, col, dir, radius]);
  return tiles;
}

/**
 * Where the striped range layer goes (client geometry is shared): with the 3D board on, UNDER the transparent Pixi
 * canvas and above the three.js board canvas — the units stand on the stripes like in the original. Otherwise (2D
 * board: the Pixi canvas is opaque; DOM fallback) the stripes are an overlay above the field and skip the piece's
 * own tile. Returns null for the overlay case.
 * @returns {{ host: HTMLElement, before: HTMLElement } | null}
 */
export function stripeMount(view) {
  const raw = rawOf(view);
  try {
    const dbg = raw && raw.debug;
    const canvas = dbg && dbg.app && dbg.app.view;
    const host = canvas && canvas.parentElement;
    if (!host || !dbg.board3d || typeof host.insertBefore !== 'function') return null;
    return { host, before: canvas };
  } catch { return null; }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
let stripeSeq = 0;

/** Screen polygons (client px) of range tiles, as SVG `points` strings, offset by (ox, oy). */
export function stripePolys(view, tiles, ox = 0, oy = 0) {
  const out = [];
  for (const [r, c] of tiles) {
    const t = tileScreen(view, r, c);
    if (t && Array.isArray(t.poly) && t.poly.length >= 3) out.push({ k: `${r},${c}`, pts: t.poly.map((p) => `${(p[0] - ox).toFixed(1)},${(p[1] - oy).toFixed(1)}`).join(' ') });
  }
  return out;
}

/**
 * Striped orange range tiles (the official look), re-projected every frame (the camera may still move). The solid
 * orange fill is the render view's highlight group under the units; these are the light stripes on top of it.
 */
function Stripes({ tiles, view, row, col }) {
  const [, setN] = useState(0);
  const renderedUnder = !!rawOf(view)?.stripesUnder?.();
  const mount = renderedUnder ? null : stripeMount(view);
  const key = tiles.map((t) => t.join(',')).join(';');
  // under the units (3D board): an imperatively managed <svg> between the two canvases
  useEffect(() => {
    if (!mount || !tiles.length) return undefined;
    const id = `fwheel-stripe-u${++stripeSeq}`;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'fwheel__stripes fwheel__stripes--under');
    svg.setAttribute('aria-hidden', 'true');
    Object.assign(svg.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', zIndex: '0', pointerEvents: 'none', overflow: 'visible' });
    svg.innerHTML = `<defs><pattern id="${id}" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">`
      + '<rect width="3.5" height="10" fill="rgba(255,178,70,.5)" /></pattern></defs><g></g>';
    const g = svg.lastChild;
    mount.host.insertBefore(svg, mount.before);
    let raf = 0;
    let last = '';
    const tick = () => {
      const hr = toLogicalRect(mount.host);
      if (!hr) return;
      const polys = stripePolys(view, tiles, hr.left, hr.top);
      const sig = polys.map((p) => p.pts).join('|');
      if (sig !== last) {
        last = sig;
        g.replaceChildren(...polys.map((p) => {
          const el = document.createElementNS(SVG_NS, 'polygon');
          el.setAttribute('points', p.pts);
          el.setAttribute('fill', `url(#${id})`);
          el.setAttribute('stroke', 'rgba(255,176,70,.9)');
          el.setAttribute('stroke-width', '1.5');
          return el;
        }));
      }
    };
    // ~30 Hz re-projection (see useTileScreen): full rAF here re-projected every polygon on each frame of a
    // high-refresh display while the wheel was open
    const STRIPE_FOLLOW_MS = 1000 / 30;
    const loop = () => { tick(); raf = setTimeout(loop, STRIPE_FOLLOW_MS); };
    loop();
    return () => { clearTimeout(raf); svg.remove(); };
  }, [key, view, !!mount]);
  // overlay (2D board / fallback): never over the piece's own tile, so the unit being placed stays visible
  const over = mount || renderedUnder ? [] : tiles.filter(([r, c]) => r !== row || c !== col);
  const overKey = over.map((t) => t.join(',')).join(';');
  useEffect(() => {
    if (!over.length) return undefined;
    let raf = 0;
    let last = '';
    const tick = () => {
      const t = tileScreen(view, over[0][0], over[0][1]);
      const k = t ? `${t.x.toFixed(1)},${t.y.toFixed(1)}` : '';
      if (k !== last) { last = k; setN((n) => n + 1); }
    };
    // ~30 Hz (see useTileScreen)
    const STRIPE_FOLLOW_MS = 1000 / 30;
    const loop = () => { tick(); raf = setTimeout(loop, STRIPE_FOLLOW_MS); };
    loop();
    return () => clearTimeout(raf);
  }, [overKey, view]);
  if (!over.length) return null;
  const polys = stripePolys(view, over);
  return html`<svg class="fwheel__stripes" aria-hidden="true">
    <defs>
      <pattern id="fwheel-stripe" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <rect width="3.5" height="10" fill="rgba(255,178,70,.42)" />
      </pattern>
    </defs>
    ${polys.map((p) => html`<polygon key=${p.k} points=${p.pts} fill="url(#fwheel-stripe)" stroke="rgba(255,176,70,.35)" stroke-width="1" />`)}
  </svg>`;
}
