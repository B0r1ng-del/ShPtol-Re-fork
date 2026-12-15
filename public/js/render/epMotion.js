// public/js/render/epMotion.js — pure element-gauge motion model (no PIXI, no allocation per step).
// Drives the official-style EP ring during buildup, burst/full flare and recovery; UnitView only copies the
// resulting numbers into its pre-built sprites / meshes (see _updateOfficialEp in units.js).

import { OFFICIAL_HUD } from './battleHudAssets.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, k) => a + (b - a) * k;
const easeOut = (p) => 1 - Math.pow(1 - clamp01(p), 3);
const easeIn = (p) => { const q = clamp01(p); return q * q; };
const rgb = (c) => [((c >> 16) & 0xff) / 255, ((c >> 8) & 0xff) / 255, (c & 0xff) / 255];
const packRgb = (r, g, b) => (Math.round(clamp01(r) * 255) << 16) | (Math.round(clamp01(g) * 255) << 8) | Math.round(clamp01(b) * 255);
const mixRgb = (a, b, k) => packRgb(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
const lum = (a) => a[0] * 0.299 + a[1] * 0.587 + a[2] * 0.114;
const desat = (a, k) => { const g = lum(a); return [lerp(a[0], g, k), lerp(a[1], g, k), lerp(a[2], g, k)]; };

/** Create the preallocated motion state for one UnitView. */
export function createEpMotionState() {
  const rays = [];
  for (let i = 0; i < OFFICIAL_HUD.ep.motion.rayCount; i++) rays.push({ angle: 0, age: 0 });
  return {
    el: null, isEnemy: false,
    prevFill: 0, prevCooling: false,
    hitT: 0, breakT: 0, flareT: 0, backFrac: 0, arcFrac: 0, coolK: 0, vanish: 1,
    rays,
  };
}

/** Hidden / style switched / dead: everything forgotten so the next show starts clean. */
export function resetEpMotion(st) {
  if (!st) return;
  st.el = null; st.isEnemy = false;
  st.prevFill = 0; st.prevCooling = false;
  st.hitT = 0; st.breakT = 0; st.flareT = 0; st.backFrac = 0; st.arcFrac = 0; st.coolK = 0; st.vanish = 1;
  for (let i = 0; i < st.rays.length; i++) { st.rays[i].age = 0; }
}

/**
 * Advance one frame. `inp = { el, isEnemy, fill, cooling, remaining, coolFrac, dt, t }` where `fill` is 0..1 of the
 * buildup gauge (ignored while cooling), `remaining` is the un-dimmed share still on the ring and `coolFrac` the
 * raw cooldown fraction elapsed (used for the colour recovery). Returns `st` (mutated in place).
 */
export function stepEpMotion(st, inp) {
  const M = OFFICIAL_HUD.ep.motion;
  const dt = Math.max(0, Number(inp.dt) || 0);
  if (!st || !inp || !inp.el) { resetEpMotion(st); return st; }
  const isEnemy = !!inp.isEnemy;
  const fill = clamp01(Number(inp.fill) || 0);
  const cooling = !!inp.cooling;
  const coolFrac = cooling ? clamp01(Number(inp.coolFrac) || 0) : 0;
  const remaining = cooling ? clamp01(Number(inp.remaining) || 0) : fill;
  if (st.el !== inp.el || st.isEnemy !== isEnemy) {
    // First show, element switch or side switch: start from a clean gauge at its current level. Nothing is carried
    // over, and arriving mid-cooldown is not treated as a fresh break.
    resetEpMotion(st);
    st.el = inp.el; st.isEnemy = isEnemy;
    st.prevFill = fill; st.prevCooling = cooling;
    st.arcFrac = remaining; st.backFrac = remaining; st.coolK = coolFrac;
    st.vanish = cooling ? clamp01((1 - coolFrac) / 0.25) : 1;
    return st;
  }
  st.hitT = Math.max(0, st.hitT - dt);
  st.breakT = Math.max(0, st.breakT - dt);
  st.flareT = Math.max(0, st.flareT - dt);
  const hitNow = !cooling && fill > st.prevFill + 0.005;
  if (hitNow) st.hitT = OFFICIAL_HUD.ep.anim.hitDur;
  const filledNow = !cooling && fill >= 0.999 && st.prevFill < 0.999;
  if (filledNow) st.flareT = Math.max(st.flareT, M.flareDur);
  const broke = !st.prevCooling && cooling;
  if (broke) {
    st.breakT = OFFICIAL_HUD.ep.anim.breakDur;
    st.flareT = M.flareDur;
    for (let i = 0; i < st.rays.length; i++) {
      const r = st.rays[i];
      r.angle = (i / st.rays.length) * Math.PI * 2 + 0.37;
      r.age = 0.0001 - i * M.rayStagger;
    }
  }
  st.prevFill = fill; st.prevCooling = cooling;
  if (!cooling) { st.coolK = 0; st.arcFrac = fill; }
  else { st.coolK = coolFrac; st.arcFrac = remaining; }
  // Light threads age once per frame. age == 0 means idle, negative means still queued for a staggered launch,
  // and anything reaching rayDur expires back to idle so nothing lingers after the burst.
  for (let i = 0; i < st.rays.length; i++) {
    const r = st.rays[i];
    if (r.age === 0) continue;
    r.age += dt;
    if (r.age >= M.rayDur) r.age = 0;
  }
  if (st.backFrac < remaining) st.backFrac = remaining;
  else st.backFrac = remaining + (st.backFrac - remaining) * Math.max(0, 1 - Math.min(1, dt * OFFICIAL_HUD.char.followSpeed));
  st.vanish = cooling ? clamp01((1 - st.coolK) / 0.25) : 1;
  return st;
}

/** Outputs are plain numbers copied onto sprites; colours are 0xRRGGBB ints. */
export function sampleEpMotion(st, inp) {
  const M = OFFICIAL_HUD.ep.motion;
  const A = OFFICIAL_HUD.ep.anim;
  const EP = OFFICIAL_HUD.ep;
  const el = st.el || inp.el || 'burn';
  const isEnemy = st.isEnemy;
  const cooling = !!st.prevCooling;
  const baseHex = isEnemy ? (EP.enemyColors[el] ?? EP.enemyColors.burn) : (EP.allyColors[el] ?? EP.allyColors.burn);
  const burstHex = isEnemy && (el === 'necrosis' || el === 'apoptosis') ? EP.enemyColors.necrosisBurst : baseHex;
  const dim = rgb(M.dimColor);
  const coolK = cooling ? clamp01(st.coolK) : 0;
  const t = Number(inp.t) || 0;
  const pulse = 0.5 + 0.5 * Math.sin(t * 9.2);
  // hold brightness through the recovery, then collapse to nothing as the remaining arc runs out
  const fadeOut = cooling ? st.vanish : 1;
  // element colour fades toward the dark warm grey as the cooldown runs out; enemy necrosis bursts darken from their burst ink
  const liveHex = cooling ? burstHex : baseHex;
  const base = rgb(baseHex);
  const colour = mixRgb(rgb(liveHex), dim, coolK * M.coolDesat);
  const greyed = desat(rgb(colour), coolK * 0.35);
  const tintHex = packRgb(greyed[0], greyed[1], greyed[2]);
  const hitP = st.hitT > 0 ? 1 - st.hitT / A.hitDur : 1;
  const breakP = st.breakT > 0 ? 1 - st.breakT / A.breakDur : 1;
  const flareP = st.flareT > 0 ? 1 - st.flareT / M.flareDur : 1;
  const flareOn = st.flareT > 0;
  const hitOn = !cooling && st.hitT > 0;
  const arcBoost = hitOn ? (1 - hitP) * 0.35 : 0;
  const coolDim = cooling ? (0.62 + 0.30 * (1 - coolK) + M.arcCoolSwing * pulse) * fadeOut : 1;
  const arcTint = mixRgb(rgb(M.arcTint), rgb(M.arcCoolTint), coolK * 0.85);
  const auraBase = M.auraAlpha * (M.auraFillFloor + (1 - M.auraFillFloor) * (0.35 * clamp01(st.arcFrac) + 0.65 * Math.sqrt(Math.max(0, clamp01(st.arcFrac))))) ;
  const rayList = [];
  for (let i = 0; i < st.rays.length; i++) {
    const r = st.rays[i];
    let p = -1;
    if (r.age > 0) p = r.age / M.rayDur;
    rayList.push({ angle: r.angle, active: p > 0 && p < 1, p: Math.max(0, Math.min(1, p)), len: M.rayLenMin + (M.rayLenMax - M.rayLenMin) * (0.35 + 0.65 * ((i * 7) % st.rays.length) / st.rays.length) });
  }
  return {
    tint: tintHex,
    baseTint: baseHex,
    burstTint: burstHex,
    cooling, fadeOut, coolK, pulse,
    // dim disc + back halo
    centerTint: tintHex,
    centerAlpha: cooling ? (M.discCoolDim + 0.18 * pulse) * fadeOut : (isEnemy ? 1 : 0.68 + 0.17 * clamp01(st.arcFrac)),
    auraVisible: !cooling || fadeOut > 0.01,
    auraTint: tintHex,
    auraAlpha: clamp01((auraBase + (hitOn ? M.auraHitBoost * (1 - hitP) : 0) + (flareOn ? M.flareAlphaBoost * (1 - flareP) : 0)) * (cooling ? Math.max(M.auraCoolFloor, 1 - 0.55 * coolK) : 1) * fadeOut),
    auraScale: M.auraScale + M.auraBreath * (pulse - 0.5) + (hitOn ? M.auraHitScale * (1 - hitP) : 0) + (flareOn ? 0.16 * easeOut(flareP) : 0) + (cooling ? -M.auraCoolScale * coolK : 0),
    // flare ring (whole-circle bright flash at burst)
    flareVisible: flareOn,
    flareTint: mixRgb(base, rgb(M.flareGold), 0.62),
    flareAlpha: clamp01((1 - flareP) * M.flareAlphaPeak),
    flareScale: 1 + (M.flareScale - 1) * easeOut(flareP),
    flareGold: mixRgb(rgb(tintHex), rgb(M.flareGold), 0.7),
    // white clockwise arc
    arcVisible: st.arcFrac > 0.001,
    arcFrac: st.arcFrac,
    arcTint: mixRgb(rgb(arcTint), [255, 255, 255], arcBoost),
    arcAlpha: clamp01(cooling ? M.arcCoolFloor * coolDim + 0.12 * pulse * fadeOut : 1),
    arcWidth: 1,
    backFrac: st.backFrac,
    // classic hit / break rings
    hitVisible: st.hitT > 0,
    hitTint: baseHex,
    hitScale: A.hitScale0 + (A.hitScale1 - A.hitScale0) * easeOut(hitP),
    hitAlpha: clamp01(1 - hitP),
    breakVisible: st.breakT > 0,
    breakTint: burstHex,
    breakHintTint: mixRgb(rgb(burstHex), [255, 255, 255], 0.55),
    breakScale: A.breakScale0 + (A.breakScale1 - A.breakScale0) * easeOut(breakP),
    breakAlpha: clamp01(1 - easeIn(breakP)),
    // radial threads
    rays: rayList,
    rayTint: mixRgb(rgb(M.rayColor), rgb(baseHex), 0.22),
    rayVisible: st.rays.some((r) => r.age > 0),
  };
}