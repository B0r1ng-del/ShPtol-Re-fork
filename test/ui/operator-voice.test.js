// The roster / DIY voice dropdown lists only the dubs this server has for the operator. The game ships only
// Chinese and Japanese; removed dubs (English / Korean / own-language) are ignored even if a stale manifest
// still carries their trees. A saved Chinese/Japanese choice whose tree is absent stays listed as unavailable.
// Run: node --test test/ui/operator-voice.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operatorVoiceOptions } from '../../public/js/ui/operatorVoice.js';

const id = 'char_102_texas';
const audio = {
  voice: { [id]: { select: '/cn.mp3' } },
  voiceJp: { [id]: { select: '/jp.mp3' } },
};

test('the dropdown lists 跟随全局 and only the dubs this operator has here', () => {
  const rows = operatorVoiceOptions(audio, id, '');
  assert.deepEqual(rows.map((r) => r.value), ['', 'cn', 'jp']);
  assert.equal(rows.find((r) => r.value === 'cn').label, '中文');
  assert.equal(rows.find((r) => r.value === 'jp').label, '日本語');
  assert.ok(rows.every((r) => !r.unavailable));
  assert.deepEqual(operatorVoiceOptions({ voice: { [id]: { select: '/cn.mp3' } } }, id, '').map((r) => r.value), ['', 'cn']);
  assert.deepEqual(operatorVoiceOptions({ voiceJp: { [id]: { select: '/jp.mp3' } } }, id, '').map((r) => r.value), ['', 'jp']);
  assert.deepEqual(operatorVoiceOptions(null, id, '').map((r) => r.value), [''], 'assets not loaded: 跟随全局 only');
  assert.deepEqual(operatorVoiceOptions({}, 'char_616_pithst', '').map((r) => r.value), [''], 'a stand-in with no tree');
});

test('removed dubs are never listed, even when a stale manifest still carries their trees', () => {
  const legacy = {
    ...audio,
    voiceEn: { [id]: { select: '/en.mp3' } },
    voiceKr: { [id]: { select: '/kr.mp3' } },
    voiceNative: { [id]: { select: '/n.mp3' } },
    voiceNativeLangType: { [id]: 'ITA' },
  };
  const rows = operatorVoiceOptions(legacy, id, '');
  assert.deepEqual(rows.map((r) => r.value), ['', 'cn', 'jp']);
  for (const old of ['en', 'kr', 'native']) {
    assert.deepEqual(operatorVoiceOptions(legacy, id, old).map((r) => r.value), ['', 'cn', 'jp'], `saved ${old} is ignored`);
  }
});

test('a saved choice this server lacks stays listed and is marked unavailable', () => {
  const rows = operatorVoiceOptions({ voice: { [id]: { select: '/cn.mp3' } } }, id, 'jp');
  const saved = rows.find((r) => r.value === 'jp');
  assert.equal(saved.unavailable, true);
  assert.match(saved.label, /日本語/);
  assert.match(saved.label, /此服务器没有/);
  assert.deepEqual(operatorVoiceOptions({ voiceJp: { [id]: { select: '/jp.mp3' } } }, id, 'cn').map((r) => r.value), ['', 'jp', 'cn']);
});
