// test/version-data-http.test.js — `/data/versions/<slug>/<file>.json` 必须送出**合并之后**的字节（DESIGN §35.22 + §36）。
//
// 为什么这条非有不可：客户端 `loadVersionSet`（public/js/content.js）对每个文件做**逐字节 sha256 + 字节数**校验，
// 而 `setContent`（public/js/data.js）是**整体替换**语义 —— 它拿版本那份顶掉服务器那份，不合并。所以：
//   · 送磁盘原文 + cs 算合并结果 ⇒ 校验必失败；
//   · 送磁盘原文 + cs 也算磁盘   ⇒ 校验通过，但包里那条干员在规程版本里**不存在**（用户看到的正是这个）。
// 这里断言 HTTP 的 body、`mergedFile()` 与 `cs` 里的 sha256 三者是同一份字节，且未被包触及的文件仍走磁盘。

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { VERSION_DATA_FILES } from '../server/data.js';
import { createVersionSets } from '../server/versions.js';
import { createStaticHandler } from '../server/http/static.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const slug = 'act3autochess-v3_1';

function makeVersionDir() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-vhttp-'));
  const dir = path.join(root, 'versions', slug);
  fs.mkdirSync(dir, { recursive: true });
  for (const name of VERSION_DATA_FILES) {
    const body = name === 'chess' ? { char_4152_morphs: { id: 'char_4152_morphs', hp: 100 } }
      : name === 'tokens' ? { token_regulation: { id: 'token_regulation' } } : {};
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(body));
  }
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
    version: { id: 'act3autochess@V3_1' },
    modes: { mode_solo_normal: { type: 'SINGLE', difficulty: 'NORMAL', sortId: 1 } },
  }));
  return { root, dir };
}

function serve(versions, root) {
  const handler = createStaticHandler({
    publicDir: path.join(ROOT, 'public'), dataDir: root, sharedDir: path.join(ROOT, 'shared'), versions, log: quiet,
  });
  const srv = http.createServer((req, res) => { const [p, q] = req.url.split('?'); handler(req, res, p, q || ''); });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

function get(srv, url) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: srv.address().port, path: url }, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

const sha256 = (b) => createHash('sha256').update(b).digest('hex');

test('a touched version file is served merged, and its bytes are the ones the cs hashed', async () => {
  const { root } = makeVersionDir();
  const pack = { id: 'test-pack', name: 'p', files: { chess: { char_9001_modtest: { id: 'char_9001_modtest', hp: 321 } } }, overrides: [] };
  const versions = createVersionSets({
    enabled: ['act2autochess', 'act3autochess@V3_1'], vanilla: { cs: 'v'.repeat(64), app: 'a', sim: 's', simFiles: {} },
    dataDir: root, packs: [pack], log: quiet,
  });
  const srv = await serve(versions, root);
  try {
    const merged = await get(srv, `/data/versions/${slug}/chess.json`);
    assert.equal(merged.status, 200, 'a served version file must answer 200');
    const doc = JSON.parse(merged.body.toString('utf8'));
    assert.ok(Object.hasOwn(doc, 'char_9001_modtest'), 'the served body must carry the pack operator');
    assert.ok(Object.hasOwn(doc, 'char_4152_morphs'), 'the official record must survive in the served body');
    // ★ The served bytes ARE what the manifest declares — this is exactly the check the browser runs
    // (public/js/content.js loadVersionSet: sha256 + byte count per file). The manifest is the only public place
    // that states the expected hash, so reading it here keeps the test on the real contract, not on an internal field.
    // (content() takes the version ID — not its cs; the manifest URL is built from the first 16 hex of that cs.)
    const cs16 = versions.content('act3autochess@V3_1').cs.slice(0, 16);
    const manifest = await get(srv, `/cs/${cs16}/index.json`);
    assert.equal(manifest.status, 200, 'the version manifest must be served');
    const entry = JSON.parse(manifest.body.toString('utf8')).data.chess;
    assert.ok(entry, 'the manifest must describe the chess table');
    assert.equal(sha256(merged.body), entry.sha256, 'served sha256 must equal the hash the client verifies');
    assert.equal(merged.body.length, entry.bytes, 'served byte count must equal the declared byte count');
    // an untouched table keeps the on-disk bytes
    const plain = await get(srv, `/data/versions/${slug}/stages.json`);
    assert.equal(plain.status, 200, 'an untouched version file must still answer 200');
    assert.deepEqual(JSON.parse(plain.body.toString('utf8')), {}, 'an untouched table must be the on-disk original');
  } finally { fs.rmSync(root, { recursive: true, force: true }); await new Promise((r) => srv.close(r)); }
});
