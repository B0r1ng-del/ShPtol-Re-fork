import { packReady } from '../../resourcePacks.js';
import { useEffect, useRef } from '../../../vendor/hooks.module.js';
import { html } from '../components.js';
import { ensurePixi } from '../../render/app/pixi.js';
import { AssistantEffects } from '../assistantEffects.js';
import { loadPref } from '../../store.js';
import { lobbyQuality } from '../lobbyQuality.js';
import { createAssistantRenderer } from './renderer.js';
import { prepareBackdrop, watchBackdrop } from './backdrop.js';
import { assistantPortrait, assistantPortraitIssues } from './manifest.js';

export const hasDynamicAssistant = actor => !!assistantPortrait(actor)?.skeleton && packReady('dynamic');

export function measureSafeRight(el) {
  const host = el.closest('.lobby-scene');
  if (!host?.clientWidth) return 0;
  let left = Infinity;
  const scope = host.parentElement || document;
  for (const node of scope.querySelectorAll('.home-alliance,.home-solo,.home-materials,.home-diy,.home-report')) {
    const bounds = node.getBoundingClientRect();
    if (bounds.width > 0 && bounds.height > 0) left = Math.min(left, bounds.left);
  }
  return Number.isFinite(left) ? Math.round(left - host.getBoundingClientRect().left) : Math.round(host.clientWidth * 0.505);
}

export function AssistantStage({ actor, position, onReady, paused = false }) {
  const host = useRef(null);
  const session = useRef(null);
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    const el = host.current;
    const quality = lobbyQuality({ low: loadPref('settings', {})?.quality === 'low' });
    const renderer = createAssistantRenderer(el, { quality });
    el._renderer = renderer;
    el.dataset.mobile = String(quality.mobile);
    let paused = false;
    let generation = 0;
    let layers = null;
    let finish = null;
    let timer;

    const sync = () => renderer.setPaused(document.hidden || paused);
    const complete = () => {
      const callback = finish;
      finish = null;
      clearTimeout(timer);
      delete el.dataset.interacting;
      callback?.();
    };
    const clearLayers = () => {
      complete();
      layers?.effects?.destroy();
      layers?.stopBackdrop?.();
      layers?.backdrop?.remove();
      layers = null;
      delete el._effects;
      delete el._backdrop;
      delete el.dataset.effects;
      delete el.dataset.effectsError;
    };
    const interact = event => {
      const sp = renderer.spine;
      if (!sp || el.dataset.interacting || el.dataset.pending) return;
      const clip = sp.spineData.animations.find(a => /^interact$/i.test(a.name));
      const effects = layers?.effects;
      if (!clip && !effects) return;
      const idle = el.dataset.animation;
      el.dataset.interacting = 'true';
      if (event.detail) {
        event.detail.started = true;
        finish = event.detail.complete;
      }
      effects?.play(3);
      if (clip) {
        sp.state.setAnimation(0, clip.name, false).listener = { complete };
        if (idle) sp.state.addAnimation(0, idle, true, 0);
      } else timer = setTimeout(complete, 3000);
    };
    const measure = () => renderer.setSafeRight(quality.mobile ? 0 : measureSafeRight(el));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    document.addEventListener('visibilitychange', sync);
    el.addEventListener('assistant-interact', interact);

    session.current = {
      pose: renderer.setPose,
      pause(value) { paused = value; sync(); },
      async select(actor) {
        const token = ++generation;
        const current = () => token === generation;
        const portrait = assistantPortrait(actor);
        delete el.dataset.error;
        delete el.dataset.sceneError;
        delete el.dataset.pending;
        const fallback = (error = '') => { clearLayers(); renderer.clear(); ready.current(false, error, actor); };
        if (!hasDynamicAssistant(actor)) { fallback(); return; }
        ready.current(false);
        el.dataset.pending = portrait.id;
        try {
          const issues = assistantPortraitIssues(portrait);
          if (issues.length) throw new Error(issues.join('. '));
          const scene = await prepareBackdrop(portrait.scene).catch(error => {
            if (current()) el.dataset.sceneError = error.message;
            return null;
          });
          if (!current()) return;
          measure();
          if (!await renderer.show(portrait, current, clearLayers) || !current()) return;
          const active = { backdrop: scene, effects: null, stopBackdrop: null };
          layers = active;
          if (scene) {
            el.prepend(scene);
            el._backdrop = scene;
            if (portrait.scene.mode === 'overlay') active.stopBackdrop = watchBackdrop(scene, renderer);
          }
          ready.current(true, el.dataset.sceneError);
          sync();
          if (!portrait.effects || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
          const P = await ensurePixi();
          if (layers !== active) return;
          const options = { lite: quality.lite, particleBudget: quality.particleBudget, idleLayer: portrait.effects.idle, preload: portrait.effects.replaceOverlay };
          const effects = new AssistantEffects(P, renderer.app, renderer.spine, portrait.effects.key, options);
          active.effects = effects;
          el._effects = effects;
          effects.init().then(ok => {
            if (layers !== active) return;
            el.dataset.effects = ok ? 'ready' : 'unavailable';
            if (ok && portrait.effects.replaceOverlay) {
              active.stopBackdrop?.();
              active.backdrop?.remove();
              delete el._backdrop;
              active.stopBackdrop = active.backdrop = null;
            }
          }).catch(error => {
            if (layers === active) el.dataset.effectsError = error.message;
          });
        } catch (error) {
          if (!current()) return;
          fallback(error.message);
          el.dataset.error = error.message;
        } finally {
          if (current()) delete el.dataset.pending;
        }
      },
    };
    return () => {
      generation++;
      session.current = null;
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      el.removeEventListener('assistant-interact', interact);
      clearLayers();
      renderer.dispose();
      delete el._renderer;
    };
  }, []);

  useEffect(() => { session.current?.pose(position); }, [position?.x, position?.y, position?.scale]);
  useEffect(() => { session.current?.pause(paused); }, [paused]);
  useEffect(() => { void session.current?.select(actor); }, [actor]);
  return html`<div class="lobby-dynamic-assistant" ref=${host}></div>`;
}
