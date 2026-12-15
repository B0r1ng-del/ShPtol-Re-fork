// test/version-workshop-overlay.test.js — 创意工坊的包必须叠加到**非默认官方版本**上（规程 / 第二期上半），
// 而且叠加的结果必须是浏览器拿到的那份字节（DESIGN §35.22 + §36）。
//
// 这一组钉住三条不变量：
//   (a) 装了包时，版本的数据里确实有包的记录（`loadData(dir, { packs })` 真的生效）；
//   (b) 版本的身份 `cs`、每文件 sha256、`mergedFile()` 与 HTTP 送出的是**同一份**字节 —— 客户端的逐字节
//       sha256 校验（public/js/content.js loadVersionSet）靠这个才不会拒收；
//   (c) 不装包时逐字节回到从前（同一个 cs、mergedFile 全为 null）—— 干净安装不受影响。
//
// 目录与文件都是 tmpdir 里现造的：版本目录只有 16 张玩法表、没有 assets.json（VERSION_DATA_FILES 就排除了它）。

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { VERSION_DATA_FILES } from '../server/data.js';
import { createVersionSets } from '../server/versions.js';
import { versionContentOf } from '../server/plugins/identity.js';

const quiet = { info() {}, warn() {}, error() {}, debug() {} };

/** A throwaway version directory holding the 16 gameplay tables, each with one marker record. */
function makeVersionDir() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-version-'));
  const dir = path.join(root, 'versions', 'act3autochess-v3_1');
  fs.mkdirSync(dir, { recursive: true });
  for (const name of VERSION_DATA_FILES) {
    const body = name === 'chess'
      ? { char_4152_morphs: { id: 'char_4152_morphs', name: '莫菲丝', hp: 100 } }
      : name === 'tokens' ? { token_regulation: { id: 'token_regulation' } } : {};
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(body));
  }
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({
    version: { id: 'act3autochess@V3_1' },
    modes: { mode_solo_normal: { type: 'SINGLE', difficulty: 'NORMAL', sortId: 1 } },
  }));
  return { root, dir };
}

/** A pack shaped the way loadData/applyWorkshop read one: `files` + `overrides`. */
function makePack() {
  return {
    id: 'test-pack',
    name: 'test pack',
    files: { chess: { char_9001_modtest: { id: 'char_9001_modtest', name: '测试干员', hp: 321 } } },
    overrides: [],
    operators: { char_4152_morphs: {} },
  };
}

/** The vanilla content every version inherits the code half from. */
const vanilla = { cs: 'v'.repeat(64), app: 'a'.repeat(64), sim: 's'.repeat(64), simFiles: {} };

test('a pack overlays a non-default version and the served bytes match the hashed bytes', () => {
  const { root, dir } = makeVersionDir();
  const pack = makePack();
  const versions = createVersionSets({
    enabled: ['act2autochess', 'act3autochess@V3_1'],
    vanilla, dataDir: root, packs: [pack], log: quiet,
  });
  try {
    assert.ok(versions.isEnabled('act3autochess@V3_1'), 'the version must be enabled');
    // (a) the pack's record is really in the version's data
    const data = versions.data('act3autochess@V3_1');
    assert.ok(data, 'version data must load');
    assert.ok(Object.hasOwn(data.chess, 'char_9001_modtest'), 'the pack\'s operator must be in the version chess table');
    assert.ok(Object.hasOwn(data.chess, 'char_4152_morphs'), 'the official record must survive the overlay');
    // (b) cs / sha256 / mergedFile all describe ONE set of bytes
    const cs = versions.csOf('act3autochess@V3_1');
    assert.ok(cs, 'the version must have a cs');
    const merged = versions.mergedFile('act3autochess-v3_1', 'chess');
    assert.ok(merged, 'a file the pack touched must have a merged body');
    const served = JSON.parse(merged.toString('utf8'));
    assert.ok(Object.hasOwn(served, 'char_9001_modtest'), 'the served body must carry the pack record');
    // the served bytes are exactly what the identity hashed
    const content = versionContentOf({ vanilla, dataDir: dir, dataUrl: '/data/versions/act3autochess-v3_1/', version: 'act3autochess@V3_1', merged: data, log: quiet });
    assert.equal(content.data.chess.bytes, merged.length, 'the hashed byte count must equal the served byte count');
    assert.equal(versions.csOf('act3autochess@V3_1'), content.cs, 'the version cs must be the hash of the merged tables');
    // an untouched table keeps no merged body (it is served from disk, byte for byte)
    assert.equal(versions.mergedFile('act3autochess-v3_1', 'stages'), null, 'an untouched table must not get a merged body');
    // the match host's bytes agree with the hash input too
    const bytes = versions.dataBytes(cs);
    assert.ok(bytes && bytes.chess, 'dataBytes must return the chess table');
    assert.ok(Object.hasOwn(JSON.parse(bytes.chess.toString('utf8')), 'char_9001_modtest'), 'dataBytes must carry the pack record');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('with no packs the version is byte-identical to the on-disk files', () => {
  const { root, dir } = makeVersionDir();
  const onDisk = versionContentOf({ vanilla, dataDir: dir, dataUrl: '/data/versions/act3autochess-v3_1/', version: 'act3autochess@V3_1', log: quiet });
  const versions = createVersionSets({
    enabled: ['act2autochess', 'act3autochess@V3_1'],
    vanilla, dataDir: root, packs: [], log: quiet,
  });
  try {
    assert.equal(versions.csOf('act3autochess@V3_1'), onDisk.cs, 'no packs must mean the same cs as before the feature');
    assert.equal(versions.mergedFile('act3autochess-v3_1', 'chess'), null, 'no packs must mean no merged body at all');
    const data = versions.data('act3autochess@V3_1');
    assert.ok(!Object.hasOwn(data.chess, 'char_9001_modtest'), 'no packs must mean no pack records');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('keySpace covers every enabled version, so a version-only operator keeps its kit target', () => {
  const { root } = makeVersionDir();
  const versions = createVersionSets({
    enabled: ['act2autochess', 'act3autochess@V3_1'],
    vanilla, dataDir: root, packs: [], log: quiet,
  });
  try {
    const chess = versions.keySpace('chess');
    assert.ok(chess.has('char_4152_morphs'), 'a version-only operator must be a known kit target');
    assert.ok(versions.keySpace('tokens').has('token_regulation'), 'a version-only token must be a known kit target too');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
