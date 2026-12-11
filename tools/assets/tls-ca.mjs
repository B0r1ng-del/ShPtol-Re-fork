// Local TLS root certificates for the asset downloader.
//
// Node's built-in fetch verifies TLS against the roots compiled into the binary
// (tls.rootCertificates). A machine that runs a local TLS-intercepting proxy —
// 加速器 / 抓包工具 / a corporate MITM box — replaces the chain with its own
// root, which sits in the Windows certificate store. curl and browsers read that
// store; Node does not, so every HTTPS download fails with
// UNABLE_TO_GET_ISSUER_CERT_LOCALLY and the downloader reports it as a
// transient error (err= in the "[files]" / "[spine]" progress line) instead of
// a 404. The files look permanently broken while the server is actually fine.
//
// Node ≥ 22.15 can add those roots to the process itself
// (tls.setDefaultCACertificates), so nothing has to restart and nothing has to
// be printed: a machine behind a proxy is the normal case here, not a warning.
// The Windows store is exported to .cache/certs/windows-roots.pem, which is
// local-only state: the repository never stores certificates.
//
// Older Node (22.0–22.14) has no such API. There the only way to change what
// the built-in fetch trusts is NODE_EXTRA_CA_CERTS, which is read once at
// startup — so that path still restarts the script once, and the caller now
// waits for the child and returns its exit code instead of pretending success.

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import tls from 'node:tls';

/** Set on the one restart, so a failed hand-off cannot spawn forever. */
export const CA_REEXEC_MARKER = 'SP_ASSETS_CA_REEXEC';

/** A host every asset path depends on; probing it is a pure TLS check. */
export const CA_PROBE_HOST = 'raw.githubusercontent.com';

/** Under public/ the certificate bundle is never committed: it is machine state. */
export const CA_BUNDLE_REL = join('.cache', 'certs', 'windows-roots.pem');

/**
 * Roots already applied, per project root. A second caller in the same process
 * (setup, then fetch-assets) must not export or merge again; keying by root
 * keeps that guard from leaking onto another install or a test's scratch dir.
 */
const appliedRoots = new Set();

/**
 * TLS/verification failures a missing local root can cause. Anything else
 * (DNS, refused connection, timeout) is a real network problem and must not be
 * answered with a certificate export.
 * @param {unknown} code
 * @returns {boolean}
 */
export function isCertificateError(code) {
  return /UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT|CERT_UNTRUSTED|DEPTH_ZERO_SELF_SIGNED|CERT_HAS_EXPIRED/i
    .test(String(code ?? ''));
}

/**
 * The verification code of a failed fetch/connect, unwrapped from undici's
 * `TypeError: fetch failed` (the reason lives on `cause`).
 * @param {any} e
 * @returns {string}
 */
export function certificateCodeOf(e) {
  for (let cur = e, depth = 0; cur && depth < 4; cur = cur.cause, depth++) {
    const code = cur.code;
    if (typeof code === 'string' && code) return code;
  }
  return '';
}

/**
 * Split a PEM bundle into the individual certificates
 * `tls.setDefaultCACertificates` expects. Text between the markers is kept
 * verbatim (base64 body already wraps), so a certificate the store exported
 * round-trips unchanged.
 * @param {string} text
 * @returns {string[]}
 */
export function pemCertificates(text) {
  const out = [];
  const re = /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g;
  for (let m = re.exec(String(text ?? '')); m; m = re.exec(String(text ?? ''))) {
    const body = m[1].replace(/\r/g, '').trim();
    if (body) out.push(`-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`);
    if (m.index === re.lastIndex) re.lastIndex++; // empty match guard
  }
  return out;
}

/**
 * Handshake-only probe: does this process trust the chain of `host`?
 * `rejectUnauthorized` stays true — the point is to learn whether Node agrees.
 * @param {object} [o]
 * @param {string} [o.host]
 * @param {number} [o.timeoutMs]
 * @returns {Promise<{ok: boolean, code?: string, message?: string}>}
 */
export function probeTlsTrust({ host = CA_PROBE_HOST, timeoutMs = 8000 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => { if (!settled) { settled = true; try { socket.destroy(); } catch { /* ignore */ } resolve(v); } };
    const socket = tls.connect({ host, port: 443, servername: host });
    socket.once('secureConnect', () => finish({ ok: true }));
    socket.once('error', (e) => finish({ ok: false, code: e?.code || '', message: e?.message || String(e) }));
    socket.setTimeout(timeoutMs, () => finish({ ok: false, code: 'ETIMEDOUT', message: 'TLS probe timed out' }));
  });
}

/**
 * Export every LocalMachine\Root certificate to a PEM bundle.
 * PowerShell writes to an ASCII temp path first (its .NET file APIs reject this
 * project's non-ASCII install path) and Node copies it into place.
 * @param {string} root project root
 * @returns {{ok: boolean, path?: string, count?: number, error?: string}}
 */
export function exportWindowsRoots(root) {
  const dest = join(root, CA_BUNDLE_REL);
  mkdirSync(join(root, '.cache', 'certs'), { recursive: true });
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$certs = @(Get-ChildItem 'Cert:\\LocalMachine\\Root' -ErrorAction Stop)",
    'if ($certs.Count -eq 0) { exit 3 }',
    '$sb = New-Object System.Text.StringBuilder',
    'foreach ($c in $certs) {',
    "  $b64 = [Convert]::ToBase64String($c.RawData, 'InsertLineBreaks')",
    "  [void]$sb.AppendLine('# ' + $c.Subject)",
    "  [void]$sb.AppendLine('-----BEGIN CERTIFICATE-----')",
    '  [void]$sb.AppendLine($b64)',
    "  [void]$sb.AppendLine('-----END CERTIFICATE-----')",
    '}',
    "$tmp = Join-Path $env:TEMP 'sp-windows-roots.pem'",
    '[System.IO.File]::WriteAllText($tmp, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))',
    'Write-Output $certs.Count',
  ].join('\r\n');
  const tempFile = join(root, '.cache', 'certs', 'export-roots.ps1');
  try {
    // PowerShell reads its own script as UTF-8 without a BOM; keep it pure ASCII.
    writeFileSync(tempFile, script, 'ascii');
  } catch (e) {
    return { ok: false, error: `cannot write the export script: ${e.message}` };
  }
  const run = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tempFile], {
    encoding: 'utf8', windowsHide: true,
  });
  if (run.error) return { ok: false, error: `powershell: ${run.error.message}` };
  const count = Number(String(run.stdout || '').trim().split(/\s+/).pop());
  if (!Number.isFinite(count) || count <= 0) {
    return { ok: false, error: `no root certificates exported (exit ${run.status})` };
  }
  const tmpPem = join(process.env.TEMP || process.env.TMP || '.', 'sp-windows-roots.pem');
  if (!existsSync(tmpPem)) return { ok: false, error: 'the exported bundle is missing' };
  try {
    copyFileSync(tmpPem, dest);
  } catch (e) {
    return { ok: false, error: `cannot copy the bundle: ${e.message}` };
  }
  return { ok: true, path: dest, count };
}

/**
 * Make this process trust the machine's own roots, silently.
 *
 * A TLS-intercepting proxy is the normal state of a machine in this project's
 * audience, so a successful fix prints nothing: the installer should not open
 * with a red paragraph about a condition that was corrected. Only a failure
 * that leaves downloads broken says anything.
 * @param {object} [io]
 * @param {string} [io.root]
 * @param {NodeJS.ProcessEnv} [io.env]
 * @param {(o?: object) => Promise<{ok: boolean, code?: string, message?: string}>} [io.probe]
 * @param {(root: string) => {ok: boolean, path?: string, count?: number, error?: string}} [io.exportRoots]
 * @param {(line: string) => void} [io.log]
 * @param {(line: string) => void} [io.error]
 * @param {typeof tls} [io.tlsModule]
 * @param {typeof spawn} [io.spawnImpl]
 * @param {string} [io.execPath]
 * @param {string[]} [io.execArgv]
 * @param {string[]} [io.argv]
 * @param {(text: string) => string[]} [io.splitPem]
 * @param {(p: string) => string} [io.readText]
 * @returns {Promise<{ok: boolean, via: string, code?: string, certificates?: number, restarted?: boolean, exitCode?: number}>}
 */
export async function applyLocalRoots({
  root = process.cwd(),
  env = process.env,
  probe = probeTlsTrust,
  exportRoots = exportWindowsRoots,
  log = (line) => console.log(line),
  error = (line) => console.error(line),
  tlsModule = tls,
  spawnImpl = spawn,
  execPath = process.execPath,
  execArgv = process.execArgv,
  argv = process.argv,
  splitPem = pemCertificates,
  readText = (p) => readFileSync(p, 'utf8'),
} = {}) {
  if (typeof env.NODE_EXTRA_CA_CERTS === 'string' && env.NODE_EXTRA_CA_CERTS.trim()) return { ok: true, via: 'env' };
  if (process.platform !== 'win32') return { ok: true, via: 'not-windows' };
  if (appliedRoots.has(root)) return { ok: true, via: 'already-applied' };
  const trust = await probe();
  if (trust.ok) return { ok: true, via: 'builtin' };
  if (!isCertificateError(trust.code)) {
    // A real outage: naming it is honest, and a certificate export cannot fix it.
    log(`[assets] TLS check to ${CA_PROBE_HOST} failed (${trust.code || trust.message}); this is a network problem, not a missing local root.`);
    return { ok: false, via: 'outage', code: trust.code };
  }

  const inProcess = typeof tlsModule?.setDefaultCACertificates === 'function';
  if (inProcess) {
    // A cached bundle from an earlier run is tried first; if it no longer
    // matches the proxy's chain (the root rotated), export once and try again.
    const cached = join(root, CA_BUNDLE_REL);
    let bundlePath = existsSync(cached) ? cached : null;
    for (let attempt = 0; attempt < 2 && inProcess; attempt++) {
      if (!bundlePath) {
        const made = exportRoots(root);
        if (!made.ok) {
          error(`[assets] TLS verification failed (${trust.code}) and the local root certificates could not be exported: ${made.error}`);
          return { ok: false, via: 'export-failed', code: trust.code };
        }
        bundlePath = made.path || cached;
      }
      let certs = [];
      try {
        certs = splitPem(readText(bundlePath));
      } catch (e) {
        certs = [];
        if (attempt === 1) {
          error(`[assets] TLS verification failed (${trust.code}) and the certificate bundle could not be read: ${e.message}`);
          return { ok: false, via: 'bundle-unreadable', code: trust.code };
        }
      }
      if (certs.length) {
        tlsModule.setDefaultCACertificates([...(tlsModule.rootCertificates || []), ...certs]);
        appliedRoots.add(root);
        const after = await probe();
        if (after.ok) return { ok: true, via: 'tls', certificates: certs.length };
        appliedRoots.delete(root);
      }
      bundlePath = null; // this bundle did not help: re-export and try once more
    }
    error('[assets] the local root certificates did not fix TLS verification; downloading may fail.');
    return { ok: false, via: 'still-failing', code: trust.code };
  }

  // Node 22.0–22.14: the only switch is NODE_EXTRA_CA_CERTS, read once at startup.
  if (env[CA_REEXEC_MARKER] === '1') {
    error('[assets] the local root certificates did not fix TLS verification; downloading may fail.');
    return { ok: false, via: 'marker', code: trust.code };
  }
  const made = existsSync(join(root, CA_BUNDLE_REL))
    ? { ok: true, path: join(root, CA_BUNDLE_REL) }
    : exportRoots(root);
  if (!made.ok) {
    error(`[assets] TLS verification failed (${trust.code}) and the local root certificates could not be exported: ${made.error}`);
    return { ok: false, via: 'export-failed', code: trust.code };
  }
  error(`[assets] Node ${process.versions.node} cannot trust the local root in-process; restarting once with NODE_EXTRA_CA_CERTS=${CA_BUNDLE_REL} so downloads verify.`);
  const exitCode = await new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const child = spawnImpl(execPath, [...execArgv, ...argv.slice(1)], {
      env: { ...env, NODE_EXTRA_CA_CERTS: made.path, [CA_REEXEC_MARKER]: '1' },
      stdio: 'inherit',
    });
    child.on('error', (e) => {
      error(`[assets] could not restart with the local root certificates: ${e.message}`);
      done(1);
    });
    child.on('close', (code) => done(code ?? 1));
  });
  return { ok: false, via: 'restart', restarted: true, exitCode };
}
