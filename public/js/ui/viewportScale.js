// 全项目 UI 等比窗口缩放引擎：
// 以全屏浏览器（1920×916）为设计基准，通过逻辑桌面舞台（html zoom + 显式逻辑宽高）
// 与运行时 CSSOM 虚拟视口（@media 按逻辑舞台求值 + vw/vh 映射为逻辑变量），
// 让任意窗口尺寸保持一致的桌面布局，并提供统一的逻辑坐标系换算 API。

export const REF_W = 1920;
export const REF_H = 916;
export const MIN_ASPECT = 1.6;   // 16:10（最大逻辑高 1200px）
export const MAX_ASPECT = 2.45;  // 覆盖 21:9 及 954×397（2.403）
export const MIN_SCALE = 0.15;

const VIEWPORT_UNIT_RE = /(-?\d*\.?\d+)(dvh|svh|lvh|dvw|svw|lvw|vw|vh)\b/gi;
const DIM_MEDIA_HINT_RE = /\b(width|height|aspect-ratio|orientation)\b/i;
const TRAD_FEATURE_RE = /^\(\s*(min-|max-)?(width|height|aspect-ratio|orientation)\s*:\s*([^)]+)\)$/i;
const RANGE_RIGHT_RE = /^\(\s*(width|height|aspect-ratio)\s*(<=|>=|<|>|=)\s*([^)]+)\)$/i;
const RANGE_LEFT_RE = /^\(\s*([^<>=:()]+?)\s*(<=|>=|<|>|=)\s*(width|height|aspect-ratio)\s*\)$/i;
const RANGE_BETWEEN_RE = /^\(\s*([^<>=:()]+?)\s*(<=|>=|<|>)\s*(width|height|aspect-ratio)\s*(<=|>=|<|>)\s*([^)]+)\)$/i;

/** @typedef {{ scale: number, stageW: number, stageH: number, offsetX: number, offsetY: number, letterboxed: boolean }} ViewportStage */
/** @typedef {ViewportStage & { active: boolean }} ViewportStageState */

/** @type {ViewportStageState} */
let currentStage = {
  scale: 1,
  stageW: REF_W,
  stageH: REF_H,
  offsetX: 0,
  offsetY: 0,
  letterboxed: false,
  active: false,
};

/** @type {WeakSet<CSSStyleSheet>} */
let scannedSheets = new WeakSet();
/** @type {WeakSet<CSSMediaRule>} */
let indexedMediaRules = new WeakSet();
/** @type {Array<{ rule: CSSMediaRule, orig: string }>} */
let mediaEntries = [];
/** @type {Set<(stage: ViewportStageState) => void>} */
const listeners = new Set();

let installedWin = null;
let uninstallFn = null;
let syncing = false;

/**
 * 根据物理视口尺寸计算逻辑桌面舞台与缩放参数（纯函数）。
 * @param {number} vw
 * @param {number} vh
 * @returns {ViewportStage}
 */
export function computeViewportStage(vw, vh) {
  if (!Number.isFinite(vw) || !Number.isFinite(vh) || vw <= 0 || vh <= 0) {
    return { scale: 1, stageW: REF_W, stageH: REF_H, offsetX: 0, offsetY: 0, letterboxed: false };
  }
  const aspect = vw / vh;
  if (aspect >= MIN_ASPECT && aspect <= MAX_ASPECT) {
    const rawScale = Math.min(vw / REF_W, vh / REF_H);
    const scale = Math.max(MIN_SCALE, rawScale);
    if (Math.abs(scale - 1) < 1e-4) {
      return { scale: 1, stageW: vw, stageH: vh, offsetX: 0, offsetY: 0, letterboxed: false };
    }
    return {
      scale,
      stageW: vw / scale,
      stageH: vh / scale,
      offsetX: 0,
      offsetY: 0,
      letterboxed: false,
    };
  }
  if (aspect < MIN_ASPECT) {
    const stageW = REF_W;
    const stageH = Math.round(REF_W / MIN_ASPECT);
    const scale = Math.max(MIN_SCALE, Math.min(vw / stageW, vh / stageH));
    return {
      scale,
      stageW,
      stageH,
      offsetX: Math.max(0, (vw - stageW * scale) / 2),
      offsetY: Math.max(0, (vh - stageH * scale) / 2),
      letterboxed: true,
    };
  }
  const stageH = REF_H;
  const stageW = Math.round(REF_H * MAX_ASPECT);
  const scale = Math.max(MIN_SCALE, Math.min(vw / stageW, vh / stageH));
  return {
    scale,
    stageW,
    stageH,
    offsetX: Math.max(0, (vw - stageW * scale) / 2),
    offsetY: Math.max(0, (vh - stageH * scale) / 2),
    letterboxed: true,
  };
}

/** @param {string} raw */
function parseCssLengthPx(raw) {
  const m = raw.trim().toLowerCase().match(/^(-?\d*\.?\d+)(px|em|rem)?$/);
  if (!m) return NaN;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return NaN;
  const unit = m[2] || 'px';
  if (unit === 'px') return n;
  // CSS 媒体查询规范中 em/rem 始终以浏览器初始字号 16px 为基准
  return n * 16;
}

/** @param {string} raw */
function parseAspectRatio(raw) {
  const s = raw.trim();
  if (s.includes('/')) {
    const [a, b] = s.split('/').map((x) => Number(x.trim()));
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return NaN;
    return a / b;
  }
  const v = Number(s);
  return Number.isFinite(v) && v > 0 ? v : NaN;
}

/** @param {number} lhs @param {string} op @param {number} rhs @param {number} eps */
function compareOp(lhs, op, rhs, eps) {
  if (op === '<=') return lhs <= rhs + eps;
  if (op === '>=') return lhs >= rhs - eps;
  if (op === '<') return lhs < rhs - eps;
  if (op === '>') return lhs > rhs + eps;
  return Math.abs(lhs - rhs) <= eps;
}

/**
 * 评估单个括号内的媒体特征；非尺寸类返回 null。
 * @param {string} token
 * @param {number} W
 * @param {number} H
 * @returns {boolean | null}
 */
function evalMediaFeature(token, W, H) {
  const t = token.trim();
  let m = t.match(TRAD_FEATURE_RE);
  if (m) {
    const prefix = (m[1] || '').toLowerCase();
    const prop = m[2].toLowerCase();
    const val = m[3].trim().toLowerCase();
    if (prop === 'orientation') {
      if (val === 'portrait') return H > W;
      if (val === 'landscape') return W >= H;
      return null;
    }
    if (prop === 'aspect-ratio') {
      const target = parseAspectRatio(val);
      if (!Number.isFinite(target)) return null;
      const cur = W / H;
      if (prefix === 'min-') return cur >= target - 1e-6;
      if (prefix === 'max-') return cur <= target + 1e-6;
      return Math.abs(cur - target) < 1e-4;
    }
    const px = parseCssLengthPx(val);
    if (!Number.isFinite(px)) return null;
    const cur = prop === 'width' ? W : H;
    if (prefix === 'min-') return cur >= px - 1e-3;
    if (prefix === 'max-') return cur <= px + 1e-3;
    return Math.abs(cur - px) < 0.5;
  }

  m = t.match(RANGE_BETWEEN_RE);
  if (m) {
    const prop = m[3].toLowerCase();
    const isAspect = prop === 'aspect-ratio';
    const lo = isAspect ? parseAspectRatio(m[1]) : parseCssLengthPx(m[1]);
    const hi = isAspect ? parseAspectRatio(m[5]) : parseCssLengthPx(m[5]);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    const cur = isAspect ? W / H : (prop === 'width' ? W : H);
    const eps = isAspect ? 1e-6 : 1e-3;
    return compareOp(lo, m[2], cur, eps) && compareOp(cur, m[4], hi, eps);
  }

  m = t.match(RANGE_RIGHT_RE);
  if (m) {
    const prop = m[1].toLowerCase();
    const isAspect = prop === 'aspect-ratio';
    const rhs = isAspect ? parseAspectRatio(m[3]) : parseCssLengthPx(m[3]);
    if (!Number.isFinite(rhs)) return null;
    const cur = isAspect ? W / H : (prop === 'width' ? W : H);
    return compareOp(cur, m[2], rhs, isAspect ? 1e-6 : 1e-3);
  }

  m = t.match(RANGE_LEFT_RE);
  if (m) {
    const prop = m[3].toLowerCase();
    const isAspect = prop === 'aspect-ratio';
    const lhs = isAspect ? parseAspectRatio(m[1]) : parseCssLengthPx(m[1]);
    if (!Number.isFinite(lhs)) return null;
    const cur = isAspect ? W / H : (prop === 'width' ? W : H);
    return compareOp(lhs, m[2], cur, isAspect ? 1e-6 : 1e-3);
  }

  return null;
}

/** @param {string} str */
function splitTopLevelCommas(str) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (ch === ',' && depth === 0) {
      out.push(str.slice(start, i));
      start = i + 1;
    }
  }
  out.push(str.slice(start));
  return out;
}

/** @param {string} branch */
function splitTopLevelAnd(branch) {
  const out = [];
  let depth = 0;
  let start = 0;
  const s = branch.trim();
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '(') depth++;
    else if (ch === ')' && depth > 0) depth--;
    else if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n')) {
      const rest = s.slice(i);
      const m = rest.match(/^\s+and(?=\s|\()/i);
      if (m) {
        out.push(s.slice(start, i).trim());
        i += m[0].length - 1;
        start = i + 1;
      }
    }
  }
  const tail = s.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

/**
 * 将原始 @media 查询列表按逻辑舞台尺寸 (stageW, stageH) 求值重写。
 * 保留非尺寸条件（如 prefers-reduced-motion / pointer / hover / print）。
 * @param {string} orig
 * @param {number} stageW
 * @param {number} stageH
 * @returns {string}
 */
export function evalMediaQueryForStage(orig, stageW, stageH) {
  if (!orig || !DIM_MEDIA_HINT_RE.test(orig)) return orig;
  const parts = splitTopLevelCommas(orig);
  const kept = [];
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;
    if (/^(only\s+)?print\b/i.test(part)) {
      kept.push(part);
      continue;
    }
    const negated = /^not\s+/i.test(part);
    const body = negated ? part.replace(/^not\s+/i, '').trim() : part;
    const tokens = splitTopLevelAnd(body);
    let hasDim = false;
    let dimAllTrue = true;
    const rest = [];
    for (const tk of tokens) {
      const r = evalMediaFeature(tk, stageW, stageH);
      if (r === null) {
        rest.push(tk);
      } else {
        hasDim = true;
        if (!r) dimAllTrue = false;
      }
    }
    if (!hasDim) {
      kept.push(part);
      continue;
    }
    const effectiveRest = rest.filter((tk) => !/^(only\s+)?(all|screen)$/i.test(tk));
    if (negated) {
      if (effectiveRest.length > 0) {
        kept.push(part);
      } else if (!dimAllTrue) {
        kept.push('all');
      }
      continue;
    }
    if (!dimAllTrue) continue;
    kept.push(effectiveRest.length > 0 ? rest.join(' and ') : 'all');
  }
  return kept.length > 0 ? kept.join(', ') : 'not all';
}

/**
 * 将 CSS 声明值中的视口单位（vw/vh/dvh/svh/...）幂等地改写为逻辑视口变量 calc。
 * @param {string} val
 * @returns {string}
 */
export function rewriteViewportUnitsValue(val) {
  if (!val || typeof val !== 'string') return val;
  if (val.includes('var(--vp-vw') || val.includes('var(--vp-vh')) return val;
  if (!/(vw|vh)\b/i.test(val)) return val;
  return val.replace(VIEWPORT_UNIT_RE, (_, num, unit) => {
    const varName = unit.toLowerCase().endsWith('w') ? 'var(--vp-vw, 1vw)' : 'var(--vp-vh, 1vh)';
    return `calc(${num} * ${varName})`;
  });
}

/** @param {CSSStyleDeclaration} style */
function rewriteStyleDeclaration(style) {
  /** @type {Array<[string, string, string]>} */
  const updates = [];
  for (let i = 0; i < style.length; i++) {
    const prop = style[i];
    const val = style.getPropertyValue(prop);
    if (!val || !/(vw|vh)\b/i.test(val)) continue;
    const next = rewriteViewportUnitsValue(val);
    if (next !== val) {
      updates.push([prop, next, style.getPropertyPriority(prop)]);
    }
  }
  for (let i = 0; i < updates.length; i++) {
    const [prop, next, prio] = updates[i];
    style.setProperty(prop, next, prio);
  }
}

/** @param {CSSRuleList} list */
function walkCssRules(list) {
  for (let i = 0; i < list.length; i++) {
    const rule = list[i];
    if ((rule.type === 1 || rule.type === 8) && 'style' in rule) {
      rewriteStyleDeclaration(/** @type {CSSStyleRule} */ (rule).style);
    } else if (rule.type === 4 && 'media' in rule) {
      const mRule = /** @type {CSSMediaRule} */ (rule);
      const orig = mRule.media.mediaText;
      if (orig && orig !== 'not all' && !/^(only\s+)?print\b/i.test(orig.trim())
        && DIM_MEDIA_HINT_RE.test(orig) && !indexedMediaRules.has(mRule)) {
        indexedMediaRules.add(mRule);
        mediaEntries.push({ rule: mRule, orig });
      }
      if (mRule.cssRules) walkCssRules(mRule.cssRules);
    } else if ('cssRules' in rule && rule.cssRules) {
      walkCssRules(/** @type {CSSGroupingRule} */ (rule).cssRules);
    }
  }
}

/** @param {Document} doc */
function scanStyleSheets(doc) {
  if (!doc || !doc.styleSheets) return;
  for (let i = 0; i < doc.styleSheets.length; i++) {
    const sheet = doc.styleSheets[i];
    if (!sheet || scannedSheets.has(sheet)) continue;
    const ownerMedia = /** @type {HTMLLinkElement | null} */ (sheet.ownerNode)?.media || '';
    if (ownerMedia.trim().toLowerCase() === 'print') continue;
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      // 跨域外链样式表（如 Google Fonts）无权访问 cssRules，直接标记跳过
      scannedSheets.add(sheet);
      continue;
    }
    if (!rules) continue;
    scannedSheets.add(sheet);
    walkCssRules(rules);
  }
}

/**
 * 同步当前窗口到逻辑桌面舞台与 CSSOM 虚拟媒体查询。
 * @param {Window & typeof globalThis} [win]
 * @returns {ViewportStageState}
 */
export function syncViewportScale(win = globalThis) {
  const doc = win?.document;
  const root = doc?.documentElement;
  if (!doc || !root) return currentStage;
  if (syncing) return currentStage;
  syncing = true;
  try {
    scanStyleSheets(doc);
    const vw = win.innerWidth || root.clientWidth || REF_W;
    const vh = win.innerHeight || root.clientHeight || REF_H;
    const next = computeViewportStage(vw, vh);
    const prev = currentStage;
    currentStage = { ...next, active: true };

    const scaled = next.scale !== 1 || next.letterboxed;
    const body = doc.body;

    root.style.setProperty('--vp-zoom', String(next.scale));
    root.style.setProperty('--vp-w', `${next.stageW}px`);
    root.style.setProperty('--vp-h', `${next.stageH}px`);
    root.style.setProperty('--vp-vw', `${next.stageW / 100}px`);
    root.style.setProperty('--vp-vh', `${next.stageH / 100}px`);
    root.style.setProperty('--sp-vh', `${next.stageH / 100}px`);

    if (!scaled) {
      root.style.removeProperty('zoom');
      root.style.removeProperty('width');
      root.style.removeProperty('height');
      root.style.removeProperty('overflow');
      delete root.dataset.vpScaled;
      delete root.dataset.vpLetterbox;
      if (body) {
        body.style.removeProperty('width');
        body.style.removeProperty('height');
        body.style.removeProperty('position');
        body.style.removeProperty('overflow');
        body.style.removeProperty('transform');
      }
      for (let i = 0; i < mediaEntries.length; i++) {
        const entry = mediaEntries[i];
        if (entry.rule.media.mediaText !== entry.orig) {
          entry.rule.media.mediaText = entry.orig;
        }
      }
    } else {
      root.dataset.vpScaled = '1';
      root.style.setProperty('zoom', String(next.scale));
      root.style.width = `${next.stageW}px`;
      root.style.height = `${next.stageH}px`;
      root.style.overflow = 'hidden';

      if (next.letterboxed) {
        root.dataset.vpLetterbox = '1';
        if (body) {
          body.style.width = '100%';
          body.style.height = '100%';
          body.style.position = 'relative';
          body.style.overflow = 'hidden';
          body.style.transform = `translate(${next.offsetX / next.scale}px, ${next.offsetY / next.scale}px)`;
        }
      } else {
        delete root.dataset.vpLetterbox;
        if (body) {
          body.style.removeProperty('width');
          body.style.removeProperty('height');
          body.style.removeProperty('position');
          body.style.removeProperty('overflow');
          body.style.removeProperty('transform');
        }
      }

      for (let i = 0; i < mediaEntries.length; i++) {
        const entry = mediaEntries[i];
        const evaluated = evalMediaQueryForStage(entry.orig, next.stageW, next.stageH);
        if (entry.rule.media.mediaText !== evaluated) {
          entry.rule.media.mediaText = evaluated;
        }
      }
    }

    const changed = !prev.active
      || Math.abs(prev.scale - next.scale) > 1e-6
      || Math.abs(prev.stageW - next.stageW) > 0.1
      || Math.abs(prev.stageH - next.stageH) > 0.1
      || prev.letterboxed !== next.letterboxed;
    if (changed) {
      for (const fn of listeners) {
        try { fn(currentStage); } catch { /* ignore listener errors */ }
      }
    }
  } finally {
    syncing = false;
  }
  return currentStage;
}

/**
 * 安装全项目窗口等比缩放适配引擎（幂等）。
 * @param {Window & typeof globalThis} [win]
 * @returns {() => void}
 */
export function installViewportScale(win = globalThis) {
  if (!win || !win.document) return () => {};
  if (installedWin === win && uninstallFn) {
    syncViewportScale(win);
    return uninstallFn;
  }
  if (uninstallFn) uninstallFn();

  scannedSheets = new WeakSet();
  indexedMediaRules = new WeakSet();
  mediaEntries = [];
  installedWin = win;

  const doc = win.document;
  const sync = () => syncViewportScale(win);
  sync();

  /** @type {Array<() => void>} */
  const offs = [];
  const on = (target, type, fn, opts) => {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, fn, opts);
    offs.push(() => target.removeEventListener(type, fn, opts));
  };

  on(win, 'resize', sync, { passive: true });
  on(win.visualViewport, 'resize', sync, { passive: true });
  on(win, 'load', sync, { passive: true });
  on(win, 'orientationchange', sync, { passive: true });

  // 监听动态插入的样式表（如 Mod 样式或异步 <link>）
  if (typeof win.MutationObserver === 'function' && doc.head) {
    const mo = new win.MutationObserver((muts) => {
      let needSync = false;
      for (let i = 0; i < muts.length; i++) {
        const added = muts[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          const n = added[j];
          if (!(n instanceof win.Element)) continue;
          const tag = n.tagName;
          if (tag === 'STYLE') {
            needSync = true;
          } else if (tag === 'LINK' && n.getAttribute('rel') === 'stylesheet') {
            needSync = true;
            n.addEventListener('load', sync, { once: true });
          }
        }
      }
      if (needSync) sync();
    });
    mo.observe(doc.head, { childList: true });
    offs.push(() => mo.disconnect());
  }

  uninstallFn = () => {
    for (let i = 0; i < offs.length; i++) offs[i]();
    offs.length = 0;
    installedWin = null;
    uninstallFn = null;
  };
  return uninstallFn;
}

/**
 * 订阅逻辑视口阶段变化。
 * @param {(stage: ViewportStageState) => void} fn
 * @returns {() => void}
 */
export function subscribeViewportScale(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** @returns {ViewportStageState} */
export function getViewportStage() {
  return { ...currentStage };
}

/** @returns {number} */
export function getViewportScale() {
  return currentStage.active ? currentStage.scale : 1;
}

/**
 * 返回当前逻辑桌面视口宽高（未启用时回退到真实 window 尺寸或设计基准）。
 * @param {Window & typeof globalThis} [win]
 * @returns {{ width: number, height: number }}
 */
export function getLogicalViewport(win = globalThis) {
  if (currentStage.active) {
    return { width: currentStage.stageW, height: currentStage.stageH };
  }
  const width = win?.innerWidth || win?.document?.documentElement?.clientWidth || REF_W;
  const height = win?.innerHeight || win?.document?.documentElement?.clientHeight || REF_H;
  return { width, height };
}

/**
 * 将物理视口指针坐标（e.clientX, e.clientY）转换为逻辑舞台坐标。
 * @param {number} clientX
 * @param {number} clientY
 * @returns {{ x: number, y: number }}
 */
export function toLogicalPoint(clientX, clientY) {
  if (!currentStage.active) return { x: clientX, y: clientY };
  const s = currentStage.scale || 1;
  return {
    x: (clientX - currentStage.offsetX) / s,
    y: (clientY - currentStage.offsetY) / s,
  };
}

/**
 * 将物理视口位移增量转换为逻辑舞台位移增量。
 * @param {number} delta
 * @returns {number}
 */
export function toLogicalDelta(delta) {
  if (!currentStage.active) return delta;
  return delta / (currentStage.scale || 1);
}

/**
 * 将元素或 DOMRect 的物理视口边界转换为逻辑舞台坐标矩形。
 * @param {Element | { left: number, top: number, right?: number, bottom?: number, width: number, height: number, x?: number, y?: number } | null | undefined} elOrRect
 * @returns {{ left: number, top: number, right: number, bottom: number, x: number, y: number, width: number, height: number } | null}
 */
export function toLogicalRect(elOrRect) {
  if (!elOrRect) return null;
  const r = typeof /** @type {Element} */ (elOrRect).getBoundingClientRect === 'function'
    ? /** @type {Element} */ (elOrRect).getBoundingClientRect()
    : /** @type {{ left: number, top: number, right?: number, bottom?: number, width: number, height: number }} */ (elOrRect);
  if (!r) return null;
  if (!currentStage.active) {
    const left = r.left;
    const top = r.top;
    const width = r.width;
    const height = r.height;
    return {
      left,
      top,
      right: r.right ?? (left + width),
      bottom: r.bottom ?? (top + height),
      x: left,
      y: top,
      width,
      height,
    };
  }
  const s = currentStage.scale || 1;
  const ox = currentStage.offsetX;
  const oy = currentStage.offsetY;
  const left = (r.left - ox) / s;
  const top = (r.top - oy) / s;
  const width = r.width / s;
  const height = r.height / s;
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    width,
    height,
  };
}

/**
 * 按逻辑舞台尺寸求值媒体查询（尺寸特征按 stageW/stageH 判定，非尺寸特征交还 window.matchMedia）。
 * @param {string} query
 * @param {Window & typeof globalThis} [win]
 * @returns {boolean}
 */
export function matchLogicalMedia(query, win = globalThis) {
  if (!query) return false;
  if (currentStage.active && DIM_MEDIA_HINT_RE.test(query)) {
    const rewritten = evalMediaQueryForStage(query, currentStage.stageW, currentStage.stageH);
    if (rewritten === 'all') return true;
    if (rewritten === 'not all') return false;
    try { return !!win?.matchMedia?.(rewritten)?.matches; } catch { return false; }
  }
  try { return !!win?.matchMedia?.(query)?.matches; } catch { return false; }
}

/**
 * 仅供单元测试重置内部舞台状态。
 * @param {Partial<ViewportStageState>} [override]
 */
export function __setViewportStageForTest(override = null) {
  if (!override) {
    currentStage = {
      scale: 1,
      stageW: REF_W,
      stageH: REF_H,
      offsetX: 0,
      offsetY: 0,
      letterboxed: false,
      active: false,
    };
    return;
  }
  currentStage = { ...currentStage, ...override };
}
