// Lobby screen, laid out like the event's entry (PR #643 split 6, PR #812): the official entry backdrop (assets
// `entry/entry_bkg_01` / `entry_bkg_02`, a plain dark field without the art pack; their position, size and opacity in
// css/screens/lobby.css are eyeballed from the event video [ASSUMED]), the emblem in radar rings and the title in the
// middle, the 成就统计 card, the 密钥加入 tile and 作战提示 at the left, the light S.W.E.E.P.报告 (screens/sweep.js: 盟约 /
// 策略 / 敌方资料 and the enemy codex) and 干员调配 plates at the right, and the two entries at the bottom right:
//   - 独立模拟 → 选择模拟协议 (ProtocolSelect): the difficulty (标准/险境/绝境/终极) cards beside its official picture
//     (`modeChoice/*_rhodes_island`), then 开始独立模拟.
//   - 同盟模拟 (or 密钥加入) → 选择同盟方式 (AllianceSelect), as in the event's 联合模拟 (research 06 §3.2): 创建同盟 creates
//     the room at once — at the remembered difficulty (`sp.pref.lobby.difficulty`, 标准 at first), which the host changes
//     in the room (screens/room.js: the difficulty pill opens this module's ProtocolSelect with 确认; the maintainer's
//     decision of 2026-10-21 — the event's own 选择模拟协议 before a co-op room belongs to 搜寻队友 (finding
//     teammates), which the remake dropped) — or join one with a 同盟密钥 (recent codes remembered) as a player
//     (加入同盟) or in one of its MAX_SPECTATORS spectator seats (观战: room.spectate, also while its match runs;
//     community report #26, a remake feature — the official room has none). The key field is the project's TextField (IME-safe Enter, the normalised
//     key written back, no length cap before normalizeCode: a long pasted invite link must reach it whole).
// The 成就统计 card is the lobby's statistics entry (the maintainer's decision of 2026-10-21: the top bar's 统计数据 chip
// is gone): it opens the 成就统计 window (screens/stats.js AchievementDialog), whose 查看完整统计 opens 统计数据. The
// 密钥加入 tile is a remake shortcut to 选择同盟方式 [ASSUMED: the event's hub has no such tile].
// Both dialogs are the project's Modal (focus trap, Esc, focus restored) styled to fill the screen. The top bar shows
// connection status + ping, and 大厅背景与音乐 (ui/lobbyMedia.js, PR #643 split 8): a lobby scene, the player's own
// picture / video over the official backdrop and own lobby music, kept in this browser only.
//
// Difficulty descriptions come from data/config.json `modes[modeId]` when present, else from the
// official act2autochess `modeDataDict` texts embedded below (desc + effectDescList), so the
// screen is complete before data is generated. Rounds: solo 标准 = 9, everything else 14 (+R15
// hidden core on 险境+), per research 00-INDEX §2. Battlefield pool (`modes[].stages`): 标准 always
// plays 战场#01, 险境 draws one of 8, 绝境 / 终极 one of 7 (m01 excluded).
// Official versions (DESIGN §35.23, M1; versions.js): with welcome.versions the top bar shows the version chip (ui/
// versionPicker.js VersionSwitch — this browser's choice, its data loaded and checked by content.js), the title names a
// version other than 第二期下半, 选择模拟协议 offers the difficulties of the version shown (its config's modes: 第一期 and
// 第二期上半 have no 终极; the remembered difficulty, when it is not offered, shows as the server's fallback — the highest
// offered below it — and stays remembered until the player picks one; the cards wait while the version loads), 创建同盟 /
// 独立模拟 create the room in that version (room.create `version`), and the 成就统计 card counts the records of its season.
// Texts go through t() (docs/I18N.md); the module-level tables hold msgids (N_) translated where they are shown, the
// config.json mode texts come localized from data.js.

// 需求方 2026-11-16：「加入同盟」整块（密钥输入 + 最近同盟 + 加入同盟 + 观战 + 提示）从主界面隐藏。
// 只隐藏入口，不删逻辑 —— 相关 state（code / busy / recent）、join() / spectate()、join-panel 样式全部保留，
// 将来要恢复只需把下面这个开关改回 true。
const SHOW_JOIN_ALLIANCE = false;

import { TestMark } from '../ui/testConsole.js';
import { ResumeMatchButton } from '../ui/resumeMatch.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { DIFFICULTIES, DIFFICULTY_NAMES, DIFFICULTY_COLORS, ROOM_CODE_LEN, MAX_SEATS, spectatorSeatLimit, modeIdFor, ERR, ULTIMATE_SEATS, ULTIMATE_DIFFICULTY } from '../../../shared/constants.js';
import { html, confirmDialog, Button, Icon, MicroLabel, AvatarFrame, doctorNo, Modal, PingPill, Spinner, DifficultyIcon, TextField, Panel, Tooltip, useLeaving } from '../ui/components.js';
import { Sprite, Img } from '../ui/gameComponents.js';
import { uiUrl } from '../ui/assetUrls.js';
import { peekStatsRecords, trophyMedalOf, aggregateStats, recordsOfSeason } from '../ui/stats.js';
import { TrophyBadge } from '../ui/trophies.js';
import { NameCardLayer, namecardOf } from '../ui/namecards.js';
import { AccountDialog } from '../ui/account.js';
import { cardStore } from '../ui/seatArt.js';
import { levelProgress, levelOf } from './settle.js';
import { OwnBackdrop, LobbyScene } from '../ui/lobbyMedia.js';
import { LobbyScene as DemoLobbyScene } from '../ui/lobbyScene.js';
import { HomeMusicMenu } from '../ui/homeMusicMenu20261102.js';
import { toast, toastError } from '../ui/toasts.js';
import { GuideButton, openGuide } from '../ui/guide.js';
import { RadarScene, CreateArt, JoinArt } from '../ui/allyArt.js';
import { ProtocolScene } from '../ui/protocolScene.js';
// 危机合约 (fork 常驻模式): the contract selection page. Imported statically like every other screen module — the mode is
// part of this build, not a lazily loaded plugin.
import { CrisisSelect } from '../ui/crisisSelect.js';
import { CrisisEventPage, CC_UI, CC_ART } from '../ui/crisisEventPage.js';
import { AchievementDialog, useStatsOpen } from './stats.js';
import { SweepReport } from './sweep.js';
import { Emblem } from './title.js';
import { SettingsButton } from '../ui/settings.js';
import { PwaInstallButton, detectFeatures, useMediaQuery, SHORT_SCREEN_QUERY } from '../ui/device.js';
import { LoadoutButton, openLoadout } from './loadout.js';
import { ModMenuButton } from './mods.js';
import { modsOn } from '../ui/mods.js';
import * as roomMods from '../roomMods.js';
import { net, identity } from '../net.js';
import { store, useStore, shallowEqual, loadPref, savePref } from '../store.js';
import { localAsset, data, getConfig, getMode, getStage, useData } from '../data.js';
import { RegModeGlyph, RegCrosshair, ModeChoiceIcon, RegHolo, OUTER } from '../ui/regulationLobby.js';
import { t, tc, N_ } from '../../../shared/i18n.js';
import { scriptOf } from '../../../shared/i18nPacks.js';
import { NoticesButton } from '../ui/notices.js';
import { VersionSwitch } from '../ui/versionPicker.js';
import { contentSet, retryContentSet } from '../content.js';
import { DEFAULT_VERSION, lobbyVersion, offeredDifficulties, fallbackDifficulty, seasonOf, soloTimedOf, soloTimeMsgid, versionLabel, ladderModes, ladderPick } from '../versions.js';

/** Official mode texts (activity_table act2autochess.modeDataDict), fallback when config.json is absent. */
/**
 * Forge 工坊（需求方 2026-10-24）：按钮跳的是**插件工作台** `/studio/`，不是 `editor/` 那个独立进程。
 *
 * 地址不能写死：工作台的 key 只打印在服务器窗口里（server/http/boot.js），浏览器拿不到。所以服务端开了一个
 * 只对本机带 key 的端点（server/http/routes.js `STUDIO_LINK_PATH`），这个按钮问它要地址：
 *   * 本机打开页面 ⇒ 拿到带 `#key=` 的深链，点一下就能改插件；
 *   * 局域网其它设备 ⇒ 拿到不带 key 的 `/studio/`（能看，改动被 gate 拒）；
 *   * 服务器关了工作台 ⇒ `url: null`，按钮**不画**（画一个点了 404 的按钮不如不画）。
 */
export const STUDIO_LINK_PATH = '/api/studio-link';
/** 一次页面生命周期内只问一次；`undefined` = 还没问，`null` = 这台服务器没有工作台。 */
let studioLink;
export function studioLinkUrl() {
  if (studioLink !== undefined) return studioLink;
  studioLink = null;
  try {
    fetch(STUDIO_LINK_PATH, { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { studioLink = j && typeof j.url === 'string' && j.url ? j.url : null; })
      .catch(() => { studioLink = null; });
  } catch { /* 没有 fetch（node 测试会 import 这个模块） */ }
  return studioLink;
}

export const MODE_TEXT = {
  single: {
    FUNNY: { code: 'AC-1', desc: N_('时长较短的模拟训练'), effects: [N_('可以快速完成作战'), N_('常规奖励')] },
    NORMAL: { code: 'AC-2', desc: N_('敌方攻击强度较高的模拟训练'), effects: [N_('可使用盟约数增加'), N_('大幅增加奖励')] },
    HARD: { code: 'AC-3', desc: N_('敌方攻击强度极高的模拟训练'), effects: [N_('作战环境困难'), N_('出现更加危险的敌人')] },
    ABYSS: { code: 'AC-4', desc: N_('敌方攻击强度到达极限的模拟训练'), effects: [N_('作战环境无比困难'), N_('出现极度危险的敌人')] },
  },
  multi: {
    FUNNY: { code: 'AC-1', desc: N_('敌方攻击强度较低的模拟训练'), effects: [N_('作战环境较为温和'), N_('常规奖励')] },
    NORMAL: { code: 'AC-2', desc: N_('敌方攻击强度较高的模拟训练'), effects: [N_('可使用盟约数增加'), N_('大幅增加奖励')] },
    HARD: { code: 'AC-3', desc: N_('敌方攻击强度极高的模拟训练'), effects: [N_('作战环境困难'), N_('出现更加危险的敌人')] },
    ABYSS: { code: 'AC-4', desc: N_('敌方攻击强度到达极限的模拟训练'), effects: [N_('作战环境无比困难'), N_('出现极度危险的敌人')] },
  },
  // 终极模拟 (the fork's third mode): one difficulty only — the AC-4 table, up to six 博士
  ultimate: {
    ABYSS: { code: 'AC-4', desc: N_('敌方攻击强度到达极限的模拟训练'), effects: [N_('作战环境无比困难'), N_('出现极度危险的敌人')] },
  },
};

/** Battlefield pool per difficulty when config.json is absent (the modes' `stages` lists; same for solo and co-op). */
export const STAGE_POOL = { FUNNY: ['act1autochess_m01'], NORMAL: 8, HARD: 7, ABYSS: 7 };

/**
 * Display name of a stage: stages.json when it is loaded, else derived from the id (act1 m0N → 战场#0N, act2 m0N → 战场#0(N+4)).
 * From the data name only its 战场#NN part (with a (上半) / (下半) mark) — 'Battlefield #NN (First Half)' in English.
 * @param {string} id e.g. 'act1autochess_m01'
 */
export function stageLabel(id) {
  const rec = getStage(id);
  if (rec && typeof rec.name === 'string' && rec.name) {
    const m = rec.name.match(/^(.*?#\d+(?:\s*[(（][^)）]*[)）])?)/);
    return m ? m[1] : rec.name.split(/\s+/)[0];
  }
  const m = String(id || '').match(/^act(\d)autochess_m(\d+)$/);
  return m ? t('战场#{no}', { no: String(Number(m[2]) + (m[1] === '2' ? 4 : 0)).padStart(2, '0') }) : '';
}

/**
 * The battlefield note of a difficulty (official wording): a single-stage pool is fixed ("战场固定为 战场#01"), a larger
 * one is drawn at random ("战场随机（共8张）").
 * @param {string[] | number | null | undefined} stages the mode's `stages` list (or a count)
 * @returns {string} '' when unknown
 */
export function stageNote(stages) {
  if (Array.isArray(stages)) {
    const ids = stages.filter((s) => typeof s === 'string' && s);
    if (ids.length === 1) { const name = stageLabel(ids[0]); return name ? t('战场固定为 {name}', { name }) : t('战场固定'); }
    return ids.length > 1 ? t('战场随机（共{n}张）', { n: ids.length }) : '';
  }
  return Number.isInteger(stages) && stages > 1 ? t('战场随机（共{stages}张）', { stages }) : '';
}

/** The lobby's mode cards, in display order: 独立模拟 / 同盟模拟 / 终极模拟 (the fork's six-博士 mode). */
export const MODE_CARDS = [
  {
    id: 'solo', name: N_('独立模拟'), en: 'SOLO SIMULATION', icon: 'user',
    desc: N_('独自调配资金与干员，以自己的节奏完成整场模拟。'),
    points: [N_('1 名博士'), N_('休整期与机变阶段不限时')],
  },
  {
    id: 'coop', name: N_('同盟模拟'), en: 'ALLIANCE SIMULATION', icon: 'users',
    desc: N_('与至多 {n} 名博士组成同盟，共享干员池，联防协作抵御敌潮。'), params: { n: MAX_SEATS - 1 },
    points: [N_('1–{n} 名博士 · 可由 AI 队友补位'), N_('联防阶段 · 最终攻势合并生命值')], pointParams: { n: MAX_SEATS },
    // the hub's line above the entry on a short screen, where the whole line is wider than the entry (§35.51)
    pointShort: N_('1–{n} 名博士'),
  },
  {
    id: 'ultimate', name: N_('扩展模拟'), en: 'EXTENDED SIMULATION', icon: 'crown',
    desc: N_('与至多 {n} 名博士组成同盟，共享干员池，联防协作抵御敌潮。'), params: { n: ULTIMATE_SEATS },
    points: [N_('1–{n} 名博士 · 可由 AI 队友补位'), N_('固定为终极难度')], pointParams: { n: ULTIMATE_SEATS },
  },
  // 危机合约 (shared/crisis.js): a persistent mode, not a per-room option — offered whenever the SERVER reports the
  // capability (welcome.crisis), which is every build carrying the rules table. The difficulty is not a choice: the
  // contract decides it (绝境模拟) and the server refuses any other value (server/lobby.js setDifficulty).
  // 两个赛季是两套独立页面（官方 crisisPages.js:180 的 skin 参数）：重燃测试作战与弧光作战各有自己的
  // 皮肤、词条表与图标，不能合并成一页加个切换按钮。
  {
    id: 'crisis', name: N_('重燃测试作战'), en: 'CONTINGENCY CONTRACT', icon: 'crown',
    desc: N_('签下由词条组成的合约，在绝境模拟下迎战。风险越高，收获越重。'),
    points: [N_('1 或 4 名博士'), N_('固定为绝境模拟 · 词条数值真实施加')],
    // 官方 cc-card 的横幅（crisisEvent.js:92 的 banner.png；重燃那条用活动中心顶部的 nav-crisis.png）
    banner: CC_UI + 'nav-crisis.png',
    cardClass: 'is-rekindle',
  },
  {
    id: 'crisisArc', name: N_('弧光作战'), en: 'ARCLIGHT CONTRACT', icon: 'crown',
    desc: N_('滞空焦点上的重力战。踩下重力按钮改变半场朝向，顺重力者加速、逆重力者受阻。'),
    points: [N_('1 或 4 名博士'), N_('重量与重力决定攻速 · 词条数值真实施加')],
    banner: CC_ART + 'banner.png',
    cardClass: 'is-arclight',
  },
];

/**
 * Text for a difficulty card, preferring data/config.json.
 * @param {'solo'|'coop'|'ultimate'} roomMode
 * @param {string} difficulty
 * @returns {{ code: string, desc: string, effects: string[], rounds: number, hidden: boolean, stageNote: string }}
 */
export function difficultyInfo(roomMode, difficulty) {
  const kind = roomMode === 'solo' ? 'single' : roomMode === 'ultimate' ? 'ultimate' : 'multi';
  const fallback = MODE_TEXT[kind][difficulty] || { code: '', desc: '', effects: [] };
  // modeIdFor() lower-cases the difficulty: never call it with a value the server did not validate.
  const m = DIFFICULTIES.includes(difficulty) ? getMode(modeIdFor(roomMode, difficulty)) : null;
  const effects = Array.isArray(m?.effectDescList)
    ? m.effectDescList.map((e) => String(e).replace(/^[·•・･\s]+/, '')).filter(Boolean)
    : fallback.effects.map((e) => t(e));
  const rounds = Number.isFinite(m?.lastRound) ? m.lastRound : roomMode === 'solo' && difficulty === 'FUNNY' ? 9 : 14;
  return {
    code: typeof m?.code === 'string' ? m.code : fallback.code,
    desc: typeof m?.desc === 'string' ? m.desc : t(fallback.desc),
    effects,
    rounds,
    hidden: difficulty !== 'FUNNY',
    stageNote: stageNote(Array.isArray(m?.stages) && m.stages.length ? m.stages : STAGE_POOL[difficulty]),
  };
}

/**
 * Text for a specific mode (e.g. 规程's 极速模拟 / 规程等级 1–20), falling back to difficultyInfo.
 * @param {string} modeId
 */
export function modeInfo(modeId) {
  const m = getMode(modeId) || {};
  const difficulty = DIFFICULTIES.includes(m.difficulty) ? m.difficulty : 'FUNNY';
  const base = difficultyInfo('coop', difficulty);
  const off = Array.isArray(m.inactiveBondIds) ? m.inactiveBondIds : [];
  return {
    ...base,
    name: typeof m.name === 'string' ? m.name : modeId,
    color: typeof m.color === 'string' && /^#?[0-9a-f]{6}$/i.test(m.color) ? (m.color.startsWith('#') ? m.color : `#${m.color}`) : DIFFICULTY_COLORS[difficulty],
    difficulty,
    code: typeof m.code === 'string' ? m.code : '',
    desc: typeof m.desc === 'string' && m.desc ? m.desc : t(MODE_TEXT.multi[difficulty]?.desc || ''),
    effects: Array.isArray(m.effectDescList) ? m.effectDescList.map((e) => String(e).replace(/^[·•・･\s]+/, '')).filter(Boolean) : [],
    rounds: Number.isFinite(m.lastRound) ? m.lastRound : base.rounds,
    hidden: Number.isFinite(m.hiddenRound),
    stageNote: stageNote(Array.isArray(m.stages) && m.stages.length ? m.stages : []),
    offBonds: off.map((id) => data.lookup('bonds', id)?.name || id),
  };
}

const CODE_RE = new RegExp(`^[A-Z0-9]{${ROOM_CODE_LEN}}$`);
/**
 * Normalise user input into a room code: accepts a pasted invite link (`…?room=ABCD`), keeps
 * upper-cased alphanumerics and clamps to the code length.
 * @param {string} v
 * @returns {string}
 */
export function normalizeCode(v) {
  let s = String(v ?? '');
  const m = s.match(/[?&]room=([A-Za-z0-9]+)/);
  if (m) s = m[1];
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LEN);
}

/**
 * A handler that Preact binds as `onClick=${fn}` receives the click EVENT as its first argument, and a default
 * parameter only applies to `undefined` — so `fn(c = code)` would normalise the event target into a nonsense code
 * (`String(el)` → `"[object HTMLElement]"` → "OBJE"). Only a string is ever a code; anything else falls back to the
 * input field. Returns null when neither yields a well-formed code.
 * @param {unknown} arg the argument a handler was called with
 * @param {string} field the current input-field value
 * @returns {string|null}
 */
export function codeArg(arg, field) {
  const k = normalizeCode(typeof arg === 'string' ? arg : field);
  return CODE_RE.test(k) ? k : null;
}

/**
 * Room code from a deep link query string (`?room=CODE`), or null when absent/malformed.
 * Accepts ROOM_CODE_LEN..ROOM_CODE_LEN+2 alphanumerics (the protocol's join limit).
 * @param {string} search e.g. location.search
 * @returns {string|null}
 */
export function parseRoomParam(search) {
  try {
    const raw = new URLSearchParams(search || '').get('room');
    if (!raw) return null;
    const code = raw.trim().toUpperCase();
    if (!/^[A-Z0-9]+$/.test(code)) return null;
    return code.length >= ROOM_CODE_LEN && code.length <= ROOM_CODE_LEN + 2 ? code : null;
  } catch {
    return null;
  }
}

/** The lobby's normal default difficulty (no saved preference): what `?playtest=` without a usable key falls back to. */
export const DEFAULT_DIFFICULTY = 'FUNNY';

/**
 * One-click playtest from a deep link (`?playtest=1[&difficulty=KEY]`, the Forge 一键试玩 button).
 * Any non-empty value other than `0` / `false` turns it on, so `?playtest=1`, `?playtest=true` and a bare `?playtest=`
 * with no value never crash. The difficulty is validated against the shared DIFFICULTIES list: anything unknown
 * (a stale bookmark, a hand-edited URL) falls back to the lobby's own default — an invalid key must never reach the
 * server, where `room.create` answers with BAD_MSG instead of a match.
 * @param {string} search e.g. location.search
 * @returns {{ mode: 'solo', difficulty: string }|null} null = no playtest requested; `difficulty` is always valid
 */
export function parsePlaytestParam(search) {
  try {
    const p = new URLSearchParams(search || '');
    const raw = p.get('playtest');
    if (raw == null) return null;
    if (['', '0', 'false'].includes(String(raw).trim().toLowerCase())) return null;
    const want = String(p.get('difficulty') || '').trim().toUpperCase();
    return { mode: 'solo', difficulty: DIFFICULTIES.includes(want) ? want : DEFAULT_DIFFICULTY };
  } catch {
    return null;
  }
}

/** Recently joined/created co-op room codes (most recent first). */
export function recentRooms() {
  const list = loadPref('recentRooms', []);
  return Array.isArray(list) ? list.filter((c) => typeof c === 'string' && CODE_RE.test(c)).slice(0, 4) : [];
}

/** @param {string} code */
export function rememberRoom(code, test = false) {
  if (!CODE_RE.test(code)) return;
  const recent = [code, ...recentRooms().filter((c) => c !== code)].slice(0, 4);
  const marks = loadPref('recentTestRooms', []);
  savePref('recentTestRooms', recent.filter(c => c === code ? test : Array.isArray(marks) && marks.includes(c)));
  savePref('recentRooms', recent);
}

export async function joinKnown(type, key) {
  // 带上内容集摘要（装了包的服务器上不带它会被闸门拒在门外）。`room.spectate` 不收摘要 —— 它是另一个座位类型，
  // 服务器只为它判进程集合；所以只有 `room.join` 走 `buildJoinPayload`。
  const fields = (extra = {}) => (type === 'room.join' ? { ...roomMods.buildJoinPayload(key), ...extra } : { code: key, ...extra });
  try { return await net.request(type, fields()); } catch (err) {
    if (err?.code !== ERR.TEST_CONFIRM) throw err;
    const text = type === 'room.spectate'
      ? t('这是测试房间，不计入任何记录。确认观战？')
      : t('这是测试房间，不计入任何记录。确认加入？');
    if (await confirmDialog({ title: t('测试'), text })) {
      return net.request(type, fields({ testAck: true }));
    }
  }
}


const FALLBACK_TIPS = [
  N_('联合模拟在选择策略时可以进行一次跳过'),
  N_('调度中心即使冻结，依然可以主动刷新'),
  N_('两件同名装备可以合成一件更强力的装备'),
  N_('只有达成完美作战的队友可以进行联防'),
];
const TIP_ROTATE_MS = 5000; // matchingTipRotateInterval

/** Rotating tactical tips (config.json `tips`, weighted list of { tip, weight }). */
function TipsPanel() {
  const cfg = getConfig();
  const fallback = FALLBACK_TIPS.map((x) => t(x));
  const tips = Array.isArray(cfg?.tips)
    ? cfg.tips.map((x) => (typeof x === 'string' ? x : x?.tip)).filter((x) => typeof x === 'string' && x)
    : fallback;
  const list = tips.length ? tips : fallback;
  const [idx, setIdx] = useState(() => Math.floor(Math.random() * list.length));
  useEffect(() => {
    const id = setInterval(() => setIdx((i) => i + 1), TIP_ROTATE_MS);
    return () => clearInterval(id);
  }, []);
  const i = ((idx % list.length) + list.length) % list.length;
  return html`<div class="tips brackets">
    <div class="tips__head">
      <${Icon} name="info" />
      <span>${t('作战提示')}</span>
      <${MicroLabel}>TACTICAL TIPS<//>
      <span class="tips__pager">
        <span class="tips__idx num">${String(i + 1).padStart(2, '0')}<span class="t-dim">/${String(list.length).padStart(2, '0')}</span></span>
        <button type="button" class="tips__nav" onClick=${() => setIdx(i - 1 + list.length)} aria-label=${t('上一条')}><${Icon} name="chevronLeft" /></button>
        <button type="button" class="tips__nav" onClick=${() => setIdx(i + 1)} aria-label=${t('下一条')}><${Icon} name="chevronRight" /></button>
      </span>
    </div>
    <p key=${i} class="tips__text">${list[i]}</p>
  </div>`;
}

/** The hand-drawn ring of the 已选定 stamp (two loose strokes). */
function StampRing() {
  return html`<svg class="pcard__ring" viewBox="0 0 120 100" aria-hidden="true" focusable="false">
    <path pathLength="1" d="M18 62C6 34 34 8 70 10c34 2 48 30 38 54-10 24-46 32-72 22C20 80 10 66 16 50" />
    <path pathLength="1" d="M30 20c22-14 62-12 78 10 12 18 4 44-16 54" />
  </svg>`;
}

/** A difficulty's rounds (+ 隐秘核心) and battlefields: on its card's meta line, and in the brief when the cards show only their names. */
function DifficultyRounds({ info }) {
  return [
    html`<span key="r"><b class="num">${info.rounds}</b> ${tc('rounds', '回合')}${info.hidden ? html` ${t('+ 隐秘核心')}` : null}</span>`,
    info.stageNote ? html`<span key="s" class="pcard__stage"><${Icon} name="rook" />${info.stageNote}</span>` : null,
  ];
}

/**
 * One difficulty of 选择模拟协议: name, text, effects, then code / rounds / 隐秘核心 / battlefields; the selected one slides
 * out with a glow in the difficulty's colour and the 已选定 stamp. `disabled`: shown, not chosen (a room's other doctors).
 */
function DifficultyCard({ roomMode, difficulty, selected, onSelect, disabled = false }) {
  const info = difficultyInfo(roomMode, difficulty);
  return html`<button type="button" class=${`pcard diff-card${selected ? ' is-on is-selected' : ''}`} style=${`--d-color:${DIFFICULTY_COLORS[difficulty]}`}
      disabled=${disabled} onClick=${() => onSelect(difficulty)} aria-pressed=${selected ? 'true' : 'false'}>
    <span class="pcard__glow" aria-hidden="true"></span>
    <span class="pcard__head">
      <${DifficultyIcon} difficulty=${difficulty} class="pcard__glyph" />
      <span class="pcard__name">${t(DIFFICULTY_NAMES[difficulty])}</span>
    </span>
    <span class="pcard__desc">${info.desc}</span>
    <span class="pcard__effects">${info.effects.map((e) => html`<span key=${e}>${e}</span>`)}</span>
    <span class="pcard__meta">
      ${info.code ? html`<span class="num">${info.code}</span>` : null}
      <${DifficultyRounds} info=${info} />
    </span>
    <span class="pcard__stamp" aria-hidden="true"><${StampRing} /><span class="pcard__tick"><${Icon} name="check" /></span><span class="pcard__ok">${t('已选定')}</span></span>
  </button>`;
}

/**
 * How much 选择模拟协议's cards show on a screen taller than 520 px (§35.18's leftover there: at 大 / 特大, in a small
 * window or a long language the four cards ran under 开始独立模拟, 终极模拟 out of view, even at 小 in 16:9 by a few px):
 * the first level at which they fit their column — 'full' (the name, the description, the effects, the rounds), 'brief'
 * (the description only in the brief at the left, where the chosen difficulty's already is), 'names' (a line each, as on
 * a phone; the brief adds the chosen difficulty's effects and rounds). A list that still does not fit scrolls.
 * `overflows(level)` lays the cards out at that level and says whether they spill. [ASSUMED] the levels and their order
 */
export const CARD_FIT_LEVELS = ['full', 'brief', 'names'];
export function pickCardFit(overflows) {
  return CARD_FIT_LEVELS.find((level) => !overflows(level)) || CARD_FIT_LEVELS[CARD_FIT_LEVELS.length - 1];
}

/**
 * Sets 选择模拟协议's `data-fit` (pickCardFit; css/screens/lobby.css) before the screen paints: at every render (a new
 * difficulty, language or label), when the list's box changes (the window, 文字大小 through the header and the button) and
 * whenever a font finishes loading (a web font that arrives late — after a resize, say — makes the lines taller). A level
 * only changes what the cards show, never the list's box, so measuring cannot loop.
 */
function ProtoFit() {
  const ref = useRef(null);
  const fit = () => {
    const body = ref.current?.closest('.proto__body');
    const list = body?.querySelector('.proto-list');
    if (!list) return;
    body.dataset.fit = pickCardFit((level) => { body.dataset.fit = level; return list.scrollHeight > list.clientHeight + 1; });
  };
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const list = ref.current?.closest('.proto__body')?.querySelector('.proto-list');
    if (!list) return undefined;
    let live = true;
    const refit = () => { if (live) fit(); };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(refit) : null;
    ro?.observe(list);
    const fonts = document.fonts;
    fonts?.ready?.then(refit);
    fonts?.addEventListener?.('loadingdone', refit);
    return () => { live = false; ro?.disconnect(); fonts?.removeEventListener?.('loadingdone', refit); };
  }, []);
  return html`<i ref=${ref} class="proto__fit" hidden></i>`;
}

/**
 * One of the two entries at the bottom right of the hub (独立模拟 / 同盟模拟), with its line above it: opens its dialog.
 * `timePoint` (the solo card only): the version's time rule after 「1 名博士」. Absent, the markup is today's — the
 * co-op card's long/short pair, or the solo card's single line. `timeShort` replaces the phone line; absent, the phone
 * keeps points[0] (「1 名博士」).
 */
export function HubEntry({ card, onOpen, timePoint = null, timeShort = null }) {
  // 危机合约的两个入口走官方的 .cc-card（crisisEvent.js:91 的 CrisisEventCard）：button.cc-card + img.cc-card__banner，
  // 版式全由 css/official/crisis-event.css 接管（.cc-card / .cc-card__banner 已完整），这里只对齐 DOM，不发明样式。
  if (card.banner) {
    return html`<div class="hub-entry-wrap">
      <span class="hub-entry__group"><${Icon} name=${card.icon} />${t(card.points[0], card.pointParams)}</span>
      <button type="button" class=${`cc-card ${card.cardClass}`} data-mode=${card.id} data-testid=${'cc-card-' + card.id}
          onClick=${() => onOpen(card.id)} title=${t(card.desc, card.params)} aria-label=${t(card.name)}>
        <img class="cc-card__banner" src=${card.banner} alt="" draggable=${false} />
      </button>
    </div>`;
  }
  const line = timePoint
    ? html`<span class="hub-entry__long">${t(card.points[0], card.pointParams)} · ${t(timePoint)}</span><span class="hub-entry__short">${timeShort ? t(timeShort) : t(card.points[0], card.pointParams)}</span>`
    : card.pointShort
      ? html`<span class="hub-entry__long">${t(card.points[0], card.pointParams)}</span><span class="hub-entry__short">${t(card.pointShort, card.pointParams)}</span>`
      : t(card.points[0], card.pointParams);
  // 扩展模拟 (需求方 2026-10-24): the hardest mode — its words go red, like its AC-4 card in 选择模拟协议
  const tone = card.id === 'ultimate' ? 'red' : null;
  return html`<div class="hub-entry-wrap">
    <span class="hub-entry__group"><${Icon} name=${card.icon} />${line}</span>
    <button type="button" class=${`mode-card hub-entry hub-entry--${card.id}${tone ? ` hub-entry--${tone}` : ''}`} data-mode=${card.id} onClick=${() => onOpen(card.id)}
        title=${t(card.desc, card.params)}>
      <span class="hub-entry__icon" aria-hidden="true"><${Icon} name=${card.icon} /></span>
      <span class="hub-entry__en">${card.en}</span>
      <span class="hub-entry__name">${t(card.name)}</span>
      <span class="hub-entry__corner" aria-hidden="true"></span>
    </button>
  </div>`;
}

/**
 * 顶栏的博士名片 (需求方 2026-11-01「图二」, ported from the source fork's lobby.js MeChip): the picked avatar, the name with
 * its trophy badge, DOCTOR #, and the name card behind all of it — the same card the room's seat plate shows. Opens
 * 成就统计 (the only place this browser keeps the trophies). Its own card, not the seat's: the hub has no seat.
 */
function MeChip({ me, onOpen }) {
  useData('assets');
  const card = useStore((s) => s, shallowEqual, cardStore);
  const m = data.get('assets');
  // 头像：别人的皮肤外观优先，其次干员自己的头像（与 assets.js avatarUrl 同义，但那条链路是懒加载的，
  // 不能进 main.js 的静态 import 图 —— plugins-client.test.js:445 钉住了这一点）
  const rec = card.avatar ? m?.chars?.[card.avatar] : null;
  const skinRec = rec && card.avatarLook ? rec.skins?.[card.avatarLook] : null;
  const face = (skinRec && (skinRec.avatar || skinRec.avatarE2)) || (rec && (rec.avatarE2 || rec.avatar)) || null;
  const label = t('我的账号');
  const has = !!namecardOf(card.bg);
  return html`<button type="button" class=${'me-chip' + (has ? ' has-nc' : '')} onClick=${onOpen} title=${label} aria-label=${label}>
    ${has ? html`<${NameCardLayer} card=${card.bg} y=${card.bgY} />` : null}
    <${AvatarFrame} size="sm" name=${me.name} src=${face} seat=${0} self=${true} />
    <span class="me-chip__text">
      <span class="me-chip__name"><${TrophyBadge} count=${card.trophies} class="tbadge--inline" />${me.name || t('博士')}</span>
      <${MicroLabel}>${me.playerId != null ? `DOCTOR #${doctorNo(me.playerId)}` : 'DOCTOR'}<//>
    </span>
    <${Icon} name="chart" class="me-chip__stats" />
  </button>`;
}

/**
 * The hub's top-left 成就统计 card (#643's, from the event video) — the lobby's statistics entry: a dusk scene with the
 * emblem, the trophy medal and count, and the label strip with the LV, all from this browser's records (ui/stats.js
 * peekStatsRecords, read only; no account). The LV is counted as the settlement counts it (screens/settle.js
 * levelProgress), the trophies as the window it opens counts them (ui/stats.js aggregateStats, the same number as its
 * 获得奖杯 and 统计数据's). Read again whenever 统计数据 closes (an import or 清空 there changes them). Opens the 成就统计
 * window (screens/stats.js AchievementDialog; its 查看完整统计 opens 统计数据).
 */
function AchievementCard({ onOpen }) {
  useData('config'); useData('assets');
  const cfg = data.get('config');
  const statsOpen = useStatsOpen();
  // the LV of the season shown (DESIGN §35.23: 第一期's records count toward 第一期's levels)
  const season = useStore((s) => seasonOf(lobbyVersion(s)));
  const { prog, trophies } = useMemo(() => {
    const records = recordsOfSeason(peekStatsRecords(), season);
    return { prog: levelProgress(records, { counted: false, rewards: cfg?.rewards }), trophies: aggregateStats(records).trophies };
  }, [cfg, statsOpen, season]);
  const lv = levelOf(prog.before, cfg?.rewards?.milestones);
  const medal = trophyMedalOf(trophies, cfg?.trophies?.medals);
  return html`<button type="button" class="hub-ach" onClick=${onOpen} title=${t('成就统计（本机记录）')}>
    <span class="hub-ach__scene" aria-hidden="true">
      <svg class="hub-ach__land" viewBox="0 0 320 110" preserveAspectRatio="none">
        <defs><linearGradient id="hubAchSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#2a2114" /><stop offset=".5" stop-color="#b8741c" /><stop offset="1" stop-color="#f0a636" /></linearGradient></defs>
        <rect width="320" height="110" fill="url(#hubAchSky)" />
        <path d="M0 110V80l28-12 22 9 34-27 27 18 30-13 41 23 27-11 31 17 33-21 47 25V110z" fill="#3a2a16" />
        <path d="M0 110V94l46-11 41 8 50-15 44 13 50-9 40 11 49-7V110z" fill="#18120b" />
        <path d="M262 110V70M262 80l-9-8M262 76l8-7M262 86l10-6" stroke="#18120b" stroke-width="2.5" fill="none" />
      </svg>
      <span class="hub-ach__mark"><${Emblem} /></span>
      <span class="hub-ach__rank">
        <${Img} src=${medal ? uiUrl(data.get('assets'), `medalIcon/${medal.iconId}`) : null} class="hub-ach__medal" fallback=${html`<${Icon} name="rook" />`} />
        <small><${Icon} name="crown" /><b class="num">${trophies}</b></small>
      </span>
    </span>
    <span class="hub-ach__label">
      <${AchBadge} class="hub-ach__badge" />
      <span>${t('成就统计')}</span><b class="hub-ach__lv num">LV.${lv.lv}</b>
    </span>
  </button>`;
}

/** The 成就统计 label's badge (original drawing). */
function AchBadge({ class: cls }) {
  return html`<svg class=${cls} viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 3h14v12l-7 6-7-6zm4 5v2h2V8zm4 0v2h2V8zm-4.5 4.2a4.5 4.5 0 0 0 7 0l-1.3-1a3 3 0 0 1-4.4 0z" fill-rule="evenodd" /></svg>`;
}

/**
 * 成就统计 on short screens (≤ 520 px tall, a phone in landscape), where the left column with the card gives way: a plate
 * under S.W.E.E.P. and 干员调配 that opens the same window, so the lobby keeps its statistics entry there too [ASSUMED: a
 * remake layout for small screens; css/screens/lobby.css shows it only then].
 */
function AchievementPlate({ onOpen }) {
  return html`<button type="button" class="hub-plate hub-plate--ach" onClick=${onOpen} title=${t('成就统计（本机记录）')}>
    <span class="hub-plate__glyph"><${AchBadge} /></span>
    <span class="hub-plate__label">${t('成就统计')}</span>
  </button>`;
}

/** A tile of the hub's left column (密钥加入). */
function HubTile({ icon, label, en, onClick, class: cls = '' }) {
  return html`<button type="button" class=${`hub-tile ${cls}`} onClick=${onClick}>
    <span class="hub-tile__icon" aria-hidden="true"><${Icon} name=${icon} /></span>
    <span class="hub-tile__text"><span class="hub-tile__label">${label}</span><span class="hub-tile__en">${en}</span></span>
  </button>`;
}

/** Crossed blades in a hexagon: the S.W.E.E.P. plate's glyph (original drawing). */
function SweepGlyph() {
  return html`<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <path d="M16 2.5 27.7 9.2v13.6L16 29.5 4.3 22.8V9.2z" fill="none" stroke="currentColor" stroke-width="1.5" />
    <path d="M9 9l12.5 12.5M23 9 10.5 21.5" stroke="currentColor" stroke-width="2.2" />
    <path d="M19.2 23.8l4.6-4.6M8.2 19.2l4.6 4.6M21.6 21.6l2.2 2.2M10.4 21.6l-2.2 2.2" stroke="currentColor" stroke-width="1.8" />
  </svg>`;
}

/** S.W.E.E.P.报告: a light plate with bracket marks; opens the report (screens/sweep.js). */
function SweepPlate({ onClick }) {
  return html`<button type="button" class="hub-plate hub-plate--sweep lobby-sweep" onClick=${onClick} title=${t('S.W.E.E.P.报告：盟约、策略与敌方资料')}>
    <span class="hub-plate__glyph"><${SweepGlyph} /></span>
    <span class="hub-plate__label">${t('S.W.E.E.P.报告')}</span>
    <span class="hub-plate__tag">REPORT</span>
  </button>`;
}

/**
 * The event entry's backdrop: the official glow (`entry/entry_bkg_01`) and Rhodes Island hologram (`entry/entry_bkg_02`)
 * over a dark field with a faint grid; without the art pack only the field and the grid.
 */
function HubBackdrop() {
  return html`<div class="hub-bg" aria-hidden="true">
    <${Sprite} k="entry/entry_bkg_01" class="hub-bg__glow" />
    <${Sprite} k="entry/entry_bkg_02" class="hub-bg__ship" />
    <span class="hub-bg__grid"></span>
    <${LobbyScene} />
    <${OwnBackdrop} />
  </div>`;
}

/** The radar rings behind the emblem (original drawing; the sweep stops under 减少动态效果). */
function HubRadar() {
  return html`<div class="hub-radar vt-radar" aria-hidden="true">
    <svg viewBox="-240 -240 480 480">
      <circle r="92" /><circle r="152" /><circle class="hub-radar__ticks" r="214" />
      <path d="M-236 0H-176M176 0H236M0 -236V-176M0 176V236" />
    </svg>
    <i class="hub-radar__sweep"></i>
  </div>`;
}

/** The emblem (official `entry/season_logo`, the title's dot emblem without the art pack) in its radar, and the title. */
function HubTitle() {
  // a title in an alphabetic script (English …) is set like the title screen's: no wordmark above it, ": " between
  const alphabetic = scriptOf(t('卫戍协议')) === 'alphabetic';
  // another official version (DESIGN §35.23): its name under the title
  const version = useStore(lobbyVersion);
  return html`<div class="hub-center">
    <div class="hub-center__mark"><${HubRadar} /><${Emblem} class="vt-emblem" /></div>
    ${alphabetic ? null : html`<div class="hub-center__en vt-wordmark">STRONGHOLD PROTOCOL <b>ALLIANCE</b></div>`}
    <h1 class=${`hub-center__title${alphabetic ? ' hub-center__title--latin' : ''} vt-title`}>${t('卫戍协议')}<span>${alphabetic ? ': ' : '：'}</span><em>${t('盟约')}</em></h1>
    ${version !== DEFAULT_VERSION ? html`<div class="hub-center__ver" data-testid="hub-version">· ${versionLabel(version)}</div>` : null}
  </div>`;
}

/** File names of the official 选择模拟协议 pictures (assets `modeChoice/<name>_rhodes_island`). */
const PROTOCOL_ART = { FUNNY: 'funny', NORMAL: 'normal', HARD: 'hard', ABYSS: 'abyss' };

/** The selected difficulty's scene (ui/protocolScene.js): the official picture on the drawn grid, squares and cable. */
function ProtocolArt({ difficulty }) {
  useData('assets');
  return html`<${ProtocolScene} difficulty=${difficulty} art=${uiUrl(data.get('assets'), `modeChoice/${PROTOCOL_ART[difficulty]}_rhodes_island`)} />`;
}

/** The ‹ + dotted rook plate at the top left of the full-screen dialogs: back to the hub (or the dialog below). */
function BackPlate({ onClick, class: cls = '' }) {
  return html`<button type="button" class=${`proto-back ${cls}`} onClick=${onClick} title=${t('返回')} aria-label=${t('返回')}>
    <${Icon} name="chevronLeft" /><span class="proto-back__home"><${Icon} name="rook" /></span>
  </button>`;
}

/**
 * 选择模拟协议 (laid out after the event's second screen): full screen — the selected difficulty's official picture and
 * brief at the left, the four difficulty cards down the right (the chosen one slides out with the 已选定 stamp), the hint
 * and 开始独立模拟 below them (with the test-room box while the server runs in test mode). The project's Modal (focus
 * trap, Esc, focus restored) styled to fill the screen. The lobby opens it for 独立模拟 only (a co-op room is created
 * from 选择同盟方式 and its difficulty changed in the room); the room (screens/room.js) opens it with `action` / `hint`
 * replacing the button's label and the hint (the host's 确认), or `readOnly` — the cards shown, not chosen, and no
 * button (the other doctors: the host chooses).
 */
/**
 * The rows of 请选择模拟难度, top-down: a laddered solo's 规程等级 n from highest down to 1, then 极速模拟;
 * else the offered difficulties in reverse order (终极 → 标准).
 */
export function regRows(roomMode, ladder, difficulties) {
  if (ladder) {
    const levels = ladder.filter((m) => DIFFICULTIES.includes(m.difficulty)).sort((a, b) => (b.sortId ?? 0) - (a.sortId ?? 0));
    const side = ladder.filter((m) => !DIFFICULTIES.includes(m.difficulty));
    return [...levels, ...side].map((m) => {
      const info = modeInfo(m.id);
      return { id: m.id, name: info.name, color: info.color, difficulty: typeof m.difficulty === 'string' ? m.difficulty : info.difficulty, code: info.code, info };
    });
  }
  return DIFFICULTIES.filter((d) => difficulties.includes(d)).reverse().map((d) => {
    const info = difficultyInfo(roomMode, d);
    return { id: d, name: t(DIFFICULTY_NAMES[d]), color: DIFFICULTY_COLORS[d], difficulty: d, code: info.code, info };
  });
}

function RegListFocus({ at }) {
  const ref = useRef(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    const list = ref.current?.parentElement?.querySelector('.rp-list');
    const row = list?.querySelectorAll('.rp-row')[at];
    if (!list || !row) return;
    const top = row.offsetTop - (list.clientHeight - row.offsetHeight) / 2;
    const still = first.current || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    first.current = false;
    if (typeof list.scrollTo === 'function') list.scrollTo({ top, behavior: still ? 'auto' : 'smooth' });
    else list.scrollTop = top;
  }, [at]);
  return html`<i ref=${ref} class="rp-focus" hidden></i>`;
}

const START_CHECK = html`<svg viewBox="0 0 40 44" aria-hidden="true" focusable="false"><rect x="3" y="3" width="34" height="32" rx="5" fill="none" stroke="currentColor" stroke-width="3.6" />
  <path d="M11 18l7 7 12-13" fill="none" stroke="currentColor" stroke-width="4.2" /><path d="M6 41h28" stroke="currentColor" stroke-width="3" /></svg>`;

/**
 * 请选择模拟难度 — holographic difficulty picker (ported from Stronghold-Protocol).
 */
export function RegulationProtocol({ roomMode, difficulty, onDifficulty, onClose, onCreate, busy, online, testMode = false, asTest = false, onTest = () => {},
  action = null, hint = null, readOnly = false, difficulties = DIFFICULTIES, loading = false, failed = false, soloTime = null, ladder = null, modeId = null,
  onMode = null, season = null }) {
  const effectiveDiffs = roomMode === 'ultimate' ? [ULTIMATE_DIFFICULTY] : difficulties;
  const rows = regRows(roomMode, roomMode === 'ultimate' ? null : ladder, effectiveDiffs);
  const selId = (roomMode !== 'ultimate' && ladder) ? (rows.some((r) => r.id === modeId) ? modeId : rows[0]?.id ?? null) : (roomMode === 'ultimate' ? ULTIMATE_DIFFICULTY : difficulty);
  const at = Math.max(0, rows.findIndex((r) => r.id === selId));
  const sel = rows[at] || null;
  const info = sel?.info || difficultyInfo(roomMode, roomMode === 'ultimate' ? ULTIMATE_DIFFICULTY : difficulty);
  const glyph = sel?.difficulty || difficulty;
  const color = sel?.color || DIFFICULTY_COLORS[glyph] || DIFFICULTY_COLORS.FUNNY;
  const pick = (id) => { if (roomMode === 'ultimate') return; if (ladder) onMode?.(id); else onDifficulty?.(id); };
  const step = (e, i) => {
    const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const next = rows[Math.min(rows.length - 1, Math.max(0, to))];
    if (!next || next.id === rows[i]?.id) return;
    pick(next.id);
    e.currentTarget.parentElement?.querySelector(`.rp-row[data-mode="${next.id}"]`)?.focus();
  };
  const label = action || (roomMode === 'solo' ? t('开始模拟') : roomMode === 'ultimate' ? t('开始模拟') : t('创建同盟'));
  const sceneD = DIFFICULTIES.includes(glyph) ? glyph : 'FUNNY';
  const goArt = localAsset(OUTER, 'confirm_btn_bg');
  const off = sel?.info?.offBonds || [];
  return html`<${Modal} open=${true} onClose=${onClose} class="proto proto--reg" veilClass="proto-veil">
    <div class="proto__body rp" style=${`--d-color:${color}`} data-difficulty=${glyph} data-mode=${roomMode} data-season=${season || ''} data-look="official"
      data-script=${scriptOf(t('卫戍协议'))} data-testid="reg-picker">
      <div class="rp-bg" aria-hidden="true"><span class="rp-bg__mark">RHODES<br />ISLAND</span></div>
      <header class="proto-top rp-top">
        <${BackPlate} onClick=${onClose} class="proto__back" />
        <div class="rp-title"><h2 class="modal__title">${t('请选择模拟难度')}</h2><${ModeChoiceIcon} /></div>
      </header>
      <div class="rp-main">
        <section class="rp-stage" aria-hidden="true">
          <div key=${`${glyph}:${color}`} class="rp-stage__pic"><${RegHolo} difficulty=${glyph}
            fallbackArt=${uiUrl(data.get('assets'), `modeChoice/${PROTOCOL_ART[sceneD]}_rhodes_island`)} /></div>
        </section>
        <section class="rp-side">
          ${failed ? html`<p class="proto-list__wait rp-wait is-failed" data-testid="proto-failed"><${Icon} name="warn" />${t('版本数据校验失败')}
              <${Button} size="sm" variant="secondary" data-testid="proto-retry" onClick=${retryContentSet}>${t('重试')}<//></p>`
            : loading ? html`<p class="proto-list__wait rp-wait" data-testid="proto-loading"><${Spinner} size="sm" />${t('正在载入版本数据…')}</p>` : null}
          <div class="rp-list" role="radiogroup" aria-label=${t('模拟难度')} aria-busy=${loading ? 'true' : 'false'} data-testid="proto-list">
            ${rows.map((r, i) => html`<button key=${r.id} type="button" role="radio" class=${`rp-row${i === at ? ' is-on' : ''}${i < at ? ' is-above' : ''}`}
                style=${`--d-color:${r.color}`} data-mode=${r.id} data-difficulty=${r.difficulty} aria-checked=${i === at ? 'true' : 'false'}
                tabIndex=${i === at ? 0 : -1} disabled=${readOnly || loading || roomMode === 'ultimate'} data-autofocus=${i === at ? '' : undefined}
                title=${r.code ? `${r.name} · ${r.code}` : r.name} onClick=${() => pick(r.id)} onKeyDown=${(e) => step(e, i)}>
              ${i === at ? html`<span class="rp-row__tag" aria-hidden="true">${t('当前选择')}</span>` : null}
              <span class="rp-row__icon"><${RegModeGlyph} kind=${r.difficulty} /></span>
              <${RegCrosshair} />
              <span class="rp-row__text"><span class="rp-row__name">${r.name}</span>${r.code ? html`<span class="rp-row__code num">${r.code}</span>` : null}</span>
            </button>`)}
          </div>
          <${RegListFocus} at=${at} />
        </section>
      </div>
      <footer class="rp-bar">
        <div class="rp-bar__mode">
          <span class="rp-bar__icon"><${RegModeGlyph} kind=${glyph} /></span>
          <b class="rp-bar__name">${sel ? sel.name : t(DIFFICULTY_NAMES[glyph] || DIFFICULTY_NAMES.FUNNY)}</b>
        </div>
        <div class="rp-bar__info" data-testid="proto-brief-more">
          <div class="rp-bar__facts">
            <span class="rp-fact"><b class="rp-fact__num num">${info.rounds}</b><span class="rp-fact__k">${tc('rounds', '回合')}${info.hidden ? html`<em>${t('+ 隐秘核心')}</em>` : null}</span></span>
            ${info.stageNote ? html`<span class="rp-fact rp-fact--stage"><${Icon} name="rook" /><span class="rp-fact__k">${info.stageNote}</span></span>` : null}
          </div>
          ${info.desc ? html`<p class="rp-bar__desc">${info.desc}</p>` : null}
          ${off.length ? html`<p class="rp-bar__off" data-testid="proto-off-bonds" title=${t('本模式未载入的盟约：{names}', { names: off })}>${t('本模式未载入的盟约：{names}', { names: off })}</p>` : null}
        </div>
        ${readOnly ? html`<p class="proto-hint proto-hint--ro rp-bar__ro"><${Icon} name="info" />${hint || t('由创建者选择')}</p>` : html`<div class="rp-bar__go">
          ${soloTime ? html`<label class="create-box__test rp-bar__opt" data-testid="solo-unlimited">
            <input type="checkbox" role="switch" checked=${soloTime.on} onChange=${(e) => soloTime.onToggle(e.target.checked)} />
            <span>${t('不限时')}</span>
          </label>` : null}
          ${testMode ? html`<label class="create-box__test rp-bar__opt" data-testid="create-test" title=${t('不计入战绩。房间会标明「测试」，只有房主能使用测试指令。')}>
            <input type="checkbox" checked=${asTest} onChange=${(e) => onTest(e.target.checked)} />
            <span>${t('测试房间')}</span>
          </label>` : null}
          <p class="proto-hint rp-bar__note">${online ? (hint ?? '') : html`<${Spinner} size="sm" label="CONNECTING" /> ${t('正在连接服务器…')}`}</p>
          <button type="button" class="proto-start rp-start" disabled=${!online || busy === 'create' || loading} aria-busy=${busy === 'create' ? 'true' : 'false'}
              onClick=${onCreate} style=${goArt ? `--rp-go-art:url("${goArt}")` : undefined}>
            <span class="rp-start__check">${busy === 'create' ? html`<${Spinner} size="sm" />` : START_CHECK}</span>
            <span class="rp-start__label">${label}</span>
          </button>
        </div>`}
      </footer>
    </div>
  <//>`;
}

export function ProtocolSelect({ roomMode, difficulty, onDifficulty, onClose, onCreate, busy, online, testMode, asTest, onTest, action = null, hint = null, readOnly = false,
  difficulties = DIFFICULTIES, loading = false, failed = false, soloTime = null }) {
  const card = MODE_CARDS.find((c) => c.id === roomMode) || MODE_CARDS[0];
  // 扩展模拟 is fixed to AC-4 (the server forces ULTIMATE_DIFFICULTY): offering the other three cards showed a difficulty
  // the room could never have — the owner's report of 2026-10-24. One card, and picking it changes nothing. Guarded HERE
  // because both callers route through this page (the lobby's entry and a room's host).
  const shown = roomMode === 'ultimate' ? ULTIMATE_DIFFICULTY : difficulty;
  const info = difficultyInfo(roomMode, shown);
  const label = action || (roomMode === 'solo' ? t('开始独立模拟') : roomMode === 'ultimate' ? t('开始模拟') : t('创建同盟'));
  return html`<${Modal} open=${true} onClose=${onClose} class="proto" veilClass="proto-veil">
    <div class="proto__body" style=${`--d-color:${DIFFICULTY_COLORS[shown]}`} data-difficulty=${shown} data-mode=${roomMode}>
      <div class="proto__bg" aria-hidden="true"></div>
      <${ProtoFit} />
      <header class="proto-top">
        <${BackPlate} onClick=${onClose} class="proto__back" />
        <div class="proto-title">
          <h2 class="modal__title">${t('选择模拟协议')}</h2>
          <span class="proto-title__mode"><${Icon} name=${card.icon} />${t(card.name)}<i>${card.en}</i></span>
        </div>
      </header>
      <div class="proto-body">
        <section class="proto-stage">
          <div key=${shown} class="proto__pic"><${ProtocolArt} difficulty=${shown} /></div>
          <div class="proto-brief">
            <span class="proto-brief__code num">${info.code}</span>
            <b class="proto-brief__name">${t(DIFFICULTY_NAMES[shown])}</b>
            <p>${info.desc}</p>
            <div class="proto-brief__more" data-testid="proto-brief-more">
              <span class="proto-brief__effects">${info.effects.map((e) => html`<span key=${e}>${e}</span>`)}</span>
              <span class="proto-brief__meta"><${DifficultyRounds} info=${info} /></span>
            </div>
          </div>
        </section>
        <section class="proto-side">
          <div class="proto-list" role="group" aria-label=${t('模拟难度')} aria-busy=${loading ? 'true' : 'false'}>
            ${failed ? html`<p class="proto-list__wait is-failed" data-testid="proto-failed"><${Icon} name="warn" />${t('版本数据校验失败')}
                <${Button} size="sm" variant="secondary" data-testid="proto-retry" onClick=${retryContentSet}>${t('重试')}<//></p>`
              : loading ? html`<p class="proto-list__wait" data-testid="proto-loading"><${Spinner} size="sm" />${t('正在载入版本数据…')}</p>` : null}
            ${/* 扩展模拟 sorts by the mode, every other mode by the version's own list (`difficulties`, versions.js) */
              (roomMode === 'ultimate' ? [ULTIMATE_DIFFICULTY] : DIFFICULTIES).filter((d) => difficulties.includes(d))
              .map((d) => html`<${DifficultyCard} key=${d} roomMode=${roomMode} difficulty=${d} selected=${shown === d} onSelect=${onDifficulty} disabled=${readOnly || loading || roomMode === 'ultimate'} />`)}
          </div>
          ${readOnly ? html`<div class="proto-foot proto-foot--ro">
            <p class="proto-hint proto-hint--ro"><${Icon} name="info" />${hint || t('由创建者选择')}</p>
          </div>` : html`<div class="proto-foot create-box">
            ${soloTime && !readOnly ? html`<label class="create-box__test" data-testid="solo-unlimited">
              <input type="checkbox" role="switch" checked=${soloTime.on} onChange=${(e) => soloTime.onToggle(e.target.checked)} />
              <span>${t('不限时')}</span>
              <em class="t-dim">${t('关闭本局休整与机变的计时。官方为休整期每轮 300 秒、机变 150 秒。')}</em>
            </label>` : null}
            ${testMode ? html`<label class="create-box__test" data-testid="create-test">
              <input type="checkbox" checked=${asTest} onChange=${(e) => onTest(e.target.checked)} />
              <span>${t('测试房间')}</span>
              <em class="t-dim">${t('不计入战绩。房间会标明「测试」，只有房主能使用测试指令。')}</em>
            </label>` : null}
            <p class="proto-hint">
              ${online
                ? hint ?? (roomMode === 'solo' ? t('创建后即可开始模拟') : t('创建后可邀请好友或添加 AI 队友'))
                : html`<${Spinner} size="sm" label="CONNECTING" /> ${t('正在连接服务器…')}`}
            </p>
            <button type="button" class="proto-start" disabled=${!online || busy === 'create' || loading} aria-busy=${busy === 'create' ? 'true' : 'false'} onClick=${onCreate}>
              <span class="proto-start__mark" aria-hidden="true"><span class="proto-start__rook"><i>[</i><${Icon} name="rook" /><i>]</i></span><small>STRONGHOLD<br />PROTOCOL</small></span>
              <span class="proto-start__label">${busy === 'create' ? html`<${Spinner} size="sm" />` : null}${label}</span>
              <span class="proto-start__deco" aria-hidden="true"></span>
            </button>
          </div>`}
        </section>
      </div>
    </div>
  <//>`;
}

/**
 * 选择同盟方式 (laid out after the event's screen after 同盟模拟, research 06 §3.2): full screen — a radar at the left with
 * 玩法说明 under it, at the right the 创建同盟 card (creates the room at once at `difficulty`, the remembered one, which the
 * host changes in the room; the test-room box under it while the server runs in test mode; AI teammates are added in the
 * room) and the 加入同盟 card (the key field — the project's TextField — with 观战, the recent keys that only fill it,
 * 加入同盟). The project's Modal styled to fill the screen. `short`: the screen is at most 520 px tall (the lobby's
 * useMediaQuery(SHORT_SCREEN_QUERY)) — the key field, beside 观战 in a column about 300 px wide, is about 150 px there,
 * so its placeholder is the field's name alone (同盟密钥) instead of the whole 输入同盟密钥 / 粘贴邀请链接, which ran under
 * 观战 at 特大 in English and Japanese (§35.18's leftover); the line under the field still tells where a key comes from.
 * On a taller screen the field's name stands in too wherever the whole sentence does not fit the field (TextField
 * `placeholderShort`, by the field's width: English and Japanese at 特大 on every desktop, the default Chinese at 特大
 * in a 1024 px window — it ended in an ellipsis there).
 */
export function AllianceSelect({ onClose, onCreate, difficulty = 'FUNNY', mode = 'coop', code, onCode, codeOk, online, busy, onJoin, onSpectate, recent, marks, focusKey,
  testMode = false, asTest = false, onTest = () => {}, short = false }) {
  const diffName = DIFFICULTY_NAMES[difficulty] ? t(DIFFICULTY_NAMES[difficulty]) : '';
  // 扩展模拟 opens this screen too (it is a co-op mode), so the header names the mode it was opened for.
  const ultimate = mode === 'ultimate';
  return html`<${Modal} open=${true} onClose=${onClose} class="ally" veilClass="proto-veil">
    <div class="ally__body">
      <div class="proto__bg ally__bg" aria-hidden="true"></div>
      <header class="proto-top">
        <${BackPlate} onClick=${onClose} class="ally__back" />
        <div class="proto-title">
          <h2 class="modal__title">${t('选择同盟方式')}</h2>
          <span class="proto-title__mode ally__mode"><${Icon} name=${ultimate ? 'crown' : 'users'} />${t(ultimate ? '扩展模拟' : '同盟模拟')}<i>${ultimate ? 'EXTENDED SIMULATION' : 'ALLIANCE SIMULATION'}</i></span>
        </div>
      </header>
      <div class="proto-body ally-body">
        <section class="ally-stage">
          <${RadarScene} />
          <button type="button" class="ally-guide" onClick=${() => openGuide(0)}><span class="ally-guide__icon"><${Icon} name="book" /></span>${t('协议数据库')}</button>
        </section>
        <section class="ally-side">
          <button type="button" class="ally-card ally-card--create ally-create" data-testid="alliance-create" data-difficulty=${difficulty}
              disabled=${!online || busy === 'create'} aria-busy=${busy === 'create' ? 'true' : 'false'} onClick=${() => onCreate()}>
            <span class="ally-card__art"><${CreateArt} /></span>
            <span class="ally-card__bar"><span class="ally-card__icon">${busy === 'create' ? html`<${Spinner} size="sm" />` : html`<${Icon} name="plus" />`}</span><span class="ally-card__name">${t('创建同盟')}</span>
              <small>${online ? (ultimate ? t('难度：终极模拟 AC-4（固定）') : t('难度：{name}（可在同盟内更改）', { name: diffName })) : t('正在连接服务器…')}</small></span>
          </button>
          ${testMode ? html`<label class="create-box__test ally-test" data-testid="create-test">
            <input type="checkbox" checked=${asTest} onChange=${(e) => onTest(e.target.checked)} />
            <span>${t('测试房间')}</span>
            <em class="t-dim">${t('不计入战绩。房间会标明「测试」，只有房主能使用测试指令。')}</em>
          </label>` : null}
          <div class="ally-card ally-card--join ally-join join-row">
            <span class="ally-card__art"><${JoinArt} /></span>
            <div class="ally-key">
              <${TextField} class="ally-key__field" size="key" icon="key" value=${code} transform=${normalizeCode} onInput=${onCode} onEnter=${() => onJoin()}
                placeholder=${short ? t('同盟密钥') : t('输入同盟密钥 / 粘贴邀请链接')} placeholderShort=${t('同盟密钥')} ariaLabel=${t('同盟密钥')}
                modalFocus=${!!focusKey} />
              <button type="button" class="ally-key__spec join-spectate" disabled=${!codeOk || !online || busy === 'spectate'} onClick=${() => onSpectate()}
                title=${t('以观战者身份进入：不占博士席位，只能观看（每个同盟最多 {MAX_SPECTATORS} 名，模拟进行中也可进入）', { MAX_SPECTATORS: spectatorSeatLimit(store.get().maxSpectators) })}>
                ${busy === 'spectate' ? html`<${Spinner} size="sm" />` : html`<${Icon} name="eye" />`}${t('观战')}</button>
            </div>
            <span class="ally-recent join-foot">
              ${recent.length ? html`<span class="t-lo">${t('最近的同盟')}</span>
                ${recent.map((c) => html`<button key=${c} type="button" class="code-chip num" title=${t('填入密钥（不会直接加入）')}
                  onClick=${() => onCode(c)}>${c}${Array.isArray(marks) && marks.includes(c) ? html` <${TestMark} />` : null}</button>`)}`
                : html`<span class="t-dim">${t('向同伴索取 {ROOM_CODE_LEN} 位同盟密钥，或直接打开邀请链接', { ROOM_CODE_LEN })}</span>`}
            </span>
            <button type="button" class="ally-card__bar ally-card__bar--join" disabled=${!codeOk || !online || busy === 'join'} onClick=${() => onJoin()}>
              <span class="ally-card__icon"><${Icon} name="users" /></span>${t('加入同盟')}${busy === 'join' ? html`<${Spinner} size="sm" />` : null}
            </button>
          </div>
        </section>
      </div>
    </div>
  <//>`;
}

/** Lobby screen component. */
export function LobbyScreen({ loginEntry = false } = {}) {
  const conn = useStore((s) => s.connection, shallowEqual);
  const me = useStore((s) => s.me, shallowEqual);
  useData('config', 'assets');
  // Forge 工坊按钮的地址（服务端给；本机带 key）。第一次渲染时还没问到 ⇒ 这一帧不画，问到了下一帧就有。
  const [studioHref, setStudioHref] = useState(() => studioLinkUrl());
  useEffect(() => {
    if (studioHref) return undefined;
    let alive = true;
    const tick = () => { const u = studioLinkUrl(); if (alive && u) setStudioHref(u); };
    const id = setInterval(tick, 400);   // 问到了就停：studioLinkUrl 有缓存，tick 只是一次读
    return () => { alive = false; clearInterval(id); };
  }, [studioHref]);
  const [difficulty, setDifficulty] = useState(() => {
    const d = loadPref('lobby.difficulty', 'FUNNY');
    return DIFFICULTIES.includes(d) ? d : 'FUNNY';
  });
  // 「不限时」 for the next timed solo (DESIGN §35.23.10; default off). The room's 模拟设置 is the authority once the
  // room exists; this pref is what the lobby card and the create message say before that.
  const [soloFree, setSoloFree] = useState(() => loadPref('lobby.soloUnlimited', false) === true);
  const [ladderMode, setLadderMode] = useState(() => { const v = loadPref('lobby.ladderMode', null); return typeof v === 'string' ? v : null; });
  // the open dialogs: 选择同盟方式 (同盟模拟 / 扩展模拟 / 密钥加入) and 选择模拟协议 — `protoOpen` is the mode whose page
  // is up (独立模拟 from the hub; the room's host reuses this page for a difficulty change), null = the hub
  const [allyOpen, setAllyOpen] = useState(false);
  // 危机合约's own page (ui/crisisSelect.js): open while a contract is being assembled
  // 危机合约: null = 关闭；'rekindle' / 'arclight' = 当前打开的是哪个赛季的页面（官方 skin 模型）
  const [crisisSkin, setCrisisSkin] = useState(null);
  // 官方是两层：先活动入口页（ArcLight / 主页面），点主入口大卡才进「选择指标」。
  // 结算页（screens/settle.js 的 backToCrisis）留一个 sessionStorage 标记，让「完成 / 重新挑战」回到
  // 危机合约界面而不是大厅 —— 这里挂载时读一次就用掉（读后即删，刷新不会再跳）。
  const [crisisEntry, setCrisisEntry] = useState(() => {
    try {
      const back = sessionStorage.getItem('crisis:return');
      if (back) { sessionStorage.removeItem('crisis:return'); return back; }
    } catch { /* 隐私模式忽略 */ }
    return null;
  });
  // ★ 从「选择指标」按返回 / Esc 回到入口页时不能重放 wipe：CrisisEventPage 的 phase 初值是 'wipe'，
  //   那 520ms 里 cc-pages 渲染成 null，底下就是大厅 —— 用户看到的「闪一下主页」就是这么来的。
  const [crisisReturned, setCrisisReturned] = useState(false);
  // 官方选择指标页没有返回按钮，退出靠 Esc（crisisEvent.js 的 keydown 分支）。这里补上同样的行为，
  // 否则用户只能刷新页面 —— 这是本项目对官方的一处行为补齐。
  useEffect(() => {
    if (!crisisSkin && !crisisEntry) return undefined;
    const onKey = (ev) => {
      if (ev.key !== 'Escape') return;
      if (crisisSkin) { setCrisisEntry(crisisSkin === 'arclight' ? 'arclight' : 'main'); setCrisisReturned(true); setCrisisSkin(null); return; }
      setCrisisEntry(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [crisisSkin, crisisEntry]);   // null | 'arclight' | 'main'
  const [protoOpen, setProtoOpen] = useState(null);
  const [code, setCode] = useState('');
  const [asTest, setAsTest] = useState(false);
  const testMode = useStore((s) => s.testMode === true);
  const [busy, setBusy] = useState(null);
  const [recent] = useState(recentRooms);
  const marks = loadPref('recentTestRooms', []);
  const [sweepOpen, setSweepOpen] = useState(false);
  // ★ 2026-11-17（用户第三条）：S.W.E.E.P. 的退场动画。
  //   sweep.css:9 只有 `sw-in 200ms`（进入），没有退场 —— 点返回是一次硬切。
  //   这里用项目既有的 useLeaving（components.js:446）把卸载延后 200ms，
  //   让 .modal__box.sweep 的 sw-out 播完；paused/occluded 仍按 sweepOpen 判断，
  //   所以退场期间场景保持暂停，不会出现「动画在播但背景又跑起来」的错位。
  //   ★ 2026-11-17（第 7 轮·闪动修复）：show 现在同时充当「主页该不该重新进场」的闸门
  //   （见下面 overlayBusy / overlayFullscreen）。时长仍取 200ms：sw-out 与 .modal.is-leaving
  //   的 modal-fade-out 都是 180ms，200ms 留 20ms 余量正好，不能更长 —— 更长会让遮罩已透明
  //   而场景仍被 occluded 藏着，中间露出一段没有背景的空档。
  const sweepLeave = useLeaving(sweepOpen, 200);
  // 背景替换（用户 2026-11-16，移植自离线演示版）：弹窗开关 + 目录。
  const [bgOpen, setBgOpen] = useState(false);
  const [achOpen, setAchOpen] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const [coarse] = useState(() => detectFeatures().coarse);
  const shortScreen = useMediaQuery(SHORT_SCREEN_QUERY);
  const alive = useRef(true);
  const inFlight = useRef(false); // synchronous guard against double clicks (state updates are async)
  useEffect(() => () => { alive.current = false; }, []);

  const online = conn.status === 'online';
  const codeOk = CODE_RE.test(code);
  // official versions (DESIGN §35.23): the lobby's version, the difficulties it offers and the one shown — the remembered
  // one, or the server's fallback when the version lacks it (the pref is only overwritten when the player picks)
  const versions = useStore((s) => s.versions);
  const version = useStore(lobbyVersion);
  const versionLoading = useStore((c) => version !== DEFAULT_VERSION && (c.kind !== 'version' || c.version !== version || c.status !== 'ready'), Object.is, contentSet);
  // its set failed to load or its check (the chip's 重试 sits under the modal): 选择模拟协议 says so and offers 重试 too
  const versionFailed = useStore((c) => version !== DEFAULT_VERSION && c.kind === 'version' && c.version === version && c.status === 'failed', Object.is, contentSet);
  const cfg = getConfig();
  // null while that version's data is not on screen: the card states no time rule and the dialog hides the switch
  const soloTimed = soloTimedOf(versionLoading ? null : cfg, version);
  const solo = offeredDifficulties(versionLoading ? null : cfg, 'solo');
  const coop = offeredDifficulties(versionLoading ? null : cfg, 'coop');
  const shownSolo = fallbackDifficulty(solo, difficulty);
  const shownCoop = fallbackDifficulty(coop, difficulty);
  const ladder = ladderModes(versionLoading ? null : cfg, 'solo');
  const shownMode = ladder ? ladderPick(ladder, ladderMode, shownSolo) : null;
  const season = seasonOf(version);

  // 扩展模拟 goes through 选择同盟方式 like 同盟模拟 — it IS a co-op mode, and 创建同盟 there creates the room at once (the
  // difficulty page never stacks on top of an alliance). Only 独立模拟 opens 选择模拟协议 directly. (`-X theirs` had
  // folded the two cases into `m === 'solo' || m === 'ultimate'`, which skipped 选择同盟方式 for 扩展模拟 — the owner's
  // report of 2026-10-25.) The screen also needs to know which mode opened it, so its header and create card can say so.
  const [allyMode, setAllyMode] = useState('coop');
  // 规程·序列Ⅰ / Ⅱ（act3autochess@V3_1 / V3_1_1）隐藏危机合约入口；其余版本正常显示。
  const hideCrisis = version === 'act3autochess@V3_1' || version === 'act3autochess@V3_1_1';
  useEffect(() => {
    if (!hideCrisis) return;
    if (crisisEntry) setCrisisEntry(null);
    if (crisisSkin) setCrisisSkin(null);
  }, [hideCrisis, crisisEntry, crisisSkin]);
  // 两个危机合约入口（banner 卡）单独取出：它们不跟三张模式卡排一行，而是合并成一条通栏横幅。
  const crisisCards = hideCrisis ? [] : MODE_CARDS.filter((c) => c.banner);
  /* 浮层互斥：主页七个浮层（同盟方式 / 模拟协议 / 危机入口 / 危机选约 / SWEEP / 成就 / 个人档案）
     原本各管各的 state，没有任何一处负责「先关掉别的」。于是脚本连续点击就能让两个弹窗同时存在，
     实测量到 proto + ally 并存、互相盖住又盖住主页按钮 —— 用户看到的现象是「点不动」。

     这里不引入新状态：openMode 本来就是三张模式卡的统一入口，把「关掉其他」放在它开头，
     再让另外三个绕开它的直接入口（SWEEP / 成就 / 档案，见 home-report、home-ach-slot、MeChip）
     也调用 closeLayers，就形成一个单一收敛点，以后新增浮层只需往 closeLayers 里加一行。
     ⚠ 不能写成各自 setXxx(false) 散落在点击处 —— 那正是最初漏掉的原因。 */
  const closeLayers = () => {
    setAllyOpen(false);
    setProtoOpen(null);
    setCrisisEntry(null);
    setCrisisReturned(false);
    setCrisisSkin(null);
    setSweepOpen(false);
    setAchOpen(false);
    setAcctOpen(false);
  };
  const openMode = (m) => {
    closeLayers();
    if (m === 'solo') { setProtoOpen(m); return; }
    // 危机合约: its own page (ui/crisisSelect.js) — the contract is assembled there, and only a checked one comes back
    if (m === 'crisis') { if (!hideCrisis) setCrisisEntry('main'); return; }
    if (m === 'crisisArc') { if (!hideCrisis) setCrisisEntry('arclight'); return; }
    setAllyMode(m); setAllyOpen(true);
  };
  /* 三个绕开 openMode 的入口也走同一个收敛点。 */
  const openSweep = () => { closeLayers(); setSweepOpen(true); };
  const openAch = () => { closeLayers(); setAchOpen(true); };
  const openAcct = () => { closeLayers(); setAcctOpen(true); };
  const pickDifficulty = (d) => { setDifficulty(d); savePref('lobby.difficulty', d); };
  const pickMode = (id) => { setLadderMode(id); savePref('lobby.ladderMode', id); };
  // 扩展模拟 has one difficulty (the server forces ULTIMATE_DIFFICULTY): its page shows AC-4 alone and a card click
  // changes no state — the guard sits here, at the one place both mounts pass their picks through
  const pickProtoDifficulty = (d) => { if (protoOpen !== 'ultimate') pickDifficulty(d); };
  const setSoloFreePref = (on) => { const next = on === true; setSoloFree(next); savePref('lobby.soloUnlimited', next); };

  const run = async (kind, fn) => {
    if (inFlight.current) return;
    if (!online) { toast(t('尚未连接到服务器，请稍候'), 'warn'); return; }
    inFlight.current = true;
    setBusy(kind);
    try { await fn(); } catch (err) { toastError(err); } finally {
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };
  // 独立模拟: at the difficulty picked on 选择模拟协议; 创建同盟: at the remembered one, changed in the room by the host.
  // 扩展模拟 sends the co-op pick like any other mode — the server forces ULTIMATE_DIFFICULTY for it (lobby.js create()),
  // so the room always runs AC-4 whatever went in the message.
  // (`version`: the lobby's, only when welcome.versions is present — protocol §4; omitted when the server offers 第二期下半 alone)
  // ★ 内容包（需求方 2026-10-25「mod 菜单所有功能不生效」的根因）：`-X theirs` 把这一整条载荷抹掉了 ——
  //   `roomMods.buildCreatePayload()`（服务器装了什么包的 digest + 房主勾选的 modIds）和 `mods: modsOn()`
  //   （本地「Mod 菜单」的开关）都没发。import 还在，调用没了，于是服务端永远按「纯原版」建房。
  //   两者缺一不可：digest 让服务端确认客户端和它看到的是同一套包，modIds 才是房主真正勾选的那几个。
  const create = (mode, crisis = null) => run('create', () => net.request('room.create', {
    ...roomMods.buildCreatePayload(mode, mode === 'solo' ? shownSolo : shownCoop),
    mods: modsOn(),
    ...(testMode && asTest ? { test: true } : {}), ...(versions ? { version } : {}),
    ...(mode === 'solo' && soloFree && soloTimed === true ? { soloUnlimited: true } : {}),
    ...(mode === 'solo' && shownMode ? { modeId: shownMode } : {}),
    // 危机合约 (shared/crisis.js): the checked contract. `mode` inside it is the CONTRACT's shape ('solo' | 'quad'), which
    // is not the room mode — a quad contract is created as a 'crisis' room whose four seats must all fill before start
    // (server/lobby.js start). Absent for every other mode, so their room.create payload is byte-identical.
    ...(crisis ? { crisis } : {}),
  }));
  const join = (c = code) => {
    // `onClick=${join}` hands the click EVENT as the first argument, and a default parameter only applies to
    // `undefined` — codeArg keeps an event target out of the key and falls back to the input field
    const k = codeArg(c, code);
    if (!k) { toast(t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN }), 'warn'); return; }
    run('join', () => joinKnown('room.join', k));
  };
  // a spectator seat: no player seat taken, nothing to do but watch (also a match already running)
  const spectate = (c = code) => {
    // same guard as join: `onClick=${spectate}` passes the click event, not a code
    const k = codeArg(c, code);
    if (!k) { toast(t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN }), 'warn'); return; }
    run('spectate', () => joinKnown('room.spectate', k).catch((err) => {
      // Clearer than the bare ERR_TEXT: the usual cause is a code that is not the host's (a remembered one from an
      // earlier room, or another machine's) — the server can only answer "no such room".
      if (err?.code === ERR.ROOM_NOT_FOUND) {
        toast(t('没有找到密钥 {k} 对应的同盟：请和房主核对密钥（同盟结束后密钥即失效）', { k }), 'warn');
        return;
      }
      if (err?.code === ERR.ALREADY) {
        toast(t('你已经是该同盟的博士：先离开同盟，才能以观战身份进入'), 'warn');
        return;
      }
      throw err;
    }));
  };
  const backToTitle = () => {
    identity.setEntered(false);
    store.set((s) => ({ session: { ...s.session, entered: false } }));
  };

  // ★ 2026-11-17（第 4 轮·全局排查）：把「场景该不该暂停 / 该不该隐藏」收成一处置算。
  //   原来是在模板里手写两串 || 表达式，每加一个全屏界面就得记得补两处 ——
  //   这正是 sweepOpen 曾经漏掉、导致退出后立绘残缺的根因（漏一个就永久错一个）。
  //   现在只有这一张表，新增浮层加一行即可；漏不掉。
  //   paused   = 任何遮住主页的浮层（省帧，且让视差归零）
  //   occluded = 只有「真正全屏盖住」的才隐藏场景（普通弹窗不藏背景与助理）
  //   实测过的真实状态来源（不要臆造变量名）：
  //   bgOpen 背景替换 / allyOpen 选择同盟方式 / protoOpen 选择模拟协议 / crisisEntry 危机合约入口 /
  //   crisisSkin 危机合约选关 / acctOpen 个人档案 / achOpen 成就 / sweepOpen S.W.E.E.P. /
  //   干员调配与统计是独立的 Host（LoadoutHost / StatsHost），不在本组件里，故由下面的
  //   html 属性 sp-loadout-open 与它们自己的 overlay 负责，不重复计入。
  // ★ 2026-11-17（第 7 轮·S.W.E.E.P. 返回主界面闪动）：S.W.E.E.P. 一律按 `sweepLeave.show` 计，
  //   不是 `sweepOpen`。实测证据（浏览器逐帧采样 40 帧）：点返回那一帧 `sweepOpen` 立刻为 false，
  //   而 `.modal__box.sweep` 还要留在 DOM 里 180ms 播 sw-out —— 于是「主页进场 / 场景回场 / 遮罩退场」
  //   三套动画在同一段 160~240ms 里各跑各的，两层 UI 叠在一起又被 72% 黑遮罩压暗，肉眼就是闪一下。
  //   改用 show 后，浮层真正卸完才轮到场景回场，两段相位串行而不是并联。
  //   ★ S.W.E.E.P. 的两个口径，各管一件事 ——
  //     paused     = show  （退场那 200ms 里场景照旧停着，不会「动画在播但背景又跑起来」）
  //     occluded   = open  （场景必须和遮罩同时回场；若也按 show 拖到 200ms，遮罩 157ms 就透明了，
  //                          中间 40~60ms 会露出一块没有背景的空档 —— 实测 sample c47~c59 scene 恒为 0）
  //   ★ 原来还有第三个量 enterTick = show（主页进场等浮层卸完再重播），随 data-enter-anim
  //     那套机制一起删除 —— 返回主页已不再重播进场动画。
  //   两者相差的只是「谁晚一点」，不会互相打断。
  const sweepUp = sweepLeave.show;
  const overlayBusy = bgOpen || allyOpen || !!protoOpen || !!crisisEntry || !!crisisSkin
    || acctOpen || achOpen || sweepUp;
  // ★ 第 45 轮（用户：「从 sweep 返回主界面就会闪，其他界面不会」）。
  //   ⚠ 这里**不能**把 occluded 也改成 sweepUp —— 第 7 轮已实测过：
  //     occluded 按 show 拖 200ms 会让「遮罩 157ms 已透明、背景还没回场」，
  //     中间 40~60ms 露出没有背景的空档（sample c47~c59 scene 恒为 0），更闪。
  //   真正的矛盾在别处（见 sceneCtl 下方的 settle 处理与 lobbyScene 的 paused 语义）：
  //     paused=true 时 canvas **停止重绘但保留最后一帧**，所以 200ms 退场期间画面不至于空。
  //   保持第 7 轮的正确口径不变，只在下方给「canvas 恢复」补一个与遮罩对齐的时机。
  const overlayFullscreen = !!protoOpen || !!crisisEntry || !!crisisSkin || !!sweepOpen;
  const sceneCtl = { paused: overlayBusy, occluded: overlayFullscreen };
  // ★ 返回主页不重播进场动画：原 [data-enter-anim] + home-enter 那套已整条删除。
  //   为什么删：那组 340ms 交错规则由 data-enter-anim 触发，而该属性在**任何浮层关闭**
  //   （overlayBusy 由 true → false，即 prevBusy 边沿）时都会被置上，于是从同盟模拟 /
  //   单人模拟 / 背景选择 / S.W.E.E.P. / 危机合约等任意界面返回主页，整片 UI（含主界面助理）
  //   都会重播一次淡入，肉眼看像重新加载。
  //   实测证据（1256×774，逐帧采 .home-top 的 getComputedStyle）：
  //     · 浮层返回：data-enter-anim="1"、animationName=home-enter、340ms、opacity 首帧 0 → 1
  //     · 登录页进主页 / 返回标题再进主页：data-enter-anim 恒 undefined、
  //       animationName=login-home-rise、560ms、delay 120ms
  //   ⇒ 受影响的只有「浮层返回」这一条路径；登录进场走的是下面的 data-login-enter，
  //     与上面那组规则无关，所以整条切除是安全的。
  //   主页各区块是**常驻**的（从浮层返回时元素从未卸载），删掉重播后返回就是直接撤掉浮层，
  //   不再有「像重新加载」的观感 —— 这正是期望行为。
  //
  //   ★ 保留 loginEntering：它驱动「登录页 / 标题页 → 主页」的进场动画（data-login-enter），
  //     那条链一点都不能动。
  const [loginEntering, setLoginEntering] = useState(() => loginEntry && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  useLayoutEffect(() => {
    if (!loginEntering) return;
    const timer = setTimeout(() => setLoginEntering(false), 1560);
    return () => clearTimeout(timer);
  }, [loginEntering]);

  // Login has its own entrance; the attribute is dropped once the 1560ms timer above settles.
  return html`<div class="screen lobby-screen lobby-home home-overhaul"
    data-login-enter=${loginEntering ? '1' : undefined}>
    ${null/*
      ★ 2026-11-16（用户第 4 条）：paused 与 occluded 必须分开。
        paused   = 暂停干员动画（任何弹窗打开都应该，省帧）
        occluded = 整个场景隐藏（只有真正全屏覆盖时才该如此）
        原来两者绑成一个 props，导致点头像(acctOpen)这类普通弹窗也把背景+助理藏掉，
        而 header/菜单仍然显示 —— 正是用户看到的「背景和助理消失、其他 UI 残留」。
    */}
    <${DemoLobbyScene}
      paused=${sceneCtl.paused}
      occluded=${sceneCtl.occluded}
      ${/* ★ 第 45 轮：sweep 退场那 200ms 让背景**即时回场**（transition:none）。
            sweep 是唯一带 useLeaving 的浮层，遮罩要 180ms 才淡完；
            若背景这时还在 160ms 淡入，就会在半透明遮罩底下「由暗变亮」⇒ 用户看到的闪。
            即时回场后，遮罩淡完时背景已就绪 = 干净交接。其他浮层 swallow 恒 false，行为不变。 */''}
      swallow=${sweepLeave.show && !sweepOpen}
      picker=${bgOpen} onClose=${() => setBgOpen(false)} />
    <header class="home-top">
      <${Button} variant="ghost" size="sm" icon="chevronLeft" square=${true} onClick=${backToTitle}
        title=${t('返回标题')} aria-label=${t('返回')} data-testid="home-back" />
      <${SettingsButton} square=${true} />
      <${PwaInstallButton} square=${true} />
      <${PingPill} ms=${conn.ping} online=${online} />
      ${/* ★ 用户 2026-11-29：工坊与玩法说明搬出顶栏，落到左下角成就统计右侧竖排
           （见 `aside.home-ach-slot` 之后的 `.home-ach-tools`）。顶栏这一组因此清空并移除 ——
           留一个空 div 会在 .topbar 的 grid gap 里白占一道缝。
           ★ 两条测试契约随搬迁同步修改：test/studio-link.test.js（原来钉在 topbar__tools 之后
           2000 字符内）与 test/ui/settings-entry.e2e.test.js（原来钉「设置紧挨玩法说明」）。 */''}
      <${ModMenuButton} variant="ghost" />
      <${NoticesButton} />
      <${VersionSwitch} />
      <${ResumeMatchButton} />
      <div class="home-clock">RHODES ISLAND <span> / </span> STRONGHOLD PROTOCOL</div>
    </header>

    <section class="home-identity"><${MeChip} me=${me} onOpen=${openAcct} /></section>
    ${/* 用户 2026-11-29（图二红框）：背景替换（眼睛）与音乐（音符）两个圆盘从顶栏下移，
         落到玩家信息卡右侧、与卡片同一条底边。定位见 home-overhaul 的 .home-circle-tools 段。 */''}
    <div class="home-circle-tools">
      <button type="button" class="home-tool" onClick=${() => setBgOpen(true)} title=${t('背景替换')}><${Icon} name="eye" /><span>${t('背景替换')}</span></button>
      <${HomeMusicMenu} />
    </div>

    <main class="home-menu">
      <div class="home-caption"><span>STRONGHOLD PROTOCOL</span><span class=${online?'is-online':''}>● ${online?t('已连接服务器'):t('正在连接服务器')}</span></div>

      <div class="home-simulation">
        <button type="button" class="home-alliance" onClick=${() => openMode('coop')}>
          <span class="home-alliance__emblem" aria-hidden="true"><img src="/assets/ui/entry/season_logo.png" alt="" /></span>
          <span class="home-alliance__copy">
            <small>ALLIANCE SIMULATION</small>
            <strong>${t('同盟模拟')}</strong>
            <span>${t('创建同盟')} <b>↗</b></span>
          </span>
        </button>
        <button type="button" class="home-solo" onClick=${() => openMode('solo')}>
          <${Icon} name="user" /><strong>${t('单人模拟')}</strong><small>SOLO SIMULATION</small>
        </button>
      </div>

      <div class="home-operators home-resources is-parent-child">
        <button type="button" class="home-materials is-primary" data-testid="loadout-open" onClick=${() => openLoadout('lobby')}>
          <strong>${t('干员调配')}</strong><small>OPERATORS / EQUIPMENT</small>
        </button>
        <button type="button" class="home-diy is-child" onClick=${() => openLoadout('lobby', null, 'diy')}>
          <strong>${t('自选编队')}</strong><small>SQUAD CONFIGURATION</small>
        </button>
      </div>

      <div class="home-secondary">
        <button type="button" class="home-report" data-own-click-sound onClick=${openSweep}>
          ${null /* 用户 2026-11-16：S.W.E.E.P. 原本带一把剑，要求去掉剑只留档案主体。
             剑来自这一行的 <Icon name="sword">，档案主体由面板右侧的 motif-archive.png 纹章承担。
             只移除这一个装饰图标，按钮与 setSweepOpen 交互完全不变。 */}
          <strong>${t('S.W.E.E.P.报告')}</strong><small>TACTICAL REPORT</small>
        </button>
      </div>

      <div class="home-modes">
        ${crisisCards.filter((c) => c.id === 'crisisArc').map((c) => html`<button type="button" key=${c.id}
            class=${'cc-card home-modes__banner ' + c.cardClass} data-mode=${c.id}
            data-testid=${'cc-card-' + c.id} onClick=${() => openMode(c.id)}
            title=${t(c.desc, c.params)} aria-label=${t(c.name)}>
          <img class="cc-card__banner" src=${c.banner} alt="" draggable=${false} />
        </button>`)}
        <button type="button" class="home-mode-chip home-mode-chip--ultimate" onClick=${() => openMode('ultimate')}>
          <${Icon} name="crown" /><strong>${t('扩展模拟')}</strong><small>EXTENDED</small>
        </button>
      </div>

      ${SHOW_JOIN_ALLIANCE ? html`<section class="home-connect" aria-label=${t('加入同盟')}>
        <${Panel} class="join-panel" tone="amber">
          <div class="home-connect__head">
            <span><${Icon} name="key" />${t('加入同盟')}</span>
            <small>ALLIANCE ACCESS</small>
            ${recent.length ? html`<span class="recent-chips"><span class="t-lo">${t('最近同盟')}</span>${recent.map((c) => html`<button key=${c} type="button" class="code-chip num" title=${t('填入密钥（不会直接加入）')} onClick=${() => setCode(c)}>${c}${Array.isArray(marks) && marks.includes(c) ? html` <${TestMark} />` : null}</button>`)}</span>` : null}
          </div>
          <div class="join-row">
            <${TextField} size="code" icon="key" value=${code} placeholder=${t('输入同盟密钥 / 粘贴邀请链接')}
              transform=${normalizeCode} onInput=${(v) => setCode(normalizeCode(v))} onEnter=${() => join()} />
            <${Button} variant="amber" size="lg" icon="users" loading=${busy === 'join'} disabled=${!codeOk || !online} onClick=${() => join()}>${t('加入同盟')}<//>
            <${Button} variant="secondary" size="lg" icon="eye" class="join-spectate" loading=${busy === 'spectate'} disabled=${!codeOk || !online} onClick=${spectate}>${t('观战')}<//>
          </div>
          <div class="join-foot">${recent.length ? null : html`<span class="t-dim">${t('向同伴索取 {ROOM_CODE_LEN} 位同盟密钥', { ROOM_CODE_LEN })}</span>`}</div>
        <//>
        <${TipsPanel} />
      </section>` : null}
    </main>

    ${/* 用户 2026-11-16：「成就统计ui改为和之前game版一样大小放到左下角」。
         组件与 .hub-ach 样式都是 game 原版（lobby.css:266 起），上一版把它塞进 .home-connect
         里被压成演示版那条窄条 —— 移出来独立定位，尺寸回到原版。 */ ''}
    <aside class="home-ach-slot"><${AchievementCard} onOpen=${openAch} /></aside>
    ${/* 用户 2026-11-29：工坊 + 玩法说明 从顶栏搬到这里，落在成就统计右侧竖排，
         与成就统计隔 10px，两枚统一 120×45（x=宽、y=高）。定位见 home-game-extras.css 的 3b 段。 */''}
    <div class="home-ach-tools">
      ${studioHref ? html`<a class="btn btn--secondary btn--square lobby-forge" href=${studioHref} target="_blank" rel="noopener noreferrer"
        title=${t('Forge 工坊')} aria-label=${t('Forge 工坊')} data-testid="forge-link"><${Icon} name="hammer" class="btn__icon" /><span class="btn__label">${t('工坊')}</span></a>` : null}
      <${GuideButton} class="home-ach-guide" />
    </div>

    ${/* 层一：活动入口页（官方 crisisEvent.js 的 CrisisEvent）—— 弧光作战 / 重燃测试作战两个主页，
          用 cc-nav 的两个 tab 互相切换；点主入口大卡才进选择指标。 */''}
    ${crisisEntry && !crisisSkin ? html`<${CrisisEventPage} initial=${crisisEntry}
      onClose=${() => { setCrisisEntry(null); setCrisisReturned(false); }}
      noWipe=${crisisReturned}
      onSelect=${(skin) => setCrisisSkin(skin)} />` : null}
    ${/* 层二：选择指标（官方 CrisisSelect）—— 返回时回到入口页，而不是大厅。 */''}
    ${crisisSkin ? html`<${CrisisSelect} skin=${crisisSkin} online=${online} busy=${busy === 'create'}
      ${/* 用户：按返回会先闪一下大厅才回到正确页面。
          原因：两个独立 setState —— setCrisisSkin(null) 先让 CrisisSelect 卸载，
          那一帧 crisisEntry 还是 null ⇒ 渲染出大厅，下一次渲染才补上入口页。
          修法：先 setCrisisEntry 再 setCrisisSkin，并且都在同一个同步块里（React 18 批处理 ⇒ 单帧切完）。 */''}
      onClose=${() => { setCrisisEntry(crisisSkin === 'arclight' ? 'arclight' : 'main'); setCrisisReturned(true); setCrisisSkin(null); }}      onCreate=${(contract) => { setCrisisSkin(null); setCrisisEntry(null); create('crisis', contract); }} />` : null}
    ${allyOpen ? html`<${AllianceSelect} onClose=${() => setAllyOpen(false)} onCreate=${() => create(allyMode)} difficulty=${shownCoop}
      mode=${allyMode}
      code=${code} onCode=${(v) => setCode(normalizeCode(v))} codeOk=${codeOk} online=${online} busy=${busy}
      onJoin=${join} onSpectate=${spectate} recent=${recent} marks=${marks} focusKey=${!coarse}
      testMode=${testMode} asTest=${asTest} onTest=${setAsTest} short=${shortScreen} />` : null}
    ${protoOpen === 'solo' ? html`<${RegulationProtocol} roomMode="solo" difficulty=${shownSolo} onDifficulty=${pickProtoDifficulty}
      onClose=${() => setProtoOpen(null)} onCreate=${() => create('solo')} busy=${busy} online=${online}
      testMode=${testMode} asTest=${asTest} onTest=${setAsTest} difficulties=${solo} loading=${versionLoading} failed=${versionFailed}
      soloTime=${soloTimed === true ? { on: soloFree, onToggle: setSoloFreePref } : null}
      ladder=${ladder} modeId=${shownMode} onMode=${pickMode} season=${season} />` : null}
    ${protoOpen === 'ultimate' ? html`<${RegulationProtocol} roomMode="ultimate" difficulty=${ULTIMATE_DIFFICULTY} onDifficulty=${pickProtoDifficulty}
      onClose=${() => setProtoOpen(null)} onCreate=${() => create('ultimate')} busy=${busy} online=${online}
      testMode=${testMode} asTest=${asTest} onTest=${setAsTest} difficulties=${[ULTIMATE_DIFFICULTY]} season=${season} />` : null}
    ${sweepLeave.show ? html`<${SweepReport} onClose=${() => setSweepOpen(false)} leaving=${sweepLeave.leaving} />` : null}
    ${achOpen ? html`<${AchievementDialog} onClose=${() => setAchOpen(false)} />` : null}
    <${AccountDialog} open=${acctOpen} myId=${me?.playerId ?? null} onClose=${() => setAcctOpen(false)}
      onStats=${() => { setAcctOpen(false); setAchOpen(true); }} />
  </div>`;
}