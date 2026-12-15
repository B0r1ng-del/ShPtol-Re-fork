// The tier chip sprite must come from the official `img_chess_level_1..6` set.
//
// History: `tierChipUrl()` was once pointed at `cardLevel/cardLevel_<n>.png`, which is the same
// artwork re-encoded but INCOMPLETE (only 0/1/3/4/6). Tier 2 got a one-off special case and tier 5
// silently fell back to the grey hand-drawn octagon — the "五级标志被换了" report. These assertions
// pin the single authoritative set so it cannot drift back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('tierChipUrl maps 1..6 onto the official img_chess_level sprites', async () => {
  const { tierChipUrl } = await import('../../public/js/tierChipUrl.js');
  for (let n = 1; n <= 6; n++) {
    const url = tierChipUrl(n);
    assert.equal(url, `/assets/ui/shopCard/img_chess_level_${n}.png`, `tier ${n} must use the official sprite`);
    assert.ok(!url.includes('cardLevel'), `tier ${n} must not point at the incomplete cardLevel set`);
  }
});

test('every sprite tierChipUrl can return exists on disk', async () => {
  const { tierChipUrl } = await import('../../public/js/tierChipUrl.js');
  for (let n = 1; n <= 6; n++) {
    const rel = tierChipUrl(n).replace(/^\//, '');
    assert.ok(existsSync(join(ROOT, 'public', rel)), `missing sprite for tier ${n}: ${rel}`);
  }
});

test('out-of-range tiers clamp into 1..6 (there is no level-0 sprite)', async () => {
  const { tierChipUrl } = await import('../../public/js/tierChipUrl.js');
  for (const [input, want] of [[0, 1], [-3, 1], [9, 6], [NaN, 1]]) {
    const url = tierChipUrl(input);
    const n = Number(url.match(/img_chess_level_(\d+)\.png$/)?.[1]);
    assert.equal(n, want, `tierChipUrl(${input}) must clamp to ${want}, got ${n}`);
  }
});

test('the field chip atlas loads 1..6, never a level 0', () => {
  const src = read('public/js/render/textures.js');
  assert.ok(
    /for \(let n = 1; n <= 6; n\+\+\)/.test(src),
    'ensureChipImages must iterate 1..6 — asking for 0 only 404s',
  );
  assert.ok(
    !/Math\.max\(0, Math\.min\(6/.test(src),
    'no tier clamp may keep 0 in range: the official set starts at 1',
  );
});

test('the coloured bitmap is never greyed out (r69 rule survives)', () => {
  const css = read('public/css/battle-shop-ui/20261030-r1/battle-shop.css');
  assert.ok(/\.tier--img/.test(css), '.tier--img styling must still exist');
  // The real rule is scoped under .gm .shopbar and carries a leading space before {filter}.
  const greyRules = css.match(/[^{}]*\.tier:not\(\.tier--img\)\s*\{[^}]*\}/g) || [];
  assert.ok(greyRules.length > 0, 'a :not(.tier--img) fallback rule must exist');
  for (const rule of greyRules) {
    assert.ok(
      /filter:\s*grayscale\(1\)/.test(rule),
      'the fallback rule must grey out the CSS octagon',
    );
    assert.ok(
      !/\.tier--img\s*\{[^}]*grayscale/.test(css),
      'grayscale must never be applied to .tier--img itself',
    );
  }
});

test('every tier sprite is drawn on the 45px canvas the cards were sized for', () => {
  // The client ships 40x40 with ~78% fill; installed as-is the chips read visibly smaller than
  // the version before it. They are re-laid onto the 45px canvas the shop bar was sized against,
  // so the rendered glyph matches the previous size while keeping the client artwork.
  for (let n = 1; n <= 6; n++) {
    const p = join(ROOT, 'public', 'assets', 'ui', 'shopCard', `img_chess_level_${n}.png`);
    const b = readFileSync(p);
    const w = b.readUInt32BE(16);
    const h = b.readUInt32BE(20);
    assert.equal(w, 45, `tier ${n} sprite width must be 45 (was ${w})`);
    assert.equal(h, 45, `tier ${n} sprite height must be 45 (was ${h})`);
  }
});

test('cardLevel is not referenced as a live sprite source', () => {
  // Comments may mention the directory (to warn against going back to it) — strip them first and
  // assert on executable code only.
  const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const urlCode = stripComments(read('public/js/tierChipUrl.js'));
  assert.ok(!urlCode.includes('cardLevel/'), 'tierChipUrl must not read from the incomplete cardLevel dir');
  const compCode = stripComments(read('public/js/ui/components.js'));
  assert.ok(!/cardLevel\//.test(compCode), 'components.js must not build cardLevel URLs');
});
