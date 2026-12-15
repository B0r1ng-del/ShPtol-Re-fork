// .gitignore keeps per-machine state out of the repository (and so out of the release packages, which ship tracked
// files only: tools/package.mjs). GitHub #258: a local npm cache (`npm_config_cache=./.npm-cache`, `npm ci --cache
// .npm-cache`) must never be committed by any contributor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lines = readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim());

/** git's own verdict on a path (null when git or the repository is not available). */
function ignored(rel) {
  try {
    execFileSync('git', ['-c', `safe.directory=${path.resolve(ROOT).replace(/\\/g, '/')}`, 'check-ignore', '-q', '--no-index', rel], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch (e) {
    return e && e.status === 1 ? false : null;
  }
}

test('GitHub #258: the local npm cache (.npm-cache/) is ignored, like node_modules/ and .cache/', () => {
  for (const entry of ['.npm-cache/', 'node_modules/', '.cache/']) assert.ok(lines.includes(entry), `.gitignore lists ${entry}`);
  for (const rel of ['.npm-cache/_cacache/index-v5/00/aa', '.npm-cache/_logs/debug-0.log']) {
    const v = ignored(rel);
    if (v !== null) assert.equal(v, true, `${rel} is ignored`);
  }
  assert.notEqual(ignored('package.json'), true, 'a tracked file is not');
});

test('a symlinked node_modules, vendor, art or cache folder (a worktree sharing them) is ignored too', () => {
  // ★ 2026-11-28（第 117 轮）：`/public/fonts` 从「必须被忽略」的名单里移除 —— 它已被**有意跟踪**。
  //   依据是 HEAD 提交 305cfcdf9：`public/fonts/` 曾被 .gitignore 整目录排除，导致全新 clone 跑 npm test 时
  //   `test/assets.test.js:775` 报 7 条 /fonts/ 缺失；而 index.html:32 加载 /fonts/fonts.css、每个界面都依赖这几款字面，
  //   且 fonts 没有 vendor 那样的 npm ci postinstall 自动补齐机制，所以 7 个免费 OFL 字体（225 KB）必须入库。
  //   AGENTS.md 的「No game art in git」只针对 /public/assets，不针对免费字体。
  //   ★ 守卫强度未降：另外四个目录仍逐项断言「必须被忽略」；额外加一条**反向**断言，
  //   锁住「字体必须保持未被忽略且已被跟踪」，将来谁把 public/fonts 重新写进 ignore 会立刻红。
  for (const entry of ['/node_modules', '/public/vendor', '/public/assets', '/.cache']) assert.ok(lines.includes(entry), `.gitignore lists ${entry}`);
  // without a trailing slash and absent from the index, git checks the path as a file: what a symlink is to it
  for (const rel of ['node_modules', 'public/vendor', 'public/assets', '.cache']) {
    const v = ignored(rel);
    if (v !== null) assert.equal(v, true, `${rel} as a symlink is ignored`);
  }
  // ★ 反向守卫（第 117 轮）：字体是**故意**入库的，谁也不许把它重新写回 ignore。
  assert.equal(ignored('public/fonts'), false, 'public/fonts must stay UNignored: the free OFL fonts ship with the repo');
  assert.equal(ignored('public/fonts/fonts.css'), false, 'the font stylesheet is shipped too');
});
