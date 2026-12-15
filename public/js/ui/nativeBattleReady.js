// Native "协议启动！" (autochess_battle_ready_state) 1:1 transition overlay
// Matches Arknights autochess_battle_ready_state layout & sprites:
//   - -58.3° tilted Rhodes Island hologram blueprint + cyan stripe band + terrain contour lines
//   - 3 scatter burst circles with 4-dot diamond cores + tactical chain lines & glowing nodes
//   - Vibrant mint-cyan (#18bc96) "协议启动！" below ship + mint bar "STRONGHOLD PROTOCOL"
//   - Real pixi-spine chibi standees: left ally operators vs right giant Boss + special enemy squad
//   - Top-left ally & top-right enemy name cards (44pu avatar / 68pu enemy icon) + #1fefbf "正在连接..."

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
const FALLBACK_ALLY_OPS = ['char_003_kalts', 'char_171_bldsk', 'char_010_chen', 'char_017_huang'];

function resolveAllySpine(player, idx, assetsM, localAssets, { spineEntry, validSpine }) {
  const chars = assetsM?.chars;
  if (!chars) return null;
  const tryChar = (cid) => {
    if (!cid || !chars[cid]) return null;
    const entry = spineEntry(assetsM, cid, { local: localAssets });
    return validSpine(entry) ? { id: cid, entry } : null;
  };
  // 1) Match bandId token (e.g. band_bldsk -> char_171_bldsk)
  const rawBand = String(player?.bandId || '').replace(/^band_/, '').toLowerCase();
  if (rawBand.length >= 3) {
    for (const cid of Object.keys(chars)) {
      if (cid.toLowerCase().endsWith(`_${rawBand}`)) {
        const hit = tryChar(cid);
        if (hit) return hit;
      }
    }
  }
  // 2) Deterministic fallback from iconic Rhodes Island operators on disk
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

function placeStandingActor(actor, { x, groundY, targetH, maxW = null, fixedScale = null, stageW = 1280, stageH = 480, flipX }) {
  actor.position.set(0, 0);
  actor.scale.set(1, 1);
  try { actor.update(0); } catch { /* wait for first pose */ }
  if (Number.isFinite(fixedScale) && fixedScale > 0) {
    actor.scale.set(flipX ? -fixedScale : fixedScale, fixedScale);
    const padX = Math.max(14, Math.round(stageW * 0.015));
    actor.x = Math.min(stageW - padX, Math.max(padX, x));
    actor.y = Math.min(stageH - 6, groundY);
    return;
  }
  const b = typeof actor.getLocalBounds === 'function' ? actor.getLocalBounds() : null;
  const bh = Math.max(40, b?.height || 300);
  const bw = Math.max(40, b?.width || 240);
  const widthCap = Number.isFinite(maxW) && maxW > 0 ? maxW : targetH * 1.15;
  const scale = Math.min(targetH / bh, widthCap / bw);
  actor.scale.set(flipX ? -scale : scale, scale);
  const centerX = b ? b.x + b.width / 2 : 0;
  const bottomY = b ? b.y + b.height : 0;
  actor.x = x - (flipX ? -centerX : centerX) * scale;
  actor.y = groundY - bottomY * scale;

  // Clamp actor's rendered bounding box safely inside the Spine stage canvas so oversized bosses never clip
  if (b) {
    const x1 = actor.x + b.x * (flipX ? -scale : scale);
    const x2 = actor.x + (b.x + b.width) * (flipX ? -scale : scale);
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = actor.y + b.y * scale;
    const maxY = actor.y + (b.y + b.height) * scale;
    const padX = Math.max(14, Math.round(stageW * 0.015));
    const padTop = 10;
    const padBot = 6;
    if (maxX > stageW - padX) actor.x -= (maxX - (stageW - padX));
    if (minX < padX) actor.x += (padX - minX);
    if (minY < padTop) actor.y += (padTop - minY);
    if (maxY > stageH - padBot) actor.y -= (maxY - (stageH - padBot));
  }
}

/**
 * Lightweight single-canvas pixi-spine stage for 4/4 "协议启动！" bottom lineup:
 * Left = ally operator Spine chibis facing right; Right = giant Boss + special enemy Spine squad facing left.
 */
function BattleReadySpineStage({ players, leaderKey, types, factionMap, assetsM, localAssets, onLoaded }) {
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

    (async () => {
      try {
        const { assets, spineEntry, validSpine } = await import('../assets.js');
        if (dead) return;
        const helpers = { spineEntry, validSpine };
        const allies = players.map((p, i) => resolveAllySpine(p, i, assetsM, localAssets, helpers));
        const bossSpine = resolveEnemySpine(leaderKey, assetsM, localAssets, helpers);
        const minionSpines = resolveFactionEnemySpines(types, factionMap, leaderKey, assetsM, localAssets, helpers);

        const specs = [];
        // Left ally positions (normalized 0..1 across expanded stage width, evenly spaced on a uniform ground line)
        const allyXsByCount = {
          1: [0.12],
          2: [0.09, 0.195],
          3: [0.08, 0.18, 0.28],
          4: [0.07, 0.16, 0.25, 0.34],
        };
        const allyXs = allyXsByCount[allies.length] || [0.07, 0.16, 0.25, 0.34];
        allies.forEach((a, i) => {
          if (!a?.entry) return;
          specs.push({
            entry: a.entry,
            nx: allyXs[i] ?? (0.07 + i * 0.09),
            ny: 0.91,
            hFrac: 0.38,
            uniformScale: true,
            flipX: false,
            z: 10 + i,
          });
        });

        // Right giant Boss (back-right, kept well inside right/top bounds so tall/wide bosses never clip)
        if (bossSpine?.entry) {
          specs.push({
            entry: bossSpine.entry,
            nx: 0.855,
            ny: 0.89,
            hFrac: 0.72,
            wFrac: 0.24,
            flipX: true,
            z: 5,
          });
        }

        // Right special enemy minions staggered clearly in front-left & right-front of Boss
        const minionSlots = [
          { nx: 0.725, ny: 0.91, hFrac: 0.36, wFrac: 0.14, z: 12 },
          { nx: 0.79, ny: 0.925, hFrac: 0.34, wFrac: 0.14, z: 14 },
          { nx: 0.895, ny: 0.93, hFrac: 0.30, wFrac: 0.12, z: 13 },
        ];
        minionSpines.slice(0, 3).forEach((m, i) => {
          if (!m?.entry) return;
          const slot = minionSlots[i];
          specs.push({
            entry: m.entry,
            nx: slot.nx,
            ny: slot.ny,
            hFrac: slot.hFrac,
            wFrac: slot.wFrac,
            flipX: true,
            z: slot.z,
          });
        });

        if (!specs.length) return;

        const P = await ensurePixi();
        if (dead || !P?.spine?.Spine) return;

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
          return;
        }

        const w = Math.max(320, Math.round(host.clientWidth || 1280));
        const h = Math.max(180, Math.round(host.clientHeight || 386));
        app = new P.Application({
          width: w,
          height: h,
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

        for (const item of ready) {
          const actor = new P.spine.Spine(item.spineData);
          actor.autoUpdate = true;
          const clip = pickIdleClip(actor, item.entry);
          if (clip) {
            try { actor.state.setAnimation(0, clip, true); } catch { /* ignore */ }
          }
          app.stage.addChild(actor);
          placeStandingActor(actor, {
            x: w * item.nx,
            groundY: h * item.ny,
            targetH: h * item.hFrac,
            maxW: item.wFrac ? w * item.wFrac : null,
            fixedScale: item.uniformScale ? (h * item.hFrac) / 400 : null,
            stageW: w,
            stageH: h,
            flipX: item.flipX,
          });
        }
        if (!dead) onLoaded?.(true);
      } catch {
        if (app) {
          const view = app.view;
          try { releaseGl(app.renderer); } catch { /* noop */ }
          try { app.destroy(true, { children: true, texture: false, baseTexture: false }); } catch { /* noop */ }
          view?.remove?.();
          app = null;
        }
        releaseAll();
        /* Fallback static standees remain visible */
      }
    })();

    return () => {
      dead = true;
      if (app) {
        const view = app.view;
        try { releaseGl(app.renderer); } catch { /* noop */ }
        try { app.destroy(true, { children: true, texture: false, baseTexture: false }); } catch { /* noop */ }
        view?.remove?.();
        app = null;
      }
      releaseAll();
    };
  }, [players, leaderKey, types, factionMap, assetsM, localAssets, onLoaded]);

  return html`<div class="prep-ready__spine-host" ref=${hostRef} aria-hidden="true"></div>`;
}

export function NativeBattleReadyOverlay({ pub, gd, onDone }) {
  const [leaving, setLeaving] = useState(false);
  const [spineReady, setSpineReady] = useState(false);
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
    // 跳过这段过场的是通用「继续」手势，不是可改键的 ready 快捷键（settings 里的 keys 只属于局内），
    // 所以按 e.key 判断：空格字符本身，任何键盘布局都一样；Enter / Esc 同理。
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

  return html`<div
    class=${`prep-native prep-ready-overlay${leaving ? ' is-leaving' : ''}${spineReady ? ' has-spine' : ''}`}
    role="status"
    aria-live="polite"
    data-testid="native-battle-ready"
    onClick=${skip}
    title=${t('点击或按空格跳过')}>
    <${NativePrepareBackground} manifest=${nativeUi} dim=${false} animated=${false} />

    <div class="prep-ready__backdrop" aria-hidden="true">
      ${mountainLSp ? html`<img class="prep-ready__mtn prep-ready__mtn--l" src=${mountainLSp.url} alt="" draggable=${false} />` : null}
      ${mountainRSp ? html`<img class="prep-ready__mtn prep-ready__mtn--r" src=${mountainRSp.url} alt="" draggable=${false} />` : null}
      <div class="prep-ready__stripe-band"></div>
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
          <rect x="524" y="388" width="9" height="9" />
          <rect x="784" y="263" width="9" height="9" />
          <rect x="759" y="284" width="9" height="9" />
          <rect x="812" y="294" width="7" height="7" />
        </g>
      </svg>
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
      <${BattleReadySpineStage}
        players=${players}
        leaderKey=${leaderKey}
        types=${types}
        factionMap=${factionMap}
        assetsM=${assetsM}
        localAssets=${localAssets}
        onLoaded=${setSpineReady} />

      <div class="prep-ready__lineup prep-ready__lineup--ally">
        ${players.map((p, idx) => html`<div key=${p.playerId} class="prep-ready__stand" style=${{ '--stagger': idx }}>
          <div class="prep-ready__stand-figure">
            ${mascotSp ? html`<img class="prep-ready__stand-mascot" src=${mascotSp.url} alt=${p.name || t('博士')} draggable=${false} />`
              : html`<${PlayerAvatar} player=${p} size="lg" class="prep-ready__stand-ava" />`}
          </div>
          <span class="prep-ready__stand-floor" aria-hidden="true"></span>
        </div>`)}
      </div>

      <header class="prep-ready__titlebox">
        <h1 class="prep-ready__title">${t('协议启动！')}</h1>
        <div class="prep-ready__subtitle-bar">
          <span class="prep-ready__subtitle">STRONGHOLD PROTOCOL</span>
        </div>
      </header>

      <div class="prep-ready__lineup prep-ready__lineup--enemy">
        <div class="prep-ready__enemy-group">
          ${leaderKey ? html`<div class="prep-ready__boss">
            ${bossBkgSp ? html`<img class="prep-ready__boss-bkg" src=${bossBkgSp.url} alt="" draggable=${false} />` : null}
            <${UnitThumb} kind="enemy" id=${leaderKey} size="lg" class="prep-ready__boss-ava" />
          </div>` : null}
        </div>
      </div>
    </div>

    <div class="prep-ready__connect" style=${connectBgSp ? { backgroundImage: `url(${connectBgSp.url})`, backgroundSize: '100% 100%' } : undefined}>
      <span class="prep-ready__connect-txt">${t('正在连接')}<i class="prep-ready__connect-dots" aria-hidden="true"><b>.</b><b>.</b><b>.</b></i></span>
    </div>
  </div>`;
}
