// Compile Unity AnimationClip curves once into WAAPI keyframes and drive zero-rerender DOM motion.
import {
  nativeCurveAt,
  nativeVectorAt,
  nativeClipDuration,
  nativeClipEvents,
  clipIndex,
  quatToCss3d,
  relativeClipPath,
} from './nativeUiAnimation.js';

const cache = new WeakMap();
const round = (n) => Math.round(n * 100000) / 100000;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * Unity shader `blood_glow_out` (`dissolve2: true, revert2: false`) encodes
 * dissolve-in on vertex color R (~0.799 -> 0) and dissolve-out on G (0 -> ~0.844).
 */
export function bloodGlowOutOpacity(color) {
  const r = Number(color?.r ?? 0);
  const g = Number(color?.g ?? 0);
  const reveal = clamp01((0.79 - r) / 0.79);
  const remain = clamp01((0.84 - g) / 0.84);
  return reveal * remain;
}

/**
 * Unity shader `blood_line_add` uses vertex color R/G as head/tail dissolve bounds
 * along the grey LP transfer track in `multi_boss_prepare_dialog`.
 */
export function bloodLineAddClipPath(color) {
  const r = Number(color?.r ?? 1);
  const g = Number(color?.g ?? 0);
  const head = clamp01((1 - r) / 0.45);
  const tail = clamp01((g - 0.49) / 0.45);
  return `inset(0 ${(1 - head) * 100}% 0 ${tail * 100}%)`;
}

function clipRefKey(clip, root) {
  return clip ? `${clip.name || clip.m_Name || 'clip'}::${root || ''}` : 'null';
}

function collectSampleTimes(tracks, scales, rotations, positions, duration) {
  const times = new Set([0, duration]);
  const steps = Math.max(1, Math.ceil(duration * 60));
  for (let i = 0; i <= steps; i++) times.add((duration * i) / steps);
  const addCurveKeys = (list, isFloat) => {
    for (const c of list || []) {
      const keys = c?.curve?.m_Curve || [];
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (!Number.isFinite(k.time)) continue;
        const t = Math.max(0, Math.min(duration, k.time));
        times.add(t);
        if (isFloat) {
          const prev = keys[i - 1];
          const isStep = (prev && (!Number.isFinite(prev.outSlope) || !Number.isFinite(k.inSlope)))
            || !Number.isFinite(k.inSlope);
          if (isStep && t > 1e-4) times.add(Math.max(0, t - 0.0005));
        }
      }
    }
  };
  addCurveKeys(tracks, true);
  addCurveKeys(scales, false);
  addCurveKeys(rotations, false);
  addCurveKeys(positions, false);
  return [...times].sort((a, b) => a - b);
}

/**
 * Compile one node's keyframes against a Unity AnimationClip.
 * @param {object} node
 * @param {object|null} clip
 * @param {string} root
 */
export function compileClipFrames(node, clip, root) {
  if (!clip || !node) return null;
  const rel = relativeClipPath(node.path, root);
  if (rel === null) return null;
  const idx = clipIndex(clip);
  const tracks = idx.tracks.get(rel) || [];
  const scales = idx.scales.get(rel) || [];
  const rotations = idx.rotations.get(rel) || [];
  const positions = idx.positions.get(rel) || [];
  if (!tracks.length && !scales.length && !rotations.length && !positions.length) return null;

  const hasAlpha = tracks.some((c) => c.attribute === 'm_Alpha');
  const hasIsActive = tracks.some((c) => c.attribute === 'm_IsActive' || c.attribute === 'm_Enabled');
  const hasInteractable = tracks.some((c) => c.attribute === 'm_Interactable');
  const hasColor = tracks.some((c) => c.attribute.startsWith('m_Color.'));
  const hasColorAlpha = !node.image && tracks.some((c) => c.attribute === 'm_Color.a');
  const hasTextColor = !!node.text && hasColor;
  const hasFill = !!node.image && tracks.some((c) => c.attribute === 'm_FillAmount');
  const hasImage = !!node.image && (hasFill || hasColor);
  const hasSize = tracks.some((c) => c.attribute.startsWith('m_SizeDelta.'));
  const hasAnchoredPos = tracks.some((c) => c.attribute.startsWith('m_AnchoredPosition.'));
  const hasTransform = !!rotations.length || !!scales.length || !!positions.length || hasSize || hasAnchoredPos;

  if (!hasAlpha && !hasIsActive && !hasInteractable && !hasColorAlpha && !hasTextColor && !hasImage && !hasTransform) {
    return null;
  }

  const duration = Math.max(0.001, idx.duration || 0);
  const times = collectSampleTimes(tracks, scales, rotations, positions, duration);
  const nodeFrames = [];
  const imageFrames = [];
  let prevEuler = null;

  for (const time of times) {
    const values = Object.fromEntries(tracks.map((c) => [c.attribute, nativeCurveAt(c.curve.m_Curve, time)]));
    const offset = Math.max(0, Math.min(1, time / duration));
    const props = { offset };

    if (hasAlpha || hasColorAlpha) {
      const a = values.m_Alpha ?? node.alpha ?? 1;
      const ca = hasColorAlpha ? values['m_Color.a'] : 1;
      props.opacity = round(Math.max(0, Math.min(1, a * ca)));
    }
    if (hasIsActive) {
      const activeVal = values.m_IsActive ?? values.m_Enabled ?? (node.active ? 1 : 0);
      props.visibility = activeVal >= 0.5 ? 'visible' : 'hidden';
    }
    if (hasInteractable) {
      props.pointerEvents = values.m_Interactable >= 0.5 ? 'auto' : 'none';
    }
    if (hasTextColor && node.text?.color) {
      const c = node.text.color;
      const r = Math.round(Math.max(0, Math.min(1, values['m_Color.r'] ?? c.r ?? 1)) * 255);
      const g = Math.round(Math.max(0, Math.min(1, values['m_Color.g'] ?? c.g ?? 1)) * 255);
      const b = Math.round(Math.max(0, Math.min(1, values['m_Color.b'] ?? c.b ?? 1)) * 255);
      const a = round(Math.max(0, Math.min(1, values['m_Color.a'] ?? c.a ?? 1)));
      props.color = `rgba(${r},${g},${b},${a})`;
    }
    if (hasTransform && node.rect) {
      const r = node.rect;
      const v = r.m_AnchoredPosition || { x: 0, y: 0 };
      const pivot = r.m_Pivot || { x: 0.5, y: 0.5 };
      const dBase = r.m_SizeDelta || { x: 0, y: 0 };
      const a = r.m_AnchorMin || { x: 0.5, y: 0.5 };
      const b = r.m_AnchorMax || { x: 0.5, y: 0.5 };
      const sBase = r.m_LocalScale || { x: 1, y: 1, z: 1 };
      const sVec = scales.length ? nativeVectorAt(scales[0].curve?.m_Curve, time, false) : sBase;
      const q = rotations.length ? nativeVectorAt(rotations[0].curve?.m_Curve, time, true) : r.m_LocalRotation;
      const rot = quatToCss3d(q, prevEuler);
      prevEuler = rot.euler;
      const curDx = values['m_SizeDelta.x'] ?? dBase.x;
      const curDy = values['m_SizeDelta.y'] ?? dBase.y;
      let dx = (values['m_AnchoredPosition.x'] ?? v.x) - v.x - pivot.x * (curDx - dBase.x);
      let dy = v.y - (values['m_AnchoredPosition.y'] ?? v.y) - (1 - pivot.y) * (curDy - dBase.y);
      if (positions.length && !hasAnchoredPos) {
        const pv = nativeVectorAt(positions[0].curve?.m_Curve, time, false);
        dx += (pv.x || 0) - (v.x || 0);
        dy += (v.y || 0) - (pv.y || 0);
      }
      props.transform = `translate(${round(dx)}px,${round(dy)}px) ${rot.css} scale(${round(sVec.x ?? 1)},${round(sVec.y ?? 1)})`;
      if (hasSize) {
        const pctW = round((b.x - a.x) * 100);
        const pctH = round((b.y - a.y) * 100);
        if (values['m_SizeDelta.x'] != null) {
          props.width = pctW ? `calc(${pctW}% + ${round(curDx)}px)` : `${round(curDx)}px`;
        }
        if (values['m_SizeDelta.y'] != null) {
          props.height = pctH ? `calc(${pctH}% + ${round(curDy)}px)` : `${round(curDy)}px`;
        }
      }
    }

    if (Object.keys(props).length > 1) nodeFrames.push(props);

    if (hasImage) {
      const c = { ...(node.image.color || { r: 1, g: 1, b: 1, a: 1 }) };
      for (const axis of ['r', 'g', 'b', 'a']) {
        if (values[`m_Color.${axis}`] != null) c[axis] = values[`m_Color.${axis}`];
      }
      let opacity = c.a ?? 1;
      const m = node.image.material;
      if (m?.imageControl) {
        opacity *= (m.color?.a ?? 1)
          * Math.min(1, Math.max(0, c.b ?? m.intensity ?? 1))
          * (m.revert2 && m.dissolve2 ? Math.max(0, Math.min(1, c.g ?? 1)) : 1);
        if (m.name === 'blood_glow_out') opacity *= bloodGlowOutOpacity(c);
      }
      const frame = { offset, opacity: round(Math.max(0, Math.min(1, opacity))) };
      if (m?.name === 'blood_line_add' && node.path.startsWith('/multi_boss_prepare_dialog/')) {
        // The two source dissolve channels bound a moving highlight on the grey track.
        frame.clipPath = bloodLineAddClipPath(c);
      }
      if (hasColor && !m?.imageControl && (c.r !== node.image.color?.r || c.g !== node.image.color?.g || c.b !== node.image.color?.b)) {
        const orig = node.image.color;
        if (orig && (orig.r !== 1 || orig.g !== 1 || orig.b !== 1)) {
          const hexR = Math.round(Math.max(0, Math.min(1, c.r)) * 255);
          const hexG = Math.round(Math.max(0, Math.min(1, c.g)) * 255);
          const hexB = Math.round(Math.max(0, Math.min(1, c.b)) * 255);
          frame.backgroundColor = `rgb(${hexR},${hexG},${hexB})`;
        } else if (m?.name === 'color_mosaic' && orig?.r > 0) {
          frame.filter = `brightness(${round(Math.max(0, c.r / orig.r))})`;
        }
      }
      if (hasFill) {
        const amount = Math.max(0, Math.min(1, values.m_FillAmount));
        frame.clipPath = node.image.fillMethod === 1
          ? (node.image.fillOrigin ? `inset(0 0 ${(1 - amount) * 100}% 0)` : `inset(${(1 - amount) * 100}% 0 0 0)`)
          : `inset(0 ${(1 - amount) * 100}% 0 0)`;
      }
      imageFrames.push(frame);
    }
  }

  return { duration: idx.duration, nodeFrames, imageFrames };
}

function getCompiled(source, clip, root) {
  if (!source || !clip) return [];
  let bySource = cache.get(source);
  if (!bySource) {
    bySource = new Map();
    cache.set(source, bySource);
  }
  const key = clipRefKey(clip, root);
  if (bySource.has(key)) return bySource.get(key);
  const records = [];
  const walk = (node) => {
    const compiled = compileClipFrames(node, clip, root);
    if (compiled) records.push({ path: node.path, compiled });
    for (const child of node.children || []) walk(child);
  };
  walk(source);
  bySource.set(key, records);
  return records;
}

function applyTerminalStyle(target, frames, direction = 'normal') {
  if (!target || !frames?.length || !target.style) return;
  const last = direction === 'reverse' ? frames[0] : frames.at(-1);
  for (const [k, v] of Object.entries(last)) {
    if (k === 'offset') continue;
    try { target.style[k] = String(v); } catch { /* ignore unsupported style property */ }
  }
}

/**
 * Play a sequence of Unity AnimationClips on an already-mounted NativeNode DOM tree via WAAPI.
 * @param {HTMLElement} stage
 * @param {object} source
 * @param {Array<{clip:object, delay?:number, iterations?:number, fill?:string, root?:string, direction?:'normal'|'reverse'}>} steps
 * @param {string} root
 * @param {{ reduced?:boolean, onEvent?:(ev:object)=>void, onComplete?:()=>void }} [opts]
 */
export function playNativeClipSequence(stage, source, steps, root, { reduced = false, onEvent, onComplete, guardMarginMs = 120 } = {}) {
  const animations = [];
  const timers = [];
  let doneCalled = false;
  let cancelled = false;
  const elements = new Map([...(stage?.querySelectorAll?.('[data-native-path]') || [])].map((el) => [el.dataset.nativePath, el]));

  const finishOnce = () => {
    if (doneCalled || cancelled) return;
    doneCalled = true;
    onComplete?.();
  };

  let maxFiniteEndMs = 0;
  const normalizedSteps = (steps || []).filter((s) => s && s.clip);

  for (let sIdx = 0; sIdx < normalizedSteps.length; sIdx++) {
    const step = normalizedSteps[sIdx];
    const stepRoot = step.root || root;
    const delayMs = Math.max(0, Number(step.delay) || 0);
    const iterations = step.iterations ?? 1;
    const direction = step.direction === 'reverse' ? 'reverse' : 'normal';
    const durSec = nativeClipDuration(step.clip);
    const durMs = Math.max(0, durSec * 1000);
    const records = getCompiled(source, step.clip, stepRoot);

    if (Number.isFinite(iterations) && durMs >= 0) {
      maxFiniteEndMs = Math.max(maxFiniteEndMs, delayMs + durMs * iterations);
    }

    const evs = nativeClipEvents(step.clip);
    if (onEvent && evs.length && Number.isFinite(iterations)) {
      for (let it = 0; it < iterations; it++) {
        for (const ev of evs) {
          const evMs = (Number(ev.time) || 0) * 1000;
          const relMs = direction === 'reverse' ? Math.max(0, durMs - evMs) : evMs;
          const atMs = delayMs + it * durMs + relMs;
          const id = setTimeout(() => { if (!cancelled) onEvent({ ...ev, stepIndex: sIdx }); }, atMs);
          timers.push(id);
        }
      }
    }

    for (const { path, compiled } of records) {
      const el = elements.get(path);
      if (!el) continue;
      const image = [...(el.children || [])].find((child) => child.classList?.contains('native-ui-image'));
      const imageFrames = image?.getAttribute('data-material-ink') === '1'
        ? compiled.imageFrames.map(({backgroundColor: _ink, ...frame}) => frame)
        : compiled.imageFrames;
      if (reduced || !el.animate) {
        if (Number.isFinite(iterations)) {
          applyTerminalStyle(el, compiled.nodeFrames, direction);
          applyTerminalStyle(image, imageFrames, direction);
        }
        continue;
      }
      for (const [target, frames] of [[el, compiled.nodeFrames], [image, imageFrames]]) {
        if (!target || !frames.length || !target.animate) continue;
        const safeFrames = frames.length === 1 ? [{ ...frames[0], offset: 0 }, { ...frames[0], offset: 1 }] : frames;
        const animDur = Math.max(16, compiled.duration * 1000);
        const anim = target.animate(safeFrames, {
          duration: animDur,
          delay: delayMs,
          iterations,
          direction,
          fill: step.fill || (iterations === Infinity ? 'none' : 'forwards'),
          easing: 'linear',
        });
        anim.id = `native-seq-${sIdx}`;
        animations.push(anim);
      }
    }
  }

  if (stage?.dataset) stage.dataset.motionReady = 'true';

  if (onComplete) {
    if (reduced || !animations.length) {
      const id = setTimeout(finishOnce, Math.max(0, maxFiniteEndMs));
      timers.push(id);
    } else {
      const finite = animations.filter((a) => a.effect?.getComputedTiming?.().iterations !== Infinity);
      if (!finite.length) {
        const id = setTimeout(finishOnce, Math.max(0, maxFiniteEndMs));
        timers.push(id);
      } else {
        Promise.allSettled(finite.map((a) => a.finished)).then(() => {
          if (!cancelled) finishOnce();
        });
        // Fallback safety timer in case animations are stripped in headless/mocked environments.
        if (Number.isFinite(guardMarginMs)) {
          const guard = setTimeout(finishOnce, Math.max(50, maxFiniteEndMs + guardMarginMs));
          timers.push(guard);
        }
      }
    }
  }

  return {
    animations,
    totalMs: maxFiniteEndMs,
    pause() { for (const a of animations) a.pause(); },
    resume() { for (const a of animations) if (a.playState === 'paused') a.play(); },
    cancel() {
      cancelled = true;
      for (const id of timers) clearTimeout(id);
      for (const a of animations) {
        try { a.cancel(); } catch { /* ignore */ }
      }
    },
    destroy() {
      cancelled = true;
      for (const id of timers) clearTimeout(id);
      for (const a of animations) {
        try { a.cancel(); } catch { /* ignore */ }
      }
    },
  };
}

/**
 * Legacy two-clip wrapper preserved for backwards compatibility with existing callers.
 */
export function playNativeVehicleMotion(stage, source, show, loop, root, { reduced = false, onEvent, onComplete } = {}) {
  const steps = [];
  const showDelay = nativeClipDuration(show) * 1000;
  if (show) steps.push({ clip: show, delay: 0, iterations: 1, fill: 'forwards', root });
  if (loop) steps.push({ clip: loop, delay: showDelay, iterations: Infinity, fill: 'none', root });
  return playNativeClipSequence(stage, source, steps, root, { reduced, onEvent, onComplete });
}
