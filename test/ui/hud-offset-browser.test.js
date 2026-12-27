// SP_E2E=1 CHROME_PATH=<chrome> node --test test/ui/hud-offset-browser.test.js
// 真 Chrome 量测：局内准备就绪按钮右移 20px（基线 45px → 65px），冻结/刷新与「剩余可放置角色」整组上移 10px。
// 判据全部落在 computed style 与 getBoundingClientRect 上，不看源码字面量 —— 静态用例已钉住接线。
// 关键点：位移必须只作用在工具组上，下方 .shopbar__row 的卡片/资金行一格都不能动；
// 且工具的 pointer-events 不变量（.shopbar/.shopbar__tools/.shopbar__remain = none，row 与按钮 = auto）不得改变。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH;
const skip = process.env.SP_E2E !== '1' || !chrome || !existsSync(chrome);

async function withShopPage(t) {
  const { startServer } = await import('../../server/index.js');
  const { default: puppeteer } = await import('puppeteer-core');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.goto(server.url + '/dev/game-mock.html?variant=shop', { waitUntil: 'networkidle0' });
  await page.waitForSelector('.shopbar__tools');
  await page.waitForSelector('.readybtn');
  // 等入场动画（shop-up / ready 过渡）跑完，几何才稳定。
  await new Promise((r) => setTimeout(r, 1200));
  return page;
}

// 在同一页面上先量实际值，再注入「回到改动前」的覆盖再量一次，用差值作判据 ——
// 这样与视口、缩放、rem 基准都无关，只有「位移了多少」这一条结论。
const MEASURE = `(() => {
  const q = (s) => document.querySelector(s);
  const box = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) }; };
  const pe = (el) => (el ? getComputedStyle(el).pointerEvents : null);
  const snap = () => ({
    ready: box(q('.readybtn')),
    readyTranslate: q('.readybtn') ? getComputedStyle(q('.readybtn')).translate : null,
    readyW: q('.readybtn') ? getComputedStyle(q('.readybtn')).width : null,
    readyH: q('.readybtn') ? getComputedStyle(q('.readybtn')).height : null,
    tools: box(q('.shopbar__tools')),
    toolsTransform: q('.shopbar__tools') ? getComputedStyle(q('.shopbar__tools')).transform : null,
    toolsPE: pe(q('.shopbar__tools')),
    toolsDisplay: q('.shopbar__tools') ? getComputedStyle(q('.shopbar__tools')).display : null,
    remain: box(q('.shopbar__remain')),
    remainPE: pe(q('.shopbar__remain')),
    row: box(q('.shopbar__row')),
    rowPE: pe(q('.shopbar__row')),
    funds: box(q('.funds')),
    shopbarPE: pe(q('.shopbar')),
    btns: [...document.querySelectorAll('.shopbar__tools .toolbtn')].map((b) => ({ box: box(b), pe: pe(b) })),
  });
  const after = snap();
  // 基线 = 改动前：ready 回 45px，工具组不带位移。
  const st = document.createElement('style');
  st.textContent = '.readybtn { translate: 45px 0 !important; } .gm .shopbar .shopbar__tools { transform: none !important; translate: none !important; }';
  document.head.appendChild(st);
  const before = snap();
  st.remove();
  return { after, before };
})()`;

test('准备就绪按钮右移 20px、冻结刷新与剩余可放置整组上移 10px、下方 row 不动', { skip, timeout: 90000 }, async (t) => {
  const page = await withShopPage(t);
  const r = await page.evaluate(MEASURE);

  // ① ready 按钮：只向右 20px，尺寸与纵向位置不变。
  assert.equal(+(r.after.ready.x - r.before.ready.x).toFixed(2), 20, 'ready button must move +20px horizontally');
  assert.equal(+(r.after.ready.y - r.before.ready.y).toFixed(2), 0, 'ready button must not move vertically');
  assert.match(r.after.readyTranslate, /^65px/, 'computed translate must be 65px (was 45px)');
  assert.equal(r.after.readyW, r.before.readyW, 'ready button width unchanged');
  assert.equal(r.after.readyH, r.before.readyH, 'ready button height unchanged');

  // ② 工具组（剩余可放置 + 冻结 + 刷新）整组上移 10px，横向不动。
  assert.equal(+(r.after.tools.y - r.before.tools.y).toFixed(2), -10, 'the tools group must move up 10px');
  assert.equal(+(r.after.tools.x - r.before.tools.x).toFixed(2), 0, 'the tools group must not move horizontally');
  assert.equal(r.after.toolsTransform, 'matrix(1, 0, 0, 1, 0, -10)', 'the offset must come from a -10px transform');
  assert.equal(+(r.after.remain.y - r.before.remain.y).toFixed(2), -10, '剩余可放置角色 moves with the group');
  for (const [i, b] of r.after.btns.entries()) {
    assert.equal(+(b.box.y - r.before.btns[i].box.y).toFixed(2), -10, `tool button ${i} moves with the group`);
    assert.equal(+(b.box.x - r.before.btns[i].box.x).toFixed(2), 0, `tool button ${i} keeps its column`);
  }

  // ③ 下方卡片/资金行一格都不动（这是「只位移工具栏本身」的核心判据）。
  assert.equal(+(r.after.row.y - r.before.row.y).toFixed(2), 0, '.shopbar__row must not move vertically');
  assert.equal(+(r.after.row.x - r.before.row.x).toFixed(2), 0, '.shopbar__row must not move horizontally');
  assert.equal(+(r.after.funds.y - r.before.funds.y).toFixed(2), 0, 'the funds card must not move');
  assert.equal(+(r.after.funds.x - r.before.funds.x).toFixed(2), 0, 'the funds card must not move horizontally');

  // ④ pointer-events 不变量：空盒子不吃指针（历史缺陷：放开会吞掉整备区 5-9 号位的拖拽）。
  assert.equal(r.after.shopbarPE, 'none', '.shopbar keeps pointer-events none');
  assert.equal(r.after.toolsPE, 'none', '.shopbar__tools keeps pointer-events none');
  assert.equal(r.after.remainPE, 'none', '.shopbar__remain keeps pointer-events none');
  assert.equal(r.after.rowPE, 'auto', '.shopbar__row keeps pointer-events auto');
  for (const [i, b] of r.after.btns.entries()) assert.equal(b.pe, 'auto', `tool button ${i} stays clickable`);

  // ⑤ 工具组仍是那套双列网格（位移不得靠插包装层实现）。
  assert.equal(r.after.toolsDisplay, 'grid', '.shopbar__tools keeps its grid layout');
});

test('DOM 回退 HUD 的伤害飘字：普通橙黄 #ffb020、web 暴击 #ff2020、official 暴击 #ff3a00，治疗与 MISS 不变', { skip, timeout: 90000 }, async (t) => {
  const { startServer } = await import('../../server/index.js');
  const { default: puppeteer } = await import('puppeteer-core');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.goto(server.url + '/dev/game-mock.html?variant=shop&render=fallback', { waitUntil: 'networkidle0' });
  // 回退页的 `.ff` 是异步挂载的，偶发慢于 networkidle0；用轮询给它足够余量，
  // 否则一次竞态就会被误读成「配色坏了」。
  let mounted = false;
  for (let i = 0; i < 40 && !mounted; i++) {
    mounted = await page.evaluate(() => !!document.querySelector('.ff'));
    if (!mounted) await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(mounted, 'the fallback HUD must mount');
  // 没有战斗时不会自然长出飘字节点，所以这里按类名造一个临时节点读计算色 ——
  // 判的是 CSS 规则的最终计算值，与节点由谁创建无关。两种 HUD 变体都测。
  const r2 = await page.evaluate(`(() => {
    const host = document.querySelector('.ff');
    const read = (cls) => { const d = document.createElement('div'); d.className = 'ff-float ' + cls; d.textContent = '1'; host.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    const strip = () => { for (const k of ['phys','arts','true','crit','heal','miss']) out['web_' + k] = read('ff-float--' + k); };
    const out = {};
    const had = host.classList.contains('is-official-hud');
    host.classList.remove('is-official-hud'); strip();
    host.classList.add('is-official-hud');
    for (const k of ['phys','arts','true','crit','heal','miss']) out['official_' + k] = read('ff-float--' + k);
    if (!had) host.classList.remove('is-official-hud');
    return out;
  })()`);

  const ORANGE = 'rgb(255, 176, 32)';   // #ffb020
  const WEB_RED = 'rgb(255, 32, 32)';   // #ff2020
  const OFF_CRIT = 'rgb(255, 58, 0)';   // #ff3a00
  for (const variant of ['web', 'official']) {
    for (const kind of ['phys', 'arts', 'true']) {
      assert.equal(r2[variant + '_' + kind], ORANGE, `${variant}/${kind}: normal damage is orange-yellow`);
    }
    const crit = variant === 'official' ? OFF_CRIT : WEB_RED;
    assert.equal(r2[variant + '_crit'], crit, `${variant}: crit damage matches palette`);
    // 治疗与 MISS 不属于本次需求，必须保持各自环境的原值（两套 HUD 本来就是不同色，本次都没动）
    // —— 这一条防止「顺手统一配色」。
    const heal = variant === 'official' ? 'rgb(0, 255, 149)' : 'rgb(109, 255, 156)';   // #00ff95 / #6dff9c
    const miss = variant === 'official' ? 'rgb(255, 165, 0)' : 'rgb(255, 144, 0)';     // #ffa500 / #ff9000
    assert.equal(r2[variant + '_heal'], heal, `${variant}: heal colour untouched`);
    assert.equal(r2[variant + '_miss'], miss, `${variant}: MISS colour untouched`);
  }
});