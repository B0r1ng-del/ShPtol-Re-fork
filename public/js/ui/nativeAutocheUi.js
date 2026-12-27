// Original client UI hierarchy: RectTransforms and nine-slice borders, not a stretched composite.
import {h} from '../../vendor/preact.module.js';
import {ShopMergeParticles} from './shopMergeParticles.js';
import {useEffect,useLayoutEffect,useMemo,useState,useRef} from '../../vendor/hooks.module.js';
import {t} from '../../../shared/i18n.js';
import {PHASE} from '../../../shared/constants.js';
import {NativeNumber} from './nativeNumber.js';
import {NativeHudFrame} from './nativeHudFrame.js';
import {nativeAnimatedNode,nativeClipDuration,quatToCss3d} from './nativeUiAnimation.js';
import {playNativeVehicleMotion,playNativeClipSequence,bloodGlowOutOpacity,bloodLineAddClipPath} from './nativeVehicleMotion.js';
import {getLogicalViewport,subscribeViewportScale,toLogicalRect} from './viewportScale.js';

let manifest=null,pending=null;
let clips=null,clipPending=null;
let difficultyManifest=null,difficultyPending=null,difficultyClips=null,difficultyClipPending=null;
// Older imported packs can contain the previous UI schema. Existing workers already bypass X-SP-Download requests.
async function fetchNativeUiDocument(name){
 const url='/assets/ui/native-autochess/'+name+'.json';
 const read=async fresh=>{const r=await fetch(url,fresh?{cache:'no-store',headers:{'X-SP-Download':'1'}}:undefined);if(!r.ok)throw Error('Native autochess UI '+r.status);return r.json();};
 try{return await read(true);}catch{return read(false);}
}
export function preloadNativeAutocheUi(){
 if(!pending)pending=fetchNativeUiDocument('layouts').then(m=>(manifest=m)).catch(error=>{pending=null;throw error;});
 return pending;
}
export function preloadNativeDifficultyUi(){
 if(!difficultyPending)difficultyPending=fetchNativeUiDocument('difficulty-layouts').then(m=>(difficultyManifest=m)).catch(()=>preloadNativeAutocheUi()).catch(error=>{difficultyPending=null;throw error;});
 return difficultyPending;
}
export function loadNativeClips(scope='full'){
 if(scope==='difficulty'){
  if(!difficultyClipPending)difficultyClipPending=fetchNativeUiDocument('difficulty-animations').then(v=>(difficultyClips=v)).catch(()=>loadNativeClips()).catch(error=>{difficultyClipPending=null;throw error;});
  return difficultyClipPending;
 }
 if(!clipPending)clipPending=fetchNativeUiDocument('animations').then(v=>(clips=v)).catch(error=>{clipPending=null;throw error;});return clipPending;
}
export function useNativeClips(scope='full'){const[value,set]=useState(scope==='difficulty'?difficultyClips:clips);useEffect(()=>{let alive=true;loadNativeClips(scope).then(v=>{if(alive)set(v);}).catch(()=>{});return()=>{alive=false;};},[scope]);return value;}
export function useNativeUi(scope='full'){const[m,set]=useState(scope==='difficulty'?difficultyManifest:manifest);useEffect(()=>{let alive=true;(scope==='difficulty'?preloadNativeDifficultyUi():preloadNativeAutocheUi()).then(v=>{if(alive)set(v);}).catch(()=>{});return()=>{alive=false;};},[scope]);return m;}
const viewportListeners=new Set();let viewportFrame=0,offViewportScale=null;
const readNativeViewport=()=>{const vp=getLogicalViewport();return{width:vp.width||1280,height:vp.height||720,touch:!!globalThis.matchMedia?.('(any-pointer: coarse)').matches};};
const notifyNativeViewport=()=>{if(viewportFrame)return;viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;const next=readNativeViewport();for(const listener of viewportListeners)listener(next);});};
export function useNativeViewport(){const[v,set]=useState(readNativeViewport);useEffect(()=>{if(!viewportListeners.size){globalThis.addEventListener?.('resize',notifyNativeViewport);offViewportScale=subscribeViewportScale(notifyNativeViewport);}viewportListeners.add(set);set(readNativeViewport());return()=>{viewportListeners.delete(set);if(!viewportListeners.size){globalThis.removeEventListener?.('resize',notifyNativeViewport);offViewportScale?.();offViewportScale=null;cancelAnimationFrame(viewportFrame);viewportFrame=0;}};},[]);return {...v,portrait:v.touch&&v.width<v.height&&v.width<=820};}
export function useNativeScale(){const v=useNativeViewport();return Math.min(v.width/1280,v.height/720);}
export function NativeMatchHeightCanvas({className='',style=null,children,baseWidth=1280,baseHeight=720,testId=undefined}){
 const v=useNativeViewport();
 const scale=Math.min(v.width/baseWidth,v.height/baseHeight);
 const canvasW=v.width/scale,canvasH=v.height/scale;
 return h('div',{class:('native-mh-canvas '+className).trim(),'data-testid':testId,style:{position:'absolute',left:'50%',top:'50%',width:canvasW+'px',height:canvasH+'px',transform:`translate(-50%,-50%) scale(${scale})`,transformOrigin:'50% 50%',...style}},children);
}
const outcomeTransform=scale=>`translate(-50%,-50%) scale(var(--outcome-scale, ${scale}))`;
export function useNativeAnimation(key,clipName=null,loop=false,scope='full'){
 const[state,set]=useState({key,clips:scope==='difficulty'?difficultyClips:clips,time:0});
 useEffect(()=>{
  let alive=true,raf=0,start=null,last=0,animationClips=scope==='difficulty'?difficultyClips:clips;
  const reduced=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const frame=now=>{if(!alive)return;if(!reduced&&loop&&(globalThis.document?.hidden||now-last<1000/30)){raf=requestAnimationFrame(frame);return;}last=now;if(start==null)start=now;const time=(now-start)/1000,end=clipName?nativeClipDuration(animationClips?.[clipName]):6;set({key,clips:animationClips,time:reduced?Infinity:time});if(!reduced&&(loop||time<end))raf=requestAnimationFrame(frame);};
  loadNativeClips(scope).then(value=>{animationClips=value;if(alive)raf=requestAnimationFrame(frame);}).catch(()=>{});
  return()=>{alive=false;cancelAnimationFrame(raf);};
 },[key,clipName,loop,scope]);return state.key===key?state:{clips:scope==='difficulty'?difficultyClips:clips,time:0};
}
/** Smoothly drives a reversible transition clock between 0 and `durationSec` without mid-flight jumps. */
export function useNativeSwitchClock(on,durationSec=2/3){
 const reduced=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const target=on?durationSec:0;
 const ref=useRef({t:target,last:0});
 const[time,setTime]=useState(target);
 useEffect(()=>{
  if(reduced){ref.current.t=target;setTime(target);return undefined;}
  if(Math.abs(ref.current.t-target)<1e-4){ref.current.t=target;setTime(target);return undefined;}
  let alive=true,raf=0;
  ref.current.last=globalThis.performance?.now?.()??Date.now();
  const step=now=>{
   if(!alive)return;
   const dt=Math.min(0.05,Math.max(0,(now-ref.current.last)/1000));
   ref.current.last=now;
   const cur=ref.current.t;
   const next=on?Math.min(durationSec,cur+dt):Math.max(0,cur-dt);
   ref.current.t=next;
   setTime(next);
   if(Math.abs(next-target)>1e-4)raf=requestAnimationFrame(step);
  };
  raf=requestAnimationFrame(step);
  return()=>{alive=false;cancelAnimationFrame(raf);};
 },[on,durationSec,target,reduced]);
 return reduced?target:time;
}
export function nativeFind(node,suffix){if(!node)return null;if(node.path.endsWith(suffix))return node;for(const c of node.children||[]){const found=nativeFind(c,suffix);if(found)return found;}return null;}
export const rgba=c=>c?`rgba(${Math.round(c.r*255)},${Math.round(c.g*255)},${Math.round(c.b*255)},${c.a})`:undefined;

export function useNativeEntryStyle(layoutName,suffix,clipName){
 const m=useNativeUi(),scale=useNativeScale(),motion=useNativeAnimation('entry:'+layoutName+suffix,clipName);
 if(!m)return {opacity:0};
 const root=m.layouts[layoutName],base=nativeFind(root,suffix);if(!base)return {};
 const node=nativeAnimatedNode(base,[{clip:motion.clips?.[clipName],time:motion.time,root:root.path}]);
 const a=base.rect?.m_AnchoredPosition,b=node.rect?.m_AnchoredPosition;
 return {opacity:node.alpha??1,transform:a&&b?`translate(${(b.x-a.x)*scale}px,${(a.y-b.y)*scale}px)`:undefined};
}
export function NativeInfoMain({children}){
 const style=useNativeEntryStyle('auto_chess_stage_info_state','/panel_container','anim_auto_chess_stage_info_enter');
 return h('main',{class:'brief__main',style},children);
}
export function NativeRoomMain({class:cls,children}){
 const host=useRef(null),style=useNativeEntryStyle('auto_chess_room_state','/panel_main','room_in');
 useEffect(()=>{
  const el=host.current;if(!el)return;
  const gallery=el.querySelector('.room-card-gallery');if(!gallery)return;
  const fit=()=>{
   if(el.classList.contains('room-body--solo'))return;
   const count=Number(gallery.dataset.seats)||4,cols=count<=8?count:Math.ceil(count/2),rows=count<=8?1:2;
   const box=toLogicalRect(gallery),gap=8;if(!box)return;
   const availableW=Math.max(0,box.width-(cols-1)*gap),availableH=Math.max(0,box.height-(rows-1)*12);
   const width=count===20?availableW/cols:Math.min(count<=4?260:230,availableW/cols,availableH/rows*.52);
   const height=count===20?availableH/rows:Math.min(availableH/rows,width/0.52);
   gallery.style.setProperty('--seat-width',Math.max(96,width)+'px');
   gallery.style.setProperty('--seat-height',Math.max(170,height)+'px');
  };
  const resize=new ResizeObserver(fit),mutation=new MutationObserver(fit),offVp=subscribeViewportScale(fit);resize.observe(gallery);mutation.observe(gallery,{attributes:true,attributeFilter:['data-seats']});fit();
  return()=>{resize.disconnect();mutation.disconnect();offVp();};
 },[]);
 return h('div',{ref:host,class:cls,style},children);
}

export function NativeRoomSkin({empty=false,ready=false}){
 const m=useNativeUi(),host=useRef(null),[scale,setScale]=useState({x:1,y:1});
 useEffect(()=>{const el=host.current;if(!el)return;const measure=()=>setScale({x:el.clientWidth/234,y:el.clientHeight/486});const observer=new ResizeObserver(measure);observer.observe(el);measure();return()=>observer.disconnect();},[]);
 if(!m)return h('div',{ref:host,class:'native-room-skin'});
 const source=nativeFind(m.layouts.player_solt_item_room,empty?'/panel_empty':'/panel_player/group_bg');
 const bind=n=>{
  if(n.name==='card_empty'||n.name==='host_toggle'||n.name==='noinfo')return {show:false};
  if(n.name==='top_normal')return {show:!ready};if(n.name==='top_ready')return {show:ready,palette:'mint'};if(n.name==='grad_top')return {show:ready};
  return null;
 };
 return h('div',{ref:host,class:'native-room-skin','aria-hidden':true},h('div',{style:{position:'absolute',width:'234px',height:'486px',left:0,top:0,transform:`scale(${scale.x},${scale.y})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true})));
}

export function nativeRectStyle(rect){
 if(!rect)return {display:'none'};
 const a=rect.m_AnchorMin,b=rect.m_AnchorMax,p=rect.m_Pivot,d=rect.m_SizeDelta,v=rect.m_AnchoredPosition,s=rect.m_LocalScale,q=rect.m_LocalRotation;
 return {position:'absolute',left:`calc(${a.x*100}% + ${v.x-p.x*d.x}px)`,top:`calc(${(1-b.y)*100}% + ${-v.y-(1-p.y)*d.y}px)`,width:`calc(${(b.x-a.x)*100}% + ${d.x}px)`,height:`calc(${(b.y-a.y)*100}% + ${d.y}px)`,transformOrigin:`${p.x*100}% ${(1-p.y)*100}%`,transform:`${quatToCss3d(q).css} scale(${s.x},${s.y})`};
}
/**
 * 官方素材第二批（用户 2026-12-03：「shopPanel 对应收起卡升级卡刷新冻结这类，shopCard 对应能购买的
 * 道具卡和干员卡，bondBoardIcon 对应盟约圆盘，effectChoose 对应机变阶段的界面，统一替换掉我项目里的
 * 素材，注意大小位置」）。
 *
 * layouts.json 的 sprites 表把每个 image.key 指向 native-autochess/ 那批提取；这四组是同一套美术的
 * 另一次提取（文件名 = 去掉 Unity 附加的 `_<hash>` 后缀，hash 可能是负数）。
 *
 * ★ 为什么是显式 key 表而不是按基名推断：
 *   同名不同图有 11 处 —— bg_lock(181×183 vs 149×77) · level(39×9 vs 75×73) ·
 *   repeat_line / plus / bg_black / bg_empty / frame / white_sprite 也各有尺寸冲突的条目。
 *   按基名推断会把它们一起换掉，撑破九宫格。所以逐 key 白名单，尺寸对不上的那些根本不进来。
 *
 * ★ 只换 url，size 与 border 一律保留 sprites 原值 —— 布局与切片完全不动。
 */
const ALT_ART = {
  "bg_black_7169025638887318277": '/assets/ui/shopCard/bg_black.png',
  "bg_circle_6095875096763908434": '/assets/ui/effectChoose/bg_circle.png',
  "bg_close_3075811415134508186": '/assets/ui/shopPanel/bg_close.png',
  "bg_common_-3706588800319111545": '/assets/ui/shopCard/bg_common.png',
  "bg_doublecheck1_4765453035718838708": '/assets/ui/shopCard/bg_doublecheck1.png',
  "bg_doublecheck2_-1043339430800592563": '/assets/ui/shopCard/bg_doublecheck2.png',
  "bg_empty_-2290038564038911165": '/assets/ui/shopCard/bg_empty.png',
  "bg_grad_-3064096742525189426": '/assets/ui/effectChoose/bg_grad.png',
  "bg_lock_-5198827683801703392": '/assets/ui/shopPanel/bg_lock.png',
  // ★ bg_money_2334312149433887725 故意不进表：sprites 是 110×37，而 shopPanel/bg_money.png 是 120×47，
  //   尺寸不等 ⇒ 九宫格切片会被撑破（test/ui/shop-groups-native-assets.test.js:74 钉的就是这条）。
  //   该 key 只出现在 /autochess_shop/main_view/group_money/bg，而 main_view 子树没有任何渲染点
  //   （nativeAutocheUi 只取 /state_able/btn_open、/fold_mask_spine/root_bubble/icon、/group_upgrade/*），
  //   所以排除它不影响画面；玩家看到的资金底图走的是 shopBar.js 的 --funds-money（直取 shopPanel/bg_money）。
  "bg_open 1_3991975629902236395": '/assets/ui/shopPanel/bg_open_1.png',
  "bg_open_shadow_1243319221607171342": '/assets/ui/shopPanel/bg_open_shadow.png',
  "bottom_-4530005103214649747": '/assets/ui/effectChoose/bottom.png',
  "check_arrow_9042176280085619958": '/assets/ui/shopPanel/check_arrow.png',
  "check_frame_7745700505212455493": '/assets/ui/shopPanel/check_frame.png',
  "check_frame_fill_-8879480233590377215": '/assets/ui/shopPanel/check_frame_fill.png',
  "check_grad_-3060223936105715131": '/assets/ui/shopPanel/check_grad.png',
  "close_text_shadow_1520980202863885754": '/assets/ui/shopPanel/close_text_shadow.png',
  "cost_free_7389688761954859374": '/assets/ui/shopPanel/cost_free.png',
  "deco_down_5017509487471858943": '/assets/ui/shopPanel/deco_down.png',
  "deco_glow_top_2436328048106021930": '/assets/ui/effectChoose/deco_glow_top.png',
  "deco_item_-6663946419346014424": '/assets/ui/shopCard/deco_item.png',
  "deco_up_4366383094050272903": '/assets/ui/shopPanel/deco_up.png',
  "frame_3666277889868928589": '/assets/ui/shopPanel/frame.png',
  "frame_glow_-6480660521380850621": '/assets/ui/shopPanel/frame_glow.png',
  "frame_lv1_-292340696283252949": '/assets/ui/shopCard/frame_lv1.png',
  "frame_lv2_-5192611844669800299": '/assets/ui/shopCard/frame_lv2.png',
  "frame_lv3_5248442197385827787": '/assets/ui/shopCard/frame_lv3.png',
  "frame_outline_-5616513675940140610": '/assets/ui/shopCard/frame_outline.png',
  "frozen_bg_normal_3734419271898112407": '/assets/ui/shopPanel/frozen_bg_normal.png',
  "frozen_bg_unselect_-2254240281166818324": '/assets/ui/shopPanel/frozen_bg_unselect.png',
  "frozen_icon2_-4877267111914090300": '/assets/ui/shopPanel/frozen_icon2.png',
  "frozen_icon_-5805615069115059278": '/assets/ui/shopPanel/frozen_icon.png',
  "frozen_icon_lock_1357389780045858770": '/assets/ui/shopPanel/frozen_icon_lock.png',
  "fx_arrow_-3578520742547816582": '/assets/ui/shopPanel/fx_arrow.png',
  "ice_matte_-8189450449652625826": '/assets/ui/shopCard/ice_matte.png',
  "icon_6864080570263043833": '/assets/ui/shopPanel/icon.png',
  "icon_dialog_-6150463061884829724": '/assets/ui/shopPanel/icon_dialog.png',
  "icon_ice_1680483895993163825": '/assets/ui/shopCard/icon_ice.png',
  "icon_item_-5424613332510878692": '/assets/ui/shopCard/icon_item.png',
  "icon_x_5436870939738880493": '/assets/ui/shopPanel/icon_x.png',
  "img_chess_level_1_7526199175345096522": '/assets/ui/shopCard/img_chess_level_1.png',
  "level_-5961988705126706829": '/assets/ui/shopPanel/level.png',
  "plus_996011750862182146": '/assets/ui/effectChoose/plus.png',
  "refresh_bg_normal_1768902060211212910": '/assets/ui/shopPanel/refresh_bg_normal.png',
  "refresh_icon_-6166951027225611873": '/assets/ui/shopPanel/refresh_icon.png',
  "refresh_icon_lock_-9193139898020243441": '/assets/ui/shopPanel/refresh_icon_lock.png',
  "shadow_2651921780413581286": '/assets/ui/shopCard/shadow.png',
  "shadow_right_8748637217858148320": '/assets/ui/shopPanel/shadow_right.png',
  "shadow_total_-3351850024818274914": '/assets/ui/shopPanel/shadow_total.png',
  "spine_matte_4515269240182344148": '/assets/ui/shopPanel/spine_matte.png',
  "square_1_-6129992598959914161": '/assets/ui/effectChoose/square_1.png',
  "square_2_-6264217719614730101": '/assets/ui/effectChoose/square_2.png',
  "square_fill_1_-2161335493899391943": '/assets/ui/effectChoose/square_fill_1.png',
  "square_fill_2_8007267464237174096": '/assets/ui/effectChoose/square_fill_2.png',
  "square_fx_1_-3964367416075115582": '/assets/ui/shopCard/square_fx_1.png',
  "stripe_line_5184510912919292693": '/assets/ui/shopPanel/stripe_line.png',
  "tip_glow_-3847841772279779168": '/assets/ui/effectChoose/tip_glow.png',
  "tip_wait_8056497439599684363": '/assets/ui/effectChoose/tip_wait.png',
  "title_8643355849715214951": '/assets/ui/effectChoose/title.png',
  "upgrade_disable_471695275562259107": '/assets/ui/shopPanel/upgrade_disable.png',
  "upgrade_max_-1129986631095555855": '/assets/ui/shopPanel/upgrade_max.png',
  "white_sprite_-1625030174590121542": '/assets/ui/shopPanel/white_sprite.png',
  "white_sprite_-419180809956115850": '/assets/ui/shopPanel/white_sprite.png',
  "white_sprite_-6066984574354852417": '/assets/ui/shopPanel/white_sprite.png',
  "white_sprite_2717250041795620415": '/assets/ui/shopPanel/white_sprite.png',
  "white_sprite_3118357888061227976": '/assets/ui/shopPanel/white_sprite.png',
};
/**
 * 把 sprites 条目重定向到官方第二批素材。未登记的 key 原样返回 —— 不猜、不推断。
 * @param {{url?:string,size?:number[],border?:number[]}|null|undefined} sp
 * @returns {object|null}
 */
export function altArtSprite(sp){
  const url=sp?.url;if(typeof url!=='string'||!url)return sp||null;
  const file=url.slice(url.lastIndexOf('/')+1).replace(/\.png$/i,'');
  // sprites 的 key 就是带 hash 的文件名去掉扩展名，直接查表。
  const next=ALT_ART[file];
  return next?{...sp,url:next}:sp;
}
/** Overrides bind live state to original node paths; all other geometry comes from the prefab. */
const BOSS_PROMPT_TEXTURES = {
 img_uifx_circle_3923346133184672720:'img_uifx_circle',
 'img_uifx_basicmask_05_-6430009488404583125':'img_uifx_basicmask_05',
 team_blood_line_l_3999366029651347579:'team_blood_line_l',
 team_blood_line_s_6888965458872371660:'team_blood_line_s',
 team_blood_line_2r_4634163874375647988:'team_blood_line_2r',
 'team_blood_line_3r_l_-2713332641142131421':'team_blood_line_3r_l',
 'team_blood_line_3r_s_-720054563306972104':'team_blood_line_3r_s',
 boss_clear_icon_add_5214669766863263729:'boss_clear_icon_add',
};
// _Color values read from the boss prompt materials in the source bundle.
const BOSS_PROMPT_INK = {
 blood_glow_out:'#00e5b0',
 blood_line_add:'#00e5b0',
 blood_round_g:'#22e8bd',
 blood_round_add:'#00ffcb',
 blood_round_r:'#db331c',
 blood_round_r_add:'#db331c',
 mat_boss_img_clear_add_normal:'#ff7110',
 mat_boss_img_clear_add_sp:'#ff3636',
};

// All phase-transition, prompt, waiting, downed, ending, broadcast, and matching
// popups (plus prep-ready button plates) composite nine-slice sprites onto an
// integer-pixel canvas so fractional stage scaling cannot leave translucent
// hairline seams along CSS border-image slice boundaries.
const SEAMLESS_NINE_SLICE_RE = new RegExp(
 '^(?:' +
  '\\/(?:round_start_dialog|round_start|round_result_dialog|round_result' +
  '|help_battle_dialog|help_battle|game_start|game_start_dialog' +
  '|effect_choose_self_select|multi_boss_prepare_dialog|single_boss_prepare_dialog' +
  '|hidden_boss_prepare_dialog|battle_waiting_dialog|self_dead_dialog' +
  '|panel_win_all_boss|panel_win_first_boss|panel_lose_break_one_boss|panel_lose_all_out' +
  '|settle_ending_dialog|broadcast_panel|auto_chess_matching' +
  '|auto_chess_cancel_match_dialog|auto_chess_room_matching_dialog|auto_chess_solo_matching_dialog' +
  '|auto_chess_band_choose_self_dialog)\\/' +
  '|\\/panel_prep_ready\\/btn_ready\\/group_(?:ready|cancel)\\/panel_btn\\/bg$' +
 ')'
);

export function shouldUseSeamlessNineSlice(path) {
 return typeof path === 'string' && SEAMLESS_NINE_SLICE_RE.test(path);
}

/**
 * Compute non-empty source/destination draw rects for a Unity 9-slice sprite.
 * Handles zero-width border sides and proportional border clamping (matching
 * Unity GetAdjustedBorders / CSS border-image when borders exceed box size).
 */
export function computeNineSliceDrawRects(srcW, srcH, dstW, dstH, border) {
 const sw0 = Math.round(Number(srcW) || 0);
 const sh0 = Math.round(Number(srcH) || 0);
 const w = Math.round(Number(dstW) || 0);
 const h = Math.round(Number(dstH) || 0);
 if (sw0 <= 0 || sh0 <= 0 || w <= 0 || h <= 0) return [];
 const raw = Array.isArray(border) ? border : [0, 0, 0, 0];
 const l0 = Math.max(0, Math.round(Number(raw[0]) || 0));
 const b0 = Math.max(0, Math.round(Number(raw[1]) || 0));
 const r0 = Math.max(0, Math.round(Number(raw[2]) || 0));
 const t0 = Math.max(0, Math.round(Number(raw[3]) || 0));
 let sl = l0, sr = r0, st = t0, sb = b0;
 if (sl + sr > sw0) {
  const s = sw0 / (sl + sr);
  sl = Math.floor(sl * s);
  sr = sw0 - sl;
 }
 if (st + sb > sh0) {
  const s = sh0 / (st + sb);
  st = Math.floor(st * s);
  sb = sh0 - st;
 }
 if (w === sw0 && h === sh0) {
  return [{ sx: 0, sy: 0, sw: sw0, sh: sh0, dx: 0, dy: 0, dw: w, dh: h }];
 }
 let dl = sl, dr = sr, dt = st, db = sb;
 if (dl + dr > w) {
  const s = w / (dl + dr);
  dl = Math.floor(dl * s);
  dr = w - dl;
 }
 if (dt + db > h) {
  const s = h / (dt + db);
  dt = Math.floor(dt * s);
  db = h - dt;
 }
 const xs = [0, sl, sw0 - sr, sw0];
 const ys = [0, st, sh0 - sb, sh0];
 const dx = [0, dl, w - dr, w];
 const dy = [0, dt, h - db, h];
 const rects = [];
 for (let y = 0; y < 3; y++) {
  const sh = ys[y + 1] - ys[y], dh = dy[y + 1] - dy[y];
  if (sh <= 0 || dh <= 0) continue;
  for (let x = 0; x < 3; x++) {
   const sw = xs[x + 1] - xs[x], dw = dx[x + 1] - dx[x];
   if (sw <= 0 || dw <= 0) continue;
   rects.push({ sx: xs[x], sy: ys[y], sw, sh, dx: dx[x], dy: dy[y], dw, dh });
  }
 }
 return rects;
}

const nineSliceImgCache = new Map();

// Fractional stage transforms can leave hairline gaps between translucent
// CSS border-image patches. Draw the nine-slice once in integer design pixels.
function RoundPlate({url, border, rect, opacity, filter, clipPath, fallback}) {
 const ref=useRef(null);
 const [failed,setFailed]=useState(false);
 const stretchX=!!(rect&&rect.m_AnchorMin&&rect.m_AnchorMax&&rect.m_AnchorMin.x!==rect.m_AnchorMax.x);
 const stretchY=!!(rect&&rect.m_AnchorMin&&rect.m_AnchorMax&&rect.m_AnchorMin.y!==rect.m_AnchorMax.y);
 const sd=rect?.m_SizeDelta||{x:0,y:0};
 const fixedW=!stretchX&&sd.x>0?Math.max(1,Math.round(sd.x)):0;
 const fixedH=!stretchY&&sd.y>0?Math.max(1,Math.round(sd.y)):0;
 const needsMeasure=!fixedW||!fixedH;
 const [measured,setMeasured]=useState(()=>({w:fixedW,h:fixedH}));
 const w=fixedW||measured.w;
 const height=fixedH||measured.h;
 const [l,b,r,t]=border;
 useLayoutEffect(()=>{
  if(!needsMeasure)return undefined;
  const el=ref.current;
  if(!el)return undefined;
  const sync=()=>{
   const mw=fixedW||Math.round(el.offsetWidth||0);
   const mh=fixedH||Math.round(el.offsetHeight||0);
   setMeasured(prev=>prev.w===mw&&prev.h===mh?prev:{w:mw,h:mh});
  };
  sync();
  if(typeof ResizeObserver==='undefined')return undefined;
  const ro=new ResizeObserver(sync);
  ro.observe(el);
  return ()=>ro.disconnect();
 },[needsMeasure,fixedW,fixedH]);
 useLayoutEffect(()=>{
  if(w<=0||height<=0)return undefined;
  const canvas=ref.current, ctx=canvas?.getContext?.('2d');
  if(!ctx){setFailed(true);return undefined;}
  let alive=true;
  let img=nineSliceImgCache.get(url);
  if(img&&img.complete&&img.naturalWidth===0){
   nineSliceImgCache.delete(url);
   img=null;
  }
  if(!img){
   img=new Image();
   img.src=url;
   nineSliceImgCache.set(url,img);
  }
  const draw=()=>{
   if(!alive||!img.naturalWidth||!img.naturalHeight)return;
   const rects=computeNineSliceDrawRects(img.naturalWidth,img.naturalHeight,w,height,[l,b,r,t]);
   ctx.clearRect(0,0,w,height);
   for(const p of rects)ctx.drawImage(img,p.sx,p.sy,p.sw,p.sh,p.dx,p.dy,p.dw,p.dh);
  };
  const onErr=()=>{
   nineSliceImgCache.delete(url);
   if(alive)setFailed(true);
  };
  if(img.complete&&img.naturalWidth>0){
   draw();
   return ()=>{alive=false;};
  }
  img.addEventListener('load',draw);
  img.addEventListener('error',onErr);
  return ()=>{alive=false;img.removeEventListener('load',draw);img.removeEventListener('error',onErr);};
 },[url,w,height,l,b,r,t]);
 const style={position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none',opacity};
 if(filter)style.filter=filter;
 if(clipPath)style.clipPath=clipPath;
 return failed?fallback:h('canvas',{ref,width:Math.max(1,w),height:Math.max(1,height),class:'native-ui-image','aria-hidden':'true',style});
}

const RGB_CTRL_MATERIALS = new Set([
 'm_stripeline', 'm_terrain_1', 'm_wipe_rhodes_outline',
 'chain_line', 'chain_line_fx', 'waiting_dots',
]);
const colorToHex = c => '#' + [c.r, c.g, c.b].map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');

export function NativeNode({node:original,m,bind=()=>null,root=false,animations}){
 if(!original)return null;
 const node=nativeAnimatedNode(original,animations);
 const o=bind(node)||{};
 const dormant=!node.active&&o.show!==true;
 if(o.show===false||(dormant&&!o.keepInDom))return null;
 const st=root?{position:'relative',width:'100%',height:'100%'}:nativeRectStyle(node.rect);
 if(dormant)st.visibility='hidden';
 if(node.alpha!=null)st.opacity=node.alpha;if(node.mask)st.overflow='hidden';
 if(node.interactable===false||node.blocksRaycasts===false||o.pointerEvents==='none')st.pointerEvents='none';
 const image=node.image,sp=image&&altArtSprite(m.sprites[image.key]);
 let visual=null;
 if(image&&node.maskGraphic!==false&&!o.hideImage){
  const color=image.color,material=image.material,matName=material?.name||'';
  if(!sp){
   if(matName==='m_stripeline'){
    // Unity material m_stripeline: bg_stripe_repeat tiled scale.x=200 over 2400px (12px/tile), speedU=-1.2 (0.8333s/tile)
    const a=o.imageOpacity??color?.a??0.05;
    const hex=material?.color?colorToHex(material.color):'#18bc96';
    visual=h('span',{class:'native-ui-image native-mat-stripeline',style:{position:'absolute',inset:0,pointerEvents:'none',opacity:a,backgroundColor:hex,maskImage:'url("/assets/ui/native-autochess/textures/bg_stripe_repeat.png"), linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',WebkitMaskImage:'url("/assets/ui/native-autochess/textures/bg_stripe_repeat.png"), linear-gradient(to bottom, transparent 0%, #000 18%, #000 82%, transparent 100%)',maskSize:'12px 100%, 100% 100%',WebkitMaskSize:'12px 100%, 100% 100%',maskRepeat:'repeat-x, no-repeat',WebkitMaskRepeat:'repeat-x, no-repeat',maskComposite:'intersect',WebkitMaskComposite:'source-in'},'aria-hidden':'true'});
   }else if(matName==='m_wipe_circle_big'||matName==='m_wipe_circle'){
    const hex=material?.color?colorToHex(material.color):'#18bc96';
    const a=o.imageOpacity??color?.a??0.12;
    const innerPct=matName==='m_wipe_circle_big'
     ?Math.max(68,Math.min(84,(color?.g??0.68)*100+8.8))
     :Math.max(58,Math.min(82,(color?.g??0.9)*74));
    visual=h('span',{class:'native-ui-image',style:{position:'absolute',inset:0,pointerEvents:'none',opacity:a,borderRadius:'50%',background:`radial-gradient(circle closest-side, transparent 0%, transparent ${innerPct.toFixed(1)}%, ${hex} ${(innerPct+0.6).toFixed(1)}%, ${hex} 99.4%, transparent 100%)`},'aria-hidden':'true'});
   }else if(matName==='chain_line'){
    const hex=material?.color?colorToHex(material.color):'#49d6b0';
    visual=h('span',{class:'native-ui-image',style:{position:'absolute',inset:0,pointerEvents:'none',opacity:o.imageOpacity??color?.a??0.5,backgroundColor:hex},'aria-hidden':'true'});
   }else if(matName==='chain_line_fx'){
    const hex=material?.color?colorToHex(material.color):'#49d6b0';
    st.mixBlendMode='plus-lighter';
    visual=h('span',{class:'native-ui-image',style:{position:'absolute',inset:0,pointerEvents:'none',opacity:o.imageOpacity??color?.a??0.8,backgroundColor:hex,maskImage:'url("/assets/ui/native-autochess/textures/fx_line.png")',WebkitMaskImage:'url("/assets/ui/native-autochess/textures/fx_line.png")',maskSize:'100% 100%',maskRepeat:'no-repeat'},'aria-hidden':'true'});
   }
  }else{
   const imgStyle={position:'absolute',inset:0,opacity:o.imageOpacity??color?.a??1,pointerEvents:'none'};
   const bossInk = BOSS_PROMPT_INK[matName];
   const bossTexture = bossInk && BOSS_PROMPT_TEXTURES[image.key];
   const isRgbCtrl = !!(material?.imageControl || RGB_CTRL_MATERIALS.has(matName));
   if(material?.dst===1)st.mixBlendMode='plus-lighter';
   else if(material?.additive||matName==='m_add'||matName==='m_add2'||matName==='sources_glow')st.mixBlendMode='screen';
   if(matName==='m_wipe_black_matte'){
    imgStyle.backgroundColor='#000000';
    imgStyle.opacity=o.imageOpacity??color?.a??1;
    visual=h('span',{class:'native-ui-image',style:imgStyle,'aria-hidden':'true'});
   }else{
    if(material?.imageControl && !/^m_wipe_rhodes/.test(matName)){
     const intensity=Math.max(0,color?.b??material.intensity??1);
     imgStyle.opacity*=(material.color?.a??1)*Math.min(1,intensity)*(material.revert2&&material.dissolve2?Math.max(0,Math.min(1,color?.g??1)):1);
     if(matName==='blood_glow_out')imgStyle.opacity*=bloodGlowOutOpacity(color);
     if(matName==='blood_line_add'&&node.path.startsWith('/multi_boss_prepare_dialog/'))imgStyle.clipPath=bloodLineAddClipPath(color);
     if(intensity>1)imgStyle.filter=`brightness(${intensity})`;
    }else if(matName==='m_wipe_rhodes'||matName==='m_wipe_rhodes_glow'||matName==='m_wipe_rhodes_add'){
     // Vertex R carries dissolve sweep along the ship (1.0 -> 0.09). Map to directional wipe reveal.
     const r=Math.max(0,Math.min(1,color?.r??0));
     if(r>0.12){
      const hidePct=Math.max(0,Math.min(100,(r-0.12)/0.88*100));
      imgStyle.clipPath=`inset(${hidePct.toFixed(1)}% 0 0 0)`;
     }
     if(matName==='m_wipe_rhodes_add'){
      const g=Math.max(0,Math.min(1,color?.g??1));
      imgStyle.opacity=(o.imageOpacity??color?.a??1)*Math.min(1,g*1.4);
     }else if(matName==='m_wipe_rhodes_glow'){
      imgStyle.filter='brightness(1.8)';
     }
    }
    // This postprocess material carries literal animated RGB. Dissolve shaders use those channels as control data.
    if(matName==='color_mosaic'&&color&&original.image?.color){const base=original.image.color.r;if(base>0)imgStyle.filter=`brightness(${Math.max(0,color.r/base)})`;}
    if(image.type===3){const f=Math.max(0,Math.min(1,o.fill??image.fill??1)),origin=image.fillOrigin||0;
     if(image.fillMethod===0)imgStyle.clipPath=origin?`inset(0 0 0 ${(1-f)*100}%)`:`inset(0 ${(1-f)*100}% 0 0)`;
     else if(image.fillMethod===1)imgStyle.clipPath=origin?`inset(0 0 ${(1-f)*100}% 0)`:`inset(${(1-f)*100}% 0 0 0)`;
     else if(image.fillMethod===4){const start=[180,90,0,270][origin]||0,span=f*360;imgStyle.maskImage=`conic-gradient(from ${image.fillClockwise===false?start-span:start}deg,#000 0deg ${span}deg,transparent ${span}deg)`;}
    }
    const promptBg = /^(?:\/multi_boss_prepare_dialog|\/hidden_boss_prepare_dialog)\/bg_mask\//.test(node.path)
     ? { team_boss_start_bg_999372755888385278:'team_boss_start_bg', 'bg_type_01_-6837376516625004084':'bg_type_01' }[image.key] : null;
    const url=promptBg ? `/assets/ui/native-autochess/boss-prompt/${promptBg}.png` : image.palette?.[o.palette]||image.url||sp.url;
    if((image.type===1||image.type===2)&&sp.border.some(Boolean)&&!o.flatImage){
     const[l,b,r,top]=sp.border;Object.assign(imgStyle,{borderStyle:'solid',borderColor:'transparent',borderWidth:`${top}px ${r}px ${b}px ${l}px`,borderImageSource:`url("${url}")`,borderImageSlice:`${top} ${r} ${b} ${l} fill`,borderImageRepeat:image.type===2?'repeat':'stretch',boxSizing:'border-box'});
    }else Object.assign(imgStyle,{backgroundImage:`url("${url}")`,backgroundSize:image.type===2?`${sp.size[0]}px ${sp.size[1]}px`:'100% 100%',backgroundRepeat:image.type===2?'repeat':'no-repeat'});
    if(bossTexture){
     delete imgStyle.backgroundImage;delete imgStyle.borderStyle;
     Object.assign(imgStyle,{backgroundColor:bossInk,maskImage:`url("/assets/ui/native-autochess/boss-prompt/${bossTexture}.png")`,maskMode:'luminance',maskSize:'100% 100%',maskRepeat:'no-repeat'});
    }
    else if(o.tint){delete imgStyle.backgroundImage;Object.assign(imgStyle,{backgroundColor:o.tint,maskImage:`url("${url}")`,WebkitMaskImage:`url("${url}")`,maskSize:'100% 100%',WebkitMaskSize:'100% 100%',maskRepeat:'no-repeat'});}
    else if(isRgbCtrl){
     // For _RgbCtrl / imageControl materials, image.color.rgb carries shader control data — real tint is material.color.
     const mc=material?.color;
     if(mc&&(mc.r<0.999||mc.g<0.999||mc.b<0.999)){
      const hex=colorToHex(mc);
      delete imgStyle.backgroundImage;delete imgStyle.borderStyle;
      Object.assign(imgStyle,{backgroundColor:hex,maskImage:`url("${url}")`,WebkitMaskImage:`url("${url}")`,maskSize:'100% 100%',WebkitMaskSize:'100% 100%',maskRepeat:'no-repeat',maskPosition:'center'});
     }
    }
    else if(color&&(color.r!==1||color.g!==1||color.b!==1)){
     const hex=colorToHex(color);
     delete imgStyle.backgroundImage;delete imgStyle.borderStyle;
     Object.assign(imgStyle,{backgroundColor:hex,backgroundBlendMode:'multiply',maskImage:`url("${url}")`,maskSize:'100% 100%',maskRepeat:'no-repeat',maskPosition:'center'});
    }
    visual=h('span',{class:'native-ui-image',style:imgStyle,'data-material-ink':bossTexture?'1':undefined,'aria-hidden':'true'});
    if(image.type===1 && imgStyle.borderStyle==='solid' && imgStyle.borderImageSource && !o.tint && shouldUseSeamlessNineSlice(node.path)){
     visual=h(RoundPlate,{url,border:sp.border,rect:original.rect,opacity:imgStyle.opacity,filter:imgStyle.filter,clipPath:imgStyle.clipPath,fallback:visual});
    }
   }
  }
 }
 if(node.maskGraphic===false&&sp){st.maskImage=`url("${sp.url}")`;st.maskSize='100% 100%';st.maskRepeat='no-repeat';}
 const text=o.text??node.text?.value;
 if(node.text){const f=node.text.font||{},align=f.m_Alignment??4;Object.assign(st,{display:'flex',alignItems:align<3?'flex-start':align<6?'center':'flex-end',justifyContent:align%3===0?'flex-start':align%3===1?'center':'flex-end',fontSize:(f.m_FontSize||f.m_MaxSize||18)+'px',fontFamily:node.fontName?`"${node.fontName}",sans-serif`:undefined,fontWeight:node.fontName?.includes('Heavy')?900:node.fontName?.includes('Medium')?500:400,lineHeight:1.1,color:rgba(node.text.color),whiteSpace:'nowrap'});}
 Object.assign(st,o.style);
 const Tag=o.onClick?'button':'div';
 return h(Tag,{ref:o.ref,class:'native-ui-node '+(o.class||''),style:st,'data-native-path':node.path,'data-testid':o.testid,onClick:o.onClick,type:o.onClick?'button':undefined,'aria-label':o.label,role:o.role,'aria-selected':o.selected==null?undefined:String(o.selected),disabled:o.disabled},visual,o.content??text,...(o.content===undefined?node.children.map(c=>h(NativeNode,{key:c.path,node:c,m,bind,animations})):[]));
}

export const liveNativeText=(n,text)=>({text:String(text),...(n.rect?.m_SizeDelta.x===0?{style:{width:'max-content',translate:`${-100*n.rect.m_Pivot.x}% 0`}}:{})});

/** Personal report slots stay in the original outer-client RectTransforms; portrait uses the vertical flow. */
export function NativePersonalResult({stage,win,rounds}){
 const clipName=win?'auto_chess_settle_game_personal_in_success':'auto_chess_settle_game_personal_in_fail',motion=useNativeAnimation('settle-personal:'+win,clipName);
 const m=useNativeUi(),v=useNativeViewport();if(!m||!motion.clips||v.portrait)return stage;
 const source=nativeFind(m.layouts.auto_chess_settle_game_state,'/personal_view_holder/auto_chess_settle_game_personal_view');if(!source)return stage;
 const parts=[stage.props.children].flat(Infinity).filter(x=>x&&typeof x==='object'),slot=cls=>parts.find(x=>String(x.props?.class||'').split(' ').includes(cls));
 const ops=slot('sops'),cards=[ops?.props.children].flat(Infinity).flatMap(row=>[row?.props?.children].flat(Infinity)).filter(Boolean),level=parts.find(x=>x.type?.name==='LevelStrip'),next=slot('settle__next');
 const clip=motion.clips?.[clipName];
 const bind=n=>{
  const p=n.path;
  if(n.path===source.path)return{show:true};
  if(n.name==='group_fail')return{show:!win};if(n.name==='group_success')return{show:win};
  if(n.name==='blocker')return{show:false};
  if(n.name==='logo_season'&&p.includes('/group_logo_left/'))return{content:parts.find(x=>x.type?.name==='Logo')};
  if(n.name==='part_quit')return{show:false};if(n.name==='part_fail')return{show:!win};if(n.name==='part_success')return{show:win};
  if(p.includes('/container_round/')&&n.name==='text_round')return liveNativeText(n,rounds);
  if(p.includes('/container_round/')&&n.name==='text_title')return{text:t('通过回合')};
  if(n.name==='text_success')return{show:win,text:t('模拟完成')};if(n.name==='text_fail')return{show:!win,text:t('模拟中断')};
  if(n.name==='part_team_logo')return{content:slot('sself__band')};if(n.name==='part_mode')return{content:slot('sself__mode')};
  if(n.name==='container_id_info')return{content:slot('splate')};
  const match=/^auto_chess_settle_game_char_item_(\d+)$/.exec(n.name);if(match)return{content:cards[Number(match[1])-1]||null};
  if(n.name==='container_band')return{content:parts.find(x=>x.type?.name==='BondBar')};
  if(n.name==='group_boss')return{content:slot('sself__medals')};
  if(n.name==='container_left'&&level)return{content:h(level.type,{...level.props,native:true})};
  if(n.name==='btn_next')return{show:true,onClick:next?.props.onClick,ref:next?.ref,label:t('下一步'),class:'native-settle-next'};
  if(n.name==='text_next')return{text:t('下一步')};
  return null;
 };
 const scale=Math.min(v.width/1280,v.height/720);
 // The existing radar intro consumed the first1.5s. The source clip targets the container, not the view holder.
 return h('div',{class:'native-settle-canvas',style:{position:'absolute',left:'50%',top:'50%',width:'1280px',height:'720px',transform:outcomeTransform(scale)}},h(NativeNode,{node:source,m,bind,root:true,animations:clip?[{clip,time:motion.time+1.5,root:source.path+'/container'}]:[]}));
}

/** Original reward→daily→LV ordering and masks, filled by the existing account-progression counters. */
export function NativeSettlementRewards({gain,lv,lv0,daily,bonus,counted,test}){
 const m=useNativeUi();if(!m)return null;
 const source=nativeFind(m.layouts.auto_chess_settle_game_state,'/panel_down/container_left');if(!source)return null;
 const bind=n=>{
  const p=n.path;
  if(n.name==='part_warning')return{show:!counted};
  if(p.includes('/part_warning/')&&n.text)return{text:test?t('测试对局不计入等级'):t('非官方对局不计入等级')};
  if(n.name==='part_reward')return{show:counted};if(n.name==='part_daily')return{show:counted&&!!daily};
  if(p.includes('/part_reward/')&&n.name==='text_num')return liveNativeText(n,gain);
  if(p.includes('/part_reward/')&&n.name==='text_title')return{text:t('获得卫戍认证！')};
  if(n.name==='text_normal_reward')return{text:t('常规获得')};
  if(p.includes('/part_daily/')){
   if(n.name==='daily_task')return{show:bonus>0};if(n.name==='daily_progress')return{show:!(bonus>0)};
   if(n.name==='text_num')return liveNativeText(n,'+'+bonus);
   if(n.name==='text_title'||n.name==='text_daily')return{text:t('每日防卫目标')};
   if(n.name==='text_mun')return{...liveNativeText(n,`${daily?.today||0}/${daily?.need||0}`),content:`${daily?.today||0}/${daily?.need||0}`};
   if(n.name==='fill')return{style:{width:`${Math.min(1,(daily?.today||0)/Math.max(1,daily?.need||1))*100}%`}};
  }
  if(p.includes('/part_progress/')){
   if(n.name==='text_lv')return liveNativeText(n,lv.lv);
   if(n.name==='levelup')return{show:lv.lv>lv0.lv};if(n.name==='max')return{show:lv.max};
   if(n.name==='text_limit')return{...liveNativeText(n,`${lv.into}/${lv.need}`),show:!lv.max,content:`${lv.into}/${lv.need}`};
   if(n.name==='fill')return{style:{width:`${lv.max?100:100*lv.into/Math.max(1,lv.need)}%`}};
  }
  return null;
 };
 return h(NativeNode,{node:source,m,bind,root:true});
}

/** Six-card decision screen; retain the remake's parallel-squad state and the original 307x271 grid. */
export function NativeChoiceLayout({children,count=6,banner=null}){
 const m=useNativeUi(),v=useNativeViewport(),parts=[children].flat(Infinity).filter(x=>x&&typeof x==='object');
 const scale=Math.min(v.width/1280,v.height/720);
 const fallback=()=>h('div',{class:'spov__inner',style:{'--choice-banner-scale':scale}},children,banner);
 if(!m||v.portrait)return fallback();
 const source=m.layouts.autochess_battle_effect_choose_panel;if(!source)return fallback();
 const has=cls=>parts.find(x=>String(x.props?.class||'').split(' ').includes(cls)),header=has('spov__head'),grid=has('spov__grid'),extra=parts.filter(x=>x!==header&&x!==grid);
 const bind=n=>{
  if(n.name==='group_card_big'||n.name==='panel_player_select')return{show:false};
  if(n.name==='group_card_small')return{show:true,content:grid,style:count<=3?{top:'calc(50% - 136px)',height:'271px'}:undefined};
  if(n.name==='group_title')return{content:header};
  if(n.name==='group_tip')return{show:extra.length>0,content:extra,class:'native-choice-groups',style:{left:'16px',top:'130px',width:'156px',height:'540px',overflow:'auto'}};
  return null;
 };
 return h('div',{class:'spov__native-canvas',style:{position:'absolute',left:'50%',top:'50%',width:v.width/scale+'px',height:'720px',transform:`translate(-50%,-50%) scale(${scale})`}},h(NativeNode,{node:source,m,bind,root:true}),banner);
}

export function NativeChoiceCard({children,armed=false,taken=false,busy=false}){
 const m=useNativeUi(),v=useNativeViewport();
 const legacy=[children].flat(Infinity).find(x=>x&&typeof x==='object');
 if(!m||v.portrait)return legacy;
 const source=m.layouts.card_small_item;if(!source)return legacy;
 const parts=[legacy?.props.children].flat(Infinity).filter(x=>x&&typeof x==='object'),has=cls=>parts.find(x=>String(x.props?.class||'').split(' ').includes(cls));
 const bind=n=>{
  if(n.name==='btn_main')return{onClick:legacy?.props.onClick,disabled:legacy?.props.disabled,label:legacy?.props['aria-label']};
  if(n.name==='bg_glow')return{show:armed};if(n.name==='bg_normal')return{show:!taken};if(n.name==='bg_grey'||n.name==='grey_repeat_line')return{show:taken};
  if(n.name==='frame_select')return{show:armed};if(n.name==='group_cost')return{show:false};
  if(n.name==='group_layout')return{content:h('div',{class:'native-choice-copy'},has('spcard__head'),has('spcard__desc'))};
  if(n.name==='group_avatar')return{content:has('spcard__taker')||null};
  if(n.name==='btn_certain')return{show:armed&&!busy,onClick:legacy?.props.onClick,disabled:legacy?.props.disabled,label:t('确认选择'),class:'native-choice-confirm',style:{opacity:1}};
  if(n.name==='text'&&n.path.includes('/btn_certain/'))return liveNativeText(n,t('确认选择'));
  return null;
 };
 return h('div',{class:legacy?.props.class,role:'group','aria-label':legacy?.props['aria-label'],'aria-busy':legacy?.props['aria-busy'],'aria-pressed':legacy?.props['aria-pressed']},h('div',{class:'native-choice-card'},h(NativeNode,{node:source,m,bind,root:true}),busy?has('spcard__busy'):null));
}

export function NativeResultLikeGraphic({on=false}){
 const m=useNativeUi(),motion=useNativeAnimation('result-like:'+on,'auto_chess_settle_game_btn_like_on');if(!m)return null;
 const source=nativeFind(m.layouts.auto_chess_settle_game_player_item,'/container_like/btn_like');if(!source)return null;
 const bind=n=>n.name==='image_off'?{show:!on}:n.name==='image_on'?{show:on,style:!motion.clips?{opacity:1}:undefined}:n.name==='ui_particle'?{show:false}:null;
 return h('span',{class:'native-result-like-graphic'},h(NativeNode,{node:source,m,bind,root:true,animations:on&&motion.clips?[{clip:motion.clips.auto_chess_settle_game_btn_like_on,time:motion.time,root:source.path}]:[]}));
}

export function NativeTeamPlayer({body,player,self,title,onDetail}){
 const m=useNativeUi(),v=useNativeViewport(),motion=useNativeAnimation('team-player:'+player.playerId,'auto_chess_settle_game_player_item_show');
 if(!m||v.portrait)return body;const source=m.layouts.auto_chess_settle_game_player_item;if(!source)return body;
 const parts=[body.props.children].flat(Infinity).filter(x=>x&&typeof x==='object'),slot=cls=>parts.find(x=>String(x.props?.class||'').split(' ').includes(cls)),art=slot('tcard__art');
 const image=[art?.props.children].flat(Infinity).find(x=>String(x?.props?.class||'').includes('tcard__img'));
 const titleNode=[art?.props.children].flat(Infinity).find(x=>String(x?.props?.class||'').includes('tcard__title')),titleIcon=[titleNode?.props.children].flat(Infinity).find(Boolean);
 const like=[slot('tcard__chips')?.props.children].flat(Infinity).find(x=>x?.type?.name==='ResultEndorseButton');
 const bind=n=>{
  const p=n.path;
  if(n.name==='group_char')return{show:true};
  if(n.name==='root'&&p.includes('/group_char/'))return{content:h('div',{class:'native-team-art'},image),style:{position:'absolute',inset:0,left:0,top:0,width:'100%',height:'100%',transform:'none'}};
  if(n.name==='group_normal')return{show:!!player.left};if(n.name==='group_complete')return{show:!player.left};
  if(n.name==='panel_complete')return{show:!player.left};if(n.name==='panel_fail')return{show:false};if(n.name==='panel_quit')return{show:!!player.left};if(n.name==='panel_battle')return{show:false};
  if(p.includes('/group_round/')&&n.text)return liveNativeText(n,/num|round/.test(n.name)?player.roundsPassed:player.left?t('连接中断'):t('通过回合'));
  if(n.name==='group_title')return{show:!!title};if(n.name==='group_title_checking'||n.name==='group_report'||n.name==='panel_self_like')return{show:false};
  if(n.name==='panel_title'&&p.includes('/group_title/'))return{style:{display:'flex',alignItems:'center',justifyContent:'center',gap:'4px',width:'max-content',translate:'-50% 0'}};
  if(n.name==='title_icon')return{content:titleIcon,style:{position:'relative',left:'auto',top:'auto',width:'36px',height:'36px',transform:'none'}};
  if(n.name==='text_title'&&p.includes('/group_title/'))return{text:title?.name||'',style:{position:'relative',left:'auto',top:'auto',width:'max-content',fontSize:'28px',transform:'none'}};
  if(n.name==='root_card')return{content:slot('tcard__plate')};if(n.name==='bg_self'||n.name==='self_icon')return{show:self};if(n.name==='bg_back')return{show:!self};
  if(n.name==='container_like')return{show:!self&&!!like,content:like};
  if(n.name==='panel_others')return{show:true};
  if(n.name==='btn_add'||n.name==='btn_send')return{show:false};if(n.name==='btn_friend')return{show:true,onClick:onDetail,label:t('数据详情')};
  return null;
 };
 return h('article',{class:body.props.class+' native-team-player',style:body.props.style},h(NativeNode,{node:source,m,bind,root:true,animations:motion.clips?[{clip:motion.clips.auto_chess_settle_game_player_item_show,time:motion.time,root:source.path}]:[]}));
}

export function NativeTeamResult({stage,r,rounds,backLabel}){
 const m=useNativeUi(),v=useNativeViewport(),motion=useNativeAnimation('team-results','auto_chess_settle_game_teamshow_in');
 if(!m||v.portrait)return stage;
 const source=nativeFind(m.layouts.auto_chess_settle_game_state,'/team_view_holder/auto_chess_settle_game_team_view');if(!source)return stage;
 const parts=[stage.props.children].flat(Infinity).filter(x=>x&&typeof x==='object'),slot=cls=>parts.find(x=>String(x.props?.class||'').split(' ').includes(cls)),outcome=slot('steam__outcome'),tags=[outcome?.props.children].flat(Infinity).find(x=>String(x?.props?.class||'').includes('steam__tags'));
 const back=slot('settle__back'),detail=slot('steam__detail'),rows=[slot('steam__when')?.props.children].flat(Infinity).filter(Boolean),backNode=String(backLabel).includes('同盟')?'btn_r_back_room':'btn_r_back_home';
 const bind=n=>{
  const p=n.path;if(n.path===source.path)return{show:true};
  if(n.name==='panel_success')return{show:r.victory};if(n.name==='panel_fail')return{show:!r.victory};if(n.name==='panel_quit')return{show:false};
  if(n.name==='goup_main')return{content:slot('steam__cards')};
  if(n.name==='logo_season')return{content:parts.find(x=>x.type?.name==='Logo')};
  if(n.name==='group_report'||n.name==='container_round_quit')return{show:false};
  if(n.name==='container_round')return{show:true};
  if(n.name==='text_success')return{show:r.victory,text:t('模拟完成')};if(n.name==='text_fail')return{show:!r.victory,text:t('模拟中断')};if(n.name==='text_quit')return{show:false};
  if(n.name==='round_success_sp')return{show:r.victory&&r.hiddenCleared};if(n.name==='round_success')return{show:r.victory&&!r.hiddenCleared};if(n.name==='round_fail')return{show:!r.victory};
  if(p.includes('/container_round/')&&n.name==='text_num')return liveNativeText(n,rounds);
  if(p.includes('/container_round/')&&n.name==='text_info')return{text:t('同盟通过回合')};
  if(n.name==='container_time')return{content:rows[0]};if(n.name==='container_date')return{content:rows[1]};
  if(/^btn_r_/.test(n.name))return{show:n.name===backNode,onClick:back?.props.onClick,ref:back?.ref,label:backLabel,class:'native-team-back'};
  if(n.name==='btn_l_home')return{show:true,onClick:detail?.props.onClick,label:t('数据详情'),class:'native-team-report-full'};
  if(p.includes('/panel_btn/')&&n.name==='text_info')return liveNativeText(n,p.includes('/btn_l_home/')?t('数据详情'):backLabel);
  return null;
 };
 const scale=Math.min(v.width/1280,v.height/720);
 return h('div',{class:'native-settle-canvas native-team-canvas',style:{position:'absolute',left:'50%',top:'50%',width:'1280px',height:'720px',transform:outcomeTransform(scale)}},h(NativeNode,{node:source,m,bind,root:true,animations:motion.clips?[{clip:motion.clips.auto_chess_settle_game_teamshow_in,time:motion.time,root:source.path+'/container'}]:[]}),h('div',{class:'native-team-mode'},tags),slot('steam__slot'));
}

/** Original final-assault/core/end panels. The owner keeps the field usable during these presentation clips. */
export function NativeBossPlate({children,kind,rows=[],total=0,bossIcon,hiddenIcon,myId}){
 const m=useNativeUi(),v=useNativeViewport();
 const multi=kind==='final'&&rows.length>1,clipName=kind==='final'?(multi?'panel_team_boss_start_in_02':'panel_single_boss_start_in'):kind==='core'?'panel_boss_sp_start_in':kind==='allClear'?'battle_win_all_boss':kind==='coreFail'?'battle_lose_break_one_boss':'battle_lose_all_out';
 const motion=useNativeAnimation('boss-plate:'+kind);
 // Larger fan rooms keep the existing variable-row presentation; the original has only 2/3/4-player branches.
 if(!m||!motion.clips||v.portrait||rows.length>4)return children;
 const source=m.layouts[kind==='final'?(multi?'multi_boss_prepare_dialog':'single_boss_prepare_dialog'):kind==='core'?'hidden_boss_prepare_dialog':kind==='allClear'?'panel_win_all_boss':kind==='coreFail'?'panel_lose_break_one_boss':'panel_lose_all_out'];
 if(!source)return children;
 const branch=rows.length===2?'group_team_02':rows.length===3?'group_team_03':'group_team';
 const bind=n=>{
  const p=n.path;
  if(kind==='final'&&n.name==='icon_boss_large')return{tint:'#ff7b22'};
  if(/^group_team(?:_0[23])?$/.test(n.name))return{show:multi&&n.name===branch};
  const slot=/^panel_mumber_0([1-4])$/.exec(n.name);
  if(slot){const row=rows[Number(slot[1])-1];return{show:!!row,content:row?h(NativeBossPlayer,{m,row,self:row.player?.playerId===myId}):null};}
  if(n.name==='text_blood')return liveNativeText(n,total);
  if(n.name==='bg'&&(p.includes('/boss_info/')||p.includes('/boss_info_sp/'))){const icon=p.includes('/boss_info_sp/')?(hiddenIcon||bossIcon):bossIcon;return{content:icon?h('img',{src:icon,alt:'',class:'native-boss-portrait',draggable:false}):null};}
  if(n.name==='text_desc')return{...liveNativeText(n,kind==='final'?t('合力击败敌方领袖！'):kind==='core'?t('隐秘核心已解锁'):kind==='coreFail'?t('未能击破隐秘核心'):t('模拟中断')),class:'native-boss-title'};
  if(n.name==='text_title')return{...liveNativeText(n,kind==='core'?t('挑战失败不影响最终结算'):t('最终攻势')),class:'native-boss-subtitle'};
  return null;
 };
 // [ASSUMED] Start the second source clip when the first completes; the Unity controller's transition is unavailable.
 const first=motion.clips.panel_team_boss_start_in_01,secondAt=nativeClipDuration(first);
 const animations=multi?[{clip:first,time:motion.time,root:source.path},...(motion.time>=secondAt?[{clip:motion.clips[clipName],time:motion.time-secondAt,root:source.path}]:[])]:[{clip:motion.clips[clipName],time:motion.time,root:source.path}];
 const legacy=[children].flat(Infinity).find(x=>x&&typeof x==='object'),scale=Math.min(v.width/1280,v.height/720);
 return h('div',{...legacy?.props,class:(legacy?.props.class||'')+' bpl--native',children:undefined},h('div',{class:'native-boss-canvas',style:{width:'1280px',height:'720px',transform:outcomeTransform(scale)}},h(NativeNode,{node:source,m,bind,root:true,animations})));
}

function NativeBossPlayer({m,row,self}){
 const source=m.layouts.boss_prepare_player_item;if(!source)return null;
 const bind=n=>n.name==='avatar_container'?{content:row.avatar}:n.name==='mine'?{show:self}:n.name==='text_blood'?liveNativeText(n,row.lp):null;
 return h('div',{class:'native-boss-player'},h(NativeNode,{node:source,m,bind,root:true}));
}

/** Original difficulty-vehicle hierarchy: all parts share the source perspective and animation clock. */
export function NativeSimulationHologram({difficulty,solo=false,fallback}){
 const m=useNativeUi('difficulty'),mode=({FUNNY:'funny',NORMAL:'normal',HARD:'hard',ABYSS:'abyss'})[difficulty]||'normal';
 const vehicleClips=useNativeClips('difficulty'),host=useRef(null),[size,setSize]=useState({width:660,height:440});
 useEffect(()=>{
  const el=host.current;if(!el)return;
  const observer=new ResizeObserver(()=>{const width=el.clientWidth,height=el.clientHeight;setSize(old=>old.width===width&&old.height===height?old:{width,height});});
  observer.observe(el);return()=>observer.disconnect();
 },[m]);
 const page=m?.layouts?.auto_chess_mode_choice_state,parent=page&&nativeFind(page,'/auto_chess_mode_choice_bg_left'),source=parent?.children.find(n=>n.name===mode);
 const show=vehicleClips?.['auto_chess_mode_choice_'+mode+'_show'],cycle=vehicleClips?.['auto_chess_mode_choice_'+mode+'_loop'];
 useEffect(()=>{
  const stage=host.current?.querySelector('.native-vehicle-stage');if(!stage||!source||!show||!cycle)return;
  const motion=playNativeVehicleMotion(stage,source,show,cycle,parent.path,{reduced:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches});
  const sync=()=>{if(document.hidden)motion.pause();else motion.resume();};document.addEventListener('visibilitychange',sync);sync();
  return()=>{document.removeEventListener('visibilitychange',sync);motion.destroy();};
 },[source,show,cycle,solo]);
 if(!source)return fallback;
 const scale=Math.min(size.width/880,size.height/600),animations=show?[{clip:show,time:Infinity,root:parent.path}]:undefined;
 const beam=m.sprites.com_link_line_white_7763798395937189241?.url;
 const bind=n=>{
  if(n.path===source.path)return{show:true};
  // The source grid/flow use Unity-only shaders. Keep their source geometry; approximate flow with the original mask.
  if(n.name==='ui_particle'&&n.path.includes('/group_id_card/'))return{show:true,content:h('span',{class:'native-vehicle-avatar',style:{backgroundImage:`url("/assets/ui/native-autochess/vehicle-avatar-${mode}.png")`}})};
  if(n.name==='back_grid'||n.name==='img_desc_text'||n.name==='ui_particle'||n.name==='line_black'||n.name==='line_color')return{show:false};
  if(n.name==='line_main')return{content:h('span',{class:'native-vehicle-uplink',style:{maskImage:`url("${beam}")`}})};
  if(n.name==='img_light')return{class:'native-vehicle-uplink-glow'};
  if(solo&&(n.name==='root_left'||n.name==='root_right'))return{show:false};
  if(solo&&/^chess_\d+$/.test(n.name)&&n.name!==(n.path.includes('/bottom_01/')?'chess_01':mode==='funny'?'chess_05':'chess_07'))return{show:false};
  return null;
 };
 return h('div',{ref:host,class:'ship-scene native-vehicle-scene','data-vehicle-mode':mode,role:'img','aria-label':'RHODES ISLAND'},
  h('div',{class:'native-vehicle-grid','aria-hidden':true}),
  h('div',{class:'native-vehicle-stage',style:{transform:`translate(${-440*scale}px,${-300*scale}px) scale(${scale})`}},h(NativeNode,{node:source,m,bind,root:true,animations})));
}

/** The source difficulty drawer, keeping real room/create callbacks and the remake's optional test switch. */
export function NativeDifficultyDrawer({children,title,options,actions,onClose,transparent=false}){
 const m=useNativeUi('difficulty'),v=useNativeViewport(),motion=useNativeAnimation('mode-drawer','auto_chess_mode_select_in',false,'difficulty');
 const source=m?.layouts?.auto_chess_mode_choice_pop_view;
 if(!source||v.portrait)return h('div',{class:'difficulty-drawer-fallback'},h('header',null,h('button',{type:'button',onClick:onClose},t('返回')),h('h2',null,title)),options,actions);
 const optionParts=[options?.props?.children].flat(Infinity),pool=v.width>=1000?optionParts.find(n=>n?.props?.class==='native-difficulty-pool'):null;
 const nativeOptions=pool?h(options.type,{...options.props,children:optionParts.filter(n=>n!==pool)}):options;
 const bind=n=>{
  if(n.name==='blank_hotspot'||transparent&&n.name==='bg_black')return{show:false};
  if(n.name==='text_title'&&n.path.endsWith('/container/text_title'))return{text:title};
  if(n.name==='scroll_mode')return{content:nativeOptions,style:{overflow:'auto',touchAction:'pan-y'}};
  if(n.name==='btn_range_switch'||n.name==='btn_range_switch_team_root')return{show:false};
  if(n.name==='btn_matching')return{content:h('div',{class:'native-difficulty-action'},h(NativeNode,{node:n.children.find(c=>c.name==='bg'),m,root:true}),actions)};
  return null;
 };
 const scale=Math.min(v.width/1280,v.height/720);
 return h('div',{class:'native-difficulty-canvas',style:{width:'1280px',height:'720px',transform:`translate(-50%,-50%) scale(${scale})`}},children,h(NativeNode,{node:source,m,bind,root:true,animations:motion.clips?[{clip:motion.clips.auto_chess_mode_select_in,time:motion.time,root:source.path+'/container'}]:[]}),pool,h('button',{class:'native-difficulty-back',type:'button',onClick:onClose,'aria-label':t('返回')},'‹'));
}

export function NativeDifficultyCard({children,selected=false,name,info,icon}){
 const m=useNativeUi('difficulty'),v=useNativeViewport(),motion=useNativeAnimation('difficulty-card:'+selected,selected?'auto_chess_mode_select_btn_select_on':'auto_chess_mode_select_btn_select_off',false,'difficulty');
 if(!m||v.portrait)return children;
 const source=m.layouts.auto_chess_mode_choice_item_view;if(!source)return children;
 const bind=n=>{
  const p=n.path;
  if(n.name==='group_lock')return{show:false};if(n.name==='select_glow'||n.name==='select_icon')return{show:selected};
  if(n.name==='icon'&&p.includes('/grou_title/'))return{content:icon};
  if(n.name==='text_title')return{text:p.includes('/select_icon/')?t('已选定'):name};
  if(n.name==='text_tips')return{text:info.desc,style:v.width>=1000||v.touch&&v.width<=1000?{fontSize:'20px'}:undefined};
  if(n.name==='text_info')return{text:info.effects.map(e=>'· '+e).join('\n'),style:{whiteSpace:'pre-line',alignItems:'flex-start',fontSize:v.width>=1000?'20px':v.touch&&v.width<=1000?'22px':'16px'}};
  if(n.name==='hotspot')return{onClick:children.props.onClick,disabled:children.props.disabled,label:name};
  return null;
 };
 return h('div',{class:children.props.class+' native-difficulty-card',role:'radio','aria-checked':selected?'true':'false','data-difficulty':children.props['data-difficulty'],title:[info.desc,...info.effects,info.stageNote].filter(Boolean).join('\n')},h(NativeNode,{node:source,m,bind,root:true,animations:motion.clips?[{clip:motion.clips[selected?'auto_chess_mode_select_btn_select_on':'auto_chess_mode_select_btn_select_off'],time:motion.time,root:source.path+'/container'}]:[]}));
}

/** Original card texture/decorations beneath the live portrait and labels. */
export function NativeShopCardBackground({item=false,promotable=false}){
 const m=useNativeUi(),host=useRef(null),[scale,setScale]=useState(1);
 useLayoutEffect(()=>{const el=host.current;if(!el)return;const update=()=>setScale(el.clientHeight/175);const observer=new ResizeObserver(update);observer.observe(el);update();return()=>observer.disconnect();},[]);
 const source=m&&nativeFind(m.layouts.autochess_shop_card_item,item?'/group_equip':'/group_char');
 const bind=n=>n===source||item&&n.name==='root_name'?null:{show:['bg','bg_deco','repeat_line',...(item?['icon']:[])].includes(n.name)};
 return h('span',{ref:host,class:'scard__native-background','aria-hidden':true},
  source?h('span',{style:{position:'absolute',left:0,top:0,width:'158px',height:'175px',transform:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true})):null,
  promotable&&!item?h('span',{class:'scard__triple-fx',style:{position:'absolute',left:0,top:0,width:'158px',height:'175px',transform:`scale(${scale})`,transformOrigin:'0 0',zIndex:5,pointerEvents:'none'}},
   h('span',{class:'scard__triple-sweep'}),
   h('span',{class:'scard__triple-outline'}),
   h(ShopMergeParticles)):null);
}

// The authored bg/LEVEL share a frame across shop states; CSS exposes the small LEVEL only while folded.
// Two local layers keep LEVEL ahead of the same rig without binding shop actions or rebuilding the shop.
export function NativeShopFoldedFrame({level=1}){
 const m=useNativeUi(),host=useRef(null),[scale,setScale]=useState(1);
 useLayoutEffect(()=>{
  const funds=host.current?.closest('.funds');if(!funds)return undefined;
  const update=()=>{const next=funds.clientHeight/185;if(next>0)setScale(next);};
  const observer=new ResizeObserver(update);observer.observe(funds);update();return()=>observer.disconnect();
 },[]);
 const source=m&&nativeFind(m.layouts.autochess_shop,'/state_able/btn_open');
 // The sprite mint pixels span y7..191 (185px); its last green row is 3px above the source scene bottom.
 const scene={position:'absolute',right:0,bottom:`${-3*scale}px`,width:'168px',height:'184px',transform:`scale(${scale})`,transformOrigin:'100% 100%'};
 const background=n=>({show:n.path===source.path||n.name==='shadow'||n.name==='bg'});
 const foreground=n=>n.path===source.path||n.path.includes('/root_level')
  ?{show:true,...(n.name==='level_num'?{text:String(level)}:{})}:{show:false};
 return h('span',{ref:host,class:'funds__fold-native','aria-hidden':true,'data-native-fold-ready':source?'true':'false'},source?[
  h('span',{key:'background',class:'funds__native-background'},h('span',{style:{...scene,zIndex:0}},h(NativeNode,{node:source,m,bind:background,root:true}))),
  h('span',{key:'level',class:'funds__native-level',style:{...scene,zIndex:6}},h(NativeNode,{node:source,m,bind:foreground,root:true})),
 ]:null);
}

export function NativeShopFoldIcon({fallback=null}) {
 const m=useNativeUi(),source=m&&nativeFind(m.layouts.autochess_shop,'/fold_mask_spine/root_bubble/icon');
 return h('span',{class:'funds__fold-bubble','aria-hidden':true},source?h(NativeNode,{node:source,m,root:true,bind:()=>({show:true})}):fallback);
}

/** Full unfolded 111x175 card. Keep the complete normal hierarchy visible even when funds are insufficient. */
export function NativeShopUpgrade({level,max=false,armed=false,reason=null}){
 const m=useNativeUi(),host=useRef(null),[scale,setScale]=useState(1);
 useLayoutEffect(()=>{const el=host.current;if(!el)return;const update=()=>setScale(el.clientHeight/175);const observer=new ResizeObserver(update);observer.observe(el);update();return()=>observer.disconnect();},[]);
 // The original prefab carries three complete states under group_upgrade. Show the one the shop is actually in:
 // group_max (已满级), group_disable (资金不足 / 其它禁买), or group_normal (可升级 + 二次确认). Rendering
 // group_normal plus a greyed CSS filter was the imitation; upgrade_max / upgrade_disable is the real art.
 const sourceKey=max?'group_max':reason?'group_disable':'group_normal';
 const source=m&&nativeFind(m.layouts.autochess_shop,'/group_upgrade/'+sourceKey);
 const label=max?t('已满级'):armed?t('确认升级'):t('升级');
 const roman=['I','II','III','IV','V','VI'];
 const numeral=roman[level-1]??String(level);
 const next=roman[level]??String(level+1);
 const preview=armed&&!max;
 const digits=h('span',{class:`lvcard__digits${preview?' is-preview':''}`},
  h('span',{class:'lvcard__digit-current'},numeral),
  !max&&h('span',{class:'lvcard__digit-next'},next));
 const bind=n=>{
  // group_max / group_disable ship with active=false in the prefab (the original flips them at runtime), so the
  // root has to be shown explicitly — otherwise NativeNode returns null and the whole state renders as nothing.
  const lift=n===source?{show:true}:null;
  // group_max / group_disable carry their own art and their own tip colour; only their numerals and tip need text.
  if(sourceKey==='group_max'){
   if(n.name==='text_num')return{content:digits};
   if(n.name==='text_tip')return{text:label};
   return lift;
  }
  if(sourceKey==='group_disable'){
   if(n.name==='text_level')return{content:digits};
   if(n.name==='text_tip')return{text:label};
   return lift;
  }
  if(['root_fx','hotspot_normal','text_num_after','icon'].includes(n.name))return{show:false};
  if(n.name==='root_double_check')return{show:armed&&!max};
  if(n.name==='inner_bg'||n.name==='mask_loop_line')return{class:'lvcard__inner-plate'};
  if(n.name==='text_num_before')return{content:digits};
  if(n.name==='text_tip')return{show:!armed||max,text:label};
  if(n.name==='text_double_check')return{show:armed&&!max,text:label};
  return null;
 };
 return h('span',{ref:host,class:'lvcard__native','aria-hidden':true},source?
  h('span',{style:{position:'absolute',inset:0,width:'111px',height:'175px',transform:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true})):
  h('span',{class:'lvcard__fallback'},h('small',null,'LEVEL'),h('b',null,digits),h('span',null,label)));
}

/** 协议已失效 (self_dead_dialog): the whole official panel — the dim layer, the decorative 1000x520 mask board,
 * the 552x203 cross, the operator icon stack and the two 250x86 buttons. The project drew this with a Modal plus
 * a hand-painted CSS plate and an inline-SVG pixel face, which was the imitation.
 * The original's own btn_continue / btn_end art carries the button faces; the labels go into their text_desc. */
export function NativeDownedPlate({watch='',leave='',dead='',onWatch,onLeave}){
 const m=useNativeUi(),animClips=useNativeClips(),stageRef=useRef(null),motionRef=useRef(null),closingRef=useRef(false);
 const root=m?m.layouts.self_dead_dialog:null;
 useEffect(()=>{
  closingRef.current=false;
  const el=stageRef.current,showClip=animClips?.battle_lose_you_out_show;
  if(!el||!root||!showClip)return undefined;
  const reduced=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const ctrl=playNativeClipSequence(el,root,[{clip:showClip,delay:0,iterations:1,fill:'forwards',root:root.path}],root.path,{reduced});
  motionRef.current=ctrl;
  return()=>{ctrl.destroy();if(motionRef.current===ctrl)motionRef.current=null;};
 },[root,animClips]);
 if(!m||!root)return null;
 const closeWith=cb=>{
  if(!cb||closingRef.current)return;
  const el=stageRef.current,hideClip=animClips?.battle_lose_you_out_hide;
  const reduced=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if(!el||!hideClip||reduced){cb();return;}
  closingRef.current=true;
  motionRef.current?.destroy();
  const ctrl=playNativeClipSequence(el,root,[{clip:hideClip,delay:0,iterations:1,fill:'forwards',root:root.path}],root.path,{reduced:false,onComplete:()=>{closingRef.current=false;cb();}});
  motionRef.current=ctrl;
 };
 const bind=n=>{
  // icon_2 is a spare icon the original fades in; icon_1_mask + icon_text are the live pair.
  if(n.name==='icon_2')return {show:false};
  if(n.name==='img_add')return {show:false};
  if(n.name==='hotspot')return {show:false};
  // ★ 文字框保持 prefab 原尺寸（100×45，pivot 居中、x=+16）：那个 +16 正是给美术图标让位的位移。
  //   用 width:max-content 会把它撑破，文字压到图标上并溢出版面（实测过）。
  if(n.path.indexOf('/btn_continue/')>=0&&n.name==='text_desc')return {text:watch};
  if(n.path.indexOf('/btn_end/')>=0&&n.name==='text_desc')return {text:leave};
  // icon_text 是一块 74×21 的灰底占位（原版把它当前景遮罩用），sprite_01/02 是它下面两个空节点：一起隐掉。
  if(n.name==='icon_text')return {show:false};
  // group_main/text_desc：46px 红字，原版运行时才填「协议已失效」（美术里没有写死文字）。
  if(n.name==='text_desc')return {text:dead||''};
  // 命中区在 btn_* 自己身上：hotspot 在 prefab 里是 0×0 的占位，隐藏它、把点击挂到父节点才点得到。
  if(n.name==='btn_continue')return {onClick:()=>closeWith(onWatch),role:'button',label:watch||undefined,class:'ndp-btn'};
  if(n.name==='btn_end')return {onClick:()=>closeWith(onLeave),role:'button',label:leave||undefined,class:'ndp-btn'};
  return null;
 };
 // Every child of this prefab is anchored to the centre of a 1280x720 stage, so pin that canvas explicitly —
 // nativeRectStyle would otherwise resolve calc(50% …) against whatever box the caller happens to give us.
 // ★ 几何必须自包含：outer .downm-root 只是页面侧的层叠容器，组件不能依赖它给尺寸。
 //   实测缺这一层时根 div 高度为 0（宽度撑满 1280，子节点全 absolute ⇒ 内容高 0），整块面板消失。
 const scale=useNativeScale();
 return h('div',{class:'native-downed','data-testid':'downed-plate',
  style:{position:'fixed',inset:0,display:'block',overflow:'hidden',background:'rgba(3, 5, 4, .62)'}},
  h('div',{ref:stageRef,class:'native-downed__stage',
   style:{position:'absolute',left:'50%',top:'50%',width:'1280px',height:'720px',transform:'translate(-50%, -50%) scale(' + scale + ')',transformOrigin:'50% 50%'}},
   h(NativeNode,{node:root,m,bind,root:true})));
}
/** 等待队友 (battle_waiting_dialog): 584×284 官方底板 + 沙漏/机器人循环动画 + 双行文本。 */
export function NativeBattleWaiting({title='',subtitle=''}){
 const m=useNativeUi(),motion=useNativeAnimation('waiting','battle_waiting_loop_anim',true);
 if(!m)return null;
 const root=m.layouts.battle_waiting_dialog;
 if(!root)return null;
 const animations=motion.clips?.battle_waiting_loop_anim?[{clip:motion.clips.battle_waiting_loop_anim,time:motion.time,root:root.path,loop:true}]:undefined;
 const bind=n=>{
  if(n.name==='text_continue')return{text:title,style:{justifyContent:'flex-start'}};
  if(n.name==='text_waiting')return{text:subtitle,style:{justifyContent:'flex-start'}};
  return null;
 };
 const scale=useNativeScale(),W=584,H=284,BOX_H=140;
 // banner_back 584×284 含四周大范围柔光留白，实体底板高约 140px；外盒只占 140×scale 高度、overflow:visible，
 // 避免下方队友进度条（ProgressList）被透明留白顶出过大间距。
 return h('div',{class:'native-waiting','data-testid':'battle-waiting',style:{position:'relative',width:W*scale+'px',height:BOX_H*scale+'px',overflow:'visible',pointerEvents:'none'}},
  h('div',{class:'native-waiting__stage',style:{position:'absolute',left:'50%',top:'50%',width:W+'px',height:H+'px',transform:`translate(-50%,-50%) scale(${scale})`,transformOrigin:'50% 50%'}},
   h(NativeNode,{node:root,m,bind,root:true,animations})));
}
/** 替换装备 (equip_replace_dialog): 593×528 右侧停靠面板 + 干员头像 + 两枚装备选项卡（选中态 root_select 含确认按钮）。 */
export function NativeEquipReplace({title='',desc=null,avatar=null,options=[],selectedUid=null,busy=false,onSelect,onConfirm,onCancel,renderIcon,renderDesc}){
 const m=useNativeUi(),scale=useNativeScale();
 if(!m)return null;
 const root=m.layouts.equip_replace_dialog;
 if(!root)return null;
 const optFor=p=>p.includes('/btn_opiton_01')?options[0]:p.includes('/btn_opiton_02')?options[1]:null;
 const bind=n=>{
  const p=n.path;
  if(p==='/equip_replace_dialog/panel_back/back_1'||p==='/equip_replace_dialog/panel_back/back_2')return{onClick:onCancel,role:'button',label:t('取消'),style:{background:'transparent',border:0}};
  if(p==='/equip_replace_dialog/container/panel_container/group_fx_holder')return{style:{pointerEvents:'none'}};
  if(p==='/equip_replace_dialog/container/panel_container/group_doc')return{style:{pointerEvents:'none'}};
  if(p==='/equip_replace_dialog/container/panel_container/btn_close')return{onClick:onCancel,role:'button',label:t('关闭')};
  if(p==='/equip_replace_dialog/container/panel_container/btn_close/hotspot')return{show:false};
  if(p==='/equip_replace_dialog/container/panel_container/group_title/text_title')return{text:title};
  if(p==='/equip_replace_dialog/container/panel_container/group_title/text_desc')return{content:h('span',null,desc),style:{display:'block',whiteSpace:'normal',lineHeight:1.3}};
  if(p==='/equip_replace_dialog/container/panel_container/group_title/group_avatar/image_avatar')return{content:avatar,style:{display:'grid',placeItems:'center'}};
  if(p.includes('/btn_opiton_01')||p.includes('/btn_opiton_02')){
   const opt=optFor(p);
   if(!opt)return{show:false};
   const isSel=opt.uid===selectedUid;
   if(n.name==='btn_opiton_01'||n.name==='btn_opiton_02')return{testid:`eqr-opt-${opt.uid}`};
   if(n.name==='image_icon')return{content:renderIcon?renderIcon(opt):null,style:{display:'grid',placeItems:'center'}};
   if(n.name==='text_title')return{text:opt.name||opt.id,style:{whiteSpace:'normal',lineHeight:1.15}};
   if(n.name==='text_desc')return{content:renderDesc?renderDesc(opt):'',style:{whiteSpace:'normal',height:'auto',alignItems:'flex-start',justifyContent:'flex-start',lineHeight:1.35}};
   if(n.name==='group_select')return{show:!isSel,style:{zIndex:2}};
   if(n.name==='root_select')return{show:isSel,style:{opacity:1,zIndex:2}};
   if(n.name==='text_select')return liveNativeText(n,p.includes('/root_select/')?t('确认替换'):t('替换'));
   if(n.name==='hotspot'){
    if(p.includes('/root_select/'))return{onClick:()=>!busy&&onConfirm?.(opt.uid),role:'button',label:t('确认替换'),disabled:busy,class:'neqr-hit'};
    return{onClick:()=>onSelect?.(opt.uid),role:'radio',selected:isSel,label:opt.name||opt.id,class:'neqr-hit'};
   }
  }
  return null;
 };
 return h('div',{class:'native-eqr','data-testid':'equip-replace',role:'dialog','aria-modal':'true','aria-label':title,
  style:{position:'fixed',inset:0,display:'block',overflow:'hidden',background:'rgba(3,5,4,.45)',zIndex:60}},
  h('div',{class:'native-eqr__stage',
   style:{position:'absolute',left:'50%',top:'50%',width:'1280px',height:'720px',transform:`translate(-50%,-50%) scale(${scale})`,transformOrigin:'50% 50%'}},
   h(NativeNode,{node:root,m,bind,root:true})));
}
/** 头像框 (card_avatar_item): 49×49 官方底板 + 圆形裁剪 + 描边。未加载时透传 children，保证同步单测不空。 */
export function NativeCardAvatar({children,dim=false}){
 const m=useNativeUi();
 const root=m?.layouts?.card_avatar_item;
 if(!root)return children;
 const bind=n=>{
  if(n.name==='avatar')return{content:children,style:{display:'grid',placeItems:'center',opacity:dim?.45:1}};
  return null;
 };
 return h('span',{class:'native-card-avatar','data-testid':'card-avatar',style:{position:'relative',display:'inline-block',width:'49px',height:'49px',flex:'none'}},
  h(NativeNode,{node:root,m,bind,root:true}));
}
/** 盟约详情底板 (autochess_hud_bond_detail_dialog): 584×379 官方 detail_bg，作 .bpop 背景层。 */
export function NativeBondDetailBackdrop(){
 const m=useNativeUi(),root=m?.layouts?.autochess_hud_bond_detail_dialog,bg=root&&nativeFind(root,'/detail_panel/bg'),sp=bg?.image&&altArtSprite(m?.sprites?.[bg.image.key]);
 if(!sp)return null;
 return h('span',{class:'bpop__native-bg','aria-hidden':'true',style:{position:'absolute',inset:0,pointerEvents:'none',zIndex:0,backgroundImage:`url("${sp.url}")`,backgroundSize:'100% 100%',backgroundRepeat:'no-repeat',opacity:.92}});
}
/** 底部提示条底板 (panel_bottom_tips): 官方 9-slice img_bg_-71593996761926686，作 .shopbar__remain 背景层。 */
export function NativeBottomTipsBg(){
 const m=useNativeUi(),root=m?.layouts?.panel_bottom_tips,bkg=root&&nativeFind(root,'/bkg'),sp=bkg?.image&&altArtSprite(m?.sprites?.[bkg.image.key]);
 if(!sp)return null;
 const[l,b,r,top]=sp.border||[26,0,30,0];
 return h('span',{class:'shopbar__remain-native','aria-hidden':'true',style:{position:'absolute',inset:0,pointerEvents:'none',zIndex:0,borderStyle:'solid',borderColor:'transparent',borderWidth:`${top}px ${r}px ${b}px ${l}px`,borderImageSource:`url("${sp.url}")`,borderImageSlice:`${top} ${r} ${b} ${l} fill`,borderImageRepeat:'stretch',boxSizing:'border-box',filter:'brightness(0)',opacity:.78}});
}
/** 商店干员卡盟约条目 (autochess_shop_bond_item): 154×18 布局契约（22×22 图标 + 14px 名称）。 */
export function NativeShopBondItem({icon,name,off=false}){
 const m=useNativeUi(),root=m?.layouts?.autochess_shop_bond_item;
 if(!root)return h('span',{class:'scard__bond-inner'},icon,h('span',null,name));
 const bind=n=>{
  if(n.name==='icon')return{content:icon,style:{display:'grid',placeItems:'center'}};
  if(n.name==='txt')return{text:name,style:{fontSize:'14px',textDecoration:off?'line-through':undefined,opacity:off?.65:1}};
  return null;
 };
 return h('span',{class:'scard__bond--native','data-testid':'shop-bond-item',style:{position:'relative',display:'inline-block',width:'154px',height:'18px'}},
  h(NativeNode,{node:root,m,bind,root:true}));
}
export function NativePrepReady({ready=false,multi=false,label=null}){
 void multi;
 const m=useNativeUi(),clips=useNativeClips('full'),scale=useNativeScale();
 const btnRoot=m&&nativeFind(m.layouts.panel_prep_ready,'/btn_ready');
 const frameNode=btnRoot&&nativeFind(btnRoot,'/group_ready/frame');
 const switchClip=clips?.btn_ready_switch||null,frameLoopClip=clips?.btn_ready_frame_loop||null;
 const switchDur=(switchClip&&nativeClipDuration(switchClip))||(1/3);
 const reduced=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const[,setTick]=useState(0);
 const animRef=useRef(null);
 if(!animRef.current)animRef.current={switchTime:ready?switchDur:0,loopTime:reduced?1.1667:0,ready,dur:switchDur,lastNow:0};
 const st=animRef.current;
 if(st.dur!==switchDur){if(st.ready&&Math.abs(st.switchTime-st.dur)<1e-4)st.switchTime=switchDur;st.dur=switchDur;}
 useEffect(()=>{
  st.ready=ready;
  st.lastNow=globalThis.performance?.now?.()??Date.now();
  if(reduced){
   const nextSw=ready?switchDur:0;
   if(st.switchTime!==nextSw||st.loopTime!==1.1667){st.switchTime=nextSw;st.loopTime=1.1667;setTick(v=>v+1);}
   return undefined;
  }
  const stillSwitching=ready?st.switchTime<switchDur:st.switchTime>0;
  if(!stillSwitching&&ready)return undefined;
  let alive=true,raf=0;
  const step=now=>{
   if(!alive)return;
   if(globalThis.document?.hidden){st.lastNow=now;raf=requestAnimationFrame(step);return;}
   const dt=Math.min(0.05,Math.max(0,(now-st.lastNow)/1000));
   st.lastNow=now;
   st.switchTime=ready?Math.min(switchDur,st.switchTime+dt):Math.max(0,st.switchTime-dt);
   const moving=ready?st.switchTime<switchDur:st.switchTime>0;
   if((!ready||moving)&&frameLoopClip)st.loopTime+=dt;
   setTick(v=>v+1);
   if(!ready||moving)raf=requestAnimationFrame(step);
  };
  raf=requestAnimationFrame(step);
  return()=>{alive=false;cancelAnimationFrame(raf);};
 },[ready,switchDur,reduced,!!switchClip,!!frameLoopClip]);
 if(!btnRoot)return null;
 const animations=[];
 if(switchClip)animations.push({clip:switchClip,time:reduced?(ready?switchDur:0):st.switchTime,root:btnRoot.path,loop:false});
 if(frameLoopClip&&frameNode&&(!ready||(!reduced&&st.switchTime<switchDur)))animations.push({clip:frameLoopClip,time:reduced?1.1667:st.loopTime,root:frameNode.path,loop:true});
 // ★ 三个锚点全是 (1,1) 的固定点锚：nativeRectStyle 会算成 calc(100% + …)，所以 stage 必须显式给
 //   prefab 的真实画布尺寸（195.44×68.23），否则父级 0 尺寸会让整颗按钮塌成一条细线。
 const W=195.44,H=68.23;
 const titleText=p=>{const cancel=p.includes('/group_cancel/');return label&&cancel===!!ready?label:t(cancel?'取消准备':'准备就绪');};
 const bind=n=>{
  if(n===btnRoot)return{show:true};
  // group_cancel ships alpha=0 (the original cross-fades it in); while clips load, show only the active state at alpha=1.
  if(n.name==='group_ready')return{show:switchClip?true:!ready,style:{left:0,top:0,...(switchClip?{}:{opacity:ready?0:1})}};
  if(n.name==='group_cancel')return{show:switchClip?true:ready,style:{left:0,top:0,...(switchClip?{}:{opacity:ready?1:0})}};
  if(n.name==='hotspot'||n.name==='pc_key_holder'||n.name==='single_ref'||n.name==='multi_ref')return{show:false};
  // 1:1 还原源包 panel_prep_ready：保留 frame 边框与 add 光效叠加层，动画由 btn_ready_frame_loop 驱动，bg 走原版九宫格。
  if(n.name==='frame')return frameLoopClip?null:{style:{opacity:0.1}};
  if(n.name==='add')return{imageOpacity:frameLoopClip?undefined:0,style:{mixBlendMode:'plus-lighter',filter:'brightness(2)',pointerEvents:'none'}};
  // panel_content ships sizeDelta.x = 0 because a HorizontalLayoutGroup sizes it at runtime — the extraction keeps
  // the pre-layout box, so text_title (x=0) and icon (x=-19.7) collapse onto the same point and overlap.
  // Restore the layout group instead of nudging pixels: a centred flex row — glyph first (it sits at -19.7, i.e.
  // left), a 4px gap, then the label. Both children drop their absolute rects and become flex items.
  // ★ 不再叠加 prefab 的 +17.6px：那个 x 是「0 宽盒 + 布局组居中」时的落点，换成真 flex 居中后再加就偏 22px。
  if(n.name==='panel_content')return{style:{position:'absolute',left:'50%',top:'50%',width:'auto',height:'49px',translate:'-50% -50%',display:'flex',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:'4px'}};
  if(n.name==='text_title')return{text:titleText(n.path),style:{position:'static',order:2,inset:'auto',width:'max-content',translate:'none',lineHeight:'20px',whiteSpace:'nowrap'}};
  if(n.name==='icon'){const sz=n.path.includes('/group_cancel/')?'23px':'25px';return{style:{position:'static',order:1,inset:'auto',width:sz,height:sz,flex:'none',translate:'none'}};}
  // panel_player is the ready-count row (multi only); the original fills its avatars at runtime.
  // ★ 实测（headless Edge）：这一行只有 bg + frame_l/frame_r 三块空美术，container_player 里没有头像可填
  //   ⇒ 屏幕上留一个空括号框，纯噪声。原版的空行不会这样露出来（它总会填人）。
  //   文字去掉之后剩下的空框一并隐掉；成员就绪人数由 .readywrap__count 与 ReadyPlayerPips 在外面显示。
  if(n.name==='panel_player')return{show:false};
  // ★ 用户 2026-12-03 报「下面取消准备也多余了」：这里曾把 label 塞进 container_player，
  //   而 container_player 是 panel_player（已就绪人数头像行）的内容格子 —— 于是按钮下方
  //   多出一行同样的「取消准备」。头像行只放头像，不写字。
  if(n.name==='container_player')return null;
  return null;
 };
 return h('span',{class:'native-prep-ready','aria-hidden':true,style:{display:'block',position:'absolute',inset:0}},
  h('span',{style:{position:'absolute',left:0,top:0,width:W+'px',height:H+'px',transform:`scale(${scale})`,transformOrigin:'0 0'}},
   h(NativeNode,{node:btnRoot,m,bind,root:true,animations})));
}
export function NativeShopFunds({value}){
 const host=useRef(null),[scale,setScale]=useState(1),text=String(value);
 useLayoutEffect(()=>{const el=host.current;if(!el)return;const update=()=>{const next=Math.min(el.clientWidth/58,el.clientHeight/28);if(next>0)setScale(next);};const observer=new ResizeObserver(update);observer.observe(el);update();return()=>observer.disconnect();},[]);
 return h('span',{ref:host,class:'native-shop-funds'},
  h('span',{class:'native-shop-funds__text','aria-hidden':true},text),
  h('span',{style:{position:'absolute',left:'50%',top:'50%',width:'58px',height:'28px',transform:`translate(-50%,-50%) scale(${scale})`,transformOrigin:'50% 50%'}},h(NativeNumber,{parts:[text],width:58,height:28,size:Math.max(10,Math.min(28,78/text.length)),color:'#f8c62b'})));
}

export function NativeShopPrice({value,poor=false,tone='gold',scale:fixedScale=null,class:cls='',title}){
 const m=useNativeUi(),fallbackScale=useNativeScale(),host=useRef(null),[measuredScale,setScale]=useState(fallbackScale),source=m&&nativeFind(m.layouts.autochess_shop_cost_item,poor?'/root_grey':'/root_normal');
 const hasFixedScale=Number.isFinite(fixedScale)&&fixedScale>0;
 const scale=hasFixedScale?fixedScale:measuredScale;
 useLayoutEffect(()=>{
  if(hasFixedScale)return undefined;
  const el=host.current,shop=el?.closest('.shopbar');
  const update=()=>{const card=el?.closest('.scard')||shop?.querySelector('.scard');const size=card?parseFloat(getComputedStyle(card).height)/175:fallbackScale;if(size>0)setScale(size);};
  const observer=new ResizeObserver(update),card=el?.closest('.scard');
  if(shop)observer.observe(shop);if(card)observer.observe(card);update();
  return()=>observer.disconnect();
 },[fallbackScale,hasFixedScale]);
 if(!source)return h('span',{ref:host,class:cls,title},value);
 const bind=n=>n.path===source.path?{show:true}:n.name==='text_num'?{style:{translate:'0 4px'},content:h(NativeNumber,{parts:[String(value)],width:22,height:26,size:Math.min(22,36/String(value).length),color:!poor&&tone==='discount'?'#52dfb7':!poor&&tone==='premium'?'#ff8768':rgba(n.text?.color)})}:null;
 return h('span',{ref:host,class:'native-shop-price '+cls,title,style:{width:44*scale+'px',height:35*scale+'px'}},h('span',{style:{position:'absolute',inset:0,width:'44px',height:'35px',transform:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true})));
}

/** Presentation follows the real room.matchNow request; the source's unsupported region/cancel controls stay hidden. */
export function NativeMatchingBanner({state='pending'}){
 const m=useNativeUi(),v=useNativeViewport(),name=state==='success'?'banner_success_view_in':state==='failed'?'banner_fail_view_in':'banner_matching_in',motion=useNativeAnimation('matching:'+state,name);
 const title=state==='success'?t('匹配成功'):state==='failed'?t('匹配失败，请重试'):t('正在匹配…');
 const source=m?.layouts?.auto_chess_matching;if(!source)return h('div',{class:'matching-status-fallback',role:'status'},title);
 const group=state==='pending'?'banner_matching':state==='success'?'banner_success_view':'banner_fail_view';
 const bind=n=>{
  if(['banner_matching','banner_success_view','banner_fail_view'].includes(n.name))return{show:n.name===group};
  if(['btn_stop','matching_type','text_time'].includes(n.name))return{show:false};
  if(n.name==='text_title'||n.name==='text_info')return liveNativeText(n,title);
  if(n.name==='text_tips')return{text:state==='success'?t('正在进入同盟'):state==='failed'?t('请重新选择房间后重试'):t('正在寻找可加入的同盟')};
  return null;
 };
 const scale=Math.min(v.width/1280,v.height/720);
 return h('div',{class:'native-match-canvas',role:'status','aria-label':title,style:{width:'1280px',height:'720px',transform:`translate(-50%,-50%) scale(${scale})`}},h(NativeNode,{node:source,m,bind,root:true,animations:motion.clips?[{clip:motion.clips[name],time:motion.time,root:source.path+'/'+group}]:[]}));
}

export function NativeShopEmpty(){
 const m=useNativeUi(),fallbackScale=useNativeScale(),host=useRef(null),[scale,setScale]=useState(fallbackScale);
 useLayoutEffect(()=>{const card=host.current?.closest('.scard');if(!card)return;const update=()=>setScale(parseFloat(getComputedStyle(card).height)/175);const observer=new ResizeObserver(update);observer.observe(card);update();return()=>observer.disconnect();},[m]);
 if(!m?.layouts?.autochess_shop_card_item)return null;
 const bind=n=>n.name==='state_empty'?{show:true}:n.name==='panel_main'?{show:false}:null;
 return h('span',{ref:host,class:'native-shop-empty','aria-hidden':true},h('span',{style:{position:'absolute',left:0,top:0,width:'158px',height:'175px',transform:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:m.layouts.autochess_shop_card_item,m,bind,root:true})));
}

export function NativeTopCenter({pub,hud,lp,pending:loss=0,miss=null,btn,pen,onLeft,onRight,drawer,transition}){
 const m=useNativeUi(),scale=useNativeScale(),motion=useNativeAnimation('hud:'+(pub?.wavePrelude?.targetPhase||pub?.phase));if(!m)return null;
 const shownPhase=pub?.wavePrelude?.targetPhase||pub?.phase;
 const root=nativeFind(m.layouts.autochess_hud_panel,'/player_info_view'),combat=[PHASE.COMBAT,PHASE.UNITE,PHASE.SETTLE].includes(shownPhase),boss=[PHASE.FINAL_ASSAULT,PHASE.HIDDEN_CORE].includes(shownPhase),coop=shownPhase===PHASE.UNITE;
 const hp=h('div',{class:'native-hud-row native-hud-hp'},h('img',{src:'/assets/ui/hudPanel/icon_hp.png',alt:'',width:12,height:19}),h(NativeNumber,{parts:[String(lp)],width:Math.max(24,String(lp).length*15),height:20}),loss>0?h('b',{class:'native-hud-loss'},'−'+loss):null);
 const round=h('div',{class:'native-hud-row native-hud-round'},h('span',null,t('回合')),h('b',{class:'native-hud-roundnum'},h(NativeNumber,{parts:[String(pub?.round??1)],color:'#141a17'})));
 const killed=h(NativeNumber,{parts:[{text:String(hud?.resolved??hud?.killed??0),color:'#ff7633'},'/'+String(hud?.total??'--')],width:110.76,height:34.45});
 const bind=n=>{
  const p=n.path;
  if(p.endsWith('/root_frame/group_normal'))return {show:!boss,style:{width:'482px',height:'56px',left:'calc(50% - 241px)',top:'calc(50% - 28px)'},content:h(NativeHudFrame,{m,scale})};if(p.endsWith('/root_frame/group_boss'))return {show:boss};
  if(p.endsWith('/group_mid_screen/group_rest'))return {show:!combat&&!boss};
  if(p.endsWith('/group_mid_screen/group_battle'))return {show:combat&&!coop&&!boss};
  if(p.endsWith('/group_mid_screen/group_coop'))return {show:coop&&!boss};
  if(p.endsWith('/group_mid_screen/group_boss'))return {show:boss};
  if(p.endsWith('/pc_key_holder'))return {show:false};
  if(!motion.clips&&['group_trans','fx_trans','bg_trans'].includes(n.name))return {show:false};
  if(p.endsWith('/group_hud/root_round'))return {show:!boss,content:round};if(p.endsWith('/group_hud/root_hp'))return {content:hp};
  if(p.endsWith('/group_rest/root_mask/group_normal/text'))return {text:pub?.phase===PHASE.PREP?t('休息一下'):t('准备阶段')};
  if(p.endsWith('/group_normal/text_num'))return {content:killed,style:{top:'calc(50% - 14.235px)'}};
  if(n.name==='tag_miss')return {show:Number.isFinite(miss)};if(p.endsWith('/tag_miss/text_num'))return {text:miss};
  if(p.endsWith('/group_boss/group_normal/root_num/text_num'))return {text:`${hud?.resolved??0}/${hud?.total??'--'}`};
  if(p.endsWith('/root_bar/bar_fill')){const b=hud?.boss||pub?.bossHp;return {style:{width:`${187*Math.max(0,Math.min(1,b?.max?b.hp/b.max:1))}px`}};}
  if(p.endsWith('/btn_check_player'))return {onClick:onLeft,label:btn.left.label,testid:'check-player'};
  if(p.endsWith('/btn_check_enemy'))return {onClick:onRight,label:btn.right.label,testid:'check-enemy',disabled:btn.right.grey&&!pen};
  if(p.includes('/btn_check_player/')){if(n.name==='img_normal')return {show:!pen&&!drawer};if(n.name==='img_back')return {show:pen};if(n.name==='img_grey')return {show:!pen&&!!drawer};}
  if(p.includes('/btn_check_enemy/')){if(n.name==='img_normal')return {show:!btn.right.grey};if(n.name==='img_grey')return {show:btn.right.grey};}
  return null;
 };
 const clip=boss?'trans_boss':coop?'trans_coop':combat?'trans_battle':'trans_rest';
 const animations=[{clip:motion.clips?.[clip],time:transition?.kind?motion.time:Infinity,root:root.path+'/group_hud'}];
 return h('div',{class:'native-hud-center','data-testid':'native-top-center',style:{transform:`translateX(-50%) scale(${scale})`}},h(NativeNode,{node:root,m,bind,root:true,animations}));
}

export function NativePhasePlate({kind='help',title,sub,loss=0}){
 const m=useNativeUi(),scale=useNativeScale(),motion=useNativeAnimation(kind);if(!m)return null;
 const source=kind==='help'?nativeFind(m.layouts.help_battle_dialog,'/container'):nativeFind(m.layouts.round_result_dialog,kind==='perfect'?'/panel_perfect':'/panel_miss');
 const bind=n=>{
  if(n.name==='panel_back'||n.name==='ui_particle'||n.name==='ui_particle_02')return {show:false};
  if(n.name==='panel_perfect')return {show:kind==='perfect'};if(n.name==='panel_miss')return {show:kind==='miss'};
  if(n.name==='text_title')return {text:title};if(n.name==='text_desc')return {text:sub||'',style:{width:'max-content'}};
  if(n.name==='text_blood')return {text:loss};if(n.name==='blood_icon')return {show:loss>0};
  if(n.name==='mask_tile')return {show:false};
  return null;
 };
 const clip=kind==='help'?'help_battle_dialog':'round_result_dialog_'+kind,loop=kind==='help'?'help_battle_dialog_emoji_loop':'round_result_dialog_'+kind+'_emoji_loop';
 const animations=[{clip:motion.clips?.[clip],time:motion.time,root:source.path},{clip:motion.clips?.[loop],time:motion.time,root:source.path+'/panel_left/emoji',loop:true}];
 return h('div',{class:'native-phase-canvas native-phase-result',style:{transform:outcomeTransform(scale)}},h(NativeNode,{node:source,m,bind,root:true,animations}));
}

export function NativeLayersDisabled(){
 const m=useNativeUi(),scale=useNativeScale();if(!m)return null;
 const node=nativeFind(m.layouts.autochess_hud_panel,'/root_pause');
 return h('div',{class:'native-layers-disabled',role:'status',style:{transform:`translateX(-50%) scale(${scale})`}},h(NativeNode,{node,m,root:true,bind:n=>n.name==='text_pause'?{text:t('层数叠加已禁用')}:null}));
}

/** The briefing has its own full glow disc, without the battle stack counter or segmented progress ring. */
export function NativeInfoBond({name='',icon,disabled=false,density=1}){
 const m=useNativeUi(),viewport=useNativeViewport(),scale=(viewport.portrait ? .68 : Math.min(1.36,viewport.width/1440,viewport.height/810))*density;if(!m)return null;
 const source=m.layouts.prefab_auto_chess_stage_info_bond_item;
 const bind=n=>{
  if(n.name==='panel_tutorial'||n.name==='panel_bkg')return {show:false};
  if(n.name==='panel_normal')return {show:!disabled};
  if(n.name==='panel_banned')return {show:disabled};
  if(n.name==='text_name')return {text:name,style:{fontSize:'22px'}};
  if(n.name==='img_icon')return {style:{width:'82px',height:'82px',left:'calc(50% - 41px)',top:'calc(50% - 56px)'},content:icon?h('i',{style:{display:'block',width:'100%',height:'100%',maskImage:`url("${icon}")`,maskPosition:'center',maskSize:'contain',maskRepeat:'no-repeat',background:disabled?'#b5b8b7':'#031b16'}}):null};
  return null;
 };
 return h('div',{class:'native-info-bond',style:{width:110*scale+'px',height:160*scale+'px'}},h('div',{style:{position:'absolute',inset:0,width:'110px',height:'160px',transform:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true})));
}

/** Reuse the original stage-info heading strip; layout-controlled text gets its live preferred width. */
export function NativeInfoTitle({kind='enemy',title}){
 const m=useNativeUi(),viewport=useNativeViewport(),scale=viewport.portrait ? .7 : Math.min(viewport.width/1280,viewport.height/720);
 const key=kind==='core'?'temp_bond':kind==='addon'?'perm_bond':kind==='banned'?'chess_banned':'enemy';
 const measured=useRef(null),[availableWidth,setAvailableWidth]=useState(viewport.width);
 useEffect(()=>{const el=measured.current;if(!el)return;const observer=new ResizeObserver(()=>setAvailableWidth(el.clientWidth));observer.observe(el);setAvailableWidth(el.clientWidth);return()=>observer.disconnect();},[m]);
 const source=m?.layouts['prefab_auto_chess_stage_info_'+key+'_title'];if(!source)return null;
 const bind=n=>{
  if(n.name==='img_bkg')return {style:{left:'37px',width:'calc(100% - 74px)'}};
  if(n.name==='img_bkg_2')return {style:{left:0,width:'100%'}};
  if(n.name==='img_icon')return {style:{left:'50px'}};
  if(n.name==='panel_title')return {content:title,style:{left:'98px',width:'calc(100% - 150px)',fontSize:'24px',lineHeight:'30px',fontWeight:500,color:'#eee'}};
  if(n.name==='text_title')return {text:title,style:{width:'max-content'}};
  if(n.name==='panel_tip'||n.name==='panel_tutorial')return {show:false};
  return null;
 };
 return h('div',{ref:measured,class:'native-info-title',role:'heading','aria-level':3,'aria-label':title,style:{height:(source.rect?.m_SizeDelta.y||72)*scale+'px'}},h('div',{style:{position:'absolute',left:viewport.portrait?0:'50%',top:0,width:availableWidth/scale+'px',height:(source.rect?.m_SizeDelta.y||72)+'px',transform:viewport.portrait?`scale(${scale})`:`translateX(-50%) scale(${scale})`,transformOrigin:viewport.portrait?'0 0':'50% 0'}},h(NativeNode,{node:source,m,bind,root:true})));
}

/** Original prepare-page decorations and screen-line texture shared by information and strategy screens. */
export function NativeOuterBackground() {
 const m = useNativeUi();
 const clips = useNativeClips();
 const host = useRef(null);
 const source = m?.layouts.prefab_auto_chess_prepare_page_bkg;
 const group = source && nativeFind(source, '/group_bkg');
 const rawLoop = clips?.autochess_com_bkg_anim_loop;
 const loop = useMemo(() => rawLoop ? {
  ...rawLoop,
  m_FloatCurves: (rawLoop.m_FloatCurves || []).filter(c => !(c.path === 'bg_add' && /^m_Color\.[rgb]$/.test(c.attribute || ''))),
 } : null, [rawLoop]);
 useEffect(() => {
  if (!host.current || !source || !group || !loop) return;
  const playback = playNativeVehicleMotion(host.current, source, null, loop, group.path,
   { reduced: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches });
  const sync = () => document.hidden ? playback.pause() : playback.resume();
  document.addEventListener('visibilitychange', sync);
  sync();
  return () => { document.removeEventListener('visibilitychange', sync); playback.destroy(); };
 }, [source, group, loop]);
 if (!source) return null;
 const bind = node => ['ui_particle','screen_line_flow_light'].includes(node.name) ? {show:false} : node.name === 'bg_add' ? {tint:'#04e4b9'} : node.name === 'back_full' ? {style:{background:'#0c0f0e'}} : null;
 return h('div',{ref:host,class:'native-outer-background','aria-hidden':true},
  h(NativeMatchHeightCanvas,{className:'native-outer-background__canvas'},h(NativeNode,{node:source,m,bind,root:true})));
}

/** Original hourglass outline, two sand reservoirs and the original two-second flip/fill clip. */
export function NativeDecisionHourglass({label=true,unitScale=0}={}){
 const m=useNativeUi(),motionClips=useNativeClips(),vp=useNativeViewport(),host=useRef(null),source=m&&nativeFind(m.layouts.prefab_auto_chess_band_choose_player_card_item,'/group_player_condition/selecting'),clip=motionClips?.band_choose_player_selecting;
 useEffect(()=>{if(!host.current||!source||!clip)return;const play=playNativeVehicleMotion(host.current,source,null,clip,source.path,{reduced:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches});const sync=()=>document.hidden?play.pause():play.resume();document.addEventListener('visibilitychange',sync);sync();return()=>{document.removeEventListener('visibilitychange',sync);play.destroy();};},[source,clip]);
 if(!source)return h('span',{class:'native-decision-clock'});
 const narrow=vp.width<960||vp.width/Math.max(1,vp.height)<=4/3;
 const pu=narrow?Math.max(0.68,Math.min(0.95,vp.width*0.0014)):Math.min(vp.width/1280,vp.height/720);
 const scale=unitScale>0?+(pu*unitScale).toFixed(4):0;
 const outerStyle=scale>0?{width:`${(100*scale).toFixed(2)}px`,height:`${(100*scale).toFixed(2)}px`}:undefined;
 const srcStyle=scale>0?{transform:`scale(${scale})`,transformOrigin:'0 0'}:undefined;
 const bind=n=>n.path===source.path?{show:true}:n.name==='selecting_back'?{show:label}:n.name==='text_selecting'?{show:label,content:t('决策中'),style:{fontSize:'14px',display:'flex',justifyContent:'center',alignItems:'center',color:'#eee'}}:n.name==='sand_drop'?{content:h('i',{class:'decision-sand-grains'})}:null;
 return h('span',{ref:host,class:'native-decision-clock'+(label?'':' is-compact'),'aria-hidden':!label,style:outerStyle},h('div',{class:'native-decision-clock__source',style:srcStyle},h(NativeNode,{node:source,m,bind,root:true})));
}

export function NativeStrategyTile({icon,selected=false,taken=false,ownerName='',native=false}){
 const m=useNativeUi(),viewport=useNativeViewport(),screenScale=Math.min(viewport.width/1280,viewport.height/720),scale=viewport.portrait ? .72 : native?1:screenScale;if(!m)return null;
 const bind=n=>{
  if(n.name==='team_icon')return {content:icon?h('img',{src:icon,alt:'',style:{width:'100%',height:'100%',objectFit:'contain'}}):null};
  if(n.name==='selected_self')return {show:selected&&!taken};
  if(n.name==='selected_teammate')return {show:taken};
  if(n.name==='text_selected_teammate')return {text:ownerName||t('队友已选')};
  if(n.name==='victor_mark'||n.name==='panel_new')return {show:false};
  return null;
 };
 return h('span',{class:'native-strategy-tile',style:native?{width:'100%',height:'100%'}:{width:128*scale+'px',height:128*scale+'px'}},h('div',{style:{position:'absolute',inset:0,width:'128px',height:'128px',transform:native?undefined:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:m.layouts.prefab_auto_chess_band_item,m,bind,root:true})));
}

/** Original anchors and the 2/3-second stretch clip move the four-column grid and resize the player cards together. */
export function NativeStrategyLayout({detailOpen,picked=false,selected=null,children}){
 const m=useNativeUi(),viewport=useNativeViewport(),scale=Math.min(viewport.width/1280,viewport.height/720),entry=useNativeAnimation('strategy-entry','band_choose_entry'),motion=useNativeAnimation('strategy-detail:'+detailOpen,'band_choose_main_stretch_switch'),selection=useNativeAnimation('strategy-picked:'+picked,'band_choose_main_selected_revert');
 const opened=useRef(false);if(detailOpen)opened.current=true;
 const root=m?.layouts?.auto_chess_band_choose_state,slots=(Array.isArray(children)?children:[children]).filter(v=>v&&typeof v==='object');
 const slot=name=>slots.find(v=>String(v.props?.class||'').includes(name));
 const order=slot('draft-order'),cards=slot('draft-grid'),detail=slot('draft-detail');
 if(!m||!root)return h('main',{class:'native-strategy-portrait'},order,cards,detailOpen?detail:null);
 if(viewport.portrait)return h('main',{class:'native-strategy-portrait'},order,picked?h('section',{class:'native-confirmed-strategy native-confirmed-portrait'},h('div',{class:'native-confirmed-art'},selected?.portrait),h('h2',{class:'native-confirmed-title'},t('已选定策略')),h('h3',null,selected?.name),h('p',null,t('初始生命值'),' ',selected?.hp),selected?.description,selected?.boost):cards,detailOpen?detail:null);
 const animations=[{clip:entry.clips?.band_choose_entry,time:entry.time,root:root.path},picked?{clip:selection.clips?.band_choose_main_selected_revert,time:selection.time,root:root.path}:{clip:motion.clips?.band_choose_main_stretch_switch,time:detailOpen?motion.time:opened.current?Math.max(0,2/3-motion.time):0,root:root.path}];
 const canvasWidth=viewport.width/scale;
 const card=nativeAnimatedNode({...m.layouts.prefab_auto_chess_band_choose_player_card_item,path:root.path+'/panel_player/player_list/player_card_item'},animations);
 const bind=n=>{
  if(n.name==='panel_bkg_container'||n.name==='panel_choose_topbar'||n.name==='btn_emoji')return {show:false};
  if(n.name==='panel_team_list'){
   // ★ 2026-11-21（第 14 轮·策略选择被裁）：原来这里写死 `(width-54)/5` —— 列数被钉成 5，
   //   45 名干员于是排 9 行；而原生画布是按 1280x720 设计的，下方两排直接超出被裁。
   //   现在先按 104px 的基准卡片算出「这一宽能放几列」，再用实际列数反推卡片尺寸，
   //   列数跟着宽度走（宽屏更多列 ⇒ 更少行），行数超过画布高度时由 decision-fit.css 的
   //   overflow-y:auto 在网格内滚动，不再裁切。
   const r=n.rect,progress=Math.max(0,Math.min(1,(288-r.m_AnchoredPosition.x)/264)),extra=48*(1-progress),width=canvasWidth+r.m_SizeDelta.x+extra;
   // 列数交给 CSS 的 auto-fill 决定，这里只给一个不会撑爆的最小卡片口径（104px 基准，
   // 窄画布时降到 90）。若这里也跟着算列数，会出现 JS 与 CSS 各算一套、互相放大的情况
   // （实测：算出 124px ⇒ auto-fill 只排 2 列 ⇒ 反而更多行）。
   const tile=Math.min(192,Math.max(90,Math.floor((width-54)/11)));
   return {show:!picked,style:{left:r.m_AnchoredPosition.x-r.m_Pivot.x*r.m_SizeDelta.x-extra+'px',width:width+'px','--decision-tile':tile+'px','--decision-scale':tile/128}};
  }
  if(n.name==='panel_team_selected')return {show:picked,class:'native-confirmed-pane'};
  if(n.path.includes('/panel_team_selected/')){
   if(n.name==='team_icon')return {content:selected?.portrait,class:'native-confirmed-art'};
   if(n.name==='text_team_selected')return {text:t('已选定策略'),class:'native-confirmed-title'};
   if(n.name==='text_team_name')return {text:selected?.name||'',class:'native-confirmed-name'};
   if(n.name==='group_hp')return {content:h('span',{class:'native-confirmed-hp'},h('span',null,t('初始生命值')),h('b',null,selected?.hp??''))};
   if(n.name==='panel_team_detail')return {content:h('div',{class:'native-confirmed-description'},selected?.description,selected?.boost),class:'native-confirmed-strategy'};
   if(n.name==='group_win_times')return {show:false}; // No verified per-strategy clear count is supplied by this match.
  }
  if(n.name==='player_list')return {content:order,style:{width:card.rect.m_SizeDelta.x+'px',overflow:'visible'}};
  if(n.name==='team_item_list')return {content:cards,style:{overflow:'hidden'}};
  if(n.name==='panel_team_info_selecting')return {show:!picked&&detailOpen,content:h('div',{class:'native-strategy-detail-slot'},h(NativeNode,{node:n.children.find(c=>c.name==='back'),m}),detail?h(detail.type,{...detail.props,hidden:false}):null)};
  return null;
 };
 // ★ 2026-11-21（第 14 轮·策略选择响应式）：原来 height 写死 '720px'，只有 width 按 scale 反算。
 //   后果：scale 由 min(w/1280, h/720) 决定，一旦视口不是 16:9（如 1256x774 ⇒ scale=.98125），
 //   canvas 高 720 而内容实际要 869px ⇒ 下方两排卡片超出 canvas 被裁掉，且 canvas 以 top:50%
 //   居中、父级 main 又没有高度（子元素 absolute ⇒ 不占流），整个界面被顶偏。
 //   实测（1256x774）：layout 高度 0、canvas scrollHeight 869 > clientHeight 720、
 //   第 45 张卡片 bottom=1239 远超视口 774。
 //   现在 height 与 width 用同一套反算，canvas 正好等于视口在缩放后的坐标尺寸，内容不再被裁。
 const canvasHeight=viewport.height/scale;
 return h('main',{class:'native-strategy-layout'},h('div',{class:'native-strategy-canvas',style:{'--strategy-scale':scale,position:'absolute',left:'50%',top:'50%',width:canvasWidth+'px',height:canvasHeight+'px',transform:`translate(-50%,-50%) scale(${scale})`}},h(NativeNode,{node:root,m,bind,root:true,animations})));
}

export function NativeCountdown({seconds,total,label='COUNTDOWN',gauge=true,warn=false}){
 const m=useNativeUi(),scale=useNativeScale();if(!m)return null;
 const source=m.layouts.auto_chess_countdown_view,color=warn?'#ef5510':'#00ffc4';
 const text=String(Math.min(999,Math.max(0,seconds))).padStart(2,'0');
 const glyphs=h('span',{class:'native-countdown-digits',style:{color}},...Array.from(text,(c,i)=>h('i',{key:i,style:{maskImage:`url('/assets/ui/native-autochess/fonts/auto_chess_num_font-${c.charCodeAt(0)}.png')`}})));
 const bind=n=>{
  if(n.name==='light_green'||n.name==='light_orange')return {show:false};
  if(n.name==='text_count_down')return {content:glyphs,style:{justifyContent:'flex-end'}};
  if(n.name==='desc'&&label!=='COUNTDOWN')return {content:label,style:{color,fontSize:'8px',textAlign:'center'}};
  if(n.name==='countdown_slider')return {show:gauge};
  if(n.name==='Fill Area')return {style:{width:'24px',height:'73px',left:0,top:0,overflow:'hidden'}};
  if(n.name==='Fill'){const frac=Number.isFinite(total)&&total>0?Math.min(1,Math.max(0,seconds/total)):1;return {palette:warn?'orange':'green',style:{width:'24px',height:'73px',left:0,top:0,clipPath:`inset(${(1-frac)*100}% 0 0)`}};}
  return null;
 };
 return h('div',{class:'native-countdown',style:{width:179.89*scale+'px',height:80*scale+'px','--native-clock-color':color}},h('div',{style:{width:'179.89px',height:'100px',transform:`translateY(${-20*scale}px) scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true})));
}

const BOND_TIER_ROMAN=['','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
/** 阶段罗马数字：仅「已激活 + 未禁用 + 有效正整数阶段」返回文本，其余 null 表示不显示。
 *  阶段来自服务端 bondsMeta.tierFor 按 thresholds 累加，前端不按人数重算。
 *  超出表长退回阿拉伯数字，避免极端阈值静默丢阶段。
 *  只有一档的盟约（maxTier === 1，如「独行」）没有「阶段」可言，用户明确要求不显示罗马数字
 *  ⇒ 直接返回 null，徽标节点根本不渲染；maxTier >= 2 的盟约行为不变。 */
function bondTierMark(tier,active,disabled,maxTier){
 const n=tier|0;
 if(!active||disabled||n<1)return null;
 if((maxTier|0)<2)return null;
 return BOND_TIER_ROMAN[n]||String(n);
}
export function bondDiscAppearance({ active = false, disabled = false, members = 0, required = 1 } = {}) {
  if (disabled) return { state: 'disabled', progress: 0 };
  if (active) return { state: 'active', progress: 100 };
  const threshold = Math.max(1, required);
  return { state: 'inactive', progress: 100 * Math.max(0, Math.min(threshold - 1, members)) / threshold };
}

const BOND_FACE_ASSETS = '/assets/ui/native-autochess/';

function BondDiscFace({ state, progress, segments, icon }) {
  const [baseReady, setBaseReady] = useState(false);
  const [ringReady, setRingReady] = useState(false);
  const board = segments <= 4 ? segments : 1;
  const ring = `${BOND_FACE_ASSETS}bond_${board}_${board}.png`;
  const bitmapsReady = baseReady && ringReady;
  return h('span', {
    class: 'native-bond-disc__face', 'data-state': state, 'data-bitmap': bitmapsReady ? '1' : undefined,
    style: { '--bond-fill': `${progress}%`, '--bond-angle': `${progress * 3.6}deg`, '--bond-ring-art': `url("${ring}")`,
      '--bond-step': `${360 / segments}deg`, '--bond-gap': segments > 1 ? '5deg' : '0deg' },
  }, h('img', {
    class: 'native-bond-disc__base-art', src: `${BOND_FACE_ASSETS}bond_1_0.png`, alt: '',
    onLoad: () => setBaseReady(true), onError: () => setBaseReady(false),
  }), h('img', {
    class: 'native-bond-disc__ring-preload', src: ring, alt: '',
    onLoad: () => setRingReady(true), onError: () => setRingReady(false),
  }), icon && h('i', { class: 'native-bond-disc__glyph', style: { maskImage: `url("${icon}")` } }));
}

export function NativeBondDisc({name='',icon,layers,tier=0,maxTier=3,active=false,disabled=false,onClick,title,selected=false,members=0,required=1}){
 const m=useNativeUi(),nativeScale=useNativeScale(),scale=nativeScale*.85;if(!m)return null;
 const mark=bondTierMark(tier,active,disabled,maxTier);
 const source=m.layouts.autochess_hud_bond_item;
 const {state,progress}=bondDiscAppearance({active,disabled,members,required});
 const lit=state==='active';
 const segments=Math.max(1,required|0);
 const bind=node=>{
  if(node.name==='group_fx'||node.name==='root_mask'||node.name==='fx_glow1')return {show:false};
  if(node.name==='group_select')return {show:selected};
  // 选中光晕 select_glow 不渲染（用户要求「去除」那层浅绿）。贴图 67x59 实测最大 alpha 仅 56/255（22%），
  // 颜色 rgb(14,227,190) —— 它本身就是一层薄荷绿。深灰盘上无论 normal 还是 screen 都会留下浅绿：
  //   normal = 色罩；screen = 提亮（深灰 #2c3432 也会被推成浅绿）。两次实测都确认过，所以只能不画。
  // 选中态靠括号（frame_left/right）与盘面自身的 active 亮绿表达，不靠这层雾。
  // ★ 必须按完整路径匹配：group_fx/glow_active、group_fx/glow_increase、group_main/fx_glow1
  //   都叫 glow*，只判 name 会误伤。
  if(node.path.endsWith('/group_select/glow'))return {show:false};
  // 选中框（左侧【与右侧】各 21x61）跟着容器一起被缩过。用户在 +20% 之后又要求「单独把括号放大 30%」，
  // 所以是累计 1.2 x 1.3 = 1.56：1.043478（= 1.2/1.15，相对圆盘的 +20%）再乘 1.3 = 1.356521。
  // ★ 不能写 1.3 —— 那等于把上一轮的 +20% 撤掉，净效果反而比现在小。
  // 用 CSS scale 独立属性而不是 transform —— nativeRectStyle 已给这两节点写了 transform
  // （frame_right 是 scale(-1,1) 镜像），独立属性与之并列合成，镜像方向不变。
  // ★ 位移用 CSS 变量交给 bond-status.css 算，不写死 px —— 换算系数 u = nativeScale x zoom 随视口变，
  // 写死只在一个视口精确。这里只标记「往哪边推」：frame_left 在 +34.5（视觉右侧），frame_right 在 −34.5
  // （镜像，视觉左侧），所以两者符号相反。
  if(node.name==='frame_left')return {style:{scale:'1.356521','--bond-bracket-push':'1'}};
  if(node.name==='frame_right')return {style:{scale:'1.356521','--bond-bracket-push':'-1'}};
  if(node.path.endsWith('/root_icon/bg'))return {content:h(BondDiscFace,{key:segments,state,progress,segments,icon})};
  if(node.path.endsWith('/root_icon/icon'))return {show:false};
  if(node.name==='stack_grp')return {show:layers!=null&&!disabled};
  if(node.name==='text_num')return {text:layers??0,style:{color:lit?'#fff':'#b2b2b2',translate:'0 5px',fontSize:'16.7px'}};
  // 圆盘下方的盟约名：字号在 16.7px（= 16 × 1.2 / 1.15，容器已放大 1.15 的补偿值）基础上再 +15%
  // ⇒ 19.2px；下移量 9 → 17px（实测原间距为 0，即字顶边贴着盘面底边，用户要求离盘 8px）；
  // 加深色描边式阴影，压在盘面与底图之间仍可读。
  if(node.name==='text_name')return {text:name,style:{color:lit?'#f4f4f4':'#c8c6c1',translate:'0 20.6px',fontSize:'19.2px',fontWeight:500,textShadow:'0 1px 2px rgba(0,0,0,.85), 0 0 4px rgba(0,0,0,.6)'}};
  return null;
 };
 // 阶段徽标：放在原生预制体外、同一个圆盘按钮内，不新增点击目标。
 // 用 class 交给 bond-status.css 定位 —— 徽标高度要参与每格高度计算，才不会被滚动容器裁掉。
 // aria-label 直接拼罗马数字，不引入新 i18n 键；语义词由 data-tier 承载。
 const badge=mark?h('span',{class:'native-bond-disc__tier','aria-hidden':'true'},mark):null;
 const label=mark?name+' '+mark:name;
  const nativeLayer=h('div',{class:'native-bond-disc__native-layer','aria-hidden':'true',style:{position:'absolute',left:0,top:7*scale+'px',width:'83px',height:'84px',transform:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true}));
  return h('button',{type:'button',class:'native-bond-disc',onClick,title:title||name,'aria-label':label,'data-tier':mark||undefined,'data-bond-active':lit?'1':'0',style:{width:83*scale+'px',height:104*scale+'px','--bond-native-scale':scale}},nativeLayer,badge);
}

export function NativeRoundStartPlate({round,gain,left,watching=false,outAt=1.666}){
 const m=useNativeUi(),scale=useNativeScale(),motion=useNativeAnimation('round:'+round);if(!m)return null;
 const source=nativeFind(m.layouts.round_start_dialog,'/container');
 const bind=n=>{
  if(n.path.endsWith('/stencil_emoji/book_mask'))return {class:'native-round-book-mask'};
  if(n.path.endsWith('/stencil_emoji/hand'))return {class:'native-round-report-hand',style:{'--report-hand-mask':`url("${altArtSprite(m.sprites[n.image.key])?.url}")`}};
  if(n.name==='panel_sources')return {show:!watching};
  if(n.path.endsWith('/panel_round/text_title'))return {text:t('回合')};
  if(n.name==='text_round_before')return {show:true,content:h(NativeNumber,{parts:[String(Math.max(0,round-1)).padStart(2,'0')],width:100,height:49.19,size:40,color:rgba(n.text?.color)})};
  if(n.path.endsWith('/panel_round/text_round'))return {content:h(NativeNumber,{parts:[String(round).padStart(2,'0')],width:100,height:49.19,size:40,color:rgba(n.text?.color)})};
  if(n.path.endsWith('/panel_sources/text_title'))return {text:t('获得')};
  if(n.name==='group_sources')return {style:{width:'50px',left:'calc(50% + 2px)'}};
  if(n.path.endsWith('/group_sources/plus'))return {show:gain>0};
  if(n.path.endsWith('/group_sources/text_num'))return {content:h(NativeNumber,{parts:[String(gain)],width:50,height:32.6,size:28,color:rgba(n.text?.color)}),style:{width:'50px',height:'32.6px',left:0,top:'-1.85px'}};
  if(n.name==='round_countdown')return {show:left>0};
  if(n.path.endsWith('/round_countdown/mask/text_round'))return {text:t('剩余 {n} 回合',{n:left})};
  if(n.name==='panel_back'||n.name==='mask_tile')return {show:false};
  return null;
 };
 const outgoing=motion.time>=outAt,animations=[{clip:motion.clips?.[outgoing?'round_start_dialog_out':'round_start_dialog_in'],time:outgoing?motion.time-outAt:motion.time,root:source.path},{clip:motion.clips?.round_start_dialog_emoji_loop,time:motion.time,root:source.path+'/panel_left/emoji',loop:true}];
 return h('div',{class:'native-phase-canvas native-round-start',style:{transform:`translate(-50%,-50%) scale(${scale})`}},h(NativeNode,{node:source,m,bind,root:true,animations}));
}


/** Original act2autochess character status prefab; values remain owned by the live detail model. */
export function NativeOperatorStatus({name,profession,tier,tierBadge,phase=0,level,hp,range,bonds,values}){
 const m=useNativeUi(),v=useNativeViewport(),host=useRef(null),[scale,setScale]=useState(.7);
 useEffect(()=>{const el=host.current;if(!el)return;const resize=new ResizeObserver(()=>setScale(el.clientWidth/735));resize.observe(el);setScale(el.clientWidth/735);return()=>resize.disconnect();},[]);
 const source=m?.layouts.act2autochess_character_info_subpanel_status;
 if(!source)return null;
 const labels={text_atk:t('攻击'),text_def:t('防御'),text_magic_resistance:t('法抗'),text_block:t('阻挡'),text_cost:t('费用')};
 const names=Object.keys(labels);
 const height=v.height*.50/scale,header=height*.51,rowStep=Math.min(22,height*.042);
 const evolve=phase>0?'/assets/ui/native-operator/icon_evolve_'+phase+'.png':null;
 const hpText=Math.round(hp.hp)+'/'+Math.round(hp.max),hpSize=Math.min(27,155/(hpText.length*.62));
 const hpRatio=Math.max(0,Math.min(1,hp.hp/Math.max(1,hp.max))),hpLineHeight=Math.max(5,2/scale);
 // The imported thumb has a 7px left inset and a sloping top. Overlap that tip with the fill's visible pixels.
 const hpHandle=Math.max(-6,580*hpRatio-14),hpPrefixLeft=hpHandle<58?155:-58;
 const bind=n=>{
  const path=n.path;
  if(n===source||path===source.path)return {style:{position:'absolute',left:0,top:0,width:'735px',height:height+'px'}};
  if(['slider_sp','text_name_en','image_uniequip_type','lvl_group'].includes(n.name))return {show:false};
  if(n.name==='image_profession')return {hideImage:true,class:'native-operator-profession',style:{left:'24px',top:height*.28+'px',width:'128px',height:'128px'},content:h('img',{src:profession,alt:'',style:{width:'100%',height:'100%',objectFit:'contain'}})};
  if(n.name==='group_char_header')return {style:{left:0,top:header+'px',width:'735px',height:'175px'}};
  if(n.name==='text_name_cn')return {text:name,style:{left:'24px',top:0,width:'670px',height:'46px',fontSize:'32px',justifyContent:'flex-start',fontWeight:500}};
  if(n.name==='chess_lvl_group')return {class:'native-operator-rank',content:[h('span',{class:'native-operator-tier'},tierBadge||['I','II','III','IV','V','VI'][Math.max(0,Math.min(5,(tier|0)-1))]),h('i',{class:'native-operator-rank__divider'}),evolve?h('img',{class:'native-operator-rank__elite',src:evolve,alt:''}):null,h('span',{class:'native-operator-level'},h('small',null,'LV'),h('b',null,level??'—'))],style:{left:'24px',top:'42px',width:'310px',height:'64px'}};
  if(names.includes(n.name))return {content:h('div',{class:'native-operator-statrow'},h('span',null,labels[n.name]),h('b',{style:{color:values[n.name]?.tone==='up'?'#81f0a7':values[n.name]?.tone==='down'?'#ed8166':'#ddd'}},String(values[n.name]?.v??'—'))),style:{left:'24px',top:(height*.695-header+names.indexOf(n.name)*rowStep)+'px',width:'150px',height:rowStep+'px',display:'block'}};
  if(n.name.endsWith('_prefix')&&names.includes(n.path.split('/').at(-2)))return {text:labels[n.path.split('/').at(-2)],style:{left:'-56px',top:0,width:'53px',height:'24px',fontSize:'22px',justifyContent:'flex-start'}};
  if(n.name==='panel_atk_range')return {style:{left:'176px',top:height*.695+'px',width:'128px',height:'110px'}};
  if(n.name==='panel_atk_range_grid')return {content:range,style:{left:'2px',top:0,width:'124px',height:'78px',display:'grid',placeItems:'center'}};
  if(n.name==='text_atk_range')return {text:t('攻击范围'),style:{fontSize:'20px'}};
  if(n.name==='panel_camp_tag')return {hideImage:true,class:'native-operator-bond-info',content:bonds,style:{left:'316px',top:height*.695+'px',width:'max-content',height:'110px'}};
  if(n.name==='slider_hp')return {style:{left:0,top:height*.915+'px',width:'580px',height:'11px'}};
  if(path.endsWith('/slider_hp/fill_area'))return {style:{left:0,top:0,width:'580px',height:'11px',zIndex:1}};
  if(path.endsWith('/slider_hp/fill_area/fill'))return {hideImage:true,style:{left:0,top:'3px',width:'100%',height:hpLineHeight+'px',background:'#009fff',clipPath:`inset(0 ${100-hpRatio*100}% 0 0)`}};
  if(path.endsWith('/slider_hp/handle_area'))return {class:'native-operator-hp-handle',style:{left:hpHandle+'px',top:'-2px',width:'154px',height:'56px'}};
  if(n.name==='image_thumb')return {style:{left:0,top:0,width:'154px',height:'56px'}};
  if(n.name==='text_hp')return {text:hpText,style:{left:'6px',top:'14px',width:'142px',height:'34px',fontSize:hpSize+'px'}};
  if(n.name==='text_hp_prefix')return {text:t('生命'),style:{left:hpPrefixLeft+'px',top:'14px',width:'54px',height:'34px',fontSize:'24px'}};
  return null;
 };
 return h('div',{ref:host,class:'native-operator-status',style:{position:'relative',width:'100%',height:v.height*.50+'px'}},h('div',{style:{position:'absolute',left:0,top:0,width:'735px',height:height+'px',transform:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true})));
}
export function NativeOperatorTabs({active,onChange}){
 const m=useNativeUi(),host=useRef(null),[scale,setScale]=useState(.7),source=m?.layouts.act2autochess_character_info_subpanel_tabgroup;
 useEffect(()=>{const el=host.current;if(!el)return;const observer=new ResizeObserver(()=>setScale(el.clientWidth/735));observer.observe(el);setScale(el.clientWidth/735);return()=>observer.disconnect();},[]);
 if(!source)return null;
 const items=[['trait','garrison',t('特质')],['skill','skill',t('技能')],['subprofession_trait','trait',t('特性')],['talent','talents',t('天赋')]],widths=[183.75,183.75,183.75,183.75],tabHeight=38;
 const bind=n=>{
  const frame={position:'absolute',left:0,top:0,width:'735px',height:tabHeight+'px'};
  if(n.path===source.path||n.name==='root')return {style:frame};
  if(n.name==='tabs')return {style:frame,content:items.map(([key])=>h(NativeNode,{key,node:n.children.find(c=>c.name==='tab_button_'+key),m,bind}))};
  if(n.name==='detailedPanels'||n.name==='protect_raycast'||n.name==='tab_button_autochess_equip')return {show:false};
  const item=items.find(([native])=>n.path.includes('/tab_button_'+native+'/')||n.name==='tab_button_'+native);if(!item)return null;
  const index=items.indexOf(item),selected=active===item[1],width=widths[index]+'px';
  if(n.name.startsWith('tab_button_'))return {show:true,hideImage:true,class:'native-operator-tab'+(selected?' is-on':''),style:{left:widths.slice(0,index).reduce((a,b)=>a+b,0)+'px',top:0,width,height:tabHeight+'px',background:selected?'#11151bbd':'#77777769'}};
  if(n.name==='highlight'||n.name==='triangle')return {show:false};
  if(n.name==='Text')return {text:item[2],style:{left:0,top:0,width,height:tabHeight+'px',fontSize:'24px',color:selected?'#fff':'#bdbdbd'}};
  if(n.name==='hotspot')return {onClick:()=>onChange(item[1]),label:item[2],role:'tab',selected,style:{left:0,top:0,width,height:tabHeight+'px'}};
  if(n.image)return {hideImage:true};
  return null;
 };
 return h('nav',{ref:host,class:'operator-detail__tabs native-operator-tabs',role:'tablist','aria-label':t('详情'),style:{height:tabHeight*scale+'px'}},h('div',{style:{position:'absolute',left:0,top:0,width:'735px',height:tabHeight+'px',transform:`scale(${scale})`,transformOrigin:'0 0'}},h(NativeNode,{node:source,m,bind,root:true})));
}

/**
 * Mount any native prefab layout (or sub-path) and play one or more Unity AnimationClips via WAAPI.
 * Falls back cleanly when reduced-motion is enabled without skipping caller completion callbacks.
 */
export function NativeClipStage({
 layoutName,
 subPath=null,
 steps=[],
 bind=null,
 clipRoot=null,
 stageWidth=1280,
 stageHeight=720,
 scale:scaleProp=null,
 inline=false,
 className='',
 stageClassName='',
 style=null,
 stageStyle=null,
 playKey=null,
 testId=null,
 guardMarginMs=120,
 dataAttrs=null,
 onEvent=null,
 onComplete=null,
 children=null,
}){
 const m=useNativeUi(),animClips=useNativeClips(),vp=useNativeViewport(),stageRef=useRef(null),motionRef=useRef(null);
 const cbRef=useRef({onEvent,onComplete});
 cbRef.current={onEvent,onComplete};
 const rawLayout=m?.layouts?.[layoutName]||null;
 const source=rawLayout?(subPath?nativeFind(rawLayout,subPath):rawLayout):null;
 const stepsRef=useRef(steps);
 stepsRef.current=steps;

 useLayoutEffect(()=>{
  const el=stageRef.current;
  if(!source){
   if(m&&animClips&&cbRef.current.onComplete){const id=setTimeout(()=>cbRef.current.onComplete?.(),0);return()=>clearTimeout(id);}
   return undefined;
  }
  if(!el||!animClips)return undefined;
  const rawSteps=typeof stepsRef.current==='function'?stepsRef.current(animClips,source):stepsRef.current;
  const resolved=(Array.isArray(rawSteps)?rawSteps:[]).map(s=>!s?null:({
   ...s,
   clip:typeof s.clip==='string'?animClips[s.clip]:s.clip,
  })).filter(s=>s&&s.clip);
  if(!resolved.length){
   if(cbRef.current.onComplete){const id=setTimeout(()=>cbRef.current.onComplete?.(),0);return()=>clearTimeout(id);}
   return undefined;
  }
  const reduced=!!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const defaultRoot=clipRoot||source.path;
  const ctrl=playNativeClipSequence(el,source,resolved,defaultRoot,{
   reduced,
   guardMarginMs,
   onEvent:ev=>cbRef.current.onEvent?.(ev),
   onComplete:()=>cbRef.current.onComplete?.(),
  });
  motionRef.current=ctrl;
  return()=>{ctrl.destroy();if(motionRef.current===ctrl)motionRef.current=null;};
 },[m,source,animClips,clipRoot,guardMarginMs,playKey]);

 const needsClips=typeof steps==='function'||(Array.isArray(steps)&&steps.length>0);
 if(!m||!source||(needsClips&&!animClips))return null;
 const scale=scaleProp??Math.min(vp.width/stageWidth,vp.height/stageHeight);
 const stageBox=inline
  ?{position:'relative',width:stageWidth+'px',height:stageHeight+'px',transform:scale!==1?`scale(${scale})`:undefined,transformOrigin:'0 0',...stageStyle}
  :{position:'absolute',left:'50%',top:'50%',width:stageWidth+'px',height:stageHeight+'px',transform:`translate(-50%,-50%) scale(${scale})`,transformOrigin:'50% 50%',...stageStyle};
 const outerStyle=inline
  ?{position:'relative',width:stageWidth*scale+'px',height:stageHeight*scale+'px',...style}
  :{position:'fixed',inset:0,pointerEvents:'none',overflow:'hidden',...style};
 return h('div',{class:('native-clip-host '+className).trim(),'data-testid':testId||undefined,...dataAttrs,style:outerStyle},
  h('div',{ref:stageRef,class:('native-clip-stage '+stageClassName).trim(),style:stageBox},
   h(NativeNode,{node:source,m,bind:bind||(()=>null),root:true}),children));
}
