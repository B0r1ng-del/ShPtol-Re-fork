import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bondDiscAppearance } from '../../public/js/ui/nativeAutocheUi.js';


test('bond discs distinguish empty, partial, active and disabled states', () => {
  assert.deepEqual(bondDiscAppearance(), { state: 'inactive', progress: 0 });
  assert.deepEqual(bondDiscAppearance({ members: 2, required: 8 }), { state: 'inactive', progress: 25 });
  assert.deepEqual(bondDiscAppearance({ active: true, members: 2, required: 8 }), { state: 'active', progress: 100 });
  assert.deepEqual(bondDiscAppearance({ active: true, disabled: true }), { state: 'disabled', progress: 0 });
});

const chrome = process.env.CHROME_PATH;
for (const blocked of [false, true]) test(`HUD discs with bitmap requests ${blocked ? 'blocked' : 'enabled'}`, {
  skip: process.env.SP_E2E !== '1' || !chrome || !existsSync(chrome), timeout: 45000,
}, async t => {
  const { startServer } = await import('../../server/index.js');
  const { default: puppeteer } = await import('puppeteer-core');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  const badImages = [];
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (/\/bond_\d+_\d+\.png|\/bond-status\/.*-(?:in)?active\.png/.test(request.url())) {
      badImages.push(request.url());
      if (blocked) return request.abort();
    }
    return request.continue();
  });
  await page.goto(server.url);
  await page.evaluate(async () => {
    const { h, render } = await import('/vendor/preact.module.js');
    const { NativeBondDisc } = await import('/js/ui/nativeAutocheUi.js');
    const mock = document.createElement('div');
    mock.id = 'bond-states-test';
    mock.className = 'gm';
    mock.style.cssText = 'position:fixed;z-index:99999;left:15%;top:20%;padding:24px;display:flex;gap:12px;background:#202830';
    document.querySelectorAll('body > *').forEach(node => node.setAttribute('hidden', ''));
    document.body.append(mock);
    document.documentElement.dataset.regulationBattleTheme = 'ac_n_initial';
    const strip = document.createElement('div');
    strip.className = 'bstrip';
    strip.style.cssText = 'display:flex;gap:10px;height:auto;width:auto';
    mock.append(strip);
    render([
      h(NativeBondDisc, { name: '谢拉格', icon: '/assets/bond/kjeragShip.png', active: true, layers: 5, required: 3, tier: 1, maxTier: 3 }),
      h(NativeBondDisc, { name: '坚守', icon: '/assets/bond/steadShip.png', active: false, layers: 1, members: 1, required: 2 }),
      h(NativeBondDisc, { name: '坚守', icon: '/assets/bond/steadShip.png', disabled: true }),
    ], strip);
  });
  await page.waitForSelector('#bond-states-test .native-bond-disc__face[data-state="active"]', { visible: true });
  const faces = await page.$$eval('#bond-states-test .native-bond-disc__face', nodes => nodes.map(node => ({
    state: node.dataset.state,
    fill: Number.parseFloat(node.style.getPropertyValue('--bond-fill')),
    ring: getComputedStyle(node, '::before').backgroundImage,
    cuts: getComputedStyle(node, '::before').maskImage,
    glow: getComputedStyle(node).filter,
    width: node.getBoundingClientRect().width,
  })));
  assert.deepEqual(faces.map(({ state }) => state), ['active', 'inactive', 'disabled']);
  assert.equal(faces[0].fill, 100);
  assert.equal(faces[1].fill, 50);
  assert.equal(faces[2].fill, 0);
  assert.ok(faces.every(({ width, ring }) => width > 0 && ring.startsWith('conic-gradient(')));
  assert.notEqual(faces[0].ring, faces[1].ring);
  assert.match(faces[0].cuts, /repeating-conic-gradient.*120deg/);
  assert.match(faces[1].cuts, /repeating-conic-gradient.*180deg/);
  assert.match(faces[0].glow, /drop-shadow/);
  assert.equal(faces[1].glow, 'none');
  const centered = await page.$$eval('#bond-states-test .native-bond-disc__glyph', nodes => nodes.map(node => {
    const icon = node.getBoundingClientRect(), face = node.parentElement.getBoundingClientRect();
    return getComputedStyle(node).maskImage.startsWith('url(') &&
      Math.abs(icon.left + icon.width / 2 - face.left - face.width / 2) < .1 &&
      Math.abs(icon.top + icon.height / 2 - face.top - face.height / 2) < .1;
  }));
  assert.deepEqual(centered, [true, true, true]);
    // ★ 2026-12-13：圆盘按原版盘距的 40% 渲染（80% → 64% → 56% → 40%）。这里量真实几何，
  // 不是读 CSS 字符串 —— 静态用例只管声明自洽，这条管它真的生效。
  const discScale = await page.$$eval('#bond-states-test .native-bond-disc', nodes => nodes.map(node => {
    const disc = node.getBoundingClientRect();
    const face = node.querySelector('.native-bond-disc__face').getBoundingClientRect();
    const after = getComputedStyle(node, '::after');
    const tier = node.querySelector('.native-bond-disc__tier');
    const tierBox = tier ? tier.getBoundingClientRect() : null;
    return {
      zoom: Number.parseFloat(getComputedStyle(node).zoom),
      discW: disc.width, faceW: face.width,
      touchW: Number.parseFloat(after.width), touchPE: after.pointerEvents,
      tierRatio: tierBox ? (tierBox.bottom - face.top) / face.width : null,
    };
  }));
  assert.ok(discScale.every(d => Math.abs(d.zoom - 0.649411765) < 1e-6), 'every disc renders at 55.2% of the native pitch: ' + discScale.map(d => d.zoom).join(','));
  const discRatio = discScale[0].faceW / discScale[0].discW;
  assert.ok(discScale.every(d => Math.abs(d.faceW / d.discW - discRatio) < 0.01), 'the face keeps its share of the button box');
  assert.ok(discScale.every(d => d.touchW >= 44), 'the ::after touch layer stays above 44px: ' + discScale.map(d => d.touchW).join(','));
  assert.ok(discScale.every(d => d.touchPE === 'auto'), 'the touch layer must opt back into pointer events');

  // 用户要求字体与【】各放大 20%，但它们在 nativeLayer 的 transform: scale() 内部，容器已带过 1.15。
  // 字体按设计值 16.7px 写入（16.7 = 16 × 1.2 / 1.15 附近）。这个设计值不随 zoom 换档变 ——
  // 它是「字体相对圆盘」的固定比值，zoom 涨了字体自动同比涨，所以本轮 zoom ×1.2 后它仍是 16.7。
  const textBox = await page.$$eval('#bond-states-test .native-bond-disc [data-native-path$="/text_name"]', nodes => {
    const t = nodes[0];
    if (!t) return null;
    const disc = t.closest('.native-bond-disc');
    const face = disc.querySelector('.native-bond-disc__face').getBoundingClientRect();
    const cs = getComputedStyle(t);
    return {
      fontPx: Number.parseFloat(cs.fontSize),
      faceW: face.width,
      shadow: cs.textShadow,
      gap: t.getBoundingClientRect().y - face.bottom,
    };
  });
  assert.ok(textBox, 'the fixture must render a name label');
  // 名字字号在 16.7px（= 16 x 1.2 / 1.15 的容器补偿值）基础上再 +15% => 19.2px（用户要求）。
  assert.ok(Math.abs(textBox.fontPx - 19.2) < 0.05, 'the name font must be written as 19.2px (16.7 x 1.15), got ' + textBox.fontPx);
  assert.ok(textBox.shadow && textBox.shadow !== 'none', 'the name must carry a shadow, got ' + textBox.shadow);
  assert.ok(
    Math.abs(textBox.gap - 8) < 1.5,
    'the name must sit ~8px below the disc face, got ' + textBox.gap.toFixed(2) + 'px',
  );

  // 选中框：只有 selected=true 时 bind 才把 group_select show 出来。
  const selFrame = await page.evaluate(async () => {
    const { h, render } = await import('/vendor/preact.module.js');
    const { NativeBondDisc } = await import('/js/ui/nativeAutocheUi.js');
    const host = document.createElement('div');
    host.id = 'bond-selected-test';
    host.className = 'gm';
    host.style.cssText = 'position:fixed;z-index:99998;left:15%;top:45%;padding:24px;background:#202830';
    document.documentElement.dataset.regulationBattleTheme = 'ac_n_initial';
    const strip = document.createElement('div');
    strip.className = 'bstrip';
    strip.style.cssText = 'display:flex;gap:10px;height:auto;width:auto';
    host.append(strip);
    document.body.append(host);
    render(h(NativeBondDisc, { name: '谢拉格', icon: '/assets/bond/kjeragShip.png', active: true, layers: 5, required: 3, tier: 1, maxTier: 3, selected: true }), strip);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const LEFT = host.querySelector('[data-native-path$="/frame_left"]');
    const RIGHT = host.querySelector('[data-native-path$="/frame_right"]');
    const disc = host.querySelector('.native-bond-disc');
    if (!LEFT || !RIGHT) return { found: false };
    const lb = LEFT.getBoundingClientRect(), rb = RIGHT.getBoundingClientRect();
    return {
      found: true,
      leftH: lb.height, rightH: rb.height,
      gap: lb.left - rb.right,
      leftScale: getComputedStyle(LEFT).scale, rightScale: getComputedStyle(RIGHT).scale,
      rightTransform: getComputedStyle(RIGHT).transform,
      zoom: Number.parseFloat(getComputedStyle(disc).zoom),
      glowRendered: !!host.querySelector('[data-native-path$="/group_select/glow"]'),
      groupSelectRendered: !!host.querySelector('[data-native-path$="/group_select"]'),
    };
  });
  assert.ok(selFrame.found, 'a selected disc must render both selection brackets');
  assert.ok(Math.abs(selFrame.leftH - selFrame.rightH) < 0.6, 'the two brackets must stay symmetric: ' + selFrame.leftH + ' vs ' + selFrame.rightH);
  // computed 的 scale 只报独立属性；镜像 -1 在 transform 里（nativeRectStyle 写的 scale(-1,1)），两者并列合成。
  assert.match(selFrame.leftScale, /^1\.356/, 'the left bracket must carry the 1.2/1.15 x 1.3 = 1.356521 growth, got ' + selFrame.leftScale);
  assert.match(selFrame.rightScale, /^1\.356/, 'the right bracket gains the same 1.356521, got ' + selFrame.rightScale);
  assert.match(selFrame.rightTransform, /^matrix\(-1,\s*0,\s*0,\s*1,\s*0,\s*0\)/, 'the x mirror must stay in transform, got ' + selFrame.rightTransform);
  {
    // 隔层换算（zoom x transform x 独立 scale）容易把系数乘重一次，所以这里自校准：
    // 只把 zoom 退回上一档 46%（scale 保持现值），量到的就是上一轮的括号高度；
    // 两者之比必须正好是 1.2 —— 这正是用户这一轮要的「整体放大 20%」。
    // 两级自校准，避开隔层换算（zoom x transform x 独立 scale）乘重系数：
    // ① 只把 zoom 退回上一档 46%、scale 不动 ⇒ 得圆盘那一步的 1.2
    // ② 再把 scale 退回 1.043478 ⇒ 得括号自己的 1.3
    const twoStep = await page.evaluate(() => {
      const host = document.getElementById('bond-selected-test');
      const disc = host.querySelector('.native-bond-disc');
      const L = host.querySelector('[data-native-path$="/frame_left"]');
      const keepZoom = disc.style.zoom, keepScale = L.style.scale;
      const now = L.getBoundingClientRect().height;
      disc.style.zoom = '0.541176471';
      const zoomBack = L.getBoundingClientRect().height;
      L.style.scale = '1.043478';
      const bothBack = L.getBoundingClientRect().height;
      L.style.scale = keepScale;
      disc.style.zoom = keepZoom;
      return { now, zoomBack, bothBack };
    });
    const zoomStep = twoStep.now / twoStep.zoomBack;
    assert.ok(Math.abs(zoomStep - 1.2) < 0.01, 'the overall 20% must show on the brackets too, got ' + zoomStep.toFixed(4) + 'x');
    const bracketStep = twoStep.zoomBack / twoStep.bothBack;
    assert.ok(Math.abs(bracketStep - 1.3) < 0.01, 'the brackets themselves must be 1.3x above their previous scale, got ' + bracketStep.toFixed(4) + 'x');
  }

  // select_glow 贴图 alpha 上限 56/255、颜色 rgb(14,227,190)，本身就是薄荷绿。normal 是色罩、screen 是提亮，
  // 深灰盘上两种写法都留一层浅绿（用户两次实机都判定「还是盖着」）⇒ 最终不渲染这一层。
  assert.equal(selFrame.glowRendered, false, 'the group_select glow must not be in the DOM at all');
  // 关掉 glow 不能连带关掉 group_select —— 括号靠它显示。
  assert.equal(selFrame.groupSelectRendered, true, 'group_select itself must still render: it owns the brackets');

  // 用户要求两个【】的间距 = 50px（左右括号内缘之间的净空）。
  // 位移走 calc(15.75px x ±1)，固定设计单位，所以这条量的就是它真的落地了。
  assert.ok(Math.abs(selFrame.gap - 50) < 0.5, 'the two brackets must sit 50px apart, measured ' + selFrame.gap.toFixed(2) + 'px');
  // 括号外缘会超出条带（半盘距 36.48 < 49.89），所以条带不能横向裁切。
  const stripOverflow = await page.evaluate(() => {
    const host = document.getElementById('bond-selected-test');
    const strip = host.querySelector('.bstrip');
    return getComputedStyle(strip).overflowX;
  });
  assert.notEqual(stripOverflow, 'clip', 'the strip must not clip the pushed brackets, got ' + stripOverflow);
  // 徽标净高用 vw/dvh 算、盘面用 nativeScale 算，两者随视口的斜率不同 ⇒ 叠压比与视口相关，
  // 不能写成固定常数（1600×1000 下是 .219，1264×771 下是 .302）。这里只钉一件确定的事：
  // 同一个视口里，徽标净高 / 盘面直径 与 zoom 无关 —— 也就是 zoom 只缩显示，不改比例。
  const tiered = discScale.filter(d => d.tierRatio != null);
  assert.ok(tiered.length > 0, 'the fixture renders at least one disc with a tier badge');
  const ratio = tiered[0].tierRatio;
  assert.ok(tiered.every(d => Math.abs(d.tierRatio - ratio) < 1e-6), 'every tier badge shares one ratio: ' + tiered.map(d => d.tierRatio.toFixed(4)).join(','));
  const backTo80 = await page.$$eval('#bond-states-test .native-bond-disc', nodes => { 
    nodes.forEach(n => { n.style.zoom = '0.941176471'; });
    const out = nodes.map(n => { const f = n.querySelector('.native-bond-disc__face').getBoundingClientRect(); const t = n.querySelector('.native-bond-disc__tier'); return t ? (t.getBoundingClientRect().bottom - f.top) / f.width : null; }).filter(v => v != null);
    nodes.forEach(n => { n.style.zoom = ''; });
    return out;
  });
  assert.ok(backTo80.every(v => Math.abs(v - ratio) < 0.01), 'zooming back to 80% keeps the same tier/face ratio: ' + backTo80.map(v => v.toFixed(4)).join(','));
await page.waitForFunction(() => [...document.querySelectorAll('#bond-states-test img')].every(img => img.complete));
  assert.ok(badImages.some(url => url.endsWith('/bond_1_0.png')));
  if (!blocked) await page.waitForSelector('#bond-states-test .native-bond-disc__face[data-bitmap="1"]', { timeout: 5000 });
  assert.equal((await page.$$('#bond-states-test [data-bitmap="1"]')).length, blocked ? 0 : 3);
  const out = fileURLToPath(new URL('../../.cache/', import.meta.url));
  mkdirSync(out, { recursive: true });
  await (await page.$('#bond-states-test')).screenshot({ path: `${out}bond-disc-${blocked ? 'fallback' : 'states'}.png` });
});
test('the bond discs sit 15px apart in the live strip', {
  skip: process.env.SP_E2E !== '1' || !chrome || !existsSync(chrome), timeout: 45000,
}, async t => {
  const { startServer } = await import('../../server/index.js');
  const { default: puppeteer } = await import('puppeteer-core');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });
  await page.goto(server.url + '/dev/game-mock.html?variant=bond');
  await page.waitForSelector('.bstrip .native-bond-disc', { timeout: 20000 });
  const info = await page.evaluate(() => {
    const strip = document.querySelector('.bstrip');
    const discs = [...strip.querySelectorAll('.native-bond-disc')];
    if (discs.length < 2) return null;
    const rs = discs.map(d => d.getBoundingClientRect());
    return {
      gap: getComputedStyle(strip).gap,
      discW: rs[0].width,
      steps: rs.slice(1).map((r, i) => r.left - rs[i].left),
    };
  });
  assert.ok(info, 'the strip needs at least two discs');
  assert.equal(info.gap, '15px', 'the strip gap must be 15px, got ' + info.gap);
  for (const step of info.steps) {
    assert.ok(Math.abs(step - info.discW - 15) < 0.2, 'pitch ' + step.toFixed(2) + ' must be the box ' + info.discW.toFixed(2) + ' plus 15px');
  }
});

