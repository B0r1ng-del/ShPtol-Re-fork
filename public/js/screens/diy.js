import { chosenSkin } from '../ui/skins.js';
// 自选编队 (0.2.0 DIY; research 0.2.0 §2, the owner's decisions of 2026-10-05): the third tab of the 干员调配 overlay
// (screens/loadout.js). Four slots — 5阶 ×2, 6阶 ×2 — each filled with an operator: a 6★ the player owns outside the
// chess pool (any of its three skills, any module of its elite form but a 集成战略 one) or a prototype (原型干员, its skill
// and module locked as when it stands in). Only operators with a kit are listed (the server's welcome.diyKitted). The
// slot picker lists the legal picks of the slot's tier — avatar, name, class, the bonds derived from its factions, a
// 原型 / 已持有 tag —, an operator held by another slot greyed out with where it is. In the match the operator is sold
// only in this player's shop, from 调度中心 level 5 (tier 5) / 6 (tier 6), and fights with the pick (server/match/player
// /diy.js). Out of match: the next match takes the picks. The picks live in ui/loadoutSync.js (localStorage + room.diy);
// the model is ui/diyModel.js. Styles: css/screens/loadout.css (diy-*). An owned pick's card carries its operator's 潜能 /
// 练度 selects (0.2.2, screens/cultivation.js — the same per-operator settings as 干员调配, `ops`); a prototype has neither.

import { DIY_DRAFT_CANDIDATES } from '../../../shared/diyDraft.js';
import { useLayoutEffect, useState, useEffect, useMemo, useRef } from '../../vendor/hooks.module.js';
import { html, Icon, Button, TierChip } from '../ui/components.js';
import { Img, RichText, BondGlyph } from '../ui/gameComponents.js';
import { chessAvatarUrl, chessPortraitUrl, profIconUrl, bondIconUrl, subProfIconUrl, skillRecordIconUrl, moduleTypeIconUrl } from '../ui/assetUrls.js';
import { useHorizontalWheel } from '../ui/useHorizontalWheel.js';
import { data } from '../data.js';
import { operatorDefaultModule } from '../../../shared/operatorLoadoutDefaults.js';
import { MODULE_NONE, PROF_NAME, skillLabel, moduleBadge, fullTraitText, skillTags } from '../ui/loadoutModel.js';
import { diySlotList, pickChoices, pickOptions, slotRecord, defaultPick } from '../ui/diyModel.js';
import { SkinSection } from '../ui/skinPicker.js';
import { GrowthSection } from '../ui/growth.js';
import { OperatorVoice } from '../ui/operatorVoice.js';
// 皮肤 (docs/SKINS.md): the same self-contained section the 干员调配 detail draws, keyed by the operator being picked

import { LoadoutStats } from '../ui/loadoutStats.js';
import { CultivationSelects } from './cultivation.js';
import { ModuleInfo, ProfFilter, rowControlHit } from './loadoutSections.js';
import { t, N_ } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

/** The data the 自选 rules read (shared/diy.js): chess.json + backups.json (localized copies). */
export const diyData = () => ({ chess: data.get('chess'), backups: data.get('backups') });

/** A unit summary's avatar / portrait URL (a backups.json unit or a composed record). */
const avatarOf = (m, unit, elite = false) => chessAvatarUrl(m, unit && { charId: unit.charId, assets: { avatar: elite ? unit.assets?.avatarGolden : unit.assets?.avatar } });
const classLine = (u) => `${t(PROF_NAME[u?.profession] || '') || ''}${u?.subProfessionName ? ` · ${u.subProfessionName}` : ''}`;
const bondName = (id) => data.lookup('bonds', id)?.name || id;

/** The 原型 / 已持有 tag of a pick. */
function KindTag({ proto }) {
  return html`<span class=${cx('diy-tag', proto ? 'diy-tag--proto' : 'diy-tag--own')}>${proto ? t('原型') : t('已持有')}</span>`;
}

/** Bond chips (the bonds derived from the operator's factions; 协防 when none matches). */
function Bonds({ bonds }) {
  return html`<span class="diy-bonds">${(bonds || []).map((b) => html`<span key=${b} class="diy-bond"><${BondGlyph} bondId=${b} /><span>${bondName(b)}</span></span>`)}</span>`;
}

/** One slot: the pick (operator, class, bonds, skill, module, an owned pick's 潜能 / 练度) or an empty slot to fill. */
function SlotCard({ m, slot, pick, illegal, onOpen, onClear, ops = {}, onOps = null }) {
  const D = diyData();
  const rec = pick ? slotRecord(slot.slotId, pick, D) : null;
  const elite = pick ? slotRecord(slot.slotId, pick, D, { elite: true }) : null;
  const label = t('{tier}阶 自选', { tier: slot.tier });
  if (!rec) {
    return html`<div class=${cx('diy-slot', `diy-slot--t${slot.tier}`, 'is-empty', pick && 'is-bad')} data-slot=${slot.slotId}>
      <button type="button" class="diy-slot__fill" onClick=${() => onOpen(slot.slotId)} aria-label=${t('{slot}：选择干员', { slot: label })}>
        <${TierChip} tier=${slot.tier} size="sm" />
        <span class="diy-slot__plus"><${Icon} name="plus" /></span>
        <b>${t('选择干员')}</b>
        <small>${t('调度中心等级 {level} 起出现在商店', { level: slot.shopLevel })}</small>
      </button>
      ${pick ? html`<p class="diy-slot__bad"><${Icon} name="warn" />${t('这项自选在当前版本不可用，开局时会被移除')}</p>` : null}
    </div>`;
  }
  const proto = !!pick && D.backups?.diy?.prototypes?.[slot.tier]?.includes(pick.charId);
  const sk = rec.skill;
  const mod = elite?.module?.active ? elite.module : null;
  return html`<div class=${cx('diy-slot', `diy-slot--t${slot.tier}`, illegal && 'is-bad')} data-slot=${slot.slotId} data-char=${rec.charId}>
    <div class="diy-slot__art"><${Img} src=${m?.chars?.[rec.charId]?.skins?.[chosenSkin(rec.charId)]?.illust || m?.chars?.[rec.charId]?.skins?.[chosenSkin(rec.charId)]?.portrait || data.get('local')?.chars?.[rec.charId]?.illustE2 || data.get('local')?.chars?.[rec.charId]?.illust || m?.chars?.[rec.charId]?.illustE2 || m?.chars?.[rec.charId]?.illust || chessPortraitUrl(m, elite || rec)} fallback=${html`<b>${[...(rec.name || '?')][0]}</b>`} /></div>
    <div class="diy-slot__body">
      <div class="diy-slot__head"><${TierChip} tier=${slot.tier} size="sm" /><span class="diy-slot__label">${label}</span><${KindTag} proto=${proto} /></div>
      <b class="diy-slot__name">${rec.name}</b>
      <small class="diy-slot__class">${classLine(rec)}</small>
      <${Bonds} bonds=${rec.bonds} />
      <span class="diy-slot__kit" data-skill=${sk?.index ?? ''}>
        <${Img} src=${skillRecordIconUrl(m, sk, { empty: false })} class="diy-slot__sicon" fallback=${html`<b class="num">${skillLabel(sk?.index)}</b>`} />
        <span><b class="num">${skillLabel(sk?.index)}</b> ${sk?.name || ''}${proto ? html` <small class="t-dim">${t('（锁定）')}</small>` : null}</span>
      </span>
      <span class="diy-slot__kit" data-module=${mod ? mod.id : 'none'}>
        ${mod ? html`<${Img} src=${moduleTypeIconUrl(data.get('local'), mod.type)} class="diy-slot__micon" fallback=${html`<b class="num">${moduleBadge({ typeName: mod.type })}</b>`} />` : html`<span class="diy-slot__micon diy-slot__micon--none">—</span>`}
        <span>${mod ? html`<b class="num">${mod.type || ''}</b> ${mod.name || ''}` : t('不装备模组')} <small class="t-dim">${t('（精锐时生效）')}</small></span>
      </span>
      ${proto ? html`<small class="diy-slot__cult t-dim">${t('原型干员没有潜能与练度')}</small>`
        : onOps ? html`<span class="diy-slot__cult"><${CultivationSelects} charId=${rec.charId} ops=${ops} onSet=${onOps} /></span>` : null}
      <${OperatorVoice} charId=${rec.assets?.voice || rec.charId} />
      ${illegal ? html`<p class="diy-slot__bad"><${Icon} name="warn" />${t('这项自选在当前版本不可用，开局时会被移除')}</p>` : null}
    </div>
    <div class="diy-slot__acts">
      <${Button} variant="secondary" size="sm" icon="refresh" data-testid="diy-change" onClick=${() => onOpen(slot.slotId)}>${t('更换')}<//>
      <${Button} variant="ghost" size="sm" icon="close" data-testid="diy-clear" onClick=${() => onClear(slot.slotId)}>${t('清空')}<//>
    </div>
  </div>`;
}
/** One operator of the picker's list: the roster's quick choices write the draft (`onQuick`) instead of the stored
 *  loadout. `level` 'elite' shows the quick skills at Lv.7. A taken option disables every control and a prototype's
 *  cells are static. */
function OptionCard({ m, slot, opt, draft, selected, level = 'elite', onSel, onQuick }) {
  const u = opt.unit;
  const name = u?.name || opt.charId;
  const taken = !!opt.taken;
  const takenBy = taken ? diySlotList(diyData()).find((s) => s.slotId === opt.taken) : null;
  const D = diyData();
  const ch = pickChoices(opt.charId, slot.slotId, D);
  const def = ch ? defaultPick(opt.charId, slot.slotId, D) : null;
  // what the row shows as chosen: a prototype's locked selection, the draft's choice for the drafted operator, else the
  // operator's own default pick (what a fresh selection would start with — ui/diyModel.js defaultPick)
  const cur = (ch?.proto ? { skill: ch.locked?.skillIndex ?? null, module: ch.locked?.uniEquipId ?? null } : null)
    || (draft && draft.charId === opt.charId
      ? { skill: draft.skillIndex ?? def?.skill ?? null, module: draft.uniEquipId === undefined ? def?.module ?? null : draft.uniEquipId }
      : def) || { skill: null, module: null };
  const curMod = cur.module ?? MODULE_NONE;
  const slots = [0, 1, 2].map((i) => (ch && ch.skills[i]) || null);
  const pick = (patch) => onQuick(opt.charId, patch);
  // the card is one button; the guard is the shared, row-anchored one (screens/loadoutSections.js) so a click landing on
  // one of its own controls keeps that control's action instead of picking the operator again
  const onPick = (e) => { if (!taken && !rowControlHit(e)) onSel(opt.charId); };
  return html`<div role="listitem" data-char=${opt.charId}
      class=${cx('diy-opt', selected && 'is-sel', taken && 'is-taken')} onClick=${onPick}>
    <button type="button" class="diy-opt__pick" aria-pressed=${selected ? 'true' : 'false'} disabled=${taken}
        onClick=${() => onSel(opt.charId)} title=${takenBy ? t('已在{tier}阶自选中', { tier: takenBy.tier }) : name}>
      <span class="diy-opt__ava"><${Img} src=${avatarOf(m, u)} fallback=${html`<b>${[...name][0]}</b>`} /></span>
      <span class="diy-opt__txt">
        <span class="diy-opt__top"><b class="diy-opt__name">${name}</b><${KindTag} proto=${opt.proto} /></span>
        <small class="diy-opt__class"><${Img} src=${profIconUrl(m, u?.profession)} class="diy-opt__prof" />${classLine(u)}</small>
        <${Bonds} bonds=${opt.bonds} />
      </span>
      ${takenBy ? html`<span class="diy-opt__taken">${t('已在{tier}阶自选中', { tier: takenBy.tier })}</span>` : null}
    </button>
    <div class="diy-opt__quick lo-quick" role="group" aria-label=${t('选择技能')}>
      ${ch && ch.proto
        ? slots.map((s, i) => (s && s.index === cur.skill
          ? html`<span key=${s.index} class="lo-q lo-q--skill is-on" aria-label=${`${skillLabel(s.index)} · ${s.normal?.name || ''} · ${t('锁定')}`}><b class="num">${skillLabel(s.index)}</b></span>`
          : html`<span key=${`e${i}`} class="lo-q lo-q--empty" aria-hidden="true"></span>`))
        : slots.map((s, i) => (s
          ? html`<button type="button" key=${s.index} class=${cx('lo-q', 'lo-q--skill', s.index === cur.skill && 'is-on')}
              data-skill=${s.index} aria-pressed=${s.index === cur.skill ? 'true' : 'false'} disabled=${taken}
              title=${`${skillLabel(s.index)} · ${(level === 'elite' ? s.elite || s.normal : s.normal || s.elite)?.name || ''}`}
              onClick=${() => pick({ skillIndex: s.index })}><b class="num">${skillLabel(s.index)}</b></button>`
          : html`<span key=${`e${i}`} class="lo-q lo-q--empty" aria-hidden="true"></span>`))}
    </div>
    <div class="diy-opt__quick lo-quick" role="group" aria-label=${t('选择模组')} title=${t('模组仅在精锐形态生效')}>
      ${ch && ch.proto
        ? [html`<span key="locked" class="lo-q lo-q--mod is-on" aria-label=${curMod === MODULE_NONE ? t('不装备模组') : curMod}><b class="num">${curMod === MODULE_NONE ? '—' : moduleBadge(ch.modules.find((x) => x.uniEquipId === cur.module)?.rec || null, curMod)}</b></span>`]
        : [html`<button type="button" key="none" class=${cx('lo-q', 'lo-q--mod', curMod === MODULE_NONE && 'is-on')}
            data-module=${'none'} aria-pressed=${curMod === MODULE_NONE ? 'true' : 'false'} disabled=${taken}
            title=${t('不装备模组')} onClick=${() => pick({ uniEquipId: null })}><b class="num">—</b></button>`,
          ...(ch?.modules || []).map((x) => html`<button type="button" key=${x.uniEquipId}
            class=${cx('lo-q', 'lo-q--mod', curMod === x.uniEquipId && 'is-on')} data-module=${x.uniEquipId}
            aria-pressed=${curMod === x.uniEquipId ? 'true' : 'false'} disabled=${taken}
            title=${`${x.rec?.typeName || ''} · ${x.rec?.name || x.uniEquipId}`}
            onClick=${() => pick({ uniEquipId: x.uniEquipId })}><b class="num">${moduleBadge(x.rec, x.uniEquipId)}</b></button>`) ]}
    </div>
  </div>`;
}
function SkillRow({ m, s, on, locked, onPick, level }) {
  const rec = level === 'elite' ? s.elite || s.normal : s.normal || s.elite;
  const tags = skillTags(rec);
  return html`<button type="button" role="radio" aria-checked=${on ? 'true' : 'false'} data-skill=${s.index} disabled=${locked}
      class=${cx('diy-choice', 'lo-skill', on && 'is-on')} onClick=${() => { if (!locked) onPick(s.index); }}>
    <span class="diy-choice__icon"><${Img} src=${skillRecordIconUrl(m, rec, { empty: false })} fallback=${html`<b class="num">${skillLabel(s.index)}</b>`} /></span>
    <span class="diy-choice__body">
      <span class="diy-choice__head"><b class="num">${skillLabel(s.index)}</b><b>${rec?.name || ''}</b>${on ? html`<span class="lo-badge lo-badge--on"><${Icon} name="check" />${locked ? t('锁定') : t('已选择')}</span>` : null}</span>
      <span class="diy-choice__tags"><span>${tags.sp}</span>${!tags.passive ? html`<span>${t('初始')} ${tags.init} · ${t('消耗')} ${tags.cost}</span>` : null}${tags.duration ? html`<span>${tags.duration}</span>` : null}</span>
      <${RichText} as="span" class="diy-choice__desc" text=${rec?.descRaw || rec?.desc || ''} />
    </span>
  </button>`;
}

/** A module choice of an owned pick (不装备 or a module of the elite form). */
function ModuleRow({ id, rec, on, locked, onPick }) {
  const none = id == null;
  const talents = rec && Array.isArray(rec.talentChanges) ? rec.talentChanges.filter((x) => x && x.desc && !x.hidden) : [];
  // the trait this module gives: the class trait (or the module's rewrite), then its extra line (item 16.2)
  const trait = rec?.traitOverride ? fullTraitText(rec.traitOverride) || null : null;
  return html`<button type="button" role="radio" aria-checked=${on ? 'true' : 'false'} data-module=${none ? 'none' : id} disabled=${locked}
      class=${cx('diy-choice', 'diy-choice--mod', 'lo-mod', on && 'is-on')} onClick=${() => { if (!locked) onPick(id); }}>
    <span class="diy-choice__icon">${none ? html`<b>—</b>` : html`<${Img} src=${moduleTypeIconUrl(data.get('local'), rec.typeName)} fallback=${html`<b class="num">${moduleBadge(rec)}</b>`} />`}</span>
    <span class="diy-choice__body">
      <span class="diy-choice__head">${none ? html`<b>${t('不装备')}</b>` : html`<b class="num">${rec.typeName || ''}</b><b>${rec.name || id}</b>`}${on ? html`<span class="lo-badge lo-badge--on"><${Icon} name="check" />${locked ? t('锁定') : t('已选择')}</span>` : null}</span>
      ${trait ? html`<${RichText} as="span" class="diy-choice__desc" text=${trait} />` : null}
      ${talents.map((x, i) => html`<${RichText} key=${i} as="span" class="diy-choice__desc" text=${x.descRaw || x.desc} />`)}
    </span>
  </button>`;
}

/**
 * The slot picker: the legal operators of the slot's tier (prototypes first, then the owned 6★; a 原型 / 已持有 filter and
 * a search), the chosen one's skill / module (an owned pick) or its locked selection (a prototype), 确认 / 取消. The
 * state (filter, search, the draft pick) lives here; DiyPickerView draws it.
 * @param {{ m: any, slot: any, picks: Record<string, any>, kitted: string[]|null, onDone: (pick: any) => void, onClose: () => void }} props
 */
export function DiyPicker(props) {
  const [previewLevel, setPreviewLevel] = useState('elite');
  const cur = props.picks[props.slot.slotId] || null;
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState(cur ? { ...cur } : null);
  /*
   * 潜能 / 练度 panel data: data/effects.json (247 KB) is fetched LAZILY — only once a pick is actually open (the 练度
   * multipliers come from that file, and hard-coding them would drift from what the sim applies). `data.load` caches it.
   * Loaded here, in the one hook-carrying component: DiyPickerView stays hook-free so the tests can draw it.
   */
  const [effects, setEffects] = useState(null);
  useEffect(() => {
    if (!draft || effects) return undefined;
    let live = true;
    data.load('effects').then(() => { if (live) setEffects(data.get('effects')); }).catch(() => { /* the controls render disabled */ });
    return () => { live = false; };
  }, [draft, effects]);
  // Esc cancels only the picker, like its 取消 (GitHub #284, idea from PR #286); the 干员调配 overlay's own Esc skips
  // while a picker is open, and a dialog over the picker (导入) still takes Esc first. A layout effect: the listener is
  // attached in the same commit as the picker (a plain effect waits for the next frame, and an Esc pressed in between
  // was swallowed — the overlay skipped it, the picker did not hear it yet; the 0.2.2 full browser pass)
  useLayoutEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      props.onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [props.onClose]);
  return DiyPickerView({ ...props, previewLevel, onPreviewLevel: setPreviewLevel, filter, query, draft, onFilter: setFilter, onQuery: setQuery, onDraft: setDraft, effects });
}

/**
 * The picker's view (no hooks: the tests draw it): `filter` 'all' | 'proto' | 'owned', `query`, `draft` the pick being
 * made (null = none chosen yet) and their setters.
 */
export function DiyPickerView({ m, slot, picks, kitted, onDone, onClose, filter, prof = null, onProf = () => {}, query, draft, onFilter: setFilter, onQuery: setQuery, onDraft: setDraft, ops = {}, onOps = null, previewLevel = 'elite', onPreviewLevel = () => {}, candidateTier = null, effects = null }) {
  const D = diyData();
  const cur = picks[slot.slotId] || null;
  const options = pickOptions(slot.slotId, candidateTier ? {} : picks, D, kitted).map(option => {
    if (!candidateTier) return option;
    const used = candidateTier.find(pick => pick.charId === option.charId && pick.charId !== cur?.charId);
    return { ...option, taken: used ? slot.slotId : null };
  });
  const q = query.trim().toLowerCase();
  const list = options.filter((o) => (!prof || o.unit?.profession === prof) && (filter === 'all' || (filter === 'proto') === o.proto)
    && (!q || [o.unit?.name, o.unit?.appellation, o.unit?.subProfessionName, t(PROF_NAME[o.unit?.profession] || ''), ...o.bonds.map(bondName)].some((x) => typeof x === 'string' && x.toLowerCase().includes(q))));
  const ch = draft ? pickChoices(draft.charId, slot.slotId, D) : null;
  const sel = (charId) => {
    if (draft?.charId === charId) return;
    setDraft(cur && cur.charId === charId ? { ...cur } : defaultPick(charId, slot.slotId, D));
  };
  // a row's quick choice writes the DRAFT (确认 saves it, 取消 / Esc drop it) — the picker's one semantic difference
  // from the roster, whose quick choices write the stored loadout
  const quick = (charId, patch) => {
    const base2 = draft && draft.charId === charId ? draft : defaultPick(charId, slot.slotId, D);
    setDraft({ ...base2, ...patch });
  };
  const lk = ch?.locked || null;
  const skillOn = ch ? (ch.proto ? lk?.skillIndex : draft.skillIndex) : null;
  const modOn = ch ? (ch.proto ? lk?.uniEquipId ?? null : draft.uniEquipId === undefined
    ? operatorDefaultModule(draft.charId, ch.modules) : draft.uniEquipId ?? null) : null;
  const unit = draft ? D.backups?.units?.[draft.charId] : null;
  const label = t('{tier}阶 自选', { tier: slot.tier });
  const potential = ops[draft?.charId]?.potential ?? 6;
  const base = draft ? slotRecord(slot.slotId, draft, D, { potential }) : null;
  const golden = draft ? slotRecord(slot.slotId, draft, D, { elite: true, potential }) : null;
  const previewEntries = base ? { [base.baseId || base.chessId]: { skill: skillOn, module: modOn || 'none' } } : {};
  const previewChess = (id) => id === golden?.chessId ? golden : base;
  return html`<section class="diy-pick" role="dialog" aria-label=${t('{slot}：选择干员', { slot: label })} data-testid="diy-picker" data-slot=${slot.slotId}>
    <header class="diy-pick__head">
      <${TierChip} tier=${slot.tier} size="sm" /><b>${label}</b>
      <span class="diy-pick__note">${slot.tier === 5 ? t('6★ 原型干员与持有的 6★ 干员，另有 4★ 原型干员（先锋、特种除外）') : t('6★ 原型干员与持有的 6★ 干员')}</span>
      <button type="button" class="diy-pick__x" aria-label=${t('关闭')} onClick=${onClose}><${Icon} name="close" /></button>
    </header>
    <div class="diy-pick__bar">
      <div class="lo-chips" role="group" aria-label=${t('筛选')}>
        ${[['all', t('全部')], ['proto', t('原型')], ['owned', t('已持有')]].map(([k, text]) => html`<button key=${k} type="button" class=${cx('lo-chip', filter === k && 'is-on')}
          aria-pressed=${filter === k ? 'true' : 'false'} data-filter=${k} onClick=${() => setFilter(k)}>${text}</button>`)}
      </div>
      <${ProfFilter} m=${m} prof=${prof} onProf=${onProf} />
      <input type="search" class="diy-pick__search" id="diy-pick-search" name="diyOperatorSearch" value=${query} placeholder=${t('搜索干员 / 职业 / 盟约')} aria-label=${t('搜索干员 / 职业 / 盟约')}
        onInput=${(e) => setQuery(String(e.currentTarget.value).slice(0, 24))} />
    </div>
    <div class="diy-pick__main">
      <div class="diy-pick__list" role="listbox" aria-label=${t('可选干员')}>
        ${kitted == null ? html`<p class="lo-empty t-dim">${t('连接服务器后才能选择自选干员')}</p>`
          : list.length ? list.map((o) => html`<${OptionCard} key=${o.charId} m=${m} slot=${slot} opt=${o} draft=${draft} selected=${draft?.charId === o.charId} level=${previewLevel} onSel=${sel} onQuick=${quick} />`)
            : html`<p class="lo-empty t-dim">${t('没有符合条件的干员')}</p>`}
      </div>
      <div class="diy-pick__detail">
        ${ch && unit ? html`
          <div class="diy-pick__who">
            <span class="diy-pick__ava"><${Img} src=${avatarOf(m, unit, true)} fallback=${html`<b>${[...(unit.name || '?')][0]}</b>`} /></span>
            <span class="diy-pick__wtxt"><b>${unit.name}</b><small>${classLine(unit)}</small></span>
            <${KindTag} proto=${ch.proto} />
          </div>
          ${/* 外观 (docs/SKINS.md) sits under this operator's name, on the operator being picked rather than on the
               slot card: the appearance belongs to the operator and the choice is made while picking one. The key is
               draft.charId, which is what the manifest groups skins under and what the server stores
               (ps.skins[charId]), so a slot fielded as its golden form keeps it. The 0.3.1 picker keeps 潜能与练度
               next, then 局内数值 / 技能 / 模组 — the same place the 干员调配 detail puts the section. */ null}
          <${SkinSection} charId=${draft.charId} />
          ${!ch.proto && onOps ? html`<section class="lo-sec"><header class="lo-sec__head"><h3>${t('潜能与练度')}</h3></header><${CultivationSelects} charId=${draft.charId} ops=${ops} onSet=${onOps} /></section>` : null}
          <${LoadoutStats} base=${base} golden=${golden} entries=${previewEntries} level=${previewLevel}
            onLevel=${onPreviewLevel} getChess=${previewChess} ops=${ch.proto ? null : ops} />
          <h4 class="diy-pick__sec">${t('技能')}${ch.proto ? html`<small>${t('原型干员的技能与补位时一致，不可更改')}</small>` : null}</h4>
          <div role="radiogroup" aria-label=${t('选择技能')} class="diy-pick__choices">
            ${ch.skills.filter((s) => !ch.proto || s.index === skillOn).map((s) => html`<${SkillRow} key=${s.index} m=${m} s=${s} level=${previewLevel} on=${s.index === skillOn} locked=${ch.proto}
              onPick=${(i) => setDraft({ ...draft, skillIndex: i })} />`)}
          </div>
          <h4 class="diy-pick__sec">${t('模组')}<small>${t('精锐时生效 · 模组等级 {stage}', { stage: ch.stage })}</small></h4>
          <div role="radiogroup" aria-label=${t('选择模组')} class="diy-pick__choices">
            ${ch.proto
              ? html`<${ModuleRow} id=${modOn} rec=${modOn ? ch.elite.modules?.find((x) => x.uniEquipId === modOn) || null : null} on=${true} locked=${true} onPick=${() => {}} />`
              : [html`<${ModuleRow} key="none" id=${null} rec=${null} on=${modOn == null} locked=${false} onPick=${() => setDraft({ ...draft, uniEquipId: null })} />`,
                ...ch.modules.map((x) => html`<${ModuleRow} key=${x.uniEquipId} id=${x.uniEquipId} rec=${x.rec} on=${modOn === x.uniEquipId} locked=${false}
                  onPick=${(id) => setDraft({ ...draft, uniEquipId: id })} />`)]}
          </div>
          ${/* the roster's own card (screens/loadoutSections.js): the class trait first, the module's line under 特性追加.
               Drawn from the same component so the picker cannot drift from 干员调配. */ null}
          <${ModuleInfo} m=${m} golden=${golden} potential=${potential}
            opt=${{ id: modOn ?? 'none', rec: modOn ? ch.modules.find((x) => x.uniEquipId === modOn)?.rec || null : null }} />
          ${/*
             * 潜能 / 练度 (owner:「保留然后加进自选编队里」).
             *
             * 放在技能 / 模组**之后**、语音之前:它和那两个一样是**数值**配置(潜能改属性与天赋、练度乘 ATK/DEF/HP),
             * 而语音 / 换装是外观。同一类的东西挨着。
             *
             * ⚠ 不传 `title`:面板自身已经有「潜能」和「练度」两个小标题,再加一个「潜能 / 练度」是重复
             * (owner:「把红圈的去掉 太重复了」)。干员调配那边是页签,标题由页签给出,同样不需要。
             *
             * 设置按 `charId` 存在共享的 `ops` 里(ui/loadoutSync.js),所以**干员调配那边设过的话这里显示的是同一个值** ——
             * 一名玩家持有的干员只有一个,不管他是当本体上场还是填进自选位。
             *
             * `proto`(原型干员)不设:那不是玩家持有的干员(官方「未持有的特许按1潜」+0 %),面板会说明而不是给一对死控件。
             */ null}
          <${GrowthSection} chess=${{ charId: draft?.charId }} effects=${effects} proto=${!!ch.proto} />
          ${/*
             * 语音**不可折叠** (owner:「把语音的折叠取消」):这块详情面板本来就不长,而折叠栏让玩家以为语音没内容 ——
             * 这里和「干员调配」不同,那边是一整屏的设置,折叠有意义。
             */ null}
          ${/*
             * 换装在**这里**也放一份 (owner:「让自选编队干员跟随语音功能 将换肤加这里呗」).
             *
             * 语音下面、同一个详情面板里,理由和语音一样:自选编队是在这一屏挑的干员,挑完想顺手换装,不该再
             * 切到「干员调配」去找同一个干员。
             *
             * 传的是 `{ chessId: 槽位id, charId: 选中的干员 }`:
             *   · `charId` 用来列出**这个干员**有哪些皮肤;
             *   · `chessId` 是**存储键** —— 和干员调配那边一致(那边存的是棋子的 id),提交时服务端再把它
             *     归一成干员的 charId(见 server/lobby.js freezeSkins 的 DIY 分支)。
             */ null}
          <${SkinSection} chess=${{ chessId: slot.slotId, charId: draft?.charId }} />`
          : html`<p class="lo-empty t-dim">${t('选择一名干员以查看详情')}</p>`}
      </div>
    </div>
    <footer class="diy-pick__foot">
      <${Button} variant="ghost" onClick=${onClose}>${t('取消')}<//>
      <${Button} variant="primary" icon="check" data-testid="diy-confirm" disabled=${!ch} onClick=${() => onDone(ch.proto ? { charId: draft.charId } : draft)}>${t('确认')}<//>
    </footer>
  </section>`;
}

/**
 * The tab's body: the four slots by tier, and the picker of the slot being filled (`picking`, kept here).
 * @param {{ m: any, picks: Record<string, any>, legal: Record<string, any>, kitted: string[]|null,
 *   onSet: (slotId: string, pick: any) => void, ops?: Record<string, any>,
 *   onOps?: ((charId: string, patch: { potential?: number, cultivate?: number }) => void) | null }} props
 *   `ops` / `onOps`: the stored 潜能 / 练度 and their setter (0.2.2 — an owned pick's card shows its selects)
 */
const nativeDiy = name => '/assets/ui/native-dispatch/' + name + '.png';

export function PresetOperatorCard({ m, tier, record, elite, number, active, selected, unavailable, disabled, badge, onActivate, onToggle }) {
  const name = record.name || record.charId;
  const profile = subProfIconUrl(m, record) || profIconUrl(m, record.profession);
  const skill = record.skill;
  const mod = elite?.module;
  const skin = m?.chars?.[record.charId]?.skins?.[chosenSkin(record.charId)];
  const portrait = chessPortraitUrl(m, elite || record);
  const fallback = html`<${Img} class="diy-native-card__portrait" src=${avatarOf(m, record)}
    alt="" fallback=${html`<b class="diy-native-card__portrait-fallback">${[...name][0]}</b>`} />`;
  return html`<article class=${cx('diy-native-card', active && 'is-inspected', number && 'is-picked', selected && 'is-draft-selected', unavailable && 'is-draft-unavailable')} data-char=${record.charId}>
    <button type="button" class="diy-native-card__select" aria-label=${name} aria-pressed=${onToggle ? !!(selected || number) : undefined}
      disabled=${disabled} onClick=${onActivate}>
      <span class="diy-native-card__rail">
        <${Img} class="diy-native-card__tier" src=${nativeDiy('chess_level_icon_' + tier)} alt=${t('{tier}阶', { tier })} />
        <span class="diy-native-card__levels">
          <span><${Img} src=${nativeDiy('char_elite_base_0')} alt=${t('普通')} />${record.status?.level ?? 1}</span>
          <span><${Img} src=${nativeDiy('char_elite_base_2')} alt=${t('精锐')} />${elite?.status?.level ?? 60}</span>
        </span>
      </span>
      <span class="diy-native-card__image">
        <${Img} class="diy-native-card__portrait" src=${skin?.portrait || portrait} alt=""
          fallback=${skin?.portrait && skin.portrait !== portrait
            ? html`<${Img} class="diy-native-card__portrait" src=${portrait} alt="" fallback=${fallback} />` : fallback} />
        ${profile ? html`<${Img} class="diy-native-card__prof" src=${profile} alt=${classLine(record)} />` : null}
        <span class="diy-native-card__kit">
          <${Img} src=${skillRecordIconUrl(m, skill, { empty: false })} alt=${skill?.name || ''}
            fallback=${html`<b class="diy-native-card__kit-empty">${skill ? skillLabel(skill.index) : '—'}</b>`} />
          <${Img} src=${mod?.active ? moduleTypeIconUrl(data.get('local'), mod.typeName || mod.type) || nativeDiy('icon_equip_non')
            : nativeDiy('icon_equip_non')} alt=${mod?.name || t('不装备模组')} />
        </span>
        ${number ? html`<b class="diy-native-card__number">${number}</b>` : null}
      </span>
      <span class="diy-native-card__label">
        ${record.rarity ? html`<${Img} class="diy-native-card__rarity" src=${nativeDiy('rarity_' + Math.max(0, record.rarity - 1))} alt="" />` : null}
        <b>${name}</b>
        <span class="diy-native-card__bonds">
          ${(record.bonds || []).map(id => html`<${Img} key=${id} src=${bondIconUrl(m, id)} alt=${bondName(id)} title=${bondName(id)}
            fallback=${html`<span>${[...bondName(id)][0]}</span>`} />`)}
        </span>
      </span>
    </button>
    ${unavailable ? html`<span class="diy-native-card__unavailable">${t('本局禁用')}</span>` : null}
    ${badge ? html`<button type="button" class="diy-native-card__inspect" aria-label=${name + ' · ' + t('查看')} title=${t('查看')}
      onClick=${badge}><${Icon} name="info" /></button>` : null}
  </article>`;
}

function DiyPresetEditor({ m, slot, initial, kitted, onConfirm, onCancel, ops, onOps }) {
  const [picked, setPicked] = useState(() => initial.slice());
  const [focus, setFocus] = useState(initial[0]?.charId ?? null);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('bond');
  const [level, setLevel] = useState('elite');
  const scroll = useRef(null);
  const D = diyData();
  useHorizontalWheel(scroll);
  useLayoutEffect(() => {
    const escape = event => {
      if (event.key !== 'Escape' || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('.modal')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onCancel();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [onCancel]);
  const options = useMemo(() => pickOptions(slot.slotId, {}, D, kitted), [slot.slotId, D.chess, D.backups, kitted]);
  const defaults = useMemo(() => new Map(options.map(({charId}) => [charId, defaultPick(charId, slot.slotId, D)])), [options]);
  const current = picked.find(pick => pick.charId === focus) ?? defaults.get(focus);
  const base = current ? slotRecord(slot.slotId, current, D, { potential: ops?.[focus]?.potential }) : null;
  const elite = current ? slotRecord(slot.slotId, current, D, { elite: true, potential: ops?.[focus]?.potential }) : null;
  const choices = current ? pickChoices(focus, slot.slotId, D) : null;
  const search = query.trim().toLowerCase();
  const visible = search ? options.filter(row => [row.unit?.name, row.unit?.appellation, classLine(row.unit), ...row.bonds.map(bondName)]
    .some(text => String(text || '').toLowerCase().includes(search))) : options;
  const skill = choices?.proto ? choices.locked?.skillIndex : current?.skillIndex;
  const moduleId = choices?.proto ? choices.locked?.uniEquipId : current?.uniEquipId;
  const validFocused = !!base && !!choices;
  const patchPick = patch => setPicked(rows => rows.map(pick => pick.charId === focus ? { ...pick, ...patch } : pick));
  const toggle = id => {
    setFocus(id);
    if (picked.some(row => row.charId === id)) setPicked(rows => rows.filter(pick => pick.charId !== id));
    else if (picked.length < DIY_DRAFT_CANDIDATES && defaults.has(id)) setPicked(rows => [...rows, defaults.get(id)]);
  };
  const setFocused = id => { setFocus(id); setLevel('elite'); };
  return html`<section class="diy-pick diy-native-editor" role="dialog" aria-modal="true"
    aria-label=${t('自选编队')} data-testid="diy-picker" data-tier=${slot.tier}>
    <aside class="diy-native-editor__left">
      <${Button} variant="ghost" icon="chevronLeft" class="diy-native-editor__back" onClick=${onCancel}
        aria-label=${t('取消')} title=${t('返回')} />
      ${validFocused ? html`
        <h2 class="diy-native-editor__name">${base.name}<small>${classLine(base)}</small></h2>
        <${LoadoutStats} base=${base} golden=${elite} entries=${{}} level=${level} onLevel=${setLevel}
          getChess=${id=>id===elite?.chessId?elite:base} ops=${choices.proto?null:ops} />
        <nav class="diy-native-editor__tabs">
          ${[['bond',N_('卫戍协议')],['skill',N_('技能')],['build',N_('分支')]].map(([id,label])=> html`<button type="button" key=${id}
            aria-pressed=${section===id} onClick=${()=>setSection(id)}>${t(label)}${id==='build'?'+':''}</button>`)}
        </nav>
        <div class="diy-native-editor__content">
        ${section === 'bond' ? html`
          ${(base.bonds || []).map(id => {
            const bond=data.lookup('bonds',id);
            return html`<section key=${id} class="diy-native-editor__bond"><${Img} src=${bondIconUrl(m,id)} alt="" />
              <div><b>${bondName(id)}</b><${RichText} text=${bond?.descRaw || bond?.desc || ''} /></div></section>`;
          })}`
        : section === 'skill' ? html`
          <h3>${t('技能')}</h3>
          <div role="radiogroup" aria-label=${t('选择技能')}>
            ${choices.skills.filter(row=>!choices.proto||row.index===skill).map(row=> html`<${SkillRow} key=${row.index}
              m=${m} s=${row} on=${row.index===skill} locked=${choices.proto||!picked.some(pick=>pick.charId===focus)}
              level=${level} onPick=${index=>patchPick({skillIndex:index})}/>`)}
          </div>
          <h3>${t('模组')}</h3>
          <div role="radiogroup" aria-label=${t('选择模组')}>
            ${(choices.proto ? choices.modules.filter(row=>row.uniEquipId===moduleId)
              : [{uniEquipId:null,rec:null}, ...choices.modules]).map(row=>html`<${ModuleRow} key=${row.uniEquipId??'none'}
                id=${row.uniEquipId} rec=${row.rec} on=${row.uniEquipId===moduleId}
                locked=${choices.proto||!picked.some(pick=>pick.charId===focus)} onPick=${uniEquipId=>patchPick({uniEquipId})}/>`)}
          </div>`
        : html`${!choices.proto && onOps ? html`<${CultivationSelects} charId=${focus} ops=${ops} onSet=${onOps}/>` : null}
          <${GrowthSection} chess=${base} effects=${data.get('effects')} proto=${choices.proto} />
          <${SkinSection} chess=${{ chessId: slot.slotId, charId: focus }} />
          <${OperatorVoice} charId=${base.assets?.voice || focus} />`}
        </div>`
        : html`<p class="diy-native-editor__placeholder">${t('选择一名干员以查看详情')}</p>`}
    </aside>
    <header class="diy-native-editor__head">
      <label><input type="search" aria-label=${t('搜索干员 / 职业 / 盟约')} placeholder=${t('搜索干员 / 职业 / 盟约')} onInput=${e=>setQuery(e.currentTarget.value)} /></label>
      <div><strong>${t('自选编队')} ${ROMAN[slot.tier]}</strong><small>${t('已选择')}</small>
        <b class="num" data-testid="diy-native-selected">${picked.length}/${DIY_DRAFT_CANDIDATES}</b></div>
    </header>
    <div class="diy-native-editor__scroller" ref=${scroll}>
      <div class="diy-native-editor__cards">
        ${kitted == null ? html`<p>${t('连接服务器后才能选择自选干员')}</p>`
          : visible.length ? visible.map(({charId}) => {
            const order = picked.findIndex(row=>row.charId===charId);
            const pick = picked[order] ?? defaults.get(charId);
            const record = slotRecord(slot.slotId, pick, D);
            const golden = slotRecord(slot.slotId, pick, D, {elite:true});
            return record ? html`<${PresetOperatorCard} key=${charId} m=${m} tier=${slot.tier} record=${record} elite=${golden}
              number=${order+1} active=${focus===charId} disabled=${order<0 && picked.length>=DIY_DRAFT_CANDIDATES}
              onActivate=${()=>toggle(charId)} onToggle=${true} badge=${()=>setFocused(charId)} />` : null;
          }) : html`<p>${t('没有符合条件的干员')}</p>`}
      </div>
    </div>
    <footer class="diy-native-editor__foot">
      <${Button} variant="ghost" icon="close" onClick=${()=>setPicked([])} disabled=${picked.length===0}>${t('清空选择')}<//>
      <span></span>
      <${Button} variant="ghost" onClick=${onCancel}>${t('取消')}<//>
      <${Button} variant="primary" icon="check" data-testid="diy-confirm" onClick=${()=>onConfirm(picked)}>${t('确认')}<//>
    </footer>
  </section>`;
}

export function DiyCandidatesPanel({ m, rows, kitted, onChange, onClose, ops, onOps, actions }) {
  const [tier, setTier] = useState(null);
  const D = diyData();
  const slots = diySlotList(D);
  const tiers = [5, 6];
  const active = slots.find(row => row.tier === tier);
  return html`<main class="diy diy-presets diy-native-presets" data-testid="diy">
    <span class="diy-native-presets__corner diy-native-presets__corner--tr" aria-hidden="true"></span>
    <span class="diy-native-presets__corner diy-native-presets__corner--br" aria-hidden="true"></span>
    <span class="diy-native-presets__corner diy-native-presets__corner--bl" aria-hidden="true"></span>
    <button type="button" class="diy-native-presets__close" onClick=${onClose} aria-label=${t('返回')} autofocus>
      <img src=${nativeDiy('pop_close_btn')} alt="" draggable=${false} />
    </button>
    <header class="diy-native-presets__heading">
      <h2><img src=${nativeDiy('diy_icon')} alt="" draggable=${false} />${t('选择自选编队')}</h2>
      <p>${t('可额外编入自选干员。每次模拟开始时，可从中选择每等阶各2名，至多4名干员进入模拟。')}</p>
    </header>
    <div class="diy-native-presets__rows">
      ${tiers.map(value => {
        const slot = slots.find(row => row.tier === value);
        if (!slot) return null;
        return html`<section class="diy-native-presets__row" key=${value} data-tier=${value}>
          <button type="button" class="diy-native-presets__tier" aria-label=${t('{tier}阶 自选', {tier:value})} onClick=${()=>setTier(value)}>
            <img src=${nativeDiy('pop_diy_level_' + value + '_tag_short')} alt="" draggable=${false} />
          </button>
          <div class="diy-native-presets__cards">
            ${Array.from({length:DIY_DRAFT_CANDIDATES}, (_, index) => {
              const pick = rows[value][index];
              const record = pick && slotRecord(slot.slotId,pick,D);
              return record ? html`<${PresetOperatorCard} key=${index} m=${m} tier=${value} record=${record}
                elite=${slotRecord(slot.slotId,pick,D,{elite:true})} onActivate=${()=>setTier(value)} />`
                : html`<button type="button" key=${index} class="diy-native-presets__add diy-slot__fill"
                  aria-label=${t('{slot}：选择干员', {slot:t('{tier}阶 自选', {tier:value})})} onClick=${()=>setTier(value)}>
                    <img src=${nativeDiy('pop_diy_item_add')} alt="" draggable=${false} />
                  </button>`;
            })}
          </div>
        </section>`;
      })}
    </div>
    ${actions ? html`<details class="diy-native-presets__actions" inert=${active ? true : undefined}>
      <summary aria-label=${t('更多')} title=${t('更多')}>···</summary>${actions}
    </details>` : null}
    ${active ? html`<${DiyPresetEditor} key=${tier} m=${m} slot=${active} initial=${rows[tier]} kitted=${kitted}
      ops=${ops} onOps=${onOps} onCancel=${()=>setTier(null)} onConfirm=${next=>{onChange({...rows,[tier]:next});setTier(null);}} />` : null}
  </main>`;
}




export function DiyPanel(props) {
  const [picking, setPicking] = useState(null);
  return DiyPanelView({ ...props, picking, onPicking: setPicking });
}

/** The tab's view (no hooks: the tests draw it): `picking` = the slot being filled, or null. */
export function DiyPanelView({ m, picks, legal, kitted, onSet, picking, onPicking: setPicking, ops = {}, onOps = null }) {
  const slots = diySlotList(diyData());
  const slot = picking ? slots.find((s) => s.slotId === picking) : null;
  const tiers = [...new Set(slots.map((s) => s.tier))];
  return html`<main class="diy" data-testid="diy">
    <div class="own__bar">
      <p class="own__lead">${t('5阶与6阶各有两个自选名额：选择持有的 6★ 干员（任选技能与模组）或原型干员（技能锁定）。自选干员只出现在你自己的商店里，调度中心达到该阶等级后才会刷新，价格与同阶干员相同；盟约按干员实际所属阵营分配，没有特质。')}</p>
      <p class="own__lead">${t('每个自选位最多持有5张干员（精二占3张），四位共20张；不会随人数翻倍。出售或销毁后返还名额。')}</p>
    </div>
    <div class="diy__body">
      ${tiers.map((tier) => html`<section key=${tier} class="own-tier diy-tier" data-tier=${tier} aria-label=${t('{tier}阶', { tier })}>
        <h3 class="own-tier__head"><${TierChip} tier=${tier} size="sm" /><span class="num">${ROMAN[tier]}</span><span>${t('阶')}</span></h3>
        <div class="diy-grid">
          ${slots.filter((s) => s.tier === tier).map((s) => html`<${SlotCard} key=${s.slotId} m=${m} slot=${s} pick=${picks[s.slotId] || null}
            illegal=${!!picks[s.slotId] && !legal[s.slotId]} onOpen=${setPicking} onClear=${(id) => onSet(id, null)} ops=${ops} onOps=${onOps} />`)}
        </div>
      </section>`)}
    </div>
    ${slot ? html`<${DiyPicker} m=${m} slot=${slot} picks=${picks} kitted=${kitted} ops=${ops} onOps=${onOps} onClose=${() => setPicking(null)}
      onDone=${(pick) => { onSet(slot.slotId, pick); setPicking(null); }} />` : null}
  </main>`;
}
