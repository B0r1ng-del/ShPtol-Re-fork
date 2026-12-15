// test/version-pack-overlay.test.js — 非默认官方版本（V2_1 / V3_1 / V3_1_1）宿主启动、extras 透传与全内容包跨版本叠加验收。

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DATA_DIR, ROOT as SRV_ROOT, getData } from '../server/data.js';
import { startServer } from '../server/index.js';
import { DATA_SHIM_JS } from '../server/http/static.js';
import { createVersionSets } from '../server/versions.js';
import { createMatchHosts } from '../server/match/host/index.js';
import { wireOptions } from '../server/match/host/proxy.js';
import { computeVanillaContent } from '../server/plugins/identity.js';
import { GameData } from '../server/match/gamedata.js';
import { TestClient } from './helpers/wsClient.js';
import {
  DATA_PACK_KEYS,
  PACK_DATA_FILES,
  extractPackCatalog,
  filterRawData,
  hasDataPacksOn,
  overlayPackData,
} from '../shared/packData.js';
import { PACK_KEYS } from '../shared/constants.js';
import { createDataStore } from '../public/js/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSIONS = ['act2autochess@V2_1', 'act3autochess@V3_1', 'act3autochess@V3_1_1'];
const SLUGS = {
  'act2autochess@V2_1': 'act2autochess-v2_1',
  'act3autochess@V3_1': 'act3autochess-v3_1',
  'act3autochess@V3_1_1': 'act3autochess-v3_1_1',
};

function readVersionDir(slug) {
  const out = {};
  const dir = path.join(ROOT, 'data', 'versions', slug);
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    out[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  }
  return out;
}

const ALL_PACKS_ON = Object.freeze(Object.fromEntries(PACK_KEYS.map((k) => [k, true])));
const ALL_PACKS_OFF = Object.freeze(Object.fromEntries(PACK_KEYS.map((k) => [k, false])));

describe('跨版本内容包叠加与版本宿主接线', () => {
  const defaultData = getData();
  const catalog = extractPackCatalog(defaultData);
  const vanilla = computeVanillaContent({
    simDir: path.join(SRV_ROOT, 'server', 'sim'),
    sharedDir: path.join(SRV_ROOT, 'shared'),
    dataDir: DATA_DIR,
    shim: DATA_SHIM_JS,
  });

  test('全部内容包关闭时，overlayPackData 原样返回不拷贝，版本 cs 哈希逐字节不变', () => {
    const versions = createVersionSets({ vanilla, enabled: ['act2autochess', ...VERSIONS], defaultData });
    assert.ok(catalog && Object.keys(catalog.chess).length > 50, 'extractPackCatalog extracts pack chess records');
    for (const vid of VERSIONS) {
      const raw = readVersionDir(SLUGS[vid]);
      assert.equal(hasDataPacksOn(ALL_PACKS_OFF), false);
      assert.equal(overlayPackData(ALL_PACKS_OFF, raw, catalog), raw, `${vid}: all-off returns same reference`);
      assert.ok(versions.csOf(vid), `${vid} has cs`);
      const set = versions.get(versions.csOf(vid));
      assert.ok(set?.extras?.packCatalog, `${vid} host set forwards packCatalog via extras`);
      assert.ok(set?.extras?.tables?.['stages-crisis'], `${vid} forwards stages-crisis`);
      assert.ok(set?.extras?.tables?.['enemies-crisis'], `${vid} forwards enemies-crisis`);
    }
  });

  test('单个内容包与全内容包在 V2_1 / V3_1 / V3_1_1 上均无缺失引用且不破坏复用 ID', () => {
    for (const vid of VERSIONS) {
      const raw = readVersionDir(SLUGS[vid]);
      for (const pk of DATA_PACK_KEYS) {
        const mods = { [pk]: true };
        const overlaid = filterRawData(mods, overlayPackData(mods, raw, catalog));
        const gd = new GameData(overlaid, 'mode_multi_hard', mods);
        assert.ok(Object.keys(gd._chess).length >= Object.keys(raw.chess).length, `${vid}+${pk}: chess loaded`);
        if (pk === 'packRhine') assert.ok(overlaid.bonds.rhineShip, `${vid}+packRhine has rhineShip`);
        if (pk === 'packKazdel') assert.ok(overlaid.bonds.kazdelShip, `${vid}+packKazdel has kazdelShip`);
        if (pk === 'packRem') assert.ok(overlaid.bonds.remShip, `${vid}+packRem has remShip`);
        if (pk === 'packDong') assert.ok(overlaid.bonds.dongShip, `${vid}+packDong has dongShip`);
        if (pk === 'packUrsus') assert.ok(overlaid.bonds.ursusShip?.packId === 'packUrsus', `${vid}+packUrsus uses pack ursusShip`);
        if (pk === 'packBeanstalk') {
          const skgoat = Object.values(overlaid.chess).find((c) => c.charId === 'char_183_skgoat' && !c.isGolden);
          assert.equal(skgoat?.visible, true, `${vid}+packBeanstalk exposes 地灵`);
          assert.equal(skgoat?.isHidden, false, `${vid}+packBeanstalk un-hides 地灵`);
        }
      }

      const allOv = filterRawData(ALL_PACKS_ON, overlayPackData(ALL_PACKS_ON, raw, catalog));
      for (const [cid, c] of Object.entries(allOv.chess)) {
        for (const b of c.bonds || []) assert.ok(Object.hasOwn(allOv.bonds, b), `${vid} ${cid} bond ${b} exists`);
        for (const g of c.garrisonIds || []) assert.ok(Object.hasOwn(allOv.garrisons, g), `${vid} ${cid} garrison ${g} exists`);
        for (const tk of c.tokens || []) {
          const tid = typeof tk === 'string' ? tk : tk?.id;
          if (tid) assert.ok(Object.hasOwn(allOv.tokens, tid), `${vid} ${cid} token ${tid} exists`);
        }
      }
      for (const [bid, b] of Object.entries(allOv.bonds)) {
        for (const m of b.members || []) assert.ok(Object.hasOwn(allOv.chess, m), `${vid} bond ${bid} member ${m} exists`);
      }
      if (vid === 'act2autochess@V2_1') {
        assert.equal(allOv.items.chess_item_6_09_e_a?.name, '变形同构体');
      } else {
        assert.equal(allOv.items.chess_item_6_09_e_a?.name, '汲取者之心', `${vid} reused item id must stay 汲取者之心`);
        // V3_1 / V3_1_1 中已有角色按 (charId, isGolden) 合并，无重复可见卡
        const seen = new Set();
        for (const c of Object.values(allOv.chess)) {
          if (c.visible === false || c.isHidden) continue;
          const k = `${c.charId}:${c.isGolden ? 1 : 0}`;
          assert.equal(seen.has(k), false, `${vid} duplicate visible slot ${k}`);
          seen.add(k);
        }
      }
    }
  });

  test('wireOptions 透传 crisis / arcSeed / workshopBattleModules', () => {
    const out = wireOptions({
      roomCode: 'ABCD',
      mode: 'crisis',
      difficulty: 'HARD',
      version: 'act3autochess@V3_1_1',
      arcSeed: 123456,
      crisis: { mode: 'solo', season: 'arc', tags: ['tag1'] },
      workshopBattleModules: [{ id: 'm1', pack: 'p1', hash: 'h', url: '/u' }],
    });
    assert.equal(out.arcSeed, 123456);
    assert.deepEqual(out.crisis, { mode: 'solo', season: 'arc', tags: ['tag1'] });
    assert.equal(out.workshopBattleModules.length, 1);
  });

  test('客户端 createDataStore 在非默认版本下自动加载叠加目录并响应 setPacks', async () => {
    const store = createDataStore({
      fetch: async (url) => {
        const name = String(url).split('/').pop();
        try {
          const body = fs.readFileSync(path.join(ROOT, 'data', name), 'utf8');
          return { ok: true, status: 200, json: async () => JSON.parse(body) };
        } catch {
          return { ok: false, status: 404, json: async () => ({}) };
        }
      },
    });
    const v311 = readVersionDir('act3autochess-v3_1_1');
    const values = new Map(Object.entries(v311));
    store.setContent({ id: 'v311_test_cs', values });
    store.setPacks({ packRhine: true, packKazdel: true, packUrsus: true });
    await store.ensurePackCatalog();
    assert.ok(store.list('bonds').some((b) => b.bondId === 'rhineShip'), 'client lists rhineShip on V3_1_1');
    assert.ok(store.list('bonds').some((b) => b.bondId === 'kazdelShip'), 'client lists kazdelShip on V3_1_1');
    assert.equal(store.get('bonds').ursusShip?.packId, 'packUrsus', 'client uses packUrsus ursusShip on V3_1_1');
    assert.ok(store.list('chess').some((c) => c.name === '麦哲伦'), 'client lists packRhine 麦哲伦 on V3_1_1');
    assert.ok(store.list('chess').some((c) => c.name === '红豆'), 'client lists packKazdel 红豆 on V3_1_1');

    store.setPacks(ALL_PACKS_OFF);
    assert.equal(store.list('bonds').some((b) => b.bondId === 'rhineShip'), false, 'off restores V3_1_1 bonds');
    assert.equal(store.get('bonds').ursusShip?.packId, undefined, 'off restores native V3_1_1 ursusShip');
  });

  test('worker 传输在含非默认版本与全开内容包时正常启动并推演完整对局 (execArgv: [])', { timeout: 60_000 }, async () => {
    const versions = createVersionSets({ vanilla, enabled: ['act2autochess', ...VERSIONS], defaultData });
    const hosts = createMatchHosts({
      contents: versions,
      kind: 'version',
      options: { transport: 'worker', virtualTime: true, heartbeatMs: 250, watchdogMs: 15_000 },
    });
    try {
      const cs = versions.csOf('act3autochess@V3_1_1');
      let ended = null;
      let proxy = null;
      const done = new Promise((resolve) => {
        proxy = hosts.create(cs, {
          roomCode: 'WRK1',
          mode: 'coop',
          difficulty: 'HARD',
          modeId: 'mode_multi_hard',
          version: 'act3autochess@V3_1_1',
          cs,
          requireCs: true,
          mods: ALL_PACKS_ON,
          seats: [
            { seat: 0, playerId: 'ai0', name: 'AI0', isBot: true, connected: true },
            { seat: 1, playerId: 'ai1', name: 'AI1', isBot: true, connected: true },
          ],
          spectators: [],
          seed: 424242,
          matchNo: 1,
          send() {},
          broadcast() {},
          onEnd(s) { ended = s; resolve(); },
        });
        proxy.start();
      });
      await done;
      const diag1 = await proxy.diag();
      proxy.dispose();
      assert.ok(ended && ended.reason !== 'version-start' && ended.reason !== 'version-crash', `ended cleanly: ${JSON.stringify(ended)}`);
      assert.equal(diag1?.version, 'act3autochess@V3_1_1');
      assert.equal(diag1?.errorCount ?? 0, 0, `diag1 errors: ${JSON.stringify(diag1)}`);

      const p2 = hosts.create(cs, {
        roomCode: 'WRK2',
        mode: 'coop',
        difficulty: 'FUNNY',
        modeId: 'mode_multi_funny',
        version: 'act3autochess@V3_1_1',
        cs,
        requireCs: true,
        mods: ALL_PACKS_ON,
        seats: [
          { seat: 0, playerId: 'ai0', name: 'AI0', isBot: true, connected: true },
          { seat: 1, playerId: 'ai1', name: 'AI1', isBot: true, connected: true },
        ],
        spectators: [],
        seed: 777,
        matchNo: 2,
        send() {},
        broadcast() {},
        onEnd() {},
      });
      p2.start();
      const diag = await p2.diag();
      p2.dispose();
      assert.equal(diag?.version, 'act3autochess@V3_1_1');
      assert.equal(diag?.errorCount ?? 0, 0, `diag errors: ${JSON.stringify(diag)}`);
    } finally {
      await hosts.close();
    }
  });

  test('rememberMods 在大厅尚未加载 bonds 时仍立即同步 data.setPacks（防止仅哥伦比亚生效）', async () => {
    const modsSrc = fs.readFileSync(path.join(ROOT, 'public/js/ui/mods.js'), 'utf8');
    assert.ok(!/if\s*\(\s*!data\.get\(\s*['"]bonds['"]\s*\)\s*\)\s*return\s*;/.test(modsSrc),
      'rememberMods must not early-return when bonds is not loaded yet');
    assert.match(modsSrc, /data\.setPacks\(next\)/);

    const sweepSrc = fs.readFileSync(path.join(ROOT, 'public/js/screens/sweep.js'), 'utf8');
    assert.match(sweepSrc, /regulationEquipmentCatalog20261110\(data\.list\('items'\)\).*data\.packsSig\(\)/,
      'S.W.E.E.P. equipment memo must depend on data.packsSig()');

    const { data } = await import('../public/js/data.js');
    const { rememberMods, modsOn } = await import('../public/js/ui/mods.js');
    const prev = modsOn();
    try {
      assert.equal(data.get('bonds'), null);
      rememberMods({ packRhine: true, packDong: true });
      assert.ok(data.packsSig().includes('packRhine'));
      assert.ok(data.packsSig().includes('packDong'));
    } finally {
      rememberMods(prev);
    }
  });

  test('存在非法的继承 NODE_OPTIONS 时，默认 process 传输的非默认版本宿主仍能正常启动对局', { timeout: 30_000 }, async () => {
    const quiet = { info() {}, warn() {}, error() {}, debug() {} };
    const had = Object.prototype.hasOwnProperty.call(process.env, 'NODE_OPTIONS');
    const prev = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = '--test';
    let srv = null;
    let client = null;
    try {
      srv = await startServer({ port: 0, host: '127.0.0.1', assetIndex: false, log: quiet });
      client = await TestClient.connect(srv.url.replace('http', 'ws') + '/ws');
      await client.hello('OptGuard');
      const created = await client.request({ t: 'room.create', mode: 'solo', difficulty: 'NORMAL', version: 'act2autochess@V2_1' });
      assert.equal(created.t, 'ok');
      const st = await client.waitFor('room.state', (m) => m.code && m.version === 'act2autochess@V2_1');
      await client.request({ t: 'room.contentReady', cs: st.content.cs });
      const started = await client.request({ t: 'room.start' });
      assert.equal(started.t, 'ok');
      const frame = await client.waitFor(null, (m) => (m.t === 'm.public' && m.phase) || (m.t === 'm.toast' && m.kind === 'error'), 10_000);
      assert.equal(frame.t, 'm.public', `unexpected frame instead of INFO_CHECK: ${JSON.stringify(frame)}`);
      assert.equal(frame.phase, 'INFO_CHECK');
      await client.request({ t: 'room.leave' });
    } finally {
      if (had) process.env.NODE_OPTIONS = prev;
      else delete process.env.NODE_OPTIONS;
      await client?.close().catch(() => {});
      await srv?.close().catch(() => {});
    }
  });
});
