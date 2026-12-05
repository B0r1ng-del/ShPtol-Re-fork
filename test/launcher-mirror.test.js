// test/launcher-mirror.test.js — tools/assets/mirror.mjs, the source picker the start scripts call
// (scripts/start-windows.bat / start-windows.ps1 / start.sh). Every probe is injected, so this file never
// touches the network, and the script assertions are static (the text on disk, not a real double-click).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GITHUB_PROBE, MIRROR_NPM, MIRROR_PYPI, PYPI_OFFICIAL, mirrorDisabled, pickAssetSource, pickNpmRegistry, pipEnv, probe } from '../tools/assets/mirror.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const yes = async () => true;
const no = async () => false;
const boom = async () => { throw new Error('ENOTFOUND'); };

test('SP_NO_MIRROR turns every mirror off, whatever its case and surrounding spaces', () => {
  for (const v of ['1', 'true', 'TRUE', 'yes', 'Yes']) assert.equal(mirrorDisabled({ SP_NO_MIRROR: v }), true, v);
  for (const v of ['', '0', 'no', 'off', 'false']) assert.equal(mirrorDisabled({ SP_NO_MIRROR: v }), false, v);
  assert.equal(mirrorDisabled({}), false, 'unset is not off');
});

test('the npm registry is the mirror only when the mirror answers, and a user registry always wins', async () => {
  assert.equal(await pickNpmRegistry({ env: {}, probeImpl: yes }), MIRROR_NPM);
  assert.equal(await pickNpmRegistry({ env: {}, probeImpl: no }), '', 'unreachable -> npm keeps its own default');
  assert.equal(await pickNpmRegistry({ env: {}, probeImpl: boom }), '', 'a throwing probe is not a crash');
  assert.equal(await pickNpmRegistry({ env: { SP_NO_MIRROR: '1' }, probeImpl: yes }), '');
  assert.equal(await pickNpmRegistry({ env: { npm_config_registry: 'https://example.test/' }, probeImpl: yes }), '', 'never override the player');
  const seen = [];
  await pickNpmRegistry({ env: {}, probeImpl: async (url) => { seen.push(url); return true; } });
  assert.deepEqual(seen, [`${MIRROR_NPM}/ws`], 'probes the mirror itself, with the package the first run needs');
});

test('the asset source stays direct while GitHub answers, and only flips to mirror when it does not', async () => {
  assert.equal(await pickAssetSource({ env: {}, probeImpl: yes }), 'direct', 'measured: the direct host is the fast path');
  assert.equal(await pickAssetSource({ env: {}, probeImpl: no }), 'mirror');
  assert.equal(await pickAssetSource({ env: {}, probeImpl: boom }), 'mirror', 'unreachable is what the proxy is for');
  assert.equal(await pickAssetSource({ env: { SP_ASSET_SOURCE: 'direct' }, probeImpl: no }), 'direct', 'an explicit choice wins');
  assert.equal(await pickAssetSource({ env: { SP_ASSET_SOURCE: 'mirror' }, probeImpl: yes }), 'mirror');
  assert.equal(await pickAssetSource({ env: { SP_NO_MIRROR: '1' }, probeImpl: no }), 'direct');
  const seen = [];
  await pickAssetSource({ env: {}, probeImpl: async (url) => { seen.push(url); return true; } });
  assert.deepEqual(seen, [GITHUB_PROBE]);
  assert.match(GITHUB_PROBE, /^https:\/\/raw\.githubusercontent\.com\//);
});

test('pip gets the mirror as its index and the official host as an extra index, so a dead mirror still installs', () => {
  assert.deepEqual(pipEnv({}), { PIP_INDEX_URL: MIRROR_PYPI, PIP_EXTRA_INDEX_URL: PYPI_OFFICIAL });
  assert.equal(pipEnv({ SP_NO_MIRROR: '1' }).PIP_INDEX_URL, undefined);
  assert.equal(pipEnv({ PIP_INDEX_URL: 'https://example.test/simple' }).PIP_INDEX_URL, undefined, 'never override the player');
  assert.match(MIRROR_PYPI, /^https:\/\//);
  assert.notEqual(MIRROR_PYPI, PYPI_OFFICIAL);
});

test('probe is a HEAD with a timeout, and every failure mode reads as unreachable', async () => {
  const calls = [];
  const ok = await probe('https://example.test/x', { fetchImpl: async (url, init) => { calls.push([url, init]); return new Response('', { status: 200 }); } });
  assert.equal(ok, true);
  assert.equal(calls[0][1].method, 'HEAD', 'a probe must not pull the body');
  assert.ok(calls[0][1].signal, 'a probe must carry a timeout');
  assert.equal(await probe('https://example.test/x', { fetchImpl: async () => new Response('', { status: 404 }) }), false);
  assert.equal(await probe('https://example.test/x', { fetchImpl: async () => new Response('', { status: 503 }) }), false);
  assert.equal(await probe('https://example.test/x', { fetchImpl: boom }), false);
});

test('the three start scripts ask mirror.mjs and keep an official-source fallback', () => {
  const bat = read('scripts/start-windows.bat');
  assert.match(bat, /^@echo off\r\n/);
  assert.ok(!/[^\r]\n/.test(bat), 'CRLF line endings (cmd.exe)');
  assert.match(bat, /mirror\.mjs" --npm-registry/);
  assert.match(bat, /mirror\.mjs" --asset-source/);
  assert.match(bat, /call npm ci --no-audit --no-fund \|\| call npm install/, 'the official fallback stays');
  assert.ok(!/--no-mirror/.test(bat), 'no new launcher option: launch.mjs would pass it on to setup, which throws');

  const ps1 = read('scripts/start-windows.ps1');
  assert.ok(!/[^\r]\n/.test(ps1), 'CRLF line endings (Windows PowerShell, .gitattributes eol=crlf)');
  assert.equal(ps1.charCodeAt(0), 0xFEFF, 'UTF-8 BOM: Windows PowerShell 5.1 reads a BOM-less .ps1 as the ANSI code page');
  assert.match(ps1, /npm_config_registry/);
  assert.match(ps1, /npm\.cmd ci --no-audit --no-fund/, 'the official fallback stays');
  assert.ok(!/--no-mirror/.test(ps1));

  const sh = read('scripts/start.sh');
  assert.match(sh, /^#!\/usr\/bin\/env bash\n/);
  assert.match(sh, /mirror\.mjs --npm-registry 2>\/dev\/null \|\| true/, 'set -e is on: a failed probe must not stop the launch');
  assert.match(sh, /npm ci --no-audit --no-fund \|\| npm install/, 'the official fallback stays');
  assert.ok(!/--no-mirror/.test(sh));
});
