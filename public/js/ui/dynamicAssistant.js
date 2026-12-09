import { packReady } from '../resourcePacks.js';
import {useEffect,useRef} from '../../vendor/hooks.module.js';
import {html} from './components.js';
import { ensurePixi as runtime, releaseGl } from '../render/app/pixi.js';
import { createAssistantSpine, loadAssistantSpine } from './assistantSpine.js';
import { AssistantEffects } from './assistantEffects.js';
import { loadPref } from '../store.js';
import { lobbyQuality } from './lobbyQuality.js';
export const hasDynamicAssistant = actor => !!actor?.dynamic && packReady('dynamic');
export function DynamicAssistant({actor,position,onReady,paused=false}){
 const pausedRef=useRef(paused),syncVisibility=useRef(null);pausedRef.current=paused;
 useEffect(()=>{syncVisibility.current?.();},[paused]);
 const host=useRef(null),pose=useRef(position);pose.current=position;
 const available=hasDynamicAssistant(actor);
 useEffect(()=>{
  const el=host.current;
  let alive=true,app=null,observer=null,effects=null,stopVisibility=null,stopInteract=null;
  const dispose=()=>{
   observer?.disconnect();observer=null;stopVisibility?.();stopVisibility=null;stopInteract?.();stopInteract=null;
   effects?.destroy();effects=null;
   if(app){try{releaseGl(app.renderer);}catch{/* ignore */}try{app.destroy(true,{children:true,texture:false,baseTexture:false});}catch{/* ignore */}app=null;}
   el._backdrop?.remove?.();
   delete el._app;delete el._spine;delete el._effects;delete el._backdrop;
  };
  onReady(false);
  delete el.dataset.loaded;delete el.dataset.error;delete el.dataset.animation;delete el.dataset.effects;delete el.dataset.effectsError;
  // Atlas alpha and path-chain rotation are corrected by the exporter/vendor patch.
  if(!available)return;
  runtime().then(async P=>{
   const data=await loadAssistantSpine(P,actor.dynamic,()=>alive);if(!alive)return;
   const quality=lobbyQuality({low:loadPref('settings',{}).quality==='low'});
   // 背景板图层：DOM 顺序在 canvas 之前 ⇒ 位于 canvas 下方。只在有 actor.backdrop 时创建。
   if(actor.backdrop){const bd=document.createElement('img');bd.className='lobby-dynamic-assistant__backdrop';bd.src=actor.backdrop;bd.alt='';bd.decoding='async';el.appendChild(bd);el._backdrop=bd;}
      app=new P.Application({width:el.clientWidth,height:el.clientHeight,backgroundAlpha:0,antialias:true,resolution:quality.resolution,autoDensity:true});el.appendChild(app.view);el._app=app;
   el.dataset.mobile=String(quality.mobile);
   const sp=createAssistantSpine(P,data.spineData||data);app.stage.addChild(sp);el._spine=sp;
   const clips=sp.spineData.animations,idle=clips.find(a=>/^idle$/i.test(a.name))||clips.find(a=>/idle|loop/i.test(a.name))||clips[0];
   if(idle)sp.state.setAnimation(0,idle.name,true);sp.update(0);const bounds=sp.getLocalBounds();
   // ★ 2026-11-21（第 9 轮·项 4）：place() 原本在 ticker 里**每帧**无条件重算并写 scale/position。
   //   每帧写 4 个变换属性会让合成层每帧失效，与「鼠标跟随」的 CSS transform 抢同一层，
   //   实测表现为跟随时的抖动 ⇒ 改成只在真正变化时才写。
   //
   // ★★ 2026-11-29（顺带修的第二个问题；**不是**「腿部拉长」的成因，别混在一起看）：
   //   上一版的 key 只有 `w/h/x/y/scale`，**不含 bounds**。但 bounds 不是常量 ——
   //   idle 动画里裙摆/披风在动，实测 20 次采样：
   //     height 1593.87 … 1597.52（漂移 **3.65px**）
   //     width  1952.92 … 1959.11（漂移 **6.19px**）
   //   scale 是 `h*1.04/bounds.height` 算出来的，bounds 变了 scale 就该变；key 没变 ⇒
   //   缩放被冻在首帧那个值上，而骨骼每帧仍在摆动 ⇒ **纵向比例与包围盒脱钩**，
   //   表现为整体缩放与包围盒轻微脱钩（±0.2% 级别，肉眼很难直接看出来）。
   //   ⇒ 把 bounds.height 计进 key。bounds 稳定时仍然不写（保留性能意图），
   //     漂移时按新值重算。
   //   ★ 「腿部拉成细柱」是另一个独立缺陷：atlas 里 `rotate: true` 的 mesh 附件
   //     （Angel_L_Leg / Angel_L_Calf，texture.rotate=6 ⇒ frame 478x202 而 orig 202x478）
   //     在 pixi-spine 4.0.6 下 UV 与顶点尺寸不匹配，与这里的缩放无关。未修。
   /** 背景板：骨架里没有这张图（每个皮肤 bundle 里的大背景纹理都不在任何 atlas 页内，
    *  所以 Spine 渲染不出来）。这里把它作为一个 DOM 图层叠在 canvas 下面。
    *
    * ★ 2026-11-29 修两个断链（用户报「背景缺失」）：
    *   ① 原来 placeBackdrop() 只在 place() 内部调用，而 place() 有 key 缓存
    *      （`if(key===lastKey) return`）⇒ key 一命中就**根本轮不到背景板**。
    *      现在改由 ticker 每帧独立调用。
    *   ② 原来用首帧的 `bounds` 定位，但角色在动 ⇒ 背景板不会跟。改用 `sp.getBounds()`
    *      取**当前世界包围盒**，跟着角色走。
    *   成本：只写 4 个 style，比 getLocalBounds 便宜一个数量级，可以每帧做。 */
   const placeBackdrop=()=>{const img=el._backdrop;if(!img)return;
    let gb=null;
    try { gb=sp.getBounds ? sp.getBounds() : null; } catch(e) { gb=null; }
    if(!gb||!isFinite(gb.width)||gb.width<=0||gb.height<=0) return;
    // ★ 2026-11-29（用户报「新约能天使另一个皮肤背景和预览图不一样」）：
    //   原实现把骨架包围盒的 width/height 直接当成背景板的尺寸 ⇒ **强制拉伸到角色比例**。
    //   角色包围盒是纵向的（约 1.22 宽高比），而背景素材多为正方形或横向
    //   （如 char_1041_angel2_iteration_6.webp 是 2048×2048）⇒ 实测被拉成 474×755
    //   （比例 0.628），横向的露台栏杆被扯成竖条。
    //   改法：尺寸由**素材自身比例**决定，只借角色包围盒的**高度**与中心点。
    //   素材尚未解码时 naturalWidth 为 0，此时跳过（下一帧再来），不写错比例。
    const natW=img.naturalWidth, natH=img.naturalHeight;
    if(!natW||!natH) return;
    // pad 1.18：骨架 bounds 只框住角色与散落零件，原版背景板铺得更大一圈。
    const pad=1.18, bh=gb.height*pad, bw=bh*(natW/natH);
    const cx=gb.x+gb.width/2, cy=gb.y+gb.height/2;
    img.style.left=(cx-bw/2)+'px';img.style.top=(cy-bh/2)+'px';
    img.style.width=bw+'px';img.style.height=bh+'px';};
   let lastKey = '';
   const place=()=>{const w=el.clientWidth,h=el.clientHeight,p=pose.current;
    // ★ 2026-11-29 回退：上一版把 bounds 四项塞进了 key，于是**每帧都要
    //   sp.getLocalBounds()**（849 根骨骼的包围盒）。实测这会让主界面助理「推不动」。
    //   bounds 是 idle 首帧取的静态值，本来就不该进 key —— 撤销。
    // 关键：key 只认 pose 与容器尺寸，命中即返回。
    const key=w+'x'+h+':'+p.x+':'+p.y+':'+p.scale;
    if(key===lastKey)return; lastKey=key;
    const scale=h*1.04*p.scale/Math.max(1,bounds.height);sp.scale.set(scale,-scale);sp.position.set(w*p.x/100-(bounds.x+bounds.width/2)*scale,h*p.y/100+(bounds.y+bounds.height)*scale);};
   observer=new ResizeObserver(()=>{app.renderer.resize(el.clientWidth,el.clientHeight);place();});observer.observe(el);
   const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;sp.autoUpdate=false;
   app.ticker.add(()=>{if(!reduced)sp.update(Math.min(.05,app.ticker.deltaMS/1000));place();placeBackdrop();});place();placeBackdrop();app.ticker.maxFPS=30;
   // ★ 2026-11-17（第 4 轮·立绘卡顿）：stop()/start() 必须幂等。
   //   原来这个函数每次调用都无条件 app.stop() 或 sp.lastTime=0+app.start()。
   //   实测一次「进出干员调配」就让 stops/starts 各涨 5 次（5 次 WebGL ticker 停机重启 +
   //   5 次合成层切换）—— 这才是返回主页时立绘卡一下的来源。
   //   已实测 trackTime 在暂停前后连续无跳变（179.84 → 180.01 → 180.79），所以不是动画时间问题。
   //   sp.lastTime=0 只在「从暂停真正恢复」那一次做；重复清零会让每帧都被当首帧，反而丢掉步进。
   const wantRun=()=>!(document.hidden||pausedRef.current);
   let running=wantRun(); // 先按当下状态定好，避免首次 visibility() 白跑一次
   const visibility=()=>{
    const w=wantRun();
    if(w===running)return; // 状态没变就什么都不做 —— 本次修复的核心
    running=w;
    if(w){sp.lastTime=0;app.start();}else app.stop();
   };
   document.addEventListener('visibilitychange',visibility);syncVisibility.current=visibility;stopVisibility=()=>{document.removeEventListener('visibilitychange',visibility);if(syncVisibility.current===visibility)syncVisibility.current=null;};visibility();
   if(matchMedia('(prefers-reduced-motion: reduce)').matches){sp.autoUpdate=false;}
   let interacting=false,finishMotion=null,effectTimer=null;
   const complete=()=>{interacting=false;delete el.dataset.interacting;const done=finishMotion;finishMotion=null;clearTimeout(effectTimer);effectTimer=null;done?.();};
   const interact=event=>{
    if(interacting||reduced)return;
    const clip=clips.find(a=>/^interact$/i.test(a.name));
    if(!clip&&!effects)return;
    interacting=true;el.dataset.interacting='true';
    if(event.detail){event.detail.started=true;finishMotion=event.detail.complete;}
    effects?.play(3);
    if(clip){
     const entry=sp.state.setAnimation(0,clip.name,false);
     entry.listener={complete};
     if(idle)sp.state.addAnimation(0,idle.name,true,0);
    }else effectTimer=setTimeout(complete,3000);
   };
   el.addEventListener('assistant-interact',interact);
   stopInteract=()=>{el.removeEventListener('assistant-interact',interact);complete();};
   if(actor.nativeFx&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    effects=new AssistantEffects(P,app,sp,actor.nativeFx,{lite:quality.lite,particleBudget:quality.particleBudget});el._effects=effects;
    effects.init().then(ok=>{if(alive)el.dataset.effects=ok?'ready':'unavailable';}).catch(error=>{if(alive)el.dataset.effectsError=error.message;});
   }
   el.dataset.loaded=actor.id;el.dataset.animation=idle?.name||'';onReady(true);
  }).catch(e=>{if(alive){dispose();el.dataset.error=e.message;onReady(false);}});
  return()=>{alive=false;dispose();};
 },[actor?.id,actor?.dynamic,actor?.nativeFx,available]);
 return html`<div class="lobby-dynamic-assistant" ref=${host}></div>`;
}
