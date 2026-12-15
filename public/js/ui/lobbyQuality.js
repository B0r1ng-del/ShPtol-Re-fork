import { getLogicalViewport } from './viewportScale.js';
import { memoryBudget } from '../memoryBudget.js';
/** Keep portrait edges sharp without allocating an unbounded high-DPI framebuffer. */
export function lobbyQuality({width,height,dpr=devicePixelRatio||1,
  touch=matchMedia('(pointer: coarse)').matches,low=false}={}) {
  const vp=(width==null||height==null)?getLogicalViewport():null;
  const w=width??vp.width, h=height??vp.height;
  const mobile=touch && Math.min(w,h)<=900;
  const cap=memoryBudget.getProfile().assistantMaxDpr||2;
  return {mobile,lite:low||mobile,fps:30,ambientFps:mobile?20:30,
    resolution:Math.max(1,Math.min(dpr,2,cap,Math.sqrt(2400000/Math.max(1,w*h)))),
    particleBudget:mobile?400:Infinity};
}
