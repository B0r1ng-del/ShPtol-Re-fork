// Multi-track coordinator for dynamic battle prompts (center stage, top broadcast strip, per-player avatar bubbles).
import { PHASE } from '../../../../shared/constants.js';
import { enqueueTickerLines, pruneTickerLines, nextTickerLine } from '../ticker.js';

export const PROMPT_PRIORITY = Object.freeze({
  ENDING: 100,
  HIDDEN_BOSS: 90,
  BOSS_PREPARE: 85,
  GAME_START: 80,
  UNITE: 70,
  ROUND_RESULT: 65,
  ROUND_START: 60,
  SELF_TURN: 50,
});

const VALID_PHASES_BY_TYPE = Object.freeze({
  GAME_START: new Set([PHASE.ROUND_START, PHASE.SP_DRAFT, PHASE.PREP, PHASE.COMBAT]),
  ROUND_START: new Set([PHASE.ROUND_START, PHASE.SP_DRAFT, PHASE.PREP]),
  ROUND_RESULT: new Set([PHASE.SETTLE, PHASE.ROUND_START, PHASE.PREP]),
  UNITE: new Set([PHASE.UNITE]),
  SELF_TURN: new Set([PHASE.SP_DRAFT]),
  BOSS_PREPARE: new Set([PHASE.ROUND_START, PHASE.SP_DRAFT, PHASE.PREP, PHASE.FINAL_ASSAULT]),
  HIDDEN_BOSS: new Set([PHASE.ROUND_START, PHASE.SP_DRAFT, PHASE.PREP, PHASE.HIDDEN_CORE]),
});

const MAX_BUBBLES_PER_PLAYER = 4;

function centerPriority(item) {
  if (Number.isFinite(item?.priority)) return item.priority;
  return PROMPT_PRIORITY[item?.type] ?? 0;
}

function centerItemValid(item, phase, round) {
  if (!item) return false;
  if (item.type === 'ENDING') return true;
  if (phase === PHASE.RESULT || phase === PHASE.LOBBY) return false;
  const allowed = VALID_PHASES_BY_TYPE[item.type];
  if (allowed && phase && !allowed.has(phase)) return false;
  if (Number.isInteger(round) && Number.isInteger(item.round)) {
    if (item.type === 'ROUND_START' || item.type === 'UNITE' || item.type === 'ROUND_RESULT' || item.type === 'BOSS_PREPARE') {
      if (item.round !== round) return false;
    }
  }
  return true;
}

export function createPromptQueue() {
  let seq = 0;
  let curRound = null;
  let activeCenter = null;
  let centerQueue = [];
  const seenCenter = new Set();

  let activeBroadcast = null;
  let broadcastQueue = [];
  const seenBroadcast = new Set();

  /** @type {Map<string, { active: any, queue: any[] }>} */
  const bubbleTracks = new Map();
  const seenBubbles = new Set();

  function sortCenterQueue() {
    centerQueue.sort((a, b) => (b._prio - a._prio) || (a._seq - b._seq));
  }

  function promoteCenter() {
    if (activeCenter || !centerQueue.length) return;
    activeCenter = centerQueue.shift() || null;
  }

  function promoteBroadcast() {
    if (activeBroadcast || !broadcastQueue.length) return;
    const next = nextTickerLine(broadcastQueue, curRound);
    activeBroadcast = next.line;
    broadcastQueue = next.queue;
  }

  return {
    enqueueCenter(item) {
      if (!item || !item.type) return false;
      const key = item.dedupeKey || `${item.type}:${item.round ?? ''}:${item.kind ?? ''}`;
      if (seenCenter.has(key)) return false;
      seenCenter.add(key);
      const entry = {
        ...item,
        dedupeKey: key,
        _prio: centerPriority(item),
        _seq: ++seq,
      };
      if (!activeCenter) {
        activeCenter = entry;
      } else {
        centerQueue.push(entry);
        sortCenterQueue();
      }
      return true;
    },

    completeCenter(dedupeKey = null) {
      if (!activeCenter) return false;
      if (dedupeKey != null && activeCenter.dedupeKey !== dedupeKey) return false;
      activeCenter = null;
      promoteCenter();
      return true;
    },

    enqueueBroadcast(item, round = curRound) {
      if (!item || !item.text) return false;
      if (Number.isInteger(round)) curRound = round;
      const key = item.id != null ? String(item.id) : null;
      if (key && seenBroadcast.has(key)) return false;
      if (key) seenBroadcast.add(key);
      const res = enqueueTickerLines(broadcastQueue, activeBroadcast, [item]);
      broadcastQueue = res.queue;
      activeBroadcast = res.cur;
      promoteBroadcast();
      return true;
    },

    completeBroadcast(id = null) {
      if (!activeBroadcast) return false;
      if (id != null && activeBroadcast.id !== id) return false;
      activeBroadcast = null;
      promoteBroadcast();
      return true;
    },

    enqueueBubble(bubble) {
      if (!bubble || !bubble.playerId) return false;
      const key = bubble.id != null ? String(bubble.id) : null;
      if (key && seenBubbles.has(key)) return false;
      if (key) seenBubbles.add(key);
      let track = bubbleTracks.get(bubble.playerId);
      if (!track) {
        track = { active: null, queue: [] };
        bubbleTracks.set(bubble.playerId, track);
      }
      if (!track.active) {
        track.active = bubble;
      } else {
        track.queue.push(bubble);
        if (track.queue.length > MAX_BUBBLES_PER_PLAYER) {
          track.queue.shift();
        }
      }
      return true;
    },

    completeBubble(playerId, id = null) {
      const track = bubbleTracks.get(playerId);
      if (!track || !track.active) return false;
      if (id != null && track.active.id !== id) return false;
      track.active = track.queue.shift() || null;
      if (!track.active && !track.queue.length) bubbleTracks.delete(playerId);
      return true;
    },

    pruneForPhase(phase, round = null) {
      if (Number.isInteger(round)) curRound = round;
      let changed = false;

      if (phase === PHASE.RESULT) {
        if (activeCenter && activeCenter.type !== 'ENDING') {
          activeCenter = null;
          changed = true;
        }
        if (centerQueue.length) {
          const kept = centerQueue.filter((it) => it.type === 'ENDING');
          if (kept.length !== centerQueue.length) {
            centerQueue = kept;
            changed = true;
          }
        }
        promoteCenter();
      } else if (phase) {
        if (activeCenter && !centerItemValid(activeCenter, phase, curRound)) {
          activeCenter = null;
          changed = true;
        }
        const beforeLen = centerQueue.length;
        centerQueue = centerQueue.filter((it) => centerItemValid(it, phase, curRound));
        if (centerQueue.length !== beforeLen) changed = true;
        if (!activeCenter) promoteCenter();
      }

      const prunedB = pruneTickerLines(broadcastQueue, activeBroadcast, curRound);
      if (prunedB.queue.length !== broadcastQueue.length || prunedB.dropCur) {
        broadcastQueue = prunedB.queue;
        if (prunedB.dropCur) activeBroadcast = null;
        promoteBroadcast();
        changed = true;
      }

      return changed;
    },

    patchCenter(dedupeKey, patch) {
      if (!dedupeKey || !patch) return false;
      if (activeCenter && activeCenter.dedupeKey === dedupeKey) {
        activeCenter = { ...activeCenter, ...patch };
        return true;
      }
      const idx = centerQueue.findIndex((it) => it && it.dedupeKey === dedupeKey);
      if (idx >= 0) {
        centerQueue[idx] = { ...centerQueue[idx], ...patch };
        return true;
      }
      return false;
    },

    reset() {
      seq = 0;
      curRound = null;
      activeCenter = null;
      centerQueue = [];
      seenCenter.clear();
      activeBroadcast = null;
      broadcastQueue = [];
      seenBroadcast.clear();
      bubbleTracks.clear();
      seenBubbles.clear();
    },

    snapshot() {
      const bubbles = new Map();
      for (const [pid, track] of bubbleTracks) {
        if (track.active) bubbles.set(pid, track.active);
      }
      return {
        center: activeCenter,
        centerQueue: centerQueue.slice(),
        broadcast: activeBroadcast,
        broadcastQueue: broadcastQueue.slice(),
        bubbles,
      };
    },
  };
}
