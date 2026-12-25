// Native "协议启动！" (autochess_battle_ready_state) 1:1 transition overlay
// Exact 1280x720 coordinate system & animation parity with H:\Arknights:
//   - group_player (510x386, anchor 0,0): x=[103, 203, 303, 403], bottom=80pu, scale=0.50, facing right
//   - group_enemy  (510x386, anchor 1,0): x=[1162, 1053, 946.9, 840.8], bottom=80pu, scale=0.375, facing left
//   - Boss bounds clamp: max (420, 390) at 1280x720
//   - autochess_show_spine: 0.05s stagger per slot, 73pu drop, (0.7,1.4)->(1,1) squash-stretch + fx_glow/fx_line beam
//   - Static fallback standees render ONLY if Spine fails to load
//   - _UpdateDecorDots lights exactly allyCount / enemyCount chain points

import { useCallback, useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { PlayerAvatar, UnitThumb } from './gameComponents.js';
import { sortedPlayers, factionTypes } from './gameLogic.js';
import {
  NativePrepareBackground,
  usePrepareNativeUi,
  prepareSprite,
  enemyTypeSpriteName,
} from './nativePrepareShell.js';
import { ensurePixi, releaseGl } from '../render/app/pixi.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';

export const BATTLE_READY_MS = 3000;
const LEAVE_MS = 340;
const SKIP_LEAVE_MS = 160;
const DESIGN_W = 1280;
const DESIGN_H = 720;
const GROUND_Y = DESIGN_H - 80; // 640pu (bottom=80pu)
const ALLY_SCALE = 0.50;
const ENEMY_SCALE = 0.375;
const BOSS_BOUNDS_MAX_W = 420;
const BOSS_BOUNDS_MAX_H = 390;
const SLOT_STAGGER_S = 0.05;
const SPINE_ENTER_S = 0.38;
const DROP_PU = 73;

export const READY_ALLY_SLOTS = Object.freeze([103, 203, 303, 403]);
export const READY_ENEMY_SLOTS = Object.freeze([1162, 1053, 946.9, 840.8]);

const FALLBACK_ALLY_OPS = ['char_003_kalts', 'char_171_bldsk', 'char_010_chen', 'char_017_huang'];
const READY_TEX = Object.freeze({
  stripe: '/assets/ui/native-autochess/textures/bg_stripe_repeat.png',
  glow: '/assets/ui/native-autochess/textures/fx_glow.png',
  line: '/assets/ui/native-autochess/textures/fx_line.png',
});

const easeOutBack = (x) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

function resolveAllySpine(player, idx, assetsM, localAssets, { spineEntry, validSpine }, used = null) {
  const chars = assetsM?.chars;
  if (!chars) return null;
  const tryChar = (cid) => {
    if (!cid || !chars[cid] || (used && used.has(cid))) return null;
    const entry = spineEntry(assetsM, cid, { local: localAssets });
    if (!validSpine(entry)) return null;
    if (used) used.add(cid);
    return { id: cid, entry };
  };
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
 * Single 1280x720 pixi-spine stage driving exact autochess_battle_ready_state coordinates
 * and `autochess_show_spine` drop + squash-stretch animation.
 */
function BattleReadySpineStage({ players, leaderKey, types, factionMap, assetsM, localAssets, onState }) {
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
        const allies = players.map((p, i) => resolveAllySpine(p, i, assetsM, localAssets, helpers, usedAllies));
        const bossSpine = resolveEnemySpine(leaderKey, assetsM, localAssets, helpers);
        const minionSpines = resolveFactionEnemySpines(types, factionMap, leaderKey, assetsM, localAssets, helpers);

        const specs = [];
        allies.slice(0, 4).forEach((a, i) => {
          if (!a?.entry) return;
          specs.push({
            entry: a.entry,
            side: 'ally',
            isBoss: false,
            slotIndex: i,
            x: READY_ALLY_SLOTS[i],
            y: GROUND_Y,
            flipX: false,
            z: 20 + i,
            delay: i * SLOT_STAGGER_S,
          });
        });

        if (bossSpine?.entry) {
          specs.push({
            entry: bossSpine.entry,
            side: 'enemy',
            isBoss: true,
            slotIndex: 0,
            x: READY_ENEMY_SLOTS[0],
            y: GROUND_Y,
            flipX: true,
            z: 5,
            delay: 0,
          });
        }

        minionSpines.slice(0, 3).forEach((m, i) => {
          if (!m?.entry) return;
          specs.push({
            entry: m.entry,
            side: 'enemy',
            isBoss: false,
            slotIndex: i + 1,
            x: READY_ENEMY_SLOTS[i + 1],
            y: GROUND_Y,
            flipX: true,
            z: 22 + i,
            delay: (i + 1) * SLOT_STAGGER_S,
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
          width: DESIGN_W,
          height: DESIGN_H,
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
          // Standing Spine skeletons share their foot origin at local (0, 0): only shift by bounds when
          // a boss skeleton reports a non-zero offset well below its origin.
          const footY = item.isBoss && bounds && Math.abs(bounds.y + bounds.height) > 2 ? (bounds.y + bounds.height) : 0;
          const baseX = item.x;
          const baseY = item.y - footY * baseScale;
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
          let elapsed = 0;
          const tick = () => {
            if (dead || !app) return;
            elapsed += (app.ticker.deltaMS || 16.67) / 1000;
            let allDone = true;
            for (const a of actors) {
              const tLocal = elapsed - a.delay;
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
  }, [players, leaderKey, types, factionMap, assetsM, localAssets, onState]);

  return html`<div class="prep-ready__spine-host" ref=${hostRef} aria-hidden="true"></div>`;
}

export function NativeBattleReadyOverlay({ pub, gd, onDone }) {
  const [leaving, setLeaving] = useState(false);
  const [spineState, setSpineState] = useState('loading'); // 'loading' | 'ready' | 'failed'
  const doneRef = useRef(false);
  const leavingRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const timersRef = useRef([]);
  const nativeUi = usePrepareNativeUi();

  const terrainSp = prepareSprite(nativeUi, 'bg_terrain');
  const linesSp = prepareSprite(nativeUi, 'terrian_lines');
  const ringSp = prepareSprite(nativeUi, 'bg_ring');
  const ringSliceSp = prepareSprite(nativeUi, 'bg_ring_slice');
  const rhodesSp = prepareSprite(nativeUi, 'rhodes');
  const rhodesOutlineSp = prepareSprite(nativeUi, 'rhodes_outline');
  const decoLeftSp = prepareSprite(nativeUi, 'card_deco_left');
  const decoRightSp = prepareSprite(nativeUi, 'card_deco_right');
  const bossIcoSp = prepareSprite(nativeUi, 'autochess_icon_boss');
  const bossBkgSp = prepareSprite(nativeUi, 'img_boss_bkg');
  const mascotSp = prepareSprite(nativeUi, 'img_char_spine_outer');
  const connectBgSp = prepareSprite(nativeUi, 'connecting_bg');
  const mountainLSp = prepareSprite(nativeUi, 'bg_mountain1');
  const mountainRSp = prepareSprite(nativeUi, 'bg_mountain2');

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
    const t1 = setTimeout(() => { leavingRef.current = true; setLeaving(true); }, Math.max(400, BATTLE_READY_MS - LEAVE_MS));
    const t2 = setTimeout(finishOnce, BATTLE_READY_MS);
    timersRef.current = [t1, t2];
    const onKey = (e) => {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        skip();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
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
  const enemyDotCount = Math.min(4, (leaderKey ? 1 : 0) + types.length);

  return html`<div
    class=${`prep-native prep-ready-overlay${leaving ? ' is-leaving' : ''}${spineState === 'ready' ? ' has-spine' : ''}${spineState === 'failed' ? ' spine-failed' : ''}`}
    role="status"
    aria-live="polite"
    data-testid="native-battle-ready"
    onClick=${skip}
    title=${t('点击或按空格跳过')}>
    <${NativePrepareBackground} manifest=${nativeUi} dim=${false} animated=${false} />

    <div class="prep-ready__backdrop" aria-hidden="true">
      ${mountainLSp ? html`<img class="prep-ready__mtn prep-ready__mtn--l" src=${mountainLSp.url} alt="" draggable=${false} />` : null}
      ${mountainRSp ? html`<img class="prep-ready__mtn prep-ready__mtn--r" src=${mountainRSp.url} alt="" draggable=${false} />` : null}
      <div class="prep-ready__stripe-band" style=${{ backgroundImage: `url("${READY_TEX.stripe}")` }}></div>
      ${terrainSp ? html`<img class="prep-ready__terrain" src=${terrainSp.url} alt="" draggable=${false} />` : null}
      ${linesSp ? html`<img class="prep-ready__lines" src=${linesSp.url} alt="" draggable=${false} />` : null}
      <div class="prep-ready__holo-glow"></div>
      <div class="prep-ready__holo-pulse"></div>
      ${ringSp ? html`<img class="prep-ready__ring" src=${ringSp.url} alt="" draggable=${false} />` : null}
      ${ringSliceSp ? html`<img class="prep-ready__ring-slice" src=${ringSliceSp.url} alt="" draggable=${false} />` : null}
      <div class="prep-ready__blueprint">
        ${rhodesSp ? html`<img class="prep-ready__rhodes" src=${rhodesSp.url} alt="" draggable=${false} />` : null}
        ${rhodesOutlineSp ? html`<img class="prep-ready__rhodes-out" src=${rhodesOutlineSp.url} alt="" draggable=${false} />` : null}
      </div>

      <span class="prep-ready__burst prep-ready__burst--1"><i></i></span>
      <span class="prep-ready__burst prep-ready__burst--2"><i></i></span>
      <span class="prep-ready__burst prep-ready__burst--3"><i></i></span>

      <svg class="prep-ready__chains" viewBox="0 0 1280 720" preserveAspectRatio="xMidYMid slice">
        <g stroke="rgba(45, 245, 198, 0.52)" stroke-width="1.2" fill="none">
          <line x1="529" y1="393" x2="290" y2="575" stroke-dasharray="3 3" />
          <line x1="789" y1="268" x2="1055" y2="390" stroke-dasharray="3 3" />
          <line x1="764" y1="289" x2="965" y2="418" stroke-dasharray="3 3" />
        </g>
        <g fill="#a6ffea" stroke="#18bc96" stroke-width="1.5">
          ${players.slice(0, 4).map((_, i) => html`<rect key=${`pa-${i}`} x=${524 - i * 44} y=${388 + i * 32} width="9" height="9" />`)}
          ${Array.from({ length: enemyDotCount }).map((_, i) => html`<rect key=${`pe-${i}`} x=${759 + i * 26} y=${263 + i * 16} width="8" height="8" />`)}
        </g>
      </svg>
    </div>

    <div class="prep-ready__design-canvas">
      <div class="prep-ready__beams" aria-hidden="true">
        ${players.slice(0, 4).map((p, i) => html`<span
          key=${`ab-${p.playerId}`}
          class="prep-ready__beam prep-ready__beam--ally"
          style=${{ left: `${(READY_ALLY_SLOTS[i] / DESIGN_W) * 100}%`, '--beam-delay': `${i * SLOT_STAGGER_S}s` }}>
          <img class="prep-ready__beam-glow" src=${READY_TEX.glow} alt="" />
          <img class="prep-ready__beam-line" src=${READY_TEX.line} alt="" />
        </span>`)}
        ${Array.from({ length: enemyDotCount }).map((_, i) => html`<span
          key=${`eb-${i}`}
          class="prep-ready__beam prep-ready__beam--enemy"
          style=${{ left: `${(READY_ENEMY_SLOTS[i] / DESIGN_W) * 100}%`, '--beam-delay': `${i * SLOT_STAGGER_S}s` }}>
          <img class="prep-ready__beam-glow" src=${READY_TEX.glow} alt="" />
          <img class="prep-ready__beam-line" src=${READY_TEX.line} alt="" />
        </span>`)}
      </div>

      <${BattleReadySpineStage}
        players=${players}
        leaderKey=${leaderKey}
        types=${types}
        factionMap=${factionMap}
        assetsM=${assetsM}
        localAssets=${localAssets}
        onState=${setSpineState} />

      ${spineState === 'failed' ? html`<div class="prep-ready__lineup prep-ready__lineup--ally">
        ${players.map((p, idx) => html`<div key=${p.playerId} class="prep-ready__stand" style=${{ '--stagger': idx }}>
          <div class="prep-ready__stand-figure">
            ${mascotSp ? html`<img class="prep-ready__stand-mascot" src=${mascotSp.url} alt=${p.name || t('博士')} draggable=${false} />`
              : html`<${PlayerAvatar} player=${p} size="lg" class="prep-ready__stand-ava" />`}
          </div>
          <span class="prep-ready__stand-floor" aria-hidden="true"></span>
        </div>`)}
      </div>` : null}

      ${spineState === 'failed' && leaderKey ? html`<div class="prep-ready__lineup prep-ready__lineup--enemy">
        <div class="prep-ready__enemy-group">
          <div class="prep-ready__boss">
            ${bossBkgSp ? html`<img class="prep-ready__boss-bkg" src=${bossBkgSp.url} alt="" draggable=${false} />` : null}
            <${UnitThumb} kind="enemy" id=${leaderKey} size="lg" class="prep-ready__boss-ava" />
          </div>
        </div>
      </div>` : null}
    </div>

    <div class="prep-ready__top">
      <ul class="prep-ready__ally-tags" aria-label=${t('我方阵营')}>
        ${players.map((p, idx) => html`<li key=${p.playerId} class="prep-ready__tag-row" style=${{ '--stagger': idx }}>
          <${PlayerAvatar} player=${p} size="md" class="prep-ready__tag-ava" />
          <div class="prep-ready__tag-txt">
            <strong>${p.name || t('博士')}</strong>
            ${decoLeftSp ? html`<img class="prep-ready__deco" src=${decoLeftSp.url} alt="" draggable=${false} />`
              : html`<span class="prep-ready__proto-bar"><i></i>STRONGHOLD PROTOCOL</span>`}
          </div>
        </li>`)}
      </ul>

      <ul class="prep-ready__enemy-tags" aria-label=${t('敌方阵营')}>
        <li class="prep-ready__tag-row prep-ready__tag-row--right" style=${{ '--stagger': 0 }}>
          <div class="prep-ready__tag-txt">
            <strong>${boss?.name || leader?.name || stage?.name || t('敌方领袖')}</strong>
            ${decoRightSp ? html`<img class="prep-ready__deco" src=${decoRightSp.url} alt="" draggable=${false} />`
              : html`<span class="prep-ready__proto-bar">STRONGHOLD PROTOCOL<i></i></span>`}
          </div>
          <span class="prep-ready__eico is-boss">
            ${bossIcoSp ? html`<img src=${bossIcoSp.url} alt="" draggable=${false} />` : null}
          </span>
        </li>
        ${types.map((type, idx) => {
          const info = factionMap[type];
          const name = info?.name || type;
          const spName = enemyTypeSpriteName(type, info?.icon, name);
          const fSp = prepareSprite(nativeUi, spName);
          return html`<li key=${type} class="prep-ready__tag-row prep-ready__tag-row--right" style=${{ '--stagger': idx + 1 }}>
            <div class="prep-ready__tag-txt">
              <strong>${name}</strong>
              ${decoRightSp ? html`<img class="prep-ready__deco" src=${decoRightSp.url} alt="" draggable=${false} />`
                : html`<span class="prep-ready__proto-bar">STRONGHOLD PROTOCOL<i></i></span>`}
            </div>
            <span class="prep-ready__eico">
              ${fSp ? html`<img src=${fSp.url} alt="" draggable=${false} />` : null}
            </span>
          </li>`;
        })}
      </ul>
    </div>

    <div class="prep-ready__stage">
      <header class="prep-ready__titlebox">
        <h1 class="prep-ready__title">${t('协议启动！')}</h1>
        <div class="prep-ready__subtitle-bar">
          <span class="prep-ready__subtitle">STRONGHOLD PROTOCOL</span>
        </div>
      </header>
    </div>

    <div class="prep-ready__connect" style=${connectBgSp ? { backgroundImage: `url(${connectBgSp.url})`, backgroundSize: '100% 100%' } : undefined}>
      <span class="prep-ready__connect-txt">${t('正在连接')}<i class="prep-ready__connect-dots" aria-hidden="true"><b>.</b><b>.</b><b>.</b></i></span>
    </div>
  </div>`;
}
