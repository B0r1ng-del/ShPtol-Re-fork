// 开场横幅播放期间的操作锁（用户需求：回合开始 / 联防 / 全局作战目标 的横幅播完之前，
// 商店不能展开、干员不能落地、敌人不能出门、玩家不能操作）。
//
// 这一组钉三件事：① 锁本身的行为（幂等、订阅立即回调、取消订阅）；
// ② 三类横幅确实走 BattlePromptHost 的中央轨道并驱动这把锁；
// ③ screens/game.js 的四个操作入口都真的读了锁，且没有退回「按毫秒数等」的写法。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import { bannerBlocking, setBannerBlocking, onBannerBlocking, __resetBannerLock } from '../../public/js/ui/dynamicUi/bannerLock.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
// 注释里会出现文件名与函数名，先剥掉再断言，避免「文档提到」被当成「代码在用」。
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe('bannerLock 的锁行为', () => {
  test('初始未锁，set/读一致，且幂等', () => {
    __resetBannerLock();
    assert.equal(bannerBlocking(), false);
    setBannerBlocking(true);
    assert.equal(bannerBlocking(), true);
    setBannerBlocking(true);
    assert.equal(bannerBlocking(), true);
    setBannerBlocking(false);
    assert.equal(bannerBlocking(), false);
  });

  test('重复设同一值只通知一次（避免每次 render 都惊动所有入口）', () => {
    __resetBannerLock();
    const seen = [];
    const off = onBannerBlocking((on) => seen.push(on));
    setBannerBlocking(true);
    setBannerBlocking(true);
    setBannerBlocking(false);
    setBannerBlocking(false);
    off();
    assert.deepEqual(seen, [true, false]);
  });

  test('已锁时订阅立刻回调一次（组件后挂载也要知道现状）', () => {
    __resetBannerLock();
    setBannerBlocking(true);
    let got = null;
    const off = onBannerBlocking((on) => { got = on; });
    assert.equal(got, true);
    off();
    setBannerBlocking(false);
    assert.equal(got, true, '取消订阅后不应再收到通知');
  });

  test('一个订阅者抛错不影响其余订阅者', () => {
    __resetBannerLock();
    let second = null;
    onBannerBlocking(() => { throw new Error('boom'); });
    onBannerBlocking((on) => { second = on; });
    setBannerBlocking(true);
    assert.equal(second, true);
  });
});

describe('三类开场横幅驱动这把锁', () => {
  test('GAME_START / ROUND_START / UNITE 都在中央轨道的优先级表里', () => {
    const src = stripComments(read('public/js/ui/dynamicUi/promptQueue.js'));
    for (const type of ['GAME_START', 'ROUND_START', 'UNITE']) {
      assert.ok(src.includes(type), type + ' 必须存在于 promptQueue');
    }
  });

  test('BattlePromptHost 依中央轨道是否排空来设置锁，而不是按毫秒数', () => {
    const src = stripComments(read('public/js/ui/dynamicUi/BattlePromptHost.js'));
    assert.ok(src.includes('setBannerBlocking'), 'BattlePromptHost 必须驱动 bannerLock');
    // 锁必须由「中央轨道有内容」推导：snap.center 或 centerQueue
    assert.ok(
      /setBannerBlocking\([^)]*centerBusy/.test(src),
      '锁状态必须由 centerBusy（中央轨道是否有内容）推导',
    );
    assert.ok(
      /const centerBusy = !!snap\.center \|\| snap\.centerQueue\.length > 0/.test(src),
      'centerBusy 必须同时看 active 与排队中的横幅',
    );
  });

  test('暂停 / 退出 / 倒地时必须解封（否则横幅挂起会把操作永久锁死）', () => {
    const src = stripComments(read('public/js/ui/dynamicUi/BattlePromptHost.js'));
    assert.ok(
      /setBannerBlocking\(centerBusy && !suspended\)/.test(src),
      '锁必须与 suspended 取反：suspended 为真时解封',
    );
  });

  test('卸载时解封（锁是模块级状态，不能留到下一局）', () => {
    const src = stripComments(read('public/js/ui/dynamicUi/BattlePromptHost.js'));
    assert.ok(
      /useEffect\(\(\) => \(\) => setBannerBlocking\(false\), \[\]\)/.test(src),
      '必须有卸载清理把锁复位',
    );
  });
});

describe('screens/game.js 的四个操作入口都读这把锁', () => {
  const src = stripComments(read('public/js/screens/game.js'));

  test('订阅锁状态（横幅播完要重渲染才放开）', () => {
    assert.ok(src.includes('onBannerBlocking(setBannerLocked)'), 'game.js 必须订阅 bannerLock');
    assert.ok(
      /const \[bannerLocked, setBannerLocked\] = useState\(\(\) => bannerBlocking\(\)\)/.test(src),
      '初始值必须读 bannerBlocking()，否则首帧横幅在场时商店会闪一下',
    );
  });

  test('商店展开被锁挡住，且首帧就不渲染（不是先出现再收起）', () => {
    assert.ok(
      /const showShop = !bannerLocked && hudIn !== 'wait' && /.test(src),
      "showShop 必须同时以 !bannerLocked 与 hudIn !== 'wait' 开头",
    );
  });

  test('★ 反例守卫：只靠 bannerLocked 会让商店在第一帧闪一下', () => {
    // 这条是本次缺陷的指纹。bannerLocked 由子组件 BattlePromptHost 的 useEffect 置位，而子组件的 effect 晚于
    // 父组件首次渲染 —— 首帧锁还是 false，商店照常排出来，下一拍才被收掉。hudIn 的初值是 'wait'，它属于父组件
    // 自己的 state，首帧即成立，是唯一能真正消掉那一帧的路径。删掉它，闪烁必然回来。
    assert.ok(
      !/const showShop = !bannerLocked && !!priv/.test(src),
      'showShop 不得退回到只判 bannerLocked 的旧写法',
    );
    // hudIn 必须声明在 showShop 之前（否则是 TDZ，页面直接白屏）
    const hudAt = src.indexOf('const [hudIn, setHudIn]');
    const shopAt = src.indexOf('const showShop =');
    assert.ok(hudAt > 0 && shopAt > 0 && hudAt < shopAt, 'hudIn 必须先于 showShop 声明');
  });

  test('hudIn 有解除路径与兜底，不会把商店永久藏住', () => {
    assert.ok(src.includes('onBannerIdle'), '必须有 onBannerIdle 把 hudIn 从 wait 推进到 enter');
    assert.ok(/setHudIn\(\(s\) => \(s === 'wait' \? 'enter' : s\)\)/.test(src), '兜底必须只在 wait 时推进');
  });

  test('干员落地被锁挡住（editable 是 pieceDrop 与购买的共同闸门）', () => {
    assert.ok(
      /const editable = !bannerLocked && /.test(src),
      'editable 必须以 !bannerLocked 开头',
    );
  });

  test('快捷键（含 Space）被锁挡住', () => {
    assert.ok(
      /const suspended = L\.bannerLocked \|\| prepShortcutsSuspended\(/.test(src),
      '快捷键的 suspended 必须并入 L.bannerLocked',
    );
    assert.ok(src.includes('editable, bannerLocked, hasPersonalChoice'), 'bannerLocked 必须进 live.current');
  });

  test('根容器带 data-banner-lock，供 CSS 兜底', () => {
    assert.ok(
      /data-banner-lock=\$\{bannerLocked \? '1' : null\}/.test(src),
      'gm 根容器必须输出 data-banner-lock',
    );
  });

  test('CSS 兜底层存在：锁住时战场与商店不接收指针', () => {
    const css = read('public/css/dynamic-ui.css');
    assert.ok(
      /\.screen\.gm\[data-banner-lock="1"\] \.gm__field/.test(css),
      '必须有针对 gm__field 的锁规则',
    );
    assert.ok(/data-banner-lock="1"\] \.shopbar/.test(css), '必须有针对 shopbar 的锁规则');
    assert.ok(/pointer-events: none/.test(css), '锁规则必须真的关掉指针');
  });

  test('反例守卫：不得用写死的毫秒数当横幅结束的判据', () => {
    // ROUND_START 的 out clip 在 2067ms 才启动，而服务端 DELAYS.ROUND_START 只有 2000ms：
    // 任何「等 N 毫秒就放行」的写法都会与真实动画脱节，必须只认中央轨道排空。
    const m = src.match(/setBannerBlocking\(/g) || [];
    assert.equal(m.length, 0, 'game.js 不应自己写锁状态，只订阅 BattlePromptHost');
  });
});

describe('联防起跑等横幅（缺陷 2）', () => {
  const unite = stripComments(read('server/match/match/unitePhase.js'));
  const common = stripComments(read('server/match/match/common.js'));

  test('_launch 必须在横幅之后，而不是同一次 tick', () => {
    const startAt = unite.indexOf('_startUniteClient(plan) {');
    const endAt = unite.indexOf('_finishUniteClient()');
    const body = unite.slice(startAt, endAt);
    const markAt = body.indexOf('this.markPublic()');
    const laterAt = body.indexOf('this.later(UNITE_BANNER_LEAD_MS');
    const launchAt = body.indexOf('this._launch([f])');
    assert.ok(markAt > 0, '必须先 markPublic（横幅才有机会排队）');
    assert.ok(laterAt > markAt, 'later() 必须在 markPublic 之后');
    assert.ok(launchAt > markAt, '_launch 必须位于 markPublic 之后');
    const laterCall = body.slice(laterAt, body.indexOf(');', laterAt));
    const namedCb = /UNITE_BANNER_LEAD_MS,\s*(\w+)/.exec(laterCall)?.[1];
    if (namedCb) {
      // 延迟回调被提取为具名箭头函数再传给 later()：确认 _launch 只在该函数体内且未被直接调用
      const cbStart = body.indexOf(`const ${namedCb} = () => {`);
      assert.ok(cbStart > markAt && cbStart < laterAt, `${namedCb} 必须定义在 markPublic 与 later 之间`);
      const cbEnd = body.indexOf('};', cbStart);
      assert.ok(launchAt > cbStart && launchAt < cbEnd, '_launch 必须包在传给 later() 的回调体内');
      assert.ok(!body.slice(markAt, cbStart).includes('this._launch([f])'), '回调函数体之前不得已经起跑');
      assert.ok(!body.slice(cbEnd, laterAt).includes('this._launch([f])'), '回调函数体之后到 later 之间不得直接起跑');
    } else {
      assert.ok(launchAt > laterAt, '_launch 必须包在 later 回调里，不能与横幅同 tick');
      const beforeLater = body.slice(0, laterAt);
      assert.ok(!beforeLater.includes('this._launch([f])'), 'markPublic 与 later 之间不得已经起跑');
    }
  });

  test('延后回调里有相位与销毁守卫（否则会把已结束的联防重新拉起来）', () => {
    assert.ok(
      /if \(this\.phase !== PHASE\.UNITE \|\| this\.disposed\) return;/.test(unite),
      'later 回调必须检查相位与 disposed',
    );
  });

  test('viewers 的 watchers 在横幅时就登记好，不跟着起跑延后', () => {
    // 谁在看联防是公开信息（暂停 / 观战切换都要立刻生效），不该等战场起来。
    const startAt = unite.indexOf('_startUniteClient(plan) {');
    const endAt = unite.indexOf('_finishUniteClient()');
    const body = unite.slice(startAt, endAt);
    const watchAt = body.indexOf("this.watchers.set(ps.playerId, 'u')");
    const laterAt = body.indexOf('this.later(UNITE_BANNER_LEAD_MS');
    assert.ok(watchAt > 0, 'watchers 必须被登记');
    assert.ok(watchAt < laterAt, 'watchers 必须在 later 之前登记');
  });

  test('横幅时长常量来自实测，不是随手拍的整数', () => {
    assert.ok(/export const UNITE_BANNER_LEAD_MS = 3000 \+ 120;/.test(common),
      'UNITE_BANNER_LEAD_MS 必须写明 3000（help_battle_dialog 关键帧上界）+ 余量');
    // 不许被 scaled() 包住：横幅是客户端真实时间，不吃 gameSpeed
    assert.ok(!/this\.scaled\(UNITE_BANNER_LEAD_MS\)/.test(unite), '横幅时长不得过 scaled()');
  });

  test('反例守卫：_finishUniteClient 不得在延后窗口里读上一场的 field', () => {
    assert.ok(
      /if \(!f \|\| f\.kind !== 'unite'\) return;/.test(unite),
      '_finishUniteClient 必须挡掉「联防 field 还不存在」的情形',
    );
  });
});
