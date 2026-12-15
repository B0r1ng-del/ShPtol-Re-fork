/**
 * The lobby assistant's backdrop plate: a DOM <img> under the Spine canvas, for the illustrations
 * whose skeleton paints no scenery (docs/ASSETS.md lists them and the ones that must NOT have one).
 *
 * Two pure functions and one thin DOM helper; nothing here needs PIXI.
 */

/** A plate is accepted only when it is (almost) fully opaque and not already drawn by the skeleton.
 *  A sparse effect sheet as a plate shows the lobby's own scene through its transparent 70 %
 *  (曙光祝颂's first plate measured 29.6 % alpha coverage — rejected by this rule). */
export const MIN_BACKDROP_COVERAGE = 0.99;

export async function prepareBackdrop(scene) {
  if (!scene) return null;
  const img = new Image();
  img.className = 'lobby-dynamic-assistant__backdrop';
  img.alt = '';
  img.decoding = 'async';
  img.src = scene.src;
  await img.decode();
  if (scene.mode === 'cover') {
    const sample = document.createElement('canvas');
    sample.width = sample.height = 64;
    const context = sample.getContext('2d', { willReadFrequently: true });
    context.drawImage(img, 0, 0, 64, 64);
    const pixels = context.getImageData(0, 0, 64, 64).data;
    let alpha = 0;
    for (let index = 3; index < pixels.length; index += 4) alpha += pixels[index];
    const result = judgeBackdrop({ coverage: alpha / (64 * 64 * 255) });
    if (result.ok === false) throw new Error(result.reason);
    Object.assign(img.style, { inset: '0', width: '100%', height: '100%', objectFit: 'cover' });
  }
  return img;
}

/** @param {{coverage?:number, drawn?:boolean}} m measured facts about a candidate plate
 *  @returns {{ok:true}|{ok:false,reason:string}} */
export function judgeBackdrop({ coverage, drawn } = {}) {
  if (drawn) return { ok: false, reason: 'the skeleton already draws this image; a plate would double it' };
  if (!(coverage > 0)) return { ok: false, reason: 'coverage not measured' };
  if (coverage < MIN_BACKDROP_COVERAGE) return { ok: false, reason: `alpha coverage ${(coverage * 100).toFixed(1)}% is below ${MIN_BACKDROP_COVERAGE * 100}%` };
  return { ok: true };
}

/** Fit transparent decoration behind the final portrait pose in stage pixels. */
export function backdropBox({ natW, natH, artwork, layout }) {
  const scale = Math.min(artwork.width / natW, artwork.height / natH);
  const width = natW * scale, height = natH * scale;
  return {
    left: layout.subjectX - width / 2,
    top: layout.anchorY + (artwork.height - height) / 2,
    width,
    height,
  };
}

/** The image has already decoded. Follow subsequent pose and viewport changes. */
export function watchBackdrop(img, renderer) {
  const place = () => {
    const natW = img.naturalWidth, natH = img.naturalHeight;
    const artwork = renderer.artworkSize, layout = renderer.layout;
    if (!natW || !natH || !artwork || !layout) return;
    const box = backdropBox({ natW, natH, artwork, layout });
    for (const [property, value] of Object.entries(box)) img.style[property] = `${value}px`;
  };
  place();
  return renderer.onLayout(place);
}
