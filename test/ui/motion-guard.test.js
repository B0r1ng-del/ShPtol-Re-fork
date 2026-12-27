// 动效守卫：index.html 实际加载的样式表必须自洽 —— 不重复加载、每个动画名都有唯一的关键帧定义、
// 四个常驻循环只走合成器属性（opacity / transform），全局 prefers-reduced-motion 把延迟归零。
// 只读源码，不启动浏览器：从 index.html 的 <link rel="stylesheet" href="/css/..."> 出发，按真实加载顺序解析。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

// 四个常驻无限循环：它们的关键帧体内只许出现 opacity / transform（以及与合成属性无关的自定义属性声明）。
// 注意：同名副本（如 pulse-gold 曾在两个文件）不在这里被强行判重，只逐个体检属性；重名归第 3 条规则管。
const LOOP_NAMES = ['pulse-gold', 'set-key-wait', 'gate-pulse', 'result-grid-drift'];

// ---------- 基础扫描 ----------

/** 去掉 CSS 注释（保留字符串），不配对的 /* 吞到末尾，避免把后面的规则误判成被注释掉。 */
function stripComments(css) {
  let out = '';
  let i = 0;
  const n = css.length;
  while (i < n) {
    const c = css[i];
    if (c === '"' || c === "'") {
      const q = c;
      let j = i + 1;
      while (j < n && css[j] !== q) {
        if (css[j] === '\\') j++;
        j++;
      }
      out += css.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** 从 open（指向 '{'）起按花括号配对找到对应的 '}'，跳过字符串；找不到返回 -1。 */
function blockEnd(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (c === '"' || c === "'") {
      const q = c;
      i++;
      while (i < s.length && s[i] !== q) {
        if (s[i] === '\\') i++;
        i++;
      }
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** 从 public/index.html 提取实际加载的本地样式表；忽略外链与 fonts/，路径去掉 ?query / #hash。 */
function loadedSheets() {
  const html = read('public/index.html').replace(/<!--[\s\S]*?-->/g, '');
  const sheets = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = (tag.match(/\brel\s*=\s*["']?([^"'\s>]+)/i) || [])[1] || '';
    if (!rel.split(/\s+/).some((r) => r.toLowerCase() === 'stylesheet')) continue;
    const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (!href) continue;
    if (/^(?:https?:)?\/\//i.test(href)) continue; // 外链
    const p = href.replace(/[?#].*$/, '');
    if (p.startsWith('/fonts/')) continue; // 字体文件不是要扫描的样式表
    sheets.push({ href, path: p });
  }
  return sheets;
}

/** 解析 @keyframes 定义：名称、所在文件、体内文本、是否未闭合。 */
function parseKeyframes(css, file) {
  const defs = [];
  const re = /@(?:-[a-z]+-)?keyframes\s+([A-Za-z0-9_-]+)\s*\{/gi;
  let m;
  while ((m = re.exec(css))) {
    const open = re.lastIndex - 1;
    const end = blockEnd(css, open);
    defs.push({ name: m[1], file, body: end < 0 ? '' : css.slice(open + 1, end), closed: end >= 0 });
    re.lastIndex = end < 0 ? css.length : end + 1;
  }
  return defs;
}

/** 去掉 @keyframes 整块（按配对花括号），剩下的部分才收集 animation 声明。 */
function stripKeyframes(css) {
  let out = '';
  let last = 0;
  const re = /@(?:-[a-z]+-)?keyframes\s+[A-Za-z0-9_-]+\s*\{/gi;
  let m;
  while ((m = re.exec(css))) {
    out += css.slice(last, m.index);
    const open = re.lastIndex - 1;
    const end = blockEnd(css, open);
    last = end < 0 ? css.length : end + 1;
    re.lastIndex = last;
  }
  out += css.slice(last);
  return out;
}

/** 所有最内层规则块（selector + 声明文本）；@media 等嵌套容器向内穿透。 */
function leafBlocks(css) {
  const blocks = [];
  const stack = [];
  let segStart = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") {
      const q = c;
      i++;
      while (i < css.length && css[i] !== q) {
        if (css[i] === '\\') i++;
        i++;
      }
      continue;
    }
    if (c === '{') {
      stack.push({ start: segStart, bodyStart: i + 1, child: false });
      if (stack.length > 1) stack[stack.length - 2].child = true;
      segStart = i + 1;
    } else if (c === '}') {
      const top = stack.pop();
      if (!top) continue;
      if (!top.child) blocks.push({ sel: css.slice(top.start, i + 1).slice(0, -1).trim(), body: css.slice(top.bodyStart, i) });
      segStart = i + 1;
    } else if (c === ';' && stack.length === 0) {
      segStart = i + 1;
    }
  }
  return blocks;
}

/** 按分号拆声明（忽略括号里的分号），返回 [{ prop, value }]（prop 小写）。 */
function parseDecls(body) {
  const out = [];
  let depth = 0;
  let cur = '';
  const flush = () => {
    const d = cur.trim();
    cur = '';
    if (!d) return;
    const idx = d.indexOf(':');
    if (idx < 0) return;
    out.push({ prop: d.slice(0, idx).trim().toLowerCase(), value: d.slice(idx + 1).trim() });
  };
  for (const ch of body) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ';' && depth === 0) flush();
    else cur += ch;
  }
  flush();
  return out;
}

/** 顶层逗号拆分（忽略括号内逗号）。 */
function splitTopComma(value) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/** 顶层空白切词（括号里的空格不切，如 steps(4, end)）。 */
function tokenizeTop(value) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

// animation shorthand 里不是名字的关键字
const ANIM_KEYWORDS = new Set([
  'none', 'infinite', 'normal', 'reverse', 'alternate', 'alternate-reverse',
  'forwards', 'backwards', 'both', 'running', 'paused',
  'ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', 'step-start', 'step-end',
  'inherit', 'initial', 'unset', 'revert', 'revert-layer', 'auto',
]);
const TIME_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:m?s)?$/i;
const FUNC_RE = /^[a-z-]+\([\s\S]*\)$/i;

/** 从 animation 简写值提取动画名；返回 [{ name }] 或 [{ invalid, candidates }]。none / var() / 纯关键字跳过。 */
function namesFromShorthand(value) {
  const clean = value.replace(/\s*!\s*important\s*$/i, '').trim();
  const out = [];
  for (const rawLayer of splitTopComma(clean)) {
    const layer = rawLayer.trim();
    if (!layer) continue;
    const toks = tokenizeTop(layer);
    if (toks.length === 1 && /^(?:none|inherit|initial|unset|revert|revert-layer)$/i.test(toks[0])) continue;
    const candidates = [];
    for (const tok of toks) {
      const low = tok.toLowerCase();
      if (ANIM_KEYWORDS.has(low)) continue;
      if (TIME_RE.test(tok)) continue;
      if (FUNC_RE.test(tok)) continue; // var() / calc() / steps() / cubic-bezier() / linear() ...
      candidates.push(tok.replace(/^["']|["']$/g, ''));
    }
    if (candidates.length === 0) continue; // 整个值就是 var(...) 或关键字
    if (candidates.length > 1) out.push({ invalid: true, layer, candidates });
    else out.push({ name: candidates[0], layer });
  }
  return out;
}

/** 扫描所有加载表（按加载顺序），返回 { sheets, parsed, defs, decls, problems }。 */
function scan() {
  const sheets = loadedSheets();
  assert.ok(sheets.length > 0, 'public/index.html 里没有找到任何本地样式表 <link rel="stylesheet">');
  const parsed = [];
  const defs = [];
  const decls = [];
  const problems = []; // 无法静态解析的声明，交给测试报失败
  const seen = new Set();
  for (const s of sheets) {
    if (seen.has(s.path)) continue; // 重复 <link> 由第 1 条专门报，这里只扫描一次
    seen.add(s.path);
    const file = s.path;
    const rel = path.relative(path.join(ROOT, 'public'), path.resolve(path.join(ROOT, 'public'), '.' + file));
    assert.ok(!rel.startsWith('..'), file + ' 逃出了 public/ 目录');
    const css = stripComments(read(path.join('public', rel)));
    parsed.push({ file, css });
    defs.push(...parseKeyframes(css, file));
  }
  for (const { file, css } of parsed) {
    const stripped = stripKeyframes(css);
    for (const b of leafBlocks(stripped)) {
      for (const d of parseDecls(b.body)) {
        if (d.prop === 'animation') {
          for (const x of namesFromShorthand(d.value)) {
            if (x.invalid) problems.push({ file, value: d.value, msg: 'animation 简写无法唯一确定动画名：' + x.candidates.join(' / ') });
            else decls.push({ file, prop: d.prop, value: d.value, name: x.name });
          }
        } else if (d.prop === 'animation-name') {
          const clean = d.value.replace(/\s*!\s*important\s*$/i, '').trim();
          for (const rawPart of splitTopComma(clean)) {
            const part = rawPart.trim();
            if (!part) continue;
            if (/^(?:none|inherit|initial|unset|revert|revert-layer)$/i.test(part)) continue;
            if (FUNC_RE.test(part)) continue; // var(--x)：无法静态解析的间接名
            decls.push({ file, prop: d.prop, value: d.value, name: part.replace(/^["']|["']$/g, '') });
          }
        }
      }
    }
  }
  return { sheets, parsed, defs, decls, problems };
}

// 一次扫描供全部用例共享，避免每条断言重复读文件
const SCAN = scan();
const DEF_BY_NAME = new Map();
for (const d of SCAN.defs) {
  if (!DEF_BY_NAME.has(d.name)) DEF_BY_NAME.set(d.name, []);
  DEF_BY_NAME.get(d.name).push(d);
}

// ---------- 断言 ----------

test('index.html 实际加载的样式表没有重复 href（去掉 ?query 后按路径判重）', () => {
  const byPath = new Map();
  for (const s of SCAN.sheets) {
    if (!byPath.has(s.path)) byPath.set(s.path, []);
    byPath.get(s.path).push(s.href);
  }
  const dups = [];
  for (const [p, hrefs] of byPath) {
    if (hrefs.length > 1) dups.push(p + '（出现 ' + hrefs.length + ' 次：' + hrefs.join('、') + '）');
  }
  assert.deepEqual(dups, [], 'index.html 重复加载了样式表：\n  ' + dups.join('\n  '));
});

test('每个 animation / animation-name 引用的动画名都在已加载样式表内有 @keyframes 定义', () => {
  const missing = [];
  for (const d of SCAN.decls) {
    if (!DEF_BY_NAME.has(d.name)) {
      missing.push(d.file + ' 的 ' + d.prop + ': ' + d.value + ' 引用了未定义的动画名 "' + d.name + '"');
    }
  }
  assert.deepEqual(SCAN.problems.map((p) => p.file + ' 的 ' + p.msg + '（原值：' + p.value + '）'), [], '存在无法静态解析的动画声明');
  assert.deepEqual(missing, [], '以下动画引用缺少 @keyframes 定义：\n  ' + missing.join('\n  '));
  assert.ok(SCAN.decls.length > 300, '扫描到的 animation 声明过少（' + SCAN.decls.length + ' 条），解析器可能漏扫');
});

test('@keyframes 名称不得重复定义：同文件也不得重名，跨文件也不得重名', () => {
  const dups = [];
  for (const [name, arr] of DEF_BY_NAME) {
    if (arr.length < 2) continue;
    // 四个常驻循环若仍有同名副本，只按第 4 条体检属性，不在这里判重（见测试约定）
    if (LOOP_NAMES.includes(name) && arr.every((d) => d.closed)) continue;
    dups.push('"' + name + '" 被定义了 ' + arr.length + ' 次：' + arr.map((d) => d.file).join('、'));
  }
  assert.deepEqual(dups, [], '存在重复的 @keyframes 定义：\n  ' + dups.join('\n  '));
});

test('四个无限循环关键帧体内只许出现 opacity / transform（允许 from/to 与 --* 自定义属性）', () => {
  for (const name of LOOP_NAMES) {
    const defs = DEF_BY_NAME.get(name) || [];
    assert.ok(defs.length > 0, '常驻循环 "' + name + '" 没有任何 @keyframes 定义（若已改名，请同步本测试）');
    for (const def of defs) {
      assert.ok(def.closed, def.file + ' 的 @keyframes "' + name + '" 未闭合');
      const bad = [];
      // 逐个关键帧选择器块检查
      let i = 0;
      const body = def.body;
      while (i < body.length) {
        while (i < body.length && /\s/.test(body[i])) i++;
        if (i >= body.length) break;
        const open = body.indexOf('{', i);
        if (open < 0) {
          bad.push('剩余文本不是关键帧块：' + body.slice(i).trim());
          break;
        }
        const sel = body.slice(i, open).trim();
        const end = blockEnd(body, open);
        if (end < 0) {
          bad.push('关键帧块未闭合：' + sel);
          break;
        }
        for (const p of sel.split(',').map((x) => x.trim())) {
          if (!/^(?:from|to|\d+(?:\.\d+)?%)$/i.test(p)) bad.push('非法关键帧选择器 "' + p + '"');
        }
        for (const d of parseDecls(body.slice(open + 1, end))) {
          const ok = d.prop === 'opacity' || d.prop === 'transform' || d.prop.startsWith('--');
          if (!ok) bad.push(sel + ' 里出现了非合成属性 "' + d.prop + ': ' + d.value + '"');
        }
        i = end + 1;
      }
      assert.deepEqual(bad, [], def.file + ' 的常驻循环 @keyframes "' + name + '" 含不允许的属性：\n  ' + bad.join('\n  '));
      assert.ok(body.trim().length > 0, def.file + ' 的 @keyframes "' + name + '" 是空的');
    }
  }
});

test('theme.css 的 prefers-reduced-motion 全局块把 animation-delay 与 transition-delay 归零', () => {
  const css = stripComments(read('public/css/theme.css'));
  const blocks = [];
  const re = /@media[^{]*prefers-reduced-motion[^{]*\{/gi;
  while (re.exec(css)) {
    const open = re.lastIndex - 1;
    const end = blockEnd(css, open);
    if (end < 0) continue;
    blocks.push(css.slice(open + 1, end));
    re.lastIndex = end + 1;
  }
  assert.ok(blocks.length > 0, 'theme.css 中找不到 @media ... prefers-reduced-motion 块');
  const zero = (prop) => new RegExp('(?:^|[;{\\s])' + prop + '\\s*:\\s*0(?:\\.0+)?(?:m?s)?(?:\\s*!\\s*important)?\\s*(?=;|}|$)', 'i');
  const hit = blocks.some((body) =>
    leafBlocks(body).some((rule) => {
      const sels = rule.sel.split(',').map((s) => s.trim());
      if (!sels.includes('*')) return false;
      return zero('animation-delay').test(rule.body) && zero('transition-delay').test(rule.body);
    }));
  assert.ok(hit, 'theme.css 的 prefers-reduced-motion 里缺少作用于 * 的全局规则，同时把 animation-delay 与 transition-delay 设为 0');
});
