// i18n-ignore-file
import {assistantAllowed,assistantActorFor,assistantSkinAllowed,normalizeAssistant,resolveAssistantId} from './assistantPolicy.js';
import { createAssistantPlayback } from './assistantPlayback.js';
import { createAssistantInteraction } from './assistantInteraction.js';
import { lobbyQuality } from './lobbyQuality.js';
import { AssistantStage, hasDynamicAssistant } from './assistant/AssistantStage.js';
import { assistantPortrait } from './assistant/manifest.js';
import { useSettings } from './settings.js';
import { audio } from '../audio.js';
import { resolveAssistantSpeech, formatAssistantText } from './assistantSpeech.js';
import { identity } from '../net.js';
import {useEffect,useMemo,useRef,useState} from '../../vendor/hooks.module.js';
import {html,Modal,Button} from './components.js';
import {portal as Portal} from './portalLite.js';
import {loadPref,savePref,useStore} from '../store.js';
import {t} from '../../../shared/i18n.js';
import { getLogicalViewport, toLogicalDelta, toLogicalPoint } from './viewportScale.js';
import {useData} from '../data.js';
import {availableSkins,skinsStore,setSkin,clearSkin,SKINS_KEY} from './skins.js';

export function LobbyScene({picker,onClose,paused=false,occluded=false,swallow=false}){
 const [editing,setEditing]=useState(null),dragging=useRef(null),effectivePaused=paused&&!editing;
 const pausedRef=useRef(effectivePaused),syncAmbient=useRef(null);pausedRef.current=effectivePaused;
 useEffect(()=>{syncAmbient.current?.();},[effectivePaused]);
 useEffect(()=>{if(!editing)return;const escape=e=>{if(e.key==='Escape'){e.stopPropagation();setEditing(null);}};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);},[!!editing]);
 const playerName=useStore(s=>s.me?.name)||identity.loadName();
 const settings=useSettings();
 const [dialogue,setDialogue]=useState(null);
 const [interacting,setInteracting]=useState(false);
 const interaction=useRef(null);if(!interaction.current)interaction.current=createAssistantInteraction(setInteracting);
 const [actorQuery,setActorQuery]=useState('');
 // ★ `useData('backups')` 让 skinsOfActor 在资源清单就绪后及时重算皮肤列表。
 const gdReady=useData('backups');
 const localSkins=useStore(s=>s[SKINS_KEY],Object.is,skinsStore);
 const speech=useRef(null),talkIndex=useRef(0);if(!speech.current)speech.current=createAssistantPlayback();
 const [catalog,setCatalog]=useState(null);
 const [selected,setSelected]=useState(()=>loadPref('lobby.scene','69_g1_rivercrossing'));
 const [actorId,setActorId]=useState(()=>{const saved=loadPref('lobby.actor','char_1023_ghost2'),migrate=!loadPref('lobby.defaultAssistantV2',false),id=resolveAssistantId(normalizeAssistant(migrate&&saved==='char_1050_chen3'?'char_1023_ghost2':saved));if(id!==saved)savePref('lobby.actor',id);savePref('lobby.defaultAssistantV2',true);return id;});
 // ★ 2026-11-28（第 117 轮）：这两行**必须**在 actorId 的 useState 之后 ——
 //   放到前面会命中 TDZ，实测报 “Cannot access 'actorId' before initialization”，整个大厅白屏。
 const [portraitSkins,setPortraitSkins]=useState(()=>loadPref('lobby.portraitSkins',{})||{});
 const savedPortraitSkin=portraitSkins[actorId];
 const chosenSkinId=(savedPortraitSkin&&catalog?.actors.some(a=>a.id===savedPortraitSkin&&a.portrait)&&savedPortraitSkin)||(actorId&&localSkins&&localSkins[actorId])||'';
 // 该干员可选的皮肤行（首行是 {id:'',own:true}「默认」）。依赖 gdReady 是因为 availableSkins 读的是
// ★ 2026-12-12：再叠一层 assistantSkinAllowed —— 没有动态立绘的皮肤不进子页签（用户要求
//   「补不全的就删除选项」）。这层只能在这里：availableSkins 与物资搭配处、工作室共用。
 // data.get('assets') 这份组合后的清单（插件 overlay 合进去后才有 skins），不是 React state。
 const skinsOfActor=useMemo(()=>{
  if(!actorId)return [];
  const rows=availableSkins(actorId).filter(s=>s.playable!==false&&assistantSkinAllowed(s.id));
  const ids=new Set(rows.map(s=>s.id));
  const additional=(catalog?.actors||[]).filter(a=>a.portrait&&a.baseId===actorId&&assistantAllowed(a)&&assistantSkinAllowed(a.id)&&!ids.has(a.id));
  if(!additional.length)return rows;
  const defaults=rows.length?rows:[{id:'',own:true}];
  return [...defaults,...additional.map(a=>({id:a.id,name:a.name,portraitOnly:true}))];
 },[actorId,gdReady,catalog]);
 const chooseSkin=s=>{
  const next={...portraitSkins};
  if(s.portraitOnly)next[actorId]=s.id;
  else {
   delete next[actorId];
   if(s.id)setSkin(actorId,s.id);else clearSkin(actorId);
  }
  setPortraitSkins(next);
  savePref('lobby.portraitSkins',next);
 };
 const [dynamicError,setDynamicError]=useState('');
 const failedPortrait=useRef(null);
 const assistantReady=(available,error='',failedActor=null)=>{
  failedPortrait.current=!available&&error?failedActor:null;
  setDynamicError(error);
 };
 const [category,setCategory]=useState('scene'),[pickerTab,setPickerTab]=useState('assistant');
 const [position,setPosition]=useState(()=>loadPref('lobby.assistantPosition',{x:29,y:2,scale:1}));
 const adjust=(key,value)=>{const next={...position,[key]:Number(value)};setPosition(next);savePref('lobby.assistantPosition',next);};
 const livePosition=editing?.draft||position,scenePose=useRef(livePosition);scenePose.current=livePosition;
 const dragStart=e=>{if(e.button!==0||!editing)return;dragging.current={x:e.clientX,y:e.clientY,position:{...editing.draft}};e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault();};
 const dragMove=e=>{const start=dragging.current;if(!start)return;const vp=getLogicalViewport();setEditing(current=>current?{...current,draft:{...current.draft,x:Math.min(100,Math.max(0,start.position.x+toLogicalDelta(e.clientX-start.x)/Math.max(1,vp.width)*100)),y:Math.min(50,Math.max(-40,start.position.y+toLogicalDelta(e.clientY-start.y)/Math.max(1,vp.height)*100))}}:current);};
 const dragEnd=e=>{dragging.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);};
 const confirmPosition=()=>{if(!editing)return;setPosition(editing.draft);savePref('lobby.assistantPosition',editing.draft);setEditing(null);};
 const host=useRef(null),canvas=useRef(null);
 // ★ 2026-11-28（用户报「点击切换皮肤之后，还是原皮肤」）：这里**不能**再用 assistantAllowed 过滤整个
 //   catalog.actors —— 那会把 15 条 `char_xxx@skin#n` 皮肤助理连同它们的立绘/dynamic 一起丢掉，导致
 //   `actor` 永远只能命中基础干员，选皮肤等于没选。
 //   改为：完整 catalog 保留在 state 里；「选择列表」在用到的地方单独过滤（matchingActors / 计数）；
 //   真正要渲染哪条 actor 由 assistantActorFor(baseId, 已选皮肤) 决定。
 // ★ 2026-11-28（第 121 轮）：`cache:'no-cache'` 不可省。catalog.json 是**运行时数据**（插件 overlay 会合进来、
 //   用户也会改），而 server/http/files.js 给 .json 的是 `public, max-age=86400`；不带这个参数时浏览器会
 //   直接用一天内的旧副本 —— 实测改了 catalog 里的 `dynamic` 后页面仍渲染旧值，排查了很久才发现不是代码问题。
 //   `no-cache` 不是不缓存：它强制带 If-None-Match 回源校验，ETag 是内容哈希，未变时仍是 304，代价可忽略。
 useEffect(()=>{let live=true;fetch('/assets/lobby/catalog.json',{cache:'no-cache'}).then(r=>r.json()).then(j=>{if(live)setCatalog(j);}).catch(()=>{});return()=>{live=false;};},[]);
 const scene=catalog?.backgrounds?.find(s=>s.id===selected)||catalog?.backgrounds?.[0]||{id:'plain',weather:'none'};
 // ★ 已选皮肤决定渲染哪条 actor：皮肤在 catalog 里的 id 就是 `char_xxx@skin#n`，命中它就用那条（它的 image 与
 //   dynamic 已经是皮肤资源）；没命中退回基础干员那条。
 const actor=assistantActorFor(catalog?.actors,actorId,chosenSkinId);
 const portraitImage=assistantPortrait(actor)?.image;
 // 仅在菜单选项中过滤保留有动态立绘的助理（基础动态 + 有皮肤动态的基础干员）。
 // 2026-12-12：皮肤条目（`char_xxx@skin#n`）**一律不进这个网格** —— 皮肤是干员的从属选项，
 // 经右侧「皮肤」子页签切换（`availableSkins` + `setSkin`），在这里各占一格只会让同一干员出现多次。
 // 实测：整名下线 5 位 + 排除皮肤条目后为 16 项，每项都自带动态。`dynamicSkinBases` 必须保留 ——
 // 圣聆初雪与魔王本身没有动态，只靠皮肤动态留在这个网格里。别再写死人数，改完自己数一遍）；
 // 完整 catalog.actors 仍保留给 assistantActorFor，不影响实际游戏与已保存状态。
 const dynamicSkinSet=useMemo(()=>{
  const out=new Set();
  for(const a of catalog?.actors||[])if(a?.id?.includes('@')&&hasDynamicAssistant(a))out.add(a.id);
  return out;
 },[catalog]);
 const dynamicSkinBases=useMemo(()=>{
  const out=new Set();
  for(const a of catalog?.actors||[])if(a?.id?.includes('@')&&hasDynamicAssistant(a))out.add(a.baseId||a.id.split('@')[0]);
  return out;
 },[catalog]);
 const listActors=useMemo(()=>{
  const base=(catalog?.actors||[]).filter(a=>assistantAllowed(a)&&!a.id.includes('@')&&(hasDynamicAssistant(a)||dynamicSkinBases.has(a.id)));
  return [...base].sort((a,b)=>Number(hasDynamicAssistant(b))-Number(hasDynamicAssistant(a)));
 },[catalog,dynamicSkinBases]);
 const matchingActors=listActors.filter(a=>!actorQuery||a.name.toLocaleLowerCase().includes(actorQuery.toLocaleLowerCase()));
 const bgList=useMemo(()=>(catalog?.backgrounds||[]).filter(s=>(s.category||'scene')===category),[catalog,category]);
 useEffect(()=>{setDialogue(null);talkIndex.current=0;interaction.current.cancel();speech.current?.stop();return()=>{interaction.current.cancel();speech.current?.stop();};},[actorId]);
 const voiceOverridesKey=JSON.stringify(settings.voiceOverrides);
 useEffect(()=>{speech.current?.stop();},[settings.voiceLang,voiceOverridesKey]);
 useEffect(()=>speech.current?.volume(settings),[settings.muted,settings.voice]);
 useEffect(()=>{const stop=()=>{if(document.hidden)speech.current?.stop();};document.addEventListener('visibilitychange',stop);return()=>document.removeEventListener('visibilitychange',stop);},[]);
 const interact=()=>{
  if(!actor)return;
  const turn=interaction.current.begin();if(!turn)return;
  audio.stopVoice?.();
  const motion={started:false,complete:turn.motionDone};
  host.current?.querySelector('.lobby-dynamic-assistant')?.dispatchEvent(new CustomEvent('assistant-interact',{detail:motion}));
  if(!motion.started)turn.motionDone();
  const list=actor.dialogues||[],line=list[talkIndex.current++%Math.max(1,list.length)];
  setDialogue(line?.text ? line : null);
  const url=resolveAssistantSpeech(actor,line,settings,audio.getVoicePrefs?.());
  speech.current.play(url,settings).then(turn.speechDone);
 };

 useEffect(()=>{
  if(!scene||!canvas.current)return;
  const el=host.current,c=canvas.current,ctx=c.getContext('2d'),image=new Image(),texture=new Image(),cg=new Image();
  let id=0,last=0,phase=0,w=1,h=1,px=0,py=0,x=0,y=0,vx=0,vy=0,dead=false;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const profile=lobbyQuality({low:loadPref('settings',{})?.quality==='low'}),low=profile.lite;
  let drawn=0;
  const drops=Array.from({length:low?24:scene.weather==='rain'?90:55},(_,i)=>({x:(i*.618033)%1,y:(i*.414213)%1,z:.35+(i%7)/10}));
  const hasMotion=hasDynamicAssistant(actor);
  if(portraitImage&&!hasMotion)image.src=portraitImage;
  if(scene.category==='cg')cg.src=scene.image;
  if(scene.weather==='rain'||scene.weather==='snow')texture.src='/assets/lobby/'+scene.weather+'.webp';
  const resize=()=>{w=el.clientWidth;h=el.clientHeight;const d=profile.resolution;c.width=w*d;c.height=h*d;ctx.setTransform(d,0,0,d,0,0);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';};resize();
  const observer=new ResizeObserver(resize);observer.observe(el);
  // ★ 2026-11-21（第 14 轮·跟随重构）：事件驱动自愈。
  //   指针移动会重新启动已暂停的绘制循环。
  //   这样「跟随恢复」只依赖"用户移动鼠标"这一个必然事件，不再依赖「先进一次干员调配再退出」
  //   那种偶然的整页重新挂载 —— 后者正是旧实现唯一的救命稻草。
  // ★ 2026-11-21（第 15 轮·回到离线版原样）：上一轮在这里加过「!id 就 syncAmbient()」的自愈钩子。
  //   那是补丁，不是修复 —— 根因已在 frame() 里改对了（先判断 paused 再排队），
  //   move() 就该和离线演示版 :75 一样只记录指针位置。去掉补丁，避免"事件驱动重排"
  //   把 rAF 的生命周期又变成依赖用户动作。
  const move=e=>{if(profile.mobile)return;const pt=toLogicalPoint(e.clientX,e.clientY);px=(pt.x/w-.5);py=(pt.y/h-.5);};
  const reset=()=>{px=0;py=0;};window.addEventListener('pointermove',move,{passive:true});window.addEventListener('blur',reset);
  const frame=now=>{
   // ★ 2026-11-21（第 14 轮·跟随重构）：回到离线演示版 :78 的语义 ——
   //   「先判断再排队」，paused / hidden 时停排并把 id 清 0，不在 frame 里每帧空转。
   //   旧实现把重排提到判断之前，于是 paused 为真时每帧都写一次 --scene-x:0px；
   //   一旦某个浮层状态卡住（overlayBusy 卡 true），视差被永久钉在 0，
   //   且因循环从不停止，sync() 的「先 cancel 再 restart」也纠正不了它 ——
   //   这就是「必须开一次干员调配（整页重挂）才恢复」的真正机制。
   //   现在：paused → 归零一次 + 停排；恢复由两条独立路径负责，互不依赖 ——
   //     ① sync()（effectivePaused 变化时自动调用）② move()（用户移动鼠标，见上）。
   if(dead||pausedRef.current){id=0;return;}
   id=requestAnimationFrame(frame);
   if(document.hidden){last=now;id=0;return;}
   if(now-drawn<1000/profile.ambientFps-1)return;drawn=now;
   const dt=Math.min(.1,(now-(last||now))/1000);last=now;phase+=dt;
   vx+=(px*32-x)*dt*28;vy+=(py*20-y)*dt*28;vx*=Math.exp(-dt*8);vy*=Math.exp(-dt*8);x+=vx*dt;y+=vy*dt;
   el.style.setProperty('--scene-x',`${reduced?0:x*.5}px`);el.style.setProperty('--scene-y',`${reduced?0:y*.5}px`);
   const home=el.closest('.lobby-home');home?.style.setProperty('--float-x',`${reduced?0:x*.55}px`);home?.style.setProperty('--float-y',`${reduced?0:y*.55}px`);home?.style.setProperty('--float-ry',`${reduced?0:x*.16}deg`);home?.style.setProperty('--float-rx',`${reduced?0:-y*.13}deg`);
   ctx.clearRect(0,0,w,h);
   // Local illustration deformation around the visual centre; no fabricated Live2D rig.
   if(!profile.mobile&&scene.category==='cg'&&cg.complete&&cg.naturalWidth){
    const scale=Math.max(w/cg.naturalWidth,h/cg.naturalHeight),sw=w/scale,sh=h/scale,sx=(cg.naturalWidth-sw)/2,sy=(cg.naturalHeight-sh)/2;
    const cols=low?12:24,rows=low?12:24;
    for(let r=0;r<rows;r++)for(let col=0;col<cols;col++){
     const u=col/cols,v=r/rows,weight=Math.exp(-((u-.43)**2)*20)*Math.sin(v*Math.PI);
     const dx=reduced?0:Math.sin(phase*.9+v*3)*4*weight+x*.2*weight;
     const dy=reduced?0:Math.sin(phase*.8)*2*weight;
     ctx.drawImage(cg,sx+u*sw,sy+v*sh,sw/cols,sh/rows,u*w+dx,v*h+dy,w/cols+1,h/rows+1);
    }
   }
   const position=scenePose.current;
   // During loading the stage keeps its previous portrait. Draw the static
   // fallback only for a static actor or after this specific actor fails.
   if(actor&&failedPortrait.current===actor&&portraitImage&&!image.src)image.src=portraitImage;
   if(actor&&(!hasMotion||failedPortrait.current===actor)&&image.complete&&image.naturalWidth){
    const ah=h*1.04*position.scale,aw=image.naturalWidth/image.naturalHeight*ah,ax=w*position.x/100-aw*.5,ay=h*position.y/100;
    if(profile.mobile){
     const breathe=reduced?0:Math.sin(phase*1.1)*1.5;
     ctx.drawImage(image,ax,ay+breathe,aw,ah);
    }else{
    const rows=64,sh=image.naturalHeight/rows;
    for(let i=0;i<rows;i++){
     const f=i/rows,weight=Math.sin(Math.PI*f)*f;
     const flutter=reduced?0:(Math.sin(phase*1.2+f*5)*3.2+Math.sin(phase*2.1+f*9)*1.1)*weight;
     const shift=reduced?0:x*(.3+f*.7)+flutter+vx*.035*f;
     ctx.drawImage(image,0,i*sh,image.naturalWidth,Math.min(sh+1,image.naturalHeight-i*sh),ax+shift,ay+i*ah/rows+(reduced?0:y*.4+Math.sin(phase*1.1)*1.3),aw,ah/rows+1);
    }
   }
   }
   if(ctx.globalAlpha!==1)ctx.globalAlpha=1;   // 恢复 alpha，避免影响后续天气/粒子层
   if(!reduced&&scene.weather!=='none')for(const p of drops){
    p.y+=dt*(scene.weather==='rain'?.6:.07)*p.z;p.x+=dt*(scene.weather==='rain'?-.12:Math.sin(phase*.4+p.z)*.015);if(p.y>1.05){p.y=-.05;}if(p.x<-.05)p.x=1.05;
    ctx.globalAlpha=scene.weather==='rain'?.28:.55;
    if(scene.weather==='rain'){ctx.strokeStyle='#d4e6f3';ctx.lineWidth=.7*p.z;ctx.beginPath();ctx.moveTo(p.x*w,p.y*h);ctx.lineTo(p.x*w-7*p.z,p.y*h+29*p.z);ctx.stroke();}
    else if(texture.complete&&texture.naturalWidth){const size=7*p.z;ctx.drawImage(texture,p.x*w,p.y*h,size,size);}
   }
   if(!reduced&&scene.weather==='none')for(let i=0;i<14;i++){
    const sx=((i*.173+phase*.003)%1)*w,sy=((i*.379-phase*.008+10)%1)*h;
    ctx.globalAlpha=(.08+.1*Math.sin(phase+i)**2);ctx.fillStyle='#f8e9c9';ctx.beginPath();ctx.arc(sx,sy,.7+(i%3)*.45,0,Math.PI*2);ctx.fill();
   }
   ctx.globalAlpha=1;
   // ★ 第 45 轮：首帧画完才让 canvas 可见（CSS 里默认 opacity:0）。
   //   否则从挂载到 resize() 跑完的那几十毫秒（实测 51ms）会露出一块被拉伸的 300×150 空白，
   //   正是用户说的「从登录页进主页时左侧立绘的背景装饰闪一下」。
   if(!c.dataset.framed)c.dataset.framed="1";
  };
  // ★ 视差归零（2026-11-17）：暂停 / 页面隐藏时把 --scene-x / --scene-y 与 --float-* 清零。
  //   原因：frame() 在开头 `if(dead||pausedRef.current)return;` 直接返回且不再调度 rAF，
  //   于是这两个变量冻结在最后一次写入的非零值。助理的 transform 是
  //   translate(calc(var(--scene-x)*1.4), calc(var(--scene-y)*1.4))，冻结后就永久带着位移，
  //   再被 .lobby-scene{overflow:hidden} 裁掉 —— 这正是「退出 SWEEP 后助理立绘残缺」的机制。
  //   原来只有 window blur 才 reset，切页面不触发，必须在这里补。
  const neutral=()=>{
   x=0;y=0;vx=0;vy=0;px=0;py=0;
   el.style.setProperty('--scene-x','0px');el.style.setProperty('--scene-y','0px');
   const homeEl=el.closest('.lobby-home');
   if(homeEl){homeEl.style.setProperty('--float-x','0px');homeEl.style.setProperty('--float-y','0px');homeEl.style.setProperty('--float-ry','0deg');homeEl.style.setProperty('--float-rx','0deg');}
  };
  // ★ 2026-11-21（第 14 轮·跟随重构）：sync 是循环唯一的「启动/停止」开关。
  //   暂停 → 归零一次 + 停排；恢复 → 重新排队。与离线演示版 :125 同构，
  //   只多一层 neutral()：暂停那一刻把残留位移清掉，避免立绘冻结在非零偏移上被裁切。
  const sync=()=>{cancelAnimationFrame(id);id=0;last=0;if(dead)return;if(pausedRef.current||document.hidden){neutral();return;}id=requestAnimationFrame(frame);};
  syncAmbient.current=sync;document.addEventListener('visibilitychange',sync);sync();
  return()=>{dead=true;cancelAnimationFrame(id);document.removeEventListener('visibilitychange',sync);if(syncAmbient.current===sync)syncAmbient.current=null;observer.disconnect();window.removeEventListener('pointermove',move);window.removeEventListener('blur',reset);};
 },[scene?.id,actor?.id]);
 // ★ 2026-11-17（第 4 轮·按钮闪烁）：原来 occluded 直接写 style visibility:hidden。
 //   实测进入全屏浮层时场景在 2ms 内 visible→hidden，退出时同样瞬间回来 ——
 //   中间没有任何过渡，肉眼就是「画面闪一下」；按钮跟着一起跳，就是用户说的按钮闪烁。
 //   改成用 class 交给 CSS 做 opacity 过渡（visibility 仍然保留在 CSS 里，
 //   但只在过渡结束后才真正隐藏，这样它既不参与合成层重建，又不会挡住点击）。
 return html`<div ref=${host} class=${`lobby-scene ${scene?.category==='cg'?'is-cg':''}${occluded?' is-occluded':''}${swallow?' is-swallow':''}`} aria-hidden="true">
  <div class="lobby-scene__image" style=${scene.image?`background-image:url("${scene.image}")`:''}></div><div class="lobby-scene__wash"></div><canvas ref=${canvas}></canvas><${AssistantStage} paused=${effectivePaused} actor=${actor} position=${livePosition} onReady=${assistantReady} />
 </div>${actor?html`<button class="assistant-interact" aria-label=${t('与助理交谈')} style=${`left:${position.x-14}%;top:${Math.max(12,position.y+12)}%`} disabled=${interacting} aria-busy=${interacting} onClick=${interact}></button>`:null}
 ${dialogue?html`<aside class="assistant-dialogue" aria-live="polite"><button aria-label=${t('关闭')} onClick=${e=>{e.stopPropagation();setDialogue(null);}}>×</button><p>${formatAssistantText(dialogue.text,playerName)}</p></aside>`:null}<${Modal} open=${picker&&!editing} onClose=${onClose} title=${t('背景替换')} class="background-picker" veilClass="background-picker-veil" closeOnBackdrop=${false} actions=${html`<${Button} onClick=${onClose}>${t('完成')}<//>`}>
  <div class="background-picker__layout">
   <aside class="background-picker__preview">
      <div class="background-picker__art" style=${scene.image||scene.thumb?{backgroundImage:`url("${scene.image||scene.thumb}")`}:undefined}>
     ${portraitImage?html`<img src=${portraitImage} alt="" decoding="async" style=${{left:position.x+'%',top:position.y+'%',height:104*position.scale+'%'}}/>`:null}
     <span>${scene?.name}</span>
    </div>
    <div class="background-picker__current">
     <span class="background-picker__eyebrow">${t('主界面助理')}</span>
     <div class="background-picker__current-row">
      <strong>${actor?.name||t('隐藏角色')}</strong>
      ${actor&&hasDynamicAssistant(actor)?html`<span class="background-picker__badge is-dyn">${t('官方动态')}</span>`:actor&&dynamicSkinBases.has(actorId)?html`<span class="background-picker__badge is-skin">${t('皮肤动态')}</span>`:null}
     </div>
     ${dynamicError?html`<p class="t-dim" role="status">${dynamicError}</p>`:null}
    </div>
    ${actor&&skinsOfActor.length?html`<div class="background-picker__skins" role="group" aria-label=${t('皮肤')}>
     <span class="background-picker__eyebrow">${t('皮肤')}</span>
     ${/* 皮肤永远以基础干员 id（actorId）为键，不改实际游戏皮肤存储逻辑。 */''}
     <div class="background-picker__skinlist">${skinsOfActor.map(s=>html`<button type="button" key=${s.id||'_own'} class=${`${(chosenSkinId||'')===s.id?'is-on':''}${dynamicSkinSet.has(s.id)?' is-dyn-skin':''}`.trim()} aria-pressed=${(chosenSkinId||'')===s.id} onClick=${()=>chooseSkin(s)}>${dynamicSkinSet.has(s.id)?html`<i class="background-picker__dot" aria-hidden="true"></i>`:null}<span>${s.own?t('默认'):s.name}</span></button>`)}</div>
    </div>`:null}
    <div class="home-position">${[['x','水平位置',0,100,1],['y','垂直位置',-40,50,1],['scale','助理大小',.5,1.8,.05]].map(([key,label,min,max,step])=>html`<label><span>${t(label)}</span><input type="range" min=${min} max=${max} step=${step} value=${position[key]} onInput=${e=>adjust(key,e.currentTarget.value)} /><output>${key==='scale'?`${Math.round(position.scale*100)}%`:`${Math.round(position[key])}%`}</output></label>`)}</div>
    <div class="background-picker__pose-actions">
     <button type="button" class="background-picker__edit" disabled=${!actor} onClick=${()=>setEditing({draft:{...position}})}>${t('在主界面调整')}</button>
     <button type="button" class="background-picker__reset" disabled=${!actor} onClick=${()=>{setPosition({x:29,y:2,scale:1});savePref('lobby.assistantPosition',{x:29,y:2,scale:1});}}>${t('重置位置')}</button>
    </div>
   </aside>
   <section class="background-picker__choices">
    <nav class="background-picker__tabs" role="tablist">
     <button type="button" role="tab" aria-selected=${pickerTab==='assistant'} onClick=${()=>setPickerTab('assistant')}><span>${t('主界面助理')}</span><span class="background-picker__count">${listActors.length||0}</span></button>
     <button type="button" role="tab" aria-selected=${pickerTab==='background'} onClick=${()=>setPickerTab('background')}><span>${t('背景替换')}</span><span class="background-picker__count">${catalog?.backgrounds?.length||0}</span></button>
    </nav>
    ${pickerTab==='assistant'?html`<div class="background-picker__toolbar">
     <input class="assistant-search" type="search" aria-label=${t('搜索助理')} placeholder=${t('搜索助理')} value=${actorQuery} onInput=${e=>setActorQuery(e.currentTarget.value)}/>
     <button type="button" class=${`background-picker__hidebtn${!actorId?' is-on':''}`} aria-pressed=${!actorId} data-assistant-id="" onClick=${()=>{setActorId('');savePref('lobby.actor','');}}>${t('隐藏角色')}</button>
    </div>
    <div class="home-actors background-picker__actors">${matchingActors.length?matchingActors.map(a=>html`<button type="button" key=${a.id} data-assistant-id=${a.id} aria-pressed=${a.id===actorId} class=${`background-picker__actor${a.id===actorId?' is-on':''}${hasDynamicAssistant(a)?' is-base-dyn':' is-skin-dyn'}`} onClick=${()=>{setActorId(a.id);savePref('lobby.actor',a.id);}}><span class="background-picker__actor-name">${a.name}</span><span class="background-picker__actor-meta"><i class="background-picker__dot" aria-hidden="true"></i>${hasDynamicAssistant(a)?t('官方动态'):t('皮肤动态')}</span></button>`):html`<div class="background-picker__empty">${t('未找到匹配的助理')}</div>`}</div>`:html`
    <div class="background-picker__categories">${[['scene','场景'],['cg','人物CG']].map(([id,label])=>html`<button type="button" class=${category===id?'is-on':''} aria-pressed=${category===id} onClick=${()=>setCategory(id)}>${t(label)}</button>`)}</div>
    <div class="home-backgrounds">${bgList.map(s=>html`<button type="button" key=${s.id} class=${s.id===scene?.id?'is-on':''} data-scene-id=${s.id} onClick=${()=>{setSelected(s.id);savePref('lobby.scene',s.id);}} aria-pressed=${s.id===scene?.id}><img src=${s.thumb} alt="" loading="lazy" decoding="async"/><span>${s.name}</span>${s.weather!=='none'?html`<small>${s.weather==='rain'?t('雨'):t('雪')}</small>`:null}</button>`)}</div>`}
   </section>
  </div>
 <//>
 ${editing?html`<${Portal}><div class="assistant-editor" role="dialog" aria-modal="true" aria-label=${t('主界面助理')} data-testid="assistant-editor">
  <div class="assistant-editor__stage" onPointerDown=${dragStart} onPointerMove=${dragMove} onPointerUp=${dragEnd} onPointerCancel=${dragEnd}>
   <span class="assistant-editor__hint">${t('拖拽调整位置')}</span>
   <div class="assistant-editor__bounds" style=${{left:`calc(${livePosition.x}% - 14vw)`,top:Math.max(-20,livePosition.y+12)+'%'}}><span>${actor?.name}</span></div>
  </div>
  <aside class="assistant-editor__controls"><small>STRONGHOLD PROTOCOL / ALLIANCE</small><h2>${t('主界面助理')}</h2><p>${actor?.name}</p><label>${t('助理大小')}<strong>${Math.round(livePosition.scale*100)}%</strong><input data-testid="assistant-size" type="range" min="0.5" max="1.8" step="0.01" value=${livePosition.scale} onInput=${e=>setEditing(current=>({...current,draft:{...current.draft,scale:Number(e.currentTarget.value)}}))}/></label><div class="assistant-editor__actions"><button type="button" data-testid="assistant-cancel" onClick=${()=>setEditing(null)}>${t('取消')}</button><button type="button" data-testid="assistant-confirm" onClick=${confirmPosition}>${t('确定')}</button></div></aside>
 </div><//>`:null}`;
}
