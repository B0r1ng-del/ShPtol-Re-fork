// ui/gameLogic/settings.js — settings defaults and sanitising. Re-exported from ../gameLogic.js.

import { VOICE_LANGS, sanitizeVoiceOverrides } from '../../voicePrefs.js';
export { VOICE_LANGS } from '../../voicePrefs.js';

import { MEMORY_TIERS } from '../../memoryBudget.js';
export { MEMORY_TIERS } from '../../memoryBudget.js';
import { clamp, isObj } from './shared.js';
import { DEFAULT_HOTKEYS, sanitizeHotkeys } from './shortcuts.js';


// ---- settings ------------------------------------------------------------------------------------------------------

/**
 * The operator voice dubs (settings 语音语言): 'cn' 中文 (`audio.voice`, the default) and 'jp' 日本語 (`audio.voiceJp`),
 * each falling back to the Chinese line it lacks (public/js/audio.js voiceLine). Not tied to the interface language.
 * Only these two dubs exist: English, Korean and the former 本土语言 switch were removed.
 */


/**
 * The steps of 设置 →「文字大小」 (textSize): the interface text root `--t` of css/theme.css — 'sm' is the design's own
 * sizes (`--t: 1rem`), the others lift the phone's 40 px root by a floor and grow the desktop gently. Text only: the
 * layout root `1rem` (and with it the field camera, the detail card's side and the DOM fallback board) never moves.
 */
export const TEXT_SIZES = Object.freeze(['sm', 'md', 'lg', 'xl']);

/** keys: the in-match shortcuts' key map (ui/gameLogic/shortcuts.js; settings → 快捷键). voiceLang: VOICE_LANGS.
 *  textSize: TEXT_SIZES (css/theme.css `--t`, applied by ui/settings.js
 *  applyTextSize). ammoEnergyCount: 设置「显示弹药与能量数量」 — the rounds left / the magazine under an ammo skill's
 *  bar and a 秘术师's stored attack energies as stored/cap (render/units.js). One switch for the old 「弹药数量」
 *  (`ammoCount`, PR #552) and 「秘术师能量」 (`mysticEnergy`, PR #636); off by default: the official HUD has neither
 *  number. A profile that still has either old key `true` migrates to on; those keys are not written back.
 *  [ASSUMED] a stored boolean `ammoEnergyCount` wins over the old keys, so turning the merged switch off stays off.
 *  bondTimers: selected-unit timed bond readouts (#746), off by default. [ASSUMED] Convenience HUD absent from
 *  the official game; maintainer approved 2026-10-18. Stored with the other preferences in sp.pref.settings.
 *  combatMetrics: 设置「作战统计」 (PR #618), off by default: the official HUD has no such panel.
 *  prepDeployFold: 设置「部署时收起商店」 — picking up a piece on the own prep board folds the shop and zooms
 *  (GitHub #602, PR #646). Default on (the 0.3.0 behaviour). Off: the pickup changes neither the shop's fold nor the
 *  camera. [ASSUMED] the label; only an explicit false turns it off (a missing or junk value stays on).
 *  officialFx: 设置「官方特效」 (0.3.0, render/vfx): 'auto' (完整 on a desktop, 精简 on a touch device — render/vfx/tier.js),
 *  'off', 'lite' (精简), 'full' (完整); only shown when effects were extracted from the local client.
 *  otherSkins: 设置「显示其他玩家的皮肤」 (docs/SKINS.md), ON by default — draw the appearance another player chose instead
 *  of the operator's own model. A pure client preference (never sent): off, only this player's own pieces wear a skin.
 *  frameRate: 设置「帧率上限」 — the render loop's own ceiling (PIXI Ticker.maxFPS), '60' / '120' / '240' / 'off'
 *  (= no limit, 0). It only decides how often a frame may be DRAWN; the simulation stays at its fixed 30 Hz ×
 *  GAME_SPEED and the field's per-frame work is unchanged, so a low ceiling saves GPU and battery, never game speed.
 *  Default 'off': the browser already syncs to the display, and a ceiling below the panel's refresh rate can only
 *  lose frames. [ASSUMED] the label; FRAME_RATES owns the values.
 */
export const DEFAULT_SETTINGS = Object.freeze({ bgm: 0.6, sfx: 0.8, voice: 0.8, voiceLang: 'cn', voiceOverrides: Object.freeze({}), muted: false, damageNumbers: true, officialDamageNumbers: false, battleHudStyle: 'official', ammoEnergyCount: false, fullscreenWakeLock: false, bondTimers: false, combatMetrics: false, prepDeployFold: true, lobbyIntro: true, quality: 'high', memoryTier: 'balanced', officialFx: 'auto', otherSkins: true, workshopSkins: true, textSize: 'sm', frameRate: 'off', homeUiScale: 100, keys: DEFAULT_HOTKEYS });
/**
 * 主界面 UI 缩放 (settings 主界面 UI 缩放): the home screen's own scale, written to `--home-ui-scale` on the document
 * element by ui/settings.js `applyHomeUiScale`. css/settings-notices.css consumes it on .home-top / .home-menu /
 * .home-identity / .home-footer / .assistant-dialogue — the assistant and the battlefield keep their own scale.
 */
export const HOME_UI_SCALE_RANGE = Object.freeze({ min: 75, max: 125, step: 5 });
/** Snap a stored 主界面 UI 缩放 to the 5% steps of HOME_UI_SCALE_RANGE; junk falls back to 100%. */
export const sanitizeHomeUiScale = (value) => (Number.isFinite(value)
  ? clamp(Math.round(value / 5) * 5, HOME_UI_SCALE_RANGE.min, HOME_UI_SCALE_RANGE.max)
  : 100);

const QUALITIES = ['high', 'medium', 'low'];
/** The values of 设置「帧率上限」 (the render loop's ceiling): 'off' = no limit, the others are frames per second. */
export const FRAME_RATES = Object.freeze(['60', '120', '240', 'off']);
/** The values of 设置「官方特效」 (render/vfx/tier.js OFFICIAL_FX). Display order in the dialog is low / medium / high. */
export const OFFICIAL_FX_MODES = Object.freeze(['auto', 'off', 'lite', 'full']);
/** The values of 设置「战斗 HUD 样式」: 'official' uses extracted Arknights HUD bars/EP rings/popups; 'web' uses the web style. */
export const BATTLE_HUD_STYLES = Object.freeze(['web', 'official']);

/**
 * The merged 显示弹药与能量数量 switch. A stored boolean wins. Otherwise on when either retired key was the boolean
 * true (`ammoCount` PR #552, `mysticEnergy` PR #636). Junk and a missing key stay off.
 * [ASSUMED] the new boolean wins, so a leftover old key cannot turn the switch back on.
 * @param {Record<string, any>} r
 */
function ammoEnergyCountOf(r) {
  if (typeof r.ammoEnergyCount === 'boolean') return r.ammoEnergyCount;
  return r.ammoCount === true || r.mysticEnergy === true;
}

/**
 * Sanitize persisted settings. Retired keys `ammoCount` and `mysticEnergy` are read here and never returned.
 * @param {any} raw
 * @returns {{ bgm: number, sfx: number, voice: number, voiceLang: 'cn'|'jp', voiceOverrides: Record<string, string>, muted: boolean, damageNumbers: boolean, officialDamageNumbers: boolean, battleHudStyle: 'web'|'official', ammoEnergyCount: boolean, fullscreenWakeLock: boolean, bondTimers: boolean, combatMetrics: boolean, prepDeployFold: boolean, lobbyIntro: boolean, quality: 'high'|'medium'|'low', memoryTier: 'low'|'balanced'|'high', officialFx: 'auto'|'off'|'lite'|'full', otherSkins: boolean, workshopSkins: boolean,
 * @returns {{ bgm: number, sfx: number, voice: number, voiceLang: 'cn'|'jp', voiceOverrides: Record<string, string>, muted: boolean, damageNumbers: boolean, officialDamageNumbers: boolean, battleHudStyle: 'web'|'official', ammoEnergyCount: boolean, fullscreenWakeLock: boolean, bondTimers: boolean, combatMetrics: boolean, prepDeployFold: boolean, lobbyIntro: boolean, quality: 'high'|'medium'|'low', memoryTier: 'low'|'balanced'|'high', officialFx: 'auto'|'off'|'lite'|'full', otherSkins: boolean, workshopSkins: boolean,
 *   textSize: 'sm'|'md'|'lg'|'xl', frameRate: '60'|'120'|'240'|'off', homeUiScale: number, keys: Record<'buy'|'refresh'|'freeze'|'levelUp'|'retreat'|'sell'|'ready', string> }}
 */
export function sanitizeSettings(raw) {
  const r = isObj(raw) ? raw : {};
  const vol = (v, d) => (Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0, 1) : d);
  return {
    bgm: vol(r.bgm, DEFAULT_SETTINGS.bgm),
    sfx: vol(r.sfx, DEFAULT_SETTINGS.sfx),
    voice: vol(r.voice, DEFAULT_SETTINGS.voice),
    voiceLang: VOICE_LANGS.includes(r.voiceLang) ? r.voiceLang : DEFAULT_SETTINGS.voiceLang,
    voiceOverrides: sanitizeVoiceOverrides(r.voiceOverrides),
    muted: typeof r.muted === 'boolean' ? r.muted : DEFAULT_SETTINGS.muted,
    damageNumbers: typeof r.damageNumbers === 'boolean' ? r.damageNumbers : DEFAULT_SETTINGS.damageNumbers,
    officialDamageNumbers: typeof r.officialDamageNumbers === 'boolean' ? r.officialDamageNumbers : false,
    battleHudStyle: BATTLE_HUD_STYLES.includes(r.battleHudStyle) ? r.battleHudStyle : DEFAULT_SETTINGS.battleHudStyle,
    ammoEnergyCount: ammoEnergyCountOf(r),
    bondTimers: r.bondTimers === true,
    combatMetrics: typeof r.combatMetrics === 'boolean' ? r.combatMetrics : DEFAULT_SETTINGS.combatMetrics,
    prepDeployFold: typeof r.prepDeployFold === 'boolean' ? r.prepDeployFold : true,
    lobbyIntro: typeof r.lobbyIntro === 'boolean' ? r.lobbyIntro : DEFAULT_SETTINGS.lobbyIntro,
    fullscreenWakeLock: typeof r.fullscreenWakeLock === 'boolean' ? r.fullscreenWakeLock : DEFAULT_SETTINGS.fullscreenWakeLock,
    quality: QUALITIES.includes(r.quality) ? r.quality : DEFAULT_SETTINGS.quality,
    memoryTier: MEMORY_TIERS.includes(r.memoryTier) ? r.memoryTier : DEFAULT_SETTINGS.memoryTier,
    officialFx: OFFICIAL_FX_MODES.includes(r.officialFx) ? r.officialFx : DEFAULT_SETTINGS.officialFx,
    otherSkins: r.otherSkins !== false,
    workshopSkins: r.workshopSkins !== false,
    frameRate: FRAME_RATES.includes(r.frameRate) ? r.frameRate : DEFAULT_SETTINGS.frameRate,
    textSize: TEXT_SIZES.includes(r.textSize) ? r.textSize : DEFAULT_SETTINGS.textSize,
    homeUiScale: sanitizeHomeUiScale(r.homeUiScale),
    keys: sanitizeHotkeys(r.keys),
  };
}
