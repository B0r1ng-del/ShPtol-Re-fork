import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateC2S } from '../../shared/protocol.js';
import { nativeAnimatedNode } from '../../public/js/ui/nativeUiAnimation.js';
import { makeMatch } from '../match/harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const anims = JSON.parse(readFileSync(path.join(ROOT, 'public/assets/ui/native-autochess/animations.json'), 'utf8'));
const layouts = JSON.parse(readFileSync(path.join(ROOT, 'public/assets/ui/native-autochess/layouts.json'), 'utf8')).layouts;

test('protocol C2S accepts g.bondGroup, g.infoReady { ready }, and g.diyUnready', () => {
  assert.equal(validateC2S({ t: 'g.bondGroup', idx: 0, setupRevision: 0 }), null);
  assert.equal(validateC2S({ t: 'g.bondGroup', idx: 1 }), null);
  assert.notEqual(validateC2S({ t: 'g.bondGroup', idx: 2 }), null);
  assert.equal(validateC2S({ t: 'g.infoReady', setupRevision: 0, ready: false }), null);
  assert.equal(validateC2S({ t: 'g.infoReady', setupRevision: 0, ready: true }), null);
  assert.equal(validateC2S({ t: 'g.diyUnready' }), null);
});

test('server supports co-op unready in INFO_CHECK and CUSTOM_CHECK', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'HARD', humans: 2, seed: 7 }).start();
  const [p1, p2] = h.m.order.map((p) => p.playerId);
  assert.equal(h.m.handle(p1, { t: 'g.infoReady', setupRevision: h.m.setupRevision, ready: true }).ok, true);
  assert.equal(h.m.players.get(p1).infoReady, true);
  assert.equal(h.m.handle(p1, { t: 'g.infoReady', setupRevision: h.m.setupRevision, ready: false }).ok, true);
  assert.equal(h.m.players.get(p1).infoReady, false);
  // Advance to BAND_DRAFT -> CUSTOM_CHECK if enabled
  h.m.handle(p1, { t: 'g.infoReady', setupRevision: h.m.setupRevision, ready: true });
  h.m.handle(p2, { t: 'g.infoReady', setupRevision: h.m.setupRevision, ready: true });
  h.m.enterBandDraft();
  for (const pid of h.m.draft.order.slice()) {
    if (h.m.phase !== 'BAND_DRAFT') break;
    const free = h.m.gd.bandIds().find((b) => !h.m.bandTaken(b, pid));
    h.m.handle(pid, { t: 'g.band', bandId: free });
  }
  if (h.m.gd.diyBringLimits) {
    h.m.enterCustomCheck();
    assert.equal(h.m.handle(p1, { t: 'g.diyBring', slots: [] }).ok, true);
    assert.deepEqual(h.m.players.get(p1).diyBring, []);
    assert.equal(h.m.handle(p1, { t: 'g.diyUnready' }).ok, true);
    assert.equal(h.m.players.get(p1).diyBring, null);
  }
  h.m.dispose();
});

test('nativeAnimatedNode evaluates m_Spacing and m_BlocksRaycasts curves accurately', () => {
  const lvlRoot = layouts.auto_chess_diy_choose_level_view;
  const readyChars = lvlRoot.children[0].children.find((c) => c.name === 'group_ready')
    .children.find((c) => c.name === 'group_chars');
  const start = nativeAnimatedNode(readyChars, [{ clip: anims.operator_choose_level_switch, time: 0, root: lvlRoot.path }]);
  const end = nativeAnimatedNode(readyChars, [{ clip: anims.operator_choose_level_switch, time: 0.75, root: lvlRoot.path }]);
  assert.ok(start.spacing > 150, `expected initial spacing ~200, got ${start.spacing}`);
  assert.ok(end.spacing <= 0, `expected end spacing ~-2, got ${end.spacing}`);

  const diyRoot = layouts.auto_chess_diy_choose_state;
  const btnReady = diyRoot.children.find((c) => c.name === 'panel_ready')
    .children.find((c) => c.name === 'btn_ready');
  const r0 = nativeAnimatedNode(btnReady, [{ clip: anims.operator_choose_main_switch, time: 0, root: diyRoot.path }]);
  const rEnd = nativeAnimatedNode(btnReady, [{ clip: anims.operator_choose_main_switch, time: 0.667, root: diyRoot.path }]);
  assert.equal(r0.blocksRaycasts, true);
  assert.equal(rEnd.blocksRaycasts, false);
});

test('nativeAnimatedNode evaluates autochess_ready_entry Rhodes zoom-out and subtle stripe alpha', () => {
  const root = layouts.autochess_battle_ready_state;
  const bg = root.children.find((c) => c.name === 'group_bg');
  const rhodes = bg.children.find((c) => c.name === 'group_rhodes');
  const stripe = bg.children.find((c) => c.name === 'stripe_line');
  const blackMatte = root.children.find((c) => c.name === 'black_matte');

  const rZoom = nativeAnimatedNode(rhodes, [{ clip: anims.autochess_ready_entry, time: 0.233, root: root.path }]);
  const rSettled = nativeAnimatedNode(rhodes, [{ clip: anims.autochess_ready_entry, time: 2.5, root: root.path }]);
  assert.ok(rZoom.rect.m_LocalScale.x > 10, `expected ~10.55x at 233ms, got ${rZoom.rect.m_LocalScale.x}`);
  assert.ok(Math.abs(rSettled.rect.m_LocalScale.x - 1) < 0.02, `expected ~1.0x at 2.5s, got ${rSettled.rect.m_LocalScale.x}`);

  const sSettled = nativeAnimatedNode(stripe, [{ clip: anims.autochess_ready_entry, time: 2.75, root: root.path }]);
  assert.ok(sSettled.image.color.a > 0 && sSettled.image.color.a <= 0.08, `expected subtle ~0.05 stripe alpha, got ${sSettled.image.color.a}`);

  const mStart = nativeAnimatedNode(blackMatte, [{ clip: anims.autochess_ready_entry, time: 0.1, root: root.path }]);
  const mEnd = nativeAnimatedNode(blackMatte, [{ clip: anims.autochess_ready_entry, time: 2.0, root: root.path }]);
  assert.equal(mStart.image.color.a, 1, 'black_matte fully opaque at t=0.1s');
  assert.ok(mEnd.image.color.a < 0.01, 'black_matte faded out by t=2.0s');
});
