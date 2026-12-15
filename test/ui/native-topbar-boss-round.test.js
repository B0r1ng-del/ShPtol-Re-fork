import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPatches } from '../../public/js/ui/adapters/nativeTopBar.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PACKET = path.join(ROOT, 'public/assets/regulation-ui-20261110/battle-themes/ac_n_initial.json');
const packet = JSON.parse(readFileSync(PACKET, 'utf8'));
const roundIds = Object.entries(packet.nodes).filter(([, n]) => n.name === 'root_round').map(([id]) => id);
const childrenOf = (id) => (packet.nodes[id].children || []).map((c) => (typeof c === 'string' ? c : c.id));

test('第 129 轮 用户图一: 领袖战顶栏不能显示「回合」', () => {
  // 「回合」在 /group_hud/root_round 这棵独立子树里，不在 group_normal 的五棵子树内；
  // ac_n_initial.json 的 8 个 status 从未关过它（实测），hud_boss 只关了三组 + 开 group_boss。
  assert.equal(roundIds.length, 1, 'root_round 只有一个节点');
  for (const status of ['hud_boss', 'hud_boss_settled']) {
    const out = buildPatches(packet, status);
    assert.equal(out[roundIds[0]]?.active, false, `${status} 必须隐藏 root_round`);
    for (const child of childrenOf(roundIds[0])) {
      assert.equal(out[child]?.active, false, `${status} 必须沿子树隐藏 ${packet.nodes[child].name}`);
    }
  }
});

test('非 boss 状态仍然显示「回合」', () => {
  for (const status of ['hud_rest', 'hud_rest_settled', 'hud_battle', 'hud_battle_settled', 'hud_coop']) {
    const out = buildPatches(packet, status);
    assert.notEqual(out[roundIds[0]]?.active, false, `${status} 不能隐藏 root_round`);
  }
});

test('packet 本身未被修改（root_round 仍 active:true）', () => {
  // 修法在 JS 层，不动客户端导出的 packet —— 手改会被下次导出覆盖。
  assert.equal(packet.nodes[roundIds[0]].active, true, 'packet 里 root_round 原样保留');
});
