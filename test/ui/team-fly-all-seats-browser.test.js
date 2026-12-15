import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

// 用户 2026-12-13（两条要求，一个缺陷的两面）：
// ① 「所有人的盟约信息和干员信息都展示出来，不要点那个展示哪个」；
// ② 「在队友信息面板点开对方的干员，弹出来的干员信息面板盟约像盟约信息面板至于最上层」。
//
// ★ 为什么必须用 ?variant=fly：既有的 ?variant=bond 点的是**顶栏** .bslot .bond，压根没打开队友浮窗，
//   用它回归本缺陷会永远通过 —— 那是上一轮误判的形态。
// ★ 为什么这条必须是真 Chrome：静态用例只能钉声明，量不出「四行是不是都真有数据」与
//   「该点的地方点得到」。上一轮已实测 .dpanel 与浮窗重叠 54.4%，且盟约 chip 的入口就在 .dpanel 里 ——
//   层级不对时真实鼠标根本点不进 chip（element.click() 会绕过命中测试，假的通过）。

const chrome = process.env.CHROME_PATH;
const CHROME_OK = !!chrome && existsSync(chrome);

async function openFly(page, server) {
  await page.goto(server.url + '/dev/game-mock.html?variant=fly&cb=' + Date.now(), { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => { const b = document.getElementById('mockbar'); if (b) b.style.display = 'none'; });
  await page.waitForSelector('.team__row', { timeout: 20000 });
  await page.waitForFunction(() => !!document.querySelector('.team.has-fly'), { timeout: 20000 });
  await page.waitForFunction(() => !!document.querySelector('.team__fly-bonds .native-bond-disc'), { timeout: 20000 });
  await page.waitForFunction(() => !!document.querySelector('.team__fly-ops .team__fly-op'), { timeout: 20000 });
  // 等 layout() 的 --fly-square / --fly-left **稳定**（它会写不止一次：眼徽撑宽花名册后会重测），
  // 别用固定延时 —— 并行跑多个浏览器文件时会被 CPU 争用打穿。
  await page.waitForFunction(() => {
    const fly = document.querySelector('.team__fly');
    if (!fly) return false;
    const cs = getComputedStyle(fly);
    const sq = cs.getPropertyValue('--fly-square').trim();
    const left = cs.getPropertyValue('--fly-left').trim();
    if (!sq || !left) return false;
    const sig = sq + '|' + left + '|' + cs.getPropertyValue('--fly-w').trim();
    const w = globalThis;
    w.__flySig = w.__flySig || { last: null, same: 0 };
    if (w.__flySig.last === sig) w.__flySig.same += 1;
    else { w.__flySig.last = sig; w.__flySig.same = 1; }
    return w.__flySig.same >= 3;
  }, { timeout: 20000, polling: 100 });
  await new Promise(r => setTimeout(r, 200));
}

test('every flyout row shows bonds and operators, not just the watched one', {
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
  await openFly(page, server);

  const rows = await page.evaluate(() => [...document.querySelectorAll('.team__fly-row--banner')].map((r) => ({
    self: r.classList.contains('is-self'),
    discs: r.querySelectorAll('.team__fly-bonds .native-bond-disc').length,
    ops: r.querySelectorAll('.team__fly-ops .team__fly-op').length,
  })));
  // 全员同展：每一行都必须有盟约，且队友行必须有干员。
  assert.ok(rows.length >= 2, 'the flyout must list every seat, got ' + rows.length);
  for (const [i, r] of rows.entries()) {
    assert.ok(r.discs > 0, 'row ' + i + ' must show its bonds (all seats, not just the watched one)');
  }
  const teammates = rows.filter(r => !r.self);
  assert.ok(teammates.length >= 2, 'the fixture needs at least two teammate rows, got ' + teammates.length);
  for (const [i, r] of teammates.entries()) {
    assert.ok(r.ops > 0, 'teammate row ' + i + ' must show operators without visiting their board');
  }
  // ★ 反向守卫：缺陷形态是「只有一行有干员」。若只剩一行有数据，这条会立刻红。
  const withOps = rows.filter(r => r.ops > 0).length;
  assert.ok(withOps >= rows.length - 1,
    'every seat but at most one must have operators (was: only the on-screen board did), got ' + JSON.stringify(rows));

  // ★ 锚定数据来源：队友行的干员数必须等于 m.peek 里该座位的长度。
  //   这条把「来源是 peek」钉在端到端层 —— 否则将来有人把 flyOpsFor 的 onField 放宽 / 收紧，
  //   干员数变了但「每行都有」仍成立，本用例会假通过。
  //   ★ 但仍要说明：**优先级**（peek 赢过屏上那份）只有单元层能区分，见 team-fly-all-seats.test.js ——
  //     这里的夹具 base 只给自己出数据，队友全来自 peek，覆盖顺序改回去也测不出来。
  const fromPeek = await page.evaluate(() => {
    const peek = globalThis.__MOCK__?.store?.get?.()?.match?.peek || {};
    return Object.fromEntries(Object.entries(peek).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]));
  });
  const seats = await page.evaluate(() => [...document.querySelectorAll('.team__fly-row--banner')]
    .map(r => ({ self: r.classList.contains('is-self'), ops: r.querySelectorAll('.team__fly-ops .team__fly-op').length })));
  for (const [i, r] of seats.entries()) {
    if (r.self) continue;
    const lens = Object.values(fromPeek);
    assert.ok(lens.includes(r.ops),
      'teammate row ' + i + ' operator count must come from m.peek, got ' + r.ops + ' vs peeks ' + JSON.stringify(fromPeek));
  }
});

test('the operator card stacks above the teammate panel and its bond chips are clickable', {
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
  await openFly(page, server);

  // 点开一个队友的干员卡（浮窗行内的干员格）
  const pt = await page.evaluate(() => {
    const row = [...document.querySelectorAll('.team__fly-row--banner')]
      .find(r => !r.classList.contains('is-self') && r.querySelector('.team__fly-ops .team__fly-op'));
    const cell = row.querySelector('.team__fly-ops .team__fly-op');
    const b = cell.getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
  });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForSelector('.dpanel', { timeout: 15000 });
  await new Promise(r => setTimeout(r, 500));

  const geo = await page.evaluate(() => {
    const dp = document.querySelector('.dpanel');
    const team = document.querySelector('.team.has-fly');
    const b = dp.getBoundingClientRect();
    const cx = Math.round(b.left + b.width / 2);
    const cy = Math.round(b.top + b.height / 2);
    const hit = document.elementFromPoint(cx, cy);
    const chips = [...dp.querySelectorAll('.dbond')].map((chip) => {
      const cb = chip.getBoundingClientRect();
      const h = document.elementFromPoint(Math.round(cb.left + cb.width / 2), Math.round(cb.top + cb.height / 2));
      return { inside: dp.contains(h) };
    });
    return {
      dpZ: getComputedStyle(dp).zIndex, teamZ: getComputedStyle(team).zIndex,
      cx, cy, hitInside: dp.contains(hit), hitClass: hit?.className || null,
      chips, chipCount: dp.querySelectorAll('.dbond').length,
    };
  });
  // ② 层级：干员卡必须与盟约弹窗同级（13），高于队友面板（12）
  assert.equal(Number(geo.dpZ), 13, 'the operator card must sit at 13, got ' + geo.dpZ);
  assert.ok(Number(geo.dpZ) > Number(geo.teamZ),
    'the card must outrank the expanded teammate panel (' + geo.teamZ + '), got ' + geo.dpZ);
  // ★ 命中测试：层级数字更大也可能被祖先裁掉或 pointer-events 挡住
  assert.equal(geo.hitInside, true,
    'the middle of the card must be hit by the card itself, got ' + geo.hitClass);
  assert.ok(geo.chipCount > 0, 'the card must render bond chips');
  for (const [i, c] of geo.chips.entries()) {
    assert.equal(c.inside, true, 'bond chip ' + i + ' must be reachable by a real pointer');
  }

  // ★ 决定性证据：用真实鼠标点第一个 chip，盟约弹窗必须打开。
  //   （层级不对时这里什么都不会发生 —— element.click() 会绕过命中测试，所以不能用它。）
  const chipPt = await page.evaluate(() => {
    const chip = document.querySelector('.dpanel .dbond');
    const b = chip.getBoundingClientRect();
    return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) };
  });
  await page.mouse.click(chipPt.x, chipPt.y);
  await new Promise(r => setTimeout(r, 700));
  const popped = await page.evaluate(() => {
    const pop = document.querySelector('.bpop');
    return { exists: !!pop, z: pop ? getComputedStyle(pop).zIndex : null };
  });
  assert.equal(popped.exists, true,
    'a real mouse click on a bond chip must open the bond popup (it is behind the flyout when the ladder is wrong)');
  // 弹窗仍须高于队友面板，但低于整屏覆盖层
  assert.ok(Number(popped.z) > Number(geo.teamZ), 'the popup must still outrank the panel, got ' + popped.z);
  assert.ok(Number(popped.z) < 20, 'the popup must stay below the full-screen overlays, got ' + popped.z);
});
