// Briefing — INFO_CHECK "1/3 确认本局信息"
// 1:1 Arknights Stronghold Protocol layout using extracted native sprites from
// [uc]autochessouter.13c401.ab + [uc]autochesscommon.d7aa48.ab + [uc]ac_n_initial.9ce88a.ab.
// Isolated from legacy .brief/.brief--split CSS while preserving BriefingMap export,
// Crisis Contract, SetupReroll, LoadoutButton, and narrow-screen responsive fallback.

import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, Tooltip } from '../ui/components.js';
import { useGameData, Img, RichText, UnitThumb } from '../ui/gameComponents.js';
import { ExitModal } from '../ui/matchChrome.js';
import { groupBannedByBond, matchInfoModel } from '../ui/matchInfo.js';
import { LoadoutButton } from './loadout.js';
import { UnofficialMark } from '../ui/pluginTag.js';
import { SetupReroll } from '../ui/setupReroll.js';
import { actions } from '../ui/gameActions.js';
import { sortedPlayers, phaseTotalSeconds, pregameStepCount, pregameStepIndex, briefingBondTip, factionTypes } from '../ui/gameLogic.js';
import { bondIconUrl, enemyIconUrl } from '../ui/assetUrls.js';
import { useStore } from '../store.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';
import { fallbackTileClass } from '../ui/fallbackField.js';
import { stagePreviewCells, stagePreviewCrop, stagePreviewSize } from '../ui/stagePreview.js';
import { loadStageThumb } from '../ui/stageThumb.js';
import {
  NativePrepareBackground,
  NativePrepareTopBar,
  NativeReadyCounter,
  NativeConfirmButton,
  NineSliceBg,
  usePrepareNativeUi,
  usePrepareShellActive,
  prepareSprite,
  enemyTypeSpriteName,
} from '../ui/nativePrepareShell.js';
import {
  NativeNode,
  useNativeUi,
  useNativeViewport,
} from '../ui/nativeAutocheUi.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

function stagePlateUrl() {
  // public/assets/briefing/maps/ 未随包携带静态地图立绘，统一交由 loadStageThumb 渲染 3D 战场预览（无 404 破图）。
  return null;
}

function stageGridCells(stage) {
  if (!stage) return null;
  if (stage.arena && Array.isArray(stage.arena.rows)) {
    const crop = stagePreviewCrop(stage);
    const cells = stagePreviewCells(stage, crop);
    if (!cells.length) return null;
    return { cols: crop.c1 - crop.c0 + 1, rows: crop.r1 - crop.r0 + 1, cells };
  }
  const rows = Array.isArray(stage?.rows) ? stage.rows : null;
  if (!rows || !rows.length) return null;
  const cols = rows.reduce((m, r) => Math.max(m, typeof r === 'string' ? r.length : 0), 0);
  if (!cols) return null;
  const cells = [];
  for (let row = rows.length - 1; row >= 0; row--) {
    for (let col = 0; col < cols; col++) {
      cells.push({ row, col, kind: fallbackTileClass(stage, row, col) });
    }
  }
  return { cols, rows: rows.length, cells };
}

function StageGrid({ grid, full = false }) {
  return html`<div class=${cx('prep-si-map__grid', full && 'is-full')}
    style=${`grid-template-columns:repeat(${grid.cols},minmax(0,1fr))`}>
    ${grid.cells.map((c) => html`<i key=${`${c.row}-${c.col}`} class=${cx('prep-si-map__cell', `ff-tile--${c.kind}`)} data-kind=${c.kind}></i>`)}
  </div>`;
}

function formatStageCode(stage) {
  const raw = String(stage?.code || stage?.enName || stage?.id || stage?.name || 'BATTLEFIELD').trim();
  return `//${raw.replace(/^act\d+autochess_/i, '').replace(/[_\s]+/g, '-').toUpperCase()}`;
}

/**
 * The battlefield plate (a click-to-zoom map: static plate -> cached 3D board thumb -> single-player tile grid).
 * Exported for ui/enemyDrawer.js MatchInfoScreen.
 */
export function BriefingMap({ stage, pool }) {
  const [open, setOpen] = useState(false);
  const previewRef = useRef(null);
  const [thumb, setThumb] = useState(null);
  const [hiThumb, setHiThumb] = useState(null);
  const nativeUi = usePrepareNativeUi();
  const bgMapSp = prepareSprite(nativeUi, 'bg_map');
  const zoomSp = prepareSprite(nativeUi, 'img_check');
  const plate = stagePlateUrl(stage);
  const stageId = stage?.id || '';
  useEffect(() => {
    setThumb(null);
    setHiThumb(null);
    if (plate || !stageId || typeof document === 'undefined') return undefined;
    let alive = true;
    const size = stagePreviewSize('medium', typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1);
    loadStageThumb(stageId, { stage, size }).then((shot) => {
      if (alive && shot?.url) setThumb(shot.url);
    });
    return () => { alive = false; };
  }, [plate, stageId]);
  useEffect(() => {
    if (!open || plate || hiThumb || !stageId || typeof document === 'undefined') return undefined;
    let alive = true;
    const size = stagePreviewSize('large', typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1);
    loadStageThumb(stageId, { stage, size }).then((shot) => {
      if (alive && shot?.url) setHiThumb(shot.url);
    });
    return () => { alive = false; };
  }, [open, plate, hiThumb, stageId]);
  useEffect(() => {
    if (!open) return undefined;
    const el = previewRef.current;
    const origParent = el?.parentNode || null;
    if (el && typeof document !== 'undefined' && el.parentNode !== document.body) {
      document.body.appendChild(el);
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      try {
        if (el && origParent && el.parentNode === document.body) origParent.appendChild(el);
      } catch { /* ignore */ }
    };
  }, [open]);
  const art = plate || thumb;
  const fullArt = plate || hiThumb || thumb;
  const grid = !art ? stageGridCells(stage) : null;
  const known = !!(art || grid);
  const stageCode = formatStageCode(stage);
  return html`<section class="prep-si-map" aria-label=${t('战场')}>
    <button type="button" class="prep-si-map__frame" data-stage=${stageId} disabled=${!known}
      onClick=${known ? () => setOpen(true) : undefined}
      title=${known ? t('点击放大查看战场') : (stage?.name || t('战场'))}>
      <${NineSliceBg} sp=${bgMapSp} scale=${0.6} className="prep-si-map__bg" />
      <div class="prep-si-map__inner">
        ${art ? html`<img class="prep-si-map__art" src=${art} alt=${stage?.name || t('战场')} draggable=${false} decoding="sync" />`
          : grid ? html`<${StageGrid} grid=${grid} />`
          : html`<div class="prep-si-map__empty"><span>${stage?.name || t('未知战场')}</span>${pool ? html`<small>${pool}</small>` : null}</div>`}
      </div>
      ${known ? html`<span class="prep-si-map__zoom" aria-hidden="true">
        ${zoomSp ? html`<img src=${zoomSp.url} alt="" draggable=${false} />` : html`<${Icon} name="search" />`}
      </span>` : null}
    </button>
    ${known && open ? html`<div ref=${previewRef} class="prep-map-preview" role="dialog" aria-modal="true" aria-label=${stage?.name || t('战场')}
      data-testid="map-preview-modal" onClick=${() => setOpen(false)}>
      <div class="prep-map-preview__frame" onClick=${(e) => e.stopPropagation()}>
        ${fullArt ? html`<img class="prep-map-preview__img" src=${fullArt} alt=${stage?.name || t('战场')} draggable=${false} decoding="sync" />`
          : html`<${StageGrid} grid=${grid} full=${true} />`}
        <span class="prep-map-preview__tele" aria-hidden="true">//-109/-//-/////.///</span>
        <span class="prep-map-preview__code">${stageCode}</span>
      </div>
    </div>` : null}
  </section>`;
}

/** 1:1 Native bond section (核心盟约 / 附加盟约) matching Arknights prefab_auto_chess_stage_info_perm_bond_title & bond_item. */
export function NativeBondSection({ title, iconName, bonds, model, nativeUi }) {
  const m = data.get('assets');
  const titleBgSp = prepareSprite(nativeUi, 'img_group_title');
  const titleIconSp = prepareSprite(nativeUi, iconName);
  const tipBgSp = prepareSprite(nativeUi, 'img_bond_title_tip_bkg');
  const bondOnSp = prepareSprite(nativeUi, 'img_bond_bkg');
  const bondOffSp = prepareSprite(nativeUi, 'img_bond_banned_bkg');
  const banBadgeSp = prepareSprite(nativeUi, 'img_bond_banned');

  const ordered = bonds.slice().sort((a, b) => {
    const aOff = model.stateOf(a.bondId) ? 1 : 0;
    const bOff = model.stateOf(b.bondId) ? 1 : 0;
    return aOff - bOff;
  });

  return html`<section class="prep-si-sec">
    <header class="prep-si-sec__head">
      <${NineSliceBg} sp=${titleBgSp} scale=${1} className="prep-si-sec__head-bg" />
      <div class="prep-si-sec__left">
        ${titleIconSp ? html`<img class="prep-si-sec__ico" src=${titleIconSp.url} alt="" draggable=${false} />` : null}
        <h2 class="prep-si-sec__title">${title}</h2>
        <span class="prep-si-sec__tip">
          <${NineSliceBg} sp=${tipBgSp} scale=${1} className="prep-si-sec__tip-bg" />
          <span class="prep-si-sec__tip-txt">${t('部分盟约所含干员阵容不完整')}</span>
        </span>
      </div>
    </header>
    <div class="prep-si-bonds">
      ${ordered.map((b) => {
        const state = model.stateOf(b.bondId);
        const bannedN = model.perBond.get(b.bondId) || 0;
        const off = !!state;
        const discBg = off ? bondOffSp : bondOnSp;
        return html`<${Tooltip} key=${b.bondId} text=${briefingBondTip(b.name, state, bannedN)}>
          <div class=${cx('prep-si-bond', off ? 'is-off' : 'is-on', !off && bannedN > 0 && 'is-partial')} data-bond=${b.bondId} data-disabled=${state || undefined}>
            <div class="prep-si-bond__disc">
              ${discBg ? html`<img class="prep-si-bond__orb" src=${discBg.url} alt="" draggable=${false} />` : null}
              <${Img} src=${bondIconUrl(m, b.bondId)} class="prep-si-bond__glyph" alt=${b.name} />
              ${off && banBadgeSp ? html`<img class="prep-si-bond__ban" src=${banBadgeSp.url} alt="" draggable=${false} />` : null}
            </div>
            <span class="prep-si-bond__name">${b.name}</span>
          </div>
        <//>`;
      })}
    </div>
  </section>`;
}

/** 1:1 Native Banned Operators section (本局禁用干员) using img_group_title & grouped rows. */
export function NativeBannedSection({ model, nativeUi }) {
  const { banned } = model;
  const titleBgSp = prepareSprite(nativeUi, 'img_group_title');
  const titleIconSp = prepareSprite(nativeUi, 'img_title_icon_chess');
  const bondOffSp = prepareSprite(nativeUi, 'img_bond_banned_bkg');
  const bondBanSp = prepareSprite(nativeUi, 'img_bond_banned');
  const splitSp = prepareSprite(nativeUi, 'img_bond_banned_split');
  const chessBanSp = prepareSprite(nativeUi, 'img_chess_banned');
  const groups = banned.length ? groupBannedByBond(model) : [];

  return html`<section class="prep-si-sec prep-si-banned">
    <header class="prep-si-sec__head">
      <${NineSliceBg} sp=${titleBgSp} scale=${1} className="prep-si-sec__head-bg" />
      <div class="prep-si-sec__left">
        ${titleIconSp ? html`<img class="prep-si-sec__ico" src=${titleIconSp.url} alt="" draggable=${false} />` : null}
        <h2 class="prep-si-sec__title">${t('本局禁用干员')}</h2>
      </div>
    </header>
    ${!banned.length ? html`<p class="prep-si-banned__empty">${t('本局没有禁用干员')}</p>`
      : html`<div class="prep-si-banned__groups">
          ${groups.map((g) => html`<div key=${g.key} class="prep-si-ban-row" data-tier=${g.tier}>
            <div class="prep-si-ban-row__bond">
              ${g.bonds.map((b) => html`<div key=${b.bondId} class="prep-si-ban-row__bitem" title=${b.name}>
                <div class="prep-si-ban-row__disc">
                  ${bondOffSp ? html`<img class="prep-si-ban-row__orb" src=${bondOffSp.url} alt="" draggable=${false} />` : null}
                  <${Img} src=${bondIconUrl(g.m, b.bondId)} class="prep-si-ban-row__glyph" alt=${b.name} />
                  ${bondBanSp ? html`<img class="prep-si-ban-row__ban" src=${bondBanSp.url} alt="" draggable=${false} />` : null}
                </div>
                <span class="prep-si-ban-row__bname">${b.name}</span>
              </div>`)}
              ${splitSp ? html`<img class="prep-si-ban-row__split" src=${splitSp.url} alt="" draggable=${false} />`
                : html`<i class="prep-si-ban-row__splitbar" aria-hidden="true"></i>`}
            </div>
            <div class="prep-si-ban-row__units">
              ${g.ids.map((id) => html`<span key=${id} class="prep-si-ban-unit">
                <${UnitThumb} kind="chess" ownerId=${null} id=${id} size="md" dim=${false} />
                ${chessBanSp ? html`<img class="prep-si-ban-unit__x" src=${chessBanSp.url} alt="" draggable=${false} />` : null}
              </span>`)}
            </div>
          </div>`)}
        </div>`}
  </section>`;
}

/** 1:1 Native right-side Enemy Leader + Special Enemy Faction rows matching prefab_auto_chess_stage_info_enemy_*. */
export function NativeStageEnemies({ pub, gd, nativeUi }) {
  const [bossOpen, setBossOpen] = useState(false);
  const boss = pub?.bossId ? gd.boss(pub.bossId) : null;
  const bossEnemy = boss ? gd.enemy(boss.enemyKey) : null;
  const types = factionTypes(pub?.factions);
  const factions = gd.factions?.types || {};
  const m = gd.m;

  const frameSp = prepareSprite(nativeUi, 'img_enemy_frame');
  const titleBgSp = prepareSprite(nativeUi, 'bg_enemy_title');
  const typeBgSp = prepareSprite(nativeUi, 'bg_enemy_type');
  const bossAbilities = Array.isArray(boss?.abilities) ? boss.abilities : [];
  const bossTip = bossAbilities.length ? bossAbilities.join('\n') : null;

  return html`<div class=${cx('prep-si-enemies', bossOpen && 'is-skills-open')}>
    <div class="prep-si-leader-wrap">
      <div class="prep-si-leader">
        <div class="prep-si-leader__ava">
          <${NineSliceBg} sp=${frameSp} scale=${0.55} className="prep-si-leader__frame" />
          ${bossEnemy ? html`<${Img} src=${enemyIconUrl(m, boss.enemyKey)} class="prep-si-leader__img" fallback=${html`<span class="prep-si-leader__q">?</span>`} />`
            : html`<span class="prep-si-leader__q">?</span>`}
        </div>
        <div class="prep-si-leader__info">
          <div class="prep-si-leader__tag" style=${titleBgSp ? { backgroundImage: `url(${titleBgSp.url})`, backgroundSize: '100% 100%' } : undefined}>
            <span>${t('敌方领袖')}</span>
          </div>
          <div class="prep-si-leader__namerow">
            <h2 class="prep-si-leader__name">${boss?.name || bossEnemy?.name || t('未知领袖')}</h2>
            ${bossAbilities.length ? html`<button type="button"
              class=${cx('prep-si-leader__skillbtn', bossOpen && 'is-open')}
              aria-expanded=${bossOpen ? 'true' : 'false'}
              title=${bossTip}
              onClick=${() => setBossOpen((v) => !v)}>
              <span>${bossOpen ? t('收起') : t('技能详情')}</span>
              <i class="prep-si-leader__chev" aria-hidden="true"></i>
            </button>` : null}
          </div>
        </div>
      </div>

      ${bossAbilities.length ? html`<div class=${cx('prep-si-leader__skills', bossOpen && 'is-open')} aria-hidden=${!bossOpen}>
        <div class="prep-si-leader__skills-inner">
          <ul class="prep-si-leader__skill-list">
            ${bossAbilities.map((a, i) => html`<li key=${i}><${RichText} text=${a} /></li>`)}
          </ul>
        </div>
      </div>` : null}
    </div>

    <div class="prep-si-factions">
      ${types.length ? types.map((type) => {
        const info = factions[type];
        const name = info?.name || type;
        const desc = info?.desc || '';
        const spName = enemyTypeSpriteName(type, info?.icon, name);
        const icoSp = prepareSprite(nativeUi, spName);
        return html`<${Tooltip} key=${type} text=${desc || null} block=${true}>
          <div class="prep-si-faction" data-faction=${type}>
            <${NineSliceBg} sp=${typeBgSp} scale=${1} className="prep-si-faction__bg" />
            <span class="prep-si-faction__ico">
              ${icoSp ? html`<img src=${icoSp.url} alt="" draggable=${false} />` : null}
            </span>
            <span class="prep-si-faction__name">${name}</span>
          </div>
        <//>`;
      }) : html`<p class="prep-si-factions__empty">${t('本局没有特训敌人')}</p>`}
    </div>
  </div>`;
}

/** Solo-mode dual selectable core bond groups (`auto_chess_single_mode_bond_group`, video 00:00.5). */
function NativeSingleModeBondGroup({ pub, gd, model, disabled, onPick }) {
  const m = useNativeUi();
  const vp = useNativeViewport();
  const choice = pub?.bondChoice;
  if (!choice || !Array.isArray(choice.groups) || choice.groups.length !== 2) return null;
  const source = m?.layouts?.auto_chess_single_mode_bond_group;
  const picked = choice.picked === 1 ? 1 : 0;
  const assetsM = data.get('assets');
  const nativeUi = usePrepareNativeUi();
  const bondOnSp = prepareSprite(nativeUi, 'img_bond_bkg');
  const bondOffSp = prepareSprite(nativeUi, 'img_bond_banned_bkg');
  const banBadgeSp = prepareSprite(nativeUi, 'img_bond_banned');

  const renderBondDiscs = (bondIds, active) => {
    const items = bondIds.map((id) => gd.bond(id)).filter(Boolean);
    return html`<div class="prep-si-sgroup__discs">
      ${items.map((b) => {
        const discBg = active ? bondOnSp : bondOffSp;
        const bannedN = model.perBond.get(b.bondId) || 0;
        return html`<${Tooltip} key=${b.bondId} text=${briefingBondTip(b.name, active ? null : 'drawn', bannedN)}>
          <div class=${cx('prep-si-bond prep-si-sgroup__disc', active ? 'is-on' : 'is-off')} data-bond=${b.bondId}>
            <div class="prep-si-bond__disc">
              ${discBg ? html`<img class="prep-si-bond__orb" src=${discBg.url} alt="" draggable=${false} />` : null}
              <${Img} src=${bondIconUrl(assetsM, b.bondId)} class="prep-si-bond__glyph" alt=${b.name} />
              ${!active && banBadgeSp ? html`<img class="prep-si-bond__ban" src=${banBadgeSp.url} alt="" draggable=${false} />` : null}
            </div>
            <span class="prep-si-bond__name">${b.name}</span>
          </div>
        <//>`;
      })}
    </div>`;
  };

  if (source && !vp.portrait) {
    const bind = (n) => {
      if (n.name === 'text_tips') {
        return {
          text: t('请选择本局要激活的核心盟约组合（点击整组切换，另一组本局禁用）'),
          style: { color: '#b7c8c4', fontSize: '15px', justifyContent: 'center' },
        };
      }
      const gMatch = /^panel_bond_group_([12])$/.exec(n.name);
      if (gMatch) {
        const idx = Number(gMatch[1]) - 1;
        const isActive = picked === idx;
        return {
          class: cx('prep-si-sgroup__panel', isActive ? 'is-active' : 'is-inactive'),
          style: { cursor: disabled ? 'default' : 'pointer' },
        };
      }
      if (n.name === 'Image_select_text') {
        const idx = n.path.includes('panel_bond_group_2') ? 1 : 0;
        return { show: picked === idx, style: { pointerEvents: 'none' } };
      }
      if (n.name === 'group_bond_item_top') {
        const idx = n.path.includes('panel_bond_group_2') ? 1 : 0;
        const ids = (choice.groups[idx] || []).slice(0, 3);
        return {
          style: { top: '8px', height: '120px', display: 'flex', justifyContent: 'center', alignItems: 'center', pointerEvents: 'none' },
          content: renderBondDiscs(ids, picked === idx),
        };
      }
      if (n.name === 'group_bond_item_bottom') {
        const idx = n.path.includes('panel_bond_group_2') ? 1 : 0;
        const ids = (choice.groups[idx] || []).slice(3);
        return {
          style: { top: '120px', height: '120px', display: 'flex', justifyContent: 'center', alignItems: 'center', pointerEvents: 'none' },
          content: renderBondDiscs(ids, picked === idx),
        };
      }
      if (n.name === 'hotspot') {
        const idx = n.path.includes('panel_bond_group_2') ? 1 : 0;
        const isActive = picked === idx;
        return {
          onClick: disabled ? undefined : () => onPick?.(idx),
          disabled,
          role: 'radio',
          selected: isActive,
          testid: `bond-group-${idx}`,
          label: `${t('核心盟约组')} ${idx + 1}`,
          style: { background: 'transparent', border: 0, cursor: disabled ? 'default' : 'pointer', zIndex: 6 },
        };
      }
      return null;
    };
    return html`<div class="prep-si-sgroup-wrap" data-testid="single-mode-bond-group">
      <div class="prep-si-sgroup-stage">
        <${NativeNode} node=${source} m=${m} bind=${bind} root=${true} />
      </div>
    </div>`;
  }

  return html`<div class="prep-si-sgroup-fb" data-testid="single-mode-bond-group" role="radiogroup">
    ${choice.groups.map((ids, idx) => html`<button key=${idx} type="button"
      role="radio" aria-checked=${picked === idx ? 'true' : 'false'}
      data-testid=${`bond-group-${idx}`}
      disabled=${disabled}
      class=${cx('prep-si-sgroup-fb__card', picked === idx ? 'is-active' : 'is-inactive')}
      onClick=${() => onPick?.(idx)}>
      ${renderBondDiscs(ids, picked === idx)}
      <span class="prep-si-sgroup-fb__tag">${picked === idx ? 'ACTIVATED' : t('点击启用')}</span>
    </button>`)}
  </div>`;
}

/** INFO_CHECK screen (1/3 确认本局信息). */
export function BriefingScreen({ held = false } = {}) {
  const pub = useStore((s) => s.match.public);
  const priv = useStore((s) => s.match.private);
  const myId = useStore((s) => s.me.playerId);
  const solo = useStore((s) => s.room?.mode === 'solo') || String(pub?.modeId || '').includes('single');
  const room = useStore((s) => s.room);
  const gd = useGameData();
  const inShell = usePrepareShellActive();
  const [exit, setExit] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!pub) return null;

  const players = sortedPlayers(pub);
  const me = players.find((p) => p.playerId === myId);
  const readyN = players.filter((p) => p.ready).length;
  const mode = gd.config?.modes?.[pub.modeId];
  const poolN = Array.isArray(mode?.stages) ? mode.stages.length : 0;
  const pool = poolN > 1 ? t('战场随机（共{poolN}张）', { poolN }) : poolN === 1 ? t('战场固定') : '';
  const info = matchInfoModel(pub, { bonds: gd.list('bonds'), chess: gd.chess, mode, priv, diyData: { chess: data.get('chess'), backups: data.get('backups') } });
  const hasBondChoice = !!(pub.bondChoice && Array.isArray(pub.bondChoice.groups) && pub.bondChoice.groups.length === 2);

  const nativeUi = usePrepareNativeUi();
  const footBgSp = prepareSprite(nativeUi, 'img_confirm_btn_bkg');

  const pickBondGroup = async (idx) => {
    if (busy || me?.ready || held || !hasBondChoice) return;
    if (pub.bondChoice.picked === idx) return;
    setBusy(true);
    await actions.bondGroup(idx, pub.setupRevision ?? 0);
    setBusy(false);
  };

  const toggleReady = async () => {
    if (busy || held || !me) return;
    setBusy(true);
    if (me.ready && !solo) {
      await actions.infoReady(pub.setupRevision ?? 0, false);
    } else if (!me.ready) {
      await actions.infoReady(pub.setupRevision ?? 0, true);
    }
    setBusy(false);
  };

  const isLocked = !!me?.ready || held;
  const canUnready = !!me?.ready && !solo && !held;
  const btnLabel = canUnready ? t('取消准备') : (isLocked ? t('已就绪') : me ? t('准备就绪') : t('观战中'));

  return html`<div class=${cx('screen prep-native prep-stageinfo', isLocked && 'is-confirmed', inShell && 'in-shell')}>
    ${inShell ? null : html`<${NativePrepareBackground} manifest=${nativeUi} />`}
    <${NativePrepareTopBar}
      step=${pregameStepIndex(gd.config, 'INFO_CHECK')}
      of=${pregameStepCount(gd.config)}
      title=${t('确认本局信息')}
      pub=${pub}
      total=${phaseTotalSeconds(pub, gd.config)}
      onExit=${() => setExit(true)}
      manifest=${nativeUi} />
    <${UnofficialMark} room=${room} class="prep-modmark" />

    <main class="prep-si-main">
      <div class="prep-si-cols">
        <section class="prep-si-left">
          ${hasBondChoice ? html`<section class="prep-si-sec prep-si-sec--choice">
            <header class="prep-si-sec__head">
              <${NineSliceBg} sp=${prepareSprite(nativeUi, 'img_group_title')} scale=${1} className="prep-si-sec__head-bg" />
              <div class="prep-si-sec__left">
                ${prepareSprite(nativeUi, 'img_title_icon_perm_bond') ? html`<img class="prep-si-sec__ico" src=${prepareSprite(nativeUi, 'img_title_icon_perm_bond').url} alt="" draggable=${false} />` : null}
                <h2 class="prep-si-sec__title">${t('核心盟约')}</h2>
                <span class="prep-si-sec__tip">
                  <${NineSliceBg} sp=${prepareSprite(nativeUi, 'img_bond_title_tip_bkg')} scale=${1} className="prep-si-sec__tip-bg" />
                  <span class="prep-si-sec__tip-txt">${t('选择本局激活的核心盟约组')}</span>
                </span>
              </div>
            </header>
            <${NativeSingleModeBondGroup} pub=${pub} gd=${gd} model=${info} disabled=${isLocked || busy || !!pub.rerollVote} onPick=${pickBondGroup} />
          </section>` : html`<${NativeBondSection} title=${t('核心盟约')} iconName="img_title_icon_perm_bond" bonds=${info.core} model=${info} nativeUi=${nativeUi} />`}
          <${NativeBondSection} title=${t('附加盟约')} iconName="img_title_icon_temp_bond" bonds=${info.addon} model=${info} nativeUi=${nativeUi} />
          <${NativeBannedSection} model=${info} nativeUi=${nativeUi} />
        </section>

        <aside class="prep-si-right">
          <${BriefingMap} stage=${gd.stage(pub.stageId)} pool=${pool} />
          <${NativeStageEnemies} pub=${pub} gd=${gd} nativeUi=${nativeUi} />
        </aside>
      </div>
    </main>

    <footer class="prep-si-foot">
      <div class="prep-si-foot__extras">
        <${SetupReroll} pub=${pub} />
        <${LoadoutButton} from="briefing" size="sm" class="prep-foot-tool" />
      </div>
      <div class="prep-si-foot__right">
        <${NineSliceBg} sp=${footBgSp} scale=${0.72} className="prep-si-foot__bg" />
        <div class="prep-si-foot__inner">
          <${NativeReadyCounter} readyN=${readyN} totalN=${players.length} players=${players} myId=${myId} manifest=${nativeUi} />
          <${NativeConfirmButton}
            label=${btnLabel}
            variant="confirm"
            isReady=${isLocked}
            disabled=${(!canUnready && isLocked) || !me || !!pub.rerollVote}
            loading=${busy}
            onClick=${toggleReady}
            testId="briefing-ready"
            manifest=${nativeUi} />
        </div>
      </div>
    </footer>

    <${ExitModal} open=${exit} onClose=${() => setExit(false)} solo=${solo} />
  </div>`;
}
