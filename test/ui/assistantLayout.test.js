import assert from 'node:assert/strict';
import test from 'node:test';
import { computeAssistantLayout, subjectBox, subjectBoneBox, subjectVertexBox, toScreen } from '../../public/js/ui/assistant/layout.js';

// Numbers measured live in the lobby on 2026-12-12 (viewport 1264x771, menu panel from x=657).
const HOST = { hostW: 1264, hostH: 771 };
const POSE = { x: 29, y: 2, scale: 1 };
const SHU = { x: -2077, y: 498, width: 3104, height: 1336 }; // 源远流长 whole bounds (incl. painted backdrop)
// Torso and head (world x ≈ 1052-1086 at scale 0.917 on the old rule ⇒ ≈ 478-520 skeleton units
// right of the bounds centre): the whole-bounds rule pushed them behind the menu.
const SHU_TORSO = { minX: 900, minY: 500, maxX: 1500, maxY: 1300 };
const SAFE = 640;

test('the whole-bounds rule placed the subject behind the menu; the subject rule keeps it in view', () => {
  const old = computeAssistantLayout({ ...HOST, pose: POSE, bounds: SHU, focus: SHU });
  // where the old rule put a point inside her torso (world x 1100)
  const oldTorso = toScreen(old, 1100, 900).x;
  assert.ok(oldTorso > SAFE, `old rule put the torso at ${oldTorso.toFixed(0)} (behind the menu)`);
  const l = computeAssistantLayout({ ...HOST, pose: POSE, bounds: SHU, focus: SHU_TORSO });
  const centre = toScreen(l, (SHU_TORSO.minX + SHU_TORSO.maxX) / 2, 900);
  assert.ok(Math.abs(centre.x - 1264 * 0.29) < 1e-6, 'without a panel the subject centre sits on the pose anchor');
});

test('the subject is kept left of the menu panel', () => {
  // A pose anchor further right (the player dragged the assistant towards the menu).
  const pose = { x: 60, y: 2, scale: 1 };
  const l = computeAssistantLayout({ ...HOST, pose, bounds: SHU, focus: SHU_TORSO, safeRight: SAFE });
  const right = toScreen(l, SHU_TORSO.maxX, 0).x;
  assert.ok(right <= SAFE, `subject right edge ${right.toFixed(0)} is left of the panel`);
  assert.equal(l.clamped, true);
  assert.equal(l.overflow, false);
  assert.ok(right > SAFE - 40, 'shifted just enough, not further');
});

test('a subject that is already clear of the panel is not moved', () => {
  const l = computeAssistantLayout({ ...HOST, pose: POSE, bounds: { x: 0, y: 0, width: 800, height: 1600 }, focus: { minX: 300, minY: 0, maxX: 500, maxY: 800 }, safeRight: SAFE });
  assert.equal(l.clamped, false);
  assert.ok(toScreen(l, 400, 0).x < SAFE);
});

test('a subject wider than the free area reports overflow instead of vanishing', () => {
  const wide = { minX: -4000, minY: 0, maxX: 4000, maxY: 1600 };
  const l = computeAssistantLayout({ ...HOST, pose: { x: 90, y: 2, scale: 1.8 }, bounds: { x: -4000, y: 0, width: 8000, height: 1600 }, focus: wide, safeRight: SAFE });
  assert.ok(toScreen(l, wide.maxX, 0).x <= SAFE, 'even a very wide subject ends left of the panel');
});

test('the backdrop keeps the size the player chose', () => {
  const a = computeAssistantLayout({ ...HOST, pose: POSE, bounds: SHU, focus: SHU });
  const b = computeAssistantLayout({ ...HOST, pose: POSE, bounds: SHU, focus: SHU_TORSO, safeRight: SAFE });
  assert.equal(a.scale, b.scale, 'scale comes from the whole bounds in both cases');
});

test('subjectBox prefers the operator bones, then drawn vertices, then the bounds', () => {
  const bones = [{ data: { name: 'O_BODY_UP' }, worldX: 10, worldY: 20 }, { data: { name: 'O_Root' }, worldX: -999, worldY: -999 }];
  const box = subjectBoneBox(bones);
  assert.deepEqual(box, { minX: 10, minY: 20, maxX: 10, maxY: 20 });
  const slots = [
    { data: { name: 'BG_Landscape' }, attachment: { worldVerticesLength: 4, computeWorldVertices(slot, start, count, world, offset, stride) { world[offset] = -5000; world[offset + 1] = 0; world[offset + 2] = 5000; world[offset + 3] = 0; world[offset + 4] = 0; world[offset + 5] = 900; world[offset + 6] = 0; world[offset + 7] = 100; } } },
    { data: { name: 'O_Hair' }, attachment: { worldVerticesLength: 4, computeWorldVertices(slot, start, count, world, offset, stride) { world[offset] = 100; world[offset + 1] = 200; world[offset + 2] = 300; world[offset + 3] = 900; world[offset + 4] = 150; world[offset + 5] = 250; world[offset + 6] = 280; world[offset + 7] = 850; } } },
  ];
  assert.deepEqual(subjectVertexBox(slots), { minX: 100, minY: 200, maxX: 300, maxY: 900 });
  // one matching bone is a point: too thin to stand for the operator, so the drawn vertices win
  assert.equal(subjectBox({ bounds: SHU, bones, slots }).minX, 100);
  const two = bones.concat([{ data: { name: 'O_Body_neck' }, worldX: 400, worldY: 900 }]);
  assert.equal(subjectBox({ bounds: SHU, bones: two, slots }).minX, 10, 'a real bone chain stands for the operator');
  assert.deepEqual(subjectBox({ bounds: SHU, slots }), { minX: 100, minY: 200, maxX: 300, maxY: 900 });
  assert.equal(subjectBox({ bounds: SHU }), SHU);
});

test('degenerate inputs never produce NaN', () => {
  const l = computeAssistantLayout({ hostW: 0, hostH: 0, pose: { x: NaN, y: 2, scale: NaN }, bounds: SHU, focus: null });
  assert.ok(Number.isFinite(l.scale) && Number.isFinite(l.x) && Number.isFinite(l.y), 'a broken saved pose never yields NaN');
  const sane = computeAssistantLayout({ ...HOST, pose: { x: NaN, y: 2, scale: NaN }, bounds: SHU });
  const def = computeAssistantLayout({ ...HOST, pose: POSE, bounds: SHU });
  assert.deepEqual([sane.x, sane.y, sane.scale], [def.x, def.y, def.scale], 'a broken saved pose falls back to the default pose');
  assert.equal(subjectBox({ bounds: { x: 0, y: 0, width: 0, height: 10 } }), null, 'degenerate bounds are not a subject');
});

test('令 rigs name the operator O_Ling_…: the subject must not fall back to the whole bounds', () => {
  // Measured on 方遒卷 (char_2023_ling@nian#12): the first pattern matched one bone — a single
  // point — so the layout fell back to bounds 3341 wide and pushed the operator off the left
  // edge (x = -848) while only the painted mountains stayed on screen.
  const names = ['O_Ling_head_Up10', 'O_Ling_waist_body4', 'O_Ling_chest_body6', 'BG(0,100)', 'HAND_A_L2'];
  const bones = names.map((n, i) => ({ data: { name: n }, worldX: 100 + i * 50, worldY: 900 + i * 40 }));
  const box = subjectBoneBox(bones);
  assert.equal(box && box.maxX - box.minX, 100, 'head, waist and chest of the operator are found');
  assert.equal(subjectBoneBox([{ data: { name: 'BG(0,100)' }, worldX: 0, worldY: 0 }]), null, 'scenery bones are not the operator');
});

test('ribbons far from the body are left out of the subject (新约能天使 regression)', () => {
  // Measured on char_1041_angel2: 32 of the 34 matching bones sit within x 40…152, while
  // Angel_Chest_TB (x -1191) and Angel_Chest_TF (x +1317) are ribbons. Their union is 2782 wide,
  // the subject centre moved to x≈54 and she was placed 1000 px off the left edge.
  const bones = [
    { data: { name: 'Angel_Waist' }, worldX: 40, worldY: 1033 },
    { data: { name: 'Angel_Chest' }, worldX: 45, worldY: 1068 },
    { data: { name: 'Angel_Neck' }, worldX: 95, worldY: 1162 },
    { data: { name: 'Angel_Head' }, worldX: 93, worldY: 1188 },
    { data: { name: 'Angel_Head_B' }, worldX: 150, worldY: 1231 },
    { data: { name: 'Angel_Head_F' }, worldX: 152, worldY: 1287 },
    { data: { name: 'Angel_Chest_T2' }, worldX: 114, worldY: 1146 },
    { data: { name: 'Angel_Chest_T9' }, worldX: 83, worldY: 1154 },
    { data: { name: 'Angel_Chest_TB' }, worldX: -1191, worldY: 1468 },
    { data: { name: 'Angel_Chest_TF' }, worldX: 1317, worldY: 901 },
  ];
  const box = subjectBoneBox(bones);
  assert.ok(box.minX >= 40 && box.maxX <= 152, `ribbons are outside the subject: ${box.minX}…${box.maxX}`);
  const centre = (box.minX + box.maxX) / 2;
  assert.ok(centre > 80 && centre < 100, `subject centre stays on the body: ${centre}`);
});

test('without safeRight the assistant moves freely onto the right side without clamping', () => {
  const pose = { x: 75, y: 2, scale: 1.22 };
  const l = computeAssistantLayout({ ...HOST, pose, bounds: SHU, focus: SHU_TORSO });
  assert.equal(l.clamped, false);
  assert.ok(Math.abs(l.subjectX - HOST.hostW * 0.75) < 1e-6);
});
