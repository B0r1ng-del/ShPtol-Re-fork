// server/match/match/platform.js — Match methods: the platform interface of the server/match/Match.js header
// (server/lobby.js ⇄ Match) — start, handle (validation, error isolation, flush; the intents themselves: intents.js
// _handle), setLoadout (INFO_CHECK; rule-enabled PREP), onDisconnect / onReconnect and the full resync of one human, onLeave and 中途退出
// = elimination (_quit), dispose.
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { C2S } from '../../../shared/protocol.js';
import { autoSelectRelic } from '../relics.js';
import { PHASE, ERR } from '../../../shared/constants.js';
import { syntheticResult } from '../fields.js';
import { FLOW_TICKER_PRIORITY, OK, fail } from './common.js';
import { msg } from '../../../shared/i18n.js';
import { behaviourValue, BEHAVIOUR_SWITCHES } from '../../../shared/behaviour.js';
import { ruleOption } from '../../../shared/plugins/rules.js';

const GAME_TYPES = new Set(Object.keys(C2S).filter((t) => Object.hasOwn(C2S, t) && (t.startsWith('g.') || t.startsWith('b.'))));

/**
 * 工坊 mod 层 (behaviour `prepLoadout`): the phase sets `room.loadout` is accepted in. `locked` is the official rule
 * (INFO_CHECK only — what this file used to spell out inline); `prep` additionally accepts the 休整期.
 */
export const LOADOUT_PHASES = Object.freeze({ locked: Object.freeze([PHASE.INFO_CHECK]), prep: Object.freeze([PHASE.INFO_CHECK, PHASE.PREP]) });

/**
 * The phases THIS match accepts `room.loadout` in.
 *
 * ★ 需求方 2026-10-23：「允许玩家在局内的整备阶段修改干员的技能」—— 于是 **PREP 成为默认可改的阶段**，不再需要包声明
 * `prepLoadout: "prep"`。业主同时明确：**只影响这一局**（包含往后的全部回合），大厅的干员调配不受影响，下一局仍以
 * 大厅那份为准 —— 这正是本文件既有行为的语义（`ps.setLoadout` 改的是**这一场**的 PlayerState；座位的 `seat.loadout`
 * 只在大厅 / INFO_CHECK 由 `room.loadout` 写入），所以只需要把默认阶段集从 `locked` 换成 `prep`。
 *
 * 包仍然可以说 `locked` 把这一格收回去（那是「收紧」，on-by-default 之后仍然允许 —— 与 `behaviourIsDefault` 的
 * 「没声明 = 官方」不同，这里没声明 = **新默认**）。为了不破坏既有包的语义，判据改成：**只有显式声明 `locked` 才收**，
 * 其余（没声明 / 声明 prep）都给 PREP。
 * @param {Array<{ switch: string, option: string }>|null|undefined} decl the match's behaviour declaration
 * @returns {readonly string[]}
 */
export function loadoutPhasesFor(decl, rules = null) {
  // ★ 两条通道（与 matchSlotPolicy 同形）：（upstream 插件规则开关）优先；它没声明这一格时回落到
  // behaviour 声明，再回落到 （fork 的默认 = prep）。
  const fromRules = rules ? ruleOption(rules, 'prepLoadout') : null;
  // 按**生效值**判断：`behaviourValue` 对「没声明」返回 null，所以这里显式回落到表里的 default（现在是 `prep`）。
  // `locked` ⇒ 只有 INFO_CHECK（包显式收紧）；其余（没声明 / prep）⇒ INFO_CHECK + PREP。
  const v = fromRules || (behaviourValue(decl, 'prepLoadout') ?? BEHAVIOUR_SWITCHES.prepLoadout.default);
  return v === 'locked' ? LOADOUT_PHASES.locked : LOADOUT_PHASES.prep;
}

/**
 * 工坊 mod 层 (behaviour `prepLoadout: "prep"`): a PREP-phase `room.loadout` OVERLAYS this round's issue instead of
 * replacing it — the player re-equips some operators, the rest keep what the round handed them. Only the pack path
 * reaches this (the default gate stops at INFO_CHECK), so the official flow never merges anything.
 * @param {Record<string, any>|null|undefined} current the loadout the round issued
 * @param {Record<string, any>|null|undefined} incoming the entries this submit names
 * @returns {Record<string, any>}
 */
export function mergeLoadoutEntries(current, incoming) {
  const out = { ...(current && typeof current === 'object' ? current : {}) };
  if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
    for (const [id, entry] of Object.entries(incoming)) {
      if (entry && typeof entry === 'object' && !Array.isArray(entry)) out[id] = entry;
    }
  }
  return out;
}

export class MatchPlatform {
  start() {
    if (this.disposed || this.ended || this.phase !== PHASE.LOBBY) return;
    this.guard(() => {
      if (!this.gd.visibleChess.length || this.pool.entries.size === 0) {
        this.log.error?.(`[match ${this.roomCode}] game data unusable (no chess pool) — ending the match`);
        this.phase = PHASE.INFO_CHECK;
        this.markPublic();
        this.flush(true);
        this.finish({ victory: false, reason: 'error' });
        return;
      }
      this.enterInfoCheck();
    });
  }

  /**
   * @param {string} playerId
   * @param {{ t: string }} msg validated intent
   * @returns {{ ok: true } | { error: string, detail?: string }}
   */
  handle(playerId, msg) {
    const ps = this.players.get(playerId) || this.spectators.get(playerId);
    if (!ps || ps.isBot || ps.left) return fail(ERR.NOT_IN_ROOM);
    return this._handleSeatIntent(ps, msg);
  }

  /**
   * What the lobby needs to admit or cancel a spectator AI handover, read in this process or across the
   * version-host IPC. `funds` and `pieceUids` are observational: the lobby ignores them when it chooses voters.
   * [ASSUMED] `emergencyFrozen` is reported as the match flag. Nothing sets that flag today, so it stays false
   * unless a later rule does.
   * @returns {{ ok: true, phase: string, round: number, ended: boolean, disposed: boolean, emergencyFrozen: boolean,
   *   players: Array<{ playerId: string, isBot: boolean, left: boolean, alive: boolean, autoplay: boolean, funds: number, pieceUids: string[] }> }}
   */
  aiHandoverView() {
    const players = [];
    for (const p of this.order) {
      const pieceUids = [];
      const pushUid = (piece) => {
        if (!piece || piece.uid == null || piece.uid === '') return;
        pieceUids.push(String(piece.uid));
      };
      if (Array.isArray(p.hand)) for (const piece of p.hand) pushUid(piece);
      if (p.board && typeof p.board.values === 'function') for (const piece of p.board.values()) pushUid(piece);
      pieceUids.sort();
      players.push({
        playerId: p.playerId,
        isBot: p.isBot === true,
        left: p.left === true,
        alive: p.alive === true,
        autoplay: p.autoplay === true,
        funds: typeof p.funds === 'number' && Number.isFinite(p.funds) ? p.funds : 0,
        pieceUids,
      });
    }
    return {
      ok: true,
      phase: this.phase,
      round: this.round,
      ended: !!this.ended,
      disposed: !!this.disposed,
      emergencyFrozen: !!this.emergencyFrozen,
      players,
    };
  }

  /**
   * The match half of a spectator inheriting a bot seat (DESIGN §35.100). The lobby still rebinds the session,
   * the seat and the reconnect token. Same answer shape as handle.
   * @param {string} botId @param {string} name the inheriting spectator's name
   * @returns {{ ok: true } | { error: string, detail?: string }}
   */
  acceptAiHandover(botId, name) {
    const ps = this.players.get(botId);
    if (typeof name !== 'string' || !ps?.isBot || ps.left || !ps.alive || this.phase !== PHASE.PREP || this.ended || this.disposed || this.emergencyFrozen) {
      return fail(ERR.BAD_TARGET, 'AI handover unavailable');
    }
    ps._botPrepToken = (ps._botPrepToken || 0) + 1;
    this.cancelSeatRehearsal(botId);
    Object.assign(ps, { isBot: false, autoplay: false, connected: true, ready: false, name });
    this.loneHuman = this.order.filter((p) => !p.isBot && !p.left).length === 1;
    ps.aiTakeoverRound = this.round;
    this.markPublic();
    ps.dirty();
    return OK;
  }

  /** Shared human / external-AI semantic validation and dispatch. C2S schema: net.js / the adapter. */
  _handleSeatIntent(ps, msg) {
    // a spectator seat only watches (the platform routes nothing else of it)
    // ★ 2026-12-13（用户：「所有人的盟约信息和干员信息都展示出来」）：观战 / 回放席也放行 g.peek。
    // 原版浮窗在任何时刻都能看到所有队友的干员，观战席没有理由例外；而 peek 读的仍是 _peekVisible 的公开投影
    // （除自己外全部座位的精简名册，见 peek.js），不进 m.public、不落盘、不触碰 g.watch 的战场细节，
    // 所以这不扩大观战席的信息面。放行后要 flush，同 g.watch 之外的其它路径一样由本函数的尾部统一处理。
    if (ps.spectator && msg && msg.t === 'g.peek') {
      if (this.disposed || this.ended) return OK;
      try { this.peek(ps, !!msg.open); } catch (e) { this.reportError('handle g.peek', e); return fail(ERR.INTERNAL); }
      try { this.flush(); } catch (e) { this.reportError('flush', e); }
      return OK;
    }
    if (ps.spectator && (!msg || msg.t !== 'g.watch')) {
      // g.test shares the host's rate bucket (applyTestCommand audits SPECTATOR after the stamp).
      if (this.test && msg?.t === 'g.test') {
        let res;
        try { res = this.applyTestCommand(ps, msg); }
        catch (e) { this.reportError('handle g.test', e); res = fail(ERR.INTERNAL); }
        try { this.flush(); } catch (e) { this.reportError('flush', e); }
        return res && res.error ? res : OK;
      }
      return fail(ERR.SPECTATOR);
    }
    if (this.disposed || this.ended) {
      // A report that crossed the match end (the last b.progress of a field, a delegated rehearsal's answer) is stale:
      // ignored, never an error (DESIGN §14 — an error frame without a rid would surface as a toast in the browser).
      if (msg && msg.t === 'b.rehearsalResult') return OK;
      return this.clientCombat && msg && (msg.t === 'b.progress' || msg.t === 'b.result') ? OK : fail(ERR.WRONG_PHASE);
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string' || !GAME_TYPES.has(msg.t)) return fail(ERR.BAD_MSG);
    let res;
    try {
      res = this._handle(ps, msg);
    } catch (e) {
      this.reportError(`handle ${msg.t}`, e);
      res = fail(ERR.INTERNAL);
    }
    try { this.flush(); } catch (e) { this.reportError('flush', e); }
    if (res && typeof res === 'object' && res.error) return res;
    return OK;
  }

  /** Host-only asynchronous input, journalled by testTrace; never a C2S message. */
  externalReply(id, reply, failed) {
    this.guard(() => this.externalAI?.receive(id, reply, failed));
  }

  /**
   * room.loadout during the match (DESIGN §16): only while INFO_CHECK runs (the briefing's 干员调配 entry); the lobby
   * already checked it against the data (PlayerState.setLoadout re-checks it). `ops` (0.2.2): the per-operator 潜能 /
   * 练度 that come with it (undefined = unchanged). A room whose prepLoadout rule is prep also accepts one merge
   * during PREP while that seat has not pressed 准备 (DESIGN §34.15). INFO_CHECK stays a full replace.
   * @param {string} playerId
   * @param {Record<string, { skill: number, module: string|null }> | null} loadout
   * @param {Record<string, { potential: number, cultivate: number }> | null} [ops]
   * @returns {{ ok: true } | { error: string, detail?: string }}
   */
  setLoadout(playerId, loadout, ops = undefined) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left) return fail(ERR.NOT_IN_ROOM);
    // 相位判据只有一处：（读这一局的 behaviour 声明 + 插件规则开关），不写死 INFO_CHECK。
    const phases = loadoutPhasesFor(this.behaviour, this.rules);
    const prep = this.phase === PHASE.PREP && phases.includes(PHASE.PREP);
    if (this.disposed || this.ended || !phases.includes(this.phase)) return fail(ERR.WRONG_PHASE, 'loadout locked for this match');
    if (prep && ps.ready) return fail(ERR.WRONG_PHASE, 'loadout locked for this match (this seat has readied up)');
    let res = OK;
    this.guard(() => {
      const before = prep ? ps.allChess().map((owner) => ({ owner, loadout: ps.loadoutFor(ps.gd.chess(owner.id)) })) : [];
      if (!ps.setLoadout(loadout, ops, prep ? { merge: true } : undefined)) { res = fail(ERR.BAD_TARGET, 'loadout does not match the game data'); return; }
      if (prep) {
        for (const { owner, loadout: previous } of before) {
          const next = ps.loadoutFor(ps.gd.chess(owner.id));
          if (['skillIndex', 'moduleId', 'potential', 'cultivate'].some((key) => previous[key] !== next[key])) ps._reconcileTokensFor(owner);
        }
        ps.recompute();
      }
      // ★ 需求方 2026-10-25「第二次点击根本不生效，更别谈多次切换」的真根因：
      //   PREP 分支原先只 `ps.recompute()`，**没有 `markPrivate(ps)`** —— 服务端确实改了自己的 loadout，
      //   但新的 `m.private` 从没发给这个玩家。客户端因此一直拿着旧的 `priv.loadout` 当基线，
      //   第二次点击算出来的仍然是「从开局那份覆盖一次」，看起来就是第二次点了没反应。
      //   两个分支都要把这一份 private 标脏（INFO_CHECK 分支本来就在 markPrivate）。
      this.markPrivate(ps);
    });
    return res;
  }

  /**
   * room.skins during the match (docs/SKINS.md): accepted in ANY phase, unlike the loadout just above. The loadout is
   * locked at INFO_CHECK because it changes what a unit does; a skin changes only what it looks like, and it is public —
   * a teammate picking a different model mid-match is harmless, so `markPublic` carries it to everyone on the next
   * broadcast. The lobby already filtered the shape (freezeSkins); PlayerState.setSkins re-checks it and refuses a
   * bad map without clearing the choice already stored.
   * @param {string} playerId
   * @param {Record<string, string> | null} skins
   * @returns {{ ok: true } | { error: string, detail?: string }}
   */
  setSkins(playerId, skins) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left) return fail(ERR.NOT_IN_ROOM);
    let res = OK;
    this.guard(() => {
      // an empty selection is a valid one: it clears every skin. A bad map leaves the stored choice alone.
      if (!ps.setSkins(skins)) { res = fail(ERR.BAD_MSG, 'bad skin selection'); return; }
      // [ASSUMED] Live cosmetic changes refresh every existing prep view, using the same dirty path as a move.
      // The public choice also reaches current battle renderers; no running sim or BattleSpec is changed.
      this.markPrivate(ps);
      this.markPublic();
    });
    return res;
  }

  /**
   * room.card (ui/seatArt.js): the operator a doctor shows on their seat card — cosmetic and public, accepted in any
   * phase for the same reason as setSkins. The lobby already checked the id against this room's operators.
   * @param {string} playerId
   * @param {string} charId  '' clears the pick
   * @returns {{ ok: true } | { error: string, detail?: string }}
   */
  setCard(playerId, charId) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left) return fail(ERR.NOT_IN_ROOM);
    this.guard(() => {
      ps.card = charId;
      // the seat card is drawn from m.public.players[].card, so the public broadcast is the whole update
      this.markPublic();
    });
    return OK;
  }

  onDisconnect(playerId) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || this.disposed) return;
    this.guard(() => {
      ps.connected = false;
      // 六.E: a disconnected player's open collectible offer is auto-picked, so the others are not held by the choice
      if (this.relicsOn && ps.relicOffer) { autoSelectRelic(ps); this._completeRelicChoices(); }
      // A disconnected human's silence is never consent to a new setup.
      this.cancelSetupVote();
      // re-evaluate pause/speed votes; if no eligible humans remain, resume cleanly
      this._onVotersChanged(playerId);
      if (this.clientCombat) this._authorityLost(ps, 'disconnect');
      // a rehearsal this host was running falls back to the server (DESIGN §14; a no-op without tasks)
      this._rehearsalHostChanged();
      // 速查订阅不跨连接存活（重连后由 g.peek 重新打开）
      this._peekForget(playerId);
      this.markPublic();
    });
  }

  onReconnect(playerId) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left || this.disposed) return;
    this.guard(() => {
      const was = ps.connected;
      ps.connected = true;
      this._resync(ps);
      if (!was) this.markPublic();
    });
  }

  /**
   * The full state of one human (a reconnect, a resync, a spectator seat): m.public, its m.private (players only), the
   * field it is on / watches — a spectator, like an eliminated player, the field of the player it follows (item 56),
   * else the first; in a prep phase that player's board — or the result once ended.
   */
  _resync(ps) {
    const playerId = ps.playerId;
    this.sendTo(playerId, this.publicView());
    if (!this.ended) {
      if (!ps.spectator) {
        ps._lastPriv = null;
        this._sendPrivate(ps, true);
      }
      if (this.clientCombat) this._resendBattle(ps);
      else if (!this.fields.length && this._follows(ps)) this._followScout(ps, { keep: true });
      else {
        let fid = this.watchers.get(playerId);
        if (!fid && ps.spectator && this.fields.length) { fid = (this._watchTargetField(ps, this.fields) || this.fields[0]).fieldId; this.watchers.set(playerId, fid); }
        if (fid) this._sendField(playerId, fid);
      }
    } else if (this.lastResultMsg) {
      this.sendTo(playerId, { ...this.lastResultMsg, playerId });
    }
  }

  onLeave(playerId) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left || this.disposed) return;
    this.guard(() => {
      ps.left = true;
      this.cancelSetupVote();
      // A seat that is gone for good takes its reroll cooldown with it (it cannot ask again in this match anyway).
      this._rerollStartAt.delete(playerId);
      ps.connected = false;
      ps.autoplay = false;
      this.watchers.delete(playerId);
      this._peekForget(playerId);
      if (this.ended) return;
      this._onVotersChanged(playerId);
      if (this.clientCombat) this._authorityLost(ps, 'left');
      // a rehearsal the departed seat was running falls back to the server (DESIGN §14; a no-op without tasks)
      this._rehearsalHostChanged();
      this.markPublic();
      if (!this.order.some((p) => !p.isBot && !p.left)) {
        this.finish({ victory: false, reason: 'abandoned' });
        return;
      }
      this._quit(ps);
    });
  }

  /**
   * 中途退出 counts as elimination (research 00-INDEX §3, 01 §9, 06 §7 / §10.3): every copy the player holds goes back
   * to the shared pool at once, and the seat has no place in later rounds, the Final Assault pairing or the boss pool
   * (bloodPoint per player alive at the fight's start, DESIGN §25.13.4). Rounds passed = the rounds the player had
   * survived when leaving.
   */
  _quit(ps) {
    this.maybeEndInfo();
    if (!ps.alive) return;
    const phase = this.phase;
    const passedRound = phase === PHASE.SETTLE ? this.round + 1 : Math.max(1, this.round);
    // its own normal battle has nobody left to fight for
    for (const f of this.fields) {
      if (f.live && f.kind === 'normal' && f.players.length === 1 && f.players[0] === ps.playerId) {
        if (this.clientCombat && f.cc) {
          if (!f.result) f.result = syntheticResult(f.players);
          this._fieldDone(f);
          continue;
        }
        try { f.battle.forceEnd('left'); } catch (e) { this.reportError('quit forceEnd', e); }
      }
    }
    ps.lp = 0;
    ps.eliminate(passedRound);
    this._onVotersChanged(ps.playerId);
    this.offersChanged();
    this.tickerText(msg('{name}博士中途退出了模拟', { name: ps.name }), FLOW_TICKER_PRIORITY);
    if (this.bossWaves && (phase === PHASE.ROUND_START || phase === PHASE.SP_DRAFT || phase === PHASE.PREP)) {
      // before the boss fight: pair the players left again (the prep preview shows the new partner / template); a
      // player moved to the other half re-checks its board there at once (recompute → deployMap, marks it private)
      this._planBossWaves();
      for (const p of this.alivePlayers()) p.recompute();
    }
    // whoever scouted the departed player's board follows the next player still in (item 56)
    for (const v of this._viewers()) if (this.watchers.get(v.playerId) === `n:${ps.playerId}`) this._followScout(v);
    this.markPublic();
    if (this.teamLp != null) this._syncTeamLp();
    if (!this.alivePlayers().length) {
      // only eliminated spectators are left
      this.finish({ victory: false, reason: 'eliminated' });
      return;
    }
    if (phase === PHASE.SP_DRAFT && this.sp && this.spTurn() === ps.playerId) this.startSpTurn();
    // a seat leaving during the strategy draft keeps its place in the order, like one gone before it: at its turn the AI
    // drafts for it (botControlled → scheduleBandBot; botPickBand's departedWeight: Touch while nobody else holds it,
    // never 歌利亚) and it keeps the 0 LP it left with (_applyBand; §37.65)
    else if (phase === PHASE.BAND_DRAFT && this.draft && this.draftTurn() === ps.playerId) this.startDraftTurn();
    // 选择自编: the last seat still choosing left — the others need not wait for the deadline
    else if (phase === PHASE.CUSTOM_CHECK) this.maybeEndCustom();
    else if (phase === PHASE.PREP) this.maybeEndPrep();
    // 六.E: a player who left had an open collectible offer — re-check whether the phase can go on without them
    else if (phase === PHASE.SETTLE) this._completeRelicChoices();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.externalAI?.close();
    if (this.runner) { try { this.runner.stop(); } catch { /* ignore */ } }
    this._stopClientCombat();
    this._cancelRehearsal();
    // a plugin interaction window's own deadline timer (MatchOffers); the tracked timers below cover the rest
    if (typeof this.offersDispose === 'function') { try { this.offersDispose(); } catch { /* ignore */ } }
    for (const h of this._timers) { try { this.sched.clearTimeout(h); } catch { /* ignore */ } }
    this._timers.clear();
    if (this._pubTimer) { try { this.sched.clearTimeout(this._pubTimer); } catch { /* ignore */ } this._pubTimer = null; }
    if (this.ownsScheduler) this.sched.dispose();
  }
}
