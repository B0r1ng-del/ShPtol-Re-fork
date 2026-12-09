// 图 4：右下角原版部署费用面板（panel_cost）与扣费飘字粒子动效（battle_cost_deduct_hint）。
import { useCallback, useEffect, useMemo, useRef, useState } from '../../../vendor/hooks.module.js';
import { t } from '../../../../shared/i18n.js';
import { html } from '../components.js';
import { NativeNode, liveNativeText, useNativeClips, useNativeUi } from '../nativeAutocheUi.js';
import { playNativeClipSequence } from '../nativeVehicleMotion.js';
import { reducedMotion } from '../device.js';
import { deriveDpState } from '../adapters/dynamicUiAdapter.js';

const PANEL_W = 181;
const PANEL_H = 81;
const PANEL_SCALE = 0.82;

function buildDeductSource(source) {
  if (!source) return null;
  const children = Array.isArray(source.children) ? source.children : [];
  const hasDeduct = children.some((c) => c?.path === '/panel_cost/text_cost_deduct_num');
  const hasParticles = children.some((c) => c?.path === '/panel_cost/uifx_particles');
  if (hasDeduct && hasParticles) return source;
  return {
    ...source,
    children: [
      ...children,
      ...(hasDeduct ? [] : [{
        name: 'text_cost_deduct_num',
        path: '/panel_cost/text_cost_deduct_num',
        active: true,
        rect: {
          m_AnchoredPosition: { x: 24, y: 12 },
          m_SizeDelta: { x: 120, y: 40 },
          m_AnchorMin: { x: 0.5, y: 0.5 },
          m_AnchorMax: { x: 0.5, y: 0.5 },
          m_Pivot: { x: 0.5, y: 0.5 },
          m_LocalScale: { x: 1, y: 1, z: 1 },
          m_LocalRotation: { x: 0, y: 0, z: 0, w: 1 },
        },
        children: [],
      }]),
      ...(hasParticles ? [] : [{
        name: 'uifx_particles',
        path: '/panel_cost/uifx_particles',
        active: true,
        rect: {
          m_AnchoredPosition: { x: 0, y: 0 },
          m_SizeDelta: { x: PANEL_W, y: PANEL_H },
          m_AnchorMin: { x: 0.5, y: 0.5 },
          m_AnchorMax: { x: 0.5, y: 0.5 },
          m_Pivot: { x: 0.5, y: 0.5 },
          m_LocalScale: { x: 1, y: 1, z: 1 },
          m_LocalRotation: { x: 0, y: 0, z: 0, w: 1 },
        },
        children: [],
      }]),
    ],
  };
}

function DeductHintFx({ item, source, clip, onDone }) {
  const stageRef = useRef(null);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const el = stageRef.current;
    if (!el || !source || !clip) {
      const id = setTimeout(() => doneRef.current?.(item.id), 760);
      return () => clearTimeout(id);
    }
    const ctrl = playNativeClipSequence(
      el,
      source,
      [{ clip, root: '/panel_cost', fill: 'forwards', iterations: 1 }],
      '/panel_cost',
      {
        reduced: reducedMotion(),
        guardMarginMs: 100,
        onComplete: () => doneRef.current?.(item.id),
      },
    );
    return () => ctrl.destroy();
  }, [item.id, source, clip]);

  return html`<div class="native-cost__deduct-fx" ref=${stageRef} aria-hidden="true">
    <span class="native-cost__deduct-num num" data-native-path="/panel_cost/text_cost_deduct_num">-${item.amount}</span>
    <span class="native-cost__particles" data-native-path="/panel_cost/uifx_particles">
      <i></i><i></i><i></i><i></i>
    </span>
  </div>`;
}

/**
 * 原版部署费用计数板（图 4）：使用 panel_cost 布局 + battle_cost_deduct_hint 曲线。
 */
export function NativeCostPanel({ dp, maxDp = 99, fallback = null }) {
  const m = useNativeUi();
  const clips = useNativeClips();
  const cardRef = useRef(null);
  const fillAnimRef = useRef(null);
  const prevDpRef = useRef(null);
  const sawFractionRef = useRef(false);
  const hintSeqRef = useRef(0);
  const [hints, setHints] = useState([]);

  const clampedDp = Number.isFinite(dp) ? Math.max(0, dp) : null;
  const dpState = useMemo(() => {
    if (!Number.isFinite(clampedDp)) return null;
    const base = deriveDpState(null, clampedDp);
    if (!base) return null;
    const isMax = clampedDp >= maxDp;
    return {
      ...base,
      isMax,
      fraction: isMax ? 1 : base.fraction,
    };
  }, [clampedDp, maxDp]);

  const wholeDp = dpState ? dpState.value : null;

  useEffect(() => {
    if (!Number.isFinite(clampedDp) || wholeDp == null) {
      prevDpRef.current = null;
      return;
    }
    const prev = prevDpRef.current;
    prevDpRef.current = clampedDp;
    if (!Number.isFinite(prev)) return;
    const delta = wholeDp - Math.floor(Math.max(0, prev));
    if (delta < 0) {
      const id = ++hintSeqRef.current;
      setHints((cur) => [...cur.slice(-3), { id, amount: Math.abs(delta) }]);
    } else if (delta > 0 && cardRef.current && !reducedMotion() && typeof cardRef.current.animate === 'function') {
      cardRef.current.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.06)' },
          { transform: 'scale(1)' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' },
      );
    }
  }, [clampedDp, wholeDp]);

  const removeHint = useCallback((id) => {
    setHints((cur) => cur.filter((h) => h.id !== id));
  }, []);

  const source = m?.layouts?.panel_cost || null;
  const isMaxCost = dpState?.isMax ?? false;
  const dpFraction = dpState?.fraction ?? 0;
  if (clampedDp == null) {
    sawFractionRef.current = false;
  } else if (dpFraction > 0.001 && dpFraction < 0.999) {
    sawFractionRef.current = true;
  }

  useEffect(() => {
    try { fillAnimRef.current?.cancel(); } catch { /* ignore */ }
    fillAnimRef.current = null;
    const fillImg = cardRef.current?.querySelector('[data-native-path="/panel_cost/slider_cost/fill_area/fill"] .native-ui-image');
    if (!fillImg || !source || wholeDp == null || isMaxCost || dpFraction > 0 || sawFractionRef.current || reducedMotion() || typeof fillImg.animate !== 'function') {
      return undefined;
    }
    const anim = fillImg.animate(
      [
        { clipPath: 'inset(0 100% 0 0)' },
        { clipPath: 'inset(0 0% 0 0)' },
      ],
      { duration: 1000, easing: 'linear', fill: 'forwards' },
    );
    fillAnimRef.current = anim;
    return () => {
      try { anim.cancel(); } catch { /* ignore */ }
      if (fillAnimRef.current === anim) fillAnimRef.current = null;
    };
  }, [wholeDp, isMaxCost, dpFraction, source]);

  const deductSource = useMemo(() => buildDeductSource(source), [source]);
  const deductClip = clips?.battle_cost_deduct_hint || null;

  const bind = useCallback((node) => {
    if (!dpState) return null;
    if (node.name === 'panel_cost') {
      return {
        style: {
          position: 'relative',
          left: 'auto',
          top: 'auto',
          right: 'auto',
          bottom: 'auto',
          translate: 'none',
        },
      };
    }
    if (node.name === 'text_cost') {
      return {
        ...liveNativeText(node, String(dpState.value)),
        style: {
          top: '0',
          height: '62px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '54px',
          lineHeight: 1,
          letterSpacing: '-0.02em',
          textShadow: '0 2px 6px rgba(0, 0, 0, 0.65)',
        },
      };
    }
    if (node.name === 'fill') {
      const fill = dpState.isMax ? 1 : dpState.fraction;
      return {
        fill,
        style: {
          left: '0',
          top: '0',
          right: '0',
          bottom: '0',
          width: '100%',
          height: '100%',
          transform: 'none',
          translate: 'none',
        },
      };
    }
    if (node.name === 'fillMaxCost') {
      return { show: dpState.isMax };
    }
    if (node.name === 'sprite_cost_max_icon') {
      return dpState.isMax ? {
        imageOpacity: 1,
        style: {
          width: '53px',
          height: '30px',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%)',
          translate: 'none',
        },
      } : null;
    }
    return null;
  }, [dpState]);

  if (!dpState) return null;
  if (!source) return fallback;

  return html`<div
    class=${`dpbox dpbox--native${dpState.isMax ? ' is-max' : ''}`}
    data-testid="native-cost-panel"
    title=${t('部署费用（再部署消耗）')}
  >
    <div
      ref=${cardRef}
      class="native-cost__viewport"
      style=${`width:${Math.round(PANEL_W * PANEL_SCALE)}px;height:${Math.round(PANEL_H * PANEL_SCALE)}px`}
    >
      <div
        class="native-cost__stage"
        style=${`width:${PANEL_W}px;height:${PANEL_H}px;transform:scale(${PANEL_SCALE})`}
      >
        <${NativeNode} node=${source} m=${m} bind=${bind} root=${true} />
        ${hints.map((item) => html`<${DeductHintFx}
          key=${item.id}
          item=${item}
          source=${deductSource}
          clip=${deductClip}
          onDone=${removeHint}
        />`)}
      </div>
    </div>
  </div>`;
}
