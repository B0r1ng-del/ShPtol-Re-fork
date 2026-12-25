// public/js/render/battleHudAssets.js — official Arknights battle HUD constants, texture loader, 9-slice, and Radial360 ring.

const ASSET_BASE = '/assets/ui/battleHud/';

/**
 * Source-exact layout constants extracted from H:\Arknights [uc]battlecommon.8942c7.ab
 * (`hud_unit`, `char_*`, `enemy_*`, `enemy_boss_*`, `char_ep_slider`, `enemy_ep_slider`, `damage_text`, `heal_text`).
 */
export const OFFICIAL_HUD = Object.freeze({
  refTilePx: 157.2,
  refWidth: 1920,
  char: Object.freeze({
    width: 125,
    height: 7,
    yOffset: 54.5,
    spGap: 0,
    bgPadX: 8.6,
    bgPadY: 10.32,
    bgAlpha: 0.502,
    hpColor: 0x49b2e3,
    hpAlpha: 0.698,
    shieldColor: 0xbcdbdf,
    shieldAlpha: 1.0,
    negColor: 0xea2727,
    negAlpha: 0.855,
    spChargeColor: 0xcaec46,
    spCastColor: 0xffa800,
    spAlpha: 0.698,
    ghostAlpha: 0.698,
    followSpeed: 5.0,
    followThreshold: 0.02,
  }),
  bullet: Object.freeze({
    bgColor: 0xe56d00,
    bgAlpha: 0.314,
    fillColor: 0xebaa2d,
    overloadColor: 0xd04500,
    gapFactor: 0.06,
  }),
  enemy: Object.freeze({
    width: 105,
    height: 7,
    yOffset: 55.3,
    bgPadX: 8.0,
    bgPadY: 8.55,
    bgAlpha: 0.502,
    hpColor: 0xea4700,
    hpAlpha: 0.698,
    ghostAlpha: 0.698,
    spColor: 0xebc9ff,
    spAlpha: 0.698,
  }),
  boss: Object.freeze({
    width: 130,
    height: 9,
    spHeight: 6,
    yOffset: 43.0,
    spYOffset: 46.2,
    bgPadX: 10.0,
    bgPadY: 8.0,
    bgAlpha: 0.502,
    hpColor: 0xea2727,
    hpAlpha: 0.855,
    spColor: 0xebc9ff,
    spCastColor: 0xffa800,
    spAlpha: 0.698,
    ghostAlpha: 0.698,
    iconW: 57,
    iconH: 65,
    iconDy: 7.0,
    appendBackToEnd: true,
  }),
  ep: Object.freeze({
    char: Object.freeze({
      yOffset: 25.9,
      scale: 1.2,
      backSize: 54,
      backAlpha: 0.7843,
      ringSize: 28,
      backFillAlpha: 0.30,
      fillAlpha: 1.0,
      iconSize: 14,
      hitSpreadW: 76,
      hitSpreadH: 78,
      breakSpreadW: 41,
      breakSpreadH: 42,
      breakHintSize: 33,
      auraW: 76,
      auraH: 78,
      rayRadius: 14,
      centerAlpha: 0.85,
    }),
    enemy: Object.freeze({
      yOffset: 26.5,
      scale: 1.2,
      backSize: 51,
      colorSize: 51,
      // The enemy centre texture has a 23px visible disc within a 51px shadow.
      ringSize: 36,
      iconSize: 16,
      breakSpreadW: 41,
      breakSpreadH: 42,
      breakHintSize: 33,
      auraW: 44,
      auraH: 46,
      rayRadius: 15,
      centerAlpha: 1.0,
    }),
    allyColors: Object.freeze({
      neural: 0x00ffd8,
      erosion: 0x3da1ff,
      burn: 0xff4901,
      necrosis: 0x474747,
      apoptosis: 0x474747,
      anger: 0xef2bcc,
    }),
    enemyColors: Object.freeze({
      neural: 0x149882,
      erosion: 0x266ad0,
      burn: 0xe3531a,
      necrosis: 0x7c7c7c,
      apoptosis: 0x7c7c7c,
      necrosisBurst: 0x1c1c1c,
      anger: 0xef2bcc,
    }),
    iconMap: Object.freeze({
      neural: 'sprite_ep_icon',
      erosion: 'sprite_ep_water_icon',
      burn: 'sprite_ep_fire_icon',
      necrosis: 'sprite_ep_dark_icon',
      apoptosis: 'sprite_ep_dark_icon',
      anger: 'sprite_ep_anger_icon',
    }),
    anim: Object.freeze({
      hitDur: 0.30,
      hitScale0: 0,
      hitScale1: 1.30,
      breakDur: 0.50,
      breakScale0: 0.50,
      breakScale1: 1.50,
    }),
    // Element-gauge motion (reference recording 1797311023921.mp4, ~25 fps source): three phases --
    // buildup (dim tinted disc + coloured outer halo + warm-white clockwise arc), burst/full (whole-halo gold
    // flare, expanding break rings, radial light threads), recovery (colours desaturate toward DIM, halo decays
    // with the remaining cooling fraction, arc withdraws clockwise with a soft breathing pulse).
    // [ASSUMED] The source bundle ships no EP AnimationClip; durations are tuned to the recording at 8 fps.
    motion: Object.freeze({
      auraAlpha: 0.46,
      auraFillFloor: 0.42,
      auraHitBoost: 0.30,
      auraHitScale: 0.10,
      auraBreath: 0.08,
      auraScale: 1.04,
      auraCoolFloor: 0.22,
      auraCoolDim: 0.42,
      flareDur: 0.34,
      flareScale: 1.34,
      flareAlphaBoost: 0.38,
      flareGold: 0xffe7a6,
      flareAlphaPeak: 0.92,
      discCoolDim: 0.40,
      auraCoolScale: 0.16,
      rayCount: 12,
      rayDur: 0.44,
      rayStagger: 0.016,
      rayColor: 0xfff1c8,
      rayR0: 0.95,
      rayR1: 2.65,
      rayLenMin: 0.55,
      rayLenMax: 1.15,
      rayWidth: 2.4,
      arcTint: 0xfff9ef,
      arcCoolTint: 0xbdb6aa,
      arcCoolFloor: 0.58,
      arcCoolSwing: 0.26,
      dimColor: 0x2a2420,
      coolDesat: 0.78,
    }),
  }),
  popup: Object.freeze({
    anchorUpRef: 150,
    jitterXRef: 10,
    jitterYRef: 5,
    lifeTime: 0.50,
    critLifeTime: 0.50,
    critUpRef: 30,
    critDownRef: 30,
    critPeakScale: 1.5,
    critScale: 1.5,
    critRestScale: 1.0,
    healUpRef: 40,
    missUpRef: 20,
  }),
});

export const BATTLE_HUD_SPRITES = Object.freeze([
  'sprite_bg',
  'sprite_white_slider_fill',
  'sprite_enemy_boss_hud_small',
  'sprite_enemy_boss_hp_bg',
  'slider_ep_back',
  'slider_ep_fill',
  'sprite_ep_color',
  'sprite_ep_icon',
  'sprite_ep_water_icon',
  'sprite_ep_fire_icon',
  'sprite_ep_dark_icon',
  'sprite_ep_anger_icon',
  'sprite_ep_hit_spread',
  'sprite_ep_break_spread',
  'sprite_ep_break_hint',
  'slider_ep_back_enemy',
  'slider_ep_color_enemy',
  'slider_ep_fill_back_enemy',
  'slider_ep_fill_enemy',
]);

/** Procedural fallback textures for headless Node tests or offline startup before PNGs load. */
function makeCanvasTex(P, w, h, draw) {
  if (typeof document === 'undefined' || !P?.Texture?.from) return P?.Texture?.WHITE || null;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext?.('2d');
  if (!ctx) return P.Texture.WHITE || null;
  draw(ctx, w, h);
  return P.Texture.from(cv);
}

function makeFallbackTable(P) {
  const ring = (w, h, r0, r1, fill) => makeCanvasTex(P, w, h, (g) => {
    const cx = w / 2, cy = h / 2;
    g.fillStyle = fill;
    g.beginPath();
    g.arc(cx, cy, r1, 0, Math.PI * 2);
    if (r0 > 0) g.arc(cx, cy, r0, Math.PI * 2, 0, true);
    g.fill();
  });
  const softDisc = (w, h, innerA, outerA = 0) => makeCanvasTex(P, w, h, (g) => {
    const cx = w / 2, cy = h / 2;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) / 2);
    gr.addColorStop(0, `rgba(255,255,255,${innerA})`);
    gr.addColorStop(0.6, `rgba(255,255,255,${innerA * 0.5})`);
    gr.addColorStop(1, `rgba(255,255,255,${outerA})`);
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
  const glyphIcon = (w, h, kind) => makeCanvasTex(P, w, h, (g) => {
    const cx = w / 2, cy = h / 2;
    g.fillStyle = '#ffffff';
    g.beginPath();
    if (kind === 'fire') {
      g.moveTo(cx, 1); g.lineTo(w - 2, cy + 2); g.lineTo(cx, h - 1); g.lineTo(2, cy + 2);
    } else if (kind === 'water') {
      g.moveTo(cx, 1); g.quadraticCurveTo(w - 1, cy + 1, cx, h - 1); g.quadraticCurveTo(1, cy + 1, cx, 1);
    } else {
      g.moveTo(cx, 1); g.lineTo(w - 2, cy); g.lineTo(cx, h - 1); g.lineTo(2, cy);
    }
    g.closePath();
    g.fill();
  });

  const whiteTex = makeCanvasTex(P, 32, 8, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); });
  return {
    sprite_bg: makeCanvasTex(P, 48, 22, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, 'rgba(255,255,255,0.08)');
      gr.addColorStop(0.24, 'rgba(255,255,255,0.75)');
      gr.addColorStop(0.76, 'rgba(255,255,255,0.75)');
      gr.addColorStop(1, 'rgba(255,255,255,0.08)');
      g.fillStyle = gr;
      g.fillRect(4, 0, w - 8, h);
      g.fillRect(0, 4, w, h - 8);
    }),
    sprite_white_slider_fill: whiteTex,
    sprite_enemy_boss_hud_small: makeCanvasTex(P, 57, 65, (g, w, h) => {
      g.fillStyle = '#a3241c';
      g.beginPath(); g.moveTo(w / 2, 4); g.lineTo(w - 5, h / 2); g.lineTo(w / 2, h - 4); g.lineTo(5, h / 2); g.closePath(); g.fill();
      g.strokeStyle = '#ff6b57'; g.lineWidth = 3; g.stroke();
    }),
    sprite_enemy_boss_hp_bg: makeCanvasTex(P, 24, 21, (g, w, h) => {
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillRect(2, 2, w - 4, h - 4);
    }),
    slider_ep_back: ring(54, 54, 0, 15, 'rgba(0,0,0,0.45)'),
    slider_ep_fill: ring(28, 28, 9, 13.5, '#ffffff'),
    sprite_ep_color: softDisc(28, 28, 0.55),
    sprite_ep_icon: glyphIcon(14, 14, 'neural'),
    sprite_ep_water_icon: glyphIcon(15, 14, 'water'),
    sprite_ep_fire_icon: glyphIcon(14, 14, 'fire'),
    sprite_ep_dark_icon: glyphIcon(15, 14, 'dark'),
    sprite_ep_anger_icon: glyphIcon(15, 14, 'anger'),
    sprite_ep_hit_spread: ring(76, 78, 24, 36, 'rgba(255,255,255,0.65)'),
    sprite_ep_break_spread: ring(41, 42, 13, 20, 'rgba(255,255,255,0.7)'),
    sprite_ep_break_hint: ring(33, 33, 12, 15.5, '#ffffff'),
    slider_ep_back_enemy: ring(51, 51, 0, 14, 'rgba(0,0,0,0.45)'),
    slider_ep_color_enemy: softDisc(51, 51, 0.55),
    slider_ep_fill_back_enemy: ring(17, 17, 5, 8, 'rgba(0,0,0,0.6)'),
    slider_ep_fill_enemy: ring(12, 12, 3, 5.8, '#ffffff'),
  };
}

const CACHE = new WeakMap();

/**
 * Shared per-PIXI texture table (`tex` + monotonic `ver`) initialized with synchronous fallbacks
 * and upgraded in-place when `/assets/ui/battleHud/*.png` finishes loading in the browser.
 */
export function getBattleHudTextures(P) {
  if (!P) return { ver: 0, tex: {}, loaded: false };
  let entry = CACHE.get(P);
  if (entry) return entry;

  const tex = makeFallbackTable(P);
  entry = { ver: 0, tex, loaded: false, pending: false };
  CACHE.set(P, entry);

  if (typeof Image !== 'undefined' && typeof fetch === 'function' && typeof P.Texture?.from === 'function') {
    entry.pending = true;
    let remaining = BATTLE_HUD_SPRITES.length;
    for (const name of BATTLE_HUD_SPRITES) {
      const img = new Image();
      img.onload = () => {
        try {
          entry.tex[name] = P.Texture.from(img);
          entry.ver += 1;
        } catch {
          // keep procedural fallback if GPU texture creation fails
        }
        remaining -= 1;
        if (remaining <= 0) { entry.loaded = true; entry.pending = false; }
      };
      img.onerror = () => {
        remaining -= 1;
        if (remaining <= 0) { entry.pending = false; }
      };
      img.src = `${ASSET_BASE}${name}.png`;
    }
  }
  return entry;
}

/** Construct a 9-slice display object (`PIXI.NineSlicePlane` does not expose `.anchor`; position by top-left). */
export function createNineSlice(P, tex, left, top, right, bottom) {
  const safeTex = tex || P.Texture?.WHITE;
  if (typeof P.NineSlicePlane === 'function') {
    try {
      return new P.NineSlicePlane(safeTex, left, top, right, bottom);
    } catch {
      // fall through to Sprite when a fake/partial PIXI rejects NineSlicePlane
    }
  }
  return new P.Sprite(safeTex);
}

// Clockwise Radial360 ring band: RADIAL_SEGMENTS angular stations, each with an inner + outer vertex.
// The band samples only the annulus of the ring texture (innerRatio is where the opaque ring ends inward),
// so a white ring texture can be tinted / blended without also filling the transparent centre.
export const RADIAL_SEGMENTS = 56;
const RADIAL_STATIONS = RADIAL_SEGMENTS + 1;
const RADIAL_VERTS = RADIAL_STATIONS * 2;
const RADIAL_TRIS = RADIAL_SEGMENTS * 2;
const RADIAL_INDICES = RADIAL_TRIS * 3;

/**
 * Create a zero-per-frame-allocation clockwise Radial360 ring starting at 12 o'clock.
 * Uses a preallocated `RADIAL_SEGMENTS`-segment ring band `PIXI.SimpleMesh` when supported, else a Sprite fallback.
 * `innerRatio` (0..0.95) is the inner radius as a fraction of the outer radius; 0 = solid fan from the centre.
 */
export function createRadial360Ring(P, tex, size, innerRatio = 0.6) {
  const safeTex = tex || P.Texture?.WHITE;
  if (typeof P.SimpleMesh === 'function') {
    try {
      const vertices = new Float32Array(RADIAL_VERTS * 2);
      const uvs = new Float32Array(RADIAL_VERTS * 2);
      const indices = new Uint16Array(RADIAL_INDICES);
      const mesh = new P.SimpleMesh(safeTex, vertices, uvs, indices);
      const inner = Number.isFinite(innerRatio) ? Math.max(0, Math.min(0.95, innerRatio)) : 0.6;
      mesh._radial = { vertices, uvs, indices, size: 0, frac: -1, tex: null, inner };
      updateRadial360Ring(mesh, 1, size, safeTex);
      return mesh;
    } catch {
      // fall through to Sprite when a lightweight PIXI stub omits MeshGeometry
    }
  }
  const sp = new P.Sprite(safeTex);
  sp.anchor?.set?.(0.5);
  sp.width = sp.height = size;
  return sp;
}

/** Update Radial360 ring geometry in-place (`frac` in [0, 1], clockwise from 12 o'clock). */
export function updateRadial360Ring(ring, frac, size, tex, innerRatio) {
  if (!ring) return;
  const f = Math.max(0, Math.min(1, Number(frac) || 0));
  if (tex && ring.texture !== tex) {
    try { ring.texture = tex; } catch { /* ignore immutable fake texture */ }
  }
  const st = ring._radial;
  if (!st) {
    ring.width = size;
    ring.height = size * (f > 0 ? Math.max(0.05, f) : 0.001);
    ring.visible = f > 0.001;
    return;
  }
  const wantInner = Number.isFinite(innerRatio) ? Math.max(0, Math.min(0.95, innerRatio)) : st.inner;
  if (f <= 0.001) {
    if (st.frac !== 0) {
      st.indices.fill(0);
      st.frac = 0;
      ring.geometry?.getIndex?.()?.update?.();
    }
    ring.visible = false;
    return;
  }
  ring.visible = true;
  if (Math.abs(st.frac - f) < 1e-4 && Math.abs(st.size - size) < 1e-3 && st.tex === ring.texture && st.inner === wantInner) return;

  st.frac = f;
  st.size = size;
  st.tex = ring.texture;
  st.inner = wantInner;

  const half = size * 0.5;
  const inner = st.inner;
  const { vertices, uvs, indices } = st;
  const end = Math.PI * 2 * f;
  const step = (Math.PI * 2) / RADIAL_SEGMENTS;
  for (let i = 0; i <= RADIAL_SEGMENTS; i++) {
    const angle = Math.min(i * step, end);
    const sx = Math.sin(angle);
    const sy = -Math.cos(angle);
    const o = i * 4;
    // inner vertex: scaled radius + scaled UV toward the texture centre
    vertices[o] = sx * half * inner;
    vertices[o + 1] = sy * half * inner;
    uvs[o] = 0.5 + sx * 0.5 * inner;
    uvs[o + 1] = 0.5 + sy * 0.5 * inner;
    // outer vertex: full radius on the texture edge
    vertices[o + 2] = sx * half;
    vertices[o + 3] = sy * half;
    uvs[o + 2] = 0.5 + sx * 0.5;
    uvs[o + 3] = 0.5 + sy * 0.5;
  }
  let w = 0;
  // every segment from 12 o'clock clockwise; the last, partially filled station is still drawn (its vertices are clamped to `end`)
  const drawSegs = Math.min(RADIAL_SEGMENTS, Math.ceil(end / step - 1e-6));
  for (let s = 0; s < RADIAL_SEGMENTS; s++) {
    if (s < drawSegs) {
      const a = s * 2;
      indices[w++] = a; indices[w++] = a + 1; indices[w++] = a + 2;
      indices[w++] = a + 1; indices[w++] = a + 3; indices[w++] = a + 2;
    } else {
      indices[w++] = 0; indices[w++] = 0; indices[w++] = 0; indices[w++] = 0; indices[w++] = 0; indices[w++] = 0;
    }
  }

  const geom = ring.geometry;
  if (geom) {
    geom.getBuffer?.('aVertexPosition')?.update?.();
    geom.getBuffer?.('aTextureCoord')?.update?.();
    geom.getIndex?.()?.update?.();
  }
}
