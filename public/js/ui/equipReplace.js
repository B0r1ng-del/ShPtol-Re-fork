// Equip-replace dialog (research 04 §"Replacement" / 09 §1.2 UseEquipUp { charChessInstId, equipChessInstId,
// isChangeEquip, unloadInstId }; PRTS 帮助 "达到上限强行佩戴会改为替换装备"): an item dropped on an operator whose two
// equipment slots are used opens this dialog. It shows the operator, the incoming item and the two equipped items
// (icon, tier, name, effect); the player picks the one to replace — it is DESTROYED — and confirms: g.equip
// {itemUid, targetUid, replaceUid}. 取消 / ✕ / Esc / the backdrop change nothing (no intent is sent).
// Official look from the local ui/battle sprites (equip_replace_bg, _opiton_bg, _opition_select_01/02_bg, _arrow_line /
// _arrow_head, _avatart_bg / _frame, _round, _close, _comfirm_icon, _replace_icon), CSS look-alikes without them
// (css/screens/game-panels.css .eqr).
//
//   replaceRequest(ctx, intent, getChess, getItem) → { targetUid, targetId, targetName, targetRec, item: {uid,id,name},
//                                                 options } | null  (pure; the data the dialog shows — null = no dialog;
//                                                 `getChess` = what the own pieces show: a 补位 piece's stand-in record)
//   replaceIntent(intent, replaceUid)            → { t: 'g.equip', fields: { itemUid, targetUid, replaceUid } }
//   <EquipReplaceDialog request onConfirm(replaceUid) onCancel />

import { useEffect, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { UnitThumb, RichText } from './gameComponents.js';
import { NativeEquipReplace } from './nativeAutocheUi.js';
import { t, tParts } from '../../../shared/i18n.js';
import { morphSlotPolicy } from '../../../shared/plugins/rules.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const isObj = (v) => !!v && typeof v === 'object';

/**
 * What the replace dialog shows for a g.equip drop intent that needs a replacement (`intent.confirmReplace`).
 * @param {{ pieces: Map<number, any> }} ctx placementContext
 * @param {{ t: string, fields: { itemUid: number, targetUid: number }, confirmReplace?: boolean }|null} intent gameLogic dropIntent
 * @param {(id: string) => any} [getChess]
 * @param {(id: string) => any} [getItem]
 */
export function replaceRequest(ctx, intent, getChess = () => null, getItem = () => null) {
  if (!intent || intent.t !== 'g.equip' || !intent.confirmReplace || !isObj(intent.fields)) return null;
  const target = ctx?.pieces?.get(intent.fields.targetUid)?.piece;
  const item = ctx?.pieces?.get(intent.fields.itemUid)?.piece;
  if (!isObj(target) || target.kind !== 'chess' || !isObj(item) || item.kind !== 'item') return null;
  const equipped = (Array.isArray(target.items) ? target.items : []).filter((it) => isObj(it) && Number.isInteger(it.uid));
  const rec = (id) => getItem(id) || null;
  let options = equipped;
  if (ctx?.morphMode === 'plus') {
    const policy = morphSlotPolicy('plus', (it) => !!rec(typeof it === 'string' ? it : it?.id)?.canGiveBond);
    if (!policy.occupies(rec(item.id))) return null;
    if (policy.slotsUsed(equipped) < policy.slotCap(2)) return null;
    options = equipped.filter((it) => policy.occupies(rec(it.id)));
    if (!options.length) return null;
  } else if (equipped.length < 2) return null;
  const shown = getChess(target.id) || null;
  return {
    targetUid: target.uid,
    targetId: target.id,
    targetName: shown?.name || t('该干员'),
    // the record the avatar draws (a 补位 stand-in's or a 自选 operator's composed record; the data's for any other chess)
    targetRec: shown && (shown.standInFor || shown.diyFor) ? shown : null,
    golden: !!target.golden,
    item: { uid: item.uid, id: item.id, name: rec(item.id)?.name || t('装备') },
    options: options.map((it) => ({ uid: it.uid, id: it.id, name: rec(it.id)?.name || it.id })),
  };
}

/**
 * The g.equip intent that replaces `replaceUid` (one of the target's equipped items, or the intent is unchanged).
 * @param {{ t: string, fields: { itemUid: number, targetUid: number } }} intent
 * @param {number} replaceUid
 */
export function replaceIntent(intent, replaceUid) {
  const f = intent?.fields || {};
  const fields = { itemUid: f.itemUid, targetUid: f.targetUid };
  if (Number.isInteger(replaceUid)) fields.replaceUid = replaceUid;
  return { t: 'g.equip', fields };
}

/**
 * The dialog (第 184 轮批次 1：外观由原版 equip_replace_dialog prefab 承担，本文件只保留 replaceRequest / replaceIntent 语义).
 * @param {{ request: ReturnType<typeof replaceRequest>, getItem?: (id: string) => any, busy?: boolean,
 *   onConfirm: (replaceUid: number) => void, onCancel: () => void }} props
 */
export function EquipReplaceDialog({ request, getItem = () => null, busy = false, onConfirm, onCancel }) {
  const [sel, setSel] = useState(null);
  const key = request ? `${request.targetUid}:${request.item.uid}` : '';
  useEffect(() => { setSel(null); }, [key]);
  if (!request) return null;
  const chosen = request.options.find((o) => o.uid === sel) || null;
  const options = request.options.map((o) => ({ ...o, rec: getItem(o.id) || null, name: getItem(o.id)?.name || o.name || o.id }));
  return html`<div class="eqr-host" onKeyDown=${(e) => {
    if (e.key === 'Escape') { e.preventDefault(); onCancel(); return; }
    if (e.key === 'Enter' && e.target?.tagName !== 'BUTTON' && chosen && !busy) { e.preventDefault(); onConfirm(chosen.uid); }
  }}>
    <${NativeEquipReplace}
      title=${t('替换装备')}
      desc=${tParts('「{name}」的装备栏已满（2/2）。选择一件装备进行替换，{warn}。', { name: html`<b>${request.targetName}</b>`, warn: html`<b class="t-red">${t('被替换的装备将被销毁')}</b>` })}
      avatar=${html`<${UnitThumb} kind="chess" id=${request.targetId} golden=${request.golden} size="md" rec=${request.targetRec || null} />`}
      options=${options}
      selectedUid=${sel}
      busy=${busy}
      onSelect=${(uid) => setSel((s) => (s === uid ? null : uid))}
      onConfirm=${(uid) => onConfirm(uid)}
      onCancel=${onCancel}
      renderIcon=${(o) => html`<${UnitThumb} kind="item" id=${o.id} size="md" showTier=${false} />`}
      renderDesc=${(o) => html`<${RichText} as="span" text=${o.rec?.descRaw || o.rec?.desc || ''} />`}
    />
  </div>`;
}
