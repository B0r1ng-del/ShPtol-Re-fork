import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RESOURCE_GROUPS,
  MIRROR_CANDIDATES,
  UPSTREAM_REPOS,
  probeAllMirrors,
  resolveMirrorSelection,
  buildDownloadCommands,
} from '../tools/launcher-catalog.mjs';
import { createLauncherServer, inspectStatus, parseProgressLine } from '../tools/launcher-server.mjs';
import { parseArgs as parseFetchArgs } from '../tools/fetch-assets.mjs';
import { parseArgs as parseLaunchArgs } from '../scripts/launch.mjs';
import { quickVerifyAssets } from '../tools/quick-verify-assets.mjs';

test('launcher catalog marks maps, chibis and ui as critical', () => {
  const criticalIds = RESOURCE_GROUPS.filter((g) => g.importance === 'critical').map((g) => g.id).sort();
  assert.deepEqual(criticalIds, ['chibis', 'maps', 'ui']);
  assert.ok(MIRROR_CANDIDATES.some((m) => m.id === 'direct'));
  assert.ok(MIRROR_CANDIDATES.some((m) => m.id === 'gh_proxy'));
  assert.ok(MIRROR_CANDIDATES.some((m) => m.id === 'custom' && m.requiresInput));
});

test('probeAllMirrors ranks reachable mirrors by latency and recommends fastest', async () => {
  const delays = new Map([
    ['raw.githubusercontent.com', 90],
    ['cdn.jsdelivr.net', 45],
    ['gh-proxy.com', 20],
    ['ghfast.top', 0],
  ]);
  const fetchImpl = async (url) => {
    const host = new URL(url).host;
    if (host === 'ghfast.top') throw new Error('ECONNREFUSED');
    const ms = delays.get(host) ?? 30;
    await new Promise((r) => setTimeout(r, ms));
    return { ok: true, status: 200 };
  };
  const result = await probeAllMirrors({ fetchImpl, timeoutMs: 2000 });
  assert.equal(result.recommendedId, 'gh_proxy');
  assert.equal(result.mirrors[0].id, 'gh_proxy');
  assert.equal(result.mirrors[0].recommended, true);
  const failed = result.mirrors.find((m) => m.id === 'ghfast');
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 'fail');
});

test('resolveMirrorSelection validates custom HTTPS prefix', () => {
  assert.throws(() => resolveMirrorSelection({ useMirror: true, mirrorId: 'custom', customPrefix: '' }));
  assert.throws(() => resolveMirrorSelection({ useMirror: true, mirrorId: 'custom', customPrefix: 'http://insecure.example.com/' }));
  const ok = resolveMirrorSelection({ useMirror: true, mirrorId: 'custom', customPrefix: 'https://mirror.example.com' });
  assert.equal(ok.source, 'mirror');
  assert.equal(ok.proxyPrefix, 'https://mirror.example.com/');
});

test('buildDownloadCommands generates transparent commands from selections', () => {
  assert.throws(() => buildDownloadCommands({ selected: [] }));
  const plan = buildDownloadCommands({
    selected: ['maps', 'chibis', 'ui', 'voice_jp', 'voice_all'],
    useMirror: true,
    mirrorId: 'gh_proxy',
    hasClient: true,
  });
  assert.equal(plan.commands[0].id, 'fetch-assets');
  assert.match(plan.commands[0].displayCmd, /--add-only/);
  assert.match(plan.commands[0].displayCmd, /--asset-source=mirror/);
  assert.match(plan.commands[0].displayCmd, /--proxy-prefix=https:\/\/gh-proxy\.com\//);
  assert.match(plan.commands[0].displayCmd, /--voice-lang=jp/);
  assert.match(plan.commands[0].displayCmd, /--voice-all/);
  assert.equal(plan.commands[1].id, 'extract-local');
  assert.equal(plan.commands[2].id, 'verify');

  const skipped = buildDownloadCommands({
    selected: ['maps', 'chibis', 'ui', 'sfx_bgm'],
    hasClient: false,
    skipNetwork: true,
  });
  assert.ok(!skipped.commands.some((c) => c.id === 'fetch-assets'));
  assert.equal(skipped.commands[0].id, 'verify');

  const onlineOnly = buildDownloadCommands({
    selected: ['maps', 'chibis', 'ui', 'sfx_bgm'],
    hasClient: true,
    extractLocal: false,
  });
  assert.equal(onlineOnly.commands[0].id, 'fetch-assets');
  assert.ok(!onlineOnly.commands.some((c) => c.id === 'extract-local'));
  assert.equal(onlineOnly.commands[1].id, 'verify');
});

test('UPSTREAM_REPOS lists the four unpacked GitHub repositories and parseProgressLine tracks sub-steps', () => {
  const names = UPSTREAM_REPOS.map((r) => r.name);
  assert.deepEqual(names, ['ArknightsGameResource', 'ArknightsResource', 'Ark-Models', 'ArknightsAssets2']);

  assert.deepEqual(parseProgressLine('[1/8] core: python extract.py --game ...'), {
    subIndex: 1,
    subTotal: 8,
    subStep: 'core',
    subDetail: '[1/8] core: python extract.py --game ...',
  });
  assert.deepEqual(parseProgressLine('[8/8] extras: python extract-ui-extras.py'), {
    subIndex: 8,
    subTotal: 8,
    subStep: 'extras',
    subDetail: '[8/8] extras: python extract-ui-extras.py',
  });
  assert.equal(parseProgressLine('plain output line'), null);
});

test('quickVerifyAssets reports present and missing manifest entries fast', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-qv-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'public', 'assets', 'ui'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'public', 'assets', 'ui', 'a.png'), 'x');
    fs.writeFileSync(path.join(tmp, 'data', 'assets.json'), JSON.stringify({
      stats: { files: 2, bytes: 10 },
      ui: { a: '/assets/ui/a.png', b: '/assets/ui/b.png' },
    }));
    const res = quickVerifyAssets(tmp);
    assert.equal(res.hasAssetsManifest, true);
    assert.equal(res.total, 2);
    assert.equal(res.present, 1);
    assert.equal(res.missing, 1);
    assert.equal(res.allPublicPresent, false);
    assert.equal(res.groupStatus.ui, 'partial');
    assert.deepEqual(res.sampleMissing, ['/assets/ui/b.png']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('launcher permits play with 1400 missing files, including during a download, and exports the complete list', async t => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-partial-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (rel, data) => {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, data);
  };
  for (const name of ['server/index.js', 'public/index.html', 'public/js/main.js']) put(name, 'test');
  assert.equal(inspectStatus(root).readyToPlay, true);
  const paths = Array.from({ length: 1400 }, (_, i) => '/assets/ui/' + i + '.png');
  put('public/assets/ui/0.png', '');
  put('public/assets/ui/1.png/nested', 'not an image');
  put('public/fonts/test font.ttf', 'fixture');
  put('data/assets.json', JSON.stringify({ stats: { files: 1401 }, ui: paths, font: '/fonts/test%20font.ttf' }));
  const s = inspectStatus(root, { taskState: { running: true } });
  assert.equal(s.readyToPlay, true);
  assert.equal(s.assets.missing, 1400);
  assert.equal(s.assets.present, 1);
  assert.equal(s.assets.allPresent, false);
  assert.equal(s.assets.sampleMissing.length, 10);
  const app = createLauncherServer({ root });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  try {
    const report = await fetch('http://127.0.0.1:' + app.server.address().port + '/api/assets/missing').then(r => r.json());
    assert.deepEqual(report.paths, paths);
    assert.equal(report.buckets.ui.missing, 1400);
  } finally { await app.close(); }
});

test('fetch-assets and launch parseArgs accept launcher flags', () => {
  const f = parseFetchArgs(['--asset-source=mirror', '--proxy-prefix=https://ghfast.top/']);
  assert.equal(f.source, 'mirror');
  assert.equal(f.proxyPrefix, 'https://ghfast.top/');
  const l = parseLaunchArgs(['--ui', '--no-open']);
  assert.equal(l.ui, true);
  assert.equal(l.open, false);
  const l2 = parseLaunchArgs(['--no-ui']);
  assert.equal(l2.noUi, true);
});

test('launcher server serves UI, catalog, status and mirror probe API', async () => {
  const app = createLauncherServer({
    fetchImpl: async () => ({ ok: true, status: 200 }),
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const html = await fetch(`${base}/`).then((r) => r.text());
    assert.match(html, /卫戍协议：盟约/);
    assert.match(html, /CMD · 命令输出终端/);

    const catalog = await fetch(`${base}/api/catalog`).then((r) => r.json());
    assert.equal(catalog.resources.length, RESOURCE_GROUPS.length);

    const status = await fetch(`${base}/api/status`).then((r) => r.json());
    assert.equal(typeof status.readyToPlay, 'boolean');
    assert.equal(typeof status.version, 'string');

    const probeRes = await fetch(`${base}/api/mirrors/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customPrefix: 'https://mirror.example.com/' }),
    }).then((r) => r.json());
    assert.ok(Array.isArray(probeRes.mirrors));
    assert.ok(probeRes.recommendedId);

    const badProbe = await fetch(`${base}/api/mirrors/probe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customPrefix: 'http://bad.example.com/' }),
    });
    assert.equal(badProbe.status, 400);
  } finally {
    await app.close();
  }
});
