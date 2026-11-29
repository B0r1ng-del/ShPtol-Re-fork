// In-match top bar (research 06 §11.1): exit + ping (left); round box, phase capsule (prep label /
// kills n/m / boss HP bar), LP tower, match-info and enemy-preview buttons (centre, bracket frame);
// 7-segment countdown with gauge and the 准备就绪 toggle (right).
// The two 🔍 buttons follow the official HUD bindings (research 09 §2.1 / §6.2 item 3):
//   left  btn_check_player  — mint [🔍] opens the FULL-SCREEN 确认本局信息 (ui/enemyDrawer.js MatchInfoScreen: the
//                             briefing's two columns plus a white-box X at the top right; the old small dialog and its
//                             敌方情报 tab are gone — the enemy list is the orange magnifier's panel, ui/enemyInfoPanel.js);
//                             in the pen view it becomes [🔍◀◀] (btn_check_player_back) and returns the camera;
//   right btn_check_enemy   — amber [🔍▶▶] pans the camera to the enemy preview pen (休整期 only); in the pen view (and
//                             outside prep) it is the grey [🔍] (btn_check_enemy_unfold) — pressing it in the pen returns too.
// Official sprites (local ui/battle extraction) when installed, CSS look-alikes otherwise.
// Boss rounds (最终攻势 / 隐秘核心): the countdown is the level's 120 s maxPlayTime (m.public.deadline, gauge total from
// gameLogic phaseTotalSeconds) and the red DOT overtime warning under it keys off m.public.overtimeAt (ui/matchStatus.js
// overtimeState): "NN 秒后全队生命值开始流失" once the level time ran out, then a live "生命值 −1/秒" indicator while the
// merged team LP drains (the LP tower turns red). Solo battles: a pause / resume button beside the countdown (g.pause);
// while m.public.paused every clock here is frozen at the pause moment (`frozenAt`).
// Normal rounds (user playtest #3 item 2): the LP tower marks the own battle's leaks live as its enemies enter the blue
// gate — the settled lp stays until settlement, in red with a −min(lpCapPerRound, counted leaks) tick (GitHub #479: the
// official keeps the current value until settlement), 联防中 while a 联防 may still save part of it (liveLp;
// the leaks come from the local battle runner, else m.public players[].pendingLp). 联防 (user playtest #6 item 7; PRTS
// 卫戍协议/帮助 "防卫失败的玩家可通过上方信息栏确认自身所属敌人的剩余数量"): a leaker's phase capsule carries the official
// runner tag ×N (research 09 `tag_miss`; art ui/battle bg_miss_enemy [ASSUMED]) = its enemies still standing on the 联防
// field, uncapped and live — falling as the helpers kill them, rising when one splits or summons (the local 联防
// replica's runner state().uniteLeft, else m.public players[].uniteLeft); the LP tower marks lp with −min(lpCapPerRound, N).
// The same MissTag sits in the leakers' team rows (ui/teamPanel.js), its tooltip naming the teammate there (missTip).
// Phase changes play a short scene over the capsule (capsuleFxKind: kettles at 回合开始, the robot meeting the enemy at
// 作战 / 联防) with the official hudPanel/trans_* sprites, as the event's top bar does (video 7:55–8:41); [ASSUMED] the
// placement, sizes and timings, estimated frame by frame from that footage.
// 准备就绪 is refused while the temp overflow row (临时整备区) holds pieces: the reason shows under the button
// (user playtest #3 item 3; the row's own label is ui/underframe.js TempRowNotice).

import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { PHASE } from '../../../shared/constants.js';
import { html, Button, Icon, PingPill, Countdown, Tooltip, MicroLabel, DifficultyTag, Modal, useTicker } from './components.js';
import { CrisisTagStrip } from './crisisTags.js';
import { Sprite, LpTower, GIcon, LocalSprite } from './gameComponents.js';
import { data, localAsset } from '../data.js';
import { uiUrl } from './assetUrls.js';
import { reducedMotion } from './device.js';
import { serverNow } from '../store.js';
import { isCombatPhase, isBossPhase, prepCapsuleLabel, bossFrac, bossPctText, fmtNum, shopBlockReason } from './gameLogic.js';
import { overtimeState, overtimeDrainPerSec, remainAt } from './matchStatus.js';
import { hotkeyLabelOf } from './settings.js';
import { t, tParts, N_ } from '../../../shared/i18n.js';
import { UnofficialMark, ruleLine } from './pluginTag.js';
import { modComponent } from './modComponents.js';
// 第 28 轮 · 顶栏原生 packet 渲染（可开关，默认关闭 → 走原 DOM 实现，作为回退）
import { NativeTopBar, loadPacket, hudStatus, installTopBarFont } from './adapters/nativeTopBar.js';
import { buildDataPatches } from './adapters/nativeTopBarBindings.js';
import { TestMark } from './testConsole.js';
// 第 105 轮 · 胶囊四态（原版节点树 + 曲线动画；?capsule4=0 退回旧 CSS 过场）
import { CapsuleFourState, capsule4Enabled, TRI_TEXT, BOSS_TEXT, CAP_W } from './capsule/CapsuleFourState.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * 观战席 capsule of the in-match top bar (GitHub #120, PR #120 by @salt-fishes; the spectator seats of community report #26):
 * the room's spectators, which the room screen lists in a strip but the game screen — the route after 开始 — used to hide
 * completely, so a spectator could only be removed before the match or after it. A small eye + the count beside the latency;
 * a tap opens the roster, with the host's ✕ on every row (room.removeSpectator: the server takes it at any time; the removed
 * seat gets room.closed {kicked} and no more frames). Renders nothing while no spectator seat is taken.
 * @param {{ spectators: any[]|null, myId: any, isHost: boolean, onRemove: ((playerId: any) => any)|null }} props
 */
export function SpectatorPill({ spectators, myId, isHost, onRemove }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const list = Array.isArray(spectators) ? spectators.filter((s) => s && typeof s === 'object') : [];
  // the roster closes with its last seat (the pill is gone: it must not pop up again for the next spectator)
  useEffect(() => { if (!list.length) setOpen(false); }, [list.length]);
  if (!list.length) return null;
  const remove = async (playerId) => {
    if (!onRemove) return;
    setBusy(playerId);
    try { await onRemove(playerId); } finally { setBusy(null); }
  };
  return html`<${Button} variant="ghost" size="sm" icon="eye" class=${cx('specpill', list.some((s) => s.playerId === myId) && 'is-me')}
      onClick=${() => setOpen(true)} data-testid="spectators" title=${t('观战席')} aria-label=${t('观战席')}>
      <span class="specpill__num num">${list.length}</span>
    <//>
    ${open ? html`<${Modal} open=${true} title=${t('观战席')} micro="SPECTATORS" width="6.4rem" onClose=${() => setOpen(false)}
        actions=${html`<${Button} variant="secondary" onClick=${() => setOpen(false)}>${t('关闭')}<//>`}>
      <ul class="spec__roster" data-testid="spectator-roster">
        ${list.map((s) => html`<li key=${s.playerId} class=${cx('spec__row', s.playerId === myId && 'is-me', s.connected === false && 'is-offline')}>
          <${Icon} name=${s.connected === false ? 'wifiOff' : 'eye'} class="spec__ico" />
          <span class="spec__name">${s.name || t('博士')}</span>
          ${s.playerId === myId ? html`<span class="seat__you">${t('你')}</span>` : null}
          ${isHost && onRemove ? html`<${Button} variant="ghost" size="sm" square=${true} icon="close" loading=${busy === s.playerId} data-testid="spectator-remove"
            onClick=${() => remove(s.playerId)} aria-label=${t('移出观战者 {name}', { name: s.name || '' })} title=${t('移出该观战者')} />` : null}
        </li>`)}
      </ul>
      <p class="spec__hint t-lo">${t('观战者不占博士席位，只能观看；创建者可以把观战者移出，被移出的人不再收到战场画面。')}</p>
    <//>` : null}`;
}

/**
 * 胶囊的**重播键**（第 109 轮）—— 决定四态引擎什么时候从头播一次。
 *
 * ★ 旧键是 `${phase}:${total}:${boss ? 'b' : 'n'}`，进局实测（MutationObserver 记 data-playkey /
 *   data-play-count）暴露出两个缺陷，正好对上用户报的「重复播」：
 *
 *   实测序列（修前，同一局：回合 1 整备 → 作战 → 结算 → 回合 2 回合开始 → 整备）：
 *     PREP::n         cnt 1     ← 进整备第 1 次
 *     COMBAT::n       cnt 1     ← 作战开始（total 还没到）
 *     COMBAT:4:n      cnt 2     ← ★ hud 到达，total 空 → 4，**同一阶段又播一次**
 *     (同一 key 重挂载) cnt 3   ← ★ 原生顶栏重渲染把槽位重挂了一次
 *     SETTLE:4:n      cnt 3/4   ← ★ 作战结束又播（结算不是新一屏）
 *     ROUND_START:4:n cnt 4
 *     ROUND_START::n  cnt 5     ← ★ total 被清空，**又一次**
 *     PREP::n         cnt 6/7   ← ★ 整备再播 → 就是用户说的「进整备出现两次水壶」
 *
 *   ① **total 不能进键**：它是运行期才到的数，进阶段的第一帧恒为空，hud 一到就变
 *      ⇒ 每个阶段都必然多播一次。数值变更是「③ 实时值就地更新」那条 effect 的活，不该重播。
 *   ② **结算（SETTLE）不是新的一屏**：它沿用上一阶段的观感态（battle），画面应停在末帧。
 *      旧键因 phase 变了而重播 ⇒ 作战结束、联防结束各多播一次。
 *
 * ★ 现在的键 = 观感态(tri) + BOSS 位 + 回合号：
 *   · 同一阶段里 total/漏怪数怎么变都不重播；
 *   · ROUND_START 与 PREP 都是 rest ⇒ **整备只播一次**；
 *   · SETTLE 与 COMBAT/UNITE 同为 battle/coop ⇒ 键不变 ⇒ **结束不重播**；
 *   · 换回合（回合号变）必然重播，符合「每回合一次休整入场」。
 * @param {{ tri?:string, boss?:boolean }|null} model capsuleModel 的结果
 * @param {string|undefined} phase
 */
export function playKeyFor(model, phase, prevKey = '') {
  if (!model) return '';
  // 结算/结束沿用上一态末帧：键**冻结在上一屏**（prevKey），不因 phase/tri 变化重播。
  //   注意 SETTLE 时 capsuleModel 的 tri 已回落到 'battle' —— 联防(coup)→结算 若按 tri 算键，
  //   键会从 coop:n 变 battle:n，依赖数组照样触发一次重播。所以这里必须交出 prevKey。
  if (phase === PHASE.SETTLE && prevKey) return prevKey;
  return `${model.tri}:${model.boss ? 'b' : 'n'}`;
}

/**
 * 胶囊四态的**数据装配**（第 105 轮）。
 *
 * 抽出来是因为胶囊现在有**两个宿主**：
 *   · 旧 DOM 顶栏 —— `PhaseCapsule`（?nativeHud=0 时的回退）
 *   · 原生顶栏画布 —— `NativeTopBar` 的 group_mid_screen 槽位（默认路线）
 * 两处必须喂**同一份**数值与文案，否则降级后就对不上了（演练/回归会给出两个结果）。
 *
 * ★ 绝不读数据文件里提取时的原值（'BOSS' / '12' / '+2'）—— 一律用实时数据。
 * @param {{ phase?:string, bossHp?:any }} pub
 * @param {{ boss?:any, resolved?:number, killed?:number, total?:number }} hud
 * @param {number|null} miss 联防漏过来的敌人数（非 UNITE 传 null）
 */
export function capsuleModel(pub, hud, miss = null) {
  const phase = pub?.phase;
  const boss = isBossPhase(phase);
  const frac = boss ? bossFrac(hud?.boss || pub?.bossHp || null) : null;
  const cur = hud?.resolved ?? hud?.killed ?? 0;
  const total = hud?.total;
  const tag = boss ? t('敌方领袖') : phase === PHASE.UNITE ? t('联防') : t('作战');
  const tri = boss ? 'battle' : phase === PHASE.UNITE ? 'coop' : isCombatPhase(phase) || phase === PHASE.SETTLE ? 'battle' : 'rest';
  // ★ 只填数字：tag_miss 的底图 bg_miss_enemy.png（77×24）里**已经画好了跑者图标和 × 字符**，
  //   再写 "×2" 会渲染成「× ×2」（实测截图确认）。原版 text_num 的 m_Text 也是纯数字。
  // ★★ 但「漏怪」要不要显示是另一回事（用户报的 bug）：
  //   trans_battle/tag_miss 的 m_Alpha 末帧是 1（[[2.3333,0],[2.4333,1]]），也就是说动画播完这组一定显现，
  //   与原版运行时 SetActive 的开关无关 —— 本地提取的 act 恒为 true ⇒ 漏怪 0 也常驻一个空红框。
  //   所以只有**真的漏了**（n > 0）才让整组显示；0 / null 一律整组压掉（底图自带 ×，只切文字会剩空框）。
  //   miss 本身仍是「漏怪数」，调用方（原生画布 / DOM 顶栏）据此判断要不要留这个槽。
  const missCount = Number.isFinite(miss) ? Math.max(0, Math.trunc(miss)) : null;
  const showMiss = missCount != null && missCount > 0;
  const mis = showMiss ? String(missCount) : '';
  // 原版胶囊没有 tooltip / 百分比文字（BOSS 布局只有 text_num），但项目已有的两条语义不能丢：
  // ① 联防跑者标签的 tooltip（missTip）；② BOSS 血量「活着的领袖绝不显示 0.0 %」（bossPctText）。
  // 都挂在胶囊根节点上 —— 视觉与原版一致，语义走 title / aria-label。
  const tip = !boss && phase === PHASE.UNITE && Number.isFinite(miss) ? missTip(miss) : '';
  const bossPct = boss ? (frac == null ? t('敌方领袖') : bossPctText(frac)) : '';
  // ★ 语义层（视觉零污染，走 theme.css 的 .sr-only：1×1 + clip）。
  //   含：① 联防跑者标签 tooltip（MissTag）② BOSS 血量百分比（bossPctText，活着的领袖绝不显示 0.0%）。
  //   两个宿主（DOM 顶栏 / 原生画布）都渲染这一份 —— 否则原生路线会把这两条既有语义丢掉。
  const semantics = html`<span class="sr-only" data-testid="capsule-semantics">${
    boss
      ? html`<span class="bossbar__txt num">${bossPct}</span>`
      : !boss && phase === PHASE.UNITE && showMiss ? html`<${MissTag} n=${missCount} />` : null
  }</span>`;
  return {
    boss,
    tri,
    frac,
    cur,
    total,
    bossPct,
    semantics,
    // 只有联防且真的有漏怪时才有跑者标签（其余情况 null，调用方据此决定要不要画）
    miss: !boss && phase === PHASE.UNITE && Number.isFinite(miss) ? miss : null,
    // ★ 漏怪标签整组（tag_miss，含底图）是否显示：只有真的漏了才显示（用户要求）。
    //   false 表示「别画」—— 原版曲线末帧恒为 1，不显式关掉就常驻一个空红框。
    showMiss,
    title: boss ? `${t('敌方领袖')} ${bossPct}` : tip,
    ariaLabel: boss ? `${t('敌方领袖')} ${bossPct} ${cur}/${total ?? '--'}` : null,
    // ★ 重播键只由「观感态 + BOSS 位」决定（第 109 轮）—— phase / total 不进键，否则同一阶段会重播两次。
    //   两个宿主（旧 DOM 顶栏与原生画布槽位）都从这里取，保证 ?nativeHud=0 时行为一致。
    playKey: playKeyFor({ tri, boss }, phase),
    hpFrac: boss ? frac : null,
    text: {
      [TRI_TEXT.restLabel]: prepCapsuleLabel(phase),
      [TRI_TEXT.battleTag]: tag,
      [TRI_TEXT.coopTag]: tag,
      [TRI_TEXT.battleCur]: String(cur),
      [TRI_TEXT.battleTotal]: total == null ? '' : String(total),
      [TRI_TEXT.battleSplit]: '/',
      [TRI_TEXT.coopCur]: String(cur),
      [TRI_TEXT.coopTotal]: total == null ? '' : String(total),
      [TRI_TEXT.coopSplit]: '/',
      [TRI_TEXT.missBattle]: mis,
      [TRI_TEXT.missCoop]: mis,
    },
    bossText: boss ? {
      [BOSS_TEXT.tag]: t('敌方领袖'),
      [BOSS_TEXT.num]: total == null ? '' : String(total),
    } : null,
  };
}

/**
 * Phase capsule: prep label, kills n/m (combat/unite), kills + boss HP bar (boss rounds).
 * @param {{ pub:any, hud:any }} props
 */
export function PhaseCapsule({ pub, hud, miss = null, width = null }) {
  const phase = pub?.phase;
  // 第 105 轮：胶囊内动画整体换成原版四态（见 ui/capsule/）。?capsule4=0 可退回下面的旧实现。
  if (capsule4Enabled()) {
    const m = capsuleModel(pub, hud, miss);
    return html`<${CapsuleFourState}
      boss=${m.boss} tri=${m.tri} width=${width}
      title=${m.title} ariaLabel=${m.ariaLabel} playKey=${m.playKey}
      text=${m.text} bossText=${m.bossText} hpFrac=${m.hpFrac}
      showMiss=${m.showMiss}
    >${m.semantics}<//>`;
  }
  if (isBossPhase(phase)) {
    // the battle on screen first: its snapshot carries the live pool (the local simulation's own damage on top of the
    // server's b.pool, or the server's 20 Hz stream); m.public.bossHp refreshes at ~1 Hz and lags the leader's death
    const boss = hud?.boss || pub.bossHp || null;
    const frac = bossFrac(boss);
    return html`<div class="capsule capsule--boss" role="status">
      <${Sprite} k="hudPanel/icon_boss" class="capsule__icon" fallback=${html`<${GIcon} name="skull" class="capsule__icon" />`} />
      ${hud?.total != null ? html`<span class="capsule__kills num"><b>${hud.resolved ?? hud.killed ?? 0}</b>/${hud.total}</span>` : null}
      <div class="bossbar" title=${boss ? `${fmtNum(boss.hp)} / ${fmtNum(boss.max)}` : t('敌方领袖')}>
        <div class="bossbar__fill" style=${`width:${frac == null ? 100 : frac * 100}%`}></div>
        <span class="bossbar__txt num">${frac == null ? t('敌方领袖') : bossPctText(frac)}</span>
      </div>
    </div>`;
  }
  if (isCombatPhase(phase) || (phase === PHASE.SETTLE && hud?.total != null)) {
    return html`<div class=${cx('capsule', 'capsule--combat', phase === PHASE.UNITE && 'capsule--unite')} role="status">
      <${Sprite} k=${phase === PHASE.UNITE ? 'hudPanel/icon_coop' : 'hudPanel/icon_battle'} class="capsule__icon"
        fallback=${html`<${Icon} name="sword" class="capsule__icon" />`} />
      <span class="capsule__kills num"><b>${hud?.resolved ?? hud?.killed ?? 0}</b>/${hud?.total ?? '--'}</span>
      ${phase === PHASE.UNITE ? html`<span class="capsule__tag">${t('联防')}</span>` : null}
      ${phase === PHASE.UNITE && Number.isFinite(miss) && miss > 0 ? html`<${MissTag} n=${miss} />` : null}
    </div>`;
  }
  return html`<div class="capsule capsule--prep" role="status">
    <${Sprite} k="hudPanel/icon_rest" class="capsule__icon" fallback=${html`<${Icon} name="rook" class="capsule__icon" />`} />
    <span class="capsule__label">${prepCapsuleLabel(phase)}</span>
  </div>`;
}

/**
 * The phase capsule's motion when the phase changes (the event's top bar, video 7:55–7:58 and 8:32–8:41), drawn with the
 * official hudPanel/trans_* sprites:
 *   wait   回合开始 — three kettles (trans_cup) drop in one by one and bob; the capsule's words wait under them;
 *   rest   休整期 / 机变 right after it — the kettles fly up, the icon rises from below, the words slide out beside it;
 *   clash  作战 — the robot with its sword (trans_batte1 / 2) drops in, the enemy (trans_worm1) hops in from the right;
 *          where they meet the two crossed swords flash up, 开始作战 slides out of them, then the kills counter rises in;
 *   unite  联防 — the same in orange (trans_coop1 / 2) with two enemies (trans_worm2); the robot turns into the two 联防
 *          faces (trans_coop4 / 3) before the swords, 联防开始;
 *   enter  any other phase — the capsule's content rises in.
 * null: nothing (no phase, the result). [ASSUMED] rest after 回合开始 only: the footage shows that one step briefly.
 * @param {string|null|undefined} phase @param {string|null|undefined} prev the phase before it
 * @returns {'wait'|'rest'|'clash'|'unite'|'enter'|null}
 */
export function capsuleFxKind(phase, prev) {
  if (!phase || phase === PHASE.RESULT) return null;
  if (phase === PHASE.ROUND_START) return 'wait';
  if (phase === PHASE.COMBAT) return 'clash';
  if (phase === PHASE.UNITE) return 'unite';
  if (prev === PHASE.ROUND_START && (phase === PHASE.PREP || phase === PHASE.SP_DRAFT)) return 'rest';
  return 'enter';
}

const CAP_ART = ['cup', 'batte1', 'batte2', 'coop1', 'coop2', 'coop3', 'coop4', 'worm1', 'worm2'].map((n) => `hudPanel/trans_${n}`);

/** Whether every scene sprite has loaded (preloadCapsuleArt): null = not fetched yet, false = missing or still loading. */
let capsuleArt = null;

/**
 * Fetch the scenes' sprites when the match screen opens (TopBar, once per page): a scene lasts 2–3 s, too short to wait
 * for its images the first time. The scenes play only once all of them have loaded — without the art pack every phase
 * change only rises in (no drawn stand-ins).
 */
function preloadCapsuleArt() {
  if (capsuleArt !== null || typeof Image !== 'function') return;
  capsuleArt = false;
  const assets = data.get('assets');
  const urls = CAP_ART.map((k) => uiUrl(assets, k));
  if (!urls.every(Boolean)) return;
  let left = urls.length;
  for (const src of urls) {
    const img = new Image();
    img.onload = () => { left -= 1; if (left === 0) capsuleArt = true; };
    img.onerror = () => { left = -1; };
    img.src = src;
  }
}

/**
 * Which capsule scene to play: a new one at every phase (or round) change; nothing on the first render (a reload or a
 * late join lands mid-phase) or with reduced motion. `seq` re-keys the capsule so its CSS motion restarts.
 * `held`: the HUD is hidden under 协议启动！ (screens/game.js hudIn 'wait') — a change meanwhile waits and plays when the
 * HUD comes in, so the first round's 回合开始 kettles are seen even when 协议启动！ outlasts the start of 回合开始.
 * @param {string|undefined} phase @param {number|undefined} round @param {boolean} [held]
 */
function useCapsuleFx(phase, round, held = false) {
  const ref = useRef({ key: null, phase: null, kind: null, seq: 0 });
  const s = ref.current;
  const key = `${phase}:${round}`;
  if (s.key !== key && !(held && s.key !== null)) {
    const kind = s.key === null || reducedMotion() ? null : capsuleFxKind(phase, s.phase);
    s.kind = kind && kind !== 'enter' && capsuleArt !== true ? 'enter' : kind;
    s.key = key;
    s.phase = phase;
    s.seq += 1;
  }
  return s;
}

const trans = (n, cls) => html`<${Sprite} k=${`hudPanel/trans_${n}`} class=${cls} />`;

/** The scene over the capsule (official sprites); the capsule's own content waits under it (css/screens/game.css). */
function CapsuleScene({ kind }) {
  if (kind === 'wait' || kind === 'rest') {
    return html`<span class=${`capfx capfx--${kind}`} aria-hidden="true">
      ${[0, 1, 2].map((i) => html`<span key=${i} class="capfx__k" style=${`--i:${i}`}>${trans('cup')}</span>`)}
    </span>`;
  }
  const unite = kind === 'unite';
  const c = unite ? 'coop' : 'batte';
  return html`<span class=${`capfx capfx--${kind}`} aria-hidden="true">
    <span class="capfx__meet">
      <span class="capfx__us">
        <span class="capfx__bot">${trans(`${c}2`, 'capfx__sword')}${trans(`${c}1`, 'capfx__body')}</span>
        ${unite ? html`<span class="capfx__faces">${trans('coop4', 'capfx__face')}${trans('coop3', 'capfx__face')}</span>` : null}
      </span>
      <span class="capfx__foe">${trans(unite ? 'worm2' : 'worm1')}</span>
    </span>
    <span class="capfx__clash">
      <span class="capfx__swords">${trans(`${c}2`, 'capfx__x')}${trans(`${c}2`, 'capfx__x capfx__x--flip')}</span>
      <b class="capfx__word">${unite ? t('联防开始') : t('开始作战')}</b>
    </span>
  </span>`;
}

/**
 * Tooltip of a MissTag: the own tag speaks to the player ("你漏过的…"), a teammate's row names that teammate (the viewer
 * may be one of the helpers fighting those enemies).
 * @param {number} n enemies still standing @param {string|null} [name] the leaker's name (null = the viewer)
 */
export function missTip(n, name = null) {
  if (n > 0) return name ? t('{name} 漏过的敌人还剩 {n} 个（联防中）', { name, n }) : t('你漏过的敌人还剩 {n} 个（队友正在迎战）', { n });
  return name ? t('{name} 漏过的敌人已全部被击倒', { name }) : t('你漏过的敌人已全部被击倒');
}

/**
 * The official escaped-enemy tag (research 09: the 联防 capsule's orange runner tag ×N, node `tag_miss`; drawn with
 * ui/battle `bg_miss_enemy` — [ASSUMED] that sprite is its art: an orange pill with a runner and ×, the number after it):
 * during 联防 a leaker's enemies still standing on the 联防 field (user playtest #6 item 7) — the own in the phase capsule
 * and the own team row, a teammate's in that teammate's row (`name`). CSS look-alike without the art.
 * @param {{ n: number, name?: string|null }} props name: the leaker's name on a teammate's row (null = the viewer)
 */
export function MissTag({ n, name = null }) {
  const v = Math.max(0, Math.trunc(Number(n) || 0));
  const art = localAsset('ui/battle', 'bg_miss_enemy');
  return html`<span class=${cx('misstag', art && 'has-art', v === 0 && 'is-clear')} data-testid="miss-tag"
      title=${missTip(v, name)} aria-label=${t('剩余敌人 {v}', { v })}
      style=${art ? `background-image:url("${art}")` : null}>
    ${art ? null : html`<span class="misstag__icon" aria-hidden="true"><${GIcon} name="skull" />×</span>`}<b class="misstag__n num">${v}</b>
  </span>`;
}

// ---- live LP of the own battle (user playtest #3 item 2) --------------------------------------------------------

/** Phases whose leaks are still to be charged at settlement (normal rounds: the own battle, then 联防). */
const LEAK_PHASES = new Set([PHASE.COMBAT, PHASE.UNITE]);

/**
 * LP a round's leaks cost at settlement — the server rule (server/match/match/settle.js): min(lpCapPerRound, counted
 * leaks), never negative.
 * @param {number} leaks counted leaks so far
 * @param {number} [cap] data/config.json lpCapPerRound
 */
export function pendingLoss(leaks, cap = 10) {
  const n = Math.max(0, Math.trunc(Number(leaks) || 0));
  const c = Number(cap) > 0 ? Math.trunc(Number(cap)) : 10;
  return Math.min(c, n);
}

/**
 * Counted leaks of the own battle so far from its two sources: the local runner's count (state().leaks of the own
 * field — authoritative or a display replica) and the server's m.public players[].pendingLp (the authority's b.progress,
 * ~1 Hz; the recorded result in 联防). Both only grow during a round, so the further one wins: a display replica stands
 * still while the player watches a teammate's field (the server's count moves on), the server's lags the local one by
 * up to a second. Missing / invalid values count as 0.
 * @param {any} local @param {any} server
 */
export function ownLeaks(local, server) {
  const n = (v) => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);
  return Math.max(n(local), n(server));
}

/**
 * A leaker's enemies still standing on the 联防 field from its two sources (user playtest #6 item 7): the local 联防
 * replica's count (runner state().uniteLeft[own id] — the same deterministic battle the player is watching, so the tag
 * matches the field on screen) and the server's m.public players[].uniteLeft (the authority's b.progress, ~1 Hz; exact
 * once the field is done). The count falls as the helpers strike enemies down and rises when one splits or summons, so
 * neither source bounds the other: the replica wins while it runs, the server's value fills in without one (not loaded
 * yet, not on screen). null when neither is known (not a leaker, or nothing yet).
 * @param {any} local @param {any} server
 * @returns {number|null}
 */
export function uniteRemaining(local, server) {
  for (const v of [local, server]) if (Number.isFinite(v) && v >= 0) return Math.trunc(v);
  return null;
}

/**
 * The own LP while a normal round's battle runs: the loss its counted leaks will cost is marked at once (red, −N) instead
 * of only at settlement — the number itself keeps the settled LP until settlement (GitHub #479: the official shows the
 * current value, not the deduction, until the round settles). `base` — kept by the caller between renders — is the
 * settled m.private state the pending loss applies to: { round, lp, statsLeaks } as first seen in the round's COMBAT / 联防. The pending part is
 * dropped as soon as the settlement lands — m.private lp or stats.leaks changed (Match.flush sends m.private before the
 * SETTLE m.public) — or the phase leaves COMBAT / UNITE or the round changes, so the loss is never subtracted twice.
 * 联防 (UNITE): a leaker finally loses min(cap, the survivors of the 联防 battle that came from them); `uniteLeft` (its
 * enemies still standing, uniteRemaining — user playtest #6 item 7) replaces the own battle's count, so the loss falls
 * live as the helpers kill them, marked `unite` (联防中) with `left` = that uncapped number for the ×N tag. Without
 * `uniteLeft` (not a leaker, or no count yet) the own battle's count stays on show. The pending part goes when the
 * settlement lands. Boss rounds are not handled here (the merged team LP moves live through b.pool / m.public.teamLp).
 * @param {{ round: any, lp: number, statsLeaks: number|null } | null} base
 * @param {{ phase: string, round: any, lp: any, statsLeaks?: any, leaks?: any, cap?: number, alive?: boolean, uniteLeft?: number|null }} s
 * @returns {{ base: { round: any, lp: number, statsLeaks: number|null } | null, pending: number, shown: number|null, unite: boolean, left: number|null }}
 */
export function liveLp(base, { phase, round, lp, statsLeaks = null, leaks = 0, cap = 10, alive = true, uniteLeft = null, shield = 0, reverseLp = false }) {
  if (!Number.isFinite(lp)) return { base: null, pending: 0, shown: null, unite: false, left: null };
  if (!LEAK_PHASES.has(phase) || alive === false) return { base: null, pending: 0, shown: lp, unite: false, left: null };
  const sl = Number.isFinite(statsLeaks) ? statsLeaks : null;
  const b = base && base.round === round ? base : { round, lp, statsLeaks: sl };
  const landed = lp !== b.lp || (sl != null && b.statsLeaks != null && sl !== b.statsLeaks);
  const left = phase === PHASE.UNITE && Number.isFinite(uniteLeft) && uniteLeft >= 0 && !landed ? Math.trunc(uniteLeft) : null;
  // 六.E: 时间机器 (relic_158) turns the charge into a gain and 护盾 (relic_156's comeback shield) absorbs part of it —
  // both read 0/false without the switch, so `pending` is the plain min(lp, loss) the HUD always showed.
  const raw = pendingLoss(left != null ? left : leaks, cap);
  const pending = landed ? 0 : reverseLp ? -raw : Math.min(lp, Math.max(0, raw - Math.max(0, Number(shield) || 0)));
  // ★ 第 109 轮（用户任务 D）：漏怪标签（胶囊下方红框 tag_miss）要显示的数量 —— **与 LP 的 `left` 分开**。
  //   原先胶囊只读 `left`，而 `left` 仅在 UNITE 且是 leaker 时才非 null ⇒ 作战阶段红框永远拿不到数字，
  //   于是「漏了才显示」在作战期退化成「永远不显示」（子 agent C 复核时发现，D 只修了一半）。
  //   作战期数量的正确来源就是本函数已经在用的 `leaks`（ownLeaks：本地 runner 的 state().leaks 与服务端
  //   players[].pendingLp 取大者），它从敌人进蓝门那一刻就开始增长，正是用户说的「漏了几个」。
  //   UNITE 仍优先用 `left`（已漏出的敌人还剩几个在场），否则退回 `leaks`。
  //   结算落地（landed）后归零，避免红框在战后残留。
  const missed = landed ? 0 : (left != null ? left : Math.max(0, Math.trunc(Number(leaks) || 0)));
  // 作战期主生命值保持本阶段开始时的结算值；pending 只作为待结算损失展示。真实扣血仍由服务端结算。
  return { base: b, pending, shown: reverseLp && !landed ? lp + raw : lp, unite: phase === PHASE.UNITE && (pending > 0 || left != null), left, missed };
}

/**
 * Tooltip of an LP tower with a pending loss (null without one).
 * @param {number} lp settled LP @param {number} pending @param {{ unite?: boolean, cap?: number }} [opts]
 */
export function pendingTip(lp, pending, { unite = false, cap = 10, left = null } = {}) {
  // 六.E 时间机器 (relic_158): a pending loss below zero is a gain, and reads as one
  if (pending < 0) return t('时间机器：本场战斗结算时目标生命值增加 {0} 点', { 0: -pending });
  if (!(pending > 0)) return null;
  if (unite && Number.isFinite(left)) {
    const each = left > cap ? t('剩余不足 {cap} 个后，队友每击倒一个少扣 1 点', { cap }) : t('队友每击倒一个就少扣 1 点');
    return t('目标生命值 {lp}：联防中，你漏过的敌人还剩 {left} 个，{each}；按现在结算扣除 {pending} 点（每回合至多 {cap} 点）', { lp, left, each, pending, cap });
  }
  return unite
    ? t('目标生命值 {lp}：联防中，队友正在迎战你漏过的敌人，结算时按联防后剩余的敌人扣除（至多 {pending} 点）', { lp, pending })
    : pending >= cap ? t('目标生命值 {lp}：本回合已有 {cap} 个以上敌人进入蓝门，结算时扣除 {pending} 点（每回合至多 {cap} 点）', { lp, pending, cap })
      : t('目标生命值 {lp}：本回合已有 {pending} 个敌人进入蓝门，结算时扣除 {pending} 点（每回合至多 {cap} 点）', { lp, pending, cap });
}

// ---- temp overflow row (临时整备区, user playtest #3 item 3) ---------------------------------------------------

/**
 * Pieces waiting in the temp overflow row (m.private temp): how many, and how many are items.
 * @param {any} priv m.private
 * @returns {{ count: number, items: number }}
 */
export function tempInfo(priv) {
  const list = (Array.isArray(priv?.temp) ? priv.temp : []).filter((p) => p && typeof p === 'object');
  return { count: list.length, items: list.filter((p) => p.kind === 'item').length };
}

/** What the temp row asks of the player (the ready button's reason, the row's label). */
export const TEMP_RULE = N_('放入整备区或战场、配发或使用后才能准备就绪；休整期结束时仍留在临时整备区的单位将被销毁');

/** Why 准备就绪 is refused while the temp row holds pieces (null when it is empty). */
export function tempReadyReason(priv) {
  const info = tempInfo(priv);
  return info.count ? t('临时整备区还有 {count} 个单位：{rule}', { count: info.count, rule: t(TEMP_RULE) }) : null;
}

/**
 * Ready toggle (PREP only). Disabled while the temp row holds pieces or a personal choice (教鞭) is open — the reason shows
 * under it (not only on hover): "临时整备区 N 个单位待处理" (user playtest #3 item 3), "请先完成教鞭选择".
 * @param {{ priv:any, onToggle:(ready:boolean)=>void, busy?:boolean, readyCount?:number, total?:number }} props
 */
export function ReadyToggle({ priv, onToggle, busy, readyCount, total }) {
  const ready = !!priv?.ready;
  const temp = tempInfo(priv);
  const choice = !!priv?.personalChoice;
  const reason = !ready ? (choice ? shopBlockReason('ready', { priv, editable: true }) : tempReadyReason(priv) || shopBlockReason('ready', { priv, editable: true })) : null;
  const why = !ready && (choice || temp.count > 0);
  const btn = html`<button type="button" class=${cx('readybtn', 'tapx', ready && 'is-on', busy && 'is-busy')} disabled=${!!reason || busy}
      aria-pressed=${ready ? 'true' : 'false'} aria-describedby=${why ? 'readywrap-why' : undefined} onClick=${() => onToggle(!ready)}>
    <span class="readybtn__box">${ready ? html`<${Icon} name="check" />` : null}</span>
    <span class="readybtn__label">${ready ? t('取消准备') : t('准备就绪')}</span>
    <kbd class="readybtn__key">${hotkeyLabelOf('ready')}</kbd>
  </button>`;
  return html`<div class="readywrap">
    ${reason ? html`<${Tooltip} text=${reason} placement="bottom">${btn}<//>` : btn}
    ${why ? html`<span class="readywrap__why" id="readywrap-why" role="status" data-testid="ready-why">
      <${Icon} name="warn" />${choice ? html`<span>${reason}</span>`
        : html`<span>${tParts('临时整备区 {n} 个单位待处理', { n: html`<b class="num">${temp.count}</b>`, count: temp.count })}</span>`}</span>` : null}
    ${Number.isFinite(total) && total > 1 ? html`<span class="readywrap__count">${t('已就绪')} <b class="num">${readyCount}</b>/<span class="num">${total}</span></span>` : null}
  </div>`;
}

/**
 * Sprite + look of the two 🔍 HUD buttons for a state (pure; tested in test/ui/uiFixes.test.js).
 * @param {{ pen: boolean, penAvail: boolean, infoOpen: boolean }} st
 * @returns {{ left: { sprite: string, back: boolean, label: string, tip: string }, right: { sprite: string, grey: boolean, label: string, tip: string } }}
 */
export function checkButtons({ pen, penAvail, infoOpen }) {
  const left = pen
    ? { sprite: 'btn_check_player_back', back: true, label: t('返回'), tip: t('返回战场') }
    : { sprite: infoOpen ? 'btn_check_player_unfold' : 'btn_check_player_normal', back: false, label: t('本局信息'), tip: t('本局信息（策略 / 禁用盟约 / 干员）') };
  const right = pen
    ? { sprite: 'btn_check_enemy_unfold', grey: true, label: t('返回'), tip: t('返回') }
    : penAvail
      ? { sprite: 'btn_check_enemy', grey: false, label: t('敌方情报'), tip: t('查看即将迎击的敌方单位') }
      : { sprite: 'btn_check_enemy_unfold', grey: true, label: t('敌方情报'), tip: t('休整期可以查看即将迎击的敌方单位') };
  return { left, right };
}

/** One official 🔍 button: the sprite when installed, a CSS look-alike (icon + chevrons) otherwise. */
function CheckBtn({ sprite, cls, label, chev, on, disabled, onClick, testid, elRef = null }) {
  const url = localAsset('ui/battle', sprite);
  return html`<button type="button" ref=${elRef} class=${cx(cls, 'tapx', url && 'has-sprite', chev && 'is-wide', on && 'is-on')}
      style=${url ? `--chk-sprite:url("${url}")` : ''} aria-label=${label} aria-disabled=${disabled ? 'true' : 'false'}
      data-sprite=${sprite} data-testid=${testid} onClick=${onClick}>
    ${url ? null : html`<${Icon} name="search" />${chev ? html`<span class="enemybtn__chev">${chev}</span>` : null}`}
  </button>`;
}

/**
 * The top bar's faint deco type (official hudPanel/frame_deco_txt*; the same words as text without the art pack).
 * Decoration only: aria-hidden, so a screen reader never reads it.
 * @param {{ k: 'txt1'|'txt2'|'txt3', text: string, side: 'l'|'c'|'r' }} props
 */
function DecoType({ k, text, side }) {
  return html`<span class=${`gtop__deco gtop__deco--${side}`} aria-hidden="true" data-deco=${k}>
    <${Sprite} k=${`hudPanel/frame_deco_${k}`} class=${`gtop__decoimg gtop__decoimg--${k}`} fallback=${html`<span class="gtop__decotxt">${text}</span>`} />
  </span>`;
}

/**
 * The red overtime (DOT) warning of a boss round (pure view of ui/matchStatus.js overtimeState).
 * @param {{ ot: ReturnType<typeof overtimeState> }} props
 */
export function OvertimeWarning({ ot }) {
  if (!ot) return null;
  if (ot.state === 'pending') {
    return html`<div class="otwarn otwarn--pending" role="alert" data-state="pending">
      <${LocalSprite} name="icon_warn" class="otwarn__icon" fallback=${html`<${Icon} name="warn" class="otwarn__icon" />`} />
      <span class="otwarn__tag">DOT</span>
      <span class="otwarn__txt">${tParts('{n} 秒后全队生命值开始流失', { n: html`<b class="num">${ot.secs}</b>`, count: ot.secs })}</span>
    </div>`;
  }
  return html`<div class="otwarn otwarn--drain" role="alert" data-state="drain">
    <span class="otwarn__blood">
      <${LocalSprite} name="blood_icon" class="otwarn__icon" fallback=${html`<${Icon} name="rook" class="otwarn__icon" />`} />
    </span>
    <span class="otwarn__tag">DOT</span>
    <span class="otwarn__txt">${tParts('超时 · 生命值 {n}/秒', { n: html`<b class="num">−${ot.perSec}</b>` })}</span>
    ${ot.lost > 0 ? html`<span class="otwarn__lost">${t('已流失')} <b class="num">${ot.lost}</b></span>` : null}
    <span key=${ot.secs} class="otwarn__tick num" aria-hidden="true">−${ot.perSec}</span>
  </div>`;
}

/** Two-bar pause glyph (the official battle pause button). */
function PauseGlyph() {
  return html`<svg class="pausebtn__glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4.5v16H6zm7.5 0H18v16h-4.5z" /></svg>`;
}

/**
 * Solo pause / resume control (g.pause): pressed while paused.
 * @param {{ paused: boolean, busy?: boolean, onToggle: () => void }} props
 */
export function PauseButton({ paused, busy = false, onToggle }) {
  const label = paused ? t('继续作战') : t('暂停');
  const key = hotkeyLabelOf('ready'); // the ready key pauses a solo battle (Space unless rebound: 设置 → 快捷键)
  return html`<${Tooltip} text=${paused ? t('继续作战（{key}）', { key }) : t('暂停作战（{key}）', { key })} placement="bottom">
    <button type="button" class=${cx('pausebtn', 'tapx', paused && 'is-on', busy && 'is-busy')} aria-pressed=${paused ? 'true' : 'false'}
        aria-label=${label} disabled=${busy} data-testid="pause" onClick=${() => onToggle?.()}>
      ${paused ? html`<${Icon} name="play" class="pausebtn__glyph" />` : html`<${PauseGlyph} />`}
    </button>
  <//>`;
}

/**
 * Top bar. Its centre (PR #643 / #827, the event's top bar, video 8:01): [🔍] in a bracket frame · + · a long thin band
 * with 回合 N on the left half and the LP tower on the right half, the phase capsule as a bevelled plate in the middle
 * · + · [🔍▶▶] in a bracket frame (css/screens/game.css 顶部中栏), with the official deco type above it (hudPanel
 * frame_deco_txt1 / txt3 RHODES ISLAND TERMINAL SERVICE over the halves, frame_deco_txt2 STRONGHOLD PROTOCOL over the
 * plate — [ASSUMED] that placement: txt2 is as wide as the gap in the top edge of frame_mid_normal, the plate's frame;
 * the same words as text without the art pack, hidden from screen readers either way). It comes in as 协议启动！ leaves
 * (screens/game.js `hudIn`; `held` while it waits); the phase capsule plays a scene at each phase change (capsuleFxKind)
 * and the round number flips when it changes ([ASSUMED] the flip and the second + mark: #827's additions, #643 had neither).
 * @param {{ pub:any, priv:any, conn:any, hud:any, total:number|null, drawer:string|null, onExit:Function, onDrawer:(tab:string)=>void,
 *   onReady:(r:boolean)=>void, readyBusy?:boolean, readyCount?:number, playerCount?:number,
 *   pen?:boolean, penAvail?:boolean, onPen?:(on:boolean)=>void, config?: any, frozenAt?: number|null,
 *   pause?: { show: boolean, paused: boolean, busy?: boolean, onToggle: () => void } | null,
 *   live?: { pending: number, unite: boolean, left?: number|null } | null,
 *   spectators?: any[]|null, myId?: any, isHost?: boolean, onRemoveSpectator?: ((playerId: any) => any)|null, held?: boolean }} props
 *   spectators: the room's spectator seats (room.state) — the 观战席 capsule beside the latency (SpectatorPill; the host removes)
 *   room: room.state — a match with gameplay plugins shows the small MOD mark beside the difficulty (DESIGN §32.6)
 *   frozenAt: the server time every clock shows while the solo match is paused (null = live)
 *   live: the own battle's pending LP loss (liveLp): the tower keeps the settled lp and adds a red −N tick, 联防中 during 联防;
 *     `left` (a leaker in 联防): its enemies still standing — the capsule's ×N tag
 *   held: the HUD waits hidden under 协议启动！ — a phase change's capsule scene waits for it (useCapsuleFx)
 */
/**
 * 原生顶栏开关（第 28 轮）。
 *
 * 默认**开启**（原生顶栏）—— 这是默认路线。
 * 回退到原 DOM 顶栏的方式（任一）：
 *   · URL 加 `?nativeHud=0`
 *   · localStorage `sp.nativeTopBar = '0'`
 *   · 控制台 `window.__SP_NATIVE_TOPBAR__ = false`
 * 强制开启：`?nativeHud=1` / `localStorage sp.nativeTopBar='1'` / `window.__SP_NATIVE_TOPBAR__ = true`
 *
 * ★ 之前的实现把默认值写成了「关闭」，结果直接打开普通地址看到的是旧版 —— 默认值反了。
 *   「保留旧实现作回退」的正确含义是：默认走新实现，**需要时能降级**，不是平时关着。
 * @returns {boolean}
 */
export function nativeTopBarEnabled() {
  try {
    if (globalThis.__SP_NATIVE_TOPBAR__ === true) return true;
    if (globalThis.__SP_NATIVE_TOPBAR__ === false) return false;
    const q = new URLSearchParams(globalThis.location?.search || '');
    if (q.get('nativeHud') === '1') return true;
    if (q.get('nativeHud') === '0') return false;
    const pref = globalThis.localStorage?.getItem('sp.nativeTopBar');
    if (pref === '0') return false;
    return true;  // 默认：原生顶栏
  } catch { return true; }
}

function TopBarImpl({ pub, priv, conn, hud, total, drawer, onExit, onDrawer, onReady, readyBusy, readyCount, playerCount, pen = false, penAvail = false, onPen = () => {},
  // ★ 2026-11-27（橙镜面板）：敌方情报面板要贴在橙镜**正下方**，所以它必须知道按钮在视口里的真实矩形。
  //   面板在 screens/game.js 里渲染（那层才有 pub/priv 与 setDetail），这里只负责把矩形量出来交上去。
  //   量的是 offsetTop/Left/Width + getBoundingClientRect().bottom，不读任何样式常量 ⇒ 换分辨率不用改代码。
  onEnemyAnchor = () => {},
  config = null, frozenAt = null, pause = null, live = null, spectator = false,
  spectators = null, myId = null, isHost = false, tools = null, onRemoveSpectator = null, room = null, held = false,
  crisis = null }) {
  const phase = pub?.phase;
  const boss = isBossPhase(phase);
  const lp = boss && Number.isFinite(pub?.teamLp) ? pub.teamLp : Number.isFinite(priv?.lp) ? priv.lp : null;
  // normal rounds: the leaks of the own battle so far (boss rounds: the team LP above already moves live)
  const pending = !boss && Number.isFinite(lp) && live && live.pending > 0 ? Math.min(lp, live.pending) : 0;
  const hidden = phase === PHASE.HIDDEN_CORE || (Number.isFinite(pub?.lastRound) && pub.round > pub.lastRound);
  const roundText = hidden ? '??' : pub?.round > 0 ? String(pub.round) : '--';
  // a spectator seat (no m.private, community report #26) never readies
  const showReady = phase === PHASE.PREP && !spectator && priv?.alive !== false;
  // boss rounds: the overtime warning follows the clock (4 Hz while live; frozen while paused)
  const otLive = boss && Number(pub?.overtimeAt) > 0;
  useTicker(otLive && frozenAt == null ? 250 : 0);
  const now = Number.isFinite(frozenAt) ? frozenAt : serverNow();
  const ot = otLive ? overtimeState(pub, now, { perSec: overtimeDrainPerSec(config) }) : null;
  const draining = ot?.state === 'drain';
  const lowLp = (Number.isFinite(lp) && lp - pending <= 5) || draining;
  const cap = Number(config?.lpCapPerRound) > 0 ? Number(config.lpCapPerRound) : 10;
  const frozenSecs = Number.isFinite(frozenAt) ? remainAt(pub?.deadline, frozenAt) : null;
  const btn = checkButtons({ pen, penAvail, infoOpen: !!drawer });
  const fx = useCapsuleFx(phase, pub?.round, held);
  useEffect(() => { preloadCapsuleArt(); }, []);
  const onLeft = () => (pen ? onPen(false) : onDrawer('info'));
  /**
   * 量出橙镜按钮的视口矩形，交给 screens/game.js 定位敌方情报面板。
   * ★ 必须用 getBoundingClientRect（视口坐标），不能用 offsetLeft/offsetTop 累加 —— 顶栏有多层 transform/scale
   *   （见 nativeScale），累加会算错。maxHeight = 视口底边到按钮下沿，让面板最多长到屏幕底就停（EnemyInfoPanel 自己
   *   按 --einfo-max 撑高，内容少就收短）。
   */
  const measureEnemyBtn = (el) => {
    if (!el || typeof el.getBoundingClientRect !== 'function') return;
    const r = el.getBoundingClientRect();
    const vh = globalThis.innerHeight || 0;
    onEnemyAnchor({ top: r.bottom, left: r.left, width: r.width, maxHeight: vh > 0 ? Math.max(0, vh - r.bottom - 12) : null });
  };
  const btnRightRef = useRef(null);
  const onRight = () => {
    if (pen) { onPen(false); return; }   // 敌方场地里再按一次 = 返回玩家战场
    if (!penAvail) return;
    measureEnemyBtn(btnRightRef.current);
    onPen(true);
  };

  // ── 原生顶栏（第 28 轮，开关见 nativeTopBarEnabled）─────────────────────────
  // 数据全部来自本组件**已经算出**的变量，不引入新数据源、不改任何游戏状态。
  const useNative = nativeTopBarEnabled();
  const [pkt, setPkt] = useState(null);
  // ★ 视口尺寸要跟着窗口变化重算 —— 只在挂载时算一次的话，
  //   窗口缩放后 scale 仍是旧值（实测 1440×810 下仍用 1.2694，应在 1.125），顶栏会明显偏大。
  const [vp, setVp] = useState(() => ({ w: globalThis.innerWidth || 1280, h: globalThis.innerHeight || 720 }));
  useEffect(() => {
    if (!useNative) return undefined;
    const onResize = () => setVp({ w: globalThis.innerWidth || 1280, h: globalThis.innerHeight || 720 });
    globalThis.addEventListener?.('resize', onResize);
    return () => globalThis.removeEventListener?.('resize', onResize);  // 卸载时清理，避免重复绑定
  }, [useNative]);
  const nativeScale = vp.h / 720;
  useEffect(() => {
    if (!useNative) return undefined;
    installTopBarFont();   // 原生顶栏专用字体，仅在这里注入
    let alive = true;
    loadPacket().then((j) => { if (alive) setPkt(j || null); });
    return () => { alive = false; };  // 卸载后不再 setState，避免重复渲染告警
  }, [useNative]);

  const nativeData = useNative && pkt
    ? buildDataPatches(pkt, {
      pub, priv, hud,
      // ★ lp 用 liveLp 算出的 **shown**（已落地的生命值），不是原始 priv.lp ——
      //   原生顶栏中间那个数字按线上语义应是「当前值」。
      lp: Number.isFinite(live?.shown) ? live.shown : lp,
      shield: Number(priv?.lpShield) || 0,
      // ★ loss 之前写死 0 ⇒ `_loseHpGrp` 永远 active:false，红色 −N 从不出现，
      //   表现为「生命数没有随着敌人进蓝门实时减去」。真实来源是 liveLp 的 pending
      //   （敌人在战斗中漏进蓝门、尚未结算的扣血量；结算落地后会自动归零，不会重复扣）。
      loss: Number.isFinite(live?.pending) ? live.pending : 0,
      // ★ 作战期隐藏左右两个放大镜：
      //   packet 里 btn_check_player / btn_check_enemy 的 active 恒为 true、7 个 status 都不管它们，
      //   所以从准备期到作战期一直显示（线上也有同样的问题）。这里按用户要求在**进入作战后**关掉。
      hideMagnifier: isCombatPhase(phase) || isBossPhase(phase) || phase === PHASE.SETTLE,
      // ★ 第 109 轮（任务 D）：这里原先取 `live.left`，而 left 只在 UNITE 是 leaker 时非 null
      //   ⇒ 作战阶段恒为 0，红框永远不出现。改用 liveLp 新增的 `missed`（作战期=已漏数，UNITE=在场剩余数）。
      miss: !boss && Number.isFinite(live?.missed) ? live.missed : 0,
    })
    : null;
  // ★ 胶囊组切换（休息 ⇄ 敌人计数）在 packet 里只是 `active` 瞬切，没有过渡。
  //   这里给出「本帧该显示哪一组 + 是否是切换帧」的信息，由 NativeTopBar 加动画类名。
  const capsuleGroup = hudStatus(phase) === 'hud_rest' || hudStatus(phase) === 'hud_rest_settled'
    ? 'rest' : 'battle';
  // 按钮点击：packet 的 buttons 只给节点 id，交互由本地既有 handler 提供（不改协议）
  const nativeClicks = useNative && pkt?.buttons ? {
    [pkt.buttons.left]: onLeft,
    [pkt.buttons.right]: onRight,
  } : null;
  // ★ 胶囊内容槽（第 105 轮）：原生画布里 group_mid_screen 是 482×56，正好等于四态引擎的设计空间，
  //   所以把这一层的**内容**换成原版四态动画，盒子（位置/尺寸/缩放）仍由 packet 的 RectTransform 决定。
  //   数据装配与旧的 DOM 顶栏共用 capsuleModel —— 两个宿主喂同一份数值，降级后不会对不上。
  //   ?capsule4=0 / localStorage sp.capsule4='0' → capSlot 为 null，退回 packet 原本画的三组静态胶囊。
  const capModel = useNative && capsule4Enabled()
    ? capsuleModel(pub, hud, !boss && Number.isFinite(live?.missed) ? live.missed : null)
    : null;
  // ★ 胶囊重播键（第 109 轮）：只在「观感态真的换了一屏」时才变
  //   （旧键含 phase 与 total，两者都会在同一阶段里变——详见 playKeyFor 的注释）。
  // ★ prevCapKeyRef 记住**最后一个非结算态**的键：SETTLE 期间键冻结在它上面（见 playKeyFor）。
  const prevCapKeyRef = useRef('');
  const nextCapKey = capModel ? playKeyFor(capModel, phase, prevCapKeyRef.current) : '';
  if (capModel && phase !== PHASE.SETTLE) prevCapKeyRef.current = nextCapKey;
  const capSlot = capModel ? { ...capModel, playKey: nextCapKey, w: CAP_W } : null;
  // ★ 必须传设计宽度 482：槽位本身已在 800×156 画布内，整条画布由 NativeTopBar 的
  //   transform:scale(视口高/720) 放大。若这里传 null，组件会量到**已缩放后**的高度（56×N）
  //   再算 scale= N，导致二次缩放（胶囊被放大 N 倍并溢出槽位）。
  return html`<header class=${cx('gtop', pen && 'is-pen')}>
    <div class="gtop__left">
      <${Button} variant="danger" size="lg" square=${true} icon="exit" onClick=${onExit} aria-label=${t('离开')} title=${t('离开 / 暂离')} class="gtop__exit tapx" />
      <div class="gtop__meta">
        <div class="gtop__net">
          <${PingPill} ms=${conn?.ping} online=${conn?.status === 'online'} />
          <${SpectatorPill} spectators=${spectators} myId=${myId} isHost=${isHost} onRemove=${onRemoveSpectator} />
        </div>
        ${pub?.difficulty ? html`<${DifficultyTag} difficulty=${pub.difficulty} size="sm" />` : null}
        ${pub?.test ? html`<${TestMark} class="gtop__test" />` : null}
        <${UnofficialMark} room=${room} compact=${true} class="gtop__mod" />
        ${ruleLine(room?.content?.rules) ? html`<span class="gtop__rules" data-testid="plugin-rules">${ruleLine(room?.content?.rules)}</span>` : null}
      </div>
    </div>

    ${useNative && pkt && nativeData ? html`<div class="gtop__center gtop__center--native" data-native-topbar="1"
        style=${{
          // ★ 父级必须是**满宽**，原生画布才能像线上一样用 `left:50%` + `translateX(-50%)` 居中。
          //   之前这里写死成 `800*scale ≈ 1015.56px`（想给放大后的画布留占位），
          //   结果父级只有 1015 宽 ⇒ 画布的 `left:50%` 只按 1015 算（507.78），
          //   整体比线上右移 59.5px（实测 x=507.77 vs 线上 448.22）。
          //   线上 `.native-hud-center` 的父级就是整宽 `.gtop`（1912），这里必须一致。
          width: '100%',
          // ⚠ 高度不跟着 scale 放大：原生画布是 transform:scale 出来的**视觉**放大，
          //   布局盒仍按设计高 156。若这里也给 198，.gtop 整条会被撑到 215px 并与右侧元素错位。
          height: `${pkt.viewport?.height || 156}px`,
          position: 'relative',
          pointerEvents: 'none',
          // ★ 不再给负 marginTop。
          //   `-.2rem` 在根字号 84.63px 下等于 **−16.9px**，会把整个原生画布连同顶栏抬到视口外
          //   （实测 y=−16.92，而线上 `.native-hud-center` 是 y=0）—— 这就是「顶栏整体上移」。
          //   线上把画布直接挂在 `.gtop` 下并用 `top:0`，本地这层容器只需把自身位置交还给 gtop。
          marginTop: '0',
          top: '0',
        }}>
      <${NativeTopBar} packet=${pkt} pub=${pub} status=${hudStatus(phase)} scale=${nativeScale} phase=${phase}
        patches=${nativeData} onNodeClick=${nativeClicks} capSlot=${capSlot} />
      ${/* 原生画布只画中栏；放大镜的展开态、词条预览仍用本地元素（它们不在 packet 定义里） */''}
      ${crisis && Array.isArray(crisis.tags) && crisis.tags.length
        ? html`<span class="gtop__tags" data-testid="cc-tags-preview"><${CrisisTagStrip} crisis=${crisis} /></span>` : null}
    </div>` : html`<div class="gtop__center">
      ${/* 本局词条预览（需求方 2026-11-13）：改成顶栏左侧常驻预览，挂在「本局信息」放大镜的**左边**，
             与放大镜同一套 frame 样式（同高、同一层）。原来的右侧数字按钮随之移除。 */''}
      ${crisis && Array.isArray(crisis.tags) && crisis.tags.length
        ? html`<span class="gtop__tags" data-testid="cc-tags-preview"><${CrisisTagStrip} crisis=${crisis} /></span>` : null}
      <span class="gtop__frame gtop__frame--l">
        <${Tooltip} text=${btn.left.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.left.sprite} cls=${cx('gtop__iconbtn', btn.left.back && 'is-back')} label=${btn.left.label}
            chev=${btn.left.back ? '◀◀' : null} on=${!!drawer && !pen} onClick=${onLeft} testid="check-player" />
        <//>
      </span>
      <i class="gtop__plus gtop__plus--l" aria-hidden="true"></i>
      <div class="gtop__band">
        <${DecoType} k="txt1" text="RHODES ISLAND TERMINAL SERVICE" side="l" />
        <${DecoType} k="txt2" text="STRONGHOLD PROTOCOL" side="c" />
        <${DecoType} k="txt3" text="RHODES ISLAND TERMINAL SERVICE" side="r" />
        <div class="gtop__half gtop__half--l">
          <div class="roundbox">
            <span class="roundbox__label">${t('回合')}</span>
            <b class="roundbox__num num" key=${roundText}>${roundText}</b>
          </div>
        </div>
        <div class=${cx('gtop__cap', fx.kind && `is-fx-${fx.kind}`)} key=${`cap${fx.seq}`}>
          <${PhaseCapsule} pub=${pub} hud=${hud} miss=${!boss && Number.isFinite(live?.missed) ? live.missed : null} />
          ${fx.kind && fx.kind !== 'enter' ? html`<${CapsuleScene} kind=${fx.kind} />` : null}
        </div>
        <div class="gtop__half gtop__half--r">
          <${LpTower} value=${lp} size="lg" tone=${lowLp ? 'danger' : boss ? 'team' : null} pending=${pending}
            note=${pending > 0 && live?.unite ? t('联防中') : null} tip=${pendingTip(lp, pending, { unite: !!live?.unite, cap, left: live?.left ?? null })} />
        </div>
      </div>
      <i class="gtop__plus gtop__plus--r" aria-hidden="true"></i>
      <span class="gtop__frame gtop__frame--r">
        <${Tooltip} text=${btn.right.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.right.sprite} cls=${cx('enemybtn', btn.right.grey && 'is-grey')} label=${btn.right.label}
            chev=${btn.right.grey ? null : '▶▶'} disabled=${btn.right.grey && !pen} onClick=${onRight} testid="check-enemy" elRef=${btnRightRef} />
        <//>
      </span>
    </div>`}

    <div class="gtop__right">
      ${/* 「本局词条」入口已移到左侧放大镜左边（需求方 2026-11-13），这里不再放。 */''}
      <div class="gtop__clock">
        ${frozenSecs != null
          ? html`<${Countdown} seconds=${frozenSecs} total=${total ?? undefined} size="md" label="PAUSED" />`
          : html`<${Countdown} deadline=${pub?.deadline} total=${total ?? undefined} size="md" />`}
        ${pause && (pause.show || pause.paused) ? html`<${PauseButton} paused=${!!pause.paused} busy=${pause.busy} onToggle=${pause.onToggle} />` : null}
      </div>
      <${OvertimeWarning} ot=${ot} />
      ${/* 工具按钮（设置/玩法说明/全屏/作战统计）从顶栏左侧移到「准备就绪」**上方**（需求方 2026-11-13）。 */''}
      ${tools ? html`<div class="gtop__tools">${tools}</div>` : null}
      ${showReady ? html`<${ReadyToggle} priv=${priv} onToggle=${onReady} busy=${readyBusy} readyCount=${readyCount} total=${playerCount} />` : null}
    </div>
    ${html`<div class="modslot" data-mod-slot="screen.game.hud"></div>`}
  </header>`;
}

/** DP counter shown at the right edge during combat. */
export function DpCounter({ dp }) {
  if (!Number.isFinite(dp)) return null;
  return html`<div class="dpbox" title=${t('部署费用（再部署消耗）')}>
    <${GIcon} name="dp" class="dpbox__icon" /><b class="num">${Math.floor(dp)}</b><${MicroLabel}>COST</${MicroLabel}>
  </div>`;
}

/** Hook: stable callback ref helper. */
export function useLatest(v) {
  const r = useRef(v);
  r.current = v;
  return r;
}

export const TopBar = modComponent('game.hud.topBar', TopBarImpl);
