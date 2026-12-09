// 图 6：拖拽干员/装备至右下角商店出售区（5 态状态机 + 原版 sell_char/equip_view_root 布局与切换动画）。
import { useCallback, useEffect, useMemo, useRef } from '../../../vendor/hooks.module.js';
import { t } from '../../../../shared/i18n.js';
import { html } from '../components.js';
import { NativeNode, useNativeClips, useNativeUi } from '../nativeAutocheUi.js';
import { playNativeClipSequence } from '../nativeVehicleMotion.js';
import { reducedMotion } from '../device.js';
import { toLogicalPoint, toLogicalRect } from '../viewportScale.js';

export const SELL_ZONE_STATES = Object.freeze(['idle', 'dragging', 'hover', 'confirm', 'cancel']);

const CHAR_NORMAL_KEY = 'img_sell_chess_normal_4977289024578148391';
const CHAR_HOVER_KEY = 'img_sell_chess_hover_7185933186480679872';
const EQUIP_NORMAL_KEY = 'img_sell_equip_normal_-1702687156424747287';
const EQUIP_HOVER_KEY = 'img_sell_equip_hover_8681652621856680173';

/**
 * 5 态拖拽出售状态机转移函数（idle / dragging / hover / confirm / cancel）。
 * @param {'idle'|'dragging'|'hover'|'confirm'|'cancel'} state
 * @param {'dragStart'|'enter'|'leave'|'confirm'|'cancel'|'finish'|'reset'} event
 */
export function nextSellZoneState(state, event) {
  switch (event) {
    case 'reset':
      return 'idle';
    case 'dragStart':
      return 'dragging';
    case 'enter':
      return state === 'dragging' || state === 'hover' ? 'hover' : state;
    case 'leave':
      return state === 'hover' || state === 'dragging' ? 'dragging' : state;
    case 'confirm':
      return state === 'hover' || state === 'dragging' ? 'confirm' : state;
    case 'cancel':
      return state === 'dragging' || state === 'hover' ? 'cancel' : 'idle';
    case 'finish':
      return state === 'confirm' || state === 'cancel' ? 'idle' : state;
    default:
      return SELL_ZONE_STATES.includes(state) ? state : 'idle';
  }
}

/**
 * 经 viewportScale 统一逻辑坐标系判定指针是否落在出售区域内。
 * @param {Element | { left: number, top: number, right?: number, bottom?: number, width: number, height: number } | null | undefined} elOrRect
 * @param {number} clientX
 * @param {number} clientY
 */
export function isPointInSellZone(elOrRect, clientX, clientY) {
  if (!elOrRect || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return false;
  const rect = toLogicalRect(elOrRect);
  if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
  const pt = toLogicalPoint(clientX, clientY);
  return pt.x >= rect.left && pt.x <= rect.right && pt.y >= rect.top && pt.y <= rect.bottom;
}

function patchSellTree(node, normalKey, hoverKey) {
  if (!node) return null;
  let image = node.image;
  if (node.name === 'img_bg_normal' && image && !image.key) {
    image = { ...image, key: normalKey };
  } else if (node.name === 'img_bg_hover' && image && !image.key) {
    image = { ...image, key: hoverKey };
  }
  const children = Array.isArray(node.children)
    ? node.children.map((c) => patchSellTree(c, normalKey, hoverKey))
    : [];
  const active = node.path === '/sell_char_view_root' || node.path === '/sell_equip_view_root'
    ? true
    : node.active;
  return { ...node, active, image, children };
}

function clipActiveDuration(clip) {
  if (!clip) return 0;
  let maxT = 0;
  for (const list of [clip.m_FloatCurves, clip.m_ScaleCurves, clip.m_RotationCurves, clip.m_PositionCurves]) {
    for (const c of list || []) {
      const keys = c?.curve?.m_Curve || [];
      for (const k of keys) {
        if (Number.isFinite(k.time) && k.time > maxT) maxT = k.time;
      }
    }
  }
  return maxT > 0 ? maxT : (clip.m_MuscleClip?.m_StopTime || 0.167);
}

function trimClipDuration(clip) {
  if (!clip) return null;
  const dur = clipActiveDuration(clip);
  return {
    ...clip,
    m_MuscleClip: { ...(clip.m_MuscleClip || {}), m_StopTime: dur },
  };
}

export function ShopSellZone({ dragSell, funds = 0, zoneRef = null }) {
  const m = useNativeUi();
  const clips = useNativeClips();
  const stageRef = useRef(null);
  const viewRootElRef = useRef(null);
  const prevStateRef = useRef('idle');
  const switchCtrlRef = useRef(null);

  const state = dragSell?.state || 'idle';
  const active = state !== 'idle';
  const isItem = dragSell?.kind === 'item';
  const sellable = isItem ? !!dragSell?.sellable : true;
  const price = dragSell?.price ?? null;

  const rootLayoutKey = isItem ? 'sell_equip_view_root' : 'sell_char_view_root';
  const rootPath = `/${rootLayoutKey}`;
  const rawSource = m?.layouts?.[rootLayoutKey] || null;

  const source = useMemo(() => {
    if (!rawSource) return null;
    return isItem
      ? patchSellTree(rawSource, EQUIP_NORMAL_KEY, EQUIP_HOVER_KEY)
      : patchSellTree(rawSource, CHAR_NORMAL_KEY, CHAR_HOVER_KEY);
  }, [rawSource, isItem]);

  const switchClip = useMemo(() => {
    const raw = clips?.[isItem ? 'shop_sell_equip_switch_anim' : 'shop_sell_char_switch_anim'] || null;
    return trimClipDuration(raw);
  }, [clips, isItem]);

  const assignZoneRef = useCallback((el) => {
    viewRootElRef.current = el;
    if (el) el.setAttribute('data-sell-zone', '1');
    if (typeof zoneRef === 'function') zoneRef(el);
    else if (zoneRef && typeof zoneRef === 'object') zoneRef.current = el;
  }, [zoneRef]);

  useEffect(() => {
    if (!active) {
      switchCtrlRef.current?.destroy();
      switchCtrlRef.current = null;
      prevStateRef.current = 'idle';
    }
    return () => {
      switchCtrlRef.current?.destroy();
      switchCtrlRef.current = null;
    };
  }, [active]);

  // 入场（dragging）、确认（confirm）与取消（cancel）的 WAAPI 状态动效。
  useEffect(() => {
    const stage = stageRef.current;
    const prev = prevStateRef.current;
    if (!active || !stage || !stage.animate) {
      return undefined;
    }
    const reduced = reducedMotion();
    let anim = null;
    if (state === 'dragging' && prev === 'idle') {
      anim = reduced ? null : stage.animate(
        [
          { opacity: 0, transform: 'translateY(14px) scale(0.92)' },
          { opacity: 1, transform: 'translateY(0px) scale(1)' },
        ],
        { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
      );
    } else if (state === 'confirm') {
      anim = reduced ? null : stage.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 1, transform: 'scale(1.06)', offset: 0.45 },
          { opacity: 0, transform: 'scale(0.92)' },
        ],
        { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
      );
    } else if (state === 'cancel') {
      anim = reduced ? null : stage.animate(
        [
          { opacity: 1, transform: 'translateY(0px)' },
          { opacity: 0, transform: 'translateY(10px)' },
        ],
        { duration: 140, easing: 'ease-out', fill: 'forwards' },
      );
    }
    return () => {
      try { anim?.cancel(); } catch { /* ignore */ }
    };
  }, [active, state]);

  // dragging <-> hover 原版切换动画（shop_sell_char_switch_anim / shop_sell_equip_switch_anim）。
  useEffect(() => {
    const stage = stageRef.current;
    const prev = prevStateRef.current;
    prevStateRef.current = state;
    if (!active || !stage || !source || !switchClip) return undefined;

    if (state !== 'hover' && !(state === 'dragging' && prev === 'hover')) return undefined;
    switchCtrlRef.current?.destroy();
    const direction = state === 'hover' ? 'normal' : 'reverse';
    switchCtrlRef.current = playNativeClipSequence(
      stage,
      source,
      [{ clip: switchClip, root: rootPath, fill: 'forwards', iterations: 1, direction }],
      rootPath,
      { reduced: reducedMotion() },
    );
    return undefined;
  }, [active, state, source, switchClip, rootPath]);

  const bind = useCallback((node) => {
    if (node.name === 'shadow') {
      return { show: false };
    }
    if (node.name === 'view_root') {
      return {
        ref: assignZoneRef,
        testid: 'shop-sell-zone',
        pointerEvents: 'auto',
        class: `shop-sell-zone__card is-${state}`,
      };
    }
    if (node.name === 'text_caption_normal') {
      return {
        text: sellable ? t('拖拽至此出售') : t('拖拽至此销毁'),
      };
    }
    if (node.name === 'text_caption_hover') {
      return {
        text: sellable ? t('松手出售') : t('松手销毁'),
        style: state === 'dragging' ? { opacity: 0 } : undefined,
      };
    }
    if (node.name === 'text_price') {
      return {
        text: price != null ? `+${price}` : '',
        style: { fontWeight: 800 },
      };
    }
    if (node.name === 'coin_num') {
      return { text: String(Number(funds) || 0) };
    }
    return null;
  }, [assignZoneRef, state, sellable, price, funds]);

  if (!active) return null;

  return html`<div
    class=${`shop-sell-zone is-${state}${isItem ? ' is-item' : ' is-char'}`}
    data-sell-state=${state}
    aria-live="polite"
  >
    <div ref=${stageRef} class="shop-sell-zone__stage">
      ${source
        ? html`<${NativeNode} node=${source} m=${m} bind=${bind} root=${true} />`
        : html`<div ref=${assignZoneRef} class="shop-sell-zone__fallback" data-sell-zone="1" data-testid="shop-sell-zone">
            <b>${state === 'hover' ? (sellable ? t('松手出售') : t('松手销毁')) : (sellable ? t('拖拽至此出售') : t('拖拽至此销毁'))}</b>
            ${sellable && price != null ? html`<span class="num">+${price}</span>` : null}
          </div>`}
      ${isItem && sellable && price != null
        ? html`<div class="shop-sell-zone__equip-price num" aria-hidden="true">+${price}</div>`
        : null}
    </div>
  </div>`;
}
