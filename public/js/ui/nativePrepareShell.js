// Native prepare-phase UI runtime & shared 1:1 Arknights components extracted from
// [uc]autochessouter.13c401.ab, [uc]autochesscommon.d7aa48.ab, [uc]act3autochess.ab,
// and [uc]ac_n_initial.9ce88a.ab.
// Desktop (>=960px & aspect >= 4/3): 1:1 Arknights Stronghold Protocol 1280x720 (--pu) layout & native sprites.
// Compact / narrow screens: responsive flow retaining native textures & 9-slice skins.

import { createContext } from '../../vendor/preact.module.js';
import { html, useTicker, secondsLeft } from './components.js';
import { useContext, useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { useStore, shallowEqual } from '../store.js';
import { TestMark } from './testConsole.js';
import { NativeOuterBackground } from './nativeAutocheUi.js';
import { t } from '../../../shared/i18n.js';

/** Context marking that a persistent NativePrepareShell (with shared background) wraps this subtree. */
export const PrepareShellContext = createContext(null);

export function usePrepareShellActive() {
  try {
    return !!useContext(PrepareShellContext)?.active;
  } catch {
    return false;
  }
}

function usePrepareTopBarFirstEnter() {
  let ctx = null;
  try { ctx = useContext(PrepareShellContext); } catch { ctx = null; }
  const [firstEnter] = useState(() => !ctx?.topBarEnteredRef?.current);
  useEffect(() => {
    if (ctx?.topBarEnteredRef) ctx.topBarEnteredRef.current = true;
  }, [ctx]);
  return firstEnter;
}

/**
 * Persistent `auto_chess_prepare_page` outer shell wrapping 1/3 -> 2/3 -> 3/3 -> 4/4.
 * Keeps `prefab_auto_chess_prepare_page_bkg` (and its 20s animation clock) mounted across step switches
 * so backgrounds never flash or reset between phases.
 */
export function NativePrepareShell({ manifest = null, dim = false, animated = true, className = '', children }) {
  const loaded = usePrepareNativeUi();
  const m = manifest || loaded;
  const topBarEnteredRef = useRef(false);
  const ctxVal = useMemo(() => ({ active: true, topBarEnteredRef }), []);
  return html`<${PrepareShellContext.Provider} value=${ctxVal}>
    <div class=${`native-prepare-shell ${className}`.trim()} data-testid="native-prepare-shell">
      <${NativePrepareBackground} manifest=${m} dim=${dim} animated=${animated} />
      <div class="native-prepare-shell__body">${children}</div>
    </div>
  <//>`;
}

let manifestCache = null;
let manifestPending = null;
let nameIndexCache = null;

async function fetchPrepareManifest() {
  const url = '/assets/ui/prepare-native/prepare-layouts.json';
  const load = async (fresh) => {
    const res = await fetch(url, fresh ? { cache: 'no-store', headers: { 'X-SP-Download': '1' } } : undefined);
    if (!res.ok) throw new Error(`prepare-layouts.json ${res.status}`);
    return res.json();
  };
  try {
    return await load(true);
  } catch {
    return load(false);
  }
}

export function preloadPrepareNativeUi() {
  if (!manifestPending) {
    manifestPending = fetchPrepareManifest()
      .then((m) => {
        manifestCache = m;
        nameIndexCache = buildNameIndex(m);
        return m;
      })
      .catch((err) => {
        manifestPending = null;
        throw err;
      });
  }
  return manifestPending;
}

function spriteArea(sp) {
  const sz = sp?.size;
  if (!Array.isArray(sz) || sz.length < 2) return 0;
  return (Number(sz[0]) || 0) * (Number(sz[1]) || 0);
}

/** Prefer the highest-resolution sprite when duplicate Unity sprite names exist (e.g. img_check 41x41 vs 21x20). */
function buildNameIndex(m) {
  const idx = new Map();
  if (!m || !m.sprites) return idx;
  for (const [key, sp] of Object.entries(m.sprites)) {
    if (!sp || !sp.name) continue;
    const prev = idx.get(sp.name);
    if (!prev || spriteArea(sp) > spriteArea(prev)) {
      idx.set(sp.name, { key, ...sp });
    }
  }
  return idx;
}

export function usePrepareNativeUi() {
  const [m, setM] = useState(manifestCache);
  useEffect(() => {
    let alive = true;
    if (manifestCache) {
      setM(manifestCache);
    } else {
      preloadPrepareNativeUi()
        .then((res) => { if (alive) setM(res); })
        .catch(() => {});
    }
    return () => { alive = false; };
  }, []);
  return m;
}

/** Look up an extracted sprite by its Unity sprite name (e.g. 'img_bkg_main', 'btn_confirm'). */
export function prepareSprite(m, name) {
  if (!m || !name) return null;
  if (m.sprites && m.sprites[name]) return { key: name, ...m.sprites[name] };
  if (!nameIndexCache && m === manifestCache) nameIndexCache = buildNameIndex(m);
  const idx = m === manifestCache ? nameIndexCache : buildNameIndex(m);
  return idx.get(name) || null;
}

/**
 * Convert Unity 9-slice border [left, bottom, right, top] into CSS border-image properties
 * scaled with --pu (1/1280 of 1280x720 desktop canvas).
 * IMPORTANT: Always apply to a dedicated absolute background layer (<NineSliceBg>), NEVER
 * directly onto a flex/grid content container (border-width would shove children off-center).
 */
export function nineSliceStyle(sp, scale = 1) {
  if (!sp || !sp.url) return {};
  const [l = 0, b = 0, r = 0, top = 0] = sp.border || [];
  if (l === 0 && b === 0 && r === 0 && top === 0) {
    return {
      backgroundImage: `url(${sp.url})`,
      backgroundSize: '100% 100%',
      backgroundRepeat: 'no-repeat',
    };
  }
  const bw = (v) => (v > 0 ? `calc(${+(v * scale).toFixed(2)} * var(--pu))` : '0px');
  return {
    borderStyle: 'solid',
    borderColor: 'transparent',
    borderWidth: `${bw(top)} ${bw(r)} ${bw(b)} ${bw(l)}`,
    borderImageSource: `url(${sp.url})`,
    borderImageSlice: `${Math.round(top)} ${Math.round(r)} ${Math.round(b)} ${Math.round(l)} fill`,
    borderImageRepeat: 'stretch',
    boxSizing: 'border-box',
  };
}

/** Dedicated absolute 9-slice / stretched sprite layer (matches Unity sibling Image GameObject). */
export function NineSliceBg({ sp, scale = 1, className = '' }) {
  if (!sp || !sp.url) return null;
  return html`<span class=${`prep-nsbg ${className}`.trim()} aria-hidden="true" style=${nineSliceStyle(sp, scale)}></span>`;
}

/** Map special enemy faction key / icon / name to native extracted enemytypeicon sprite name. */
export function enemyTypeSpriteName(type = '', icon = '', name = '') {
  const s = `${type} ${icon} ${name}`.toLowerCase();
  if (s.includes('dot') || s.includes('持续')) return 'dot_icon';
  if (s.includes('time') || s.includes('freq') || s.includes('频次')) return 'times_icon';
  if (s.includes('crit') || s.includes('fatal') || s.includes('致命')) return 'critic_icon';
  if (s.includes('elem') || s.includes('元素')) return 'element_icon';
  if (s.includes('fly') || s.includes('air') || s.includes('飞行') || s.includes('浮空')) return 'fly_icon';
  if (s.includes('invis') || s.includes('stealth') || s.includes('隐匿')) return 'invisible_icon';
  if (s.includes('reborn') || s.includes('revive') || s.includes('复苏') || s.includes('重生')) return 'reborn_icon';
  if (s.includes('reflect') || s.includes('反伤') || s.includes('折射') || s.includes('反射')) return 'reflection_icon';
  if (s.includes('boss') || s.includes('leader') || s.includes('领袖')) return 'autochess_icon_boss';
  return 'special_icon';
}

/** Resolve native mode title sprite + compact mode badge sprite + icon fallback + display label + tone. */
export function resolveModeMeta(pub) {
  const diff = String(pub?.difficulty || '').toUpperCase();
  const mid = String(pub?.modeId || '').toLowerCase();
  if (diff === 'ABYSS' || mid.includes('abyss')) {
    return { titleBg: 'img_title_mode_abyss', modeBg: 'mode_abyss', icon: 'mode_abyss_icon', label: t('终极模拟'), tone: 'abyss' };
  }
  if (diff === 'HARD' || mid.includes('hard')) {
    return { titleBg: 'img_title_mode_hard', modeBg: 'mode_hard', icon: 'mode_hard_icon', label: t('险境模拟'), tone: 'hard' };
  }
  if (diff === 'FAST' || mid.includes('fast')) {
    return { titleBg: 'img_title_mode_fast', modeBg: 'mode_fast', icon: 'mode_fast_icon', label: t('速战模拟'), tone: 'fast' };
  }
  if (diff === 'FUNNY' || mid.includes('funny')) {
    return { titleBg: 'img_title_mode_funny', modeBg: 'mode_funny', icon: 'mode_funny_icon', label: t('趣味模拟'), tone: 'funny' };
  }
  if (diff === 'TRAINING' || mid.includes('train') || mid.includes('guide')) {
    return { titleBg: 'img_title_mode_guide', modeBg: 'mode_train', icon: 'mode_training_icon', label: t('教学模拟'), tone: 'train' };
  }
  return { titleBg: 'img_title_mode_normal', modeBg: 'mode_normal', icon: 'mode_normal_icon', label: t('标准模拟'), tone: 'normal' };
}

const BG_PARTICLES = [
  { x: 11, y: 78, s: 2.6, d: 11.5, delay: -1.4 },
  { x: 22, y: 64, s: 2.0, d: 14.0, delay: -6.2 },
  { x: 34, y: 84, s: 3.0, d: 12.8, delay: -3.5 },
  { x: 47, y: 72, s: 2.2, d: 15.2, delay: -8.9 },
  { x: 58, y: 88, s: 2.8, d: 10.6, delay: -2.1 },
  { x: 69, y: 68, s: 2.0, d: 13.4, delay: -5.7 },
  { x: 78, y: 82, s: 3.2, d: 11.8, delay: -9.4 },
  { x: 88, y: 74, s: 2.4, d: 14.6, delay: -4.3 },
  { x: 16, y: 42, s: 1.8, d: 16.0, delay: -7.1 },
  { x: 83, y: 38, s: 2.1, d: 13.9, delay: -10.2 },
];

/**
 * Original `prefab_auto_chess_prepare_page_bkg` layered animated background:
 * embeds `NativeOuterBackground` (20s `autochess_com_bkg_anim_loop` keyframe driver: crosshair drift,
 * hologram glitch & 19 tactical HUD glyphs), plus CSS `screen_line_flow_light` scan beam & `ui_particle` dust.
 */
export function NativePrepareBackground({ manifest = null, dim = false, animated = true }) {
  const loaded = usePrepareNativeUi();
  const m = manifest || loaded;
  const sp = useMemo(() => ({
    line: prepareSprite(m, 'img_screen_line_repeat'),
    decLU: prepareSprite(m, 'img_bkg_dec_left_upper'),
    decRL: prepareSprite(m, 'img_bkg_dec_right_lower'),
    main: prepareSprite(m, 'img_bkg_main'),
    cross: prepareSprite(m, 'img_bkg_cross'),
  }), [m]);

  return html`<div class=${`prep-bg${dim ? ' is-dim' : ''}${animated ? ' is-animated' : ''}`} aria-hidden="true">
    <div class="prep-bg__base"></div>
    ${sp.line ? html`<div class="prep-bg__lines" style=${{ backgroundImage: `url(${sp.line.url})` }}></div>` : null}
    <div class="prep-bg__fallback">
      ${sp.main ? html`<img class="prep-bg__main" src=${sp.main.url} alt="" draggable=${false} />` : null}
      ${sp.decLU ? html`<img class="prep-bg__dec prep-bg__dec--lu" src=${sp.decLU.url} alt="" draggable=${false} />` : null}
      ${sp.decRL ? html`<img class="prep-bg__dec prep-bg__dec--rl" src=${sp.decRL.url} alt="" draggable=${false} />` : null}
      ${sp.cross ? html`
        <img class="prep-bg__cross prep-bg__cross--lu" src=${sp.cross.url} alt="" draggable=${false} />
        <img class="prep-bg__cross prep-bg__cross--ru" src=${sp.cross.url} alt="" draggable=${false} />
        <img class="prep-bg__cross prep-bg__cross--ll" src=${sp.cross.url} alt="" draggable=${false} />
        <img class="prep-bg__cross prep-bg__cross--rl" src=${sp.cross.url} alt="" draggable=${false} />
      ` : null}
    </div>
    ${animated ? html`<${NativeOuterBackground} />` : null}
    ${animated ? html`<div class="prep-bg__scanflow"></div>` : null}
    ${animated ? html`<div class="prep-bg__particles">
      ${BG_PARTICLES.map((p, idx) => html`<i key=${idx} style=${{
        '--px': `${p.x}%`,
        '--py': `${p.y}%`,
        '--ps': p.s,
        '--pd': `${p.d}s`,
        '--pdelay': `${p.delay}s`,
      }}></i>`)}
    </div>` : null}
    <div class="prep-bg__vignette"></div>
  </div>`;
}

/**
 * 1:1 Arknights digital 7-segment countdown using extracted [uc]ac_n_initial sprites
 * (0..9 30x65, countdown 70x21, bar_solid 24x63) masked in native #03fbb9 mint (or #ff4f5b when <=10s).
 */
export function NativeDigitalCountdown({ deadline, total, manifest = null }) {
  const loaded = usePrepareNativeUi();
  const m = manifest || loaded;
  const active = Number(deadline) > 0;
  useTicker(active ? 250 : 0);
  if (!active) return null;

  const secs = Math.max(0, Math.ceil(secondsLeft(deadline)));
  const maxS = Number(total) > 0 ? Number(total) : Math.max(secs, 60);
  const ratio = Math.max(0, Math.min(1, secs / maxS));
  const warn = secs <= 10;
  const str = String(secs).padStart(2, '0');

  const lblSp = prepareSprite(m, 'countdown');
  const barSp = prepareSprite(m, 'bar_solid');

  return html`<div class=${`prep-clock${warn ? ' is-warn' : ''}`} aria-label=${`${secs}s`}>
    <div class="prep-clock__readout">
      <div class="prep-clock__digits" aria-hidden="true">
        ${str.split('').map((ch, i) => {
          const dsp = prepareSprite(m, ch);
          return dsp
            ? html`<i key=${i} class="prep-clock__digit-sp" style=${{ WebkitMaskImage: `url(${dsp.url})`, maskImage: `url(${dsp.url})` }}></i>`
            : html`<span key=${i} class="prep-clock__digit-fb num">${ch}</span>`;
        })}
      </div>
      ${lblSp
        ? html`<i class="prep-clock__lbl-sp" aria-hidden="true" style=${{ WebkitMaskImage: `url(${lblSp.url})`, maskImage: `url(${lblSp.url})` }}></i>`
        : html`<span class="prep-clock__lbl">COUNTDOWN</span>`}
    </div>
    <div class="prep-clock__gauge" aria-hidden="true">
      ${barSp ? html`
        <i class="prep-clock__gauge-bg" style=${{ WebkitMaskImage: `url(${barSp.url})`, maskImage: `url(${barSp.url})` }}></i>
        <i class="prep-clock__gauge-fill" style=${{
          WebkitMaskImage: `url(${barSp.url})`,
          maskImage: `url(${barSp.url})`,
          clipPath: `inset(${Math.round((1 - ratio) * 100)}% 0 0 0)`,
        }}></i>
      ` : html`
        <div class="prep-clock__bars">
          ${Array.from({ length: 8 }, (_, idx) => html`<i key=${idx} class=${(8 - idx) <= Math.ceil(ratio * 8) ? 'is-on' : ''}></i>`)}
        </div>
      `}
    </div>
  </div>`;
}

/**
 * 1:1 Arknights Prepare Phase Top Bar (`auto_chess_prepare_page/top_menu` + `panel_top` / `panel_choose_topbar`):
 * Exit door + ping ms | Mode crest + optional native `btn_detail` 本局信息 pill |
 * Divider + chibi Rhodes Island tactical operator (`img_char_spine_outer`) + `pop` speech bubble |
 * Right-side phase status + digital COUNTDOWN.
 */
export function NativePrepareTopBar({
  step = 1,
  of = 3,
  title = '',
  pub = null,
  total = null,
  onExit,
  onInfo = null,
  status = null,
  manifest = null,
}) {
  const loaded = usePrepareNativeUi();
  const m = manifest || loaded;
  const conn = useStore((s) => s.connection, shallowEqual);
  const modeMeta = resolveModeMeta(pub);
  const firstEnter = usePrepareTopBarFirstEnter();

  const returnSp = prepareSprite(m, 'img_return');
  const delayBgSp = prepareSprite(m, 'img_delay_bg');
  const modeSp = prepareSprite(m, modeMeta.icon);
  const modeTitleSp = onInfo
    ? (prepareSprite(m, modeMeta.modeBg) || prepareSprite(m, modeMeta.titleBg))
    : (prepareSprite(m, modeMeta.titleBg) || prepareSprite(m, modeMeta.modeBg));
  const splitSp = prepareSprite(m, 'img_split_line');
  const mascotSp = prepareSprite(m, 'img_char_spine_outer');
  const popSp = prepareSprite(m, 'pop');
  const detailBtnSp = prepareSprite(m, 'btn_detail');
  const checkIconSp = prepareSprite(m, 'btn_check_player_team');

  const pingVal = Number.isFinite(conn?.ping) ? Math.round(conn.ping) : null;

  return html`<header class=${`prep-top${firstEnter ? ' is-first-enter' : ''}`}>
    <div class="prep-top__left">
      <div class="prep-top__exit-col">
        <button type="button" class="prep-top__exit" onClick=${onExit} aria-label=${t('离开')} title=${t('离开')}>
          ${returnSp ? html`<img src=${returnSp.url} alt="" draggable=${false} />` : html`<span>←</span>`}
        </button>
        <span class=${`prep-top__ping num${conn?.status === 'online' ? '' : ' is-off'}`}
          style=${delayBgSp ? { backgroundImage: `url(${delayBgSp.url})` } : undefined}>
          ${pingVal != null ? `${pingVal}ms` : (conn?.status === 'online' ? '0ms' : 'OFF')}
        </span>
      </div>

      <div class=${`prep-top__mode-wrap is-${modeMeta.tone}${onInfo ? ' has-info' : ''}`}>
        ${onInfo && detailBtnSp ? html`<${NineSliceBg} sp=${detailBtnSp} scale=${1} className="prep-top__detail-bg" />` : null}
        <div class=${`prep-top__mode${modeTitleSp ? ' has-native-crest' : ''}`}>
          ${modeTitleSp ? html`<${NineSliceBg} sp=${modeTitleSp} scale=${1} className="prep-top__mode-glow" />` : null}
          ${!modeTitleSp && modeSp ? html`<img class="prep-top__mode-ico" src=${modeSp.url} alt="" draggable=${false} />` : null}
          <span class="prep-top__mode-name">${modeMeta.label}</span>
          ${pub?.test ? html`<${TestMark} />` : null}
        </div>
        ${onInfo ? html`<button type="button" class="prep-top__info-btn" data-testid="match-info-open" onClick=${onInfo}>
          ${!detailBtnSp && checkIconSp ? html`<img class="prep-top__info-ico" src=${checkIconSp.url} alt="" draggable=${false} />` : null}
          <span>${t('本局信息')}</span>
        </button>` : null}
      </div>

      ${splitSp ? html`<img class="prep-top__split" src=${splitSp.url} alt="" draggable=${false} />`
        : html`<i class="prep-top__split-bar" aria-hidden="true"></i>`}

      <div class="prep-top__phase">
        <div class="prep-top__mascot" aria-hidden="true">
          ${mascotSp ? html`<img src=${mascotSp.url} alt="" draggable=${false} />` : null}
        </div>
        <div key=${`${step}-${title}`} class=${`prep-top__bubble${firstEnter ? '' : ' is-swap'}`}>
          <${NineSliceBg} sp=${popSp} scale=${1} className="prep-top__bubble-bg" />
          <span class="prep-top__step num"><b>${step}</b><small>/${of}</small></span>
          <h1 class="prep-top__title">${title}</h1>
        </div>
      </div>
    </div>

    <div class="prep-top__right">
      ${status ? html`<div class="prep-top__status">${status}</div>` : null}
      <${NativeDigitalCountdown} deadline=${pub?.deadline} total=${total} manifest=${m} />
    </div>
  </header>`;
}

/**
 * 1:1 Arknights stacked `[ 👥 ]` + `已就绪` indicator (`panel_player` in StageInfo & DiyChoose).
 */
export function NativeReadyCounter({ readyN = 0, totalN = 1, players = [], myId = '', isReadyFn = null, manifest = null }) {
  const loaded = usePrepareNativeUi();
  const m = manifest || loaded;
  if (totalN <= 1) return null;
  const confirmedSp = prepareSprite(m, 'img_player_confirmed');
  const idleSp = prepareSprite(m, 'img_player_bg');

  return html`<div class="prep-ready-cnt" aria-label=${`${t('已就绪')} ${readyN}/${totalN}`}>
    <div class="prep-ready-cnt__bracket">
      <span class="prep-ready-cnt__br">[</span>
      <span class="prep-ready-cnt__pips">
        ${players.map((p) => {
          const on = isReadyFn ? !!isReadyFn(p) : !!p.ready;
          const sp = on ? (confirmedSp || idleSp) : idleSp;
          return html`<i key=${p.playerId} class=${`prep-ready-cnt__pip${on ? ' is-on' : ''}${p.playerId === myId ? ' is-me' : ''}`} title=${p.name}>
            ${sp ? html`<img src=${sp.url} alt="" draggable=${false} />` : null}
          </i>`;
        })}
      </span>
      <span class="prep-ready-cnt__br">]</span>
    </div>
    <div class="prep-ready-cnt__label">
      <span>${t('已就绪')}</span>
      ${totalN > 1 ? html`<b class="num">${readyN}/${totalN}</b>` : null}
    </div>
  </div>`;
}

/**
 * 1:1 Arknights teal-green `准备就绪` / `确认选择` button.
 * Uses native `btn_confirm` (with built-in [→] icon) or `confirm_choose_band` (with built-in [✓] icon)
 * or `btn_confirmed` when locked. Dark bold text sits centered inside the bright mint zone.
 */
export function NativeConfirmButton({
  label = '',
  variant = 'confirm',
  isReady = false,
  disabled = false,
  loading = false,
  onClick,
  testId = undefined,
  className = '',
  manifest = null,
}) {
  const loaded = usePrepareNativeUi();
  const m = manifest || loaded;
  const activeName = variant === 'band' ? 'confirm_choose_band' : 'btn_confirm';
  const sp = isReady
    ? (prepareSprite(m, 'btn_confirmed') || prepareSprite(m, activeName))
    : disabled
      ? (prepareSprite(m, 'btn_comfirm_disable') || prepareSprite(m, activeName))
      : prepareSprite(m, activeName);

  return html`<button type="button"
    class=${`prep-confirm-btn${isReady ? ' is-ready' : ''}${disabled ? ' is-disabled' : ''}${loading ? ' is-loading' : ''} ${className}`.trim()}
    data-testid=${testId}
    disabled=${disabled || loading}
    onClick=${onClick}
    style=${sp ? { backgroundImage: `url(${sp.url})`, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat' } : undefined}>
    <span class="prep-confirm-btn__txt">${label}</span>
  </button>`;
}

/**
 * 3-step prepare-phase trackbar (kept for backwards compatibility with any imports).
 */
export function NativePrepareStepTrack({ step = 1, total = 3, label = '', manifest = null }) {
  const loaded = usePrepareNativeUi();
  const m = manifest || loaded;
  const ptActive = prepareSprite(m, 'redpoint_2');
  const ptIdle = prepareSprite(m, 'redpoint_1');
  const steps = Array.from({ length: total }, (_, i) => i + 1);

  return html`<div class="prep-track" aria-label=${`${step}/${total} ${label}`}>
    <div class="prep-track__dots">
      ${steps.map((idx) => {
        const done = idx < step;
        const cur = idx === step;
        const icon = cur ? ptActive : ptIdle;
        return html`<span key=${idx} class=${`prep-track__dot${cur ? ' is-cur' : done ? ' is-done' : ''}`}>
          ${icon ? html`<img src=${icon.url} alt="" draggable=${false} />` : html`<i class="prep-track__pip"></i>`}
        </span>`;
      })}
    </div>
    <span class="prep-track__frac num">${step}/${total}</span>
    ${label ? html`<span class="prep-track__label">${label}</span>` : null}
  </div>`;
}

/**
 * 1:1 Arknights tactical bracket connector between left radar panel and right list
 * (`panel_list_dec`: `line_up` + `connect` (`├─┤`) + `line_down`).
 */
export function NativeTacticalConnector({ active = false }) {
  return html`<div class=${`prep-tact-conn${active ? ' is-active' : ''}`} aria-hidden="true">
    <i class="prep-tact-conn__up"></i>
    <i class="prep-tact-conn__mid"></i>
    <i class="prep-tact-conn__down"></i>
  </div>`;
}
