import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateC2S } from '../../shared/protocol.js';
import { leaderOpsRows } from '../../shared/leaderOps.js';
import { cleanLeaderOps, syncFieldLeaderOps, leaderTopRows } from '../../server/match/leaderRank.js';
import { BattleLeaderHits } from '../../server/sim/battle/leaderHits.js';

test('validateC2S accepts valid b.progress.ops with golden/skin and rejects bad entries', () => {
  const base = { t: 'b.progress', battleId: 'b.1', gt: 10, killed: 1, total: 5, done: false };
  assert.equal(validateC2S({
    ...base,
    ops: [{ uid: 1, pid: 'p1', chess: 'chess_1_01_b', tier: 5, dmg: 1200, golden: true, skin: 'char_002_amiya#1' }],
  }), null);
  assert.ok(validateC2S({
    ...base,
    ops: [{ uid: 1, pid: 'p1', chess: 'chess_1_01', tier: 5, dmg: 1200, golden: 'yes' }],
  }));
});

test('leaderHits, leaderOpsRows and leaderRank preserve golden and skin metadata', () => {
  const mock = Object.create(BattleLeaderHits.prototype);
  mock.kind = 'boss';
  mock.noteLeaderDamage({ kind: 'op', uid: 7, ownerId: 'p1', defId: 'chess_a_b', def: { tier: 6, golden: true }, skin: 'char_a_2' }, 500);
  const hits = mock.leaderHits();
  assert.deepEqual(hits, [{ pid: 'p1', uid: 7, chess: 'chess_a_b', tier: 6, dmg: 500, golden: true, skin: 'char_a_2' }]);

  const ops = leaderOpsRows(hits);
  assert.equal(ops[0].golden, true);
  assert.equal(ops[0].skin, 'char_a_2');

  const pool = { ops: new Map() };
  syncFieldLeaderOps(pool, {
    fieldId: 'b1',
    mode: 'client',
    players: ['p1'],
    bossBy: { p1: 500 },
    opsReport: cleanLeaderOps(ops),
  });
  const top = leaderTopRows(pool, () => 0);
  assert.deepEqual(top, [{ pid: 'p1', uid: 7, chess: 'chess_a_b', tier: 6, dmg: 500, golden: true, skin: 'char_a_2' }]);
});
