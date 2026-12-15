import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { startServer } from '../../server/index.js';

const chrome = process.env.CHROME_PATH;
const catalog = new URL('../../public/assets/lobby/catalog.json', import.meta.url);
const nativeIndex = new URL('../../public/assets/lobby/native/files.json', import.meta.url);
const enabled = process.env.SP_E2E === '1' && chrome && existsSync(chrome) && existsSync(catalog);

test('the lobby assistant switches without drawing static previews, renders path chains and falls back after a failed load', { skip: !enabled, timeout: 60000 }, async t => {
  const data = JSON.parse(readFileSync(catalog, 'utf8'));
  const angel = 'char_1041_angel2';
  const ling = 'char_2023_ling';
  const dusk = 'char_2015_dusk';
  const skin = 'char_2023_ling@nian#12';
  if (![angel, ling, skin, dusk].every(id => data.actors.some(a => a.id === id && a.dynamic))) return t.skip('needs the local assistant packs');
  const server = await startServer({ host: '127.0.0.1', port: 0, quiet: true });
  t.after(() => server.close());
  const { default: puppeteer } = await import('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--enable-unsafe-swiftshader'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900 });
  const sample = data.actors.find(a => a.id === angel);
  const duskPreview = data.actors.find(a => a.id === dusk).image;
  const localSkin = `${angel}@local-preview`;
  data.actors.push({ id: localSkin, baseId: angel, name: 'Local portrait fixture', portrait: { image: sample.image, skeleton: sample.dynamic } });
  let failDusk = false;
  await page.setRequestInterception(true);
  page.on('request', async req => {
    if (new URL(req.url()).pathname === '/assets/lobby/catalog.json') {
      return req.respond({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    }
    if (failDusk && /dyn_illust_char_2015_dusk\.skel/.test(req.url())) return req.abort('failed');
    if (/dyn_illust_char_(1041_angel2|2023_ling_nian_12)\.skel/.test(req.url())) await new Promise(resolve => setTimeout(resolve, 700));
    return req.continue();
  });
  await page.evaluateOnNewDocument((angel, ling, skin, watchedPreviews) => {
    localStorage.setItem('sp.name', 'Assistant test');
    sessionStorage.setItem('sp.entered', '1');
    localStorage.setItem('sp.pref.settings', '{"lobbyIntro":false}');
    localStorage.setItem('sp.pref.lobby.actor', JSON.stringify(angel));
    localStorage.setItem('sp.pref.skins', JSON.stringify({ [ling]: skin }));
    const paths = new Set(watchedPreviews.map(src => new URL(src, location.href).pathname));
    window.staticPortraitDraws = [];
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
      if (this.canvas.parentElement?.classList.contains('lobby-scene') && image instanceof HTMLImageElement && image.src) {
        const path = new URL(image.src).pathname;
        if (paths.has(path)) window.staticPortraitDraws.push(path);
      }
      return drawImage.call(this, image, ...args);
    };
  }, angel, ling, skin, [sample.image, data.actors.find(a => a.id === skin).image, duskPreview]);
  await page.goto(server.url);
  const loaded = id => page.waitForFunction(value => document.querySelector('.lobby-dynamic-assistant')?.dataset.loaded === value, {}, id);
  const poseHeading = name => page.evaluate(name => {
    const { spine, app } = document.querySelector('.lobby-dynamic-assistant')._renderer;
    app.stop();
    spine.state.clearTracks();
    spine.skeleton.setToSetupPose();
    spine.state.setAnimation(0, 'Idle', true).trackTime = 1.5;
    spine.update(0);
    const { a, b } = spine.skeleton.findBone(name).matrix;
    app.start();
    return Math.atan2(b, a) * 180 / Math.PI;
  }, name);
  const expectHeading = async (name, expected) => assert.ok(Math.abs(await poseHeading(name) - expected) < 4, name);
  const legFrames = () => page.evaluate(() => {
    const stage = document.querySelector('.lobby-dynamic-assistant');
    const { spine, app } = stage._renderer;
    app.stop();
    const frames = [0, 0.5, 1.5, 3].map(time => {
      spine.state.clearTracks();
      spine.skeleton.setToSetupPose();
      spine.state.setAnimation(0, 'Idle', true).trackTime = time;
      spine.update(0);
      app.render();
      return spine.skeleton.slots.filter(s => /^Angel_[LR]_(Leg|Calf|Foot)$/.test(s.data.name)).map(slot => {
        const mesh = slot.getAttachment();
        const vertices = new Float32Array(mesh.worldVerticesLength);
        mesh.computeWorldVertices(slot, 0, vertices.length, vertices, 0, 2);
        return Array.from(vertices, n => Math.round(n * 100));
      });
    });
    app.start();
    return frames;
  });
  await loaded(angel);
  await expectHeading('Angel_L_Leg', -101);
  const initialLegFrames = await legFrames();
  assert.ok(initialLegFrames.every(frame => frame.length === 6 && frame.every(vertices => vertices.length > 0)));
  await page.evaluate(() => {
    const stage = document.querySelector('.lobby-dynamic-assistant');
    window.assistantCanvas = stage._app.view;
    window.assistantGL = stage._app.renderer.gl;
  });
  await page.click('button.home-tool[title="背景替换"]');
  const select = id => page.click(`button[data-assistant-id="${id}"]`);
  await select(ling);
  await page.waitForFunction((pending, current) => {
    const stage = document.querySelector('.lobby-dynamic-assistant');
    return stage?.dataset.pending === pending && stage.dataset.loaded === current;
  }, {}, skin, angel);
  await loaded(skin);
  await page.waitForFunction(async () => {
    const { assistantSkeletonCount } = await import('/js/ui/assistant/renderer.js');
    const cached = Object.keys(window.PIXI.Assets.loader.promiseCache);
    return assistantSkeletonCount() === 1 && !cached.some(url => url.includes('/assistant/char_1041_angel2/'));
  }, { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector('.lobby-dynamic-assistant')?.dataset.effects === 'ready');
  assert.deepEqual(await page.evaluate(() => {
    const stage = document.querySelector('.lobby-dynamic-assistant');
    const effects = stage._effects;
    stage._app.render();
    return { foreground: effects.items[1].length, plate: Boolean(stage._backdrop), same: stage._app.view === window.assistantCanvas };
  }), { foreground: 0, plate: false, same: true });
  await expectHeading('U_Ling_Dragon_Dw', 149);
  const interaction = await page.evaluate(async () => {
    const stage = document.querySelector('.lobby-dynamic-assistant');
    const effects = stage._effects;
    const source = await effects.lib.descriptor(effects.key);
    const distortion = source.nodes.find(node => node.name === 'disturb_01');
    if (!distortion) return null;
    const action = effects.defs.get(3);
    const material = distortion.particleSystemRenderer.materials[0];
    const { spine, app } = stage._renderer;
    app.stop();
    spine.state.setAnimation(0, 'Interact', false).trackTime = 6;
    spine.update(0);
    effects.play(3);
    const active = effects.effects.find(fx => fx.data === 3);
    for (let i = 0; i < 180; i++) active.update(1 / 30);
    app.render();
    return { skipped: action.material(material, false) === null, drawn: effects.items.flat().some(item => item.node === distortion.id) };
  });
  assert.deepEqual(interaction, { skipped: true, drawn: false });
  await select(angel);
  await loaded(angel);
  assert.deepEqual(await page.evaluate(() => window.staticPortraitDraws), [], 'cold load and switches must not paint a static portrait');
  assert.equal(await page.evaluate(() => document.querySelector('.lobby-dynamic-assistant')._app.renderer.gl === window.assistantGL), true);
  assert.deepEqual(await legFrames(), initialLegFrames, 'switching away and back must preserve the sampled leg meshes');

  failDusk = true;
  await select(dusk);
  await page.waitForFunction(() => document.querySelector('.lobby-dynamic-assistant')?.dataset.error);
  assert.deepEqual(await page.evaluate(() => {
    const stage = document.querySelector('.lobby-dynamic-assistant');
    return { dynamic: Boolean(stage.dataset.loaded), reused: stage._app.view === window.assistantCanvas };
  }), { dynamic: false, reused: true });
  await page.keyboard.press('Escape');
  await page.waitForFunction(src => window.staticPortraitDraws.includes(new URL(src, location.href).pathname), {}, duskPreview);
  await page.click('button.home-tool[title="背景替换"]');
  await select(angel);
  await loaded(angel);
  await page.evaluate(() => [...document.querySelectorAll('.background-picker__skinlist button')]
    .find(button => button.textContent.trim() === 'Local portrait fixture').click());
  await loaded(localSkin);
  assert.equal(await page.evaluate(id => JSON.parse(localStorage.getItem('sp.pref.lobby.portraitSkins')).char_1041_angel2 === id, localSkin), true);
  await page.evaluate(() => [...document.querySelectorAll('.background-picker__skinlist button')]
    .find(button => button.textContent.trim() === '默认').click());
  await loaded(angel);

  const skadi = 'char_1012_skadi2';
  for (const [id, bone, heading] of [
    [`${skadi}@boc#4`, 'Skadi_L_Leg_la', -121],
    [`${skadi}@iteration#2`, 'Skadi_R_Leg2', -89],
  ]) {
    if (!data.actors.some(actor => actor.id === id && actor.dynamic)) continue;
    await page.evaluate(async (actor, skin) => (await import('/js/ui/skins.js')).setSkin(actor, skin), skadi, id);
    await select(skadi);
    await loaded(id);
    await expectHeading(bone, heading);
  }

  for (const [actor, skin] of [
    ['char_1023_ghost2', 'char_1023_ghost2@boc#6'],
    ['char_1035_wisdel', 'char_1035_wisdel@sale#14'],
  ]) {
    if (!data.actors.some(entry => entry.id === skin && entry.backdrop)) continue;
    await page.evaluate(async (id, appearance) => (await import('/js/ui/skins.js')).setSkin(id, appearance), actor, skin);
    await select(actor);
    await loaded(skin);
    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 800 }]) {
      await page.setViewport(viewport);
      await page.waitForFunction(() => {
        const stage = document.querySelector('.lobby-dynamic-assistant');
        const image = stage._backdrop;
        if (!image) return false;
        const { artworkSize, layout, app } = stage._renderer;
        const { width, height, left } = image.style;
        const w = Number.parseFloat(width), h = Number.parseFloat(height);
        return app.renderer.screen.width === stage.clientWidth && app.renderer.screen.height === stage.clientHeight &&
          w > 0 && h > 0 && w <= artworkSize.width + .01 && h <= artworkSize.height + .01 &&
          w < stage.clientWidth && Math.abs(Number.parseFloat(left) + w / 2 - layout.subjectX) < .01;
      }, { timeout: 8000 });
    }
  }

  const shu = 'char_2025_shu';
  const prefabs = existsSync(nativeIndex) ? JSON.parse(readFileSync(nativeIndex, 'utf8')).groups?.['fx/prefabs'] : {};
  for (const [id, scenery] of [
    [`${shu}@nian#11`, ['bg_zhuozi', 'bg_shan_01', 'bg_shui']],
    [`${shu}@nlc#1`, ['bg_01', 'bg_02', 'water_01']],
  ]) {
    if (!prefabs?.[id] || !data.actors.some(entry => entry.id === id && entry.dynamic)) continue;
    await page.evaluate(async (actor, appearance) => (await import('/js/ui/skins.js')).setSkin(actor, appearance), shu, id);
    await select(shu);
    await loaded(id);
    await page.waitForFunction(() => document.querySelector('.lobby-dynamic-assistant')?.dataset.effects === 'ready');
    const rendered = await page.evaluate(async scenery => {
      const stage = document.querySelector('.lobby-dynamic-assistant');
      const effects = stage._effects;
      const source = await effects.lib.descriptor(effects.key);
      stage._app.render();
      const drawn = new Set(effects.items[0].map(item => source.nodes[item.node]?.name));
      return { missing: scenery.filter(name => !drawn.has(name)), overlay: Boolean(stage._backdrop) };
    }, scenery);
    assert.deepEqual(rendered, { missing: [], overlay: false });
  }
});
