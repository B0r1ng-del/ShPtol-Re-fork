// 长按拖动（用户要求）——原本长在 ui/detailPanel.js 里的内部 hook，第 166 轮提成共享模块，
// 让局内其他同类面板（核心盟约弹窗 .bpop，ui/bondStrip.js）复用同一套手势，不必各写一份。
//
// 行为（与提取前逐字一致，不去"顺手优化"它 —— 里面几条注释都是踩出来的）：
//   · 未长按前 —— 完全不拦指针，面板里的滚动、点击、悬停全部照旧（这是最容易被写坏的地方：
//     一旦无条件 preventDefault，.dpanel__scroll 就滚不动了）。
//   · 按下 2 秒 —— 类名 is-dragging 挂上，之后 pointermove 才被接管。
//   · 拖动中用像素位移写 left/top（先把当前 rect 固化成 px，避免 rem/right 锚点混算）。
//   · 松手保留位置；拖动中被中断（pointercancel / 失焦）同样收尾，不留半截状态。
//
// 位移被夹在视口内，且至少留 DRAG_KEEP 像素可见，防止拖出屏幕找不回来。
//
// 调用方只需：const ref = useRef(null); useLongPressDrag(ref, enabled); 并把 ref 挂到那个
// position:absolute 的面板根节点上；CSS 侧自行给 .is-hold / .is-dragging 写视觉与指针行为。
import { useEffect } from '../../vendor/hooks.module.js';
import { getLogicalViewport, toLogicalPoint, toLogicalRect } from './viewportScale.js';

// ★ 2000ms 是第 166 轮之前的旧值：用户反馈「不行我拖不动」——按住后手先动一下就被当成误触、
//   长按直接取消，鼠标用户几乎不可能「一动不动按满 2 秒」。降到 600ms（仍明显长于点击，不会误触）。
export const DRAG_HOLD_MS = 600;
export const DRAG_KEEP = 48;

export function useLongPressDrag(ref, enabled) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return undefined;
    let holdTimer = null;
    let armed = false;      // 长按已达成，下一次 move 即可拖
    let dragging = false;
    let startX = 0, startY = 0;
    let originLeft = 0, originTop = 0;
    let hostRect = null;

    const clearHold = () => {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    };
    const release = () => {
      clearHold();
      armed = false;
      if (dragging) {
        dragging = false;
        el.classList.remove('is-dragging');
        el.dataset.dragged = '1';
      }
    };
    const onDown = (e) => {
      // 只认主键 / 单指，且不抢面板里本来就该响应的控件
      if (e.button != null && e.button !== 0) return;
      if (e.target.closest?.('.dpanel__close, .bpop__close, button, a, input, select, textarea')) return;
      const pt = toLogicalPoint(e.clientX, e.clientY);
      startX = pt.x; startY = pt.y;
      const r = toLogicalRect(el); if (!r) return;
      const vp = getLogicalViewport();
      const host = el.offsetParent instanceof Element ? toLogicalRect(el.offsetParent) : { left: 0, top: 0, width: vp.width, height: vp.height };
      hostRect = host;
      originLeft = r.left - host.left;
      originTop = r.top - host.top;
      clearHold();
      holdTimer = setTimeout(() => {
        armed = true;
        el.classList.add('is-hold');
      }, DRAG_HOLD_MS);
      // 不 preventDefault：先让内部滚动/点击正常工作
      // ★ setPointerCapture 在指针已失效时抛 NotFoundError —— 它若在计时器之前炸掉，
      //   长按定时器就永远不会被登记。必须吞掉异常，捕获失败也不影响长按。
      try { el.setPointerCapture?.(e.pointerId); } catch { /* 指针已失效，忽略 */ }
    };
    const onMove = (e) => {
      const pt = toLogicalPoint(e.clientX, e.clientY);
      if (!armed) {
        // ★★ 用户反馈「不行我拖不动」的根因就在这里：原实现在「长按未达成时移动」就 clearHold()，
        //   而人的本能是「按住就开始拖」——指针先动 ⇒ 长按被自己取消 ⇒ 永远进不了拖动。
        //   现在：鼠标按住期间的移动**不影响**长按计时（指针不动只是理想，不是前提）。
        //   只有触摸（触屏上下滑是滚动）才保留 24px 取消，免得把滚动抢成拖动。
        if (holdTimer && e.pointerType === 'touch'
          && (Math.abs(pt.x - startX) > 24 || Math.abs(pt.y - startY) > 24)) clearHold();
        return;
      }
      if (!dragging) {
        dragging = true;
        // ★ 长按达成的那一帧就掐断默认行为：滚动容器一旦拿到这次 move 就会开始滚动，
        //   面板的 left/top 改动被 scrollTop 抵掉，观感就是「拖不动」。
        e.preventDefault();
        el.style.touchAction = 'none';
        el.style.userSelect = 'none';
        el.classList.remove('is-hold');
        el.classList.add('is-dragging');
        // 固化像素尺寸，避免拖动时被 right/bottom 锚点牵回原位
        el.style.width = el.offsetWidth + 'px';
        el.style.height = el.offsetHeight + 'px';
        el.style.right = 'auto';
        el.style.bottom = 'auto';
      }
      e.preventDefault();
      const w = el.offsetWidth;
      const vp = getLogicalViewport();
      const hostW = hostRect ? hostRect.width : vp.width;
      const hostH = hostRect ? hostRect.height : vp.height;
      let nl = originLeft + (pt.x - startX);
      let nt = originTop + (pt.y - startY);
      nl = Math.max(DRAG_KEEP - w, Math.min(hostW - DRAG_KEEP, nl));
      nt = Math.max(0, Math.min(hostH - DRAG_KEEP, nt));
      el.style.left = Math.round(nl) + 'px';
      el.style.top = Math.round(nt) + 'px';
    };
    const onUp = () => release();

    // ★ 一律 capture 阶段：面板内部 .dpanel__scroll 是滚动容器，冒泡阶段可能被它先消费掉。
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointermove', onMove, true);
    el.addEventListener('pointerup', onUp, true);
    el.addEventListener('pointercancel', onUp, true);
    window.addEventListener('blur', onUp);
    return () => {
      release();
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointermove', onMove, true);
      el.removeEventListener('pointerup', onUp, true);
      el.removeEventListener('pointercancel', onUp, true);
      window.removeEventListener('blur', onUp);
    };
  }, [ref, enabled]);
}
