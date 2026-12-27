// Client entry: boot (fonts, identity, socket), net → store wiring, router, global overlays.
//
// Router (derived from the store, no URL routes):
//   not entered            → Title
//   m.public.phase ≠ LOBBY → Game (screens/game.js: briefing / band draft / match / result by phase)
//   room.inMatch           → Game (match starting, m.public on its way)
//   in a room              → Room
//   otherwise              → Lobby
// Deep link `?room=CODE`: remembered at boot, auto-joined once the player has entered and the
// session is online (after a short grace period in case the server restores a room on resume).
// Reloading a tab that already passed the title re-enters automatically (sessionStorage flag) and
// resumes the server session with the saved token; stale room/match state is dropped if the
// server does not re-push it within RESTORE_GRACE_MS after `welcome`. Boot waits for
// `identity.init()` (which token this tab may use without stealing another live tab's session)
// before the first connect; a page restored from the back/forward cache reloads.
// A `welcome` with a NEW playerId (the server restarted / the session expired) while a room or match was on screen:
// toast 「服务器会话已重置，上一局模拟已结束」 (store.js sessionResetNotice) and return to the lobby with nothing stale.
//
// Shared modules are imported relatively ('../../shared/…' resolves to /shared/… in the browser).
// Multi-device support (ui/device.js + css/devices.css): feature classes on <html>, no page zoom, safe areas, rotation
// re-layout; ui/compat.js polyfills are imported before anything else.
// 干员调配 (DESIGN §16): an overlay over any route (<LoadoutHost/>, opened from lobby / room / briefing); its loadout is
// kept in sync with the server by installLoadoutSync (room.loadout after every welcome and edit), its 干员持有 tab's
// not-owned list (0.2.0 补位) by installOwnershipSync (room.ownership, likewise), the 自选编队 picks (0.2.0 DIY) by
// installDiySync (room.diy, likewise; it also keeps welcome.diyKitted for the picker).
// Game data: every text of the game is static data (/data/*.json) downloaded once per page; the in-match files are
// warmed in the background as soon as the player is in a room (warmGameData), before the match needs them.
// Language (ui/lang.js, docs/I18N.md): chosen before the first render (initLang); App re-renders on a switch (useLang).
// Server texts are translated on arrival: m.toast / m.ticker frames (msgid + params, or the text as a msgid; a
// config.broadcasts line from its id + args), error codes (ui/toasts.js describeError) and room.closed reasons.
// Cosmetic plugins (DESIGN §32 P1a): installContent (content.js) lays the room's visual set and the player's personal
// plugins over the art manifest every screen reads. Gameplay plugins (§32.6): installContentSet (content.js) downloads and
// checks a room's content set and makes it the data every screen and the battle runner read.
// Official versions (DESIGN §35.23, versions.js): welcome.versions turns the lobby's version switch on; installContentSet
// also loads and checks the version the page shows (the lobby's choice, a room's version). A room whose version changes
// while a result is on screen drops that result (the server dropped the room's replay: its chess ids are the old
// version's), and a result that arrives after the room is gone keeps the version its frames name (m.result / m.public
// `version`, versions.js matchFrameVersion), also on a freshly loaded page that never saw the room.

// Polyfills first (older Safari / Firefox ESR): every module evaluated after this one sees them.
import './ui/compat.js';
import { render } from '../vendor/preact.module.js';
import { useErrorBoundary, useEffect, useState } from '../vendor/hooks.module.js';
import { html, UiHosts, Button, MicroLabel, closeAllDialogs } from './ui/components.js';
import { ConnectionBanner } from './ui/connBanner.js';
import { ToastHost, toast, toastError, describeError } from './ui/toasts.js';
import { net, identity, NetError } from './net.js';
import { store, useStore, emptyMatch, selectRoute, sessionResetNotice, isSpectating, entryGateBlocked } from './store.js';
import { data } from './data.js';
import { modsOn } from './ui/mods.js';
import * as roomMods from './roomMods.js';
import { GAME_FILES } from './ui/gameComponents.js';
import { TitleScreen, sanitizeName } from './screens/title.js';
import { LobbyScreen, rememberRoom, parseRoomParam, joinKnown } from './screens/lobby.js';
import { RoomScreen, TrustedNotice } from './screens/room.js';
import { preloadBootArt } from './ui/protocolBoot.js';
import { audio, installAudio } from './audio.js';
import { installClickSound } from './ui/clickSound.js';
// ★ 2026-11-21（第 9 轮·项 3）：从离线演示版移植的两件交互件，离线版在 boot() 里同一行调用
//   （离线 main.js:598 `installProtocolCursor();installInteractionFeedback();`）：
//   · protocolCursor —— 跟随鼠标的手部指针 + 点按涟漪，纯 DOM，不喷 canvas（用户：「不要用普通鼠标箭头或临时 CSS 圆点代替」）
//   · interactionFeedback —— 全站点按反馈（click 委托，70ms 去抖，audio.sfx('click')）
import { installProtocolCursor } from './ui/protocolCursor.js';
import { installInteractionFeedback } from './ui/interactionFeedback.js';
import { installLobbyMedia } from './ui/lobbyMedia.js';
import { settingsStore } from './ui/settings.js';
import { GuideHost } from './ui/guide.js';
import { installDeviceSupport, useFullscreen, useScreenWakeLock, reducedMotion } from './ui/device.js';
import { installViewportScale, toLogicalRect } from './ui/viewportScale.js';
import { isCombatPhase } from './ui/gameLogic/phases.js';
import { registerImportedAssetWorker } from './assetCache.js';
import { LoadoutHost } from './screens/loadout.js';
import { StatsHost, useStatsOpen } from './screens/stats.js';
import { CoveredVersionVote } from './ui/versionVote.js';
import { recordResult, installStatsRecorder } from './ui/stats.js';
import { installLoadoutSync, installOwnershipSync, installDiySync, installSkinsSync, installCardSync, installSettingsViews, loadoutStore } from './ui/loadoutSync.js';
import { startBuildGuard } from './ui/buildGuard.js';
import { initLang, useLang, tickerText } from './ui/lang.js';
import { t, N_, translateWire } from '../../shared/i18n.js';
import { recordError, installTrafficMeter } from './diag.js';
import { installContent, installContentSet } from './content.js';
import { cosmetics } from './cosmetics.js';
import { sanitizeVersions, roomVersion, isDefaultVersion, matchFrameVersion } from './versions.js';
// ★ fork：在线聊天的历史上限（m.chat 只留最近 CHAT_KEEP 行）与 mod 面板注册表。
import { CHAT_KEEP } from '../../shared/constants.js';
import { appendNotice } from './ui/matchNotices.js';
import { createPanelRegistry } from './ui/extensions.js';
// 开场动画 (需求方 2026-10-25)：每次打开页面、标题画面出现之前播一遍「卫戍协议：盟约」的活动入场动画。
// 素材全是游戏已有的（entry/* 与 prepareBkg/* 的图、act1autochess_g_ui_load 音效、大厅 BGM），不新增任何文件。
import { playLobbyIntro } from './ui/lobbyIntro.js';
import { memoryBudget } from './memoryBudget.js';

const RESTORE_GRACE_MS = 1500;
const JOIN_DELAY_MS = 350;
const TICKER_KEEP = 20;
const EMOTE_KEEP = 20;

let gameScreenComp = null;
let gameScreenPromise = null;
function loadGameScreen() {
  if (gameScreenComp) return Promise.resolve(gameScreenComp);
  if (!gameScreenPromise) {
    gameScreenPromise = import('./screens/game.js').then((mod) => {
      gameScreenComp = mod.GameScreen;
      return gameScreenComp;
    }).catch((err) => {
      gameScreenPromise = null;
      throw err;
    });
  }
  return gameScreenPromise;
}

function LazyGameScreen(props) {
  const [Comp, setComp] = useState(() => gameScreenComp);
  const [loadErr, setLoadErr] = useState(null);
  useEffect(() => {
    if (Comp) return undefined;
    let alive = true;
    loadGameScreen().then(
      (C) => { if (alive) setComp(() => C); },
      (err) => { if (alive) setLoadErr(err || new Error('Failed to load game screen')); },
    );
    return () => { alive = false; };
  }, [Comp]);
  if (loadErr) throw loadErr;
  if (!Comp) {
    return html`<div class="screen gm"><div class="gm__loading"><div class="gload"><${MicroLabel}>${t('正在载入模拟数据…')}</${MicroLabel}></div></div></div>`;
  }
  return html`<${Comp} ...${props} />`;
}

function createLazyRehearsal(net) {
  let inner = null;
  let loading = null;
  let disposed = false;
  const queued = [];
  const cancelled = new Set();
  const handlers = { 'b.rehearsal': null, 'b.rehearsalCancel': null, status: null };
  const proxyNet = {
    send: (...args) => net.send(...args),
    on(ev, fn) {
      handlers[ev] = fn;
      return () => { if (handlers[ev] === fn) handlers[ev] = null; };
    },
  };
  const load = () => {
    if (disposed || inner) return Promise.resolve(inner);
    if (!loading) {
      loading = import('./battle/rehearsal.js').then((mod) => {
        if (disposed) return null;
        inner = mod.installRehearsal({ net: proxyNet });
        for (const msg of queued.splice(0)) {
          if (msg && typeof msg.taskId === 'string' && cancelled.has(msg.taskId)) continue;
          handlers['b.rehearsal']?.(msg);
        }
        cancelled.clear();
        return inner;
      }).catch((err) => {
        loading = null;
        console.warn('[rehearsal] lazy load failed', err);
        for (const msg of queued.splice(0)) {
          if (msg && typeof msg.taskId === 'string' && !cancelled.has(msg.taskId)) {
            net.send('b.rehearsalResult', { taskId: msg.taskId, error: true });
          }
        }
        cancelled.clear();
        return null;
      });
    }
    return loading;
  };
  const offTask = net.on('b.rehearsal', (msg) => {
    if (disposed) return;
    if (inner) { handlers['b.rehearsal']?.(msg); return; }
    queued.push(msg);
    load();
  });
  const offCancel = net.on('b.rehearsalCancel', (msg) => {
    if (disposed) return;
    if (inner) { handlers['b.rehearsalCancel']?.(msg); return; }
    if (msg && typeof msg.taskId === 'string') cancelled.add(msg.taskId);
  });
  const offStatus = net.on('status', (snap) => {
    if (disposed) return;
    if (inner) { handlers.status?.(snap); return; }
    if (!snap || snap.status !== 'online') {
      queued.length = 0;
      cancelled.clear();
    }
  });
  return {
    warm: load,
    pending: () => (inner ? inner.pending() : queued.length),
    clear() {
      queued.length = 0;
      cancelled.clear();
      inner?.clear();
    },
    dispose() {
      disposed = true;
      offTask();
      offCancel();
      offStatus();
      queued.length = 0;
      cancelled.clear();
      inner?.dispose();
      inner = null;
    },
  };
}

const SCREENS = { title: TitleScreen, lobby: LobbyScreen, room: RoomScreen, game: LazyGameScreen };

/** Copy of a server message without transport fields. */
function payload(msg) {
  const { t, rid, ...rest } = msg; // eslint-disable-line no-unused-vars
  return rest;
}

function clearRoomParam() {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has('room')) return;
    url.searchParams.delete('room');
    history.replaceState(history.state, '', url.pathname + (url.search || '') + url.hash);
  } catch { /* ignore */ }
}

// ---- net → store wiring ---------------------------------------------------------------------------

let seq = 0;
let welcomeAt = 0;
/** The element the app is rendered into (boot renders once; a pack's component wraps redraw the same <App/> in place). */
let appRoot = null;
/** The pack client registry (`welcome.modPanels`): panels, screens and component wraps (DESIGN §34.3 / §34.19). */
let modPanels = null;
let roomStateAt = 0;
let matchAt = 0;
let restoreTimer = null;
let joinTimer = null;
let joinInFlight = false;
/** The rehearsal installer (battle/rehearsal.js): its tasks follow the match on screen (see wireNet's store hook). */
let rehearsal = null;

function clearPendingJoin() {
  store.patch('ui', { pendingJoin: null });
  clearRoomParam();
}

/** Auto-join the deep-linked room once entered + online (idempotent). */
function schedulePendingJoin() {
  clearTimeout(joinTimer);
  joinTimer = setTimeout(async () => {
    const s = store.get();
    const code = s.ui.pendingJoin;
    if (!code || joinInFlight || !s.session.entered || net.status !== 'online') return;
    if (entryGateBlocked(s)) return;
    if (s.room) {
      if (s.room.code !== code) toast(t('你已在其他同盟中，请先离开当前同盟'), 'warn');
      clearPendingJoin();
      return;
    }
    joinInFlight = true;
    try {
      await joinKnown('room.join', code);
    } catch (err) {
      toastError(err);
    } finally {
      joinInFlight = false;
      clearPendingJoin();
    }
  }, JOIN_DELAY_MS);
}

/** End the post-resume "syncing" state early once the server re-pushed what we were showing. */
function maybeFinishRestore() {
  const s = store.get();
  if (!s.ui.restoring) return;
  const roomOk = !s.room || roomStateAt >= welcomeAt;
  const matchOk = !s.match.public || matchAt >= welcomeAt || !s.room?.inMatch;
  if (roomOk && matchOk) {
    clearTimeout(restoreTimer);
    store.patch('ui', { restoring: false });
  }
}

/**
 * Leave whatever room / match was on screen for the lobby with nothing stale left behind: open imperative dialogs,
 * the post-resume restore timer, ticker lines and emote bubbles of the old match (the battle runner and the 暂离 flag
 * follow the store themselves).
 */
function backToLobby() {
  identity.rememberMatch(null);
  clearTimeout(restoreTimer);
  const s = store.get();
  if (s.room || s.match.public) closeAllDialogs();
  store.set((cur) => ({
    room: null,
    match: emptyMatch(),
    ticker: [],
    emotes: [],
    chat: [],
    chatEvents: [],
    ui: { ...cur.ui, restoring: false },
  }));
}

/** The unofficial plugins a server counts in welcome / /healthz `content.plugins` (absent: none — DESIGN §32 P1a). */
const pluginCount = (content) => (content && Number.isInteger(content.plugins) && content.plugins > 0 ? content.plugins : 0);

function onWelcome(msg) {
  identity.saveToken(msg.token);
  identity.rememberMatch(null);
  const prev = store.get();
  const prevId = prev.me.playerId;
  const name = typeof msg.name === 'string' && msg.name ? msg.name : prev.me.name;
  identity.saveName(name);
  const isTakeover = msg.takeoverFrom === prevId && prevId != null;
  const isSessionReset = !isTakeover && prevId != null && prevId !== msg.playerId;
  const isResumeRestore = !isTakeover && !isSessionReset && !!(prev.room || prev.match.public);
  const resetNotice = isSessionReset ? sessionResetNotice(prev, msg.playerId) : null;
  if (isSessionReset) {
    clearTimeout(restoreTimer);
    if (prev.room || prev.match.public) closeAllDialogs();
  }
  store.set((s) => ({
    me: { playerId: msg.playerId ?? null, name, token: typeof msg.token === 'string' ? msg.token : null },
    // the server's content identity (DESIGN §32): the diagnostics name it (diag.js contentLine)
    content: msg.content && typeof msg.content.vanilla === 'string' ? { vanilla: msg.content.vanilla } : null,
    // how many unofficial plugins it has (P1a — absent: none; content.js fetches the catalogue only when there are some)
    installedPlugins: pluginCount(msg.content),
    installedNotices: msg.content?.notices === true,
    testMode: msg.testMode === true,
    // the official versions the server enables (protocol §2; absent: the switch is off — versions.js)
    versions: sanitizeVersions(msg.versions),
    maxSpectators: Number.isSafeInteger(msg.maxSpectators) ? msg.maxSpectators : null,
    ...(isSessionReset ? {
      room: null, match: emptyMatch(), ticker: [], emotes: [], chat: [], chatEvents: [],
      ui: { ...s.ui, restoring: false },
    } : isResumeRestore ? {
      ui: { ...s.ui, restoring: true },
    } : null),
  }));
  welcomeAt = Date.now();

  // 内容集摘要（DESIGN §34.2/§34.4）：`welcome.mods` 是「这个进程跑哪份包集合」。记下来，`room.create` /
  // `room.join` 才能带上 `modDigest` —— 装了包的服务器上，不带摘要的客户端会被 `checkModDigest` 拒在门外。
  // 换了一份集合时它会清空房主的包选择（那些 id 属于已经不在的目录）。
  roomMods.setWelcomeMods(msg);

  // Mod resource assets (DESIGN §34.30): a pack declaring `assets` puts `modAssets` in `welcome` — register the engine's
  // own worker for them. No declaration, yet a worker controls this page (an earlier deployment had one): the valve
  // releases it, or this page keeps being served from a cache this server no longer fills. Both imports are dynamic, so
  // a clean install fetches neither.
  if (Array.isArray(msg && msg.modAssets) && msg.modAssets.length) {
    import('./resources/host.js').then((m) => m.installModAssets(msg.modAssets), (err) => console.warn('[mod-assets] host did not load', err));
  } else if (navigator.serviceWorker?.controller) {
    import('./resources/release.js').then((m) => m.releaseResourceWorker(), (err) => console.warn('[mod-assets] valve did not load', err));
  }
  // Packs' client halves (DESIGN §34.3): the same `welcome` frame carries the list, and it is the only channel — a
  // second one could disagree with what the server says it loaded.
  if (Array.isArray(msg && msg.modPanels) && msg.modPanels.length) modPanels.apply(msg.modPanels);

  if (isTakeover) {
    toast(t('你已接管AI席位，资金、阵容与席位已保留'), 'info');
  } else if (isSessionReset) {
    if (resetNotice) toast(t(resetNotice), 'warn', { ttl: 7000 });
  } else if (isResumeRestore) {
    // Resumed session: the server re-pushes room/match state; drop whatever it doesn't.
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => {
      const s = store.get();
      if (entryGateBlocked(s)) return;
      store.set((st) => ({
        ...(st.room && roomStateAt < welcomeAt ? { room: null } : null),
        ...(st.match.public && matchAt < welcomeAt ? { match: emptyMatch() } : null),
        ui: { ...st.ui, restoring: false },
      }));
    }, RESTORE_GRACE_MS);
  }
  schedulePendingJoin();
}

function onRoomState(msg) {
  const room = payload(msg);
  roomStateAt = Date.now();
  const myId = store.get().me.playerId;
  const seats = Array.isArray(room.seats) ? room.seats : [];
  if (myId != null && seats.length && !seats.some((s) => s && s.playerId === myId) && !isSpectating(room, myId)) {
    // We are no longer seated (kicked / left elsewhere) — neither in a player seat nor a spectator seat.
    if (store.get().room) toast(t('你已不在该同盟中'), 'warn');
    store.set({ room: null, match: emptyMatch(), chat: [], chatEvents: [] });
    return;
  }
  const prevRoom = store.get().room;
  // A (new) match starts: forget the previous match's state so stale results never show.
  // Or the room switched its version (DESIGN §35.23): drop stale result of the old version.
  const resetMatch = (room.inMatch && !(prevRoom && prevRoom.inMatch && prevRoom.code === room.code))
    || (!room.inMatch && prevRoom && prevRoom.code === room.code && roomVersion(prevRoom) !== roomVersion(room) && store.get().match.public);
  store.set({ room, ...(resetMatch ? { match: emptyMatch(), chat: [], chatEvents: [] } : null) });
  identity.rememberMatch(room.inMatch && seats.some((seat) => seat?.playerId === myId)
    ? { name: store.get().me.name, code: room.code || '' } : null);
  if (room.mode === 'coop' && typeof room.code === 'string') rememberRoom(room.code, room.test === true);
  maybeFinishRestore();
}

const CLOSE_REASON = {
  // 'timeout' = this player was removed after staying disconnected past the lobby grace (server/lobby.js)
  host_left: N_('创建者已离开，同盟已解散'), timeout: N_('由于长时间断开连接，你已离开同盟'), empty: N_('同盟已解散'),
  kicked: N_('你已被移出同盟'), ended: N_('模拟已结束'), expired: N_('同盟已过期'), shutdown: N_('服务器维护中，同盟已关闭'),
};

function wireNet() {
  net.on('status', (snap) => {
    const cur = store.get().connection;
    store.set({
      connection: {
        status: snap.status, ping: snap.ping, attempt: snap.attempt, retryAt: snap.retryAt,
        lastError: snap.lastError, everOnline: cur.everOnline || snap.status === 'online',
      },
    });
  });
  net.on('clock', (c) => store.set({ clock: { offset: c.offset, rtt: c.rtt, synced: c.synced } }));
  net.on('welcome', onWelcome);
  net.on('helloError', (err) => {
    if (err.code === 'SESSION_IN_USE') identity.rejectToken();
    toastError(err);
  });
  net.on('replaced', () => toast(t('该身份已在其他页面登录，本页已断开'), 'warn', { ttl: 6000 }));
  net.on('unhandledError', (err) => toastError(err));
  net.on('room.state', onRoomState);
  net.on('room.closed', (msg) => {
    backToLobby();
    const known = Object.hasOwn(CLOSE_REASON, String(msg.reason)) ? CLOSE_REASON[msg.reason] : null;
    toast(known ? t(known) : typeof msg.reason === 'string' && msg.reason.length < 60 ? t('同盟已关闭：{reason}', { reason: msg.reason }) : t('同盟已关闭'), 'warn');
  });
  net.on('m.public', (msg) => {
    matchAt = Date.now();
    const prev = store.get().match.public;
    const pub = payload(msg);
    const rollover = prev && (prev.round !== pub.round || prev.phase !== pub.phase);
    store.patch('match', { public: pub, ...(rollover ? { peek: null } : {}) });
    maybeFinishRestore();
  });
  net.on('m.peek', (msg) => {
    const prev = store.get().match.peek || {};
    if (msg.seat == null) {
      store.patch('match', { peek: (msg.ops && typeof msg.ops === 'object') ? msg.ops : {} });
    } else {
      store.patch('match', { peek: { ...prev, [msg.seat]: Array.isArray(msg.ops) ? msg.ops : [] } });
    }
  });
  net.on('m.private', (msg) => { matchAt = Date.now(); store.patch('match', { private: payload(msg) }); });
  net.on('m.layer', (msg) => {
    const s = store.get();
    if (selectRoute(s) === 'game' && msg.playerId === s.me?.playerId) audio.layerGain(msg.bondId, msg.add);
  });
  net.on('m.field', (msg) => store.patch('match', { field: payload(msg) }));
  net.on('m.result', (msg) => {
    const res = payload(msg);
    store.patch('match', { result: res });
    // 本机统计 (PR #323): every arrival, including the lobby's result replay after a reconnect / reload —
    // replays dedupe by content id inside recordResult (spectator seats' copies build no record at all)
    // (`vs`: the room's cosmetic plugins, recorded — such a match still counts as the original game: ui/stats.js)
    // (`content`: the room's content set when it played gameplay plugins — such a match is unofficial: ui/stats.js)
    // (`version`: the official version the match played, DESIGN §35.23 — the room's, or the result's own `version` when
    // it arrives after the room is gone, also to a freshly loaded page; only a non-default one is written)
    const s = store.get();
    const version = s.room ? roomVersion(s.room) : matchFrameVersion({ result: res, public: s.match.public });
    if (s.room?.test !== true && s.match.public?.test !== true) recordResult(res, { myId: s.me.playerId, roomMode: s.room?.mode ?? null, vs: s.room?.content?.vs ?? null, content: s.room?.content ?? null, version: isDefaultVersion(version) ? null : version, now: Date.now() });
  });
  net.on('m.toast', (msg) => {
    const kind = ['info', 'success', 'warn', 'error'].includes(msg.kind) ? msg.kind : 'info';
    // msgid + params (server ≥ 0.2.0) or the text itself as a msgid, in the current language
    toast(translateWire(msg), kind);
  });
  function addChatEvent(kind, playerId, name, value, round) {
    store.set(s => ({ chatEvents: appendNotice(s.chatEvents, { kind, playerId, name, value, round }) }));
  }
  net.on('m.chatEvent', msg => {
    if (['leaks', 'boss', 'cheat'].includes(msg.kind)) addChatEvent(msg.kind, msg.playerId, msg.name, msg.value, msg.round);
  });
  net.on('m.ticker', (msg) => {
    if (typeof msg.text !== 'string') return;
    const text = tickerText(msg);
    // type, player + the round it came in: a BOSS_HIT line is dropped once its boss round is over and superseded by the
    // same player's next one (ui/ticker.js tickerLineLive / tickerSupersedes)
    const type = typeof msg.type === 'string' ? msg.type : null;
    const playerId = typeof msg.playerId === 'string' ? msg.playerId : null;
    // its broadcast priority: the strip plays the highest first (ui/ticker.js enqueueTickerLines)
    const priority = Number.isFinite(msg.priority) ? msg.priority : 0;
    const broadcastId = typeof msg.id === 'string' ? msg.id : null;
    const args = Array.isArray(msg.args) ? msg.args : null;
    if (args?.length >= 2 && (type === 'SHOP_LEVEL' || type === 'GOLDEN_CHAR')) {
      addChatEvent(type === 'SHOP_LEVEL' ? 'shop' : 'merge', playerId, args[0], args[1]);
    }
    store.set((s) => ({ ticker: [...s.ticker.slice(-(TICKER_KEEP - 1)), { id: ++seq, text, at: Date.now(), type, playerId, round: s.match?.public?.round ?? null, priority, broadcastId, args }] }));
  });
  net.on('m.emote', (msg) => {
    store.set((s) => ({ emotes: [...s.emotes.slice(-(EMOTE_KEEP - 1)), { seq: ++seq, playerId: msg.playerId, id: msg.id, at: Date.now() }] }));
  });
  // 在线聊天 (fork): one line of the room's chat. `seq` is the server's own counter when it sends one (the real match
  // does), so two lines are ordered by the sender's clock rather than by arrival; keep the server's value and fall back
  // to our own counter for a frame that carries none.
  net.on('m.chat', (msg) => {
    if (typeof msg.text !== 'string') return;
    store.set((s) => ({ chat: [...s.chat.slice(-(CHAT_KEEP - 1)), { seq: Number.isInteger(msg.seq) ? msg.seq : ++seq, playerId: msg.playerId, text: msg.text, at: Date.now() }] }));
  });

  // Entering (title → lobby) while already online also needs the deep-link join.
  store.subscribe((s, prev) => {
    if (s.session.entered && !prev.session.entered) schedulePendingJoin();
    // in a room (co-op or solo, also a resumed one) a match is near: its data starts downloading
    if (s.room && !prev.room) warmGameData();
    if (selectRoute(s) === 'game' && selectRoute(prev) !== 'game') { loadGameScreen().catch(() => {}); rehearsal?.warm?.(); memoryBudget.purge('lobby'); }
    // the match on screen is over (left, closed, kicked, a new session): a rehearsal task of it is dead, and the frame
    // that cancels it may never arrive (a disposed match sends nothing) — the page stops what it is running itself
    if (selectRoute(prev) === 'game' && selectRoute(s) !== 'game') { rehearsal?.clear(); memoryBudget.purge('match'); }
  });
}

/**
 * Download every data file of the match UI (gameComponents GAME_FILES: operators, skills, bonds, items, enemies, 特质 …)
 * and the pre-game sprites in the background once the player is in a room — a match is near (the lobby alone never
 * downloads them). The game's
 * texts are static data loaded once per page — never fetched during a match — and the match screen waits for these
 * files, so with them warmed it opens at once and no text ever appears late (user playtest #3 item 9). Idempotent (the
 * data store shares each file's promise).
 */
function warmGameData() {
  // a room with gameplay plugins: content.js downloads its content set's files instead (DESIGN §32.6). With the art list
  // in, the pre-game sprites (协议启动！ and the 请选择策略 band, ui/protocolBoot.js) start too: a solo player who starts
  // at once and skips through the briefing meets the band draft's first turn with them at hand (§35.18's leftover)
  // Another official version's room (DESIGN §35.23): its version set brings those files (content.js) — the server's
  // default ones would race it; only the art list the sprites need is fetched.
  const go = () => {
    loadGameScreen().catch(() => {});
    rehearsal?.warm?.();
    import('./ui/nativePrepareShell.js').then((m) => m.preloadPrepareNativeUi(), () => {});
    import('./ui/nativeAutocheUi.js').then((m) => Promise.all([m.preloadNativeAutocheUi(), m.loadNativeClips()]), () => {});
    const room = store.get().room;
    if (room?.content?.vanilla === false) return;
    if (typeof room?.version === 'string') { data.load('assets').then(() => preloadBootArt(), () => {}); return; }
    data.loadAll(GAME_FILES).then(() => preloadBootArt(), () => {});
  };
  if (typeof globalThis.requestIdleCallback === 'function') globalThis.requestIdleCallback(go, { timeout: 800 });
  else setTimeout(go, 150);
}

// ---- UI chrome (the connection banner lives in ui/connBanner.js) -----------------------------------

function ScreenCrashed({ error, reset }) {
  return html`<div class="screen crash">
    <div class="crash__box brackets">
      <${MicroLabel} tone="mint">SYSTEM FAULT<//>
      <h2>${t('界面发生错误')}</h2>
      <p class="t-lo">${String(error?.message || error).slice(0, 200)}</p>
      <${Button} variant="primary" icon="refresh" onClick=${reset}>${t('重新加载界面')}<//>
    </div>
  </div>`;
}

/**
 * 换屏交叉淡化（需求方 2026-10-26：界面切换没有合理的过渡动画）。
 * 原来换屏的观感是「闪一下黑」：App 的 key=route 让旧画面当场卸载，新画面又从 screen-in 的 opacity:0 淡入，
 * 中间露出的正好是 .app-bg 的黑底（实测亮度 91.9 → 21.1 → 129.0）。
 * 这里什么都不改，只在换屏那一次把「渲染」交给浏览器的 View Transition：它拍下旧画面、渲染新画面、
 * 在两份快照之间做交叉淡化，于是过渡期间画面永远不是黑的。
 * 不支持 View Transitions 的浏览器（老 Safari / Firefox）直接硬切 —— 比「先黑一下再淡入」干净；
 * 减少动效时也不做。失败（同一帧已有一次过渡）时退回普通渲染，功能不受影响。
 */
function startRouteTransition(renderNow) {
  /* 登录页 <-> 主页：堡垒 + 中英标题从旧位置尺寸**连续**变到新位置尺寸，其余内容各自交叉淡变。
     需求方 2026-10-26「从主页返回登录页，堡垒和文字还是会消失一会，只剩下背景」。
     十二轮补丁的教训写在下面，别再走：
       · 别淡**旧**屏的图标/文字 —— 它们正是要一路飞过去的主角，淡了中间就是空白；
       · 别淡**新**屏的图标/文字 —— 新元素一挂上就得能被量到、被显示；
       · 别在换屏和"开始 FLIP"之间留等待 —— 那段等待在画面上就是"不动"，肉眼即"卡住/消失"。
     所以顺序是：量旧矩形 → 换屏（同一拍内）→ 量新矩形 → 立刻挂反向变换。
     旧屏其余内容在新屏盖上来之前一直留着，不做任何淡出 —— 新屏自己不透明，会把它盖住。 */
  if (reducedMotion()) { renderNow(); return; }
  const doc = globalThis.document;
  const cur = doc.querySelector('.lobby-hub') ? 'lobby'
    : doc.querySelector('.title-screen') ? 'title' : null;
  if (!cur) { renderNow(); return; }

  const easing = 'cubic-bezier(.16,.84,.3,1)';
  const DUR = 620;
  const from = cur === 'lobby' ? '.lobby-hub' : '.title-screen';
  const to = cur === 'lobby' ? '.title-screen' : '.lobby-hub';
  const KINDS = ['emblem', 'wordmark', 'title'];

  /* 1. 量旧矩形（此刻旧屏还在，量到的就是它真实的样子）。 */
  const before = KINDS.map((k) => {
    const el = doc.querySelector(`${from} .vt-${k}`);
    if (!el) return null;
    const r = toLogicalRect(el);
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  });

  /* 2. 换屏，并在**同一拍**里接上 FLIP。
     renderNow() 对 preact 是异步的，所以要等一拍才是新 DOM；这一拍里浏览器还没画 ——
     用微任务（不是 rAF）就能保证新元素挂上后立刻被处理，中间不出帧。 */
  renderNow();
  Promise.resolve().then(() => {}).then(() => {}).then(() => {
    /* 新屏已挂上。它那几样身上的进场动画（rise-in / tr-zoom）起点是 opacity:0 + 位移，
       会和 FLIP 打架，先停掉 —— 它们的位置/可见性从此完全由这里的 FLIP 决定。 */
    const targets = [];
    for (const k of KINDS) {
      const sel = `${to} .vt-${k}`;
      const el = doc.querySelector(sel);
      if (!el) continue;
      el.style.setProperty('animation', 'none', 'important');
      targets.push(el);
    }
    targets.forEach((el, i) => {
      const a = before[i];
      if (!a) return;
      const b = toLogicalRect(el);
      if (!b || !b.width || !b.height) return;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const sx = a.w / b.width;
      const sy = a.h / b.height;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1
        && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) return;
      el.style.transformOrigin = '0 0';
      /* translate 必须写在 scale 前面：反过来的话位移会被缩放放大，元素直接飞出画面。 */
      el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
          { transform: 'translate(0px, 0px) scale(1, 1)' },
        ],
        { duration: DUR, easing, fill: 'both' }
      );
    });
    /* 新屏里其余内容是"另一页的控件"，让它们淡进来，别硬闪。 */
    const rest = to === '.lobby-hub'
      ? [[['.hub-radar'], 90]]
      : [[['.title-login'], 140], [['.title-tag'], 160], [['.title-assets'], 180]];
    for (const [[sel], delay] of rest) {
      for (const el of doc.querySelectorAll(sel)) {
        el.animate([{ opacity: 0 }, { opacity: 1 }],
          { duration: 360, delay, easing: 'ease-out', fill: 'backwards' });
      }
    }
  });
}

/* 其它路由（局内、房间、统计…）。
   2026-11-17（第 4 轮）：原来这里什么过渡都不做 —— 用户报「从功能界面退出返回主界面通常直接切回」。
   仍然不调 document.startViewTransition：它是快照式的，会在快照那一拍把在跑的姿态算成静态值；
   而回主页时最要紧的恰恰是**助理的 spine 动画不能停**（卡顿就是这类快照/重建造成的）。
   改成把退场交给 CSS：旧屏先在原地做一次极短的淡出+微缩，再让新屏淡入。
   实际上旧屏是被 key 当场卸载的（见 App 里 key=${viewRoute}），没有可让它淡出的余地；
   **硬把旧屏再挂 160ms 是错的**：那会把 lobby 整个再挂一次，等于第二个 Pixi 上下文 +
   第二个助理实例，正是用户这轮要消灭的「重复初始化」。
   所以过渡只做「新屏淡入」这一半，底下的 .app-bg 全程在场垫住（不会闪黑）。 */

function App() {
  const route = useStore(selectRoute);
  // 画面上正在显示的那个画面比 store 慢一拍：换屏时先让浏览器拍下旧画面，再提交新画面，两次之间做交叉淡化。
  const [{ viewRoute, loginEntry }, setView] = useState({ viewRoute: route, loginEntry: false });

  useEffect(() => {
    if (route === viewRoute) return undefined;
    let alive = true;
    startRouteTransition(() => {
      if (alive) setView({ viewRoute: route, loginEntry: viewRoute === 'title' && route === 'lobby' });
    });
    return () => { alive = false; };
  }, [route, viewRoute]);
  const combatActive = useStore((s) => selectRoute(s) === 'game' && s.room?.inMatch === true
    && !s.match?.result && isCombatPhase(s.match?.public?.phase));
  const fullscreenWakeLock = useStore((s) => s.fullscreenWakeLock, Object.is, settingsStore);
  const fullscreenActive = useFullscreen();
  useScreenWakeLock(combatActive || (fullscreenWakeLock && fullscreenActive));
  useLang(); // a language switch re-renders the whole tree in place
  // 内容包开关 (shared/packData.js): the packs the room this client shows runs, so the data store lists only their
  // content. In a match the host's switches are in m.public.mods; in a room, room.state.mods. With neither (the lobby)
  // this effect does NOTHING — the lobby's 「Mod 菜单」 already pushed this device's preference into `data.setPacks`
  // (ui/mods.js rememberMods), which is what lets the hub's read-only screens (S.W.E.E.P. 报告) preview the packs the
  // player turned on. 需求方 2026-10-24: 「开启盟约 mod 后 S.W.E.E.P. 里看不到」— the old code passed null in the lobby and
  // that reset the store to the original content right after the menu had set it.
  const roomPacks = useStore((s) => (s.match?.public?.mods || s.room?.mods || null));
  useEffect(() => { if (roomPacks) data.setPacks(roomPacks); }, [roomPacks]);
  const [error, resetError] = useErrorBoundary((err) => console.error('[ui] screen crashed', err));
  // 「重新加载界面」 originally only cleared the error and re-rendered the SAME screen, which throws again at once —
  // the button looked dead (需求方 2026-11-01). Two things make it real: a new key forces the broken tree to be
  // rebuilt from scratch (every hook state reset, no half-mounted leftovers), and a screen that crashes twice in a
  // row falls back to the lobby, where the player can re-enter. The first retry is the common case (a transient
  // state that the remount clears); only a screen that is broken on its own data drops them out of it.
  const [reloadKey, setReloadKey] = useState(0);
  const [crashCount, setCrashCount] = useState(0);
  useEffect(() => { if (error) setCrashCount((n) => n + 1); }, [error]);
  const reload = () => { resetError(); setReloadKey((k) => k + 1); };
  const Screen = crashCount >= 2 && viewRoute !== 'lobby' ? LobbyScreen : SCREENS[viewRoute] || LobbyScreen;
  return html`<div class="app-root">
    <div class="app-bg" aria-hidden="true"></div>
    ${error ? html`<${ScreenCrashed} error=${error} reset=${reload} />` : html`<${Screen} key=${viewRoute + ':' + reloadKey} loginEntry=${loginEntry && reloadKey === 0} />`}
    <${TrustedNotice} />
    <${ConnectionBanner} />
    <${ToastHost} />
    <${UiHosts} />
    <${GuideHost} />
    <${LoadoutHost} />
    <${StatsHost} />
    <${VoteOverOverlays} />
  </div>`;
}

/** The room's version vote above 干员调配 / 统计数据 while one covers the room (ui/versionVote.js CoveredVersionVote). */
function VoteOverOverlays() {
  const lo = useStore((s) => !!s.open, Object.is, loadoutStore);
  const st = useStatsOpen();
  return html`<${CoveredVersionVote} covered=${lo || st} />`;
}

// ---- boot -----------------------------------------------------------------------------------------

async function waitForFonts(ms) {
  const fonts = document.fonts;
  if (!fonts || typeof fonts.load !== 'function') return;
  const loads = [
    fonts.load('900 1em "Noto Sans SC"', '卫戍协议盟约'), // i18n-ignore (font sample)
    fonts.load('700 1em "Noto Sans SC"', '开始'), // i18n-ignore (font sample)
    fonts.load('700 1em Bender', '0123456789'),
    fonts.load('700 1em Rajdhani', '0123456789'),
  ].map((p) => p.catch(() => null));
  await Promise.race([Promise.all(loads), new Promise((r) => setTimeout(r, ms))]);
}

function installGlobalErrorHandlers() {
  window.addEventListener('unhandledrejection', (ev) => {
    const err = ev.reason;
    // Media autoplay/abort rejections (audio.play() before a user gesture, interrupted loads) are
    // expected browser behaviour, not app errors: log quietly, never toast.
    if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) { console.warn('[app] ignored rejection', err.name); return; }
    console.error('[app] unhandled rejection', err);
    recordError('rejection', err);
    if (err instanceof NetError) toastError(err);
    else toast(t('发生意外错误：{error}', { error: describeError(err) }).slice(0, 120), 'error');
  });
  window.addEventListener('error', (ev) => {
    if (!(ev instanceof ErrorEvent)) return; // resource load errors are not script errors
    console.error('[app] uncaught error', ev.error || ev.message);
    recordError('error', ev.error || ev.message, ev.error ? null : `${ev.filename || '?'}:${ev.lineno || 0}:${ev.colno || 0}`);
  });
}

async function boot() {
  installGlobalErrorHandlers();
  // what this page downloads, by category, for the 问题反馈 report's traffic line (diag.js; nothing is sent anywhere)
  installTrafficMeter();
  // 全项目 UI 等比窗口缩放：先于设备支持与组件挂载建立逻辑桌面舞台与 CSSOM 虚拟视口
  installViewportScale();
  // touch / hover / fullscreen classes, zoom-gesture blocking, rotation re-layout (ui/device.js, css/devices.css)
  installDeviceSupport();
  // ★ 2026-11-21（第 9 轮·项 3）：位置与离线版 main.js:598 对齐 —— 设备支持之后、素材 worker 之前。
  //   这里装的是「手部指针跟随 + 点按按压特效」和「点击音」，两者都是全站级的，只在 boot 里装一次。
  installProtocolCursor();
  installInteractionFeedback();
  // Hashed art a player imported. HTTPS or localhost only; a failure here must not stop boot.
  void registerImportedAssetWorker();
  // A page restored from the back/forward cache has a dead socket and a stale token choice: start over.
  window.addEventListener('pageshow', (ev) => { if (ev.persisted) location.reload(); });
  // Pick this tab's reconnect token (asks other live tabs; ≤150 ms) while fonts load.
  const identityReady = identity.init();

  const pendingJoin = parseRoomParam(location.search);
  const savedName = sanitizeName(identity.loadName());
  const entered = identity.wasEntered() && !!savedName;
  store.set((s) => ({
    me: { ...s.me, name: savedName },
    session: { ...s.session, entered },
    ui: { ...s.ui, pendingJoin },
  }));

  wireNet();
  // 开场动画 (需求方 2026-10-25)：在标题画面出现之前播一遍活动入场动画。
  // 「进入房间 / 对局」时不让它盖住页面；资源没就绪时它自己会跳过（见 lobbyIntro 的 whenResourcesReady）。
  playLobbyIntro({
    skip: () => { const s = store.get(); return !!(s.match && s.match.public); },
  });
  // 内容包开关: seed the data store from this device's 「Mod 菜单」 preference on boot, so the lobby's read-only screens
  // (S.W.E.E.P. 报告) list the packs the player turned on. A room's own switches override it in the App effect below.
  data.setPacks(modsOn());
  installStatsRecorder(store); // follows the match on screen, so a 放弃模拟 can be recorded (ui/stats.js)
  // the loadout / 干员持有 / 自选 settings by operator, shown for the data on screen (DESIGN §35.23; a v1 store migrates)
  installSettingsViews();
  installLoadoutSync({ net });
  installOwnershipSync({ net });
  installDiySync({ net });
  // 干员皮肤 (docs/SKINS.md): keeps the server's copy of this browser's chosen appearances current (room.skins), from
  // ui/skins.js' own store — its 皮肤 section is rendered by screens/loadout.js.
  installSkinsSync({ net });
  // 名片干员 (PR #643 split 6): the operator on this browser's seat card (room.card, ui/seatArt.js cardStore) — after every
  // welcome, pick and content change, with the engine's retries (the room screen only reads and sets the pick)
  installCardSync({ net });
  // the room's cosmetic plugins and the player's own over the art manifest (content.js; nothing is fetched without them)
  installContent({ toast });
  // a room with gameplay plugins: its content set downloaded, checked and shown (content.js — DESIGN §32.6)
  installContentSet({ toast });
  // A bot prep's layout rehearsal the server offers this host's browser (DESIGN §14, SP_BOT_REHEARSAL=host on the
  // server): a same-origin module Worker simulates the candidates off the main thread and answers with its pick; a
  // browser that cannot run one answers `error` and the server rehearses itself. Nothing happens while the server
  // does not delegate. A gameplay-plugin room is never offered (the server keeps that rehearsal).
  rehearsal = createLazyRehearsal(net);
  net.attachBrowserHooks();
  // Audio: unlock on first gesture, BGM follows the route / match phase (js/audio.js).
  // a cosmetic plugin's sound that will not load falls back like its art (content.js, DESIGN §32 P1a)
  installAudio({ getManifest: () => data.get('assets'), subscribe: store.subscribe, getState: store.get, selectRoute, settings: settingsStore.get(),
    onFailed: (url) => cosmetics.fail(url) });
  memoryBudget.installBrowserHooks();
  // 点击音效（需求方 2026-11-01）: 一处全局接管所有明确按钮
  installClickSound();
  // …and the music follows the art: the screen's track again when the cosmetic layers change its URLs
  cosmetics.subscribe(() => audio.refreshBgm());
  // 自定义大厅背景与音乐 (ui/lobbyMedia.js): the player's own files of this browser, the music from the title on
  data.load('assets').catch(() => {});
  // Warm the data cache in the background (missing files are tolerated).
  data.loadAll('config').catch(() => {});
  // Optional local-client art manifest (emotes, tutorial pages, official UI sprites; DESIGN §13).
  data.load('local').catch(() => {});

  // Mod panel registry (DESIGN §34.3 / §34.19): a `welcome.modPanels` list is all a pack's client half needs. It is
  // created before the first connect, because `onWelcome` applies the list and a component wrap redraws the same <App/>.
  modPanels = createPanelRegistry({
    store,
    notify: () => {},
    onWrapsChanged: () => { if (appRoot) render(html`<${App} />`, appRoot); },
  });
  const connectWhenReady = identityReady.then(() => {
    if (entered) net.setName(savedName);
    else net.connect();
  });
  // the language (and its UI translations) before the first render: no Chinese flash for an English player
  const langReady = initLang().catch((err) => console.warn('[app] language setup failed', err));
  await Promise.all([waitForFonts(350), connectWhenReady, langReady]);
  const root = document.getElementById('app');
  appRoot = root;
  render(html`<${App} />`, root);

  // Track genuine keyboard navigation (Tab / Arrow keys) so focus brackets never leak on mouse/touch clicks
  // or programmatic focus restoration (e.g. closing a modal).
  const docEl = document.documentElement;
  const setKbd = (on) => docEl.classList.toggle('is-kbd', on);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' || (e.key && e.key.startsWith('Arrow'))) setKbd(true);
  }, true);
  for (const ev of ['pointerdown', 'mousedown', 'touchstart']) {
    window.addEventListener(ev, () => setKbd(false), true);
  }
  window.addEventListener('blur', () => setKbd(false));

  const splash = document.getElementById('boot');
  if (splash) {
    splash.classList.add('is-done');
    setTimeout(() => splash.remove(), 300);
  }
  globalThis.__SP__ = { store, net, data, version: 1 };
  // A page keeps the modules it imported at load time for its whole lifetime, so a deploy cannot reach an open tab
  // (ui/buildGuard.js): watch `/healthz.build`. Outside a match the page reloads itself; during a match the guard says
  // so instead (the connection banner offers 刷新页面) and reloads once the match — settlement screen included — is over,
  // so a running game is never thrown away.
  try {
    startBuildGuard({
      inMatch: () => selectRoute(store.get()) === 'game',
      onStale: ({ waiting }) => { if (waiting) store.patch('ui', { buildStale: true }); },
      // the same /healthz names how many plugins the server has: the title screen shows it before any hello
      onHealth: (h) => {
        const n = pluginCount(h.content), notices = h.content?.notices === true;
        if (n !== store.get().installedPlugins || notices !== store.get().installedNotices) store.set({ installedPlugins: n, installedNotices: notices });
      },
    });
  } catch (err) {
    console.warn('[app] build guard failed to start', err);
  }
}

boot().catch((err) => {
  console.error('[app] boot failed', err);
  const el = document.getElementById('boot-err');
  if (el) el.textContent = t('启动失败，请刷新页面重试');
});
