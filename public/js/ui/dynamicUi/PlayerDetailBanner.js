// 图 3：点击左侧玩家头像后展开的队友信息横幅（商店等级 / 已激活盟约 / 拥有干员 / 已选策略 + WAAPI 展开收起）。
import { useEffect, useMemo, useRef, useState } from '../../../vendor/hooks.module.js';
import { t, tParts } from '../../../../shared/i18n.js';
import { data } from '../../data.js';
import { html, Icon } from '../components.js';
import { BandIcon, Img, RichText } from '../gameComponents.js';
import { useNativeUi } from '../nativeAutocheUi.js';
import { reducedMotion } from '../device.js';
import { getLogicalViewport, toLogicalDelta, toLogicalRect } from '../viewportScale.js';
import { derivePlayerDetailRows } from '../adapters/dynamicUiAdapter.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

function FlyBand({ bandId, owner = null, onOpen = null }) {
  const b = typeof bandId === 'string' && bandId ? data.lookup('bands', bandId) : null;
  if (!b) return html`<div class="team__fly-band" role="group" aria-label=${t('策略')}></div>`;
  return html`<button type="button" class="team__fly-band is-clickable" aria-label=${t('策略')} title=${b.name || ''}
    onClick=${(e) => onOpen?.(bandId, owner, e.currentTarget)}><${BandIcon} bandId=${bandId} />
    <span class="team__fly-band__zoom" aria-hidden="true"><${Icon} name="search" /></span></button>`;
}

function BandPopup({ band, onClose }) {
  const b = data.lookup('bands', band.bandId);
  if (!b) return null;
  return html`<div class="team__fly-bandpop" role="dialog" aria-label=${t('策略')}
      style=${`right:${band.right}px;top:${band.top}px`}>
    <header class="team__fly-bandpop__head">
      <${BandIcon} bandId=${b.bandId} size="md" />
      <div class="team__fly-bandpop__titles">
        <small class="team__fly-bandpop__kicker">STRATEGY // ${band.owner ? t('{bandOwner} 的策略', { bandOwner: band.owner }) : t('我的策略')}</small>
        <b>${b.name}${b.effectName ? html` <small>${b.effectName}</small>` : null}</b>
      </div>
      <button type="button" class="team__fly-bandpop__close tapx" aria-label=${t('关闭')} onClick=${onClose}>
        <${Icon} name="close" /></button>
    </header>
    <${RichText} as="p" text=${b.descRaw || b.desc} class="team__fly-bandpop__desc" />
  </div>`;
}

function RowMeta({ row, m }) {
  const dead = !row.alive;
  const comboBg = m?.sprites?.combo_win_back_1440703581166104290?.url || null;
  const hasShop = Number.isInteger(row.shopLevel) && row.shopLevel >= 1;
  const hasStreak = !dead && row.winStreak > 0;
  return html`<div class=${cx('team__fly-meta', dead && 'is-dead')} aria-label=${t('商店等级与战绩')}>
    ${hasShop ? html`<div class="team__fly-shop" title=${t('商店等级 Lv.{n}', { n: row.shopLevel })}>
      ${row.shopLevelIcon ? html`<${Img} src=${row.shopLevelIcon} class="team__fly-shop-icon" alt="" />` : null}
      <span class="team__fly-shop-lv num">Lv.${row.shopLevel}</span>
    </div>` : null}
    ${hasStreak ? html`<div class="team__fly-streak" style=${comboBg ? `--combo-bg:url("${comboBg}")` : undefined}
      title=${t('当前连胜 {n} 场', { n: row.winStreak })}>
      <span class="num">${tParts('{n} 连胜', { n: row.winStreak })}</span>
    </div>` : null}
    ${!hasShop && !hasStreak && dead ? html`<span class="team__fly-deadtag">${t('已淘汰')}</span>` : null}
  </div>`;
}

/**
 * 原版队友信息横幅（点击左侧玩家头像展开）：
 * 保留既有 `#team-bonds` / `.team__fly*` 布局契约，补齐商店等级、连胜状态与原版行质感 + WAAPI 展开过渡。
 */
export function PlayerDetailBanner({
  players,
  myId,
  open,
  onBond = null,
  flyOps = null,
  seatBonds = null,
  onOp = null,
  rowH = null,
  layersDisabled = false,
  onClose = null,
  renderBonds = null,
  renderOps = null,
}) {
  const m = useNativeUi();
  const rowsRef = useRef(null);
  const windowRef = useRef(null);
  const drag = useRef(null);
  const dragged = useRef(false);
  const [bandPop, setBandPop] = useState(null);

  const playerMap = useMemo(
    () => new Map((Array.isArray(players) ? players : []).map((p) => [p?.playerId, p])),
    [players],
  );
  const detailRows = useMemo(
    () => derivePlayerDetailRows({ players, seatBonds, flyOps, myId }),
    [players, seatBonds, flyOps, myId],
  );

  useEffect(() => { if (!open) setBandPop(null); }, [open]);

  useEffect(() => {
    if (!open || !onClose) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setBandPop(null);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!bandPop) return undefined;
    const away = (e) => {
      if (!(e.target instanceof Element)) return;
      if (e.target.closest('.team__fly-bandpop') || e.target.closest('.team__fly-band')) return;
      setBandPop(null);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [bandPop]);

  useEffect(() => {
    if (!open || !rowsRef.current) return;
    for (const cell of rowsRef.current.querySelectorAll('.team__fly-cell')) cell.scrollLeft = 0;
  }, [open]);

  useEffect(() => {
    if (!open || !windowRef.current || reducedMotion() || typeof windowRef.current.animate !== 'function') return undefined;
    const anim = windowRef.current.animate([
      { opacity: 0, transform: 'translateX(-22px)' },
      { opacity: 1, transform: 'translateX(0)' },
    ], { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' });
    return () => { try { anim.cancel(); } catch { /* ignore */ } };
  }, [open]);

  const openBand = (bandId, owner, el) => {
    const r = toLogicalRect(el);
    if (!r) return;
    const { width: vw, height: vh } = getLogicalViewport();
    setBandPop({
      bandId,
      owner: owner || null,
      right: Math.max(8, Math.round(vw - r.left + 8)),
      top: Math.max(8, Math.min(Math.round(r.top), Math.round(vh - 240))),
    });
  };

  const cellAt = (e) => (e.target instanceof Element ? e.target.closest('.team__fly-cell') : null);
  const down = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const cell = cellAt(e);
    if (!cell || cell.scrollWidth <= cell.clientWidth + 1) return;
    drag.current = { id: e.pointerId, x: e.clientX, left: cell.scrollLeft, cell, moved: false };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = toLogicalDelta(e.clientX - d.x);
    if (!d.moved && Math.abs(dx) > 4) {
      d.moved = true;
      dragged.current = true;
      d.cell.classList.add('is-dragging');
      try { d.cell.setPointerCapture(e.pointerId); } catch { /* not captured */ }
    }
    if (d.moved) d.cell.scrollLeft = d.left - dx;
  };
  const up = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    d.cell.classList.remove('is-dragging');
    if (d.moved) { try { d.cell.releasePointerCapture(e.pointerId); } catch { /* already released */ } }
  };
  const clickCapture = (e) => {
    if (!dragged.current) return;
    dragged.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  const rowBackUrl = m?.sprites?.['player_clum_back_-6566276858697942573']?.url || null;

  const cell = (cls, empty, children) => html`<div
    class=${cx('team__fly-cell', cls, empty && 'is-empty')}
  >
    <div class="team__fly-track">${empty ? null : children}</div>
  </div>`;

  const row = (r) => {
    const rawPlayer = playerMap.get(r.playerId);
    const h = rowH?.[r.playerId];
    const dead = !r.alive;
    const bonds = seatBonds?.[r.playerId] ?? rawPlayer?.bonds ?? r.bonds;
    const ops = flyOps?.[r.playerId] ?? r.ops;
    return html`<div
      key=${r.playerId}
      class=${cx('team__fly-row', 'team__fly-row--banner', r.isSelf && 'is-self', dead && 'is-dead')}
      style=${{
        ...(h ? { '--fly-row-h': `${h}px` } : null),
        ...(rowBackUrl ? { '--fly-row-art': `url("${rowBackUrl}")` } : null),
      }}
    >
      <${RowMeta} row=${r} m=${m} />
      ${cell('team__fly-bonds', dead, renderBonds ? renderBonds({ bonds, ownerId: r.playerId, onBond, layersDisabled }) : null)}
      ${cell('team__fly-ops', dead, renderOps ? renderOps({ ops, onOp: onOp ? (u) => onOp(u, rawPlayer) : null }) : null)}
      <${FlyBand} bandId=${dead ? null : r.bandId} owner=${r.isSelf ? null : r.name} onOpen=${openBand} />
    </div>`;
  };

  return html`<div class=${cx('team__fly', open && 'is-open')}>
    ${open ? html`<div ref=${windowRef} class="team__fly-window" id="team-bonds" role="region" aria-label=${t('同盟盟约速查')}>
      <div class="team__fly-rows" ref=${rowsRef} onPointerDown=${down} onPointerMove=${move}
        onPointerUp=${up} onPointerCancel=${up} onClickCapture=${clickCapture}>${detailRows.map(row)}</div>
    </div>` : null}
    ${bandPop ? html`<${BandPopup} band=${bandPop} onClose=${() => setBandPop(null)} />` : null}
  </div>`;
}
