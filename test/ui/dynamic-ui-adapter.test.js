import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { PHASE } from '../../shared/constants.js';
import {
  SHOP_LEVEL_ICONS,
  shopLevelIconUrl,
  deriveRoundGoal,
  deriveRoundStart,
  deriveRoundResult,
  deriveUnitePrompt,
  deriveSelfTurn,
  deriveBossPrepare,
  deriveEndingBoard,
  deriveTickerEvents,
  deriveDeadBubble,
  deriveDpState,
  derivePlayerDetailRows,
} from '../../public/js/ui/adapters/dynamicUiAdapter.js';

describe('dynamicUiAdapter', () => {
  test('shopLevelIconUrl returns exact local icon for levels 1..6 and null otherwise', () => {
    for (let lv = 1; lv <= 6; lv++) {
      assert.equal(shopLevelIconUrl(lv), SHOP_LEVEL_ICONS[lv]);
    }
    assert.equal(shopLevelIconUrl(0), null);
    assert.equal(shopLevelIconUrl(7), null);
    assert.equal(shopLevelIconUrl(null), null);
  });

  test('deriveRoundGoal builds GAME_START only on round 1 in-round phases with real target', () => {
    const g1 = deriveRoundGoal({ round: 1, phase: PHASE.ROUND_START, bossRound: 14, modeId: 'NORMAL' });
    assert.equal(g1?.type, 'GAME_START');
    assert.equal(g1?.layout, 'game_start');
    assert.equal(g1?.clip, 'game_start_dialog_show');
    assert.equal(g1?.clipRoot, '/game_start/container');
    assert.equal(g1?.title, '全局作战目标');
    assert.equal(g1?.goal, '消灭敌方领袖！');

    assert.equal(deriveRoundGoal({ round: 2, phase: PHASE.ROUND_START, bossRound: 14 }), null);
    assert.equal(deriveRoundGoal({ round: 1, phase: PHASE.BAND_DRAFT, bossRound: 14 }), null);
    assert.equal(deriveRoundGoal({ round: 1, phase: PHASE.ROUND_START }), null);
  });

  test('deriveRoundStart reads real funds gain and hides gain when unavailable', () => {
    const r1 = deriveRoundStart({ round: 1, phase: PHASE.ROUND_START, bossRound: 14 }, { funds: 5 }, null);
    assert.equal(r1?.type, 'ROUND_START');
    assert.equal(r1?.gain, 5);
    assert.equal(r1?.left, null);
    assert.equal(r1?.clipRoot, '/round_start_dialog/container');

    const r11 = deriveRoundStart({ round: 11, phase: PHASE.ROUND_START, bossRound: 14 }, { funds: 15 }, 10, { config: { bossTrailerStartRound: 3 } });
    assert.equal(r11?.left, 3);

    const r3 = deriveRoundStart({ round: 3, phase: PHASE.ROUND_START, bossRound: 14 }, { funds: 12 }, 7);
    assert.equal(r3?.gain, 5);
    assert.equal(r3?.prevRound, 2);

    const noDelta = deriveRoundStart({ round: 3, phase: PHASE.ROUND_START }, null, 7);
    assert.equal(noDelta?.gain, null);
    assert.equal(noDelta?.left, null);
  });

  test('deriveRoundResult differentiates perfect, miss (with lifeLost), and unknown fallback', () => {
    const perf = deriveRoundResult({ round: 4, phase: PHASE.SETTLE, roundLosses: { p1: 0 } }, 20, 20, 'p1');
    assert.equal(perf?.kind, 'perfect');
    assert.equal(perf?.activePanel, 'panel_perfect');
    assert.equal(perf?.lifeLost, null);

    const miss = deriveRoundResult({ round: 4, phase: PHASE.SETTLE, uniteResult: { losses: { p1: 3 } } }, 20, 17, 'p1');
    assert.equal(miss?.kind, 'miss');
    assert.equal(miss?.title, '作战结束');
    assert.equal(miss?.loss, 3);
    assert.equal(miss?.activePanel, 'panel_miss');
    assert.deepEqual(miss?.lifeLost, { loss: 3, round: 4 });

    const done = deriveRoundResult({ round: 4, phase: PHASE.SETTLE }, null, null, 'p1');
    assert.equal(done?.kind, 'done');
    assert.equal(done?.hasLossData, false);
  });

  test('deriveUnitePrompt assigns helper/leaker/viewer role', () => {
    const helper = deriveUnitePrompt({ phase: PHASE.UNITE, round: 5, unite: { helpers: ['p1'], leakers: ['p2'] } }, 'p1');
    assert.equal(helper?.role, 'helper');
    assert.equal(helper?.title, '联防阶段');
    assert.equal(helper?.clipRoot, '/help_battle_dialog/container');

    const leaker = deriveUnitePrompt({ phase: PHASE.UNITE, round: 5, unite: { helpers: ['p1'], leakers: ['p2'] } }, 'p2');
    assert.equal(leaker?.role, 'leaker');

    assert.equal(deriveUnitePrompt({ phase: PHASE.PREP, round: 5, unite: { helpers: ['p1'] } }, 'p1'), null);
  });

  test('deriveSelfTurn supports both normalized sp (pickOf/turnPid) and raw pub.sp (picks/turn)', () => {
    const pub = { round: 2, phase: PHASE.SP_DRAFT };
    // Normalized shape (screens/game.js normalizeSp output)
    const norm = deriveSelfTurn(pub, {
      eventId: 'ev1',
      parallel: false,
      turnPid: 'me',
      pickOf: new Map(),
      randomVotes: new Set(),
    }, 'me', false);
    assert.equal(norm?.type, 'SELF_TURN');
    assert.equal(norm?.dedupeKey, 'sp_turn:2:ev1:me');

    // Already picked in parallel draft -> null
    assert.equal(deriveSelfTurn(pub, {
      eventId: 'ev1',
      parallel: true,
      pickOf: new Map([['me', 0]]),
      randomVotes: new Set(),
    }, 'me', false), null);

    // Raw server pub.sp shape
    const raw = deriveSelfTurn(pub, {
      eventId: 'ev2',
      parallel: false,
      turn: 'me',
      picks: {},
      randomVotes: [],
    }, 'me', false);
    assert.equal(raw?.type, 'SELF_TURN');
    assert.equal(raw?.dedupeKey, 'sp_turn:2:ev2:me');

    // Solo -> always null
    assert.equal(deriveSelfTurn(pub, { parallel: true, picks: {} }, 'me', true), null);
  });

  test('deriveBossPrepare handles 2/3/4 player teamGroup, single boss, and hidden boss', () => {
    const p2 = deriveBossPrepare({
      round: 14,
      bossRound: 14,
      phase: PHASE.ROUND_START,
      bossId: 'enemy_1',
      teamLp: 38,
      players: [{ playerId: 'a', seat: 0, lp: 18, alive: true }, { playerId: 'b', seat: 1, lp: 20, alive: true }],
    });
    assert.equal(p2?.kind, 'multi_boss');
    assert.equal(p2?.teamGroup, 'group_team_02');
    assert.equal(p2?.teamLp, 38);
    // the pooled-life subtitle names the goal, not the mechanic (the user circled this line)
    assert.equal(p2?.title, '最终攻势');
    assert.equal(p2?.desc, '合力击败敌方领袖！');

    const p3 = deriveBossPrepare({
      round: 14,
      bossRound: 14,
      phase: PHASE.FINAL_ASSAULT,
      players: [
        { playerId: 'a', seat: 0, lp: 10, alive: true },
        { playerId: 'b', seat: 1, lp: 10, alive: true },
        { playerId: 'c', seat: 2, lp: 10, alive: true },
        { playerId: 'd', seat: 3, lp: 0, alive: false },
      ],
    });
    assert.equal(p3?.teamGroup, 'group_team_03');
    assert.equal(p3?.players.length, 3);

    const solo = deriveBossPrepare({
      round: 14,
      bossRound: 14,
      phase: PHASE.FINAL_ASSAULT,
      players: [{ playerId: 'a', seat: 0, lp: 12, alive: true }],
    });
    assert.equal(solo?.kind, 'single_boss');
    assert.equal(solo?.teamGroup, null);
    // the solo branch keeps the old wording: only the multi line was reported
    assert.equal(solo?.desc, '即将迎战敌方领袖');

    const hiddenByTicker = deriveBossPrepare({ round: 14, hiddenRound: 15 }, { type: 'CUSTOM', text: '隐秘核心已解锁！' });
    assert.equal(hiddenByTicker?.type, 'HIDDEN_BOSS');
    assert.equal(hiddenByTicker?.round, 15);
  });

  test('deriveEndingBoard maps all 4 endings with skippable strictly false and skips abandoned', () => {
    assert.equal(deriveEndingBoard({ victory: false, reason: 'abandoned' }), null);

    const winAll = deriveEndingBoard({ victory: true, hiddenCleared: true, bossId: 'b1', hiddenBossId: 'b2' });
    assert.equal(winAll?.kind, 'win_all_boss');
    assert.equal(winAll?.skippable, false);

    const breakOne = deriveEndingBoard({ victory: true, hiddenReached: true, hiddenCleared: false });
    assert.equal(breakOne?.kind, 'lose_break_one_boss');
    assert.equal(breakOne?.skippable, false);

    const winFirst = deriveEndingBoard({ victory: true, hiddenReached: false });
    assert.equal(winFirst?.kind, 'win_first_boss');
    assert.equal(winFirst?.skippable, false);

    const loseAll = deriveEndingBoard({ victory: false });
    assert.equal(loseAll?.kind, 'lose_all_out');
    assert.equal(loseAll?.skippable, false);
  });

  test('deriveTickerEvents parses shop level, boss hit tier, golden char, perfect battle, and dead bubbles', () => {
    const shop = deriveTickerEvents({ id: 1, type: 'SHOP_LEVEL', playerId: 'p1', text: 'A 调度中心升级至 4 级', args: ['A', 4], priority: 11 });
    assert.equal(shop.bubble?.shopLevel, 4);
    assert.equal(shop.bubble?.shopIcon, SHOP_LEVEL_ICONS[4]);
    assert.equal(shop.broadcast?.priority, 11);

    const hit = deriveTickerEvents({ id: 2, type: 'BOSS_HIT', playerId: 'p2', broadcastId: 'comment_boss_hit_2', text: '50%' });
    assert.equal(hit.bubble?.damageTier, 2);
    assert.equal(hit.bubble?.percent, '50');
    assert.match(hit.bubble?.emojiRoot || '', /damage_2$/);

    const gold = deriveTickerEvents({ id: 3, type: 'GOLDEN_CHAR', playerId: 'p1', text: '晋升为精锐', args: ['A', '能天使'] });
    assert.equal(gold.bubble?.operatorName, '能天使');

    const dead = deriveDeadBubble('p3', 7);
    assert.equal(dead?.kind, 'DEAD');
    assert.equal(dead?.id, 'dead:p3:7');
  });

  test('deriveDpState derives real fraction and deduct/gain hints without fabricating deltas', () => {
    assert.equal(deriveDpState(null, null), null);
    const first = deriveDpState(null, 12.75);
    assert.equal(first?.value, 12);
    assert.ok(Math.abs((first?.fraction || 0) - 0.75) < 1e-6);
    assert.equal(first?.hint, null);

    const spent = deriveDpState(12.9, 5.1);
    assert.deepEqual(spent?.hint, { kind: 'deduct', amount: 7 });

    const gained = deriveDpState(5.8, 6.2);
    assert.deepEqual(gained?.hint, { kind: 'gain', amount: 1 });

    const maxDp = deriveDpState(98.9, 99);
    assert.equal(maxDp?.isMax, true);
    assert.equal(maxDp?.fraction, 1);
  });

  test('derivePlayerDetailRows reads flyOps by playerId (with seat fallback) and clears dead rows', () => {
    const rows = derivePlayerDetailRows({
      myId: 'p1',
      players: [
        { playerId: 'p1', seat: 0, name: '博士1', alive: true, lp: 20, shopLevel: 4, winStreak: 3, winStreakLevel: 1, bandId: 'b_a' },
        { playerId: 'p2', seat: 1, name: '博士2', alive: false, lp: 0, shopLevel: 3, winStreak: 4, winStreakLevel: 2, bandId: 'b_b' },
      ],
      seatBonds: { p1: [{ bondId: 'k1' }], p2: [{ bondId: 'k2' }] },
      flyOps: { p1: [{ id: 'op_1' }], '1': [{ id: 'op_2' }] },
    });
    assert.equal(rows[0].isSelf, true);
    assert.equal(rows[0].shopLevelIcon, SHOP_LEVEL_ICONS[4]);
    assert.deepEqual(rows[0].ops, [{ id: 'op_1' }]);
    assert.deepEqual(rows[0].bonds, [{ bondId: 'k1' }]);
    assert.deepEqual(rows[1].ops, []);
    assert.deepEqual(rows[1].bonds, []);
    assert.equal(rows[1].winStreak, 0);
  });
});
