// public/js/ui/nativeBossDamageRank.js — 1:1 port of Arknights boss_damage_stats_panel & boss_damage_stats_item.
// Anchored right-middle (1, 0.5) during leader phases (FINAL_ASSAULT / HIDDEN_CORE).
// Drives toggle via `autochess_battle_operator_damage_rank_show_switch` (0.500s OutQuint).
import { useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { useNativeUi, useNativeClips, useNativeScale, nativeFind } from './nativeAutocheUi.js';
import { avatarUrlOf, currentAppearanceLookup } from './portraitChain.js';
import { ownerSkin } from './skins.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';

/** Exact sprite URL by node path in layouts.json or prefix fallback. */
function spriteUrl(manifest, layoutName, suffix, prefix) {
  if (!manifest?.sprites) return null;
  if (layoutName && suffix) {
    const node = nativeFind(manifest.layouts?.[layoutName], suffix);
    const key = node?.image?.key;
    if (key && manifest.sprites[key]?.url) return manifest.sprites[key].url;
  }
  if (prefix) {
    const hit = Object.keys(manifest.sprites).find((k) => k === prefix || k.startsWith(prefix + '_'));
    if (hit && manifest.sprites[hit]?.url) return manifest.sprites[hit].url;
  }
  return null;
}

/** Exact standalone Texture2D URL exported under layouts.json `textures`. */
function texUrl(manifest, name) {
  return manifest?.textures?.[name]?.url || `/assets/ui/native-autochess/textures/${name}.png`;
}

/** Tier classification matching Arknights boss damage FX thresholds: <=15% (1), <=30% (2), >30% (3). */
export function bossRankTier(pct) {
  const n = Number(pct) || 0;
  if (n > 30) return 3;
  if (n > 15) return 2;
  return 1;
}

/** Truncated integer percent of boss pool max HP (`Math.trunc`, never inflated above 100%). */
export function bossRankPct(dmg, bossMaxHp) {
  const max = Number(bossMaxHp);
  const d = Number(dmg);
  if (!(max > 0) || !(d > 0)) return 0;
  return Math.max(0, Math.min(100, Math.trunc((d / max) * 100)));
}

/**
 * Merge server-published `pub.leaderTop` with local 250ms `battleRunner.leaderHits()`
 * so solo & co-op damage rankings stay smooth between 1 Hz `m.public` updates.
 */
export function mergeLeaderRankRows(pubRows, localRows, bossMaxHp) {
  const max = Number(bossMaxHp) > 0 ? Number(bossMaxHp) : 0;
  const byKey = new Map();
  const absorb = (list) => {
    if (!Array.isArray(list)) return;
    for (const r of list) {
      if (!r || typeof r.pid !== 'string' || !Number.isInteger(r.uid)) continue;
      const dmg = Math.max(0, Number(r.dmg) || 0);
      if (!(dmg > 0)) continue;
      const key = `${r.pid}\0${r.uid}`;
      const prev = byKey.get(key);
      if (!prev || dmg > prev.dmg) {
        byKey.set(key, {
          pid: r.pid,
          uid: r.uid,
          chess: r.chess,
          tier: Number.isInteger(r.tier) ? r.tier : 0,
          golden: !!(r.golden || prev?.golden),
          skin: r.skin || prev?.skin || null,
          dmg: max > 0 ? Math.min(max, dmg) : dmg,
        });
      } else {
        if (r.golden) prev.golden = true;
        if (r.skin && !prev.skin) prev.skin = r.skin;
      }
    }
  };
  absorb(pubRows);
  absorb(localRows);
  const sorted = [...byKey.values()].sort((a, b) => (b.dmg - a.dmg) || (a.uid - b.uid));
  return sorted.slice(0, 3);
}

/** Deterministic ambient float particles matching rank_2 / rank_3 `triangle_left` & `triangle_right`. */
const TRI_PARTICLES = {
  2: [
    { side: 'l', delay: 0.0, dur: 1.0, y: 0, dx: -16 },
    { side: 'l', delay: 0.35, dur: 1.0, y: -5, dx: -19 },
    { side: 'r', delay: 0.5, dur: 1.0, y: 4, dx: 15 },
  ],
  3: [
    { side: 'l', delay: 0.0, dur: 1.0, y: -4, dx: -20 },
    { side: 'l', delay: 0.22, dur: 1.0, y: 4, dx: -17 },
    { side: 'l', delay: 0.45, dur: 1.0, y: 0, dx: -23 },
    { side: 'l', delay: 0.72, dur: 1.0, y: -6, dx: -18 },
    { side: 'r', delay: 0.15, dur: 1.0, y: -3, dx: 18 },
    { side: 'r', delay: 0.52, dur: 1.0, y: 5, dx: 20 },
  ],
};

function resolveOpAvatar(row, chessRec, assetsM) {
  const charId = chessRec?.charId || String(row.chess || '').replace(/_b$/, '');
  const skin = ownerSkin(charId, { ownerId: row.pid, skin: row.skin });
  const rec = chessRec || { charId, isGolden: !!row.golden, assets: { avatar: charId } };
  return avatarUrlOf(assetsM, rec, { skin, lookup: currentAppearanceLookup() });
}

function tierBadgeUrl(tier) {
  const n = Math.max(1, Math.min(6, Number(tier) || 1));
  return `/assets/ui/shopCard/img_chess_level_${n}.png`;
}

/**
 * Right-side leader damage leaderboard (`boss_damage_stats_panel`).
 * Mount only during leader phases (`isBossPhase(phase)`).
 */
export function NativeBossDamageRank({ pub, myId, runner = null, bossHp = null }) {
  const manifest = useNativeUi();
  useNativeClips();
  const scale = useNativeScale();

  const [collapsed, setCollapsed] = useState(false);
  const [localHits, setLocalHits] = useState([]);
  const seenKeysRef = useRef(new Set());

  // Poll local battle leaderHits every 250ms for smooth solo & co-op updates.
  useEffect(() => {
    if (!runner || typeof runner.leaderHits !== 'function') {
      setLocalHits([]);
      return undefined;
    }
    const pull = () => {
      try {
        const next = runner.leaderHits();
        setLocalHits(Array.isArray(next) ? next : []);
      } catch {
        setLocalHits([]);
      }
    };
    pull();
    const id = setInterval(pull, 250);
    return () => clearInterval(id);
  }, [runner]);

  const bossMaxHp = Number(bossHp?.max) > 0
    ? Number(bossHp.max)
    : Number(pub?.bossHp?.max) > 0
      ? Number(pub.bossHp.max)
      : 0;

  const rows = useMemo(
    () => mergeLeaderRankRows(pub?.leaderTop, localHits, bossMaxHp),
    [pub?.leaderTop, localHits, bossMaxHp],
  );

  // Track newly entered operator rows so each plays a 0.16s fade-in once.
  const freshSet = new Set();
  for (const r of rows) {
    const key = `${r.pid}\0${r.uid}`;
    if (!seenKeysRef.current.has(key)) {
      freshSet.add(key);
      seenKeysRef.current.add(key);
    }
  }

  const assetsM = data.get('assets');
  const chessMap = data.get('chess') || {};
  const playerMap = useMemo(() => {
    const m = new Map();
    for (const p of pub?.players || []) if (p?.playerId) m.set(p.playerId, p);
    return m;
  }, [pub?.players]);

  const art = {
    listShadow: spriteUrl(manifest, 'boss_damage_stats_panel', '/list_back_shadow', 'list_shadow'),
    btnBack: spriteUrl(manifest, 'boss_damage_stats_panel', '/btn_hide_toggle/back', 'btn_toggle_back'),
    btnArrow: spriteUrl(manifest, 'boss_damage_stats_panel', '/btn_hide_toggle/arrow', 'arrow'),
    btnIcon: spriteUrl(manifest, 'boss_damage_stats_panel', '/btn_hide_toggle/icon', 'icon_btn_damage'),
    cardShadow: spriteUrl(manifest, 'boss_damage_stats_item', '/back_shadow', 'back_shadow'),
    highDec: spriteUrl(manifest, 'boss_damage_stats_item', '/dec', 'high_damage_dec'),
    icoDmg: spriteUrl(manifest, 'boss_damage_stats_item', '/layout_damage_percent/icon', 'icon_damage'),
    icoPct: spriteUrl(manifest, 'boss_damage_stats_item', '/icon_percent', 'icon_percent'),
    avaFrame: spriteUrl(manifest, 'boss_damage_stats_item', '/char_avatar_frame', 'char_avatar_frame'),
    goldGrad: spriteUrl(manifest, 'boss_damage_stats_item', '/gold_gradient', 'char_avatar_gold_gradient'),
    softGlow: texUrl(manifest, 'soft_glow'),
    glowTri: texUrl(manifest, 'glow_triangle'),
  };

  const panelScale = Math.max(0.65, Math.min(1.2, scale));

  return html`<aside
    class=${`native-boss-rank ${collapsed ? 'is-collapsed' : ''}`}
    style=${`--nbr-s:${panelScale.toFixed(4)};`}
    aria-label=${t('领袖伤害排行')}
    data-testid="boss-damage-rank">

    <button type="button"
      class="nbr-toggle"
      data-testid="boss-damage-rank-toggle"
      aria-expanded=${!collapsed}
      aria-label=${collapsed ? t('显示') : t('隐藏')}
      onClick=${(e) => { e.stopPropagation(); setCollapsed((v) => !v); }}>
      ${art.btnBack ? html`<img class="nbr-toggle__back" src=${art.btnBack} alt="" draggable=${false} />` : null}
      ${art.btnArrow ? html`<img class="nbr-toggle__arrow" src=${art.btnArrow} alt="" draggable=${false} />` : null}
      <span class="nbr-toggle__hide">${t('隐藏')}</span>
      ${art.btnIcon ? html`<img class="nbr-toggle__icon" src=${art.btnIcon} alt="" draggable=${false} />` : null}
      <span class="nbr-toggle__show">${t('显示')}</span>
    </button>

    <div class="nbr-list" aria-hidden=${collapsed}>
      ${art.listShadow ? html`<img class="nbr-list__shadow" src=${art.listShadow} alt="" draggable=${false} />` : null}
      ${rows.map((r, idx) => {
        const key = `${r.pid}\0${r.uid}`;
        const pct = bossRankPct(r.dmg, bossMaxHp);
        const rankTier = bossRankTier(pct);
        const chessRec = chessMap[r.chess] || null;
        const player = playerMap.get(r.pid) || null;
        const isSelf = r.pid === myId;
        const isGold = !!(r.golden || chessRec?.isGolden || /_b$/.test(String(r.chess || '')));
        const tier = r.tier || chessRec?.tier || 1;
        const avatarUrl = resolveOpAvatar(r, chessRec, assetsM);
        const tris = TRI_PARTICLES[rankTier] || [];
        return html`<div
          key=${key}
          class=${`nbr-item is-rank-${rankTier}${isSelf ? ' is-self' : ''}${isGold ? ' is-gold' : ''}${freshSet.has(key) ? ' is-fresh' : ''}`}
          data-rank-tier=${rankTier}
          data-order=${idx}>
          ${art.cardShadow ? html`<img class="nbr-item__shadow" src=${art.cardShadow} alt="" draggable=${false} />` : null}

          <div class="nbr-item__fx" aria-hidden="true">
            <img class="nbr-item__glow" src=${art.softGlow} alt="" />
            ${tris.map((p, ti) => html`<img key=${ti}
              class=${`nbr-item__tri is-${p.side}`}
              style=${`--tri-dly:${p.delay}s;--tri-dur:${p.dur}s;--tri-y:${p.y}px;--tri-dx:${p.dx}px;`}
              src=${art.glowTri} alt="" />`)}
            ${rankTier === 3 && art.highDec ? html`<img class="nbr-item__dec" src=${art.highDec} alt="" />` : null}
          </div>

          <div class="nbr-item__name">${player?.name || t('博士')}</div>

          <div class="nbr-item__pct num">
            ${art.icoDmg ? html`<img class="nbr-item__dmgico" src=${art.icoDmg} alt="" draggable=${false} />` : null}
            <span class="nbr-item__pctnum">${pct}</span>
            ${art.icoPct ? html`<img class="nbr-item__pctico" src=${art.icoPct} alt="" draggable=${false} />` : html`<span>%</span>`}
          </div>

          <div class="nbr-item__ava">
            <span class="nbr-item__avaback"></span>
            ${avatarUrl ? html`<img class="nbr-item__avaimg" src=${avatarUrl} alt=${chessRec?.name || r.chess} draggable=${false} />` : null}
            ${isGold && art.goldGrad ? html`<img class="nbr-item__goldgrad" src=${art.goldGrad} alt="" draggable=${false} />` : null}
            ${art.avaFrame ? html`<img class="nbr-item__frame" src=${art.avaFrame} alt="" draggable=${false} />` : null}
            <img class="nbr-item__tier" src=${tierBadgeUrl(tier)} alt=${`T${tier}`} draggable=${false} />
          </div>
        </div>`;
      })}
    </div>
  </aside>`;
}
