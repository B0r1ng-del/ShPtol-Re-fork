// Real Chrome: 开场横幅播放期间，战场与商店必须真的收不到指针（用户需求）。
//
// 判据全部落在 computed style 与 DOM 属性上，不看源码字面量 —— 静态用例已经在 banner-lock.test.js 里
// 钉了接线，这一组只回答一个问题：横幅锁置位后，页面**实际**变成什么样。
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../../server/index.js';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const CHROME_OK = existsSync(CHROME);
const ENABLED = process.env.SP_E2E === '1' && CHROME_OK;

const freePort = () => new Promise((res, rej) => {
  const s = createServer();
  s.unref();
  s.on('error', rej);
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => res(port));
  });
});

let srv = null;
before(async () => {
  if (ENABLED) srv = await startServer({ host: '127.0.0.1', port: 0, quiet: true, assetIndex: false });
});
after(async () => {
  await srv?.close().catch(() => {});
});

async function withPage(fn) {
  const port = await freePort();
  const profile = await mkdtemp(join(tmpdir(), 'banner-lock-'));
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu', 'about:blank',
  ], { stdio: 'ignore' });
  try {
    let target = null;
    for (let i = 0; i < 80 && !target; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        target = list.find((t) => t.type === 'page');
      } catch { /* not up yet */ }
    }
    if (!target) throw new Error('chrome did not expose a page target');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    };
    const send = (method, params = {}) => new Promise((res) => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
    const evaluate = async (expr) => {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
      return r.result?.result?.value;
    };
    await send('Page.enable');
    await send('Runtime.enable');
    await fn({ send, evaluate });
    ws.close();
  } finally {
    chrome.kill();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

test('横幅锁置位时，战场与商店收不到指针；解锁后复原', {
  // CI runs with SP_E2E=0 and no Chrome: skip instead of failing (same guard as bond-disc-assets).
  skip: process.env.SP_E2E !== '1' || !CHROME_OK, timeout: 45000,
}, async () => {
  await withPage(async ({ send, evaluate }) => {
    await send('Page.navigate', { url: `${srv.url}/dev/game-mock.html?variant=shop` });
    // 等到 gm 根容器出现（布局已就绪）。
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const n = await evaluate('document.querySelectorAll(".screen.gm").length');
      if (n > 0) break;
    }
    const hasRoot = await evaluate('!!document.querySelector(".screen.gm")');
    assert.ok(hasRoot, 'the gm screen must be mounted');

    // 直接驱动模块级锁：这正是 BattlePromptHost 在中央轨道有内容时做的事。
    // （不在这里伪造横幅动画 —— 那是 BattlePromptHost 的职责，静态用例已钉住接线。）
    const locked = await evaluate(`(async () => {
      const m = await import('/js/ui/dynamicUi/bannerLock.js');
      m.setBannerBlocking(true);
      // 等 Preact 重渲染一拍
      await new Promise((r) => setTimeout(r, 240));
      const root = document.querySelector(".screen.gm");
      const field = document.querySelector(".gm__field");
      return {
        flag: root ? root.getAttribute("data-banner-lock") : null,
        fieldPE: field ? getComputedStyle(field).pointerEvents : null,
        locked: m.bannerBlocking(),
      };
    })()`);

    assert.equal(locked.locked, true, 'the lock must report locked');
    assert.equal(locked.flag, '1', 'the gm root must carry data-banner-lock="1"');
    assert.equal(locked.fieldPE, 'none', 'the battlefield must not receive pointer events while a banner plays');

    // 解封（横幅播完 / suspended 时会这样）。
    const unlocked = await evaluate(`(async () => {
      const m = await import('/js/ui/dynamicUi/bannerLock.js');
      m.setBannerBlocking(false);
      await new Promise((r) => setTimeout(r, 240));
      const root = document.querySelector(".screen.gm");
      const field = document.querySelector(".gm__field");
      return {
        flag: root ? root.getAttribute("data-banner-lock") : null,
        fieldPE: field ? getComputedStyle(field).pointerEvents : null,
        locked: m.bannerBlocking(),
      };
    })()`);

    assert.equal(unlocked.locked, false, 'the lock must release');
    assert.equal(unlocked.flag, null, 'data-banner-lock must be removed once released');
    assert.notEqual(unlocked.fieldPE, 'none', 'the battlefield must accept pointer events again');
  });
});

test('模块级锁在重复置位时不会把状态抖回去（幂等）', {
  skip: process.env.SP_E2E !== '1' || !CHROME_OK, timeout: 45000,
}, async () => {
  await withPage(async ({ send, evaluate }) => {
    await send('Page.navigate', { url: `${srv.url}/dev/game-mock.html?variant=shop` });
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 250));
      const n = await evaluate('document.querySelectorAll(".screen.gm").length');
      if (n > 0) break;
    }
    const r = await evaluate(`(async () => {
      const m = await import('/js/ui/dynamicUi/bannerLock.js');
      let hits = 0;
      const off = m.onBannerBlocking(() => { hits += 1; });
      m.setBannerBlocking(true);
      m.setBannerBlocking(true);
      m.setBannerBlocking(true);
      off();
      m.setBannerBlocking(false);
      return { hits, locked: m.bannerBlocking() };
    })()`);
    assert.equal(r.hits, 1, 'repeated locking must notify subscribers once');
    assert.equal(r.locked, false, 'the lock must end released');
  });
});

test('商店在第一帧就不出现（不是先闪出来再收起）', {
  // 缺陷 1 的指纹：.screen.gm 挂载那一帧，.shopbar 必须还不存在。
  // 之前只判 bannerLocked，而它由子组件 effect 置位 ⇒ 首帧为 false，商店照常排出来，下一拍才被收掉。
  skip: process.env.SP_E2E !== '1' || !CHROME_OK, timeout: 45000,
}, async () => {
  await withPage(async ({ send, evaluate }) => {
    // 在任何脚本运行前装好帧循环记录器，覆盖整个加载过程。
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.__SHOP_TRACE__ = [];
        (function(){
          const sample = () => { try { window.__SHOP_TRACE__.push({
            gm: !!document.querySelector('.screen.gm'),
            shop: !!document.querySelector('.shopbar'),
          }); } catch (e) {} };
          const end = performance.now() + 6000;
          const loop = () => { sample(); if (performance.now() < end) requestAnimationFrame(loop); };
          requestAnimationFrame(loop);
        })();`,
    });
    await send('Page.navigate', { url: `${srv.url}/dev/game-mock.html?variant=bond` });
    await new Promise((r) => setTimeout(r, 7000));

    const trace = await evaluate(`(() => {
      const t = window.__SHOP_TRACE__ || [];
      const firstGm = t.findIndex((x) => x.gm);
      const flips = [];
      for (let i = 1; i < t.length; i++) if (t[i].shop !== t[i - 1].shop) flips.push(i);
      return {
        samples: t.length,
        firstGmIdx: firstGm,
        shopAtGmMount: firstGm >= 0 ? t[firstGm].shop : null,
        flipCount: flips.length,
        firstFlip: flips.length ? { from: t[flips[0] - 1].shop, to: t[flips[0]].shop } : null,
        lastShop: t.length ? t[t.length - 1].shop : null,
      };
    })()`);

    assert.ok(trace.samples > 100, `the recorder must have sampled the load (${trace.samples} frames)`);
    assert.ok(trace.firstGmIdx >= 0, 'the gm screen must mount during the trace');
    assert.equal(trace.shopAtGmMount, false,
      'the shop must not exist on the frame the game screen mounts (that is the flash)');
    assert.equal(trace.flipCount, 1, `the shop may appear exactly once, never appear-then-hide (saw ${trace.flipCount})`);
    assert.deepEqual(trace.firstFlip, { from: false, to: true }, 'the only transition must be hidden -> shown');
    assert.equal(trace.lastShop, true, 'the shop ends up shown once the banner is over');
  });
});

test('商店条的空盒子不吃指针，只有按钮与卡行吃（闲置位置不得有隐形遮挡）', {
  // 用户报「在这一块有个隐形的东西挡住我点击」。实测该区域在 DOM 里只有战场 canvas，没有任何额外层；
  // 这里把结论钉成不变量：.shopbar 与 .shopbar__tools 的盒子横跨大片空白（前者 904 宽，后者 192 宽），
  // 一旦它们变成 auto，空白就会开始吞点击 —— 那正是历史缺陷的形态。可点的必须只有按钮和卡行。
  skip: process.env.SP_E2E !== '1' || !CHROME_OK, timeout: 45000,
}, async () => {
  await withPage(async ({ send, evaluate }) => {
    await send('Page.navigate', { url: `${srv.url}/dev/game-mock.html?variant=shop` });
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if (await evaluate('!!document.querySelector(".shopbar")')) break;
    }
    const r = await evaluate(`(() => {
      const pe = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).pointerEvents : null; };
      const btns = [...document.querySelectorAll('.shopbar__tools > button')];
      return {
        bar: pe('.shopbar'),
        tools: pe('.shopbar__tools'),
        row: pe('.shopbar__row'),
        remain: pe('.shopbar__remain'),
        btnCount: btns.length,
        btnPe: btns.map((b) => getComputedStyle(b).pointerEvents),
      };
    })()`);

    assert.equal(r.bar, 'none', 'the bar box spans 900px of empty space and must not take the pointer');
    assert.equal(r.tools, 'none', 'the tools block spans blank space above the buttons and must not take it either');
    assert.equal(r.remain, 'none', 'the remaining-count label is not interactive');
    assert.equal(r.row, 'auto', 'the card row is interactive (drag and drop)');
    assert.ok(r.btnCount >= 2, `the 冻结 / 刷新 buttons must exist (found ${r.btnCount})`);
    assert.deepEqual(r.btnPe, r.btnPe.map(() => 'auto'), 'every tool button must be clickable');
  });
});
