// public/js/ui/nativeBandSkill.js — 1:1 port of Arknights Stronghold Protocol strategy HUD
// (`autochess_skill_panel` + `autochess_skill_view` + `autochess_skill_drag_widget` + `autochess_hud_skill_detail_dialog`).
import { useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { BandIcon, RichText } from './gameComponents.js';
import { useNativeUi, useNativeClips, useNativeScale, nativeFind, NativeShopPrice } from './nativeAutocheUi.js';
import {
  commandStatus,
  commandText,
  shopSlotCommandCards,
  shopSlotIndexAt,
} from './bandCommand.js';
import { actions } from './gameActions.js';
import { toast } from './toasts.js';
import { data, localAsset } from '../data.js';
import { t, N_ } from '../../../shared/i18n.js';
import { GEO, PHASE } from '../../../shared/constants.js';
import { toLogicalPoint, toLogicalRect } from './viewportScale.js';

const STYLE = { color: 0x7fffc9, fill: 0.24, line: 2, group: 'command' };
const HOVER = { color: 0xff9a3c, fill: 0.42, line: 3, group: 'command-hover' };

const DEFAULT_BORDERS = {
  bg_skill_detail: [33, 36, 36, 36],
  bg_skill_bottom: [16, 0, 16, 0],
  bg_skill_counter: [16, 0, 16, 0],
  drag_tip: [44, 0, 44, 0],
  line_main: [33, 0, 0, 0],
  outlight_line: [35, 0, 0, 0],
};

const DRAG_TIP_TEXTS = {
  AUTO_CHESS_BANDSKILL_TIPS_OPEARTOR_BATTLE: N_('拖至<@ba.kw>战场或整备区</>的干员处释放'),
  AUTO_CHESS_BANDSKILL_TIPS_OPEARTOR_SHOP: N_('拖至<@ba.kw>商店</>中的干员处释放'),
  AUTO_CHESS_BANDSKILL_TIPS_BATTLEFIELD: N_('拖至<@ba.kw>战场</>中的地块处释放'),
  AUTO_CHESS_BANDSKILL_TIPS_EQUIP_SHOP: N_('拖至<@ba.kw>商店</>中的装备处释放'),
};

/** Resolve official rich-text drag tip prompt from command.targetTip / command.targetType. */
export function resolveDragTipText(command) {
  const tipKey = command?.targetTip;
  if (tipKey && DRAG_TIP_TEXTS[tipKey]) return t(DRAG_TIP_TEXTS[tipKey]);
  if (command?.targetType === 'COMMON_CHESS') return t(DRAG_TIP_TEXTS.AUTO_CHESS_BANDSKILL_TIPS_OPEARTOR_BATTLE);
  if (command?.targetType === 'SHOP_SLOT') return t(DRAG_TIP_TEXTS.AUTO_CHESS_BANDSKILL_TIPS_OPEARTOR_SHOP);
  if (command?.targetType === 'MAP_TILE') return t(DRAG_TIP_TEXTS.AUTO_CHESS_BANDSKILL_TIPS_BATTLEFIELD);
  return t('拖动指令到高亮目标');
}

/** Exact sprite lookup from layouts.json by prefab node path, name prefix, or local ui/battle fallback. */
function spriteUrl(manifest, layoutName, suffix, prefix) {
  if (manifest?.sprites) {
    if (layoutName && suffix) {
      const node = nativeFind(manifest.layouts?.[layoutName], suffix);
      const key = node?.image?.key;
      if (key && manifest.sprites[key]?.url) return manifest.sprites[key].url;
    }
    if (prefix) {
      const hit = Object.keys(manifest.sprites).find((k) => k === prefix || k.startsWith(prefix + '_'));
      if (hit && manifest.sprites[hit]?.url) return manifest.sprites[hit].url;
    }
  }
  return prefix ? (localAsset('ui/battle', prefix) || null) : null;
}

/** Nine-slice CSS border-image metadata from sprite metadata or local ui/battle fallback. */
function sliceMeta(manifest, layoutName, suffix, prefix) {
  if (manifest?.sprites) {
    let key = null;
    if (layoutName && suffix) {
      const node = nativeFind(manifest.layouts?.[layoutName], suffix);
      key = node?.image?.key || null;
    }
    if (!key && prefix) {
      key = Object.keys(manifest.sprites).find((k) => k === prefix || k.startsWith(prefix + '_')) || null;
    }
    if (key && manifest.sprites[key]?.url) return manifest.sprites[key];
  }
  if (prefix) {
    const url = localAsset('ui/battle', prefix);
    if (url) return { url, border: DEFAULT_BORDERS[prefix] || [0, 0, 0, 0] };
  }
  return null;
}

/** Convert Unity [left, bottom, right, top] border to CSS border-image style scaled by --nbs-s. */
export function nineSliceStyle(meta, fallbackBorder = [0, 0, 0, 0]) {
  if (!meta?.url) return undefined;
  let [l, b, r, top] = Array.isArray(meta.border) && meta.border.length === 4 ? meta.border : fallbackBorder;
  const w = Array.isArray(meta.size) ? Number(meta.size[0]) : 0;
  const h = Array.isArray(meta.size) ? Number(meta.size[1]) : 0;
  // Unity outlight_line uses right border 256 > texture width 200 to mean "stretch everything right of left cap".
  if (w > 0 && l + r >= w) r = 0;
  if (h > 0 && top + b >= h) b = 0;
  return {
    borderImageSource: `url("${meta.url}")`,
    borderImageSlice: `${top} ${r} ${b} ${l} fill`,
    borderImageWidth: `calc(${top}px * var(--nbs-s)) calc(${r}px * var(--nbs-s)) calc(${b}px * var(--nbs-s)) calc(${l}px * var(--nbs-s))`,
    borderImageRepeat: 'stretch',
  };
}

function inside(x, y, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = poly[i], [c, d] = poly[j];
    if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) hit = !hit;
  }
  return hit;
}

/** Derive display state for `autochess_skill_view` (active / passive / invalid). */
export function resolveBandSkillState({ band, command, editable }) {
  if (!band) return null;
  if (!command) {
    return {
      variant: 'passive',
      locked: false,
      cooldown: 0,
      usesLeft: null,
      cost: 0,
      active: false,
      usable: false,
      noTarget: true,
      counterKind: null,
      counterText: '',
    };
  }
  const locked = command.reason === 'locked';
  const isActive = command.type === 'ACTIVE';
  const cooldown = Number(command.cooldown) > 0 ? Number(command.cooldown) : 0;
  const usesLeft = command.usesLeft != null && Number.isFinite(Number(command.usesLeft)) ? Number(command.usesLeft) : null;
  const usable = !!(editable && isActive && command.usable && !locked && cooldown <= 0);
  const variant = locked ? 'invalid' : !isActive ? 'passive' : usable ? 'active' : 'invalid';
  let counterKind = null;
  let counterText = '';
  if (locked) {
    counterKind = 'lock';
    const [n] = command.unlockParam || [];
    counterText = command.unlockType === 'band_skill_load_by_round' && n != null ? `${n}` : '';
  } else if (cooldown > 0) {
    counterKind = 'cooldown';
    counterText = `${cooldown}`;
  } else if (usesLeft != null) {
    counterKind = 'uses';
    counterText = `${usesLeft}`;
  }
  return {
    variant,
    locked,
    cooldown,
    usesLeft,
    cost: Number(command.currentCost) > 0 ? Number(command.currentCost) : 0,
    active: isActive,
    usable,
    noTarget: command.targetType === 'NO_TARGET',
    counterKind,
    counterText,
  };
}

/** Compute drag arrow transform from anchor point (sx, sy) to target point (tx, ty). */
export function dragArrowGeometry(sx, sy, tx, ty, minLen = 75) {
  const dx = tx - sx;
  const dy = ty - sy;
  const len = Math.max(minLen, Math.hypot(dx, dy));
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
  return { x: sx, y: sy, len, deg };
}

/** Build the 4-way `#0fd165` triangle burst particles (`uifx_activate_burst`). */
const BURST_TRIS = [
  { id: 'up_a', angle: -90, dist: 58, delay: 0 },
  { id: 'up_b', angle: -65, dist: 46, delay: 40 },
  { id: 'down_a', angle: 90, dist: 58, delay: 0 },
  { id: 'down_b', angle: 115, dist: 46, delay: 40 },
  { id: 'left_a', angle: 180, dist: 54, delay: 20 },
  { id: 'right_a', angle: 0, dist: 54, delay: 20 },
];

/**
 * 1:1 native strategy HUD (`autochess_skill_panel`).
 * Switches between prep anchor `(1,1)` `(0,-215)` and battle anchor `(1,0)` `(0,180)`.
 */
export function NativeBandSkill({
  bandId,
  command = null,
  priv = null,
  view = null,
  phase = PHASE.PREP,
  editable = false,
  isCombat = false,
  bossPhase = false,
}) {
  const manifest = useNativeUi();
  useNativeClips();
  const scale = useNativeScale();

  const [detailOpen, setDetailOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragState, setDragState] = useState(null); // { from, to, hit }
  const [unlockTick, setUnlockTick] = useState(0);
  const [activateTick, setActivateTick] = useState(0);

  const pendingRef = useRef(false);
  const pointerRef = useRef(null);
  const hoverTargetRef = useRef(null);
  const hoverCardsRef = useRef([]);
  const rafRef = useRef(null);
  const atRef = useRef(null);
  const fromRef = useRef({ x: 0, y: 0 });
  const prevLockedRef = useRef(null);
  const rootRef = useRef(null);

  const band = bandId ? data.lookup('bands', bandId) : null;
  const info = useMemo(() => resolveBandSkillState({ band, command, editable }), [band, command, editable]);

  // Play `autochess_battle_skill_unlock` (1.517s) when transitioning from locked -> unlocked.
  useEffect(() => {
    const locked = !!info?.locked;
    if (prevLockedRef.current === true && !locked) {
      setUnlockTick((v) => v + 1);
    }
    prevLockedRef.current = locked;
  }, [info?.locked, bandId]);

  useEffect(() => {
    if (!unlockTick) return;
    const id = setTimeout(() => setUnlockTick(0), 1520);
    return () => clearTimeout(id);
  }, [unlockTick]);

  useEffect(() => {
    if (!activateTick) return;
    const id = setTimeout(() => setActivateTick(0), 1020);
    return () => clearTimeout(id);
  }, [activateTick]);

  // Close detail popover on Escape or outside pointer press.
  useEffect(() => {
    if (!detailOpen) return;
    const onKey = (e) => { if (e.key === 'Escape') setDetailOpen(false); };
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setDetailOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [detailOpen]);

  // Collect valid tiles for highlighting during drag.
  const targetTiles = useMemo(() => {
    if (!command?.targets) return [];
    return command.targets.flatMap((tgt) => {
      if (tgt.row != null) return [[tgt.row, tgt.col]];
      if (tgt.uid == null) return [];
      const board = priv?.board?.find((p) => p.uid === tgt.uid);
      if (board) return [[board.row, board.col]];
      const idx = priv?.hand?.findIndex((p) => p?.uid === tgt.uid);
      return idx >= 0 ? [[GEO.HAND_ROW, idx]] : [];
    });
  }, [command, priv]);

  useEffect(() => {
    if (!dragging || !command) return;
    view?.highlightTiles(targetTiles, STYLE);
    const cards = (command.targets || []).filter((tgt) => tgt.slot != null).flatMap((tgt) => shopSlotCommandCards(tgt.slot));
    cards.forEach((el) => el.classList.add('is-command-target'));
    return () => {
      view?.highlightTiles([], STYLE);
      cards.forEach((el) => el.classList.remove('is-command-target'));
    };
  }, [dragging, command?.effectId, view, targetTiles]);

  const clearHover = () => {
    hoverCardsRef.current.forEach((el) => el.classList.remove('is-command-hover'));
    hoverCardsRef.current = [];
    hoverTargetRef.current = null;
    view?.highlightTiles([], HOVER);
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => () => clearHover(), []);
  useEffect(() => {
    setDragging(false);
    setDragState(null);
    pointerRef.current = null;
    clearHover();
  }, [editable, command?.effectId]);

  if (!band || !info) return null;

  const isPrepAnchor = !isCombat && phase === PHASE.PREP;
  const art = {
    bgBottom: sliceMeta(manifest, 'autochess_skill_view', '/image_bottom', 'bg_skill_bottom'),
    icDetail: spriteUrl(manifest, 'autochess_skill_view', '/image_inspect', 'ic_skill_detail'),
    frameActive: spriteUrl(manifest, 'autochess_skill_view', '/variant_active', 'dc_skill_band_active'),
    framePassive: spriteUrl(manifest, 'autochess_skill_view', '/variant_passive', 'dc_skill_band_passive'),
    frameInvalid: spriteUrl(manifest, 'autochess_skill_view', '/variant_invalid', 'dc_skill_band_locked'),
    bgCounter: sliceMeta(manifest, 'autochess_skill_view', '/image_bkg', 'bg_skill_counter'),
    icLock: spriteUrl(manifest, 'autochess_skill_view', '/part_lock', 'ic_skill_lock'),
    icCooldown: spriteUrl(manifest, 'autochess_skill_view', '/part_cooldown', 'ic_skill_cooldown'),
    coverBack: spriteUrl(manifest, 'autochess_skill_view', '/cover_back', 'refresh_cover_back'),
    refreshCircle: spriteUrl(manifest, 'autochess_skill_view', '/refresh_circle_01', 'refresh_circle'),
    refreshArrow: spriteUrl(manifest, 'autochess_skill_view', '/arrow_01', 'refresh_arrow'),
    triGlow: spriteUrl(manifest, null, null, 'img_fx_glow_trangle_blur'),
    // Drag widget
    glowBack: spriteUrl(manifest, 'autochess_skill_drag_widget', '/glow_back', 'img_uifx_basicglow_01'),
    glowFront: spriteUrl(manifest, 'autochess_skill_drag_widget', '/glow_front', 'img_uifx_basicglow_01'),
    outArrow: spriteUrl(manifest, 'autochess_skill_drag_widget', '/outlight_arrow', 'outlight_arrow'),
    outLine: sliceMeta(manifest, 'autochess_skill_drag_widget', '/outlight_line', 'outlight_line'),
    lineMain: sliceMeta(manifest, 'autochess_skill_drag_widget', '/line_main', 'line_main'),
    lineDots: spriteUrl(manifest, 'autochess_skill_drag_widget', '/dots_tile', 'line_dots'),
    lineDotsAlpha: spriteUrl(manifest, null, null, 'line_dots_alpha') || localAsset('ui/battle', 'line_dots_alpha') || null,
    arrowHead: spriteUrl(manifest, 'autochess_skill_drag_widget', '/arrow_head', 'arrow_head'),
    arrowDec: spriteUrl(manifest, 'autochess_skill_drag_widget', '/dec_01', 'arrow_dec'),
    dragTip: sliceMeta(manifest, 'autochess_skill_drag_widget', '/bg_tip', 'drag_tip'),
    // Detail dialog
    detailBg: sliceMeta(manifest, 'autochess_hud_skill_detail_dialog', '/image_bg', 'bg_skill_detail'),
    scrollBg: spriteUrl(manifest, 'autochess_hud_skill_detail_dialog', '/scrollbar', 'bg_skill_detail_scrollbar'),
    scrollThumb: spriteUrl(manifest, 'autochess_hud_skill_detail_dialog', '/handle', 'dc_skill_detail_scrollbar'),
  };

  const canUse = !!(editable && command && info.active && command.usable && !busy);

  const tileOf = (target) => {
    if (!target) return null;
    if (target.row != null) return [target.row, target.col];
    if (target.uid == null) return null;
    const board = priv?.board?.find((p) => p.uid === target.uid);
    if (board) return [board.row, board.col];
    const idx = priv?.hand?.findIndex((p) => p?.uid === target.uid);
    return idx >= 0 ? [GEO.HAND_ROW, idx] : null;
  };

  const targetAt = (x, y) => {
    if (!command?.targets) return null;
    if (command.targetType === 'SHOP_SLOT') {
      const slot = shopSlotIndexAt(document.elementFromPoint(x, y));
      return slot != null ? command.targets.find((tgt) => tgt.slot === slot) || null : null;
    }
    if (command.targetType === 'COMMON_CHESS') {
      const uid = view?.pieceAtClientPoint(x, y);
      return command.targets.find((tgt) => tgt.uid === (uid?.uid ?? uid)) || null;
    }
    const pt = toLogicalPoint(x, y);
    return command.targets.find((tgt) => {
      const geo = view?.tileScreen(tgt.row, tgt.col);
      return geo?.poly && inside(pt.x, pt.y, geo.poly);
    }) || null;
  };

  const sendCommand = async (target) => {
    if (!command || pendingRef.current) return;
    pendingRef.current = true;
    setBusy(true);
    try {
      const ok = await actions.command(command.effectId, target);
      if (ok) {
        setActivateTick((v) => v + 1);
        toast(t('指令已使用'), 'success');
      }
    } finally {
      pendingRef.current = false;
      setBusy(false);
    }
  };

  const onSlotDown = (e) => {
    if (!command || !info.active || info.noTarget || e.button !== 0) return;
    e.stopPropagation();
    if (!canUse) {
      toast(command.reason ? commandStatus(command) : t('当前阶段无法进行该操作'), 'warn');
      return;
    }
    e.preventDefault();
    setDetailOpen(false);
    pointerRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = toLogicalRect(e.currentTarget);
    const from = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    fromRef.current = from;
    const to = toLogicalPoint(e.clientX, e.clientY);
    setDragging(true);
    setDragState({ from, to, hit: false });
  };

  const onSlotMove = (e) => {
    if (pointerRef.current !== e.pointerId || !dragging) return;
    atRef.current = { x: e.clientX, y: e.clientY };
    if (rafRef.current != null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const at = atRef.current;
      if (!at) return;
      const tgt = targetAt(at.x, at.y);
      if (hoverTargetRef.current !== tgt) {
        hoverTargetRef.current = tgt;
        const tile = tileOf(tgt);
        view?.highlightTiles(tile ? [tile] : [], HOVER);
        hoverCardsRef.current.forEach((el) => el.classList.remove('is-command-hover'));
        hoverCardsRef.current = tgt?.slot != null ? shopSlotCommandCards(tgt.slot) : [];
        hoverCardsRef.current.forEach((el) => el.classList.add('is-command-hover'));
      }
      setDragState({ from: fromRef.current, to: toLogicalPoint(at.x, at.y), hit: !!tgt });
    });
  };

  const onSlotUp = (e) => {
    if (pointerRef.current !== e.pointerId) return;
    e.stopPropagation();
    pointerRef.current = null;
    setDragging(false);
    setDragState(null);
    clearHover();
    if (!canUse) return;
    const tgt = targetAt(e.clientX, e.clientY);
    if (tgt) void sendCommand(tgt);
    else toast(t('请拖到高亮的有效目标'), 'warn');
  };

  const onSlotCancel = () => {
    pointerRef.current = null;
    setDragging(false);
    setDragState(null);
    clearHover();
  };

  const onSlotClick = (e) => {
    e.stopPropagation();
    if (command && info.active && info.noTarget) {
      if (canUse) void sendCommand({});
      else toast(command.reason ? commandStatus(command) : t('当前阶段无法进行该操作'), 'warn');
      return;
    }
    if (!command || !info.active) setDetailOpen((v) => !v);
  };

  const statusLabel = command ? commandStatus(command) : t('被动效果');
  const descText = command ? commandText(command) : (band.descRaw || band.desc || '');

  const panelScale = Math.max(0.65, Math.min(1.25, scale));
  const bgBottomStyle = nineSliceStyle(art.bgBottom, DEFAULT_BORDERS.bg_skill_bottom);
  const bgCounterStyle = nineSliceStyle(art.bgCounter, DEFAULT_BORDERS.bg_skill_counter);
  const detailBgStyle = nineSliceStyle(art.detailBg, DEFAULT_BORDERS.bg_skill_detail);
  const dragTipStyle = nineSliceStyle(art.dragTip, DEFAULT_BORDERS.drag_tip);
  const outLineStyle = nineSliceStyle(art.outLine, DEFAULT_BORDERS.outlight_line);
  const lineMainStyle = nineSliceStyle(art.lineMain, DEFAULT_BORDERS.line_main);
  const tipText = resolveDragTipText(command);
  const glowBackStyle = art.glowBack
    ? { maskImage: `url("${art.glowBack}")`, WebkitMaskImage: `url("${art.glowBack}")` }
    : undefined;
  const glowFrontStyle = art.glowFront
    ? { maskImage: `url("${art.glowFront}")`, WebkitMaskImage: `url("${art.glowFront}")` }
    : undefined;
  const dotsMaskStyle = art.lineDotsAlpha
    ? { maskImage: `url("${art.lineDotsAlpha}")`, WebkitMaskImage: `url("${art.lineDotsAlpha}")` }
    : undefined;

  const arrowGeom = dragState ? dragArrowGeometry(dragState.from.x, dragState.from.y, dragState.to.x, dragState.to.y, 75 * panelScale) : null;

  return html`<div
    ref=${rootRef}
    class=${`native-band-skill ${isPrepAnchor ? 'is-prep' : 'is-battle'} ${bossPhase ? 'is-boss' : ''} variant-${info.variant} ${dragging ? 'is-dragging' : ''}`}
    style=${`--nbs-s:${panelScale.toFixed(4)};`}
    data-testid="native-band-skill"
    data-variant=${info.variant}
    data-phase-anchor=${isPrepAnchor ? 'prepare' : 'battle'}>

    <div class="nbs-view">
      <div class="nbs-bottom" role="button" tabindex="0"
        aria-expanded=${detailOpen}
        aria-label=${t('查看策略详情')}
        data-testid="band-skill-inspect"
        onClick=${(e) => { e.stopPropagation(); setDetailOpen((v) => !v); }}
        onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetailOpen((v) => !v); } }}>
        ${bgBottomStyle ? html`<span class="nbs-bottom__bg" style=${bgBottomStyle} aria-hidden="true"></span>` : null}
        ${art.icDetail ? html`<img class="nbs-bottom__ico" src=${art.icDetail} alt="" draggable=${false} />` : null}
        <span class="nbs-bottom__label">${t('查看')}</span>
      </div>

      <button type="button"
        class=${`nbs-band ${canUse ? 'is-usable' : ''} ${busy ? 'is-busy' : ''}`}
        data-testid=${command ? 'band-command' : 'band-skill-icon'}
        aria-label=${`${band.name || t('策略')} · ${statusLabel}`}
        aria-disabled=${command && info.active ? !canUse : false}
        aria-busy=${busy}
        onPointerDown=${onSlotDown}
        onPointerMove=${onSlotMove}
        onPointerUp=${onSlotUp}
        onPointerCancel=${onSlotCancel}
        onClick=${onSlotClick}>
        <span class="nbs-band__inner">
          <span class="nbs-band__icon">
            <${BandIcon} bandId=${bandId} size="md" />
          </span>
        </span>
        ${info.variant === 'active' && art.frameActive
          ? html`<img class="nbs-band__frame nbs-band__frame--active" src=${art.frameActive} alt="" draggable=${false} />`
          : null}
        ${info.variant === 'passive' && art.framePassive
          ? html`<img class="nbs-band__frame nbs-band__frame--passive" src=${art.framePassive} alt="" draggable=${false} />`
          : null}
        ${info.variant === 'invalid' && art.frameInvalid
          ? html`<img class="nbs-band__frame nbs-band__frame--invalid" src=${art.frameInvalid} alt="" draggable=${false} />`
          : null}

        ${unlockTick ? html`<span class="nbs-unlock-fx" key=${`unlock-${unlockTick}`} aria-hidden="true">
          ${art.coverBack ? html`<img class="nbs-unlock-fx__cover" src=${art.coverBack} alt="" />` : null}
          <span class="nbs-unlock-fx__ring">
            ${art.refreshCircle ? html`<img class="nbs-unlock-fx__c1" src=${art.refreshCircle} alt="" />` : null}
            ${art.refreshCircle ? html`<img class="nbs-unlock-fx__c2" src=${art.refreshCircle} alt="" />` : null}
            <span class="nbs-unlock-fx__arrows">
              ${art.refreshArrow ? html`<img class="nbs-unlock-fx__a1" src=${art.refreshArrow} alt="" />` : null}
              ${art.refreshArrow ? html`<img class="nbs-unlock-fx__a2" src=${art.refreshArrow} alt="" />` : null}
            </span>
          </span>
          <span class="nbs-unlock-fx__pulse"></span>
        </span>` : null}

        ${activateTick ? html`<span class="nbs-activate-fx" key=${`act-${activateTick}`} aria-hidden="true">
          <span class="nbs-activate-fx__sheet"></span>
          ${BURST_TRIS.map((p) => html`<span class="nbs-activate-fx__tri"
            style=${`--tri-a:${p.angle}deg;--tri-d:${p.dist}px;--tri-delay:${p.delay}ms;`}>
            ${art.triGlow ? html`<img src=${art.triGlow} alt="" />` : null}
          </span>`)}
        </span>` : null}

        ${info.active && info.cost > 0 ? html`<span class="nbs-cost" aria-label=${t('消耗 {n}', { n: info.cost })}>
          <${NativeShopPrice}
            value=${info.cost}
            poor=${Number.isFinite(priv?.funds) && priv.funds < info.cost}
            tone="gold"
            scale=${panelScale * 0.85}
            class="nbs-cost__badge"
          />
        </span>` : null}

        ${info.counterKind ? html`<span class=${`nbs-counter is-${info.counterKind}`}>
          ${bgCounterStyle ? html`<span class="nbs-counter__bg" style=${bgCounterStyle} aria-hidden="true"></span>` : null}
          ${info.counterKind === 'lock' && art.icLock ? html`<img class="nbs-counter__ico" src=${art.icLock} alt="" draggable=${false} />` : null}
          ${info.counterKind === 'cooldown' && art.icCooldown ? html`<img class="nbs-counter__ico" src=${art.icCooldown} alt="" draggable=${false} />` : null}
          ${info.counterText ? html`<b class="nbs-counter__txt num">${info.counterText}</b>` : null}
        </span>` : null}
      </button>
    </div>

    ${detailOpen ? html`<div class=${`nbs-detail${detailBgStyle ? ' has-bg' : ''}`} role="dialog" aria-label=${band.name || t('策略详情')} data-testid="band-skill-detail">
      ${detailBgStyle ? html`<div class="nbs-detail__bg" style=${detailBgStyle} aria-hidden="true"></div>` : null}
      <div class="nbs-detail__scroll"
        style=${art.scrollBg ? `--nbs-scroll-track:url("${art.scrollBg}");--nbs-scroll-thumb:url("${art.scrollThumb || ''}");` : undefined}>
        <div class="nbs-detail__name">${band.name || t('策略')}</div>
        <div class="nbs-detail__bar" aria-hidden="true"></div>
        <div class="nbs-detail__desc">
          <${RichText} as="p" text=${descText} />
        </div>
      </div>
    </div>` : null}

    ${dragging && arrowGeom ? html`<div class=${`nbs-drag nbs-drag-arrow-layer ${dragState.hit ? 'is-hit' : ''}`} aria-hidden="true">
      <div class="nbs-drag__arrow"
        style=${`left:${arrowGeom.x.toFixed(1)}px;top:${arrowGeom.y.toFixed(1)}px;width:${arrowGeom.len.toFixed(1)}px;transform:translate(-100%,-50%) rotate(${arrowGeom.deg.toFixed(2)}deg);`}>
        <span class=${`nbs-drag__glowback${art.glowBack ? ' has-mask' : ''}`} style=${glowBackStyle}></span>
        ${art.outArrow ? html`<img class="nbs-drag__outarrow" src=${art.outArrow} alt="" draggable=${false} />` : null}
        ${outLineStyle ? html`<span class="nbs-drag__outline" style=${outLineStyle}></span>` : null}
        ${lineMainStyle ? html`<span class="nbs-drag__linemain" style=${lineMainStyle}></span>` : null}
        <div class=${`nbs-drag__dots${art.lineDotsAlpha ? ' has-mask' : ''}`} style=${dotsMaskStyle}>
          ${art.lineDots ? html`<div class="nbs-drag__dots-tile" style=${`background-image:url("${art.lineDots}");`}></div>` : null}
        </div>
        <span class=${`nbs-drag__glowfront${art.glowFront ? ' has-mask' : ''}`} style=${glowFrontStyle}></span>
        ${art.arrowHead ? html`<img class="nbs-drag__head" src=${art.arrowHead} alt="" draggable=${false} />` : null}
        <div class="nbs-drag__dec">
          ${art.arrowDec ? html`<img class="nbs-drag__dec1" src=${art.arrowDec} alt="" draggable=${false} />` : null}
          ${art.arrowDec ? html`<img class="nbs-drag__dec2" src=${art.arrowDec} alt="" draggable=${false} />` : null}
        </div>
      </div>
    </div>
    <div class=${`nbs-drag nbs-drag-tip-layer ${dragState.hit ? 'is-hit' : ''}`} aria-hidden="true">
      <div class="nbs-drag__tip">
        ${dragTipStyle ? html`<span class="nbs-drag__tip-bg" style=${dragTipStyle} aria-hidden="true"></span>` : null}
        <${RichText} as="span" class="nbs-drag__tip-text" text=${tipText} />
      </div>
    </div>` : null}
  </div>`;
}
