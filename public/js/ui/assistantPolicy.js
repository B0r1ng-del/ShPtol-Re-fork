// ★ 2026-11-28（用户原话：「你给主界面助理菜单里的皮肤添加接口啊，我点击切换皮肤之后，还是原皮肤」）：
//   皮肤助理**重新放开**。这份名单原是 owner 在 2026-10-25 手工加的黑名单，把 catalog.json 里
//   `char_xxx@skin#n` 形态的皮肤助理全部挡掉了 —— `lobbyScene.js` 用 `assistantAllowed` 过滤
//   「选择列表」，所以当时主界面助理永远只能在基础干员里选，**选了皮肤也没有任何东西去消费它**。
//
//   皮肤立绘资源其实一直都在：`public/assets/local/assistant/char_1041_angel2_iteration_6/` 里有完整的
//   skel+atlas+png，catalog 里 `char_1041_angel2@iteration#6` 那条的 `dynamic` 已经指向它，`name` 也已经
//   是「新约能天使 · 寻翼之歌」。也就是说**不缺资源，缺的是把选择接上去**。
//
//   ⇒ 这里保留 `assistantAllowed` 与名单（选择列表仍然只列基础干员，避免同一个干员出现两次），
//     但新增 `assistantActorFor`：按「干员 id + 已选皮肤」在**未过滤的**完整 catalog 里找皮肤专属那条。
//     真正决定用哪条 actor 的是 `lobbyScene.js` 的 `actor`，不是这个名单。
//
// ★ 2026-12-12（用户原话：「把我框选出来的主界面助理剔除」）：第一批**基础干员 id** 进了这份名单。
//   此前 11 条全是皮肤 id，机制只被当作「列表去重」；从这一批起它同时承担「整个助理下线」。
//   ⇒ 因此新增 `resolveAssistantId`：被剔除的 id（无论基础还是皮肤形态）都要能回退到一个仍然可用的助理，
//     否则用户在选中状态下被剔除会得到「主界面还画着他、列表里却再也找不到他」的死状态。
//   剔除只影响前端选择与渲染，`public/assets/local/assistant/` 的素材一律保留（游戏美术不入 git，删了
//   只能从 H:\\Arknights 重导，而这里改一行常量就能回滚）。
export const REMOVED_ASSISTANTS=Object.freeze([
  "char_1012_skadi2@iteration#2",
  "char_1016_agoat2@epoque#34",
  "char_1016_agoat2@epoque#57",
  "char_1035_wisdel@sale#14",
  "char_1041_angel2@iteration#6",
  "char_113_cqbw@epoque#7",
  "char_2023_ling@nian#12",
  "char_2024_chyue@cfa#1",
  "char_249_mlyss@boc#8",
  "char_4064_mlynar@epoque#28",
  "char_4134_cetsyr@epoque#50",
  // 2026-12-12：整名下线的 5 位基础干员（用户截图框选）。
  "char_1044_hsgma2",
  "char_1045_svash2",
  "char_249_mlyss",
  "char_4058_pepe",
  "char_4064_mlynar",
  // 与上面 5 位对应的皮肤形态。catalog 当前只有 mlyss@boc#8 / mlynar@epoque#28 两条（已在上面），
  // 其余 4 条按对称预置：一旦 catalog 收进对应皮肤，selected 的就仍是「已下线」的干员。
  "char_1044_hsgma2@whirlwind#11",
  "char_1045_svash2@sale#20",
  "char_249_mlyss@ambiencesynesthesia#6",
  "char_4058_pepe@sightseer#2",
]);
const removed=new Set(REMOVED_ASSISTANTS);
/**
 * 皮肤子页签里**没有动态立绘**因而不该出现的皮肤。
 *
 * ★ 2026-12-12（用户原话：「没有动态皮肤的皮肤选项就补全动态实在补不全的就删除选项」）：
 *   皮肤有没有动态，取决于**客户端有没有那个 bundle**，不看 `data/assets.json` —— 清单里有某皮肤
 *   跟它有动态是两件事。命名规则是 `X@skin#n` → `arts/dynchars/X_skin#n.ab`。
 *
 * 目前只有一条：
 *   `char_1035_wisdel@game#9`（维什戴尔 · 绝对主角）。`H:/Arknights` 的 dynchars 里 1035 只有
 *   `char_1035_wisdel_2.ab`（默认）与 `char_1035_wisdel_sale#14.ab`（超新星），**没有 _game 包**，
 *   全目录搜 `_game` 零命中 => 补不了，只能让它不出现在选项里。
 *
 * ★ 只能过滤在**主界面这一层**：`availableSkins`（`skins.js`）同时被「物资搭配处」的皮肤选择器
 *   （`skinPicker.js`）与工作室（`studio/js/editors/skins.js`）使用 —— 在那里「没有动态」完全正常。
 */
export const NO_DYNAMIC_SKINS=Object.freeze([
  "char_1035_wisdel@game#9",
]);
const noDynSkins=new Set(NO_DYNAMIC_SKINS);
/** 主界面皮肤子页签的行过滤：默认行（id 为空串）永远保留。 */
export const assistantSkinAllowed=skinId=>!skinId||!noDynSkins.has(skinId);
/** 助理选择列表的过滤：同一个干员的皮肤形态不进列表，否则一个干员会出现两次。 */
export const assistantAllowed=actor=>!removed.has(actor.id);
/** 皮肤 id → 基础 id（只在皮肤形态被剔除时才拆；其余原样返回）。 */
export const normalizeAssistant=id=>removed.has(id)?id.split('@')[0]:id;

/** 被剔除的助理回退到这里。必须是一个**始终可用**的助理：`lobbyScene` 的 actorId 缺省值就是它。 */
export const FALLBACK_ASSISTANT='char_1023_ghost2';

/**
 * 已保存的 actorId → 真正可以用的 actorId。
 *
 * 用户可能正选中一位被剔除的助理（截图里的凛御银灰就是选中态）。他在列表里再也选不回来，所以
 * 读盘时就要落到 `FALLBACK_ASSISTANT`，而不是保留一个「能渲染但选不回」的 id。
 *
 * @param {string} id 已保存的 actorId（基础或皮肤形态）
 * @returns {string}
 */
export const resolveAssistantId=id=>{
  if(typeof id!=='string'||!id)return FALLBACK_ASSISTANT;
  if(!removed.has(id))return id;
  const base=id.split('@')[0];
  return removed.has(base)?FALLBACK_ASSISTANT:base;
};

/**
 * 皮肤选择 → 实际要渲染的 actor。
 *
 * 皮肤的 id 就是 catalog 里那条 actor 的 id（`char_1041_angel2@iteration#6`），所以「按已选皮肤找 actor」
 * 就是按 id 精确找。找不到（皮肤没有专属动态立绘、或皮肤不是助理资源）就退回基础干员那条 —— 此时主界面
 * 立绘仍是原样，但**不会坏**，这是本函数唯一允许的降级。
 *
 * ★ 2026-12-12：本函数读的是**未过滤的** catalog，所以被剔除的 actor 在这里仍然找得到。调用方必须先
 *   过 `resolveAssistantId`（`lobbyScene` 就是这么做的），否则「剔除」会在渲染侧漏掉。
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
