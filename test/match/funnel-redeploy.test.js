// Real production Match + Battle, legal normal intents from an empty board. Seed 8 fixes the shop/wave route.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../../server/sim/Battle.js';
import { makeMatch } from './harness.js';

test('Rockrock killed by a real enemy and automatically revived by Ermengard starts the same target at init', () => {
  const observed = [];
  class ObservedBattle extends Battle {
    constructor(opts) {
      super(opts);
      const log = { round: opts.round, deaths: [], deploys: [], firstHits: [], hits: [] };
      observed.push(log);
      const seen = new Set(), launches = new Map();
      this.on('death', c => {
        if (c.unit.defId === 'chess_char_2_10_a') log.deaths.push({ t: this.time, seq: c.unit.deploySeq,
          target: c.unit.trait.funnelTarget, scale: c.unit.trait.funnelScale, reason: c.reason });
      }, { priority: 1000 });
      this.on('death', c => {
        if (c.unit.defId === 'chess_char_2_10_a') log.deaths.at(-1).revivedBy = c.revivedBy;
      }, { priority: -1000 });
      this.on('deploy', c => {
        if (c.unit.defId === 'chess_char_2_10_a') log.deploys.push({ seq: c.unit.deploySeq,
          target: c.unit.trait.funnelTarget, scale: c.unit.trait.funnelScale });
      }, { priority: -1000 });
      this.on('attack', c => {
        if (c.attacker.defId !== 'chess_char_2_10_a') return;
        // This unmodified Rockrock route has no nested attack callback. The attack hook follows its shot creation.
        launches.set(this._attackSeq, { t: this.time, seq: c.attacker.deploySeq });
      });
      this.on('damaged', c => {
        const u = c.source;
        const launch = launches.get(c.dmg?.attackId);
        if (u?.defId === 'chess_char_2_10_a' && launch) log.hits.push({ t: this.time, seq: launch.seq });
        if (u?.defId !== 'chess_char_2_10_a' || seen.has(u.deploySeq) || launch?.seq !== u.deploySeq) return;
        seen.add(u.deploySeq);
        log.firstHits.push({ t: this.time, launchAt: launch.t, seq: u.deploySeq, target: c.target.id,
          scale: u.trait.funnelScale, hpBefore: c.target.hp + c.amount });
      });
    }
  }
  // The route needs three preconditions in seed 1..400: a `chess_char_1_09_a` offer in round 1 on a tile its placement
  // allows, a Rockrock `chess_char_2_10_a` offer at the R5 shop (after one level-up), and surviving to R7. 270 (the old
  // value) lost the R1 offer when the per-match 5 core + 5 add-on ban draw (DESIGN §35.44, replacing the static mode list)
  // reshaped the pool; 327 is the first seed that still meets all three (57 and 85 reach R7 but Rockrock only dies at R5).
  const h = makeMatch({ mode: 'solo', seed: 327 });
  h.m.BattleClass = ObservedBattle; // read-only observers, no combat state writes
  const p = h.ps('p_0'), act = msg => assert.deepEqual(h.m.handle('p_0', msg), { ok: true });
  // The route itself is the subject (two operators on the board until R7), so survival is pinned, not left to the wave:
  // the same isolation other match tests use (bot.test.js, bot-smarter.test.js). Without it the pool reshape above makes
  // the seat die at R6 before the R6 battle this test observes.
  const survive = () => { p.lp = 999; };
  try {
    h.start();
    survive();
    h.toPrep(1, { band: 'band_ermengard' });
    // Located by id, not slot index: the seeded shop decides where an offer lands (same reason as the Rockrock slot below).
    const first = p.shop.slots.findIndex(x => x?.id === 'chess_char_1_09_a');
    assert.ok(first >= 0, `1_09_a is in the round-1 shop: ${p.shop.slots.map((x) => x?.id ?? 'null').join(', ')}`);
    act({ t: 'g.buy', slot: first });
    act({ t: 'g.move', uid: p.hand.find(x => x?.id === 'chess_char_1_09_a').uid,
      to: { area: 'board', row: 12, col: 6 }, dir: 'RIGHT' });
    survive();
    h.toPrep(2, { band: 'band_ermengard' });
    act({ t: 'g.levelUp' });
    survive();
    h.toPrep(5, { band: 'band_ermengard' });
    // The card is located by id, not by a hard-coded slot index: the fork's §三.5 fills every slot a level-up opens
    // (`_openLevelSlots`), which draws from the shop rng and so shifts where a given card lands. Upstream 0.2.6 left the
    // new slots `null` (no draw), which is why this was `slots[3]` there. Same card, same route, same assertions.
    // [KEEP-FORK] re-applied after the v0.2.6 merge took upstream's version of this test (docs/FORK.md, "Merging upstream").
    const slot = p.shop.slots.findIndex((s) => s?.id === 'chess_char_2_10_a');
    assert.ok(slot >= 0, `Rockrock is in the shop: ${p.shop.slots.map((s) => s?.id ?? 'null').join(', ')}`);
    act({ t: 'g.buy', slot });
    act({ t: 'g.move', uid: p.hand.find(x => x?.id === 'chess_char_2_10_a').uid,
      to: { area: 'board', row: 12, col: 8 }, dir: 'RIGHT' });
    survive();
    h.toPrep(7, { band: 'band_ermengard' });
    const log = observed.find(x => x.round === 6);
    assert.ok(log?.deaths.length > 0);
    // a drone launched before the knockout still lands and steps the new ramp (professions.js installFunnel), so a pair
    // with such a landing from the knockout's tick to the fresh drone's hit says nothing about the reset
    const stale = (d, hit) => log.hits.some(x => x.seq <= d.seq && x.t >= d.t && x.t <= hit.t);
    const paired = log.deaths.map(d => ({ death: d, hit: log.firstHits.find(x => x.seq > d.seq) }))
      .filter(x => x.hit && x.death.target === x.hit.target && x.death.scale > 0.2 && !stale(x.death, x.hit));
    assert.ok(paired.length > 0, JSON.stringify(log));
    for (const { death, hit } of paired) {
      assert.equal(death.reason, 'killed');
      assert.equal(death.revivedBy, 'band');
      assert.ok(hit.launchAt >= death.t, 'fresh attack after the knockout and revival');
      assert.ok(hit.hpBefore > 0, 'the same enemy was alive when the fresh drone hit');
      const deploy = log.deploys.find(x => x.seq === hit.seq);
      assert.equal(deploy.target, null);
      assert.ok(Math.abs(deploy.scale - 0.2) < 1e-8);
      assert.ok(Math.abs(hit.scale - 0.2) < 1e-8, JSON.stringify({ death, hit }));
    }
    assert.deepEqual(h.logs.error, []);
    h.invariants();
  } finally { h.m.dispose(); }
});
