// Pure read-only adapters mapping real match frames (m.public/m.private/m.result/m.ticker) to native dynamic UI models.
import { PHASE } from '../../../../shared/constants.js';
import { t } from '../../../../shared/i18n.js';

export const SHOP_LEVEL_ICONS = Object.freeze({
  1: '/assets/ui/prepare-native/sprites/shop_level_icon_1_177956564254314974.webp',
  2: '/assets/ui/prepare-native/sprites/shop_level_icon_2_-227984561197596189.webp',
  3: '/assets/ui/prepare-native/sprites/shop_level_icon_3_-1400858034514271229.webp',
  4: '/assets/ui/prepare-native/sprites/shop_level_icon_4_-5170777146340952294.webp',
  5: '/assets/ui/prepare-native/sprites/shop_level_icon_5_-8299039133634184833.webp',
  6: '/assets/ui/prepare-native/sprites/shop_level_icon_6_6450979837167019390.webp',
});

const IN_ROUND_GOAL_PHASES = new Set([
  PHASE.ROUND_START,
  PHASE.SP_DRAFT,
  PHASE.PREP,
  PHASE.COMBAT,
]);

export function shopLevelIconUrl(level) {
  const n = Math.trunc(Number(level));
  return Object.hasOwn(SHOP_LEVEL_ICONS, n) ? SHOP_LEVEL_ICONS[n] : null;
}

export const BUBBLE_PRESETS = Object.freeze({
  PERFECT_BATTLE: {
    kind: 'PERFECT_BATTLE',
    layout: 'player_status_perfect_battle_bubble',
    emojiClip: 'autochess_battle_system_emoji_perfect',
    emojiRoot: '/player_status_perfect_battle_bubble/autochess_system_emoji_perfect',
    durationMs: 2500,
  },
  SHOP_LEVEL: {
    kind: 'SHOP_LEVEL',
    layout: 'player_status_shop_level_bubble',
    emojiClip: 'autochess_battle_system_emoji_shop_upgrade',
    emojiRoot: '/player_status_shop_level_bubble/autochess_system_emoji_shop_upgrade',
    durationMs: 2500,
  },
  GOLDEN_CHAR: {
    kind: 'GOLDEN_CHAR',
    layout: 'player_status_golden_char_bubble',
    // Original clip name spells "operatoer" while layout node spells "operator".
    emojiClip: 'autochess_battle_system_emoji_operatoer_gold',
    emojiRoot: '/player_status_golden_char_bubble/autochess_system_emoji_operator_gold',
    durationMs: 2500,
  },
  BOSS_HIT: {
    kind: 'BOSS_HIT',
    layout: 'player_status_boss_hit_bubble',
    emojiClip: 'autochess_battle_system_emoji_damage',
    emojiRoot: '/player_status_boss_hit_bubble/broadcast_content/autochess_system_emoji_damage_1',
    durationMs: 2500,
  },
  DEAD: {
    kind: 'DEAD',
    layout: 'player_status_dead_bubble',
    emojiClip: 'autochess_battle_system_emoji_fail',
    emojiRoot: '/player_status_dead_bubble/autochess_system_emoji_fail',
    durationMs: 2500,
  },
});

/**
 * 图 1：开局作战目标（仅在首回合真正开局后且存在真实目标信息时展示）。
 * @param {object|null} pub
 * @param {object|null} gd
 */
export function deriveRoundGoal(pub, gd = null) {
  if (!pub || pub.round !== 1 || !IN_ROUND_GOAL_PHASES.has(pub.phase)) return null;
  const bossRound = Number.isInteger(pub.bossRound) ? pub.bossRound
    : (Number.isInteger(gd?.bossRound) ? gd.bossRound : null);
  const lastRound = Number.isInteger(pub.lastRound) ? pub.lastRound : null;
  const goal = bossRound
    ? t('第 {n} 回合击败敌方领袖', { n: bossRound })
    : (lastRound ? t('抵御共计 {n} 回合敌方攻势', { n: lastRound }) : '');
  if (!goal) return null;
  const modeRec = pub.modeId ? gd?.modes?.[pub.modeId] : null;
  const modeName = modeRec?.name || gd?.mode?.name || (pub.crisisScore != null ? t('危机合约') : t('卫戍协议'));
  return {
    type: 'GAME_START',
    dedupeKey: 'game_start:1',
    round: pub.round,
    layout: 'game_start',
    clip: 'game_start_dialog_show',
    clipRoot: '/game_start/container',
    title: t('全局作战目标'),
    goal: bossRound ? t('消灭敌方领袖！') : (lastRound ? t('抵御共计 {n} 回合敌方攻势', { n: lastRound }) : ''),
    modeName,
    bossId: pub.bossId || null,
  };
}

/**
 * 图 2：回合开始及资金变化提示（m.private.funds 在顶层；无真实增量数据时隐藏资金显示）。
 * @param {object|null} pub
 * @param {object|null} priv
 * @param {number|null} prevFunds
 */
export function deriveRoundStart(pub, priv = null, prevFunds = null, gd = null) {
  if (!pub || pub.phase !== PHASE.ROUND_START || !Number.isInteger(pub.round)) return null;
  const rawFunds = priv?.funds ?? priv?.shop?.funds;
  const curFunds = Number.isFinite(Number(rawFunds)) && rawFunds !== null ? Number(rawFunds) : null;
  let gain = null;
  if (pub.round === 1 && prevFunds == null) {
    if (curFunds != null && curFunds > 0) {
      gain = Math.round(curFunds);
    } else if (Number.isFinite(Number(gd?.config?.income?.[1])) && Number(gd.config.income[1]) > 0) {
      gain = Math.round(Number(gd.config.income[1]));
    }
  } else if (curFunds != null && Number.isFinite(prevFunds) && curFunds > prevFunds) {
    gain = Math.round(curFunds - prevFunds);
  }
  const bossRound = Number.isInteger(pub.bossRound) ? pub.bossRound : null;
  const trailer = Number(gd?.config?.bossTrailerStartRound) || 3;
  const rawLeft = bossRound && bossRound > pub.round ? bossRound - pub.round : null;
  const left = rawLeft != null && rawLeft > 0 && rawLeft <= trailer ? rawLeft : null;
  return {
    type: 'ROUND_START',
    dedupeKey: `round_start:${pub.round}`,
    round: pub.round,
    prevRound: Math.max(0, pub.round - 1),
    gain,
    left,
    layout: 'round_start_dialog',
    clip: 'round_start_dialog_in',
    clipRoot: '/round_start_dialog/container',
    emojiClip: 'round_start_dialog_emoji_loop',
    emojiRoot: '/round_start_dialog/container/panel_left/emoji',
    outClip: 'round_start_dialog_out',
    title: t('回合开始'),
  };
}

/**
 * 图 8 + 图 11：回合结算与真实扣血提示（严格只读 uniteResult/roundLosses/真实生命值差）。
 * @param {object|null} pub
 * @param {number|null} prevLp
 * @param {number|null} curLp
 * @param {string|null} myId
 */
export function deriveRoundResult(pub, prevLp = null, curLp = null, myId = null) {
  if (!pub || pub.phase !== PHASE.SETTLE || !Number.isInteger(pub.round)) return null;
  let loss = null;
  if (myId && pub.uniteResult?.losses && Object.hasOwn(pub.uniteResult.losses, myId)) {
    loss = Math.max(0, Math.round(Number(pub.uniteResult.losses[myId]) || 0));
  } else if (myId && pub.roundLosses && Object.hasOwn(pub.roundLosses, myId)) {
    loss = Math.max(0, Math.round(Number(pub.roundLosses[myId]) || 0));
  } else if (Number.isFinite(prevLp) && Number.isFinite(curLp)) {
    loss = Math.max(0, Math.round(prevLp - curLp));
  }
  const hasLossData = loss != null;
  const safeLoss = loss ?? 0;
  const kind = !hasLossData ? 'done' : (safeLoss === 0 ? 'perfect' : 'miss');
  if (kind === 'miss') {
    return {
      type: 'ROUND_RESULT',
      dedupeKey: `round_result:${pub.round}`,
      round: pub.round,
      kind,
      loss: safeLoss,
      hasLossData,
      layout: 'round_result_dialog',
      activePanel: 'panel_miss',
      clip: 'round_result_dialog_miss',
      clipRoot: '/round_result_dialog/panel_miss',
      emojiClip: 'round_result_dialog_miss_emoji_loop',
      emojiRoot: '/round_result_dialog/panel_miss/panel_left/emoji',
      lifeLost: safeLoss > 0 ? { loss: safeLoss, round: pub.round } : null,
      title: t('作战结束'),
      desc: t('生命值减少'),
    };
  }
  if (kind === 'perfect') {
    return {
      type: 'ROUND_RESULT',
      dedupeKey: `round_result:${pub.round}`,
      round: pub.round,
      kind,
      loss: 0,
      hasLossData,
      layout: 'round_result_dialog',
      activePanel: 'panel_perfect',
      clip: 'round_result_dialog_perfect',
      clipRoot: '/round_result_dialog/panel_perfect',
      emojiClip: 'round_result_dialog_perfect_emoji_loop',
      emojiRoot: '/round_result_dialog/panel_perfect/panel_left/emoji',
      lifeLost: null,
      title: t('完美作战'),
      desc: t('全员无伤！'),
    };
  }
  return {
    type: 'ROUND_RESULT',
    dedupeKey: `round_result:${pub.round}`,
    round: pub.round,
    kind,
    loss: 0,
    hasLossData: false,
    layout: 'round_result_dialog',
    activePanel: 'panel_perfect',
    clip: 'round_result_dialog_done',
    clipRoot: '/round_result_dialog/panel_perfect',
    emojiClip: null,
    emojiRoot: null,
    lifeLost: null,
    title: t('作战结束'),
    desc: '',
  };
}

/**
 * 图 9：同盟联防提示（完美作战队友进入协助 / 漏怪方等待援助 / 联防中）。
 * @param {object|null} pub
 * @param {string|null} myId
 */
export function deriveUnitePrompt(pub, myId = null) {
  if (!pub || pub.phase !== PHASE.UNITE || !pub.unite) return null;
  const helpers = Array.isArray(pub.unite.helpers) ? pub.unite.helpers : [];
  const leakers = Array.isArray(pub.unite.leakers) ? pub.unite.leakers : [];
  const role = myId && helpers.includes(myId)
    ? 'helper'
    : (myId && leakers.includes(myId) ? 'leaker' : 'viewer');
  const title = t('联防阶段');
  return {
    type: 'UNITE',
    dedupeKey: `unite:${pub.round ?? 0}`,
    round: pub.round ?? null,
    role,
    helpers,
    leakers,
    layout: 'help_battle_dialog',
    clip: 'help_battle_dialog',
    clipRoot: '/help_battle_dialog/container',
    emojiClip: 'help_battle_dialog_emoji_loop',
    emojiRoot: '/help_battle_dialog/container/panel_left/emoji',
    title,
  };
}

/**
 * 图 13：机变阶段轮到当前玩家选择（仅非单人轮到己方或并行待选时触发）。
 * @param {object|null} pub
 * @param {object|null} sp
 * @param {string|null} myId
 * @param {boolean} [solo=false]
 */
export function deriveSelfTurn(pub, sp, myId, solo = false) {
  if (!pub || pub.phase !== PHASE.SP_DRAFT || !sp || solo || !myId) return null;
  const picked = sp.pickOf instanceof Map ? sp.pickOf.has(myId) : !!(sp.picks && sp.picks[myId] != null);
  const voted = sp.randomVotes instanceof Set
    ? sp.randomVotes.has(myId)
    : (Array.isArray(sp.randomVotes) && sp.randomVotes.includes(myId));
  const turnId = sp.turnPid ?? sp.turn ?? null;
  const isTurn = sp.parallel ? (!picked && !voted) : turnId === myId;
  if (!isTurn) return null;
  return {
    type: 'SELF_TURN',
    dedupeKey: `sp_turn:${pub.round ?? 0}:${sp.eventId || sp.family || ''}:${sp.parallel ? myId : turnId}`,
    round: pub.round ?? null,
    eventId: sp.eventId || null,
    layout: 'effect_choose_self_select',
    clip: 'panel_your_turn_show',
    clipRoot: '/effect_choose_self_select',
    title: t('轮到你选择了'),
  };
}

/**
 * 图 14 & 图 15：Boss 回合进入与隐秘 Boss 解锁提示。
 * @param {object|null} pub
 * @param {object|null} [tickerLine=null]
 */
export function deriveBossPrepare(pub, tickerLine = null) {
  const hiddenTicker = tickerLine?.type === 'CUSTOM' && String(tickerLine.text || '').includes('隐秘核心');
  if (hiddenTicker) {
    const r = Number.isInteger(pub?.hiddenRound) ? pub.hiddenRound : (Number.isInteger(pub?.round) ? pub.round : 0);
    return {
      type: 'HIDDEN_BOSS',
      kind: 'hidden',
      dedupeKey: `hidden_boss:${r}`,
      round: r,
      layout: 'hidden_boss_prepare_dialog',
      clip: 'panel_boss_sp_start_in',
      clipRoot: '/hidden_boss_prepare_dialog',
      bossId: pub?.hiddenBossId || null,
      title: t('隐秘核心解锁'),
      desc: t('即将迎战隐秘领袖'),
    };
  }

  if (!pub || !Number.isInteger(pub.round)) return null;
  const inPrepOrBoss = pub.phase === PHASE.ROUND_START || pub.phase === PHASE.FINAL_ASSAULT || pub.phase === PHASE.HIDDEN_CORE;
  if (!inPrepOrBoss) return null;

  if (pub.hiddenRound && pub.round === pub.hiddenRound && pub.hiddenRound !== pub.bossRound) {
    return {
      type: 'HIDDEN_BOSS',
      kind: 'hidden',
      dedupeKey: `hidden_boss:${pub.round}`,
      round: pub.round,
      layout: 'hidden_boss_prepare_dialog',
      clip: 'panel_boss_sp_start_in',
      clipRoot: '/hidden_boss_prepare_dialog',
      bossId: pub.hiddenBossId || null,
      title: t('隐秘核心解锁'),
      desc: t('即将迎战隐秘领袖'),
    };
  }

  if (pub.bossRound && pub.round === pub.bossRound) {
    const players = (Array.isArray(pub.players) ? pub.players : [])
      .filter((p) => p && p.alive !== false)
      .sort((a, b) => (a.seat ?? 0) - (b.seat ?? 0));
    const multi = players.length > 1;
    const teamGroup = players.length === 2 ? 'group_team_02' : (players.length === 3 ? 'group_team_03' : 'group_team');
    const sumLp = players.reduce((acc, p) => acc + Math.max(0, Number(p.lp) || 0), 0);
    const teamLp = Number.isFinite(pub.teamLp) ? Math.max(0, Math.round(pub.teamLp)) : sumLp;
    return {
      type: 'BOSS_PREPARE',
      kind: multi ? 'multi_boss' : 'single_boss',
      dedupeKey: `boss_prepare:${pub.round}`,
      round: pub.round,
      layout: multi ? 'multi_boss_prepare_dialog' : 'single_boss_prepare_dialog',
      clips: multi
        ? ['panel_team_boss_start_in_01', 'panel_team_boss_start_in_02', 'panel_team_boss_start_out']
        : ['panel_single_boss_start_in'],
      clipRoot: multi ? '/multi_boss_prepare_dialog' : '/single_boss_prepare_dialog',
      teamGroup: multi ? teamGroup : null,
      bossId: pub.bossId || null,
      teamLp,
      players,
      title: t('最终攻势'),
      desc: multi ? t('同盟目标生命已合并') : t('即将迎战敌方领袖'),
    };
  }

  return null;
}

/**
 * 图 16 / 图 17 / 结局板：必须完整自然播完，严禁点击跳过（skippable: false）。
 * @param {object|null} res
 * @param {object|null} pub
 */
export function deriveEndingBoard(res, pub = null) {
  if (!res || res.reason === 'abandoned') return null;
  const bossId = res.bossId ?? pub?.bossId ?? null;
  const hiddenBossId = res.hiddenBossId ?? pub?.hiddenBossId ?? null;

  if (res.victory && res.hiddenCleared) {
    return {
      type: 'ENDING',
      kind: 'win_all_boss',
      layout: 'panel_win_all_boss',
      clip: 'battle_win_all_boss',
      clipRoot: '/panel_win_all_boss',
      bossId,
      hiddenBossId,
      desc: t('成功击败全部首领'),
      skippable: false,
    };
  }
  if (res.victory && res.hiddenReached && !res.hiddenCleared) {
    return {
      type: 'ENDING',
      kind: 'lose_break_one_boss',
      layout: 'panel_lose_break_one_boss',
      clip: 'battle_lose_break_one_boss',
      clipRoot: '/panel_lose_break_one_boss',
      bossId,
      hiddenBossId,
      desc: t('未能在隐秘核心中击败全部领袖'),
      skippable: false,
    };
  }
  if (res.victory) {
    return {
      type: 'ENDING',
      kind: 'win_first_boss',
      layout: 'panel_win_first_boss',
      clip: 'battle_win_first_boss',
      clipRoot: '/panel_win_first_boss',
      bossId,
      hiddenBossId: null,
      desc: t('成功击败敌方领袖'),
      skippable: false,
    };
  }
  return {
    type: 'ENDING',
    kind: 'lose_all_out',
    layout: 'panel_lose_all_out',
    clip: 'battle_lose_all_out',
    clipRoot: '/panel_lose_all_out',
    bossId,
    hiddenBossId,
    desc: t('未能守住防线'),
    skippable: false,
  };
}

function parseShopLevel(line) {
  const fromArgs = Number(line?.args?.[1]);
  if (Number.isInteger(fromArgs) && fromArgs >= 1 && fromArgs <= 6) return fromArgs;
  const idMatch = typeof line?.broadcastId === 'string' && line.broadcastId.match(/^comment_shop_level_(\d)$/);
  if (idMatch) {
    const lv = Number(idMatch[1]) + 1;
    if (lv >= 2 && lv <= 6) return lv;
  }
  const textMatch = String(line?.text || '').match(/([1-6])\s*级/);
  return textMatch ? Number(textMatch[1]) : null;
}

function parseBossHit(line) {
  const idMatch = typeof line?.broadcastId === 'string' && line.broadcastId.match(/^comment_boss_hit_([123])$/);
  const mapPct = { 1: '20', 2: '50', 3: '80' };
  if (idMatch) {
    const tier = Number(idMatch[1]);
    return { damageTier: tier, percent: mapPct[tier] };
  }
  const txt = String(line?.text || '');
  if (txt.includes('80%')) return { damageTier: 3, percent: '80' };
  if (txt.includes('50%')) return { damageTier: 2, percent: '50' };
  if (txt.includes('20%')) return { damageTier: 1, percent: '20' };
  return { damageTier: 1, percent: '' };
}

/**
 * 图 7 & 图 12：从真实 m.ticker 帧解析出左侧头像气泡 + 顶部系统广播项。
 * @param {object|null} line
 */
export function deriveTickerEvents(line) {
  if (!line || !line.text) return { broadcast: null, bubble: null };
  const type = line.type || null;
  const preset = type && Object.hasOwn(BUBBLE_PRESETS, type) ? BUBBLE_PRESETS[type] : null;
  let bubble = null;
  if (preset && line.playerId) {
    bubble = {
      ...preset,
      id: line.id,
      playerId: line.playerId,
      text: line.text,
      at: line.at || Date.now(),
    };
    if (type === 'SHOP_LEVEL') {
      const shopLevel = parseShopLevel(line);
      bubble.shopLevel = shopLevel;
      bubble.shopIcon = shopLevelIconUrl(shopLevel);
    } else if (type === 'BOSS_HIT') {
      const { damageTier, percent } = parseBossHit(line);
      bubble.damageTier = damageTier;
      bubble.percent = percent;
      bubble.emojiRoot = `/player_status_boss_hit_bubble/broadcast_content/autochess_system_emoji_damage_${damageTier}`;
    } else if (type === 'GOLDEN_CHAR') {
      bubble.operatorName = line.args?.[1] ? String(line.args[1]) : null;
      if (line.chessId) bubble.chessId = String(line.chessId);
    }
  }
  return {
    broadcast: {
      id: line.id,
      type,
      broadcastId: line.broadcastId || null,
      args: Array.isArray(line.args) ? line.args : null,
      text: line.text,
      playerId: line.playerId ?? null,
      round: line.round ?? null,
      priority: Number(line.priority) || 0,
      at: line.at || Date.now(),
    },
    bubble,
  };
}

/**
 * 图 19：队友阵亡时触发头像系统气泡。
 */
export function deriveDeadBubble(playerId, seq = 0) {
  if (!playerId) return null;
  return {
    ...BUBBLE_PRESETS.DEAD,
    id: `dead:${playerId}:${seq}`,
    playerId,
    at: Date.now(),
  };
}

/**
 * 图 4：计算真实部署费用整数值、恢复进度及变化方向（仅当真实跳变时产生 hint）。
 * @param {number|null} prevDp
 * @param {number|null} curDp
 */
export function deriveDpState(prevDp, curDp) {
  if (!Number.isFinite(curDp)) return null;
  const clamped = Math.max(0, curDp);
  const whole = Math.floor(clamped);
  const fraction = clamped >= 99 ? 1 : Math.max(0, Math.min(1, clamped - whole));
  let delta = 0;
  if (Number.isFinite(prevDp)) {
    delta = whole - Math.floor(Math.max(0, prevDp));
  }
  return {
    value: whole,
    raw: clamped,
    fraction,
    isMax: clamped >= 99,
    delta,
    hint: delta < 0 ? { kind: 'deduct', amount: Math.abs(delta) }
      : (delta > 0 ? { kind: 'gain', amount: delta } : null),
  };
}

/**
 * 图 3：构造队友信息横幅的只读行模型（严格只读真实状态字段）。
 * @param {{ players?: any[], seatBonds?: Record<string, any[]>, flyOps?: Record<string, any[]>, myId?: string|null }} o
 */
export function derivePlayerDetailRows({ players = [], seatBonds = null, flyOps = null, myId = null } = {}) {
  return (Array.isArray(players) ? players : [])
    .filter((p) => p && typeof p.playerId === 'string')
    .map((p) => {
      const alive = p.alive !== false;
      const shopLevel = Number.isInteger(p.shopLevel) ? p.shopLevel : null;
      const winStreak = alive && Number.isFinite(p.winStreak) && p.winStreak > 0 ? Math.trunc(p.winStreak) : 0;
      const winStreakLevel = alive && Number.isFinite(p.winStreakLevel) && p.winStreakLevel > 0 ? Math.trunc(p.winStreakLevel) : 0;
      const bonds = alive && seatBonds && Array.isArray(seatBonds[p.playerId]) ? seatBonds[p.playerId] : [];
      const ops = alive && flyOps
        ? (Array.isArray(flyOps[p.playerId]) ? flyOps[p.playerId] : (Array.isArray(flyOps[String(p.seat)]) ? flyOps[String(p.seat)] : []))
        : [];
      return {
        playerId: p.playerId,
        seat: p.seat ?? null,
        name: p.name || '',
        alive,
        isSelf: p.playerId === myId,
        lp: Number.isFinite(p.lp) ? Math.max(0, Math.round(p.lp)) : null,
        shopLevel,
        shopLevelIcon: shopLevelIconUrl(shopLevel),
        winStreak,
        winStreakLevel,
        bandId: p.bandId || null,
        bonds,
        ops,
      };
    });
}
