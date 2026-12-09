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
// NODE_EXTRA_CA_CERTS is read once at startup, so — like env-proxy.mjs for
// HTTP(S)_PROXY — this restarts the script once with the variable set. The
// Windows store is exported to .cache/certs/windows-roots.pem, which is
// local-only state: the repository never stores certificates.

import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import tls from 'node:tls';

/** Set on the one restart, so a failed hand-off cannot spawn forever. */
export const CA_REEXEC_MARKER = 'SP_ASSETS_CA_REEXEC';

/** A host every asset path depends on; probing it is a pure TLS check. */
export const CA_PROBE_HOST = 'raw.githubusercontent.com';

/** Under public/ the certificate bundle is never committed: it is machine state. */
export const CA_BUNDLE_REL = join('.cache', 'certs', 'windows-roots.pem');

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
    "if ($certs.Count -eq 0) { exit 3 }",
    "$sb = New-Object System.Text.StringBuilder",
    "foreach ($c in $certs) {",
    "  $b64 = [Convert]::ToBase64String($c.RawData, 'InsertLineBreaks')",
    "  [void]$sb.AppendLine('# ' + $c.Subject)",
    "  [void]$sb.AppendLine('-----BEGIN CERTIFICATE-----')",
    "  [void]$sb.AppendLine($b64)",
    "  [void]$sb.AppendLine('-----END CERTIFICATE-----')",
    "}",
    "$tmp = Join-Path $env:TEMP 'sp-windows-roots.pem'",
    "[System.IO.File]::WriteAllText($tmp, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))",
    "Write-Output $certs.Count",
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
 * Restart the current script once with NODE_EXTRA_CA_CERTS so Node trusts this
 * machine's root store. Only a genuine certificate failure triggers it: a DNS or
 * connectivity outage is reported and left alone.
 * @param {object} [io]
 * @param {string} [io.root]
 * @param {typeof spawn} [io.spawnImpl]
 * @param {string} [io.execPath]
 * @param {string[]} [io.execArgv]
 * @param {string[]} [io.argv]
 * @param {NodeJS.ProcessEnv} [io.env]
 * @param {(line: string) => void} [io.error]
 * @param {(line: string) => void} [io.log]
 * @param {(o?: object) => Promise<{ok: boolean, code?: string}>} [io.probe]
 * @param {(root: string) => {ok: boolean, path?: string, count?: number, error?: string}} [io.exportRoots]
 * @returns {Promise<boolean>} true when the caller must not continue
 */
export async function restartForLocalRoots({
  root = process.cwd(),
  spawnImpl = spawn,
  execPath = process.execPath,
  execArgv = process.execArgv,
  argv = process.argv,
  env = process.env,
  error = (line) => console.error(line),
  log = (line) => console.log(line),
  probe = probeTlsTrust,
  exportRoots = exportWindowsRoots,
} = {}) {
  // A bundle from an earlier run is already trusted: nothing to do.
  if (typeof env.NODE_EXTRA_CA_CERTS === 'string' && env.NODE_EXTRA_CA_CERTS.trim()) return false;
  if (process.platform !== 'win32') return false;
  const trust = await probe();
  if (trust.ok) return false;
  if (!isCertificateError(trust.code)) {
    // A real outage: naming it is honest, and a certificate export cannot fix it.
    log(`[assets] TLS check to ${CA_PROBE_HOST} failed (${trust.code || trust.message}); this is a network problem, not a missing local root.`);
    return false;
  }
  if (env[CA_REEXEC_MARKER] === '1') {
    error('[assets] the local root certificates did not fix TLS verification; downloading may fail.');
    return false;
  }
  const made = existsSync(join(root, CA_BUNDLE_REL))
    ? { ok: true, path: join(root, CA_BUNDLE_REL), count: undefined }
    : exportRoots(root);
  if (!made.ok) {
    error(`[assets] TLS verification failed (${trust.code}) and the local root certificates could not be exported: ${made.error}`);
    return false;
  }
  error(`[assets] this machine intercepts TLS (a local proxy or accelerator) and Node does not trust its root. `
    + `Restarting once with NODE_EXTRA_CA_CERTS=${CA_BUNDLE_REL} (${made.count ?? 'cached'} root certificates) so downloads verify.`);
  const child = spawnImpl(execPath, [...execArgv, ...argv.slice(1)], {
    env: { ...env, NODE_EXTRA_CA_CERTS: made.path, [CA_REEXEC_MARKER]: '1' },
    stdio: 'inherit',
  });
  child.on('error', (e) => {
    error(`[assets] could not restart with the local root certificates: ${e.message}`);
    process.exitCode = 1;
  });
  child.on('close', (code) => { process.exitCode = code ?? 1; });
  return true;
}
