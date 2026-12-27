// server/match/match/pause.js — Match methods: pause & battle-speed voting (g.pause / g.speed) — unanimous consent
// across connected, alive human players; pause works across all active phases, speed only during combat & boss phases.
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { PHASE, ERR, BATTLE_SPEED_NORMAL, BATTLE_SPEED_FAST } from '../../../shared/constants.js';
import { BOSS_CLOCK_MS, OK, fail } from './common.js';

const SPEED_PHASES = new Set([PHASE.COMBAT, PHASE.FINAL_ASSAULT, PHASE.HIDDEN_CORE]);

export class MatchPause {
  /** Connected, non-left, alive human players eligible to vote on pause / speed. */
  _voteVoters() {
    return this.order.filter((p) => !p.isBot && !p.left && p.connected && p.alive);
  }

  /** Drop stale voter IDs that are no longer eligible. Returns true when either vote set changed. */
  _pruneVotes() {
    const eligible = new Set(this._voteVoters().map((p) => p.playerId));
    let changed = false;
    for (const id of [...this.pauseVotes]) {
      if (!eligible.has(id)) { this.pauseVotes.delete(id); changed = true; }
    }
    for (const id of [...this.speedVotes]) {
      if (!eligible.has(id)) { this.speedVotes.delete(id); changed = true; }
    }
    return changed;
  }

  _clearSpeedVotes() {
    if (!this.speedVotes.size) return;
    this.speedVotes.clear();
    this.markPublic();
  }

  _clearPauseVotes() {
    if (!this.pauseVotes.size) return;
    this.pauseVotes.clear();
    this.markPublic();
  }

  /**
   * Re-evaluate pause / speed votes after a voter disconnected, left, or was eliminated.
   * When no eligible human voters remain, clear both votes and resume if paused so the server takes over cleanly.
   */
  _onVotersChanged(removedId = null) {
    let changed = false;
    if (removedId) {
      if (this.pauseVotes.delete(removedId)) changed = true;
      if (this.speedVotes.delete(removedId)) changed = true;
    }
    if (this._pruneVotes()) changed = true;
    const voters = this._voteVoters();
    if (!voters.length) {
      if (this.pauseVotes.size) { this.pauseVotes.clear(); changed = true; }
      if (this.speedVotes.size) { this.speedVotes.clear(); changed = true; }
      if (this.paused) this._resume();
      else if (changed) this.markPublic();
      return;
    }
    if (this.pauseVotes.size > 0 && voters.every((p) => this.pauseVotes.has(p.playerId))) {
      this.pauseVotes.clear();
      changed = false;
      if (this.paused) this._resume();
      else this._enterPause();
    }
    if (this.speedVotes.size > 0 && SPEED_PHASES.has(this.phase)
      && this.fields.some((f) => f.live && !f.done)
      && voters.every((p) => this.speedVotes.has(p.playerId))) {
      this.speedVotes.clear();
      changed = false;
      this._applyBattleSpeed(this.gameSpeed === BATTLE_SPEED_FAST ? BATTLE_SPEED_NORMAL : BATTLE_SPEED_FAST);
    }
    if (changed) this.markPublic();
  }

  _applyBattleSpeed(speed) {
    if (speed === this.gameSpeed) return;
    const ratio = this.gameSpeed / speed;
    this.gameSpeed = speed;
    // Preserve elapsed game time, even when speed changes while paused.
    const now = this._clockNow();
    const retime = (at) => now + (at - now) * ratio;
    if (this.deadline) this.deadline = Math.round(retime(this.deadline));
    if (this.overtimeAt) this.overtimeAt = Math.round(retime(this.overtimeAt));
    if (this._bossStartAt != null) this._bossStartAt = retime(this._bossStartAt);
    for (const f of this.fields) {
      if (!f.cc || f.done) continue;
      f.startAt = retime(f.startAt);
      if (f.deadlineTimer) this._armDeadline(f);
      if (f.doneTimer) this._armRelease(f);
    }
    this.markPublic();
  }

  setBattleSpeed(ps, speed) {
    if (!ps || ps.isBot || ps.left || !ps.connected || !ps.alive || this._finalEnding) return fail(ERR.WRONG_PHASE);
    if (speed !== BATTLE_SPEED_NORMAL && speed !== BATTLE_SPEED_FAST) return fail(ERR.BAD_MSG);
    if (!SPEED_PHASES.has(this.phase) || !this.fields.some((f) => f.live && !f.done)) {
      return fail(ERR.WRONG_PHASE, 'speed only available in combat or boss phases');
    }
    this._pruneVotes();
    const voters = this._voteVoters();
    if (speed === this.gameSpeed) {
      if (this.speedVotes.delete(ps.playerId)) this.markPublic();
      return OK;
    }
    this.speedVotes.add(ps.playerId);
    if (voters.length && voters.every((p) => this.speedVotes.has(p.playerId))) {
      this.speedVotes.clear();
      this._applyBattleSpeed(speed);
      return OK;
    }
    this.markPublic();
    return OK;
  }

  /**
   * Pause / resume vote (g.pause { on }): allowed in every active match phase for solo and co-op alike.
   * Requires unanimous consent from all connected, alive human players (solo 1/1 applies immediately).
   * Sending the current state withdraws the caller's vote (idempotent when they have no vote).
   */
  setPause(ps, on) {
    if (this.disposed || this.ended || this._finalEnding || this.phase === PHASE.LOBBY || this.phase === PHASE.RESULT) {
      return fail(ERR.WRONG_PHASE, 'match not active');
    }
    if (!ps || ps.isBot || ps.left || !ps.connected || !ps.alive) {
      return fail(ERR.WRONG_PHASE, 'cannot vote pause');
    }
    const want = !!on;
    this._pruneVotes();
    const voters = this._voteVoters();
    if (want === this.paused) {
      if (this.pauseVotes.delete(ps.playerId)) this.markPublic();
      return OK;
    }
    this.pauseVotes.add(ps.playerId);
    if (voters.length && voters.every((p) => this.pauseVotes.has(p.playerId))) {
      this.pauseVotes.clear();
      if (want) this._enterPause();
      else this._resume();
      return OK;
    }
    this.markPublic();
    return OK;
  }

  _enterPause() {
    if (this.paused) return;
    const now = this.sched.now();
    this.paused = true;
    this._pausedAt = now;
    if (this._phaseTimer && this._phaseTimerMeta) {
      this.cancel(this._phaseTimer);
      this._phaseTimer = null;
      this._pausedPhaseRemain = Math.max(1, this._phaseTimerMeta.dueAt - now);
    }
    if (this._turnTimer && this._turnTimerMeta) {
      this.cancel(this._turnTimer);
      this._turnTimer = null;
      this._pausedTurnRemain = Math.max(1, this._turnTimerMeta.dueAt - now);
    }
    if (this._uniteLeadTimer && this._uniteLeadMeta) {
      this.cancel(this._uniteLeadTimer);
      this._uniteLeadTimer = null;
      this._pausedUniteLeadRemain = Math.max(1, this._uniteLeadMeta.dueAt - now);
    }
    for (const f of this.fields) {
      if (!f.cc) continue;
      if (f.deadlineTimer) { this.cancel(f.deadlineTimer); f.deadlineTimer = null; f.rearmDeadline = true; }
      if (f.doneTimer) { this.cancel(f.doneTimer); f.doneTimer = null; f.rearmRelease = true; }
    }
    if (this._bossClock) { this.cancel(this._bossClock); this._bossClock = null; }
    this.markPublic();
  }

  /** End a pause: every clock, timer and deadline moves on by the paused time (no-op when not paused). */
  _resume() {
    if (!this.paused) return;
    const now = this.sched.now();
    const d = Math.max(0, now - this._pausedAt);
    this.paused = false;
    this._pausedAt = 0;
    this.pausedMs += d;
    if (this.deadline) this.deadline += d;
    if (this.overtimeAt) this.overtimeAt += d;
    if (this._bossStartAt != null) this._bossStartAt += d;
    if (this.draft?.turnDeadline) this.draft.turnDeadline += d;
    if (this.sp?.turnDeadline) this.sp.turnDeadline += d;
    if (this._phaseTimerMeta && this._pausedPhaseRemain != null) {
      const { fn, silent } = this._phaseTimerMeta;
      const remain = this._pausedPhaseRemain;
      this._pausedPhaseRemain = null;
      this._phaseTimerMeta = { fn, dueAt: now + remain, silent };
      this._phaseTimer = this.later(remain, () => {
        this._phaseTimer = null;
        this._phaseTimerMeta = null;
        this._pausedPhaseRemain = null;
        if (this.test === true) { this._testArmed = null; this._testHeld = null; }
        fn();
      });
    }
    if (this._turnTimerMeta && this._pausedTurnRemain != null) {
      const { fn } = this._turnTimerMeta;
      const remain = this._pausedTurnRemain;
      this._pausedTurnRemain = null;
      this._turnTimerMeta = { fn, dueAt: now + remain };
      this._turnTimer = this.later(remain, () => {
        this._turnTimer = null;
        this._turnTimerMeta = null;
        this._pausedTurnRemain = null;
        fn();
      });
    }
    if (this._uniteLeadMeta && this._pausedUniteLeadRemain != null) {
      const { fn } = this._uniteLeadMeta;
      const remain = this._pausedUniteLeadRemain;
      this._pausedUniteLeadRemain = null;
      this._uniteLeadMeta = { fn, dueAt: now + remain };
      this._uniteLeadTimer = this.later(remain, fn);
    }
    for (const f of this.fields) {
      if (!f.cc || f.done) continue;
      f.startAt += d;
      f.lastProgressAt += d;
      if (f.rearmDeadline && f.mode === 'client') this._armDeadline(f);
      if (f.rearmRelease && f.mode === 'server') this._armRelease(f);
      f.rearmDeadline = false;
      f.rearmRelease = false;
    }
    if (this._bossClockOn && !this._bossClock && (this.phase === PHASE.FINAL_ASSAULT || this.phase === PHASE.HIDDEN_CORE)) {
      this._bossClock = this.later(BOSS_CLOCK_MS, () => this._bossClockTick());
    }
    if (this.phase === PHASE.PREP) this.maybeEndPrep();
    this.markPublic();
  }

  /** The battle phase or match is over: drop the pause and pending votes without shifting timers. */
  _clearPause() {
    let changed = false;
    if (this.pauseVotes.size) { this.pauseVotes.clear(); changed = true; }
    if (this.speedVotes.size) { this.speedVotes.clear(); changed = true; }
    this._pausedPhaseRemain = null;
    this._pausedTurnRemain = null;
    this._pausedUniteLeadRemain = null;
    if (this._uniteLeadTimer) { this.cancel(this._uniteLeadTimer); this._uniteLeadTimer = null; }
    this._uniteLeadMeta = null;
    if (this.paused) {
      this.pausedMs += Math.max(0, this.sched.now() - this._pausedAt);
      this.paused = false;
      this._pausedAt = 0;
      changed = true;
    }
    if (changed) this.markPublic();
  }

  /** The field clocks' "now": frozen at the pause instant while paused. */
  _clockNow() { return this.paused ? this._pausedAt : this.sched.now(); }
}
