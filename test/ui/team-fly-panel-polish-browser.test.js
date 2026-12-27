import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

// 「继续修缮」三条要求的真 Chrome 判据（静态用例只能钉声明，量不出几何与行为）：
// ① 暗底必须把花名册与浮窗连成一片，且**等级列与相邻格同底色**（用户圈的就是那一列）；
// ② 滚轮必须真的把 .team__fly-bonds 的 scrollLeft 推走；
// ③ 弹窗计算 z-index 必须高于队友面板，且命中测试在该处返回弹窗自身。
//
// ★ ①为什么量「底色相等」而不是量像素亮度：底色是半透明、其下是动态战场，像素值随画面变化、
//   不可作判据；而「等级列的 computed 底色是否等于相邻 cell」是确定性的，且正是用户看到的差异本身。
//   几何只用来确认暗底仍覆盖花名册（那是用户要求补回的左侧背景）。
// ★ ③为什么还要做命中测试：z-index 更大也可能是祖先被裁/被 pointer-events 挡住，
//   只比数字会放过「层级对了但实际点不到」的假通过。

const chrome = process.env.CHROME_PATH;
const CHROME_OK = !!chrome && existsSync(chrome);

async function openFlyPanel(page, server) {
  await page.goto(server.url + '/dev/game-mock.html?variant=bond', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    const bar = document.getElementById('mockbar');
    if (bar) bar.style.display = 'none';
  });
  await page.waitForSelector('.team__row', { timeout: 15000 });
  await new Promise(r => setTimeout(r, 400));
  // 浮窗不是常驻 DOM：点一个**非自己**的花名册行才会挂载（teamPanel.js toggleFly：if (!self)）
  const pt = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.team__row')];
    const row = rows.find(r => !r.classList.contains('is-self')) || rows[1] || rows[0];
    const btn = row.querySelector('.team__btn') || row;
    const b = btn.getBoundingClientRect();
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForFunction(() => !!document.querySelector('.team__fly-bg'), { timeout: 15000 });
  await page.waitForFunction(() => !!document.querySelector('.team__fly-bonds .native-bond-disc'), { timeout: 15000 });
  // ★ 必须等 --fly-left **稳定下来**，只等它「有值」不够。
  //   layout() 会写它不止一次：先按当时的花名册宽度写一个偏小的值（实测 125px），
  //   等「正在查看」眼徽挂上去把花名册撑宽之后，measure() 重测才写成 143.47px。
  //   只判「非空」会在第一次写入后立刻返回 ⇒ .team__fly-meta 落在 139.41 而不是 157.94，
  //   报「等级列没有紧贴花名册右沿」（差 18.53px）。并行跑多个浏览器文件、CPU 争用时必现。
  //   判据改为「连续 3 次采样值相同」，与具体像素无关，视口变了也不用改。
  await page.waitForFunction(() => {
    const fly = document.querySelector('.team__fly');
    const team = document.querySelector('.team');
    const meta = document.querySelector('.team__fly-row--banner .team__fly-meta');
    if (!fly || !team || !meta) return false;
    const cs = getComputedStyle(fly);
    const sig = cs.getPropertyValue('--fly-square').trim() + '|' + cs.getPropertyValue('--fly-left').trim() + '|' + cs.getPropertyValue('--fly-w').trim();
    if (!cs.getPropertyValue('--fly-left').trim() || !cs.getPropertyValue('--fly-square').trim()) return false;
    const tm = team.getBoundingClientRect();
    const mb = meta.getBoundingClientRect();
    if (Math.abs(mb.left - tm.left - tm.width) > 4) return false;
    const w = globalThis;
    w.__flySig = w.__flySig || { last: null, same: 0 };
    if (w.__flySig.last === sig) w.__flySig.same += 1;
    else { w.__flySig.last = sig; w.__flySig.same = 1; }
    return w.__flySig.same >= 3;
  }, { timeout: 15000, polling: 100 });
  await new Promise(r => setTimeout(r, 200));
}

test('the backdrop covers the roster, the level column matches its neighbours, the wheel scrolls, the popup wins', {
  skip: process.env.SP_E2E !== '1' || !CHROME_OK, timeout: 90000,
}, async t => {
  const { startServer } = await import('../../server/index.js');
  const { default: puppeteer } = await import('puppeteer-core');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1264, height: 771, deviceScaleFactor: 1 });
  await openFlyPanel(page, server);

  // ---- ① 暗底连成一片，且等级列与相邻格同底色 ----------------
  const geo = await page.evaluate(() => {
    const bg = document.querySelector('.team__fly-bg');
    const win = document.querySelector('.team__fly-window');
    const team = document.querySelector('.team');
    const row = document.querySelector('.team__fly-row--banner');
    const meta = row.querySelector('.team__fly-meta');
    const cell = row.querySelector('.team__fly-cell');
    const shop = row.querySelector('.team__fly-shop');
    const b = bg.getBoundingClientRect();
    const w = win.getBoundingClientRect();
    const tm = team.getBoundingClientRect();
    const mb = meta.getBoundingClientRect();
    const cb = cell.getBoundingClientRect();
    const rb = row.getBoundingClientRect();
    const cs = el => getComputedStyle(el);
    return {
      bgLeft: +b.left.toFixed(2), bgWidth: +b.width.toFixed(2),
      winWidth: +w.width.toFixed(2),
      teamLeft: +tm.left.toFixed(2), teamWidth: +tm.width.toFixed(2),
      metaX: +mb.left.toFixed(2), metaH: +mb.height.toFixed(2), rowH: +rb.height.toFixed(2),
      metaBg: cs(meta).backgroundColor, cellBg: cs(cell).backgroundColor,
      metaBorder: cs(meta).borderTopWidth + ' ' + cs(meta).borderTopColor,
      cellBorder: cs(cell).borderTopWidth + ' ' + cs(cell).borderTopColor,
      shopBg: shop ? cs(shop).backgroundColor : null,
      cellRight: +cb.right.toFixed(2), metaRight: +mb.right.toFixed(2),
    };
  });
  // ★ 暗底必须回到「覆盖花名册」的原始跨度：左缘从花名册左沿起（允许 1px 内误差）。
  assert.ok(geo.bgLeft <= geo.teamLeft + 1,
    'the backdrop must reach back over the roster (that is the restored left background), got ' + JSON.stringify(geo));
  // 宽度必须同时盖住花名册与浮窗内容
  assert.ok(geo.bgWidth >= geo.teamWidth + geo.winWidth - 2,
    'the backdrop must span roster + flyout as one sheet, got ' + JSON.stringify(geo));
  // ★ 核心判据（用户圈出的那一列）：等级列的底色必须与相邻 cell 逐值相等。
  assert.equal(geo.metaBg, geo.cellBg,
    'the level column must share the neighbouring cell background, got ' + JSON.stringify(geo));
  assert.equal(geo.metaBorder, geo.cellBorder,
    'the level column must share the neighbouring cell border, got ' + JSON.stringify(geo));
  // 只盖住一颗小牌是不够的：必须拉满行高（实测未拉满时 19.1px 对 70px）
  assert.ok(geo.metaH >= geo.rowH - 1,
    'the level column must fill the row height, got ' + JSON.stringify(geo));
  // 徽标自身不得再画第二层底（「块中块」）
  assert.equal(geo.shopBg, 'rgba(0, 0, 0, 0)',
    'the level badge must not repaint its own plate, got ' + JSON.stringify(geo));
  // 等级列仍然紧贴花名册右沿之后（没有因为改底而移位）
  assert.ok(Math.abs(geo.metaX - geo.teamLeft - geo.teamWidth) <= 4,
    'the level column must stay right after the roster, got ' + JSON.stringify(geo));

  // ---- ② 滚轮把圆盘行横向推走 --------------------------
  const wheelBefore = await page.evaluate(() => {
    const cell = document.querySelector('.team__fly-bonds');
    cell.scrollLeft = 0;
    return { sw: cell.scrollWidth, cw: cell.clientWidth, sl: cell.scrollLeft };
  });
  assert.ok(wheelBefore.sw > wheelBefore.cw + 1,
    'this fixture needs a horizontally overflowing bond row, got ' + JSON.stringify(wheelBefore));
  const wheelAfter = await page.evaluate(() => {
    const cell = document.querySelector('.team__fly-bonds');
    const ev = new WheelEvent('wheel', { deltaY: 120, deltaMode: 0, bubbles: true, cancelable: true });
    const notCancelled = cell.dispatchEvent(ev);
    return { sl: cell.scrollLeft, prevented: !notCancelled };
  });
  assert.ok(wheelAfter.sl > 50, 'the wheel must scroll the bond row sideways, got ' + wheelAfter.sl);
  assert.equal(wheelAfter.prevented, true, 'the wheel must be consumed so the page does not also scroll');

  // 反向守卫：没有溢出的格子必须把滚轮让出去（否则会无声吞掉页面滚动）
  const passThrough = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('.team__fly-cell')];
    const flat = cells.find(c => c.scrollWidth <= c.clientWidth + 1);
    if (!flat) return { skipped: true };
    const ev = new WheelEvent('wheel', { deltaY: 120, deltaMode: 0, bubbles: true, cancelable: true });
    const notCancelled = flat.dispatchEvent(ev);
    return { skipped: false, prevented: !notCancelled };
  });
  if (!passThrough.skipped) {
    assert.equal(passThrough.prevented, false,
      'a cell with nothing to scroll must let the wheel through');
  }

  // ---- ③ 弹窗盖在队友面板之上 --------------------------
  const popState = await page.evaluate(async () => {
    const disc = document.querySelector('.team__fly-bonds .native-bond-disc');
    disc.click();
    await new Promise(r => setTimeout(r, 600));
    const pop = document.querySelector('.bpop');
    const team = document.querySelector('.team');
    if (!pop) return { err: 'the bond popup did not open' };
    const cs = getComputedStyle(pop);
    const tcs = getComputedStyle(team);
    const r = pop.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + 6, r.top + r.height / 2);
    return {
      popZ: Number(cs.zIndex), teamZ: Number(tcs.zIndex),
      hitInsidePop: hit ? !!hit.closest('.bpop') : null,
    };
  });
  assert.ok(!popState.err, popState.err);
  assert.ok(popState.popZ > popState.teamZ,
    'the popup must sit above the team panel: ' + JSON.stringify(popState));
  assert.equal(popState.hitInsidePop, true,
    'the popup must actually be hit-testable above the panel, got ' + JSON.stringify(popState));
});
