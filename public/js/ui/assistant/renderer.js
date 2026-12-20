import { ensurePixi, releaseGl } from '../../render/app/pixi.js';
import { createAssistantSpine, loadAssistantSpine } from '../assistantSpine.js';
import { computeAssistantLayout, subjectBox } from './layout.js';
import { releaseStaleClipping } from './clipping.js';
import { RefLru } from '../../refLru.js';
import { memoryBudget } from '../../memoryBudget.js';

// The atlas parser loads page images directly through the Pixi loader.
// Unloading only the skeleton leaves those decoded images in promiseCache.
const skeletonKey = (src, maxDim) => `${src}|dim=${maxDim}`;

const skeletons = new RefLru({
  max: 2, concurrency: 1, timeout: 0, idleGrace: 350, maxIdleWeight: 0,
  weigh: () => 1,
  async load(key, arg) {
    const P = arg?.P || arg;
    const src = arg?.src || key;
    const maxDim = arg?.maxDim || memoryBudget.getProfile().assistantMaxDim;
    let loadedUrl = src;
    let ownedResources = null;
    const data = await loadAssistantSpine(P, src, () => true, (url, owned) => {
      loadedUrl = url;
      ownedResources = owned || null;
    }, { maxDim });
    const baseUri = document.baseURI;
    const pages = ownedResources
      ? new Set()
      : new Set(data.spineAtlas.pages.map(page => new URL(page.name, new URL(loadedUrl, baseUri)).href));
    return { data, loadedUrl, src, maxDim, pages, assets: P.Assets, ownedResources };
  },
  async unload(_key, { loadedUrl, pages, assets, ownedResources }) {
    if (!ownedResources) {
      for (const record of skeletons.map.values()) {
        for (const page of record.value?.pages || []) pages.delete(page);
      }
    }
    const atlas = new URL(loadedUrl, document.baseURI);
    atlas.pathname = atlas.pathname.replace(/\.(skel|json)$/, '.atlas');
    const jobs = [assets.unload(loadedUrl)];
    if (!ownedResources) {
      if (assets.loader.promiseCache[atlas.href]) jobs.push(assets.loader.unload(atlas.href));
      for (const page of pages) jobs.push(assets.loader.unload(page));
    }
    await Promise.allSettled(jobs);
    if (ownedResources) {
      for (const bt of ownedResources.baseTextures || []) { try { bt?.destroy?.(); } catch { /* ignore */ } }
      for (const bm of ownedResources.bitmaps || []) { try { bm?.close?.(); } catch { /* ignore */ } }
    }
  },
});

export const assistantSkeletonCount = () => skeletons.stats().ready;

function estimateAssistantBytes() {
  const seen = new Set();
  let bytes = 0;
  for (const record of skeletons.map.values()) {
    const pages = record.value?.data?.spineAtlas?.pages;
    if (!Array.isArray(pages)) continue;
    for (const page of pages) {
      const key = page?.name || '';
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      const w = Number(page?.width || page?.baseTexture?.realWidth || 0);
      const h = Number(page?.height || page?.baseTexture?.realHeight || 0);
      if (w > 0 && h > 0) bytes += w * h * 4;
    }
  }
  return bytes;
}

memoryBudget.register('assistant-skeletons', {
  onProfile(p) {
    skeletons.configure({ max: p.assistantMax, idleGrace: p.assistantIdleGraceMs });
  },
  trim(reason, opts) {
    if (reason === 'background' || opts?.aggressive) skeletons.evictNow({ ignoreGrace: true });
  },
  purge(scope) {
    if (scope === 'lobby' || scope === 'background' || scope === 'all') skeletons.evictNow({ ignoreGrace: true });
  },
  stats() {
    const st = skeletons.stats();
    return { ...st, estimatedBytes: estimateAssistantBytes() };
  },
});

/**
 * One PIXI Application and one Spine for the lobby assistant. Switching the assistant replaces the
 * Spine inside the same Application (no WebGL context is created per switch), and the layout is
 * computed by the pure functions in layout.js — once per (host size, pose, skeleton), never per frame.
 */
export function createAssistantRenderer(el, { quality }) {
  let app = null, sp = null, observer = null, disposed = false, tickerFn = null;
  let activeSource = null, activePortrait = null, activeDim = memoryBudget.getProfile().assistantMaxDim;
  const layoutListeners = new Set();
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const state = { pose: { x: 29, y: 2, scale: 1 }, safeRight: 0, bounds: null, focus: null, layout: null, key: '' };
  const effectiveRes = (profile = memoryBudget.getProfile()) => Math.max(1, Math.min(quality.resolution, profile.assistantMaxDpr || 2));

  const measure = (focusBones) => {
    if (!sp) return;
    // A slot whose attachment was swapped away from clipping must not keep its stale clip.
    releaseStaleClipping(sp);
    const bounds = sp.getLocalBounds();
    state.bounds = bounds && Number.isFinite(bounds.x) ? bounds : null;
    state.focus = subjectBox({ bounds: state.bounds, bones: sp.skeleton.bones, slots: sp.skeleton.slots, focusBones });
  };

  const place = () => {
    if (!sp || !state.bounds) return;
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    const key = [w, h, state.pose.x, state.pose.y, state.pose.scale, state.safeRight, state.bounds.width, state.bounds.height].join('|');
    if (key === state.key) return;
    state.key = key;
    const l = computeAssistantLayout({ hostW: w, hostH: h, pose: state.pose, bounds: state.bounds, focus: state.focus, safeRight: state.safeRight || undefined });
    state.layout = l;
    sp.scale.set(l.scale, -l.scale);
    sp.position.set(l.x, l.y);
    el.dataset.clamped = l.clamped ? 'true' : 'false';
    el.dataset.overflow = l.overflow ? 'true' : 'false';
    for (const listener of layoutListeners) listener();
    if (!app.ticker.started) app.render();
  };

  // Creates the Application once; resolves the PIXI namespace (the caller needs it for the loader).
  const ensureApp = async () => {
    const PIXI = await ensurePixi();
    if (disposed) return null;
    if (app) return PIXI;
    app = new PIXI.Application({ width: el.clientWidth, height: el.clientHeight, backgroundAlpha: 0, antialias: true, resolution: effectiveRes(), autoDensity: true });
    el.appendChild(app.view);
    observer = new ResizeObserver(() => {
      if (!app || disposed) return;
      app.renderer.resize(el.clientWidth, el.clientHeight);
      state.key = '';
      place();
    });
    observer.observe(el);
    return PIXI;
  };

  const clear = (keepPortrait = false) => {
    if (!keepPortrait) activePortrait = null;
    if (sp) {
      app.stage.removeChild(sp);
      sp.destroy({ children: true, texture: false, baseTexture: false });
      sp = null;
      skeletons.release(activeSource);
      activeSource = null;
    }
    state.bounds = state.focus = state.layout = null;
    delete el._spine;
    delete el.dataset.loaded;
    delete el.dataset.animation;
    app?.render();
  };

  let loading = null;
  const show = async (portrait, current, beforeSwap) => {
    if (disposed || !portrait.skeleton) return false;
    const PIXI = await ensureApp();
    if (!PIXI || !current()) return false;
    const src = portrait.skeleton;
    const maxDim = memoryBudget.getProfile().assistantMaxDim;
    const key = skeletonKey(src, maxDim);
    // A fast sequence of clicks should decode only the in-flight and final portraits.
    if (loading) {
      try { await loading; } catch { /* the previous selection handles its own error */ }
      if (disposed || !current()) return false;
    }
    let focusBones, next, idle;
    try {
      loading = skeletons.acquire(key, { P: PIXI, src, maxDim }, { retry: true });
      const { data } = await loading;
      if (disposed || !current()) {
        skeletons.release(key);
        return false;
      }
      next = createAssistantSpine(PIXI, data.spineData || data);
      const clips = next.spineData.animations;
      idle = clips.find(a => /^idle$/i.test(a.name)) || clips.find(a => /idle|loop/i.test(a.name)) || clips[0];
      if (!idle) throw new Error('The assistant skeleton contains no animation');
      focusBones = portrait.focusBones?.map(name => {
        const bone = next.skeleton.findBone(name);
        if (!bone) throw new Error(`Focus bone ${name} is missing from ${portrait.id}`);
        return bone;
      });
      next.state.setAnimation(0, idle.name, true);
      next.update(0);
      beforeSwap();
      clear(true);
    } catch (error) {
      skeletons.release(key);
      next?.destroy({ children: true, texture: false, baseTexture: false });
      throw error;
    } finally {
      loading = null;
    }
    activeSource = key;
    activePortrait = portrait;
    activeDim = maxDim;
    sp = next;
    app.stage.addChild(sp);
    el._spine = sp;
    measure(focusBones);
    state.key = '';
    place();
    sp.autoUpdate = false;
    app.ticker.maxFPS = 30;
    // one ticker callback for the Application's life (switching the assistant must not stack them)
    if (!tickerFn) {
      tickerFn = () => {
        if (reduced || !sp) return;
        sp.update(Math.min(0.05, app.ticker.deltaMS / 1000));
        // Attachment timelines may swap a clipping slot to a mesh at any key.
        releaseStaleClipping(sp);
      };
      app.ticker.add(tickerFn);
    }
    el._app = app;
    el.dataset.loaded = portrait.id;
    el.dataset.animation = idle.name;
    app.render();
    return true;
  };

  const setPose = (pose) => { state.pose = pose; state.key = ''; place(); };
  const setSafeRight = (v) => {
    const n = Number(v);
    const next = Number.isFinite(n) && n > 0 ? n : 0;
    if (next === state.safeRight) return;
    state.safeRight = next;
    state.key = '';
    place();
  };
  const setPaused = (paused) => {
    if (!app) return;
    if (paused) app.stop(); else app.start();
  };

  const offMem = memoryBudget.subscribe((profile) => {
    if (disposed) return;
    if (app) {
      const nextRes = effectiveRes(profile);
      if (app.renderer.resolution !== nextRes) {
        app.renderer.resolution = nextRes;
        app.renderer.resize(el.clientWidth, el.clientHeight);
        state.key = '';
        place();
      }
    }
    if (activePortrait && activeDim !== profile.assistantMaxDim) {
      const target = activePortrait;
      show(target, () => !disposed && activePortrait === target, () => {}).catch(() => {});
    }
  });

  const dispose = () => {
    disposed = true;
    try { offMem(); } catch { /* ignore */ }
    layoutListeners.clear();
    observer?.disconnect(); observer = null;
    if (app && tickerFn) app.ticker.remove(tickerFn);
    tickerFn = null;
    if (sp) { try { sp.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* ignore */ } sp = null; }
    if (activeSource) skeletons.release(activeSource);
    activeSource = null;
    activePortrait = null;
    if (app) {
      try { releaseGl(app.renderer); } catch { /* ignore */ }
      try { app.destroy(true, { children: true, texture: false, baseTexture: false }); } catch { /* ignore */ }
      app = null;
    }
    delete el._app; delete el._spine;
  };

  return {
    show, clear, setPose, setSafeRight, setPaused, dispose,
    onLayout(listener) {
      layoutListeners.add(listener);
      return () => layoutListeners.delete(listener);
    },
    get spine() { return sp; },
    get app() { return app; },
    get layout() { return state.layout; },
    get artworkSize() {
      if (!state.bounds || !state.layout) return null;
      const { width, height } = state.bounds;
      const { scale } = state.layout;
      return { width: width * scale, height: height * scale };
    },
  };
}
