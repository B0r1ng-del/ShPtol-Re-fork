// test/assets/runtime-refs.test.js — every static asset path the CODE asks for must exist on disk. The existing asset tests
// (asset-index, asset-paths, packAssets …) check the manifest and the packaging; this one checks the other direction: a
// literal path written in a module that never got its file. That failure mode is silent in the browser (a 404 leaves the
// sprite blank) and invisible to the unit tests (nothing reads the file).
//
// public/assets/ is gitignored, so a fresh clone legitimately has none of it: when the root is missing the checks report
// "not applicable" instead of failing, which is the same convention setup-assets.test.js uses.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ASSETS = path.join(ROOT, 'public', 'assets');
const hasAssets = fs.existsSync(ASSETS);

/** Directories whose JS is scanned for asset literals. */
const SCAN_DIRS = ['public/js', 'server'];

/** An asset-path literal: a quoted string starting with /assets/ (the served root). */
const LITERAL = /['"`](\/assets\/[A-Za-z0-9_\-./]+)['"`]/g;

/** Extensions worth checking — a path with an interpolation or no extension is skipped (built at runtime). */
const CHECKABLE = /\.(png|jpg|jpeg|webp|gif|svg|json|woff2?|ttf|otf|atlas|skel|mp3|ogg|m4a)$/i;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

/** Strip line and block comments so an example in a doc comment is not read as a reference. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** Every distinct asset literal found in the scanned sources, with one example location each. */
function collect() {
  const found = new Map();
  for (const dir of SCAN_DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      let src;
      try { src = fs.readFileSync(file, 'utf8'); } catch { continue; }
      // A literal inside a comment is documentation ("/assets/x.png → …"), not a file the code asks for.
      for (const m of stripComments(src).matchAll(LITERAL)) {
        const p = m[1];
        if (!CHECKABLE.test(p)) continue;
        if (!found.has(p)) found.set(p, path.relative(ROOT, file));
      }
    }
  }
  return found;
}

describe('asset references in the code point at files that exist', () => {
  test('the scan finds asset literals at all — otherwise this file silently checks nothing', () => {
    const found = collect();
    assert.ok(found.size > 0, 'the scan located asset literals (found ' + found.size + ')');
  });

  // A reference the code reads with a fallback is an OPTIONAL asset: loadoutThumbnails.js:11 does
  // `fetch(...).then(r => r.ok ? r.json() : null).catch(() => (images = {}))` — a missing index.json means "draw the
  // original image", which is a supported state, not a defect. Only references with no fallback are required.
  const OPTIONAL = new Set(['/assets/ui/loadout-thumbs/index.json']);

  test('every REQUIRED asset reference exists on disk (optional ones are reported, not failed)', (t) => {
    if (!hasAssets) return t.skip('public/assets is not installed in this checkout');
    const found = collect();
    const missing = [];
    const optionalMissing = [];
    for (const [p, where] of found) {
      const rel = p.replace(/^\/assets\//, '');
      if (fs.existsSync(path.join(ASSETS, rel))) continue;
      (OPTIONAL.has(p) ? optionalMissing : missing).push(p + '  (referenced in ' + where + ')');
    }
    if (optionalMissing.length) t.diagnostic('optional assets absent (supported fallback): ' + optionalMissing.join(', '));
    assert.deepEqual(missing, [], 'missing required assets:\n  ' + missing.join('\n  '));
  });

  test('the optional-asset list stays honest: each entry really is read with a fallback', () => {
    for (const p of OPTIONAL) {
      const found = collect();
      assert.ok(found.has(p), p + ' is still referenced somewhere (drop it from OPTIONAL if not)');
    }
  });

  test('no referenced path escapes the assets root (a ..-traversal would be a packaging bug)', () => {
    const found = collect();
    const escaping = [...found.keys()].filter((p) => p.includes('..'));
    assert.deepEqual(escaping, [], 'paths staying inside /assets: ' + escaping.join(', '));
  });
});
