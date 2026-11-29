import {assistantAllowed,assistantActorFor,normalizeAssistant} from './assistantPolicy.js';
import { createAssistantPlayback } from './assistantPlayback.js';
import { createAssistantInteraction } from './assistantInteraction.js';
import { lobbyQuality } from './lobbyQuality.js';
import { DynamicAssistant, hasDynamicAssistant } from './dynamicAssistant.js';
import { useSettings } from './settings.js';
import { audio } from '../audio.js';
import { resolveAssistantSpeech, formatAssistantText } from './assistantSpeech.js';
import { identity } from '../net.js';
import {useEffect,useMemo,useRef,useState} from '../../vendor/hooks.module.js';
import {html,Modal,Button} from './components.js';
import {portal as Portal} from './portalLite.js';
import {loadPref,savePref,useStore} from '../store.js';
import {t} from '../../../shared/i18n.js';
import {data,useData} from '../data.js';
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
 // ★ 2026-11-28（第 117 轮·用户要求）：主界面助理分区按星级折叠。
 //   星级来源必须是 data.list('chess')（与名片 picker room.js:818 同一入口），**不能**用 catalog.json ——
 //   它只有 id/name/image/dialogues/dynamic/nativeFx/baseId/dynamicBundle，没有 rarity（实测）。
 // ★ `useData('backups')` 而不是 `useData()`：后者 `names` 是空数组，`names.every(...)` 恒 true、
 //   `subscribe` 里 `names.includes(n)` 永远 false ⇒ **不订阅任何文件的加载**，chat 表到达后本组件
 //   不会重渲染，星级会停在「未知」。这是第 117 轮新增 charRarity 主源时暴露出来的真实缺陷。
 const gdReady=useData('backups');
// 阿米娅的三个形态共用 5★：官方 character_table 只登记 char_002_amiya，另两条（1001_amiya2 / 1037_amiya3）
// 是 418 个 actor 里唯二查不到星级的。放在模块级而不是 useMemo 内，避免每次重算都重建数组。
const AMIYA_FORMS=Object.freeze(['char_1001_amiya2','char_1037_amiya3']);
 const [foldedStars,setFoldedStars]=useState({});
 const rarityByChar=useMemo(()=>{
  const by=new Map();
  for(const c of data.list('chess')||[]){
   if(!c||typeof c.charId!=='string'||c.isDiy||c.visible===false)continue;
   const prev=by.get(c.charId);
   // 与 ui/seatArt.js cardOperators:150-157 同规则：同一 charId 优先取金卡那条
   if(!prev||(c.isGolden&&!prev.isGolden))by.set(c.charId,c);
  }
  const out=new Map();
  for(const [id,c] of by)if(Number.isInteger(c.rarity)&&c.rarity>0)out.set(id,c.rarity);
  // ★ 2026-11-28（第 117 轮·用户要求「按星级分类，6 星和 5 星四星分开以此类推」）：以 `backups.charRarity`
  //   （官方 `character_table` 的全量 charId→TIER_N，由 tools/build-data.mjs 生成）为**主源**覆盖 chess。
  //
  //   为什么 chess 不够：棋池只有 149 张可见记录 / 119 个 charId，而主界面助理分区列的是
  //   `/assets/lobby/catalog.json` 的 **418** 个 actor —— 有立绘能当助理、但不在棋池里的干员占一半以上，
  //   只靠 chess 会有 241 人掉进「未知」桶，用户要的「以此类推其他星级」就名存实亡。
  //
  //   为什么读 backups 而不是 catalog：catalog.json 只有 id/name/image/dialogues（无 rarity），
  //   且它是 `public/assets/` 下的产物（被 gitignore、由素材流水线生成，本仓没有它的生成器）。
  //   `backups.charRarity` 是同一份官方事实在**已发布数据表**里的出口 —— 浏览器本来就抓得到它
  //   （public/js/data.js 的 DATA_FILES 里就有 backups），不新增任何请求、不改任何数据结构。
  //
  //   实测覆盖：418 个 actor 命中 416，只差阿米娅的两个形态（char_1001_amiya2 / char_1037_amiya3，
  //   官方 character_table 里没有这两条，只有基础的 char_002_amiya）。
  const official=/** @type {Record<string,number>|undefined} */(data.get('backups')?.charRarity);
  if(official)for(const [id,r] of Object.entries(official)){
   if(Number.isInteger(r)&&r>0)out.set(id,r);
  }
  // ★ 阿米娅兜底：官方 character_table 只登记基础形态 `char_002_amiya`(5★)，没有 `char_1001_amiya2` /
  //   `char_1037_amiya3` 这两条 —— 它们正是 418 个 actor 里唯二查不到星级的。三个形态按设定同为 5★，
  //   所以按「同名前缀的已登记形态」兜底。
  //   ★ 这里**不能**读 `catalog`：它的 useState 在本 useMemo 之后声明（第 75 行），引它会 TDZ 白屏
  //   （第 117 轮真踩过：chosenSkinId 写在 actorId 之前 ⇒ Cannot access before initialization）。
  //   改为遍历已查到的 out 里同名前缀项，不碰任何后声明的变量。
  for(const [bid,br] of [...out]){
   const m=/^(char_\d+)_([a-z]+)\d+$/.exec(bid);
   if(!m)continue;
   // char_002_amiya 的形态 id 形如 char_1001_amiya2 / char_1037_amiya3：同 `_<stem>` 且以数字结尾
   for(const cand of AMIYA_FORMS)if(!out.has(cand)&&cand.includes('_'+m[2]))out.set(cand,br);
  }
  return out;
 },[gdReady]);
 const localSkins=useStore(s=>s[SKINS_KEY],Object.is,skinsStore);
 const speech=useRef(null),talkIndex=useRef(0);if(!speech.current)speech.current=createAssistantPlayback();
 const [catalog,setCatalog]=useState(null);
 const [selected,setSelected]=useState(()=>loadPref('lobby.scene','69_g1_rivercrossing'));
 const [actorId,setActorId]=useState(()=>{const saved=loadPref('lobby.actor','char_1023_ghost2'),migrate=!loadPref('lobby.defaultAssistantV2',false),id=normalizeAssistant(migrate&&saved==='char_1050_chen3'?'char_1023_ghost2':saved);if(id!==saved)savePref('lobby.actor',id);savePref('lobby.defaultAssistantV2',true);return id;});
 // ★ 2026-11-28（第 117 轮）：这两行**必须**在 actorId 的 useState 之后 ——
 //   放到前面会命中 TDZ，实测报 “Cannot access 'actorId' before initialization”，整个大厅白屏。
 const chosenSkinId=(actorId&&localSkins&&localSkins[actorId])||'';
 // 该干员可选的皮肤行（首行是 {id:'',own:true}「默认」）。依赖 gdReady 是因为 availableSkins 读的是
 // data.get('assets') 这份组合后的清单（插件 overlay 合进去后才有 skins），不是 React state。
 const skinsOfActor=useMemo(()=>{if(!actorId)return [];return availableSkins(actorId).filter(s=>s.playable!==false);},[actorId,gdReady]);
 const [dynamicReady,setDynamicReady]=useState(false);
 // ★ 第 45 轮：canvas 绘制循环**不能**依赖 dynamicReady —— 它一变 effect 就重建，
 //   resize() 会把 canvas 尺寸重设并清空，与静态图淡出叠加就形成「背景装饰闪一帧」。
 //   改用 ref 传值，effect 依赖里去掉 dynamicReady，绘制循环全程只建一次。
 const readyRef=useRef(false);readyRef.current=dynamicReady;
 const [category,setCategory]=useState('scene'),[pickerTab,setPickerTab]=useState('assistant');
 const [position,setPosition]=useState(()=>loadPref('lobby.assistantPosition',{x:29,y:2,scale:1}));
 const adjust=(key,value)=>{const next={...position,[key]:Number(value)};setPosition(next);savePref('lobby.assistantPosition',next);};
 const livePosition=editing?.draft||position,scenePose=useRef(livePosition);scenePose.current=livePosition;
 const dragStart=e=>{if(e.button!==0||!editing)return;dragging.current={x:e.clientX,y:e.clientY,position:{...editing.draft}};e.currentTarget.setPointerCapture(e.pointerId);e.preventDefault();};
 const dragMove=e=>{const start=dragging.current;if(!start)return;setEditing(current=>current?{...current,draft:{...current.draft,x:Math.min(100,Math.max(0,start.position.x+(e.clientX-start.x)/innerWidth*100)),y:Math.min(50,Math.max(-40,start.position.y+(e.clientY-start.y)/innerHeight*100))}}:current);};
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
 const scene=catalog?.backgrounds.find(s=>s.id===selected)||catalog?.backgrounds[0];
 // ★ 已选皮肤决定渲染哪条 actor：皮肤在 catalog 里的 id 就是 `char_xxx@skin#n`，命中它就用那条（它的 image 与
 //   dynamic 已经是皮肤资源）；没命中退回基础干员那条。
 const actor=assistantActorFor(catalog?.actors,actorId,chosenSkinId);
 // 选择列表只列基础干员（皮肤形态不进列表，否则同一干员会出现两次）；皮肤通过预览框里的皮肤行切换。
 const listActors=useMemo(()=>catalog?.actors.filter(assistantAllowed)||[],[catalog]);
 const matchingActors=listActors.filter(a=>!actorQuery||a.name.toLocaleLowerCase().includes(actorQuery.toLocaleLowerCase()));
 // 按星级分桶。未匹配到 rarity 的归 0（显示在最后，标签「未知星级」），绝不静默丢弃 ——
 // 之前实测 418 个 actor 里有 188 个 catalog id 不在 data/assets.json，靠 baseId 兜底后仍有 173 个；
 // 星级数据（character_table，416/418 覆盖）才是可靠来源，但仍会有边界情况，必须留兜底桶。
 // ★ 2026-11-28（用户要求「给阿米娅单独分个女儿分区」）：阿米娅从星级桶里**抽出来**，单独成组放最前。
 //
 //   为什么用**负数 key**（-1）而不是字符串：分组 key 同时被三个地方当数值用 —— 排序比较器 `(y[0]||0)-(x[0]||0)`、
 //   `foldedStars[star]` 的折叠状态表、`key=${star||'none'}` 的 Preact key。字符串会让排序拿到 NaN（顺序塌成
 //   插入序），而 -1 天然排在所有星级（≥1）之前 ⇒ 「最前」是算术结果，不是依赖插入顺序的巧合。
 //
 //   为什么按**名字**而不是按 id 判：阿米娅在官方表里有三个 id（char_002_amiya / char_1001_amiya2 / char_1037_amiya3），
 //   按 id 前缀判会把 `char_1001_*` 这种「1001 号段」的其他干员卷进来；按名字判与用户看到的东西一致，
 //   且新增形态时自动纳入（catalog 的 name 是「阿米娅」，三个形态同名）。
 const isDaughter=a=>/阿米娅/.test(String(a?.name||''));
 const starGroups=useMemo(()=>{
  const buckets=new Map();
  for(const a of matchingActors){
   const r=isDaughter(a)?-1:(rarityByChar.get(a.id)||rarityByChar.get(a.baseId)||0);
   if(!buckets.has(r))buckets.set(r,[]);
   buckets.get(r).push(a);
  }
  // ★ 排序必须写成 `y[0]-x[0]` 而**不是** `(y[0]||0)-(x[0]||0)`：`||0` 把 `-1`（女儿桶）当成 falsy 抹成 0，
  //   于是它排到了「未知」旁边而不是最前 —— 实测踩过（6★/5★/4★/女儿 的顺序错了，女儿在最后）。
  //   key 只可能是整数（星级 ≥1、未知 0、女儿 -1），不存在 undefined，`||0` 本来就多余。
  return [...buckets.entries()].sort((x,y)=>y[0]-x[0]);
 },[matchingActors,rarityByChar]);
 const toggleStar=r=>setFoldedStars(f=>({...f,[r]:!f[r]}));
 useEffect(()=>{setDialogue(null);talkIndex.current=0;interaction.current.cancel();speech.current?.stop();return()=>{interaction.current.cancel();speech.current?.stop();};},[actorId]);
 const voiceOverridesKey=JSON.stringify(settings.voiceOverrides);
 useEffect(()=>{speech.current?.stop();},[settings.voiceLang,voiceOverridesKey,settings.voiceNative]);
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
  setDialogue(line||null);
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
  // ★ 第 43 轮：静态图的淡出进度。dynamicReady 一到就设 0.28s 的截止时刻，
  //   之后 staticAlpha 从 1 线性降到 0，与 Spine 的 CSS 淡入（280ms）**同一节奏**，
  //   保证任意时刻两层透明度之和 ≈ 1（接替而非跳变）。
  let fadeUntil=Infinity;
  const staticAlphaOf=()=>{if(!readyRef.current){fadeUntil=Infinity;return 1;}if(fadeUntil===Infinity)fadeUntil=performance.now()+280;const left=fadeUntil-performance.now();return left<=0?0:Math.max(0,Math.min(1,left/280));};
  if(actor)image.src=actor.image;
  if(scene.category==='cg')cg.src=scene.image;
  texture.src='/assets/lobby/'+(scene.weather==='rain'?'rain':'snow')+'.webp';
  const resize=()=>{w=el.clientWidth;h=el.clientHeight;const d=profile.resolution;c.width=w*d;c.height=h*d;ctx.setTransform(d,0,0,d,0,0);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';};resize();
  const observer=new ResizeObserver(resize);observer.observe(el);
  // ★ 2026-11-21（第 14 轮·跟随重构）：事件驱动自愈。
  //   循环若已停（paused 曾为真、effect 因 dynamicReady 重建、rAF 被取消），指针一动就把它重新拉起来。
  //   这样「跟随恢复」只依赖"用户移动鼠标"这一个必然事件，不再依赖「先进一次干员调配再退出」
  //   那种偶然的整页重新挂载 —— 后者正是旧实现唯一的救命稻草。
  // ★ 2026-11-21（第 15 轮·回到离线版原样）：上一轮在这里加过「!id 就 syncAmbient()」的自愈钩子。
  //   那是补丁，不是修复 —— 根因已在 frame() 里改对了（先判断 paused 再排队），
  //   move() 就该和离线演示版 :75 一样只记录指针位置。去掉补丁，避免"事件驱动重排"
  //   把 rAF 的生命周期又变成依赖用户动作。
  const move=e=>{if(profile.mobile)return;px=(e.clientX/w-.5);py=(e.clientY/h-.5);};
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
   // ★ 第 43 轮（/motion-design）：静态图 → Spine 的**交叉淡入**。
   //   原条件 `!dynamicReady` ⇒ Spine 一就绪静态图当帧就停画，而 Spine 侧才刚开始淡入（280ms），
   //   中间出现「两边都不完整」的空窗，比硬切更闪。
   //   改用 staticAlpha（由 dynamicReady 驱动、带 280ms 衰减）让静态图**陪着淡出**：
   //   任意时刻两层之和 ≈ 1，视觉上是「接替」而非跳变。
   const sAlpha=staticAlphaOf();
   if(sAlpha>0.004&&actor&&image.complete&&image.naturalWidth){
    ctx.globalAlpha=sAlpha;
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
  <div class="lobby-scene__image" style=${scene?`background-image:url("${scene.image}")`:''}></div><div class="lobby-scene__wash"></div><canvas ref=${canvas}></canvas><${DynamicAssistant} paused=${effectivePaused} actor=${actor} position=${livePosition} onReady=${setDynamicReady} />
 </div>${actor?html`<button class="assistant-interact" aria-label=${t('与助理交谈')} style=${`left:${position.x-14}%;top:${Math.max(12,position.y+12)}%`} disabled=${interacting} aria-busy=${interacting} onClick=${interact}></button>`:null}
 ${dialogue?html`<aside class="assistant-dialogue" aria-live="polite"><strong>${actor?.name}</strong><button aria-label=${t('关闭')} onClick=${e=>{e.stopPropagation();setDialogue(null);}}>×</button><p>${formatAssistantText(dialogue.text,playerName)}</p></aside>`:null}<${Modal} open=${picker&&!editing} onClose=${onClose} title=${t('背景替换')} class="background-picker" veilClass="background-picker-veil" closeOnBackdrop=${false} actions=${html`<${Button} onClick=${onClose}>${t('完成')}<//>`}>
  <div class="background-picker__layout">
   <aside class="background-picker__preview">
    <div class="background-picker__art" style=${scene?{backgroundImage:`url("${scene.image||scene.thumb}")`}:undefined}>
     ${actor?html`<img src=${actor.image} alt="" decoding="async" style=${{left:position.x+'%',top:position.y+'%',height:104*position.scale+'%'}}/>`:null}
     <span>${scene?.name}</span>
    </div>
    <div class="background-picker__current"><small>${t('主界面助理')}</small><strong>${actor?.name||t('隐藏角色')}</strong></div>
    ${/* ★ 2026-11-28（第 117 轮·用户要求）：皮肤选项位于「干员名字之下、在主界面调整按钮之上」。
     数据走 ui/skins.js 的 availableSkins(charId)（docs/SKINS.md 的规范入口），它返回的第一行就是
     {id:'', own:true} 的「默认」，所以不必另造「原皮肤」按钮。
     皮肤按**干员（charId）**存、不按 chess，故用 actor.id；chosenSkinId 同样按 actor.id 取。
     没有皮肤时返回空数组 —— 此时整块不渲染，不留空框。 */ null}
     ${actor&&skinsOfActor.length?html`<div class="background-picker__skins" role="group" aria-label=${t('皮肤')}>
      <small>${t('皮肤')}</small>
      ${/* ★ 皮肤**永远**以基础干员 id（actorId）为键，不能用 actor.id ——
           `actor` 在选中皮肤后指向的是 catalog 里那条 `char_xxx@skin#n`，拿它当键会写进/读不到
           基础干员那条记录，实测「默认」按钮点了 localStorage 一次都不写（clearSkin 里
           `if(!(id in next)) return;` 直接返回）。 */''}
      <div class="background-picker__skinlist">${skinsOfActor.map(s=>html`<button type="button" key=${s.id||'_own'} class=${(chosenSkinId||'')===s.id?'is-on':''} aria-pressed=${(chosenSkinId||'')===s.id} onClick=${()=>{if(s.id)setSkin(actorId,s.id);else clearSkin(actorId);}}>${s.own?t('默认'):s.name}</button>`)}</div>
     </div>`:null}
     <button type="button" class="background-picker__edit" disabled=${!actor} onClick=${()=>setEditing({draft:{...position}})}>${t('在主界面调整')}</button>
    <div class="home-position">${[['x','水平位置',0,100,1],['y','垂直位置',-40,50,1],['scale','助理大小',.5,1.8,.05]].map(([key,label,min,max,step])=>html`<label>${t(label)}<input type="range" min=${min} max=${max} step=${step} value=${position[key]} onInput=${e=>adjust(key,e.currentTarget.value)} /></label>`)}<button onClick=${()=>{setPosition({x:29,y:2,scale:1});savePref('lobby.assistantPosition',{x:29,y:2,scale:1});}}>${t('重置位置')}</button></div>
   </aside>
   <section class="background-picker__choices">
    <nav class="background-picker__tabs" role="tablist">
     <button type="button" role="tab" aria-selected=${pickerTab==='assistant'} onClick=${()=>setPickerTab('assistant')}>${t('主界面助理')}<small>${listActors.length||0}</small></button>
     <button type="button" role="tab" aria-selected=${pickerTab==='background'} onClick=${()=>setPickerTab('background')}>${t('背景替换')}</button>
    </nav>
    ${pickerTab==='assistant'?html`<input class="assistant-search" type="search" aria-label=${t('搜索助理')} placeholder=${t('搜索助理')} value=${actorQuery} onInput=${e=>setActorQuery(e.currentTarget.value)}/>
     ${/* ★ 2026-11-28（第 117 轮·用户要求）：主界面助理分区按星级折叠。「隐藏角色」是 actorId==='' 的独立
          选项，不属于任何星级，所以固定在分组之上、不参与折叠；下面的星级分组各自可展开/收起。 */ null}
     <div class="background-picker__hidepick"><button type="button" class=${!actorId?'is-on':''} aria-pressed=${!actorId} data-assistant-id="" onClick=${()=>{setActorId('');savePref('lobby.actor','');}}>${t('隐藏角色')}</button></div>
     <div class="background-picker__stargroups">${starGroups.map(([star,list])=>html`<section class="background-picker__stargroup" key=${star===-1?'daughter':star===0?'unknown':String(star)}>
      <button type="button" class=${`background-picker__starhead${foldedStars[star]?'':' is-open'}${star===-1?' is-daughter':''}`} aria-expanded=${!foldedStars[star]} onClick=${()=>toggleStar(star)}><span class="background-picker__starname">${star===-1?t('女儿'):star?`${star}★`:t('未知')}</span><small>${list.length}</small><i aria-hidden="true">${foldedStars[star]?'▸':'▾'}</i></button>
      ${foldedStars[star]?null:html`<div class="home-actors background-picker__actors">${list.map(a=>html`<button type="button" key=${a.id} data-assistant-id=${a.id} aria-pressed=${a.id===actorId} class=${a.id===actorId?'is-on':''} onClick=${()=>{setActorId(a.id);savePref('lobby.actor',a.id);}}><span>${a.name}</span>${hasDynamicAssistant(a)?html`<small>${t('官方动态')}</small>`:null}</button>`)}</div>`}
     </section>`)}</div>`:html`
     <div class="background-picker__categories">${[['scene','场景'],['cg','人物CG']].map(([id,label])=>html`<button type="button" class=${category===id?'is-on':''} aria-pressed=${category===id} onClick=${()=>setCategory(id)}>${t(label)}</button>`)}</div>
     <div class="home-backgrounds">${catalog?.backgrounds.filter(s=>(s.category||'scene')===category).map(s=>html`<button type="button" key=${s.id} class=${s.id===scene?.id?'is-on':''} data-scene-id=${s.id} onClick=${()=>{setSelected(s.id);savePref('lobby.scene',s.id);}} aria-pressed=${s.id===scene?.id}><img src=${s.thumb} alt="" loading="lazy" decoding="async"/><span>${s.name}</span>${s.weather!=='none'?html`<small>${s.weather==='rain'?t('雨'):t('雪')}</small>`:null}</button>`)}</div>`}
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
