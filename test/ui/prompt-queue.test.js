import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { PHASE } from '../../shared/constants.js';
import { createPromptQueue } from '../../public/js/ui/dynamicUi/promptQueue.js';

describe('promptQueue', () => {
  test('center track orders by priority, preserves FIFO within equal priority, and deduplicates', () => {
    const q = createPromptQueue();
    assert.equal(q.enqueueCenter({ type: 'ROUND_START', dedupeKey: 'rs:1', round: 1 }), true);
    assert.equal(q.enqueueCenter({ type: 'SELF_TURN', dedupeKey: 'st:1', round: 1 }), true);
    assert.equal(q.enqueueCenter({ type: 'GAME_START', dedupeKey: 'gs:1', round: 1 }), true);
    assert.equal(q.enqueueCenter({ type: 'GAME_START', dedupeKey: 'gs:1', round: 1 }), false);

    assert.equal(q.snapshot().center?.type, 'ROUND_START');
    assert.deepEqual(q.snapshot().centerQueue.map((x) => x.type), ['GAME_START', 'SELF_TURN']);

    assert.equal(q.completeCenter('wrong'), false);
    assert.equal(q.completeCenter('rs:1'), true);
    assert.equal(q.snapshot().center?.type, 'GAME_START');
    assert.equal(q.completeCenter(), true);
    assert.equal(q.snapshot().center?.type, 'SELF_TURN');
  });

  test('pruneForPhase removes stale center prompts and keeps ENDING in PHASE.RESULT', () => {
    const q = createPromptQueue();
    q.enqueueCenter({ type: 'ROUND_START', dedupeKey: 'rs:1', round: 1 });
    q.enqueueCenter({ type: 'UNITE', dedupeKey: 'u:1', round: 1 });
    q.enqueueCenter({ type: 'ENDING', dedupeKey: 'end:1' });

    // In PREP, queued UNITE is dropped while ENDING survives wait.
    q.pruneForPhase(PHASE.PREP, 1);
    assert.deepEqual(q.snapshot().centerQueue.map((x) => x.type), ['ENDING']);

    const q2 = createPromptQueue();
    q2.enqueueCenter({ type: 'ROUND_START', dedupeKey: 'rs:2', round: 2 });
    q2.enqueueCenter({ type: 'SELF_TURN', dedupeKey: 'st:2', round: 2 });
    q2.enqueueCenter({ type: 'ENDING', dedupeKey: 'end:win' });
    q2.pruneForPhase(PHASE.RESULT, 2);
    assert.equal(q2.snapshot().center?.type, 'ENDING');
    assert.equal(q2.snapshot().centerQueue.length, 0);
  });

  test('pruneForPhase clears expired activeCenter across rounds while preserving cross-phase GAME_START', () => {
    const q = createPromptQueue();
    q.enqueueCenter({ type: 'ROUND_RESULT', dedupeKey: 'rr:6', round: 6 });
    assert.equal(q.snapshot().center?.dedupeKey, 'rr:6');

    assert.equal(q.pruneForPhase(PHASE.PREP, 7), true);
    assert.equal(q.snapshot().center, null);

    q.enqueueCenter({ type: 'ROUND_RESULT', dedupeKey: 'rr:7', round: 7 });
    assert.equal(q.snapshot().center?.dedupeKey, 'rr:7');

    const qStart = createPromptQueue();
    qStart.enqueueCenter({ type: 'GAME_START', dedupeKey: 'gs:1', round: 1 });
    assert.equal(qStart.pruneForPhase(PHASE.PREP, 1), false);
    assert.equal(qStart.snapshot().center?.dedupeKey, 'gs:1');
    assert.equal(qStart.pruneForPhase(PHASE.COMBAT, 1), false);
    assert.equal(qStart.snapshot().center?.dedupeKey, 'gs:1');
  });

  test('broadcast track respects priority ordering and prunes stale BOSS_HIT across rounds', () => {
    const q = createPromptQueue();
    q.enqueueBroadcast({ id: 'b1', text: 'first', priority: 1, round: 14 }, 14);
    q.enqueueBroadcast({ id: 'b2', text: 'shop', priority: 11, round: 14 }, 14);
    q.enqueueBroadcast({ id: 'b3', type: 'BOSS_HIT', playerId: 'p1', text: '20%', priority: 30, round: 14 }, 14);

    assert.equal(q.snapshot().broadcast?.id, 'b1');
    assert.deepEqual(q.snapshot().broadcastQueue.map((x) => x.id), ['b3', 'b2']);

    // Advancing to round 15 drops stale round-14 BOSS_HIT from queue.
    q.pruneForPhase(PHASE.HIDDEN_CORE, 15);
    assert.deepEqual(q.snapshot().broadcastQueue.map((x) => x.id), ['b2']);
    q.completeBroadcast('b1');
    assert.equal(q.snapshot().broadcast?.id, 'b2');
  });

  test('bubble tracks enqueue per player independently, cap queue at 4, and reset clears state', () => {
    const q = createPromptQueue();
    for (let i = 1; i <= 6; i++) {
      q.enqueueBubble({ id: `p1:${i}`, playerId: 'p1', kind: 'SHOP_LEVEL' });
    }
    q.enqueueBubble({ id: 'p2:1', playerId: 'p2', kind: 'PERFECT_BATTLE' });

    const snap = q.snapshot();
    assert.equal(snap.bubbles.get('p1')?.id, 'p1:1');
    assert.equal(snap.bubbles.get('p2')?.id, 'p2:1');

    // Active is p1:1; queued capped at 4 -> p1:3, p1:4, p1:5, p1:6
    assert.equal(q.completeBubble('p1', 'p1:1'), true);
    assert.equal(q.snapshot().bubbles.get('p1')?.id, 'p1:3');

    q.reset();
    assert.equal(q.snapshot().bubbles.size, 0);
    assert.equal(q.snapshot().center, null);
    assert.equal(q.snapshot().broadcast, null);
  });
});
