// 协议启动！ 的**素材预载与布局**（ui/protocolBoot.js）。
//
// ★ 第 181 轮：用户原话「先把这套新交接动画UI替换掉项目里旧的那一套，把旧的删除」
//   ProtocolBoot 这个画面层组件（以及 css/screens/protocol-boot.css 的 .pboot* 与 pboot-* keyframes）已整段删除，
//   game.js 不再挂载它。这个模块现在只提供两件事：
//     ① battleReady/* + settle/common_logo 这组官方精灵的**预载与 ready 通知**（preloadBootArt / bootArtReady / onBootArt）
//        —— screens/bandDraft.js 的「请选择策略」横幅（ui/turnBanner.js）靠它决定什么时候播，冷缓存时等它；
//     ② bootLayout —— 那四张医生卡在原 1920×1080 舞台上的坐标（设计 px，从录像量出）。
//   main.js 与 bandDraft.js 仍在调 preloadBootArt / bootArtReady，**不要连带删除**。
//
// 样式：本文件已无自身的 CSS（.tbanner* 仍在 css/screens/protocol-boot.css，属于 ui/turnBanner.js）。
import { uiUrl } from './assetUrls.js';
import { data } from '../data.js';

// the pre-game's sprites: this screen's, and the 请选择策略 band's (ui/turnBanner.js) — fetched and judged together
const ART = ['battleReady/rhodes', 'battleReady/bg_terrain', 'battleReady/bg_mountain1', 'battleReady/bg_mountain2', 'battleReady/bg_ring',
  'settle/common_logo', 'battleReady/rhodes_outline', 'roundStartDialog/round_emoji_head'];

/** Whether every sprite has loaded (preloadBootArt): null = not fetched yet, false = missing or still loading. */
let bootArt = null;

/**
 * True once the pre-game sprites are all in: screens/game.js shows the 0.3.0 banner until then, screens/bandDraft.js no
 * 请选择策略 band.
 */
export const bootArtReady = () => bootArt === true;

const waiting = new Set();
/**
 * Calls `fn` once the sprites are in (at once when they already are) and returns the unsubscribe: the band draft's first
 * turn starts before screens/game.js has fetched them. A missing pack never calls it.
 * @param {() => void} fn
 */
export function onBootArt(fn) {
  if (bootArt === true) { fn(); return () => {}; }
  waiting.add(fn);
  return () => { waiting.delete(fn); };
}

/**
 * Fetch the sprites early — as a room is entered (main.js warmGameData, once the art list is in), when the match screen
 * opens (screens/game.js) and when the band draft mounts (screens/bandDraft.js) —, once per page; the first call that
 * finds the art list loaded starts it. A missing pack never turns ready.
 */
export function preloadBootArt() {
  if (bootArt !== null || typeof Image !== 'function') return;
  const assets = data.get('assets');
  if (!assets) return; // the art list is not in yet: a later call starts it
  bootArt = false;
  const urls = ART.map((k) => uiUrl(assets, k));
  if (!urls.every(Boolean)) return;
  let left = urls.length;
  // held until every sprite is in: an Image nothing refers to may be collected mid-load, which cancels its request
  const imgs = [];
  for (const src of urls) {
    const img = new Image();
    imgs.push(img);
    img.onload = () => {
      left -= 1;
      if (left !== 0) return;
      imgs.length = 0;
      bootArt = true;
      for (const fn of [...waiting]) fn();
      waiting.clear();
    };
    img.onerror = () => { left = -1; };
    img.src = src;
  }
}

/**
 * Where the doctors' cards sit on the 1920×1080 stage (design px, measured from the footage): 01 / 03 on the left,
 * 02 / 04 on the right, each with its line from the card's inner edge to a node on the ship; a solo run's one card
 * under the ring. [ASSUMED] the footage shows four doctors only: five or six take a third row (all moved up half a
 * row), and the solo card's place is estimated.
 * @param {number} n players
 * @returns {Array<{ x: number, y: number, side: 'l'|'r'|'c', from?: [number, number], to?: [number, number] }>}
 */
export function bootLayout(n) {
  if (n <= 1) return [{ x: 703, y: 645, side: 'c' }];
  const NODES = [[939, 497], [1008, 513], [905, 548], [968, 575], [930, 610], [1000, 630]];
  return Array.from({ length: Math.min(n, 6) }, (_, i) => {
    const right = i % 2 === 1;
    const row = Math.floor(i / 2);
    const y = 414 + row * 166 - (n > 4 ? 83 : 0);
    const x = right ? 1233 : 172;
    return { x, y, side: right ? 'r' : 'l', from: [right ? x - 10 : x + 525, y + 63], to: NODES[i] };
  });
}
