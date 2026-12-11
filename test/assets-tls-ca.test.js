// Local TLS roots for the asset downloader. A machine that runs a TLS-intercepting
// proxy (an accelerator, a capture tool, a corporate MITM box) replaces the chain
// with its own root. Node trusts only its built-in roots, so every HTTPS download
// fails with UNABLE_TO_GET_ISSUER_CERT_LOCALLY and the downloader counts it as a
// transient error instead of a 404 — files look broken while the server is fine.
//
// Node >= 22.15 can add the store's roots to the process itself, so the normal
// case is silent: no restart, no message. Only a Node without that API restarts
// once (NODE_EXTRA_CA_CERTS is read at startup), and that path now waits for the
// child and hands its exit code back instead of claiming success.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {
  CA_BUNDLE_REL, CA_REEXEC_MARKER, applyLocalRoots, certificateCodeOf,
  isCertificateError, pemCertificates,
} from '../tools/assets/tls-ca.mjs';

const PEM = [
  '-----BEGIN CERTIFICATE-----',
  'MIIBszCCAVmgAwIBAgIUFAKE',
  '-----END CERTIFICATE-----',
].join('\n');

function fakeSpawn() {
  const child = new EventEmitter();
  child.calls = [];
  const spawnImpl = (cmd, args, opts) => {
    child.calls.push({ cmd, args, opts });
    // The child reports its exit on the next tick; the caller must wait for it.
    child.exitCode = 0;
    setTimeout(() => child.emit('close', 0), 0);
    return child;
  };
  return { child, spawnImpl };
}

/** A tls stand-in that records what the process would trust. */
function fakeTls(withApi = true) {
  const state = { set: null };
  const mod = { rootCertificates: ['-----BEGIN CERTIFICATE-----\nBUILTIN\n-----END CERTIFICATE-----\n'] };
  if (withApi) {
    mod.setDefaultCACertificates = (list) => { state.set = list; };
  }
  return { mod, state };
}

/** Writes a bundle under dir/.cache/certs so the "cached" path is taken. */
async function writeBundle(dir, text = PEM) {
  const path = join(dir, CA_BUNDLE_REL);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  return path;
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
  const wrapped = new TypeError('fetch failed');
  wrapped.cause = Object.assign(new Error('certificate'), { code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' });
  assert.equal(certificateCodeOf(wrapped), 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY');
  const twice = new TypeError('fetch failed');
  twice.cause = { cause: { code: 'CERT_UNTRUSTED' } };
  assert.equal(certificateCodeOf(twice), 'CERT_UNTRUSTED');
  assert.equal(certificateCodeOf(new Error('no code')), '');
  assert.equal(certificateCodeOf(null), '');
});

test('pemCertificates splits a bundle into the blocks the TLS API takes', () => {
  const two = PEM + '\n' + PEM.replace('FAKE', 'SECOND');
  const out = pemCertificates(two);
  assert.equal(out.length, 2);
  for (const block of out) {
    assert.match(block, /^-----BEGIN CERTIFICATE-----\n/);
    assert.match(block, /-----END CERTIFICATE-----\n$/);
  }
  // The exported store writes a subject comment between blocks; it must not leak in.
  assert.equal(pemCertificates(`# Example CA\n${PEM}\n`).length, 1);
  assert.deepEqual(pemCertificates(''), []);
  assert.deepEqual(pemCertificates(null), []);
});

test('an already-configured bundle is left alone (no restart loop)', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const r = await applyLocalRoots({
    root: '/tmp/nowhere',
    env: { NODE_EXTRA_CA_CERTS: 'C:/certs/x.pem' },
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    spawnImpl,
  });
  assert.equal(r.via, 'env');
  assert.equal(r.restarted, undefined);
  assert.equal(child.calls.length, 0);
});

test('a healthy chain never touches the store', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const r = await applyLocalRoots({
    root: '/tmp/nowhere', env: {}, spawnImpl, probe: async () => ({ ok: true }),
  });
  assert.equal(r.via, 'builtin');
  assert.equal(child.calls.length, 0);
});

test('a real outage is reported and left alone, so the network problem stays visible', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const lines = [];
  const r = await applyLocalRoots({
    root: '/tmp/nowhere', env: {}, spawnImpl,
    probe: async () => ({ ok: false, code: 'ECONNREFUSED' }),
    log: (l) => lines.push(l),
  });
  assert.equal(r.ok, false);
  assert.equal(child.calls.length, 0);
  assert.match(lines.join('\n'), /network problem, not a missing local root/);
});

test('a cached bundle is trusted in-process, and the fix says nothing at all', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sp-tls-ca-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeBundle(dir);
  const { mod, state } = fakeTls();
  const out = [];
  let probes = 0;
  const r = await applyLocalRoots({
    root: dir, env: {}, tlsModule: mod, execPath: '/fake/node', execArgv: [],
    probe: async () => (++probes === 1 ? { ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' } : { ok: true }),
    log: (l) => out.push(l), error: (l) => out.push(l),
    // An export here would mean the cache was not used.
    exportRoots: () => { out.push('EXPORTED'); return { ok: false, error: 'should not export' }; },
  });
  assert.equal(r.ok, true);
  assert.equal(r.via, 'tls');
  assert.equal(r.certificates, 1);
  // Both the built-in roots and the exported one, or the chain still fails.
  assert.equal(state.set.length, 2);
  assert.match(state.set[1], /FAKE/);
  assert.deepEqual(out, [], 'a corrected proxy must not print anything');
});

test('a stale bundle is re-exported once before giving up', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sp-tls-ca-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeBundle(dir, PEM);          // the cached copy, which no longer matches
  const { mod } = fakeTls();
  let exports = 0;
  let probes = 0;
  const r = await applyLocalRoots({
    root: dir, env: {}, tlsModule: mod, execPath: '/fake/node', execArgv: [],
    // Fails until the freshly exported (second) bundle is installed.
    probe: async () => (++probes >= 3 ? { ok: true } : { ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    exportRoots: () => {
      exports++;
      return { ok: true, path: join(dir, CA_BUNDLE_REL), count: 40 };
    },
  });
  assert.equal(exports, 1, 'the cache is tried first, then exactly one re-export');
  assert.equal(r.ok, true);
  assert.equal(r.via, 'tls');
});

test('a bundle that never helps is reported instead of claiming success', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sp-tls-ca-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeBundle(dir);
  const { mod } = fakeTls();
  const lines = [];
  const r = await applyLocalRoots({
    root: dir, env: {}, tlsModule: mod,
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    exportRoots: () => ({ ok: true, path: join(dir, CA_BUNDLE_REL), count: 1 }),
    error: (l) => lines.push(l),
  });
  assert.equal(r.ok, false);
  assert.equal(r.via, 'still-failing');
  assert.match(lines.join('\n'), /did not fix TLS verification/);
});

test('a failed export is reported instead of trusting a broken environment', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'sp-tls-ca-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const lines = [];
  const r = await applyLocalRoots({
    root: dir, env: {},
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    exportRoots: () => ({ ok: false, error: 'powershell is unavailable' }),
    error: (l) => lines.push(l),
  });
  assert.equal(r.ok, false);
  assert.match(lines.join('\n'), /could not be exported: powershell is unavailable/);
});

test('a Node without the in-process API restarts once and hands back the child exit code', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const { mod } = fakeTls(false);      // Node 22.0–22.14: no setDefaultCACertificates
  const lines = [];
  const r = await applyLocalRoots({
    root: '/tmp/nowhere',
    env: {}, spawnImpl, tlsModule: mod, execPath: '/fake/node', execArgv: [], argv: ['node', 'script.mjs'],
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    exportRoots: () => ({ ok: true, path: '/tmp/x.pem', count: 40 }),
    error: (l) => lines.push(l),
  });
  assert.equal(child.calls.length, 1);
  assert.equal(child.calls[0].opts.env[CA_REEXEC_MARKER], '1');
  assert.ok(child.calls[0].opts.env.NODE_EXTRA_CA_CERTS, 'the child must be told which bundle to trust');
  assert.equal(child.calls[0].opts.stdio, 'inherit');
  // The caller now gets the real exit code, so setup cannot report success early.
  assert.equal(r.restarted, true);
  assert.equal(r.exitCode, 0);
  assert.match(lines.join('\n'), /restarting once with NODE_EXTRA_CA_CERTS/);
});

test('the marker stops a second restart, so a bad bundle cannot spawn forever', async () => {
  const { spawnImpl, child } = fakeSpawn();
  const { mod } = fakeTls(false);
  const lines = [];
  const r = await applyLocalRoots({
    root: '/tmp/nowhere',
    env: { [CA_REEXEC_MARKER]: '1' }, spawnImpl, tlsModule: mod,
    probe: async () => ({ ok: false, code: 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY' }),
    exportRoots: () => ({ ok: true, path: '/tmp/x.pem', count: 1 }),
    error: (l) => lines.push(l),
  });
  assert.equal(child.calls.length, 0);
  assert.equal(r.ok, false);
  assert.match(lines.join('\n'), /did not fix TLS verification/);
});
