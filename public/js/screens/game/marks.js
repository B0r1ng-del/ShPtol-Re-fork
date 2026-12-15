// public/js/screens/game/marks.js — class-name join and the field highlight styles the match screen passes to the view.

export const cx = (...p) => p.flat().filter(Boolean).join(' ');

export const HUD_HZ_MS = 200;

/** Range tiles of the selected unit (its own highlight group: the wheel's 'facing' group may be up at the same time). */
export const SEL_RANGE = Object.freeze({ group: 'selRange', color: 0xff951b, fill: 0.24, line: 0.12 });

/** Range tiles previewed while dragging an operator / summon / directional Art over a legal board tile. */
export const DRAG_RANGE = Object.freeze({ group: 'dragRange', color: 0xff951b, fill: 0.24, line: 0.12 });

/** The tile an armed merge-completing card's elite will take (its own group; gold like the promotion cue, render/fx.js). */
export const MERGE_HL = Object.freeze({ group: 'mergeTile', color: 0xffd45a, fill: 0.34, line: 1 });

function bossEqual(a, b) {
  if (a === b) return true;
  if (!a && !b) return true;
  return !!a && !!b && a.hp === b.hp && a.max === b.max;
}

function gravEqual(a, b) {
  if (a === b) return true;
  if (!a && !b) return true;
  return !!a && !!b && a.L === b.L && a.R === b.R;
}

function kazdelEqual(a, b) {
  if (a === b) return true;
  if (!a && !b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x === y) continue;
    if (!x || !y) return false;
    if (x.ownerId !== y.ownerId || x.stage !== y.stage || x.max !== y.max || x.charge !== y.charge) return false;
    const wx = x.warning, wy = y.warning;
    if (wx === wy) continue;
    if (!wx && !wy) continue;
    if (!wx || !wy || wx.x !== wy.x || wx.y !== wy.y || wx.until !== wy.until) return false;
  }
  return true;
}

/** Structural equality for snapHud payloads so identical snapshots skip Preact updates. */
export function hudEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  return a.killed === b.killed
    && a.resolved === b.resolved
    && a.total === b.total
    && a.dp === b.dp
    && a.dpExact === b.dpExact
    && a.gameTime === b.gameTime
    && bossEqual(a.boss, b.boss)
    && gravEqual(a.grav, b.grav)
    && kazdelEqual(a.kazdel, b.kazdel);
}

/** TopBar / PhaseCapsule only reads kill counts and boss HP, so DP / gameTime / grav / kazdel ticks skip re-render. */
export function topBarHudEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  return a.killed === b.killed
    && a.resolved === b.resolved
    && a.total === b.total
    && bossEqual(a.boss, b.boss);
}

/** Tiny pub/sub store for high-frequency battle HUD ticks, isolating them from GameScreen state. */
export function createHudStore(initial = null) {
  let current = initial;
  const listeners = new Set();
  return {
    get() { return current; },
    set(next) {
      if (hudEqual(current, next)) return false;
      current = next;
      for (const fn of listeners) {
        try { fn(current); } catch { /* ignore */ }
      }
      return true;
    },
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
  };
}
