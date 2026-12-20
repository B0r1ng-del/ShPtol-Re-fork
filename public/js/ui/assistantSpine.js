import { fixAssistantPathChains } from './assistant/pathConstraints.js';
import { alternatePortrait } from '../../../shared/assistantPaths.js';
import { memoryBudget } from '../memoryBudget.js';

/** Unity portraits use Y-up. Reflect the display container, not the rig: mirrored
 * world transforms corrupt NoRotationOrReflection face controls (Angelina alter).
 * Scope the setting synchronously so combat Spine instances keep their own convention.
 */
export function withAssistantCoordinates(P, fn) {
  const previous = P.spine.settings.yDown;
  P.spine.settings.yDown = false;
  try { return fn(); } finally { P.spine.settings.yDown = previous; }
}

export function createAssistantSpine(P, data) {
  const sp = withAssistantCoordinates(P, () => new P.spine.Spine(data));
  fixAssistantPathChains(sp);
  const update = sp.update;
  sp.update = function (dt) {
    return withAssistantCoordinates(P, () => update.call(this, dt));
  };
  return sp;
}

/** A spine .atlas names its texture page as a bare filename, so pixi fetches the page from
 * that unversioned URL -- it does not inherit the skeleton's ?v= cache-busting query.
 * Once a page image is resized (the un-rotation pass grows the sheet), a browser holding the
 * previous image under the versionless URL hands pixi a baseTexture of the old height, and
 * every region below the old bottom edge fails with
 *   Texture Error: frame does not fit inside the base Texture dimensions
 * which surfaces only as "Something went terribly wrong loading a spine .atlas file".
 * Stamp the skeleton's own query onto each page line so the texture shares the version the
 * atlas declares. Page lines are flush-left filenames; their keys are flush-left too, while
 * region names (also flush-left) are followed by indented keys -- that is the distinction. */
const versionAtlasPages = (text, query) => {
  if (!query) return text;
  const lines = text.split(/\r\n|\r|\n/);
  const pageName = /\.(?:png|webp|jpe?g)$/i;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || /^\s/.test(line) || line.includes(':')) continue;
    if (!pageName.test(line.trim())) continue;
    const next = lines[i + 1] || '';
    if (!next || /^\s/.test(next) || !next.includes(':')) continue;
    if (line.includes('?')) continue;
    lines[i] = line + query;
  }
  return lines.join('\n');
};

const clampInt = (n, min, max) => Math.min(max, Math.max(min, Math.round(n)));

/**
 * Parse page headers (`name`, `size`, `pma`) out of a libGDX/Spine .atlas file.
 * @param {string} text
 * @returns {Array<{ name: string, width: number, height: number, pma: boolean, lineIndex: number }>}
 */
export function parseAtlasPages(text) {
  const lines = String(text || '').split(/\r\n|\r|\n/);
  const pages = [];
  let current = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const trimmed = raw.trim();
    if (!trimmed) {
      current = null;
      continue;
    }
    if (!current) {
      // Flush-left filename followed by key:val lines
      const next = (lines[i + 1] || '').trim();
      if (!/^\s/.test(raw) && !raw.includes(':') && next.includes(':')) {
        current = { name: trimmed, width: 0, height: 0, pma: false, lineIndex: i };
        pages.push(current);
      }
      continue;
    }
    if (!/^\s/.test(raw)) {
      const m = trimmed.match(/^([^:]+):\s*(.*)$/);
      if (m) {
        const k = m[1].trim();
        const vals = m[2].split(',').map((s) => s.trim());
        if (k === 'size' && vals.length >= 2) {
          current.width = parseInt(vals[0], 10) || 0;
          current.height = parseInt(vals[1], 10) || 0;
        } else if (k === 'pma') {
          current.pma = vals[0] === 'true';
        }
        continue;
      }
      // Region header marks the end of page properties; skip until blank line
      current = { skip: true };
    }
  }
  return pages;
}

/**
 * Rewrite Spine `.atlas` coordinates (`size`, `xy`, `orig`, `offset`, `bounds`, `offsets`) when resizing pages.
 * Handles `rotate` (`true`/`90`/`270`) swapped page rects and clamps pixels inside `(targetW, targetH)`.
 * @param {string} text
 * @param {Record<string, { targetW: number, targetH: number, srcW?: number, srcH?: number }> | Map<string, { targetW: number, targetH: number, srcW?: number, srcH?: number }>} scalesByPage
 * @returns {string}
 */
export function scaleAtlasText(text, scalesByPage) {
  const getScale = (name) => {
    if (!scalesByPage) return null;
    if (scalesByPage instanceof Map) return scalesByPage.get(name) || scalesByPage.get(name.split('?')[0]) || null;
    return scalesByPage[name] || scalesByPage[name.split('?')[0]] || null;
  };
  const lines = String(text || '').split(/\r\n|\r|\n/);
  const out = [...lines];

  // Collect page blocks divided by blank lines / top-level page headers
  let i = 0;
  while (i < lines.length) {
    while (i < lines.length && !lines[i].trim()) i++;
    if (i >= lines.length) break;
    const header = lines[i];
    const next = lines[i + 1] || '';
    if (/^\s/.test(header) || header.includes(':') || !next.includes(':')) {
      i++;
      continue;
    }
    const pageName = header.trim();
    const spec = getScale(pageName);
    let pageSrcW = spec?.srcW || 0;
    let pageSrcH = spec?.srcH || 0;
    i++;
    // Page key/val lines (flush-left key:val)
    while (i < lines.length && lines[i].trim() && !/^\s/.test(lines[i]) && lines[i].includes(':')) {
      const m = lines[i].match(/^(\s*)([^:]+):\s*(.*)$/);
      if (m && m[2].trim() === 'size') {
        const vals = m[3].split(',').map((s) => parseInt(s.trim(), 10) || 0);
        if (!pageSrcW) pageSrcW = vals[0] || 0;
        if (!pageSrcH) pageSrcH = vals[1] || 0;
        if (spec && spec.targetW > 0 && spec.targetH > 0) {
          out[i] = `${m[1]}size: ${spec.targetW}, ${spec.targetH}`;
        }
      }
      i++;
    }
    const targetW = spec?.targetW || pageSrcW;
    const targetH = spec?.targetH || pageSrcH;
    const scaleX = spec && pageSrcW > 0 && targetW > 0 ? targetW / pageSrcW : 1;
    const scaleY = spec && pageSrcH > 0 && targetH > 0 ? targetH / pageSrcH : 1;
    const rescalePage = scaleX !== 1 || scaleY !== 1;

    // Region entries within this page
    while (i < lines.length && lines[i].trim()) {
      // Region name line
      i++;
      const propStart = i;
      const props = [];
      let rotated = false;
      let regX = 0, regY = 0, regW = 0, regH = 0;
      let origW = 0, origH = 0, offX = 0, offY = 0;
      let hasXy = false, hasSize = false, hasBounds = false, hasOrig = false, hasOffset = false, hasOffsets = false;
      while (i < lines.length && lines[i].trim() && /^\s/.test(lines[i])) {
        const m = lines[i].match(/^(\s*)([^:]+):\s*(.*)$/);
        if (m) {
          const indent = m[1], key = m[2].trim(), rawVal = m[3];
          props.push({ idx: i, indent, key, rawVal });
          const nums = rawVal.split(',').map((s) => parseInt(s.trim(), 10));
          if (key === 'rotate') {
            const rv = rawVal.trim().toLowerCase();
            if (rv === 'true') rotated = true;
            else if (rv === 'false') rotated = false;
            else {
              const deg = parseFloat(rv);
              rotated = Number.isFinite(deg) && (((720 - deg) % 360) / 45) % 4 !== 0;
            }
          } else if (key === 'xy' && nums.length >= 2) {
            regX = nums[0]; regY = nums[1]; hasXy = true;
          } else if (key === 'size' && nums.length >= 2) {
            regW = nums[0]; regH = nums[1]; hasSize = true;
          } else if (key === 'bounds' && nums.length >= 4) {
            regX = nums[0]; regY = nums[1]; regW = nums[2]; regH = nums[3]; hasBounds = true;
          } else if (key === 'orig' && nums.length >= 2) {
            origW = nums[0]; origH = nums[1]; hasOrig = true;
          } else if (key === 'offset' && nums.length >= 2) {
            offX = nums[0]; offY = nums[1]; hasOffset = true;
          } else if (key === 'offsets' && nums.length >= 4) {
            offX = nums[0]; offY = nums[1]; origW = nums[2]; origH = nums[3]; hasOffsets = true;
          }
        }
        i++;
      }
      if (!rescalePage || propStart === i || (!hasXy && !hasSize && !hasBounds && !hasOrig && !hasOffset && !hasOffsets)) continue;

      const rectW = rotated ? regH : regW;
      const rectH = rotated ? regW : regH;
      const nx = clampInt(regX * scaleX, 0, Math.max(0, targetW - 1));
      const ny = clampInt(regY * scaleY, 0, Math.max(0, targetH - 1));
      const nRectW = rectW > 0 ? clampInt(rectW * scaleX, 1, Math.max(1, targetW - nx)) : 0;
      const nRectH = rectH > 0 ? clampInt(rectH * scaleY, 1, Math.max(1, targetH - ny)) : 0;
      const nw = rotated ? nRectH : nRectW;
      const nh = rotated ? nRectW : nRectH;
      const unrotScaleX = rotated ? scaleY : scaleX;
      const unrotScaleY = rotated ? scaleX : scaleY;
      const nox = hasOffset || hasOffsets ? Math.max(0, Math.round(offX * unrotScaleX)) : 0;
      const noy = hasOffset || hasOffsets ? Math.max(0, Math.round(offY * unrotScaleY)) : 0;
      const now = hasOrig || hasOffsets ? Math.max(nw + nox, Math.round((origW || regW) * unrotScaleX)) : 0;
      const noh = hasOrig || hasOffsets ? Math.max(nh + noy, Math.round((origH || regH) * unrotScaleY)) : 0;

      for (const p of props) {
        if (p.key === 'xy' && hasXy) out[p.idx] = `${p.indent}xy: ${nx}, ${ny}`;
        else if (p.key === 'size' && hasSize) out[p.idx] = `${p.indent}size: ${nw}, ${nh}`;
        else if (p.key === 'bounds' && hasBounds) out[p.idx] = `${p.indent}bounds: ${nx}, ${ny}, ${nw}, ${nh}`;
        else if (p.key === 'orig' && hasOrig) out[p.idx] = `${p.indent}orig: ${now}, ${noh}`;
        else if (p.key === 'offset' && hasOffset) out[p.idx] = `${p.indent}offset: ${nox}, ${noy}`;
        else if (p.key === 'offsets' && hasOffsets) out[p.idx] = `${p.indent}offsets: ${nox}, ${noy}, ${now}, ${noh}`;
      }
    }
  }
  return out.join('\n');
}

function appendParam(url, key, val) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}${key}=${val}`;
}

/** A transient fetch failure must not remain cached as a broken portrait. */
export async function loadAssistantSpine(P, src, alive = () => true, onLoaded = null, opts = {}) {
  const maxDim = Number.isFinite(opts.maxDim) && opts.maxDim > 0
    ? Math.round(opts.maxDim)
    : memoryBudget.getProfile().assistantMaxDim;

  const disposeOwned = (owned) => {
    if (!owned) return;
    for (const bt of owned.baseTextures || []) { try { bt?.destroy?.(); } catch { /* ignore */ } }
    for (const bm of owned.bitmaps || []) { try { bm?.close?.(); } catch { /* ignore */ } }
  };

  const loadScaled = async (url, query, atlasUrl) => {
    if (typeof globalThis.createImageBitmap !== 'function' || !P?.spine?.TextureAtlas || !P?.BaseTexture) return null;
    let response;
    try {
      response = await fetch(atlasUrl);
    } catch {
      return null;
    }
    if (!alive() || !response?.ok) return null;
    const atlasText = await response.text();
    const pages = parseAtlasPages(atlasText);
    if (!pages.length) return null;

    // Fast path: if every atlas page explicitly declares dimensions within maxDim, use Pixi's normal loader.
    const knownAllFit = pages.every((p) => p.width > 0 && p.height > 0 && Math.max(p.width, p.height) <= maxDim);
    if (knownAllFit) {
      const data = {
        spineAtlasFile: atlasUrl,
        ...(query ? { atlasRawData: versionAtlasPages(atlasText, query) } : {}),
      };
      const asset = await P.Assets.load({ src: url, data });
      onLoaded?.(url, null);
      return asset;
    }

    const owned = { baseTextures: [], bitmaps: [] };
    try {
      const baseUri = globalThis.document?.baseURI || globalThis.location?.href || 'http://127.0.0.1/';
      const resolvedSrc = new URL(url, baseUri);
      const pageBaseTex = new Map();
      const scales = new Map();
      let didScale = false;

      for (const page of pages) {
        const cleanPage = query && !page.name.includes('?') ? `${page.name}${query}` : page.name;
        const pageUrl = new URL(cleanPage, resolvedSrc).href;
        const imgRes = await fetch(pageUrl);
        if (!alive() || !imgRes?.ok) {
          disposeOwned(owned);
          return null;
        }
        const blob = await imgRes.blob();
        let srcW = page.width;
        let srcH = page.height;
        let bitmap = null;
        if (!srcW || !srcH) {
          bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
          srcW = bitmap.width;
          srcH = bitmap.height;
        }
        const maxSide = Math.max(srcW, srcH);
        if (maxSide > maxDim) {
          didScale = true;
          const ratio = maxDim / maxSide;
          const targetW = Math.max(1, Math.round(srcW * ratio));
          const targetH = Math.max(1, Math.round(srcH * ratio));
          if (bitmap) {
            try { bitmap.close?.(); } catch { /* ignore */ }
            bitmap = null;
          }
          bitmap = await createImageBitmap(blob, {
            resizeWidth: targetW,
            resizeHeight: targetH,
            resizeQuality: 'high',
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none',
          });
          scales.set(page.name, { targetW, targetH, srcW, srcH });
        } else if (!bitmap) {
          bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        }
        owned.bitmaps.push(bitmap);
        const alphaMode = page.pma ? P.ALPHA_MODES?.PMA : P.ALPHA_MODES?.UNPACK;
        const bt = new P.BaseTexture(bitmap, {
          mipmap: P.MIPMAP_MODES?.OFF ?? 0,
          ...(alphaMode !== undefined ? { alphaMode } : {}),
        });
        owned.baseTextures.push(bt);
        pageBaseTex.set(page.name, bt);
        pageBaseTex.set(cleanPage, bt);
      }

      if (!alive()) {
        disposeOwned(owned);
        return null;
      }
      if (!didScale) {
        disposeOwned(owned);
        return null;
      }

      const scaledText = scaleAtlasText(atlasText, scales);
      const spineAtlas = await new Promise((resolve, reject) => {
        let missing = false;
        new P.spine.TextureAtlas(scaledText, (line, cb) => {
          const k = String(line || '').trim();
          const bt = pageBaseTex.get(k) || pageBaseTex.get(k.split('?')[0]);
          if (!bt) {
            missing = true;
            cb(null);
            return;
          }
          cb(bt);
        }, (atlas) => {
          if (missing || !atlas) reject(new Error('Failed to parse scaled assistant spine atlas'));
          else resolve(atlas);
        });
      });

      if (!alive()) {
        disposeOwned(owned);
        return null;
      }
      const cacheKeyUrl = appendParam(url, '__sp_dim', maxDim);
      const asset = await P.Assets.load({ src: cacheKeyUrl, data: { spineAtlas } });
      onLoaded?.(cacheKeyUrl, owned);
      return asset;
    } catch {
      disposeOwned(owned);
      return null;
    }
  };

  const load = async (url) => {
    const atlasUrl = url.replace(/\.(?:skel|json)(?=\?|$)/, '.atlas');
    const query = (url.match(/\?[^#]*/) || [''])[0].replace(/[?&]retry=1/g, '');
    if (maxDim < 4096) {
      const scaled = await loadScaled(url, query, atlasUrl);
      if (scaled) return scaled;
      if (!alive()) return null;
    }
    const data = { spineAtlasFile: atlasUrl };
    if (query) {
      // Fetching the atlas here costs no extra request: pixi skips its own atlas load
      // when atlasRawData is supplied.
      try {
        const response = await fetch(atlasUrl);
        if (alive() && response.ok) data.atlasRawData = versionAtlasPages(await response.text(), query);
      } catch { /* keep atlasUrl and let pixi fetch it the default way */ }
    }
    const asset = await P.Assets.load({ src: url, data });
    onLoaded?.(url, null);
    return asset;
  };
  try { return await load(src); }
  catch (error) {
    if (!alive()) return null;
    const alt = alternatePortrait(src);
    if (alt) {
      const found = await fetch(alt, { method: 'HEAD' }).then(r => r.ok && !r.headers.get('content-type')?.includes('text/html'), () => false);
      if (!alive()) return null;
      if (found) return load(alt);
    }
    if (!/Failed to fetch|NetworkError|ERR_NETWORK/.test(String(error))) throw error;
    return load(appendParam(src, 'retry', 1));
  }
}
