// Native "协议启动！" (`autochess_battle_ready_state`) 1:1 Unity prefab + AnimationClip overlay.
// Renders the exact `autochess_battle_ready_state` tree via `NativeNode` inside a Unity
// MatchHeight(720) full-width canvas, driven by `autochess_ready_entry` (3733ms, including the
// 10.55x -> 1.00x Rhodes Island blueprint zoom-out, black_matte wipe, subtle 0.05 stripe band,
// burst rings, title slam, chain dots, staggered spawn light beams) and `autochess_ready_connect_loop`.

import { useCallback, useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { PlayerAvatar, UnitThumb } from './gameComponents.js';
import { sortedPlayers, factionTypes } from './gameLogic.js';
import {
  NativePrepareBackground,
  usePrepareNativeUi,
  usePrepareShellActive,
  prepareSprite,
  enemyTypeSpriteName,
} from './nativePrepareShell.js';
import {
  NativeNode,
  NativeMatchHeightCanvas,
  useNativeUi,
  useNativeClips,
  useNativeViewport,
} from './nativeAutocheUi.js';
import { nativeClipDuration } from './nativeUiAnimation.js';
import { ensurePixi, releaseGl } from '../render/app/pixi.js';
import { cardStore } from './seatArt.js';
import { useStore } from '../store.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';

export const BATTLE_READY_MS = 3733;
const CLIP_START_S = 0.233;
const EFFECTIVE_READY_MS = Math.round(BATTLE_READY_MS - CLIP_START_S * 1000);
const nowPerfMs = () => globalThis.performance?.now?.() ?? Date.now();
const LEAVE_MS = 340;
const SKIP_LEAVE_MS = 160;
const DESIGN_W = 1280;
const DESIGN_H = 720;
const ALLY_SCALE = 0.5;
const ENEMY_SCALE = 0.375;
const BOSS_BOUNDS_MAX_W = 420;
const BOSS_BOUNDS_MAX_H = 390;
const SLOT_STAGGER_S = 0.05;
const SPINE_ENTER_START_S = 1.25;
const SPINE_ENTER_S = 0.38;
const DROP_PU = 73;

export const READY_ALLY_SLOTS = Object.freeze([103, 203, 303, 403]);
export const READY_ENEMY_SLOTS = Object.freeze([1162, 1053, 946.9, 840.8]);

const FALLBACK_ALLY_OPS = ['char_003_kalts', 'char_171_bldsk', 'char_010_chen', 'char_017_huang'];
const READY_TEX = Object.freeze({
  glow: '/assets/ui/native-autochess/textures/fx_glow.png',
  line: '/assets/ui/native-autochess/textures/fx_line.png',
});

const easeOutBack = (x) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

function resolveAllySpine(player, idx, assetsM, localAssets, { spineEntry, validSpine }, used = null, myCard = null, myId = '') {
  const chars = assetsM?.chars;
  if (!chars) return null;
  const tryChar = (cid, skin = null) => {
    if (!cid || !chars[cid] || (used && used.has(cid))) return null;
    const cleanSkin = skin && skin !== 'e1' && skin !== 'e2' ? skin : null;
    const entry = spineEntry(assetsM, cid, { local: localAssets, skin: cleanSkin });
    if (!validSpine(entry)) return null;
    if (used) used.add(cid);
    return { id: cid, entry };
  };
  const isMe = !!(myId && player?.playerId === myId);
  const card = player?.card || null;
  const prefCandidates = [
    [card?.avatar, card?.avatarLook],
    [card?.charId, card?.look],
    ...(isMe && myCard ? [[myCard.avatar, myCard.avatarLook], [myCard.card, myCard.look]] : []),
  ];
  for (const [cid, skin] of prefCandidates) {
    const hit = tryChar(cid, skin);
    if (hit) return hit;
  }
  const rawBand = String(player?.bandId || '').replace(/^band_/, '').toLowerCase();
  if (rawBand.length >= 3) {
    for (const cid of Object.keys(chars)) {
      if (cid.toLowerCase().endsWith(`_${rawBand}`)) {
        const hit = tryChar(cid);
        if (hit) return hit;
      }
    }
  }
  for (let i = 0; i < FALLBACK_ALLY_OPS.length; i++) {
    const hit = tryChar(FALLBACK_ALLY_OPS[(idx + i) % FALLBACK_ALLY_OPS.length]);
    if (hit) return hit;
  }
  for (const cid of Object.keys(chars)) {
    const hit = tryChar(cid);
    if (hit) return hit;
  }
  return null;
}

function resolveEnemySpine(enemyKey, assetsM, localAssets, { spineEntry, validSpine }) {
  if (!enemyKey || !assetsM) return null;
  const entry = spineEntry(assetsM, enemyKey, { local: localAssets });
  return validSpine(entry) ? { id: enemyKey, entry } : null;
}

function resolveFactionEnemySpines(types, factionMap, bossKey, assetsM, localAssets, helpers) {
  const used = new Set(bossKey ? [bossKey] : []);
  const out = [];
  for (const type of types) {
    const info = factionMap?.[type];
    const candidates = [...(info?.pool || []), ...(info?.entries || [])];
    let picked = null;
    for (const key of candidates) {
      if (!key || used.has(key)) continue;
      const resolved = resolveEnemySpine(key, assetsM, localAssets, helpers);
      if (resolved) {
        picked = { type, ...resolved };
        used.add(key);
        break;
      }
    }
    if (picked) out.push(picked);
  }
  return out;
}

function pickIdleClip(actor, entry) {
  const list = actor?.spineData?.animations || actor?.skeleton?.data?.animations || [];
  const names = new Set(list.map((a) => a?.name).filter(Boolean));
  const preferred = [entry?.anims?.idle, 'Idle', 'Relax', 'Default'];
  for (const name of preferred) {
    if (name && names.has(name)) return name;
  }
  return [...names][0] || null;
}

/**
 * Compute uniform scale and ground-aligned coordinates inside the 1280x720 design canvas.
 * Mirrors Arknights `_spineScale = 0.5` (ally), `0.375` (enemy), `_spineBoundsMaxSize = (420, 390)` (boss).
 */
export function computeReadyScale(bounds, { isBoss = false, side = 'ally' } = {}) {
  const base = side === 'ally' ? ALLY_SCALE : ENEMY_SCALE;
  if (!isBoss || !bounds) return base;
  const bw = Math.max(1, Number(bounds.width) || 1);
  const bh = Math.max(1, Number(bounds.height) || 1);
  return Math.min(base, BOSS_BOUNDS_MAX_W / bw, BOSS_BOUNDS_MAX_H / bh);
}

/**
 * Single MatchHeight full-width pixi-spine stage driving corner-anchored slots on both 16:9 and ultrawide viewports.
 */
function BattleReadySpineStage({ players, myId, myCard, leaderKey, types, factionMap, assetsM, localAssets, canvasW, canvasH, startPerfRef, onState }) {
  const hostRef = useRef(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let dead = false;
    let app = null;
    const releases = [];
    const releaseAll = () => {
      for (const fn of releases.splice(0)) {
        try { fn(); } catch { /* ignore */ }
      }
    };

    const cleanup = () => {
      if (app) {
        const view = app.view;
        try { releaseGl(app.renderer); } catch { /* noop */ }
        try { app.destroy(true, { children: true, texture: false, baseTexture: false }); } catch { /* noop */ }
        view?.remove?.();
        app = null;
      }
      releaseAll();
    };

    (async () => {
      try {
        const { assets, spineEntry, validSpine } = await import('../assets.js');
        if (dead) return;
        const helpers = { spineEntry, validSpine };
        const usedAllies = new Set();
        const allies = players.map((p, i) => resolveAllySpine(p, i, assetsM, localAssets, helpers, usedAllies, myCard, myId));
        const bossSpine = resolveEnemySpine(leaderKey, assetsM, localAssets, helpers);
        const minionSpines = resolveFactionEnemySpines(types, factionMap, leaderKey, assetsM, localAssets, helpers);

        const groundY = canvasH - 76;
        const specs = [];
        allies.slice(0, 4).forEach((a, i) => {
          if (!a?.entry) return;
          specs.push({
            entry: a.entry,
            side: 'ally',
            isBoss: false,
            slotIndex: i,
            x: READY_ALLY_SLOTS[i],
            y: groundY,
            flipX: false,
            z: 20 + i,
            delay: SPINE_ENTER_START_S + i * SLOT_STAGGER_S,
          });
        });

        if (bossSpine?.entry) {
          specs.push({
            entry: bossSpine.entry,
            side: 'enemy',
            isBoss: true,
            slotIndex: 0,
            x: canvasW - (DESIGN_W - READY_ENEMY_SLOTS[0]),
            y: groundY,
            flipX: true,
            z: 5,
            delay: SPINE_ENTER_START_S,
          });
        }

        minionSpines.slice(0, 3).forEach((m, i) => {
          if (!m?.entry) return;
          specs.push({
            entry: m.entry,
            side: 'enemy',
            isBoss: false,
            slotIndex: i + 1,
            x: canvasW - (DESIGN_W - READY_ENEMY_SLOTS[i + 1]),
            y: groundY,
            flipX: true,
            z: 22 + i,
            delay: SPINE_ENTER_START_S + (i + 1) * SLOT_STAGGER_S,
          });
        });

        if (!specs.length) {
          if (!dead) onState?.('failed');
          return;
        }

        const P = await ensurePixi();
        if (dead || !P?.spine?.Spine) {
          if (!dead) onState?.('failed');
          return;
        }

        const loaded = await Promise.all(specs.map(async (s) => {
          if (dead || !validSpine(s.entry)) return null;
          let released = false;
          const release = () => {
            if (released) return;
            released = true;
            assets.spine.release(s.entry);
          };
          releases.push(release);
          try {
            const spineData = await assets.spine.acquire(s.entry);
            if (dead || !spineData) { release(); return null; }
            return { ...s, spineData };
          } catch {
            release();
            return null;
          }
        }));
        const ready = loaded.filter(Boolean).sort((a, b) => a.z - b.z);
        if (dead || !ready.length) {
          releaseAll();
          if (!dead) onState?.('failed');
          return;
        }

        app = new P.Application({
          width: Math.round(canvasW),
          height: Math.round(canvasH),
          backgroundAlpha: 0,
          resolution: Math.min(globalThis.devicePixelRatio || 1, 2),
          autoDensity: true,
        });
        const view = app.view;
        view.className = 'prep-ready__spine-canvas';
        view.style.width = '100%';
        view.style.height = '100%';
        view.style.pointerEvents = 'none';
        host.appendChild(view);

        const actors = [];
        const reduced = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        for (const item of ready) {
          const actor = new P.spine.Spine(item.spineData);
          actor.autoUpdate = true;
          const clip = pickIdleClip(actor, item.entry);
          if (clip) {
            try { actor.state.setAnimation(0, clip, true); } catch { /* ignore */ }
          }
          actor.position.set(0, 0);
          actor.scale.set(1, 1);
          try { actor.update(0); } catch { /* wait for pose */ }
          const bounds = typeof actor.getLocalBounds === 'function' ? actor.getLocalBounds() : null;
          const baseScale = computeReadyScale(bounds, { isBoss: item.isBoss, side: item.side });
          const baseX = item.x;
          const baseY = item.y;
          actor.x = baseX;
          actor.y = reduced ? baseY : baseY - DROP_PU;
          actor.scale.set(
            (item.flipX ? -1 : 1) * baseScale * (reduced ? 1 : 0.7),
            baseScale * (reduced ? 1 : 1.4),
          );
          actor.alpha = reduced ? 1 : 0;
          app.stage.addChild(actor);
          actors.push({ actor, baseX, baseY, baseScale, flipX: item.flipX, delay: item.delay });
        }

        if (!reduced && app.ticker) {
          const tick = () => {
            if (dead || !app) return;
            const clipTime = CLIP_START_S + (nowPerfMs() - startPerfRef.current) / 1000;
            let allDone = true;
            for (const a of actors) {
              const tLocal = clipTime - a.delay;
              if (tLocal <= 0) {
                allDone = false;
                continue;
              }
              const u = Math.min(1, tLocal / SPINE_ENTER_S);
              if (u < 1) allDone = false;
              const dropE = 1 - Math.pow(1 - u, 3);
              const sE = easeOutBack(u);
              const sx = 0.7 + 0.3 * sE;
              const sy = 1.4 - 0.4 * sE;
              a.actor.y = a.baseY - DROP_PU * (1 - dropE);
              a.actor.scale.set((a.flipX ? -1 : 1) * a.baseScale * sx, a.baseScale * sy);
              a.actor.alpha = Math.min(1, u * 2.2);
            }
            if (allDone) {
              for (const a of actors) {
                a.actor.y = a.baseY;
                a.actor.scale.set((a.flipX ? -1 : 1) * a.baseScale, a.baseScale);
                a.actor.alpha = 1;
              }
              app.ticker.remove(tick);
            }
          };
          app.ticker.add(tick);
        }

        if (!dead) onState?.('ready');
      } catch {
        cleanup();
        if (!dead) onState?.('failed');
      }
    })();

    return () => {
      dead = true;
      cleanup();
    };
  }, [players, myId, myCard, leaderKey, types, factionMap, assetsM, localAssets, canvasW, canvasH, startPerfRef, onState]);

  return html`<div class="prep-ready__spine-host" ref=${hostRef} aria-hidden="true" style=${{ position: 'absolute', inset: 0, top: 0, right: 0, bottom: 0, left: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 4 }}></div>`;
}

function ReadyNameCardItem({ m, side, name, avatar = null, icon = null, index = 0, show = true }) {
  const source = m?.layouts?.autochess_ready_name_card_item;
  if (!source) return null;
  const isLeft = side === 'left';
  const bind = (n) => {
    if (n.name === 'group_left') return { show: isLeft };
    if (n.name === 'group_right') return { show: !isLeft };
    if (n.name === 'player_avatar_holder') {
      return {
        content: avatar,
        style: {
          display: 'grid',
          placeItems: 'center',
          overflow: 'hidden',
          boxSizing: 'border-box',
          border: '1px solid rgba(255, 255, 255, 0.65)',
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.55)',
        },
      };
    }
    if (n.name === 'icon_enemy') {
      return {
        content: icon,
        style: {
          left: 'auto',
          right: '-12px',
          top: '2px',
          width: '56px',
          height: '56px',
          transform: 'none',
          display: 'grid',
          placeItems: 'center',
        },
      };
    }
    if (n.name === 'text_name') {
      return {
        text: name,
        style: isLeft ? {
          left: '58px',
          top: '6px',
          width: '176px',
          height: '24px',
          transform: 'none',
          color: 'rgba(220, 228, 226, 0.94)',
          fontSize: '18.5px',
          fontWeight: 600,
          lineHeight: 1.15,
          justifyContent: 'flex-start',
          textShadow: '0 1px 6px rgba(0, 0, 0, 0.85)',
        } : {
          left: 'auto',
          right: '48px',
          top: '6px',
          width: '190px',
          height: '24px',
          transform: 'none',
          color: 'rgba(220, 228, 226, 0.94)',
          fontSize: '18.5px',
          fontWeight: 600,
          lineHeight: 1.15,
          justifyContent: 'flex-end',
          textShadow: '0 1px 6px rgba(0, 0, 0, 0.85)',
        },
      };
    }
    if (n.name === 'card_deco_left') {
      return {
        style: isLeft ? {
          left: '58px',
          top: '36px',
          width: '76px',
          height: '12px',
          transform: 'none',
        } : {
          left: 'auto',
          right: '48px',
          top: '36px',
          width: '80px',
          height: '12px',
          transform: 'none',
        },
      };
    }
    return null;
  };
  return html`<div class=${`native-ready-nc native-ready-nc--${side}${show ? ' is-in' : ''}`} style=${{ '--nc-idx': index, position: 'relative', width: '206px', height: '60px', flex: 'none' }}>
    <${NativeNode} node=${source} m=${m} bind=${bind} root=${true} />
  </div>`;
}

function ReadyBeamSlot({ delayS }) {
  return html`<span class="prep-ready__beam" style=${{ '--beam-delay': `${delayS.toFixed(3)}s` }}>
    <img class="prep-ready__beam-glow" src=${READY_TEX.glow} alt="" draggable=${false} />
    <img class="prep-ready__beam-line" src=${READY_TEX.line} alt="" draggable=${false} />
  </span>`;
}

export function NativeBattleReadyOverlay({ pub, gd, onDone }) {
  const [leaving, setLeaving] = useState(false);
  const [spineState, setSpineState] = useState('loading');
  const [elapsed, setElapsed] = useState(CLIP_START_S);
  const startPerfRef = useRef(nowPerfMs());
  const doneRef = useRef(false);
  const leavingRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const timersRef = useRef([]);
  const nativeUi = usePrepareNativeUi();
  const inShell = usePrepareShellActive();
  const myId = useStore((s) => s.me.playerId);
  const myCard = useMemo(() => cardStore.get(), []);
  const m = useNativeUi();
  const clips = useNativeClips();
  const vp = useNativeViewport();

  const scale = Math.min(vp.width / DESIGN_W, vp.height / DESIGN_H);
  const canvasW = vp.width / scale;
  const canvasH = vp.height / scale;

  const finishOnce = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDoneRef.current?.();
  }, []);

  const skip = useCallback(() => {
    if (doneRef.current || leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    for (const id of timersRef.current) clearTimeout(id);
    timersRef.current = [setTimeout(finishOnce, SKIP_LEAVE_MS)];
  }, [finishOnce]);

  useEffect(() => {
    const reduced = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setElapsed(BATTLE_READY_MS / 1000);
    }
    let alive = true;
    let raf = 0;
    const t0 = nowPerfMs();
    startPerfRef.current = t0;
    const tick = (now) => {
      if (!alive) return;
      const cur = CLIP_START_S + ((now ?? nowPerfMs()) - t0) / 1000;
      setElapsed(cur);
      raf = requestAnimationFrame(tick);
    };
    if (!reduced) raf = requestAnimationFrame(tick);

    const t1 = setTimeout(() => { leavingRef.current = true; setLeaving(true); }, Math.max(400, EFFECTIVE_READY_MS - LEAVE_MS));
    const t2 = setTimeout(finishOnce, EFFECTIVE_READY_MS);
    timersRef.current = [t1, t2];
    const onKey = (e) => {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        skip();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
      for (const id of timersRef.current) clearTimeout(id);
    };
  }, [finishOnce, skip]);

  const players = useMemo(() => sortedPlayers(pub || {}).slice(0, 4), [pub]);
  const boss = pub?.bossId ? gd?.boss?.(pub.bossId) : null;
  const leaderKey = boss?.enemyKey || pub?.enemyLeader || pub?.bossId || null;
  const leader = leaderKey ? gd?.enemy?.(leaderKey) : null;
  const stage = pub?.stageId ? gd?.stage?.(pub.stageId) : null;
  const types = useMemo(() => factionTypes(pub?.factions).slice(0, 3), [pub?.factions]);
  const factionMap = gd?.factions?.types || {};

  const assetsM = gd?.m || data.get('assets');
  const localAssets = data.get('local');
  const bossIcoSp = prepareSprite(nativeUi, 'autochess_icon_boss');
  const bossBkgSp = prepareSprite(nativeUi, 'img_boss_bkg');
  const mascotSp = prepareSprite(nativeUi, 'img_char_spine_outer');
  const enemyItems = useMemo(() => {
    const out = [{
      key: 'boss',
      name: boss?.name || leader?.name || stage?.name || t('敌方领袖'),
      icon: bossIcoSp ? html`<img src=${bossIcoSp.url} alt="" style=${{ width: '56px', height: '56px', objectFit: 'contain' }} draggable=${false} />` : null,
    }];
    for (const type of types) {
      const info = factionMap[type];
      const name = info?.name || type;
      const fSp = prepareSprite(nativeUi, enemyTypeSpriteName(type, info?.icon, name));
      out.push({
        key: type,
        name,
        icon: fSp ? html`<img src=${fSp.url} alt="" style=${{ width: '48px', height: '48px', objectFit: 'contain' }} draggable=${false} />` : null,
      });
    }
    return out.slice(0, 4);
  }, [boss, leader, stage, types, factionMap, bossIcoSp, nativeUi]);

  const readyRoot = m?.layouts?.autochess_battle_ready_state || null;
  const entryClip = clips?.autochess_ready_entry || null;
  const connectClip = clips?.autochess_ready_connect_loop || null;
  const connectDur = connectClip ? nativeClipDuration(connectClip) : 2;
  const animations = [];
  if (readyRoot && entryClip) {
    animations.push({ clip: entryClip, time: elapsed, root: readyRoot.path, loop: false });
  }
  if (readyRoot && connectClip) {
    const connectNodePath = readyRoot.path + '/root_connect/root_point';
    animations.push({ clip: connectClip, time: connectDur > 0 ? elapsed % connectDur : 0, root: connectNodePath, loop: true });
  }

  const tagsVisible = elapsed >= 1.2;
  const bind = (n) => {
    const p = n.path;
    if (n.name === 'group_common_bg') return { show: false };
    if (n.name === 'common_bg_matte') return { style: { background: 'rgba(0, 0, 0, 0.30)' } };
    if (n.name === 'black_matte') {
      const rawA = Math.max(0, Math.min(1, n.image?.color?.a ?? 0));
      const localT = Math.max(0, elapsed - CLIP_START_S);
      const peak = localT < 0.08 ? 0.52 + 0.20 * (localT / 0.08) : 0.72;
      const matteA = rawA <= 0.002 ? 0 : Math.max(0, Math.min(0.72, rawA * peak));
      return {
        imageOpacity: matteA,
        style: { left: 0, top: 0, width: '100%', height: '100%', transform: 'none', zIndex: 25, pointerEvents: 'none' },
      };
    }
    if (n.name === 'group_chain_line') {
      return { style: { opacity: elapsed < 1.22 ? 0 : Math.min(1, (elapsed - 1.22) / 0.25) } };
    }
    if (p.endsWith('/group_chain_line/root_player/root_player1')) return { show: players.length >= 1 };
    if (p.endsWith('/group_chain_line/root_player/root_player2')) return { show: players.length >= 2 };
    if (p.endsWith('/group_chain_line/root_player/root_player3')) return { show: players.length >= 3 };
    if (p.endsWith('/group_chain_line/root_player/root_player4')) return { show: players.length >= 4 };
    if (p.endsWith('/group_chain_line/root_enemy/root_enemy1')) return { show: enemyItems.length >= 1 };
    if (p.endsWith('/group_chain_line/root_enemy/root_enemy2')) return { show: enemyItems.length >= 2 };
    if (p.endsWith('/group_chain_line/root_enemy/root_enemy3')) return { show: enemyItems.length >= 3 };
    if (p.endsWith('/group_chain_line/root_enemy/root_enemy4')) return { show: enemyItems.length >= 4 };
    if (p.includes('/group_chain_line/') && n.name === 'line_fx') {
      return { style: { opacity: 0.42, height: '1.5px', filter: 'brightness(0.95)' } };
    }

    if (n.name === 'group_name_card') {
      return { style: { zIndex: 12, pointerEvents: 'none' } };
    }
    if (p.endsWith('/group_name_card/group_player')) {
      return {
        style: { left: '16px', top: '16px', width: '240px', height: '276px', display: 'flex', flexDirection: 'column', gap: '4px', zIndex: 12 },
        content: players.map((pl, idx) => html`<${ReadyNameCardItem}
          key=${pl.playerId} m=${m} side="left" name=${pl.name || t('博士')}
          avatar=${html`<${PlayerAvatar} player=${pl} self=${pl.playerId === myId} size="md" class="prep-ready__tag-ava" />`}
          index=${idx} show=${tagsVisible} />`),
      };
    }
    if (p.endsWith('/group_name_card/group_enemy')) {
      return {
        style: { left: 'auto', right: '22px', top: '16px', width: '240px', height: '276px', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', zIndex: 12 },
        content: enemyItems.map((it, idx) => html`<${ReadyNameCardItem}
          key=${it.key} m=${m} side="right" name=${it.name} icon=${it.icon} index=${idx} show=${tagsVisible} />`),
      };
    }

    if (p.includes('/group_spine/group_player/root_')) {
      const idx = Number(n.name.slice(5)) - 1;
      if (idx >= players.length) return { show: false };
      return { style: { zIndex: 6 }, content: html`<${ReadyBeamSlot} delayS=${Math.max(0, SPINE_ENTER_START_S - CLIP_START_S + idx * SLOT_STAGGER_S)} />` };
    }
    if (p.includes('/group_spine/group_enemy/root_')) {
      const idx = Number(n.name.slice(5)) - 1;
      if (idx >= enemyItems.length) return { show: false };
      return { style: { zIndex: 6 }, content: html`<${ReadyBeamSlot} delayS=${Math.max(0, SPINE_ENTER_START_S - CLIP_START_S + idx * SLOT_STAGGER_S)} />` };
    }

    if (n.name === 'group_title') {
      return { style: { zIndex: 14, pointerEvents: 'none' } };
    }
    if (n.name === 'text_title') {
      return {
        text: t('协议启动！'),
        style: {
          left: 0,
          width: '100%',
          fontSize: '50px',
          fontWeight: 900,
          letterSpacing: '0.08em',
          color: '#24e4b8',
          textShadow: '0 0 22px rgba(24, 188, 150, 0.45), 0 3px 12px rgba(0, 0, 0, 0.65)',
          justifyContent: 'center',
          textAlign: 'center',
        },
      };
    }
    if (n.name === 'root_connect') {
      return {
        style: {
          left: 'auto',
          right: '18px',
          top: 'auto',
          bottom: '12px',
          width: 'auto',
          minWidth: '176px',
          height: '58px',
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '4px',
          padding: '0 24px',
          zIndex: 15,
        },
      };
    }
    if (p.endsWith('/root_connect/bg')) {
      return {
        style: { position: 'absolute', inset: 0, width: '100%', height: '58px', top: 0, left: 0, transform: 'none', opacity: 0.72 },
      };
    }
    if (n.name === 'text_connect') {
      return {
        text: t('正在连接'),
        style: {
          position: 'relative',
          left: 'auto',
          top: 'auto',
          width: 'max-content',
          height: '44px',
          transform: 'none',
          color: 'rgba(31, 239, 191, 1)',
          fontSize: '24px',
          fontWeight: 600,
          letterSpacing: '0.04em',
          textShadow: '0 0 12px rgba(31, 239, 191, 0.45)',
          zIndex: 2,
        },
      };
    }
    if (n.name === 'root_point') {
      return {
        style: {
          position: 'relative',
          left: 'auto',
          top: 'auto',
          width: '22px',
          height: '44px',
          transform: 'none',
          zIndex: 2,
        },
      };
    }
    return null;
  };

  return html`<div
    class=${`prep-native prep-ready-overlay${inShell ? ' in-shell' : ''}${leaving ? ' is-leaving' : ''}${spineState === 'ready' ? ' has-spine' : ''}${spineState === 'failed' ? ' spine-failed' : ''}`}
    role="status"
    aria-live="polite"
    data-testid="native-battle-ready"
    onClick=${skip}
    title=${t('点击或按空格跳过')}
    style=${{ background: inShell ? 'transparent' : '#0c0f0e', zIndex: 95 }}>
    ${inShell ? null : html`<${NativePrepareBackground} manifest=${nativeUi} dim=${false} animated=${false} />`}
    ${readyRoot ? html`<${NativeMatchHeightCanvas} className="prep-ready__mh-canvas">
      <${NativeNode} node=${readyRoot} m=${m} bind=${bind} root=${true} animations=${animations} />
      <${BattleReadySpineStage}
        players=${players}
        myId=${myId}
        myCard=${myCard}
        leaderKey=${leaderKey}
        types=${types}
        factionMap=${factionMap}
        assetsM=${assetsM}
        localAssets=${localAssets}
        canvasW=${canvasW}
        canvasH=${canvasH}
        startPerfRef=${startPerfRef}
        onState=${setSpineState} />
      ${spineState === 'failed' ? html`<div class="prep-ready__fallback-layer">
        <div class="prep-ready__lineup prep-ready__lineup--ally">
          ${players.map((p, idx) => html`<div key=${p.playerId} class="prep-ready__stand" style=${{ '--stagger': idx }}>
            <div class="prep-ready__stand-figure">
              ${mascotSp ? html`<img class="prep-ready__stand-mascot" src=${mascotSp.url} alt=${p.name || t('博士')} draggable=${false} />`
                : html`<${PlayerAvatar} player=${p} size="lg" class="prep-ready__stand-ava" />`}
            </div>
          </div>`)}
        </div>
        ${leaderKey ? html`<div class="prep-ready__lineup prep-ready__lineup--enemy">
          <div class="prep-ready__boss">
            ${bossBkgSp ? html`<img class="prep-ready__boss-bkg" src=${bossBkgSp.url} alt="" draggable=${false} />` : null}
            <${UnitThumb} kind="enemy" id=${leaderKey} size="lg" class="prep-ready__boss-ava" />
          </div>
        </div>` : null}
      </div>` : null}
    <//>` : null}
    <div class=${`prep-ready__exit-veil${leaving ? ' is-on' : ''}`} aria-hidden="true" />
  </div>`;
}
