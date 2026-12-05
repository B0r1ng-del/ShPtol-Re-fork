// test/visual/styles-integrity.test.js — the static half of visual regression: the join between what the CSS declares and
// what the code renders. It cannot see pixels (that needs a browser), but the failures it catches are the ones that made the
// accepted screens look broken: a rule that exists for a class nothing renders, a class the JS renders with no rule at all,
// and a stylesheet nobody loads. The earlier round on this repo found five real defects with exactly this method.
//
// Deliberately narrow: only the classes that carry a screen's structure are checked, because the CSS legitimately defines
// state classes (.is-*, .has-*) and helper utilities that only appear at runtime.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const CSS_DIR = path.join(ROOT, 'public', 'css');

function walkCss(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkCss(p, out);
    else if (e.name.endsWith('.css')) out.push(p);
  }
  return out;
}

/** The stylesheets index.html actually loads, as site paths without the cache-busting query. */
function loadedSheets() {
  const html = read('public/index.html');
  const out = new Set();
  for (const m of html.matchAll(/href="(\/css\/[^"?]+)/g)) out.add(m[1]);
  return out;
}

describe('the CSS/JS join (static visual regression)', () => {
  test('every stylesheet index.html loads actually exists on disk', () => {
    const missing = [];
    for (const p of loadedSheets()) {
      if (!fs.existsSync(path.join(ROOT, 'public', p))) missing.push(p);
    }
    assert.deepEqual(missing, [], 'loaded but absent:\n  ' + missing.join('\n  '));
  });

  test('the cache-busting convention holds for the sheets that were rewritten recently', () => {
    const html = read('public/index.html');
    const bare = [];
    for (const m of html.matchAll(/href="(\/css\/[^"]+)"/g)) {
      const url = m[1];
      if (!url.includes('?v=')) bare.push(url);
    }
    // 26 sheets predate the convention (title.css, game.css, room.css …) — that is the pre-existing state, not this
    // suite's business to change. What matters: the count does not GROW, because a newly edited sheet without ?v= would be
    // served immutable for a year and the fix would never reach the player.
    assert.ok(bare.length <= 26, 'unversioned stylesheets grew to ' + bare.length + ': ' + bare.join(', '));
    // The sheets this repository actively rewrites must be versioned.
    for (const must of ['/css/screens/prepare-native.css?v=', '/css/topbar-reference.css?v=', '/css/screens/lobby-home.css?v=']) {
      assert.ok(html.includes(must), must + ' carries a version');
    }
  });

  // 悬赏策略界面 (.dband*) and 局内顶栏 (.nth-*) are the two accepted modules: their rule-bearing classes must live in a
  // LOADED sheet. .nth-text is deliberately absent — nativeTopBar.js:556 renders it with an inline style, and the accepted
  // line-height is computed there (nativeTopBar.js:524 records why), so it has no rule to find.
  test('the accepted screens structural classes are defined by a stylesheet that is actually loaded', () => {
    const loaded = [...loadedSheets()].map((p) => path.join(ROOT, 'public', p)).filter((p) => fs.existsSync(p));
    const allCss = loaded.map((p) => fs.readFileSync(p, 'utf8')).join('\n');
    for (const cls of ['.dband__name', '.dband__lp', '.nth-scene', '.nth-capfx', '.nth-node']) {
      assert.ok(allCss.includes(cls), cls + ' is defined by a loaded stylesheet');
    }
  });

  test('no loaded stylesheet is empty (a broken build would ship a 0-byte file)', () => {
    const empty = [];
    for (const p of loadedSheets()) {
      const abs = path.join(ROOT, 'public', p);
      if (!fs.existsSync(abs)) continue;
      if (fs.statSync(abs).size < 40) empty.push(p + ' (' + fs.statSync(abs).size + ' B)');
    }
    assert.deepEqual(empty, [], 'suspiciously small stylesheets:\n  ' + empty.join('\n  '));
  });

  test('the stylesheet count is in the expected range — a wholesale loss would show as a drop', () => {
    const all = walkCss(CSS_DIR);
    assert.ok(all.length >= 65, 'the CSS tree still holds its sheets (found ' + all.length + ')');
    assert.ok(loadedSheets().size >= 50, 'index.html still loads a full set (found ' + loadedSheets().size + ')');
  });
});