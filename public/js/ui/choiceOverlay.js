// 机变 draft overlay (research 06 §4.4 / §11.5): family title | description over "倒计时结束后仍未选定将自动分配",
// whose turn ("当前轮到你决策" / name over "正在决策…") with countdown — the pick order as ✓ / ••• on the team panel's
// portraits (spMarks) — and a 3×2 grid (solo: 3 cards) of cards in the official layout (the official 悬赏 / 机密商店 / 战术 screenshots): a
// framed icon at the top-left with the bold name beside it (tags under the name), the effect text across the card under
// both, left-aligned; the tier chip on the icon's corner and the taker's round avatar alone at the top-right (their
// name is its tooltip and part of the card's accessible name; a taken card's name wraps before it). The effect text
// is the official rich text of the item / effect (items.json / effects.json `descRaw` — the detail card's text — while it
// says what the server card's plain `desc` says: cardText), clamped by lines, and it fits the card on phones too (user
// playtest #6 item 6: at 756×366 it used to sit below a large centred icon, clipped away). Picking takes two taps, like
// buying in the shop (user playtest #4 item 2 — extra enemies, items and tactics were picked by a slip of the finger;
// research 09 §5 EventOnFirstClick → EventOnConfirm): the first tap on an available card selects it (it lifts with a
// white frame and a ☑ 确认选择 · 再次点击 strip; the header shows 确认选择), a second tap on the same card — or 确认选择 —
// sends g.choice; a tap on another card moves the selection, a tap elsewhere or Esc drops it. Cards are buttons (Tab /
// Enter work the same way). While the pick is in flight the card shows a "选择中" strip with a sweeping bar (never a
// spinner over its text — user playtest #3 item 9), dropped as soon as the pick shows in m.public (spBusy itself resets
// when the request settles, ≤ 8 s, or the phase moves on). Untimed drafts (solo, a single-human match: sp.untimed) show
// no countdown and say so. The selected card's frame and its ☑ 确认选择 strip are white, as in the event's video (10:16).

import { useCallback, useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, TierChip, Countdown, Button, MicroLabel } from './components.js';
import { Img, RichText, PlayerAvatar, GIcon } from './gameComponents.js';
import { itemIconUrl, enemyIconUrl, uiUrl } from './assetUrls.js';
import { richTextPlain } from './richText.js';
import { fillShowTags, itemShowStart } from './showTags.js';
import { sortedPlayers } from './gameLogic.js';
import { data } from '../data.js';
import { t, tName } from '../../../shared/i18n.js';
import { sentText } from './lang.js';
import { reducedMotion } from './device.js';
import { useNativeUi } from './nativeAutocheUi.js';
// 第 25 轮 · 悬赏界面试点（线上 0.4.3 皮肤层）。
// ⚠ 原生外壳（nativeAutocheUi.js:212 NativeChoiceLayout / :229 NativeChoiceCard）**本轮不接**：
//   它依赖线上 0.4.3 的整套主题链（regulationNativeChoice20261114 → regulationBattleTheme → 音频/媒体/Spine），
//   完整依赖闭包 79 个文件、本地缺 42 个。实测直接接上去 `.native-choice-card` 高度为 0、卡片塌成空白白块
//   （证据：_audit/bounty-after-01.png）。按「能适配就不重构、不显示假数据」的要求，退回本地原本就能正确
//   渲染的 DOM 卡片。要接原生外壳，必须先批准那 42 个文件的依赖闭包。
import { resolveGroupView } from './adapters/bountyAdapter.js';
import { installBountySkin } from './adapters/bountySkin.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

const bare = (t) => String(t || '').replace(/\s+/g, '');

/**
 * A card's effect text: the card's own rich text, else the data's rich text (highlighted numbers, 下场作战, set bonuses,
 * line breaks — the detail card's text) while it says what the server's plain `desc` says, else that plain text (a
 * server-side wording the data does not have wins). The server's texts are Chinese: `rawRich` is the record's Chinese
 * rich text they are compared with, `rich` the same record in the current language (the two are one text in Chinese).
 * @param {{ descRaw?: string, desc?: string }} card @param {string} rich items.json / effects.json descRaw
 * @param {string} [rawRich] its Chinese text (data.lookupRaw)
 */
export function cardText(card, rich, rawRich = rich) {
  if (card.descRaw) return rich && card.descRaw === rawRich ? rich : card.descRaw;
  if (rich && (!card.desc || bare(richTextPlain(rawRich || rich)) === bare(card.desc))) return rich;
  return card.desc || rich || '';
}

/**
 * Resolve an sp card to display fields.
 * @param {any} card normalised card ({ idx, takenBy, effectId?, itemId?, id?, name?, desc?, descRaw?, tier?, team?, enemyKey? })
 * @param {string|null} family 'bounty'|'supply'|'shop'|'tactic'
 */
export function resolveSpCard(card, family) {
  const choices = data.get('choices');
  const byEffect = (list, id) => (Array.isArray(list) && id ? list.find((x) => x && x.effectId === id) : null);
  const effectId = card.effectId || (!card.itemId && typeof card.id === 'string' && data.lookup('effects', card.id) ? card.id : null);
  const eff = effectId ? data.lookup('effects', effectId) : null;
  const itemId = card.itemId || (!effectId && typeof card.id === 'string' && data.lookup('items', card.id) ? card.id : null);
  const item = itemId ? data.lookup('items', itemId) : null;
  const rawRich = (itemId && data.lookupRaw('items', itemId)?.descRaw) || (effectId && data.lookupRaw('effects', effectId)?.descRaw) || '';
  const bounty = byEffect(choices?.cards?.bounty, effectId);
  const tactic = byEffect(choices?.cards?.tactic, effectId);
  const m = data.get('assets');
  const kind = card.kind === 'item' || item ? 'item' : card.kind === 'bounty' || bounty || family === 'bounty' ? 'bounty' : 'tactic';
  const enemyKey = card.enemyKey || bounty?.enemyKey || eff?.params?.enemy_id || null;
  const team = card.team ?? tactic?.team ?? (eff?.decoIconId === 'icon_team_buff');
  let icon = null;
  if (item) icon = itemIconUrl(m, item);
  else if (kind === 'bounty' && enemyKey) icon = enemyIconUrl(m, enemyKey);
  else if ((card.tacticKind || tactic?.kind) === 'terrain') icon = uiUrl(m, 'buffIcon/icon_stage_buff');
  else if ((card.tacticKind || tactic?.kind) === 'enemyDebuff') icon = uiUrl(m, 'buffIcon/icon_enemy_debuff');
  else icon = uiUrl(m, `buffIcon/${team ? 'icon_team_buff' : 'icon_player_buff'}`);
  return {
    kind,
    name: tName(card.name) || item?.name || eff?.name || bounty?.name || tactic?.name || t('机变'),
    desc: fillShowTags(cardText(card, item?.descRaw || eff?.descRaw || '', rawRich) || item?.desc || eff?.desc || bounty?.desc || tactic?.desc || '', null, item ? itemShowStart(item) : null),
    tier: Number.isFinite(card.tier) ? card.tier : item?.tier ?? bounty?.tier ?? null,
    icon,
    team: !!team,
    coin: card.coin ?? bounty?.coin ?? eff?.enemyPrice ?? null,
  };
}

/**
 * Whether a card shows the in-flight pick (g.choice sent, no answer yet): only until the pick lands in m.public — the
 * player's pick is known or the card is taken — so it can never outlive the request's effect.
 * @param {number|null} busyIdx @param {{ idx: number, takenBy?: string|null }} card @param {number|null|undefined} mine
 */
export function pickBusy(busyIdx, card, mine) {
  return busyIdx != null && !!card && busyIdx === card.idx && mine == null && !card.takenBy;
}

/**
 * Whether I may pick a card right now: my turn (solo: always), no pick of mine yet, the card free and no pick in flight.
 * @param {any} sp normalizeSp(...) @param {{ idx: number, takenBy?: string|null, soldOut?: boolean } | null | undefined} card
 * @param {{ myId: string, solo: boolean, busyIdx?: number|null }} o
 */
export function cardPickable(sp, card, { myId, solo, busyIdx = null }) {
  if (!sp || !card) return false;
  // a parallel draft (fork 二.4) has no turn: every player still to act may pick at any time
  const myTurn = solo || sp.parallel || sp.turnPid === myId;
  return myTurn && sp.pickOf.get(myId) == null && !card.takenBy && !card.soldOut && busyIdx == null;
}

/**
 * Whether the 随机分配 vote may be cast right now: the server offers it for THIS draft (`randomOffer`, null in a
 * 悬赏决策 draft and in every official mode with the switches off) and this player has not acted yet. Deliberately NOT
 * gated on the turn: the draft may be untimed, so the vote is the escape hatch that ends it without waiting for the
 * seat that holds the turn (the owner's ruling of 2026-10-12 kept the sequential order AND the vote).
 *
 * The offer comes from the server in every case — 终极模拟's own `spDraft.randomVote` (fork 二.4) and the 四.2 Mod 开关
 * `randomSpVote` 机变随机分配 for any mode both land in `sp.randomOffer`, so nothing here needs to know which asked.
 * @param {any} sp normalizeSp(...) @param {{ myId: string, solo: boolean }} o
 */
export function randomVoteAvailable(sp, { myId } = {}) {
  if (!sp || !Array.isArray(sp.randomOffer) || !sp.randomOffer.includes(sp.family)) return false;
  return sp.pickOf.get(myId) == null && !(sp.randomVotes || []).includes(myId);
}

/**
 * Two-tap step of a card tap (like the shop's first tap → confirm): tapping an available card selects it, tapping the
 * selected card again confirms it. A card that cannot be picked changes nothing.
 * @param {number|null} armed the selected card's idx
 * @param {number} idx the tapped card
 * @param {boolean} pickable cardPickable(...) of the tapped card
 * @returns {{ armed: number|null, pick: number|null }} the new selection and the card to send (g.choice) or null
 */
export function spTap(armed, idx, pickable) {
  if (!pickable || !Number.isInteger(idx)) return { armed, pick: null };
  if (armed === idx) return { armed: null, pick: idx };
  return { armed: idx, pick: null };
}

/**
 * The selected card while it can still be picked (my turn, not taken, nothing in flight), else null — a selection
 * never outlives the state that allowed it.
 * @param {number|null} armed @param {any} sp @param {{ myId: string, solo: boolean, busyIdx?: number|null }} o
 */
export function armedCard(armed, sp, o) {
  if (armed == null || !sp) return null;
  const card = sp.cards.find((c) => c && c.idx === armed);
  return cardPickable(sp, card, o) ? armed : null;
}

/** 原版 card_small_select 动画在 0.317s 内置 btn_certain.m_Interactable=0 以防连点误选。 */
export const CHOICE_ARM_LOCK_MS = 317;

/**
 * 判定预选确认锁是否仍处于防误触窗口内。
 * @param {number} lockedUntil
 * @param {number} [now]
 */
export function isArmConfirmLocked(lockedUntil, now = Date.now()) {
  return Number.isFinite(lockedUntil) && now < lockedUntil;
}

function runWaapi(el, keyframes, options) {
  if (!el || typeof el.animate !== 'function') return null;
  try {
    return el.animate(keyframes, options);
  } catch {
    return null;
  }
}

/**
 * The overlay: keeps the two-tap selection and renders ChoiceView. `onPick(idx)` sends the confirmed card (g.choice).
 * @param {{ pub:any, sp:any, myId:string, solo:boolean, personal?:boolean, onPick:(idx:number)=>void, busyIdx?:number|null, total?:number|null, armLockMs?:number, onCollapseChange?:((collapsed:boolean)=>void)|null }} props
 */
export function ChoiceOverlay(props) {
  const { sp, myId, solo, busyIdx = null, onPick, armLockMs = CHOICE_ARM_LOCK_MS, onCollapseChange = null } = props;
  const m = useNativeUi();
  const [sel, setSel] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [armLocked, setArmLocked] = useState(false);
  useEffect(() => { onCollapseChange?.(collapsed); }, [collapsed, onCollapseChange]);
  useEffect(() => () => { onCollapseChange?.(false); }, [onCollapseChange]);

  const armLockUntilRef = useRef(0);
  const armTimerRef = useRef(0);
  const prevArmedRef = useRef(null);
  const prevCollapsedRef = useRef(false);
  const cardRefs = useRef(new Map());
  const cardAnimsRef = useRef(new Map());
  const bgRef = useRef(null);
  const panelRef = useRef(null);
  const headRef = useRef(null);
  const gridRef = useRef(null);
  const hiddenBarRef = useRef(null);
  const closeBtnRef = useRef(null);

  const draftKey = sp ? `${sp.family || ''}:${sp.round ?? ''}:${sp.id ?? ''}:${sp.cards?.length ?? 0}` : '';
  const myTurn = !!(sp && (solo || sp.parallel || sp.turnPid === myId));
  const prevMyTurnRef = useRef(myTurn);

  // 悬赏皮肤层：挂载时注入一次（幂等，只在悬赏浮层真正出现时才发生，不影响其他页面）。
  useEffect(() => { installBountySkin(); }, []);
  useEffect(() => () => {
    clearTimeout(armTimerRef.current);
    for (const list of cardAnimsRef.current.values()) {
      for (const a of list || []) {
        try { a?.cancel(); } catch { /* ignore */ }
      }
    }
    cardAnimsRef.current.clear();
  }, []);

  // 新一轮机变或多人轮到当前玩家决策时自动恢复展开。
  useEffect(() => {
    setCollapsed(false);
    prevCollapsedRef.current = false;
  }, [draftKey]);

  useEffect(() => {
    if (myTurn && !prevMyTurnRef.current) setCollapsed(false);
    prevMyTurnRef.current = myTurn;
  }, [myTurn]);

  const armed = armedCard(sel, sp, { myId, solo, busyIdx });
  // a selection whose card cannot be picked any more (taken, the turn moved on, a pick in flight) is dropped
  useEffect(() => { if (sel != null && armed == null) setSel(null); }, [sel, armed]);
  useEffect(() => {
    if (armed == null) {
      armLockUntilRef.current = 0;
      clearTimeout(armTimerRef.current);
      setArmLocked(false);
    }
  }, [armed]);

  useEffect(() => {
    if (armed == null) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setSel(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [armed]);

  // special_stage_in 入场动画（67ms 背景 + 200ms 标题 + 433ms 卡片上滑入场）。
  useEffect(() => {
    if (!sp || collapsed || reducedMotion()) return undefined;
    const anims = [
      runWaapi(bgRef.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 67, fill: 'forwards' }),
      runWaapi(headRef.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'forwards' }),
      runWaapi(gridRef.current, [
        { opacity: 0, transform: 'translateY(100px)' },
        { opacity: 1, transform: 'translateY(21.6px)', offset: 133 / 433 },
        { opacity: 1, transform: 'translateY(0px)', offset: 1 },
      ], { duration: 433, easing: 'linear', fill: 'forwards' }),
    ];
    return () => {
      for (const a of anims) {
        try { a?.cancel(); } catch { /* ignore */ }
      }
    };
  }, [draftKey]);

  // special_stage_hide / special_stage_show 收起与展开动画。
  useEffect(() => {
    const prev = prevCollapsedRef.current;
    prevCollapsedRef.current = collapsed;
    if (!sp || prev === collapsed || reducedMotion()) return undefined;
    const anims = collapsed
      ? [
          runWaapi(bgRef.current, [{ opacity: 1 }, { opacity: 0 }], { duration: 167, fill: 'forwards' }),
          runWaapi(panelRef.current, [{ opacity: 1 }, { opacity: 0 }], { duration: 167, fill: 'forwards' }),
          runWaapi(gridRef.current, [{ transform: 'translateY(0px)' }, { transform: 'translateY(80px)' }], { duration: 167, fill: 'forwards' }),
          runWaapi(hiddenBarRef.current, [
            { opacity: 0, transform: 'translateY(35.2px)' },
            { opacity: 1, transform: 'translateY(5.5px)', offset: 167 / 333 },
            { opacity: 1, transform: 'translateY(0px)', offset: 1 },
          ], { duration: 333, easing: 'linear', fill: 'forwards' }),
        ]
      : [
          runWaapi(hiddenBarRef.current, [{ opacity: 1 }, { opacity: 0 }], { duration: 83, fill: 'forwards' }),
          runWaapi(bgRef.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 67, fill: 'forwards' }),
          runWaapi(panelRef.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 67, fill: 'forwards' }),
          runWaapi(headRef.current, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'forwards' }),
          runWaapi(gridRef.current, [
            { opacity: 0, transform: 'translateY(100px)' },
            { opacity: 1, transform: 'translateY(21.6px)', offset: 133 / 433 },
            { opacity: 1, transform: 'translateY(0px)', offset: 1 },
          ], { duration: 433, easing: 'linear', fill: 'forwards' }),
        ];
    return () => {
      for (const a of anims) {
        try { a?.cancel(); } catch { /* ignore */ }
      }
    };
  }, [collapsed]);

  // card_small_select / card_small_unselect 预选上抬、光晕与回落切换动画。
  useEffect(() => {
    const prevArmed = prevArmedRef.current;
    prevArmedRef.current = armed;
    if (prevArmed === armed) return undefined;

    const cancelCardAnims = (idx) => {
      const list = cardAnimsRef.current.get(idx);
      if (!list) return;
      for (const a of list) {
        try { a?.cancel(); } catch { /* ignore */ }
      }
      cardAnimsRef.current.delete(idx);
    };

    if (prevArmed != null) {
      cancelCardAnims(prevArmed);
      if (!reducedMotion()) {
        const prevEl = cardRefs.current.get(prevArmed);
        const a = runWaapi(prevEl, [
          { transform: 'translateY(-21px)' },
          { transform: 'translateY(-3px)', offset: 67 / 167 },
          { transform: 'translateY(0px)', offset: 1 },
        ], { duration: 167, easing: 'linear', fill: 'none' });
        if (a) cardAnimsRef.current.set(prevArmed, [a]);
      }
    }

    if (armed != null && !reducedMotion()) {
      cancelCardAnims(armed);
      const curEl = cardRefs.current.get(armed);
      if (curEl) {
        const glowEl = curEl.querySelector?.('.spcard__glow') || null;
        const confirmEl = curEl.querySelector?.('.spcard__confirm') || null;
        const list = [
          runWaapi(curEl, [
            { transform: 'translateY(0px)' },
            { transform: 'translateY(-16.46px)', offset: 67 / 333 },
            { transform: 'translateY(-21px)', offset: 1 },
          ], { duration: 333, easing: 'linear', fill: 'forwards' }),
          runWaapi(glowEl, [{ opacity: 0 }, { opacity: 0.3 }], { duration: 100, fill: 'forwards' }),
          runWaapi(confirmEl, [
            { opacity: 0, transform: 'translateY(-18px)' },
            { opacity: 1, transform: 'translateY(-3.89px)', offset: 67 / 333 },
            { opacity: 1, transform: 'translateY(0px)', offset: 1 },
          ], { duration: 333, easing: 'linear', fill: 'forwards' }),
        ].filter(Boolean);
        cardAnimsRef.current.set(armed, list);
      }
    }
    return undefined;
  }, [armed]);

  const bindCard = useCallback((idx) => (el) => {
    if (el) cardRefs.current.set(idx, el);
    else cardRefs.current.delete(idx);
  }, []);

  const refs = useMemoRefs(bgRef, panelRef, headRef, gridRef, hiddenBarRef, closeBtnRef, bindCard);

  if (!sp) return null;
  const tap = (idx) => {
    if (armed != null && idx === armed && isArmConfirmLocked(armLockUntilRef.current, Date.now())) {
      return;
    }
    const card = sp.cards.find((c) => c && c.idx === idx);
    const r = spTap(armed, idx, cardPickable(sp, card, { myId, solo, busyIdx }));
    if (r.armed != null && r.armed !== armed) {
      const dur = Math.max(0, Number(armLockMs) || 0);
      if (dur > 0) {
        armLockUntilRef.current = Date.now() + dur;
        setArmLocked(true);
        clearTimeout(armTimerRef.current);
        armTimerRef.current = setTimeout(() => setArmLocked(false), dur);
      } else {
        armLockUntilRef.current = 0;
        setArmLocked(false);
      }
    }
    setSel(r.armed);
    if (r.pick != null) onPick(r.pick);
  };
  const collapseSprites = m?.sprites ? {
    close: m.sprites.hide_ui_1177687545222236514?.url || null,
    open: m.sprites['btn_open_arrow_-6094718058416966277']?.url || null,
  } : null;

  return html`<${ChoiceView} ...${props} armed=${armed} armLocked=${armLocked}
    collapsed=${collapsed} onToggleCollapse=${setCollapsed}
    refs=${refs} collapseSprites=${collapseSprites}
    onTap=${tap}
    onConfirm=${() => { if (armed != null) tap(armed); }} onDisarm=${() => setSel(null)}
    onRandom=${props.onRandom || null} />`;
}

function useMemoRefs(bgRef, panelRef, headRef, gridRef, hiddenBarRef, closeBtnRef, bindCard) {
  const ref = useRef(null);
  if (!ref.current) {
    ref.current = { bgRef, panelRef, headRef, gridRef, hiddenBarRef, closeBtnRef, bindCard };
  } else {
    ref.current.bindCard = bindCard;
  }
  return ref.current;
}

/**
 * The pick order as the team panel shows it during a shared draft (the official 悬赏决策: ✓ beside who has picked, •••
 * beside who is deciding): playerId → 'done' | 'turn'. Empty for solo and personal picks.
 * @param {any} sp normalizeSp(...) @param {{ solo: boolean }} o
 * @returns {Map<string, 'done'|'turn'>}
 */
export function spMarks(sp, { solo }) {
  const out = new Map();
  if (!sp || solo || !Array.isArray(sp.order)) return out;
  for (const pid of sp.order) {
    if (sp.pickOf.has(pid)) out.set(pid, 'done');
    else if (sp.turnPid === pid) out.set(pid, 'turn');
  }
  return out;
}

/**
 * The overlay's view (pure: no hooks — test/ui renders it as a function).
 * @param {{ pub:any, sp:any, myId:string, solo:boolean, personal?:boolean, busyIdx?:number|null, total?:number|null, armed?:number|null,
 *   onTap?:(idx:number)=>void, onConfirm?:()=>void, onDisarm?:()=>void, onRandom?:(()=>void)|null,
 *   collapsed?:boolean, onToggleCollapse?:((next:boolean)=>void)|null, armLocked?:boolean, refs?:any, collapseSprites?:any }} props
 */
export function ChoiceView({ pub, sp, myId, solo, personal = false, busyIdx = null, total = null, armed = null, onTap = () => {}, onConfirm = () => {}, onDisarm = () => {}, onRandom = null, collapsed = false, onToggleCollapse = null, armLocked = false, refs = null, collapseSprites = null }) {
  if (!sp) return null;
  // 我据以渲染的那一份：本地无分队语义 ⇒ 恒等 sp（见 adapters/bountyAdapter.js）。
  // 统一走 resolveGroupView 而不直接读 sp.groups：将来本地若补分队，这里不用改。
  const view = resolveGroupView(sp);
  const fam = data.get('choices')?.families?.[sp.family] || null;
  const rawFam = data.getRaw('choices')?.families?.[sp.family] || null;
  const players = new Map(sortedPlayers(pub).map((p) => [p.playerId, p]));
  const myTurn = solo || sp.parallel || sp.turnPid === myId;
  const mine = sp.pickOf.get(myId);
  const turnName = players.get(sp.turnPid)?.name || t('队友');
  // fork 二.4: the random-allocation vote. `canVote` needs the server's per-draft offer (`sp.randomOffer`) AND a handler,
  // so the button never renders in an official mode or in a 悬赏决策 draft; `votesNeeded` is the half-of-alive threshold.
  // Keyed on `randomOffer`, never on `parallel`: the fork's draft keeps the sequential order (the owner's report of
  // 2026-10-12) and the vote is still offered to every player who has not acted yet.
  const voteOffered = !!sp.randomOffer && sp.randomOffer.includes(sp.family);
  const canVote = !!onRandom && randomVoteAvailable(sp, { myId });
  const votes = (sp.randomVotes || []).length;
  const aliveCount = (Array.isArray(pub?.players) ? pub.players : []).filter((p) => p && p.alive !== false).length;
  const votesNeeded = Math.max(1, Math.ceil(aliveCount / 2));
  const special = /_s$/.test(String(sp.family || ''));
  const timed = personal ? pub?.deadline > 0 : !solo && !sp.untimed;
  // ⚠ 决策顺序**不在浮层里画**：本地原设计把它放在队伍面板上（teamPanel.js 的 team__spmark
  //   is-done / is-turn，由 game.js 传 spMarks=spMarks(sp,{solo})），test/ui/sp-draft-look.test.js:61
  //   明写「the order lives on the team panel」。曾经试过在浮层里补一条 .spov__order，属重复实现，已撤回。
  // a press anywhere but a card or the confirm button drops the selection
  const onDown = (e) => {
    if (armed == null) return;
    const t = e.target;
    if (t && typeof t.closest === 'function' && (t.closest('.spcard, .spov__confirm') || t.closest('.spov__collapse, .spov__hidden-bar'))) return;
    onDisarm();
  };
  // the official header (the event's 悬赏决策, video 9:59): 「悬赏决策 |」 with the description and the timing line stacked
  // beside the bar; on the right the player deciding (name over 正在决策…, an hourglass) or 当前轮到你决策, then the
  // countdown. The pick order lives on the team panel (✓ / ••• on the portraits, ui/teamPanel.js spMarks).
  return html`<div class=${cx('spov', armed != null && 'has-armed', personal && 'spov--personal', collapsed && 'is-collapsed')} role="dialog" aria-label=${personal ? t('教鞭选择') : t('机变阶段')} onPointerDown=${onDown}>
    <div class="spov__bg" ref=${refs?.bgRef} aria-hidden="true"></div>
    <div class="spov__veil" aria-hidden="true"></div>
    <div class="spov__inner" ref=${refs?.panelRef}>
      <header class="spov__head" ref=${refs?.headRef}>
        <div class="spov__titles">
          <i class="spov__deco" aria-hidden="true"></i>
          <h2 class=${cx('spov__title', special && 'is-special')}><span class="spov__name">${sentText(sp.name, rawFam?.name, fam?.name) || fam?.name || t('机变')}</span><span class="spov__bar">|</span><span class="spov__desc"><${RichText} text=${sentText(sp.desc, rawFam?.desc, fam?.desc) || fam?.desc || t('选择一项')} /></span></h2>
          <p class="spov__sub">${timed ? (personal ? t('休整期结束时未选择将自动选定') : t('倒计时结束后仍未选定将自动分配')) : t('选择一项（无时间限制）')}${mine == null && myTurn ? t(' · 点击卡牌选中，再次点击确认') : ''}</p>
        </div>
        <div class="spov__turn">
          ${personal ? html`<span class="spov__turntxt is-mine">${t('从候选中选择一项战术特训')}</span>`
            : mine != null ? html`<span class="spov__turntxt is-done"><${Icon} name="check" />${t('已完成选择')}</span>`
            : (sp.randomVotes || []).includes(myId) ? html`<span class="spov__turntxt is-done"><${Icon} name="check" />${t('已投票：随机分配')}</span>`
            : sp.parallel ? html`<span class="spov__turntxt">${t('等待其他博士决策…')}<${Icon} name="hourglass" /></span>`
            : myTurn ? html`<span class="spov__turntxt is-mine">${t('当前轮到你决策')}</span>`
            : html`<span class="spov__turntxt is-other"><span class="spov__tw"><b>${turnName}</b><small>${t('正在决策…')}</small></span><${Icon} name="hourglass" /></span>`}
          ${voteOffered ? html`<span class="spov__votes num" title=${t('达到半数票后由系统随机分配（覆盖个人选择）')}>${t('随机票')} <b class="num">${votes}</b>/${votesNeeded}</span>` : null}
          ${canVote ? html`<${Button} variant="secondary" size="lg" icon="dots" class="spov__random" data-testid="sp-random"
              title=${t('投票给「随机分配」：达到半数票后由系统把卡牌随机发放给每名博士（覆盖个人选择）')} onClick=${onRandom}>${t('随机分配')}<//>` : null}
          ${timed ? html`<${Countdown} deadline=${pub?.deadline} total=${total ?? undefined} size="md" />` : null}
        </div>
      </header>
      <div class=${cx('spov__grid', view.cards.length <= 3 && 'spov__grid--3')} ref=${refs?.gridRef}>
        ${view.cards.map((card) => {
          const r = resolveSpCard(card, sp.family);
          const taker = card.takenBy ? players.get(card.takenBy) : null;
          const can = cardPickable(sp, card, { myId, solo, busyIdx });
          const busy = pickBusy(busyIdx, card, mine);
          const isArmed = can && armed === card.idx;
          const takerName = taker ? (card.takenBy === myId ? t('你') : taker.name) : null;
          const legacy = html`<button key=${card.idx} ref=${refs?.bindCard?.(card.idx)} type="button" class=${cx('spcard', `spcard--${r.kind}`, (card.takenBy || card.soldOut) && 'is-taken', card.takenBy === myId && 'is-mine', can && 'is-pickable', isArmed && 'is-armed', isArmed && armLocked && 'is-arm-locked', busy && 'is-busy')}
              aria-busy=${busy ? 'true' : undefined} aria-pressed=${can ? String(isArmed) : undefined} disabled=${!can} onClick=${() => can && onTap(card.idx)}
              aria-label=${isArmed ? t('{name}，已选中，再次点击确认', { name: r.name }) : takerName ? t('{name}，{takerName}已选择', { name: r.name, takerName }) : r.name} title=${`${r.name}\n${richTextPlain(r.desc)}`}>
            <span class="spcard__glow" aria-hidden="true"></span>
            <span class="spcard__head">
              <span class="spcard__icon"><${Img} src=${r.icon} fallback=${html`<${GIcon} name=${r.kind === 'bounty' ? 'target' : 'bolt'} />`} /></span>
              <span class="spcard__title">
                <b class="spcard__name">${r.name}</b>
                ${r.team || (r.kind === 'bounty' && r.coin) ? html`<span class="spcard__tags">
                  ${r.team ? html`<span class="spcard__tag spcard__tag--team">${t('全队获得')}</span>` : null}
                  ${r.kind === 'bounty' && r.coin ? html`<span class="spcard__tag spcard__tag--coin">${t('赏金 {coin}', { coin: r.coin })}</span>` : null}
                </span>` : null}
              </span>
            </span>
            <${RichText} text=${r.desc} class="spcard__desc" />
            ${card.soldOut && !taker ? html`<span class="spcard__busy" role="status">${t('库存不足')}</span>` : null}
            ${r.tier ? html`<${TierChip} tier=${r.tier} size="md" class="spcard__tier" />` : null}
            ${taker ? html`<span class="spcard__taker" title=${t('{name} 已选择', { name: taker.name })}><${PlayerAvatar} player=${taker} size="sm" /></span>` : null}
            ${isArmed ? html`<span class="spcard__confirm" role="status"><span class="spcard__cbox"><${Icon} name="check" /></span><b>${t('确认选择')}</b></span>` : null}
            ${busy ? html`<span class="spcard__busy" role="status">${t('选择中')}</span>` : null}
          </button>`;
          // 原生外壳（NativeChoiceCard）**本轮不接**：本地缺少线上 0.4.3 的整套主题链
          // （regulationNativeChoice20261114 → regulationBattleTheme → 音频/媒体/Spine，闭包 42 个文件本地都没有），
          // 实测 `.native-choice-card` 高度为 0、卡片塌成空白白块（见 _audit/bounty-after-01.png）。
          // 按用户要求「能适配就不重构、不显示假数据」：这里保留本地原本就能正确渲染的 DOM 卡片，
          // 不用塌掉的原生外壳顶替。外壳要接，必须先批准那 42 个文件的依赖闭包。
          return legacy;
        })}
      </div>
    </div>
    ${onToggleCollapse ? html`<button
      type="button"
      ref=${refs?.closeBtnRef}
      class=${cx('spov__collapse', collapsed && 'is-collapsed')}
      data-testid="sp-collapse"
      aria-expanded=${!collapsed}
      aria-label=${collapsed ? t('展开决策面板') : t('收起查看战局')}
      title=${collapsed ? t('展开决策面板') : t('收起查看战局')}
      onPointerDown=${(e) => e.stopPropagation()}
      onClick=${(e) => { e.stopPropagation(); onToggleCollapse(!collapsed); }}
    >
      <span class="spov__collapse-face spov__collapse-face--close" aria-hidden=${collapsed ? 'true' : undefined}>
        <img class="spov__collapse-art" src=${collapseSprites?.close || '/assets/ui/effectChoose/btn_close.png'} alt="" />
        <span class="spov__collapse-label">${t('收起')}</span>
      </span>
      <span class="spov__collapse-face spov__collapse-face--show" aria-hidden=${collapsed ? undefined : 'true'}>
        <img class="spov__collapse-art" src=${collapseSprites?.open || '/assets/ui/effectChoose/btn_open.png'} alt="" />
        <span class="spov__collapse-label">${t('展开')}</span>
      </span>
    </button>` : null}
    ${(onToggleCollapse || collapsed) ? html`<div
      ref=${refs?.hiddenBarRef}
      class=${cx('spov__hidden-bar', collapsed && 'is-visible')}
      data-testid="sp-hidden-bar"
      aria-hidden=${collapsed ? undefined : 'true'}
    >
      <span class="spov__hidden-title">${sentText(sp.name, rawFam?.name, fam?.name) || fam?.name || t('机变')}</span>
      <span class="spov__hidden-status">${mine != null ? t('已完成选择') : myTurn ? t('当前轮到你决策') : t('{name}正在决策…', { name: turnName })}</span>
      ${timed ? html`<${Countdown} deadline=${pub?.deadline} total=${total ?? undefined} size="sm" />` : null}
      ${onToggleCollapse ? html`<button type="button" class="spov__hidden-btn" onClick=${(e) => { e.stopPropagation(); onToggleCollapse(false); }}>${t('展开选择')}</button>` : null}
    </div>` : null}
  </div>`;
}
