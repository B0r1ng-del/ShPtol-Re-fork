// render/vfx/mapfx.js — persistent official VFX for special tiles, blower airflow, static devices, and sandstorms.
// Runs in both prep and battle modes when OfficialFx is active; translates board coords (c, r, z) → Unity (c - 10, r - 9, -z).

/** `tile_wind_01` particles move along -X in prefab local space; yaw rotates -X counter-clockwise in board XY. */
export const WIND_YAW = Object.freeze({ LEFT: 0, DOWN: Math.PI / 2, RIGHT: Math.PI, UP: -Math.PI / 2 });
const CANNON_YAW = Object.freeze({ DOWN: -Math.PI / 2, RIGHT: 0, UP: Math.PI / 2, LEFT: Math.PI });
const SANDSTORM_DIR_KEY = Object.freeze({ UP: 'desertUp', DOWN: 'desertDown', LEFT: 'desertLeft', RIGHT: 'desertRight' });

const SPECIAL_TILE_FX = Object.freeze({
  w: 'duelGrass',
  m: 'mire',
  g: 'smog',
  i: 'infection',
});

export class MapFx {
  constructor() {
    this.handles = [];
    this.state = null;
    this.units = new Map();
    this.windCells = new Set();
    this.hasBlowerWind = false;
  }

  _spawn(ofx, key, x, y, z, yaw = 0, options = {}) {
    if (!key || !ofx?.active) return false;
    const k = String(key).toLowerCase();
    if (!ofx.lib?.has?.(k)) return false;
    const h = ofx.spawn(k, { pos: [x - 10, y - 9, -z], groundZ: -z, yaw }, { loop: true, important: true, ...options });
    if (!h) return false;
    this.handles.push(h);
    return true;
  }

  clear() {
    for (const h of this.handles) {
      try { h?.kill?.(); } catch { /* ignore */ }
    }
    this.handles.length = 0;
    for (const rec of this.units.values()) rec.handle.kill();
    this.units.clear();
    this.windCells.clear();
    this.state = null;
    this.hasBlowerWind = false;
  }

  invalidate() {
    this.state = null;
  }

  running(key) {
    return !!key && this.handles.some(h => h.key === key && h.effect && !h.done && !h.cancelled);
  }

  syncUnits(views, tiles, ofx, idx) {
    if (!this.state) return;
    const map = idx.generic?.map;
    for (const [id, rec] of this.units) {
      if (!views.has(id)) { rec.handle.kill(); this.units.delete(id); }
    }
    for (const [id, v] of views) {
      const r = Math.round(v.y), c = Math.round(v.x);
      const active = v.alive !== false && !v.destroyed && !v.remove;
      const key = !active ? null : v.cannon ? idx.generic?.device?.cannonIdle
        : v.info?.kind === 'device' ? null : tiles.tile(r, c).glyph === 'w' ? map?.stealthGrass
        : this.windCells.has(r * 21 + c) ? map?.windBuff : null;
      const prev = this.units.get(id);
      if (prev && prev.view === v && prev.key === key && prev.handle.alive) continue;
      if (prev) { prev.handle.kill(); this.units.delete(id); }
      if (!key) continue;
      const handle = ofx.spawn(key, { pos: [v.x - 10, v.y - 9, -(v.z || 0)], groundZ: -(v.z || 0),
        yaw: v.cannon ? CANNON_YAW[v.dir] ?? CANNON_YAW.DOWN : 0 }, {
        loop: true, owner: v, track: fx => {
          fx.anchor[0] = v.x - 10; fx.anchor[1] = v.y - 9; fx.anchor[2] = -(v.z || 0);
        },
      });
      if (handle) this.units.set(id, { key, handle, view: v });
    }
  }

  /**
   * Synchronize looping map / device effects to the active stage & visible field.
   * @param {object|null} stage
   * @param {import('../tiles.js').TileField|null} tiles
   * @param {import('./system.js').OfficialFx|null} ofx
   * @param {object|null} idx fx/index.json
   * @param {boolean} [inBattle] when true, live cannon units come from sim snapshots instead of static map markers
   */
  sync(stage, tiles, ofx, idx, inBattle = false) {
    if (!stage || !tiles?.grid || !ofx?.active || !idx) {
      this.clear();
      return false;
    }
    const mapIdx = idx.generic?.map || {};
    const prev = this.state;
    // TileField replaces grid on every stage or visibility rebuild.
    if (prev && prev.grid === tiles.grid && prev.stage === stage && prev.idx === idx &&
        prev.generation === ofx.generation && prev.tier === ofx.tier && prev.inBattle === inBattle &&
        this.handles.every(h => !h.cancelled && !h.done)) return this.hasBlowerWind && this.running(mapIdx.wind);
    this.clear();
    this.state = { grid: tiles.grid, stage, idx, generation: ofx.generation, tier: ofx.tier, inBattle };
    const devIdx = idx.generic?.device || {};
    const devices = typeof tiles._stageDevices === 'function' ? tiles._stageDevices() : [];
    const blowers = Array.isArray(tiles.blowers) ? tiles.blowers : [];
    const storms = (Array.isArray(stage.devices) ? stage.devices : []).filter((d) => d && d.role === 'sandstorm' && (typeof d.active === 'boolean' ? d.active : !d.hidden));

    let sumX = 0, sumY = 0, playCount = 0;
    const grid = tiles.grid;
    for (let r = 0; r < grid.length; r++) {
      const row = grid[r];
      if (!row) continue;
      for (let c = 0; c < row.length; c++) {
        const t = row[c];
        if (!t || !t.drawn || t.scenery || r >= 13) continue;
        if (t.playable) { sumX += c; sumY += r; playCount++; }
        const slot = SPECIAL_TILE_FX[t.glyph];
        if (slot && mapIdx[slot]) {
          const z = t.glyph === 'w' ? (t.h || 0) : (t.h || 0) + 0.015;
          this._spawn(ofx, mapIdx[slot], c, r, z, 0);
        }
      }
    }

    // One plume per outlet. rangeTiles defines gameplay coverage only.
    const windKey = mapIdx.wind;
    let windPlaced = 0;
    if (windKey) {
      for (const b of blowers) {
        const rangeTiles = Array.isArray(b.dev?.rangeTiles) ? b.dev.rangeTiles : [];
        const yaw = WIND_YAW[b.dir] ?? 0;
        let visible = false;
        for (const pt of rangeTiles) {
          const rr = Array.isArray(pt) ? pt[0] : pt?.row;
          const cc = Array.isArray(pt) ? pt[1] : pt?.col;
          if (!Number.isInteger(rr) || !Number.isInteger(cc)) continue;
          if (rr === b.row && cc === b.col) continue;
          const t = tiles.tile(rr, cc);
          if (!t.drawn || t.scenery) continue;
          visible = true;
          this.windCells.add(rr * 21 + cc);
        }
        if (!visible) continue;
        // The ribbon travels 4–5 units/s for 0.7 s. Match the recorded ~2 cells
        // along local X without shrinking its width or drawing the floor meshes.
        const z = (tiles.tile(b.row, b.col).h || 0) + 0.08;
        if (this._spawn(ofx, windKey, b.col, b.row, z, yaw, { particlesOnly: true, axisScale: 0.63 })) windPlaced++;
      }
    }
    this.hasBlowerWind = windPlaced > 0;

    // Static devices on the board (bushes, sealed floors, and cannons in prep)
    for (const d of devices) {
      const r = d.pos[0], c = d.pos[1];
      const t = tiles.tile(r, c);
      if (!t.drawn) continue;
      const z = t.h || 0;
      if (d.role === 'bush' && devIdx.bushIdle) {
        this._spawn(ofx, devIdx.bushIdle, c, r, z, 0);
      } else if (d.role === 'sealedFloor' && devIdx.sealedFloor) {
        this._spawn(ofx, devIdx.sealedFloor, c, r, z + 0.05, 0);
      } else if (d.role === 'cannon' && !inBattle && devIdx.cannonIdle) {
        this._spawn(ofx, devIdx.cannonIdle, c, r, z, CANNON_YAW[d.dir] ?? CANNON_YAW.DOWN);
      }
    }

    // Active desert sandstorms across visible field center
    if (storms.length && playCount > 0) {
      const cx = sumX / playCount;
      const cy = sumY / playCount;
      const st = storms[0];
      const key = mapIdx[SANDSTORM_DIR_KEY[st.dir] || 'desertRight'];
      if (key) this._spawn(ofx, key, cx, cy, 0, 0);
    }

    return this.hasBlowerWind && this.running(windKey);
  }
}
