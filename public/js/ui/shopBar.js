// Bottom shop bar (research 06 §11.2 / D3): LEVEL card (upgrade price hex, 升级), 3–5 operator cards
// (tier chip, price hex with discount/markup colours, portrait, bonds — a bond the mode never activates struck through,
// 本局禁用 — class, frozen overlay, sold state,
// merge progress), the item card, the funds card with ✕ 收起; above it 剩余可放置角色, 冻结/解冻 and 刷新.
// Buying and upgrading take two taps (research 09 §5 / §6.5, official `EventOnFirstClick` → `EventOnConfirm` /
// `EventOnUpgrade`): the first tap selects a card — it lifts and enlarges, its detail opens and it shows 确认购买
// (无法购买 + the reason when it cannot be bought) — and a second tap on the same card buys it; the LEVEL card's first
// tap arms 确认升级 and the second upgrades (已满级 at level 6). A tap anywhere else, a shop change or the end of the
// editable phase disarms. A tap anywhere on a card is the card's tap — its 确认购买 strip included (it takes no
// pointer): there is no ⓘ corner (the official cards have none; user playtest #6 item 10 — on phones its invisible
// 44 px touch area covered the card's bottom-right quarter, half the strip, and a second tap there only re-opened the
// detail); a card that cannot be bought right now (the bar is not editable: ready, round start) opens its detail. The
// D / R / F keys stay one-press shortcuts — a 刷新 whose request is still on the wire dims the button and swallows
// further taps and the R key until the reply lands (GitHub #501; the single-flight lives in ui/gameActions.js
// onRefreshBusy, ui/shopBar.js only draws it). There is no drag-to-sell zone: selling is the 出售 +N button of a tapped
// unit's underframe (ui/underframe.js). After a promotion the shop's cards — operators and the equipment slot alike
// (GitHub #617) — are replaced by the 晋升奖励 cards (3 free operators, pick 1 — also two taps) until picked or put off
// (稍后 → the normal shop again + rewardOverlay.js pill);
// a special refresh (凯瑟琳 定向投放's 3 items, 娜仁图亚, 寻呼模块, 信标, 松果) takes the same place under its own name, an
// item slot drawn as an item card (player report #6 after 0.1.0).
// Every operator card shows the skill it will fight with — the player's 干员调配 loadout (m.private.loadout, DESIGN
// §16): the skill icon above the name, mint-framed with 已调配 in its title when it is not the default skill (and the
// module type of an elite card, with its official type icon when the local-client art has it). A chess the player does
// not own (0.2.0 补位, m.private.standIns) shows its stand-in — portrait, name, class and its backup skill, the one that
// fights — with the chess's bonds, tier and price and a small ice 「替补」 mark (the owner's recall of the official mode,
// 2026-10-06; the replaced operator's name is in the mark's title and on the detail card the first tap opens). A 自选
// piece (0.2.0, m.private.diy — a DIY slot the player filled, only ever in its own shop) shows the operator — name,
// portrait, class, the bonds of its factions, the pick's skill and module — with a mint 「自选」 badge.

import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { paintFrost } from './frostOverlay.js';
import { html, Icon, TierChip, Tooltip, MicroLabel } from './components.js';
import { OperatorImage, Img, BondGlyph, GIcon, RichText } from './gameComponents.js';
import { priceTone, mergeProgress, mergeTarget, shopBlockReason, chessLoadout, offerHeader, briefingBondTip, ownStandIn, standInLoadout, standInLabel, standInTip, standInForText, ownDiyRecord, diyGetter } from './gameLogic.js';
import { itemIconUrl, profIconUrl, profGlyphUrl, subProfIconUrl, uiUrl, skillIconUrl, skillRecordIconUrl, moduleTypeIconUrl } from './assetUrls.js';
import { toLogicalRect } from './viewportScale.js';
import { NativeShopPrice, NativeShopCardBackground, NativeShopUpgrade, NativeShopFunds, NativeShopFoldedFrame, NativeShopEmpty, NativeBottomTipsBg, NativeShopBondItem } from './nativeAutocheUi.js';
import { observeBattleShop } from './battleShopLayout.js';
import { data, localAsset } from '../data.js';
import { ProcurementAssistant } from './shopPresentation.js';
import { ShopSellZone } from './dynamicUi/ShopSellZone.js';
import { portraitUrlOf, currentAppearanceLookup } from './portraitChain.js';
import { hotkeyLabelOf } from './settings.js';
import { t } from '../../../shared/i18n.js';
import { modComponent } from './modComponents.js';

const artwork = (url) => url ? `url(${JSON.stringify(url)})` : undefined;
/** The eight main classes: black glyphs on transparency, inverted to white ink by the shop's own CSS. */
const CLASS_GLYPH = Object.freeze({
  PIONEER: '/assets/prof/class/pioneer.png', WARRIOR: '/assets/prof/class/warrior.png',
  TANK: '/assets/prof/class/tank.png', SNIPER: '/assets/prof/class/sniper.png',
  CASTER: '/assets/prof/class/caster.png', MEDIC: '/assets/prof/class/medic.png',
  SUPPORT: '/assets/prof/class/support.png', SPECIAL: '/assets/prof/class/special.png',
});
const cx = (...p) => p.flat().filter(Boolean).join(' ');

function PriceHex({ slot, free, poor = false }) {
  const tone = priceTone(slot);
  const price = Number(slot?.price) || 0;
  if (free || price === 0) return html`<span class="scard__free">FREE</span>`;
  // the original img_bg_price_not_enough rig: grey while the funds don't cover it
  return html`<${NativeShopPrice} value=${price} poor=${poor} tone=${tone} class=${cx('scard__price', poor && 'is-poor')}
    title=${poor ? t('资金不足') : tone === 'discount' ? t('折扣价（原价 {basePrice}）', { basePrice: slot.basePrice }) : tone === 'premium' ? t('加价（原价 {basePrice}）', { basePrice: slot.basePrice }) : t('价格')} />`;
}

/** Data lookups (merge progress / target, the loadout; shopBlockReason ignores them — a full hand refuses every purchase). */
const LOOKUPS = { getChess: (id) => data.lookup('chess', id), getItem: (id) => data.lookup('items', id) };

/**
 * Where a merge-completing buy sends the elite (DESIGN §20.11), null when the card completes no merge: the 可晋升 tag's
 * title, and a line of the detail card the first tap opens — a touch screen never shows a title (QA 6b).
 */
export function mergeHint(priv, chessId) {
  const prog = mergeProgress(priv, chessId, LOOKUPS.getChess);
  if (!(prog.copies > 0 && prog.copies + 1 >= prog.need)) return null;
  return mergeTarget(priv, chessId, LOOKUPS.getChess) ? t('精锐干员将出现在作战区原位置') : t('精锐干员将进入整备区');
}

/**
 * Whether a shop card shows its frost: its own slot's `frozen` (m.private shop.slots[i].frozen) — the 冻结 toggle copies onto
 * every unsold slot, and 梓兰's 猎头顾问 freezes ONE copied card with every active refresh while the toggle stays off
 * (GitHub #354: the bar drew only the toggle, so the frozen card showed no frost) — or the toggle itself (a frame without
 * per-slot flags). The 冻结 button and the bar's frame keep following the toggle alone.
 */
export const slotFrozen = (slot, toggle = false) => !!slot?.frozen || !!toggle;

/** The armed (first-tapped) card's confirm strip: 确认购买 / 确认选择, or 无法购买 + why. */
function ArmedTag({ reason, free }) {
  if (reason) return html`<span class="scard__confirm is-no" role="status"><b>${t('无法购买')}</b><small>${reason}</small></span>`;
  return html`<span class="scard__confirm" role="status"><b>${free ? t('确认选择') : t('确认购买')}</b><small>${t('再次点击')}</small></span>`;
}

/**
 * Operator card (shop and merge reward). `armed`: first tap done (second tap = `onBuy(idx)`).
 * @param {{ slot:any, idx:number, priv:any, frozen?:boolean, reason?:string|null, free?:boolean, armed?:boolean,
 *   onTap?:(idx:number)=>void, onBuy:Function, onDetail:Function }} props
 */
function ChessCardImpl({ slot, idx, priv, frozen = false, reason = null, free = false, armed = false, onTap = null, onBuy, onDetail, offBonds = null }) {
  const c0 = data.lookup('chess', slot.id);
  // 0.2.0 自选编队: a DIY slot the player filled is its operator (shared/diy.js, the pick of m.private.diy)
  const diyData = { chess: data.get('chess'), backups: data.get('backups') };
  const dr = c0 ? ownDiyRecord(c0, priv, diyData) : null;
  // 0.2.0 补位: the player's not-owned chess shows its stand-in (art, name, class, its backup skill); the composed record
  // keeps the chess's identity — tier, bonds, price (a DIY slot is never droppable: one or the other)
  const si = c0 && !dr ? ownStandIn(c0, priv, data.get('backups')) : null;
  const c = dr || si || c0;
  const m = data.get('assets');
  const tier = c?.tier ?? 1;
  const prog = mergeProgress(priv, slot.id, (id) => data.lookup('chess', id));
  const hint = mergeHint(priv, slot.id);
  const willMerge = !!hint;
  const bonds = Array.isArray(c?.bonds) ? c.bonds : [];
  const artUrl = c ? portraitUrlOf(m, c, { lookup: currentAppearanceLookup() }) : null;
  const disabled = !!reason;
  const lo = si ? standInLoadout(si, LOOKUPS.getChess, data.get('backups')) : c ? chessLoadout(c, priv?.loadout, dr ? diyGetter(LOOKUPS.getChess, priv, diyData) : LOOKUPS.getChess, { ops: priv?.ops ?? null, effects: data.get('effects') }) : null;
  const tap = () => { if (onTap) onTap(idx); else if (!disabled) onBuy(idx); else onDetail(slot.id, 'chess', hint); };
  const name = `${c?.name || t('干员')}${si ? t('（{note}）', { note: standInForText(c0.name) }) : ''}`;
  const frameLv = tier >= 6 ? 3 : (tier === 5 || c?.isGolden) ? 2 : 1;
  const card = html`<button type="button" class=${cx('scard', `scard--t${tier}`, frozen && 'is-frozen', disabled && 'is-disabled', willMerge && 'is-merge', armed && 'is-armed', si && 'is-standin')}
      style=${{'--native-card-frame': artwork(`/assets/ui/shopCard/frame_lv${frameLv}.png`)}} data-shop-tier=${tier}
      data-shop-slot=${free ? undefined : idx} aria-keyshortcuts=${free ? undefined : hotkeyLabelOf('buy')}
      title=${free || reason ? undefined : t('购买鼠标指向的商品 · {key}', { key: hotkeyLabelOf('buy') })}
      onClick=${tap} onContextMenu=${(e) => { e.preventDefault(); onDetail(slot.id, 'chess', hint); }}
      aria-label=${`${t('{name}，价格 {price}', { name, price: slot.price })}${armed ? (disabled ? t('，无法购买') : t('，再次点击确认')) : ''}`} aria-pressed=${onTap ? String(!!armed) : undefined}>
    <span class="scard__bg" aria-hidden="true"></span>
    <${NativeShopCardBackground} item=${false} promotable=${willMerge} />
    <span class="scard__native-frame" aria-hidden="true"></span>
    <span class="scard__water" aria-hidden="true">${bonds[0] ? html`<${BondGlyph} bondId=${bonds[0]} />` : null}</span>
    <span class="scard__portrait-window"><${OperatorImage} m=${m} chess=${c} portrait ownerId=${priv?.playerId} class="scard__art scard__art--opinfo" /><${PortraitGlow} art=${artUrl} /></span>
    <span class="scard__top">
      <${TierChip} tier=${tier} size="md" />
      <${PriceHex} slot=${slot} free=${free} poor=${reason === t('资金不足')} />
      ${prog.copies > 0 ? html`<span class="scard__pips" title=${t('已拥有 {copies}/{need}', { copies: prog.copies, need: prog.need })}>
        ${Array.from({ length: prog.need }, (_, i) => html`<i key=${i} class=${i < prog.copies ? 'on' : ''}></i>`)}
      </span>` : null}
    </span>
    ${si ? html`<span class="scard__standin" data-standin=${si.charId} data-for=${c0.chessId} title=${standInTip(si, c0.name)}>${standInLabel(si)}</span>` : null}
    ${dr ? html`<span class="scard__diy" data-diy=${dr.charId} title=${t('自选编队：{name}（只在你的商店出现）', { name: dr.name })}>${t('自选')}</span>` : null}
    <span class="scard__body">
      ${lo?.skill ? html`<${SkillBadge} chess=${c} lo=${lo} standIn=${!!si} />` : null}
      <span class="scard__identity">
        ${(() => {
          // The eight main classes, from the 2026-11-24 reference set (transparent black glyphs, inverted to
          // white ink in CSS). It sits in the name bar's own icon gutter, exactly where `.scard__name`'s
          // `padding-left` reserves room — so it is the bar's *sibling*, not its child: the bar itself must keep
          // carrying nothing but the name string (test/ui/diy-ui.test.js:390 and test/ui/standin-ui.test.js:259
          // read `.scard__name`'s children as the operator name).
          const art = CLASS_GLYPH[String(c?.profession || '').toUpperCase()];
          return art ? html`<${Img} src=${art} class="scard__prof" fallback=${null} />` : null;
        })()}
        <span class="scard__name">${c?.name || slot.id}</span>
      </span>
      <span class="scard__bonds">
        ${bonds.slice(0, 3).map((b) => {
          const name = data.lookup('bonds', b)?.name || b;
          const off = !!(offBonds && offBonds.has(b)); // a bond this mode never activates (gameLogic modeOffBonds)
          return html`<span key=${b} class=${cx('scard__bond', off && 'is-off')} title=${off ? briefingBondTip(name, 'off') : undefined}><${NativeShopBondItem} icon=${html`<${BondGlyph} bondId=${b} />`} name=${name} off=${off} /></span>`;
        })}
      </span>

    </span>
    ${willMerge ? html`<span class="scard__mergetag" title=${hint}>${t('可晋升')}</span>` : null}
    ${frozen ? html`<span class="scard__ice" aria-hidden="true"><${Icon} name="snow" /></span>` : null}
    ${armed ? html`<${ArmedTag} reason=${reason} free=${free} />` : null}
    ${html`<div class="modslot" data-mod-slot="screen.game.shopCard" data-mod-slot-key=${String(slot.id)}></div>`}
  </button>`;
  return reason && reason !== t('已售出') && !armed ? html`<${Tooltip} text=${reason} block=${true} class="scard-wrap">${card}<//>` : card;
}

/**
 * 立绘羽化的模糊底衬（第 72 轮，用户要求对照原版商店卡片的「轮廓羽化 + 高斯模糊渐隐」）。
 *
 * ★ 为什么不能直接用解析链的 URL：
 *   卡片的立绘有两条来源 ——
 *     ① ShopPortrait 命中时会用「原生裁切立绘」（shop-portraits-20261029 的 .webp，构图已按卡框裁好）；
 *     ② 未命中才回落到 OperatorImage 的解析链原图。
 *   柔光层若固定用 ② 的原图，而画面上显示的是 ① 的裁切图，两层构图不同 ⇒ 柔光会套在错误的位置，
 *   看起来像重影。所以柔光层必须跟着实际显示的那张图走。
 *
 * 做法：挂载后读同级 .scard__art 的 currentSrc / src 作背景，图片换了（换皮肤、切时装）就跟着换。
 * 读不到就不渲染柔光层，宁可少一层，也不叠一张错的。
 */
/**
 * Canvas 2D frost overlay for a frozen card (第 73 轮：用户指现版「简陋」，要求一比一还原原版).
 *
 * Rendered at the card's real CSS size with devicePixelRatio, then stretched by CSS to exactly
 * cover the card. `seed` keeps the pattern stable per card across re-renders — a shop refresh
 * that re-renders the same frozen card must not make its ice crystals jump around.
 */
function FrostOverlay({ seed, active }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!active) return;
    const cv = ref.current;
    if (!cv) return;
    const host = cv.parentElement;
    if (!host) return;
    const rect = toLogicalRect(host);
    if (!rect) return;
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.style.width = '100%';
    cv.style.height = '100%';
    const c = cv.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintFrost(c, w, h, seed);
  }, [seed, active]);
  if (!active) return null;
  return html`<canvas ref=${ref} class="scard__frost" aria-hidden="true"></canvas>`;
}

function PortraitGlow({ art }) {
  const ref = useRef(null);
  const [src, setSrc] = useState(null);
  useEffect(() => {
    // ★ 关键：本组件自己就是 <i>，ref.current 指向它；同级 .scard__art 才是要读的图。
    //   首次 effect 时 ref 已挂载，但 <img> 可能还没 load 完 —— 所以既立刻读一次，
    //   也挂 load 监听补读；两条路都走，避免「图明明显示了、柔光层却不出现」。
    const host = ref.current?.parentElement;
    if (!host) return undefined;
    const read = () => {
      const img = host.querySelector('.scard__art');
      const next = img?.currentSrc || img?.src || null;
      if (!next) return;
      setSrc((prev) => (prev === next ? prev : next));
    };
    read();
    const img = host.querySelector('.scard__art');
    if (!img) return undefined;
    if (!img.complete) img.addEventListener('load', read);
    // 换皮肤 / 切时装时 src 会变，MutationObserver 兜住这一类
    const mo = new MutationObserver(read);
    mo.observe(img, { attributes: true, attributeFilter: ['src'] });
    return () => {
      img.removeEventListener('load', read);
      mo.disconnect();
    };
  }, [art]);
  if (!src) return html`<i ref=${ref} class="scard__portrait-glow" aria-hidden="true"></i>`;
  return html`<i ref=${ref} class="scard__portrait-glow" aria-hidden="true" style=${{ backgroundImage: `url("${src}")` }}></i>`;
}

/** The loadout's skill (icon; name + 已调配 in the tooltip) and an elite's module type, on an operator card. */
function SkillBadge({ chess, lo, standIn = false }) {
  const m = data.get('assets');
  const custom = !lo.defaultSkill && !standIn;
  // a chosen skill without an icon in the manifest: its slot letter (S1–S3) instead of the blank skill sprite
  const src = custom ? skillRecordIconUrl(m, lo.skill, { empty: false }) : skillIconUrl(m, chess);
  const slot = Number.isInteger(lo.skill.index) ? `S${lo.skill.index + 1}` : null;
  const mod = lo.module && !lo.module.none ? lo.module : null;
  const tip = `${slot ? t('技能 {slot}：{name}', { slot, name: lo.skill.name || '' }) : t('技能：{name}', { name: lo.skill.name || '' })}${custom ? t('（已调配）') : ''}${mod ? t(' · 模组：{name}', { name: mod.name }) : lo.module?.none ? t(' · 未装备模组') : ''}`;
  return html`<span class=${cx('scard__skill', custom && 'is-custom')} title=${tip} aria-label=${tip} data-skill=${lo.skill.skillId || ''}>
    <${Img} src=${src} fallback=${slot ? html`<span class="scard__sglyph num">${slot}</span>` : html`<${GIcon} name="bolt" />`} />
    ${mod && mod.typeName ? html`<span class="scard__mod" data-type=${mod.typeName}><${Img} src=${moduleTypeIconUrl(data.get('local'), mod.typeName)} class="scard__modicon" />${mod.typeName}</span>` : null}
  </span>`;

}

/**
 * Item card (the bar's item slot): the same two taps as an operator card.
 * @param {{ slot:any, idx:number, frozen?:boolean, reason?:string|null, armed?:boolean, onTap?:(idx:number)=>void,
 *   onBuy:Function, onDetail:Function }} props
 */
export function ItemCard({ slot, idx, frozen = false, reason = null, free = false, armed = false, onTap = null, onBuy, onDetail }) {
  const it = data.lookup('items', slot.id);
  const m = data.get('assets');
  const disabled = !!reason;
  const tap = () => { if (onTap) onTap(idx); else if (!disabled) onBuy(idx); else onDetail(slot.id, 'item'); };
  const itemFrameLv = (it?.tier ?? 1) >= 6 ? 3 : (it?.tier ?? 1) === 5 ? 2 : 1;
  const card = html`<button type="button" class=${cx('scard', 'scard--item', frozen && 'is-frozen', disabled && 'is-disabled', armed && 'is-armed')}
      style=${{'--native-card-frame': artwork(`/assets/ui/shopCard/frame_lv${itemFrameLv}.png`)}}
      data-shop-slot=${free ? undefined : idx} aria-keyshortcuts=${free ? undefined : hotkeyLabelOf('buy')}
      title=${free || reason ? undefined : t('购买鼠标指向的商品 · {key}', { key: hotkeyLabelOf('buy') })}
      onClick=${tap} onContextMenu=${(e) => { e.preventDefault(); onDetail(slot.id, 'item'); }}
      aria-label=${`${t('{name}，价格 {price}', { name: it?.name || t('装备'), price: slot.price })}${armed ? (disabled ? t('，无法购买') : t('，再次点击确认')) : ''}`}
      aria-pressed=${onTap ? String(!!armed) : undefined}>
    <span class="scard__bg" aria-hidden="true"></span>
    <${NativeShopCardBackground} item=${true} />
    <span class="scard__native-frame" aria-hidden="true"></span>
    <span class="scard__top">
      <${TierChip} tier=${it?.tier ?? 1} size="md" />
      <${PriceHex} slot=${slot} free=${free} poor=${reason === t('资金不足')} />
    </span>
    <span class="scard__itemart"><${Img} src=${itemIconUrl(m, it)} fallback=${html`<${GIcon} name="bolt" />`} /></span>
    <span class="scard__body">
      <span class="scard__name">${it?.name || slot.id}</span>
      <span class="scard__idesc"><${RichText} text=${it?.descRaw || it?.desc || ''} /></span>
    </span>
    ${frozen ? html`<span class="scard__ice" aria-hidden="true"><${Icon} name="snow" /></span>` : null}
    ${armed ? html`<${ArmedTag} reason=${reason} free=${free} />` : null}
    ${html`<div class="modslot" data-mod-slot="screen.game.shopCard" data-mod-slot-key=${"item-" + String(slot.id)}></div>`}
  </button>`;
  return reason && reason !== t('已售出') && !armed ? html`<${Tooltip} text=${reason} block=${true} class="scard-wrap">${card}<//>` : card;
}

function SoldCard({ item = false }) {
  return html`<div class=${cx('scard', 'scard--sold', item && 'scard--item')} aria-label=${t('已售出')}>
      <${NativeShopEmpty} />
    <span class="scard__soldtxt"><${MicroLabel}>SOLD OUT</${MicroLabel}><span>${item ? t('已购买') : t('已招募')}</span></span>
  </div>`;
}

/**
 * A slot with no card in it: the one a 调度中心 upgrade has just opened (a `null` slot — server/match/player/economy.js
 * _openLevelSlots; GitHub #332 / PR #333: the official shop shows the new slot, empty, until the next refresh or round
 * start fills it). Never 已招募 / SOLD OUT: nothing was bought there.
 */
function EmptyCard({ item = false }) {
  // `scard--sold` too: the same inert frame (no hover lift, not a buyable card for every `:not(.scard--sold)` rule); `scard--empty` only restyles it
  return html`<div class=${cx('scard', 'scard--sold', 'scard--empty', item && 'scard--item')} role="img" aria-label=${t('空栏位：刷新或下回合开始时补满')}
    title=${t('空栏位：刷新或下回合开始时补满')}></div>`;
}

function LevelCard({ shop, reason, armed = false, onTap, onDisarm }) {
  const lv = shop?.level ?? 1;
  const max = lv >= (shop?.maxLevel ?? 6);
  const price = shop?.upgradePrice ?? 0;
  return html`<button type="button" class=${cx('lvcard', max && 'is-max', reason && 'is-disabled', armed && 'is-armed')} onClick=${() => !reason && onTap()} onBlur=${() => { if (armed) onDisarm(); }}
      title=${reason || (armed ? t('再次点击确认升级（{price} 资金）', { price }) : t('升级调度中心（{price} 资金） · {key}', { price, key: hotkeyLabelOf('levelUp') }))} aria-disabled=${reason ? 'true' : 'false'}
      aria-pressed=${String(!!armed)}>
    ${!max ? html`<${NativeShopPrice} value=${price} poor=${!!reason && reason !== t('调度中心已达最高等级')} tone="gold" class="lvcard__price" />` : null}
    <${NativeShopUpgrade} level=${lv} max=${max} armed=${armed} reason=${reason} />
    <kbd class="lvcard__key">${hotkeyLabelOf('levelUp')}</kbd>
  </button>`;
}

/**
 * 商店刷新的「下沉 → 停留 → 回弹」（任务 G）。原版 footage 逐帧实测：**干员卡组（OPS）与道具卡（ITEM）位移逐帧完全相等**
 * （f35/f36 = 21/21，f37/f38 = 9/9，f39/f40 = 3/3，SAD ≤ 1.9 的高置信帧），而 **LEVEL 卡与 .funds / 冻结 / 刷新 全程不动**
 * （f29 与 f33 的逐行亮度剖面相同）。所以这一套位移必须**同时作用在两个容器上**：.shopbar__cards 与 .shopbar__item。
 *
 * 两者各自取 .shopbar__cards/.shopbar__item 里那张卡的实测高度作百分比基（实测同为 122.11px），并**共用同一个 keyframes
 * 数组与同一条时间轴**（两个 WAAPI 动画在同一任务里创建，起始时间相同），因此逐帧数值相等，不靠肉眼对齐。
 * .lvcard 与 .funds 不是这两个容器的子项，也从不被 animate() 触碰，所以纹丝不动。
 *
 * 时间轴取自原版帧表（50fps，帧号 ×20ms 反推）：580ms 起 → 620ms 到最低点（下沉 40ms）→ 660ms 保持结束（40ms）
 * → 800ms 归位（回弹 140ms）= **40 + 40 + 140 = 220ms**。回弹不是单一曲线：实测 90px 在 +20/+60/+100/+140ms 依次降到
 * 21/9/3/0px（先快后慢且逐段减速），单一 cubic-bezier 在 60ms 处会差 5.6px，所以回弹按实测采样点写成关键帧，
 * 采样点之间线性过渡 —— 采样点上的数值与实测逐点相等。
 */
export const SHOP_SINK = Object.freeze({
  down: 40, hold: 40, up: 140,
  easeDown: 'cubic-bezier(.16,1,.3,1)',
  /** 原版回弹实测采样：[相对回弹起点的 ms, 该时刻剩余的 px]，基准是 90px / 140ms。 */
  rebound: Object.freeze([[20, 21], [60, 9], [100, 3], [140, 0]]),
  /** 上面那组 px 的基准下沉量（原版 90px）。比例换算用它，不是用当前项目的像素。 */
  peak: 90,
});
/**
 * 下沉距离（px）：--shop-sink 是**卡片自身高度**的百分比（css/screens/game-shop.css）。
 * 基取容器里那张卡的高度，而不是容器高度 —— 原版的 90px 就是相对卡高 348.22px 的 25.85%，
 * 换成「容器高度」在卡片组有额外内边距时会算错。取不到卡片就退回容器高度。
 */
function sinkDistance(el) {
  if (!el) return 0;
  const raw = parseFloat(getComputedStyle(el).getPropertyValue('--shop-sink'));
  const ratio = Number.isFinite(raw) ? raw : 0;
  const card = el.querySelector ? el.querySelector('.scard') : null;
  const base = toLogicalRect(card || el)?.height || 0;
  return base * ratio / 100;
}
/**
 * 动画关键帧：下沉 → 保持 → 按实测采样点回弹。两个容器共用这一份（同一个数组、同一个 duration）。
 * @param {number} start 起始位移（连续刷新时是上一次的实时位置）
 * @param {number} sink 最低点位移
 * @param {number} downMs 本次下沉时长（被打断时按剩余距离缩短）
 */
function sinkFrames(start, sink, downMs) {
  const holdMs = SHOP_SINK.hold;
  const upMs = SHOP_SINK.up;
  const total = downMs + holdMs + upMs;
  const at = (ms) => Math.min(1, Math.max(0, ms / total));
  const y = (v) => `translateY(${Number(v.toFixed(4))}px)`;
  // 起点在最低点（连点太快）时不重复下沉，直接从保持段开始
  const frames = downMs > 0
    ? [{ transform: y(start), offset: 0, easing: SHOP_SINK.easeDown },
       { transform: y(sink), offset: at(downMs), easing: 'linear' }]
    : [{ transform: y(sink), offset: 0, easing: 'linear' }];
  frames.push({ transform: y(sink), offset: at(downMs + holdMs), easing: 'linear' });
  for (const [ms, px] of SHOP_SINK.rebound) {
    // progress 0 = 仍在最低点，1 = 回到基准位；px 是实测剩余量，除以 peak 得到进度
    const p = 1 - px / SHOP_SINK.peak;
    frames.push({ transform: y(sink + (start - sink) * p), offset: at(downMs + holdMs + ms), easing: 'linear' });
  }
  return { frames, duration: total };
}
/** 当前已渲染的 translateY（px）：连续刷新时从这里接着走，而不是先跳回基准位再来一次。 */
function currentSink(el) {
  if (!el) return 0;
  const tr = getComputedStyle(el).transform;
  if (!tr || tr === 'none') return 0;
  const m = /^matrix\(([^)]+)\)$/.exec(tr);
  if (!m) return 0;
  const parts = m[1].split(',').map(Number);
  const y = parts.length >= 6 ? parts[5] : 0;
  return Number.isFinite(y) ? y : 0;
}

/** Key of an armed shop card: kind + slot index + the id it showed (a reroll / sale changes it ⇒ disarm). */
export const armKey = (kind, idx, slot) => `${kind}:${idx}:${slot?.id ?? ''}`;

/**
 * The slot an armed key names (`c` / `i` shop slots, `r` reward slots), or null (a level card, nothing armed, a stale key).
 * @param {string|null} key
 * @param {any[]} slots the shop's slots
 * @param {any[]|null} rewardSlots the shown reward offer's slots
 */
export function armedSlotOf(key, slots, rewardSlots = null) {
  const m = typeof key === 'string' ? /^([cir]):(\d+):(.*)$/.exec(key) : null;
  if (!m) return null;
  const list = m[1] === 'r' ? rewardSlots : slots;
  const s = Array.isArray(list) ? list[Number(m[2])] : null;
  return s && !s.sold && s.id === m[3] ? s : null;
}

/**
 * Two-tap state of the bar (first tap arms, second confirms). Disarms on a tap outside the shop / detail panel, on
 * Escape, when the armed card changes or disappears, and when the bar stops being editable.
 * @param {{ editable: boolean, keys: Set<string> }} o the keys that are currently valid
 */
export function useTwoTap({ editable, keys }) {
  const [armed, setArmed] = useState(null);
  const valid = armed == null || (editable && keys.has(armed));
  useEffect(() => { if (!valid) setArmed(null); }, [valid]);
  useEffect(() => {
    if (armed == null) return undefined;
    const onDown = (e) => {
      const t = e.target;
      if (t?.closest?.(armed.startsWith('lv:') ? '.lvcard' : '.scard, .lvcard, .dpanel, .modal')) return;
      setArmed(null);
    };
    const onKey = (e) => { if (e.key === 'Escape') setArmed(null); };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); };
  }, [armed]);
  return [valid ? armed : null, setArmed];
}

/**
 * A free pick-one offer in place of the bar's operator cards (pick 1 — g.reward idx — or put it off: 稍后选择 → the
 * normal shop + a reminder pill): the promotion reward (research 00 §3: 3 free operators of tier min(level+1, 6)) and
 * the special refreshes of strategies, items and 特质 — e.g. 凯瑟琳 【定向投放】 "在调度中心刷新随机3件装备，可以选择并获得
 * 其中1件". Each slot is drawn by its kind: an item slot is an item card (icon, name, tier, description, FREE) — player
 * report #6 after 0.1.0, the items used to be drawn as nameless operator cards — and the header names the offer
 * (gameLogic.offerHeader: 晋升奖励 / the strategy's effect name …; "之后还有 N 项" while more offers wait behind it).
 */
export function RewardCards({ offer, priv, editable, onPick, onDetail, onLater, armed, onTap, offBonds = null }) {
  const head = offerHeader(offer);
  return html`<div class=${cx('shopbar__reward', head.items && 'is-items')} role="group" aria-label=${head.title}>
    <div class="rwtag">
      <${Icon} name=${head.icon} class="rwtag__icon" />
      <b class="rwtag__title">${head.title}</b>
      <span class="rwtag__micro">${head.micro}</span>
      <span class="rwtag__sub">${head.sub}</span>
      ${head.more ? html`<span class="rwtag__sub rwtag__more">${head.more}</span>` : null}
      <button type="button" class="rwtag__later" onClick=${onLater} title=${t('稍后选择（回合结束后消失）')}><${Icon} name="minus" />${t('稍后')}</button>
    </div>
    <div class="shopbar__rwcards">
      ${offer.slots.map((s, i) => {
        if (!s || s.sold) return html`<div key=${`rw${i}`} class=${cx('scard', 'scard--sold', s && s.kind === 'item' && 'scard--item')}><span class="scard__soldtxt"><span>${t('已选择')}</span></span></div>`;
        const kind = s.kind === 'item' ? 'item' : 'chess';
        const reason = shopBlockReason('reward', { priv, editable, slot: s, ...LOOKUPS });
        const props = { slot: { ...s, price: 0 }, idx: i, free: true, reason, armed: armed === armKey('r', i, s), onBuy: onPick, onDetail,
          onTap: (idx) => onTap('r', idx, s, kind, reason, onPick) };
        return kind === 'item' ? html`<${ItemCard} key=${`rw${i}:${s.id}`} ...${props} />` : html`<${ChessCard} key=${`rw${i}:${s.id}`} priv=${priv} offBonds=${offBonds} ...${props} />`;
      })}
    </div>
  </div>`;
}

/**
 * The bar.
 * @param {{ priv:any, editable:boolean, collapsed:boolean, refreshBusy?:boolean, onCollapse:(c:boolean)=>void,
 *   onBuy:(i:number)=>void, onLevel:Function, onRefresh:Function, onFreeze:Function, onDetail:(id:string, kind?:string, hint?:string|null)=>void,
 *   onDetailClose?: () => void, onRefuse?: (reason: string) => void, barRef:any,
 *   reward?: any, onReward?: (idx:number)=>void, onRewardLater?: Function, offBonds?: Set<string>|null,
 *   rhineDock?: any, rhineOpen?: boolean, onRhineToggle?: (open:boolean)=>void }} props — offBonds:
 *   the bonds this mode never activates (gameLogic modeOffBonds), struck through on the operator cards;
 *   rhineDock/rhineOpen/onRhineToggle: 莱茵科技 — the rendered 科研装置 picker, which of the two the slot shows, and the
 *   button's toggle (css/screens/rhine.css `.has-rhine`)
 */
export function ShopBar({ priv, editable, collapsed, forceCollapsed = false, refreshBusy = false, onCollapse, onBuy, onLevel, onRefresh, onFreeze, onDetail, onDetailClose, onRefuse, barRef,
  reward = null, onReward, onRewardLater, onArm = null, offBonds = null, rhineDock = null, rhineOpen = false, onRhineToggle = null,
  dragSell = null, sellZoneRef = null }) {
  const barFolded = collapsed || forceCollapsed;
  const sellActive = !!(dragSell && dragSell.state && dragSell.state !== 'idle');
  const shop = priv?.shop || {};
  const slots = Array.isArray(shop.slots) ? shop.slots : [];
  // Empty slots have no kind. In 第一期 the first equipment slot opens empty at level 5; use the server's layout
  // to keep it in the equipment column. [ASSUMED] Older saved frames / mocks infer kinds from their cards;
  // their null slots carry no information from which to recover the old equipment position.
  const layout = Number.isInteger(shop.layout?.chess) && Number.isInteger(shop.layout?.item) ? shop.layout : null;
  const indexed = slots.map((s, i) => ({ s, i }));
  const chessSlots = indexed.filter(({ s, i }) => layout ? i < layout.chess : !s || s.kind !== 'item');
  const itemSlots = indexed.filter(({ s, i }) => layout ? i >= layout.chess && i < layout.chess + layout.item : s && s.kind === 'item');
  const frozen = !!shop.frozen;
  const funds = Number(priv?.funds) || 0;
  const remaining = Math.max(0, (priv?.deployCap ?? 8) - (priv?.deployCount ?? 0));
  const lvReason = shopBlockReason('levelUp', { priv, editable });
  const refReason = shopBlockReason('refresh', { priv, editable });
  const frzReason = editable ? null : shopBlockReason('freeze', { priv, editable });
  const free = Number(shop.freeRefreshes) || 0;
  const showReward = !!(reward && Array.isArray(reward.slots) && reward.slots.length);

  // A completed upgrade changes the level, so its confirmation cannot carry into the next upgrade.
  const levelKey = `lv:${shop.level ?? 1}`;
  // two-tap: the keys that may stay armed right now
  const keys = new Set();
  if (!barFolded) {
    if (!lvReason) keys.add(levelKey);
    // a reward offer hides the shop's cards (operators and the equipment slot, #617): only its own cards arm
    if (showReward) reward.slots.forEach((s, i) => { if (s && !s.sold) keys.add(armKey('r', i, s)); });
    else slots.forEach((s, i) => { if (s && !s.sold) keys.add(armKey(s.kind === 'item' ? 'i' : 'c', i, s)); });
  }
  const [armed, setArmed] = useTwoTap({ editable, keys });
  // 方案 4（第 185 轮）：同时可晋升的卡超过一张时，整条商店降噪（CSS .shopbar.is-multi-merge）。
  // 卡的 is-merge 只在「差一张就成」时为真（mergeHint），所以卡内没有分级空间 —— 分级只能做在并发数上：
  // 多张一起满强度闪会读成廉价广告，降速降亮后「能合了」这条信息还在，但不再抢整个屏幕。
  const mergeCount = chessSlots.reduce((n, { s }) => (s && !s.sold && mergeHint(priv, s.id) ? n + 1 : n), 0);
  // The original fitted the whole authored width to the viewport (battleShopLayout.observeBattleShop): it measures the
  // row at natural size and writes --shop-unit / --shop-fit, so the ported CSS keeps its proportions at any resolution
  // instead of the row overflowing. Read-only: it never touches shop data.
  useEffect(() => {
    const root = barRef.current;
    if (!root) return undefined;
    return observeBattleShop(root, { collapsed: barFolded });
  }, [barFolded]);
  // 商店刷新：卡片组 + 道具卡一起下沉 → 停留 → 回弹（任务 G）。触发器是 refreshBusy 的 false→true —— 它由
  // ui/gameActions.js 的 actions.refresh() 在发送 g.refresh 的那一刻置位，所以「刷新」按钮和 R 热键（同一个
  // actions.refresh）都会走到这里，而升级、冻结、下回合补货不会误触发。动画只碰 .shopbar__cards 与 .shopbar__item
  // 的 transform，不碰任何商店数据、点击区域、布局或按钮状态。LEVEL 卡（.lvcard）与 .funds 从不被触碰，实测全程 0。
  // 两个元素**共用同一个 frames 数组与同一个 duration**，并在同一个同步块里创建动画（起始时间相同），所以逐帧数值相等。
  // 连续刷新：先把上一次的动画 cancel 掉（它会连带撤销挂在元素上的 transform），再读当前实际位移，从那里开始新的
  // 下沉——因此快速连点时既不会跳回基准位、也不会残留错误位置；动画播完把 transform 清空，精确回到基准位。
  const cardsRef = useRef(null);
  const sinkAnim = useRef(null);
  const itemAnim = useRef(null);
  const wasBusy = useRef(refreshBusy);
  useEffect(() => {
    const rising = refreshBusy && !wasBusy.current;
    wasBusy.current = refreshBusy;
    if (!rising) return undefined;
    const el = cardsRef.current;
    // 道具卡容器：从 barRef 里查，而不是另加一个 ref —— 加 ref 会改动 JSX 字面量（test/ui/feedback1-offers.test.js
    // 用正则钉住 `${showReward ? null : html`<div class="shopbar__item">`），而这里只需要一个节点引用。
    const it = barRef.current?.querySelector?.('.shopbar__item') ?? null;
    if (!el || typeof el.animate !== 'function') return undefined;
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return undefined;
    // 先量、后撤：上一次动画可能正跑到一半，读它此刻的实际位移（以干员卡组为准，两者共用时间轴所以同值），
    // 再 cancel，然后从那里接着走。
    const from = currentSink(el);
    sinkAnim.current?.cancel();
    sinkAnim.current = null;
    itemAnim.current?.cancel();
    itemAnim.current = null;
    const sink = sinkDistance(el);
    if (!(sink > 0)) return undefined;
    // 已经在最低点（连点太快）：只补一次停留 + 回弹，不再重复完整下沉。
    const alreadyDown = from >= sink - 1;
    const start = alreadyDown ? sink : Math.max(0, from);
    const downMs = alreadyDown ? 0 : Math.round(SHOP_SINK.down * ((sink - start) / sink));
    const { frames, duration } = sinkFrames(start, sink, downMs);
    const run = (node) => (node && typeof node.animate === 'function' ? node.animate(frames, { duration, fill: 'none' }) : null);
    // 同一个 frames 对象、同一个 duration、同一个同步块 —— 两个动画的 startTime 由同一个时间线决定，逐帧相等。
    const anim = run(el);
    const ianim = run(it);
    sinkAnim.current = anim;
    itemAnim.current = ianim;
    const done = () => { if (sinkAnim.current === anim) sinkAnim.current = null; };
    anim?.addEventListener('finish', done);
    anim?.addEventListener('cancel', done);
    ianim?.addEventListener('finish', () => { if (itemAnim.current === ianim) itemAnim.current = null; });
    return undefined;
  }, [refreshBusy]);
  useEffect(() => () => {
    sinkAnim.current?.cancel();
    sinkAnim.current = null;
    itemAnim.current?.cancel();
    itemAnim.current = null;
  }, []);
  // the armed card's slot (game.js lights the tile a merge's elite will take — gameLogic.mergeTarget); kept before the
  // collapsed tab's early return (hook order)
  const armedSlot = armedSlotOf(armed, slots, showReward ? reward.slots : null);
  const armedSig = armedSlot ? `${armedSlot.kind}:${armedSlot.id}` : '';
  useEffect(() => { onArm?.(armedSlot ? { kind: armedSlot.kind === 'item' ? 'item' : 'chess', id: armedSlot.id } : null); }, [armedSig]);
  useEffect(() => () => onArm?.(null), []);
  /** First tap arms + opens the detail; the second buys (or says why it can't). */
  const tapCard = (kind, idx, slot, detailKind, reason, buy) => {
    const key = armKey(kind, idx, slot);
    if (armed !== key) { setArmed(key); onDetail(slot.id, detailKind, detailKind === 'chess' ? mergeHint(priv, slot.id) : null); return; }
    if (reason) { onRefuse?.(reason); return; }
    setArmed(null);
    onDetailClose?.();
    buy(idx);
  };
  const tapLevel = () => {
    if (armed !== levelKey) { setArmed(levelKey); return; }
    setArmed(null);
    onLevel();
  };

  const hk = { refresh: hotkeyLabelOf('refresh'), freeze: hotkeyLabelOf('freeze') }; // the player's keys (设置 → 快捷键)
  // 莱茵科技 (owner request 2026-10-15): the 科研装置 picker and this card row are mutually exclusive and share ONE slot
  // in the column, 商店 by default. `rhineDock` is the rendered picker (or null) and `rhineOpen` says which of the two is
  // showing; the button only exists while 莱茵生命 is activated — the picker renders null otherwise (ui/rhineDock.js), so
  // an inactive room never offers a swap. Passing the picker through the bar keeps it a flex child, with the tools row
  // above it, instead of an absolutely positioned box guessing the bar's height.
  const rhine = !!rhineDock;
  const prevFundsRef = useRef(funds);
  const [fundsGain, setFundsGain] = useState(false);
  useEffect(() => {
    const prev = prevFundsRef.current;
    prevFundsRef.current = funds;
    if (Number.isFinite(prev) && Number.isFinite(funds) && funds > prev) {
      setFundsGain(true);
      const id = setTimeout(() => setFundsGain(false), 1167);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [funds]);
  return html`<section class=${cx('shopbar', frozen && 'is-frozen', 'shopbar--live-port', barFolded && 'is-collapsed', !editable && 'is-locked', showReward && 'has-reward', armed && 'has-armed', sellActive && 'has-sell-zone', mergeCount > 1 && 'is-multi-merge', rhine && rhineOpen && 'has-rhine')} ref=${barRef} aria-label=${t('调度中心')}>
    <div class="shopbar__tools" inert=${barFolded} aria-hidden=${barFolded ? 'true' : undefined}>
      <span class="shopbar__remain"><${NativeBottomTipsBg} /><span>${t('剩余可放置角色：')}<b class=${cx('num', remaining === 0 && 't-orange')}>${remaining}</b></span></span>
      ${rhine ? html`<button type="button" class=${cx('toolbtn', 'toolbtn--rhine', rhineOpen && 'is-on')} onClick=${() => onRhineToggle?.(!rhineOpen)}
        aria-pressed=${rhineOpen ? 'true' : 'false'} data-testid="rhine-toggle"
        title=${rhineOpen ? t('返回商店干员表') : t('查看莱茵生命科研装置')}>
        <${Icon} name="chart" /><span>${t('莱茵科技')}</span>
      </button>` : null}
      <button type="button" class=${cx('toolbtn', 'toolbtn--ice', frozen && 'is-on')} style=${{'--native-tool': artwork(uiUrl(data.get('assets'), frozen ? 'shopPanel/frozen_bg_unselect' : 'shopPanel/frozen_bg_normal'))}} disabled=${!!frzReason} onClick=${onFreeze}
        title=${frzReason || (frozen ? t('解冻商店 · {key}', { key: hk.freeze }) : t('冻结商店（下回合保留） · {key}', { key: hk.freeze }))}>
        <${Img} src=${uiUrl(data.get('assets'), frozen ? 'shopPanel/frozen_icon2' : 'shopPanel/frozen_icon')} class="toolbtn__img" fallback=${html`<${Icon} name="snow" />`} />
        <span>${frozen ? t('解冻') : t('冻结')}</span><kbd>${hk.freeze}</kbd>
      </button>
      <button type="button" class="toolbtn toolbtn--amber" style=${{'--native-tool': artwork(uiUrl(data.get('assets'), 'shopPanel/refresh_bg_normal'))}} disabled=${!!refReason || refreshBusy} onClick=${onRefresh} title=${refReason || (refreshBusy ? t('正在刷新…') : t('刷新商店 · {key}', { key: hk.refresh }))}>
        <${Img} src=${uiUrl(data.get('assets'), 'shopPanel/refresh_icon')} class="toolbtn__img" fallback=${html`<${Icon} name="refresh" />`} />
        <span>${t('刷新')}</span>
        ${free > 0 ? html`<span class="toolbtn__free">${t('免费 ×{free}', { free })}</span>` : html`<${NativeShopPrice} value=${shop.refreshPrice ?? 1} poor=${!!refReason || refreshBusy} tone="gold" class="toolbtn__price" />`}
        <kbd>${hk.refresh}</kbd>
      </button>
    </div>
    <div class="shopbar__row">
      ${barFolded ? null : html`
      <${LevelCard} shop=${shop} reason=${lvReason} armed=${armed === levelKey} onTap=${tapLevel} onDisarm=${() => setArmed((key) => key === levelKey ? null : key)} />
      ${showReward ? html`<${RewardCards} offer=${reward} priv=${priv} editable=${editable} onPick=${onReward} onDetail=${onDetail} onLater=${onRewardLater}
          armed=${armed} onTap=${tapCard} offBonds=${offBonds} />`
        : html`<div class="shopbar__cards" ref=${cardsRef}>
        ${chessSlots.map(({ s, i }) => {
          if (!s) return html`<${EmptyCard} key=${`e${i}`} />`;
          if (s.sold) return html`<${SoldCard} key=${`s${i}`} />`;
          const reason = shopBlockReason('buy', { priv, editable, slot: s, ...LOOKUPS });
          return html`<${ChessCard} key=${`c${i}:${s.id}`} slot=${s} idx=${i} priv=${priv} frozen=${slotFrozen(s, frozen)} onBuy=${onBuy} onDetail=${onDetail} offBonds=${offBonds}
              reason=${reason} armed=${armed === armKey('c', i, s)} onTap=${editable ? (idx) => tapCard('c', idx, s, 'chess', reason, onBuy) : null} />`;
        })}
      </div>`}
      ${showReward ? null : html`<div class="shopbar__item">
        ${itemSlots.length
          ? itemSlots.map(({ s, i }) => {
            if (!s) return html`<${EmptyCard} key=${`ie${i}`} item=${true} />`;
            if (s.sold) return html`<${SoldCard} key=${`is${i}`} item=${true} />`;
            const reason = shopBlockReason('buy', { priv, editable, slot: s, ...LOOKUPS });
            return html`<${ItemCard} key=${`i${i}:${s.id}`} slot=${s} idx=${i} frozen=${slotFrozen(s, frozen)} onBuy=${onBuy} onDetail=${onDetail} reason=${reason}
              armed=${armed === armKey('i', i, s)} onTap=${editable ? (idx) => tapCard('i', idx, s, 'item', reason, onBuy) : null} />`;
          })
          : layout?.item === 0 ? null : html`<${EmptyCard} item=${true} />`}
      </div>`}`}
      <div class=${cx('funds', 'funds--reference', sellActive && 'is-sell-active', fundsGain && 'is-gain')} role="group" aria-label=${t('目前资金')} style=${{'--funds-money': artwork(uiUrl(data.get('assets'), 'shopPanel/bg_money'))}}>
        <div class="funds__hex"><b class="funds__num num"><${NativeShopFunds} value=${funds} /></b></div>
        <span class="funds__fold-remain">${t('剩余可放置角色：')}<b class="num">${remaining}</b></span>
        <${NativeShopFoldedFrame} level=${shop.level ?? 1} />
        <${ProcurementAssistant} />
        <button type="button" class="funds__collapse" aria-expanded=${!barFolded}
          aria-label=${barFolded ? t('展开商店') : t('收起')} onClick=${() => onCollapse(!barFolded)}
          onKeyDown=${(e) => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); e.stopPropagation(); if (!e.repeat) onCollapse(!barFolded); }}>
          <span class="funds__toggle-prompt" aria-hidden="true">${barFolded ? html`<span class="funds__fold-chevrons">«</span>` : null}<span class="funds__toggle-label">${barFolded ? t('展开') : t('收起')}</span>${barFolded ? null : html`<${Icon} name="close" />`}</span>
        </button>
        <${ShopSellZone} dragSell=${dragSell} funds=${funds} zoneRef=${sellZoneRef} />
      </div>
    </div>
    ${rhineDock}
  </section>`;
}

export const ChessCard = modComponent('game.shopCard', ChessCardImpl);
