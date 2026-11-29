#!/usr/bin/env node
// tools/test-sweep.mjs — run the六类专项测试 by explicit file list.
//
// Why not `node --test <dir>`: on Windows Node 22 a directory argument silently runs a single file, so the suites would
// report green while checking almost nothing. This walks the six directories itself and passes every file explicitly,
// the same way tools/test-run.mjs does for the main corpus.
//
// Usage:
//   node tools/test-sweep.mjs                 # all six categories
//   node tools/test-sweep.mjs contract perf   # only the named categories
//   node tools/test-sweep.mjs --list          # print the files without running them
//
// Each category is one child process, so a category's failure does not hide the others and the per-category summary
// (tests / pass / fail / skipped) is reported separately — the shape this project's reports use.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The six categories and what each one is for. */
export const CATEGORIES = {
  contract: 'data-interface contracts: the sim wire format and the browser seam',
  logic: 'game-logic invariants and the deterministic-seed contract',
  runtime: 'normal runnability: consecutive battles, rapid and repeated actions',
  perf: 'performance: measured throughput and heap growth, recorded to _backup/perf-report',
  visual: 'visual regression, static half: the CSS/JS join (pixels need a browser)',
  assets: 'resource integrity: asset literals in the code versus the files on disk',
};

/** Every *.test.js under one category directory, sorted for a stable order. */
function filesOf(cat) {
  const dir = path.join(ROOT, 'test', cat);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.test.js'))
    .sort()
    .map((f) => path.join('test', cat, f));
}

/** Parse the TAP summary of one child run. */
function summarize(tap) {
  const num = (label) => {
    const m = tap.match(new RegExp('^# ' + label + ' (\\d+)$', 'm'));
    return m ? Number(m[1]) : 0;
  };
  return { tests: num('tests'), pass: num('pass'), fail: num('fail'), skipped: num('skipped'), cancelled: num('cancelled') };
}

const args = process.argv.slice(2);
const listOnly = args.includes('--list');
const wanted = args.filter((a) => !a.startsWith('--'));
const cats = wanted.length ? wanted : Object.keys(CATEGORIES);

for (const c of cats) {
  if (!(c in CATEGORIES)) {
    console.error(`unknown category "${c}" — known: ${Object.keys(CATEGORIES).join(', ')}`);
    process.exit(2);
  }
}

let totals = { tests: 0, pass: 0, fail: 0, skipped: 0, cancelled: 0 };
let anyMissing = false;

for (const cat of cats) {
  const files = filesOf(cat);
  if (!files.length) { anyMissing = true; console.error(`[${cat}] no test files found`); continue; }
  if (listOnly) { console.log(`[${cat}] ${CATEGORIES[cat]}`); for (const f of files) console.log('  ' + f); continue; }

  console.log(`\n=== ${cat} — ${CATEGORIES[cat]} ===`);
  // TEMP/TMP are inherited on purpose: docs/CI.md requires a writable temp volume, and this runner must not silently
  // pick a different one than the caller tested with.
  const res = spawnSync(process.execPath, ['--test', ...files], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const out = (res.stdout || '') + (res.stderr || '');
  const s = summarize(out);
  console.log(`  tests ${s.tests} / pass ${s.pass} / fail ${s.fail} / skipped ${s.skipped} / cancelled ${s.cancelled}`);
  if (s.fail > 0 || res.status !== 0) {
    // Show only the failing lines, so a green category stays one line.
    for (const line of out.split('\n')) if (/^\s*not ok /.test(line)) console.log('  ' + line.trim());
  }
  totals = { tests: totals.tests + s.tests, pass: totals.pass + s.pass, fail: totals.fail + s.fail, skipped: totals.skipped + s.skipped, cancelled: totals.cancelled + s.cancelled };
}

if (!listOnly) {
  console.log(`\n=== total ===`);
  console.log(`  tests ${totals.tests} / pass ${totals.pass} / fail ${totals.fail} / skipped ${totals.skipped} / cancelled ${totals.cancelled}`);
  process.exit(totals.fail > 0 || anyMissing ? 1 : 0);
}
