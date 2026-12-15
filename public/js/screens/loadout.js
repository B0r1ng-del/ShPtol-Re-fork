import {DispatchFilter, dispatchGroups} from '../ui/regulationDispatch20261110.js';
import { MaterialItems } from './materialItems.js';
import { useHorizontalWheel } from '../ui/useHorizontalWheel.js';
import { skinsStore, SKINS_KEY, chosenSkin } from '../ui/skins.js';
// 干员调配 (Operator loadout, DESIGN §16): choose the equipped skill of every chess and the module of its elite before a
// match (official rule: "开始游戏前无法调整干员的等级，但可调整其所携带的技能和模组"). A full-screen overlay opened
// from the lobby, the room and the briefing (INFO_CHECK) — `openLoadout(from)` / <LoadoutButton/>; <LoadoutHost/> is
// mounted once by main.js. Styles: css/screens/loadout.css (official preset sprites from the local-client art when
// present: operator_preset, image_skill_select_outline, skill_select_deco, icon_equip_non; the module type icons of
// groups.module — lettered tiles without them).
//
// Left: the 112 visible chess as one list (tier / class / bond filters, search, 仅看已调整) — a row per operator, its columns
// aligned (0.2.2; the quick choices of PR #301 by @farridge, laid out as one list instead of three columns of cards — the
// owner's decision of 2026-10-08): portrait, name and bonds (a click opens the detail), the skills and the elite's modules
// to tap (不装备 first), the 潜能 and 练度 selects (screens/cultivation.js). Right: the selected chess — its 潜能 / 练度,
// its 特质 (the in-match card's block, PR #301), skills (icon, name, 默认,
// SP recovery, 初始 / 消耗 SP, duration, description at 普通 Lv.4 or 精锐 Lv.7), 局内数值 (the stats, 攻击范围, 特性 and
// 天赋 the chosen variant — 精锐 first, 普通 on the toggle — fights with under the chosen skill and module: the detail
// card's own block and pure functions, GitHub issue #64) and the elite's modules (不装备 / X / Y … with the stat bonus,
// the trait upgrade and the talent changes), 恢复默认; 全部恢复默认 in the top bar. The detail's 普通 / 精锐 skill toggle is one
// preview for the skills, the 特质 and the rows' skill details (display only: never stored).
// The loadout lives in ui/loadoutSync.js (localStorage + room.loadout); the model is ui/loadoutModel.js.
// The second tab, 干员持有 (0.2.0 补位, screens/ownership.js): which NORMAL chess the player owns — a chess marked 未持有 is
// deployed as its official stand-in (room.ownership; ui/ownershipModel.js) — with its own 导出 / 导入 / 全部持有.
// The third tab, 自选编队 (0.2.0 DIY, screens/diy.js): the operators of the four DIY slots (room.diy; ui/diyModel.js) —
// with its own 导出 / 导入 / 全部清空.
// Keyboard: Esc closes, ←/→ move through the (filtered) roster when focus is not in the search field (干员调配 tab).

import { useCallback, useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { memo } from '../../vendor/preact-compat.module.js';
import { reducedMotion } from '../ui/device.js';
import { useViewportItem } from '../ui/viewportItem.js';
import { loadoutThumbnail, prepareLoadoutThumbnails, useLoadoutThumbnails } from '../ui/loadoutThumbnails.js';
import { html, Icon, MicroLabel, Button, TierChip, TextField, Countdown, Spinner, confirmDialog, hasDeadline, Modal, Fragment, useLeaving } from '../ui/components.js';
import { portal as Portal } from '../ui/portalLite.js';
import { matchLogicalMedia, subscribeViewportScale, toLogicalDelta, toLogicalRect } from '../ui/viewportScale.js';
import { Img, RichText, UnitThumb, OperatorImage, PromotionIcon } from '../ui/gameComponents.js';
import { chessAvatarUrl, chessPortraitUrl, loadoutIllustrationUrl, subProfIconUrl, bondIconUrl, moduleTypeIconUrl, itemIconUrl, uiUrl } from '../ui/assetUrls.js';
import { GarrisonBlock, chessStatsBlock, traitText, chessTalents } from '../ui/detailPanel.js';
import { assetsFor, selectedSkin, skinCharId } from '../ui/skinModel.js';

import { chessLoadout } from '../ui/gameLogic.js';
import { data, useData, localAsset, DATA_FILES } from '../data.js';
import { useStore, loadPref } from '../store.js';
import { audio } from '../audio.js';
import { SkinSection } from '../ui/skinPicker.js';
import { GrowthSection, anyPotentialData, cultivateLabel } from '../ui/growth.js';
import { opSettingOf, loadoutStore, openLoadout, closeLoadout, setEntries, setOpsMap, applyLoadoutEntries, setNotOwned, applyOwnershipImport, applyDiyImport, setDiyCandidates, parseDiyCandidates } from '../ui/loadoutSync.js';
import { POTENTIAL_DEFAULT, CULTIVATE_DEFAULT, atPotential } from '../../../shared/potential.js';

// Restore the saved per-operator 语音 pins at module scope, so the detail panel has them on its first render and a
// pin from an earlier session is already in effect when a match starts. (`audio.loadVoicePrefs` is a no-op when
// nothing was stored.)
try { audio?.loadVoicePrefs?.(loadPref('voicePrefs', null)); } catch { /* defaults stand */ }
import { PHASE } from '../../../shared/constants.js';
import { MODULE_NONE, PROF_ORDER, PROF_NAME, rosterOf, filterRoster, recordsOf, chessOptions, effectiveChoice, setChoice, resetChoice, changedCount, skillLabel, moduleBadge, attrRows, skillTags, quickSkillTags, traitLines, serializeExport, parseImport, LOADOUT_IMPORT_MAX_BYTES, opsOf, setOps, resetOps, moduleRecord } from '../ui/loadoutModel.js';
import { ruleOption } from '../../../shared/plugins/rules.js';

import { OperatorVoice } from '../ui/operatorVoice.js';
// 皮肤 (docs/SKINS.md): a self-contained section — everything it does lives in ui/skinPicker.js, so this screen keeps
// one import and one line in its detail body

import { CultivationSelects, CultivationSection, cultivationView, potentialEditable } from './cultivation.js';
import { cultivationCharIds } from '../../../shared/protocol.js';

import { setOwned, notOwnedCount, serializeOwnership, parseOwnershipImport, OWNERSHIP_IMPORT_MAX_BYTES } from '../ui/ownershipModel.js';
import { OwnershipPanel, useOwnershipRoster } from './ownership.js';
import { DiyCandidatesPanel, diyData } from './diy.js';
import { DIY_DRAFT_TIERS, normalizeDiyCandidates } from '../../../shared/diyDraft.js';
import { diySlot, diySlotIds } from '../../../shared/diy.js';
import { PresetPanel } from '../ui/presetPanel.js';
import { CodexButton } from '../ui/codex.js';
import { readPresets } from '../ui/presets.js';
import { LoadoutStats, statsPreview } from '../ui/loadoutStats.js';
export { LoadoutStats, statsPreview } from '../ui/loadoutStats.js';
import { diyCount, diySlotList, sanitizeDiyPicks, serializeDiy, parseDiyImport, DIY_IMPORT_MAX_BYTES, slotRecord } from '../ui/diyModel.js';
import { t, tParts, N_ } from '../../../shared/i18n.js';
import { modComponent } from '../ui/modComponents.js';
import { copyText } from '../ui/clipboard.js';
import { toast } from '../ui/toasts.js';
import { ModuleInfo, ModuleSection, DeckPanelView, rowControlHit } from './loadoutSections.js';
export { ModuleInfo };


export { openLoadout, closeLoadout };

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];
/** The six operator tiers (chess.json `tier`): the deck's groups and the 潜能 pips. */
const TIERS = [1, 2, 3, 4, 5, 6];

// ---- 物资调配处 deck (the card view: DeckView / DeckCard / TierMark / DeckBar / ItemCodex) -------------------------------
// 与列表视图同一份数据、同一套 handler，只是换一种排布：按阶位横向分组、一次看 5–6 名干员。这里不发请求、不加协议消息。

/** 潜能 as six pips (the card's star row). */
function PotPips({ n }) {
  return html`<span class="lo-op__pot" title=${t('潜能 {n}', { n })}>${TIERS.map((i) => html`<i key=${i} class=${i <= n ? 'is-on' : ''}></i>`)}</span>`;
}
const VIEW_PREF = 'loadout.view';
/** The stored view: 'deck' (the cards, this fork's default) or 'list' (the aligned rows). */
export const loadoutViewPref = () => (loadPref(VIEW_PREF, 'deck') === 'list' ? 'list' : 'deck');
const localSkillIcons = new Set([
  'skchr_bison_2',
  'skchr_bluep_1',
  'skchr_bluep_2',
  'skchr_brigid_1',
  'skchr_brigid_2',
  'skchr_frncat_1',
  'skchr_frncat_2',
  'skchr_glassb_1',
  'skchr_glassb_2',
  'skchr_hbound_1',
  'skchr_hbound_2',
  'skchr_highmo_1',
  'skchr_highmo_2',
  'skchr_kaitou_1',
  'skchr_kaitou_2',
  'skchr_leto_2',
  'skchr_oblvns_1',
  'skchr_oblvns_2',
  'skchr_oblvns_3',
  'skchr_pianst_1',
  'skchr_pianst_2',
  'skchr_taraxa_1',
  'skchr_taraxa_2',
  'skchr_turdus_1',
  'skchr_turdus_2',
  'skchr_yato2_1',
  'skchr_yato2_2',
  'skchr_yato2_3',
]);
const dispatchSprite = name => '/assets/ui/native-dispatch/' + name + '.png';
const getChess = id => data.lookup('chess', id);
const getBond = id => data.lookup('bonds', id);
const setFilters = filters => loadoutStore.set({ filters });
const inactiveFilters = Object.freeze({});

// ---- export / import (干员调配 presets) -----------------------------------------------------------------------------
//
// The payload is the versioned envelope of ui/loadoutModel.js (exportPayload / parseImport): a downloaded file and a
// pasted string are the SAME object, so 导出 and 导入 both funnel through applyLoadoutEntries
// (sanitise → persist → room.loadout). The dialog is a shared Modal rendered next to the overlay, not inside it.

/** Save `text` as a download. Silent no-op when the browser refuses downloads — 复制 stays available. */
function downloadText(filename, text) {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { /* ignore */ }
}

/** Read a picked file as text (`File.text()`, with a FileReader fallback for older Safari). */
function readFileText(file) {
  if (typeof file?.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ''));
    fr.onerror = () => reject(fr.error || new Error('read failed'));
    fr.readAsText(file);
  });
}

/** `stronghold-loadout-20261003-1245.json` (`stronghold-ownership-…` for the 干员持有 list, `stronghold-diy-…` for 自选编队) */
function exportFilename(now = new Date(), what = 'loadout') {
  const p = (n) => String(n).padStart(2, '0');
  return `stronghold-${what}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`;
}

/** Square profession glyph (manifest prof.large: black glyph on white, drawn as a white glyph by loadout.css). */
function profGlyphUrl(m, prof) {
  const k = String(prof || '').toLowerCase();
  const v = m && m.prof && m.prof.large ? m.prof.large[k] : null;
  return typeof v === 'string' ? v : null;
}

/** Skill icon URL for a SkillRecord (assets manifest `skills[iconId]` / `skillsById`), null when absent. */
function skillIconOf(m, rec) {
  const skills = m && typeof m === 'object' ? m.skills : null;
  if (!rec) return null;
  const id = rec.iconId || rec.skillId;
  if (id && typeof skills?.[id] === 'string') return skills[id];
  if (localSkillIcons.has(id)) return '/assets/ui/native-dispatch/skills/' + id + '.png';
  const alt = m?.skillsById?.[rec.skillId];
  return alt && typeof skills?.[alt] === 'string' ? skills[alt] : null;
}

/**
 * Module icon URL: the official type icon from the local-client art (`local-assets.json` groups.module, matched
 * case-insensitively by typeName), else manifest `modules[icon]` / `uniequip[icon]` when the asset pipeline provides one.
 */
function moduleIconOf(m, rec) {
  if (!rec) return null;
  const local = moduleTypeIconUrl(data.get('local'), rec.typeName || rec.type);
  if (local) return local;
  if (!m) return null;
  for (const group of ['modules', 'uniequip', 'equip']) {
    const g = m[group];
    if (g && typeof g === 'object') {
      const v = g[rec.icon] || g[rec.uniEquipId] || g[rec.typeIcon];
      if (typeof v === 'string') return v;
    }
  }
  return null;
}

/** Skill icon with the official selection outline; falls back to a lettered tile. */
function SkillIcon({ m, rec, index, on = false, size = 'md' }) {
  const src = skillIconOf(m, rec);
  return html`<span class=${cx('lo-sicon', `lo-sicon--${size}`, on && 'is-on')}>
    <${Img} src=${src} fallback=${html`<span class="lo-sicon__glyph num">${skillLabel(index)}</span>`} />
    ${null/* ★ 2026-11-17（用户第二条）：去掉技能图标上的蓝色选中框与对勾。
         原来是 on && size!=='xs' 时叠一层官方 image_skill_select_outline。
         用户要求「只移除这个视觉标记，不要删除选择功能、不影响选中状态，也不加替代标记」——
         所以 is-on 类、aria-pressed、data-skill 与 onPick 全部保留，仅去掉这层装饰。 */}
  </span>`;
}

/** Module badge tile: the official type icon when the local-client art has it, else the type letter; ⊘ for 不装备. */
export function ModuleGlyph({ m, rec, id, size = 'md' }) {
  const src = rec ? moduleIconOf(m, rec) : null;
  if (id === MODULE_NONE || !rec) {
    return html`<span class=${cx('lo-mglyph', 'lo-mglyph--none', `lo-mglyph--${size}`)}>
      <${Img} src=${localAsset('ui/outer', 'icon_equip_non')} fallback=${html`<i class="lo-mglyph__slash"></i>`} />
    </span>`;
  }
  return html`<span class=${cx('lo-mglyph', `lo-mglyph--${size}`)} data-type=${moduleBadge(rec)}>
    <${Img} src=${src} fallback=${html`<b class="lo-mglyph__t num">${moduleBadge(rec)}</b>`} />
  </span>`;
}

// ---- roster rows -----------------------------------------------------------------------------------------------------
//
// One list, one row per operator, its columns aligned (the head row names them): the quick choices of PR #301 (by
// @farridge) without its three columns of cards. Every row is the same few columns — tap a skill, a module, a 潜能 / 练度 —
// so the eye runs down a column; the portrait and name open the detail (on a phone it slides over; a quick choice keeps
// the list). Hook-free (the tests draw it).

/** One skill to tap: its icon, the equipped one ringed; the label / tooltip says slot, name, SP and duration (quickSkillTags). */
function QuickSkill({ m, opt, on, elite, onPick }) {
  const rec = elite ? opt.elite || opt.normal : opt.normal || opt.elite;
  const tags = quickSkillTags(rec);
  const label = `${skillLabel(opt.index)} · ${rec?.name || t('未知技能')} · ${tags.sp} · ${t('初始')} ${tags.init ?? '—'} / ${t('消耗')} ${tags.cost ?? '—'} · ${t('持续')} ${tags.duration}`;
  return html`<button type="button" class=${cx('lo-q', 'lo-q--skill', on && 'is-on')} data-skill=${opt.index} aria-pressed=${on ? 'true' : 'false'}
      aria-label=${label} title=${label} onClick=${() => onPick(opt.index)}>
    <${SkillIcon} m=${m} rec=${rec} index=${opt.index} on=${on} size="q" />
  </button>`;
}

/** One module to tap (不装备 first): the type icon with its letter in the corner; the elite's equipped one ringed. */
function QuickModule({ m, opt, on, onPick }) {
  const label = opt.id === MODULE_NONE ? t('不装备模组') : `${opt.rec?.typeName || ''} · ${opt.rec?.name || opt.id}`;
  return html`<button type="button" class=${cx('lo-q', 'lo-q--mod', on && 'is-on')} data-module=${opt.id} aria-pressed=${on ? 'true' : 'false'}
      aria-label=${label} title=${label} onClick=${() => onPick(opt.id)}>
    <${ModuleGlyph} m=${m} rec=${opt.rec} id=${opt.id} size="q" />
    ${opt.id !== MODULE_NONE ? html`<b class="lo-q__type num" aria-hidden="true">${moduleBadge(opt.rec, opt.id)}</b>` : null}
  </button>`;
}

/** The list's column heads (the rows share its grid). */
export function RosterHead() {
  return html`<div class="lo-list__head" aria-hidden="true">
    <span class="lo-list__h lo-list__h--op">${t('干员')}</span>
    <span class="lo-list__h lo-list__h--skills">${t('技能')}</span>
    <span class="lo-list__h lo-list__h--mods" title=${t('模组仅在精锐形态生效')}>${t('模组')}<small>${t('精锐')}</small></span>
    <span class="lo-list__h lo-list__h--cult">${t('潜能')} · ${t('练度')}</span>
  </div>`;
}

/**
 * One operator's row (`.lo-card`, like the cards before it): portrait + name + bonds (`.lo-card__pick`: selects it, opens
 * the detail), three skill slots (an empty one when the chess has two skills), the elite's modules, the 潜能 / 练度 selects.
 * `level` 'elite': the skills' details at 精锐 Lv.7 (the shared preview). A chess marked not owned (干员持有) shows the
 * 「替补」 tag: its stand-in fights with a fixed skill and no 潜能 / 练度, the choices here apply once it is owned again.
 */
export function RosterRow({ m, chess, golden, entries, ops = {}, selected, onPick, onChange, onOps, level = 'normal', notOwned = false, quickMode = 'all', skinId, options, thumbnails, localArt, fullSkillColumn = false }) {
  const choice = effectiveChoice(entries, chess, golden);
  const opt = options || chessOptions(chess, golden);
  const cv = cultivationView(chess.charId, ops);
  const changed = choice.changed || cv.changed;
  const modules = [...opt.moduleOptions].sort((a, b) => Number(b.id === MODULE_NONE) - Number(a.id === MODULE_NONE));
  const elite = level === 'elite' && !!golden;
  const slots = [0, 1, 2].map(index => opt.skillOptions.find(skill => skill.index === index) || null);
  const shownSlots = quickMode === 'browse' && !fullSkillColumn
    ? slots.filter(slot => slot?.index === choice.skill) : slots;
  const activeSkill = opt.skillOptions.find(option => option.index === choice.skill);
  const currentSkill = elite
    ? activeSkill?.elite || activeSkill?.normal
    : activeSkill?.normal || activeSkill?.elite;
  const currentModule = modules.find(option => option.id === choice.module);
  const standInNote = notOwned ? t('未持有（干员持有）：由替补干员上场，替补干员没有潜能与练度') : null;
  const cardChar = skinCharId(chess, golden);
  const cardSkin = skinId === undefined ? chosenSkin(cardChar) || selectedSkin(cardChar) : skinId;
  const outfitArt = m?.chars?.[cardChar]?.skins?.[cardSkin] || m?.skins?.[cardSkin];
  const fallbackArt = loadoutIllustrationUrl(m, cardChar, cardSkin) || chessAvatarUrl(m, chess);
  const originalArt = loadoutIllustrationUrl(m, cardChar, cardSkin, { local: localArt }) || fallbackArt;
  const smallArt = loadoutThumbnail(originalArt, thumbnails);
  const glyph = html`<span class="lo-card__glyph">${[...(chess.name || '?')][0]}</span>`;
  // A click that misses the row's own controls picks it (the gaps between the columns, a spare module column). The
  // guard is shared with 自选编队 so the two rows cannot drift apart (screens/loadoutSections.js `rowControlHit`).
  const onRowClick = (e) => { if (!rowControlHit(e)) onPick(chess.chessId); };
  return html`<div role="listitem" data-chess=${chess.chessId} data-variant=${elite ? 'elite' : 'normal'}
      class=${cx('lo-card', `lo-card--t${chess.tier}`, selected && 'is-sel', changed && 'is-changed', notOwned && 'is-standin')}
      onClick=${onRowClick}>
    <button type="button" class="lo-card__pick" aria-pressed=${selected ? 'true' : 'false'} title=${chess.name} onClick=${() => onPick(chess.chessId)}>
      <span class="dispatch-card-meta" aria-hidden="true">
        <img class="dispatch-card-tier" src=${dispatchSprite('chess_level_icon_' + chess.tier)} alt="" />
        <span class="lo-card__levels">
          <span><img src=${dispatchSprite('char_elite_base_0')} alt="" />${chess.status?.level ?? '—'}</span>
          <b><img src=${dispatchSprite('char_elite_base_2')} alt="" />${golden?.status?.level ?? '—'}</b>
        </span>
        <span class="dispatch-card-potential">${cv.potentialOn ? cv.potential : ''}</span>
      </span>
      <span class=${cx('lo-card__art', !outfitArt?.illust && !outfitArt?.portrait && 'lo-card__art--default')}>
        <${RosterArt} src=${smallArt} original=${originalArt} alternate=${fallbackArt} glyph=${glyph} />
        <${Img} class="dispatch-card-prof" src=${subProfIconUrl(m, chess) || profGlyphUrl(m, chess.profession)} />
        <span class="dispatch-card-equipped" aria-hidden="true">
          <${SkillIcon} m=${m} rec=${currentSkill} index=${choice.skill} size="xs" />
          <${ModuleGlyph} m=${m} rec=${currentModule?.rec} id=${choice.module} size="xs" />
        </span>
      </span>
      <span class="lo-card__id">
        ${Number.isInteger(chess.rarity) ? html`<img class="dispatch-card-rarity" src=${dispatchSprite('rarity_' + Math.max(0, Math.min(5, chess.rarity - 1)))} alt="" />` : null}
        <span class="lo-card__name">${chess.name}</span>
        <span class="lo-card__bonds">${(chess.bonds || []).map((b) => html`<${Img} key=${b} src=${bondIconUrl(m, b)} class="lo-card__bond"
          alt=${data.lookup('bonds', b)?.name || b} fallback=${html`<i class="lo-bond__dot" title=${data.lookup('bonds', b)?.name || b}></i>`} />`)}</span>
        ${notOwned ? html`<span class="lo-card__sub" title=${t('未持有（干员持有）：由替补干员上场')}>${t('替补')}</span>` : null}
      </span>
    </button>
    ${changed ? html`<span class="lo-card__flag" aria-label=${t('已调整')}></span>` : null}
    <div class="lo-card__skills lo-quick" role="group" aria-label=${t('选择技能')}>
      ${['all', 'browse', 'skills'].includes(quickMode) ? shownSlots.map((sk, i) => (sk ? html`<${QuickSkill} key=${sk.index} m=${m} opt=${sk} elite=${elite} on=${sk.index === choice.skill}
        onPick=${(skill) => onChange(chess.chessId, { skill })} />` : html`<span key=${`e${i}`} class="lo-q lo-q--empty" aria-hidden="true"></span>`)) : null}
    </div>
    <div class="lo-card__mods lo-quick" role="group" aria-label=${t('选择模组')} title=${t('模组仅在精锐形态生效')}>
      ${golden && ['all', 'browse', 'mods'].includes(quickMode) ? modules.filter(mo => quickMode !== 'browse' || mo.id === choice.module).map((mo) => html`<${QuickModule} key=${mo.id} m=${m} opt=${mo} on=${mo.id === choice.module}
        onPick=${(module) => onChange(chess.chessId, { module })} />`) : null}
    </div>
    ${quickMode === 'all' || quickMode === 'growth' ? html`<${CultivationSelects} charId=${chess.charId} ops=${ops} onSet=${onOps} note=${standInNote} />` : null}
  </div>`;
}

/**
 * One operator card: tier, the normal / elite levels, the half-body portrait with its branch icon, the equipped skill and
 * module, 潜能 (when editable: cultivationView), name and bonds; a 替补 ribbon when marked not owned. `quick` ('skill' |
 * 'module' | 'cult') adds a column of quick choices beside the card — the same handlers as the list's RosterRow. The
 * portrait is an OperatorImage, so the owner's picture-only outfit shows here as everywhere else (docs/SKINS.md B6).
 */
export function DeckCard({ m, chess, golden, entries, ops = {}, selected = false, quick = null, onPick, onChange, onOps, notOwned = false }) {
  const choice = effectiveChoice(entries, chess, golden);
  const opt = chessOptions(chess, golden);
  const cv = cultivationView(chess.charId, ops);
  const changed = choice.changed || cv.changed;
  const mod = golden ? opt.moduleOptions.find((x) => x.id === choice.module) || null : null;
  const modules = [...opt.moduleOptions].sort((a, b) => Number(b.id === MODULE_NONE) - Number(a.id === MODULE_NONE));
  const standInNote = notOwned ? t('未持有（干员持有）：由替补干员上场，替补干员没有潜能与练度') : null;
  return html`<div role="listitem" data-chess=${chess.chessId}
      class=${cx('lo-op', 'lo-card-slot', `lo-op--t${chess.tier}`, selected && 'is-sel', changed && 'is-changed', notOwned && 'is-standin', quick && 'is-quick')}>
    <div class="lo-op__card lo-card" onClick=${(e) => { if (!e.target.closest?.('button, select, input')) onPick(chess.chessId); }}>
      <div class="lo-op__rail dispatch-card-meta">
        <${TierChip} tier=${chess.tier} size="sm" class="lo-op__tier dispatch-card-tier" />
        <span class="lo-op__lv lo-card__levels" title=${t('普通 / 精锐等级')}>
          <span class="lo-op__lvrow"><${PromotionIcon} m=${m} phase=${chess.status?.phase} class="lo-op__phase" /><b class="num">${chess.status?.level ?? '—'}</b></span>
          ${golden ? html`<span class="lo-op__lvrow is-elite"><${PromotionIcon} m=${m} phase=${golden.status?.phase} class="lo-op__phase" /><b class="num">${golden.status?.level ?? '—'}</b></span>` : null}
        </span>
        <span class="lo-op__pot dispatch-card-potential" title=${t('潜能 {n}', { n: cv.potential || 0 })}>${cv.potentialOn ? html`<${PotPips} n=${cv.potential} />` : null}</span>
        ${changed ? html`<span class="lo-op__mark" title=${t('已调整')} aria-label=${t('已调整')}></span>` : null}
      </div>
      <button type="button" class="lo-op__pick lo-card__pick" aria-pressed=${selected ? 'true' : 'false'} title=${chess.name} onClick=${() => onPick(chess.chessId)}>
        <span class="lo-op__art lo-card__art">
          <${OperatorImage} m=${m} chess=${chess} portrait avatarFallback fallback=${html`<span class="lo-op__glyph">${[...(chess.name || '?')][0]}</span>`} />
          <${Img} src=${subProfIconUrl(m, chess)} class="lo-op__sub dispatch-card-prof" />
          <!-- ★ 第 103 轮：用户要求删掉立绘左右下角这两个方形图标（技能 / 模组），
               故不再渲染 .lo-op__kit 容器。同样的信息在卡片右侧的技能快捷列 .lo-card__skills
               与详情面板里完整保留，功能未减少。 -->
        </span>
        ${notOwned ? html`<span class="lo-op__ribbon" title=${t('未持有（干员持有）：由替补干员上场')}>${t('替补')}</span>` : null}
      </button>
      <span class="lo-op__meta lo-card__id">
        ${Number.isInteger(chess.rarity) ? html`<img class="lo-op__rarity dispatch-card-rarity" src=${dispatchSprite('rarity_' + Math.max(0, Math.min(5, chess.rarity - 1)))} alt="" />` : null}
        <span class="lo-op__name lo-card__name">${chess.name}</span>
        <span class="lo-op__bonds lo-card__bonds">${(chess.bonds || []).map((b) => html`<span key=${b} class="lo-op__bond lo-card__bond" title=${data.lookup('bonds', b)?.name || b}>
          <${Img} src=${bondIconUrl(m, b)} fallback=${html`<i class="lo-bond__dot"></i>`} /></span>`)}</span>
      </span>
      <!-- ★ 技能快捷列必须在 .lo-card 内部：原版 :662-672 用 width:var(--q)，而 --q 只定义在 .lo-card 上（:488）。
           放在 slot（.lo-op）层取不到该变量 ⇒ width 塌成内容宽（实测 50px / 8.2u）。 -->
      <div class="lo-quick lo-card__skills" role="group" aria-label=${t('选择技能')}>
        ${[0, 1, 2].map((i) => opt.skillOptions[i] || null).map((s, i) => (s ? html`<${QuickSkill} key=${s.index} m=${m} opt=${s} elite=${!!golden}
          on=${s.index === choice.skill} onPick=${(skill) => onChange(chess.chessId, { skill })} />` : html`<span key=${`e${i}`} class="lo-q lo-q--empty" aria-hidden="true"></span>`))}
      </div>
    </div>
    ${quick === 'module' ? html`<div class="lo-op__quick lo-quick lo-card__mods" role="group" aria-label=${t('选择模组')} title=${t('模组仅在精锐形态生效')}>
        ${golden ? modules.map((mo) => html`<${QuickModule} key=${mo.id} m=${m} opt=${mo} on=${mo.id === choice.module}
          onPick=${(module) => onChange(chess.chessId, { module })} />`) : html`<span class="lo-op__none">${t('无精锐')}</span>`}
      </div>`
      : quick === 'cult' ? html`<div class="lo-op__quick lo-op__quick--cult"><${CultivationSelects} charId=${chess.charId} ops=${ops} onSet=${onOps} note=${standInNote} /></div>` : null}
  </div>`;
}

const MemoDeckCard = memo(DeckCard);

export function TierMark({ m, tier, count }) {
  return html`<div class=${cx('lo-tmark', 'material-tier__rail', `tier--${tier}`)} aria-hidden="true">
    <${Img} src=${uiUrl(m, `shopLevelSprite/shop_level_tag_${tier}`)} class="lo-tmark__art"
      fallback=${html`<span class="lo-tmark__css"><span class="lo-tmark__no">NO.</span><b class="lo-tmark__n">${ROMAN[tier]}</b></span>`} />
    <span class="lo-tmark__cnt num">${count}</span>
  </div>`;
}

/** The 甄选干员 card closing tiers 5 and 6: the 自选编队 slots of that tier, filled / total; opens the 自选编队 tab. */
function DiyDeckCard({ m, tier, slots, picks, onOpen }) {
  const mine = slots.filter((s) => s.tier === tier);
  if (!mine.length) return null;
  const D = diyData();
  const recs = mine.map((s) => (picks?.[s.slotId] ? slotRecord(s.slotId, picks[s.slotId], D) : null)).filter(Boolean);
  return html`<button type="button" class=${cx('lo-op', 'lo-op--diy', `lo-op--t${tier}`)} data-diy-tier=${tier} onClick=${onOpen}
      title=${t('{tier}阶 自选名额：持有的 6★ 干员或原型干员', { tier })}>
    <span class="lo-diy__frame">
      ${recs.length ? html`<span class="lo-diy__faces">${recs.map((r, i) => html`<${OperatorImage} key=${i} m=${m} chess=${r} class="lo-diy__face" fallback=${html`<span class="lo-diy__face">${[...(r.name || '?')][0]}</span>`} />`)}</span>`
        : html`<${Icon} name="user" class="lo-diy__glyph" />`}
    </span>
    <span class="lo-diy__label">${t('甄选干员')}</span>
    <span class="lo-diy__n num"><b>${recs.length}</b>/${mine.length}</span>
  </button>`;
}

/**
 * Mouse drag scrolls the sideways deck (a desktop has no swipe): past a few pixels the press becomes a drag and the click
 * that ends it is swallowed, so a card is not picked by letting go. Touch and pen keep the browser's own scrolling.
 */
function useDragScroll() {
  const drag = useRef(null), swallow = useRef(false);
  const end = (e) => {
    const d = drag.current;
    drag.current = null;
    if (!d?.moved) return;
    e.currentTarget.classList.remove('is-dragging');
    swallow.current = true;
    setTimeout(() => { swallow.current = false; }, 0);
  };
  return {
    onPointerDown: (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.target?.closest?.('select, input, textarea, .lo-op__quick--cult')) return;
      drag.current = { id: e.pointerId, x: e.clientX, left: e.currentTarget.scrollLeft, moved: false };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.id !== e.pointerId) return;
      const dx = toLogicalDelta(e.clientX - d.x);
      if (!d.moved) {
        if (Math.abs(dx) < 6) return;
        d.moved = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        e.currentTarget.classList.add('is-dragging');
      }
      e.currentTarget.scrollLeft = d.left - dx;
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClickCapture: (e) => { if (swallow.current) { swallow.current = false; e.stopPropagation(); e.preventDefault(); } },
  };
}

/**
 * The deck: one group per tier present in `list` (a tall marker, then the cards flowing in two rows), the 甄选 card closing
 * tiers 5 / 6 (not while filtering). A vertical wheel scrolls it sideways; `onTier` reports the tier group at the left
 * edge (the bottom bar).
 */
function DeckView({ m, list, getChess, st, selId, quick, onPick, onChange, onOps, onDiy, diySlots, diyPicks, deckRef, drawer, onTier, filtered, jumpTo = null, groups: groupsProp = null, groupMode = 'tier' }) {
  // ★ 2026-11-21（第 9 轮·项 2②）：原来这里硬编码按 TIERS 分组 ——
  //   所以点「按盟约」只改了 header 的 data-mode / aria-pressed，视图仍是按等阶，
  //   用户看到的就是「按盟约分类按钮点不动」。
  //   现在优先用调用方按 groupMode 算好的 groups（loadout.js:920 的 dispatchGroups），
  //   没有才回落到按等阶 —— 保留原来的自选卡（DiyDeckCard）只在按等阶时出现。
  // dispatchGroups 返回的字段是 `list`，本地 TIERS 回落用的是 `items` —— 统一走 itemsOf，两边都能读。
  const itemsOf = (g) => g.items || g.list || [];
  const groups = useMemo(
    () => groupsProp || TIERS.map((tier) => ({ tier, items: list.filter((c) => c.tier === tier) }))
      .filter((g) => g.items.length || (!filtered && diySlots.some((s) => s.tier === g.tier))),
    [groupsProp, list, filtered, diySlots],
  );
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []); // no tier report after the deck is gone
  // 底部阶位栏的跳转: scroll sideways to that tier's marker. `seq` bumps on every click, so asking for the same tier twice
  // still scrolls. The offset is measured with getBoundingClientRect against the SCROLLER: `offsetLeft` is relative to the
  // `offsetParent`, which IS `.lo-deck` (position: relative), so its own padding skewed the target.
  useEffect(() => {
    if (!jumpTo || !deckRef.current) return;
    const el = deckRef.current;
    const sec = el.querySelector(`.lo-tgroup[data-tier="${jumpTo.tier}"]`);
    if (!sec) return;
    const secR = toLogicalRect(sec), elR = toLogicalRect(el); if (!secR || !elR) return;
    const left = secR.left - elR.left + el.scrollLeft;
    el.scrollTo({ left: Math.max(0, left - 12), behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [jumpTo]);
  /* ★ 2026-11-26（用户第 102 轮要求）：抽屉打开时，把**被点中的那张卡**滚到抽屉右侧的可见区，
     而不是只让最左边那张卡被 padding 顶开。量法与上面的 jumpTo 相同（对 SCROLLER 取 rect）。
     目标位置 = 卡片相对滚动内容左缘 - 抽屉已占的 padding-left - 少量留白，
     这样选中干员正好落在抽屉右边界之后的第一列。 */
  useEffect(() => {
    if (!drawer || !selId || !deckRef.current) return;
    const el = deckRef.current;
    const card = el.querySelector('.lo-op.is-sel') || el.querySelector('.lo-op');
    if (!card) return;
    const padLeft = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    const cardR = toLogicalRect(card), elR = toLogicalRect(el); if (!cardR || !elR) return;
    const cardLeft = cardR.left - elR.left + el.scrollLeft;
    // 已经完整落在抽屉右侧可见区内就不动，避免每次重渲染都抖动
    if (cardLeft - el.scrollLeft >= padLeft - 1) return;
    el.scrollTo({ left: Math.max(0, cardLeft - padLeft), behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [drawer, selId]);
  const dragScroll = useDragScroll();
  const onScroll = (e) => {
    const el = e.currentTarget;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const elR = toLogicalRect(el); if (!elR) return;
      const left = elR.left + (drawer ? el.clientWidth * 0.4 : 24);
      let cur = groups[0]?.tier || 1;
      for (const sec of el.querySelectorAll('.lo-tgroup')) { const r = toLogicalRect(sec); if (r && r.left <= left) cur = Number(sec.dataset.tier); }
      onTier(cur);
    });
  };
  const onWheel = (e) => {
    const el = e.currentTarget;
    if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    if (e.target?.closest?.('select, .lo-op__quick--cult')) return;
    el.scrollLeft += toLogicalDelta(e.deltaY);
    e.preventDefault();
  };
  if (!groups.length) return html`<div class="lo-deck lo-deck--empty" ref=${deckRef}><p class="lo-empty t-dim">${t('没有符合条件的干员')}</p></div>`;
  // ★ 2026-11-26（第 87 轮·干员调配移植）：**双类名并存**，不动原有类名。
  //   项目里同时加载着两套官方样式：
  //     · official-pages.css              (:84, 387 行) —— 按 --p（1280 基准）写，配合原有 .lo-op 类名，一直生效；
  //     · regulation-dispatch20261110.css (:78, 1230 行) —— 原版样式表本体，按 --dispatch-u 写，但需原版类名。
  //   原版规则前缀是 `.lo.material-allocation.regulation-dispatch20261110[data-dispatch-tab="loadout"] .material-tier`
  //   = 特异度 (0,4,0)，压过 official-pages 的 `.lo .lo-tgrid` (0,2,0)。
  //   所以只**追加**原版类名让 1230 行原版 CSS 生效；原有 lo-* 类名一律保留，
  //   test/ui/loadout-*.test.js 里 91 条按这些类名写的断言因此不用改。
  // data-quick 是原版 regulation-dispatch20261110.css 的卡内布局开关，取值 browse / skills / mods / growth
  // （已 grep 参考实现 css/reference-ui.css:115-118 与 regulation-dispatch20261110.css:137-148 核实，
  //  没有 loadout 这个值 —— 别再自己编）。浏览态是 browse：模组槽隐藏、技能槽停在左侧 296u；
  // 项目里 quick 打开时进入对应的 skills / mods 选择态，走原版同一套枚举。
  const quickMode = quick === 'skill' ? 'skills' : quick === 'module' ? 'mods' : quick === 'cult' ? 'growth' : 'browse';
  /**
   * ★ 2026-11-28: `official-pages.css` 的两条单行分组规则原来用
   *   `.material-tier:has(> .material-tier__cards > .lo-card-slot:only-child)` / `…__cards:has(> .lo-card-slot:only-child)`
   * 判断「这个分组只有一张卡」，`test/client-static.test.js:1384` 禁用 `:has()`（Firefox ESR 115 /
   * Safari < 15.4 解析错误），改成在这里算出来、拼成显式类。
   *
   * 等价依据：`.material-tier__cards` 的直接子节点**只有两处来源** —— 本函数下面的
   * `itemsOf(g).map(DeckCard)`（每张卡一个 `div.lo-op.lo-card-slot`，见 :354-355）与
   * `!filtered ? DiyDeckCard : null`（一个 `button.lo-op.lo-op--diy`，不是 `.lo-card-slot`）。
   * 所以「恰好一个 `.lo-card-slot`」⇔ `itemsOf(g).length === 1 && !hasDiyCard`。
   * 另外 `dispatchGroups`（ui/regulationDispatch20261110.js:34-50）只产出非空分组，
   * `groups` 在 :472-473 也被过滤过，因此不会出现空分组 —— 计数可以直接取值。
   */
  const oneSlotGroup = (g) => itemsOf(g).length === 1 && !(!filtered && diySlots.some((s) => s.tier === g.tier));
  return html`<div class=${cx('lo-deck', drawer && 'has-drawer', quick && 'is-quick')} ref=${deckRef} data-quick=${quickMode} onScroll=${onScroll} onWheel=${onWheel} ...${dragScroll}
      role="list" aria-label=${t('干员列表')} data-testid="loadout-deck">
    ${groups.map((g) => html`<section key=${g.id ?? g.tier} class=${cx('lo-tgroup', 'material-tier', g.tier && `lo-tgroup--t${g.tier}`, oneSlotGroup(g) && 'is-one-slot')} data-tier=${g.tier} data-bond=${g.bond || null}>
      ${g.tier ? html`<${TierMark} m=${m} tier=${g.tier} count=${itemsOf(g).length} />`
        : html`<div class="lo-tgroup__bond material-tier__rail"><${Img} src=${bondIconUrl(m, g.bond)} class="dispatch-group-bond" alt=${g.name || ''} /><span>${g.name || ''}</span></div>`}
      <div class=${cx('lo-tgrid', 'material-tier__cards', oneSlotGroup(g) && 'is-one-slot')}>
        ${itemsOf(g).map((c) => html`<${MemoDeckCard} key=${c.chessId} m=${m} chess=${c} golden=${c.goldenId ? getChess(c.goldenId) : null}
          entries=${st.entries} ops=${st.ops} selected=${c.chessId === selId} quick=${quick} onPick=${onPick} onChange=${onChange} onOps=${onOps}
          notOwned=${(st.notOwned || []).includes(c.chessId)} />`)}
        ${!filtered ? html`<${DiyDeckCard} m=${m} tier=${g.tier} slots=${diySlots} picks=${diyPicks} onOpen=${onDiy} />` : null}
      </div>
    </section>`)}
  </div>`;
}

/**
 * The deck's bottom bar: 干员 / 道具 (the deck's two tabs), 确认配置 while 快速配置 is on, and — while this match's
 * loadout is locked (`locked`: the full notice, its title) — a 「本局已锁定 · 下一局生效」 chip: the bar is the one
 * strip every width and 快速配置 keep on screen (the top bar's note is cut short or hidden on narrow screens).
 *
 * ★ 2026-11-20（第 8 轮·用户第 1 条③）：底部那排「等级分阶」按钮（I 1阶 … VI 6阶）已**整块移除**。
 *   它是用户说的「原来已经删掉的旧等级分阶 UI 又出现在面板底部」。
 *   依据：离线演示版里 lo-bbar / lo-tmark / lo--deck 全部零命中 —— 这套阶位栏是工作区独有的偏离，
 *   删它即向「离线版是唯一 UI 标准」靠拢。
 *   保留的部分是**功能**不是等级 UI：干员 / 道具 切换、本局已锁定提示、快速配置的确认按钮 ——
 *   删掉会让用户失去入口，违反「不得删除功能」。
 *   counts / active / onJump / diyOpen 四个 prop 因此不再被读取，调用点已同步去掉。
 */
// ★ 2026-11-21（第 9 轮·项 2④）：`DeckBar` 组件已整块删除。
//   它渲染的 `.lo-bbar` 底栏在离线演示版里零命中（用户：「底部多出来了一条专门用于干员道具切换的底栏，
//   请将这条多余底栏彻底删除」）。它的三项功能都已迁到 header 的 `.lo-top__actions` 里，不是删除功能：
//     · 本局已锁定 chip → `.lo-top__lock`
//     · 快速配置的确认    → `.lo-confirm`
//   ★ 第 12 轮 F1 再删一层：当时迁到 `.lo-top__seg` 的「干员 / 道具」切页也已删除 —— 离线版
//     对 deckTab / lo-top__seg 零命中，它本身就是工作区独有的多余入口；道具的真正入口是
//     `lo-tab` → setTab('items')。deckTab 状态与 ItemCodex 分支保留（只删视觉入口，不删业务）。

/** The equipment of the codex: this game's shop items (data/items.json), base forms, by tier then shop order. */
export function codexItems(items) {
  return Object.values(items || {})
    .filter((x) => x && !x.isGolden && x.itemType === 'EQUIP' && !x.hideInShop)
    .sort((a, b) => (a.tier ?? 0) - (b.tier ?? 0) || (a.shopSortId ?? 0) - (b.shopSortId ?? 0));
}

/** 道具: the equipment codex — a tile per item (icon, tier, name, base effect), grouped by tier; a tile opens ItemDetail. */
function ItemCodex({ m, items, deckRef, onOpen, onTier }) {
  const groups = TIERS.map((tier) => ({ tier, items: items.filter((x) => x.tier === tier) })).filter((g) => g.items.length);
  const raf = useRef(0);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const dragScroll = useDragScroll();
  const onScroll = (e) => {
    const el = e.currentTarget;
    cancelAnimationFrame(raf.current);
    raf.current = requestAnimationFrame(() => {
      const elR = toLogicalRect(el); if (!elR) return;
      const left = elR.left + 24;
      let cur = groups[0]?.tier || 1;
      for (const sec of el.querySelectorAll('.lo-tgroup')) { const r = toLogicalRect(sec); if (r && r.left <= left) cur = Number(sec.dataset.tier); }
      onTier(cur);
    });
  };
  const onWheel = (e) => {
    if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    e.currentTarget.scrollLeft += toLogicalDelta(e.deltaY);
    e.preventDefault();
  };
  if (!items.length) return html`<div class="lo-deck lo-deck--empty" ref=${deckRef}><p class="lo-empty t-dim">${t('装备数据载入中…')}</p></div>`;
  let n = -1;
  return html`<div class="lo-deck lo-deck--items" ref=${deckRef} onScroll=${onScroll} onWheel=${onWheel} ...${dragScroll} role="list" aria-label=${t('装备一览')}>
    ${groups.map((g) => html`<section key=${g.tier} class=${cx('lo-tgroup', `lo-tgroup--t${g.tier}`)} data-tier=${g.tier}>
      <${TierMark} m=${m} tier=${g.tier} count=${g.items.length} />
      <div class="lo-igrid">${g.items.map((it) => { n += 1; const idx = n; return html`<button key=${it.id} type="button" role="listitem" class="lo-item" data-item=${it.id} onClick=${() => onOpen(idx)}>
        <span class="lo-item__icon"><${Img} src=${itemIconUrl(m, it)} fallback=${html`<${Icon} name="book" />`} /></span>
        <span class="lo-item__body">
          <span class="lo-item__head"><${TierChip} tier=${it.tier} size="sm" /><b class="lo-item__name">${it.name}</b></span>
          <${RichText} class="lo-item__desc" text=${it.descRaw || it.desc || ''} />
        </span>
        ${it.shopExcluded ? html`<span class="lo-item__tag">${t('特殊获取')}</span>` : null}
        <span class="lo-item__zoom" aria-hidden="true"><${Icon} name="search" /></span>
      </button>`; })}</div>
    </section>`)}
  </div>`;
}

/** One item, base and advanced (the merged golden form), its flavour text and price; ‹ / › browse the codex. */
function ItemDetail({ m, items, index, all, onIndex, onClose }) {
  const it = items[index];
  if (!it) return null;
  const adv = it.goldenId ? all?.[it.goldenId] : null;
  const same = adv && (adv.descRaw || adv.desc) === (it.descRaw || it.desc);
  const go = (d) => onIndex((index + d + items.length) % items.length);
  return html`<div class="lo-idetail" role="dialog" aria-modal="true" aria-label=${it.name} onMouseDown=${(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <button type="button" class="lo-idetail__nav is-prev" onClick=${() => go(-1)} aria-label=${t('上一件')}><${Icon} name="chevronLeft" /></button>
    <div class="lo-idetail__box">
      <button type="button" class="lo-idetail__close" onClick=${onClose} aria-label=${t('关闭')}><${Icon} name="close" /></button>
      <header class="lo-idetail__head"><${TierChip} tier=${it.tier} size="md" /><h3>${it.name}</h3>
        <span class="lo-idetail__price">${t('售价')} <b class="num">${it.price ?? '—'}</b></span>
        ${it.shopExcluded ? html`<span class="lo-item__tag">${t('特殊获取')}</span>` : null}</header>
      <div class="lo-idetail__main">
        <span class="lo-idetail__icon"><${Img} src=${itemIconUrl(m, it)} fallback=${html`<${Icon} name="book" />`} /></span>
        <div class="lo-idetail__text">
          <span class="lo-idetail__chip">${same ? t('基础 & 进阶效果') : t('基础效果')}</span>
          <${RichText} as="p" class="lo-idetail__eff" text=${it.descRaw || it.desc || ''} />
          ${adv && !same ? html`<span class="lo-idetail__chip is-adv">${t('进阶效果')}</span>
            <${RichText} as="p" class="lo-idetail__eff" text=${adv.descRaw || adv.desc || ''} />` : null}
          ${it.flavor ? html`<p class="lo-idetail__flavor">${it.flavor}</p>` : null}
        </div>
      </div>
      <footer class="lo-idetail__foot num">${index + 1} / ${items.length}</footer>
    </div>
    <button type="button" class="lo-idetail__nav is-next" onClick=${() => go(1)} aria-label=${t('下一件')}><${Icon} name="chevronRight" /></button>
  </div>`;
}

/**
 * The ⓘ sheet: how the card view works (msgids, translated where shown). Titled 「卡片视图说明」: these are the remake's
 * own tips, so they do not borrow 调度手册, the name of the official tutorial chapter (玩法说明 → 调度手册, ui/guide.js).
 */
const DECK_HELP = Object.freeze([
  [N_('卡片视图'), N_('干员按阶级横向排列；点干员卡在左侧打开详情（与列表视图相同）。←/→ 切换干员，Esc 逐层收起。')],
  [N_('快速配置'), N_('在每张卡旁直接切换技能、模组，或潜能·练度；改动即时保存，点「确认配置」收起。')],
  [N_('干员持有'), N_('标记未持有的干员，开局时由官方替补干员上场；局外设置，下一局生效。')],
  [N_('甄选干员'), N_('5阶、6阶末尾的卡片即自选编队：持有的 6★ 干员或原型干员，只进入你自己的商店。')],
  [N_('筛选与导入导出'), N_('「筛选」按阶级、职业、盟约、名字查找，或切换回列表视图；「更多」里导出 / 导入调配、全部恢复默认。')],
]);
export function DeckHelp({ onClose }) {
  return html`<${Modal} open=${true} onClose=${onClose} title=${t('卡片视图说明')} micro="CARD VIEW"
      actions=${html`<${Button} variant="primary" onClick=${onClose}>${t('知道了')}<//>`}>
    <dl class="lo-help">${DECK_HELP.map(([k, v]) => html`<${Fragment} key=${k}><dt>${t(k)}</dt><dd>${t(v)}</dd><//>`)}</dl>
  <//>`;
}


// Art for mounted slots can start immediately. The observer bounds the number of requests.
function RosterArt({ src, original, alternate, glyph }) {
  const [failed, setFailed] = useState(null);
  if (!src) return glyph;
  if (failed === src) {
    const backup = alternate !== original ? html`<${Img} src=${alternate} fallback=${glyph} />` : glyph;
    return original !== src ? html`<${Img} src=${original} fallback=${backup} />` : backup;
  }
  return html`<img src=${src} decoding="async" alt="" draggable=${false} onError=${() => setFailed(src)} />`;
}

const CachedRosterRow = memo(props => {
  const options = useMemo(() => chessOptions(props.chess, props.golden), [props.chess, props.golden]);
  return RosterRow({ ...props, options });
}, (a, b) =>
  ['m', 'chess', 'golden', 'selected', 'onPick', 'onChange', 'onOps', 'level', 'notOwned', 'quickMode', 'skinId', 'thumbnails', 'localArt', 'fullSkillColumn'].every(k => a[k] === b[k])
  && a.entries?.[a.chess.chessId] === b.entries?.[b.chess.chessId]
  && a.ops?.[a.chess.charId] === b.ops?.[b.chess.charId]);

const RosterSlot = memo(function RosterSlot({ rootRef, ...props }) {
  const ref = useRef(null), visible = useViewportItem(ref, rootRef, '0px 120px');
  return html`<div class="lo-card-slot" data-chess=${props.chess.chessId} ref=${ref}>
    ${visible ? html`<${VisibleRosterRow} ...${props} />` : null}
  </div>`;
});

function VisibleRosterRow(props) {
  const charId = skinCharId(props.chess, props.golden);
  const skinId = useStore(s => s[SKINS_KEY]?.[charId], Object.is, skinsStore);
  const resolved = skinId ? chosenSkin(charId) || selectedSkin(charId) : null;
  return html`<${RosterRow} ...${props} skinId=${resolved} options=${chessOptions(props.chess, props.golden)} />`;
}

function LoadoutPreset({ onClose }) {
  const pub = useStore(s => s.match?.public || null);
  return html`<${PresetPanel} open=${true} onClose=${onClose} pub=${pub} />`;
}

// ---- detail --------------------------------------------------------------------------------------------------------------

/** The same attribute records and rich-text renderer as the in-match card, including literal trigger markers. */
export function LoadoutGarrisons({ chess, m }) {
  const records = (chess?.garrisonIds || []).map((id) => data.lookup('garrisons', id)).filter(g => g && !g.internalTraitPart);
  return records.length ? html`<section class="lo-garrisons" data-variant=${chess.isGolden ? 'elite' : 'normal'}>
    ${records.map((garrison) => html`<${GarrisonBlock} key=${garrison.garrisonId} garrison=${garrison} m=${m} />`)}
  </section>` : null;
}

function SkillOption({ m, opt, on, level, onPick }) {
  const rec = level === 'elite' ? opt.elite || opt.normal : opt.normal || opt.elite;
  const tags = skillTags(rec);
  return html`<button type="button" role="radio" aria-checked=${on ? 'true' : 'false'} class=${cx('lo-skill', on && 'is-on')}
      data-skill=${opt.index} onClick=${() => onPick(opt.index)}>
    ${on ? html`<span class="lo-skill__deco" aria-hidden="true"><${Img} src=${localAsset('ui/outer', 'skill_select_deco')} fallback=${html`<i></i>`} /></span>` : null}
    <${SkillIcon} m=${m} rec=${rec} index=${opt.index} on=${on} size="md" />
    <span class="lo-skill__body">
      <span class="lo-skill__head">
        <span class="lo-skill__slot num">${skillLabel(opt.index)}</span>
        <b class="lo-skill__name">${rec?.name || t('未知技能')}</b>
        ${opt.isDefault ? html`<span class="lo-badge lo-badge--def">${t('默认')}</span>` : null}
        ${on ? html`<span class="lo-badge lo-badge--on"><${Icon} name="check" />${t('已装备')}</span>` : null}
      </span>
      <span class="lo-skill__tags">
        <span class=${cx('lo-sp', `lo-sp--${tags.spKind}`)}>${tags.sp}</span>
        ${tags.init != null ? html`<span class="lo-tag">${t('初始')} <b class="num">${tags.init}</b></span>` : null}
        ${tags.cost != null ? html`<span class="lo-tag">${t('消耗')} <b class="num">${tags.cost}</b></span>` : null}
        ${tags.duration ? html`<span class="lo-tag">${t('持续')} <b class="num">${tags.duration}</b></span>` : null}
        ${tags.charges ? html`<span class="lo-tag">${t('充能')} <b class="num">${tags.charges}</b></span>` : null}
      </span>
      <${RichText} as="span" class="lo-skill__desc" text=${rec?.descRaw || rec?.desc || ''} />
    </span>
  </button>`;
}

/**
 * The chosen module's card: its stat bonus, the 特性 it fights with, its talent changes — read at the operator's 潜能
 * (`potential`, 0.2.2: the elite composed at it first, shared/potential.js atPotential, as 局内数值 and the battle do; the
 * data record is the full-potential one — 余's 闲云隐市 「生命上限2%（+0.5%）」 is 「1.5%」 at 潜能1). null = full potential.
 * @param {{ m: any, golden: any, opt: { id: string, rec: any, isDefault?: boolean }, potential?: number|null }} props
 */

/** The name of a chess's 补位 stand-in (data/backups.json), or null. */
const standInName = (chess) => data.get('backups')?.units?.[chess?.backup?.charId]?.name ?? null;


function Detail({ m, chess, golden, entries, ops = {}, onChange, onOps, onReset, locked, level = 'normal', onLevel, notOwned = false }) {
  const [statLevel, setStatLevel] = useState('elite'); // 局内数值: the 精锐 shows the chosen module's effect
  const setLevel = onLevel;
  const bodyRef = useRef(null);
  /* 第 101 轮：v024 详情面板没有标签栏，负责标签栏的那份 state 随之移除（原先驱动四段的显隐与滚动重置）。 */
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [chess?.chessId, level]);
  if (!chess) return html`<aside class="lo-detail lo-detail--empty"><p class="t-dim">${t('没有符合条件的干员')}</p></aside>`;
  const opt = chessOptions(chess, golden);
  const choice = effectiveChoice(entries, chess, golden);
  const cv = cultivationView(chess.charId, ops);
  const changed = choice.changed || cv.changed;
  const modOpt = opt.moduleOptions.find((x) => x.id === choice.module) || null;
  const lv = (c) => c?.status?.skillLevel ?? '—';
  return html`<aside class="lo-detail" aria-label=${t('{name} 调配', { name: chess.name })}>
    <div class="lo-dhead">
      <div class=${cx('lo-dhead__art', `lo-dhead__art--t${chess.tier}`)}>
        <${DetailArt} m=${m} chess=${chess} golden=${golden} level=${level} />
      </div>
      <div class="lo-dhead__info">
        <div class="lo-dhead__chips"><${TierChip} tier=${chess.tier} size="md" />
          ${changed ? html`<span class="lo-badge lo-badge--changed">${t('已调整')}</span>` : html`<span class="lo-badge lo-badge--plain">${t('默认配置')}</span>`}</div>
        <h2 class="lo-dhead__name">${chess.name}</h2>
        <span class="lo-dhead__en">${chess.appellation || ''}</span>
        <span class="lo-dhead__class">
          <${Img} src=${profGlyphUrl(m, chess.profession)} class="lo-dhead__prof lo-profglyph" />${t(PROF_NAME[chess.profession] || '')}
          <i class="lo-sep"></i><${Img} src=${subProfIconUrl(m, chess)} class="lo-dhead__prof" />${chess.subProfessionName || ''}
        </span>
        <span class="lo-dhead__bonds">${(chess.bonds || []).map((b) => html`<span key=${b} class="lo-bond">
          <${Img} src=${bondIconUrl(m, b)} class="lo-bond__icon" fallback=${html`<i class="lo-bond__dot"></i>`} />${data.lookup('bonds', b)?.name || b}</span>`)}</span>
      </div>
      <${Button} variant="ghost" size="sm" icon="refresh" class="lo-dhead__reset" disabled=${!changed} onClick=${onReset}>${t('恢复默认')}<//>
    </div>
    ${/* ★ 2026-11-26（第 101 轮）：按 v024 改成**无标签单列**。v024 的 .lo-detail__body 是单段滚动，
         没有标签栏，七块按下列顺序平铺（实测 v024 outerHTML 顺序）：
           此干员语音 → 皮肤 → 潜能与练度 → 特质 → 技能 → 局内数值 → 模组。
          ★ 2026-11-26（第 104 轮·需求方指令）：皮肤移到「语音之下、潜能与练度之上」，
            原话「把皮肤调整放到语音调整下面，潜能调整上面」。这个顺序同时**恢复**了
            docs/SKINS.md:135 的既有规范「潜能与练度 immediately follows 皮肤」—— 第 101 轮
            把皮肤排到末位时违反了它，test/ui/skin-picker.test.js 因此一直是红的，本轮回到绿。
         项目里这七块组件都已存在，且各自自带 lo-sec 外壳
         （ModuleSection=lo-sec--mod / SkinSection=lo-sec--skin / LoadoutStats=lo-sec--stats /
           CultivationSection=lo-sec--cult / LoadoutGarrisons=lo-garrisons），所以直接平铺，不再包一层外壳。
         数据绑定全部沿用项目现有 store 与 handler，没有造任何静态数据。 */ null}
    <div class="lo-detail__body" ref=${bodyRef}>
      <${OperatorVoice} charId=${chess.assets?.voice || chess.charId} />
      <${SkinSection} key=${chess.charId} charId=${chess.charId} />
      <${CultivationSection} charId=${chess.charId} ops=${ops} onSet=${onOps} standIn=${notOwned} />
      <${LoadoutGarrisons} chess=${level === 'elite' && golden ? golden : chess} m=${m} />
      ${html`
      <section class="lo-sec">
        <header class="lo-sec__head">
          <h3>${t('技能')}<${MicroLabel}>SKILL<//></h3>
          <div class="lo-seg" role="tablist" aria-label=${t('技能等级')}>
            <button type="button" role="tab" aria-selected=${level === 'normal' ? 'true' : 'false'} class=${cx(level === 'normal' && 'is-on')} onClick=${() => setLevel('normal')}>${t('普通')} <span class="num">Lv.${lv(chess)}</span></button>
            <button type="button" role="tab" aria-selected=${level === 'elite' ? 'true' : 'false'} class=${cx(level === 'elite' && 'is-on')} disabled=${!golden} onClick=${() => setLevel('elite')}>${t('精锐')} <span class="num">Lv.${lv(golden)}</span></button>
          </div>
        </header>
        <div class="lo-skills" role="radiogroup" aria-label=${t('选择技能')}>
          ${opt.skillOptions.map((s) => html`<${SkillOption} key=${s.index} m=${m} opt=${s} level=${level} on=${s.index === choice.skill}
            onPick=${(i) => onChange({ skill: i })} />`)}
        </div>
      </section>`}
      <${LoadoutStats} base=${chess} golden=${golden} entries=${entries} ops=${ops} level=${statLevel} onLevel=${setStatLevel} />
      ${golden ? html`<${ModuleSection} m=${m} golden=${golden} moduleOptions=${opt.moduleOptions}
        module=${choice.module} onPick=${(id) => onChange({ module: id })} potential=${cv.potentialOn ? cv.potential : null} />` : null}
      ${notOwned ? html`<p class="lo-locknote lo-locknote--standin" data-testid="loadout-standin-note"><${Icon} name="info" />${standInName(chess) ? t('干员持有中标记为未持有：此棋子由替补干员 {name} 上场，技能与模组固定（补位干员技能不可更改）；这里的调配在改回「持有」后生效', { name: standInName(chess) })
        : t('干员持有中标记为未持有：此棋子由替补干员上场，技能与模组固定（补位干员技能不可更改）；这里的调配在改回「持有」后生效')}</p>` : null}
      ${locked ? html`<p class="lo-locknote"><${Icon} name="info" />${t('本局的调配已锁定，修改将在下一局生效')}</p>` : null}
    </div>
    ${null /* ★ 2026-11-21（第 9 轮·自纠错）：这一行必须保留。上一轮删 DeckBar 时，把 DetailImpl 结尾的 modslot 一起删掉了 —— 它是扩展/Mod 的挂载点；shared/modSurface.js 与 ui/extensions.js:97 的宿主枚举里有 screen.loadout.detail，而 test/modClientHosts.test.js 断言「枚举里的每个宿主都必须有人真的渲染它」。删掉它 = 所有挂在干员详情上的扩展永久失效。已恢复。 */}
    ${html`<div class="modslot" data-mod-slot="screen.loadout.detail"></div>`}
  </aside>`;
}

/** 干员详情：一个具名引擎组件（`MOD_COMPONENT_IDS`），包可以包它一层或整段换掉（DESIGN §34.19）。 */
export const DetailWrapped = modComponent('loadout.detail', Detail);

export function DeckDetail({ m, chess, golden, entries, ops = {}, onChange, onOps, onReset, level = 'normal', onLevel, notOwned = false, onClose }) {
  const [tab, setTab] = useState('skill');
  const bodyRef = useRef(null);
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0; }, [chess?.chessId, tab]);
  if (!chess) return null;
  const opt = chessOptions(chess, golden);
  const choice = effectiveChoice(entries, chess, golden);
  const cv = cultivationView(chess.charId, ops);
  const elite = level === 'elite' && !!golden;
  const pv = statsPreview(chess, golden, entries, elite ? 'elite' : 'normal', (id) => data.lookup('chess', id), ops);
  const standIn = standInName(chess);
  return DeckPanelView({ m, chess, golden, pv, level: elite ? 'elite' : 'normal', onLevel, tab, onTab: setTab, bodyRef, onClose,
    skillOptions: opt.skillOptions, skill: choice.skill, onSkill: (i) => onChange({ skill: i }),
    moduleOptions: opt.moduleOptions, module: choice.module, onModule: (id) => onChange({ module: id }), potential: cv.potentialOn ? cv.potential : null,
    changed: choice.changed || cv.changed, onReset,
    cultivation: html`<${CultivationSection} charId=${chess.charId} ops=${ops} onSet=${onOps} standIn=${notOwned} />`,
    notes: notOwned ? html`<p class="lo-locknote lo-locknote--standin" data-testid="loadout-standin-note"><${Icon} name="info" />${standIn ? t('干员持有中标记为未持有：此棋子由替补干员 {name} 上场，技能与模组固定（补位干员技能不可更改）；这里的调配在改回「持有」后生效', { name: standIn })
      : t('干员持有中标记为未持有：此棋子由替补干员上场，技能与模组固定（补位干员技能不可更改）；这里的调配在改回「持有」后生效')}</p>` : null });
}

function DetailArt({ m, chess, golden, level }) {
  const charId = skinCharId(chess, golden);
  const savedSkin = useStore(s => s[SKINS_KEY]?.[charId], Object.is, skinsStore);
  const skin = savedSkin ? chosenSkin(charId) || selectedSkin(charId) : null;
  const elite = level === 'elite';
  const fallback = loadoutIllustrationUrl(m, charId, skin, { elite }) || chessPortraitUrl(m, golden || chess);
  const src = loadoutIllustrationUrl(m, charId, skin, { elite, local: data.get('local') }) || fallback;
  const thumb = html`<${UnitThumb} kind="chess" id=${chess.chessId} size="lg" />`;
  return html`<${Img} src=${src} fallback=${src !== fallback ? html`<${Img} src=${fallback} fallback=${thumb} />` : thumb} />`;
}

// ---- filters -------------------------------------------------------------------------------------------------------------

function Filters({ m, filters, onFilters, bonds }) {
  const set = (patch) => onFilters({ ...filters, ...patch });
  return html`<div class="lo-filters">
    <div class="lo-frow">
      <div class="lo-chips" role="group" aria-label=${t('阶级')}>
        <button type="button" class=${cx('lo-chip', !filters.tier && 'is-on')} onClick=${() => set({ tier: null })}>${t('全部')}</button>
        ${[1, 2, 3, 4, 5, 6].map((tier) => html`<button key=${tier} type="button" class=${cx('lo-chip', 'lo-chip--tier', `lo-chip--t${tier}`, filters.tier === tier && 'is-on')}
          aria-pressed=${filters.tier === tier ? 'true' : 'false'} title=${t('{tier}阶', { tier })} onClick=${() => set({ tier: filters.tier === tier ? null : tier })}><span class="num">${ROMAN[tier]}</span></button>`)}
      </div>
      <${TextField} size="sm" icon="search" value=${filters.query} placeholder=${t('搜索干员 / 职业 / 盟约')} class="lo-search"
        onInput=${(v) => set({ query: String(v).slice(0, 24) })} />
    </div>
    <div class="lo-frow">
      <div class="lo-chips lo-chips--prof" role="group" aria-label=${t('职业')}>
        ${PROF_ORDER.map((p) => html`<button key=${p} type="button" class=${cx('lo-chip', 'lo-chip--prof', filters.prof === p && 'is-on')}
          aria-pressed=${filters.prof === p ? 'true' : 'false'} title=${t(PROF_NAME[p])} onClick=${() => set({ prof: filters.prof === p ? null : p })}>
          <${Img} src=${profGlyphUrl(m, p)} class="lo-chip__icon lo-profglyph" fallback=${html`<span>${t(PROF_NAME[p])[0]}</span>`} /><span class="lo-chip__lbl">${t(PROF_NAME[p])}</span></button>`)}
      </div>
      <label class="lo-select">
        <span class="lo-select__k">${t('盟约')}</span>
        <select value=${filters.bond || ''} onChange=${(e) => set({ bond: e.currentTarget.value || null })} aria-label=${t('按盟约筛选')}>
          <option value="">${t('全部盟约')}</option>
          ${bonds.map((b) => html`<option key=${b.bondId} value=${b.bondId}>${b.name}</option>`)}
        </select>
      </label>
      <button type="button" class=${cx('lo-toggle', filters.changedOnly && 'is-on')} aria-pressed=${filters.changedOnly ? 'true' : 'false'}
        onClick=${() => set({ changedOnly: !filters.changedOnly })}><i class="lo-toggle__box"><${Icon} name="check" /></i>${t('仅看已调整')}</button>
    </div>
  </div>`;
}

// ---- screen -------------------------------------------------------------------------------------------------------------

const SYNC_TEXT = {
  idle: ['', ''], pending: [N_('保存中…'), 'is-busy'], sending: [N_('同步中…'), 'is-busy'], synced: [N_('已同步'), 'is-ok'],
  locked: [N_('本局已锁定 · 下一局生效'), 'is-warn'], error: [N_('同步失败'), 'is-bad'],
};
/** The 干员持有 tab's status line: the setting never applies to a running match. */
const OWN_SYNC_TEXT = { ...SYNC_TEXT, locked: [N_('下一局生效'), 'is-warn'] };
/** The 自选编队 tab's status line (msgids, translated where shown): out of match, like 干员持有. */
const DIY_SYNC_TEXT = { ...OWN_SYNC_TEXT };

/**
 * The game-data files a tab cannot work without — its roster and its import's sanitiser: chess.json, plus backups.json
 * for 自选编队 (its slots and the picks' forms) — that did not load. useData counts a file that never arrived (a 404, a
 * blocked request, bad JSON: status 'missing') as settled like a loaded one, so the tab drew an empty roster and an
 * import sanitised every entry away (GitHub #173). Empty while the files load and once they have.
 * @param {string} tab 'loadout' | 'ownership' | 'diy'
 * @param {(name: string) => string} [status] the data store's status (data.status)
 * @returns {string[]} data file names
 */
export function missingGameData(tab, status = data.status) {
  return (tab === 'diy' ? ['chess', 'backups'] : ['chess']).filter((name) => status(name) === 'missing');
}

/**
 * Why an import of `kind` cannot run now, as its toast — the files still loading, or the game data missing — or null.
 * Either way nothing is applied: sanitised against absent data, the 干员持有 / 自选编队 imports stored an empty list over
 * the saved one (GitHub #173).
 * @param {string} kind the dialog's tab @param {boolean} ready the screen's files are settled
 * @param {(name: string) => string} [status]
 * @returns {{ text: string, tone: 'warn'|'error' } | null}
 */
export function importRefusal(kind, ready, status = data.status) {
  if (!ready) return { text: t('干员数据仍在载入，请稍候再导入'), tone: 'warn' };
  if (missingGameData(kind, status).length) return { text: t('导入失败：游戏数据没有载入，未做任何改动。请刷新页面；仍不行时，请检查广告拦截插件和网络'), tone: 'error' };
  return null;
}

/**
 * A loadout payload that carries `ops` (including empty `ops`) replaces 潜能 / 练度. 自选 operators are in that list
 * and only backups.json names them, so the refusal is the 自选编队 one: chess.json and backups.json both loaded.
 * Null when the payload has no `ops` (an older file leaves the current 练度 alone) or that data is ready (GitHub #538).
 * @param {Record<string, any> | null | undefined} ops
 * @param {boolean} ready
 * @param {(name: string) => string} [status]
 * @returns {{ text: string, tone: 'warn'|'error' } | null}
 */
export function loadoutOpsImportRefusal(ops, ready, status = data.status) {
  if (ops == null) return null;
  return importRefusal('diy', ready, status);
}

/** In place of a tab whose game data did not load (missingGameData): which files, and what to try (GitHub #173). */
export function DataMissing({ files }) {
  const urls = files.map((name) => `/data/${DATA_FILES[name] || `${name}.json`}`);
  return html`<div class="lo-loading lo-missing" role="alert" data-testid="loadout-data-missing">
    <${Icon} name="warn" />
    <b>${t('游戏数据没有载入')}</b>
    <p>${t('{files} 没有下载成功，这一页无法显示；已保存的设置不受影响。请刷新页面；仍不行时，请检查广告拦截插件和网络。', { files: urls })}</p>
  </div>`;
}

/** The overlay screen. */
function LoadoutScreen({ st, leaving }) {
  const ready = useData('chess', 'bonds', 'assets', 'local', 'backups', 'garrisons', 'effects', 'items');
  const phase = useStore((s) => s.match?.public?.phase || null);
  const inMatch = useStore((s) => !!s.room?.inMatch);
  // co-op briefing (INFO_CHECK, 25 s): the overlay covers the briefing's own countdown, so it shows the time left — the
  // match locks the loadout when it runs out (review fix: edits were silently only for the next match)
  const infoDeadline = useStore((s) => (s.match?.public?.phase === PHASE.INFO_CHECK ? s.match.public.deadline : 0));
  const tab = ['ownership', 'diy', 'items'].includes(st.tab) ? st.tab : 'loadout';
  const isRoster = tab === 'loadout' || tab === 'diy';
  const usesMaterializedArt = tab === 'ownership' || tab === 'diy';
  useStore(s => usesMaterializedArt ? s[SKINS_KEY] : null, Object.is, skinsStore);
  const m = usesMaterializedArt ? assetsFor() : data.get('assets');
  const localArt = data.get('local');
  const thumbnails = useLoadoutThumbnails(isRoster);
  const filters = isRoster ? st.filters : inactiveFilters;
  const relevantEntries = filters.changedOnly ? st.entries : null;
  const relevantOps = filters.changedOnly ? st.ops : null;
  const chessData = data.get('chess');
  const packsSig = data.packsSig();
  const contentId = data.contentId();
  const roster = useMemo(() => rosterOf(data.list('chess')), [ready, data.locale(), packsSig, chessData, contentId]); // (names follow a language switch)
  /*
   * 培养 tab (潜能 / 练度): does ANY loaded record carry a 潜能 chain (potBelow / potMin)? It is a property of the DATA, not
   * of the selected operator, and walking 266 records per render would be wasteful — so it is memoised on the data load.
   * This build's data carries no chain, and the panel says so instead of offering controls that do nothing.
   */
  const potentialSupported = useMemo(() => anyPotentialData(data.get('chess') || {}), [ready, chessData]);
  const bonds = useMemo(() => {
    const used = new Set(roster.flatMap((c) => c.bonds || []));
    return (data.list('bonds') || []).filter((b) => b && used.has(b.bondId))
      .sort((a, b) => (b.isCore ? 1 : 0) - (a.isCore ? 1 : 0) || (a.bondOrder ?? 0) - (b.bondOrder ?? 0) || String(a.name).localeCompare(String(b.name), 'zh'));
  }, [ready, roster]);
  const list = useMemo(() => filterRoster(roster, filters, relevantEntries, getChess, getBond, relevantOps, potentialEditable),
    [roster, filters, relevantEntries, relevantOps, bonds]);
  const [groupMode, setGroupMode] = useState(() => filters.bond ? 'bond' : 'tier');
  const groups = useMemo(() => dispatchGroups(list, bonds, groupMode), [list, bonds, groupMode]);
  const [filterOpen, setFilterOpen] = useState(false);
  // ★ 2026-11-20（第 8 轮·用户第 1 条①）：不再兜底选中第一名。
  //   原来这里回落到 list[0]，而 deck 抽屉的开关是 drawer = !!(selId && deck && !narrowDetail)，
  //   于是「一进干员调配就自动选中首位干员 + 自动弹出右侧详情」—— 用户明确不要这个行为。
  //   现在只认显式 st.sel（点卡片才写），无选择即 null：列表不选中任何行、详情不渲染。
  //   连带修掉一个真 bug：closeDrawer 原本 loadoutStore.set({sel:null}) 之后，
  //   这个兜底会立刻把 selId 又填成 list[0]，导致卡片视图下抽屉关不掉。
  //   selId 为 null 的每一处下游都已安全：recordsOf 有 selId 三元守卫（下一行），
  //   Detail 自带 !chess 空态、滚动 effect 的 querySelector 返回 null 后跳过。
  const selId = st.sel && roster.some((c) => c.chessId === st.sel) ? st.sel : null;
  const { base, golden } = selId ? recordsOf(selId, getChess) : { base: null, golden: null };
  const nChanged = useMemo(() => changedCount(st.entries, getChess, st.ops, roster, potentialEditable), [st.entries, st.ops, roster]);
  const rules = useStore((s) => s.room?.content?.rules ?? null);
  const seatReady = useStore((s) => !!s.match?.private?.ready);
  // prepLoadout 'prep': the panel stays editable in 休整期 until this seat presses 准备
  const prepOpen = phase === PHASE.PREP && ruleOption(rules, 'prepLoadout') === 'prep' && !seatReady;
  const locked = ((inMatch && phase && phase !== PHASE.INFO_CHECK && phase !== PHASE.LOBBY) && !prepOpen) || st.sync === 'locked';
  const gridRef = useRef(null);
  useHorizontalWheel(gridRef, ready + ':' + st.tab, true);
  useEffect(() => {
    if (gridRef.current) gridRef.current.scrollLeft = 0;
  }, [groupMode, filters.tier, filters.bond]);
  const changeGroup = (mode, value) => {
    if (mode === groupMode && value === undefined) return;
    setNarrowDetail(false);
    audio.sfx('tab');
    setGroupMode(mode);
    setFilters({ ...filters, tier: mode === 'tier' ? value ?? null : null, bond: mode === 'bond' ? value ?? null : null });
  };
  const fileRef = useRef(null);                            // hidden <input type=file> of the 导入 dialog
  const [narrowDetail, setNarrowDetail] = useState(false); // phones: the detail slides over the roster
  // the detail's 普通 / 精锐 skill toggle: one preview for its skills, its 特质 and the rows' skill details (display only)
  const [previewLevel, setPreviewLevel] = useState('normal');
  const [io, setIo] = useState(null);                      // 导出 / 导入 dialog: { mode, text } | null
  /**
   * 预设面板 (ui/presetPanel.js). 打开时每次重读一遍清单 —— 预设可能在另一个标签页里改过,
   * 而面板是模态的,不值得为它挂一个订阅。
   */
  const [presetOpen, setPresetOpen] = useState(false);
  const [nPresets, setNPresets] = useState(() => { try { return readPresets().length; } catch { return 0; } });
  useEffect(() => {
    if (!presetOpen) return undefined;
    let dead = false;
    const id = setInterval(() => {
      if (dead) return;
      try { setNPresets(readPresets().length); } catch { /* ignore */ }
    }, 800);
    return () => { dead = true; clearInterval(id); };
  }, [presetOpen]);
  useEffect(() => { if (!presetOpen) { try { setNPresets(readPresets().length); } catch { /* ignore */ } } }, [presetOpen]);

  const [quickMode, setQuickMode] = useState('browse');
  const lost = ready ? missingGameData(tab) : [];
  const diyOverlay = tab === 'diy' && ready && !lost.length;
  const ownRoster = useOwnershipRoster(ready);
  const nNotOwned = notOwnedCount(st.notOwned, ownRoster);
  // 自选编队 (0.2.0 DIY): the stored picks, those the server would keep (the kit list of the last welcome)
  const diyLegal = useMemo(() => ready ? sanitizeDiyPicks(st.diy, diyData(), st.diyKitted || []) : {},
    [ready, chessData, data.get('backups'), st.diy, st.diyKitted]);
  const legacyDiyCount = ready ? diyCount(diyLegal) : diyCount(st.diy);
  const diyRows = useMemo(() => {
    const d = diyData();
    const candidates = st.diyCandidates ?? Object.fromEntries(DIY_DRAFT_TIERS.map(tier => [
      tier, diySlotIds(d).filter(id => diySlot(id, d)?.tier === tier).map(id => st.diy[id]).filter(Boolean),
    ]));
    return normalizeDiyCandidates(candidates, d, st.diyKitted);
  }, [chessData, data.get('backups'), st.diyCandidates, st.diy, st.diyKitted]);
  const nDiy = ready && !missingGameData('diy').length ? diyRows[5].length + diyRows[6].length
    : st.diyCandidates ? st.diyCandidates[5].length + st.diyCandidates[6].length : legacyDiyCount;
  const clearDiy = async () => {
    if (!nDiy) return;
    const ok = await confirmDialog({ title: t('全部清空'), text: t('清空全部 {n} 个自选名额？', { n: nDiy }), okText: t('全部清空') });
    if (ok) setDiyCandidates({ 5: [], 6: [] });
  };
  const setTab = (tab) => {
    setFilterOpen(false);
    setNarrowDetail(false);
    setQuickMode('browse');
    loadoutStore.set({ tab });
  };
  const back = () => {
    if (tab === 'diy' || !isRoster) setTab('loadout');
    else if (narrowDetail) setNarrowDetail(false);
    else closeLoadout();
  };
  const toggleOwned = (id, owned) => setNotOwned(setOwned(loadoutStore.get().notOwned, id, owned));
  const ownAll = async () => {
    if (!nNotOwned) return;
    const ok = await confirmDialog({ title: t('全部持有'), text: t('将 {nNotOwned} 名未持有的干员恢复为持有（由本人上场）？', { nNotOwned }), okText: t('全部持有') });
    if (ok) setNotOwned([]);
  };
  // ★ 2026-11-17（用户第二条）：点已选中的同一名干员 = 收起详情，点别的干员 = 切换。
  //   原来无条件 setNarrowDetail(true)，再点同一张卡没有任何反应（用户报「详情关不掉」）。
  //   这里只切换 narrowDetail 显隐，不动 sel / 列表 / 滚动位置 ——
  //   所以「关闭详情后列表与滚动位置保持正常」是自然结果，不需要额外保存还原。
  /* ★ 2026-11-26（第 101 轮）：宽屏走右侧抽屉，窄屏才走全屏 lo-detail-wrap。
     旧版无条件 setNarrowDetail(true) ⇒ drawer = !!(selId && deck && !narrowDetail) 永远 false
     ⇒ 宽屏也渲染窄屏分支，抽屉永不出现、详情覆盖在卡片上方。
     断点与 loadout.css:596 的 @media (max-width:1000px) 同一个真相源。 */
  const NARROW_MQ = '(max-width: 1000px)';
  /* ★ 2026-11-26（第 104 轮·需求方指令）：点一次出详情面板，**再点同一张卡把面板收起来**。
     需求方原话：「当点击一次干员卡片后出现详情面板，再点一次该干员可以把面板收起来」。
     旧实现只在窄屏收（`same && narrowDetail`），宽屏 narrowDetail 恒为 false ⇒ 该分支永不成立，
     只是把 sel 重设成同一个值，drawer 仍然为真，面板收不起来 —— 这就是需求方看到的缺陷。
     改法：同一 id 直接把 sel 置 null，走的就是 closeDrawer() 那条既有路径（:1262）。
     宽屏 drawer = !!(selId && deck && !narrowDetail)、窄屏 lo-detail-wrap 都只看 selId / narrowDetail，
     所以一条分支同时覆盖宽窄屏，不新增 state。selId 另有 `st.sel && roster.some(...)` 的悬空守卫（:975）。
     依赖数组去掉了 narrowDetail —— 本分支已不再读它。 */
  const pick = useCallback((id) => {
    if (loadoutStore.get().sel === id) { loadoutStore.set({ sel: null }); return; }
    loadoutStore.set({ sel: id });
    setNarrowDetail(matchLogicalMedia(NARROW_MQ));
  }, []);
  /* 跨断点时把 narrowDetail 拉回当前宽度该有的值：宽屏自动落回抽屉态，窄屏落回全屏态。 */
  useEffect(() => {
    const mq = window.matchMedia(NARROW_MQ);
    const sync = () => setNarrowDetail(matchLogicalMedia(NARROW_MQ) && !!loadoutStore.get().sel);
    const offVp = subscribeViewportScale(sync);
    mq.addEventListener('change', sync);
    return () => { offVp(); mq.removeEventListener('change', sync); };
  }, []);
  // a row's quick choice (PR #301): the same setChoice / setEntries path; the row becomes the selection, a phone stays on the list
  const quickChange = useCallback((id, patch) => {
    const recs = recordsOf(id, key => data.lookup('chess', key));
    setEntries(setChoice(loadoutStore.get().entries, recs.base, recs.golden, patch));
    loadoutStore.set({ sel: id });
  }, []);
  const change = (patch) => { if (base) setEntries(setChoice(loadoutStore.get().entries, base, golden, patch)); };
  // 0.2.2: an operator's 潜能 / 练度 (by charId: its normal, elite and 自选 forms share them)
  const setOpsOf = useCallback((charId, patch) => setOpsMap(setOps(loadoutStore.get().ops, charId, patch)), []);
  const resetOne = () => {
    if (!base) return;
    setOpsMap(resetOps(loadoutStore.get().ops, base.charId));
    setEntries(resetChoice(loadoutStore.get().entries, base.chessId));
  };
  const resetAll = async () => {
    if (!nChanged) return;
    const ok = await confirmDialog({ title: t('全部恢复默认'), text: t('将 {nChanged} 名干员的技能、模组、潜能与练度恢复为默认配置？', { nChanged }), okText: t('恢复默认'), danger: true });
    if (!ok) return;
    // the roster's operators only: a 自选 pick's settings belong to the 自选编队 tab
    const rosterChars = new Set(roster.map((c) => c.charId));
    const keep = {};
    for (const [id, e] of Object.entries(loadoutStore.get().ops || {})) if (!rosterChars.has(id)) keep[id] = e;
    setOpsMap(keep);
    setEntries({});
  };

  // 导出 / 导入 the loadout (or, on the 干员持有 tab, the not-owned list) as the versioned payload (a downloaded file,
  // the clipboard, or the textarea); `io.kind` says which
  const ioText = io?.text ?? '';
  const ioOwn = io?.kind === 'ownership';
  const ioDiy = io?.kind === 'diy';
  const openExport = () => setIo(tab === 'ownership'
    ? { mode: 'export', kind: 'ownership', text: serializeOwnership(loadoutStore.get().notOwned) }
    : tab === 'diy' ? { mode: 'export', kind: 'diy', text: st.diyCandidates
      ? JSON.stringify({ kind: 'stronghold.diy.candidates', v: 1, candidates: diyRows }, null, 2)
      : serializeDiy(loadoutStore.get().diy) }
      : { mode: 'export', kind: 'loadout', text: serializeExport(loadoutStore.get().entries, { ops: loadoutStore.get().ops }) });
  const openImport = () => setIo({ mode: 'import', kind: tab, text: '' });
  const ioCopy = async () => {
    const ok = await copyText(ioText);
    toast(ok ? t('已复制到剪贴板') : t('复制失败，请在文本框中手动全选复制'), ok ? 'success' : 'warn');
  };
  const ioDownload = () => downloadText(exportFilename(new Date(), ioOwn ? 'ownership' : ioDiy ? 'diy' : 'loadout'), ioText);
  const ioPick = () => fileRef.current?.click();
  const ioFile = async (e) => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = ''; // picking the same file twice must fire again
    if (!f) return;
    // refuse a huge pick before reading it into memory (a real payload is a few KB)
    if (ioDiy && f.size > DIY_IMPORT_MAX_BYTES) { toast(t('文件过大，请选择「导出」下载的自选编队文件'), 'error'); return; }
    if (f.size > (ioOwn ? OWNERSHIP_IMPORT_MAX_BYTES : LOADOUT_IMPORT_MAX_BYTES)) { toast(ioOwn ? t('文件过大，请选择「导出」下载的干员持有文件') : t('文件过大，请选择「导出」下载的调配文件'), 'error'); return; }
    try { setIo({ ...io, mode: 'import', text: await readFileText(f) }); } catch { toast(t('读取文件失败'), 'error'); }
  };
  const ioApply = () => {
    // an import before chess.json is loaded, or when it never arrived, would sanitise every entry away — refuse instead
    // of wiping the loadout
    const refused = importRefusal(io.kind, ready);
    if (refused) { toast(refused.text, refused.tone); return; }
    if (ioDiy) {
      let file;
      try { file = ioText.length <= DIY_IMPORT_MAX_BYTES ? JSON.parse(ioText) : null; } catch { /* handled by the legacy parser */ }
      if (file?.kind === 'stronghold.diy.candidates') {
        const candidates = file.v === 1 ? parseDiyCandidates(file.candidates) : null;
        if (!candidates || [5, 6].some(tier => candidates[tier].length !== file.candidates[tier].length)) {
          toast(t('导入失败：{error}', { error: t('数据格式无效') }), 'error');
          return;
        }
        const legal = normalizeDiyCandidates(candidates, diyData(), loadoutStore.get().diyKitted);
        const applied = legal[5].length + legal[6].length;
        const dropped = candidates[5].length + candidates[6].length - applied;
        if (dropped && !applied) {
          toast(t('导入失败：{error}', { error: t('数据格式无效') }), 'warn');
          return;
        }
        setDiyCandidates(legal);
        setIo(null);
        toast(t('已导入 {n} 个自选名额', { n: applied }) + (dropped ? t('（另有 {n} 项不可用，未导入）', { n: dropped }) : ''), dropped ? 'warn' : 'success');
        return;
      }
      const r = parseDiyImport(ioText);
      if (!r.ok) { toast(t('导入失败：{error}', { error: t(r.error, r.params) }), 'error'); return; }
      const { applied, dropped } = applyDiyImport(r.picks, diyData(), loadoutStore.get().diyKitted || []);
      setDiyCandidates(null);
      setIo(null);
      toast(applied ? t('已导入 {n} 个自选名额', { n: applied }) + (dropped ? t('（另有 {n} 项不可用，未导入）', { n: dropped }) : '') : t('已导入：全部名额为空'), dropped ? 'warn' : 'success');
      return;
    }
    if (ioOwn) {
      const r = parseOwnershipImport(ioText);
      if (!r.ok) { toast(t('导入失败：{error}', { error: r.error }), 'error'); return; }
      const { applied, dropped } = applyOwnershipImport(r.notOwned, getChess);
      setIo(null);
      toast(applied ? (dropped ? t('已导入：{applied} 名干员未持有（另有 {dropped} 项无效，未导入）', { applied, dropped }) : t('已导入：{applied} 名干员未持有', { applied }))
        : t('已导入：全部持有'), dropped ? 'warn' : 'success');
      return;
    }
    const res = parseImport(ioText);
    if (!res.ok) { toast(t('导入失败：{error}', { error: res.error }), 'error'); return; }
    // ops replaces 潜能 / 练度, including 自选 operators that only backups.json names. Missing data used to drop
    // them and still save, clearing a 练度 the file did not mean to erase (GitHub #538).
    const opsRefused = loadoutOpsImportRefusal(res.ops, ready);
    if (opsRefused) { toast(opsRefused.text, opsRefused.tone); return; }
    // 0.2.2: a payload with `ops` replaces the 潜能 / 练度 too (an older export leaves them alone)
    const opIds = res.ops ? cultivationCharIds(data.get('chess'), data.get('backups')) : null;
    const r = applyLoadoutEntries(res.entries, getChess, res.ops ? { ops: res.ops, isOperator: (id) => opIds.has(id) } : {});
    const { applied, dropped } = r;
    const nOps = r.ops ?? 0;
    // nothing survived sanitising (unknown chess, or every choice already the default): keep the current loadout
    if (!applied && !nOps) { toast(t('导入失败：这份数据在当前版本没有可用的调配，未做任何改动'), 'error'); return; }
    setIo(null);
    toast(!applied ? t('已导入 {n} 名干员的潜能与练度', { n: nOps })
      : dropped ? t('已导入 {applied} 名干员（另有 {dropped} 项未导入）', { applied, dropped })
        : t('已导入 {applied} 名干员的调配', { applied }), dropped ? 'warn' : 'success');
  };

  // Use the rendered order for keyboard navigation, including the current filters.
  const listRef = useRef(list);
  listRef.current = list;
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.modal')) return; // a confirm dialog handles its own keys
      if (e.key === 'Escape' && document.querySelector('.diy-pick')) return; // the 自选 picker's Esc closes only the picker (diy.js)
      const typing = e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        const tools = document.querySelector('.dispatch-tools[open]');
        if (filterOpen) setFilterOpen(false);
        else if (tools) tools.open = false;
        else back();
        return;
      }
      if (typing) return;
      // (a row's quick choices: ←/→ stay with the focused group, PR #301)
      if (e.target?.closest?.('.lo-quick') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) return;
      const { tab: activeTab, sel } = loadoutStore.get();
      if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && activeTab === 'loadout') {
        const rows = listRef.current;
        if (!rows.length) return;
        const cur = Math.max(0, rows.findIndex(c => c.chessId === sel));
        const next = rows[(cur + (e.key === 'ArrowRight' ? 1 : -1) + rows.length) % rows.length];
        loadoutStore.set({ sel: next.chessId });
        e.preventDefault();
      }
      // swallow single-key game shortcuts (R / F / D / Space …) while the overlay is open
      if (e.key.length === 1 || e.key === ' ') { e.stopImmediatePropagation(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [filterOpen, narrowDetail, tab]);

  // keep the selected card in view
  useEffect(() => {
    // ★ 2026-11-20（第 8 轮）：selId 现在可以为 null（取消自动选中），
    //   此时 querySelector('[data-chess="null"]') 虽返回 null 不会崩，但显式早退还避免了
    //   「首次进入把列表滚到某处」—— 用户要求进入时不选中、列表停在自然位置。
    if (!selId) return;
    const el = gridRef.current?.querySelector(`[data-chess="${selId}"]`);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selId]);

  const [syncText, syncCls] = tab === 'ownership' ? OWN_SYNC_TEXT[st.ownSync] || OWN_SYNC_TEXT.idle
    : tab === 'diy' ? DIY_SYNC_TEXT[(st.diyCandidates ? st.diyCandidatesSync : st.diySync)] || DIY_SYNC_TEXT.idle : SYNC_TEXT[st.sync] || SYNC_TEXT.idle;
  const fromText = st.from === 'briefing' ? t('确认本局信息阶段结束前可调整本局配置') : t('开始模拟前可调整干员携带的技能与模组，以及潜能与练度；干员的局内等级不可调整');
  /*
   * 卡片视图（本 fork 默认）与列表视图共用这份状态：`view` 来自本机偏好（loadoutViewPref）。
   * 卡片视图下「本局已锁定」只在底部阶位栏说一次 —— 顶栏提示、同步条与抽屉详情都不重复，
   * 否则宽屏上同一句话出现三次（§35.18 的遗留）。
   */
  const view = loadoutViewPref();
  const deck = view === 'deck';
  const quick = quickMode === 'browse' ? null : quickMode;
  /* 卡片视图的阶位栏状态：decks tab（干员 / 道具）、当前停靠的阶位、点阶位后的滚动目标（seq 让连点同一阶位也能再滚一次）。 */
  const [deckTab, setDeckTab] = useState('ops');
  const [deckTier, setDeckTier] = useState(0);
  const [jumpTo, setJumpTo] = useState(null);
  const deckRef = useRef(null);
  const jumpTier = (tier) => { setDeckTier(tier); setJumpTo((j) => ({ tier, seq: (j?.seq || 0) + 1 })); };
  const [itemOpen, setItemOpen] = useState(null);
  /* 抽屉：宽屏点卡片在右侧开详情；窄屏走 lo-body 的 is-detail 全屏。 */
  const drawer = !!(selId && deck && !narrowDetail);
  /* 卡片视图的右侧抽屉：与窄屏的 Detail 同一份组件，只是关掉的是选择而不是列表。 */
  const closeDrawer = () => loadoutStore.set({ sel: null });
  const nFilters = ['tier', 'prof', 'bond', 'changedOnly'].filter((k) => !!st.filters?.[k]).length
    + (String(st.filters?.query || '').trim() ? 1 : 0);
  /* 自选编队 overlay：卡片视图里点「甄选干员」开的就是它（与标签页的 tab === 'diy' 同一层）。 */
  const openDiy = () => setTab('diy');
  /* 快速配置的确认：底部栏的「确认配置」回到普通浏览，改动此前已即时保存。 */
  const confirmQuick = () => setQuickMode('browse');
  const diySlots = ready ? diySlotList(diyData()) : [];
  // the 自选 tab's denominator is the data's slot count (二.8: it was a hardcoded /4 while the tab already rendered ten)
  const nDiySlots = ready ? diySlotList(diyData()).length : 0;
  const tierCounts = Object.fromEntries(TIERS.map((tier) => [tier, list.filter((c) => c.tier === tier).length
    + (filters.changedOnly ? 0 : diySlots.filter((s) => s.tier === tier).length)]));
  const diyOpen = Object.fromEntries(TIERS.map((tier) => [tier, diySlots.filter((s) => s.tier === tier && !diyLegal[s.slotId]).length]));
  const deckCounts = deckTab === 'items'
    ? Object.fromEntries(TIERS.map((tier) => [tier, codexItems(data.get('items')).filter((x) => x.tier === tier).length]))
    : tierCounts;
  const lockedText = t('本局的调配已锁定（确认本局信息后无法修改），修改将在下一局生效');
  const deckNote = quick === 'growth' ? t('潜能与练度按干员保存，普通、精锐形态与自选共用')
    : quick ? t('快速编辑：展示干员精锐形态的技能与模组，改动即时保存') : locked ? null : fromText;
  // 干员持有 is out of match: a running match keeps the list its seat had at its start
  const ownLocked = inMatch && !!phase && phase !== PHASE.LOBBY;
  const ownText = ownLocked ? t('干员持有是局外设置：本局按开局时的设置进行，修改将在下一局生效')
    : t('局外设置，下一局生效 · 联机时只影响你自己的棋子 · 默认全部持有');
  const topActions = html`
      ${tab === 'diy' ? html`<div class="lo-top__right">
        ${syncText ? html`<span class=${cx('lo-sync', syncCls)} role="status" data-testid="diy-sync">${t(syncText)}</span>` : null}
        <span class="lo-count">${t('已选')} <b class="num">${nDiy}</b><span class="num t-dim">/${nDiySlots}</span></span>
        <${Button} variant="ghost" size="sm" data-testid="diy-export" disabled=${!nDiy} onClick=${openExport} title=${t('导出自选编队（可复制或下载）')}>${t('导出')}<//>
        <${Button} variant="ghost" size="sm" data-testid="diy-import" disabled=${!ready} onClick=${openImport} title=${t('导入自选编队（粘贴或选择文件）')}>${t('导入')}<//>
        <${Button} variant="secondary" size="sm" icon="refresh" data-testid="diy-reset" disabled=${!nDiy} onClick=${clearDiy}>${t('全部清空')}<//>
      </div>` : tab === 'ownership' ? html`<div class="lo-top__right">
        ${syncText ? html`<span class=${cx('lo-sync', syncCls)} role="status" data-testid="ownership-sync">${t(syncText)}</span>` : null}
        <span class="lo-count">${t('未持有')} <b class="num">${nNotOwned}</b><span class="num t-dim">/${ownRoster.length}</span></span>
        <${Button} variant="ghost" size="sm" data-testid="ownership-export" disabled=${!nNotOwned} onClick=${openExport} title=${t('导出干员持有（可复制或下载）')}>${t('导出')}<//>
        <${Button} variant="ghost" size="sm" data-testid="ownership-import" disabled=${!ready} onClick=${openImport} title=${t('导入干员持有（粘贴或选择文件）')}>${t('导入')}<//>
        <${Button} variant="secondary" size="sm" icon="refresh" data-testid="ownership-reset" disabled=${!nNotOwned} onClick=${ownAll}>${t('全部持有')}<//>
      </div>` : html`<div class="lo-top__right">
        ${inMatch && hasDeadline(infoDeadline) ? html`<${Countdown} deadline=${infoDeadline} size="sm" gauge=${false} label=${t('调配截止')} class="lo-deadline" />` : null}
        ${deck && st.sync === 'locked' ? null
          : html`${syncText && st.sync !== 'locked' ? html`<span class=${cx('lo-sync', syncCls)} role="status">${t(syncText)}</span>` : null}`}
        <span class="lo-count">${t('已调整')} <b class="num">${nChanged}</b><span class="num t-dim">/${roster.length}</span></span>
        <${Button} variant="ghost" size="sm" data-testid="loadout-export" disabled=${!nChanged && !Object.keys(st.ops || {}).length} onClick=${openExport} title=${t('导出当前调配（可复制或下载）')}>${t('导出')}<//>
        <${Button} variant="ghost" size="sm" data-testid="loadout-import" disabled=${!ready} onClick=${openImport} title=${t('导入调配（粘贴或选择文件）')}>${t('导入')}<//>
        <${Button} variant="secondary" size="sm" icon="refresh" disabled=${!nChanged} onClick=${resetAll}>${t('全部恢复默认')}<//>
      </div>`}
  `;

  return html`<${Fragment}>
  <div class=${cx('lo', 'material-allocation', 'regulation-dispatch20261110', leaving && 'is-leaving')} data-dispatch-tab=${tab === 'diy' ? 'loadout' : tab} data-diy-overlay=${diyOverlay ? 'true' : null} role="dialog" aria-modal="true" aria-label=${t(diyOverlay ? '自选编队' : '物资调配处')}>
    <div class="lo__bg" aria-hidden="true"></div>
    <header class=${cx('lo-top', !isRoster && 'dispatch-subpage-bar')} inert=${diyOverlay ? true : undefined}>
      <div class="lo-top__left">
        <${Button} variant="ghost" size="md" icon="chevronLeft" class="lo-back" onClick=${back} aria-label=${t('返回')} title=${t('返回 (Esc)')}>${isRoster ? null : t('返回')}<//>
        ${isRoster ? html`
          <button type="button" class="dispatch-entry dispatch-entry--assist" onClick=${() => setTab('ownership')} title=${t('干员持有')}>
            <span>${t('选配助战')}</span><b>${nNotOwned}<small>/${ownRoster.length}</small></b>
          </button>
          <button type="button" class="dispatch-entry dispatch-entry--diy" onClick=${() => setTab('diy')}>
            <span>${t('自选编队')}</span><b>${nDiy}<small>/12</small></b>
          </button>` : null}
      </div>
      ${isRoster ? html`<details class="dispatch-tools" onToggle=${event => { if (!event.currentTarget.open) setQuickMode('browse'); }}>
        <summary title=${t('更多')} aria-label=${t('更多')}><span aria-hidden="true">···</span></summary>
        <div class="dispatch-tools__panel">
          <${Filters} m=${m} filters=${st.filters} bonds=${bonds} onFilters=${setFilters} />
          <div class="material-quick">${[['browse',N_('干员')],['skills',N_('技能')],['mods',N_('模组')],['growth',N_('潜能 / 练度')]].map(([id,label])=>html`<button key=${id} type="button" aria-pressed=${quickMode===id} onClick=${() => setQuickMode(id)}>${t(label)}</button>`)}</div>
          <div class="dispatch-tool-links">
            <button type="button" class="lo-tab" onClick=${() => setTab('items')}>${t('道具')}</button>
            <button type="button" class="lo-tab lo-tab--preset" data-testid="preset-open-tab" onClick=${() => setPresetOpen(true)}
              title=${t('预设：把当前的调配 / 持有 / 自选 / 皮肤 / 语音存成一套，随时一键切换')}>
              <${Icon} name="list" class="lo-top__icon" />${t('预设')}${nPresets ? html`<span class="lo-tab__n num">${nPresets}</span>` : null}</button>
            <${CodexButton} />
          </div>
          ${tab === 'diy' ? null : topActions}
        </div>
      </details>` : topActions}
      ${null/* ★ 2026-11-21（第 9 轮·项 2③）：删除顶部「开始模拟前…」提示。
        依据：离线版 public/ 对 `lo-top__note` 零命中 —— 这条提示是工作区独有的偏离。
        用户明确要求「彻底移除对应 UI，不只是通过 CSS 隐藏」⇒ 删渲染点，不是 display:none。 */}
      ${isRoster && inMatch && hasDeadline(infoDeadline) ? html`<div class="dispatch-live"><${Countdown} deadline=${infoDeadline} size="sm" gauge=${false} label=${t('调配截止')} class="lo-deadline" /></div>` : null}
      ${null/* ★ 2026-11-21（第 9 轮·项 2④）三个操作按钮同排：按盟约/按干员（DispatchFilter 自带的
        mode 切换）、干员/道具切页（原来在底部 lo-bbar 里）、以及快速配置的确认。
        用户要求「三个按钮处于同一行、大小一致、间距对齐统一、各自保留原点击功能」，
        因此把切页从底栏搬到这里，与 DispatchFilter 并列 —— 底栏整条删除，不留重复入口。 */}
      <div class="lo-top__actions">
        ${isRoster ? html`<${DispatchFilter} mode=${groupMode} current=${groupMode === 'tier' ? filters.tier : filters.bond}
          open=${filterOpen} onOpen=${setFilterOpen} onChange=${changeGroup} m=${m} bonds=${bonds} />` : null}
        ${null/* ★ 2026-11-21（第 12 轮·F1）：删除右上角「干员 / 道具」两个小按钮（.lo-top__seg）。
          依据：离线版 public/js/screens/loadout.js 对 deckTab / lo-top__seg **零命中** —— 这套切换是工作区独有的
          多余第二入口；离线版的「道具」只有一条路（lo-tab → setTab('items')，本文件仍在）。
          保留 deckTab 状态与 1320 行的 ItemCodex 分支：本轮只删「视觉入口」，不删道具数据、分类逻辑与业务代码。 */}
        ${deck && locked ? html`<span class="lo-top__lock" role="status" data-testid="loadout-deck-locked" title=${lockedText}><${Icon} name="info" /><span>${t('本局已锁定 · 下一局生效')}</span></span>` : null}
        ${deck && quick ? html`<button type="button" class="lo-confirm" data-testid="loadout-quick-done" onClick=${confirmQuick}><${Icon} name="check" />${t('确认配置')}</button>` : null}
      </div>
    </header>
    ${tab === 'diy' ? null
      : tab === 'ownership'
      ? html`<p class=${cx('lo-note', ownLocked && 'is-locked')}><${Icon} name="info" />${ownText}</p>`
      : html`<p class=${cx('lo-note', locked && 'is-locked')}><${Icon} name="info" />${locked ? lockedText : fromText}</p>`}
    ${!ready ? html`<div class="lo-loading"><${Spinner} size="sm" />${t('正在载入干员数据（打开页面后仅载入一次）…')}</div>`
      : lost.length ? html`<${DataMissing} files=${lost} />` : tab === 'items' ? html`<${MaterialItems} m=${m} />` : tab === 'ownership'
      ? html`<${OwnershipPanel} m=${m} roster=${ownRoster} notOwned=${st.notOwned} onToggle=${toggleOwned} />`
      : deck && tab === 'loadout' ? html`<main class="lo-deckwrap">
        ${deckTab === 'items'
          ? html`<${ItemCodex} m=${m} items=${codexItems(data.get('items'))} deckRef=${deckRef} onOpen=${setItemOpen} onTier=${setDeckTier} />`
          : html`<${DeckView} m=${m} list=${list} getChess=${getChess} st=${st} selId=${selId} quick=${quick} onPick=${pick} onChange=${quickChange} onOps=${setOpsOf}
              onDiy=${openDiy} diySlots=${diySlots} diyPicks=${diyLegal} deckRef=${deckRef} drawer=${drawer}
              onTier=${setDeckTier} filtered=${nFilters > 0} jumpTo=${jumpTo}
              groups=${groupMode === 'bond' ? groups : null} groupMode=${groupMode} />`}
        ${deckTab === 'ops' && drawer && base ? html`<div class="lo-drawer" data-testid="loadout-drawer">
          <${DeckDetail} key=${selId} m=${m} chess=${base} golden=${golden} entries=${st.entries} ops=${st.ops} onChange=${change} onOps=${setOpsOf}
            onReset=${resetOne} level=${golden ? previewLevel : 'normal'} onLevel=${setPreviewLevel}
            notOwned=${!!base && (st.notOwned || []).includes(base.chessId)} onClose=${closeDrawer} />
        </div>` : null}
      </main>
      ${null/* ★ 2026-11-21（第 9 轮·项 2④）：整条 `.lo-bbar` 底栏删除。
        依据：离线版 public/ 对 `lo-bbar` 零命中 —— 底栏是工作区独有的偏离。
        用户要求「干员道具切页按钮移到右上角与按盟约/按干员并排」+「底部多余底栏彻底删除」。
        ⇒ 切页按钮已移入 header 的 lo-top__right（见上方 seg 组），此处不再保留底栏。 */}`
      : html`<main class=${cx('lo-body', narrowDetail && 'is-detail')} data-quick=${quickMode} inert=${diyOverlay ? true : undefined}>
      <section class="lo-roster">
        <div class="lo-list" ref=${gridRef}>

          <div class="lo-list__rows" role="list" aria-label=${t('干员列表')}>
            ${list.length ? groups.map(group=>html`<section class="material-tier" key=${group.id} data-tier=${group.tier} data-bond=${group.bond}>
              <div class="material-tier__rail">${group.tier ? html`<img src=${dispatchSprite('shop_level_tag_' + group.tier)} alt=${t('{tier}阶', { tier: group.tier })} />`
                : html`<${Img} src=${bondIconUrl(m, group.bond)} class="dispatch-group-bond" alt=${group.name} />`}</div><div class="material-tier__cards">${group.list.map(c=>html`<${RosterSlot} key=${c.chessId} rootRef=${gridRef} fullSkillColumn=${true} m=${m} thumbnails=${thumbnails} localArt=${localArt} chess=${c} golden=${c.goldenId?getChess(c.goldenId):null} entries=${st.entries} ops=${st.ops} selected=${c.chessId===selId} onPick=${pick} onChange=${quickChange} onOps=${setOpsOf} level=${previewLevel} quickMode=${quickMode} notOwned=${(st.notOwned||[]).includes(c.chessId)}/>`)}</div></section>`) : html`<p class="lo-empty t-dim">${t('没有符合条件的干员')}</p>`}

          </div>
        </div>
      </section>
      ${narrowDetail ? html`<div class="lo-detail-wrap">
        <button type="button" class="lo-detail-back tapx" onClick=${() => setNarrowDetail(false)}><${Icon} name="chevronLeft" />${t('干员列表')}</button>
        <${DetailWrapped} key=${selId} m=${m} chess=${base} golden=${golden} entries=${st.entries} ops=${st.ops} onChange=${change} onOps=${setOpsOf} onReset=${resetOne} locked=${locked && !deck}
          level=${golden ? previewLevel : 'normal'} onLevel=${setPreviewLevel}
          notOwned=${!!base && (st.notOwned || []).includes(base.chessId)} />
      </div>` : null}
    </main>`}
    ${diyOverlay ? html`<${DiyCandidatesPanel} m=${m} rows=${diyRows} kitted=${st.diyKitted}
      onChange=${setDiyCandidates} onClose=${() => setTab('loadout')} ops=${st.ops} onOps=${setOpsOf} actions=${topActions} />` : null}
  </div>
  ${/* 预设面板:挂在屏幕根上,和 io 弹窗同级 —— 它自己是 Modal,不需要嵌进 .lo */ null}
  ${deck && itemOpen != null ? html`<${ItemDetail} m=${m} items=${codexItems(data.get('items'))} all=${data.get('items')}
    index=${itemOpen} onIndex=${setItemOpen} onClose=${() => setItemOpen(null)} />` : null}
  ${presetOpen ? html`<${LoadoutPreset} onClose=${() => setPresetOpen(false)} />` : null}
  ${io ? html`<${Modal} open=${true} onClose=${() => setIo(null)}
      title=${ioDiy ? (io.mode === 'export' ? t('导出自选编队') : t('导入自选编队'))
        : io.mode === 'export' ? (ioOwn ? t('导出干员持有') : t('导出干员调配')) : (ioOwn ? t('导入干员持有') : t('导入干员调配'))}
      micro=${ioOwn ? 'OPERATOR ROSTER' : ioDiy ? 'SELF-SELECT SQUAD' : 'OPERATOR LOADOUT'}
      actions=${io.mode === 'export'
        ? html`<${Button} variant="ghost" onClick=${() => setIo(null)}>${t('关闭')}<//>
            <${Button} variant="secondary" icon="copy" data-testid="loadout-io-copy" onClick=${ioCopy}>${t('复制')}<//>
            <${Button} variant="primary" data-testid="loadout-io-download" onClick=${ioDownload}>${t('下载文件')}<//>`
        : html`<${Button} variant="ghost" onClick=${() => setIo(null)}>${t('取消')}<//>
            <${Button} variant="secondary" data-testid="loadout-io-pick" onClick=${ioPick}>${t('选择文件')}<//>
            <${Button} variant="primary" icon="check" data-testid="loadout-io-apply" disabled=${!ioText.trim() || !ready} onClick=${ioApply}>${t('导入')}<//>`}>
      <p class="lo-io__hint">${ioDiy
        ? (io.mode === 'export'
          ? t('共 {n} 个自选名额已选择。复制或下载这份数据，即可在别的设备或浏览器上导入。', { n: nDiy })
          : t('把导出的自选编队数据粘贴到下方，或点「选择文件」。导入会覆盖当前的自选编队。'))
        : ioOwn
        ? (io.mode === 'export'
          ? html`${tParts('共 {n} 名干员未持有。复制或下载这份数据，即可在别的设备或浏览器上导入。', { n: html`<b class="num">${nNotOwned}</b>`, count: nNotOwned })}`
          : html`${tParts('把导出的干员持有数据粘贴到下方，或点「选择文件」。导入会{overwrite}当前的干员持有设置。', { overwrite: html`<strong>${t('覆盖')}</strong>` })}`)
        : io.mode === 'export'
          ? html`${tParts('共 {n} 名干员已调整。复制或下载这份数据，即可在别的设备或浏览器上导入。', { n: html`<b class="num">${nChanged}</b>`, count: nChanged })}`
          : html`${t('把导出的内容粘贴到下方，或点「选择文件」。')}${nChanged ? html`${tParts('导入会{overwrite}当前的 {nChanged} 名干员调配。', { overwrite: html`<strong>${t('覆盖')}</strong>`, nChanged })}` : null}`}</p>
      <textarea class="lo-io__text" data-testid="loadout-io-text" spellcheck=${false} readOnly=${io.mode === 'export'} value=${ioText}
        placeholder=${io.mode === 'export' ? '' : ioDiy ? t('在此粘贴导出的自选编队内容…') : ioOwn ? t('在此粘贴导出的干员持有内容…') : t('在此粘贴导出的调配内容…')}
        onInput=${(e) => setIo({ ...io, text: e.currentTarget.value })}></textarea>
      <input type="file" accept=".json,application/json,text/plain" class="lo-io__file" ref=${fileRef} onChange=${ioFile} />
    <//>` : null}
<//>`;
}

/**
 * Whether the overlay must close because its context moved on: opened from the briefing and the match left INFO_CHECK
 * (the strategy draft needs the player), or opened from the lobby / room and a match started (its briefing takes over).
 * @param {{ open: boolean, from: string|null }} st @param {string|null} phase @param {boolean} inMatch @param {boolean} wasInMatch
 * @param {boolean} [ready] this seat has pressed 准备 (closes a panel opened from prep)
 */
export function shouldAutoClose(st, phase, inMatch, wasInMatch, ready = false) {
  if (!st || !st.open) return false;
  if (st.from === 'briefing') return !!phase && phase !== PHASE.INFO_CHECK;
  if (st.from === 'prep') return phase !== PHASE.PREP || !!ready;
  return inMatch && !wasInMatch;
}

/** Mounted once (main.js): renders the overlay while open. */
export function LoadoutHost() {
  const st = useStore((s) => s, Object.is, loadoutStore);
  const phase = useStore((s) => s.match?.public?.phase || null);
  const inMatch = useStore((s) => !!s.room?.inMatch);
  const ready = useStore((s) => !!s.match?.private?.ready);
  const wasInMatch = useRef(inMatch);
  useEffect(() => {
    if (shouldAutoClose(st, phase, inMatch, wasInMatch.current, ready)) closeLoadout();
    wasInMatch.current = inMatch;
  }, [phase, inMatch, st.open, ready]);
  useEffect(() => {
    if (st.open) document.documentElement.classList.add('sp-loadout-open');
    else document.documentElement.classList.remove('sp-loadout-open');
  }, [st.open]);
  // ★ 2026-11-17（用户第三条）：退场动画。useLeaving 把「条件挂载」的浮层在关掉后多留 180ms，
  //   好让 .lo.is-leaving 的 lo-out 播完 —— 否则 st.open 一翻 false 就当场从 DOM 消失（硬切）。
  //   原来的写法是 `if (!st.open) return null`，这正是「只有进入没有退出」的来源。
  const { show, leaving } = useLeaving(st.open);
  if (!show) return null;
  return html`<${Portal}><${LoadoutScreen} st=${st} leaving=${leaving} /><//>`;
}

/**
 * The entry button's badge: the same number as the screen's 已调整 N (a stored entry of a chess the data no longer offers
 * never applies) once chess.json is loaded; before that the stored entries (the badge alone must not trigger the 1.6 MB
 * download). Review fix: it counted stale entries the screen does not. With `ops` (0.2.2) the operators whose 潜能 / 练度
 * differ count too (before chess.json: the stored entries plus the stored settings, an operator possibly twice).
 * @param {Record<string, any>} entries @param {((id: string) => any) | null} getChess null while chess.json is not loaded
 * @param {Record<string, any>|null} [ops] @param {any[]|null} [roster] rosterOf(…) of the loaded data
 */
export function badgeCount(entries, getChess, ops = null, roster = null) {
  return getChess ? changedCount(entries, getChess, ops, roster, potentialEditable) : Object.keys(entries || {}).length + Object.keys(ops || {}).length;
}

/**
 * Entry button (lobby / room / briefing).
 * @param {{ from: 'lobby'|'room'|'briefing'|'prep', size?: string, variant?: string, class?: string, label?: string }} props
 */
export function LoadoutButton({ from, size = 'md', variant = 'secondary', class: cls, label = t('干员调配') }) {
  useData('local'); // the official preset icon (re-render once the local-art manifest arrives)
  const entries = useStore((s) => s.entries, Object.is, loadoutStore);
  const ops = useStore((s) => s.ops, Object.is, loadoutStore);
  const notOwned = useStore((s) => s.notOwned, Object.is, loadoutStore);
  const diy = useStore((s) => s.diy, Object.is, loadoutStore);
  const chessReady = data.status('chess') === 'ready';
  const n = badgeCount(entries, chessReady ? (id) => data.lookup('chess', id) : null, ops, chessReady ? rosterOf(data.list('chess')) : null);
  // 0.2.0 补位: how many operators the player marked as not owned (the 干员持有 tab) — easy to forget between sessions
  const off = Array.isArray(notOwned) ? notOwned.length : 0;
  // 0.2.0 自选编队: how many DIY slots the player filled
  const nDiy = diyCount(diy);
  return html`<button type="button" class=${cx('btn', `btn--${variant}`, `btn--${size}`, 'lo-entry', cls)} data-testid="loadout-open"
      onPointerEnter=${prepareLoadoutThumbnails} onFocus=${prepareLoadoutThumbnails}
      onClick=${() => openLoadout(from)} title=${t('调整干员携带的技能与模组 · 干员持有')}>
    <${Img} src=${localAsset('ui/outer', 'operator_preset')} class="lo-entry__icon" fallback=${html`<${Icon} name="edit" class="btn__icon" />`} />
    <span class="btn__label">${label}</span>
    ${n ? html`<span class="lo-entry__n num" aria-label=${t('{n} 名干员已调整', { n })}>${n}</span>` : null}
    ${off ? html`<span class="lo-entry__own" aria-label=${t('{off} 名干员未持有，由替补干员上场', { off })} title=${t('{off} 名干员未持有（由替补干员上场）', { off })}>${t('替补')} <b class="num">${off}</b></span>` : null}
    ${nDiy ? html`<span class="lo-entry__own lo-entry__diy" aria-label=${t('{n} 个自选名额已选择', { n: nDiy })} title=${t('{n} 个自选名额已选择', { n: nDiy })}>${t('自选')} <b class="num">${nDiy}</b></span>` : null}
  </button>`;
}
