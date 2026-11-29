// ★ 2026-11-28（用户原话：「你给主界面助理菜单里的皮肤添加接口啊，我点击切换皮肤之后，还是原皮肤」）：
//   皮肤助理**重新放开**。这份名单是 owner 在 2026-10-25 手工加的黑名单，把 catalog.json 里 15 条
//   `char_xxx@skin#n` 形态的皮肤助理全部挡掉了 —— `lobbyScene.js:107` 用 `assistantAllowed` 过滤整个
//   catalog.actors，所以主界面助理永远只能在基础干员里选，**选了皮肤也没有任何东西去消费它**。
//
//   皮肤立绘资源其实一直都在：`public/assets/local/assistant/char_1041_angel2_iteration_6/` 里有完整的
//   skel+atlas+png，catalog 里 `char_1041_angel2@iteration#6` 那条的 `dynamic` 已经指向它，`name` 也已经
//   是「新约能天使 · 寻翼之歌」。也就是说**不缺资源，缺的是把选择接上去**。
//
//   ⇒ 这里保留 `assistantAllowed` 与名单（选择列表仍然只列基础干员，避免同一个干员出现两次），
//     但新增 `assistantActorFor`：按「干员 id + 已选皮肤」在**未过滤的**完整 catalog 里找皮肤专属那条。
//     真正决定用哪条 actor 的是 `lobbyScene.js` 的 `actor`，不是这个名单。
export const REMOVED_ASSISTANTS=Object.freeze([
  "char_1012_skadi2@iteration#2",
  "char_1016_agoat2@epoque#34",
  "char_1016_agoat2@epoque#57",
  "char_1032_excu2@sale#12",
  "char_1035_wisdel@sale#14",
  "char_1038_whitw2@sale#15",
  "char_1041_angel2@iteration#6",
  "char_113_cqbw@epoque#7",
  "char_2023_ling@nian#12",
  "char_2024_chyue@cfa#1",
  "char_245_cello@sale#12",
  "char_249_mlyss@boc#8",
  "char_4064_mlynar@epoque#28",
  "char_4134_cetsyr@epoque#50",
  "char_472_pasngr@epoque#17"
]);
const removed=new Set(REMOVED_ASSISTANTS);
/** 助理选择列表的过滤：同一个干员的皮肤形态不进列表，否则一个干员会出现两次。 */
export const assistantAllowed=actor=>!removed.has(actor.id);
export const normalizeAssistant=id=>removed.has(id)?id.split('@')[0]:id;

/**
 * 皮肤选择 → 实际要渲染的 actor。
 *
 * 皮肤的 id 就是 catalog 里那条 actor 的 id（`char_1041_angel2@iteration#6`），所以「按已选皮肤找 actor」
 * 就是按 id 精确找。找不到（皮肤没有专属动态立绘、或皮肤不是助理资源）就退回基础干员那条 —— 此时主界面
 * 立绘仍是原样，但**不会坏**，这是本函数唯一允许的降级。
 *
 * @param {Array<any>|undefined|null} actors **未过滤的** catalog.actors（不能传 assistantAllowed 过滤后的）
 * @param {string} baseId 基础干员 id（`char_1041_angel2`）
 * @param {string} [skinId] 已选皮肤 id（`char_1041_angel2@iteration#6`）；空串/缺省表示「默认」
 * @returns {any|null}
 */
export function assistantActorFor(actors, baseId, skinId){
  if(!Array.isArray(actors))return null;
  const base=typeof baseId==='string'&&baseId?baseId:'';
  const skin=typeof skinId==='string'&&skinId?skinId:'';
  if(skin){
    const hit=actors.find(a=>a&&a.id===skin);
    if(hit)return hit;
  }
  return base?actors.find(a=>a&&a.id===base)||null:null;
}
