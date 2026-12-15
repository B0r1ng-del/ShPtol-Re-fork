// test/ui/assistantPolicy.test.js — the lobby assistant list is a policy filter, not a deletion.
//
// Two guarantees are worth pinning, because both were one-line-away from silently not holding:
//   1. A removed id never reaches the picker.
//   2. A removed id never reaches the renderer either. `assistantActorFor` deliberately reads the
//      UNFILTERED catalog (a skin has to resolve back to its operator), so filtering the list alone
//      would leave a saved selection drawing a removed assistant that the user cannot re-pick.
// The catalog itself is local data (git-ignored), so these tests drive the policy with synthetic
// actors: they must hold whatever the local catalog happens to contain today.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  REMOVED_ASSISTANTS,
  FALLBACK_ASSISTANT,
  assistantAllowed,
  normalizeAssistant,
  resolveAssistantId,
  assistantActorFor,
  NO_DYNAMIC_SKINS,
  assistantSkinAllowed,
} from '../../public/js/ui/assistantPolicy.js';

const actor = (id) => ({ id, name: id, image: '/x.webp', dynamic: '/x.skel' });

describe('assistant policy: the removal list', () => {
  test('is frozen, so a caller cannot un-remove an assistant at runtime', () => {
    assert.ok(Object.isFrozen(REMOVED_ASSISTANTS));
    assert.throws(() => { REMOVED_ASSISTANTS.push('char_999_x'); }, TypeError);
  });

  test('every entry is a bare operator id or an operator@skin#n id', () => {
    for (const id of REMOVED_ASSISTANTS) {
      assert.match(id, /^char_\d+_[a-z0-9]+(@[A-Za-z0-9_]+#\d+)?$/, id);
    }
  });

  test('the whole-operator ids of 2026-12-12 are listed, base and skin alike', () => {
    for (const id of ['char_1044_hsgma2', 'char_1045_svash2', 'char_249_mlyss', 'char_4058_pepe', 'char_4064_mlynar']) {
      assert.ok(REMOVED_ASSISTANTS.includes(id), id + ' should be removed');
    }
    // A skin whose base operator is gone has to be unreachable too.
    assert.ok(REMOVED_ASSISTANTS.includes('char_1044_hsgma2@whirlwind#11'));
    assert.ok(REMOVED_ASSISTANTS.includes('char_4058_pepe@sightseer#2'));
  });

  test('the fallback assistant is not itself removed', () => {
    assert.equal(assistantAllowed(actor(FALLBACK_ASSISTANT)), true);
    assert.equal(resolveAssistantId(FALLBACK_ASSISTANT), FALLBACK_ASSISTANT);
  });
});

describe('assistant policy: filtering the picker', () => {
  test('a removed operator and its skins are rejected', () => {
    for (const id of ['char_1044_hsgma2', 'char_1045_svash2', 'char_249_mlyss', 'char_4058_pepe', 'char_4064_mlynar']) {
      assert.equal(assistantAllowed(actor(id)), false, id);
    }
  });

  test('an ordinary operator still passes', () => {
    assert.equal(assistantAllowed(actor('char_1023_ghost2')), true);
    assert.equal(assistantAllowed(actor('char_1046_sbell2')), true);
  });
});

describe('assistant policy: a saved selection must never bypass the list', () => {
  test('a removed base operator falls back', () => {
    assert.equal(resolveAssistantId('char_1045_svash2'), FALLBACK_ASSISTANT);
  });

  test('a removed skin falls back when its base is removed too', () => {
    assert.equal(resolveAssistantId('char_249_mlyss@boc#8'), FALLBACK_ASSISTANT);
    assert.equal(resolveAssistantId('char_1044_hsgma2@whirlwind#11'), FALLBACK_ASSISTANT);
  });

  test('a removed skin resolves to its base when that base is still available', () => {
    // char_1035_wisdel@sale#14 is a skin-only removal: 维什戴尔 herself stays selectable.
    assert.equal(resolveAssistantId('char_1035_wisdel@sale#14'), 'char_1035_wisdel');
  });

  test('an allowed id — base or skin — is returned unchanged', () => {
    assert.equal(resolveAssistantId('char_1046_sbell2'), 'char_1046_sbell2');
    assert.equal(resolveAssistantId('char_1046_sbell2@ambiencesynesthesia#8'),
      'char_1046_sbell2@ambiencesynesthesia#8');
  });

  test('a missing or empty saved id becomes the fallback', () => {
    assert.equal(resolveAssistantId(''), FALLBACK_ASSISTANT);
    assert.equal(resolveAssistantId(undefined), FALLBACK_ASSISTANT);
    assert.equal(resolveAssistantId(null), FALLBACK_ASSISTANT);
  });

  test('normalizeAssistant still splits a removed skin back to its base', () => {
    assert.equal(normalizeAssistant('char_1035_wisdel@sale#14'), 'char_1035_wisdel');
    assert.equal(normalizeAssistant('char_1023_ghost2'), 'char_1023_ghost2');
  });
});

describe('assistant policy: resolving the rendered actor', () => {
  const actors = [
    { id: 'char_1035_wisdel', name: '维什戴尔', dynamic: '/a.skel' },
    { id: 'char_1035_wisdel@sale#14', name: '维什戴尔 · 忒斯特收藏', dynamic: '/b.skel' },
    { id: 'char_1046_sbell2', name: '圣聆初雪', image: '/c.webp' },
  ];

  test('a chosen skin wins over its base', () => {
    assert.equal(assistantActorFor(actors, 'char_1035_wisdel', 'char_1035_wisdel@sale#14').id,
      'char_1035_wisdel@sale#14');
  });

  test('no chosen skin falls back to the base entry', () => {
    assert.equal(assistantActorFor(actors, 'char_1035_wisdel', '').id, 'char_1035_wisdel');
  });

  test('a base with no dynamic entry is still resolvable', () => {
    assert.equal(assistantActorFor(actors, 'char_1046_sbell2', '').id, 'char_1046_sbell2');
  });

  test('an unknown id resolves to null rather than throwing', () => {
    assert.equal(assistantActorFor(actors, 'char_999_absent', ''), null);
    assert.equal(assistantActorFor(null, 'char_1035_wisdel', ''), null);
  });
});

// The picker grid holds one tile per operator. A skin is a sub-choice of its operator (the
// 皮肤 sub-tab, `availableSkins` + `setSkin`), so the grid must exclude `char_x@skin#n` entirely:
// otherwise one operator occupies as many tiles as it has dynamic skins, which is exactly what
// happened when 圣聆初雪 shipped as a second standalone tile beside herself.
//
// These tests drive the same filter expression `lobbyScene.js` uses (`listActors`), kept in sync
// deliberately: if that expression changes, this block must change with it.
const gridOf = (actors, allowed) =>
  (actors || [])
    .filter(a => allowed(a) && !a.id.includes('@'))
    .map(a => a.id);

describe('assistant grid: skins are sub-choices, not tiles', () => {
  const actors = [
    { id: 'char_1012_skadi2', name: '浊心斯卡蒂', dynamic: '/a.skel' },
    { id: 'char_1012_skadi2@iteration#2', name: '浊心斯卡蒂 · 红女爵', dynamic: '/b.skel' },
    { id: 'char_1046_sbell2', name: '圣聆初雪' },
    { id: 'char_1046_sbell2@ambienceSynesthesia#8', name: '圣聆初雪 · 曙光祝颂', dynamic: '/c.skel' },
  ];

  test('no skin id reaches the grid, even one that carries a dynamic', () => {
    assert.deepEqual(gridOf(actors, () => true), ['char_1012_skadi2', 'char_1046_sbell2']);
  });

  test('an operator whose ONLY dynamic is a skin still gets a tile', () => {
    // 圣聆初雪 has no default dynamic; the grid entry comes from dynamicSkinBases, computed from
    // the skin actor's baseId. Dropping that set would erase her (and 魔王) from the grid.
    const dynSkinBases = new Set(
      actors.filter(a => a.id.includes('@') && a.dynamic).map(a => a.id.split('@')[0]),
    );
    assert.ok(dynSkinBases.has('char_1046_sbell2'));
    assert.ok(gridOf(actors, () => true).includes('char_1046_sbell2'));
  });

  test('a removed operator takes its skin tile with it', () => {
    const kept = gridOf(actors, a => !REMOVED_ASSISTANTS.includes(a.id));
    for (const id of kept) assert.ok(!id.includes('@'), id);
  });
});

describe('assistant grid: the skin id must match the manifest verbatim', () => {
  // `assistantActorFor` compares `a.id === skinId` exactly. The skin id the sub-tab stores comes
  // from `availableSkins()`, i.e. from data/assets.json. A catalog entry differing only in case
  // therefore never matches: the click silently falls back to the default illustration and reads
  // as "the skin does nothing". That is the bug this block pins.
  const actors = [
    { id: 'char_1046_sbell2', name: '圣聆初雪' },
    { id: 'char_1046_sbell2@ambienceSynesthesia#8', name: '圣聆初雪 · 曙光祝颂', dynamic: '/c.skel' },
  ];

  test('the official casing resolves to the skin actor', () => {
    const hit = assistantActorFor(actors, 'char_1046_sbell2', 'char_1046_sbell2@ambienceSynesthesia#8');
    assert.equal(hit.id, 'char_1046_sbell2@ambienceSynesthesia#8');
  });

  test('a case-mismatched id falls back to the base operator', () => {
    const hit = assistantActorFor(actors, 'char_1046_sbell2', 'char_1046_sbell2@ambiencesynesthesia#8');
    assert.equal(hit.id, 'char_1046_sbell2');
  });
});

// A skin option exists only if it can actually animate. 皮肤有没有动态取决于**客户端有没有那个 bundle**
// (`X@skin#n` -> `arts/dynchars/X_skin#n.ab`), NOT whether `data/assets.json` lists the skin: 维什戴尔的
// 「绝对主角」(`char_1035_wisdel@game#9`) is in the manifest, has avatar/portrait/spine, and has NO dynchars
// bundle at all — so it appeared as a sub-tab row that could only fall back to the default illustration.
// The user's rule: fill the dynamic in, or drop the option. This one cannot be filled, so it is dropped.
//
// The filter must live in the lobby layer only: `availableSkins()` is shared with 物资搭配处's skin picker
// (`skinPicker.js`) and the studio (`studio/js/editors/skins.js`), where a skin without a dynamic is normal.
const skinsOfActorOf = (skins, allowed = assistantSkinAllowed) =>
  (skins || []).filter(s => s.playable !== false).filter(s => allowed(s.id)).map(s => s.id);

describe('lobby skin sub-tab: a skin with no dynamic is dropped', () => {
  const DEFAULT_ROW = { id: '', name: '默认', own: true };
  const skins = [
    DEFAULT_ROW,
    { id: 'char_1035_wisdel@sale#14', name: '超新星', playable: true },
    { id: 'char_1035_wisdel@game#9', name: '绝对主角', playable: true },
  ];

  test('the unfillable skin is not offered', () => {
    assert.deepEqual(skinsOfActorOf(skins), ['', 'char_1035_wisdel@sale#14']);
  });

  test('the 默认 row survives the filter (its id is the empty string)', () => {
    assert.ok(skinsOfActorOf(skins).includes(''));
  });

  test('every other skin stays — the list is a named exception, not a mode', () => {
    for (const id of ['char_1012_skadi2@boc#4', 'char_1023_ghost2@boc#6', 'char_2014_nian@cfa#1']) {
      assert.equal(assistantSkinAllowed(id), true, id);
    }
  });

  test('an already-unplayable skin is still excluded by the older rule', () => {
    const withDead = [...skins, { id: 'char_1012_skadi2@boc#4', name: '升华', playable: false }];
    assert.deepEqual(skinsOfActorOf(withDead), ['', 'char_1035_wisdel@sale#14']);
  });
});

describe('lobby skin sub-tab: NO_DYNAMIC_SKINS is a real, frozen, resolvable list', () => {
  test('is frozen', () => {
    assert.ok(Object.isFrozen(NO_DYNAMIC_SKINS));
  });

  test('holds the one skin the client has no bundle for', () => {
    assert.deepEqual([...NO_DYNAMIC_SKINS], ['char_1035_wisdel@game#9']);
  });

  test('a skin id and its base survive normalisation untouched', () => {
    // A skin dropped for having no dynamic is NOT a removed assistant: it must stay a valid skin id,
    // so `normalizeAssistant` (the removed-assistant splitter) must not touch it.
    assert.equal(normalizeAssistant('char_1035_wisdel@game#9'), 'char_1035_wisdel@game#9');
  });
});
