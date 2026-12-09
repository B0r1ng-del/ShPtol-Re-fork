// 图 7：左侧玩家头像右上原版连胜徽章（panel_win_streak）与 5 类原版系统气泡（player_status_*_bubble）。
import { useCallback, useMemo } from '../../../vendor/hooks.module.js';
import { t } from '../../../../shared/i18n.js';
import { data } from '../../data.js';
import { chessAvatarUrl } from '../assetUrls.js';
import { html } from '../components.js';
import { Img } from '../gameComponents.js';
import { NativeClipStage, NativeNode, liveNativeText, useNativeUi } from '../nativeAutocheUi.js';

function resolveGoldenAvatar(bubble) {
  const assets = data.get('assets');
  const chessMap = data.get('chess');
  if (!assets || !chessMap) return null;
  if (bubble?.chessId && chessMap[bubble.chessId]) {
    return chessAvatarUrl(assets, chessMap[bubble.chessId]);
  }
  const opName = bubble?.operatorName ? String(bubble.operatorName).trim() : '';
  if (!opName) return null;
  const entries = Object.values(chessMap);
  const rec = entries.find((c) => c && c.name === opName && c.isGolden)
    || entries.find((c) => c && c.name === opName);
  return rec ? chessAvatarUrl(assets, rec) : null;
}

function resolveBubbleMeta(bubble) {
  if (!bubble) return null;
  const kind = bubble.type || bubble.kind || '';
  switch (kind) {
    case 'SHOP_LEVEL':
      return {
        kind,
        layout: bubble.layout || 'player_status_shop_level_bubble',
        clip: bubble.clip || 'autochess_battle_system_emoji_shop_upgrade',
        clipRoot: '/player_status_shop_level_bubble/autochess_system_emoji_shop_upgrade',
      };
    case 'GOLDEN_CHAR':
      return {
        kind,
        layout: bubble.layout || 'player_status_golden_char_bubble',
        clip: bubble.clip || 'autochess_battle_system_emoji_operatoer_gold',
        clipRoot: '/player_status_golden_char_bubble/autochess_system_emoji_operator_gold',
      };
    case 'BOSS_HIT': {
      const tier = Math.max(1, Math.min(3, Number(bubble.damageTier) || 1));
      return {
        kind,
        layout: bubble.layout || 'player_status_boss_hit_bubble',
        clip: bubble.clip || 'autochess_battle_system_emoji_damage',
        clipRoot: bubble.emojiRoot || `/player_status_boss_hit_bubble/broadcast_content/autochess_system_emoji_damage_${tier}`,
        activeDamageNode: `autochess_system_emoji_damage_${tier}`,
      };
    }
    case 'DEAD':
      return {
        kind,
        layout: bubble.layout || 'player_status_dead_bubble',
        clip: bubble.clip || 'autochess_battle_system_emoji_fail',
        clipRoot: '/player_status_dead_bubble/autochess_system_emoji_fail',
      };
    case 'PERFECT_BATTLE':
      return {
        kind,
        layout: bubble.layout || 'player_status_perfect_battle_bubble',
        clip: bubble.clip || 'autochess_battle_system_emoji_perfect',
        clipRoot: '/player_status_perfect_battle_bubble/autochess_system_emoji_perfect',
      };
    default:
      return bubble.layout && bubble.clip ? {
        kind,
        layout: bubble.layout,
        clip: bubble.clip,
        clipRoot: bubble.emojiRoot || `/${bubble.layout}`,
      } : null;
  }
}

/**
 * 原版连胜角标（panel_win_streak）：替代/升级头像右上角纯 CSS 徽章，未就绪时透出 fallback。
 */
export function AvatarNativeWinStreak({ streak = 0, level = 0, fallback = null }) {
  const m = useNativeUi();
  const n = Math.trunc(Number(streak) || 0);
  const lv = Math.trunc(Number(level) || 0);
  const bind = useCallback((node) => {
    if (node.name === 'win_streak_rank_1') return { show: lv === 1 };
    if (node.name === 'win_streak_rank_2') return { show: lv >= 2 };
    if (node.name === 'text_streak_count') return liveNativeText(node, String(n));
    return null;
  }, [n, lv]);

  if (!(n > 0 && lv > 0)) return null;
  const source = m?.layouts?.panel_win_streak || null;
  if (!source) return fallback;

  return html`<span
    class=${`team__native-streak is-lv${lv >= 2 ? 2 : 1}`}
    aria-label=${t('连胜 {n} 场', { n })}
    title=${t('当前连胜 {n} 场', { n })}
  >
    <${NativeNode} node=${source} m=${m} bind=${bind} root=${true} />
  </span>`;
}

/**
 * 头像旁原版系统事件气泡（升本 / 金色干员 / 领袖重创 / 阵亡 / 完美作战）。
 */
export function AvatarSystemBubble({ bubble = null, onDone = null }) {
  const m = useNativeUi();
  const meta = useMemo(() => resolveBubbleMeta(bubble), [bubble]);
  const goldenAvatar = useMemo(
    () => (meta?.kind === 'GOLDEN_CHAR' ? resolveGoldenAvatar(bubble) : null),
    [meta?.kind, bubble?.chessId, bubble?.operatorName],
  );

  const steps = useMemo(() => {
    if (!meta) return [];
    return [
      { clip: 'emoji_bubble_show', delay: 0, iterations: 1, fill: 'forwards', root: `/${meta.layout}` },
      { clip: meta.clip, delay: 0, iterations: 1, fill: 'forwards', root: meta.clipRoot },
    ];
  }, [meta]);

  const bind = useCallback((node) => {
    if (!bubble || !meta) return null;
    if (node.name === 'glow' || node.name === 'glow_sheet') return { keepInDom: true };
    if (meta.kind === 'GOLDEN_CHAR') {
      if (node.name === 'char_avatar') {
        return goldenAvatar
          ? { content: html`<${Img} src=${goldenAvatar} class="native-bubble__char-avatar" alt=${bubble.operatorName || ''} />` }
          : null;
      }
    }
    if (meta.kind === 'SHOP_LEVEL') {
      if (node.name === 'text_shop_level') {
        return bubble.shopLevel != null ? liveNativeText(node, String(bubble.shopLevel)) : { show: false };
      }
    }
    if (meta.kind === 'BOSS_HIT') {
      if (node.name.startsWith('autochess_system_emoji_damage_')) {
        return { show: node.name === meta.activeDamageNode };
      }
      if (node.name === 'text_percent') {
        return liveNativeText(node, bubble.percent ? String(bubble.percent) : '');
      }
    }
    return null;
  }, [bubble, meta, goldenAvatar]);

  if (!bubble || !meta) return null;
  const hasNative = !!m?.layouts?.[meta.layout];
  if (!hasNative) {
    return html`<div class="team__sysbubble team__sysbubble--fallback" role="status" data-bubble-type=${meta.kind}>
      <span>${bubble.text || meta.kind}</span>
    </div>`;
  }

  return html`<div
    class="team__sysbubble"
    role="status"
    data-testid="avatar-system-bubble"
    data-bubble-type=${meta.kind}
    aria-label=${bubble.text || meta.kind}
  >
    <${NativeClipStage}
      layoutName=${meta.layout}
      clipRoot=${meta.clipRoot}
      inline=${true}
      scale=${0.72}
      stageWidth=${120}
      stageHeight=${110}
      steps=${steps}
      bind=${bind}
      playKey=${`sysbubble:${bubble.id}:${meta.clip}`}
      className="team__sysbubble-stage"
      onComplete=${onDone}
    />
  </div>`;
}
