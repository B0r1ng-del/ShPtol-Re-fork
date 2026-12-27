import { AiTakeoverPanel } from '../ui/aiTakeover.js';
// Game screen — every in-match screen, dispatched by m.public.phase (DESIGN §10):
//   INFO_CHECK → Briefing (screens/briefing.js), BAND_DRAFT → Band draft (screens/bandDraft.js),
//   RESULT / m.result → the settlement flow (screens/settle.js), everything else → MatchScreen below.
//
// MatchScreen = full-screen field view (render engine per DESIGN §9, DOM fallback when it can't load)
// with the DOM HUD layered on top: top bar, bond strip + popup, team panel (click = g.watch), effects,
// shop bar (prep), merge-reward and 机变 overlays, detail panel, enemy / match-info drawer, combat HUD
// (DP, "作战结束，等待队友完成作战" + teammates' progress, observing pill, 联防 / 最终攻势 ‹ › camera halves),
// phase banners — the round plate at 回合开始 and the 联防 plate (ui/matchPopups.js) —, the round's result box at SETTLE (官方「作战结束」 + 「全员无伤！」 / 「生命值减少 −N」 and the BATTLEOVER sound;
// GitHub #235, PR #112), ticker, emote wheel + bubbles,
// settings, exit flow. Drag & drop from the view: pieceDrop on a board tile (also the piece's own tile) opens the
// direction wheel (ui/facingWheel.js, research 09 §1.2) and its release sends g.move {uid, to, dir} (g.art {…, dir}
// for 画卷); pieceDrop on a bench slot → g.move; items → g.equip (confirm when replacing) / g.art. Equipment
// released over an operator's sprite equips that operator even when the tile under the pointer is the one behind
// it; a refused drop toasts the reason (gameLogic dropFailureReason / canPlace). Tapping an own piece selects it:
// its underframe (ui/underframe.js: 撤退 / 出售 +N / 销毁), its rotated range tiles and its detail card; right-click /
// long-press opens the detail card only. There is no drag-to-sell. The own board is drawn and checked with the
// player's stage overrides (terrain 机变 cards: gameLogic stageOverrides / effectiveStage); in a boss round's prep the
// legality reads the player's half of the boss field (gameLogic deployFieldOf, user playtest #5 item 7).
// Shortcuts: R refresh, F freeze, D level-up, Space ready, Esc closes the topmost popup.
// The UI never mutates match state locally; it re-renders from m.public / m.private / m.field pushes.
// Official versions (DESIGN §35.23): a match of another version waits (正在载入模拟数据…) until the page shows that
// version's checked data (content.js — a spectator joining a running match, a reload or a resume would otherwise draw
// the frames with the lobby's data, whose chess ids name other operators); the settlement screen shows the room's
// version vote (ui/versionVote.js), so a doctor still reading the result can vote.
// Client-side combat (DESIGN §14, m.public.combatMode 'client'): battles are simulated in this browser by
// battle/runner.js, which publishes the battle's field meta into store.match.field and feeds the view the same b.snap /
// b.ev frames the server used to stream. Observing follows research 09 §3.1 (battle/observe.js): no looking elsewhere
// while the own normal battle runs; afterwards a teammate row → 前往查看 → a local replica, 返回战场 goes back; in
// 联防 / 最终攻势 the ‹ › pill switches the camera between the field's halves and 全景.
// Enemy preview pen (research 09 §2 / §6.2 item 3): in 休整期 the next round's enemies stand in the pen at the top right
// of the prep view (render/app.js: the prep camera shows it, the battle cameras do not — the maintainer's decision of
// 2026-10-15); the right HUD 🔍▶▶ pans the camera to the pen (view.setCamera('pen')); the left button turns into 🔍◀◀
// and returns to the camera in use before (the grey right button, Esc or any camera change of the game flow return
// too). The shop bar folds away while the pen is shown and comes back as it was. Tapping an enemy in the pen (view
// pieceClick with `enemyKey` / a `preview` enemy unit) opens its detail card; the old enemy list lives on as the 敌方情报
// tab of the 本局信息 dialog (left 🔍).
// Every camera request of this screen goes through setCam (it remembers the camera the pen returns to);
// `.gm[data-camera]` mirrors the current camera kind (E2E / styling). Folding the shop bar (收起) on the own prep board
// flies the camera to the official shop-collapsed framing and unfolding back to the shop camera (public issue #5:
// gameLogic prepCameraFor / foldCamera — never over the pen, a teammate's board or a battle; deferred while a piece is
// dragged or its direction is chosen). A deploy is the other way round (GitHub #602, PR #646 by @Euqorab): picking up a
// piece on the own prep board, and a legal drop's direction wheel, fold the shop bar for as long as they last and zoom
// to that framing at once (gameLogic deployFoldsShop) while 设置「部署时收起商店」 is on (the default). Off, the pickup
// changes neither the shop's fold nor the camera. Turning it off mid-drag gives both back on that frame
// (gameLogic deployZoomStep / prepDeployCamera). Opening 敌方情报 while the piece is still held does not spend
// that frame: the zoom stays owed until the pen closes (deployZoomRemember). [ASSUMED] The player's own fold
// state comes back after. The fold flights take FOLD_CAMERA_MS (render/app/tune.js), not the generic camera flight.
// Equipment dropped on an operator whose two slots are used opens the equip-replace dialog (ui/equipReplace.js): the
// player picks the equipped item to destroy → g.equip {itemUid, targetUid, replaceUid}; 取消 sends nothing. 销毁 is only
// offered for loose items (equipped ones are locked, ui/facing.js itemDestroyable).
// Solo battles (ui/matchStatus.js pauseAvailable): the top bar's pause button / Space send g.pause {on}; m.public.paused
// shows the paused overlay (继续作战 / 放弃模拟) and freezes the HUD clocks. Boss rounds: the top bar shows the level's
// 120 s countdown and the red DOT overtime warning (m.public.overtimeAt).
// User playtest #3: the own LP drops live while the own battle's enemies enter the blue gate (item 2: the runner's
// state().leaks → ui/hud.js liveLp → top bar + own team row; teammates' rows from m.public players[].pendingLp; in 联防 a
// leaker's enemies still standing — runner state().uniteLeft / m.public players[].uniteLeft, the ×N tag — user
// playtest #6 item 7); while the temp overflow row (临时整备区) holds pieces it is framed and labelled on the board
// (ui/underframe.js TempRowNotice) and 准备就绪 / Space say why they are refused (item 3).
// User playtest #4: the detail card shows live stats (item 7) — in battle the local sim's unit (battle/runner.js
// unitStats), in prep an own board unit's start-of-battle stats (g.unitStats → m.unitStats); 机变 cards take two taps
// (item 2, ui/choiceOverlay.js).
// Merges (user playtest #6 follow-up, PRTS 卫戍协议/帮助 "若消耗已部署至作战区的干员，则发送至作战区对应位置"): a shop /
// reward card armed for a purchase that completes a merge lights, in gold, the board tile its elite will take (the
// deployed copy that deploys first, gameLogic.mergeTarget — none when no copy is deployed: the elite goes to the hand);
// the elite then appears there with the promotion cue (render/app.js setPrep → fx.promote).
// Round start (PR #416 by @Cromemadnd; the maintainer's confirmation from official play, 2026-10-13): in 回合开始 the own
// board's pieces replay their Start clip and landing sound one after another in deployment order, once per round and on
// the own board only (gameLogic roundStartReplay → render/app.js replayDeploys); a purchase and a move onto or across the
// board play it too ([ASSUMED], the PR author's account: render/app.js setPrep).
// The bond strip, its popup and a unit card's bond chips follow the player on screen (DESIGN §20.15, ui/watchBonds.js):
// a scouted / watched / auto-observed teammate's field → that teammate's bonds (m.public players[].bonds, tagged
// "👁 name"); 联防 / 最终攻势 → the player on the ‹ › half (全景: yours when you fight there, else the teammate picked
// with 前往查看 — `watchWho` — or the field's first player, never the viewer's own); in battle with the live layers of
// the battle on screen (battle/runner.js state().bondLayers). Picking a teammate on such a field (a 联防 leaker, an
// eliminated spectator) frames their half and keeps the ‹ › pill (with 返回战场); an open bond popup closes when the
// strip changes hands.
// Spectator seats (community report #26, a remake feature): a spectator has no m.private and plays like an ELIMINATED
// player — no shop, no ready, no emotes (▸ [ASSUMED] off), the server auto-observes the first field of every battle, a
// team row → 前往查看 any player; in 休整期 / 机变 / round start it is shown the first player's board by itself (once per
// phase). Its pill reads 观战中, never "你已被淘汰"; its exit only leaves the seat (ui/matchChrome.js ExitModal).

import { useCallback, useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { bannerBlocking, onBannerBlocking } from '../ui/dynamicUi/bannerLock.js';
import { PHASE, GEO, ITEM_SELL_PRICE, BATTLE_SPEED_NORMAL, BATTLE_SPEED_FAST } from '../../../shared/constants.js';
import { ruleOption } from '../../../shared/plugins/rules.js';
import { html, Spinner, Icon, Button, confirmDialog, closeAllDialogs, useTicker, useLeaving } from '../ui/components.js';
import { useGameData, GIcon } from '../ui/gameComponents.js';
import { useFieldView } from '../ui/fieldHost.js';
import { getLogicalViewport, toLogicalRect } from '../ui/viewportScale.js';
import { TopBar, liveLp, ownLeaks, uniteRemaining, tempInfo, tempReadyReason } from '../ui/hud.js';
import { BondStrip, BondPopup } from '../ui/bondStrip.js';
import { RhineDock } from '../ui/rhineDock.js';
import { TeamPanel, flyOpsFor, flyOpChessId, mergeFlyOps } from '../ui/teamPanel.js';
import { ShopBar } from '../ui/shopBar.js';
import { CrisisShopLine } from '../ui/crisisShopLine.js';
import { selectedBondTimers } from '../ui/bondTimers.js';
import { DetailPanel, resolveDetail } from '../ui/detailPanel.js';
import { RewardOverlay } from '../ui/rewardOverlay.js';
import { DownedPlate, downedDue, preloadDownedArt, downedArtReady } from '../ui/downedPlate.js';
import { OfferOverlay, offerBlocksPrep } from '../ui/offerOverlay.js';
import { ChoiceOverlay, spMarks } from '../ui/choiceOverlay.js';
// ★ 2026-11-27 需求（05:00）：绿镜不再弹小块 dialog，而是进入整屏「确认本局信息」界面（MatchInfoScreen，
//   布局复刻开局 briefing，右上角白框 X 返回）；原来那一小块里的「敌方情报」tab 已整段摘出为
//   ui/enemyInfoPanel.js 的 EnemyInfoPanel，改由橙镜（btn_check_enemy，进敌方场地时）弹出在橙镜下方。
//   旧名 EnemyDrawer 在该文件里已不存在 —— 继续 import 它会让 ESM 在**链接阶段**就抛 SyntaxError，
//   整个前端白屏（实测：does not provide an export named 'EnemyDrawer'）。
import { MatchInfoScreen } from '../ui/enemyDrawer.js';
import { EnemyInfoPanel } from '../ui/enemyInfoPanel.js';
import { Ticker } from '../ui/ticker.js';
import { BattlePromptHost, NativeHudLoseHpHook } from '../ui/dynamicUi/BattlePromptHost.js';
import { isPointInSellZone } from '../ui/dynamicUi/ShopSellZone.js';
import { EmoteWheel, EmoteBarrage, emotePrefsStore } from '../ui/emotes.js';
import { ChatWindow, ChatBarrage } from '../ui/chat.js';
import { appendNotice, showRoundNotices } from '../ui/matchNotices.js';
import { hotkeyLabel } from '../ui/gameLogic/shortcuts.js';
import { EffectsList } from '../ui/effectsList.js';
import { CommandDraft } from '../ui/bandCommand.js';
import { NativeBandSkill } from '../ui/nativeBandSkill.js';
import { NativeBossDamageRank } from '../ui/nativeBossDamageRank.js';
import { RelicCollection, RelicChoice, ownerRelics, revivalTargets } from '../ui/relicPanel.js';
import { CombatHud } from '../ui/combatHud.js';
import { CombatMetricsPanel } from '../ui/combatMetrics.js';
import { SettingsModal, settingsStore, useSettings } from '../ui/settings.js';
import { ExitModal, AwayOverlay, awayStore } from '../ui/matchChrome.js';
import { openGuide } from '../ui/guide.js';
import { actions, onRefreshBusy } from '../ui/gameActions.js';
import { CheatBall } from '../ui/cheats.js';
import { FacingWheel, holdPiece, setPieceDir, syncPieceDirs, showRange, useTileScreen } from '../ui/facingWheel.js';
import { Underframe, underframeRect, TempRowNotice } from '../ui/underframe.js';
import { StandInTags } from './game/standInTags.js';
import { needsFacing, facingIntent, previewGrid, pieceDir, underframeActions, retreatSlot, itemDestroyable } from '../ui/facing.js';
import { EquipReplaceDialog, replaceRequest, replaceIntent } from '../ui/equipReplace.js';
import { pauseAvailable, speedAvailable, pauseShortcutAvailable, voteStatus, isPaused, frozenNow } from '../ui/matchStatus.js';
import { pieceTile } from '../render/drag.js';
import { FOLD_CAMERA_MS } from '../render/app/tune.js';
import {
  phaseMode, isCombatPhase, showDeadPill, isBossPhase, placementContext, canPlace, boardTargets, dropIntent,
  battleOverSfx,
  snapHud, activeBubbles, shortcutFor, shortcutBlocked, prepShortcutsSuspended, closesOnFieldPress, phaseTotalSeconds, homeFieldId, ownFieldId, normalizeSp, normalizePersonalChoice, sortedPlayers,
  terrainInfo, deviceInfo, deviceTipAt, noteDeviceUnits, deviceUnitsForEntry,
  countdownState, shopBlockReason, stageOverrides, effectiveStage, watchTarget, dropFailureReason,
  previewEnemyKey, prepCamera, prepCameraFor, deployFoldsShop, deployZoomStep, deployZoomRemember, prepDeployCamera, deployFieldOf, fieldTile, panelSide, panelSlots, bondPopupPlace, unitLoadout, deployedRecord,
  mergeTarget, modeOffBonds, readyOverflowPrompt, readyFundsPrompt, readyShopFold, ownerBandId, ownDiyRecord, ownStandIn, roundStartReplay, heldDraftPub,
} from '../ui/gameLogic.js';
// 整备阶段改技能（三.2）：提交走既有的 room.loadout —— 只改技能，不动模组。
import { loadoutStore, setEntries, sendMatchLoadout, prepLoadoutAllowed } from '../ui/loadoutSync.js';
import { loadoutOptions } from '../../../shared/protocol.js';
import { toast } from '../ui/toasts.js';
import { researchRange } from '../../../shared/rhineRange.js';
import { BriefingScreen } from './briefing.js';
import { BandDraftScreen } from './bandDraft.js';
import { DiyCheckScreen } from './diyCheck.js';
import { NativeBattleReadyOverlay } from '../ui/nativeBattleReady.js';
import { NativePrepareShell, preloadPrepareNativeUi } from '../ui/nativePrepareShell.js';
import { preloadNativeAutocheUi, loadNativeClips } from '../ui/nativeAutocheUi.js';
import { ResultScreen } from './settle.js';
import { net } from '../net.js';
import { store, useStore, shallowEqual, serverNow, isSpectating } from '../store.js';
import { battleRunner } from '../battle/runner.js';
import '../ui/pluginFrame.js';
import { isClientCombat, observeTarget, teammateProgress, cameraLayers, layerCamera, loneHalf, sidesOf, resumedWatch, followedScout } from '../battle/observe.js';
import { screenStrip, playerBonds, playerLayer, detailBondOwner, toggleBond, popupView } from '../ui/watchBonds.js';
import { data, getMode } from '../data.js';
import { audio, resultSpeaker, resultVoiceSlot } from '../audio.js';
import { useDocClass, FullscreenButton, reducedMotion } from '../ui/device.js';
// MatchEnded, PausedOverlay, the highlight styles and keepEarly live in ./game/*.js.
import { HUD_HZ_MS, MERGE_HL, SEL_RANGE, DRAG_RANGE, cx, createHudStore, hudEqual, topBarHudEqual } from './game/marks.js';
import { keepEarly, audioEarly } from './game/early.js';
import { MatchEnded, PausedOverlay } from './game/overlays.js';
import { inspectRange } from './game/range.js';
import { t, tParts } from '../../../shared/i18n.js';
import { contentSet } from '../content.js';
import { DEFAULT_VERSION, shownVersion } from '../versions.js';
import { VersionVote } from '../ui/versionVote.js';
import { TestConsole } from '../ui/testConsole.js';

// 作战统计 is opt-in (settings `combatMetrics`, default off). The runner does not import the settings store;
// this screen pushes the switch. Outside a browser battleRunner is null, so this is a no-op.
if (battleRunner) {
  const applyCombatMetrics = (s) => battleRunner.setCombatMetrics(s?.combatMetrics === true);
  applyCombatMetrics(settingsStore.get());
  settingsStore.subscribe(applyCombatMetrics);
}

/**
 * The pre-game's end inside the official BATTLE_CHECK (activity_table autoChessData.enterStepList: BATTLE_CHECK, 协议启动,
 * time 3 → data/config.json timers.battleCheck 3; the maintainer's decision of 2026-10-21): once the draft is over the
 * draft screen stays DRAFT_HOLD_MS on 已选定策略 / 策略选择完成 · 正在进入模拟…, then BATTLE_CHECK ends and 回合开始 opens
 * with its round plate, inside 回合开始's 2 s (PR #643 holds 1.6 s on the draft, read off the footage; this client needs
 * no 协议启动！ splash to load the battle behind, so the whole 3 s is the draft hold plus the round plate's room).
 *
 * ★ 第 181 轮：协议启动！ 的画面层（ui/protocolBoot.js 的 ProtocolBoot 组件、BOOT_MIN_MS、BOOT_LEAVE_MS）已删除。
 *   用户原话：「先把这套新交接动画UI替换掉项目里旧的那一套，把旧的删除」
 *   protocolBoot.js 只保留素材预载 / ready 钩子（请选择策略的 turnBanner 依赖它们）。
 */
export const DRAFT_HOLD_MS = 700;
export const DIY_HOLD_MS = 950;

/** Subscribes to high-frequency battle HUD snapshots so GameScreen never re-renders on DP / kill / boss ticks. */
function HudConsumer({ feed, eq = hudEqual, render }) {
  const [hud, setHud] = useState(() => feed.get());
  useEffect(() => {
    const cur = feed.get();
    setHud((prev) => (eq(prev, cur) ? prev : cur));
    return feed.subscribe((next) => setHud((prev) => (eq(prev, next) ? prev : next)));
  }, [feed, eq]);
  return render(hud);
}

/** Router for the in-match screens. */
export function GameScreen() {
  const pub = useStore((s) => s.match.public);
  const hasResult = useStore((s) => !!s.match.result);
  const ended = useStore((s) => !!s.room && !s.room.inMatch && !!s.match.public);
  const away = useStore((s) => s.away, Object.is, awayStore);
  const autoplay = useStore((s) => !!(Array.isArray(s.match.public?.players) && s.match.public.players.find((p) => p && p.playerId === s.me.playerId)?.autoplay));
  const gd = useGameData();
  // another official version: its checked data on the page first (see the header)
  const version = useStore((s) => { const v = shownVersion(s); return v !== DEFAULT_VERSION ? v : null; });
  const versionState = useStore((c) => (c.kind === 'version' && c.version === version ? c.status : 'loading'), Object.is, contentSet);
  const versionReady = !version || versionState === 'ready';
  const voteRoom = useStore((s) => (s.room?.versionVote && !s.room.inMatch ? s.room : null));
  // 已选定策略 (PR #643, the event's draft end, video 7:36–7:44): once the draft is over the screen stays DRAFT_HOLD_MS on
  // 策略选择完成 · 正在进入模拟… with the pick, from the last draft snapshot (m.public.draft is gone after BAND_DRAFT),
  // then 协议启动！ — both inside BATTLE_CHECK's official 3 s (see DRAFT_HOLD_MS). Decided while rendering, so the match
  // screen mounts once; none with reduced motion or into a result.
  const liveMode = pub ? phaseMode(pub.phase) : null;
  const lastDraft = useRef(null);
  const hold = useRef(null);                             // { until, pub } while the draft screen is held
  const lastDiy = useRef(null);
  const diyHold = useRef(null);                          // { until } while solo 3/3 plays its confirm morph
  const [, endHold] = useState(0);
  const prevPregame = useRef(false);
  const [battleReadyOpen, setBattleReadyOpen] = useState(false);
  const [showWaitSpinner, setShowWaitSpinner] = useState(false);
  useEffect(() => {
    preloadPrepareNativeUi().catch(() => {});
    preloadNativeAutocheUi().catch(() => {});
    loadNativeClips().catch(() => {});
  }, []);
  const waitingData = !pub || !gd.ready || !versionReady;
  useEffect(() => {
    if (!waitingData) { setShowWaitSpinner(false); return undefined; }
    if (versionState === 'failed' && version) { setShowWaitSpinner(true); return undefined; }
    const id = setTimeout(() => setShowWaitSpinner(true), 250);
    return () => clearTimeout(id);
  }, [waitingData, versionState, version]);
  if (liveMode === 'draft' && pub?.draft) { lastDraft.current = pub; hold.current = null; }
  else if (lastDraft.current && pub) {
    if (liveMode !== 'result' && !reducedMotion()) hold.current = { until: Date.now() + DRAFT_HOLD_MS, pub: heldDraftPub(lastDraft.current, pub) };
    lastDraft.current = null;
  }
  const held = hold.current && hold.current.until > Date.now() && liveMode !== 'result' ? hold.current.pub : null;

  if (liveMode === 'diyCheck' && !held) { lastDiy.current = pub; diyHold.current = null; }
  else if (lastDiy.current && pub && !held) {
    if (liveMode !== 'result' && liveMode !== 'briefing' && liveMode !== 'draft' && !reducedMotion()) {
      diyHold.current = { until: Date.now() + DIY_HOLD_MS };
    }
    lastDiy.current = null;
  }
  const heldDiy = !!(diyHold.current && diyHold.current.until > Date.now() && liveMode !== 'result');

  const inPregame = liveMode === 'briefing' || liveMode === 'draft' || liveMode === 'diyCheck' || !!held || heldDiy;
  const startingReady = !inPregame && prevPregame.current && !!liveMode && liveMode !== 'result' && !reducedMotion();
  useEffect(() => {
    if (inPregame) {
      prevPregame.current = true;
      setBattleReadyOpen(false);
    } else if (prevPregame.current && liveMode && liveMode !== 'result' && !reducedMotion()) {
      prevPregame.current = false;
      setBattleReadyOpen(true);
    }
  }, [inPregame, liveMode]);
  useEffect(() => {
    if (!held) return undefined;
    const id = setTimeout(() => { hold.current = null; endHold((n) => n + 1); }, Math.max(0, hold.current.until - Date.now()));
    return () => clearTimeout(id);
  }, [held]);
  useEffect(() => {
    if (!heldDiy) return undefined;
    const id = setTimeout(() => { diyHold.current = null; endHold((n) => n + 1); }, Math.max(0, diyHold.current.until - Date.now()));
    return () => clearTimeout(id);
  }, [heldDiy]);
  const mode = pub ? phaseMode(pub.phase) : null;
  const showResult = !waitingData && (hasResult || mode === 'result');
  let pregameBody = null;
  if (!waitingData && !showResult) {
    if (mode === 'briefing') pregameBody = html`<${BriefingScreen} />`;
    else if (mode === 'draft' || held) pregameBody = html`<${BandDraftScreen} held=${held} />`;
    else if (mode === 'diyCheck' || heldDiy) pregameBody = html`<${DiyCheckScreen} held=${heldDiy} />`;
  }
  const showReadyOverlay = !waitingData && (battleReadyOpen || startingReady) && !showResult && !inPregame;
  const showMatch = !waitingData && !showResult && !pregameBody;
  const shellOpen = waitingData || !!pregameBody || showReadyOverlay;
  const showSpinner = showWaitSpinner || (versionState === 'failed' && !!version);
  return html`
    ${showResult ? html`<${ResultScreen} />` : null}
    ${showMatch ? html`<${MatchScreen} readyOverlayOpen=${showReadyOverlay} />` : null}
    ${shellOpen ? html`<${NativePrepareShell} key="prep-shell" animated=${!showReadyOverlay} className=${showReadyOverlay ? 'is-ready-overlay' : ''}>
      ${waitingData ? html`<div class=${`screen gload prep-gload${showSpinner ? ' is-visible' : ''}`}>
        ${showSpinner ? html`<${Spinner} size="lg" label=${pub ? 'LOADING DATA' : 'ENTERING SIMULATION'} />
          <p class="t-lo">${versionState === 'failed' && version ? t('版本数据未能通过校验，请刷新页面重试') : pub ? t('正在载入模拟数据…') : t('正在进入模拟…')}</p>` : null}
      </div>` : null}
      ${pregameBody}
      ${showReadyOverlay ? html`<${NativeBattleReadyOverlay} pub=${pub} gd=${gd} onDone=${() => setBattleReadyOpen(false)} />` : null}
    <//>` : null}
    ${voteRoom && showResult ? html`<${VersionVote} room=${voteRoom} class="vervote--float" />` : null}
    ${(away || autoplay) && !waitingData && !showResult && !ended ? html`<${AwayOverlay} />` : null}
    ${ended && !waitingData && !showResult ? html`<${MatchEnded} />` : null}
    ${!waitingData && !showResult ? html`<${TestConsole} />` : null}`;
}

// ---- match screen ----------------------------------------------------------------------------------------

/** A card of a unit of the battle on screen: a unit's, or a crate's / turret's (a device card with its `unitId`, #228). */
const inBattleCard = (d) => d?.kind === 'unit' || (d?.kind === 'device' && d.device?.unitId != null);

function MatchScreen({ readyOverlayOpen = false } = {}) {
  useDocClass('sp-in-match');
  const pub = useStore((s) => s.match.public);
  const priv = useStore((s) => s.match.private);
  const peek = useStore((s) => s.match.peek);
  const field = useStore((s) => s.match.field);
  const myId = useStore((s) => s.me.playerId);
  const conn = useStore((s) => s.connection, shallowEqual);
  const emotes = useStore((s) => s.emotes);
  // 弹幕 (fork): the switch lives in the emote panel; subscribing to its store is what makes flipping it show/hide the
  // falling layer at once (the preference itself is in localStorage, which notifies nothing)
  const barrage = useStore((s) => s.barrage, Object.is, emotePrefsStore);
  const roomSolo = useStore((s) => s.room?.mode === 'solo');
  const spectator = useStore((s) => isSpectating(s.room, s.me.playerId));
  const playerSettings = useSettings();
  const metricsSetting = playerSettings.combatMetrics === true;
  // 聊天弹幕 (fork, 需求方 2026-10-17): there is NO switch of its own — it follows the emote panel's 「弹幕」 switch
  // (`emotePrefsStore`, the same store the falling emote layer reads), so one control turns on both layers. `barrage`
  // above is already that store's value.
  const chatBarrage = barrage;
  // gameplay plugins (DESIGN §32.6): the HUD corner's MOD mark — re-rendered only when the room's content changes
  const modRoom = useStore((s) => (s.room?.content?.vanilla === false ? s.room : null), (a, b) => (a?.content ?? null) === (b?.content ?? null));
  // the room's spectator seats for the top bar's 观战席 capsule (ui/hud.js SpectatorPill; GitHub #120): room.state keeps coming
  // during the match, the list is replaced only when a seat changes — shallowEqual keeps an unrelated push from re-rendering
  const specFacts = useStore((s) => ({
    list: Array.isArray(s.room?.spectators) ? s.room.spectators : null,
    isHost: !!s.room && s.room.hostId === s.me.playerId,
  }), shallowEqual);
  const gd = useGameData();

  const hostRef = useRef(null);
  const barRef = useRef(null);
  // 局内技能切换的去抖计时器（连点几次只发最后一次；见 skillPicker 的 onPick）
  const skillPickTimerRef = useRef({ id: 0 });
  useEffect(() => () => {
    if (skillPickTimerRef.current.id) {
      clearTimeout(skillPickTimerRef.current.id);
      skillPickTimerRef.current.id = 0;
    }
  }, []);
  const hudElRef = useRef(null);                         // .gm__hud (inside the safe-area insets: the panels' frame)
  // 局内界面入场（上游 `gm__hud.is-enter` 的逐件错峰编排，game.css 的 gtop-* 一组）：
  // 挂上 is-enter 播放一次，等最后一拍（shopbar 460ms 延迟 + 460ms）结束后摘掉，之后的 DOM 变化不再重播。
  const [hudEnter, setHudEnter] = useState(true);
  useEffect(() => {
    const id = setTimeout(() => setHudEnter(false), 1000);
    return () => clearTimeout(id);
  }, []);
  const { view, kind: viewKind } = useFieldView(hostRef);

  const [watching, setWatching] = useState(null);        // fieldId the player chose to watch (null = home)
  const [watchWho, setWatchWho] = useState(null);        // { fieldId, playerId }: the teammate picked with 前往查看
  // ★ 2026-11-27：drawer 不再有 'enemies' 这个值 —— 敌方情报已从那个 dialog 里摘成独立面板（下方 enemyPanel）。
  //   现在只表示「整屏确认本局信息」开着没有（'info' | null），保留字符串形态是因为 hud.js 的
  //   checkButtons({ infoOpen: !!drawer }) 与顶栏按钮的 is-on 态都按真值判断，改布尔要动顶栏契约。
  const [drawer, setDrawer] = useState(null);            // 'info' | null（整屏确认本局信息）
  const drawerLeave = useLeaving(!!drawer, 180);
  // 橙镜弹出的敌方情报锚点 = 橙镜按钮的视口矩形；null 表示不显示。进敌方场地（pen）时显示，
  // 返回玩家战场时由 togglePen(false) 清空（需求原话：「返回玩家战场时自动隐藏敌方信息面板」）。
  const [enemyAnchor, setEnemyAnchor] = useState(null);
  const [bondOpen, setBondOpen] = useState(null);        // { id, ownerId, from }: the bond popup and whose bond it shows
  const [bondsCollapsed, setBondsCollapsed] = useState(false);
  const [detail, setDetail] = useState(null);            // detail target
  // every shop / reward card opened by a tap is a new tap — `tap` in the target: two cards of one operator (the pool
  // deals duplicates) carry the same chess id and no piece, and each must say its 选中干员 (detailPanel selectVoiceKey)
  const cardTap = useRef(0);
  const [collapsed, setCollapsed] = useState(false);
  // 莱茵科技 (owner request 2026-10-15): which of the two the shop slot shows — the 商店干员表 (default) or the 莱茵生命
  // 科研装置 picker. Session state, like 收起: it is a view choice, not a game decision, so it is not persisted.
  const [rhineOpen, setRhineOpen] = useState(false);
  // 危机合约的局内信息行默认展开（official CrisisShopLine 的 expanded 默认 true）
  const [crisisLineOpen, setCrisisLineOpen] = useState(true);
  // GitHub #501: a g.refresh is still waiting for its reply — the shop's 刷新 button dims while it is (gameActions.js
  // single-flights the intent; the R hotkey is dropped by the same guard)
  const [refreshBusy, setRefreshBusy] = useState(false);
  useEffect(() => onRefreshBusy(setRefreshBusy), []);
  const [rewardMin, setRewardMin] = useState(false);
  // 作战统计 (battle/metrics.js): a client-only local damage/healing panel — never uploaded to the server.
  // Off unless the setting is on. A gameplay-plugin room (modRoom: content.vanilla === false) is simulated in a
  // Worker, which has no damaged/heal data, so the button stays hidden. The hud.right ui-slot is not this gate.
  const [metricsOpen, setMetricsOpen] = useState(false);
  const showMetrics = metricsSetting && !modRoom && !spectator;
  useEffect(() => { if (!showMetrics) setMetricsOpen(false); }, [showMetrics]);
  const [emoteOpen, setEmoteOpen] = useState(false);
  // 在线聊天 (fork, 房主配置 `onlineChat`): the window's own state. `chatOn` is the room's option (m.public.hostConfig),
  // so every client of the room agrees on whether the window exists; `chatOpen` is this device's fold state.
  const chatOn = useStore((s) => s.match.public?.hostConfig?.onlineChat === true);
  const chatLines = useStore((s) => s.chat, shallowEqual);
  const chatRoom = useStore((s) => s.room, shallowEqual);
  const chatEvents = useStore(s => s.chatEvents, shallowEqual);
  const [chatOpen, setChatOpen] = useState(false);
  useEffect(() => { if (!chatOn) setChatOpen(false); }, [chatOn]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exitOpen, setExitOpen] = useState(false);
  const [drag, setDrag] = useState(null);                // { uid, kind, id } while dragging a piece
  const [dragSell, setDragSell] = useState({ state: 'idle', uid: null, kind: null, price: null, sellable: false, destroyable: false });
  const dragSellRef = useRef(dragSell);
  const sellZoneRef = useRef(null);
  const dragSellTimerRef = useRef(0);
  const setSellPhase = useCallback((next) => {
    clearTimeout(dragSellTimerRef.current);
    dragSellTimerRef.current = 0;
    const prev = dragSellRef.current;
    const value = typeof next === 'function' ? next(prev) : next;
    dragSellRef.current = value;
    setDragSell(value);
  }, []);
  const finishSellPhase = useCallback((phase, delayMs) => {
    clearTimeout(dragSellTimerRef.current);
    const prev = dragSellRef.current;
    if (prev && prev.state !== 'idle') {
      const value = { ...prev, state: phase };
      dragSellRef.current = value;
      setDragSell(value);
    }
    dragSellTimerRef.current = setTimeout(() => {
      const idle = { state: 'idle', uid: null, kind: null, price: null, sellable: false, destroyable: false };
      dragSellRef.current = idle;
      setDragSell(idle);
    }, delayMs);
  }, []);
  useEffect(() => () => clearTimeout(dragSellTimerRef.current), []);
  const [facing, setFacing] = useState(null);            // direction step: { uid, piece, row, col, grid, name }
  const [sel, setSel] = useState(null);                  // tapped own piece: { uid }
  const [selBusy, setSelBusy] = useState(false);
  const pieceActionBusy = useRef(false);
  const buyPending = useRef(new Set());
  const [holdSeq, setHoldSeq] = useState(0);             // bumped when a held piece is released (re-apply the prep state)
  const hudFeedRef = useRef(null);
  if (!hudFeedRef.current) hudFeedRef.current = createHudStore(null);
  const hudFeed = hudFeedRef.current;
  const ticker = useStore((s) => s.ticker);
  const [avatarBubbles, setAvatarBubbles] = useState(() => new Map());
  const [hudLoseHp, setHudLoseHp] = useState(null);
  const loseHpSeq = useRef(0);
  // ★ 第 183 轮：局内阶段交接动画全套删除（用户：「把所有阶段交接动画都删除」）——
  //   banner / roundPop / resultBox / bossPlate 四个 state 随之消失，等待新的一套接入。
  const [readyBusy, setReadyBusy] = useState(false);
  const [spBusy, setSpBusy] = useState(null);
  const [spCollapsed, setSpCollapsed] = useState(false);
  const [personalBusy, setPersonalBusy] = useState(null); // { choiceId, idx }: an older request cannot clear a newer pick
  const [layer, setLayer] = useState('ALL');             // 联防 / 最终攻势 camera: 'L' | 'ALL' | 'R'
  const [pen, setPen] = useState(false);                 // the camera shows the enemy preview pen (research 09 §2)
  const [camKind, setCamKind] = useState('prep');        // kind of the last camera request (data-camera)
  const [replace, setReplace] = useState(null);          // equip-replace dialog: { request, resolve }
  const [pauseBusy, setPauseBusy] = useState(false);
  const [speedBusy, setSpeedBusy] = useState(false);
  const [armedCard, setArmedCard] = useState(null);     // the shop bar's armed card { kind, id } (merge tile cue)
  const cc = isClientCombat(pub);
  const battleState = useStore((s) => s.match.battle, shallowEqual); // local battle runner (client-side combat)

  const phase = pub?.phase;
  const mode = phaseMode(phase);
  const combat = isCombatPhase(phase);
  const solo = roomSolo || String(pub?.modeId || '').includes('single');
  const players = sortedPlayers(pub);
  const meP = players.find((p) => p.playerId === myId) || null;
  // a spectator seat watches like an eliminated player (it has no m.private and no row in m.public)
  const alive = spectator ? false : priv ? priv.alive !== false : meP?.alive !== false;
  // 协议已失效 (ui/downedPlate.js): once, when the player's own `alive` — as read from real data, never a reload's empty
  // first view — turns false while a teammate is still in; 继续观战 closes it, 离开模拟 opens the exit dialog
  const [downed, setDowned] = useState(false);
  const wasAlive = useRef(undefined);
  useEffect(() => { preloadDownedArt(); }, []);
  useEffect(() => {
    if (!spectator && !priv && !meP) return;
    const was = wasAlive.current;
    wasAlive.current = alive;
    if (downedArtReady() && downedDue({ was, alive, spectator, pub, myId })) setDowned(true);
  }, [alive, !!(priv || meP)]);
  const home = homeFieldId(pub, myId);
  const watchingOther = !!watching && watching !== home && watching !== ownFieldId(myId);
  // watching a teammate's prep board: the 本局信息 drawer shows THEIR 策略 in place of one's own (user playtest #2 item 2)
  const scoutPid = watchingOther && field?.prep && typeof field.fieldId === 'string' && field.fieldId.startsWith('n:') ? field.fieldId.slice(2) : null;
  const scoutBandId = scoutPid ? ownerBandId(pub, scoutPid) : null;
  const scoutBandOwner = scoutPid ? (players.find((p) => p.playerId === scoutPid)?.name || null) : null;
  const personalChoice = !spectator && alive ? normalizePersonalChoice(pub, priv, myId) : null;
  const hasPersonalChoice = !!personalChoice;
  const roomRules = useStore((s) => s.room?.content?.rules ?? null);
  // 局内「本局词条」用的合约数据（room.state.crisis：mode/tags/total/season/seed）。
  // ★ 不复用 modRoom —— 那个只在装玩法插件时才非空，普通房间恒为 null。
  const crisisSel = useStore((s) => s.room?.crisis ?? null);
  const morphMode = ruleOption(roomRules, 'morphPairing');
  const unequipAllow = ruleOption(roomRules, 'unequip') === 'allow';
  /**
   * 整备阶段改技能的**客户端闸门**。★ 这里不能直接用 `ruleOption(roomRules, 'prepLoadout') === 'prep'`：
   * 那条读的是**插件规则表**，而它的默认值（`RULE_SWITCHES.prepLoadout.options[0]`）是 `'locked'`；
   * fork 的 behaviour 层默认值却是 `'prep'`（需求方 2026-10-23「允许玩家在局内的整备阶段修改干员的技能」）。
   * 两套默认值相反 ⇒ 没装任何插件的普通房间会算出 `locked`，技能格永远不出现（需求方 2026-10-24 报的
   * 「你没有实现整备改技能」就是这个）。
   *
   * 判据必须与**服务端**同一条：`server/match/match/platform.js` 的 `loadoutPhasesFor()` 是
   * 「插件规则优先，没声明就回落到 behaviour 的生效档（现在是 prep）」。客户端读同一个落点 ——
   * `loadoutSync` 已经把它算好了（`prepLoadoutAllowed()`，由 `roomMods.js` 的 `setPrepLoadout` 写入）。
   */
  // ★ 开场横幅锁（用户需求：回合开始 / 联防 / 全局作战目标 的横幅播完之前，商店不展开、
  //   干员不落地、敌人不出门、玩家不能操作）。
  //
  // 状态源是 ui/dynamicUi/bannerLock.js，由 BattlePromptHost 依「中央提示轨道是否排空」驱动 ——
  //   与 HUD 入场用的 onCenterIdle 是同一个信号，所以真的是等动画播完，不是等一段写死的时长。
  // 订阅而非直接读：横幅播完时要让本屏重渲染，商店与各闸门才会跟着放开。
  const [bannerLocked, setBannerLocked] = useState(() => bannerBlocking());
  // ★ 首次入场闸门：初值就是 'wait'，所以首帧（父组件第一次渲染）它就成立。
  //   showShop 依赖它来消除「横幅刚出现时商店闪一下」—— 见下方 showShop 的注释。
  //   null | 'wait' | 'enter'；reduced-motion 下不等（null）。
  const [hudIn, setHudIn] = useState(() => (reducedMotion() ? null : 'wait')); // null | 'wait' | 'enter'
  useEffect(() => onBannerBlocking(setBannerLocked), []);
  const pendingCheat = useRef(false);
  const announceCheat = useCallback(() => {
    const { me } = store.get();
    pendingCheat.current = true;
    store.set(s => ({ chatEvents: appendNotice(s.chatEvents, {
      kind: 'cheat', playerId: me.playerId, name: me.name, local: true,
    }) }));
    actions.cheatOpened();
  }, []);
  const leakBase = useRef(null);
  const roundNo = pub?.round;
  const totalLeaks = priv?.stats?.leaks;
  useEffect(() => {
    if (settingsOpen || bannerLocked || !myId) return;
    if (pendingCheat.current) {
      pendingCheat.current = false;
      store.set(s => ({ chatEvents: s.chatEvents.map(l => l.kind === 'cheat' && l.playerId === myId
        ? { ...l, at: Date.now() } : l) }));
    }
  }, [settingsOpen, bannerLocked, myId]);
  useEffect(() => {
    if (!Number.isInteger(roundNo) || !myId) return;
    const base = leakBase.current;
    // Capture cumulative counted leaks before settlement. LP loss can be
    // capped or prevented by teammates and must not be used for this delta.
    if (!spectator && Number.isInteger(totalLeaks) && (phase === PHASE.PREP || phase === PHASE.COMBAT)) {
      if (phase === PHASE.PREP && base?.round === roundNo - 1 && base.id === myId && totalLeaks > base.total) {
        store.set(s => ({ chatEvents: appendNotice(s.chatEvents, {
          kind: 'leaks', playerId: myId, name: s.me.name, value: totalLeaks - base.total, round: base.round, local: true,
        }) }));
      }
      if (!base || base.id !== myId || roundNo < base.round || (phase === PHASE.COMBAT && base.round !== roundNo)) {
        leakBase.current = { round: roundNo, id: myId, total: totalLeaks };
      }
    }
    if (phase !== PHASE.PREP || bannerLocked || settingsOpen) return;
    const timer = setTimeout(() => {
      store.set(s => ({ chatEvents: showRoundNotices(s.chatEvents, roundNo - 1, Date.now(), s.match.public?.previousLeaks) }));
    }, 150);
    return () => clearTimeout(timer);
  }, [phase, roundNo, totalLeaks, myId, spectator, bannerLocked, settingsOpen]);

  const prepLoadoutOpen = prepLoadoutAllowed();
  const hasOffers = !!pub?.offers?.length;
  // ★ 横幅播放期间一律不可编辑（干员不能落地）。锁同 bannerLocked。
  const editable = !bannerLocked && !offerBlocksPrep(pub?.offers) && phase === PHASE.PREP && !!priv && alive && !priv.ready && !watchingOther && !hasPersonalChoice;
  // ★ 横幅播放期间商店不展开（等横幅播完）。
  // ★ 横幅期间不展开商店，且**首帧就不展开**。
  //
  // 两个条件各管一段，缺一就会闪：
  //   · hudIn !== 'wait' —— 首次入场闸门。它的初值就是 'wait'（见下方 hudIn 的 useState），
  //     所以父组件第一帧渲染时它就成立，商店从第一帧起就不在 DOM 里。
  //     只靠 bannerLocked 不够：那个值由子组件 BattlePromptHost 的 useEffect 置位，
  //     而子组件的 effect 晚于父组件首次渲染 —— 首帧 bannerLocked 仍是 false，商店会闪出一下再收起。
  //   · !bannerLocked —— 横幅在播期间（含后续轮次、BOSS、联防），由中央提示轨道驱动。
  // prefers-reduced-motion 下 hudIn 初值是 null（不等），此时仍由 bannerLocked 兜住，与 HUD 入场分支一致。
  const showShop = !bannerLocked && hudIn !== 'wait' && !!priv && alive && (phase === PHASE.PREP || phase === PHASE.SP_DRAFT || phase === PHASE.ROUND_START) && !watchingOther;
  // 联防默认不叠层（官方）；「联防不禁叠层」Mod 开关打开时，联防那一段不再置灰（m.public.mods，与 unitePhase.js 同一个开关）。
  const layersDisabled = (phase === PHASE.UNITE && !pub?.mods?.uniteLayers) || isBossPhase(phase);
  // 共享悬赏 off (房主配置, m.public.hostConfig.sharedBounty): a teammate's 悬赏 pick does not consume the card for me
  const sp = phase === PHASE.SP_DRAFT ? normalizeSp(pub?.sp, players, { shared: pub?.hostConfig?.sharedBounty !== false, myId }) : null;
  const total = phaseTotalSeconds(pub, gd.config, myId);
  // solo pause: offered in the own battle; while m.public.paused every HUD clock stops at the pause moment
  const paused = isPaused(pub);
  const pauseSeenRef = useRef(null);
  if (!paused) pauseSeenRef.current = null;
  else if (pauseSeenRef.current == null) pauseSeenRef.current = serverNow();
  const frozenAt = paused ? frozenNow(pub, serverNow(), pauseSeenRef.current) : null;
  // live LP (user playtest #3 item 2): the own normal battle's counted leaks — the local runner's count (authoritative
  // or display replica) and the server's m.public players[].pendingLp, whichever is further (both only grow during a
  // round; a display replica stands still while the player watches a teammate's field, the server's count then moves
  // on) — cost min(lpCapPerRound, n) at settlement; shown at once until the settled m.private lands (ui/hud.js liveLp
  // keeps the base between renders); 联防 (user playtest #6 item 7): a leaker's enemies still standing on the 联防 field —
  // the local replica's count while it runs, else m.public players[].uniteLeft (ui/hud.js uniteRemaining) — replace it;
  // the teammates' rows take the same local counts (`uniteLocal`, ui/teamPanel.js rowLp)
  const lpBaseRef = useRef(null);
  const localLeaks = battleState && battleState.leaks ? battleState.leaks[ownFieldId(myId)] : undefined;
  const uniteLocal = phase === PHASE.UNITE && battleState && battleState.uniteLeft ? battleState.uniteLeft : null;
  const leaker = phase === PHASE.UNITE && Array.isArray(pub?.unite?.leakers) && pub.unite.leakers.includes(myId);
  const localLeft = leaker && uniteLocal ? (uniteLocal[myId] ?? 0) : undefined;
  const liveLpNow = liveLp(lpBaseRef.current, {
    phase, round: pub?.round, lp: priv?.lp, statsLeaks: priv?.stats?.leaks, alive,
    leaks: ownLeaks(localLeaks, meP?.pendingLp), cap: gd.config?.lpCapPerRound,
    uniteLeft: leaker ? uniteRemaining(localLeft, meP?.uniteLeft) : null,
  });
  lpBaseRef.current = liveLpNow.base;
  // what this round's battle cost me, kept while it runs for the result box and the 战斗结束 sound at SETTLE (GitHub
  // #235, PR #112 by @Convey123): by then the settlement has landed (Match.flush sends m.private before the SETTLE
  // m.public) and the live count reads 0. A per-round MAXIMUM — leaks only grow within a round, and a frame that lands
  // after the settlement must not wipe a real count — and only for a player in the round (a spectator seat or an
  // eliminated player fights nothing and gets no box, ui/gameLogic/phases.js battleResultBox). `unite`: a 联防 ran.
  const roundLossRef = useRef(null);
  if (isCombatPhase(phase) && alive) {
    const prev = roundLossRef.current;
    const same = !!prev && prev.round === pub?.round;
    const leaks = ownLeaks(localLeaks, meP?.pendingLp);
    roundLossRef.current = {
      round: pub?.round,
      leaks: same ? Math.max(prev.leaks, leaks) : leaks,
      cap: gd.config?.lpCapPerRound,
      unite: phase === PHASE.UNITE || (same && prev.unite),
    };
  }

  // latest values for event handlers bound once
  const live = useRef({});
  // the field the own pieces are deployed on: the own board, or the player's half of the boss field in a boss round's
  // prep (user playtest #5 item 7: legality and the legal-tile highlights read THOSE tiles, like the server)
  const deployField = deployFieldOf(pub, myId);
  // the own pieces' records: a DIY slot the player filled is its 自选 operator (0.2.0, m.private.diy — position, range,
  // name; gameLogic/diy.js), every other chess its data record
  const ownChess = (id) => { const c = gd.chess(id); return ownDiyRecord(c, live.current.priv, { chess: data.get('chess'), backups: data.get('backups') }) || c; };
  // what the own pieces show (names and art of the facing wheel, the underframe, the equip-replace dialog): a chess the
  // player does not own is its stand-in (0.2.0 补位 — the owner's recall of the official mode, 2026-10-06); rules keep
  // ownChess (the composed record carries the chess's identity anyway)
  const ownShown = (id) => { const c = ownChess(id); return ownStandIn(c, live.current.priv, data.get('backups')) || c; };
  // 房主配置 装备可售卖 (m.public.hostConfig.itemSell): the underframe offers 出售 +1 for a loose item instead of 销毁
  const itemSell = pub?.hostConfig?.itemSell === true;
  // `data.locale()`: getChess reads the localized record. Without it a language switch mid-match keeps this context,
  // and anything that memoizes on it keeps the previous language's placement (GitHub #676).
  const placeCtx = useMemo(() => placementContext({
    priv, stage: gd.stage(pub?.stageId), editable, field: deployField, itemSell,
    getChess: (id) => { const c = gd.chess(id); return ownDiyRecord(c, priv, { chess: data.get('chess'), backups: data.get('backups') }) || c; },
    getToken: gd.token, getItem: gd.item, getEffect: gd.effect, backups: gd.backups, morphMode,
  // itemSell is the fork's 房主配置 装备可售卖 (placeCtx) and stays in the dep list beside upstream's own.
  }), [priv, pub?.stageId, editable, gd.ready, deployField, data.locale(), morphMode]);
  live.current = { pub, priv, field, view, editable, bannerLocked, hasPersonalChoice, placeCtx, watching, watchWho, watchingOther, home, myId, alive, spectator, detail, drawer, bondOpen, emoteOpen, settingsOpen, exitOpen, drag, facing, sel, selBusy, pen, collapsedNow: collapsed, localDone: false, canPause: false, paused };

  // ---- camera: every request goes through setCam, which remembers it for the pen's way back -----------------------
  // the own prep board: the normal board, or — in the prep of a boss round — the player's half of the boss field
  // (research 09 §1.2: the right-hand player's board mirrored; gameLogic prepCamera). The DOM fallback view keeps the
  // own board's layout there (every coordinate the UI handles is a board coordinate either way) and draws the tiles of
  // that half (ui/fallbackField.js: the legal fence tiles are floor, not the normal field's walls; user playtest #5 item 7).
  const prepCam = prepCamera(pub, myId);
  const prepCamKey = `${prepCam.kind}:${prepCam.opts.side}`;
  const prepCamSeen = useRef(prepCamKey);                // the prep camera last requested
  const camRef = useRef({ kind: 'prep', opts: { rect: { ...GEO.NORMAL_RECT }, side: 'L' } });
  // the previous frame applied the deploy zoom, so turning 设置「部署时收起商店」 off mid-drag can give it back.
  // It stays set when that release returns null only because the enemy pen is open (deployZoomRemember). [ASSUMED]
  const deployZoomedRef = useRef(false);
  const penRef = useRef({ on: false, collapsed: false });
  // shopFolded (the own prep board's folded-shop camera state) is derived with the prep-view flags below (showPrep).
  // 准备就绪 folds the shop bar, cancelling it unfolds the bar again (GitHub #138; gameLogic readyShopFold): the board is set,
  // the fight is what to look at — the board camera follows the fold like a hand-made one (the effect below). Inside the pen
  // the bar is folded for itself: the state it returns to is the one that changes.
  const readySeen = useRef(null);
  useEffect(() => {
    const cur = phase === PHASE.PREP && priv && alive && !watchingOther ? { round: pub?.round, ready: !!priv.ready } : null;
    const change = readyShopFold(readySeen.current, cur);
    readySeen.current = cur;
    if (!change) return;
    if (penRef.current.on) penRef.current.collapsed = change === 'fold';
    else setCollapsed(change === 'fold');
  }, [phase, pub?.round, priv?.ready, !!priv, alive, watchingOther]);
  const cancelFacingRef = useRef(() => {});
  const setCam = useCallback((kind, opts) => {
    // remembered without its flight time: the pen's way back (togglePen) repeats the framing, and a fold zoom's
    // FOLD_CAMERA_MS would replace the pen's own 0.25 s return (render/app.js PEN_CAMERA_MS)
    const { ms: _ms, instant: _instant, ...framing } = opts || {};
    camRef.current = { kind, opts: framing };
    setCamKind(kind);
    if (penRef.current.on) { penRef.current.on = false; setPen(false); setCollapsed(penRef.current.collapsed); }
    view?.setCamera(kind, opts);
  }, [view]);
  // 休整期 only; never while a piece is being placed (the wheel sits on a tile of the board camera)
  const penAvail = phase === PHASE.PREP && !!view && viewKind !== 'loading';
  /** Pan to the enemy preview pen (on) or back to the camera in use before (off). */
  const togglePen = useCallback((on) => {
    const P = penRef.current;
    if (!view || on === P.on) return;
    if (on) {
      const L = live.current;
      if (L.pub?.phase !== PHASE.PREP) return;
      if (L.facing) return;
      P.on = true;
      P.collapsed = L.collapsedNow;
      setPen(true);
      setSel(null);
      setDrawer(null);                                   // the pen replaces the list
      setBondOpen(null);                                 // the bond strip hides: its popup must not float over the pen
      setDetail((d) => (d?.kind === 'enemy' ? d : null)); // a shop card / unit card belongs to the board view
      setCollapsed(true);
      view.setCamera('pen', { side: camRef.current.opts?.side || 'L' });
      audio.sfx('click', { volume: 0.5 });
    } else {
      P.on = false;
      setPen(false);
      setEnemyAnchor(null);   // 返回玩家战场 ⇒ 敌方情报面板自动隐藏（需求原话）
      setCollapsed(P.collapsed);
      const c = camRef.current;
      view.setCamera(c.kind, c.opts);
      audio.sfx('back', { volume: 0.5 });
    }
  }, [view]);
  const togglePenRef = useRef(togglePen);
  togglePenRef.current = togglePen;

  // the stage as the own board looks: terrain 机变 cards open / reclassify tiles and remove crates (stageOverrides)
  const baseStage = gd.ready ? gd.stage(pub?.stageId) : null;
  const overrides = stageOverrides(priv, gd.effect);
  const overridesKey = JSON.stringify(overrides);
  const ownStage = useMemo(() => effectiveStage(baseStage, overrides), [baseStage, overridesKey]);

  // ---- field view wiring ---------------------------------------------------------------------------------
  const lastFieldRef = useRef(null);
  const viewModeRef = useRef(null);
  const snapUnitsRef = useRef(new Map());
  const bondTimerSnapRef = useRef(null);
  // the shown battle's device units (crates / “双眼皮” turrets: UnitInfo by id) — the meta's `units` plus the 'spawn' events,
  // for the tap on a device (gameLogic.deviceTipAt); the renderer's pick skips devices, a tap on one lands in tileClick
  const deviceUnitsRef = useRef(new Map());
  const hudRef = useRef(null);
  // b.ev / b.snap that arrive before the UI entered their field (the battle's first ticks race the m.public /
  // m.field re-render): kept per fieldId and replayed on enter so no unit's 'spawn' UnitInfo is ever lost.
  const evBufRef = useRef(new Map());   // fieldId → ev tuples since that field's m.field
  const snapBufRef = useRef(new Map()); // fieldId → latest snapshot
  // a new m.field for the field already on screen (a resync, or the runner re-showing it after a hidden-tab backlog
  // overflowed): its frames are buffered like a new field's until the enter effect re-enters it — enterBattle resets
  // the view, so a 'spawn' or form fx pushed in between used to be lost (placeholder views, the old model)
  const reentryRef = useRef(null);

  // prep rendering (own board) vs battle rendering (m.field). The field object present when prep starts is stale
  // (last round's battle): combat only enters an m.field pushed after that (a new object), and every new m.field
  // push (watch switch, reconnect) re-enters the battle view.
  const showPrep = (mode === 'prep' || mode === 'boot') && !watchingOther;

  // public issue #602: while a piece is picked up on the own prep board — a deploy / equip / reposition drag, or the
  // direction wheel a legal drop opens — the official client folds the shop and zooms to the shop-collapsed prep
  // camera (the same framing as 收起, left_prepare_camera_param), then gives the player's own shop state back. It is
  // derived from the interaction state only: `collapsed` (the 收起/展开 state) is never set by it.
  // 设置「部署时收起商店」 (default on). Off: a pickup changes neither the shop fold nor the camera.
  // Only an explicit false disables it. [ASSUMED] the label 「部署时收起商店」.
  const inspectedPiece = !drag && !facing && detail?.kind === 'piece' ? placeCtx.pieces.get(detail.uid) : null;
  const inspectedTile = inspectedPiece?.piece.kind === 'chess' ? pieceTile(inspectedPiece) : null;
  const inspectedCameraKey = inspectedTile ? `${inspectedTile.row},${inspectedTile.col},${inspectedPiece.area}` : '';
  const inspectFold = !!view && showPrep && !pen && !!inspectedTile && playerSettings.prepDeployFold !== false;
  const deployFold = deployFoldsShop({
    ownPrep: !!view && viewModeRef.current === 'prep' && showPrep, editable, pen, drag: !!drag, facing: !!facing,
    enabled: playerSettings.prepDeployFold !== false,
  });
  // the shop bar is shown folded (收起; the pen folds it for itself: the player's own state is the one it returns to) —
  // the own prep board then takes the official shop-collapsed camera (public issue #5, gameLogic prepCameraFor);
  // a deploy interaction folds it for the interaction's duration (public issue #602).
  const shopFolded = showShop && (pen ? penRef.current.collapsed : (collapsed || deployFold || inspectFold));
  // the shop bar / board layout's displayed fold: the player's 收起 state, temporarily folded while deploying.
  const barCollapsed = collapsed || deployFold;
  const choiceBarFold = phase === PHASE.SP_DRAFT || hasPersonalChoice;
  useEffect(() => { if (!sp && !personalChoice) setSpCollapsed(false); }, [!!sp, !!personalChoice]);

  // own board (prep, or a battle field the player fights on) → the stage with the player's overrides; a teammate's
  // board → the plain stage (their overrides are not known here)
  const shownField = showPrep ? null : field;
  const shownMembers = shownField ? ((Array.isArray(pub?.fields) ? pub.fields : []).find((f) => f && f.fieldId === shownField.fieldId)?.players
    || (Array.isArray(shownField.players) ? shownField.players : null)) : null;
  const ownView = showPrep || (shownField ? (shownMembers ? shownMembers.includes(myId) : shownField.fieldId === ownFieldId(myId)) : !watchingOther);
  // every field is fought on the round's battlefield — 联防 too, its terrain, crates and water included (0.2.1, the
  // owner's decision of 2026-10-07; 0.2.0 drew the escaped levels' empty road there and restored the board on leaving)
  useEffect(() => {
    if (!view) return;
    const st = ownView ? ownStage : baseStage;
    if (st) view.setStage(st);
  }, [view, ownView, ownStage, baseStage]);
  // the stage behind the board ON SCREEN — the own one (机变 overrides applied) or, while watching a teammate, the plain
  // one — and how a tapped BOARD tile maps to it (GitHub issue #184: tileClick → gameLogic.terrainInfo). Everywhere but a
  // boss-prep board the two spaces are the same: a 最终攻势 / 隐秘核心 battle renders the stage's own rows (GEO.BOSS_RECT),
  // 联防 / normal rects are stage rows; the boss PREP draws the player's half (stage rows 2–5) as board rows 9–12
  // (render/prepfield.js toDisp), which is exactly gameLogic.fieldTile.
  live.current.terrainStage = ownView ? ownStage : baseStage;
  live.current.terrainTile = showPrep && (deployField === 'bossL' || deployField === 'bossR')
    ? (row, col) => fieldTile(deployField, row, col)
    : (row, col) => [row, col];
  // a battle on screen (not the prep board, not a scouted prep board): its crates and turrets are device UNITS, found by
  // unit; everything else answers by the stage's own device entries (gameLogic.deviceTipAt / deviceInfo, #228)
  live.current.deviceBattle = !!shownField && !shownField.prep;
  const staleFieldRef = useRef(null);
  const enteredFieldRef = useRef(null);
  const enteredViewRef = useRef(null);
  const pressSel = useRef(null);                         // the selected piece when the current field press began
  useEffect(() => {
    if (showPrep) audio.stopPoolSounds();
    return () => audio.stopPoolSounds(); // battle exit or game-screen unmount, including while the renderer loads
  }, [showPrep]);
  useEffect(() => {
    // Read before a view change clears the refs. A later refresh of this same field (g.watch / reshow replaces the
    // field object) must still know which battle the device units already noted belong to.
    const previousFieldId = lastFieldRef.current;
    const previousDevices = deviceUnitsRef.current;
    if (enteredViewRef.current !== view) {
      // A replacement engine has no field, even when the match's m.field object did not change. While it loads,
      // buffer frames instead of sending them to a null/destroyed view; its subscription below asks for fresh meta.
      enteredViewRef.current = view;
      enteredFieldRef.current = null;
      lastFieldRef.current = null;
      viewModeRef.current = null;
      reentryRef.current = null;
    }
    if (!view) return;
    if (showPrep) {
      if (field?.prep) staleFieldRef.current = field; // a prep scouting board is never a battle to enter
      if (viewModeRef.current !== 'prep') {
        audio.stopBondCue('battle');
        // the battle we just left (or whatever was stored before mount) must not be re-entered next combat;
        // an m.field that arrives during prep (the upcoming battle) is a new object and will be entered
        staleFieldRef.current = field;
        const pc = prepCameraFor(pub, myId, shopFolded);
        setCam(pc.kind, pc.opts);
        prepCamSeen.current = prepCamKey;
        viewModeRef.current = 'prep';
        lastFieldRef.current = null;
        enteredFieldRef.current = null;
        reentryRef.current = null;
        hudRef.current = null;
        hudFeed.set(null);
      }
      if (priv) {
        view.setPrep(priv, { editable, canPlace: (uid, target) => canPlace(live.current.placeCtx, uid, target).ok });
        // stored facings (m.private board `dir`); the piece in the direction step shows the wheel's preview instead
        syncPieceDirs(view, priv, live.current.facing?.uid ?? null);
      }
      return;
    }
    const wanted = combat || mode === 'settle' || watchingOther;
    if (!wanted || !field || !field.fieldId || field === staleFieldRef.current || field === enteredFieldRef.current) return;
    if (watchingOther && !combat && field.fieldId !== watching) return; // an older push while switching
    if (lastFieldRef.current && lastFieldRef.current !== field.fieldId) setDetail((d) => (inBattleCard(d) ? null : d));
    enteredFieldRef.current = field;
    lastFieldRef.current = field.fieldId;
    reentryRef.current = null;
    viewModeRef.current = 'battle';
    snapUnitsRef.current = new Map();
    bondTimerSnapRef.current = null;
    const early = evBufRef.current.get(field.fieldId);
    evBufRef.current.delete(field.fieldId);
    // Crates and turrets are absent from a start-of-battle meta and arrive once, as spawn events. Re-entering the
    // same field from a refresh that repeats that meta (the subscription below asks for one) must not drop them.
    const noted = noteDeviceUnits(new Map(), { units: field.units, events: early });
    deviceUnitsRef.current = deviceUnitsForEntry(previousDevices, noted, previousFieldId != null && previousFieldId === field.fieldId);
    // The renderer clears its unit metadata on entry too. Restore known devices there as well as in the card lookup;
    // otherwise their next HP tuple becomes an unknown enemy whose pieceClick consumes the device's tileClick.
    const units = Array.isArray(field.units) ? [...field.units] : [];
    const ids = new Set(units.map((u) => u?.id));
    for (const [id, info] of deviceUnitsRef.current) if (!ids.has(id)) units.push(info);
    view.enterBattle({ ...field, units });
    const earlySnap = snapBufRef.current.get(field.fieldId);
    snapBufRef.current.delete(field.fieldId);
    // a scouted prep board frames like the own prep with the shop folded (the bench row included, app.js camRect);
    // 'prep' expands the rect's top to the hand row
    const kind = field.prep ? 'prep' : (field.kind === 'hidden' ? 'boss' : field.kind || 'normal');
    const pf = (Array.isArray(pub?.fields) ? pub.fields : []).find((f) => f && f.fieldId === field.fieldId);
    const members = Array.isArray(pf?.players) ? pf.players : Array.isArray(field.players) ? field.players : [];
    const sides = field.sides && typeof field.sides === 'object' ? field.sides : null;
    // a scouted board of a boss round's prep (Match.prepFieldMeta: the boss-field rows, `side` = the scouted player's
    // half) is framed by the boss-field prep camera of that half — the leader standing at its spawn (item 55)
    const side = field.prep && (field.side === 'L' || field.side === 'R') ? field.side
      : sides && sides[myId] ? sides[myId] : members.length > 1 && members.indexOf(myId) === 1 ? 'R' : 'L';
    // local simulation (client-side combat) feeds a frame per animation frame: no network jitter buffer
    view.raw?.setLocalFeed?.({ on: !!field.local, speed: field.speed });
    // a lone 联防 helper starts on its own half with the ‹ › pill on that half (全景 stays one press away)
    const helperHalf = field.prep ? null : loneHalf(field);
    setLayer(helperHalf || 'ALL');
    // a lone player's boss field (solo modes, the odd player of a co-op Final Assault: the `_s` templates route every
    // enemy to the left objective) is framed on its own half like the ‹ › half view; pairs start on 全景
    const lone = kind === 'boss' && members.length === 1;
    setCam(kind, helperHalf ? layerCamera(field, helperHalf, side)
      : lone ? { rect: field.rect, side, half: true } : { rect: field.rect, side, ...(field.prep ? { shop: false } : {}) });
    audio.setFieldUnits(field.units);
    if (early && early.length) {
      // replay state-bearing events only (a burst of stale hit sparks / damage numbers would look wrong)
      view.pushEvents(early);
      audio.handleBattleEvents(audioEarly(early));   // (the 'spawn' tuples only: the sound would replay every old death, deploy and cast)
    }
    if (!earlySnap && (field.prep || !combat) && Array.isArray(field.units)) {
      // prep scouting: no battle snapshots follow. A later m.field for this board (the teammate moved) re-enters
      // above and places the units again, including an empty board (GitHub #87).
      view.pushSnapshot({
        fieldId: field.fieldId, gt: 0,
        units: field.units.filter((u) => u && u.id != null).map((u) => [u.id, Number(u.x) || 0, Number(u.y) || 0, u.maxHp || 1, u.maxHp || 1, 0, 0, 0, 0]),
      });
    }
    if (earlySnap) {
      bondTimerSnapRef.current = earlySnap;
      view.pushSnapshot(earlySnap);
      if (Array.isArray(earlySnap.units)) {
        const mp = snapUnitsRef.current;
        mp.clear();
        for (const t of earlySnap.units) if (Array.isArray(t)) mp.set(t[0], t);
      }
      hudRef.current = snapHud(earlySnap);
      hudFeed.set(hudRef.current);
    }
  }, [view, showPrep, priv, editable, field, combat, mode, watchingOther, watching, holdSeq]);

  // A finished field has a cosmetic tail; a paused/stalled field retains its combat pose.
  useEffect(() => {
    if (!view || showPrep || !field?.fieldId || field.prep) return;
    const pf = pub?.fields?.find((f) => f.fieldId === field.fieldId);
    const done = field.local ? battleState?.fieldId === field.fieldId && battleState.done : pf?.live === false;
    if (done || field.live === false) view.finishBattle?.();
  }, [view, showPrep, field, battleState?.fieldId, battleState?.done, pub?.fields]);

  // the round start (PR #416 by @Cromemadnd; the maintainer's confirmation from official play, 2026-10-13): the own board's
  // pieces replay their Start clip and landing sound one after another in deployment order — once per round, in 回合开始, on
  // the own board only (gameLogic roundStartReplay). After the wiring effect above, so the view already holds this state's
  // pieces; the round counts as replayed only once the view took the sequence (a view still loading or a board not built
  // yet is asked again on the next render of the phase), and a reconnect or a re-render of the round plays nothing more.
  const replayedRef = useRef(null);
  useEffect(() => {
    const plan = roundStartReplay({ phase, round: pub?.round, replayed: replayedRef.current, ownBoard: showPrep && alive && !spectator, board: priv?.board });
    if (plan && view && view.replayDeploys?.(plan.uids) > 0) replayedRef.current = plan.round;
  }, [view, phase, pub?.round, priv, showPrep, alive, spectator]);

  // battle frames straight from the socket (server-run combat, 20 Hz) or from the local simulation (client-side combat,
  // battle/runner.js, every animation frame) — never through the store. Frames go to the view as received: the game
  // time travels as `gt` and the render engine reads it (render/interp.js frameTime).
  useEffect(() => {
    let last = 0;
    let pending = null;
    const flush = () => { pending = null; last = performance.now(); hudFeed.set(hudRef.current); };
    const onFieldMeta = (msg) => {
      if (!msg || typeof msg.fieldId !== 'string') return;
      evBufRef.current.set(msg.fieldId, []);
      snapBufRef.current.delete(msg.fieldId);
      if (msg.fieldId === lastFieldRef.current) {
        reentryRef.current = msg.fieldId;
        bondTimerSnapRef.current = null;
      }
    };
    // the field the view shows now (null while a re-entry of it is pending: its frames are buffered)
    const shownId = () => (reentryRef.current && reentryRef.current === lastFieldRef.current ? null : lastFieldRef.current);
    const onSnap = (snap) => {
      const cur = shownId();
      if (!snap || typeof snap !== 'object') return;
      if (!cur || (snap.fieldId && snap.fieldId !== cur)) {
        if (typeof snap.fieldId === 'string') snapBufRef.current.set(snap.fieldId, snap);
        return;
      }
      bondTimerSnapRef.current = snap;
      view?.pushSnapshot(snap);
      if (Array.isArray(snap.units)) {
        const mp = snapUnitsRef.current;
        mp.clear();
        for (const t of snap.units) if (Array.isArray(t)) mp.set(t[0], t);
      }
      hudRef.current = snapHud(snap);
      const dt = performance.now() - last;
      if (dt >= HUD_HZ_MS) flush();
      else if (!pending) pending = setTimeout(flush, HUD_HZ_MS - dt);
    };
    const onEv = (msg) => {
      const cur = shownId();
      if (!msg || !Array.isArray(msg.ev)) return;
      if (!cur || (msg.fieldId && msg.fieldId !== cur)) {
        if (typeof msg.fieldId !== 'string') return;
        const buf = evBufRef.current.get(msg.fieldId) || [];
        // only state-bearing tuples are replayed later (see the enter effect)
        for (const e of msg.ev) if (keepEarly(e)) buf.push(e);
        if (buf.length > 1500) buf.splice(0, buf.length - 1500);
        evBufRef.current.set(msg.fieldId, buf);
        if (evBufRef.current.size > 8) evBufRef.current.delete(evBufRef.current.keys().next().value);
        return;
      }
      view?.pushEvents(msg);
      noteDeviceUnits(deviceUnitsRef.current, { events: msg.ev });
      audio.handleBattleEvents(msg.ev);
    };
    // 干员语音 (结算): the own battle's result just came in — the operator's line depends on how it went
    // (完美作战 ⇒ 3星结束行动, 绝境 / 终极 ⇒ 完成高难行动, 有漏怪 ⇒ 非3星结束行动, 一个没杀 ⇒ 行动失败)
    const onResult = (msg) => {
      try {
        if (!msg || !msg.result) return;
        const st = store.get();
        const pid = st.me?.playerId;
        const mine = (pid && msg.result.perPlayer && msg.result.perPlayer[pid]) || null;
        const diff = st.match?.public?.difficulty;
        // the speaker comes from THIS battle's own field (`mine.unitsEnd`), not from the field on screen: watching a
        // teammate used to make THEIR operator say the viewer's line (review on #73). unitsEnd names chess ids: the
        // record the own piece shows gives the operator whose voice bank speaks — a 补位 piece's stand-in (its own
        // voice, like its 选中 line) and a filled 自选 slot's operator (ownShown), else the chess record's charId
        const charId = resultSpeaker(mine, Math.random, (id) => ownShown(id)?.assets?.voice ?? ownShown(id)?.charId ?? null);
        if (!charId) return;
        audio.voice(charId, resultVoiceSlot({
          perfect: !!(mine?.perfect),
          leaked: Array.isArray(mine?.leaked) ? mine.leaked.length : 0,
          killed: mine?.killed ?? msg.result.killed,
          total: mine?.total ?? msg.result.total,
          hard: diff === 'HARD' || diff === 'ABYSS',
        }));
      } catch { /* ignore */ }
    };
    const offs = [net.on('m.field', onFieldMeta), net.on('b.snap', onSnap), net.on('b.ev', onEv)];
    if (battleRunner) offs.push(battleRunner.on('field', onFieldMeta), battleRunner.on('snap', onSnap), battleRunner.on('ev', onEv), battleRunner.on('result', onResult));
    // Metadata must include enemies/tokens spawned before this renderer existed, not only events buffered during
    // loading. Subscribe first so the reshow's metadata and snapshot take the ordinary buffered re-entry path.
    if (view && !showPrep && field?.fieldId) {
      if (field.local) battleRunner?.reshow();
      else if (combat || watchingOther) {
        const who = watchWho?.fieldId === field.fieldId ? watchWho.playerId : null;
        net.request('g.watch', { fieldId: field.fieldId, ...(who ? { playerId: who } : {}) }).catch(() => {});
      }
    }
    return () => { for (const off of offs) { try { off(); } catch { /* ignore */ } } clearTimeout(pending); };
  }, [view]);

  // the prep board moves while prep is shown (a boss round's prep begins, or a teammate left and the pairs changed):
  // the next camera of the own board (the direction wheel sits on a board tile — it closes first)
  useEffect(() => {
    if (prepCamSeen.current === prepCamKey) return;
    prepCamSeen.current = prepCamKey;
    if (!view || viewModeRef.current !== 'prep' || !showPrep) return;
    if (live.current.facing) cancelFacingRef.current();
    setSel(null);
    const pc = prepCameraFor(pub, myId, shopFolded);
    setCam(pc.kind, pc.opts);
  }, [view, prepCamKey, showPrep]);

  // the shop bar folded (收起) or unfolded on the own prep board (public issue #5: the board did not grow, while the
  // battle and scouting views had no bar to make room for): the official shop-collapsed camera or the shop camera
  // again, flown like any camera change. Never over the pen or a teammate's board or in battle; a hand-made fold is
  // deferred while a piece is dragged or its direction is chosen (the drop target and the wheel sit on tiles of the
  // camera in use) and this effect runs again when that ends (gameLogic foldCamera). Picking reads the camera of
  // every frame (render/pick.js). A deploy interaction is the opposite (public issue #602, gameLogic
  // deployFoldsShop) while 设置「部署时收起商店」 is on: it zooms to the shop-collapsed camera as soon as the piece is
  // picked up, for the drag and the wheel's whole duration, and restores the player's own shop state when it ends.
  // Turning the setting off mid-drag releases that zoom on this one frame even while the piece is still held
  // (deployZoomedRef); later frames of the same drag do not, so a hand-made 收起 still waits. Opening 敌方情报
  // during the held drag makes that release frame return null; the zoom stays owed until the pen closes
  // (deployZoomRemember). [ASSUMED] no official source settles that order.
  useEffect(() => {
    const ownPrep = !!view && viewModeRef.current === 'prep' && showPrep && !pen;
    const preview = ownPrep && ((editable && (!!drag || !!facing)) || !!inspectedTile);
    const focus = ownPrep && inspectedTile ? { ...inspectedTile, area: inspectedPiece.area, uid: inspectedPiece.piece.uid } : null;
    const previewChanged = view?.setPlacementPreview?.(preview, { defer: true, focus });
    const step = deployZoomStep(deployZoomedRef.current, deployFold);
    const next = prepDeployCamera({
      pub, myId, deployFold, releaseDeploy: step.release, folded: shopFolded,
      ownPrep: !!view && viewModeRef.current === 'prep' && showPrep,
      pen, busy: !!drag || !!facing, current: camRef.current,
    });
    // a null release because the pen is open stays owed; a null only because the camera already
    // matches the player's fold spends it. [ASSUMED]
    deployZoomedRef.current = deployZoomRemember(step, { next, pen });
    // the fold zoom and the restore fly with the short FOLD_CAMERA_MS, not a generic camera flight
    const reduceMotion = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (next) setCam(next.kind, { ...next.opts, ms: reduceMotion ? 0 : (previewChanged || deployFold || step.release ? 200 : FOLD_CAMERA_MS) });
    else if (previewChanged && !pen) view.setCamera(camRef.current.kind, { ...camRef.current.opts, ms: reduceMotion ? 0 : 200 });
  }, [view, deployFold, shopFolded, showPrep, editable, pen, !!drag, !!facing, inspectedCameraKey, prepCamKey]);

  // 联防 / 最终攻势: the ‹ › pill moves the camera between the field's halves and 全景 (research 09 §3.1)
  useEffect(() => {
    if (!view || !field || !field.local || !isCombatPhase(phase)) return;
    if (!cameraLayers(field, pub, myId).length) return;
    const kind = field.kind === 'hidden' ? 'boss' : field.kind;
    setCam(kind, layerCamera(field, layer, sidesOf(field)[myId] || 'L'));
  }, [layer]);

  // 前往查看 of a teammate on a two-half shared field (a 联防 leaker / an eliminated spectator tapping a helper or a pair
  // player): the camera goes to that player's half, so the ‹ › pill reads "👁 name" like the strip's tag (DESIGN §20.15;
  // official observing targets a player, research 09 §3.1). Once per pick and per field entered (entering resets 全景).
  const whoAppliedRef = useRef({ who: null, field: null });
  useEffect(() => {
    const who = watchWho;
    if (!view || !who || !field || field.fieldId !== who.fieldId || !field.local || !isCombatPhase(phase)) return;
    const A = whoAppliedRef.current;
    if (A.who === who && A.field === field) return;
    whoAppliedRef.current = { who, field };
    const k = playerLayer(field, pub, myId, who.playerId);
    if (!k) return;
    setLayer(k);
    // the camera directly too: when the layer state already equals k the [layer] effect would not run
    setCam(field.kind === 'hidden' ? 'boss' : field.kind, layerCamera(field, k, sidesOf(field)[myId] || 'L'));
  }, [view, watchWho, field, phase]);

  // graceful degradation: without WebGL / the render engine the DOM view takes over — say so once per match
  const fallbackNotified = useRef(false);
  useEffect(() => {
    if (viewKind !== 'fallback' || fallbackNotified.current) return;
    let asked = null;
    try { asked = new URLSearchParams(globalThis.location?.search || '').get('render'); } catch { asked = null; }
    if (asked === 'fallback' || globalThis.__SP_RENDER__ === 'fallback') return;
    fallbackNotified.current = true;
    toast(t('渲染器暂时未能加载，已切换为简化视图（功能不受影响，可刷新重试）'), 'info', { ttl: 5000 });
  }, [viewKind]);

  // phase changes: sounds, resets
  const phaseKey = `${phase}:${pub?.round}`;
  const prevPhase = useRef(null);
  useEffect(() => {
    const prev = prevPhase.current;
    prevPhase.current = phase;
    if (prev === phase) return;
    // ★ 第 183 轮：局内阶段交接动画已全部删除（用户：「把所有阶段交接动画都删除」）——
    //   板 / 框 / 光盘一概不再渲染，这里只剩音效与相机重置。新的一套接入前，阶段切换是静默的。
    if (phase === PHASE.ROUND_START) audio.sfx('roundStart');
    else if (phase === PHASE.PREP) audio.sfx('rest', { volume: 0.7 });
    else if (phase === PHASE.COMBAT) audio.sfx('battleStart');
    else if (phase === PHASE.UNITE) audio.sfx('defenceUnite');
    else if (phase === PHASE.FINAL_ASSAULT) audio.sfx(solo ? 'bossRoundSingle' : 'bossRoundTeam');
    else if (phase === PHASE.HIDDEN_CORE) audio.sfx('bossRoundSecret');
    else if (phase === PHASE.SP_DRAFT) audio.sfx('draft');
    else if (phase === PHASE.SETTLE) {
      // the official 战斗结束 sound and result box (GitHub #235, PR #112 by @Convey123; ui/gameLogic/phases.js): the LP this
      // round cost ME — after a 联防 the authority's own charge (m.public.uniteResult.losses: a leaker pays for the
      // survivors, not for its own battle's leaks), else the own battle's as kept while it ran (roundLossRef)
      const kept = roundLossRef.current;
      roundLossRef.current = null;
      const cost = kept && kept.round === pub?.round ? kept : null;
      const sfx = battleOverSfx(cost, pub?.uniteResult?.losses?.[myId]);
      if (sfx) audio.sfx(sfx);
      // ★ 第 183 轮：作战结束框（ResultDialog）已删除 —— 音效照留，框不再弹。
    }
    // the server resets every watcher to its own field on phase changes — but an eliminated player / spectator seat
    // keeps the prep board it follows from 回合开始 through 机变 and 休整期 (Match._followScout re-points it only at the
    // round start): resetting here would fly the camera home and back at every prep phase (item 56)
    const keepScout = (phase === PHASE.SP_DRAFT || phase === PHASE.PREP) && (!alive || spectator)
      && typeof live.current.watching === 'string' && live.current.watching.startsWith('n:');
    if (!keepScout) {
      setWatching(null);
      setWatchWho(null);
    }
    // 结算框只属于结算阶段 (需求方 2026-10-31 图五): 回合开始 的回合板来临时它还挂在屏幕上,
    // 两个提示叠在一起 —— 离开 SETTLE 就收掉它，不等它自己的 duration 走完
    // the pen is a 休整期 view: leaving prep returns the camera (the next setCam would, too)
    if (phase !== PHASE.PREP && penRef.current.on) togglePenRef.current(false);
    // a battle unit's panel (live HP of a unit of the fight that just ended) never outlives its battle
    if (!isCombatPhase(phase) && phase !== PHASE.SETTLE) setDetail((d) => (inBattleCard(d) ? null : d));
    if (isCombatPhase(phase)) {
      setCollapsed(false);
      setDrag(null);
      if (dragSellRef.current.state !== 'idle') setSellPhase({ state: 'idle', uid: null, kind: null, price: null, sellable: false, destroyable: false });
      view?.highlightTiles(null, null);
    }
    setSel(null);
    if (phase !== PHASE.PREP) setRewardMin(false);
    setSpBusy(null);
  }, [phaseKey]);

  // 局内 HUD 入场（PR #827 的编排，game.css 的 gtop-* 一组）：
  // 挂载时先把 HUD 藏起来，等「全局作战目标」横幅播完（BattlePromptHost 的 onCenterIdle：中央提示轨道走空）
  // 再整组入场 —— 横幅是新一局的第一眼，后面的 UI 不该抢在它前面出现。reducedMotion 下直接显示，不动画。
  //
  // 第 181 轮曾把 'wait' 去过一次：那时它只为遮住「协议启动！」。现在等的是横幅本身，不是遮罩。
  useEffect(() => {
    if (hudIn !== 'enter') return undefined;
    const id = setTimeout(() => setHudIn(null), 1200);
    return () => clearTimeout(id);
  }, [hudIn]);
  // 横幅播完才放 HUD 进场；已经进过场（或用户关了动画）就不再退回等待态。
  const onBannerIdle = useCallback(() => {
    setHudIn((s) => (s === 'wait' ? 'enter' : s));
  }, []);
  // 兜底：重连、没有横幅可播、横幅被暂停或被打断时，中央轨道可能永远不报 idle —— HUD 不能因此一直藏着。
  // 4 s 是横幅最长一段（~2.6 s）之后还留一拍的余量：正常情况永远是 onCenterIdle 先到，这条只在异常路径生效。
  useEffect(() => {
    if (hudIn !== 'wait') return undefined;
    const id = setTimeout(() => setHudIn((s) => (s === 'wait' ? 'enter' : s)), 4000);
    return () => clearTimeout(id);
  }, [hudIn]);

  // ★ 第 183 轮：回合板的 获得 +N 统计（roundGain / fundsRef）与首领结束板（endKind）已随交接动画一并删除。

  useEffect(() => {
    setPersonalBusy((b) => b?.choiceId === personalChoice?.id ? b : null);
    if (!personalChoice) return;
    setSel(null);
    setDetail(null);
    setArmedCard(null);
    setDrag(null);
    view?.highlightTiles(null, null);
    cancelFacingRef.current();
  }, [personalChoice?.id, view]);

  // a reload / reconnect while watching a teammate's battle after the own one (client-side combat): the server resends
  // the watched field, the fresh screen adopts it as watched once per battle — the observing pill, 返回战场 and the own
  // row work again, and the bond strip's "👁 name" matches the HUD (battle/observe.js resumedWatch)
  const seenBattleRef = useRef(null);
  useEffect(() => {
    const r = resumedWatch(battleState, { pub, myId, alive, watching, seen: seenBattleRef.current });
    seenBattleRef.current = r.seen;
    if (r.fieldId) setWatching(r.fieldId);
  }, [battleState?.battleId, battleState?.loading, !!pub]);

  // timer ticks (≤ 10 s) while the player still has something to do
  const cd = countdownState(pub?.deadline, serverNow(), total);
  useTicker(cd.remain != null && cd.remain <= 10 ? 1000 : 0);
  const lastTick = useRef(null);
  useEffect(() => {
    if (cd.remain == null || cd.remain > 10 || cd.remain === lastTick.current) return;
    lastTick.current = cd.remain;
    const busyPrep = phase === PHASE.PREP && priv && !priv.ready && alive;
    const myPick = sp && (solo || sp.turnPid === myId) && !sp.pickOf.has(myId);
    if ((busyPrep || myPick) && cd.remain > 0) audio.sfx('timer', { volume: 0.6 });
  });

  // ★ 第 183 轮：「轮到你选」光盘（ui/turnPopup.js 的 TurnPopup）已随阶段交接动画一并删除 —— 只留提示音。
  //   原来那套 turnDue / overlayKey 等待状态机唯一的存在理由是「给板子让位」，板子没了，它也就没有意义了。
  //   ★ spMine 的表达式逐字保留：myPick 的倒计时提示与 turn-popup 的行为契约都依赖它。
  const spMine = !!sp && (solo || sp.turnPid === myId) && !sp.pickOf.has(myId);
  const prevSpMine = useRef(false);
  useEffect(() => {
    if (spMine && !prevSpMine.current) audio.sfx('yourTurn');
    prevSpMine.current = spMine;
  }, [spMine]);

  // promotion (merge reward offered) and bond activation cues; a special refresh's offer (凯瑟琳 定向投放 …) plays the
  // shop's refresh sound instead of the promotion cue
  const offerCue = priv?.shop?.rewardOffer ? (priv.shop.rewardOffer.source === 'special' ? 'refresh' : 'merge') : null;
  useEffect(() => { if (offerCue) audio.sfx(offerCue); }, [offerCue]);
  // a shop / reward card armed for a purchase that completes a merge lights the tile its elite will take (the deployed
  // copy that deploys first — PRTS 卫戍协议/帮助 "若消耗已部署至作战区的干员，则发送至作战区对应位置", gameLogic.mergeTarget)
  const mergeAt = armedCard?.kind === 'chess' && editable && showPrep ? mergeTarget(priv, armedCard.id, gd.chess) : null;
  const mergeAtKey = mergeAt ? `${mergeAt.row},${mergeAt.col}` : '';
  useEffect(() => {
    if (!view) return;
    try { view.highlightTiles(mergeAt ? [[mergeAt.row, mergeAt.col]] : [], MERGE_HL); } catch { /* cosmetic */ }
  }, [view, mergeAtKey]);
  const activeBonds = (priv?.bonds || []).filter((b) => b && b.active).length;
  const prevActive = useRef(activeBonds);
  useEffect(() => {
    // a layer gain of the same update already started the cue (audio.bondCueRecent): keep it, don't restart it
    if (activeBonds > prevActive.current && phase === PHASE.PREP && !audio.bondCueRecent('prep')) audio.sfx('bondUp', { volume: 0.7, scope: 'prep' });
    prevActive.current = activeBonds;
  }, [activeBonds]);

  // emote bubbles (and a sound for teammates' emotes)
  const bubbleMs = (gd.config?.timers?.chatBubble ?? 3) * 1000;
  const bubbles = activeBubbles(emotes, Date.now(), bubbleMs);
  useTicker(bubbles.size ? 500 : 0); // re-render only while a bubble is showing (to expire it)
  const lastEmote = useRef(emotes.length ? emotes[emotes.length - 1].seq : 0);
  useEffect(() => {
    const e = emotes[emotes.length - 1];
    if (e && e.seq > lastEmote.current) { lastEmote.current = e.seq; if (e.playerId !== myId) audio.sfx('emote', { volume: 0.6 }); }
  }, [emotes]);

  // ---- actions ----------------------------------------------------------------------------------------------
  const buy = useCallback(async (i) => {
    // Clicks and hotkeys share this guard while the same slot's purchase is awaiting a reply.
    if (buyPending.current.has(i)) return false;
    buyPending.current.add(i);
    try { return await actions.buy(i); }
    finally { buyPending.current.delete(i); }
  }, []);
  const removeSpectator = useCallback((playerId) => actions.removeSpectator(playerId), []);
  // 准备 with funds left asks first: the prep's end wipes them (community report #4; not 坎诺特, not at 0 funds, not
  // under AI 托管 — gameLogic.readyFundsPrompt). The button and Space both come here.
  const askingReady = useRef(false);
  const toggleReady = useCallback(async (r) => {
    const L = live.current;
    const me = Array.isArray(L.pub?.players) ? L.pub.players.find((p) => p && p.playerId === L.myId) : null;
    const ask = r ? (readyOverflowPrompt(L.priv, { config: data.get('config'), ready: r })
      || readyFundsPrompt(L.priv, { keptBands: data.get('config')?.economy?.leftoverFundsKeptByBands, autoplay: !!me?.autoplay })) : null;
    if (ask) {
      if (askingReady.current) return;
      askingReady.current = true;
      const ok = await confirmDialog(ask);
      askingReady.current = false;
      const now = live.current;
      if (!ok || now.pub?.phase !== PHASE.PREP || now.priv?.ready) return;
    }
    setReadyBusy(true);
    await actions.ready(r);
    setReadyBusy(false);
  }, []);
  // the prep ended (timer) while the question was open: drop it — the funds are gone either way
  useEffect(() => { if (phase !== PHASE.PREP && askingReady.current) closeAllDialogs(); }, [phase]);

  /** 出售 (operators, underframe +N) / 销毁 (items and Arts, confirmed). 房主配置 装备可售卖 turns an item's 销毁 into a
   * sale for ITEM_SELL_PRICE: one confirm either way, and the locked/loose gate (itemDestroyable) is the same. */
  const sellPiece = useCallback(async (piece) => {
    if (!piece) return false;
    const closeIt = () => { setDetail((d) => (d?.kind === 'piece' && d.uid === piece.uid ? null : d)); setSel((x) => (x && x.uid === piece.uid ? null : x)); };
    if (piece.kind === 'item') {
      // an equipped item is locked (the server refuses g.destroy / g.sell): replacing it is the equip-replace dialog's job
      const ctx = live.current.placeCtx;
      const sellable = ctx && ctx.itemSell;
      if (!itemDestroyable(ctx, piece.uid)) {
        toast(t(sellable ? '已配发的装备无法出售' : '已配发的装备无法销毁'), 'warn'); audio.sfx('error', { volume: 0.5 }); return false;
      }
      const it = data.lookup('items', piece.id);
      const ok = sellable
        ? await confirmDialog({ title: t('出售装备'), text: t('确定要出售「{name}」吗？出售后获得 {price} 资金。', { name: it?.name || t('道具'), price: ITEM_SELL_PRICE }), okText: t('出售'), danger: true })
        : await confirmDialog({ title: t('销毁道具'), text: t('道具无法出售。确定要销毁「{name}」吗？', { name: it?.name || t('道具') }), okText: t('销毁'), danger: true });
      if (!ok) return false;
      const done = sellable ? await actions.sell(piece.uid) : await actions.destroy(piece.uid);
      if (done) { closeIt(); return true; }
      return false;
    }
    if (await actions.sell(piece.uid)) { closeIt(); return true; }
    return false;
  }, []);

  // The watched field only changes once the server accepted g.watch: a refused target (an eliminated teammate, the
  // other pair's boss field) must not move the eye icon / switcher label away from what is actually on screen.
  // `playerId`: the teammate picked (a team row) — a shared field shows two players, the strip follows the picked one
  // (DESIGN §20.15); null for a field picked as such (the legacy switcher).
  const requestWatch = useCallback(async (fid, playerId = null) => {
    const prev = live.current.watching;
    const prevWho = live.current.watchWho;
    const who = playerId ? { fieldId: fid, playerId } : null;
    setWatching(fid);
    setWatchWho(who);
    const ok = await actions.watch(fid, playerId);
    if (!ok) {
      setWatching((w) => (w === fid ? prev : w));
      setWatchWho((w) => (w === who ? prevWho : w));
    }
    return ok;
  }, []);

  /** Back to the own field (返回战场 / the own row). */
  const backHome = useCallback(() => {
    const L = live.current;
    if (L.watching && L.watching !== L.home) {
      const target = isCombatPhase(L.pub?.phase) ? L.home : ownFieldId(L.myId);
      // client-side combat without an own field to go back to (a 联防 leaker, an eliminated player): the screen keeps
      // the field it shows — g.watch of a field that does not exist would only be refused (an error toast); an
      // eliminated player / spectator seat has no prep board of its own either
      const combatNow = isCombatPhase(L.pub?.phase);
      const exists = combatNow ? (!isClientCombat(L.pub) || (Array.isArray(L.pub?.fields) && L.pub.fields.some((f) => f && f.fieldId === target)))
        : (L.alive && !L.spectator);
      if (exists) actions.watch(target);
    }
    setWatching(null);
    setWatchWho(null);
  }, []);

  const watchPlayer = useCallback((p) => {
    const L = live.current;
    if (isClientCombat(L.pub)) {
      const observing = !!L.watching && L.watching !== L.home && L.watching !== ownFieldId(L.myId);
      const t = observeTarget(p, L.pub, L.myId, { observing });
      if (t.back) { backHome(); return; }
      if (t.reason) { toast(t.reason, 'warn'); audio.sfx('error', { volume: 0.5 }); return; }
      if (t.fieldId) requestWatch(t.fieldId, p.playerId);
      return;
    }
    const self = p.playerId === L.myId;
    if (self) {
      // (an eliminated player / spectator seat has no prep board of its own to ask for: item 56)
      const combatNow = isCombatPhase(L.pub?.phase);
      if (L.watching && L.watching !== L.home && (combatNow || (L.alive && !L.spectator))) actions.watch(combatNow ? L.home : ownFieldId(L.myId));
      setWatching(null);
      setWatchWho(null);
      return;
    }
    const t = watchTarget(p, L.pub, L.myId);
    if (t.reason) { toast(t.reason, 'warn'); audio.sfx('error', { volume: 0.5 }); return; }
    requestWatch(t.fieldId, p.playerId);
  }, []);

  const watchField = useCallback((fid) => { requestWatch(fid); }, []);

  // an eliminated player or a spectator seat follows a player through every phase reset (community report of
  // 2026-10-06, item 56; the idea of PR #189): the server pushes that player's prep board (Match._followScout) — the one
  // it last watched, else the first player still in — and the screen adopts it like a 前往查看 tap, once per phase and
  // board (a 返回战场 this phase is not overridden; a row switches to another player, who is followed from then on).
  // Until 0.2.0 every round's reset dropped an eliminated player onto its own empty board (a spectator seat asked for
  // the first player itself).
  const followRef = useRef(null);
  useEffect(() => {
    const fid = followedScout({ field, watching, alive, spectator, myId });
    if (!fid || !pub) return;
    const key = `${phaseKey}:${fid}`;
    if (followRef.current === key) return;
    followRef.current = key;
    // the phase reset's render (watching null) ran the own-prep branch with this scout meta in `field` and marked it
    // stale: un-mark it, or the enter effect refuses it and the board stays blank until the player moves (PR #189)
    if (staleFieldRef.current === field) staleFieldRef.current = null;
    setWatching(fid);
    setWatchWho({ fieldId: fid, playerId: fid.slice(2) });
  }, [field, pub, watching, alive, spectator, phaseKey, myId]);

  // ---- view events (drag & drop, clicks) ----------------------------------------------------------------------
  useEffect(() => {
    if (!view) return undefined;
    let moveOff = null;
    // the drop target is the tile under the pointer (render/drag.js; an item dropped on a unit's tile equips that unit —
    // user playtest #4 item 1); `tile` = the last target tile (tileHover), `released` = the pointer went up (not a cancel)
    const ptr = { uid: null, released: false, tile: null, clientX: null, clientY: null };
    const lookups = { getChess: ownChess, getToken: gd.token, getItem: gd.item, chessRecord: (rec) => deployedRecord(rec, live.current.priv, ownChess, gd.backups) };
    const runIntent = async (intent) => {
      const L = live.current;
      if (intent.confirmReplace) {
        // both slots used: the player picks the equipped item to destroy (cancel ⇒ nothing is sent)
        const request = replaceRequest(L.placeCtx, intent, ownShown, gd.item);
        if (request) {
          const uid = await openReplaceRef.current(request);
          if (!Number.isInteger(uid)) { audio.sfx('back', { volume: 0.5 }); return; }
          const r = replaceIntent(intent, uid);
          await actions.equip(r.fields.itemUid, r.fields.targetUid, r.fields.replaceUid);
          return;
        }
      }
      const f = intent.fields;
      if (intent.t === 'g.move') await actions.move(f.uid, f.to);
      else if (intent.t === 'g.equip') await actions.equip(f.itemUid, f.targetUid);
      else if (intent.t === 'g.art') await actions.art(f.itemUid, f.row, f.col);
    };
    const refuse = (reason) => {
      audio.sfx('error', { volume: 0.5 });
      if (reason) toast(reason, 'warn');
    };
    const endDrag = () => {
      ptr.uid = null;
      moveOff?.(); moveOff = null;
      setDrag(null);
      view.highlightTiles(null, null);
    };
    /** Open the direction wheel for a legal board drop (the piece stays on the tile meanwhile). */
    const openFacing = (entry, t) => {
      const piece = entry.piece;
      const rec = piece.kind === 'item' ? gd.item(piece.id) : piece.kind === 'token' ? gd.token(piece.id) : ownShown(piece.id);
      holdPiece(view, piece.uid, { row: t.row, col: t.col });
      try { view.setFacingUid?.(piece.uid); } catch { /* the visual is best-effort */ }
      setSel(null);
      setFacing({ uid: piece.uid, piece, row: t.row, col: t.col, grid: previewGrid(lookups, piece), name: rec?.name || '' });
      audio.sfx('pick', { volume: 0.5 });
    };
    const updateDragSellHover = (clientX, clientY) => {
      if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
      ptr.clientX = clientX;
      ptr.clientY = clientY;
      const cur = dragSellRef.current;
      if (!cur || (cur.state !== 'dragging' && cur.state !== 'hover')) return;
      const over = isPointInSellZone(sellZoneRef.current, clientX, clientY);
      const nextState = over ? 'hover' : 'dragging';
      if (nextState !== cur.state) {
        setSellPhase((prev) => (prev.state === 'dragging' || prev.state === 'hover' ? { ...prev, state: nextState } : prev));
      }
    };
    const isSellDropHit = (uid, clientX, clientY) => {
      const cur = dragSellRef.current;
      return !!cur && cur.uid === uid && (cur.sellable || cur.destroyable)
        && (cur.state === 'hover' || isPointInSellZone(sellZoneRef.current, clientX, clientY));
    };
    const confirmSellDrop = async (uid) => {
      finishSellPhase('confirm', 180);
      audio.sfx('pick', { volume: 0.5 });
      await live.current.sellOwnPiece?.(uid);
    };
    const offs = [
      view.on('pieceDragStart', (e) => {
        const L = live.current;
        const entry = L.placeCtx?.pieces.get(e?.uid);
        if (!entry || !L.editable) return;
        audio.sfx('pick', { volume: 0.6 });
        setSel(null);
        // a new placement: a piece's detail card (right-click / long-press) would sit beside the wheel showing another unit
        setDetail((d) => (d?.kind === 'piece' ? null : d));
        setDrag({ uid: entry.piece.uid, kind: entry.piece.kind, id: entry.piece.id, area: entry.area });
        const act = underframeActions(L.placeCtx, entry.piece.uid);
        if (act && (act.sell != null || act.destroy)) {
          setSellPhase({
            state: 'dragging',
            uid: entry.piece.uid,
            kind: entry.piece.kind,
            price: act.sell,
            sellable: act.sell != null,
            destroyable: !!act.destroy,
          });
        } else {
          setSellPhase({ state: 'idle', uid: null, kind: null, price: null, sellable: false, destroyable: false });
        }
        const { legal } = boardTargets(L.placeCtx, entry.piece.uid);
        view.highlightTiles(null, null);
        view.highlightTiles(legal, 'legal');
        ptr.uid = entry.piece.uid;
        ptr.released = false; ptr.tile = null; ptr.clientX = null; ptr.clientY = null;
        moveOff?.();
        // capture phase: marked before the drag controller (canvas listener) ends the drag
        const onMove = (ev) => updateDragSellHover(ev?.clientX, ev?.clientY);
        const onUp = (ev) => {
          ptr.released = true;
          updateDragSellHover(ev?.clientX, ev?.clientY);
        };
        window.addEventListener('pointermove', onMove, { passive: true, capture: true });
        window.addEventListener('pointerup', onUp, { passive: true, capture: true });
        moveOff = () => {
          window.removeEventListener('pointermove', onMove, { capture: true });
          window.removeEventListener('pointerup', onUp, { capture: true });
        };
      }),
      view.on('pieceDragMove', (e) => {
        updateDragSellHover(e?.clientX, e?.clientY);
      }),
      view.on('tileHover', (t) => {
        ptr.tile = t && typeof t === 'object' ? t : null;
        // 六.F: a 科研装置 shows its own research range while it is dragged
        const L = live.current, entry = L.placeCtx?.pieces.get(ptr.uid), range = researchRange(entry?.piece);
        if (!range) {
          const piece = entry?.piece;
          const grid = previewGrid(lookups, piece);
          if (!grid) return;
          const valid = t?.area === 'board' && canPlace(L.placeCtx, ptr.uid, t).ok;
          showRange(view, valid ? grid : null, t?.row, t?.col, pieceDir(piece), DRAG_RANGE);
          return;
        }
        const style = { ...SEL_RANGE, group: 'researchPreview' };
        if (t?.area === 'board' && canPlace(L.placeCtx, ptr.uid, t).ok) showRange(view, range.grid, t.row, t.col, 'RIGHT', style, range.radius);
        else view.highlightTiles([], style);
      }),
      view.on('pieceDrop', async (e) => {
        endDrag();
        const L = live.current;
        if (!e || !L.editable) { finishSellPhase('cancel', 140); return; }
        const entry = L.placeCtx?.pieces.get(e.uid);
        if (!entry) { finishSellPhase('cancel', 140); return; }
        const t = e.target || {};
        const dropX = Number.isFinite(t.clientX) ? t.clientX : ptr.clientX;
        const dropY = Number.isFinite(t.clientY) ? t.clientY : ptr.clientY;
        if (isSellDropHit(e.uid, dropX, dropY)) {
          await confirmSellDrop(e.uid);
          return;
        }
        if (t.area === 'outside') {
          finishSellPhase('cancel', 140);
          return;
        }
        finishSellPhase('cancel', 140);
        const res = canPlace(L.placeCtx, e.uid, t);
        if (needsFacing(L.placeCtx, e.uid, t, res)) { openFacing(entry, t); return; }
        const intent = dropIntent(L.placeCtx, e.uid, t);
        if (!intent) {
          if (res.code && res.code !== 'ALREADY') refuse(res.reason);
          return;
        }
        await runIntent(intent);
      }),
      view.on('pieceDragEnd', async (e) => {
        // a cancelled drag (no pieceDrop) must not leave the highlights behind; a release on a tile that takes nothing
        // (the drag controller found no legal target there) says why
        const released = ptr.released;
        const tile = ptr.tile;
        const endX = ptr.clientX;
        const endY = ptr.clientY;
        endDrag();
        if (!e?.dropped && released && isSellDropHit(e?.uid, endX, endY)) {
          await confirmSellDrop(e.uid);
          return;
        }
        if (!e?.dropped && (dragSellRef.current.state === 'dragging' || dragSellRef.current.state === 'hover')) {
          finishSellPhase('cancel', 140);
        }
        const L = live.current;
        if (!e || e.dropped || !released || !L.editable) return;
        const src = L.placeCtx?.pieces.get(e.uid);
        if (!src) return;
        const onOwnSlot = !!tile && ((src.area === 'board' && tile.area === 'board' && tile.row === src.row && tile.col === src.col)
          || (src.area !== 'board' && tile.area === src.area && (tile.idx ?? (src.area === 'temp' ? tile.col - GEO.TEMP_C0 : tile.col)) === src.idx));
        if (onOwnSlot) return; // put back where it was
        const reason = dropFailureReason(L.placeCtx, e.uid, tile);
        if (reason) refuse(reason);
      }),
      view.on('pieceClick', (e) => {
        if (!e) return;
        audio.sfx('click', { volume: 0.4 });
        // an enemy of the preview pen (research 09 §2.2 "Intel": tap it for its detail card)
        const penKey = previewEnemyKey(e);
        if (penKey) { setDetail({ kind: 'enemy', id: penKey }); return; }
        if (e.unitId != null || e.unit) { setDetail({ kind: 'unit', unit: e.unit || null, unitId: e.unitId, uid: e.uid, prepMapChar: e.prepMapChar === true }); return; }
        if (!Number.isInteger(e.uid)) return;
        // A tap on an own piece opens its detail card AND selects it (underframe + range tiles); tapping the same
        // piece again closes both. Right-click / long-press only opens the card (e.detail), so it never toggles sel.
        setDetail({ kind: 'piece', uid: e.uid });
        const L = live.current;
        const ownTap = !e.detail && e.button !== 2 && L.editable && !L.facing && L.placeCtx?.pieces.has(e.uid);
        if (!ownTap) return;
        const wasSel = pressSel.current === e.uid;
        pressSel.current = null;
        setSel(wasSel ? null : { uid: e.uid });
        if (wasSel) setDetail((d) => (d?.kind === 'piece' && d.uid === e.uid ? null : d));
      }),
      // a tap on the ground itself: a stage device on the tile (阻隔工事 / “双眼皮” / 射击台 / 源石流发生装置: GitHub #228, PR
      // #229) explains itself first — the renderer's pick skips devices, so the tap lands here —, then a special terrain
      // tile (GitHub issue #184 「建议加入对于特殊地形的单击信息提示」) — 活性源石 / 沼泽 / 排气格栅 / 深水区 / 红蓝门 /
      // 传送, with the numbers of the stage behind the board. An ordinary tile (road / floor / wall) says nothing, so the
      // press keeps its other meanings (deselect, close).
      view.on('tileClick', (t) => {
        if (!t || !Number.isInteger(t.row) || !Number.isInteger(t.col)) return;
        const L = live.current;
        const [row, col] = L.terrainTile(t.row, t.col);
        const device = L.deviceBattle
          ? deviceTipAt(L.terrainStage, row, col, { units: [...deviceUnitsRef.current.values()], snap: snapUnitsRef.current })
          : deviceInfo(L.terrainStage, row, col);
        if (device) {
          audio.sfx('click', { volume: 0.4 });
          setSel(null);
          setDetail({ kind: 'device', device });
          return;
        }
        const info = terrainInfo(L.terrainStage, row, col);
        if (!info) return;
        audio.sfx('click', { volume: 0.4 });
        setSel(null);
        setDetail({ kind: 'terrain', terrain: info });
      }),
    ];
    return () => { moveOff?.(); for (const off of offs) { try { off?.(); } catch { /* ignore */ } } };
  }, [view]);

  // ---- equip-replace dialog (ui/equipReplace.js): one at a time; resolves the picked replaceUid or null (cancel) ----------
  const replaceRef = useRef(null);
  replaceRef.current = replace;
  const closeReplace = useCallback((uid) => {
    const cur = replaceRef.current;
    if (!cur) return;
    replaceRef.current = null;
    setReplace(null);
    try { cur.resolve(Number.isInteger(uid) ? uid : null); } catch { /* ignore */ }
  }, []);
  const openReplaceRef = useRef(null);
  openReplaceRef.current = (request) => new Promise((resolve) => {
    if (replaceRef.current) { try { replaceRef.current.resolve(null); } catch { /* ignore */ } }
    const next = { request, resolve };
    replaceRef.current = next;
    setSel(null);
    setReplace(next);
    audio.sfx('click', { volume: 0.5 });
  });
  // the dialog closes (nothing sent) when editing stops or its operator / item / equipped items changed meanwhile
  useEffect(() => {
    if (!replace) return;
    const r = replace.request;
    const target = placeCtx.pieces.get(r.targetUid)?.piece;
    const items = Array.isArray(target?.items) ? target.items : [];
    const still = editable && !!target && !!placeCtx.pieces.get(r.item.uid) && r.options.every((o) => items.some((x) => x && x.uid === o.uid));
    if (!still) closeReplace(null);
  }, [replace, placeCtx, editable]);
  useEffect(() => () => { const cur = replaceRef.current; replaceRef.current = null; try { cur?.resolve(null); } catch { /* ignore */ } }, []);

  // ---- pause & speed voting (g.pause / g.speed; m.public.paused / pauseVotes / speedVotes) ------------------------------
  const pauseVote = voteStatus(pub, 'pauseVotes', myId);
  const speedVote = voteStatus(pub, 'speedVotes', myId);
  const togglePause = useCallback(async (explicitOn = undefined) => {
    const L = live.current;
    const isP = isPaused(L.pub);
    const mine = L.pauseVote?.mine === true;
    const want = typeof explicitOn === 'boolean' ? explicitOn : (mine ? isP : !isP);
    setPauseBusy(true);
    await actions.pause(want);
    setPauseBusy(false);
  }, []);
  const toggleSpeed = useCallback(async () => {
    const L = live.current;
    const cur = L.pub?.gameSpeed === BATTLE_SPEED_FAST ? BATTLE_SPEED_FAST : BATTLE_SPEED_NORMAL;
    const mine = L.speedVote?.mine === true;
    const target = mine ? cur : (cur === BATTLE_SPEED_FAST ? BATTLE_SPEED_NORMAL : BATTLE_SPEED_FAST);
    setSpeedBusy(true);
    await actions.speed(target);
    setSpeedBusy(false);
  }, []);
  const togglePauseRef = useRef(togglePause);
  useEffect(() => {
    if (field?.local && pub?.gameSpeed) view?.raw?.setLocalFeed?.({ on: true, speed: pub.gameSpeed });
  }, [view, field?.local, pub?.gameSpeed]);
  togglePauseRef.current = togglePause;

  // a press on the field deselects (a tap on a piece selects it again at release — see pieceClick)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    const onDown = () => {
      const L = live.current;
      pressSel.current = L.sel ? L.sel.uid : null;
      if (L.sel) setSel(null);
      // tapping elsewhere closes the selection and a card opened from the field — by a tap, a right-click or a long
      // press (a press on a piece re-opens its card at release, pieceClick)
      setDetail((d) => (closesOnFieldPress(d) ? null : d));
    };
    host.addEventListener('pointerdown', onDown, true);
    return () => host.removeEventListener('pointerdown', onDown, true);
  }, []);

  // Close the bond popup on an outside press. Bond-strip discs and detail-card chips open/toggle
  // it themselves, so leave those interactions to openBond.
  useEffect(() => {
    const screen = hudElRef.current?.parentElement;
    if (!screen) return undefined;
    const onDown = (e) => {
      if (!live.current.bondOpen || e.target?.closest?.('.bpop, .bslot, .dbond')) return;
      setBondOpen(null);
    };
    screen.addEventListener('pointerdown', onDown, true);
    return () => screen.removeEventListener('pointerdown', onDown, true);
  }, []);

  // Detail cards can also be opened from the shop, reward, or bond popup, so field-only
  // dismissal misses those cards when the next press lands elsewhere in the HUD.
  useEffect(() => {
    const screen = hudElRef.current?.parentElement;
    if (!screen) return undefined;
    const onDown = (e) => {
      if (!live.current.detail || e.target?.closest?.('.dpanel, .bpop, .bslot, .dbond')) return;
      if (e.target?.closest?.('.gm__field') && !closesOnFieldPress(live.current.detail)) return;
      setDetail(null);
    };
    screen.addEventListener('pointerdown', onDown, true);
    return () => screen.removeEventListener('pointerdown', onDown, true);
  }, []);

  // The underframe belongs to the selected field piece. Keep it while using its actions, detail
  // card or bond popup: clearing selection on pointerdown can move the card before the click.
  // Field presses handle selection separately; other HUD content still dismisses it (#792).
  useEffect(() => {
    const screen = hudElRef.current?.parentElement;
    if (!screen) return undefined;
    const onDown = (e) => {
      if (!live.current.sel || e.target?.closest?.('.uframe, .gm__field, .dpanel, .bpop')) return;
      setSel(null);
    };
    screen.addEventListener('pointerdown', onDown, true);
    return () => screen.removeEventListener('pointerdown', onDown, true);
  }, []);

  // ---- direction step (research 09 §1.2) and the selected piece's underframe ------------------------------------
  const heldRef = useRef(new Map());                     // uid → { row, col, t, timer } committed placements awaiting m.private
  const releaseHold = useCallback((uid) => {
    const prev = heldRef.current.get(uid);
    if (prev?.timer) clearTimeout(prev.timer);
    heldRef.current.delete(uid);
    holdPiece(view, uid, null);
    setHoldSeq((n) => n + 1);                           // re-apply the prep state: the piece settles where the server says
  }, [view]);
  useEffect(() => () => {
    for (const h of heldRef.current.values()) {
      if (h?.timer) clearTimeout(h.timer);
    }
    heldRef.current.clear();
  }, []);
  const cancelFacing = useCallback(() => {
    const f = live.current.facing;
    if (!f) return;
    setFacing(null);
    try { view.setFacingUid?.(null); } catch { /* ignore */ }
    if (f.piece.kind !== 'item') setPieceDir(view, f.uid, pieceDir(f.piece));
    releaseHold(f.uid);
    audio.sfx('back', { volume: 0.5 });
  }, [view, releaseHold]);
  cancelFacingRef.current = cancelFacing;
  const previewFacing = useCallback((dir) => {
    const f = live.current.facing;
    if (!f || f.piece.kind === 'item') return;
    setPieceDir(view, f.uid, dir || pieceDir(f.piece));
  }, [view]);
  const commitFacing = useCallback(async (dir) => {
    const f = live.current.facing;
    if (!f) return;
    setFacing(null);
    try { view.setFacingUid?.(null); } catch { /* ignore */ }
    const intent = facingIntent(f.piece, { row: f.row, col: f.col }, dir);
    const prevHeld = heldRef.current.get(f.uid);
    if (prevHeld?.timer) clearTimeout(prevHeld.timer);
    const heldEntry = { row: f.row, col: f.col, t: Date.now(), timer: 0 };
    heldRef.current.set(f.uid, heldEntry);
    const ok = intent.t === 'g.art'
      ? await actions.art(intent.fields.itemUid, intent.fields.row, intent.fields.col, intent.fields.dir)
      : await actions.move(intent.fields.uid, intent.fields.to, intent.fields.dir);
    if (!ok) {
      if (f.piece.kind !== 'item') setPieceDir(view, f.uid, pieceDir(f.piece));
      if (heldRef.current.get(f.uid) === heldEntry) releaseHold(f.uid);
      return;
    }
    // accepted: the piece stays on the tile until m.private shows it there (or a short grace passes)
    if (heldRef.current.get(f.uid) === heldEntry) {
      heldEntry.timer = setTimeout(() => {
        if (heldRef.current.get(f.uid) === heldEntry) releaseHold(f.uid);
      }, 1500);
    }
  }, [view, releaseHold]);
  // m.private caught up with a committed placement → stop holding it; a summon stack of several copies (凯瑟琳's 2
  // devices, user playtest #6) stays in the hand and one copy — another piece — lands on the tile: release it too
  useEffect(() => {
    const splitLanded = (e, h) => e.piece.kind === 'token' && [...placeCtx.pieces.values()].some((x) => x.area === 'board' && x.piece.kind === 'token'
      && x.piece.id === e.piece.id && x.piece.uid !== e.piece.uid && x.row === h.row && x.col === h.col);
    for (const [uid, h] of [...heldRef.current]) {
      const e = placeCtx.pieces.get(uid);
      if (!e || (e.area === 'board' && e.row === h.row && e.col === h.col) || (e.area !== 'board' && splitLanded(e, h))) releaseHold(uid);
    }
  }, [placeCtx]);
  // the wheel closes when editing stops (ready, phase end, observing) or its piece is gone (merged, sold)
  useEffect(() => {
    if (facing && (!editable || !placeCtx.pieces.get(facing.uid))) cancelFacing();
  }, [editable, placeCtx, facing]);
  // the selected piece: gone / not editable → deselect (its range tiles: the detail card's, cardRange below)
  const selEntry = sel ? placeCtx.pieces.get(sel.uid) || null : null;
  live.current.showPrep = showPrep;
  useEffect(() => { if (sel && (!selEntry || !editable || !showPrep)) setSel(null); }, [sel, selEntry, editable, showPrep]);
  // the selected piece's underframe on screen: the detail card docks on the side away from it (user playtest #2
  // item 8 — at some aspect ratios a bench unit's 出售 sat under the left card); the underframe is drawn above every
  // panel anyway (css z-index), this keeps it visible too
  const ufTile = selEntry && editable && showPrep ? pieceTile(selEntry) : null;
  const ufGeo = useTileScreen(view, ufTile ? ufTile.row : null, ufTile ? ufTile.col : null);
  // the gold tile of an armed merge card (mergeAt): the detail card the first tap opened docks away from it (QA 6b — at
  // 1920×1080 the left card covered half of a target tile in the leftmost legal column)
  const mergeGeo = useTileScreen(view, mergeAt ? mergeAt.row : null, mergeAt ? mergeAt.col : null);
  const retreatPiece = useCallback(async (uid) => {
    const L = live.current;
    if (pieceActionBusy.current || !underframeActions(L.placeCtx, uid)?.retreat) return;
    const to = uid != null ? retreatSlot(L.placeCtx, uid) : null;
    if (!to) { toast(t('整备区已满'), 'warn'); audio.sfx('error', { volume: 0.5 }); return; }
    pieceActionBusy.current = true;
    setSelBusy(true);
    try {
      if (await actions.move(uid, to)) {
        setSel((s) => s?.uid === uid ? null : s);
        setDetail((d) => (d?.kind === 'piece' && d.uid === uid ? null : d));
      }
    } finally {
      pieceActionBusy.current = false;
      setSelBusy(false);
    }
  }, []);
  const sellOwnPiece = useCallback(async (uid) => {
    const e = live.current.placeCtx.pieces.get(uid);
    if (!e || pieceActionBusy.current) return;
    pieceActionBusy.current = true;
    setSelBusy(true);
    try { await sellPiece(e.piece); }
    finally { pieceActionBusy.current = false; setSelBusy(false); }
  }, []);
  const retreatSel = useCallback(() => retreatPiece(live.current.sel?.uid), [retreatPiece]);
  const sellSel = useCallback(() => sellOwnPiece(live.current.sel?.uid), [sellOwnPiece]);
  live.current.sellOwnPiece = sellOwnPiece;

  // unit clicks from the engine may only carry an id: resolve through m.field / spawn infos
  const liveTarget = useMemo(() => {
    if (detail?.kind !== 'unit' || detail.unit) return detail;
    const u = (Array.isArray(field?.units) ? field.units : []).find((x) => x && x.id === detail.unitId);
    return u ? { ...detail, unit: u } : detail;
  }, [detail, field]);
  const liveResolved = useMemo(() => resolveDetail(liveTarget, placeCtx.pieces, { priv, backups: gd.backups }), [liveTarget, placeCtx, gd.ready, data.locale()]);
  // 退场 (2026-12-10): .dpanel 只有 panel-in，关掉时是当场从 DOM 消失 —— 七处 setDetail(null) 都是硬切。这里沿用全仓同一个
  //   办法（ui/components.js useLeaving，loadout / stats / lobby 已用）：多留 150ms 让 panel-out 播完，再卸载。
  //   150ms 比入场的 --t-slow 短一档 —— 关东西不该比开东西慢。
  //   ★ 冻住的是**整份**（target + resolved）：只留卡片本身会让下游在淡出这 150ms 里读到 null —— 盟约 chip 从
  //   队友的切成自己的、血条抽掉、面板侧别掉回 left 横穿屏幕。所以下面这两个名字在退场窗口里读的是最后一帧。
  const detailLeave = useLeaving(!!liveResolved, 150);
  const lastShown = useRef(null);
  if (liveResolved) lastShown.current = { target: liveTarget, resolved: liveResolved };
  const shown = liveResolved ? { target: liveTarget, resolved: liveResolved } : (detailLeave.show ? lastShown.current : null);
  // ★ 这两个名字在退场窗口里读的是最后一帧 —— 全文件其余地方照旧读 detailTarget / resolved，不需要各自判空。
  const detailTarget = shown?.target || null;
  const resolved = shown?.resolved || null;
  useEffect(() => { if (detail && !resolved && detail.kind === 'piece') setDetail(null); }, [resolved]);
  const snapHp = useCallback(() => {
    const id = resolved?.unitId;
    const t = id != null ? snapUnitsRef.current.get(id) : null;
    return t ? { hp: t[3], max: t[4] } : null;
  }, [resolved?.unitId]);
  // a crate's / turret's card closes with it: destroyed (HP gone, or its tuple left the snapshots once the die animation
  // is over — before the first snapshot of a battle nothing is judged)
  useEffect(() => {
    const id = detail?.kind === 'device' ? detail.device?.unitId : null;
    if (id == null) return undefined;
    const check = () => {
      const snap = snapUnitsRef.current;
      if (snap.size > 0 && !(snap.get(id)?.[3] > 0)) setDetail(null);
    };
    check();
    return hudFeed.subscribe(check);
  }, [hudFeed, detail]);

  // ---- live stats of the detail card (user playtest #4 item 7) ------------------------------------------------------
  // battle: the local sim's unit (battle/runner.js unitStats — a getter the panel re-reads 4× a second; any unit of the
  // battle on screen: own, a teammate's, an enemy). Prep: an own board unit's stats at the start of its next battle,
  // asked from the server (g.unitStats → m.unitStats; only the newest request's answer counts) whenever m.private or the
  // phase changes while such a card is open — the last answer stays on show until the next one lands
  const [unitStats, setUnitStats] = useState(null);      // m.unitStats: { seq, round, units: Map<uid, entry> }
  const statsSeqRef = useRef(0);
  useEffect(() => net.on('m.unitStats', (msg) => {
    if (!msg || msg.seq !== statsSeqRef.current || !Array.isArray(msg.units)) return;
    setUnitStats({ seq: msg.seq, round: msg.round, units: new Map(msg.units.filter((u) => u && Number.isInteger(u.uid)).map((u) => [u.uid, u])) });
  }), []);
  const prepStatsUid = (phase === PHASE.PREP || phase === PHASE.SP_DRAFT || phase === PHASE.ROUND_START) && showPrep && alive
    && !!resolved?.piece && (resolved.type === 'chess' || resolved.type === 'token') && placeCtx.pieces.get(resolved.piece.uid)?.area === 'board'
    ? resolved.piece.uid : null;
  useEffect(() => {
    if (prepStatsUid == null) return undefined;
    const t = setTimeout(() => {
      statsSeqRef.current = (statsSeqRef.current % 1e9) + 1;
      try { Promise.resolve(net.request('g.unitStats', { seq: statsSeqRef.current })).catch(() => {}); } catch { /* offline */ }
    }, 120);
    return () => clearTimeout(t);
  }, [prepStatsUid, priv, phase]);
  const liveStats = (() => {
    if (prepStatsUid != null) {
      const e = unitStats && unitStats.round === pub?.round ? unitStats.units.get(prepStatsUid) : null;
      return e ? { ...e, src: 'prep' } : null;
    }
    // a battle unit's card, or an own board piece's card left open into the battle (its unit found by uid)
    const id = resolved?.unitId;
    const pieceUid = id == null && Number.isInteger(resolved?.piece?.uid) ? resolved.piece.uid : null;
    if ((id == null && pieceUid == null) || !cc || !battleRunner || !field?.local || showPrep) return null;
    const fid = field.fieldId;
    return () => {
      const uid = id ?? battleRunner.unitIdOf(pieceUid, myId, fid);
      const e = uid != null ? battleRunner.unitStats(uid, fid) : null;
      return e ? { ...e, src: 'battle' } : null;
    };
  })();

  // One snapshot path for local/Worker/server fields, spectators and reconnects; no wall-clock countdown.
  const bondTimers = playerSettings.bondTimers && !showPrep && !field?.prep && field?.fieldId ? () => {
    const id = resolved?.unitId ?? (Number.isInteger(resolved?.piece?.uid)
      ? field.units?.find(u => u.uid === resolved.piece.uid && u.ownerId === myId)?.id : null);
    return selectedBondTimers(bondTimerSnapRef.current, field.fieldId, id);
  } : null;

  // ---- keyboard ---------------------------------------------------------------------------------------------
  useEffect(() => {
    // Q/X prefer the current selection; with none, hit-test the pointer again on keydown.
    let pointer = null;
    const trackPointer = (e) => {
      pointer = e.pointerType === 'touch' ? null : { x: e.clientX, y: e.clientY, buttons: e.buttons };
    };
    const clearPointer = () => { pointer = null; };
    const leaveWindow = (e) => { if (!e.relatedTarget) clearPointer(); };
    const onKey = async (e) => {
      const act = shortcutFor(e, settingsStore.get().keys); // the player's key map (Settings > Shortcuts)
      const L = live.current;
      if (document.querySelector('.offerov[role="dialog"]')) return; // Only the visible dialog owns keyboard input.
      // dialogs / the guide own the keyboard; behind the 本局信息 / 敌方情报 drawer only Esc (closing it) acts
      if (shortcutBlocked(act, { modal: !!document.querySelector('.modal, .guide'), drawer: !!L.drawer })) return;
      if (act === 'chat') {
        if (L.pub?.hostConfig?.onlineChat && !L.settingsOpen && !L.exitOpen && !L.facing && !e.isComposing) {
          e.preventDefault();
          setEmoteOpen(false);
          setChatOpen(true);
        }
        return;
      }
      // Spectating, eliminated, watching another board, or AI 托管: prep shortcuts do nothing. Esc still closes,
      // except a pending 教鞭 choice, whose overlay keeps Escape. Solo pause is below and does not run for these seats.
      // ★ 开场横幅播放期间，除 Esc 外的快捷键一律不生效（与商店 / 落地同一把锁）。
      const suspended = L.bannerLocked || prepShortcutsSuspended({
        spectator: L.spectator,
        alive: L.alive,
        watchingOther: L.watchingOther,
        away: awayStore.get().away === true,
        autoplay: Array.isArray(L.pub?.players) && L.pub.players.some((p) => p && p.playerId === L.myId && p.autoplay),
      });
      if (suspended) {
        if (act === 'escape' && L.hasPersonalChoice) return;
        if (act !== 'escape') {
          if (L.pub?.phase === PHASE.PREP) e.preventDefault();
          return;
        }
      }
      if (L.hasPersonalChoice) {
        if (act !== 'escape') e.preventDefault();
        if (act === 'ready') {
          audio.sfx('error', { volume: 0.5 });
          toast(shopBlockReason('ready', { priv: L.priv, editable: true }), 'warn');
        }
        return; // ChoiceOverlay handles Escape without cancelling the server's pending choice.
      }
      if (act === 'escape') {
        if (L.emoteOpen) setEmoteOpen(false);
        else if (L.pen && !L.detail) togglePenRef.current(false);
        else if (L.bondOpen) setBondOpen(null);
        else if (L.detail) setDetail(null);
        else if (L.drawer) setDrawer(null);
        else return;
        e.preventDefault();
        return;
      }
      // the ready key (Space unless rebound) pauses / resumes during combat or while paused (PREP keeps it for Ready)
      if (act === 'ready' && L.canPauseShortcut) {
        e.preventDefault();
        if (e.target instanceof HTMLElement && e.target.closest('button, [role="button"]')) e.target.blur();
        togglePauseRef.current();
        return;
      }
      if (L.pub?.phase !== PHASE.PREP || !L.priv) return;
      e.preventDefault(); // a focused HUD button must not also activate (Space, or any key bound) — see shortcutFor
      if (act === 'ready' && e.target instanceof HTMLElement && e.target.closest('button, [role="button"]')) e.target.blur();
      if (act === 'ready') {
        const refused = !L.priv.ready ? shopBlockReason('ready', { priv: L.priv, editable: true }) : null;
        // the temp overflow row blocks it: say why (the button shows it too — user playtest #3 item 3)
        if (refused) { audio.sfx('error', { volume: 0.5 }); toast(tempReadyReason(L.priv) || refused, 'warn'); return; }
        toggleReady(!L.priv.ready);
        return;
      }
      if (!L.editable) return;
      if (act === 'buy') {
        if (L.drag || L.facing || !pointer || pointer.buttons) return;
        const card = document.elementFromPoint(pointer.x, pointer.y)?.closest('.scard[data-shop-slot]');
        if (!card || !barRef.current?.contains(card)) return;
        const idx = Number(card.dataset.shopSlot);
        if (!Number.isInteger(idx) || idx < 0) return;
        const reason = shopBlockReason('buy', { priv: L.priv, editable: L.editable, slot: L.priv.shop?.slots?.[idx] });
        if (reason) { toast(reason, 'warn'); audio.sfx('error', { volume: 0.5 }); return; }
        await buy(idx);
        return;
      }
      if (act === 'retreat' || act === 'sell') {
        if (!L.showPrep || L.drag || L.facing || L.selBusy || L.pen || pointer?.buttons) return;
        const uid = L.sel ? L.sel.uid : pointer ? L.view?.pieceAtClientPoint(pointer.x, pointer.y) : null;
        const target = Number.isInteger(uid) ? L.placeCtx.pieces.get(uid) : null;
        if (target?.piece.kind !== 'chess') return;
        const available = underframeActions(L.placeCtx, uid);
        if (act === 'retreat' && available?.retreat) await retreatPiece(uid);
        else if (act === 'sell' && available?.sell != null) await sellOwnPiece(uid);
        return;
      }
      const reason = shopBlockReason(act, { priv: L.priv, editable: L.editable });
      if (reason) { audio.sfx('error', { volume: 0.5 }); return; }
      if (act === 'refresh') actions.refresh();
      else if (act === 'freeze') actions.freeze();
      else if (act === 'levelUp') actions.levelUp();
    };
    for (const name of ['pointermove', 'pointerdown', 'pointerup']) window.addEventListener(name, trackPointer, true);
    window.addEventListener('pointerout', leaveWindow, true);
    window.addEventListener('blur', clearPointer);
    window.addEventListener('keydown', onKey);
    return () => {
      for (const name of ['pointermove', 'pointerdown', 'pointerup']) window.removeEventListener(name, trackPointer, true);
      window.removeEventListener('pointerout', leaveWindow, true);
      window.removeEventListener('blur', clearPointer);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // ---- render ---------------------------------------------------------------------------------------------------
  const readyCount = players.filter((p) => p.ready || p.status === 'ready').length;
  const aliveCount = players.filter((p) => p.alive !== false && p.status !== 'left').length;
  // the own battle is over: the server says so (status done) or — client-side combat — the local simulation just ended
  const localDone = cc && !!battleState && battleState.own && !battleState.watch && battleState.done && battleState.fieldId === ownFieldId(myId);
  // (client-side combat: only in 各自行动 — 联防 observers just watch the 联防 field, research 09 §3.1)
  const myDone = combat && (cc ? phase === PHASE.COMBAT && (meP?.status === 'done' || localDone) : meP?.status === 'done');
  // (there is no `live.current.localDone` any more: watching a teammate mid-battle is allowed, so nothing reads it)
  // pause button stays visible in every active phase; speed button ONLY in combat & boss phases (never UNITE / PREP)
  const canPause = pauseAvailable(pub, { alive, spectator });
  const canSpeed = speedAvailable(pub, { alive, spectator });
  const canPauseShortcut = pauseShortcutAvailable(pub, { alive, spectator });
  live.current.canPause = canPause;
  live.current.canPauseShortcut = canPauseShortcut;
  live.current.pauseVote = pauseVote;
  live.current.speedVote = speedVote;
  // client-side combat: observing a teammate's battle (research 09 §3.1) and the 联防 / 最终攻势 camera halves
  // (an eliminated player auto-observes a teammate's normal field — research 09 "keep-watching" — without asking)
  const watchedFid = watchingOther ? watching : (cc && combat && !alive && battleState && battleState.watch && battleState.kind === 'normal' ? battleState.fieldId : null);
  // the ‹ › pill: on the 联防 / 最终攻势 field on screen — also one watched with 前往查看 (a leaker, an eliminated spectator)
  const layers = cc && combat && field && field.local && (!watchingOther || field.fieldId === watching) ? cameraLayers(field, pub, myId) : [];
  const progress = cc && phase === PHASE.COMBAT ? teammateProgress(pub, myId) : null;
  // the bond strip follows the player on screen (DESIGN §20.15, ui/watchBonds.js): a teammate's board / battle (前往查看,
  // an eliminated player's auto-observed field) → their bonds; a 联防 / 最终攻势 field → the player on the ‹ › half (全景:
  // yours when you fight there, else the teammate picked with 前往查看 / the field's first player); in battle with the
  // live layers of the battle on screen (the runner's bondLayers)
  const settleMode = mode === 'settle';
  const strip = screenStrip({
    pub, priv, myId, combat, settle: settleMode, watchingOther, watching, home,
    battleFieldId: cc ? (battleState?.fieldId || null) : (combat || settleMode ? lastFieldRef.current : null),
    field, layers, layer, who: watchWho, bondLayers: battleState?.bondLayers || null,
  });
  const stripFid = strip.fieldId;
  const liveLayers = (combat || settleMode) && battleState?.bondLayers ? battleState.bondLayers : null;
  // the observing pill names the player whose bonds the strip shows (the same teammate as the strip's "👁 name" tag)
  const observingName = cc && combat && watchedFid ? (!strip.self && stripFid === watchedFid ? strip.name : (players.find((p) => p.fieldId === watchedFid || ownFieldId(p.playerId) === watchedFid)?.name || t('队友'))) : null;
  const watchedP = watchingOther ? (players.find((p) => p.playerId !== myId && (watching === ownFieldId(p.playerId) || (watching === p.fieldId && String(watching).startsWith('n:')))) || null) : null;
  const watchedName = watchingOther ? (watchedP?.name || players.find((p) => watching === p.fieldId)?.name || t('队友')) : null;
  const stripBonds = strip.bonds;
  // 六.E 本局收藏品 (packRelic): the strip's own collectibles / shield, the reward flash and the queued revival operators.
  // ownerRelics reads only empty fields while the switch is off, so the section renders nothing then.
  const collection = ownerRelics({ pub, priv, myId, ownerId: strip.ownerId });
  // a popup opened from the strip closes when the strip changes hands (another teammate scouted / a ‹ › half / back to
  // the own bonds); one opened from a card's chip keeps its unit owner (it carries its own player either way)
  const stripOwnerRef = useRef(strip.ownerId);
  useEffect(() => {
    if (stripOwnerRef.current === strip.ownerId) return;
    stripOwnerRef.current = strip.ownerId;
    setBondOpen((b) => (b && b.from === 'strip' ? null : b));
  }, [strip.ownerId]);
  // the popup shows the player it was opened for (ui/watchBonds.js popupView): their entry + live layers, their name,
  // and as members your pieces or their operators on the field on screen — under client-side combat the battle's own
  // (the runner's field meta is taken before they deploy); a battle sends no bench (a prep scout does: ownerBoard)
  const popOps = cc && battleRunner && field?.local && bondOpen && bondOpen.ownerId !== myId ? battleRunner.ownerOps(bondOpen.ownerId, field.fieldId) : null;
  const popView = popupView({ open: bondOpen, pub, priv, myId, field, units: popOps, live: liveLayers });
  // 退场 (2026-12-10): the bond popup had the same gap — pop-in only, mounted straight off bondOpen, so closing it
  //   was one frame. Keep the last view for 150ms so .bpop.is-leaving can play (game-panels.css pop-out).
  //   ★ 冻结的是整份视图（owner / entry / priv 都在里面）：只冻 open 会让弹窗在淡出时换脸。
  const popLeave = useLeaving(!!popView, 150);
  const lastPop = useRef(null);
  if (popView) lastPop.current = popView;
  const bondPop = popView || (popLeave.show ? lastPop.current : null);
  const openBond = (id, ownerId, from) => { setBondOpen((b) => toggleBond(b, id, ownerId, from)); audio.sfx('click', { volume: 0.4 }); };
  const watchingNow = combat ? (watching || field?.fieldId || home) : watching;
  const shopOpen = showShop && !barCollapsed;
  const ufShown = !!(selEntry && editable && !facing && !drag && showPrep && ufGeo);
  // the temp overflow row holds pieces (user playtest #3 item 3): framed and labelled on the own prep board
  const temp = tempInfo(priv);
  const tempNotice = temp.count > 0 && !!view && viewKind !== 'loading' && showPrep && alive && !pen && !sp;
  // the ready button shows why it is refused under it (ui/hud.js ReadyToggle): the effects column moves down a line
  const readyWhy = phase === PHASE.PREP && alive && !priv?.ready && (hasPersonalChoice || temp.count > 0);
  // the frame the panels are laid out in: the HUD layer (client px; inside the safe-area insets of a notched phone),
  // and the root font size (1rem)
  const panelFrame = () => {
    let rem = 100;
    try { rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 100; } catch { /* default */ }
    let b;
    try { b = toLogicalRect(hudElRef.current) || null; } catch { b = null; }
    const lv = getLogicalViewport();
    const vp = b && b.width > 0 && b.height > 0 ? { left: b.left, top: b.top, width: b.width, height: b.height }
      : { left: 0, top: 0, width: lv.width || 1920, height: lv.height || 1080 };
    return { rem, vp };
  };
  // ★ 退场窗口里 resolved 已经是 null，直接算会掉回 'left' —— 一张原本停右侧的卡片会在淡出时横穿屏幕。
  //   所以同样只算「面板在场」时的结果，退场沿用最后一次。
  const sideNow = (() => {
    if (!resolved) return null;
    if (ufShown) {
      const { rem, vp } = panelFrame();
      return panelSide(underframeRect(ufGeo, rem), panelSlots(vp, rem, { shopOpen }));
    }
    if (mergeGeo) {
      const { rem, vp } = panelFrame();
      const half = (mergeGeo.s > 0 ? mergeGeo.s : 64) * 1.05; // the tile diamond's box (underframeRect's)
      return panelSide({ left: mergeGeo.x - half, right: mergeGeo.x + half, top: mergeGeo.y - half, bottom: mergeGeo.y + half }, panelSlots(vp, rem, { shopOpen }));
    }
    return 'left';
  })();
  const lastSide = useRef('left');
  if (sideNow) lastSide.current = sideNow;
  const dSide = sideNow || lastSide.current;
  // the bond popup: next to the card, never over the selected unit's underframe when a place is free (bondPopupPlace)
  // ★ 退场窗口里 bondOpen 已经是 null、resolved 也可能同时没了 —— 位置若在这 150ms 内重算，弹窗会先跳一下再淡出。
  //   所以只在打开时算，关闭后沿用最后一次的结果（lastGeo 的初值就是原来的默认值 left/false）。
  const bpGeo = (() => {
    if (!bondOpen) return null;
    const { rem, vp } = panelFrame();
    const place = bondPopupPlace(ufShown ? underframeRect(ufGeo, rem) : null, vp, rem, resolved ? dSide : null);
    return { place, over: !!resolved && place === dSide };
  })();
  const lastGeo = useRef({ place: 'left', over: false });
  if (bpGeo) lastGeo.current = bpGeo;
  const bpPlace = (bpGeo || lastGeo.current).place;
  const bpOver = (bpGeo || lastGeo.current).over;
  // the player's own operators (and the shop / bond member cards) show the loadout's skill / module (DESIGN §16);
  // a teammate's unit (前往查看 in prep, 联防 / 最终攻势 fields, an observed battle) shows ITS owner's choice, carried by
  // the unit (UnitInfo skillIndex / moduleId: the sim's, or Match.prepFieldMeta's) — never the viewer's loadout
  const detailLoadout = (() => {
    if (!resolved || resolved.type !== 'chess') return null;
    if (detailTarget?.kind === 'unit') {
      const u = detailTarget.unit;
      const owner = u?.ownerId;
      if (resolved.piece || (owner != null && owner === myId)) return priv?.loadout ?? null;
      return unitLoadout(resolved.chess, u);
    }
    return priv?.loadout ?? null; // own pieces, shop / reward / bond-member cards
  })();
  /**
   * 休整期 / 确认本局信息 改技能（三.2，需求方 2026-10-23）：详情卡的技能格改成**可点的多选一**，点一下就换这名干员
   * 下一场战斗用的技能。以下条件同时成立才出现：
   *   ① 这一局的 `prepLoadout` 档是 `prep`（服务端才收 `room.loadout`）；
   *   ② 相位是 **INFO_CHECK 或 PREP** —— 与 `server/match/match.js` 的 `setLoadout` 契约、`loadoutSync` 的
   *      `LOADOUT_CLIENT_PHASES.prep` 三处一致。**COMBAT 不在此列**：服务端在那里一律 `WRONG_PHASE`
   *      （2026-10-24 需求方确认按方案 A：战斗中改技能需要新协议，本轮不做）；
   *   ③ 这张卡**落到我自己棋盘上的那块 piece**（`resolved.piece` + `detailLoadout === priv.loadout`）——
   *      商店 / 手牌 / 队友的干员不给改。★ 注意 `detailTarget.kind` 有三种入口：点棋盘干员是 `'unit'`，
   *      商店 / 手牌 / 盟约弹窗是 `'chess'`，拖拽态是 `'piece'`，三种都要认（早期只认 `'chess'`，于是局内一次都没出现）；
   *   ④ 技能不止一个。
   * 提交走既有的 `room.loadout`（`loadoutSync.sendMatchLoadout`），**不新增协议消息**；模组不在这一格（需求方：只改技能）。
   * ★ 局内改的**只影响这一局**（需求方 2026-10-24: 「不影响局外的干员调配」）：`sendMatchLoadout` 只发服务端，
   *   不写 pref、不动 `loadoutStore` —— 局外 干员调配 原样保留，下一局开局仍按局外配置重发。
   */
  const skillPicker = (() => {
    // 技能切换的去抖计时器（连点几次只发最后一次）：挂在组件级 ref 上，跨渲染存活。
    const skillPickTimer = skillPickTimerRef.current;
    // 休整期改技能（需求方 2026-10-23；2026-10-25 定稿「有几个技能就显示几个可选的」）。
    // ★ 这个功能查了很久才通，三个真 bug 串在一起，别把它们改回去：
    //   ① 调用处的 htm 模板把 `//` 注释当成属性名，吞掉了 `skillPicker` 这个 prop；
    //   ② 基线取自局外的 loadoutStore（局内改动刻意不写回 store），第二次点击会覆盖回开局那份；
    //   ③ lobby 调完 `match.setLoadout` 从不 `flush`，新的 m.private 永远发不出去。
    if (!priv || !alive) return null;
    // ★ 两个闸门必须与**服务端**同一条（`server/match/match/platform.js` 的 `loadoutPhasesFor()`）：档位（包可以用
    //   `prepLoadout: "locked"` 收紧）+ 相位。客户端读同一个落点 —— `loadoutSync` 的 `prepLoadoutAllowed()`。
    if (!prepLoadoutOpen || phase !== PHASE.PREP) return null;
    // ★ 服务端在 PREP 还有第二道闸：**这个座位已经按了准备就锁死**（`platform.js:138`）。客户端必须跟着挡。
    if (phase === PHASE.PREP && priv.ready) return null;
    // ★ 需求方 2026-10-25：手牌 / 整备区里的干员也要能改。`indexPieces` 已把 board/hand/temp/research 四区
    //   都收进 `placeCtx.pieces`，卡落到 `resolved.piece` 就算数；还没买的商店卡没有 piece，天然被挡住。
    if (!resolved || resolved.type !== 'chess' || !resolved.piece) return null;
    if (detailTarget?.kind !== 'unit' && detailTarget?.kind !== 'chess' && detailTarget?.kind !== 'piece') return null;
    // 队友的干员不能改：按**这块 piece 的归属**判，不按 `detailLoadout` 的引用判
    // （后者在 `priv.loadout` 为 undefined 时会与 null 恒不等，把「还没有调配记录的自己」也挡掉）。
    if (resolved.ownerId != null && resolved.ownerId !== myId) return null;
    const body = resolved.chess;
    // 补位干员用替身的技能，不在这一格改
    if (!body || (resolved.standIn && resolved.standIn.standInFor)) return null;
    const base = body.isGolden ? (gd.chess(body.baseId) || body) : body;
    const opt = loadoutOptions(base, body.isGolden ? body : null);
    // ★ 需求方 2026-10-25：「有两个技能就显示两个可以选，有三个就显示三个可以选」—— 只要求 >1 个。
    if (!opt || !Array.isArray(opt.skills) || opt.skills.length < 2) return null;
    const records = {};
    for (const s of Array.isArray(base.skills) ? base.skills : []) if (s && Number.isInteger(s.index)) records[s.index] = s;
    if (body.isGolden && Array.isArray(body.skills)) for (const s of body.skills) if (s && Number.isInteger(s.index)) records[s.index] = s;
    const id = body.baseId || body.chessId;
    const stored = detailLoadout && detailLoadout[id];
    const current = stored && Number.isInteger(stored.skill) ? stored.skill : opt.defaultSkill;
    return {
      options: opt.skills,
      records,
      current,
      onPick: (index) => {
        // ★ 需求方 2026-10-25「无法进行多次修改」：基线必须取**这一局当前生效的** loadout
        //   （`priv.loadout`，也是服务端 `setLoadout` 的合并底），不能取局外的 `loadoutStore`
        //   —— 局内改动刻意不写回 store（「出到局外的干员调配还是一开始的样子」），
        //   取 store 会让第二次点击把第一次的选择整个覆盖回开局那份。
        //   ★ 「第二次不生效」的另一半在服务端：PREP 分支原先没有 `markPrivate`，
        //   新的 loadout 从没回推给客户端，于是这里的基线一直是旧的。两处都修了。
        const cur = (detailLoadout && typeof detailLoadout === 'object') ? detailLoadout : {};
        const entry = { ...(cur[id] || {}) };
        // 选回**默认技能**时把 skill 清掉（`checkLoadout` 会把「等于缺省」的条丢掉，本地保持一致）；
        // module 若有就原样带上 —— 这一格只改技能，不碰模组。
        if (index === opt.defaultSkill) delete entry.skill; else entry.skill = index;
        const next = { ...cur };
        if (Object.keys(entry).length) next[id] = entry; else delete next[id];
        // 服务端 `setLoadout(…, { merge: true })` 是叠加语义：没点名的干员保留当前配发。
        // 去抖 250ms：连续点几次只发最后一次，既不刷屏也不撞 HEAVY_TYPES 的令牌桶（2/s、突发 6）。
        if (skillPickTimer.id) clearTimeout(skillPickTimer.id);
        skillPickTimer.id = setTimeout(() => { skillPickTimer.id = 0; sendMatchLoadout(next, { net }); }, 250);
      },
    };
  })();
  // the open detail card's unit draws its attack range on the field (screens/game/range.js inspectRange, GitHub PR #281):
  // an own board piece or read-only prepared map character in prep; in battle or on a scouted board an ally
  // operator / summon on the field — the range it fights with now (the live stats' `range` and `dir`, the snapshot's
  // tile) — never an enemy, a dead unit or a bench unit (UnitInfo `area` hand / temp); drag, the wheel and the pen
  // draw their own
  // ★ 攻击范围是画在棋盘上的（不是卡片的一部分），所以它跟着**实时**的 detail 走 —— 卡片关掉的那一帧范围就该消失，
  //   不能陪卡片一起淡出 150ms。其余字段（target/detail）读冻结值不影响这里，因为两处都显式用了 live*。
  const rangeTarget = liveTarget || (showPrep && sel?.uid != null ? { kind: 'piece', uid: sel.uid } : null);
  const rangeDetail = liveTarget ? liveResolved : (rangeTarget ? resolveDetail(rangeTarget, placeCtx.pieces, { priv, backups: gd.backups }) : null);
  const cardRange = !drag && !facing && !pen ? inspectRange({
    target: rangeTarget, detail: rangeDetail, pieces: placeCtx.pieces, showPrep, field,
    snapshot: snapUnitsRef.current.get(rangeDetail?.unitId),
    live: typeof liveStats === 'function' ? liveStats() : liveStats,
    loadout: detailLoadout, getChess: gd.chess, backups: gd.backups,
  }) : null;
  const cardRangeKey = cardRange ? JSON.stringify(cardRange) : '';
  useEffect(() => {
    if (!view) return undefined;
    showRange(view, cardRange?.grid, cardRange?.row, cardRange?.col, cardRange?.dir, SEL_RANGE);
    return () => showRange(view, null, 0, 0, null, SEL_RANGE);
  }, [view, cardRangeKey, showPrep, field]);
  // the card's bond chips — and the popup a chip opens: a battle / scouted unit's OWNER's bonds (yours, or that
  // teammate's — m.public + live layers), your own piece's yours, a popup member card the popup's player; shop / reward
  // cards read the strip's (ui/watchBonds.js detailBondOwner)
  const detailOwner = detailBondOwner(detailTarget, { pub, myId, stripOwnerId: strip.ownerId });
  const detailBonds = detailOwner === strip.ownerId ? stripBonds : playerBonds({ pub, priv, myId, ownerId: detailOwner, live: liveLayers });
  // bonds this mode never activates (标准: 10 of 23, 奥术 among them) — shown 本局禁用 on cards, chips and the popup.
  // Mod 开关 关闭盟约禁用 (m.public.mods.noBondBan) empties the set: the match runs every 盟约, so nothing is greyed.
  const offBonds = modeOffBonds(getMode(pub?.modeId), pub?.mods);

  return html`<div class=${cx('screen', 'gm', `gm--${mode}`, drag && 'is-dragging', barCollapsed && 'is-collapsed', (sp || hasPersonalChoice || offerBlocksPrep(pub?.offers)) && 'has-sp', sp && 'has-spdraft', spCollapsed && 'has-sp-collapsed', pen && 'is-pen', readyWhy && 'has-readywhy')}
      data-camera=${pen ? 'pen' : camKind}
      data-banner-lock=${bannerLocked ? '1' : null}>
    <div class="gm__field" ref=${hostRef} onContextMenu=${(e) => e.preventDefault()}></div>
    ${viewKind === 'loading' ? html`<div class="gm__loading"><${Spinner} label="LOADING FIELD" /></div>` : null}
    <div class="gm__vignette" aria-hidden="true"></div>
    ${tempNotice ? html`<${TempRowNotice} view=${view} count=${temp.count} items=${temp.items} label=${!drag && !facing}
      ready=${phase === PHASE.PREP && !!priv?.ready} />` : null}
    ${showPrep && view && viewKind !== 'loading' && priv && !pen ? html`<${StandInTags} view=${view} priv=${priv} getChess=${gd.chess} backups=${gd.backups} />` : null}

    <div class=${cx('gm__hud', hudIn && `is-${hudIn}`, (phase === PHASE.PREP && !spectator && priv?.alive !== false && !solo && aliveCount > 1) && 'has-ready-players')} ref=${hudElRef}>
      <${HudConsumer} feed=${hudFeed} eq=${topBarHudEqual} render=${(hud) => html`<${TopBar} pub=${pub} priv=${priv} conn=${conn} hud=${hud} total=${total} drawer=${drawer}
        onExit=${() => setExitOpen(true)} onDrawer=${(t) => setDrawer((d) => (d ? null : t))} onReady=${toggleReady}
        readyBusy=${readyBusy} readyCount=${readyCount} playerCount=${solo ? 1 : aliveCount}
        pen=${pen} penAvail=${penAvail} onPen=${togglePen} onEnemyAnchor=${setEnemyAnchor} config=${gd.config} frozenAt=${frozenAt}
        pause=${!spectator ? { show: phase !== PHASE.PREP || paused, enabled: canPause, paused, busy: pauseBusy, vote: pauseVote, onToggle: () => togglePause() } : null}
        speed=${!spectator && canSpeed ? { value: pub?.gameSpeed === BATTLE_SPEED_FAST ? BATTLE_SPEED_FAST : BATTLE_SPEED_NORMAL, busy: speedBusy, vote: speedVote, onToggle: toggleSpeed } : null}
        live=${liveLpNow} spectator=${spectator}
        spectators=${specFacts.list} myId=${myId} isHost=${specFacts.isHost} onRemoveSpectator=${removeSpectator} room=${modRoom}
      crisis=${crisisSel}
        ${/* ★ fork 顶栏工具栏（需求方 2026-10-17）：设置 / 玩法说明 / 全屏 / 作战统计 四个 `.gm__gear` 方格，
              **只能在顶栏这一行**（`TopBar` 的 `tools` 插槽）。上游 v0.3.2 把这一整块丢了，于是作战统计按钮
              从界面消失、只剩面板。`held` 留在最后（进场动画的权威开关，测试逐字比对这一行的收尾）。 */ ''}
        tools=${html`<div class="gm__tools">
          <button type="button" class="gm__gear" aria-label=${t('设置')} title=${t('设置')} onClick=${() => setSettingsOpen(true)}><${GIcon} name="gear" /></button>
          <button type="button" class="gm__gear gm__guide" aria-label=${t('协议数据库')} title=${t('协议数据库')} onClick=${() => openGuide(0)}><${Icon} name="book" /></button>
          <${FullscreenButton} class="gm__gear gm__fs" />
          ${showMetrics ? html`<button type="button" class="gm__gear gm__metrics" aria-label=${t('作战统计')} title=${t('作战统计')} aria-expanded=${metricsOpen}
            aria-controls="combat-metrics-panel" onKeyDown=${(e) => { if (e.key === ' ') e.stopPropagation(); }} onClick=${() => {
              setMetricsOpen(!metricsOpen);
              setEmoteOpen(false);
              setDetail(null);
              setSel(null);
              setBondOpen(null);
            }}><${Icon} name="signal" /></button>` : null}
          ${/* ★ fork 的面板挂载点（需求方 2026-10-17）：面板与按钮共享 `.gm__tools` 这个祖先 —— 上游 v0.3.2 把
               这一行丢了，只剩 `.gm__corner` 那一份，于是面板的定位锚点（`.combat-metrics` 的 `top: calc(100% + …)`
               相对顶栏底边往下弹）失去它的容器。测试逐字比对这一行。 */ ''}
          ${showMetrics && metricsOpen ? html`<${CombatMetricsPanel} myId=${myId} onClose=${() => setMetricsOpen(false)} />` : null}
        </div>`}
        held=${hudIn === 'wait'} />`} />

      <div class="gm__bonds">
        ${/* 需求方 2026-10-17 (图五: 「盟约居中优化未到位」). ROOT CAUSE, measured in Chrome: the flex row centred
             [折叠箭头 + 盟约条] as ONE group, so the strip's own centre sat half a toggle further right than the viewport's
             middle (44 px floor ÷ 2 = 22 px; the earlier measurement read 987 against 960). `.gm__bond-box` is now the only
             flex item, so what gets centred IS the strip; the arrow is absolutely positioned just outside its left edge
             (css/screens/game.css) and takes no part in the centring. */
          html`<div class=${`gm__bond-box${bondsCollapsed ? ' is-collapsed' : ''}`}>
          <button type="button" class="bonds-toggle" aria-expanded=${!bondsCollapsed} aria-controls="match-bond-strip"
            aria-label=${bondsCollapsed ? t('展开盟约') : t('收起盟约')} title=${bondsCollapsed ? t('展开盟约') : t('收起盟约')}
            onKeyDown=${(e) => {
              // Keep native Space activation here without also firing the global ready / pause shortcut.
              if (e.key === ' ') e.stopPropagation();
            }}
            onClick=${() => {
              if (!bondsCollapsed && bondOpen?.from === 'strip') setBondOpen(null);
              setBondsCollapsed(!bondsCollapsed);
            }}><${Icon} name=${bondsCollapsed ? 'chevronRight' : 'chevronLeft'} /></button>
          <div id="match-bond-strip" class="gm__bond-list" hidden=${bondsCollapsed}>
            <${BondStrip} bonds=${stripBonds} layersDisabled=${layersDisabled} openId=${popView && popView.ownerId === strip.ownerId ? popView.bondId : null}
              owner=${strip.name} onOpen=${(id) => openBond(id, strip.ownerId, 'strip')} />
          </div>
        </div>`}
      </div>

      <${TeamPanel} pub=${pub} myId=${myId} watching=${watchingNow} bubbles=${bubbles} systemBubbles=${avatarBubbles} onWatch=${watchPlayer} cap=${gd.config?.lpCapPerRound ?? 10} uniteLocal=${uniteLocal}
        spMarks=${sp ? spMarks(sp, { solo }) : null}
        self=${Number.isFinite(priv?.lp) ? { lp: priv.lp, pending: liveLpNow.pending, unite: liveLpNow.unite, left: liveLpNow.left } : null}
        flyOps=${mergeFlyOps(flyOpsFor({ myId, priv, field, players: pub?.players, cc, runner: battleRunner }), peek)}
        seatBonds=${Object.fromEntries((Array.isArray(pub?.players) ? pub.players : []).filter((p) => p && typeof p.playerId === 'string' && p.alive !== false)
          .map((p) => [p.playerId, playerBonds({ pub, priv, myId, ownerId: p.playerId, live: liveLayers })]))}
        onBond=${(id, ownerId) => openBond(id, ownerId, 'fly')} layersDisabled=${layersDisabled}
        onFlyToggle=${actions.peek} online=${conn.status === 'online'}
        onOp=${(u, p) => {
          const id = flyOpChessId(u);
          if (id) setDetail({ kind: 'chess', id, foreign: p?.playerId !== myId, owner: p?.playerId ?? null, tap: ++cardTap.current });
        }}
        observe=${cc
          ? { canObserve: (p) => observeTarget(p, pub, myId, { observing: watchingOther }), observing: watchingOther, onBack: backHome }
          : { observing: watchingOther, onBack: backHome }} />

      <div class="gm__effects">
        <${RelicCollection} key=${strip.ownerId} owner=${strip.name} relics=${collection.relics} reward=${collection.reward} round=${pub?.round || 1} shield=${collection.shield} nextShield=${collection.nextShield}
          revival=${strip.ownerId === myId ? { phase, alive, targets: revivalTargets(pub, myId), onRevive: actions.relicRevive } : null}
          queuedChess=${strip.ownerId === myId ? priv?.relicChessQueue?.length || 0 : 0} />
        <${EffectsList} effects=${watchingOther && field ? (field.effects ?? null) : priv?.effects}
          hideBand=${!watchingOther && !!priv?.bandId && !spectator} /></div>

      ${!watchingOther && priv?.bandId && !spectator ? html`<${NativeBandSkill}
        bandId=${priv.bandId}
        command=${priv?.command || null}
        priv=${priv}
        view=${view}
        phase=${phase}
        editable=${editable}
        isCombat=${combat}
        bossPhase=${isBossPhase(phase)} />` : null}

      ${isBossPhase(phase) ? html`<${HudConsumer} feed=${hudFeed} eq=${hudEqual} render=${(hud) => html`<${NativeBossDamageRank}
        pub=${pub} myId=${myId} runner=${battleRunner} bossHp=${hud?.boss || pub?.bossHp || null} />`} />` : null}

      ${watchingOther && !combat ? html`<div class="gm__watching" role="status">
        <${GIcon} name="eye" /><span>${tParts('正在查看 {name} 的阵地（只读）', { name: html`<b>${watchedName}</b>` })}</span>
        ${spectator ? null : html`<${Button} size="sm" variant="primary" icon="back" onClick=${() => watchPlayer({ playerId: myId })}>${t('返回自己')}<//>`}
      </div>` : null}

      <${CheatBall} cheats=${priv?.cheats} canUse=${phase === PHASE.PREP && !priv?.ready && !spectator}
        onOpen=${spectator ? null : announceCheat}
        onSet=${(k, v) => actions.cheatSet(k, v)}
        onAction=${(a) => (a === 'bondLayers' ? actions.cheatBondLayers() : actions.cheatFreeRefresh())} />

      ${showShop && priv?.crisis ? html`<div class="shopbar__contract"><${CrisisShopLine} priv=${priv} pub=${pub}
        expanded=${crisisLineOpen} onToggle=${() => setCrisisLineOpen((v) => !v)} /></div>` : null}
      ${showShop ? html`<${ShopBar} priv=${priv} editable=${editable} collapsed=${barCollapsed} refreshBusy=${refreshBusy} onCollapse=${setCollapsed}
        forceCollapsed=${choiceBarFold}
        barRef=${barRef} offBonds=${offBonds} dragSell=${dragSell} sellZoneRef=${sellZoneRef}
        rhineOpen=${rhineOpen} onRhineToggle=${setRhineOpen}
        rhineDock=${!watchingOther && !pen && !sp && priv?.research?.unlocked ? html`<${RhineDock} research=${priv.research} editable=${editable && showPrep}
          view=${view} placeCtx=${placeCtx}
          onDeploy=${async (uid, tile) => {
            const check = canPlace(live.current.placeCtx, uid, tile);
            if (!check.ok) { toast(check.reason, 'warn'); return; }
            await actions.move(uid, tile, 'RIGHT');
          }} onRecall=${(uid) => actions.move(uid, { area: 'research' })}
          onDetail=${(uid) => setDetail({ kind: 'piece', uid })} />` : null}
        onBuy=${buy} onLevel=${() => actions.levelUp()} onRefresh=${() => actions.refresh()} onFreeze=${() => actions.freeze()}
        onDetail=${(id, kind, hint) => setDetail({ kind: kind === 'item' ? 'item' : 'chess', id, hint: hint || null, tap: ++cardTap.current })}
        onDetailClose=${() => setDetail((d) => (d?.kind === 'chess' || d?.kind === 'item' ? null : d))}
        onRefuse=${(reason) => { toast(reason, 'warn'); audio.sfx('error', { volume: 0.5 }); }}
        reward=${phase === PHASE.PREP && !rewardMin ? priv?.shop?.rewardOffer || null : null}
        onReward=${(i) => actions.reward(i)} onRewardLater=${() => setRewardMin(true)} onArm=${setArmedCard} />` : null}

      ${phase === PHASE.PREP && priv?.commandDraft && !spectator ? html`<${CommandDraft} key=${priv.commandDraft.id} draft=${priv.commandDraft} />` : null}
      ${phase === PHASE.PREP && priv?.shop?.rewardOffer ? html`<${RewardOverlay} priv=${priv} minimized=${rewardMin || barCollapsed}
        onMinimize=${(m) => { setRewardMin(m); if (!m) setCollapsed(false); }} />` : null}

      ${combat || mode === 'settle' ? html`<${HudConsumer} feed=${hudFeed} eq=${hudEqual} render=${(hud) => html`<${CombatHud} pub=${pub} myId=${myId} watching=${watchingNow} hud=${hud} myDone=${!!myDone && alive}
        spectating=${!alive} spectator=${spectator} onWatch=${watchField}
        client=${cc ? { progress, observing: observingName ? { name: observingName } : null, onBack: alive ? backHome : null, layers, layer, onLayer: setLayer } : null} />`} />` : null}

      ${showDeadPill(alive, phase) ? (spectator
        ? html`<div class="gm__dead gm__dead--spectator" role="status"><${GIcon} name="eye" />${t('观战中 · 点击左侧成员头像切换查看')}</div>`
        : html`<div class="gm__dead" role="status"><${Icon} name="close" />${t('你已被淘汰 · 可继续观战队友')}</div>`) : null}
      ${alive && pub?.relicChoosing && !priv?.relicOffer ? html`<div class="gm__relic-wait" role="status"><${Icon} name="check" />${t('等待队友选择收藏品')}</div>` : null}

      <${Ticker} excludeNative=${true} />

      <div class="ui-slot gm__ui-slot" data-ui-slot="hud.right" aria-label=${t('界面插件')} dangerouslySetInnerHTML=${{ __html: '' }}></div>

      <div class=${`gm__corner${chatOn && !chatOpen ? ' is-chat-folded' : ''}`}>
        ${/* ★ `.is-chat-folded`（chat.css）把这一行整体抬高，给**收起的**聊天窗腾出位置。这一格与下面 corner 轮盘的
             条件（`!chatOn || !chatOpen`）**必须同步**：只有「窗口开着且收起」才需要让位。 */ null}
        <${AiTakeoverPanel} />
        ${/* 交流键 (fork 2026-10-17): 两个家、同时只有一个。聊天窗开着但收起时（`chatOn && !chatOpen`）用这一份 corner
             副本；聊天功能整体关掉时聊天窗根本不渲染，同一条件也覆盖了它（`!chatOn ⇒ !chatOpen`），所以轮盘永远有一个家。 */
          spectator ? null : !chatOn || !chatOpen ? html`<${EmoteWheel} open=${emoteOpen} onToggle=${setEmoteOpen}
            onSend=${(id, o) => (o && o.burst ? actions.emoteBurst(id) : actions.emote(id))} disabled=${conn.status !== 'online'} />` : null}
        ${/* 设置 / 玩法说明 / 全屏 / 作战统计 have exactly ONE home: the top bar's `tools` row (see the TopBar above).
             This corner used to carry a second copy of all four; with the chat window open it sat underneath it, and the
             buttons were both duplicated and covered. Only the PANEL stays here — an absolutely positioned panel mounted
             inside `.gtop` would anchor above the top bar and land off-screen.
             ★ 需求方 2026-10-25（图二）：「局内的干员调配删掉吧」。局内改技能走的是干员详情卡里的技能格
             （下面的 `skillPicker`），不需要再开整块干员调配屏 —— 这一颗按钮撤掉，`prepLoadoutOpen` 仍喂给
             skillPicker，所以「整备期可改」这个开关照样生效。 */''}
      </div>

      ${/* Match notices remain visible when the host disables player chat. */
        html`<${ChatWindow} lines=${chatLines} events=${chatEvents} room=${chatRoom} myId=${myId}
          enabled=${chatOn} hotkey=${hotkeyLabel(playerSettings.keys?.chat || 'KeyY')}
          open=${chatOn && chatOpen} onToggle=${setChatOpen} onSend=${(text) => actions.chat(text)}
          disabled=${spectator || conn.status !== 'online'}
          emote=${spectator ? null : html`<${EmoteWheel} open=${emoteOpen} onToggle=${setEmoteOpen}
            onSend=${(id, o) => (o && o.burst ? actions.emoteBurst(id) : actions.emote(id))} disabled=${conn.status !== 'online'} />`} />`}

      ${/* ★ fork 的聊天弹幕飘落层（上游 v0.3.2 没有这个功能，合并时这一行丢了 —— 表情仍会发，但飘落层不渲染） */ ''}
      ${barrage ? html`<${EmoteBarrage} emotes=${emotes} myId=${myId} />` : null}
      ${/* 聊天弹幕 (fork, 设置「聊天弹幕」): the room's lines cross the screen. Gated on the ROOM option too — with 在线聊天
           off there are no `m.chat` lines to show anyway, and the settings row is not offered either. */
        chatOn ? html`<${ChatBarrage} lines=${chatLines} room=${chatRoom} myId=${myId} on=${chatBarrage} />` : null}

      ${/* 绿镜 → 整屏「确认本局信息」（2026-11-27 需求：布局同开局 briefing，右上角白框 X 返回战场）。
           它不再收 tab/onTab/onEnemy/onChess —— 敌方情报已不在这个界面里，见下方 EnemyInfoPanel。 */ ''}
      ${drawerLeave.show ? html`<${MatchInfoScreen} pub=${pub} priv=${priv} onClose=${() => setDrawer(null)}
        bandId=${scoutBandId} bandOwner=${scoutBandOwner} leaving=${drawerLeave.leaving} />` : null}
      ${/* 橙镜 → 敌方情报面板，贴在橙镜正下方（2026-11-27 需求：「移到点击顶栏右侧橙色放大镜后弹出在橙色放大镜下方，
           点击橙色放大镜后会来到敌方场地，返回玩家战场时自动隐藏敌方信息面板，这个信息面板可以反复触发」）。
           anchor 由 hud.js 在点击时实测按钮矩形得到；null 时不渲染（EnemyInfoPanel 自己 return null）。 */ ''}
      ${html`<${EnemyInfoPanel} pub=${pub} priv=${priv} anchor=${enemyAnchor}
        onEnemy=${(k, n) => setDetail({ kind: 'enemy', id: k, count: n })} />`}

      ${bondPop ? html`<${BondPopup} bondId=${bondPop.bondId} entry=${bondPop.entry} priv=${bondPop.priv} banned=${pub?.bannedChess || []} owner=${bondPop.name} ownerId=${bondPop.ownerId}
        off=${offBonds.has(bondPop.bondId)} morphMode=${morphMode}
        place=${bpPlace} over=${bpOver} leaving=${popLeave.leaving}
        onClose=${() => setBondOpen(null)} onMember=${(id, items, standInFor, diy) => setDetail({ kind: 'chess', id, owner: bondPop.ownerId, items: items || null, standInFor: standInFor || null, diy: diy || null })} />` : null}

      ${/* 装备拆卸 (behaviour unequip / 插件规则 unequip=allow): 面板内部用 unequipAllowed() 判「画不画」按钮，
           这里只管把动作接上；真正的准入在 server 的 unequip() 与 detailPanel 的 canDetach 两处。
           ★ 需求方 2026-10-25「局内改技能」查了很久的真根因：这段说明原先写成双斜线行注释**夹在属性中间**。
           htm 模板不是 JS 注释位 —— 双斜线会被当成一个属性名，于是它**之后的所有属性全被吞掉**：
           onUnequip 和 skillPicker 都没到 DetailPanel（诊断里的 received 因此恒为 false）。
           注释必须像这一段一样包在插值里，或者挪到模板外面。 */ ''}
      ${resolved ? html`<${DetailPanel} detail=${resolved} snapHp=${snapHp} onClose=${() => { setDetail(null); setSel(null); }}
        bonds=${detailBonds} offBonds=${offBonds} loadout=${detailLoadout} ops=${priv?.ops ?? null} side=${dSide} shopOpen=${shopOpen} leaving=${detailLeave.leaving} live=${liveStats} bondTimers=${bondTimers} voice=${true}
        morphMode=${morphMode} unequipAllowed=${unequipAllow}
        onUnequip=${(itemUid) => actions.unequip(itemUid)}
        skillPicker=${skillPicker}
        onBond=${(id) => openBond(id, detailOwner, 'detail')} />` : null}

      ${selEntry && editable && !facing && !drag && showPrep ? html`<${Underframe} key=${sel.uid} view=${view} uid=${sel.uid}
        row=${pieceTile(selEntry)?.row} col=${pieceTile(selEntry)?.col} actions=${underframeActions(placeCtx, sel.uid)} busy=${selBusy}
        name=${(selEntry.piece.kind === 'item' ? gd.item(selEntry.piece.id) : selEntry.piece.kind === 'token' ? gd.token(selEntry.piece.id) : ownShown(selEntry.piece.id))?.name || ''}
        onRetreat=${retreatSel} onSell=${sellSel} onDestroy=${sellSel} />` : null}
    </div>

    ${hasOffers && !sp && !personalChoice ? html`<${OfferOverlay} pub=${pub} myId=${myId} readOnly=${spectator || !alive} onAction=${actions.offer} />` : null}
    ${sp ? html`<${ChoiceOverlay} pub=${pub} sp=${sp} myId=${myId} solo=${solo} busyIdx=${spBusy} total=${total}
      onCollapseChange=${setSpCollapsed}
      onPick=${async (i) => { setSpBusy(i); await actions.choice(i); setSpBusy(null); }}
      onRandom=${async () => { setSpBusy(-1); await actions.choiceRandom(); setSpBusy(null); }} />` : null}
    ${personalChoice ? html`<${ChoiceOverlay} key=${personalChoice.id} pub=${pub} sp=${personalChoice} myId=${myId} solo=${solo} personal=${true}
      busyIdx=${personalBusy?.choiceId === personalChoice.id ? personalBusy.idx : null} total=${total}
      onCollapseChange=${setSpCollapsed}
      onPick=${async (i) => {
        const choiceId = personalChoice.id;
        setPersonalBusy({ choiceId, idx: i });
        await actions.choice(i, choiceId);
        setPersonalBusy((b) => b?.choiceId === choiceId ? null : b);
      }} />` : null}
    ${/* ★ 第 183 轮：局内阶段交接动画已全部删除（用户：「把所有阶段交接动画都删除」）——
         回合板 RoundPopup / 联防板与作战目标板 PhasePopup / 作战结束框 ResultDialog /
         轮到你选 TurnPopup / 战斗结束板 EndPlate，全部连 CSS、测试一起删净。
         阶段切换现在只有音效与相机重置，等待新的一套接入。 */''}
    <${BattlePromptHost}
      pub=${pub}
      priv=${priv}
      sp=${sp}
      gd=${gd}
      myId=${myId}
      solo=${solo}
      ticker=${ticker}
      suspended=${!!(readyOverlayOpen || downed || exitOpen || paused)}
      onBubblesChange=${setAvatarBubbles}
      onCenterIdle=${onBannerIdle}
      onLifeLost=${(info) => {
        if (info?.loss > 0) setHudLoseHp({ loss: info.loss, playKey: ++loseHpSeq.current });
      }}
    />
    <${NativeHudLoseHpHook} lifeLost=${hudLoseHp} onDone=${() => setHudLoseHp(null)} />
    <${RelicChoice} offer=${priv?.relicOffer} deadline=${pub?.deadline} onChoose=${actions.relic} />

    ${facing && view ? html`<${FacingWheel} key=${`${facing.uid}:${facing.row},${facing.col}`} view=${view} row=${facing.row} col=${facing.col}
      grid=${facing.grid} radius=${researchRange(facing.piece)?.radius} name=${facing.name} onPreview=${previewFacing} onCommit=${commitFacing} onCancel=${cancelFacing} />` : null}

    ${paused ? html`<${PausedOverlay} canResume=${canPause} busy=${pauseBusy} vote=${pauseVote} onResume=${() => togglePause()} onExit=${() => setExitOpen(true)} />` : null}

    ${replace ? html`<${EquipReplaceDialog} request=${replace.request} getItem=${gd.item}
      onConfirm=${(uid) => closeReplace(uid)} onCancel=${() => closeReplace(null)} />` : null}

    ${html`<div class="modslot" data-mod-slot="screen.game.overlay"></div>`}
    <${SettingsModal} open=${settingsOpen} onClose=${() => setSettingsOpen(false)} />
    <${DownedPlate} open=${downed} onWatch=${() => setDowned(false)} onLeave=${() => { setDowned(false); setExitOpen(true); }} />
    <${ExitModal} open=${exitOpen} onClose=${() => setExitOpen(false)} solo=${solo} />
  </div>`;
}


