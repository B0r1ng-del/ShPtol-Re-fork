// Design-system components (Preact + htm, no build step). Styles live in css/components.css.
//
// Exports: html (bound htm), Icon, Button, Panel, MicroLabel, Chevrons, HexBadge, TierChip,
// BondDisc, SevenSeg, Countdown, Modal, confirmDialog/alertDialog + DialogHost, Tooltip +
// TooltipLayer, ProgressBar, Tabs, Spinner, AvatarFrame, PhaseBanner, ResultDialog, PingPill, DifficultyTag,
// DifficultyIcon, TextField, UiHosts (mount once: dialogs + tooltips), useTicker, secondsLeft/hasDeadline,
// roman(), doctorNo().
//
// Look: research 06 §11–§12 — near-black green-grey panels, 1px lines, mint accents, bracket
// corners, hexagon badges, roman tier chips, bond discs with segmented rings, 7-segment countdown
// (orange ≤10 s), chevron phase banners. Motion 150–250 ms. All sizes are rem (1rem = 100 design
// px at 1920×1080, see css/theme.css).

import { h, Fragment, options as preactOptions } from '../../vendor/preact.module.js';
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from '../../vendor/hooks.module.js';
import htm from '../../vendor/htm.module.js';
import { DIFFICULTY_NAMES, DIFFICULTY_COLORS } from '../../../shared/constants.js';
import { t } from '../../../shared/i18n.js';
import { serverNow, useStore } from '../store.js';
import { ownsNumberMask } from './numberMask.js';
import { data, useData, localAsset } from '../data.js';
import { uiUrl } from './assetUrls.js';

/**
 * h() for htm with its static-subtree cache switched off. htm keeps the vnode it built for a fully static subtree in
 * the template's op list and hands the SAME object out on every render; Preact mounts that shared vnode (it gets
 * its DOM node and parent chain written into it), so after the screen unmounts the module-level template cache
 * still points at the detached DOM, its listeners and the old component tree — whole stale screens pile up over a
 * session. `this[0] = 3` marks the element dynamic (htm's documented opt-out), so every render gets fresh vnodes.
 */
export function hFresh(type, props, ...children) {
  if (this && typeof this === 'object') this[0] = 3;
  return h(type, props, ...children);
}

/** Tagged-template JSX replacement bound to Preact's h() (no shared static vnodes, see hFresh). */
export const html = htm.bind(hFresh);
export { h, Fragment };

const cx = (...parts) => parts.flat().filter(Boolean).join(' ');

// ---- icons ---------------------------------------------------------------------------------------

/** 24×24 glyph paths (original, simple geometric shapes). `eo` = even-odd fill rule. */
export const ICONS = {
  check: { d: 'M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7z' },
  close: { d: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z' },
  exit: { d: 'M20 3H10v2h8v14h-8v2h10zM8.4 7.4 7 6l-6 6 6 6 1.4-1.4L4.8 13H15v-2H4.8z' },
  crown: { d: 'M3 7l4.6 4.2L12 4l4.4 7.2L21 7l-1.8 10H4.8zM5 19h14v2H5z' },
  robot: { d: 'M11 2h2v3h4a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h4zM8.5 9.5a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5zm7 0a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5zM9 15v1.6h6V15zM1 10h2v5H1zm20 0h2v5h-2z', eo: true },
  copy: { d: 'M8 3h11v13h-2V5H8zM5 7h10v14H5zm2 2v10h6V9z', eo: true },
  link: { d: 'M9 7H6.5a5 5 0 0 0 0 10H9v-2H6.5a3 3 0 0 1 0-6H9zm6 0h2.5a5 5 0 0 1 0 10H15v-2h2.5a3 3 0 0 0 0-6H15zM8 11h8v2H8z' },
  plus: { d: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z' },
  minus: { d: 'M4 11h16v2H4z' },
  user: { d: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21a8 7 0 0 1 16 0z' },
  users: { d: 'M9 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zM2 20a7 6.5 0 0 1 14 0zM16.5 5a3 3 0 1 1 0 6 3 3 0 0 1 0-6zm.9 8.1A6.5 6 0 0 1 22.5 20H18a8.6 8 0 0 0-2.4-6.1 6 6 0 0 1 1.8-.8z' },
  rook: { d: 'M5 3h3v2h2V3h4v2h2V3h3v5l-2 2v7l2 2v2H5v-2l2-2v-7L5 8z' },
  signal: { d: 'M2 17h3v4H2zm6-4h3v8H8zm6-4h3v12h-3zm6-4h3v16h-3z' },
  // 统计 (the stats page's entry): three columns on a baseline — apart from `signal`, the ping bars
  chart: { d: 'M4 12h4v7H4zm6-6h4v13h-4zm6 3h4v10h-4zM3 20h18v2H3z' },
  refresh: { d: 'M12 4a8 8 0 0 1 7.4 5H17v2h6V5h-2v2.3A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8zm0 16a8 8 0 0 1-7.4-5H7v-2H1v6h2v-2.3A10 10 0 0 0 22 12h-2a8 8 0 0 1-8 8z' },
  snow: { d: 'M11 2h2v4.2l2.3-2.3 1.4 1.4-3.7 3.7v2h2l3.7-3.7 1.4 1.4-2.3 2.3H22v2h-4.2l2.3 2.3-1.4 1.4-3.7-3.7h-2v2l3.7 3.7-1.4 1.4-2.3-2.3V22h-2v-4.2l-2.3 2.3-1.4-1.4 3.7-3.7v-2H9l-3.7 3.7-1.4-1.4L6.2 13H2v-2h4.2L3.9 8.7l1.4-1.4L9 11h2V9L7.3 5.3l1.4-1.4L11 6.2z' },
  chevronRight: { d: 'M8.6 5 7.2 6.4 12.8 12l-5.6 5.6L8.6 19l7-7z' },
  chevronLeft: { d: 'M15.4 5l1.4 1.4-5.6 5.6 5.6 5.6-1.4 1.4-7-7z' },
  chevrons: { d: 'M5.6 5 4.2 6.4 9.8 12l-5.6 5.6L5.6 19l7-7zm7 0-1.4 1.4 5.6 5.6-5.6 5.6 1.4 1.4 7-7z' },
  hourglass: { d: 'M6 2h12v2h-1v3.5L13.5 12l3.5 4.5V20h1v2H6v-2h1v-3.5l3.5-4.5L7 7.5V4H6zm3 2v2.8l3 3.9 3-3.9V4zm0 16h6v-2.8l-3-3.9-3 3.9z', eo: true },
  dots: { d: 'M5 10.3a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4zm7 0a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4zm7 0a1.7 1.7 0 1 1 0 3.4 1.7 1.7 0 0 1 0-3.4z' },
  key: { d: 'M14.5 3a6.5 6.5 0 1 1-2.6 12.5l-1.1 1.1H9v2H7v2H3v-3.6l5.5-5.5A6.5 6.5 0 0 1 14.5 3zm1.5 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', eo: true },
  search: { d: 'M10 3a7 7 0 0 1 5.6 11.2l5.6 5.6-1.4 1.4-5.6-5.6A7 7 0 1 1 10 3zm0 2a5 5 0 1 0 0 10 5 5 0 0 0 0-10z', eo: true },
  info: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-1 8v7h2v-7zm0-3v2h2V7z', eo: true },
  warn: { d: 'M12 2 1 21h22zm-1 7v6h2V9zm0 7.5v2h2v-2z', eo: true },
  play: { d: 'M7 4v16l13-8z' },
  mic: { d: 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21H8v2h8v-2h-3v-3.1A7 7 0 0 0 19 11z' },
  edit: { d: 'M3 17.2V21h3.8l11-11-3.8-3.8zM20.7 7.1a1 1 0 0 0 0-1.4l-2.4-2.4a1 1 0 0 0-1.4 0l-1.8 1.8 3.8 3.8z' },
  // Forge 工坊 (the local editor's jump button, 需求方 2026-10-23): a wrench — the authoring tool, not the game
  hammer: { d: 'M14.7 2.3a5 5 0 0 0-6.6 6.6L2 15l2.9 2.9 6.1-6.1a5 5 0 0 0 6.6-6.6L14 8.7 11.3 6zM15.9 13.7l4.4 4.4-2.2 2.2-4.4-4.4z', eo: true },
  sword: { d: 'M20 3h1v4L10.4 17.6l1.4 1.4-1.4 1.4-2.1-2.1-3.5 3.5-1.4-1.4 3.5-3.5L4.8 14.8l1.4-1.4 1.4 1.4L18 4z' },
  shield: { d: 'M12 2 4 5v6c0 5 3.4 9.3 8 11 4.6-1.7 8-6 8-11V5z' },
  wifiOff: { d: 'M2 17h3v4H2zm6-4h3v8H8zm6-4h3v12h-3zm6-4h3v16h-3zM2.4 1 23 21.6 21.6 23 1 2.4z' },
  expand: { d: 'M3 3h7v2H5v5H3zm11 0h7v7h-2V5h-5zM3 14h2v5h5v2H3zm16 0h2v7h-7v-2h5z' },
  collapse: { d: 'M8 3h2v7H3V8h5zm6 0h2v5h5v2h-7zM3 14h7v7H8v-5H3zm11 0h7v2h-5v5h-2z' },
  // 添加到桌面 (add to home screen): a house outline with a + inside
  homePlus: { d: 'M12 2 22 10.5V21H2V10.5zm0 2.6-8 6.8V19h16v-7.6zM11 10h2v2.5h2.5v2H13V17h-2v-2.5H8.5v-2H11z', eo: true },
  rotate: { d: 'M7 2h8a2 2 0 0 1 2 2v7h-2V4H7v16h4v2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm8 12h5a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2zm0 2v4h5v-4z', eo: true },
  book: { d: 'M2 4h7.5A3.5 3.5 0 0 1 12 5.1 3.5 3.5 0 0 1 14.5 4H22v16h-7.5a1.5 1.5 0 0 0-1.5 1.5h-2A1.5 1.5 0 0 0 9.5 20H2zm2 2v12h5.5c.5 0 1 .1 1.5.3V7.5A1.5 1.5 0 0 0 9.5 6zm10.5 0A1.5 1.5 0 0 0 13 7.5v10.8c.5-.2 1-.3 1.5-.3H20V6z', eo: true },
  // 观战 (spectator seats; the same eye as gameComponents.js GIcon 'eye')
  eye: { d: 'M12 5c5 0 9 4.5 10 7-1 2.5-5 7-10 7S3 14.5 2 12c1-2.5 5-7 10-7zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z', eo: true },
  // 大厅背景与音乐 (ui/lobbyMedia.js): a framed picture (ridges and a sun) and a beamed pair of notes
  image: { d: 'M3 4h18v16H3zM5 6v9.6l4-4.6 3.5 4 2.5-3 4 4.4V6zM16 7.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z', eo: true },
  music: { d: 'M18 3h2v13h-2zM8 5.4h2V18H8zM8 5.4 20 3v3L8 8.4zM14 16a3 3 0 1 1 6 0 3 3 0 1 1-6 0zM4 18a3 3 0 1 1 6 0 3 3 0 1 1-6 0z' },
  gamepad: { d: 'M7.6 5h8.8a5.2 5.2 0 0 1 5.15 4.47l1.02 6.1A2.9 2.9 0 0 1 19.7 18.9l-1.86-2.06a2.4 2.4 0 0 0-1.78-.79H7.94a2.4 2.4 0 0 0-1.78.79L4.3 18.9A2.9 2.9 0 0 1 1.43 15.57l1.02-6.1A5.2 5.2 0 0 1 7.6 5zm1.15 4.1H7.05v1.6h-1.6v1.7h1.6v1.6h1.7v-1.6h1.6v-1.7h-1.6zm5.55.4a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7zm3 2.4a1.35 1.35 0 1 0 0 2.7 1.35 1.35 0 0 0 0-2.7z', eo: true },
  // 齿轮：标题栏与「游戏」tab 用（demo components.js:107 原路径，even-odd 挖出中心圆环）。
  gear: { d: 'M10.4 1.5h3.2l.45 2.5 1.6.66 2.1-1.4 2.26 2.26-1.4 2.1.66 1.6 2.5.45v3.2l-2.5.45-.66 1.6 1.4 2.1-2.26 2.26-2.1-1.4-1.6.66-.45 2.5h-3.2l-.45-2.5-1.6-.66-2.1 1.4-2.26-2.26 1.4-2.1-.66-1.6-2.5-.45v-3.2l2.5-.45.66-1.6-1.4-2.1 2.26-2.26 2.1 1.4 1.6-.66zm1.6 2.1-.2 1.9-3 .6-1.5-1-1 1 1 1.5-.6 3-1.9.2v1.4l1.9.2.6 3-1 1.5 1 1 1.5-1 3 .6.2 1.9h1.4l.2-1.9 3-.6 1.5 1 1-1-1-1.5.6-3 1.9-.2v-1.4l-1.9-.2-.6-3 1-1.5-1-1-1.5 1-3-.6-.2-1.9zM12 8.6a3.4 3.4 0 1 1 0 6.8 3.4 3.4 0 0 1 0-6.8zm0 2.2a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4z', eo: true },
  // 顶部菜单用（需求方 2026-11-16）：滑杆=Mod 菜单、铃铛=公告。
  // ModMenuButton 原本引用 'sliders' 但注册表没有该键 ⇒ 图标渲染为空，一并补齐。
  sliders: { d: 'M3 7h11v2H3zm14 0h4v2h-4zm-4-3h2v8h-2zM3 15h6v2H3zm9 0h9v2h-9zm-4-3h2v8H8z', eo: true },
  bell: { d: 'M12 2a6 6 0 0 1 6 6v5l2 3H4l2-3V8a6 6 0 0 1 6-6zm0 2a4 4 0 0 0-4 4v5.5L6.5 16h11L16 13.5V8a4 4 0 0 0-4-4zm-1.5 15h3a1.5 1.5 0 0 1-3 0z', eo: true },
  // ---- 设置界面图标（需求方 2026-11-16：每个条目要有对应的单色线性图标）---------------------------------
  // 全部沿用本文件既有的 24×24、viewBox 0 0 24 24、纯 path 规格；fill 由 currentColor 决定，
  // 因此天然单色，只会随 is-on / :hover 变成界面绿，不会出现多色或渐变。
  volume: { d: 'M4 9h4l5-4v14l-5-4H4zM17 8.5a5 5 0 0 1 0 7M19.5 6a8.5 8.5 0 0 1 0 12', eo: true },
  volumeOff: { d: 'M4 9h4l5-4v14l-5-4H4zM17 9.5l5 5m0-5-5 5' },
  monitor: { d: 'M2 4h20v13H2zm2 2v9h16V6zM8 19h8v2H8zm3-2h2v2h-2z', eo: true },
  sun: { d: 'M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0-6v3m0 16v3M1 12h3m16 0h3M4.2 4.2l2.1 2.1m11.4 11.4 2.1 2.1M19.8 4.2l-2.1 2.1M6.3 17.7l-2.1 2.1' },
  type: { d: 'M3 4h18v4h-2V6h-6v14h2v2H9v-2h2V6H5v2H3z', eo: true },
  gauge: { d: 'M12 3a9 9 0 0 1 9 9 9 9 0 0 1-1.6 5.1l-1.7-1.2A6.9 6.9 0 0 0 19 12a7 7 0 1 0-14 0c0 1.5.5 2.9 1.3 4L4.6 17.1A9 9 0 0 1 3 12a9 9 0 0 1 9-9zm1 3v6.2l3.6 2.1-1 1.7-4.4-2.6V6z', eo: true },
  keyboard: { d: 'M2 6h20v12H2zm2 2v8h16V8zM4.5 10h2v2h-2zm3.5 0h2v2H8zm3.5 0h2v2h-2zm3.5 0h2v2h-2zm3.5 0h1.5v2h-1.5zM7 13.5h10V15H7z', eo: true },
  mouse: { d: 'M12 2a6 6 0 0 1 6 6v8a6 6 0 0 1-12 0V8a6 6 0 0 1 6-6zm0 2a4 4 0 0 0-4 4v8a4 4 0 0 0 8 0V8a4 4 0 0 0-4-4zm-1 3h2v4h-2z', eo: true },
  hardDrive: { d: 'M3 5h18v6H3zm0 8h18v6H3zm2-6h16V7H5zm0 8h16v-4H5zm2 1.5h3v1.5H7zm5 0h2v1.5h-2z', eo: true },
  folder: { d: 'M2 5h7l2 2h11v12H2zm2 2v10h16V9h-9.8l-2-2z', eo: true },
  puzzle: { d: 'M10 2h4v2.2a1.8 1.8 0 1 0 3.6 0V2H22v6h-2.2a1.8 1.8 0 1 0 0 3.6H22V22h-6v-2.2a1.8 1.8 0 1 0-3.6 0V22H2v-6h2.2a1.8 1.8 0 1 0 0-3.6H2V2h8z', eo: true },
  palette: { d: 'M12 2a10 10 0 0 1 0 20 3 3 0 0 1-3-3 3 3 0 0 1 1-2.2H8a6 6 0 0 1 0-12A9.9 9.9 0 0 1 12 2zm-2 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm-3.5 4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7.5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z', eo: true },
  terminal: { d: 'M2 4h20v16H2zm2 2v12h16V6zM5.5 8.6 7 7.2l3.4 3.4L7 14l-1.5-1.4L7.4 10.6zM11 13.4h6v2h-6z', eo: true },
  lock: { d: 'M12 2a5 5 0 0 1 5 5v3h2v12H5V10h2V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v3h6V7a3 3 0 0 0-3-3zm-1 8v4h2v-4z', eo: true },
  globe: { d: 'M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 2c-1.9 0-3.6 2.6-4.2 6h8.4C15.6 6.6 13.9 4 12 4zM5.1 10a7.9 7.9 0 0 0 0 4h2.5c-.2-1.3-.3-2.6-.3-4zm3.7 0c0 1.4.1 2.7.3 4h5.8c.2-1.3.3-2.6.3-4zm8.6 0c0 1.4-.1 2.7-.3 4h2.5a7.9 7.9 0 0 0 0-4zM12 14c-2 0-3.8 2.6-4.4 6a8 8 0 0 0 8.8 0c-.6-3.4-2.4-6-4.4-6z', eo: true },
  scan: { d: 'M3 3h6v2H5v4H3zm12 0h6v6h-2V5h-4zM3 15h2v4h4v2H3zm16 0h2v6h-6v-2h4zM7 11h10v2H7z' },
  hash: { d: 'M9 2h2l-1 6h3l1-6h2l-1 6h4v2h-4.4l-.7 4H18v2h-4.4l-1 6h-2l1-6H8.6l-1 6h-2l1-6H3v-2h3.9l.7-4H4V8h3.9zm-1 8-.7 4h3l.7-4z', eo: true },
  layers: { d: 'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5-2.5-1.3L12 14.5l-7.5-3.8zm0 5 10 5 10-5-2.5-1.3L12 19.5l-7.5-3.8z' },
  package: { d: 'M12 2 3 7v10l9 5 9-5V7zM5 8.7l7 3.9 7-3.9V16l-7 3.9L5 16zm6-.2L4.6 5.3 12 4l7.4 1.3z', eo: true },
};

/**
 * Inline SVG icon.
 * @param {{ name: keyof typeof ICONS, size?: string, class?: string, title?: string }} props
 */
export function Icon({ name, size, class: cls, title }) {
  const ic = ICONS[name];
  if (!ic) return null;
  return html`<svg class=${cx('icon', cls)} viewBox="0 0 24 24" width=${size || '1em'} height=${size || '1em'}
    aria-hidden=${title ? undefined : 'true'} role=${title ? 'img' : undefined} focusable="false">
    ${title ? html`<title>${title}</title>` : null}
    <path d=${ic.d} fill-rule=${ic.eo ? 'evenodd' : undefined} />
  </svg>`;
}

// ---- small primitives ------------------------------------------------------------------------

/** Tiny uppercase techno label (e.g. "RHODES ISLAND // STRONGHOLD PROTOCOL"). */
export function MicroLabel({ children, class: cls, tone }) {
  return html`<span class=${cx('micro', tone && `micro--${tone}`, cls)}>${children}</span>`;
}

/**
 * Row of chevrons (»»») with an optional flowing animation.
 * @param {{ count?: number, dir?: 'right'|'left', tone?: string, animated?: boolean, class?: string }} props
 */
export function Chevrons({ count = 3, dir = 'right', tone = 'mint', animated = true, class: cls }) {
  const n = Math.max(1, Math.min(8, count | 0));
  return html`<span class=${cx('chevrons', `chevrons--${tone}`, dir === 'left' && 'chevrons--left', animated && 'is-animated', cls)} aria-hidden="true">
    ${Array.from({ length: n }, (_, i) => html`<svg key=${i} viewBox="0 0 12 20" style=${`--i:${dir === 'left' ? n - 1 - i : i}`}><path d="M0 0h5l7 10-7 10H0l7-10z" /></svg>`)}
  </span>`;
}

// ---- Button ------------------------------------------------------------------------------------

/**
 * Button. `loading` (a request in flight): disabled and dimmed, and after a short delay a thin bar sweeps along its
 * bottom edge (css .btn__busy) — never a spinning ring or a wait cursor, which read as "this text is still loading from
 * the server" (user playtest #3 item 9); the icon stays.
 * @param {{ variant?: 'primary'|'secondary'|'danger'|'amber'|'ice'|'ghost', size?: 'sm'|'md'|'lg'|'xl',
 *   icon?: string, iconRight?: string, loading?: boolean, disabled?: boolean, block?: boolean, square?: boolean,
 *   active?: boolean, onClick?: Function, type?: string, title?: string, class?: string, children?: any }} props
 */
export function Button({
  variant = 'secondary', size = 'md', icon, iconRight, loading = false, disabled = false, block = false,
  square = false, active = false, onClick, type = 'button', title, class: cls, children, ...rest
}) {
  const isDisabled = disabled || loading;
  return html`<button type=${type} title=${title}
    class=${cx('btn', `btn--${variant}`, `btn--${size}`, block && 'btn--block', square && 'btn--square',
      active && 'is-active', loading && 'is-loading', cls)}
    disabled=${isDisabled} aria-busy=${loading ? 'true' : undefined} aria-pressed=${active ? 'true' : undefined}
    onClick=${(e) => { if (!isDisabled && onClick) onClick(e); }} ...${rest}>
    ${icon ? html`<${Icon} name=${icon} class="btn__icon" />` : null}
    ${children != null && children !== false ? html`<span class="btn__label">${children}</span>` : null}
    ${iconRight ? html`<${Icon} name=${iconRight} class="btn__icon btn__icon--right" />` : null}
    ${loading ? html`<span class="btn__busy" aria-hidden="true"></span>` : null}
  </button>`;
}

// ---- Panel -------------------------------------------------------------------------------------

/**
 * Framed panel with bracket corners, optional header (title + micro label) and actions.
 * @param {{ title?: any, micro?: string, tone?: string, brackets?: boolean, glow?: boolean, pad?: boolean,
 *   actions?: any, class?: string, children?: any, as?: string }} props
 */
export function Panel({ title, micro, tone = 'mint', brackets = true, glow = false, pad = true, actions, class: cls, children, ...rest }) {
  return html`<section class=${cx('panel', `panel--${tone}`, brackets && 'brackets', glow && 'panel--glow', !pad && 'panel--flush', cls)} ...${rest}>
    ${title || micro || actions ? html`<header class="panel__head">
      <div class="panel__titles">
        ${micro ? html`<${MicroLabel}>${micro}<//>` : null}
        ${title ? html`<h2 class="panel__title">${title}</h2>` : null}
      </div>
      ${actions ? html`<div class="panel__actions">${actions}</div>` : null}
    </header>` : null}
    <div class="panel__body">${children}</div>
  </section>`;
}

// ---- badges & chips ----------------------------------------------------------------------------

/**
 * Hexagon badge (prices, costs, funds). Width grows with content.
 * @param {{ value?: any, tone?: 'gold'|'mint'|'red'|'amber'|'ice'|'dark'|'discount'|'premium', size?: 'sm'|'md'|'lg',
 *   icon?: string, class?: string, title?: string }} props
 */
export function HexBadge({ value, tone = 'gold', size = 'md', icon, class: cls, title, children }) {
  return html`<span class=${cx('hex', `hex--${tone}`, `hex--${size}`, cls)} title=${title}>
    <span class="hex__fill">
      ${icon ? html`<${Icon} name=${icon} class="hex__icon" />` : null}
      <span class="hex__value">${value ?? children}</span>
    </span>
  </span>`;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
/** @param {number} n 1..10 @returns {string} roman numeral ('' when out of range) */
export const roman = (n) => ROMAN[n | 0] || '';

/**
 * Official tier chip sprite URL (web manifest `shopCard/img_chess_level_N`, else the local-client
 * `ui/battle/img_chess_level_N`), or null (CSS fallback).
 * @param {number} t 1..6
 */
export function tierChipUrl(t) {
  const n = Math.max(0, Math.min(6, Number(t) | 0));
  return `/assets/ui/shopCard/cardLevel/cardLevel_${n}.png`;
}

/**
 * Roman tier chip (I–VI): the official octagon sprite, or a CSS octagon in the official tier colours.
 * Golden = elite (精锐) variant (gold glow).
 * @param {{ tier: number, golden?: boolean, size?: 'sm'|'md'|'lg', class?: string }} props
 */
export function TierChip({ tier, golden = false, size = 'md', class: cls }) {
  const n = Math.max(1, Math.min(6, Number(tier) | 0 || 1));
  const src = tierChipUrl(n);
  const [bad, setBad] = useState(null);
  const img = !!src && bad !== src;
  return html`<span class=${cx('tier', `tier--${n}`, `tier--${size}`, golden && 'tier--golden', img && 'tier--img', cls)} aria-label=${t('{tier}阶', { tier: n })}>
    ${img ? html`<img src=${src} alt="" draggable=${false} onError=${() => setBad(src)} />` : roman(n)}
  </span>`;
}

/**
 * Bond disc: round glyph disc with segmented tier ring, stack count and name.
 * @param {{ name?: string, icon?: string, count?: number, layers?: number, tier?: number, maxTier?: number,
 *   active?: boolean, disabled?: boolean, layersDisabled?: boolean, size?: 'sm'|'md'|'lg', showName?: boolean,
 *   onClick?: Function, class?: string, title?: string }} props
 */
export function BondDisc({
  name = '', icon, count, layers, tier = 0, maxTier = 3, active = false, disabled = false, layersDisabled = false,
  size = 'md', showName = true, onClick, class: cls, title,
}) {
  // Remember which URL failed (a per-URL flag can't race a reset effect).
  const [badSrc, setBadSrc] = useState(null);
  const imgOk = !!icon && badSrc !== icon;
  const n = Math.max(1, Math.min(8, maxTier | 0 || 3));
  const filled = Math.max(0, Math.min(n, tier | 0));
  const R = 46;
  const C = 2 * Math.PI * R;
  const gap = n > 1 ? 5 : 0;
  const seg = C / n - gap;
  const stack = layers ?? count;
  const glyph = (name || '?').trim().charAt(0) || '?';
  const Tag = onClick ? 'button' : 'div';
  return html`<${Tag} type=${onClick ? 'button' : undefined}
      class=${cx('bond', `bond--${size}`, active && 'is-active', disabled && 'is-disabled', layersDisabled && 'is-frozen', onClick && 'is-clickable', cls)}
      onClick=${onClick} title=${title || name}>
    <span class="bond__disc">
      <svg class="bond__ring" viewBox="-50 -50 100 100" aria-hidden="true">
        ${Array.from({ length: n }, (_, i) => html`<circle key=${i} r=${R}
          class=${i < filled ? 'on' : 'off'} stroke-dasharray=${`${seg} ${C - seg}`}
          stroke-dashoffset=${-(i * C) / n - gap / 2} transform="rotate(-90)" />`)}
      </svg>
      <span class="bond__core">
        ${imgOk
          ? html`<img class="bond__icon" src=${icon} alt="" draggable=${false} onError=${() => setBadSrc(icon)} />`
          : html`<span class="bond__glyph">${glyph}</span>`}
      </span>
      ${stack != null ? html`<span class="bond__count">${stack}</span>` : null}
      ${disabled ? html`<span class="bond__ban" aria-label=${t('禁用')}><${Icon} name="close" /></span>` : null}
    </span>
    ${showName && name ? html`<span class="bond__name">${name}</span>` : null}
  <//>`;
}

// ---- seven-segment display & countdown ---------------------------------------------------------

const SEG_W = 56;
const SEG_H = 100;
const SEG_T = 12;
const SEG_GAP = 2.2;
const pts = (arr) => arr.map(([x, y]) => `${x},${y}`).join(' ');
function hSeg(y) {
  const t = SEG_T / 2;
  const x1 = t + SEG_GAP;
  const x2 = SEG_W - t - SEG_GAP;
  return pts([[x1, y], [x1 + t, y - t], [x2 - t, y - t], [x2, y], [x2 - t, y + t], [x1 + t, y + t]]);
}
function vSeg(x, y1, y2) {
  const t = SEG_T / 2;
  return pts([[x, y1], [x + t, y1 + t], [x + t, y2 - t], [x, y2], [x - t, y2 - t], [x - t, y1 + t]]);
}
const SEG_POLYS = (() => {
  const t = SEG_T / 2;
  const mid = SEG_H / 2;
  return {
    a: hSeg(t), g: hSeg(mid), d: hSeg(SEG_H - t),
    f: vSeg(t, t + SEG_GAP, mid - SEG_GAP), e: vSeg(t, mid + SEG_GAP, SEG_H - t - SEG_GAP),
    b: vSeg(SEG_W - t, t + SEG_GAP, mid - SEG_GAP), c: vSeg(SEG_W - t, mid + SEG_GAP, SEG_H - t - SEG_GAP),
  };
})();
const SEG_ORDER = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const DIGIT_SEGS = {
  0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
  '-': 'g', ' ': '', _: 'd', A: 'abcefg', b: 'cdefg', C: 'adef', d: 'bcdeg', E: 'adefg', F: 'aefg', H: 'bcefg', L: 'def', P: 'abefg', o: 'cdeg', r: 'eg', U: 'bcdef',
};

function SegChar({ ch, hideNumbers }) {
  // 六.E 木棍 (packRelic, relic_159): its holder's seven-segment digits render as one filled block
  if (hideNumbers && /[0-9]/.test(ch)) return html`<svg class="seg__char" viewBox="-4 -2 64 104" aria-hidden="true"><rect class="on" x="2" y="24" width="52" height="52" /></svg>`;
  if (ch === ':') {
    return html`<svg class="seg__char seg__char--colon" viewBox="0 0 20 100" aria-hidden="true">
      <rect class="on" x="4" y="26" width="12" height="12" /><rect class="on" x="4" y="62" width="12" height="12" /></svg>`;
  }
  const on = DIGIT_SEGS[ch] ?? '';
  return html`<svg class="seg__char" viewBox=${`-4 -2 ${SEG_W + 8} ${SEG_H + 4}`} aria-hidden="true">
    <g transform="skewX(-7) translate(6 0)">
      ${SEG_ORDER.map((s) => html`<polygon key=${s} points=${SEG_POLYS[s]} class=${on.includes(s) ? 'on' : 'off'} />`)}
    </g></svg>`;
}

/**
 * Seven-segment text (digits, '-', ':' and a few letters).
 * @param {{ text: string|number, tone?: 'mint'|'orange'|'gold'|'red'|'ice', size?: string, class?: string, flicker?: boolean }} props
 *   size = CSS height (default via --seg-h)
 */
export function SevenSeg({ text, tone = 'mint', size, class: cls, flicker = false }) {
  const hideNumbers = useStore(ownsNumberMask);
  const s = String(text ?? '');
  return html`<span class=${cx('seg', `seg--${tone}`, flicker && 'is-flicker', cls)} style=${size ? `--seg-h:${size}` : undefined}
      role="img" aria-label=${s}>
    ${[...s].map((ch, i) => html`<${SegChar} key=${i} ch=${ch} hideNumbers=${hideNumbers} />`)}
  </span>`;
}

// Shared ticker so every live countdown re-renders from one interval per period.
const tickers = new Map(); // ms -> { subs:Set, id }
/**
 * Re-render the calling component every `ms` milliseconds (0/undefined = never).
 * @param {number} ms
 */
export function useTicker(ms) {
  const [, force] = useReducer((c) => c + 1, 0);
  useEffect(() => {
    if (!(ms > 0)) return undefined;
    let tk = tickers.get(ms);
    if (!tk) {
      tk = { subs: new Set(), id: null };
      tk.id = setInterval(() => { for (const fn of [...tk.subs]) fn(); }, ms);
      tickers.set(ms, tk);
    }
    tk.subs.add(force);
    return () => {
      tk.subs.delete(force);
      if (tk.subs.size === 0) { clearInterval(tk.id); tickers.delete(ms); }
    };
  }, [ms]);
}

/**
 * Whether a server deadline is set (servers send 0 / null for untimed phases).
 * @param {any} deadline
 * @returns {boolean}
 */
export const hasDeadline = (deadline) => Number.isFinite(deadline) && deadline > 0;

/**
 * Seconds left until a server deadline (ceil, ≥ 0), or null when there is no deadline (null / 0).
 * @param {number|null|undefined} deadline server epoch ms
 * @returns {number|null}
 */
export function secondsLeft(deadline) {
  if (!hasDeadline(deadline)) return null;
  return Math.max(0, Math.ceil((deadline - serverNow()) / 1000));
}

/**
 * 7-segment countdown with "COUNTDOWN" micro label and a 5-bar gauge; turns orange ≤ warnAt s.
 * Untimed (no `seconds` and no deadline — the server sends deadline 0 for every phase outside the battles of a solo
 * match, Match.soloUntimed): renders nothing at all. It used to draw a "--" placeholder with the COUNTDOWN label,
 * which reads as a timer (user playtest #4 item 3; css/screens/loadout.css keeps hiding the old placeholder).
 * @param {{ deadline?: number, seconds?: number, total?: number, warnAt?: number, label?: string,
 *   size?: 'sm'|'md'|'lg', gauge?: boolean, onExpire?: Function, class?: string }} props
 *   deadline: server epoch ms (live); seconds: static value (overrides deadline); total: seconds for the gauge.
 */
export function Countdown({ deadline, seconds, total, warnAt = 10, label = 'COUNTDOWN', size = 'md', gauge = true, onExpire, class: cls }) {
  const live = seconds == null && hasDeadline(deadline);
  useTicker(live ? 200 : 0);
  const remain = seconds != null && Number.isFinite(Number(seconds)) ? Math.max(0, Math.floor(Number(seconds))) : live ? secondsLeft(deadline) : null;
  const warn = remain != null && remain <= warnAt;
  const text = remain == null ? '--' : String(Math.min(999, remain)).padStart(2, '0');
  const bars = 5;
  const lit = remain == null ? 0 : Number.isFinite(total) && total > 0 ? Math.max(0, Math.min(bars, Math.ceil((remain / total) * bars))) : bars;

  const expiredFor = useRef(null);
  useEffect(() => {
    if (!onExpire || !live) return;
    if (remain === 0 && expiredFor.current !== deadline) {
      expiredFor.current = deadline;
      onExpire();
    }
  });

  // untimed phase: no timer on screen (hooks above run unconditionally, so the component may toggle freely)
  if (remain == null) return null;
  return html`<div class=${cx('countdown', `countdown--${size}`, warn && 'is-warn', cls)} role="timer" aria-label=${remain == null ? t('无倒计时') : t('剩余{remain}秒', { remain })}>
    <div class="countdown__main">
      <${SevenSeg} text=${text} tone=${warn ? 'orange' : 'mint'} flicker=${warn && remain > 0} />
      ${label ? html`<span class="countdown__label">${label}</span>` : null}
    </div>
    ${gauge ? html`<div class="countdown__gauge" aria-hidden="true">
      ${Array.from({ length: bars }, (_, i) => html`<i key=${i} class=${bars - i <= lit ? 'on' : ''}></i>`)}
    </div>` : null}
  </div>`;
}

// ---- Modal & dialogs ---------------------------------------------------------------------------

const modalStack = []; // open modals, topmost last: only the topmost handles keyboard focus / Escape

/**
 * Modal dialog (declarative). Esc / backdrop click call onClose.
 * @param {{ open: boolean, title?: any, micro?: string, tone?: string, onClose?: Function, actions?: any,
 *   width?: string, closeOnBackdrop?: boolean, class?: string, veilClass?: string, children?: any }} props
 * `veilClass` styles the backdrop itself (e.g. a dialog that dims the field without blurring it).
 */
/**
 * 让「条件挂载」的浮层在关掉后多留 ms 毫秒再卸载，好让退场动画播完 —— 否则 open 一翻 false 就当场从 DOM 里
 * 消失，视觉上是一次硬切（需求方 2026-10-26「UI 切换没有合理的过渡动画」）。
 * 只在浮层自己关掉时生效：整棵子树被卸载（换屏）时不会有残留。
 * @returns {{ show: boolean, leaving: boolean }} show=false 时才真的返回 null
 */
export function useLeaving(open, ms = 180) {
  const [phase, setPhase] = useState(open ? 'in' : 'gone'); // 'in' | 'out' | 'gone'
  const was = useRef(open);
  useEffect(() => {
    if (open) { was.current = true; setPhase('in'); return undefined; }
    if (!was.current) return undefined;
    // 减少动效：CSS 已把时长压到 1ms，这里直接跳过退场，免得留一层透明浮层挡点击
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      was.current = false; setPhase('gone'); return undefined;
    }
    setPhase('out');
    const id = setTimeout(() => { was.current = false; setPhase('gone'); }, ms);
    return () => clearTimeout(id);
  }, [open, ms]);
  return { show: phase !== 'gone', leaving: phase === 'out' };
}

/**
 * 把子树渲染到 `<body>` 下的一个容器里(等价于 React 的 `createPortal`)。
 *
 * ## 为什么需要它(真实故障，两版都踩过)
 *
 * `position: fixed` 的包含块**不只是视口** —— 任何祖先只要带了
 * `transform` / `filter` / `backdrop-filter` / `perspective` / `will-change: transform` / `contain: paint`
 * 等等，它就成为包含块(CSS 规范行为，不是浏览器怪癖)。
 *
 * 主界面顶栏 `.home-top` 有 `scale: var(--home-ui-scale)`（主界面 UI 缩放的消费点），
 * 而弹窗原本渲染在**触发它的那个按钮旁边** —— `SettingsButton` 把 `<SettingsModal/>` 放在自己内部，
 * 于是 `.modal{inset:0}` 参照的是顶栏那 44px 高的盒子而不是整个视口，
 * 遮罩只铺满顶栏一条，助理与右侧 UI 全露在遮罩外(需求方 2026-11-16 实拍指出)。
 *
 * 挂到 `<body>` 下就绕开了任何祖先的包含块 —— 这是唯一干净的修法
 * (CSS 侧无法覆盖 `scale`/`backdrop-filter` 的包含块语义)。
 *
 * ⚠ 用 `useLayoutEffect`:必须在浏览器绘制前把容器挂上，否则弹窗会闪一下再出现。
 */
export function Portal({ children }) {
  const [host] = useState(() => (typeof document === 'undefined' ? null : document.createElement('div')));
  useLayoutEffect(() => {
    if (!host) return undefined;
    host.className = 'portal-host';
    document.body.appendChild(host);
    return () => { try { host.remove(); } catch { /* 已经不在树上了 */ } };
  }, [host]);
  if (!host) return null;
  return html`<${PortalMount} host=${host}>${children}<//>`;
}

/**
 * 真正的「搬节点」那一步：子树先渲染在游离的承载节点里，diff 结束后整体搬进 host。
 *
 * ★ 为什么不用 vendor/preact-compat.module.js 的 createPortal：
 *   它为了模拟 React，在模块加载时装了一个**全局** options.vnode 钩子，把 onInput 改写成小写 oninput
 *   （连同 onchange→input、onfocus→onfocusin 等一组 React 归一化）。钩子是进程级的 —— 这个模块一旦被
 *   import 就全站生效，所有用 htm 写出来的 <input onInput=…> 都跟着改名，按 props.onInput 取回调的代码
 *   （含 test/studio/presentation.test.js 的契约）当场拿不到函数。而 compat 的 createPortal 依赖它自己的
 *   私有 diff 分支（h(Portal,{__v,h}) + #__k 标记），照抄内部机制不划算，所以改成搬 DOM：
 *   子树照常由 preact 渲染到承载节点，再在 options.diffed 之后把承载节点的子节点整体移进 host。
 *   父子关系因此跨了两棵 DOM 树，但 vnode 树是完整的，ref / context / 事件依旧走 preact。
 */
function PortalMount({ host, children }) {
  const [slot] = useState(() => ({ carrier: null, el: null }));
  if (!slot.carrier && typeof document !== 'undefined') slot.carrier = document.createElement('div');
  useLayoutEffect(() => {
    const { carrier } = slot;
    if (!carrier || !host) return undefined;
    host.className = 'portal-host';
    const carry = () => { while (carrier.firstChild) host.appendChild(carrier.firstChild); };
    carry();
    const prev = preactOptions.diffed;
    preactOptions.diffed = (vnode) => {
      if (prev) prev(vnode);
      if (carrier.firstChild) carry();
    };
    return () => { preactOptions.diffed = prev; try { carrier.remove(); } catch { /* 已经不在树上了 */ } };
  }, [slot, host]);
  if (!slot.carrier) return null;
  return html`<div ref=${(el) => { slot.el = el; if (el && slot.carrier.parentNode !== el) el.appendChild(slot.carrier); }}>${children}</div>`;
}
export function Modal({ open, title, micro, tone = 'mint', onClose, actions, width, closeOnBackdrop = true, class: cls, veilClass, leaving = false, children }) {
  const boxRef = useRef(null);
  const veilRef = useRef(null);
  // 绝大多数调用方写的是 `open ? <Modal open /> : null`（settings.js 等）——关掉时整个 Modal 被卸载，
  // 组件内的退场状态来不及跑，视觉上仍是硬切。这里在卸载的瞬间把画面克隆一份到 body 上淡出：
  // 一处改动覆盖全部调用方。换屏导致的卸载不克隆（下面用「挂载时那个 .screen 还在不在」判断），
  // 否则一张残留的弹窗会飘到下一个画面上。克隆体不带 .modal 类，测试里数弹窗数量不受影响。
  useLayoutEffect(() => {
    // 必须在 effect 里把节点取出来：卸载时 preact 已把 ref 清空，清理函数里再读 veilRef.current 拿到的是 null。
    const veil = veilRef.current;
    const screenAtMount = typeof document !== 'undefined' ? document.querySelector('.screen') : null;
    return () => {
      if (!veil || !veil.isConnected || !screenAtMount || !screenAtMount.isConnected) return;
      if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      // ★ 2026-11-17（第 7 轮·S.W.E.E.P. 返回闪动）：**已经淡到看不见的浮层不能再克隆。**
      //   调用方若走的是 useLeaving（先播 180ms 退场、200ms 后才卸载），清理函数运行时
      //   veil 的 opacity 早已是 0；此时让 ghost 以 1 满屏重现，就等于把刚消失的面板
      //   硬拽回来再淡一遍。实测：S.W.E.E.P. 返回时 box opacity 在 t=64 采样点由 0.00 跳回 1.00
      //   （对应的正是录屏 6.45s 那张「主界面 + S.W.E.E.P. 面板同时可见 + 整体压暗」）。
      //   判据取计算值而非 leaving 参数 —— 任何调用方只要自己已经淡完，就不该再补一刀。
      const seen = Number.parseFloat(globalThis.getComputedStyle?.(veil)?.opacity ?? '1');
      if (Number.isFinite(seen) && seen < 0.02) return;
      const ghost = veil.cloneNode(true);
      ghost.classList.remove('modal');
      ghost.classList.add('modal-ghost');
      ghost.setAttribute('aria-hidden', 'true');
      // 克隆体是「正在播退场动画」的那个节点的副本：它带着 scale(.99) / 位移，若再让它跑一遍
      // 退场动画，起点就和关闭那一刻对不上 —— 手机上（文字要重新折行）表现成尺寸抖 4 帧的卡闪
      // （需求方 2026-10-27「点开无论左右哪个成就统计，过渡动画都很奇怪，会卡闪」）。
      // 做法：把两个节点各自**当前计算出的**可见状态钉成内联值，再只做一层淡出。可见区域与关闭那一刻一致。
      // ★ 2026-11-17（第 5 轮·全局排查）：这里原来有三重毛病，合起来让 ghost 变成「白闪一下」。
      //   ① el.style.animation='none' 把 .modal-ghost 自己的 modal-fade-out（components.css:503）关掉了，
      //      而那条才是真正的淡出本体；
      //   ② .modal-ghost .modal__box 还挂着 modal-out ... forwards（:505），第 0 帧就跑到末态；
      //   ③ el.style.opacity = cs.opacity 在值本来就等于 1 时浏览器**不会写入内联样式**，
      //      于是「起点」根本没被钉住，后面的 opacity='0' 也就没得可过渡。
      //   实测证据：ghost 存活 16~17 帧（约 250ms），中间 opacity 全程 1.00、中间帧 0 ——
      //   不是淡出，是不透明地盖住再突然消失。
      //   修法：box 只钉几何（transform），不要 animation；淡出统一交给 ghost 自己的 CSS 动画。
      // ★★ 2026-11-17（第 5 轮·全局排查，这是 ghost 退场的第 3 版实现）。
      //   前两版都失败的实测证据，记在这里免得后人再走一遍：
      //   ① 原版：把 transition 与 opacity=0 写进同一个 rAF ⇒ 合成一次样式计算、没有起点，
      //      克隆体以 opacity:1 盖满 250ms 再消失（ghostFrames 17、中间帧 0）。
      //   ② 靠 .modal-ghost 自己的 CSS 动画 modal-fade-out 淡出 ⇒ 克隆体上同时跑着
      //      modal-fade-out 与子元素 .modal__box 的 modal-fade，opacity 独立栈互相覆盖；
      //      更糟的是实测出现 currentTime 恒为 0 的 pending 动画，克隆体第一帧 opacity 就是 0，
      //      等于什么都没看见。
      //   同时测出：裸 div.modal-ghost 隔离实验能正常淡出（0.73→0.32→0.17→…→0），
      //   说明 CSS 本身没错，错在「靠动画默认启动时机」这件事不可控。
      //   ⇒ 结论：退场效果不能交给「CSS 动画会不会自己跑起来」，必须显式驱动。
      //      改用 Web Animations API：起点、终点、时长、缓动全部由我们指定，
      //      并且 fill:'both' 保证首帧就是 1、末帧保持在 0，不受 base 样式影响。
      const gbox = ghost.querySelector('.modal__box');
      // box 只钉几何：它自己那条入场动画（modal-fade / 各屏 box 入场）必须停掉，
      // 否则 opacity 独立栈会把父级的淡出盖住。
      if (gbox) {
        const bcs = getComputedStyle(gbox);
        gbox.style.transform = bcs.transform === 'none' ? '' : bcs.transform;
        gbox.style.animation = 'none';
        gbox.style.opacity = '1';
      }
      ghost.style.transform = 'none';
      ghost.style.animation = 'none'; // 停掉 .modal-ghost 自带的 modal-fade-out，改由 WAAPI 驱动
      ghost.style.opacity = '1';
      document.body.appendChild(ghost);
      const anim = ghost.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'both' }
      );
      anim.onfinish = () => ghost.remove();
      // 兜底：动画被浏览器挂起（标签页不可见等）时也要清掉，否则会留下一层全屏拦截层。
      setTimeout(() => ghost.remove(), 400);
    };
  }, []);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useLayoutEffect(() => {
    if (!open) return undefined;
    const token = {};
    modalStack.push(token);
    const prevFocus = typeof document !== 'undefined' ? document.activeElement : null;
    const box = boxRef.current;
    // The independent guide can open above SettingsModal (its z-index is higher than --z-modal).
    const topmost = () => modalStack[modalStack.length - 1] === token && !document.querySelector('.guide');
    const available = (el) => !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length > 0
      && getComputedStyle(el).visibility !== 'hidden';
    const tabbable = () => [...box.querySelectorAll('button, [href], input, select, textarea, [tabindex], summary')]
      .filter((el) => el.tabIndex >= 0 && available(el));
    /**
     * Where focus goes when the dialog opens (and when focus escapes it): the first real control, never an explanation
     * button. The ⓘ of a `<SwitchRow>` is the first tabbable element of every settings-style dialog, and a PROGRAMMATIC
     * focus on it is indistinguishable from a keyboard focus — `Tooltip.onFocusIn` therefore showed that row's tip the
     * moment the dialog appeared (需求方 2026-10-17: 「打开 mod 菜单或房主配置都会莫名显示第一项的解释」). The ⓘ stays
     * Tab-reachable; it is only never the INITIAL focus.
     */
    const focusFirst = () => {
      const els = tabbable();
      (els.find((el) => !el.closest('.tt-anchor')) || els[0] || box).focus();
    };
    const onKey = (e) => {
      if (!topmost()) return;
      if (e.key === 'Escape' && closeRef.current) {
        e.stopPropagation();
        closeRef.current();
      } else if (e.key === 'Tab') {
        const els = tabbable();
        const first = els[0] || box, last = els[els.length - 1] || box;
        if (!els.includes(document.activeElement) || document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    const onFocus = (e) => {
      if (topmost() && !box.contains(e.target)) focusFirst();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('focusin', onFocus);
    const autofocus = box.querySelector('[data-autofocus]');
    if (topmost()) {
      if (autofocus && available(autofocus)) autofocus.focus();
      else focusFirst();
    }
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('focusin', onFocus);
      const i = modalStack.indexOf(token);
      if (i >= 0) modalStack.splice(i, 1);
      /* ★ 2026-11-22（第 18 轮·绿框残留）：把焦点还给触发按钮是 ARIA 作者实践指南要求的正确行为
         （关掉对话框后焦点不能丢到 <body>），这一步保留不动。
         但它有一个副作用：浏览器把这个「程序化归还」判定成 :focus-visible，
         于是全站统一的焦点描边（home-overhaul:1296 的 `outline:2px solid var(--ef-signal)!important`，
         --ef-signal 是 #4ED8AF 青绿）就在主页按钮上留下一圈粗绿框 —— 正是用户截图里那个。
         用户看到的是「返回主页后单人模拟区域残留一个明显的绿色焦点框」，且它永远不消失
         （因为焦点一直留在那儿）。这与真键盘用户按 Tab 得到反馈是两件事，不该共用一套视觉。
         做法：归还焦点时打一个一次性标记 data-focus-restored，
         由 CSS（lobby-home.css 末节）对「带这个标记的 :focus-visible」收起描边；
         用户一旦真的按 Tab / 方向键，标记立刻清掉，键盘可见性原样恢复。
         注意：没有全局禁用 :focus-visible，键盘无障碍不受影响。 */
      if (prevFocus && typeof prevFocus.focus === 'function') {
        try {
          prevFocus.setAttribute('data-focus-restored', '');
          const clear = () => {
            prevFocus.removeAttribute('data-focus-restored');
            prevFocus.removeEventListener('keydown', clear, true);
            prevFocus.removeEventListener('blur', clear, true);
          };
          prevFocus.addEventListener('keydown', clear, true);
          prevFocus.addEventListener('blur', clear, true);
        } catch { /* 元素可能已卸载，忽略 */ }
        prevFocus.focus();
      }
    };
  }, [open]);
  if (!open) return null;
  /*
   * ★ 2026-11-28（用户报「Mod 菜单和设置菜单被破坏，位置错位」→ 修完又报「背景怎么全透明了」）：
   *   弹窗必须离开触发它的位置，但**不能挂到 <body>，要挂到最近的 .screen**。
   *
   *   ① 为什么必须离开原位置（错位的根因）：
   *     `public/css/settings-notices.css:50` 有 `.home-top{scale:var(--home-ui-scale,1);…}`。注释写着
   *     「artwork and modal portals are not scaled」，但 `scale` 哪怕等于 1 也不是 `none` ——
   *     按 CSS Transforms 2，非 none 的 transform/scale 会让元素成为**所有 position:fixed 后代的包含块**。
   *     `SettingsButton`（ui/settings.js:702）把 `<SettingsModal>` 与触发按钮并列返回 ⇒ 弹窗成为
   *     `<header class="home-top">`（lobby.js:1082）的子节点 ⇒ `.modal{position:fixed;inset:0}` 只铺到
   *     顶栏的 padding box ⇒ `.settings-veil` 高 **40px**（= 顶栏高），子面板 914px 溢出到 y=-411。
   *     决定性对照：`.home-top` 的 `scale` 设 `none` ⇒ 40 → **914**。
   *
   *   ② 为什么不能挂 <body>（我第一版这么写，造出了第二个 bug）：
   *     `.lobby-screen.lobby-home`（home-overhaul-20261102.css:985）是主题变量 `--ef-panel/--ef-ink/--ef-rule…`
   *     的**唯一真源**。挂到 body 就跳出这个作用域 ⇒ 变量变空 ⇒ 同文件 :1795 的
   *     `.modal__box.settings-modal{background:var(--ef-panel)!important}` 解析成无效值 ⇒ **整个面板透明**；
   *     `--ef-ink` 一起丢，文字与阴影也没了。实测：body 下 `--ef-panel` = 空串、backgroundColor = rgba(0,0,0,0)；
   *     挂回 `.screen` 后 `--ef-panel` = **#FFFFFF**、backgroundColor = **rgb(255,255,255)**。
   *
   *   ③ 为什么 `.screen` 是正确落点：它 `position:absolute` 但 transform/filter/contain/will-change 全干净
   *     （实测无一是非初始值）⇒ **不会**成为 fixed 的包含块，`inset:0` 仍按视口铺满；同时它在
   *     `.lobby-screen.lobby-home` 之内（或就是它本身）⇒ 主题变量照常继承。错位与透明同时解决。
   *
   *   ④ 对照：Mod 菜单（mods.js）不带 veilClass、不依赖 --ef-*，所以挂 body 反而看不出问题 ——
   *     这正是它「正常」而设置/背景替换「透明」的原因，不是它被修好了。
   *
   *   搬移用 ref 回调而非 <${Portal}>：后者依赖 `preactOptions.diffed` 全局钩子，钩子在 useLayoutEffect
   *   里才装、子树此时已渲染完，实测 `.portal-host` 的 children 恒为 **0**，弹窗搬不走。
   */
  const mountVeil = (el) => {
    veilRef.current = el;
    if (!el) return;
    const host = el.closest('.screen') || document.body;
    if (el.parentNode !== host) host.appendChild(el);
  };
  return html`<div ref=${mountVeil} class=${cx('modal', veilClass, leaving && 'is-leaving')} role="presentation"
      onMouseDown=${(e) => { if (closeOnBackdrop && e.target === e.currentTarget && onClose) onClose(); }}>
    <div ref=${boxRef} class=${cx('modal__box', 'brackets', `modal__box--${tone}`, cls, leaving && 'is-leaving')} role="dialog" aria-modal="true" tabindex="-1"
         style=${width ? `width:min(${width}, 94vw)` : undefined}>
      <div class="modal__stripe" aria-hidden="true"></div>
      ${title || micro ? html`<header class="modal__head">
        ${micro ? html`<${MicroLabel}>${micro}<//>` : null}
        ${title ? html`<h2 class="modal__title">${title}</h2>` : null}
      </header>` : null}
      <div class="modal__body">${children}</div>
      ${actions ? html`<footer class="modal__actions">${actions}</footer>` : null}
    </div>
  </div>`;
}

let dialogSeq = 0;
let dialogs = [];
const dialogListeners = new Set();
const emitDialogs = () => { for (const fn of [...dialogListeners]) fn(); };

function openDialog(opts, kind) {
  return new Promise((resolve) => {
    dialogs = [...dialogs, { id: ++dialogSeq, kind, opts: opts || {}, resolve }];
    emitDialogs();
  });
}
function closeDialog(id, result) {
  const d = dialogs.find((x) => x.id === id);
  if (!d) return;
  dialogs = dialogs.filter((x) => x.id !== id);
  emitDialogs();
  try { d.resolve(result); } catch { /* ignore */ }
}

/**
 * Imperative confirm dialog (requires <UiHosts/> or <DialogHost/> mounted).
 * @param {{ title?: string, text?: any, okText?: string, cancelText?: string, tone?: string, danger?: boolean, micro?: string }} opts
 * @returns {Promise<boolean>}
 */
export const confirmDialog = (opts) => openDialog(opts, 'confirm');
/**
 * Imperative alert dialog.
 * @param {{ title?: string, text?: any, okText?: string, tone?: string, micro?: string }} opts
 * @returns {Promise<true>}
 */
export const alertDialog = (opts) => openDialog(opts, 'alert');

/**
 * Dismiss every queued imperative dialog (confirm → false, alert → true) — e.g. the server session was reset and the
 * screen they belonged to is gone.
 */
export function closeAllDialogs() {
  const all = dialogs;
  if (!all.length) return;
  dialogs = [];
  emitDialogs();
  for (const d of all) { try { d.resolve(d.kind !== 'confirm'); } catch { /* ignore */ } }
}

/** Renders queued imperative dialogs (one at a time). */
export function DialogHost() {
  const [, force] = useReducer((c) => c + 1, 0);
  useEffect(() => {
    dialogListeners.add(force);
    return () => dialogListeners.delete(force);
  }, []);
  const d = dialogs[0];
  if (!d) return null;
  const { title = t('确认'), text, okText = t('确认'), cancelText = t('取消'), tone, danger, micro = 'CONFIRMATION' } = d.opts;
  const isConfirm = d.kind === 'confirm';
  // Enter confirms unless a specific button has focus (then the native click decides).
  const onKey = (e) => {
    if (e.key === 'Enter' && e.target?.tagName !== 'BUTTON') { e.preventDefault(); closeDialog(d.id, true); }
  };
  return html`<div onKeyDown=${onKey}>
    <${Modal} key=${d.id} open=${true} title=${title} micro=${micro} tone=${tone || (danger ? 'red' : 'mint')}
      onClose=${() => closeDialog(d.id, isConfirm ? false : true)}
      actions=${html`
        ${isConfirm ? html`<${Button} variant="secondary" onClick=${() => closeDialog(d.id, false)}>${cancelText}<//>` : null}
        <${Button} variant=${danger ? 'danger' : 'primary'} icon="check" data-autofocus onClick=${() => closeDialog(d.id, true)}>${okText}<//>`}>
      ${typeof text === 'string' ? html`<p class="modal__text">${text}</p>` : text}
    <//>
  </div>`;
}

// ---- Tooltip -----------------------------------------------------------------------------------

let tipState = null; // { id, content, aside, rect, placement, tipClass, bounds, avoid }
let tipSeq = 0;
const tipListeners = new Set();
const setTip = (s) => { tipState = s; for (const fn of [...tipListeners]) fn(); };

/** @typedef {{ left: number, top: number, right: number, bottom: number, width: number, height: number }} TipRect */

/**
 * Where the tooltip box goes (TooltipLayer; pure). Without `bounds` / `avoid` (every tooltip but the 特训敌人's): the
 * `placement` side of the anchor, flipped when it leaves the viewport, centred on the anchor and clamped into the
 * viewport (8 px margin) — the rule as it always was. With them (ui/matchEnemies.js): the area is the viewport narrowed
 * to `bounds` (a dialog's box) wherever the box still fits in it; a side is taken only when the box fits there, and only
 * when it covers none of `avoid` (the leader block's text) — else it slides sideways past what it covers while still
 * over the anchor, else the other side is tried; then the same in the whole viewport (out of the dialog rather than
 * over the leader); when no side is clean, the side that fits (or the roomier one) covering the least of `avoid`.
 * @param {TipRect} r the anchor's box
 * @param {{ width: number, height: number }} b the tooltip box's size
 * @param {{ placement?: 'top'|'bottom', vw: number, vh: number, m?: number, bounds?: TipRect|null, avoid?: TipRect[] }} o
 * @returns {{ top: number, left: number, place: 'top'|'bottom' }}
 */
export function placeTooltip(r, b, { placement = 'top', vw, vh, m = 8, bounds = null, avoid = [] }) {
  if (!bounds && !avoid.length) {
    let place = placement;
    let top = place === 'bottom' ? r.bottom + m : r.top - b.height - m;
    if (place === 'top' && top < m) { place = 'bottom'; top = r.bottom + m; }
    if (place === 'bottom' && top + b.height > vh - m) { place = 'top'; top = Math.max(m, r.top - b.height - m); }
    let left = r.left + r.width / 2 - b.width / 2;
    left = Math.max(m, Math.min(vw - b.width - m, left));
    top = Math.max(m, Math.min(vh - b.height - m, top));
    return { top: Math.round(top), left: Math.round(left), place };
  }
  const screen = { left: m, top: m, right: vw - m, bottom: vh - m };
  const area = { ...screen };
  if (bounds) {
    const l = Math.max(area.left, bounds.left + m), rr = Math.min(area.right, bounds.right - m);
    if (rr - l >= b.width) { area.left = l; area.right = rr; }
    const tp = Math.max(area.top, bounds.top + m), bt = Math.min(area.bottom, bounds.bottom - m);
    if (bt - tp >= b.height) { area.top = tp; area.bottom = bt; }
  }
  const hits = (x, y) => avoid.filter((a) => x < a.right && x + b.width > a.left && y < a.bottom && y + b.height > a.top);
  const covered = (x, y) => avoid.reduce((sum, a) => sum
    + Math.max(0, Math.min(x + b.width, a.right) - Math.max(x, a.left)) * Math.max(0, Math.min(y + b.height, a.bottom) - Math.max(y, a.top)), 0);
  const out = (top, left, place) => ({ top: Math.round(top), left: Math.round(left), place });
  const yOf = (place) => (place === 'top' ? r.top - b.height - m : r.bottom + m);
  const fitsIn = (A, place) => yOf(place) >= A.top - 0.5 && yOf(place) + b.height <= A.bottom + 0.5;
  const centreIn = (A) => Math.max(A.left, Math.min(A.right - b.width, r.left + r.width / 2 - b.width / 2));
  const sides = placement === 'bottom' ? ['bottom', 'top'] : ['top', 'bottom'];
  const clean = (A) => {
    for (const place of sides) {
      if (!fitsIn(A, place)) continue;
      const top = yOf(place);
      const x0 = centreIn(A);
      const hit = hits(x0, top);
      if (!hit.length) return out(top, x0, place);
      // past the right edge of what it covers, or before its left edge — still over the anchor
      for (const x of [Math.max(...hit.map((a) => a.right)) + m, Math.min(...hit.map((a) => a.left)) - m - b.width]) {
        if (x < A.left || x + b.width > A.right || x >= r.right || x + b.width <= r.left) continue;
        if (!hits(x, top).length) return out(top, x, place);
      }
    }
    return null;
  };
  const found = clean(area) || (bounds ? clean(screen) : null);
  if (found) return found;
  const open = sides.filter((place) => fitsIn(area, place));
  const tries = open.length ? open : [r.top - area.top >= area.bottom - r.bottom ? 'top' : 'bottom'];
  const x0 = centreIn(area);
  const best = tries.map((place) => ({ place, top: Math.max(area.top, Math.min(area.bottom - b.height, yOf(place))) }))
    .reduce((a, c) => (covered(x0, c.top) < covered(x0, a.top) ? c : a));
  return out(best.top, x0, best.place);
}

/**
 * Hover/focus tooltip around its children. Content renders in <TooltipLayer/> (fixed, viewport-clamped).
 * `aside`: a second section in the same clamped, scrollable box; stacked on narrow screens. `tipClass`: a class on the
 * tooltip box itself (`class` goes on the anchor around the children). Where it points (placeTooltip): by default the
 * whole anchor; `anchor` — a selector of the element inside it the box points at instead (a row's icon); `within` — a
 * selector of an ancestor whose box bounds it too (a dialog); `avoid(anchorEl)` — the elements it must not cover.
 * @param {{ text: any, aside?: any, placement?: 'top'|'bottom', delay?: number, block?: boolean, tap?: boolean, id?: string, class?: string, tipClass?: string,
 *   anchor?: string, within?: string, avoid?: (el: Element) => Iterable<Element>, children?: any }} props
 */
const TOUCH_TIP_MS = 450;

export function Tooltip({ text, aside = null, placement = 'top', delay = 120, block = false, tap = false, id, class: cls, tipClass = null,
  anchor = null, within = null, avoid = null, children }) {
  const ref = useRef(null);
  const idRef = useRef(0);
  const timer = useRef(null);
  const textRef = useRef(text);
  const asideRef = useRef(aside);
  const pressed = useRef(false); // pointer pressed inside: the focus that follows is not a keyboard focus
  textRef.current = text;
  asideRef.current = aside;
  if (!idRef.current) idRef.current = ++tipSeq;
  const show = (wait = delay) => {
    clearTimeout(timer.current);
    if (textRef.current == null || textRef.current === '') return;
    timer.current = setTimeout(() => {
      const el = ref.current;
      const content = textRef.current; // the text of the render current when the delay ends (a click may change it)
      if (!el || !el.isConnected || content == null || content === '') return;
      const at = (anchor && el.querySelector(anchor)) || el;
      const box = within ? el.closest(within) : null;
      let keepOff;
      try { keepOff = avoid ? [...avoid(el)].map((x) => x.getBoundingClientRect()).filter((x) => x.width > 0 && x.height > 0) : []; } catch { keepOff = []; }
      setTip({ id: idRef.current, tipId: id, tap, anchor: el, content, aside: asideRef.current, rect: at.getBoundingClientRect(), placement, tipClass,
        bounds: box ? box.getBoundingClientRect() : null, avoid: keepOff,
        hold: () => clearTimeout(timer.current), hide });
    }, wait);
  };
  const hide = () => {
    clearTimeout(timer.current);
    if (tipState?.id === idRef.current) setTip(null);
  };
  // A click hides the tooltip until the pointer leaves: the focus it gives the button must not bring it back
  // (with the text of the click's closure) over whatever the click opened. Keyboard focus still shows it.
  // Default touch behaviour: a tap never shows it (compatibility mouseenter is ignored); a long press
  // (≥ 450 ms) does. Ordinary tips expire after release; compound lists stay open for scrolling until dismissed.
  const touchAt = useRef(0);
  const longTimer = useRef(null);
  const onPointerDown = (e) => {
    pressed.current = true;
    if (tap) {
      clearTimeout(timer.current);
      if (e.pointerType !== 'mouse') touchAt.current = Date.now();
      return;
    }
    hide();
    clearTimeout(longTimer.current);
    if (e && e.pointerType && e.pointerType !== 'mouse') {
      touchAt.current = Date.now();
      longTimer.current = setTimeout(() => { pressed.current = false; show(); }, TOUCH_TIP_MS);
    }
  };
  const onPointerEnd = (e) => {
    if (tap) { pressed.current = false; return; }
    if (!e || e.pointerType === 'mouse') return;
    touchAt.current = Date.now();
    clearTimeout(longTimer.current);
    if (tipState?.id === idRef.current && !asideRef.current) { clearTimeout(timer.current); timer.current = setTimeout(hide, 1600); }
  };
  const onMouseEnter = () => { if (Date.now() - touchAt.current > 900) show(); };
  const onFocusIn = () => { if (!pressed.current && Date.now() - touchAt.current > 900) show(); };
  const onClick = tap ? (e) => {
    e.stopPropagation();
    pressed.current = false;
    if (tipState?.id === idRef.current) hide();
    else show(0);
  } : undefined;
  const onLeave = () => {
    pressed.current = false;
    if (Date.now() - touchAt.current > 900) {
      if (asideRef.current) { clearTimeout(timer.current); timer.current = setTimeout(hide, 250); }
      else hide();
    }
  };
  useEffect(() => () => { clearTimeout(longTimer.current); hide(); }, []);
  // Keep the visible tooltip's content fresh when `text` changes (and hide it when text goes away).
  useEffect(() => {
    if (tipState?.id !== idRef.current) return;
    if (text == null || text === '') setTip(null);
    else setTip({ ...tipState, content: text, aside: asideRef.current });
  }, [text, aside]);
  return html`<span ref=${ref} class=${cx('tt-anchor', block && 'tt-anchor--block', cls)}
      onMouseEnter=${onMouseEnter} onMouseLeave=${onLeave} onFocusIn=${onFocusIn} onFocusOut=${onLeave} onPointerDown=${onPointerDown}
      onPointerUp=${onPointerEnd} onPointerCancel=${onPointerEnd} onClick=${onClick} onContextMenu=${(e) => { if (Date.now() - touchAt.current < 900) e.preventDefault(); }}>
    ${children}
  </span>`;
}

/** Renders the active tooltip. Mount once (UiHosts does). */
export function TooltipLayer() {
  const [, force] = useReducer((c) => c + 1, 0);
  const boxRef = useRef(null);
  const [pos, setPos] = useState(null);
  useEffect(() => {
    tipListeners.add(force);
    const outside = (e) => {
      if ((tipState?.aside || tipState?.tap) && !e.target?.closest?.('.tooltip')
          && !(tipState.tap && tipState.anchor.contains(e.target))) tipState.hide?.();
    };
    const escape = (e) => {
      if (e.key !== 'Escape') return;
      if (tipState?.tap) { e.preventDefault(); e.stopPropagation(); }
      tipState?.hide?.();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    window.addEventListener('resize', force);
    return () => { tipListeners.delete(force); document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); window.removeEventListener('resize', force); };
  }, []);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!tipState || !el) { if (pos) setPos(null); return; }
    const b = el.getBoundingClientRect();
    const next = { ...placeTooltip(tipState.rect, b, { placement: tipState.placement, vw: window.innerWidth, vh: window.innerHeight,
      bounds: tipState.bounds, avoid: tipState.avoid || [] }), id: tipState.id };
    if (!pos || pos.top !== next.top || pos.left !== next.left || pos.id !== next.id || pos.place !== next.place) setPos(next);
  });
  if (!tipState) return null;
  const ready = pos && pos.id === tipState.id;
  const hasAside = tipState.aside != null && tipState.aside !== '';
  const off = 'top:-9999px;left:-9999px';
  return html`<div ref=${boxRef} id=${tipState.tipId} class=${cx('tooltip', tipState.tipClass, hasAside && 'tooltip--compound', ready && 'is-shown', ready && `tooltip--${pos.place}`)} role="tooltip"
    tabIndex=${hasAside ? 0 : undefined} onMouseEnter=${() => tipState?.hold?.()} onMouseLeave=${() => tipState?.hide?.()}
    onFocusIn=${() => tipState?.hold?.()} onPointerDown=${() => tipState?.hold?.()}
    onFocusOut=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) tipState?.hide?.(); }}
    style=${ready ? `top:${pos.top}px;left:${pos.left}px` : off}>
    ${hasAside ? html`<div class="tooltip__main">${tipState.content}</div><div class="tooltip--aside">${tipState.aside}</div>` : tipState.content}
  </div>`;
}

// ---- SwitchRow ---------------------------------------------------------------------------------

/**
 * One switch row of a settings-style menu: the feature's NAME on the left, a pill switch on the RIGHT, and an ⓘ after
 * the name whose one-line explanation shows on hover (desktop) or long-press (touch) — never on a plain tap.
 *
 * The owner's 图二 (2026-10-13): 「将开关和标题分开显示，让开关状态更显眼、易懂」, applied to BOTH menus that look like
 * this — the 模式界面's Mod submenu (ui/mods.js) and 房主配置 (screens/room.js). They used to share a third shape
 * (`dpick__opt`: a rectangular button whose check icon went 25 % → 100 % opacity, with the explanation printed under
 * it) which is exactly the 「开关状态不明显」 the owner reported. One component, two call sites, so they cannot drift.
 *
 * The whole row is NOT the button: the name is plain text, so a tap or a text selection on the label flips nothing,
 * and the switch keeps a real hit area (44×24 CSS px minimum, held with max() so a phone's smaller `--t` cannot shrink
 * it — on touch the ⓘ is the only way to read the tip, so it holds ≥ 24 px too).
 *
 * @param {{
 *   label: string, tip: string, on: boolean, onChange?: (v: boolean) => void, disabled?: boolean,
 *   testid?: string, infoTestid?: string,
 * }} props
 *   `onChange` absent (or `disabled`) → the row is read-only: the switch is disabled and the ⓘ still explains, which is
 *   what a non-host sees in 房主配置 (the server refuses the write there anyway).
 */
export function SwitchRow({ label, tip, on, onChange, disabled = false, testid, infoTestid }) {
  const editable = typeof onChange === 'function' && !disabled;
  return html`<div class="swrow">
    <div class="swrow__head">
      <span class="swrow__label">${label}</span>
      <${Tooltip} text=${tip}>
        <button type="button" class="swrow__info" data-testid=${infoTestid}
            aria-label=${t('长按或悬停查看说明')} onClick=${(e) => e.preventDefault()}>
          <${Icon} name="info" />
        </button>
      <//>
      <button type="button" class=${`sw${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'}
          data-testid=${testid} disabled=${!editable}
          aria-label=${label} onClick=${() => editable && onChange(!on)}>
        <span class="sw__knob" aria-hidden="true"></span>
      </button>
    </div>
  </div>`;
}

// ---- ProgressBar, Tabs, Spinner ----------------------------------------------------------------

/**
 * Progress bar.
 * @param {{ value: number, max?: number, tone?: 'mint'|'gold'|'amber'|'orange'|'red'|'ice', segments?: number,
 *   label?: any, showValue?: boolean, size?: 'sm'|'md'|'lg', class?: string }} props
 */
export function ProgressBar({ value, max = 100, tone = 'mint', segments = 0, label, showValue = false, size = 'md', class: cls }) {
  const m = Number.isFinite(max) && max > 0 ? max : 100;
  const v = Number.isFinite(value) ? Math.max(0, Math.min(m, value)) : 0;
  const pct = (v / m) * 100;
  return html`<div class=${cx('pbar', `pbar--${tone}`, `pbar--${size}`, cls)}>
    ${label != null || showValue ? html`<div class="pbar__meta">
      <span class="pbar__label">${label}</span>
      ${showValue ? html`<span class="pbar__value">${Math.round(v)}<small>/${Math.round(m)}</small></span>` : null}
    </div>` : null}
    <div class="pbar__track" role="progressbar" aria-valuemin="0" aria-valuemax=${m} aria-valuenow=${v}
         style=${segments > 1 ? `--segs:${segments}` : undefined}>
      <div class="pbar__fill" style=${`width:${pct}%`}></div>
      ${segments > 1 ? html`<div class="pbar__segs"></div>` : null}
    </div>
  </div>`;
}

/**
 * Tabs (controlled).
 * @param {{ items: {id: string, label: any, badge?: any, disabled?: boolean}[], value: string,
 *   onChange: (id: string) => void, size?: 'sm'|'md', class?: string }} props
 */
export function Tabs({ items = [], value, onChange, size = 'md', class: cls }) {
  const onKey = (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const enabled = items.filter((i) => !i.disabled);
    const idx = enabled.findIndex((i) => i.id === value);
    if (idx < 0 || enabled.length === 0) return;
    const next = enabled[(idx + (e.key === 'ArrowRight' ? 1 : enabled.length - 1)) % enabled.length];
    onChange?.(next.id);
    e.preventDefault();
  };
  return html`<div class=${cx('tabs', `tabs--${size}`, cls)} role="tablist" onKeyDown=${onKey}>
    ${items.map((it) => html`<button key=${it.id} type="button" role="tab" aria-selected=${it.id === value ? 'true' : 'false'}
        tabIndex=${it.id === value ? 0 : -1} disabled=${it.disabled}
        class=${cx('tabs__tab', it.id === value && 'is-active')} onClick=${() => !it.disabled && onChange?.(it.id)}>
      <span>${it.label}</span>
      ${it.badge != null ? html`<span class="tabs__badge">${it.badge}</span>` : null}
    </button>`)}
  </div>`;
}

/**
 * Loading spinner (rotating hexagon).
 * @param {{ size?: 'sm'|'md'|'lg', label?: any, tone?: string, class?: string }} props
 */
export function Spinner({ size = 'md', label, tone = 'mint', class: cls }) {
  return html`<span class=${cx('spinner', `spinner--${size}`, `spinner--${tone}`, cls)} role="status">
    <svg viewBox="0 0 50 50" aria-hidden="true">
      <polygon class="spinner__track" points="25,3 44,14 44,36 25,47 6,36 6,14" />
      <polygon class="spinner__arc" points="25,3 44,14 44,36 25,47 6,36 6,14" />
    </svg>
    ${label ? html`<span class="spinner__label">${label}</span>` : html`<span class="sr-only">${t('加载中')}</span>`}
  </span>`;
}

// ---- Avatar frame ------------------------------------------------------------------------------

const SEAT_HUES = [162, 196, 38, 280];
/**
 * Square avatar frame with bracket corners. Falls back to a glyph (first letter / robot).
 * @param {{ name?: string, src?: string, size?: 'sm'|'md'|'lg'|'xl', seat?: number, host?: boolean, bot?: boolean,
 *   self?: boolean, ready?: boolean, offline?: boolean, dead?: boolean, empty?: boolean, class?: string }} props
 */
export function AvatarFrame({ name = '', src, size = 'md', seat = 0, host, bot, self, ready, offline, dead, empty, class: cls }) {
  const [badSrc, setBadSrc] = useState(null);
  const imgOk = !!src && badSrc !== src;
  const hue = SEAT_HUES[((seat | 0) % 4 + 4) % 4];
  const glyph = [...(name || '').trim()][0] || '?';
  return html`<div class=${cx('avatar', `avatar--${size}`, 'brackets', host && 'is-host', bot && 'is-bot', self && 'is-self',
      ready && 'is-ready', offline && 'is-offline', dead && 'is-dead', empty && 'is-empty', cls)} style=${`--seat-hue:${hue}`}>
    <div class="avatar__img">
      ${empty ? html`<${Icon} name="plus" class="avatar__empty" />`
        : imgOk ? html`<img src=${src} alt="" draggable=${false} onError=${() => setBadSrc(src)} />`
        : bot ? html`<${Icon} name="robot" class="avatar__bot" />`
        : html`<span class="avatar__glyph">${glyph}</span>`}
    </div>
    ${host ? html`<span class="avatar__badge avatar__badge--host" title=${t('创建者')}><${Icon} name="crown" /></span>` : null}
    ${self ? html`<span class="avatar__badge avatar__badge--self" title=${t('你')}><${Icon} name="user" /></span>` : null}
    ${bot && !empty ? html`<span class="avatar__tag">AI</span>` : null}
  </div>`;
}

// ---- PhaseBanner -------------------------------------------------------------------------------

/**
 * Chevron phase banner (full-width strip that wipes in horizontally).
 * @param {{ title: any, sub?: any, micro?: string, tone?: 'mint'|'orange'|'red'|'gold'|'ice', mode?: 'overlay'|'inline',
 *   duration?: number, onDone?: Function, class?: string }} props
 *   mode 'overlay' = fixed over the screen; duration (ms) > 0 auto-hides then calls onDone. Re-key to replay.
 */
export function PhaseBanner({ title, sub, micro, tone = 'mint', mode = 'inline', duration = 0, onDone, class: cls }) {
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!(duration > 0)) return undefined;
    const t1 = setTimeout(() => setLeaving(true), duration);
    const t2 = setTimeout(() => { setGone(true); onDone?.(); }, duration + 260);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [duration]);
  if (gone) return null;
  return html`<div class=${cx('pbanner', `pbanner--${tone}`, `pbanner--${mode}`, leaving && 'is-leaving', cls)} role="status" aria-live="polite">
    <div class="pbanner__band">
      <${Chevrons} count=${4} tone=${tone} class="pbanner__chev pbanner__chev--l" />
      <div class="pbanner__text">
        ${micro ? html`<span class="pbanner__micro">${micro}</span>` : null}
        <span class="pbanner__title">${title}</span>
        ${sub ? html`<span class="pbanner__sub">${sub}</span>` : null}
      </div>
      <${Chevrons} count=${4} tone=${tone} dir="left" class="pbanner__chev pbanner__chev--r" />
    </div>
  </div>`;
}

/**
 * The round's result box (the official round result dialog, shown at settlement; GitHub #235, PR #112 by @Convey123):
 * a centred framed plate — tone-coloured frame and corner ticks, chevrons either side of the title — that opens, holds
 * `duration` ms and closes by itself. Purely presentational: ui/gameLogic/phases.js (roundResultBox / uniteResultBox /
 * battleResultBox) picks the words, screens/game.js the moment (SETTLE). `pointer-events: none`: it never takes a click.
 * @param {{ title: any, sub?: any, micro?: string, tone?: 'mint'|'orange'|'red', duration?: number, onDone?: Function }} props
 *   duration (ms) > 0 auto-hides then calls onDone. Re-key to replay.
 */
export function ResultDialog({ title, sub, micro, tone = 'mint', duration = 2800, onDone }) {
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!(duration > 0)) return undefined;
    const t1 = setTimeout(() => setLeaving(true), duration);
    const t2 = setTimeout(() => { setGone(true); onDone?.(); }, duration + 300);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [duration]);
  if (gone) return null;
  return html`<div class=${cx('rdialog', `rdialog--${tone}`, leaving && 'is-leaving')} role="status" aria-live="polite">
    <div class="rdialog__box">
      <span class="rdialog__tick rdialog__tick--tl"></span><span class="rdialog__tick rdialog__tick--tr"></span>
      <span class="rdialog__tick rdialog__tick--bl"></span><span class="rdialog__tick rdialog__tick--br"></span>
      ${micro ? html`<span class="rdialog__micro">${micro}</span>` : null}
      <div class="rdialog__row">
        <${Chevrons} count=${3} tone=${tone} class="rdialog__chev" />
        <span class="rdialog__bot" aria-hidden="true"><i class="rdialog__boteye"></i></span>
        <span class="rdialog__title">${title}</span>
        <${Chevrons} count=${3} tone=${tone} dir="left" class="rdialog__chev" />
      </div>
      ${sub ? html`<span class="rdialog__sub">${sub}</span>` : null}
    </div>
  </div>`;
}

// ---- domain helpers ----------------------------------------------------------------------------

/**
 * Stable 4-digit "博士 #1234" tag for a player id (FNV-1a hash; ids themselves are opaque strings).
 * @param {any} id
 * @returns {string}
 */
export function doctorNo(id) {
  let h = 2166136261;
  for (const ch of String(id ?? '')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return String(h % 10000).padStart(4, '0');
}

/**
 * Latency pill ("58ms"), coloured by research 06 §3.4 tiers (<60 mint, <200 amber, else red).
 * @param {{ ms?: number|null, online?: boolean, class?: string }} props
 */
export function PingPill({ ms, online = true, class: cls }) {
  const ok = online && Number.isFinite(ms);
  const tier = !ok ? 'off' : ms < 60 ? 'low' : ms < 200 ? 'medium' : 'high';
  // 需求方 2026-11-16：延迟要和其他顶部按钮同一套视觉语言，不再是独立胶囊。
  // 结构刻意与 .home-tool / .btn 对齐（同一高度、同一 1px 边、同一圆角与字号），
  // 只有图标+数字保留功能语义。层级颜色仍然只在图标上体现，不改变整体中性配色。
  return html`<span class=${cx('ping', `ping--${tier}`, cls)} title=${ok ? t('当前延迟 {ms}ms', { ms }) : t('未连接')}>
    <${Icon} name=${ok ? 'signal' : 'wifiOff'} class="ping__icon" />
    <span class="ping__value">${ok ? Math.min(9999, Math.round(ms)) : '--'}</span><span class="ping__unit">ms</span>
  </span>`;
}

/**
 * Official difficulty glyph (data/assets.json `ui['modeIcon/mode_<difficulty>_icon']`: rook, rook +
 * swords, castle + swords, castle + warning) — the SVG rook while assets are missing or fail to load.
 * Rendered with class "icon" so it sizes like an <Icon/>.
 * @param {{ difficulty: string, class?: string }} props
 */
export function DifficultyIcon({ difficulty, class: cls }) {
  useData('assets');
  const [badSrc, setBadSrc] = useState(null);
  const ui = DIFFICULTY_NAMES[difficulty] ? data.get('assets')?.ui : null;
  const src = ui && typeof ui === 'object' ? ui[`modeIcon/mode_${String(difficulty).toLowerCase()}_icon`] : null;
  if (typeof src === 'string' && src && badSrc !== src) {
    return html`<img class=${cx('icon', 'dicon', cls)} src=${src} alt="" draggable=${false} onError=${() => setBadSrc(src)} />`;
  }
  return html`<${Icon} name="rook" class=${cls} />`;
}

/**
 * Difficulty tag: coloured glyph + name (标准/险境/绝境/终极模拟).
 * @param {{ difficulty: string, size?: 'sm'|'md'|'lg', class?: string, code?: string }} props
 */
export function DifficultyTag({ difficulty, size = 'md', class: cls, code }) {
  const name = DIFFICULTY_NAMES[difficulty] ? t(DIFFICULTY_NAMES[difficulty]) : difficulty || '—';
  const color = DIFFICULTY_COLORS[difficulty] || 'var(--text-lo)';
  return html`<span class=${cx('dtag', `dtag--${size}`, cls)} style=${`--d-color:${color}`}>
    <${DifficultyIcon} difficulty=${difficulty} class="dtag__icon" />
    <span class="dtag__name">${name}</span>
    ${code ? html`<span class="dtag__code">${code}</span>` : null}
  </span>`;
}

let measureCanvas = null;

/**
 * Whether `text` fits an input's inner width in the input's own ::placeholder font (TextField `placeholderShort`); the
 * letter spacing is added per character, as a canvas measures without it. Where the pseudo-element's style cannot be
 * read the input's own font stands in; where nothing can be measured, it fits (the whole placeholder stays).
 * @param {HTMLInputElement} input
 * @param {string} text
 */
export function placeholderFits(input, text) {
  try {
    let st = null;
    try { st = getComputedStyle(input, '::placeholder'); } catch { st = null; }
    if (!st?.fontSize) st = getComputedStyle(input);
    measureCanvas ||= document.createElement('canvas');
    const ctx = measureCanvas.getContext('2d');
    if (!ctx) return true;
    ctx.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`;
    const width = ctx.measureText(text).width + (parseFloat(st.letterSpacing) || 0) * [...text].length;
    const cs = getComputedStyle(input);
    return width <= input.clientWidth - parseFloat(cs.paddingLeft || '0') - parseFloat(cs.paddingRight || '0');
  } catch { return true; }
}

/**
 * Bracketed text input. `ariaLabel` names a field without a visible label; `modalFocus` marks the input as the one a
 * surrounding `Modal` focuses when it opens (`data-autofocus`); `placeholderShort` stands in for `placeholder` while the
 * whole one does not fit the field (placeholderFits — checked as the field resizes, e.g. a window or 文字大小 change
 * that moves a neighbour, and as web fonts arrive).
 * @param {{ label?: any, micro?: string, value: string, onInput: (v: string) => void, onEnter?: Function,
 *   placeholder?: string, placeholderShort?: string, maxLength?: number, transform?: (v: string) => string, autoFocus?: boolean,
 *   disabled?: boolean, size?: 'md'|'lg'|'code'|string, icon?: string, class?: string, inputRef?: any, name?: string,
 *   ariaLabel?: string, modalFocus?: boolean }} props
 */
export function TextField({ label, micro, value, onInput, onEnter, placeholder, placeholderShort, maxLength, transform, autoFocus, disabled, size = 'md', icon, class: cls, inputRef, name, hint, invalid, ariaLabel, modalFocus = false }) {
  const localRef = useRef(null);
  const ref = inputRef || localRef;
  const composing = useRef(false);
  useEffect(() => {
    if (autoFocus) setTimeout(() => ref.current?.focus(), 60);
  }, []);
  const [phShort, setPhShort] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!placeholderShort || !placeholder || !el) { setPhShort(false); return undefined; }
    let live = true;
    const check = () => { if (live) setPhShort(!placeholderFits(el, placeholder)); };
    check();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    const fonts = globalThis.document?.fonts;
    fonts?.addEventListener?.('loadingdone', check);
    return () => { live = false; ro?.disconnect(); fonts?.removeEventListener?.('loadingdone', check); };
  }, [placeholder, placeholderShort]);
  const handle = (e) => {
    let v = e.currentTarget.value;
    if (!composing.current && transform) {
      const t = transform(v);
      if (t !== v) { v = t; e.currentTarget.value = t; }
    }
    onInput?.(v);
  };
  const id = useMemo(() => `tf-${Math.random().toString(36).slice(2, 8)}`, []);
  return html`<label class=${cx('field', `field--${size}`, disabled && 'is-disabled', invalid && 'is-invalid', cls)} for=${id}>
    ${label || micro ? html`<span class="field__label">${label}${micro ? html`<span class="micro">${micro}</span>` : null}</span>` : null}
    <span class="field__box brackets">
      ${icon ? html`<${Icon} name=${icon} class="field__icon" />` : null}
      <input id=${id} ref=${ref} class="field__input" name=${name} value=${value} placeholder=${phShort && placeholderShort ? placeholderShort : placeholder}
        maxLength=${maxLength} disabled=${disabled} autocomplete="off" spellcheck=${false}
        aria-label=${ariaLabel} data-autofocus=${modalFocus ? '' : undefined}
        onInput=${handle}
        oncompositionstart=${() => { composing.current = true; }}
        oncompositionend=${(e) => { composing.current = false; handle(e); }}
        onKeyDown=${(e) => { if (e.key === 'Enter' && !e.isComposing && !composing.current) onEnter?.(e); }} />
    </span>
    ${hint ? html`<span class="field__hint">${hint}</span>` : null}
  </label>`;
}

/** Global overlay hosts for imperative dialogs and tooltips. Mount once near the root. */
export function UiHosts() {
  return html`<${Fragment}><${DialogHost} /><${TooltipLayer} /><//>`;
}

// ---- number stepper ------------------------------------------------------------------------------

/**
 * − [值] + —— 设置里每一个滑块旁边的数值控制。
 *
 * 需求方 2026-11-16：凡是滑块都要有减号、可编辑数值框和加号，且三者与滑块双向同步。这里做成一个**原语**，
 * 而不是在每行各写一遍 —— 一行写错就会出现「有的有加减、有的没有」。
 *
 * ★ 「加减 1」的含义是**该设置项自己的有效步进**（step），不是字面量 1：音量是 5 %，助理大小是 0.05，
 *   界面大小是 5。调用方把自己的 min/max/step 传进来，原语只负责夹取(clam)和精度对齐 —— 这样支持小数的设置
 *   不会被压成整数。
 *
 * 精度用**定点十进制**处理（乘 10^decimals 再取整），不走二进制浮点：0.1 累加 10 次必须正好是 1，
 * 否则 3 次点击之后数值框会显示 0.30000000000000004。
 *
 * 输入框：Enter 或失焦时应用；非法输入（空、非数字）恢复显示值、不改状态；超范围夹到 min/max。
 * 未提交时显示当前值，提交后显示存储值 —— 输入过程中不回写，避免打字被格式化打断。
 *
 * @param {{
 *   value: number, min: number, max: number, step: number,
 *   onCommit: (v: number) => void,
 *   decimals?: number, unit?: string, disabled?: boolean,
 *   label?: string, testId?: string, class?: string,
 * }} props
 */
export function NumberStepper({ value, min, max, step, onCommit, decimals = 0, unit = '', disabled = false, label = '', testId, class: cls }) {
  const [draft, setDraft] = useState(null);
  const inputRef = useRef(null);
  const scale = 10 ** decimals;
  const round = (n) => Math.round(n * scale) / scale;
  const clamp = (n) => Math.min(max, Math.max(min, round(n)));
  const show = draft !== null ? draft : round(value).toFixed(decimals);
  // 兜底把输入框的 DOM 值同步回显示值。
  // 为什么不能只靠 setDraft(null)：输入 abc 时 draft 由 'abc' 变 null 会重渲染，但受控 input 的 value
  // 与上次渲染值相同时浏览器不重写 DOM，字符就留在框里。直接写 DOM 绕过批处理时序。
  const syncDom = (text) => { if (inputRef.current) inputRef.current.value = text; };
  const commit = (raw) => {
    setDraft(null);  // 无论合法与否都先清掉草稿：非法输入必须退回显示存储值
    const n = Number(String(raw).trim());
    if (!Number.isFinite(n)) { syncDom(round(value).toFixed(decimals)); return; }  // 非法字符：配置不动
    const next = clamp(n);
    if (next !== round(value)) onCommit(next);
    else syncDom(round(value).toFixed(decimals));  // 被夹回原值时也让框里显示规范值
  };
  const nudge = (dir) => {
    const next = clamp(value + dir * step);
    if (next !== round(value)) onCommit(next);
  };
  const atMin = round(value) <= round(min);
  const atMax = round(value) >= round(max);
  return html`<span class=${cx('set-stepper', cls)}>
    <button type="button" class="set-stepper__btn" aria-label=${label ? `${label} ${t('减少')}` : t('减少')}
      disabled=${disabled || atMin} onClick=${() => nudge(-1)}>−</button>
    <input ref=${inputRef} class="set-stepper__input num" type="text" inputmode="decimal" autocomplete="off"
      value=${show} disabled=${disabled} aria-label=${label || undefined} data-testid=${testId}
      onInput=${(e) => setDraft(e.currentTarget.value)}
      onKeyDown=${(e) => { if (e.key === 'Enter') { commit(e.currentTarget.value); e.currentTarget.blur(); } else if (e.key === 'Escape') { setDraft(null); e.currentTarget.blur(); } }}
      onFocus=${(e) => e.currentTarget.select()}
      onBlur=${(e) => commit(e.currentTarget.value)} />
    ${unit ? html`<span class="set-stepper__unit">${unit}</span>` : null}
    <button type="button" class="set-stepper__btn" aria-label=${label ? `${label} ${t('增加')}` : t('增加')}
      disabled=${disabled || atMax} onClick=${() => nudge(1)}>+</button>
  </span>`;
}