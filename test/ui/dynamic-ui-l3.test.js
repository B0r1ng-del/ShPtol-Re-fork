import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop().split('?')[0];
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { ChoiceView, CHOICE_ARM_LOCK_MS, isArmConfirmLocked } = await import('../../public/js/ui/choiceOverlay.js');
const { SELL_ZONE_STATES, nextSellZoneState, isPointInSellZone } = await import('../../public/js/ui/dynamicUi/ShopSellZone.js');
const { deriveEndingBoard } = await import('../../public/js/ui/adapters/dynamicUiAdapter.js');
const { createPromptBind, needsTextPrompt } = await import('../../public/js/ui/dynamicUi/BattlePromptHost.js');

test('round banners fall back on empty nodes or missing finite clips, not during normal loading', () => {
  const item = { type: 'ROUND_START', layout: 'round_start_dialog' };
  assert.equal(needsTextPrompt(item, null, null), false);
  const root = { children: [] };
  const m = { layouts: { round_start_dialog: root } };
  assert.equal(needsTextPrompt(item, m, null), true);
  root.children.push({ name: 'container', children: [{}] });
  assert.equal(needsTextPrompt(item, m, {}), true);
  assert.equal(needsTextPrompt(item, m, { round_start_dialog_in: {}, round_start_dialog_out: {} }), false);
});

function* walk(v) {
  if (Array.isArray(v)) {
    for (const x of v) yield* walk(x);
    return;
  }
  if (!v || typeof v !== 'object') return;
  yield v;
  yield* walk(v.props?.children);
}

const hasClass = (v, cls) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(cls);

describe('L3 dynamic UI contracts & behaviours', () => {
  test('图 6 拖拽出售：5 态状态机、坐标命中判定、原生资产与 game.js 接线', () => {
    const layouts = JSON.parse(read('public/assets/ui/native-autochess/layouts.json')).layouts;
    const animations = JSON.parse(read('public/assets/ui/native-autochess/animations.json'));
    assert.ok(layouts.sell_char_view_root, 'layouts.json 缺少 sell_char_view_root');
    assert.ok(layouts.sell_equip_view_root, 'layouts.json 缺少 sell_equip_view_root');
    assert.ok(animations.shop_sell_char_switch_anim, 'animations.json 缺少 shop_sell_char_switch_anim');
    assert.ok(animations.shop_sell_equip_switch_anim, 'animations.json 缺少 shop_sell_equip_switch_anim');

    assert.deepEqual(SELL_ZONE_STATES, ['idle', 'dragging', 'hover', 'confirm', 'cancel']);
    assert.equal(nextSellZoneState('idle', 'dragStart'), 'dragging');
    assert.equal(nextSellZoneState('dragging', 'enter'), 'hover');
    assert.equal(nextSellZoneState('hover', 'leave'), 'dragging');
    assert.equal(nextSellZoneState('hover', 'confirm'), 'confirm');
    assert.equal(nextSellZoneState('confirm', 'finish'), 'idle');
    assert.equal(nextSellZoneState('dragging', 'cancel'), 'cancel');
    assert.equal(nextSellZoneState('cancel', 'finish'), 'idle');

    const box = { left: 100, top: 200, right: 300, bottom: 400, width: 200, height: 200 };
    assert.equal(isPointInSellZone(box, 150, 250), true);
    assert.equal(isPointInSellZone(box, 99, 250), false);

    const sellSrc = read('public/js/ui/dynamicUi/ShopSellZone.js');
    assert.match(sellSrc, /toLogicalRect/);
    assert.match(sellSrc, /toLogicalPoint/);
    assert.match(sellSrc, /拖拽至此出售/);
    assert.match(sellSrc, /拖拽至此销毁/);

    const gameSrc = read('public/js/screens/game.js');
    assert.match(gameSrc, /isPointInSellZone/);
    assert.match(gameSrc, /sellZoneRef/);
    assert.match(gameSrc, /dragSell=\$\{dragSell\}\s+sellZoneRef=\$\{sellZoneRef\}/);
  });

  test('图 10 机变浮层：317ms 防误触常数与逻辑、ChoiceView 纯函数零 hooks 及收起/展开节点', () => {
    assert.equal(CHOICE_ARM_LOCK_MS, 317);
    assert.equal(isArmConfirmLocked(1000, 999), true);
    assert.equal(isArmConfirmLocked(1000, 1000), false);

    const sp = {
      family: 'bounty',
      name: '悬赏决策',
      desc: '',
      untimed: false,
      order: ['p1', 'me'],
      turnPid: 'me',
      pickOf: new Map(),
      cards: [
        { idx: 0, name: 'A', desc: 'a', takenBy: null },
        { idx: 1, name: 'B', desc: 'b', takenBy: null },
        { idx: 2, name: 'C', desc: 'c', takenBy: null },
      ],
    };
    const pub = {
      deadline: Date.now() + 20000,
      players: [
        { playerId: 'p1', seat: 0, name: 'Amiya' },
        { playerId: 'me', seat: 1, name: 'Me' },
      ],
    };

    const expandedTree = ChoiceView({
      pub,
      sp,
      myId: 'me',
      solo: false,
      collapsed: false,
      onToggleCollapse: () => {},
    });
    const expandedNodes = [...walk(expandedTree)];
    assert.ok(expandedNodes.some((n) => hasClass(n, 'spov__collapse')), '缺少右侧收起按钮 .spov__collapse');
    assert.ok(expandedNodes.some((n) => hasClass(n, 'spov__hidden-bar')), '缺少折叠提示条 .spov__hidden-bar');
    assert.equal(expandedNodes.some((n) => hasClass(n, 'spov__order')), false, '禁止在浮层渲染 .spov__order');

    const collapsedTree = ChoiceView({
      pub,
      sp,
      myId: 'me',
      solo: false,
      collapsed: true,
      onToggleCollapse: () => {},
    });
    const collapsedNodes = [...walk(collapsedTree)];
    assert.ok(collapsedNodes.some((n) => hasClass(n, 'spov') && hasClass(n, 'is-collapsed')));
    assert.ok(collapsedNodes.some((n) => hasClass(n, 'spov__hidden-bar') && hasClass(n, 'is-visible')));
    assert.ok(collapsedNodes.some((n) => hasClass(n, 'spov__hidden-btn')));
  });

  test('图 16/17 原版 Boss 结局板：4 种结局均不可跳过且在 SettleFlow 前挂载', () => {
    const cases = [
      { victory: true, hiddenCleared: true, bossId: 'b1', hiddenBossId: 'h1', expected: 'win_all_boss' },
      { victory: true, hiddenReached: true, hiddenCleared: false, bossId: 'b1', hiddenBossId: 'h1', expected: 'lose_break_one_boss' },
      { victory: true, hiddenReached: false, bossId: 'b1', expected: 'win_first_boss' },
      { victory: false, bossId: 'b1', expected: 'lose_all_out' },
    ];
    for (const c of cases) {
      const board = deriveEndingBoard(c);
      assert.equal(board.kind, c.expected);
      assert.equal(board.skippable, false);
    }

    const settleSrc = read('public/js/screens/settle.js');
    assert.match(settleSrc, /deriveEndingBoard/);
    assert.match(settleSrc, /skippable:\s*false/);
    assert.ok(settleSrc.indexOf('if (ending && endingDoneKey !== endingKey)') < settleSrc.indexOf('return html`<${SettleFlow}'));

    const hostSrc = read('public/js/ui/dynamicUi/BattlePromptHost.js');
    assert.match(hostSrc, /data-skippable=\$\{nonSkippable \? 'false' : undefined\}/);
    assert.match(hostSrc, /e\.key === 'Escape'/);
  });

  test('图 3/4/5/7 契约：DpCounter .dpbox、左键不弹 DetailPanel、金干员原版拼写与 detailPanel 无 band', () => {
    const costSrc = read('public/js/ui/dynamicUi/NativeCostPanel.js');
    assert.match(costSrc, /panel_cost/);
    assert.match(costSrc, /battle_cost_deduct_hint/);
    assert.match(costSrc, /dpbox dpbox--native/);

    const gameSrc = read('public/js/screens/game.js');
    const pieceClickBlock = gameSrc.slice(
      gameSrc.indexOf("view.on('pieceClick'"),
      gameSrc.indexOf("view.on('tileClick'"),
    );
    assert.match(pieceClickBlock, /const ownTap = !e\.detail && e\.button !== 2/);
    // 左键点己方棋子必须**打开**详情面板（旧 bug：把 setDetail 换成只在已打开时才关闭的 toggle，首次点击不出面板），
    // 并同时选中它；再次点击同一棋子才收起两者。
    assert.match(pieceClickBlock, /setDetail\(\{ kind: 'piece', uid: e\.uid \}\)/);
    assert.match(pieceClickBlock, /if \(wasSel\) setDetail\(\(d\) => \(d\?\.kind === 'piece' && d\.uid === e\.uid \? null : d\)\)/);

    const avatarSrc = read('public/js/ui/dynamicUi/AvatarStatusOverlay.js');
    assert.match(avatarSrc, /autochess_battle_system_emoji_operatoer_gold/);

    const detailSrc = read('public/js/ui/detailPanel.js');
    assert.equal(/key="band"|'band'/.test(detailSrc), false);
  });

  test('样式完整性：dynamic-ui.css 存在、被 index.html 带 ?v= 加载且无 !important 或 :has(', () => {
    const cssPath = path.join(ROOT, 'public/css/dynamic-ui.css');
    assert.ok(existsSync(cssPath), '缺少 public/css/dynamic-ui.css');
    const css = read('public/css/dynamic-ui.css');
    assert.ok(css.trim().length > 200, 'dynamic-ui.css 内容过短或为空');
    assert.equal(css.includes('!important'), false, 'dynamic-ui.css 禁止出现 !important');
    assert.equal(css.includes(':has('), false, 'dynamic-ui.css 禁止出现 :has(');

    const html = read('public/index.html');
    assert.match(html, /href="\/css\/dynamic-ui\.css\?v=[^"]+"/);
  });

  test('视觉打磨：图 9 BestFit 缩字换行、图 4 fill/imageOpacity 覆盖与图 3 深灰半透明槽底', () => {
    const layouts = JSON.parse(read('public/assets/ui/native-autochess/layouts.json')).layouts;
    const findPath = (root, targetPath) => {
      if (!root) return null;
      if (root.path === targetPath) return root;
      for (const c of (root.children || [])) {
        const hit = findPath(c, targetPath);
        if (hit) return hit;
      }
      return null;
    };
    const uniteTitle = findPath(layouts.help_battle_dialog, '/help_battle_dialog/container/panel_right/text_title');
    assert.ok(uniteTitle, '缺少 help_battle_dialog text_title 节点');
    const bind = createPromptBind({ type: 'UNITE', title: '进入联防阶段，等待盟友支援' });
    const bound = bind(uniteTitle);
    assert.equal(bound.text, '进入联防阶段，等待盟友支援');
    assert.equal(bound.style?.whiteSpace, 'normal');
    const fs = Number.parseFloat(bound.style?.fontSize);
    assert.ok(Number.isFinite(fs) && fs < 40 && fs >= 11, `预期收缩字号，实际为 ${bound.style?.fontSize}`);

    const nativeUiSrc = read('public/js/ui/nativeAutocheUi.js');
    assert.match(nativeUiSrc, /o\.imageOpacity\?\?color\?\.a\?\?1/);
    assert.match(nativeUiSrc, /o\.fill\?\?image\.fill\?\?1/);

    const costSrc = read('public/js/ui/dynamicUi/NativeCostPanel.js');
    assert.match(costSrc, /imageOpacity:\s*1/);
    assert.match(costSrc, /return\s*\{\s*fill,/);

    const bannerSrc = read('public/js/ui/dynamicUi/PlayerDetailBanner.js');
    assert.equal(bannerSrc.includes('--fly-cell-art'), false);
    const css = read('public/css/dynamic-ui.css');
    assert.match(css, /\.team__fly-row--banner\s+\.team__fly-cell\s*\{[^}]*rgba\(47,\s*47,\s*47,\s*0\.6\)/);
  });
});
