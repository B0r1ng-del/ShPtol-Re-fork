// Native battle prompt host, broadcast strip, life-lost toast, and non-skippable ending board renderer.
import { useCallback, useEffect, useMemo, useRef, useState } from '../../../vendor/hooks.module.js';
import { PHASE } from '../../../../shared/constants.js';
import { t } from '../../../../shared/i18n.js';
import { audio } from '../../audio.js';
import { html } from '../components.js';
import { Img, PlayerAvatar, RichText } from '../gameComponents.js';
import { enemyIconUrl } from '../assetUrls.js';
import { reducedMotion } from '../device.js';
import { playNativeClipSequence } from '../nativeVehicleMotion.js';
import {
  NativeClipStage,
  NativeNode,
  altArtSprite,
  liveNativeText,
  loadNativeClips,
  preloadNativeAutocheUi,
  rgba,
  useNativeUi,
  useNativeClips,
  useNativeViewport,
} from '../nativeAutocheUi.js';
import { NativeNumber } from '../nativeNumber.js';
import {
  deriveBossPrepare,
  deriveDeadBubble,
  deriveRoundGoal,
  deriveRoundResult,
  deriveRoundStart,
  deriveSelfTurn,
  deriveTickerEvents,
  deriveUnitePrompt,
} from '../adapters/dynamicUiAdapter.js';
import { createPromptQueue } from './promptQueue.js';
import { setBannerBlocking } from './bannerLock.js';

const ENDING_HOLD_MS = 300;
const ROUND_START_OUT_DELAY_MS = 2067;
const MULTI_BOSS_STEP2_DELAY_MS = 1267;
const MULTI_BOSS_OUT_DELAY_MS = 2884;

const HUD_LOSE_HP_HIDE = new Set([
  'btn_check_player',
  'btn_check_enemy',
  'root_bg',
  'root_frame',
  'root_round',
  'group_mid_screen',
  'icon',
  'text_hp',
]);

function resolveBossIcon(gd, bossId) {
  if (!bossId || !gd) return null;
  const rec = typeof gd.boss === 'function' ? gd.boss(bossId) : null;
  const enemyKey = rec?.enemyKey || rec?.handbookId || (typeof bossId === 'string' && bossId.startsWith('enemy_') ? bossId : null);
  return enemyKey ? enemyIconUrl(gd.m, enemyKey) : null;
}

/**
 * Resolve ordered Unity AnimationClip steps for a prompt model.
 * @param {object|null} item
 */
export function stepsForPrompt(item) {
  if (!item) return [];
  switch (item.type) {
    case 'GAME_START':
      return [{ clip: item.clip || 'game_start_dialog_show', delay: 0, iterations: 1, fill: 'forwards', root: item.clipRoot || '/game_start/container' }];
    case 'ROUND_START':
      return [
        { clip: item.clip || 'round_start_dialog_in', delay: 0, iterations: 1, fill: 'forwards', root: item.clipRoot || '/round_start_dialog/container' },
        { clip: item.emojiClip || 'round_start_dialog_emoji_loop', delay: 0, iterations: Infinity, fill: 'none', root: item.emojiRoot || '/round_start_dialog/container/panel_left/emoji' },
        { clip: item.outClip || 'round_start_dialog_out', delay: ROUND_START_OUT_DELAY_MS, iterations: 1, fill: 'forwards', root: item.clipRoot || '/round_start_dialog/container' },
      ];
    case 'ROUND_RESULT': {
      const steps = [{ clip: item.clip, delay: 0, iterations: 1, fill: 'forwards', root: item.clipRoot }];
      if (item.emojiClip && item.emojiRoot) {
        steps.push({ clip: item.emojiClip, delay: 0, iterations: Infinity, fill: 'none', root: item.emojiRoot });
      }
      return steps;
    }
    case 'UNITE':
      return [
        { clip: item.clip || 'help_battle_dialog', delay: 0, iterations: 1, fill: 'forwards', root: item.clipRoot || '/help_battle_dialog/container' },
        { clip: item.emojiClip || 'help_battle_dialog_emoji_loop', delay: 0, iterations: Infinity, fill: 'none', root: item.emojiRoot || '/help_battle_dialog/container/panel_left/emoji' },
      ];
    case 'SELF_TURN':
      return [{ clip: item.clip || 'panel_your_turn_show', delay: 0, iterations: 1, fill: 'forwards', root: item.clipRoot || '/effect_choose_self_select' }];
    case 'BOSS_PREPARE':
      if (item.kind === 'multi_boss') {
        return [
          { clip: 'panel_team_boss_start_in_01', delay: 0, iterations: 1, fill: 'forwards', root: '/multi_boss_prepare_dialog' },
          { clip: 'panel_team_boss_start_in_02', delay: MULTI_BOSS_STEP2_DELAY_MS, iterations: 1, fill: 'forwards', root: '/multi_boss_prepare_dialog' },
          { clip: 'panel_team_boss_start_out', delay: MULTI_BOSS_OUT_DELAY_MS, iterations: 1, fill: 'forwards', root: '/multi_boss_prepare_dialog' },
        ];
      }
      return [{ clip: 'panel_single_boss_start_in', delay: 0, iterations: 1, fill: 'forwards', root: '/single_boss_prepare_dialog' }];
    case 'HIDDEN_BOSS':
      return [{ clip: item.clip || 'panel_boss_sp_start_in', delay: 0, iterations: 1, fill: 'forwards', root: item.clipRoot || '/hidden_boss_prepare_dialog' }];
    case 'ENDING':
      return [{ clip: item.clip, delay: 0, iterations: 1, fill: 'forwards', root: item.clipRoot }];
    default:
      return item.clip ? [{ clip: item.clip, delay: 0, iterations: 1, fill: 'forwards', root: item.clipRoot }] : [];
  }
}

function MultiBossPlayerSlot({ player, isSelf }) {
  const m = useNativeUi();
  const source = m?.layouts?.boss_prepare_player_item;
  const clip = useNativeClips()?.panel_team_boss_player_show;
  const host = useRef(null);
  useEffect(() => {
    if (!clip || !source || !host.current) return;
    // Run the player slot's own clip as the transfer reaches the first line key.
    const playback = playNativeClipSequence(host.current, source,
      [{ clip, delay: 633, fill: 'forwards' }], source.path, { reduced: reducedMotion() });
    return () => playback.cancel();
  }, [source, clip]);
  if (!source || !player) return null;
  const lpText = String(Math.max(0, Math.round(Number(player.lp) || 0)));
  const bind = (n) => {
    if (n.name === 'avatar_container') return { content: html`<${PlayerAvatar} player=${player} self=${isSelf} size="md" />` };
    if (n.name === 'mine') return { show: !!isSelf };
    if (n.name === 'text_blood') return liveNativeText(n, lpText);
    return null;
  };
  return html`<div ref=${host} class="native-boss-player-slot"><${NativeNode} node=${source} m=${m} bind=${bind} root=${true} /></div>`;
}

/**
 * Emulate Unity Text BestFit (`m_BestFit: 1`) inside fixed-width prompt boxes so
 * long localized titles/descriptions never clip at mask boundaries.
 */
function fitPromptText(n, rawText) {
  const text = String(rawText ?? '');
  const base = liveNativeText(n, text);
  const font = n?.text?.font;
  const boxW = Number(n?.rect?.m_SizeDelta?.x) || 0;
  const boxH = Number(n?.rect?.m_SizeDelta?.y) || 0;
  if (!text || boxW <= 0 || font?.m_BestFit !== 1) return base;
  const baseFs = font.m_FontSize || font.m_MaxSize || 18;
  const minFs = Math.max(11, font.m_MinSize || 11);
  let em = 0;
  for (const ch of text) {
    em += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? 1.04 : 0.62;
  }
  if (em * baseFs <= boxW * 0.96) return base;
  if (boxH >= minFs * 2.5 && em * baseFs > boxW * 1.45) {
    const fs = Math.min(baseFs, Math.max(minFs, Math.floor(Math.min((boxW * 1.85) / em, boxH / 2.4))));
    return {
      ...base,
      style: {
        ...(base.style || null),
        fontSize: `${fs}px`,
        lineHeight: 1.15,
        whiteSpace: 'normal',
        wordBreak: 'keep-all',
        overflowWrap: 'anywhere',
      },
    };
  }
  const fs = Math.min(baseFs, Math.max(minFs, Math.floor((boxW * 0.96) / Math.max(1, em))));
  return {
    ...base,
    style: {
      ...(base.style || null),
      fontSize: `${fs}px`,
    },
  };
}

/**
 * Create a NativeNode bind callback for any prompt type.
 * @param {object|null} item
 * @param {{ gd?: object|null, myId?: string|null }} [opts]
 */
export function createPromptBind(item, { gd = null, myId = null, m = null } = {}) {
  if (!item) return () => null;
  const bossIcon = resolveBossIcon(gd, item.bossId);
  const hiddenIcon = resolveBossIcon(gd, item.hiddenBossId || item.bossId);

  return (n) => {
    if (item.type === 'GAME_START') {
      if (n.name === 'panel_back' || n.name === 'tile_mask') return { show: false };
      if (n.name === 'round_tile') return { class: 'native-goal-round-tile', style: { borderRadius: '50%', overflow: 'hidden' } };
      if (n.name === 'round_01') return { class: 'native-goal-ring-cw' };
      if (n.name === 'round_02') return { class: 'native-goal-ring-ccw' };
      if (n.name === 'text_title') return fitPromptText(n, item.title || t('全局作战目标'));
      if (n.name === 'text_goal') return fitPromptText(n, item.goal || '');
      return null;
    }

    if (item.type === 'ROUND_START') {
      if (n.name === 'panel_back' || n.name === 'mask_tile') return { show: false };
      if (n.path.endsWith('/stencil_emoji/book_mask')) return { class: 'native-round-book-mask' };
      if (n.path.endsWith('/stencil_emoji/hand')) {
        const spUrl = n.image?.key && m?.sprites?.[n.image.key] ? altArtSprite(m.sprites[n.image.key])?.url : null;
        return {
          class: 'native-round-report-hand',
          ...(spUrl ? { style: { '--report-hand-mask': `url("${spUrl}")` } } : null),
        };
      }
      if (n.path === '/round_start_dialog/container/panel_round/text_title') return fitPromptText(n, t('回合'));
      if (n.name === 'text_round_before') {
        return {
          show: true,
          content: html`<${NativeNumber} parts=${[String(Math.max(0, (item.round ?? 1) - 1)).padStart(2, '0')]} width=${100} height=${49.19} size=${40} color=${rgba(n.text?.color)} />`,
        };
      }
      if (n.path === '/round_start_dialog/container/panel_round/text_round') {
        return {
          content: html`<${NativeNumber} parts=${[String(item.round ?? 1).padStart(2, '0')]} width=${100} height=${49.19} size=${40} color=${rgba(n.text?.color)} />`,
        };
      }
      if (n.name === 'panel_sources') return item.gain != null && item.gain > 0 ? { show: true } : { show: false };
      if (n.path === '/round_start_dialog/container/panel_sources/glow') return { show: false };
      if (n.name === 'ui_particle') {
        return {
          keepInDom: true,
          content: item.gain != null && item.gain > 0
            ? html`<span class="rsd-gain-fx" aria-hidden="true">
                <i class="rsd-gain-flare"></i>
                ${[0, 1, 2, 3, 4, 5].map((i) => html`<i key=${i} class="rsd-gain-spark" style=${`--i:${i}`}></i>`)}
              </span>`
            : null,
        };
      }
      if (n.path === '/round_start_dialog/container/panel_sources/text_title') return fitPromptText(n, t('获得'));
      if (n.path.includes('/panel_sources/') && (n.name.includes('icon') || n.name.includes('image'))) {
        return { className: 'rsd-gain-coin' };
      }
      if (n.name === 'group_sources') return { className: 'rsd-gain-plus', style: { width: '50px', left: 'calc(50% + 2px)' } };
      if (n.path.endsWith('/group_sources/plus')) return { show: item.gain != null && item.gain > 0 };
      if (n.path.endsWith('/group_sources/text_num')) {
        return {
          content: item.gain != null && item.gain > 0
            ? html`<${NativeNumber} parts=${[String(item.gain)]} width=${50} height=${32.6} size=${28} color=${rgba(n.text?.color)} />`
            : '',
          style: { width: '50px', height: '32.6px', left: 0, top: '-1.85px' },
        };
      }
      if (n.name === 'round_countdown') return item.left != null && item.left > 0 ? { show: true } : { show: false };
      if (n.path === '/round_start_dialog/container/round_countdown/mask/text_round') {
        return fitPromptText(n, item.left != null ? t('剩余 {n} 回合', { n: item.left }) : '');
      }
      return null;
    }

    if (item.type === 'ROUND_RESULT') {
      if (n.name === 'panel_back' || n.name === 'mask_tile') return { show: false };
      if (n.name === 'panel_perfect' || n.name === 'panel_miss') return { show: n.name === item.activePanel };
      if (n.name === 'emoji' && n.path.includes('/panel_left/')) return { style: { overflow: 'hidden' } };
      if (n.name === 'text_title') return fitPromptText(n, item.title || '');
      if (n.name === 'text_desc') return fitPromptText(n, item.desc || '');
      if (n.name === 'text_blood') return item.loss > 0 ? liveNativeText(n, `-${item.loss}`) : { show: false };
      if (n.name === 'blood_icon') return item.loss > 0 ? null : { show: false };
      return null;
    }

    if (item.type === 'UNITE') {
      if (n.name === 'text_title') return fitPromptText(n, item.title || '');
      return null;
    }

    if (item.type === 'SELF_TURN') {
      if (n.path === '/effect_choose_self_select/root_bottom/text') return liveNativeText(n, item.title || '');
      return null;
    }

    if (item.kind === 'multi_boss' || item.type === 'HIDDEN_BOSS' || item.kind === 'lose_all_out') {
      if (n.name === 'bg_blk') return { style: {
        backgroundColor: 'rgba(0,0,0,0.501960814)', inset: '-100%', width: 'auto', height: 'auto',
      } };
      if (n.name === 'bg_mask') {
        // RectMask2D has 52 units of vertical padding and a half-softness ramp on each edge.
        const ramp = item.type === 'HIDDEN_BOSS' ? 58 : 43;
        const end = 52 + ramp;
        return { style: {
          overflow: 'hidden',
          maskImage: `linear-gradient(to right, transparent, black 44px, black calc(100% - 44px), transparent),
            linear-gradient(to bottom, transparent 52px, black ${end}px, black calc(100% - ${end}px), transparent calc(100% - 52px))`,
          maskComposite: 'intersect',
        } };
      }
      if (n.name === 'color' || n.name === 'color_mosaic') return { show: false };
    }
    if (item.type === 'BOSS_PREPARE') {
      if (item.kind === 'multi_boss') {
        if (n.name === 'icon_boss') return { show: false };
        if (n.name === 'icon_boss_add') return { tint: '#ffb324' };
        if (n.name === 'icon_boss_large') return { tint: '#e6612c' };
        if (n.image?.material?.name === 'blood_round_g' || n.image?.material?.name === 'blood_round_add') {
          return { style: { maskImage: 'radial-gradient(closest-side, transparent 89%, black 91%)' } };
        }
        if (/^group_team(?:_0[23])?$/.test(n.name)) return { show: n.name === item.teamGroup };
        const slot = /^panel_mumber_0([1-4])$/.exec(n.name);
        if (slot && n.path.includes(`/${item.teamGroup}/`)) {
          const player = item.players?.[Number(slot[1]) - 1] || null;
          return player
            ? { show: true, content: html`<${MultiBossPlayerSlot} player=${player} isSelf=${player.playerId === myId} />` }
            : { show: false };
        }
        if (n.name === 'text_blood' && n.path.includes('/panel_middle/')) {
          return liveNativeText(n, String(Math.max(0, Math.round(Number(item.teamLp) || 0))));
        }
      }
      if (n.name === 'boss_img') {
        return bossIcon ? { content: html`<${Img} src=${bossIcon} class="native-boss-portrait" />` } : { show: false };
      }
      if (n.name === 'text_title') return fitPromptText(n, item.title || '');
      if (n.name === 'text_desc') return fitPromptText(n, item.desc || '');
      return null;
    }

    if (item.type === 'HIDDEN_BOSS') {
      if (n.name === 'bg' || n.name === 'bg_sp') return { keepInDom: true };
      if (n.name === 'text_desc') return {
        ...fitPromptText(n, t('隐秘核心已解锁')),
        style: { left: '-300px', width: '600px', top: '-65px', justifyContent: 'center' },
      };
      if (n.name === 'text_title') return fitPromptText(n, t('挑战失败不影响最终结算'));
      if (n.name === 'icon_boss_large') {
        return hiddenIcon
          ? { keepInDom: true, content: html`<${Img} src=${hiddenIcon} class="native-boss-portrait" />` }
          : { keepInDom: true };
      }
      if (n.name === 'boss_img_sp') {
        return hiddenIcon ? { content: html`<${Img} src=${hiddenIcon} class="native-boss-portrait" />` } : { show: false };
      }
      return null;
    }

    if (item.type === 'ENDING') {
      if (item.kind === 'lose_all_out' && n.name === 'full_line_mask') return { show: false };
      if (n.name === 'boss_img') {
        return bossIcon ? { content: html`<${Img} src=${bossIcon} class="native-boss-portrait" />` } : { show: false };
      }
      if (n.name === 'boss_img_sp') {
        return hiddenIcon ? { content: html`<${Img} src=${hiddenIcon} class="native-boss-portrait" />` } : { show: false };
      }
      if (n.name === 'text_desc') return fitPromptText(n, item.desc || '');
      return null;
    }

    return null;
  };
}

/**
 * 图 11：与回合失败同步弹出的生命值扣减提示（life_lost_group）。
 */
export function NativeLifeLostToast({ loss, playKey = 'toast' }) {
  const steps = useMemo(() => [
    { clip: 'icon_life_lost', delay: 0, iterations: 1, fill: 'forwards', root: '/life_lost_group/padding/icon_life_lost_person' },
    { clip: 'icon_life_lost_move_down', delay: 667, iterations: 1, fill: 'forwards', root: '/life_lost_group/padding/icon_life_lost_person' },
  ], []);
  const bind = useCallback((n) => {
    if (n.name === 'icon_life_lost_shield') return { show: false };
    if (n.path.includes('/icon_life_lost_person/') && n.name === 'text') return { text: `-${loss}` };
    return null;
  }, [loss]);

  if (!(loss > 0)) return null;

  return html`<div class="native-life-lost-host" data-testid="native-life-lost">
    <${NativeClipStage}
      layoutName="life_lost_group"
      clipRoot="/life_lost_group/padding/icon_life_lost_person"
      inline=${true}
      scale=${1}
      stageWidth=${120}
      stageHeight=${60}
      steps=${steps}
      bind=${bind}
      playKey=${`life:${playKey}:${loss}`}
      className="native-life-lost-stage"
    />
  </div>`;
}

/**
 * 图 11 配套：非侵入式挂载在顶栏同坐标系的受击红光与扣血动效（复用 autochess_hud_panel + hud_lose_hp）。
 */
export function NativeHudLoseHpHook({ lifeLost = null, onDone = null }) {
  const vp = useNativeViewport();
  const loss = Number(lifeLost?.loss) || 0;
  const playKey = lifeLost?.seq ?? lifeLost?.round ?? 0;
  const steps = useMemo(() => [
    { clip: 'hud_lose_hp', delay: 0, iterations: 1, fill: 'forwards', root: '/autochess_hud_panel/player_info_view/group_hud/root_hp' },
  ], []);
  const bind = useCallback((n) => {
    if (HUD_LOSE_HP_HIDE.has(n.name)) return { show: false };
    if (n.name === 'text_lost') return { text: `-${loss}` };
    return null;
  }, [loss]);

  if (!(loss > 0)) return null;
  const scale = (vp.height || 720) / 720;

  return html`<div class="native-hud-lose-hp" data-testid="native-hud-lose-hp" aria-hidden="true">
    <${NativeClipStage}
      layoutName="autochess_hud_panel"
      subPath="/player_info_view"
      clipRoot="/autochess_hud_panel/player_info_view/group_hud/root_hp"
      stageWidth=${800}
      stageHeight=${156}
      scale=${scale}
      stageStyle=${{ top: '0', left: '50%', transform: `translateX(-50%) scale(${scale})`, transformOrigin: '50% 0' }}
      steps=${steps}
      bind=${bind}
      playKey=${`hud-lose-hp:${playKey}:${loss}`}
      onComplete=${onDone}
    />
  </div>`;
}

/**
 * 图 12：顶部原生系统广播条（broadcast_panel + auto_chess_broadcast）。
 */
export function NativeBroadcastStrip({ item, onComplete }) {
  const doneRef = useRef(onComplete);
  doneRef.current = onComplete;
  const steps = useMemo(() => [
    { clip: 'auto_chess_broadcast', delay: 0, iterations: 1, fill: 'forwards', root: '/broadcast_panel/item_container' },
  ], []);
  const bind = useCallback((n) => {
    if (n.name === 'msg_item') return { show: true };
    if (n.name === 'msg_content') {
      return {
        ...liveNativeText(n, ''),
        content: html`<${RichText} text=${item?.text || ''} />`,
      };
    }
    return null;
  }, [item?.id, item?.text]);

  useEffect(() => {
    if (item?.id != null) audio.sfx('broadcast', { volume: 0.5 });
  }, [item?.id]);

  if (!item || !item.text) return null;

  return html`<div class="native-broadcast-host" role="status" aria-live="polite" data-testid="native-broadcast-strip">
    <${NativeClipStage}
      layoutName="broadcast_panel"
      clipRoot="/broadcast_panel/item_container"
      stageWidth=${1280}
      stageHeight=${720}
      steps=${steps}
      bind=${bind}
      playKey=${`broadcast:${item.id}`}
      className="native-broadcast-stage"
      onComplete=${() => doneRef.current?.(item.id)}
    />
  </div>`;
}

/**
 * 原版局内提示与图 16/17 不可跳过结局板主舞台组件。
 */
export function needsTextPrompt(item, manifest, clips) {
  if (!item || !['ROUND_START', 'ROUND_RESULT', 'UNITE'].includes(item.type)) return false;
  const root = manifest?.layouts?.[item.layout];
  const key = item.activePanel || 'container';
  if (manifest && !root?.children?.some?.(n => n?.name === key && n.children?.length)) return true;
  return !!clips && stepsForPrompt(item).some(step => step.iterations !== Infinity && !clips[step.clip]);
}

function TextPrompt({ item, onComplete }) {
  const callback = useRef(onComplete);
  callback.current = onComplete;
  useEffect(() => {
    const timer = setTimeout(() => callback.current?.(), reducedMotion() ? 700 : 1500);
    return () => clearTimeout(timer);
  }, [item.dedupeKey]);
  const title = item.type === 'ROUND_START' ? t('第 {round} 回合', { round: item.round }) : item.title;
  const detail = item.gain > 0 ? t('获得') + ' +' + item.gain
    : item.loss > 0 ? t('生命值减少') + ' −' + item.loss : item.desc;
  return html`<div class="native-prompt-layer" data-prompt-type=${item.type}>
    <div class="battle-text-prompt" role="status"><strong>${title}</strong>${detail && html`<span>${detail}</span>`}</div>
  </div>`;
}

export function NativePromptOverlay({ item, gd = null, myId = null, onComplete, onEvent }) {
  const holdTimerRef = useRef(null);
  const doneRef = useRef(onComplete);
  doneRef.current = onComplete;

  useEffect(() => () => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, [item?.dedupeKey, item?.kind, item?.layout]);

  useEffect(() => {
    let alive = true;
    Promise.all([preloadNativeAutocheUi(), loadNativeClips()]).catch(() => {
      if (alive) doneRef.current?.();
    });
    return () => { alive = false; };
  }, [item?.dedupeKey, item?.kind, item?.layout]);

  const isEnding = item?.type === 'ENDING';
  const nonSkippable = !!item && (isEnding || item.skippable === false);

  useEffect(() => {
    if (!nonSkippable) return undefined;
    const blockKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', blockKey, { capture: true });
    return () => window.removeEventListener('keydown', blockKey, { capture: true });
  }, [nonSkippable]);

  const m = useNativeUi();
  const clips = useNativeClips();
  const steps = useMemo(() => stepsForPrompt(item), [item]);
  const bind = useMemo(() => createPromptBind(item, { gd, myId, m }), [item, gd, myId, m]);

  if (!item || !item.layout) return null;
  if (needsTextPrompt(item, m, clips)) return html`<${TextPrompt} item=${item} onComplete=${onComplete} />`;

  const playKey = item.dedupeKey || `${item.type}:${item.kind || ''}:${item.round || 0}`;
  const handleComplete = () => {
    if (isEnding && !reducedMotion()) {
      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        doneRef.current?.();
      }, ENDING_HOLD_MS);
      return;
    }
    doneRef.current?.();
  };

  return html`<div
    class=${`native-prompt-layer${isEnding ? ' is-ending' : ''}`}
    data-prompt-type=${item.type}
    data-skippable=${nonSkippable ? 'false' : undefined}
    onClick=${nonSkippable ? (e) => e.stopPropagation() : undefined}
    onPointerDown=${nonSkippable ? (e) => e.stopPropagation() : undefined}
  >
    <${NativeClipStage}
      layoutName=${item.layout}
      clipRoot=${item.clipRoot}
      stageWidth=${1280}
      stageHeight=${720}
      steps=${steps}
      bind=${bind}
      playKey=${playKey}
      testId=${isEnding ? 'native-ending-board' : 'native-prompt-overlay'}
      className=${`native-prompt-stage${isEnding ? ' native-prompt-stage--ending' : ''}`}
      style=${nonSkippable ? { pointerEvents: 'auto' } : { pointerEvents: 'none' }}
      dataAttrs=${{
        'data-prompt-type': item.type,
        'data-skippable': nonSkippable ? 'false' : undefined,
        'data-ending-kind': item.kind || undefined,
      }}
      onEvent=${onEvent}
      onComplete=${handleComplete}
    />
  </div>`;
}

/**
 * In-match dynamic UI orchestrator: owns multi-track promptQueue, derives state transitions,
 * syncs left avatar bubbles, top broadcast strip, and center native animations.
 */
export function BattlePromptHost({
  pub,
  priv = null,
  sp = null,
  gd = null,
  myId = null,
  solo = false,
  ticker = null,
  suspended = false,
  onBubblesChange = null,
  onLifeLost = null,
  onCenterIdle = null,
}) {
  const queueRef = useRef(null);
  if (!queueRef.current) queueRef.current = createPromptQueue();

  const [, setTick] = useState(0);
  const preRoundFundsRef = useRef(null);
  const roundStartBaseFundsRef = useRef(null);
  const prevLpRef = useRef(null);
  const settleBaseLpRef = useRef(null);
  const prevAliveRef = useRef(new Map());
  const seenTickerRef = useRef(null);
  const bubbleSeqRef = useRef(0);
  const notifiedLifeLostRef = useRef(null);
  const lastBubbleSigRef = useRef('');
  const bubbleTimersRef = useRef(new Map());

  const bump = useCallback(() => setTick((n) => n + 1), []);

  const syncBubbles = useCallback(() => {
    if (!onBubblesChange) return;
    const snap = queueRef.current.snapshot();
    const parts = [];
    for (const [pid, b] of snap.bubbles) parts.push(`${pid}:${b.id}`);
    const sig = parts.join('|');
    if (sig !== lastBubbleSigRef.current) {
      lastBubbleSigRef.current = sig;
      onBubblesChange(snap.bubbles);
    }
  }, [onBubblesChange]);

  useEffect(() => () => {
    for (const entry of bubbleTimersRef.current.values()) clearTimeout(entry.timer);
    bubbleTimersRef.current.clear();
  }, []);

  useEffect(() => {
    const q = queueRef.current;
    let changed = false;

    if (!pub) {
      q.reset();
      preRoundFundsRef.current = null;
      roundStartBaseFundsRef.current = null;
      prevLpRef.current = null;
      settleBaseLpRef.current = null;
      prevAliveRef.current.clear();
      seenTickerRef.current = null;
      notifiedLifeLostRef.current = null;
      syncBubbles();
      bump();
      return;
    }

    if (q.pruneForPhase(pub.phase, pub.round)) changed = true;

    const goal = deriveRoundGoal(pub, gd);
    if (goal && q.enqueueCenter(goal)) changed = true;

    const boss = deriveBossPrepare(pub);
    if (boss && q.enqueueCenter(boss)) changed = true;

    if (pub.phase === PHASE.ROUND_START) {
      if (roundStartBaseFundsRef.current?.round !== pub.round) {
        const base = preRoundFundsRef.current && preRoundFundsRef.current.round < pub.round
          ? preRoundFundsRef.current.funds
          : null;
        roundStartBaseFundsRef.current = { round: pub.round, base };
      }
      const roundStart = deriveRoundStart(pub, priv, roundStartBaseFundsRef.current.base, gd);
      if (!boss && roundStart) {
        if (q.enqueueCenter(roundStart)) {
          changed = true;
        } else if (roundStart.gain > 0) {
          const curSnap = q.snapshot();
          const pending = [curSnap.center, ...curSnap.centerQueue].find((it) => it && it.dedupeKey === roundStart.dedupeKey);
          if (pending && !(pending.gain > 0) && q.patchCenter(roundStart.dedupeKey, { gain: roundStart.gain })) {
            changed = true;
          }
        }
      }
    } else {
      // R1 funds: on the prep after round 1 the round-start banner is long gone, so its +4 is patched into the
      // centre prompt that already scrolled past (patchCenter is immutable, so the queue is not mutated in place).
      const rawFunds = priv?.funds ?? priv?.shop?.funds;
      const curFunds = rawFunds !== null && rawFunds !== undefined && Number.isFinite(Number(rawFunds)) ? Number(rawFunds) : null;
      if (pub.round === 1 && curFunds != null && curFunds > 0) {
        const curSnap = q.snapshot();
        const r1 = [curSnap.center, ...curSnap.centerQueue].find((it) => it && it.dedupeKey === 'round_start:1');
        if (r1 && !(r1.gain > 0) && q.patchCenter('round_start:1', { gain: Math.round(curFunds) })) {
          changed = true;
        }
      }
      roundStartBaseFundsRef.current = null;
    }

    const unite = deriveUnitePrompt(pub, myId);
    if (unite && q.enqueueCenter(unite)) changed = true;

    const curMe = Array.isArray(pub.players) ? pub.players.find((p) => p && p.playerId === myId) : null;
    const curLp = Number.isFinite(priv?.lp) ? priv.lp : (Number.isFinite(curMe?.lp) ? curMe.lp : null);
    const inPreCombat = pub.phase === PHASE.ROUND_START || pub.phase === PHASE.SP_DRAFT || pub.phase === PHASE.PREP;

    if (inPreCombat && curLp != null) {
      settleBaseLpRef.current = { round: pub.round, lp: curLp };
      prevLpRef.current = curLp;
    } else if (pub.phase !== PHASE.SETTLE && settleBaseLpRef.current?.round !== pub.round) {
      settleBaseLpRef.current = { round: pub.round, lp: prevLpRef.current ?? curLp };
    }

    if (pub.phase === PHASE.SETTLE) {
      const baseLp = settleBaseLpRef.current?.round === pub.round ? settleBaseLpRef.current.lp : prevLpRef.current;
      const resPrompt = deriveRoundResult(pub, baseLp, curLp, myId);
      if (resPrompt && q.enqueueCenter(resPrompt)) changed = true;
      if (resPrompt?.lifeLost?.loss > 0 && notifiedLifeLostRef.current !== resPrompt.dedupeKey) {
        notifiedLifeLostRef.current = resPrompt.dedupeKey;
        onLifeLost?.(resPrompt.lifeLost);
      }
      if (curLp != null) prevLpRef.current = curLp;
    }

    const selfTurn = deriveSelfTurn(pub, sp, myId, solo);
    if (selfTurn && q.enqueueCenter(selfTurn)) changed = true;

    const players = Array.isArray(pub.players) ? pub.players : [];
    for (const p of players) {
      if (!p || !p.playerId) continue;
      const alive = p.alive !== false;
      const was = prevAliveRef.current.get(p.playerId);
      if (was === true && alive === false && p.playerId !== myId) {
        const deadBubble = deriveDeadBubble(p.playerId, ++bubbleSeqRef.current);
        if (deadBubble && q.enqueueBubble(deadBubble)) changed = true;
      }
      prevAliveRef.current.set(p.playerId, alive);
    }

    if (pub.phase !== PHASE.ROUND_START && pub.phase !== PHASE.SETTLE) {
      const rawFunds = priv?.funds ?? priv?.shop?.funds;
      if (rawFunds !== null && rawFunds !== undefined && Number.isFinite(Number(rawFunds))) {
        preRoundFundsRef.current = { round: pub.round ?? 0, funds: Number(rawFunds) };
      }
    }

    if (changed) {
      syncBubbles();
      bump();
    }
  }, [pub, priv, sp, gd, myId, solo, bump, syncBubbles, onLifeLost]);

  useEffect(() => {
    const q = queueRef.current;
    const list = Array.isArray(ticker) ? ticker : [];
    if (seenTickerRef.current == null) {
      seenTickerRef.current = list.length ? list[list.length - 1].id : 0;
      return;
    }
    const fresh = list.filter((line) => line && line.id > seenTickerRef.current && Date.now() - (line.at || Date.now()) < 30000);
    if (!fresh.length) return;
    seenTickerRef.current = fresh[fresh.length - 1].id;

    let changed = false;
    for (const line of fresh) {
      const hidden = deriveBossPrepare(pub, line);
      if (hidden && q.enqueueCenter(hidden)) changed = true;
      const ev = deriveTickerEvents(line);
      if (ev.broadcast && q.enqueueBroadcast(ev.broadcast, pub?.round)) changed = true;
      if (ev.bubble && q.enqueueBubble(ev.bubble)) changed = true;
    }
    if (changed) {
      syncBubbles();
      bump();
    }
  }, [ticker, pub, bump, syncBubbles]);

  const snap = queueRef.current.snapshot();

  // Safety auto-expiry timer for active bubbles if avatar view isn't mounted (e.g. solo without panel).
  useEffect(() => {
    for (const [pid, idTimer] of [...bubbleTimersRef.current]) {
      const active = snap.bubbles.get(pid);
      if (!active || active.id !== idTimer.id) {
        clearTimeout(idTimer.timer);
        bubbleTimersRef.current.delete(pid);
      }
    }
    for (const [pid, b] of snap.bubbles) {
      if (bubbleTimersRef.current.has(pid)) continue;
      const timer = setTimeout(() => {
        bubbleTimersRef.current.delete(pid);
        if (queueRef.current.completeBubble(pid, b.id)) {
          syncBubbles();
          bump();
        }
      }, Math.max(500, (b.durationMs || 2500) + 400));
      bubbleTimersRef.current.set(pid, { id: b.id, timer });
    }
  }, [snap.bubbles, bump, syncBubbles]);

  const handleCenterComplete = useCallback((dedupeKey) => {
    if (!queueRef.current.completeCenter(dedupeKey)) return;
    bump();
    // The centre track drained: nothing is covering the field any more. The game screen starts its HUD entrance
    // on this (the 「全局作战目标」 banner of round 1 used to finish over an already-running HUD), so it must fire
    // only when the queue is genuinely empty — a later banner (a boss, an ending) must not be pre-empted.
    const after = queueRef.current.snapshot();
    if (!after.center && !after.centerQueue.length) idleRef.current?.();
  }, [bump]);

  const idleRef = useRef(onCenterIdle);
  idleRef.current = onCenterIdle;

  // ★ 横幅播放期间封锁一切操作（用户需求：回合开始 / 联防 / 全局作战目标 的横幅播完之前，
  //   商店不能展开、干员不能落地、敌人不能出门、玩家不能操作）。
  //
  // 判据只认「中央轨道是否有内容」—— 它就是 onCenterIdle 用的同一个信号（上面那一节），
  //   所以横幅真的播完才解封，不靠任何写死的时长（ROUND_START 的 out clip 在 2067ms 才启动，
  //   服务端的 DELAYS.ROUND_START 却只有 2000ms —— 写死必然会与动画脱节）。
  //
  // ★ suspended（暂停 / 退出确认 / 倒地）为真时必须解封：此时横幅本身已被挂起，
  //   若继续锁着，玩家在暂停面板里就什么都点不了，等于永久锁死。
  // ★ ENDING 结局板不纳入本锁：它自己就是 pointer-events:auto 的全屏板，会吃掉点击。
  const centerBusy = !!snap.center || snap.centerQueue.length > 0;
  useEffect(() => {
    setBannerBlocking(centerBusy && !suspended);
  }, [centerBusy, suspended]);
  // 卸载（离开对局 / 切屏）时必须解封：否则锁会跟着模块级状态留到下一局。
  useEffect(() => () => setBannerBlocking(false), []);

  // A screen that hides its HUD until the round-1 goal plate has played must not wait forever: on a reconnect the
  // match is already past round 1, nothing is enqueued, and the centre track is empty from the very first frame.
  // This runs after every seeding effect above, so on a fresh match the plate is already on the track and nothing
  // fires early; on a reconnect the screen is told at once instead of after a timeout.
  useEffect(() => {
    const after = queueRef.current.snapshot();
    if (!after.center && !after.centerQueue.length) idleRef.current?.();
  }, []);

  const handleBroadcastComplete = useCallback((id) => {
    if (queueRef.current.completeBroadcast(id)) bump();
  }, [bump]);

  return html`<div class="dynamic-ui-host">
    ${snap.broadcast ? html`<${NativeBroadcastStrip} item=${snap.broadcast} onComplete=${handleBroadcastComplete} />` : null}
    ${!suspended && snap.center ? html`<${NativePromptOverlay}
      item=${snap.center}
      gd=${gd}
      myId=${myId}
      onComplete=${() => handleCenterComplete(snap.center.dedupeKey)}
    />` : null}
  </div>`;
}
