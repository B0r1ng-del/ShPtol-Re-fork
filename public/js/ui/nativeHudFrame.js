import {h} from '../../vendor/preact.module.js';
import {useLayoutEffect,useRef} from '../../vendor/hooks.module.js';

// Align frame_left's horizontal rails with frame_mid_normal's left/right wings (top 0.000px, bottom 0.002px delta).
export const HUD_FRAME_LEFT_Y = 16.375;
export const HUD_FRAME_LEFT_H = 29.85;

const DEFAULT_FRAME_KEYS = ['frame_left_3393385916229985300','frame_mid_normal_7661096138171696378'];
const frameImgCache = new Map();

function loadCachedImage(url){
 let img=frameImgCache.get(url);
 if(img&&img.complete&&img.naturalWidth===0){
  frameImgCache.delete(url);
  img=null;
 }
 if(!img){
  img=new Image();
  img.src=url;
  frameImgCache.set(url,img);
 }
 return img;
}

/** Unity's sliced sprite, rendered in one canvas so adjacent pieces share one pixel grid. */
export function nativeSliceRects(sw,sh,border,x,y,width,height){
 const [l,b,r,t]=border,fx=width<l+r?width/(l+r):1,fy=height<t+b?height/(t+b):1;
 const sx=[0,l,sw-r,sw],sy=[0,t,sh-b,sh];
 const dx=[x,x+l*fx,x+width-r*fx,x+width],dy=[y,y+t*fy,y+height-b*fy,y+height],out=[];
 for(let j=0;j<3;j++)for(let i=0;i<3;i++)if(sx[i+1]>sx[i]&&sy[j+1]>sy[j]&&dx[i+1]>dx[i]&&dy[j+1]>dy[j])out.push([sx[i],sy[j],sx[i+1]-sx[i],sy[j+1]-sy[j],dx[i],dy[j],dx[i+1]-dx[i],dy[j+1]-dy[j]]);
 return out;
}

export function NativeHudFrame({m=null,scale=1,sprites=null}){
 const ref=useRef(null);
 const leftEntry=sprites?.[0]||m?.sprites?.[DEFAULT_FRAME_KEYS[0]]||null;
 const midEntry=sprites?.[1]||m?.sprites?.[DEFAULT_FRAME_KEYS[1]]||null;
 const leftUrl=leftEntry?.url||'', midUrl=midEntry?.url||'';
 useLayoutEffect(()=>{
  const canvas=ref.current;
  if(!canvas||!leftEntry||!midEntry||!leftUrl||!midUrl)return undefined;
  let alive=true;
  const entries=[leftEntry,midEntry];
  const imgs=[loadCachedImage(leftUrl),loadCachedImage(midUrl)];
  const paint=()=>{
   if(!alive||!ref.current)return;
   if(!imgs[0].naturalWidth||!imgs[1].naturalWidth)return;
   const dpr=Math.max(2,Math.ceil(scale*(globalThis.devicePixelRatio||1)));
   canvas.width=482*dpr;canvas.height=56*dpr;
   const ctx=canvas.getContext('2d');
   if(!ctx)return;
   ctx.setTransform(dpr,0,0,dpr,0,0);
   ctx.clearRect(0,0,482,56);
   const draw=(i,x,y,w,height)=>{for(const rect of nativeSliceRects(...entries[i].size,entries[i].border,x,y,w,height))ctx.drawImage(imgs[i],...rect);};
   draw(1,149.5,2.5,183,51);
   draw(0,0,HUD_FRAME_LEFT_Y,149.5,HUD_FRAME_LEFT_H);
   ctx.save();ctx.translate(482,0);ctx.scale(-1,1);draw(0,0,HUD_FRAME_LEFT_Y,149.5,HUD_FRAME_LEFT_H);ctx.restore();
  };
  if(imgs[0].complete&&imgs[0].naturalWidth>0&&imgs[1].complete&&imgs[1].naturalWidth>0){
   paint();
   return()=>{alive=false;};
  }
  const onLoad=()=>{if(imgs[0].complete&&imgs[0].naturalWidth>0&&imgs[1].complete&&imgs[1].naturalWidth>0)paint();};
  const onErr=i=>()=>{frameImgCache.delete(i===0?leftUrl:midUrl);};
  const e0=onErr(0),e1=onErr(1);
  imgs[0].addEventListener('load',onLoad);imgs[1].addEventListener('load',onLoad);
  imgs[0].addEventListener('error',e0);imgs[1].addEventListener('error',e1);
  return()=>{
   alive=false;
   imgs[0].removeEventListener('load',onLoad);imgs[1].removeEventListener('load',onLoad);
   imgs[0].removeEventListener('error',e0);imgs[1].removeEventListener('error',e1);
  };
 },[leftUrl,midUrl,scale]);
 return h('canvas',{ref,class:'native-hud-frame','aria-hidden':'true',style:{display:'block',width:'100%',height:'100%'}});
}
