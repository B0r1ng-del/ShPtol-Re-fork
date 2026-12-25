import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bossRankPct, bossRankTier, mergeLeaderRankRows } from '../../public/js/ui/nativeBossDamageRank.js';
import { computeReadyScale, READY_ALLY_SLOTS, READY_ENEMY_SLOTS } from '../../public/js/ui/nativeBattleReady.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('bossRankPct truncates downward and bossRankTier splits <=15 / <=30 / >30', () => {
  assert.equal(bossRankPct(1599, 10000), 15);
  assert.equal(bossRankPct(1600, 10000), 16);
  assert.equal(bossRankPct(3099, 10000), 30);
  assert.equal(bossRankPct(3100, 10000), 31);
  assert.equal(bossRankPct(15000, 10000), 100);
  assert.equal(bossRankPct(0, 10000), 0);

  assert.equal(bossRankTier(0), 1);
  assert.equal(bossRankTier(15), 1);
  assert.equal(bossRankTier(16), 2);
  assert.equal(bossRankTier(30), 2);
  assert.equal(bossRankTier(31), 3);
});

test('mergeLeaderRankRows keeps higher dmg, preserves golden/skin, caps at bossMaxHp and top 3', () => {
  const pub = [
    { pid: 'p1', uid: 1, chess: 'chess_a', tier: 5, dmg: 1200, golden: true },
    { pid: 'p2', uid: 2, chess: 'chess_b', tier: 4, dmg: 900 },
  ];
  const local = [
    { pid: 'p1', uid: 1, chess: 'chess_a', tier: 5, dmg: 1500, skin: 'char_a#1' },
    { pid: 'p3', uid: 3, chess: 'chess_c', tier: 6, dmg: 2500 },
    { pid: 'p4', uid: 4, chess: 'chess_d', tier: 3, dmg: 100 },
  ];
  const rows = mergeLeaderRankRows(pub, local, 2000);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => [r.pid, r.uid, r.dmg]), [
    ['p3', 3, 2000],
    ['p1', 1, 1500],
    ['p2', 2, 900],
  ]);
  assert.equal(rows[1].golden, true);
  assert.equal(rows[1].skin, 'char_a#1');
});

test('nativeBattleReady uses exact 1280x720 slots and boss bounds clamp', () => {
  assert.deepEqual([...READY_ALLY_SLOTS], [103, 203, 303, 403]);
  assert.deepEqual([...READY_ENEMY_SLOTS], [1162, 1053, 946.9, 840.8]);
  assert.equal(computeReadyScale({ width: 300, height: 300 }, { side: 'ally' }), 0.5);
  assert.equal(computeReadyScale({ width: 400, height: 400 }, { side: 'enemy', isBoss: false }), 0.375);
  assert.ok(computeReadyScale({ width: 2000, height: 1000 }, { side: 'enemy', isBoss: true }) <= 0.211);
  assert.equal(computeReadyScale({ width: 800, height: 800 }, { side: 'enemy', isBoss: true }), 0.375);
});

test('game.js mounts NativeBossDamageRank only in boss phases', () => {
  const game = read('public/js/screens/game.js');
  assert.match(game, /isBossPhase\(phase\) \? html`<\$\{HudConsumer\}[\s\S]*?<\$?\{NativeBossDamageRank\}/);
});
