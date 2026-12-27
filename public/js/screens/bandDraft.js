import {StrategyBoostInfo} from '../ui/strategyBoostInfo.js';
// Band draft — BAND_DRAFT "2/2 选择策略" (research 06 §4.2, D1): left = draft order (avatar, name, state:
// … waiting / ⌛ 决策中 / chosen band ✓), current picker highlighted; centre = grid of every band allowed
// for the mode type (icon, name, LP); a band a teammate already picked carries the picker's avatar and is marked
// 队友已选 — it cannot be chosen again (research 09 §5, guidebook 策略与轮选; the server refuses it too); right =
// detail pane (icon, 初始生命值, name, effect name + rich description) with 跳过 (co-op, once) and 确认选择.
// One countdown (user playtest #4 item 4): every turn has the same clock (Match BAND_TURN_SECONDS, m.public.draft
// turnSeconds) and the step header counts it down — m.public.deadline IS the turn's end, the same number as the
// current picker's row. The highlighted band (the detail pane's) is what a turn that runs out takes: every change of it
// is reported (g.bandFocus) and the server assigns it while it is free, else 「华法琳」, else the first free strategy
// (timeoutBand). It starts on that default, so the tip under the order list always names what a timeout gives.
// Solo, and a co-op match with a single human (the server's soloUntimed: draft.untimed): no clock at all.
// A strategy built around a bond the mode switches off (bands.json bondIds ∩ the mode's inactive bonds — 标准: 潘格尼尼
// 拉特兰, 克莱门莎 阿戈尔, 玛恩纳 卡西米尔; the bot never picks one) reads 本局禁用 on its card and in the detail pane
// (BandOffTag / BandOffNote, DESIGN §21.26, §21.7's look); it stays selectable — information only.
// 本局信息 (GitHub issue #8 item 1, "选策略时没法返回查看禁用的干员和盟约"): 查看禁用盟约与干员 under the order list opens the
// briefing's bond rows, legend and 本局禁用干员 again, read-only (ui/matchInfo.js MatchInfoDialog — the very blocks of the
// briefing). The draft runs on underneath: its status line repeats the current turn and the countdown (draftInfoStatus),
// a turn change (a pick, a skip, a turn that runs out, an AI pick) closes it, the end of the draft unmounts it, and it
// never touches the highlighted band or the buttons.

import { useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, MicroLabel, doctorNo, useTicker, secondsLeft } from '../ui/components.js';
import { useGameData, BandIcon, RichText, PlayerAvatar, LpTower, Sprite } from '../ui/gameComponents.js';
import { highlightBondRows } from '../ui/richText.js';
import { ExitModal } from '../ui/matchChrome.js';
import {
  NativeDecisionHourglass,
} from '../ui/nativeAutocheUi.js';
import {
  NativePrepareBackground,
  NativePrepareTopBar,
  NativeConfirmButton,
  NativeTacticalConnector,
  NineSliceBg,
  usePrepareNativeUi,
  usePrepareShellActive,
  prepareSprite,
} from '../ui/nativePrepareShell.js';
import {bandIconUrl} from '../ui/assetUrls.js';
import { MatchInfoDialog, matchInfoModel } from '../ui/matchInfo.js';
import { NativeBandSelectedDetailDialog } from '../ui/matchInfo.js';
import { MatchEnemies } from '../ui/matchEnemies.js';
import { BriefingMap, NativeBondSection, NativeBannedSection, NativeStageEnemies } from './briefing.js';
import { aggregateStats, peekStatsRecords, strategyBadgeIds } from '../ui/stats.js';
import { actions, act } from '../ui/gameActions.js';
import { normalizeDraft, sortedPlayers, modeOffBonds, bandOffBonds, bandOffLine, pregameStepCount, pregameStepIndex } from '../ui/gameLogic.js';
import { useStore } from '../store.js';
import { NameCardLayer, namecardOf } from '../ui/namecards.js';
import { cardStore } from '../ui/seatArt.js';
import { data } from '../data.js';
import { audio } from '../audio.js';
import { TurnBanner, TURN_BANNER_LATE_MS } from '../ui/turnBanner.js';
import { onBootArt, preloadBootArt } from '../ui/protocolBoot.js';
import { reducedMotion } from '../ui/device.js';

import { t, tParts, tName } from '../../../shared/i18n.js';
import { crisisActive } from '../../../shared/contracts.js';
import { SQUAD_NAMES } from '../../../shared/constants.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** Strip duplicate leading 【effectName】 and tint official active-skill cost (mint) / usage cap (coral). */
function formatBandDesc(band) {
  let raw = String(band?.descPrts || band?.descRaw || band?.desc || '');
  if (band?.effectName) {
    const escaped = band.effectName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    raw = raw.replace(new RegExp(`^\\s*【${escaped}】\\s*\\n?`), '');
  }
  raw = highlightBondRows(raw);
  if (!raw.includes('<@autochess.green>')) {
    raw = raw.replace(/(拖拽使用[（(][^）)]+[）)])/g, '<@autochess.green>$1</>');
  }
  if (!raw.includes('<@autochess.red>')) {
    raw = raw.replace(/([（(]每场模拟限\d+次[）)])/g, '<@autochess.red>$1</>');
  }
  return raw;
}

/** Nothing known yet (before the records are read, or none). */
const NO_RECORDS = Object.freeze({ won: Object.freeze({}), badges: new Set(), trophies: 0 });

/**
 * What the wall shows from this browser's records (ui/stats.js): `won` bandId → runs won with it (the detail pane's
 * 已通过模拟 N 次), `badges` the strategies with the official corner badge — strategyBadgeIds, the stats page's rule: the
 * band's own victorCount (3 for all 45 in activity_table / data/bands.json) of clears, quit, test and 入门协议 runs left
 * out — and `trophies` for the name card's medal.
 * @param {any[]} records peekStatsRecords()
 * @param {Record<string, any>|any[]} bands data.get('bands')
 * @returns {{ won: Record<string, number>, badges: Set<string>, trophies: number }}
 */
export function draftRecords(records, bands) {
  try {
    const agg = aggregateStats(records);
    const won = Object.fromEntries(Object.entries(agg.bands || {}).map(([id, b]) => [id, b.wins | 0]).filter(([, n]) => n > 0));
    return { won, badges: new Set(strategyBadgeIds(records, bands)), trophies: agg.trophies || 0 };
  } catch { return NO_RECORDS; }
}

/** 本局禁用 on a strategy card whose bonds `names` the mode switches off (bandOffBonds); nothing otherwise. */
export function BandOffTag({ names = [] }) {
  return names.length ? html`<span class="dband__off" title=${bandOffLine(names)}>${t('本局禁用')}</span>` : null;
}

/** The detail pane's note for such a strategy: "本局禁用【拉特兰】盟约，此策略效果可能无法发挥" (the bond names struck through). */
export function BandOffNote({ names = [] }) {
  if (!names.length) return null;
  return html`<p class="draft-detail__off" role="note" aria-label=${bandOffLine(names)}><${Icon} name="info" /><span>${tParts('本局禁用{names}盟约，此策略效果可能无法发挥', { names: names.map((n, i) => html`<span key=${i}>${tParts('【{name}】', { name: html`<s class="draft-detail__offname">${n}</s>` })}</span>`) })}</span></p>`;
}

/**
 * Bands selectable in a mode (modeTypeList contains the mode's type), sorted by sortId.
 * @param {any[]} bands
 * @param {string|null} modeType 'SINGLE'|'MULTI'
 */
export function allowedBands(bands, modeType, modeId) {
  const sid = (b) => (Number.isFinite(b.sortId) ? b.sortId : 99);
  const list = (Array.isArray(bands) ? bands : [])
    .filter((b) => b && (!modeType || !Array.isArray(b.modeTypeList) || b.modeTypeList.includes(modeType)))
    .filter((b) => !b.regulationCatalog20261110 || (b.runtimeReady === true && b.selectable === true
      && !b.inactiveModeIdList?.includes(modeId)))
    .sort((a, b) => sid(a) - sid(b) || (a.bandId < b.bandId ? -1 : a.bandId > b.bandId ? 1 : 0));
  /*
   * 同名策略去重（2026-11-15 用户报告：选择界面出现两个「杜遥夜」）。与服务端 gamedata.bandIds() 的规则一致：
   * 规程目录里的新版优先，旧的同类策略（band_duyaoy）不再出现在候选里。
   */
  const pick = new Map();
  for (const b of list) {
    const name = typeof b.name === 'string' ? b.name.trim() : '';
    if (!name) { pick.set('#' + b.bandId, b); continue; }
    const prev = pick.get(name);
    if (!prev) { pick.set(name, b); continue; }
    if (b.regulationCatalog20261110 === true && prev.regulationCatalog20261110 !== true) pick.set(name, b);
  }
  const kept = new Set(pick.values());
  return list.filter((b) => kept.has(b));
}

/** The official default strategy of an automatic assignment (data/config.json bandDraft.timeoutBandId). */
export const DEFAULT_TIMEOUT_BAND = 'band_bldsk';

/**
 * The strategy the server assigns me when my turn times out (server/match/match/phases.js defaultBand): the official default
 * 「华法琳」 while no teammate holds it, else the first free strategy in draft order (sortId) — never one a teammate
 * already picked (队友已选).
 * @param {any[]} bands allowedBands(...) (sortId order)
 * @param {Map<string, any>} taken teammateBands(...)
 * @param {string} [defaultId]
 * @returns {string|null}
 */
export function timeoutBand(bands, taken, defaultId = DEFAULT_TIMEOUT_BAND) {
  const list = Array.isArray(bands) ? bands : [];
  const has = (id) => !!(taken && typeof taken.has === 'function' && taken.has(id));
  if (defaultId && !has(defaultId) && (!list.length || list.some((b) => b.bandId === defaultId))) return defaultId;
  return list.find((b) => !has(b.bandId))?.bandId || defaultId || null;
}

/**
 * Bands taken by teammates (队友已选): bandId → the picking players (never the viewer).
 * @param {Map<string, string>} picks normalizeDraft(...).picks (playerId → bandId)
 * @param {string} myId
 */
export function teammateBands(picks, myId) {
  const out = new Map();
  for (const [pid, bid] of picks instanceof Map ? picks : []) {
    if (pid === myId || typeof bid !== 'string') continue;
    if (!out.has(bid)) out.set(bid, []);
    out.get(bid).push(pid);
  }
  return out;
}

/**
 * The band the detail pane shows (= the highlighted band a turn that runs out takes): the current one, else my pick,
 * else the band a timeout would give me (timeoutBand: 「华法琳」 while free, else the first free one). When it is my
 * turn and the shown band was taken meanwhile (队友已选), that default instead (confirm would be disabled).
 * @param {string|null} sel
 * @param {{ bands: any[], taken: Map<string, any>, myPick: string|null, myTurn: boolean, defaultId?: string }} o
 */
export function draftSelection(sel, { bands, taken, myPick, myTurn, defaultId = DEFAULT_TIMEOUT_BAND }) {
  if (!Array.isArray(bands) || !bands.length) return sel;
  const free = timeoutBand(bands, taken, defaultId) || bands[0].bandId;
  if (!sel) return myPick || free;
  if (!myPick && myTurn && taken.has(sel)) return free;
  return sel;
}

/**
 * The strategy a turn that runs out assigns me (server Match.timeoutBand): the highlighted band while it is one of
 * the mode's and no teammate holds it, else timeoutBand. Null after my pick.
 * @param {string|null} sel the highlighted band
 * @param {{ bands: any[], taken: Map<string, any>, myPick?: string|null, defaultId?: string }} o
 */
export function autoPickBand(sel, { bands, taken, myPick = null, defaultId = DEFAULT_TIMEOUT_BAND }) {
  if (myPick) return null;
  const list = Array.isArray(bands) ? bands : [];
  const has = (id) => !!(taken && typeof taken.has === 'function' && taken.has(id));
  if (sel && !has(sel) && list.some((b) => b.bandId === sel)) return sel;
  return timeoutBand(list, taken, defaultId);
}

/**
 * The tip under the co-op draft order: the one skip, the turn clock and what a turn that runs out assigns me (the
 * highlighted band while free — autoPickBand). Untimed drafts (a single human) name no clock.
 * @param {{ timed: boolean, turnSeconds?: number|null, autoName?: string|null, selected?: boolean }} o
 *   selected: the auto pick is the highlighted band (not the default standing in for a band a teammate holds)
 */
export function draftTip({ timed, turnSeconds = null, autoName = null, selected = true }) {
  const skip = t('联合模拟在选择策略时可以进行一次跳过');
  if (!timed) return t('{skip}；本局不限时', { skip });
  const clock = Number(turnSeconds) > 0 ? t('每位博士有 {n} 秒', { n: Math.round(turnSeconds) }) : t('每位博士限时决策');
  if (!autoName) return t('{skip}；{clock}', { skip, clock });
  return selected ? t('{skip}；{clock}，超时将自动选择当前选中的「{autoName}」', { skip, clock, autoName })
    : t('{skip}；{clock}，超时将自动选择「{autoName}」', { skip, clock, autoName });
}

/**
 * The step header's countdown during the draft: the current turn's (m.public.deadline = draft.turnDeadline) with a
 * turn's length as the gauge total — null when the draft is untimed.
 * @param {any} pub m.public
 * @returns {{ deadline: number, total: number|null } | null}
 */
export function draftClock(pub) {
  const d = pub && typeof pub.draft === 'object' ? pub.draft : null;
  if (!d || d.untimed) return null;
  const deadline = Number(pub.deadline) > 0 ? Number(pub.deadline) : Number(d.turnDeadline) || 0;
  if (!(deadline > 0)) return null;
  return { deadline, total: Number(d.turnSeconds) > 0 ? Number(d.turnSeconds) : null };
}

/**
 * The status line of the 本局信息 dialog: what the draft does while the dialog covers it — my pick, else whose turn it is
 * with the turn's seconds left (the step header's number; none when untimed), warning at ≤ 10 s like the countdown.
 * @param {{ myPick?: string|null, pickName?: string|null, myTurn: boolean, turnName?: string|null, secs?: number|null,
 *   waiting?: boolean }} o waiting: teammates still have to pick after my pick
 * @returns {{ text: string, secs: number|null, tone: 'mint'|'gold'|'warn'|'dim' }}
 */
export function draftInfoStatus({ myPick = null, pickName = null, myTurn, turnName = null, secs = null, waiting = false }) {
  if (myPick) return { text: `${t('已选择「{name}」', { name: pickName || '' })}${waiting ? t('，等待其他博士') : ''}`, secs: null, tone: 'mint' };
  const s = Number.isFinite(secs) ? Math.max(0, Math.round(secs)) : null;
  const tone = s != null && s <= 10 ? 'warn' : 'gold';
  if (myTurn) return { text: t('轮到你决策'), secs: s, tone };
  return { text: turnName ? t('{turnName} 决策中', { turnName }) : t('等待轮到你'), secs: s, tone: s != null ? tone : 'dim' };
}

/**
 * BAND_DRAFT screen.
 * @param {{ held?: any }} props `held`: the draft as it ended, while screens/game.js keeps this screen on
 *   已选定策略 for DRAFT_HOLD_MS after the draft (heldDraftPub) — the screen is then only to look at.
 */
export function BandDraftScreen({ held = null } = {}) {
  const livePub = useStore((s) => s.match.public);
  const pub = held || livePub;
  const priv = useStore((s) => s.match.private);
  const myId = useStore((s) => s.me.playerId);
  // 第 160 轮批注 ④：决策顺序里自己那一行垫上名片底图（复用 room/lobby 同一条 cardStore 链路）
  const myBg = useStore((s) => s.bg, Object.is, cardStore);
  const myBgY = useStore((s) => s.bgY, Object.is, cardStore);
  const roomSolo = useStore((s) => s.room?.mode === 'solo');
  const gd = useGameData();
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(null);
  const [exit, setExit] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [boostOpen, setBoostOpen] = useState(false);
  const [browsePicked, setBrowsePicked] = useState(false);
  const [inspectBand, setInspectBand] = useState(null);
  const inShell = usePrepareShellActive();

  const mode = gd.config?.modes?.[pub?.modeId];
  const solo = roomSolo || mode?.type === 'SINGLE' || String(pub?.modeId || '').includes('single');
  const offBonds = modeOffBonds(mode, pub?.mods);
  if (solo) for (const id of pub?.soloUnselectedCore ?? []) offBonds.add(id);
  const modeId = pub?.modeId;
  const bands = useMemo(() => allowedBands(gd.list('bands').map(b=>gd.band(b.bandId)),
    mode?.type || (solo ? 'SINGLE' : 'MULTI'), modeId), [gd.ready, gd.strategyBoost, mode?.type, modeId, solo, data.locale()]);
  const players = sortedPlayers(pub);
  const draft = normalizeDraft(pub?.draft, players);
  const myPick = draft.picks.get(myId) || priv?.bandId || null;
  const myTurn = !myPick && (solo || draft.turnPid === myId);
  const skipsLeft = draft.skipsLeft.has(myId) ? draft.skipsLeft.get(myId) : (skipped ? 0 : 1);
  const canSkip = !solo && myTurn && skipsLeft > 0 && draft.order.filter((pid) => !draft.picks.has(pid)).length > 1;
  const taken = solo ? new Map() : teammateBands(draft.picks, myId);
  const pickers = new Map(); // bandId → players
  for (const [pid, bid] of draft.picks) {
    const p = players.find((x) => x.playerId === pid);
    if (!pickers.has(bid)) pickers.set(bid, []);
    pickers.get(bid).push(p || { playerId: pid, name: '?' });
  }

  // default selection: my pick, else what a timeout gives me (华法琳 while free); when my turn comes while the selected
  // band has been taken by a teammate meanwhile (队友已选), move the selection back to that default
  const defaultId = gd.config?.bandDraft?.timeoutBandId || DEFAULT_TIMEOUT_BAND;
  const takenKey = [...taken.keys()].sort().join(',');
  useEffect(() => {
    const next = draftSelection(sel, { bands, taken, myPick, myTurn, defaultId });
    if (next !== sel) setSel(next);
  }, [bands.length, myPick, myTurn, takenKey]);
  // "your turn" cue: the sound, and the event's 请选择策略 band (ui/turnBanner.js) once its art is in
  useEffect(() => { preloadBootArt(); }, []);
  const [turnBanner, setTurnBanner] = useState(0);
  // this browser's records (the official corner badge on the wall, 已通过模拟 N 次 in the detail pane): read after the
  // screen is up — the stats store can be large, and nothing on the draft waits for it
  const [local, setLocal] = useState(NO_RECORDS);
  useEffect(() => {
    const later = globalThis.requestIdleCallback ? (fn) => globalThis.requestIdleCallback(fn, { timeout: 1200 }) : (fn) => setTimeout(fn, 300);
    const cancel = globalThis.cancelIdleCallback && globalThis.requestIdleCallback ? (id) => globalThis.cancelIdleCallback(id) : (id) => clearTimeout(id);
    const id = later(() => setLocal(draftRecords(peekStatsRecords(), data.get('bands'))));
    return () => cancel(id);
  }, []);
  useEffect(() => {
    if (!myTurn) return undefined;
    audio.sfx('yourTurn');
    if (reducedMotion()) return undefined;
    const since = Date.now();
    return onBootArt(() => { if (Date.now() - since <= TURN_BANNER_LATE_MS) setTurnBanner((n) => n + 1); });
  }, [myTurn]);
  // the 本局信息 dialog never outlives the turn it was opened in: a turn change (a pick, a skip, a turn that ran out, an
  // AI pick) or my pick closes it, so whoever's turn begins sees the draft
  const turnKey = `${draft.turnPid || ''}|${myPick || ''}`;
  useEffect(() => { setInfoOpen(false); }, [turnKey]);
  // the held screen (inert) keeps no dialog open over it
  useEffect(() => { if (held) { setInfoOpen(false); setExit(false); } }, [!!held]);

  // one countdown (user playtest #4 item 4): the current turn's — m.public.deadline, the same clock as the picker's row
  const clock = solo ? null : draftClock(pub);
  // the highlighted band is what a turn that runs out takes (Match.timeoutBand): report every change before my pick
  const timed = !solo && !!pub?.draft && !pub.draft.untimed;
  const focusSent = useRef(null);
  useEffect(() => {
    // (a spectator seat — community report #26 — is in no draft order: it never reports)
    if (!timed || myPick || !sel || focusSent.current === sel || !draft.order.includes(myId)) return;
    focusSent.current = sel;
    act('g.bandFocus', { bandId: sel }, { sfx: false, quiet: true });
  }, [sel, timed, myPick]);

  /*
   * 名单位于滚动容器后,把「正在决策中」那一行滚进视野。
   *
   * 10 人以上时列表会滚动,轮到的可能正是可视区外的那一行 —— 玩家得自己找。**自己的行优先**:
   * 轮到我时先保证看得见自己(其余情况看当前决策者)。
   * 依赖里带上 order.length:人数变化(有人掉线重排)时重新校正一次。
   */
  const listRef = useRef(null);
  useEffect(() => {
    const box = listRef.current;
    if (!box) return;
    const cur = box.querySelector('.dorder.is-cur') || box.querySelector('.dorder.is-self');
    if (!cur) return;
    try { cur.scrollIntoView({ block: 'nearest' }); } catch { /* 老浏览器:忽略 */ }
  }, [draft.turnPid, draft.order.length, myId]);

  // what a timeout gives me: the highlighted band while free, else the default (never 队友已选 — match/phases.js timeoutBand)
  const autoId = autoPickBand(sel, { bands, taken, myPick, defaultId });
  const autoName = (autoId && gd.band(autoId)?.name) || gd.band(defaultId)?.name || tName('华法琳');

  const band = sel ? gd.band(sel) : null;
  const selTaken = !!band && taken.has(band.bandId);

  /**
   * 本局**有没有分队**(owner:「只有有分队的对局才有」)。
   *
   * 判据:公开名单里出现 **2 个及以上不同的 `poolId`**(`createPoolGroups` 给每个玩家盖章,单组房全为 1)。
   * 不直接读 `poolGroups` —— 那是服务端结构,客户端只有 `pub.players[].poolId`(views.js 已发布)。
   */
  const squadOf = (p) => (Number.isInteger(p?.poolId) ? p.poolId : null);
  const squadCount = new Set(players.map(squadOf).filter((x) => x != null)).size;
  const hasSquads = squadCount > 1;
  /**
   * 分队**全名** `Alpha分队` (owner:「找个位置加个xxx分队呗」)。
   *
   * 名字表复用 `SQUAD_NAMES`(与服务端同一份),不另起一套叫法。
   */
  const squadName = (p) => {
    const id = squadOf(p);
    if (id == null) return null;
    return t('{name}分队', { name: SQUAD_NAMES[id - 1] || String(id) });
  };
  /**
   * 玩家 id → **在自己分队里的号位**(1-based)。
   *
   * ⚠ owner:「p5 p4 p3 按照分队的一号位置 二号位置 三号位置的顺序来」——
   * `P` 后面那个数字是**队内号位**,不是分队编号。
   * (旧写法直接用 `poolId`,于是 Epsilon 分队的人显示成 `P5` —— 那是"第 5 组",不是"队里第 5 个"。)
   *
   * 号位按**决策顺序**(`draft.order`)在各自分队内数 1、2、3…
   * —— 决策顺序本身就是这条列表的排列顺序,所以号位与"这一队里谁先决策"一致,读起来最自然。
   *
   * 单人房 / 单组房 `draft.order` 为空(或只有自己),回落到按座位顺序数,
   * 保证号位在任何情况下都能算出来。
   */
  const squadPos = (() => {
    const seq = (Array.isArray(draft.order) && draft.order.length ? draft.order : players.map((p) => p.playerId));
    const seen = new Map();
    const pos = new Map();
    for (const pid of seq) {
      const p = players.find((x) => x.playerId === pid);
      const id = squadOf(p);
      const n = (seen.get(id) ?? 0) + 1;
      seen.set(id, n);
      pos.set(pid, n);
    }
    /* 不在 seq 里的人(理论上没有):按座位顺序补上,避免出现没有号位的行 */
    for (const p of players) {
      if (pos.has(p.playerId)) continue;
      const id = squadOf(p);
      const n = (seen.get(id) ?? 0) + 1;
      seen.set(id, n);
      pos.set(p.playerId, n);
    }
    return pos;
  })();
  /** 分队徽章 `P1`(队内号位)。取不到号位时不画。 */
  const squadTag = (p) => {
    const n = squadPos.get(p?.playerId);
    return n == null ? null : `P${n}`;
  };
  const confirm = async () => {
    if (!band || busy || !myTurn || selTaken) return;
    setBusy('pick');
    await actions.band(band.bandId);
    setBusy(null);
  };
  const skip = async () => {
    if (busy || !canSkip) return;
    setBusy('skip');
    if (await actions.bandSkip()) setSkipped(true);
    setBusy(null);
  };
  const turnName = players.find((p) => p.playerId === draft.turnPid)?.name;
  useTicker(clock ? 250 : 0);
  // the picker's row shows the step header's number (both read the one turn deadline)
  const turnSecs = clock ? secondsLeft(clock.deadline) : null;
  const turnLen = Number(pub?.draft?.turnSeconds) > 0 ? Math.round(pub.draft.turnSeconds) : null;
  const skipTip = draftTip({ timed, turnSeconds: turnLen, autoName, selected: autoId === sel });
  // 本局信息: the briefing's blocks (built only while the dialog is open) and the draft's state under it
  const info = infoOpen ? matchInfoModel(pub, { bonds: gd.list('bonds'), chess: gd.chess, mode, priv, diyData: { chess: data.get('chess'), backups: data.get('backups') } }) : null;
  const infoStatus = infoOpen ? draftInfoStatus({ myPick, pickName: myPick ? gd.band(myPick)?.name : null, myTurn, turnName, secs: turnSecs,
    waiting: !solo && !draft.done }) : null;

  /** 真的选了合约 —— 红雾的唯一判据(见 screens/briefing.js 同处的说明)。 */
  const crisisOn = crisisActive(pub?.contracts, pub?.difficulty);
  const nativeUi = usePrepareNativeUi();
  const playerBackSp = prepareSprite(nativeUi, 'player_list_back');
  const playerRadarSp = prepareSprite(nativeUi, 'player_list_dec_back');
  const playerDecSp = prepareSprite(nativeUi, 'player_list_back_dec');
  const selfCardSp = prepareSprite(nativeUi, 'player_card_self_frame');
  const teamCardSp = prepareSprite(nativeUi, 'player_card_team_frame');
  const fingerSp = prepareSprite(nativeUi, 'youturn_finger');
  const skipSp = prepareSprite(nativeUi, canSkip ? 'btn_skip' : 'btn_skip_disable');
  const groupStarSp = prepareSprite(nativeUi, 'img_group_title_icon_temp_bond');
  const groupBarBgSp = prepareSprite(nativeUi, 'img_list_title_bkg');
  const groupBracketSp = prepareSprite(nativeUi, 'img_list_title_text_bkg');
  const tileBackSp = prepareSprite(nativeUi, 'team_list_icon_back');
  const tileSelFrameSp = prepareSprite(nativeUi, 'team_list_selected_frame');
  const tileSelTextSp = prepareSprite(nativeUi, 'team_list_selected_text');
  const tileSelArrowSp = prepareSprite(nativeUi, 'team_list_selected_arrow');
  const tileMateSp = prepareSprite(nativeUi, 'team_list_mate_selected');
  const tileBanSp = prepareSprite(nativeUi, 'team_list_banned_icon');
  const detailBackSp = prepareSprite(nativeUi, 'team_info_back');
  const detailIconFrameSp = prepareSprite(nativeUi, 'team_icon_frame');
  const detailIdTitleSp = prepareSprite(nativeUi, 'team_id_title');
  const detailIntroTitleSp = prepareSprite(nativeUi, 'team_intro_title');
  const selectedBigSp = prepareSprite(nativeUi, 'team_info_selected_big_icon');
  const awardChessSp = prepareSprite(nativeUi, 'emoji_right_chess');
  const showPickedShowcase = !!(myPick && (!solo || !!held) && !browsePicked);
  const myPickBand = myPick ? gd.band(myPick) : null;

  const topStatus = html`<div class="prep-band-topstatus">
    ${myTurn ? html`<div class="prep-band-yourturn">
      ${fingerSp ? html`<img class="prep-band-yourturn__ico" src=${fingerSp.url} alt="" draggable=${false} />` : null}
      <span>${t('请选择策略')}</span>
    </div>` : draft.turnPid ? html`<div class="prep-band-otherturn">
      <span><b>${turnName || t('博士')}</b> ${t('决策中')}</span>
      <${NativeDecisionHourglass} label=${false} />
    </div>` : null}
    ${!solo ? html`<button type="button" class=${cx('prep-band-skip-pill', !canSkip && 'is-disabled')} data-testid="strategy-skip"
      disabled=${!canSkip || busy === 'skip'}
      onClick=${skip}
      title=${skipsLeft > 0 ? `${t('跳过本轮，稍后再选')} · ${skipTip}` : t('跳过次数已用完')}>
      <${NineSliceBg} sp=${skipSp} scale=${0.85} className="prep-band-skip-pill__bg" />
      <span>${t('跳过选择')}</span>
    </button>` : null}
  </div>`;

  // held after the draft (the server is already in BATTLE_CHECK): only to look at
  return html`<div class=${`screen prep-native prep-band${crisisOn ? ' is-crisis' : ''}${detailOpen ? ' is-detail-open' : ''}${showPickedShowcase ? ' is-picked-show' : ''}${held ? ' is-held' : ''}${inShell ? ' in-shell' : ''}`}
    inert=${held ? true : undefined} aria-busy=${held ? 'true' : undefined}>
    ${inShell ? null : html`<${NativePrepareBackground} manifest=${nativeUi} />`}
    ${crisisOn ? html`<div class="crisisveil" aria-hidden="true">
      <span class="crisisveil__mist"></span>
      <span class="crisisveil__pulse"></span>
    </div>` : null}

    <${NativePrepareTopBar}
      step=${pregameStepIndex(gd.config, 'BAND_DRAFT')}
      of=${pregameStepCount(gd.config)}
      title=${t('选择策略')}
      pub=${clock ? { ...pub, deadline: clock.deadline } : { ...pub, deadline: 0 }}
      total=${clock ? clock.total : null}
      onExit=${() => setExit(true)}
      onInfo=${held ? null : () => setInfoOpen(true)}
      status=${topStatus}
      manifest=${nativeUi} />

    <main class="prep-band-stage">
      <aside class="prep-band-left">
        <div class="prep-radar-panel">
          <${NineSliceBg} sp=${playerBackSp} scale=${0.6} className="prep-radar-panel__bg" />
          ${playerRadarSp ? html`<img class="prep-radar-panel__radar" src=${playerRadarSp.url} alt="" draggable=${false} />` : null}
          ${playerDecSp ? html`<img class="prep-radar-panel__dec" src=${playerDecSp.url} alt="" draggable=${false} />` : null}
          <div class="prep-band-plist" ref=${listRef}>
            ${(solo ? players.filter((p) => p.playerId === myId) : draft.order.map((pid) => players.find((p) => p.playerId === pid)).filter(Boolean)).map((p) => {
              const picked = draft.picks.get(p.playerId) || (p.playerId === myId ? myPick : p.bandId) || null;
              const cur = !picked && (solo || draft.turnPid === p.playerId);
              const isSelf = p.playerId === myId;
              const cardBg = isSelf ? (myBg || p.card?.bg) : p.card?.bg;
              const cardBgY = isSelf ? (myBg ? myBgY : p.card?.bgY) : p.card?.bgY;
              const hasNc = !!namecardOf(cardBg);
              const pband = picked ? gd.band(picked) : null;
              return html`<div key=${p.playerId}
                class=${cx('prep-pcard', hasNc && 'has-nc', cur && 'is-cur', picked && 'is-done', isSelf && 'is-self')}>
                ${hasNc ? html`<${NameCardLayer} card=${cardBg} y=${cardBgY} />` : null}
                ${(cur || isSelf) && selfCardSp ? html`<${NineSliceBg} sp=${selfCardSp} scale=${0.48} className="prep-pcard__selfbg" />` : null}
                ${(cur || isSelf) ? (tileSelArrowSp
                  ? html`<img class="prep-pcard__arrow" src=${tileSelArrowSp.url} alt="" aria-hidden="true" draggable=${false} />`
                  : html`<i class="prep-pcard__arrow prep-pcard__arrow--fb" aria-hidden="true"></i>`) : null}
                <div class="prep-pcard__body">
                  <div class="prep-pcard__main">
                    <${PlayerAvatar} player=${p} self=${isSelf} size="sm" />
                    <div class="prep-pcard__info">
                      <div class="prep-pcard__name">
                        <b>${p.name || t('博士')}</b>
                        <small>#${doctorNo(p.playerId)}</small>
                        ${p.isBot ? html`<span class="prep-pcard__ai">AI</span>` : null}
                      </div>
                      <div class="prep-pcard__badges">
                        ${awardChessSp ? html`<img class="prep-pcard__award" src=${awardChessSp.url} alt="" draggable=${false} />` : null}
                        ${hasSquads ? html`<span class="prep-pcard__squadline"><span class="prep-pcard__squad">${squadTag(p)}</span><span class="prep-pcard__squadname">${squadName(p)}</span></span>` : null}
                        ${picked ? html`<span class="prep-pcard__sub"><span class="t-mint">${pband?.name || t('已选择')}</span></span>`
                          : (!cur ? html`<span class="prep-pcard__sub"><span class="t-dim">${t('等待中')}</span></span>`
                            : (turnSecs != null ? html`<span class="prep-pcard__sub"><b class="num t-gold">${turnSecs}s</b></span>` : null))}
                      </div>
                    </div>
                  </div>
                  <div class=${`prep-pcard__status${cur ? ' is-cur' : picked ? ' is-done' : ''}`}
                    role=${picked ? 'button' : undefined}
                    tabIndex=${picked ? 0 : undefined}
                    title=${picked ? `${pband?.name || ''} · ${t('查看策略详情')}` : undefined}
                    onClick=${picked && pband ? () => setInspectBand({ player: p, band: pband }) : undefined}>
                    ${picked && teamCardSp ? html`<${NineSliceBg} sp=${teamCardSp} scale=${0.55} className="prep-pcard__statusbg" />` : null}
                    ${picked ? html`<${BandIcon} bandId=${picked} size="sm" />`
                      : cur ? html`<${NativeDecisionHourglass} unitScale=${0.9} />`
                      : html`<span class="prep-pcard__dots">···</span>`}
                  </div>
                </div>
              </div>`;
            })}
          </div>
          <div class="prep-radar-panel__ftr" aria-hidden="true">
            <span>PERSONNEL CHECKED</span>
          </div>
        </div>
      </aside>

      <${NativeTacticalConnector} active=${!!myPick || detailOpen} />

      ${showPickedShowcase && myPickBand ? html`<section class="prep-band-picked" aria-label=${t('已选定策略')}>
        ${detailBackSp ? html`<img class="prep-band-picked__bg" src=${detailBackSp.url} alt="" draggable=${false} />` : null}
        <div class="prep-band-picked__inner">
          <div class="prep-band-picked__top">
            <div class="prep-band-picked__art">
              ${detailIconFrameSp ? html`<${NineSliceBg} sp=${detailIconFrameSp} scale=${0.55} className="prep-band-detail__artframe" />` : null}
              <${BandIcon} bandId=${myPickBand.bandId} size="xl" />
            </div>
            <div class="prep-band-picked__meta">
              <div class="prep-band-picked__badge">
                ${selectedBigSp ? html`<img src=${selectedBigSp.url} alt="" draggable=${false} />` : null}
                <span>${t('已选定策略')}</span>
              </div>
              <h2 class="prep-band-picked__name">${myPickBand.name}</h2>
              <div class="prep-band-detail__hp">
                <span>${t('初始生命值')}</span>
                <${LpTower} value=${myPickBand.totalHp} size="md" />
              </div>
            </div>
          </div>
          <div class="prep-band-picked__eff">
            ${myPickBand.effectName ? html`<b class="prep-band-detail__effname">【${myPickBand.effectName}】</b>` : null}
            <${RichText} as="p" text=${formatBandDesc(myPickBand)} class="prep-band-detail__desc" />
          </div>
          <div class="prep-band-picked__foot">
            <span class="prep-band-picked__wait"><${Icon} name="hourglass" />${draft.done ? t('策略阶段完成，即将进入下一步…') : t('等待其他博士选择策略…')}</span>
            <button type="button" class="prep-band-picked__browse" onClick=${() => setBrowsePicked(true)}>${t('查看策略列表')}</button>
          </div>
        </div>
      </section>` : html`<section class="prep-band-grid" role="listbox" aria-label=${t('策略')}
        onClick=${(e) => { if (detailOpen && e.target === e.currentTarget) setDetailOpen(false); }}>
        ${[
          { key: 'gen', title: t('泛用型策略'), entries: bands.filter((b) => !b.bondIds?.length) },
          { key: 'bond', title: t('盟约型策略'), entries: bands.filter((b) => b.bondIds?.length) },
        ].filter((group) => group.entries.length).map((group) => html`<div class="prep-band-group" key=${group.key} role="group" aria-label=${group.title}>
          <header class="prep-band-group__hdr">
            ${groupBarBgSp ? html`<${NineSliceBg} sp=${groupBarBgSp} scale=${1} className="prep-band-group__hdrbg" />` : null}
            ${groupStarSp ? html`<img class="prep-band-group__ico" src=${groupStarSp.url} alt="" draggable=${false} />` : null}
            <h3 class="prep-band-group__title">
              <${NineSliceBg} sp=${groupBracketSp} scale=${0.9} className="prep-band-group__titlebg" />
              <span>${group.title}</span>
            </h3>
          </header>
          <div class="prep-band-group__tiles">
            ${group.entries.map((b) => {
              const who = pickers.get(b.bandId) || [];
              const isTaken = taken.has(b.bandId);
              const badged = local.badges.has(b.bandId);
              const isSel = sel === b.bandId;
              const isMine = myPick === b.bandId;
              const showFrame = ((detailOpen && isSel) || isMine) && !isTaken;
              const offNames = bandOffBonds(b, offBonds).map((id) => gd.bond(id)?.name || id);
              const iconUrl = bandIconUrl(gd.m, b.bandId);
              return html`<button key=${b.bandId} type="button" role="option"
                aria-selected=${isSel ? 'true' : 'false'}
                data-band=${b.bandId}
                aria-disabled=${isTaken ? 'true' : 'false'}
                title=${isTaken ? `${b.name} (${t('队友已选')})` : offNames.length ? `${b.name} · ${bandOffLine(offNames)}` : `${b.name} · HP ${b.totalHp}`}
                class=${cx('prep-band-tile dband', showFrame && 'is-sel', isMine && 'is-mine', isTaken && 'is-taken', offNames.length && 'is-off')}
                onClick=${() => { setSel(b.bandId); setDetailOpen(true); audio.sfx('tab', { volume: 0.5 }); }}>
                ${tileBackSp ? html`<img class="prep-band-tile__back" src=${tileBackSp.url} alt="" draggable=${false} />` : null}
                ${iconUrl ? html`<img class="prep-band-tile__art" src=${iconUrl} alt=${b.name} draggable=${false} />` : html`<span class="prep-band-tile__fb">${b.name}</span>`}
                ${showFrame ? html`<span key=${`sf-${b.bandId}`} class="prep-band-tile__selframe" aria-hidden="true">
                  ${tileSelTextSp ? html`<img class="prep-band-tile__seltxt" src=${tileSelTextSp.url} alt="" draggable=${false} />` : null}
                  ${tileSelFrameSp ? html`<${NineSliceBg} sp=${tileSelFrameSp} scale=${0.9} className="prep-band-tile__selframe-l" />` : null}
                  ${tileSelFrameSp ? html`<${NineSliceBg} sp=${tileSelFrameSp} scale=${0.9} className="prep-band-tile__selframe-r" />` : null}
                  ${tileSelArrowSp ? html`<img class="prep-band-tile__selarr prep-band-tile__selarr--b" src=${tileSelArrowSp.url} alt="" draggable=${false} />` : null}
                </span>` : null}
                ${isTaken ? html`<span class="prep-band-tile__taken">
                  <${NineSliceBg} sp=${tileMateSp} scale=${0.55} className="prep-band-tile__takenbg" />
                  <span>${t('队友已选')}</span>
                </span>` : null}
                ${offNames.length ? html`<span class="prep-band-tile__off" title=${bandOffLine(offNames)}>
                  ${tileBanSp ? html`<img src=${tileBanSp.url} alt=${t('本局禁用')} draggable=${false} />` : html`<i>!</i>`}
                </span>` : null}
                ${badged ? html`<span class="prep-band-tile__badge" data-testid="band-badge" title=${t('已通过模拟{n}次', { n: local.won[b.bandId] || 0 })}>
                  <${Sprite} k="statistics/strategyBadge" class="prep-band-tile__badge-art" />
                </span>` : null}
                ${who.length ? html`<span class="prep-band-tile__who">${who.slice(0, 3).map((p) => html`<${PlayerAvatar} key=${p.playerId} player=${p} size="sm" />`)}</span>` : null}
              </button>`;
            })}
          </div>
        </div>`)}
      </section>

      <aside class=${cx('prep-band-detail', detailOpen && 'is-open')} aria-hidden=${!detailOpen} inert=${!detailOpen ? true : undefined}>
        <div class="prep-band-detail__card">
          ${detailBackSp ? html`<img class="prep-band-detail__bgimg" src=${detailBackSp.url} alt="" draggable=${false} />` : null}
          <div class="prep-band-detail__inner">
            <button type="button" class="prep-band-detail__close" aria-label=${t('关闭')} onClick=${() => setDetailOpen(false)}><${Icon} name="close" /></button>
            ${band ? html`
              <div class="prep-band-detail__hero">
                <div class="prep-band-detail__art">
                  ${detailIconFrameSp ? html`<${NineSliceBg} sp=${detailIconFrameSp} scale=${1} className="prep-band-detail__artframe" />` : null}
                  <${BandIcon} bandId=${band.bandId} size="xl" />
                </div>
                <div class="prep-band-detail__hp">
                  <span class="prep-band-detail__hp-lbl">${t('初始生命值')}</span>
                  <span class="prep-band-detail__hp-badge num">${band.totalHp}</span>
                </div>
              </div>
              <div class="prep-band-detail__nameblk">
                ${detailIdTitleSp ? html`<img class="prep-band-detail__lblimg" src=${detailIdTitleSp.url} alt="" draggable=${false} />` : html`<${MicroLabel} tone="mint">TEAM ID</${MicroLabel}>`}
                <div class="prep-band-detail__namerow">
                  <h2 class="prep-band-detail__name">${band.name}</h2>
                  ${(crisisOn || gd.strategyBoost || Number.isFinite(pub?.contractPoints)) ? html`<button type="button"
                    class=${cx('prep-band-detail__boostbtn', boostOpen && 'is-open')}
                    aria-expanded=${boostOpen ? 'true' : 'false'}
                    onClick=${() => setBoostOpen((v) => !v)}>
                    <span>${t('合约加强')}</span>
                  </button>` : null}
                </div>
              </div>
              ${local.won[band.bandId] ? html`<p class="prep-band-detail__clear">${t('已通过模拟{n}次', { n: local.won[band.bandId] })}</p>` : null}
              ${boostOpen ? html`<div class="prep-band-detail__boostpop">
                <${StrategyBoostInfo} band=${band} active=${gd.strategyBoost} score=${Number.isFinite(pub?.contractPoints) ? pub.contractPoints : undefined} />
              </div>` : null}
              <${BandOffNote} names=${bandOffBonds(band, offBonds).map((id) => gd.bond(id)?.name || id)} />
              <div class="prep-band-detail__eff">
                ${detailIntroTitleSp ? html`<img class="prep-band-detail__lblimg" src=${detailIntroTitleSp.url} alt="" draggable=${false} />` : html`<${MicroLabel} tone="mint">INTRO</${MicroLabel}>`}
                ${band.effectName ? html`<b class="prep-band-detail__effname">【${band.effectName}】</b>` : null}
                <${RichText} as="p" text=${formatBandDesc(band)} class="prep-band-detail__desc" />
              </div>` : html`<p class="t-dim">${t('选择一个策略查看详情')}</p>`}
          </div>
        </div>

        <div class="prep-band-detail__actions">
          ${myPick ? html`<p class="prep-band-detail__status t-mint"><${Icon} name="check" />${t('已选择「{name}」', { name: gd.band(myPick)?.name || '' })}${!solo && !draft.done ? t('，等待其他博士') : ''}</p>`
            : selTaken ? html`<p class="prep-band-detail__status is-taken"><${Icon} name="close" />${t('队友已选，请选择其他策略')}</p>`
            : !myTurn ? html`<p class="prep-band-detail__status"><${Icon} name="hourglass" />${turnName ? t('{turnName} 正在决策…', { turnName }) : t('等待轮到你')}</p>` : null}
          <${NativeConfirmButton}
            label=${selTaken ? t('队友已选') : myPick ? t('已选定策略') : t('确认选择')}
            variant="band"
            isReady=${!!myPick}
            disabled=${!myTurn || !band || selTaken}
            loading=${busy === 'pick'}
            onClick=${confirm}
            className="prep-band__confirm"
            manifest=${nativeUi} />
        </div>
      </aside>`}
    </main>

    <${ExitModal} open=${exit} onClose=${() => setExit(false)} solo=${solo} />
    <${MatchInfoDialog} open=${infoOpen} onClose=${() => setInfoOpen(false)} model=${info}
      enemies=${infoOpen ? html`<${MatchEnemies} pub=${pub} gd=${gd} idScope="minfo" />` : null}
      nativeBody=${infoOpen && info ? html`<div class="native-minfo-body is-native">
        <section class="native-minfo-left">
          <${NativeBondSection} title=${t('核心盟约')} iconName="img_title_icon_perm_bond" bonds=${info.core} model=${info} nativeUi=${nativeUi} />
          <${NativeBondSection} title=${t('附加盟约')} iconName="img_title_icon_temp_bond" bonds=${info.addon} model=${info} nativeUi=${nativeUi} />
          <${NativeBannedSection} model=${info} nativeUi=${nativeUi} />
        </section>
        <aside class="native-minfo-right">
          <${BriefingMap} stage=${gd.stage(pub.stageId)} pool="" />
          <${NativeStageEnemies} pub=${pub} gd=${gd} nativeUi=${nativeUi} />
        </aside>
      </div>` : null}
      status=${infoStatus ? html`<span class=${cx('minfo-dlg__turn', `is-${infoStatus.tone}`)}>
        <${Icon} name=${infoStatus.tone === 'mint' ? 'check' : 'hourglass'} />${infoStatus.text}${infoStatus.secs != null ? html`<b class="num">${infoStatus.secs}s</b>` : null}
      </span>` : null} />
    <${NativeBandSelectedDetailDialog} open=${!!inspectBand?.band} onClose=${() => setInspectBand(null)} player=${inspectBand?.player} band=${inspectBand?.band} />
    ${turnBanner ? html`<${TurnBanner} key=${turnBanner} onDone=${() => setTurnBanner(0)} />` : null}
  </div>`;
}
