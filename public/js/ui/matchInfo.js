// Match info — the bonds and banned operators of a match (research 06 §4.1 "1/2 确认本局信息", research 01 A2 / 06
// addendum D), one implementation for every place that shows them, so they never drift:
//   * the INFO_CHECK briefing's right column (screens/briefing.js);
//   * the strategy draft's 本局信息 dialog (screens/bandDraft.js; GitHub issue #8 item 1 "选策略时没法返回查看禁用的干员和盟约":
//     players choose a strategy partly by the bonds and operators the match leaves them);
//   * the in-match 确认本局信息 screen the green magnifier opens (ui/enemyDrawer.js MatchInfoScreen, which renders
//     these same MatchBondRow / MatchLegend / BannedOperators blocks inside the briefing's two-column shell).
// matchInfoModel (pure) derives everything from m.public and the static data: the two kinds of greyed bonds
// (gameLogic disabledBondSets over config.modes[modeId].inactiveBondIds — the drawn set D "部分盟约所含干员阵容不完整",
// still activatable through other bonds' operators or items, and the mode's static inactive bonds "本局禁用", e.g.
// 标准模拟's 10), every bond in the briefing order (bondOrder, then identifier) split into 核心 / 附加, the banned
// operators (m.public bannedChess, known chess only) sorted by tier, the banned-member count per bond (gameLogic
// bannedPerBond) and — from the viewer's own m.private — its slotted 自选 pieces left out of the shop because all their
// bonds are off (gameLogic diyBannedPieces; 0.2.0). The blocks are hookless (unit-tested by calling them): the 核心盟约 /
// 附加盟约 rows of bond discs —
// greyed with the ✕, the red banned-member badge, the briefingBondTip tooltip — the legend and the 本局禁用干员 grid.
// MatchInfoDialog shows the same blocks and the caller's enemy information read-only in a components.js Modal
// (关闭, a tap outside or Esc close it) with a status line (the draft's turn and countdown stays in view).
// Styles: css/screens/briefing.css (.brief-*), css/screens/draft.css (.minfo-dlg).

import { createContext } from '../../vendor/preact.module.js';
import { useContext, useEffect } from '../../vendor/hooks.module.js';
import { html, Button, Icon, MicroLabel, BondDisc, Tooltip, Modal, doctorNo } from './components.js';
import { UnitThumb, BandIcon, PlayerAvatar, RichText, LpTower } from './gameComponents.js';
import { highlightBondRows } from './richText.js';
import { bannedPerBond, disabledBondSets, briefingBondTip, diyBannedPieces } from './gameLogic.js';
import { bondIconUrl, bandIconUrl } from './assetUrls.js';
import { NativeNode, NativeMatchHeightCanvas, useNativeUi, useNativeViewport } from './nativeAutocheUi.js';
import { data } from '../data.js';
import { t, dn } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** Scoped UI layout options for BriefingScreen without changing shared MatchBondRow/BannedOperators signatures. */
export const MatchInfoUiContext = createContext({ split: false });

/**
 * @typedef {{ sets: { drawn: Set<string>, off: Set<string> }, stateOf: (bondId: string) => 'off'|'drawn'|null,
 *   bonds: any[], core: any[], addon: any[], banned: string[], perBond: Map<string, number>,
 *   diyBanned: Array<{ slotId: string, charId: string, name: string }> }} MatchInfoModel
 */

/**
 * Everything the match-info blocks show.
 * @param {any} pub m.public (drawnDisabledBonds / disabledBonds, bannedChess)
 * @param {{ bonds?: any[], chess?: (id: string) => any, mode?: any, priv?: any, diyData?: any }} [src]
 *   bonds: bonds.json records (data.list('bonds')); chess: the chess lookup; mode: config.json modes[pub.modeId]; priv: the
 *   viewer's m.private (its 自选 pieces out of the shop, diyBanned) with diyData (`{ chess, backups }`: data.get('chess') /
 *   data.get('backups')) to name them
 * @returns {MatchInfoModel}
 *   stateOf: 'off' = the mode never activates the bond (本局禁用), 'drawn' = in the drawn set D (阵容不完整), null = normal;
 *   banned: the banned chess ids the data knows, by tier (ties keep the server's order); perBond: bondId → banned members
 */
export function matchInfoModel(pub, { bonds = [], chess = () => null, mode = null, priv = null, diyData = null } = {}) {
  // Mod 开关 关闭盟约禁用 (pub.mods.noBondBan): the match disabled nothing, so the mode's own static list must not be
  // re-derived here either — `disabledBonds` already comes back empty and the 本局禁用 marks must match it.
  const sets = disabledBondSets(pub, pub?.mods?.noBondBan === true ? [] : mode?.inactiveBondIds);
  const stateOf = (id) => (sets.off.has(id) ? 'off' : sets.drawn.has(id) ? 'drawn' : null);
  const list = (Array.isArray(bonds) ? bonds : []).filter((b) => !!b && typeof b === 'object' && typeof b.bondId === 'string')
    .sort((a, b) => (a.bondOrder ?? 0) - (b.bondOrder ?? 0) || (a.identifier ?? 0) - (b.identifier ?? 0));
  const tierOf = (id) => chess(id)?.tier ?? 0;
  const banned = (Array.isArray(pub?.bannedChess) ? pub.bannedChess : []).filter((id) => typeof id === 'string' && !!chess(id))
    .sort((a, b) => tierOf(a) - tierOf(b));
  return {
    sets, stateOf, bonds: list, core: list.filter((b) => b.isCore), addon: list.filter((b) => !b.isCore),
    banned, perBond: bannedPerBond(list, banned),
    diyBanned: priv && diyData ? diyBannedPieces(priv, chess, diyData) : [],
  };
}

/**
 * The viewer's 自选 pieces out of the shop this match (MatchInfoModel `diyBanned`): one line under 本局禁用干员, or nothing.
 * @param {{ model: MatchInfoModel, class?: string }} props
 */
export function DiyBannedLine({ model, class: cls = 'brief-banned__diy' }) {
  const list = model?.diyBanned || [];
  if (!list.length) return null;
  return html`<p class=${cls} data-testid="diy-banned"><span class="diybanned__tag">${t('自选')}</span>
    ${t('{names}的盟约本局全部禁用，不会出现在你的商店', { names: list.map((x) => dn(x.name)) })}</p>`;
}

/**
 * The box beside a bond's tooltip: its banned members (the badge's count), each with avatar, name and bonds (the hovered
 * one highlighted); null when none are banned.
 * @param {any} bond @param {MatchInfoModel} model @param {Set<string>} banned
 */
function BondBannedAside(bond, model, banned) {
  const ids = (Array.isArray(bond.visibleMembers) ? bond.visibleMembers : []).filter((id) => banned.has(id));
  if (!ids.length) return null;
  const nameOf = new Map(model.bonds.map((b) => [b.bondId, b.name]));
  return html`<div class="brief-bantip">
    <div class="brief-bantip__h">${t('本局禁用干员')}</div>
    ${ids.map((id) => {
      const c = data.lookup('chess', id);
      const bonds = (Array.isArray(c?.bonds) ? c.bonds : []).filter((b) => nameOf.has(b));
      return html`<div key=${id} class="brief-bantip__op" data-chess=${id}>
        <${UnitThumb} kind="chess" ownerId=${null} id=${id} size="xs" showTier=${false} />
        <div class="brief-bantip__txt"><b>${c?.name || id}</b>
          <span>${bonds.map((b, i) => html`${i ? ' · ' : ''}<span class=${cx(b === bond.bondId && 'is-this')}>${nameOf.get(b)}</span>`)}</span></div>
      </div>`;
    })}
  </div>`;
}

/**
 * One row of bond discs (核心盟约 / 附加盟约): a greyed disc (✕) for a bond in the drawn set D or one the mode never
 * activates, the red badge with its banned members, a red ring on an enabled bond that lost members; the tooltip says
 * which (briefingBondTip). A bond with banned members lists them in a second box beside the tooltip (BondBannedAside).
 * @param {{ title: string, micro: string, bonds: any[], model: MatchInfoModel }} props
 */
export function MatchBondRow({ title, micro, bonds, model }) {
  const m = data.get('assets');
  const banned = new Set(model.banned);
  // The official briefing keeps every enabled disc where it is and pushes the greyed ones to the end of the row —
  // 核心盟约 included (2026-11-25 reference). Sorting is stable, so each run keeps the briefing order.
  const ordered = bonds.slice().sort((a, b) => (model.stateOf(a.bondId) ? 1 : 0) - (model.stateOf(b.bondId) ? 1 : 0));
  return html`<div class="brief-bonds">
    <h3 class="brief-h"><span>${title}</span><${MicroLabel}>${micro}</${MicroLabel}><span class="brief-h__legend"><i aria-hidden="true"></i>${t('部分盟约所含干员阵容不完整')}</span></h3>
    <div class="brief-bonds__row">
      ${ordered.map((b) => {
        const state = model.stateOf(b.bondId);
        const off = !!state;
        const bannedN = model.perBond.get(b.bondId) || 0;
        return html`<${Tooltip} key=${b.bondId} text=${briefingBondTip(b.name, state, bannedN)}
          aside=${bannedN > 0 ? BondBannedAside(b, model, banned) : null}>
          <div class=${cx('brief-bond', off && 'is-off', state === 'drawn' && 'is-incomplete', !off && bannedN > 0 && 'is-partial')} data-bond=${b.bondId} data-disabled=${state || undefined}>
            <${BondDisc} name=${b.name} icon=${bondIconUrl(m, b.bondId)} active=${!off} disabled=${off} tier=${off ? 0 : (b.thresholds?.length || 1)}
              maxTier=${Math.max(1, b.thresholds?.length || 1)} size="md" />
            ${off && bannedN > 0 ? html`<span class="brief-bond__ban num"><${Icon} name="user" />${bannedN}</span>` : null}
          </div>
        <//>`;
      })}
    </div>
  </div>`;
}

/**
 * The legend under the bond rows ("或本模式禁用" only when the mode switches bonds off).
 * @param {{ model: MatchInfoModel }} props
 */
export function MatchLegend({ model }) {
  return html`<p class="brief-legend"><span class="brief-legend__off"></span>${t('灰色：部分盟约所含干员阵容不完整（仍可通过其他盟约的干员或装备激活）')}${model.sets.off.size ? t('，或本模式禁用') : ''} · <span class="brief-legend__ban"><${Icon} name="user" /></span>${t('该盟约中无法出现的干员数')}</p>`;
}

/**
 * The banned operators grouped in two passes — first by 大盟约 (isCore), then once more by 小盟约 (!isCore) — so a
 * banned operator that sits under both appears twice in the list, which the official briefing does too (2026-11-25
 * reference).
 *
 * Inside a pass each operator is filed under EVERY bond of that tier it belongs to, so a piece carrying 奥术 + 精准
 * shows up once under 奥术 and once under 精准 — never as one combined 「奥术 + 精准」 row. The owner settled this on the
 * reference screenshot: two separate entries, not a compound one. Rows follow the briefing bond order.
 * @param {MatchInfoModel} model
 * @returns {Array<{ key: string, tier: 'core'|'addon'|'other', bonds: any[], ids: string[], order: number, m: any }>}
 */
export function groupBannedByBond(model) {
  const m = data.get('assets');
  const bondIdx = new Map(model.bonds.map((b, i) => [b.bondId, i]));
  const bondById = new Map(model.bonds.map((b) => [b.bondId, b]));
  const tierOf = (id) => data.lookup('chess', id)?.tier ?? 0;
  const out = [];
  // 大盟约 first (isCore), then 小盟约; operators without a bond of the pass's tier are skipped so they surface in the
  // pass that does own them, and any left over land in a single trailing 'other' row.
  const passes = [['core', true], ['addon', false]];
  for (const [tier, isCore] of passes) {
    const pool = model.bonds.filter((b) => !!b.isCore === isCore);
    const groups = new Map();
    for (const id of model.banned) {
      // ONE row per bond of this tier the operator belongs to — not one row per bond SET, and NOT only the bonds that were
      // actually drawn. 深靛 (奥术 + 精准) is filed under both; the owner ruled out a combined 「奥术 + 精准」 row
      // (2026-11-25). Narrowing to the drawn subset was the bug: an operator whose 奥术 was drawn but whose 精准 survived
      // vanished from 精准, so the list disagreed with the alliance it is listed under. Every bond of the operator's tier
      // gets the piece, drawn or not — 240 of the 348 operators carry two or three bonds, so this is the common case.
      const hits = pool.filter((b) => Array.isArray(b.visibleMembers) && b.visibleMembers.includes(id));
      if (!hits.length) continue;
      for (const bond of hits) {
        const key = tier + ':' + bond.bondId;
        if (!groups.has(key)) groups.set(key, { key, tier, bonds: [bondById.get(bond.bondId)].filter(Boolean), ids: [], order: bondIdx.get(bond.bondId) ?? 999 });
        groups.get(key).ids.push(id);
      }
    }
    out.push(...[...groups.values()].sort((a, b) => a.order - b.order));
  }
  const covered = new Set(out.flatMap((g) => g.ids));
  const rest = model.banned.filter((id) => !covered.has(id));
  if (rest.length) out.push({ key: 'other:__other__', tier: 'other', bonds: [], ids: rest, order: 9999 });
  return out.map((g) => ({ ...g, m, ids: g.ids.slice().sort((a, b) => tierOf(b) - tierOf(a)) }));
}

/**
 * 本局禁用干员: the count and the greyed avatars by tier (grouped by disabled bond in split briefing view).
 * @param {{ model: MatchInfoModel }} props
 */
export function BannedOperators({ model }) {
  const { banned } = model;
  let split = false;
  try {
    split = !!useContext(MatchInfoUiContext)?.split;
  } catch {
    split = false;
  }
  const groups = split && banned.length ? groupBannedByBond(model) : null;
  return html`<div class="brief-banned">
    <h3 class="brief-h"><span>${t('本局禁用干员')}</span><${MicroLabel}>BANNED OPERATORS</${MicroLabel}><b class="num brief-banned__n">${banned.length}</b></h3>
    ${!banned.length ? html`<p class="t-dim">${t('本局没有禁用干员')}</p>`
      : groups ? html`<div class="brief-banned__groups">
          ${groups.map((g) => html`<div key=${g.key} class="brief-ban-group" data-tier=${g.tier}>
            ${g.bonds.length ? html`<div class="brief-ban-group__bonds">
              ${g.bonds.map((b) => {
                const state = model.stateOf(b.bondId);
                const off = !!state;
                const bannedN = model.perBond.get(b.bondId) || 0;
                return html`<div key=${b.bondId} class=${cx('brief-bond', off && 'is-off', state === 'drawn' && 'is-incomplete')} data-bond=${b.bondId} data-disabled=${state || undefined}>
                  <${BondDisc} name=${b.name} icon=${bondIconUrl(g.m, b.bondId)} active=${!off} disabled=${off} tier=${0} maxTier=${Math.max(1, b.thresholds?.length || 1)} size="md" />
                  ${off && bannedN > 0 ? html`<span class="brief-bond__ban num"><${Icon} name="user" />${bannedN}</span>` : null}
                </div>`;
              })}
            </div>` : null}
            <div class="brief-banned__grid">
              ${g.ids.map((id) => html`<${UnitThumb} key=${id} kind="chess" ownerId=${null} id=${id} size="sm" dim=${true} />`)}
            </div>
          </div>`)}
        </div>`
      : html`<div class="brief-banned__grid">
          ${banned.map((id) => html`<${UnitThumb} key=${id} kind="chess" ownerId=${null} id=${id} size="sm" dim=${true} />`)}
        </div>`}
    <${DiyBannedLine} model=${model} />
  </div>`;
}

/**
 * The briefing's bonds and banned operators: 核心盟约, 附加盟约, the legend, 本局禁用干员.
 * @param {{ model: MatchInfoModel }} props
 */
export function MatchInfo({ model }) {
  return html`<${MatchBondRow} title=${t('核心盟约')} micro="CORE BONDS" bonds=${model.core} model=${model} />
    <${MatchBondRow} title=${t('附加盟约')} micro="ADD-ON BONDS" bonds=${model.addon} model=${model} />
    <${MatchLegend} model=${model} />
    <${BannedOperators} model=${model} />`;
}

/**
 * The read-only match-info dialog (`auto_chess_stage_info_dialog`): renders the official fullscreen
 * Unity prefab with top-right close (×) button on desktop once native layouts are loaded; falls back
 * to the components.js Modal in Node tests, before layouts load, or on portrait mobile.
 * @param {{ open: boolean, onClose: Function, model: MatchInfoModel|null, enemies?: any, status?: any }} props
 */
export function MatchInfoDialog({ open, onClose, model, enemies = null, status = null, nativeBody = null }) {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return html`<${Modal} open=${open && !!model} onClose=${onClose} title=${t('本局信息')} micro="MATCH INFO" class="minfo-dlg"
      actions=${html`${status ? html`<div class="minfo-dlg__status" data-testid="match-info-status">${status}</div>` : null}
        <${Button} variant="secondary" icon="close" data-autofocus data-testid="match-info-close" onClick=${onClose}>${t('关闭')}<//>`}>
      ${open && model ? html`<div class=${cx('minfo-dlg__content', enemies && 'has-enemies')}>
        ${enemies ? html`<section class="minfo-dlg__enemies">${enemies}</section>` : null}
        <section class="minfo-dlg__bonds"><${MatchInfo} model=${model} /></section>
      </div>` : null}
    <//>`;
  }
  const m = useNativeUi();
  const vp = useNativeViewport();
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose?.(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const source = m?.layouts?.auto_chess_stage_info_dialog;
  if (open && model && source && !vp.portrait) {
    const content = html`<div class=${cx('native-minfo-scroll', (enemies || nativeBody) && 'has-enemies', nativeBody && 'is-native')}>
      ${status ? html`<div class="native-minfo-status"><div class="minfo-dlg__status" data-testid="match-info-status">${status}</div></div>` : null}
      ${nativeBody || html`<div class="native-minfo-body">
        <section class="minfo-dlg__bonds"><${MatchInfo} model=${model} /></section>
        ${enemies ? html`<section class="minfo-dlg__enemies">${enemies}</section>` : null}
      </div>`}
    </div>`;
    const bind = (n) => {
      if (n.name === 'img_black_bkg') {
        return {
          onClick: onClose,
          role: 'button',
          label: t('关闭'),
          style: { background: 'rgba(6, 9, 8, 0.86)', cursor: 'default' },
        };
      }
      if (n.name === 'img_blur_bkg') return { show: false };
      if (n.name === 'btn_close') {
        return {
          onClick: onClose,
          testid: 'match-info-close',
          label: t('关闭'),
          class: 'native-dlg-close',
          style: { cursor: 'pointer', zIndex: 10 },
        };
      }
      if (n.name === 'hot_spot') return { show: false };
      if (n.name === 'panel_container') {
        return {
          content,
          style: { overflowY: 'auto', overflowX: 'hidden', zIndex: 4 },
        };
      }
      return null;
    };
    return html`<div class="native-dlg-root native-stage-info-dlg" role="dialog" aria-modal="true" aria-label=${t('本局信息')} data-testid="match-info-dialog">
      <${NativeMatchHeightCanvas} className="native-dlg-canvas">
        <${NativeNode} node=${source} m=${m} bind=${bind} root=${true} />
      <//>
    </div>`;
  }

  return html`<${Modal} open=${open && !!model} onClose=${onClose} title=${t('本局信息')} micro="MATCH INFO" class="minfo-dlg"
    actions=${html`${status ? html`<div class="minfo-dlg__status" data-testid="match-info-status">${status}</div>` : null}
      <${Button} variant="secondary" icon="close" data-autofocus data-testid="match-info-close" onClick=${onClose}>${t('关闭')}<//>`}>
    ${open && model ? html`<div class=${cx('minfo-dlg__content', enemies && 'has-enemies')}>
      ${enemies ? html`<section class="minfo-dlg__enemies">${enemies}</section>` : null}
      <section class="minfo-dlg__bonds"><${MatchInfo} model=${model} /></section>
    </div>` : null}
  <//>`;
}

/**
 * Native selected-strategy detail popup (`auto_chess_band_choose_selected_detail_dialog`, video 00:32.3).
 * Falls back cleanly to a Modal when native layouts aren't loaded or on portrait mobile.
 */
export function NativeBandSelectedDetailDialog({ open, onClose, player = null, band = null }) {
  const m = useNativeUi();
  const vp = useNativeViewport();
  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose?.(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !band) return null;
  const source = m?.layouts?.auto_chess_band_choose_selected_detail_dialog || m?.layouts?.auto_chess_band_detail_dialog;
  if (source && !vp.portrait) {
    const iconUrl = bandIconUrl(data.get('assets'), band.bandId);
    const bind = (n) => {
      if (n.name === 'img_back' || n.name === 'blocker') {
        return {
          onClick: onClose,
          role: 'button',
          label: t('关闭'),
          style: { background: 'rgba(0, 0, 0, 0.58)', cursor: 'default' },
        };
      }
      if (n.name === 'panel_back_rect' || n.name === 'panel_scroll_bar') return { show: false };
      if (n.name === 'panel_avatar') {
        return {
          content: player ? html`<${PlayerAvatar} player=${player} size="md" />` : null,
          style: { transform: 'none', width: '62px', height: '62px', display: 'grid', placeItems: 'center' },
        };
      }
      if (n.name === 'panel_name') {
        return {
          style: { display: 'flex', alignItems: 'center', gap: '14px' },
          content: html`<div class="native-band-pop__player">
            ${player ? html`<${PlayerAvatar} player=${player} size="md" />` : null}
            <div class="native-band-pop__pname">
              <b>${player?.name || t('博士')}</b>
              ${player?.playerId ? html`<small>#${doctorNo(player.playerId)}</small>` : null}
            </div>
          </div>`,
        };
      }
      if (n.path.endsWith('/panel_info/text_const')) {
        return {
          text: t('已选定策略'),
          style: { color: '#2df5c6', fontSize: '36px', fontWeight: 700, justifyContent: 'flex-end' },
        };
      }
      if (n.name === 'team_icon') {
        return {
          content: iconUrl ? html`<img src=${iconUrl} alt=${band.name} style=${{ width: '100%', height: '100%', objectFit: 'contain' }} draggable=${false} />` : html`<${BandIcon} bandId=${band.bandId} size="xl" />`,
        };
      }
      if (n.name === 'group_hp') {
        return {
          style: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', width: '200px', transform: 'translate(-100px, 8px)' },
          content: html`<div class="native-band-pop__hp">
            <span>${t('初始生命值')}</span>
            <b class="num">${band.totalHp ?? ''}</b>
          </div>`,
        };
      }
      if (n.name === 'panel_detail') {
        return {
          style: { overflowY: 'auto', overflowX: 'hidden', paddingRight: '10px' },
          content: html`<div class="native-band-pop__detail">
            <div class="native-band-pop__bname-row">
              <span class="native-band-pop__micro">TEAM ID</span>
              <h3>${band.name}</h3>
            </div>
            <div class="native-band-pop__desc-row">
              <span class="native-band-pop__micro">INTRO</span>
              ${band.effectName ? html`<b class="native-band-pop__eff">【${band.effectName}】</b>` : null}
              <${RichText} as="p" text=${highlightBondRows(band.descPrts || band.descRaw || band.desc)} class="native-band-pop__desc" />
            </div>
          </div>`,
        };
      }
      return null;
    };
    return html`<div class="native-dlg-root native-band-pop-dlg" role="dialog" aria-modal="true" aria-label=${band.name} data-testid="band-inspect-dialog">
      <${NativeMatchHeightCanvas} className="native-dlg-canvas">
        <${NativeNode} node=${source} m=${m} bind=${bind} root=${true} />
      <//>
    </div>`;
  }

  return html`<${Modal} open=${open} onClose=${onClose} title=${band.name || t('策略详情')} micro=${player?.name || 'STRATEGY'}>
    <div class="prep-diy-bandpop">
      <div class="prep-diy-bandpop__head">
        <${BandIcon} bandId=${band.bandId} size="lg" />
        <div class="prep-diy-bandpop__meta">
          <strong>${band.name}</strong>
          <div class="prep-diy-bandpop__hp"><span>${t('初始生命值')}</span><${LpTower} value=${band.totalHp} size="sm" /></div>
        </div>
      </div>
      ${band.effectName ? html`<b class="prep-diy-bandpop__eff">【${band.effectName}】</b>` : null}
      <${RichText} as="p" text=${highlightBondRows(band.descPrts || band.descRaw || band.desc)} class="prep-diy-bandpop__desc" />
    </div>
  <//>`;
}
