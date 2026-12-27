// public/js/render/fx/routePreview.js — 1:1 battle-start enemy route preview cursors
// (`WalkPreviewCursor` / `FlyPreviewCursor` from Arknights `battle/[pack]common.16e387.ab`).
//
// Official parameters extracted from Arknights AB:
//   - speed: 8 tiles/s, tail hold/fade after arrival: 0.50 s
//   - WALK: z = 0.30, outer red glow width 0.40 u / life 0.25 s, bright core width 0.10 u / life 0.50 s,
//           square red-orange wake dust `lizi` 0.05–0.15 u @ 15/s
//   - FLY:  z = 1.20, orange-gold outer glow + warm white core, matching wake dust

export const ROUTE_PREVIEW_SPEED = 8;
export const ROUTE_PREVIEW_TAIL_HOLD = 0.5;
export const ROUTE_PREVIEW_PARTICLE_RATE = 15;
export const ROUTE_PREVIEW_PARTICLE_LIFE = 0.35;

const WALK_STYLE = Object.freeze({
  z: 0.3,
  outerWidth: 0.4,
  outerLife: 0.25,
  outerColor: 0xff2424,
  outerAlpha: 0.52,
  coreWidth: 0.1,
  coreLife: 0.5,
  coreColor: 0xfff0ea,
  coreAlpha: 0.95,
  headColor: 0xffb3a1,
  dustColor: 0xff5a2c,
});

const FLY_STYLE = Object.freeze({
  z: 1.2,
  outerWidth: 0.4,
  outerLife: 0.25,
  outerColor: 0xff9e1a,
  outerAlpha: 0.52,
  coreWidth: 0.1,
  coreLife: 0.5,
  coreColor: 0xfff8dc,
  coreAlpha: 0.95,
  headColor: 0xffe09c,
  dustColor: 0xffb43b,
});

/** Compute cumulative segment lengths and total length of a [[x, y], ...] polyline. */
export function polylineLength(pts) {
  let total = 0;
  if (!Array.isArray(pts) || pts.length < 2) return 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  return total;
}

/** Sample a point [x, y] at arc-length `dist` along a polyline (clamped to endpoints). */
export function samplePolyline(pts, dist) {
  if (!Array.isArray(pts) || !pts.length) return [0, 0];
  if (pts.length === 1 || !(dist > 0)) return [pts[0][0], pts[0][1]];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + seg >= dist && seg > 1e-9) {
      const k = (dist - acc) / seg;
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }
    acc += seg;
  }
  const last = pts[pts.length - 1];
  return [last[0], last[1]];
}

/** Sample a sub-polyline over arc-length range [d0, d1] (preserving interior corners). */
function slicePolyline(pts, d0, d1) {
  if (d1 <= d0 || pts.length < 2) return [];
  const start = samplePolyline(pts, d0);
  const out = [start];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const next = acc + seg;
    if (next > d0 + 1e-5 && next < d1 - 1e-5) out.push([b[0], b[1]]);
    acc = next;
  }
  out.push(samplePolyline(pts, d1));
  return out;
}

/** Project a world polyline and draw it as a tapered additive ribbon. */
function drawRibbon(g, subPts, cam, zAt, color, baseAlpha, worldWidth, tileScale) {
  const n = subPts.length;
  if (n < 2) return;
  for (let i = 0; i < n - 1; i++) {
    const t0 = i / (n - 1);
    const t1 = (i + 1) / (n - 1);
    const k = (t0 + t1) * 0.5;
    const p0 = cam.project(subPts[i][0], subPts[i][1], zAt(subPts[i][0], subPts[i][1]));
    const p1 = cam.project(subPts[i + 1][0], subPts[i + 1][1], zAt(subPts[i + 1][0], subPts[i + 1][1]));
    if (!Number.isFinite(p0.x) || !Number.isFinite(p1.x)) continue;
    const pxW = Math.max(1.2, worldWidth * tileScale(p0) * (0.2 + 0.8 * k));
    g.lineStyle(pxW, color, baseAlpha * k * k);
    g.moveTo(p0.x, p0.y);
    g.lineTo(p1.x, p1.y);
  }
}

const DEFAULT_ROUTE_KEYS = Object.freeze({ walk: 'walkpreviewcursor', fly: 'flypreviewcursor' });

export class RoutePreview {
  /**
   * @param {{ P: any, layer: any, heightAt?: (x:number,y:number)=>number, ofx?: any, routeKeys?: ()=>any }} opts
   */
  constructor({ P, layer, heightAt, ofx = null, routeKeys = null } = {}) {
    this.P = P || null;
    this.layer = layer || null;
    this.heightAt = typeof heightAt === 'function' ? heightAt : () => 0;
    this.ofx = ofx || null;
    this.routeKeys = typeof routeKeys === 'function' ? routeKeys : null;
    this.cursors = [];
    this.particles = [];
    this.g = null;
    this._seed = 1;
    if (P && layer && typeof P.Graphics === 'function') {
      const g = new P.Graphics();
      if (P.BLEND_MODES?.ADD != null) g.blendMode = P.BLEND_MODES.ADD;
      g.visible = false;
      layer.addChild(g);
      this.g = g;
    }
  }

  _officialKey(motion) {
    if (!this.ofx?.active) return null;
    const map = this.routeKeys?.() || DEFAULT_ROUTE_KEYS;
    const raw = motion === 'FLY' ? map.fly : map.walk;
    if (!raw) return null;
    const key = String(raw).toLowerCase();
    return this.ofx.lib?.has?.(key) ? key : null;
  }

  _rand() {
    this._seed = (this._seed * 1664525 + 1013904223) >>> 0;
    return this._seed / 4294967296;
  }

  get usingOfficial() {
    return this.cursors.some((c) => !!c.handle);
  }

  get active() {
    return this.cursors.length > 0 || this.particles.length > 0;
  }

  /**
   * Start preview cursors for battle-start routes.
   * @param {Array<{ motion?: 'WALK'|'FLY', pts: Array<[number, number]> }>} routes
   */
  start(routes) {
    this.clear();
    if (!Array.isArray(routes) || !routes.length) return 0;
    for (const r of routes) {
      if (!r || !Array.isArray(r.pts) || r.pts.length < 2) continue;
      const len = polylineLength(r.pts);
      if (!(len > 0.05)) continue;
      const motion = r.motion === 'FLY' ? 'FLY' : 'WALK';
      const style = motion === 'FLY' ? FLY_STYLE : WALK_STYLE;
      const key = this._officialKey(motion);
      let handle = null;
      if (key) {
        const [x0, y0] = r.pts[0];
        const g0 = this.heightAt(x0, y0);
        const z0 = g0 + style.z;
        handle = this.ofx.spawn(key, { pos: [x0 - 10, y0 - 9, -z0], groundZ: -g0 }, { loop: true, important: true }) || null;
      }
      this.cursors.push({
        motion,
        style,
        pts: r.pts,
        len,
        t: 0,
        travelDur: len / ROUTE_PREVIEW_SPEED,
        emitAcc: 0,
        handle,
        stopped: false,
      });
    }
    if (this.g) this.g.visible = this.cursors.some((c) => !c.handle);
    return this.cursors.length;
  }

  clear() {
    for (const c of this.cursors) {
      if (c.handle) {
        try { c.handle.kill(); } catch { /* ignore */ }
      }
    }
    this.cursors.length = 0;
    this.particles.length = 0;
    if (this.g) {
      this.g.clear();
      this.g.visible = false;
    }
  }

  /**
   * Advance cursors & particles by `dt` seconds and redraw on the additive graphics layer (fallback only).
   * @param {number} dt
   * @param {{ project: (x:number,y:number,z?:number)=>{x:number,y:number,s?:number} }} [cam]
   */
  update(dt, cam = null) {
    if (!this.active) return;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;

    // Advance particles (fallback only)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += step;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.z += p.vz * step;
    }

    // Advance cursors: official cursors drive OfficialFx handles; fallback cursors emit wake dust (`lizi`).
    let hasFallback = false;
    for (let i = this.cursors.length - 1; i >= 0; i--) {
      const c = this.cursors[i];
      const prevT = c.t;
      c.t += step;
      if (c.handle) {
        if (c.handle.cancelled || c.handle.done) {
          this.cursors.splice(i, 1);
          continue;
        }
        if (!c.stopped) {
          const dist = Math.min(c.len, c.t * ROUTE_PREVIEW_SPEED);
          const [px, py] = samplePolyline(c.pts, dist);
          const gz = this.heightAt(px, py);
          const z = gz + c.style.z;
          c.handle.place({ pos: [px - 10, py - 9, -z], groundZ: -gz });
          if (c.t >= c.travelDur && (prevT >= c.travelDur || c.t - c.travelDur >= 0.05)) {
            c.handle.stop();
            c.stopped = true;
          }
        } else if (c.handle.done || c.t >= c.travelDur + ROUTE_PREVIEW_TAIL_HOLD + 0.6) {
          try { c.handle.kill(); } catch { /* ignore */ }
          this.cursors.splice(i, 1);
        }
        continue;
      }
      if (step > 0 && prevT < c.travelDur) {
        const emitDt = Math.min(c.t, c.travelDur) - prevT;
        c.emitAcc += emitDt * ROUTE_PREVIEW_PARTICLE_RATE;
        while (c.emitAcc >= 1) {
          c.emitAcc -= 1;
          const dist = Math.min(c.len, Math.max(0, (c.t - this._rand() * emitDt) * ROUTE_PREVIEW_SPEED));
          const [px, py] = samplePolyline(c.pts, dist);
          const z = this.heightAt(px, py) + c.style.z;
          this.particles.push({
            x: px + (this._rand() - 0.5) * 0.14,
            y: py + (this._rand() - 0.5) * 0.14,
            z: z + (this._rand() - 0.5) * 0.08,
            vx: (this._rand() - 0.5) * 0.25,
            vy: (this._rand() - 0.5) * 0.25,
            vz: (this._rand() - 0.2) * 0.18,
            size: 0.05 + this._rand() * 0.1,
            age: 0,
            life: ROUTE_PREVIEW_PARTICLE_LIFE,
            color: c.style.dustColor,
          });
        }
      }
      if (c.t >= c.travelDur + ROUTE_PREVIEW_TAIL_HOLD) {
        this.cursors.splice(i, 1);
      } else {
        hasFallback = true;
      }
    }

    if (!this.g) return;
    this.g.clear();
    if ((!hasFallback && !this.particles.length) || !cam || typeof cam.project !== 'function') {
      this.g.visible = false;
      return;
    }
    this.g.visible = true;
    const g = this.g;
    const tileScale = (p) => (Number.isFinite(p?.s) && p.s > 0 ? p.s : 64);

    for (const c of this.cursors) {
      if (c.handle) continue;
      const st = c.style;
      const headDist = Math.min(c.len, c.t * ROUTE_PREVIEW_SPEED);
      const fade = c.t > c.travelDur
        ? Math.max(0, 1 - (c.t - c.travelDur) / ROUTE_PREVIEW_TAIL_HOLD)
        : 1;
      const zAt = (x, y) => this.heightAt(x, y) + st.z;

      // Outer glow ribbon (width 0.40u, life 0.25s)
      const outerTailDist = Math.max(0, (c.t - st.outerLife) * ROUTE_PREVIEW_SPEED);
      const outerPts = slicePolyline(c.pts, Math.min(headDist, outerTailDist), headDist);
      drawRibbon(g, outerPts, cam, zAt, st.outerColor, st.outerAlpha * fade, st.outerWidth, tileScale);

      // Core bright ribbon (width 0.10u, life 0.50s)
      const coreTailDist = Math.max(0, (c.t - st.coreLife) * ROUTE_PREVIEW_SPEED);
      const corePts = slicePolyline(c.pts, Math.min(headDist, coreTailDist), headDist);
      drawRibbon(g, corePts, cam, zAt, st.coreColor, st.coreAlpha * fade, st.coreWidth, tileScale);

      // Bright head flare while moving
      if (c.t <= c.travelDur + 0.08) {
        const [hx, hy] = samplePolyline(c.pts, headDist);
        const hp = cam.project(hx, hy, zAt(hx, hy));
        if (Number.isFinite(hp.x)) {
          const s = tileScale(hp);
          g.lineStyle(0);
          g.beginFill(st.outerColor, 0.35 * fade);
          g.drawCircle(hp.x, hp.y, Math.max(3, s * 0.22));
          g.endFill();
          g.beginFill(st.headColor, 0.9 * fade);
          g.drawCircle(hp.x, hp.y, Math.max(1.8, s * 0.085));
          g.endFill();
        }
      }
    }

    // Square wake dust particles (`lizi`)
    g.lineStyle(0);
    for (const p of this.particles) {
      const sp = cam.project(p.x, p.y, p.z);
      if (!Number.isFinite(sp.x)) continue;
      const k = Math.max(0, 1 - p.age / p.life);
      const side = Math.max(2, p.size * tileScale(sp) * (0.45 + 0.55 * k));
      g.beginFill(p.color, 0.72 * k);
      g.drawRect(sp.x - side / 2, sp.y - side / 2, side, side);
      g.endFill();
    }
  }

  destroy() {
    this.clear();
    if (this.g) {
      try {
        this.g.parent?.removeChild(this.g);
        this.g.destroy();
      } catch { /* ignore */ }
      this.g = null;
    }
  }
}
