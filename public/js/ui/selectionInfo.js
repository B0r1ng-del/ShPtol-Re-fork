import { chessLoadout, ownDiyRecord, ownStandIn, standInLoadout, diyGetter } from './gameLogic.js';

/** Read the actual selected operator and its configured skill; never substitute screenshot values. */
export function selectionSkill(priv, uid, values) {
  const piece = [priv?.board, priv?.hand, priv?.temp].flatMap(v => Array.isArray(v) ? v : []).find(p => p?.uid === uid);
  if (!piece || piece.kind !== 'chess') return null;
  const getChess = id => values.chess?.[id] || null, base = getChess(piece.id);
  if (!base) return null;
  const diy = ownDiyRecord(base, priv, values);
  const standIn = !diy && ownStandIn(base, priv, values.backups);
  const record = diy || standIn || base;
  const loadout = standIn ? standInLoadout(record, getChess, values.backups) :
    chessLoadout(record, priv?.loadout, diy ? diyGetter(getChess, priv, values) : getChess, { ops: priv?.ops, effects: values.effects });
  const skill = loadout?.skill;
  if (!skill) return null;
  const cost = Math.max(0, Number(skill.spCost) || 0);
  const sp = Number.isFinite(piece.sp) ? piece.sp : Number(skill.initSp) || 0;
  return { skill, index: loadout.skillIndex, cost, sp: Math.max(0, sp),
    hasSp: cost > 0 && skill.skillType !== 'PASSIVE' && skill.spType !== 'ON_DEPLOY' };
}
