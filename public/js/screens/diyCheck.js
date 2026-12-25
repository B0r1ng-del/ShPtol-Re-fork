// 选择自编 — CUSTOM_CHECK "3/3 确定自选编队"
// 1:1 Arknights Stronghold Protocol layout using extracted native sprites from
// [uc]autochessouter.13c401.ab + [uc]ac_n_initial.9ce88a.ab.
// Isolated from legacy .brief/.diy-check CSS; renders both Tier V & VI bands even when empty.

import { useState } from '../../vendor/hooks.module.js';
import { html, doctorNo, Modal } from '../ui/components.js';
import { useGameData, OperatorImage, BondGlyph, BandIcon, PlayerAvatar, RichText, LpTower } from '../ui/gameComponents.js';
import { highlightBondRows } from '../ui/richText.js';
import { ExitModal } from '../ui/matchChrome.js';
import { MatchInfoDialog, matchInfoModel } from '../ui/matchInfo.js';
import { actions } from '../ui/gameActions.js';
import { sortedPlayers, phaseTotalSeconds, pregameStepCount, pregameStepIndex } from '../ui/gameLogic.js';
import { useStore } from '../store.js';
import { cardStore } from '../ui/seatArt.js';
import { NameCardLayer, namecardOf } from '../ui/namecards.js';
import { data } from '../data.js';
import { slotRecord } from '../ui/diyModel.js';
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
export function DiyCheckScreen() {
  const pub = useStore((s) => s.match.public);
  const priv = useStore((s) => s.match.private);
  const myId = useStore((s) => s.me.playerId);
  const myBg = useStore((s) => s.bg, Object.is, cardStore);
  const myBgY = useStore((s) => s.bgY, Object.is, cardStore);
  const solo = useStore((s) => s.room?.mode === 'solo') || String(pub?.modeId || '').includes('single');
  const gd = useGameData();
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
  const confirmed = Array.isArray(mine) ? mine : null;
  const shown = confirmed ?? picked.filter((id) => Object.hasOwn(roster, id) && !banned.has(id));
  const canEdit = inMap && confirmed == null && !busy;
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

  const players = sortedPlayers(pub);
  const readyN = players.filter((p) => Array.isArray(picks?.[p.playerId])).length;
  const mode = gd.config?.modes?.[pub.modeId];
  const info = infoOpen ? matchInfoModel(pub, { bonds: gd.list('bonds'), chess: gd.chess, mode, priv, diyData: { chess: data.get('chess'), backups: data.get('backups') } }) : null;

  const nativeUi = usePrepareNativeUi();
  const playerBackSp = prepareSprite(nativeUi, 'player_list_back');
  const playerRadarSp = prepareSprite(nativeUi, 'player_list_dec_back');
  const playerDecSp = prepareSprite(nativeUi, 'player_list_back_dec');
  const selfCardSp = prepareSprite(nativeUi, 'player_card_self_frame');
  const teamCardSp = prepareSprite(nativeUi, 'player_card_team_frame');
  const checkTeamSp = prepareSprite(nativeUi, 'btn_check_player_team');
  const banSp = prepareSprite(nativeUi, 'ban');
  const diyIcoSp = prepareSprite(nativeUi, 'diy_icon');
  const numBgSp = prepareSprite(nativeUi, 'num_bg');
  const eliteSp = prepareSprite(nativeUi, 'char_elite_gold_2');
  const footBgSp = prepareSprite(nativeUi, 'img_confirm_btn_bkg');
  const selectArrowSp = prepareSprite(nativeUi, 'select_doc_arrow');
  const selectChessSp = prepareSprite(nativeUi, 'select_doc_chess');
  const selectGlowSp = prepareSprite(nativeUi, 'select_glow');

  return html`<div class=${cx('screen prep-native prep-diy', confirmed && 'is-confirmed')} data-testid="diy-check">
    <${NativePrepareBackground} manifest=${nativeUi} />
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
          <div class="prep-radar-panel__hdr" aria-hidden="true">
            <span>STRONGHOLD PROTOCOL</span>
            <small>COLLABORATIVE SYSTEM</small>
          </div>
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
                ${isMe ? html`<i class="prep-pcard__arrow" aria-hidden="true"></i>` : null}
                <div class="prep-pcard__body">
                  <div class="prep-pcard__main">
                    <${PlayerAvatar} player=${p} self=${isMe} size="sm" />
                    <div class="prep-pcard__info">
                      <div class="prep-pcard__name">
                        <b>${p.name || t('博士')}</b>
                        <small>#${doctorNo(p.playerId)}</small>
                      </div>
                      ${pDone ? html`<span class="prep-pcard__sub"><span class="t-mint">${t('已就绪')}</span></span>` : null}
                    </div>
                  </div>
                  <button type="button"
                    class=${`prep-pcard__status${pDone ? ' is-done' : ''}${p.bandId ? ' is-clickable' : ''}`}
                    disabled=${!p.bandId}
                    title=${p.bandId ? `${gd.band(p.bandId)?.name || ''} · ${t('查看策略详情')}` : undefined}
                    onClick=${p.bandId ? () => setInspectBand({ player: p, band: gd.band(p.bandId) }) : undefined}>
                    ${p.bandId && teamCardSp ? html`<${NineSliceBg} sp=${teamCardSp} scale=${0.55} className="prep-pcard__statusbg" />` : null}
                    ${p.bandId ? html`<${BandIcon} bandId=${p.bandId} size="sm" />` : html`<span class="prep-pcard__dots">···</span>`}
                    ${p.bandId && checkTeamSp ? html`<img class="prep-pcard__zoom" src=${checkTeamSp.url} alt="" draggable=${false} />` : null}
                  </button>
                </div>
              </div>`;
            })}
          </div>
          <div class="prep-radar-panel__ftr" aria-hidden="true">PERSONNEL CHECKED</div>
        </div>
      </aside>

      <${NativeTacticalConnector} active=${!!confirmed} />

      <section class=${cx('prep-diy-right', confirmed && 'is-confirmed')}>
        <div class="prep-diy-tiers">
          ${confirmed ? html`<div class="prep-diy-confirmed-veil" aria-live="polite">
            ${selectGlowSp ? html`<img class="prep-diy-confirmed-veil__glow" src=${selectGlowSp.url} alt="" draggable=${false} />` : null}
            <div class="prep-diy-confirmed-veil__center">
              <div class="prep-diy-confirmed-veil__ico">
                ${selectArrowSp ? html`<img class="prep-diy-confirmed-veil__arr" src=${selectArrowSp.url} alt="" draggable=${false} />` : null}
                ${selectChessSp ? html`<img class="prep-diy-confirmed-veil__box" src=${selectChessSp.url} alt="" draggable=${false} />` : null}
              </div>
              <strong>${t('已选择自选编队')}</strong>
            </div>
          </div>` : null}
          ${groups.map((g) => {
            const cap = diyBringCap(limits, g.tier) ?? n;
            const got = g.ids.filter((id) => selected.has(id)).length;
            const levelArtSp = prepareSprite(nativeUi, `diy_choose_level_icon_${g.tier}_c`)
              || prepareSprite(nativeUi, `diy_choose_level_icon_${g.tier}_g`);
            const badgeSp = prepareSprite(nativeUi, `shop_level_icon_${g.tier}`)
              || prepareSprite(nativeUi, `chess_level_icon_${g.tier}`);

            return html`<section key=${g.tier} class=${`prep-diy-row is-tier-${g.tier}`}>
              <div class="prep-diy-cards">
                ${g.ids.length === 0 ? html`<div class="prep-diy-empty">
                  <span>${t('尚未编入 {tier} 阶自选干员', { tier: ROMAN[g.tier] || g.tier })}</span>
                </div>` : g.ids.map((id) => {
                  const pick = roster[id];
                  const rec = slotRecord(id, pick, pack);
                  const unit = data.get('backups')?.units?.[pick.charId];
                  const on = selected.has(id);
                  const grey = banned.has(id);
                  return html`<button key=${id} type="button"
                    class=${cx('prep-diy-card', on && 'is-on', grey && 'is-banned')}
                    data-testid="diy-check-card" data-slot=${id}
                    disabled=${!canEdit || grey}
                    aria-pressed=${on ? 'true' : 'false'}
                    title=${grey ? greyReason(rec) : (rec?.name || pick.charId)}
                    onClick=${() => toggle(id)}>
                    <div class="prep-diy-card__leftstrip" aria-hidden="true">
                      <span class="prep-diy-card__tier">
                        ${badgeSp ? html`<img src=${badgeSp.url} alt="" draggable=${false} />` : html`<b>${ROMAN[g.tier] || g.tier}</b>`}
                      </span>
                      ${eliteSp ? html`<img class="prep-diy-card__elite" src=${eliteSp.url} alt="" draggable=${false} />` : null}
                      <span class="prep-diy-card__lv num">60</span>
                    </div>
                    <div class="prep-diy-card__body">
                      <div class="prep-diy-card__artwrap">
                        <${OperatorImage} class="prep-diy-card__art" chess=${{ charId: pick.charId, assets: unit?.assets }} />
                        <span class="prep-diy-card__bonds">
                          ${(rec?.bonds || []).map((b) => html`<${BondGlyph} key=${b} bondId=${b} />`)}
                        </span>
                      </div>
                      <div class="prep-diy-card__foot">
                        <span class="prep-diy-card__stars" aria-hidden="true">★★★★★★</span>
                        <span class="prep-diy-card__name">${rec?.name || pick.charId}</span>
                        ${diyIcoSp ? html`<img class="prep-diy-card__diyico" src=${diyIcoSp.url} alt="" draggable=${false} />` : null}
                      </div>
                    </div>
                    ${grey ? html`<span class="prep-diy-card__ban">
                      ${banSp ? html`<img src=${banSp.url} alt="" draggable=${false} />` : html`<i>−</i>`}
                      <small>${t('本局禁用')}</small>
                    </span>` : null}
                  </button>`;
                })}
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
            </section>`;
          })}
        </div>

        <footer class="prep-diy-foot">
          <div class="prep-diy-foot__actions">
            <${NineSliceBg} sp=${footBgSp} scale=${0.72} className="prep-diy-foot__bg" />
            <${NativeReadyCounter} readyN=${readyN} totalN=${players.length} players=${players} myId=${myId}
              isReadyFn=${(p) => Array.isArray(picks?.[p.playerId])} manifest=${nativeUi} />
            <${NativeConfirmButton}
              label=${confirmed ? t('已就绪') : inMap ? t('准备就绪') : t('观战中')}
              variant="confirm"
              isReady=${!!confirmed}
              disabled=${!canEdit}
              loading=${busy}
              onClick=${() => confirm(shown)}
              testId="diy-check-confirm"
              manifest=${nativeUi} />
          </div>
        </footer>
      </section>
    </main>

    <${ExitModal} open=${exit} onClose=${() => setExit(false)} solo=${solo} />
    <${MatchInfoDialog} open=${infoOpen} onClose=${() => setInfoOpen(false)} model=${info} />
    <${Modal} open=${!!inspectBand?.band} onClose=${() => setInspectBand(null)}
      title=${inspectBand?.band?.name || t('策略详情')}
      micro=${inspectBand?.player?.name || 'STRATEGY'}>
      ${inspectBand?.band ? html`<div class="prep-diy-bandpop">
        <div class="prep-diy-bandpop__head">
          <${BandIcon} bandId=${inspectBand.band.bandId} size="lg" />
          <div class="prep-diy-bandpop__meta">
            <strong>${inspectBand.band.name}</strong>
            <div class="prep-diy-bandpop__hp"><span>${t('初始生命值')}</span><${LpTower} value=${inspectBand.band.totalHp} size="sm" /></div>
          </div>
        </div>
        ${inspectBand.band.effectName ? html`<b class="prep-diy-bandpop__eff">【${inspectBand.band.effectName}】</b>` : null}
        <${RichText} as="p" text=${highlightBondRows(inspectBand.band.descPrts || inspectBand.band.descRaw || inspectBand.band.desc)} class="prep-diy-bandpop__desc" />
      </div>` : null}
    <//>
  </div>`;
}
