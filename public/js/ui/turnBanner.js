// 「请选择策略」 — renders the official Unity prefab `auto_chess_band_choose_self_dialog` driven by
// `band_choose_yourturn_banner` (1833ms) once native UI layouts load. Falls back cleanly to the
// official-sprite CSS band in Node tests / before native layouts finish loading.
// pointer-events none; respects prefers-reduced-motion.
import { useCallback, useEffect, useRef } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { uiUrl } from './assetUrls.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';
import {
  NativeNode,
  NativeMatchHeightCanvas,
  useNativeUi,
  useNativeAnimation,
  useNativeViewport,
} from './nativeAutocheUi.js';
import { clipIndex, nativeCurveAt, nativeClipDuration } from './nativeUiAnimation.js';

/** How long the band stays (its official animation length, `band_choose_yourturn_banner` = 1833ms). */
export const TURN_BANNER_MS = 1833;

/**
 * The latest the band still starts after the turn began, when its sprites were still loading (ms): it waits for them
 * (§35.18's leftover: a cold cache skipped the solo band at 1 s), but not without end — later, the turn is well under
 * way and the band would only cover it. [ASSUMED] for solo — the footage above shows co-op turns only.
 */
export const TURN_BANNER_LATE_MS = 5000;

/** An official sprite: an image, or (`mask`) a box its shape is painted through in the CSS colour. */
function Art({ k, class: cls, mask = false }) {
  const src = uiUrl(data.get('assets'), k);
  if (!src) return null;
  return mask
    ? html`<i class=${cls} style=${`--src:url("${src}")`}></i>`
    : html`<img class=${cls} src=${src} alt="" draggable="false" />`;
}

/**
 * The 「请选择策略」 band; calls onDone when it has played.
 * @param {{ onDone?: Function }} props
 */
export function TurnBanner({ onDone }) {
  const m = useNativeUi();
  const vp = useNativeViewport();
  const motion = useNativeAnimation('yourturn-banner', 'band_choose_yourturn_banner');
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const finishOnce = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDoneRef.current?.();
  }, []);

  const source = m?.layouts?.auto_chess_band_choose_self_dialog;
  const clip = motion.clips?.band_choose_yourturn_banner;
  const useNative = !!(source && clip && !vp.portrait);
  const clipDur = clip ? nativeClipDuration(clip) : TURN_BANNER_MS / 1000;

  useEffect(() => {
    const id = setTimeout(finishOnce, useNative ? TURN_BANNER_MS + 350 : TURN_BANNER_MS);
    return () => clearTimeout(id);
  }, [finishOnce, useNative]);

  useEffect(() => {
    if (useNative && motion.time >= clipDur) finishOnce();
  }, [useNative, motion.time, clipDur, finishOnce]);

  if (useNative) {
    const darkenCurve = clipIndex(clip).tracks.get('back_darken')?.find((c) => c.attribute === 'm_Color.a')?.curve?.m_Curve || null;
    const animations = [{ clip, time: motion.time, root: source.path, loop: false }];
    const bind = (n) => {
      if (n.name === 'text_your_turn') {
        return {
          text: t('请选择策略'),
          style: { fontSize: '42px', fontWeight: 900, color: '#0b1f1b', justifyContent: 'center', letterSpacing: '0.06em' },
        };
      }
      if (n.name === 'back_darken') {
        const a = darkenCurve
          ? Math.max(0, Math.min(1, nativeCurveAt(darkenCurve, motion.time)))
          : (n.image?.color?.a ?? 0);
        return { style: { background: `rgba(0,0,0,${a.toFixed(3)})` } };
      }
      if (n.name === 'back_solid') {
        return { hideImage: true, style: { background: '#d7dad9' } };
      }
      if (n.name === 'back_solid_green') {
        return { hideImage: true, style: { background: '#47e4be' } };
      }
      if (n.name === 'screen_back') {
        return { style: { background: '#0e2420' } };
      }
      return null;
    };
    return html`<div class="tbanner tbanner--native" role="status" aria-live="polite" data-testid="turn-banner" style=${{ pointerEvents: 'none' }}>
      <${NativeMatchHeightCanvas}>
        <${NativeNode} node=${source} m=${m} bind=${bind} root=${true} animations=${animations} />
      <//>
    </div>`;
  }

  const cross = (pos) => html`<i class=${`tbanner__cross tbanner__cross--${pos}`}></i>`;
  return html`<div class="tbanner" role="status" aria-live="polite" data-testid="turn-banner">
    <div class="tbanner__dim"></div>
    <div class="tbanner__band">
      <div class="tbanner__bar">
        <div class="tbanner__grey" aria-hidden="true">
          <${Art} k="battleReady/bg_terrain" class="tbanner__topo" mask=${true} />
          <${Art} k="battleReady/rhodes_outline" class="tbanner__ship" mask=${true} />
          <${Art} k="settle/common_logo" class="tbanner__logo" mask=${true} />
          ${cross('tl')}${cross('bl')}${cross('tr')}${cross('br')}
        </div>
        <div class="tbanner__teal">
          <${Art} k="battleReady/bg_terrain" class="tbanner__topo" mask=${true} />
          <${Art} k="battleReady/bg_ring" class="tbanner__ring" mask=${true} />
          <span class="tbanner__text">${t('请选择策略')}</span>
          <span class="tbanner__sub" aria-hidden="true">STRONGHOLD PROTOCOL</span>
          ${cross('tl')}${cross('bl')}${cross('tr')}${cross('br')}
        </div>
      </div>
      <span class="tbanner__bot" aria-hidden="true"><${Art} k="roundStartDialog/round_emoji_head" class="tbanner__head" /></span>
    </div>
  </div>`;
}
