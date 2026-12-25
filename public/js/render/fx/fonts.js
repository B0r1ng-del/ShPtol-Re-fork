// public/js/render/fx/fonts.js — damage-number bitmap fonts (one module-level ready flag).

import { DMG_STYLE, OFFICIAL_DMG_STYLE } from '../style.js';

let fontsReady = false;
let officialReloadScheduled = false;

function buildOfficialFonts(P) {
  for (const st of Object.values(OFFICIAL_DMG_STYLE)) {
    const isCrit = st.font === 'sp-off-dmg-crit';
    try {
      P.BitmapFont.from(st.font, {
        fontFamily: ['Novecento Wide', 'Bender', 'Arial Black', 'sans-serif'], fontSize: 44, fontWeight: '400',
        fill: st.fill, strokeThickness: 0,
        dropShadow: true, dropShadowColor: '#000000', dropShadowAlpha: 0.5,
        dropShadowDistance: isCrit ? Math.SQRT2 : 1.5,
        dropShadowAngle: isCrit ? -Math.PI / 4 : Math.PI / 4,
        dropShadowBlur: 0,
      }, { chars: st.font === 'sp-off-dmg-miss' ? [['0', '9'], '+-×!', 'MISS'] : [['0', '9'], '+-×!'], resolution: 2, padding: 6 });
    } catch (err) { console.warn('[fx] official bitmap font', st.font, err?.message || err); }
  }
}

/** Generate the damage-number bitmap fonts (after web fonts loaded, if possible). */
export function ensureDamageFonts() {
  if (fontsReady) return;
  const P = globalThis.PIXI;
  for (const st of Object.values(DMG_STYLE)) {
    try {
      P.BitmapFont.from(st.font, {
        fontFamily: ['Bender', 'Oxanium', 'Rajdhani', 'Arial Black', 'sans-serif'], fontSize: 44, fontWeight: '700',
        fill: st.fill, fillGradientStops: [0.25, 1], stroke: st.stroke, strokeThickness: 7,
        dropShadow: true, dropShadowColor: '#000000', dropShadowAlpha: 0.45, dropShadowDistance: 2, dropShadowBlur: 2,
      }, { chars: st.font === 'sp-dmg-miss' ? [['0', '9'], '+-×!', 'MISS'] : [['0', '9'], '+-×!'], resolution: 2, padding: 6 });
    } catch (err) { console.warn('[fx] bitmap font', st.font, err?.message || err); }
  }
  buildOfficialFonts(P);
  fontsReady = true;
  if (!officialReloadScheduled && typeof document !== 'undefined' && document.fonts?.ready) {
    officialReloadScheduled = true;
    document.fonts.ready.then(() => {
      const PX = globalThis.PIXI;
      if (!PX) return;
      for (const st of Object.values(OFFICIAL_DMG_STYLE)) {
        try { PX.BitmapFont?.uninstall?.(st.font); } catch { /* ignore */ }
      }
      buildOfficialFonts(PX);
    }).catch(() => {});
  }
}
