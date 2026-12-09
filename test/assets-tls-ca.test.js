// Local TLS roots for the asset downloader. A machine that runs a TLS-intercepting
// proxy (an accelerator, a capture tool, a corporate MITM box) replaces the chain
// with its own root. Node trusts only its built-in roots, so every HTTPS download
// fails with UNABLE_TO_GET_ISSUER_CERT_LOCALLY and the downloader counts it as a
// transient error instead of a 404 — files look broken while the server is fine.
// The fix exports the Windows store and restarts once, like env-proxy does for HTTP(S)_PROXY.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CA_BUNDLE_REL, CA_REEXEC_MARKER, certificateCodeOf, isCertificateError,
  restartForLocalRoots,
} from '../tools/assets/tls-ca.mjs';

function fakeSpawn() {
  const child = new EventEmitter();
  child.calls = [];
  const spawnImpl = (cmd, args, opts) => { child.calls.push({ cmd, args, opts }); return child; };
  return { child, spawnImpl };
}

test('a missing local root is recognised; a real outage is not', () => {
  for (const code of [
    'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED',
  ]) assert.equal(isCertificateError(code), true, code);
  for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', '']) {
    assert.equal(isCertificateError(code), false, code);
  }
});

test('the verification code is unwrapped from undici\'s fetch failed wrapper', () => {
  const direct = Object.assign(new Error('boom'), { code: 'SELF_SIGNED_CERT_IN_CHAIN' });
  assert.equal(certificateCodeOf(direct), 'SELF_SIGNED_CERT_IN_CHAIN');
  // fetch() throws TypeError('fetch failed') and hides the reason one level down.
  const wrapped = new TypeError('fetch failed');
  wrapped.cause = Object.assign(new Error('certificate'), { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' });
  assert.equal(certificateCodeOf(wrapped), 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY');
  const twice = new TypeError('fetch failed');
  twice.cause = { cause: { code: 'CERT_UNTRUSTED' } };
  assert.equal(certificateCodeOf(twice), 'CERT_UNTRUSTED');
  assert.equal(certificateCodeOf(new Error('no code')), '');
  assert.equal(certificateCodeOf(null), '');
});

test('an already-configured bundle is left alone (no restart loop)', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const restarted = await restartForLocalRoots({
    root: '/tmp/nowhere',
    env: { NODE_EXTRA_CA_CERTS: 'C:/certs/x.pem' },
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    spawnImpl,
  });
  assert.equal(restarted, false);
  assert.equal(child.calls.length, 0);
});

test('a healthy chain never restarts', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const restarted = await restartForLocalRoots({
    root: '/tmp/nowhere', env: {}, spawnImpl, probe: async () => ({ ok: true }),
  });
  assert.equal(restarted, false);
  assert.equal(child.calls.length, 0);
});

test('a real outage is reported and left alone, so the network problem stays visible', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const lines = [];
  const restarted = await restartForLocalRoots({
    root: '/tmp/nowhere', env: {}, spawnImpl,
    probe: async () => ({ ok: false, code: 'ECONNREFUSED' }),
    log: (l) => lines.push(l),
  });
  assert.equal(restarted, false);
  assert.equal(child.calls.length, 0);
  assert.match(lines.join('\n'), /network problem, not a missing local root/);
});

test('a certificate failure restarts once with NODE_EXTRA_CA_CERTS pointing at the bundle', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sp-tls-ca-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bundle = join(dir, CA_BUNDLE_REL);
  await writeFile(join(dir, 'marker'), '');
  const { spawnImpl, child } = fakeSpawn();
  const lines = [];
  const restarted = await restartForLocalRoots({
    root: dir, env: {}, spawnImpl, argv: ['node', 'script.mjs', '--add-only'],
    execPath: '/fake/node', execArgv: [],
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    // Pretend the export already ran and left a bundle behind.
    exportRoots: () => ({ ok: true, path: bundle, count: 40 }),
    error: (l) => lines.push(l),
  });
  assert.equal(restarted, true);
  assert.equal(child.calls.length, 1);
  const call = child.calls[0];
  assert.equal(call.opts.env[CA_REEXEC_MARKER], '1');
  assert.ok(call.opts.env.NODE_EXTRA_CA_CERTS, 'the child must be told which bundle to trust');
  assert.equal(call.opts.stdio, 'inherit');
  assert.match(lines.join('\n'), /Restarting once with NODE_EXTRA_CA_CERTS/);
});

test('a failed export is reported instead of handing off a broken environment', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sp-tls-ca-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { spawnImpl, child } = fakeSpawn();
  const lines = [];
  const restarted = await restartForLocalRoots({
    root: dir, env: {}, spawnImpl,
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    exportRoots: () => ({ ok: false, error: 'powershell is unavailable' }),
    error: (l) => lines.push(l),
  });
  assert.equal(restarted, false);
  assert.equal(child.calls.length, 0);
  assert.match(lines.join('\n'), /could not be exported: powershell is unavailable/);
});

test('the marker stops a second restart, so a bad bundle cannot spawn forever', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const lines = [];
  const restarted = await restartForLocalRoots({
    root: '/tmp/nowhere',
    env: { [CA_REEXEC_MARKER]: '1' }, spawnImpl,
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    exportRoots: () => ({ ok: true, path: '/tmp/x.pem', count: 1 }),
    error: (l) => lines.push(l),
  });
  assert.equal(restarted, false);
  assert.equal(child.calls.length, 0);
  assert.match(lines.join('\n'), /did not fix TLS verification/);
});
