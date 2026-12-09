// 「协议已失效」 — the dialog the event shows when the player's own LP runs out while the team plays on.
//
// ★ 第 184 轮批次 1：面板外观整体交给原版 prefab `self_dead_dialog`（ui/nativeAutocheUi.js NativeDownedPlate）。
//   原先这一层是「Modal + CSS 手绘底板 + 四角叉 + 内联 SVG 像素脸」——照着原版描的仿件。
//   原版自己就有：bg(sprite_white 染色压暗) / bg_mask 1000×520 装饰底 / dec_cross 552×203 十字 /
//   group_main 图标组(icon_01 图标 + icon_04 脸 + icon_text 两段贴图字) / btn_continue 与 btn_end 两枚 250×86 按钮美术。
//   那个「像素脸」在原版里是 icon_04 贴图，不是画出来的 ⇒ PIX / pixPath 一并删除（它们只服务于手绘仿件）。
//
// 保留在本文件的只有**语义**：什么时候该弹（downedDue）、只弹一次、离开走 ExitModal。
// 官方第二个按钮是「前往结算」；本项目一局只在终局结算，所以这里接到既有的 离开模拟（ui/matchChrome.js ExitModal）。
import { useEffect, useRef } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { NativeDownedPlate, preloadNativeAutocheUi } from './nativeAutocheUi.js';
import { t } from '../../../shared/i18n.js';

/** Whether the prefab is in: null = not fetched yet, false = missing or still loading. */
let prefabIn = null;

/** True once self_dead_dialog is in: without the prefab screens/game.js keeps 0.3.0's toast and pill only. */
export const downedArtReady = () => prefabIn === true;

/** Fetch the layouts pack when the match screen opens (screens/game.js, once per page). A missing pack never turns ready. */
export function preloadDownedArt() {
  if (prefabIn !== null) return;
  prefabIn = false;
  preloadNativeAutocheUi()
    .then((m) => { prefabIn = !!(m && m.layouts && m.layouts.self_dead_dialog); })
    .catch(() => {});
}

/**
 * Whether the dialog is due: the player's own `alive` just turned false (not a spectator seat, not a reload that finds
 * the player out already) and a teammate is still in — when the whole team falls the match ends instead.
 * @param {{ was: boolean|undefined, alive: boolean, spectator: boolean, pub: any, myId: string|null }} o
 */
export function downedDue({ was, alive, spectator, pub, myId }) {
  if (spectator || was !== true || alive !== false) return false;
  const players = Array.isArray(pub?.players) ? pub.players : [];
  return players.some((p) => p && p.playerId !== myId && p.alive !== false);
}

/**
 * The 协议已失效 dialog.
 * @param {{ open: boolean, onWatch: Function, onLeave: Function }} props
 */
export function DownedPlate({ open, onWatch, onLeave }) {
  const rootRef = useRef(null);
  const onWatchRef = useRef(onWatch);
  onWatchRef.current = onWatch;

  useEffect(() => {
    if (!open) return undefined;
    const focusTarget = () => {
      const btn = rootRef.current?.querySelector?.('[data-native-path$="/btn_continue"]');
      if (btn && typeof btn.focus === 'function') btn.focus({ preventScroll: true });
      else rootRef.current?.focus?.({ preventScroll: true });
    };
    focusTarget();
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(focusTarget) : 0;
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onWatchRef.current?.();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  if (!open) return null;
  // Esc 与「继续观战」同义（原版也是点面板外/继续往下走即观战）；离开则走既有 ExitModal。
  return html`<div ref=${rootRef} tabindex="-1" class="downm-root" role="dialog" aria-modal="true" aria-label=${t('协议已失效')} onKeyDown=${(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onWatch?.(); } }}><${NativeDownedPlate} watch=${t('继续观战')} leave=${t('离开模拟')} dead=${t('协议已失效')} onWatch=${onWatch} onLeave=${onLeave} /></div>`;
}
