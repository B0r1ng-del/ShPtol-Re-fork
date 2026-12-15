// 开场横幅播放期间的操作锁（动态 UI 的中央提示轨道）。
//
// ★ 需求（用户原话）：回合开始、联防阶段这些阶段开始时，屏幕中间都会播一段开场横幅，
//   类似的还有「全局作战目标」。这些横幅动画播完之前 —— 商店不能展开、干员不能落地、
//   敌人不能出门、玩家不能进行任何操作。
//
// 三类横幅（ui/dynamicUi/promptQueue.js 的 PROMPT_PRIORITY / BattlePromptHost.stepsForPrompt）：
//   GAME_START   全局作战目标   game_start_dialog_show
//   ROUND_START  回合开始       round_start_dialog_in → emoji loop → _out（out 在 2067ms 才启动）
//   UNITE        联防阶段       help_battle_dialog + emoji loop
//
// ★ 为什么是「状态锁」而不是各组件自己挂定时器：
//   横幅由 BattlePromptHost 播，操作入口在 screens/game.js，两者没有父子关系；
//   用模块级 signal 共享，避免 prop 逐层透传，也让测试能直接驱动。
//
// ★ 为什么不用「等 N 毫秒」：ROUND_START 的 out clip 在 2067ms 启动、还要再跑一段；
//   而服务端的 DELAYS.ROUND_START 只有 2000ms。写死时长一定会与真实动画脱节。
//   唯一正确的信号是 BattlePromptHost 的 onCenterIdle（中央轨道真正排空），
//   本模块只是那个信号的一个可被任意入口读取的落点。
let locked = false;
const subs = new Set();
/** 横幅正在播 ⇒ 所有操作入口应当关闭。 */
export const bannerBlocking = () => locked;
/**
 * 设置锁状态。幂等：重复设同一个值不会重复通知订阅者。
 * @param {boolean} on
 */
export function setBannerBlocking(on) {
  const next = !!on;
  if (locked === next) return;
  locked = next;
  for (const fn of [...subs]) {
    try { fn(next); } catch { /* 一个订阅者抛错不应拖垮其余入口 */ }
  }
}
/**
 * 订阅锁状态。当前已锁时立刻回调一次（组件挂载即需知道现状）。
 * @param {(on: boolean) => void} fn
 * @returns {() => void} 取消订阅
 */
export function onBannerBlocking(fn) {
  subs.add(fn);
  if (locked) {
    try { fn(true); } catch { /* 同上 */ }
  }
  return () => { subs.delete(fn); };
}
/** 仅测试用：复位到未锁。生产路径靠 setBannerBlocking(false) 与组件卸载清理。 */
export function __resetBannerLock() {
  locked = false;
  subs.clear();
}
