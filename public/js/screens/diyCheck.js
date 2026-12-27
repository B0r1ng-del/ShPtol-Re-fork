// 选择自编 — CUSTOM_CHECK "3/3 确定自选编队"
// 1:1 Arknights Stronghold Protocol layout using extracted native sprites from
// [uc]autochessouter.13c401.ab + [uc]ac_n_initial.9ce88a.ab.
// Isolated from legacy .brief/.diy-check CSS; renders both Tier V & VI bands even when empty.

import { useState } from '../../vendor/hooks.module.js';
import { html, doctorNo } from '../ui/components.js';
import { useGameData, OperatorImage, BondGlyph, BandIcon, PlayerAvatar } from '../ui/gameComponents.js';
import { ExitModal } from '../ui/matchChrome.js';
import { MatchInfoDialog, NativeBandSelectedDetailDialog, matchInfoModel } from '../ui/matchInfo.js';
import { MatchEnemies } from '../ui/matchEnemies.js';
import { BriefingMap, NativeBondSection, NativeBannedSection, NativeStageEnemies } from './briefing.js';
import { actions } from '../ui/gameActions.js';
import { sortedPlayers, phaseTotalSeconds, pregameStepCount, pregameStepIndex } from '../ui/gameLogic.js';
import { useStore } from '../store.js';
import { cardStore } from '../ui/seatArt.js';
import { NameCardLayer, namecardOf } from '../ui/namecards.js';
import { data } from '../data.js';
import { slotRecord, pickChoices } from '../ui/diyModel.js';
import { loadoutStore } from '../ui/loadoutSync.js';
import { cultivationView } from './cultivation.js';
import { subProfIconUrl, skillRecordIconUrl, moduleTypeIconUrl } from '../ui/assetUrls.js';
import { diyBringCap } from '../../../shared/diyBring.js';
import { diySlot, diySlotIds } from '../../../shared/diy.js';
import { t } from '../../../shared/i18n.js';
import {
  NativePrepareBackground,
  NativePrepareTopBar,
  NativeReadyCounter,
  NativeConfirmButton,
  NativeTacticalConnector,
  NineSliceBg,
  usePrepareNativeUi,
  usePrepareShellActive,
  prepareSprite,
} from '../ui/nativePrepareShell.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

const bundle = () => ({ chess: data.get('chess'), backups: data.get('backups') });

function greyReason(rec) {
  const bonds = Array.isArray(rec?.bonds) ? rec.bonds : [];
  const table = data.get('bonds') || {};
  const core = bonds.filter((b) => table[b]?.isCore).length;
  if (!core) return t('附加盟约均已禁用');
  return core === bonds.length ? t('核心盟约已禁用') : t('所属盟约均已禁用');
}

/** 选择自编 screen (3/3 确定自选编队). */
export function DiyCheckScreen({ held = false } = {}) {
  const pub = useStore((s) => s.match.public);
  const priv = useStore((s) => s.match.private);
  const myId = useStore((s) => s.me.playerId);
  const myBg = useStore((s) => s.bg, Object.is, cardStore);
  const myBgY = useStore((s) => s.bgY, Object.is, cardStore);
  const ops = useStore((s) => s.ops, Object.is, loadoutStore);
  const solo = useStore((s) => s.room?.mode === 'solo') || String(pub?.modeId || '').includes('single');
  const gd = useGameData();
  const inShell = usePrepareShellActive();
  const [exit, setExit] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [inspectBand, setInspectBand] = useState(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState([]);
  if (!pub) return null;

  const roster = priv?.diy && typeof priv.diy === 'object' ? priv.diy : {};
  const banned = new Set(Array.isArray(priv?.diyBanned) ? priv.diyBanned : []);
  const limits = pub.diyCheck?.limits || null;
  const pack = bundle();
  const order = diySlotIds(pack);
  const tierOf = (id) => diySlot(id, pack)?.tier ?? null;
  const picks = pub.diyCheck?.picks;
  const inMap = !!(picks && Object.hasOwn(picks, myId));
  const mine = inMap ? picks[myId] : undefined;
  const confirmed = Array.isArray(mine) ? mine : (held ? picked : null);
  const isConfirmed = Array.isArray(confirmed);
  const shown = confirmed ?? picked.filter((id) => Object.hasOwn(roster, id) && !banned.has(id));
  const canEdit = inMap && !isConfirmed && !busy && !held;
  const canUnready = isConfirmed && !solo && !held && !busy;
  const selected = new Set(shown);

  const byTier = new Map();
  for (const id of order) {
    if (!roster[id]) continue;
    const tier = tierOf(id);
    if (!byTier.has(tier)) byTier.set(tier, []);
    byTier.get(tier).push(id);
  }
  // Always display native Tier V & VI bands (matching auto_chess_diy_choose_state)
  if (!byTier.has(5)) byTier.set(5, []);
  if (!byTier.has(6)) byTier.set(6, []);
  const groups = [...byTier.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([tier, ids]) => ({ tier, ids }));

  const caps = limits ? Object.values(limits).filter((v) => Number.isInteger(v)) : [];
  const n = caps.length && caps.every((c) => c === caps[0]) ? caps[0] : (caps[0] ?? 2);

  const toggle = (id) => {
    if (!canEdit || banned.has(id)) return;
    const cur = picked.filter((x) => Object.hasOwn(roster, x) && !banned.has(x));
    if (cur.includes(id)) { setPicked(cur.filter((x) => x !== id)); return; }
    const tier = tierOf(id);
    const cap = diyBringCap(limits, tier);
    const count = cur.filter((x) => tierOf(x) === tier).length;
    if (cap != null && count >= cap) return;
    setPicked([...cur, id]);
  };

  const confirm = async (slots) => {
    if (!canEdit) return;
    setBusy(true);
    setPicked(slots);
    await actions.diyBring(slots);
    setBusy(false);
  };

  const unready = async () => {
    if (!canUnready) return;
    setBusy(true);
    await actions.diyUnready();
    setBusy(false);
  };

  const players = sortedPlayers(pub);
  const readyN = players.filter((p) => Array.isArray(picks?.[p.playerId]) || (held && p.playerId === myId)).length;
  const mode = gd.config?.modes?.[pub.modeId];
  const info = infoOpen ? matchInfoModel(pub, { bonds: gd.list('bonds'), chess: gd.chess, mode, priv, diyData: { chess: data.get('chess'), backups: data.get('backups') } }) : null;

  const nativeUi = usePrepareNativeUi();
  const playerBackSp = prepareSprite(nativeUi, 'player_list_back');
  const playerRadarSp = prepareSprite(nativeUi, 'player_list_dec_back');
  const playerDecSp = prepareSprite(nativeUi, 'player_list_back_dec');
  const selfCardSp = prepareSprite(nativeUi, 'player_card_self_frame');
  const teamCardSp = prepareSprite(nativeUi, 'player_card_team_frame');
  const checkTeamSp = prepareSprite(nativeUi, 'btn_check_player_team');
  const cardReadySp = prepareSprite(nativeUi, 'player_card_ready');
  const banSp = prepareSprite(nativeUi, 'ban');
  const diyIcoSp = prepareSprite(nativeUi, 'diy_icon');
  const numBgSp = prepareSprite(nativeUi, 'num_bg');
  const eliteSp = prepareSprite(nativeUi, 'char_elite_gold_2');
  const eliteBaseSp = prepareSprite(nativeUi, 'char_elite_base_2');
  const cardMaskSp = prepareSprite(nativeUi, 'img_char_card_bg_mask');
  const tileSelArrowSp = prepareSprite(nativeUi, 'team_list_selected_arrow');
  const awardChessSp = prepareSprite(nativeUi, 'emoji_right_chess');
  const localAssets = data.get('local');
  const footBgSp = prepareSprite(nativeUi, 'img_confirm_btn_bkg');
  const selectArrowSp = prepareSprite(nativeUi, 'select_doc_arrow');
  const selectMainSp = prepareSprite(nativeUi, 'select_doc_main');
  const selectChessSp = prepareSprite(nativeUi, 'select_doc_chess');
  const selectTextSp = prepareSprite(nativeUi, 'select_doc_text');
  const selectGlowSp = prepareSprite(nativeUi, 'select_glow');
  const cancelBtnSp = prepareSprite(nativeUi, 'cancel');
  const tipsBgSp = prepareSprite(nativeUi, 'tips');
  const doneEmptySp = prepareSprite(nativeUi, 'none');
  const allPickedEmpty = shown.length === 0;

  return html`<div class=${cx('screen prep-native prep-diy', isConfirmed && 'is-confirmed', held && 'is-held', inShell && 'in-shell')} data-testid="diy-check">
    ${inShell ? null : html`<${NativePrepareBackground} manifest=${nativeUi} />`}
    <${NativePrepareTopBar}
      step=${pregameStepIndex(gd.config, 'CUSTOM_CHECK')}
      of=${pregameStepCount(gd.config)}
      title=${t('确定自选编队')}
      pub=${pub}
      total=${phaseTotalSeconds(pub, gd.config)}
      onExit=${() => setExit(true)}
      onInfo=${() => setInfoOpen(true)}
      manifest=${nativeUi} />

    <main class="prep-diy-stage">
      <aside class="prep-diy-left">
        <div class="prep-radar-panel">
          <${NineSliceBg} sp=${playerBackSp} scale=${0.6} className="prep-radar-panel__bg" />
          ${playerRadarSp ? html`<img class="prep-radar-panel__radar" src=${playerRadarSp.url} alt="" draggable=${false} />` : null}
          ${playerDecSp ? html`<img class="prep-radar-panel__dec" src=${playerDecSp.url} alt="" draggable=${false} />` : null}
          <div class="prep-band-plist">
            ${players.map((p) => {
              const pDone = Array.isArray(picks?.[p.playerId]);
              const isMe = p.playerId === myId;
              const cardBg = isMe ? (myBg || p.card?.bg) : p.card?.bg;
              const cardBgY = isMe ? (myBg ? myBgY : p.card?.bgY) : p.card?.bgY;
              const hasNc = !!namecardOf(cardBg);
              return html`<div key=${p.playerId} class=${cx('prep-pcard', hasNc && 'has-nc', pDone && 'is-done', isMe && 'is-self')}>
                ${hasNc ? html`<${NameCardLayer} card=${cardBg} y=${cardBgY} />` : null}
                ${isMe && selfCardSp ? html`<${NineSliceBg} sp=${selfCardSp} scale=${0.48} className="prep-pcard__selfbg" />` : null}
                ${isMe ? (tileSelArrowSp
                  ? html`<img class="prep-pcard__arrow" src=${tileSelArrowSp.url} alt="" draggable=${false} />`
                  : html`<i class="prep-pcard__arrow prep-pcard__arrow--fb" aria-hidden="true"></i>`) : null}
                <div class="prep-pcard__body">
                  <div class="prep-pcard__main">
                    <${PlayerAvatar} player=${p} self=${isMe} size="sm" />
                    <div class="prep-pcard__info">
                      <div class="prep-pcard__name">
                        <b>${p.name || t('博士')}</b>
                        <small>#${doctorNo(p.playerId)}</small>
                      </div>
                      <div class="prep-pcard__badges">
                        ${awardChessSp ? html`<img class="prep-pcard__award" src=${awardChessSp.url} alt="" draggable=${false} />` : null}
                        ${pDone ? html`<span class="prep-pcard__sub"><span class="t-mint">${t('已就绪')}</span></span>` : null}
                      </div>
                    </div>
                  </div>
                  <button type="button"
                    class=${`prep-pcard__status${pDone ? ' is-done' : ''}${p.bandId ? ' is-clickable' : ''}`}
                    disabled=${!p.bandId}
                    title=${p.bandId ? `${gd.band(p.bandId)?.name || ''} · ${t('查看策略详情')}` : undefined}
                    onClick=${p.bandId ? () => setInspectBand({ player: p, band: gd.band(p.bandId) }) : undefined}>
                    ${p.bandId && teamCardSp ? html`<${NineSliceBg} sp=${teamCardSp} scale=${0.9} className="prep-pcard__statusbg" />` : null}
                    ${p.bandId ? html`<${BandIcon} bandId=${p.bandId} size="sm" />` : html`<span class="prep-pcard__dots">···</span>`}
                    ${p.bandId && checkTeamSp ? html`<img class="prep-pcard__zoom" src=${checkTeamSp.url} alt="" draggable=${false} />` : null}
                  </button>
                  ${pDone && cardReadySp ? html`<img class="prep-pcard__ready-tick" src=${cardReadySp.url} alt=${t('已就绪')} draggable=${false} />` : null}
                </div>
              </div>`;
            })}
          </div>
          <div class="prep-radar-panel__ftr" aria-hidden="true">PERSONNEL CHECKED</div>
        </div>
      </aside>

      <${NativeTacticalConnector} active=${!!confirmed} />

      <section class=${cx('prep-diy-right', isConfirmed && 'is-confirmed')}>
        <div class="prep-diy-confirmed-veil" aria-live="polite" aria-hidden=${!isConfirmed}>
          ${selectGlowSp ? html`<img class="prep-diy-confirmed-veil__glow" src=${selectGlowSp.url} alt="" draggable=${false} />` : null}
          <div class="prep-diy-confirmed-veil__center">
            <div class="prep-diy-confirmed-veil__ico">
              ${selectChessSp ? html`<div class="prep-diy-confirmed-veil__bgcards" aria-hidden="true">
                <img src=${selectChessSp.url} alt="" draggable=${false} />
                <img src=${selectChessSp.url} alt="" draggable=${false} />
                <img src=${selectChessSp.url} alt="" draggable=${false} />
                <img src=${selectChessSp.url} alt="" draggable=${false} />
              </div>` : null}
              ${selectMainSp ? html`<img class="prep-diy-confirmed-veil__main" src=${selectMainSp.url} alt="" draggable=${false} />` : null}
              ${selectArrowSp ? html`<img class="prep-diy-confirmed-veil__arr" src=${selectArrowSp.url} alt="" draggable=${false} />` : null}
            </div>
            <strong>${allPickedEmpty ? t('未选择自选编队') : t('已选择自选编队')}</strong>
            ${selectTextSp ? html`<img class="prep-diy-confirmed-veil__sub" src=${selectTextSp.url} alt="" draggable=${false} />` : null}
          </div>
        </div>

        <div class="prep-diy-tiers">
          ${groups.map((g) => {
            const cap = diyBringCap(limits, g.tier) ?? n;
            const pickedIds = g.ids.filter((id) => selected.has(id));
            const got = pickedIds.length;
            const levelArtSp = prepareSprite(nativeUi, `diy_choose_level_icon_${g.tier}_c`)
              || prepareSprite(nativeUi, `diy_choose_level_icon_${g.tier}_g`);
            const badgeSp = prepareSprite(nativeUi, `chess_level_icon_${g.tier}`)
              || prepareSprite(nativeUi, `shop_level_icon_${g.tier}`);

            const renderCard = (id, compact = false) => {
              const pick = roster[id];
              const rec = slotRecord(id, pick, pack);
              const unit = data.get('backups')?.units?.[pick.charId];
              const slotMeta = diySlot(id, pack);
              const normalLv = slotMeta?.normal?.status?.level ?? 1;
              const eliteLv = slotMeta?.golden?.status?.level ?? 60;
              const choices = pickChoices(pick.charId, id, pack);
              const cv = cultivationView(pick.charId, ops);
              const showPot = !choices?.proto && cv.potentialOn && cv.potential > 1;
              const chosenSkill = choices?.skills?.find((s) => s.index === pick.skillIndex)?.elite
                || choices?.skills?.[0]?.elite
                || null;
              const hasAnyMod = (choices?.modules?.length ?? 0) > 0;
              const chosenMod = pick.uniEquipId
                ? choices?.modules?.find((m) => m.uniEquipId === pick.uniEquipId)?.rec || null
                : null;
              const profKey = String(unit?.profession || rec?.profession || '').toLowerCase();
              const profUrl = gd.m?.prof?.mark?.[profKey] || subProfIconUrl(gd.m, unit || rec);
              const skillUrl = chosenSkill ? skillRecordIconUrl(gd.m, chosenSkill, { empty: true }) : null;
              const modUrl = chosenMod ? moduleTypeIconUrl(localAssets, chosenMod.typeName) : null;
              const on = selected.has(id);
              const grey = banned.has(id);
              const rarity = Math.max(1, Math.min(6, Number(unit?.rarity ?? rec?.rarity ?? 6)));
              const rarityUrl = `/assets/ui/native-dispatch/rarity_${rarity - 1}.png`;
              return html`<button key=${id} type="button"
                class=${cx('prep-diy-card', `is-tier-${g.tier}`, on && 'is-on', grey && 'is-banned', compact && 'is-compact')}
                data-testid=${compact ? undefined : 'diy-check-card'} data-slot=${id}
                disabled=${compact || !canEdit || grey}
                aria-pressed=${on ? 'true' : 'false'}
                title=${grey ? greyReason(rec) : (rec?.name || pick.charId)}
                onClick=${compact ? undefined : () => toggle(id)}>
                <div class="prep-diy-card__leftstrip" aria-hidden="true">
                  <span class="prep-diy-card__tier">
                    ${badgeSp ? html`<img src=${badgeSp.url} alt="" draggable=${false} />` : html`<b>${ROMAN[g.tier] || g.tier}</b>`}
                  </span>
                  <span class="prep-diy-card__lvblk">
                    <span class="prep-diy-card__lvrow is-normal">
                      ${eliteBaseSp ? html`<img class="prep-diy-card__elite-base" src=${eliteBaseSp.url} alt="" draggable=${false} />` : null}
                      <span class="prep-diy-card__lv num">${normalLv}</span>
                    </span>
                    <span class="prep-diy-card__lvrow is-gold">
                      ${eliteSp ? html`<img class="prep-diy-card__elite" src=${eliteSp.url} alt="" draggable=${false} />` : null}
                      <span class="prep-diy-card__lv is-gold num">${eliteLv}</span>
                    </span>
                  </span>
                  ${showPot ? html`<span class="prep-diy-card__pot" data-pot=${cv.potential} aria-hidden="true"></span>` : null}
                </div>
                <div class="prep-diy-card__artwrap">
                  <${OperatorImage} class="prep-diy-card__art" chess=${{ charId: pick.charId, assets: unit?.assets }} portrait=${true} avatarFallback=${true} />
                  <img class="prep-diy-card__mask" src=${cardMaskSp ? cardMaskSp.url : '/assets/ui/native-dispatch/img_char_card_bg_mask.png'} alt="" draggable=${false} />
                  ${profUrl ? html`<span class="prep-diy-card__profbox" aria-hidden="true"><img class="prep-diy-card__prof" src=${profUrl} alt="" draggable=${false} /></span>` : null}
                  <div class="prep-diy-card__kit" aria-hidden="true">
                    <span class="prep-diy-card__skillbox">
                      ${skillUrl ? html`<img src=${skillUrl} alt="" draggable=${false} />` : null}
                    </span>
                    <span class=${cx('prep-diy-card__modbox', !modUrl && (hasAnyMod ? 'is-unequipped' : 'is-nomod'))}>
                      ${modUrl
                        ? html`<img src=${modUrl} alt="" draggable=${false} />`
                        : !hasAnyMod
                          ? html`<img class="prep-diy-card__modnon" src="/assets/ui/native-dispatch/icon_equip_non.png" alt="" draggable=${false} />`
                          : null}
                    </span>
                  </div>
                </div>
                <div class="prep-diy-card__foot">
                  <img class="prep-diy-card__rarity" src=${rarityUrl} alt="" draggable=${false} />
                  <span class="prep-diy-card__name">${rec?.name || pick.charId}</span>
                  <span class="prep-diy-card__bonds">
                    ${(rec?.bonds || []).slice(0, 2).map((b) => html`<${BondGlyph} key=${b} bondId=${b} />`)}
                    ${!(rec?.bonds || []).length && diyIcoSp ? html`<img class="prep-diy-card__diyico" src=${diyIcoSp.url} alt="" draggable=${false} />` : null}
                  </span>
                </div>
                ${grey ? html`<span class="prep-diy-card__ban">
                  <span class="prep-diy-card__ban-box">
                    ${banSp ? html`<img src=${banSp.url} alt="" draggable=${false} />` : html`<i>−</i>`}
                    <small>${t('本局禁用')}</small>
                  </span>
                </span>` : null}
              </button>`;
            };

            return html`<section key=${g.tier} class=${cx('prep-diy-row', `is-tier-${g.tier}`, isConfirmed && 'is-compact-row')}>
              <div class="prep-diy-row__selecting" aria-hidden=${isConfirmed}>
                <div class="prep-diy-cards">
                  ${g.ids.length === 0 ? html`<div class="prep-diy-empty">
                    <span>${t('尚未编入 {tier} 阶自选干员', { tier: ROMAN[g.tier] || g.tier })}</span>
                  </div>` : g.ids.map((id) => renderCard(id, false))}
                </div>
                <div class="prep-diy-roman">
                  <div class="prep-diy-roman__art">
                    ${levelArtSp ? html`<img src=${levelArtSp.url} alt=${`NO.${ROMAN[g.tier] || g.tier}`} draggable=${false} />`
                      : html`<strong class="num">${ROMAN[g.tier] || g.tier}</strong>`}
                  </div>
                  <div class="prep-diy-roman__cap"
                    style=${numBgSp ? { backgroundImage: `url(${numBgSp.url})`, backgroundSize: '100% 100%' } : undefined}>
                    <b class="num is-got">${got}</b><span class="num">/${cap}</span>
                  </div>
                </div>
              </div>

              <div class="prep-diy-row__ready" aria-hidden=${!isConfirmed}>
                <div class="prep-diy-ready-cards">
                  ${pickedIds.length === 0 ? (doneEmptySp
                    ? html`<img class="prep-diy-ready-none" src=${doneEmptySp.url} alt=${t('未选择')} draggable=${false} />`
                    : html`<span class="prep-diy-ready-none-txt">${t('未选择')}</span>`)
                    : pickedIds.map((id) => renderCard(id, true))}
                </div>
                <div class="prep-diy-roman is-ready">
                  <div class="prep-diy-roman__art">
                    ${levelArtSp ? html`<img src=${levelArtSp.url} alt=${`NO.${ROMAN[g.tier] || g.tier}`} draggable=${false} />`
                      : html`<strong class="num">${ROMAN[g.tier] || g.tier}</strong>`}
                  </div>
                </div>
              </div>
            </section>`;
          })}
        </div>

        <footer class="prep-diy-foot">
          <div class="prep-diy-tips">
            ${tipsBgSp ? html`<${NineSliceBg} sp=${tipsBgSp} scale=${0.72} className="prep-diy-tips__bg" />` : null}
            <span>${t('*阵容不完整的盟约难以在模拟中激活')}</span>
          </div>
          <div class="prep-diy-foot__actions">
            <${NineSliceBg} sp=${footBgSp} scale=${0.72} className="prep-diy-foot__bg" />
            <${NativeReadyCounter} readyN=${readyN} totalN=${players.length} players=${players} myId=${myId}
              isReadyFn=${(p) => Array.isArray(picks?.[p.playerId]) || (held && p.playerId === myId)} manifest=${nativeUi} />
            ${canUnready ? html`<button type="button" class="prep-confirm-btn prep-cancel-btn is-cancel"
              data-testid="diy-check-confirm" disabled=${busy} onClick=${unready}
              style=${cancelBtnSp ? { backgroundImage: `url(${cancelBtnSp.url})`, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' } : undefined}>
              <span class="prep-confirm-btn__txt">${t('取消准备')}</span>
            </button>` : html`<${NativeConfirmButton}
              label=${isConfirmed ? (solo ? t('已就绪') : t('取消准备')) : inMap ? t('准备就绪') : t('观战中')}
              variant="confirm"
              isReady=${isConfirmed}
              disabled=${!canEdit}
              loading=${busy}
              onClick=${() => confirm(shown)}
              testId="diy-check-confirm"
              manifest=${nativeUi} />`}
          </div>
        </footer>
      </section>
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
      </div>` : null} />
    <${NativeBandSelectedDetailDialog} open=${!!inspectBand?.band} onClose=${() => setInspectBand(null)} player=${inspectBand?.player} band=${inspectBand?.band} />
  </div>`;
}
