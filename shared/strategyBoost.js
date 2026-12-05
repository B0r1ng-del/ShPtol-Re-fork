// i18n-ignore-file
import { regulationStrategyReplacementScope } from './regulationStrategyReplacementScope20261110.js';
import {contractPoints,crisisActive} from './contracts.js';
export const STRATEGY_BOOST_SCORE = 20;
export const strategyBoostEnabled = (ids,difficulty,players=20) => crisisActive(ids,difficulty) && contractPoints(ids,difficulty,players)>=STRATEGY_BOOST_SCORE;
// structuredClone is a browser and Node (>=17) global, but jsconfig.json sets lib: ["ES2022"], which has no
// declaration for it, so a bare call is TS2304. Going through globalThis keeps the runtime call unchanged.
const clone = (value) => /** @type {any} */ (globalThis).structuredClone(value);
const cache=new WeakMap();   // record -> Map(score -> view)：同一个 (record, score) 复用同一对象（identity 契约）
const cacheAt=(rec,score)=>{let m=cache.get(rec);if(!m){m=new Map();cache.set(rec,m);}return m;};
const HP={band_bldsk:26,band_amiya:28,band_sarkazb:40,band_orchid:30,band_justin:23,band_pepe:24,band_mberry:30,band_cathy:28,band_chen:26,band_lisa:24,band_vodfox:26,band_mlyss:23};
const DESCS={
 band_bldsk:'【重点监护】开始作战时，使场上每个不同等阶的1个随机我方干员的所属盟约层数+3。',
 band_amiya:'【众志合一】场上存在3、4或5种以上激活盟约时，所有干员攻击力+20/30/40%，生命值+25/35/50%；并获得一名可升变的阿米娅（术士）。其他玩家获得削弱版（攻击力与生命值+5/10/15%）。',
 band_duyaoy:'【广交豪杰】每回合前3次主动刷新为特殊刷新：优先刷新出1名【炎】干员。',
 band_sarkazb:'【坚不可摧】初始目标生命值为40点。',
 band_orchid:'【猎头顾问】每次主动刷新必定刷新2名同名干员，并冻结其中1名；第10回合获得1个寻呼模块。',
 band_ermengard:'【命结之秘】每场战斗前3个被击倒的干员立即复活。',
 band_lmlee:'【得闲饮茶】第1、2回合资金暂存至第3回合发放；第3回合获得二、三、四阶随机干员各1名。',
 band_kirara:'【通关奖励】每使用19资金，获得1名不高于当前调度中心等级的随机干员。',
 band_pepe:'【博学多通】升级调度中心至2、4、6级后获得1次特殊刷新，优先出现【萨尔贡】干员；该次刷出的【萨尔贡】干员购买费用−1。',
 band_harold:'【人才盲盒】从第3回合开始，每2回合获得1名【维多利亚】干员。',
 band_paganini:'【定制铳械】累计花费55资金后，获得1名5阶及以上随机精锐【拉特兰】干员。',
 band_clementia:'【崇高牺牲】【阿戈尔】干员被击倒时和复活后，各提供等同于其等阶的【阿戈尔】盟约层数。',
 band_emperor:'【加急调派】我方干员每次部署后，再部署时间减少50%；部署所需费用减少30%。',
 band_mberry:'【药枚实验】战斗开始时，最右边的所有我方单位每次攻击有28%概率获得1层护盾（最多1层）。',
 band_humus:'【回收利用】地面干员技能结束时，使周围四格随机1名干员获得4点技力。',
 band_quintus:'【不稳定要素】第3回合获得1件突变细胞。',
 band_yu:'【文火慢炖】第8回合开始时，若仅激活1个盟约，使其增加40层；否则使所有已激活盟约各增加15层。',
 band_malkie:'【商业包装】初始获得普通商业包装方案；每回合默认商店首格干员的最终购买费用为1资金，刷新不再触发。',
 band_qalaisa:'【食腐之蝶】我方干员被击倒时，场上剩余我方单位攻击力+25%，最多10层（250%），持续至其被击倒或战斗结束。',
 band_pith:'【优等生】第1回合获得属于调和盟约的特殊辅助预备干员；调度中心升至4级后，使最初获得且仍持有的该干员变为精锐。调和不占合约的同时激活盟约名额。',
 band_dusk:'【墨色真颜】场上同名干员攻击力+35%；第1回合获得画卷。',
 band_cannot:'【利滚利】剩余资金可以继承，剩余至少4资金时，每回合额外获得1资金。',
 band_ducklord:'【神秘顾客】从第5回合起仅自己遭遇的部分敌人可替换为鸭爵、高普尼克、流泪小子、圆仔；队友从第6回合起生效。击倒者获得1资金，包含联防。',
 band_ioleta:'【统御号令】战斗开始时，场上每有1名精锐干员，精锐干员生命值+20%、攻击力+15%。',
 band_jesica:'【集结指示】第4、7、10、13回合各获得1个寻呼模块。',
 band_mlyss:'【至纯凝结】第1回合获得1个进阶博士投影；调度中心升至5级后，额外获得1个普通博士投影。',
 band_makiri:'【九流之缘】偶数回合进入休整期时，随机免费获得调度中心的1名干员；每逢4的倍数回合额外获得1名。',
 band_fang:'【协力共进】第8、10、12、14回合各获得1个信标，原干员下回合发送给指定存活队友。',
 band_mlynar:'【业务指标】每购买1名【卡西米尔】干员，下回合开始时资金+2，每回合至多3资金。',
 band_chiave:'【团伙行动】主动刷新5次调度中心后，获得1名不高于调度中心等级的【叙拉古】干员，每回合至多2名。',
 band_narant:'【见者有份】偶数回合进入休整期时，特殊刷新3件装备，免费选择1件；原萨尔贡六人效果替换机制保留。',
 band_tulip:'【人才荟萃】每次升级调度中心，随机获得1名原型协防干员；累计每升级2次，随机使1名在场普通原型协防干员变为精锐。协防干员盟约不占合约的同时激活盟约名额。',
};
const numeric={
 band_bldsk:{layer:3},band_amiya:{max_hp_1:.25,max_hp_2:.35,max_hp_3:.5},band_duyaoy:{refresh_limit:3},
 band_kirara:{coin_cnt:18},band_harold:{round:3},band_paganini:{min_tier:5},
 band_mberry:{prob:.28},band_humus:{sp:4},band_yu:{count1:40,count2:15},
 band_qalaisa:{atk:.25},band_dusk:{atk:.35},band_cannot:{capital:4},band_ioleta:{atk_per_cnt:.15,max_hp_per_cnt:.2},
 band_makiri:{count:1},band_mlynar:{count:2,max_count:3},band_chiave:{refresh_count:5},band_narant:{refresh_cnt:3},
};
const gift=(round,chess)=>({key:'preparation_start_gain_chess_from_round',bb:{round,count:1},bbStr:{chess}});
const special=key=>({key,bb:{},bbStr:{}});
const activeSources = {
 band_dusk: ['band_copy', 'aceffect_band_96'],
 band_mlyss: ['band_upgrade', 'aceffect_band_99'],
};
/*
 * 合约分档加强（2026-11-15 用户清单）：加强应当按**当前危机合约分数**逐档叠加，而不是只给 20 分那一档。
 *
 * 每档 { score, hp?, num? }：分数 >= score 即生效；同名数值取**最高已达成档**（覆盖语义），
 * desc 只交代与上一档的差异，展示时按档累加。没有登记档位的策略沿用上面 HP/DESCS/numeric 的单档行为，
 * 因此 `boostedStrategy(record, true)` 与新增的 `boostedStrategyAtScore(record, 20)` 结果一致（旧测试不变）。
 */
/*
 * 2026-11-15：早期这些策略是按「旧名」登记的（band_nymph / band_mberry / band_notaria / band_pith），
 * 而规程数据里的 bandId 是 band_regulation_*，于是查表永远 miss —— 界面就显示
 * 「此策略没有额外的合约加强」。这里做一层别名解析。
 */
const BOOST_ALIAS = {
  band_regulation_dance: 'band_nymph',
  band_regulation_jenga: 'band_notaria',
  band_regulation_breakaway: 'band_pith',
};
/** 查表用的键：优先真实 bandId，miss 时退回旧名。 */
function boostKey(bandId) {
  const alias = BOOST_ALIAS[bandId];
  if (!alias) return bandId;
  return BOOST_TIERS[alias] || DESCS[alias] || HP[alias] ? alias : bandId;
}

const BOOST_TIERS = {
  // Touch（band_amedic）：20 / 35 分只改 Touch 携带的盟约，不改初始生命值
  band_amedic: [{ score: 20 }, { score: 35 }],
  /* 阿米娅（band_amiya，2026-11-15）：20 分生命值 25/35/50% + 一名可升变阿米娅；50 分其他玩家削弱版；100 分升变给护盾。初始血量不变 25。 */
  band_amiya: [{ score: 20 }, { score: 50 }, { score: 100 }],
  // 华法琳：初始 24 → 20分 26（其余效果见 DESCS）
  band_bldsk: [{ score: 20, hp: 26 }, { score: 30, hp: 26 }, { score: 50, hp: 26 }, { score: 100, hp: 26 }],
  // 歌利亚：40 → 20分 45 → 30分 50
  band_sarkazb: [{ score: 20, hp: 45 }, { score: 30, hp: 50 }, { score: 50, hp: 50 }, { score: 100, hp: 50 }],
  // 梓兰：30 → 20分 30 → 30分 32
  band_orchid: [{ score: 20, hp: 30 }, { score: 30, hp: 32 }, { score: 50, hp: 32 }, { score: 100, hp: 32 }],
  // 小贾斯汀：23 → 30分 25
  band_justin: [{ score: 20, hp: 23 }, { score: 30, hp: 25 }, { score: 50, hp: 25 }, { score: 100, hp: 25 }],
  // 老鲤：27 → 30分 28
  band_lmlee: [{ score: 20, hp: 27 }, { score: 30, hp: 28 }, { score: 50, hp: 28 }, { score: 100, hp: 28 }],
  // 风丸：25 → 30分 27
  band_vodfox: [{ score: 20, hp: 26 }, { score: 30, hp: 27 }, { score: 50, hp: 27 }, { score: 100, hp: 27 }],
  // 风丸（band_regulation_transfer）：25 → 30分 27
  band_regulation_transfer: [{ score: 20, hp: 25 }, { score: 30, hp: 27 }, { score: 50, hp: 27 }, { score: 100, hp: 27 }],
  // 绮良：26 → 30分 27
  band_kirara: [{ score: 20, hp: 26 }, { score: 30, hp: 27 }, { score: 50, hp: 27 }, { score: 100, hp: 27 }],
  // 妮芙：28 → 30分 29
  /* 妮芙：20 分初始使用次数 2（第 4/8/12 回合升级 +3/4/5）；30 分 29 血；60 分改为第 3/6/9/10 回合升级 */
  band_nymph: [
    { score: 20, hp: 28, uses: 2, upgradeRounds: [4, 8, 12], upgradeGain: [3, 4, 5] },
    { score: 30, hp: 29, uses: 2, upgradeRounds: [4, 8, 12], upgradeGain: [3, 4, 5] },
    { score: 60, hp: 29, uses: 2, upgradeRounds: [3, 6, 9, 10], upgradeGain: [3, 4, 5] },
  ],
  // 但书：26 → 30分 27
  band_notaria: [{ score: 20, hp: 26 }, { score: 30, hp: 27 }, { score: 50, hp: 27 }, { score: 100, hp: 27 }],
  // 大嘴莫布：26 → 20分 28 → 60分 31
  /* 桑葚（band_mberry）：20 分 28 → 30 分 30（55 两层护盾 / 70 触发率 30% 见描述表） */
  band_mberry: [{ score: 20, hp: 28 }, { score: 30, hp: 30 }, { score: 55, hp: 30 }, { score: 70, hp: 30 }],
  /* 大嘴莫布（band_regulation_evolve）：20 分 28 → 60 分 31；30 分消耗 0 */
  band_regulation_evolve: [{ score: 20, hp: 28 }, { score: 30, hp: 28, cost: 0 }, { score: 60, hp: 31 }],
  // 桑葚：26 → 20分 28 → 30分 30
  band_mberry2: [{ score: 20, hp: 28 }, { score: 30, hp: 30 }, { score: 50, hp: 30 }, { score: 100, hp: 30 }],
  // 昆图斯：27 → 45分 27（仅道具），此处只登记血量不变
 
  // 余：20 分不变（基础 27）；30 分 → 29（100 分不再额外登记，保持 29）
  band_yu: [{ score: 30, hp: 29 }, { score: 50, hp: 29 }],
  // 杜宾：26 → 20分 26
 
  // 森蚺：27 → 20分 30
  // 百炼嘉维尔（band_regulation_survive）：27 → 20 分 28
  band_regulation_survive: [{ score: 20, hp: 28 }, { score: 30, hp: 28 }, { score: 50, hp: 28 }, { score: 100, hp: 28 }],
  // 森蚺（band_regulation_mech）：29 → 20 分 30
  band_regulation_mech: [{ score: 20, hp: 30 }, { score: 55, hp: 30 }, { score: 80, hp: 30 }, { score: 100, hp: 30 }],
  // 马克维茨：27 → 30分 29
  band_malkie: [{ score: 30, hp: 29 }, { score: 55, hp: 29 }],
  // 寻宝人：23 → 40分 25
  // 寻宝人（band_treasure）：基础 22（20 分不变）→ 40 分 25
  // 但书（band_regulation_jenga）：26 → 30 分 27
  band_regulation_jenga: [{ score: 30, hp: 27 }, { score: 50, hp: 27 }, { score: 100, hp: 27 }],
  // 天空盒（band_regulation_price）：28 → 20 分 29
  band_regulation_price: [{ score: 20, hp: 29 }, { score: 30, hp: 29 }, { score: 50, hp: 29 }, { score: 100, hp: 29 }],
  band_treasure: [{ score: 40, hp: 25 }],
  // 卡莱莎：26 → 30分 27
  band_qalaisa: [{ score: 30, hp: 27 }, { score: 55, hp: 27 }, { score: 100, hp: 27 }],
  // 陈：26 → 30分 27
  // 变形者集群：20 分不变（29 血）；40 分节奏 5→4；60 分第 10 回合提前到第 8 回合
  band_damaztic: [{ score: 40, hp: 29 }, { score: 60, hp: 29 }],
  band_chen: [{ score: 20, hp: 26 }, { score: 30, hp: 27 }, { score: 50, hp: 27 }, { score: 80, hp: 27 }],
  // Misery：生命 27 不变（30 分起只改效果，不改血）
  band_regulation_breakaway: [{ score: 30, hp: 27 }, { score: 50, hp: 27 }, { score: 80, hp: 27 }],
  // Pith（真名 band_pith）：26 → 30 分 26
  band_pith: [{ score: 30, hp: 25 }, { score: 45, hp: 25 }],
  // 夕：26 → 30分 26
  band_dusk: [{ score: 30, hp: 28 }],
  // 鸭爵：35 → 60分 38
  band_ducklord: [{ score: 60, hp: 38 }],
  // 娜仁图亚：26
  band_ioleta: [{ score: 20, hp: 26 }, { score: 30, hp: 26 }, { score: 50, hp: 26 }, { score: 100, hp: 26 }],
  // 百炼嘉维尔：27 → 20分 28
  band_ermengard: [{ score: 20, hp: 28 }, { score: 30, hp: 28 }, { score: 50, hp: 28 }, { score: 100, hp: 28 }],
  // 凯瑟琳：26 → 20分 28
  // 杜宾：20 分不变（基础 30）；40 分每回合一个；60 分加护盾（生命始终 30）
  band_doberm: [{ score: 40, hp: 30 }, { score: 60, hp: 30 }],
  band_cathy: [{ score: 20, hp: 28 }, { score: 30, hp: 28 }, { score: 50, hp: 28 }, { score: 100, hp: 28 }],
};

/** 某策略在指定合约分数下最该显示的档位（分数不足 20 返回 null）。 */
export function boostTierAtScore(bandId, score) {
  // 先按真实 bandId 找，再退回别名（Misery 的旧名 band_pith 与真正的 Pith 撞车）
  const tiers = BOOST_TIERS[bandId] ?? BOOST_TIERS[boostKey(bandId)];
  if (!Array.isArray(tiers)) return null;
  let hit = null;
  for (const t of tiers) if (Number.isFinite(t.score) && score >= t.score) hit = t;
  return hit;
}

/**
 * 按**当前合约分数**给出加强后的策略视图（逐档叠加）。
 * 没登记分档的策略退化成旧的单档行为（score >= 20 即视为开启），保证与既有测试一致。
 */
/*
 * 分档文案（2026-11-15 起，2026-11-16 按用户要求统一改精简）：
 *   **只写这一档多出来/改掉的东西**（增量），机制本身写在策略自己的介绍 `descPrts` 里
 *   （sweep 报告就显示在那一段）。规则：
 *     · 不以「【效果名】」开头 —— 界面自己加【效果名】:，档位就在该策略介绍下面
 *     · 不写「同上」
 *     · 初始生命值的变化由界面的「初始生命值变为N」单独一行给（BOOST_TIERS 的 hp），这里不重复
 *     · 术语统一：治疗量 / 恢复生命值 / 已阵亡 / 已激活盟约 / 层数 / 临时护盾 / 调度中心
 *   没有 text 的档（{ score: N }）表示这一档只有生命值变化。
 */
const TIER_DESCS = {
  // Touch（band_amedic，2026-11-18 用户最终口径，不含精锐）：20 分两名地图干员都带【协防】，35 分 Touch 带【聚合】，40 分两名都带【聚合】
  band_amedic: [
    { score: 20, text: '场上出现的<Touch>与<预备干员-医疗>携带【协防干员】盟约' },
    { score: 35, text: '场上出现的<Touch>同时携带【聚合】盟约' },
    { score: 40, text: '场上出现的<Touch>与<预备干员-医疗>同时携带【聚合】盟约' },
  ],
  // 阿米娅（2026-11-16 原始效果）：20 分生命上限 25/35/50 + 可升变术士阿米娅；50 分队友削弱版；100 分升变给护盾
  band_amiya: [
    { score: 20, text: '生命上限加成提升为25%/35%/50%（攻击力不变），并获得1名可升变的术士阿米娅' },
    { score: 50, text: '其他玩家也获得此效果：攻击力与生命值上限提升5%/10%/15%' },
    { score: 100, text: '每升变1次获得1点临时护盾' },
  ],
  // 华法琳：20 分额外临时护盾；30 分治疗量与层数上调；50 分漏怪时治疗量上调；100 分护盾 3
  band_bldsk: [
    { score: 20, text: '治疗成功后，额外为目标附予2点临时护盾（仅本回合有效，优先代替生命值被扣除）' },
    { score: 30, text: '治疗量提升至3点，成功治疗时的相同盟约层数加成提升至+2' },
    { score: 50, text: '目标该回合漏怪扣血时，治疗量改为2点' },
    { score: 100, text: '临时护盾提升至3点' },
  ],
  // 桑葚（band_mberry）：20 分生命 28（基础值）、30 分 30；55 分护盾 1 → 2 层；70 分概率 28% → 30%
  band_mberry: [
    { score: 20 },
    { score: 30 },
    { score: 55, text: '护盾上限由1层变为2层' },
    { score: 70, text: '触发概率由28%提升为30%' },
  ],
  // 大嘴莫布（band_regulation_evolve）：20 分生命 28；30 分技能消耗 1 → 0；60 分生命 31
  band_regulation_evolve: [
    { score: 20 },
    { score: 30, text: '技能消耗由1点资金变为0' },
    { score: 60 },
  ],
  // 妮芙（band_regulation_dance）：20 分次数 2 且第 4/8/12 回合升级成 3/4/5；
  // 30 分生命 29（只有血）；60 分升级回合改成第 3/6/9/10 回合（次数仍 3/4/5）
  band_regulation_dance: [
    { score: 20, text: '初始使用次数变为2次；第4、8、12回合升级后依次为3/4/5次' },
    { score: 30 },
    { score: 60, text: '升级回合改为第3、6、9、10回合（次数仍为3/4/5）' },
  ],
  // 变形者集群（band_damaztic）：基础 5/10/13；40 分改为 4/8/13/15；60 分改为 4/8/10/13/15
  band_damaztic: [
    { score: 40, text: '获得回合改为第4、8、13、15回合' },
    { score: 60, text: '获得回合改为第4、8、10、13、15回合' },
  ],
  // 歌利亚：20/30 分只加血；50 分每 2 回合一层护盾；100 分每回合一层
  band_sarkazb: [
    { score: 20 },
    { score: 30 },
    { score: 50, text: '每2回合获得1层临时生命值护盾' },
    { score: 100, text: '护盾改为每回合1层' },
  ],
  // 梓兰：20 分寻呼模块提前到 7/10 回合 + 13 回合信标；30 分只加血；50 分同名干员 −1；100 分 5% 权重
  band_orchid: [
    { score: 20, text: '寻呼模块改为第7、10回合各1个；第13回合再获得1个信标' },
    { score: 30 },
    { score: 50, text: '特殊刷新出的2名同名干员价格−1（最低0）' },
    { score: 100, text: '特殊刷新有5%概率优先刷新已激活盟约内的干员' },
  ],
  // 杰西卡：20 分额外第 1、15 回合各 1 个寻呼模块（基础 4/7/10/13 不变）
  band_jesica: [
    { score: 20, text: '额外在第1、15回合各获得1个寻呼模块' },
  ],
  // 芬：20 分额外第 6、16 回合各 1 个信标（基础 8/10/12/14 不变）
  band_fang: [
    { score: 20, text: '额外在第6、16回合各获得1个信标' },
  ],
  // 小贾斯汀：20 分 1~8 资金；30 分只加血；50 分低额补 1；100 分储蓄罐档期
  band_justin: [
    { score: 20, text: '获得资金改为1~8点' },
    { score: 30 },
    { score: 50, text: '获得资金少于4点时再+1点（不计入冷却）' },
    { score: 100, text: '第1、5、10、13回合各获得1个骑士储蓄罐' },
  ],
  // 埃芒加德：20 分只加血；30 分前 4 个；50 分不屈 +3；100 分前 5 个
  band_ermengard: [
    { score: 20 },
    { score: 30, text: '复活名额改为最先被击倒的4个干员' },
    { score: 50, text: '每次因策略复活时，【不屈】层数+3' },
    { score: 100, text: '复活名额改为最先被击倒的5个干员' },
  ],
  // 老鲤：20 分额外 3 阶干员；30 分只加血；50 分再 +1 个 5 阶；100 分资金顺延 + 商店 2 级
  band_lmlee: [
    { score: 20, text: '第3回合额外获得1名3阶随机干员' },
    { score: 30 },
    { score: 50, text: '第6回合再额外获得1名5阶随机干员' },
    { score: 100, text: '资金顺延至第4回合发放，开局调度中心即为2级' },
  ],
  // 风丸：20 分每回合 3 次；30 分只加血；50 分可用于整备区
  band_regulation_transfer: [
    { score: 20, text: '每回合可用次数改为3次' },
    { score: 30 },
    { score: 50, text: '可对整备区的干员使用' },
  ],
  // 绮良：20 分 19 资金；30 分 18 资金；65 分额外一名低 1 阶
  band_kirara: [
    { score: 20, text: '每消耗19点资金获得1名干员' },
    { score: 30, text: '每消耗18点资金获得1名干员' },
    { score: 65, text: '额外再获得1名比它低1阶的随机干员' },
  ],
  // 大帝：20 分起部署费用 −30%（不变）；40 分 −50%；65 分 −80%
  band_emperor: [
    { score: 20, text: '部署所需费用−30%（其余不变）' },
    { score: 40, text: '部署所需费用改为−50%' },
    { score: 65, text: '部署所需费用改为−80%' },
  ],
  // 休谟斯：40 分场上任意一名；60 分两名；80 分技力 +1
  band_humus: [
    { score: 20 },
    { score: 40, text: '判定目标改为场上任意1名干员' },
    { score: 60, text: '判定目标改为场上随机2名干员' },
    { score: 80, text: '获得的技力由4点提升为5点' },
  ],
  // 昆图斯：基础第 3 回合；20 分提前到第 2；45 分提前到第 1；65 分第 8 回合再额外 1 件
  band_quintus: [
    { score: 20, text: '获得回合由第3回合提前到第2回合' },
    { score: 45, text: '获得回合提前到第1回合' },
    { score: 65, text: '第8回合再额外获得1件「突变细胞」' },
  ],
  // 余：30 分只加血；50 分改第 6/10 回合
  band_yu: [
    { score: 20 },
    { score: 30 },
    { score: 50, text: '触发回合改为第6、第10回合各一次' },
  ],
  // 杜宾：40 分每回合一个；60 分使用后给下场加敌人的玩家 1 层护盾
  band_doberm: [
    { score: 20 },
    { score: 40, text: '改为每回合获得1个' },
    { score: 60, text: '使用教鞭后，为下一场添加额外敌人的玩家获得1层临时护盾' },
  ],
  // 凯瑟琳：30 分改 4 选 1；50 分剩下一件进商店 −1
  band_cathy: [
    { score: 20 },
    { score: 30, text: '刷新选择装备时改为4选1' },
    { score: 50, text: '其余三件中随机1件出现在商店，价格−1' },
  ],
  // 森蚺：20 分只加血；55 分第 10 回合额外铁皮；80 分已有铁皮随机一个变精锐
  band_regulation_mech: [
    { score: 20 },
    { score: 55, text: '第10回合额外获得1个「暴躁铁皮」' },
    { score: 80, text: '已有的「暴躁铁皮」随机1个转为精锐' },
  ],
  // 马克维茨：30 分只加血；55 分方案改精锐
  band_malkie: [
    { score: 20 },
    { score: 30 },
    { score: 55, text: '初始获得的商业包装方案改为精锐版' },
  ],
  // 寻宝人：20 分冷却 2 回合；40 分只加血
  band_treasure: [
    { score: 20, text: '技能冷却改为2回合' },
    { score: 40 },
  ],
  // 卡莱莎：30 分只加血；55 / 100 分上限上调
  band_qalaisa: [
    { score: 30 },
    { score: 55, text: '攻击力加成上限由250%提升为300%' },
    { score: 100, text: '攻击力加成上限再提升为350%' },
  ],
  // 陈：20 分精锐 +18%/18；30 分只加血；50 分精锐 +20% 攻击；80 分其他玩家 +2%/1
  band_chen: [
    { score: 20, text: '精锐干员额外获得攻击力+18%、攻击速度+18' },
    { score: 30 },
    { score: 50, text: '精锐干员的额外攻击力提升为+20%' },
    { score: 80, text: '其他玩家的精锐干员额外获得攻击力+2%、攻击速度+1' },
  ],
  // Misery：30 分多一次复活；50 分每回合两次；80 分首次受伤不击倒（生命 27 不变）
  band_regulation_breakaway: [
    { score: 30, text: '召唤出的预备干员额外获得1次复活' },
    { score: 50, text: '每回合可拖拽使用2次' },
    { score: 80, text: '首次受到伤害时不会被击倒' },
  ],
  // Pith：30 分只加血；45 分特殊干员变 Pith
  band_pith: [
    { score: 30 },
    { score: 45, text: '获得的特殊干员变为Pith（属调和盟约），调度中心升至4级后转为精锐' },
  ],
  // 夕：基础=墨色真颜+画卷；30 分额外获得主动技能「幻画为真」
  band_dusk: [
    { score: 30, text: '额外获得技能【幻画为真】：拖拽使用（消耗0）选择1名我方干员，获得他的复制体（包括精锐状态和携带的装备），每场模拟限1次' },
  ],
  // 坎诺特：50 分独特收藏品
  band_cannot: [
    { score: 20 },
    { score: 50, text: '继承资金累计到22时刷出3件5~6阶装备，免费选择1件（仅一次）' },
  ],
  // 苏苏洛：45 分多触发一次
  band_regulation_prepfin: [
    { score: 45, text: '额外触发次数由1次改为2次' },
  ],
  // 鸭爵：60 分「失去双亲者」+ 加血
  band_ducklord: [
    { score: 60, text: '队友漏掉鸭爵、高普尼克、流泪小子、圆仔而扣的生命值转嫁给你' },
  ],
  // 天空盒：20 分只加血；30 分打折后可再用；50 分 0 价时其余干员 −1；100 分 −2
  band_regulation_price: [
    { score: 20 },
    { score: 30, text: '因策略折扣买下装备后，可再用1次该技能' },
    { score: 50, text: '0价买下装备时，本商店其余干员价格−1' },
    { score: 100, text: '装备价格−1改为−2' },
  ],
  // 百炼嘉维尔：20 分只加血；30 分复活 3 次；50 分复活后加成；100 分可再选一名
  band_regulation_survive: [
    { score: 20 },
    { score: 30, text: '额外复活次数由2次改为3次' },
    { score: 50, text: '该干员每次复活后获得+5%攻击力与攻击速度' },
    { score: 100, text: '可指定两名干员' },
  ],
};

/** 该策略在该分数下应显示的整段文案（没有分档文案时返回 null）。 */
export function boostTierText(bandId, score) {
  // 先按真实 bandId 找（Misery 的别名 band_pith 会和真正的 Pith 撞车），找不到再走别名
  const list = TIER_DESCS[bandId] || TIER_DESCS[boostKey(bandId)];
  if (!Array.isArray(list)) return null;
  let hit = null;
  for (const t of list) if (Number.isFinite(t.score) && score >= t.score) hit = t;
  return hit ? hit.text : null;
}

/**
 * 当前分数下**已达成各档的增量文案**（按分数升序用换行连接）。
 * 用于「合约加强（当前 N 分）」那块：只写已经生效的档，不预告更高档。
 *   · 该策略没有分档（只有一段 DESCS）→ null（调用方退回整段描述）
 *   · 有分档但没有一档有文案（只改生命值）→ ''（调用方只显示生命值行）
 * @param {string} bandId
 * @param {number} score
 * @returns {string|null}
 */
export function boostTierTextAtScore(bandId, score) {
  const rows = boostTierList(bandId);
  if (!rows.length) return null;
  const s = Number.isFinite(score) ? score : STRATEGY_BOOST_SCORE;
  return rows
    .filter((r) => Number.isFinite(r.score) && s >= r.score && r.text)
    .map((r) => String(r.text).trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * 一个策略的**分档列表**（展示用，2026-11-16 用户要求：sweep 报告里写明「合约分到达 N 分后该策略获得加强，效果：…」）。
 *
 * 只列**真正有逐档内容**的分数：`TIER_DESCS` 的逐档文案，或 `BOOST_TIERS` 里确实改了的初始生命值。
 * 2026-11-16 用户要求「把策略里这段描述去掉」后：只有一段整篇 `DESCS` 的策略（例如阿米娅）
 * 不再折算成一条 20 分档 —— 那等于把删掉的整段描述又贴回来，所以返回 []（界面不显示这一块）。
 * @returns {{score:number, hp:number|null, text:string|null}[]} 按分数升序
 */
export function boostTierList(bandId) {
  const key = boostKey(bandId);
  const descs = TIER_DESCS[bandId] || TIER_DESCS[key];
  const tiers = BOOST_TIERS[bandId] || BOOST_TIERS[key];
  const scores = new Set();
  if (Array.isArray(descs)) for (const t of descs) if (Number.isFinite(t.score) && t.score >= STRATEGY_BOOST_SCORE && (t.text || Number.isFinite(t.hp))) scores.add(t.score);
  if (Array.isArray(tiers)) for (const t of tiers) if (Number.isFinite(t.score) && t.score >= STRATEGY_BOOST_SCORE && Number.isFinite(t.hp)) scores.add(t.score);
  if (!scores.size) return [];
  const hpAt = (score) => {
    if (!Array.isArray(tiers)) return null;
    let hit = null;
    for (const t of tiers) if (Number.isFinite(t.score) && score >= t.score) hit = t;
    return hit && Number.isFinite(hit.hp) ? hit.hp : null;
  };
  return [...scores].sort((a, b) => a - b).map((score) => ({
    score,
    hp: hpAt(score),
    text: (Array.isArray(descs) ? descs.filter((t) => Number.isFinite(t.score) && score === t.score)[0]?.text : null) ?? null,
  }));
}

export function boostedStrategyAtScore(record, score) {
  if (!record) return record;
  const id = record.bandId;
  const tier = boostTierAtScore(id, score);
  // 没登记分档的策略沿用旧的单档行为：达到 20 分门槛即生效。
  // （2026-11-16：这里也要把 score 传下去 —— 否则 TIER_DESCS 有档、BOOST_TIERS 没登记的策略
  //  永远按 20 分算，休谟斯 40/60/80、埃芒加德 50 这些「只改参数」的档就永远不生效。
  //  同理，这类策略的**分档文案**也要在这里贴上去，不然界面永远显示 20 分那一段。）
  if (!tier) {
    const base = boostedStrategy(record, score >= STRATEGY_BOOST_SCORE, score);
    const text = score >= STRATEGY_BOOST_SCORE ? boostTierText(id, score) : null;
    if (!text || !base || base === record) return base;
    return { ...base, contractBoostScore: score, desc: text, descRaw: text, descPrts: text };
  }
  const base = boostedStrategy(record, true, score);
  if (!base || base === record || !Number.isFinite(tier.hp)) return base;
  const view = { ...base, contractBoostScore: score };
  if (Number.isFinite(tier.hp) && view.totalHp !== tier.hp) view.totalHp = tier.hp;
  const text = boostTierText(id, score);
  if (text) view.desc = view.descRaw = view.descPrts = text;
  return view;
}
/** Only the verified current-season variants inherit their previous contract upgrades. */
export function regulationActiveKeepsBoost(record) {
 if (!record?.regulationCatalog20261110 || record.regulationActive20261110 !== true || !Object.hasOwn(activeSources, record.bandId)) return false;
 const [bandId, effectId] = activeSources[record.bandId];
 return record.regulationSource?.nativeBandId === bandId && record.regulationSource?.nativeEffectId === effectId;
}
/** Immutable view. Original records remain exact below the threshold and in ordinary matches. */
export function boostedStrategy(record,enabled,score=STRATEGY_BOOST_SCORE){
 const sc = Number.isFinite(score) ? score : STRATEGY_BOOST_SCORE;
 if (record?.regulationOrdinaryPagerText && !enabled) return { ...record, ...record.regulationOrdinaryPagerText };
 if (regulationStrategyReplacementScope(record?.bandId, record)?.canonicalBandId === 'band_narant') return record;
 /*
  * 夕（band_dusk）：清单要求它的加强档从 20 分**推迟到 30 分**（「合约加强20分变为30分 其余不变」）。
  * 因此在 20~29 分区间直接返回原始记录，连描述也不加。
  */
 if(record?.bandId==='band_dusk'&&sc<30)return record;
 if(!record||!enabled||(!DESCS[boostKey(record.bandId)]&&!HP[boostKey(record.bandId)]&&!BOOST_TIERS[boostKey(record.bandId)]))return record;
 const memo=cacheAt(record,sc);
 if(memo.has(sc))return memo.get(sc);
 const b=clone(record),id=b.bandId,key=boostKey(id);b.contractBoosted=true;
 /*
  * 2026-11-16 用户给的原始效果：小贾斯汀的合约加强是**在「私募基金」这条主动技能上叠加**
  * （20 分 1~8、50 分低额 +1、100 分才给储蓄罐），所以不再像 2026-11-15 那样整份换成
  * `regulationLegacyContract`（那份会把主动技能关掉、还带一套旧的储蓄罐发放表）。
  */
 if(HP[key]!=null)b.totalHp=HP[key];
 /* 分档（2026-11-15）：BOOST_TIERS 里登记了更高档位时，取「当前分数已达成的最高档」的值。 */
 {const tier=boostTierAtScore(id,sc);if(tier&&Number.isFinite(tier.hp))b.totalHp=tier.hp;}
 if(regulationActiveKeepsBoost(b)){
  const boost = DESCS[key];
  b.descRaw = [b.descRaw ?? b.desc, boost].filter(Boolean).join('\n');
  b.desc = [b.desc, boost].filter(Boolean).join('\n');
  if (boost) b.descPrts = [b.descPrts || b.desc, boost].filter(Boolean).join('\n');
  // 夕：画卷/同名加攻已经写在策略基础 buffs 里，加强档不再重复注入（避免叠两份）
  if(id==='band_mlyss')b.buffs.push(gift(1,'chess_item_5_06_e_b'));
 }else if(DESCS[key]){
  /*
   * 2026-11-16 用户反馈：阿米娅 24 分时，描述里把 50 分档（「其他玩家获得削弱版…」）也写了出来。
   * 有逐档文案（TIER_DESCS）的策略，整段描述不再被 DESCS 顶掉：基础机制留在 descPrts，
   * 已达成档位的增量由 StrategyBoostInfo 按当前分数单独显示；只有「一整段描述」型策略才整段替换。
   */
  if(!Array.isArray(TIER_DESCS[key])){b.desc=b.descRaw=DESCS[key];b.descPrts=DESCS[key];}
 }
 /*
  * 余 50 分：文火慢炖触发回合 8 → 第 6、第 10 回合（2026-11-15 清单）。
  * 战斗侧 `round_start_bond_check_gain_layer` 认 `rounds` 列表。
  */
 if(key==='band_yu'&&sc>=50){for(const buff of b.buffs||[]){if(buff&&buff.bb){buff.bb.rounds=[6,10];}}}
 /*
  * 逐档数值覆盖（2026-11-15 清单）：这些键运行时已经在读，只是之前不分档。
  *   桑葚 70 分：药枚实验触发概率 28% → 30%
  *   休谟斯 80 分：技力 4 → 5
  */
 if(key==='band_mberry'&&sc>=70){for(const buff of b.buffs||[]){if(buff?.bb)buff.bb.prob=0.30;}}
 if(numeric[id])for(const buff of b.buffs||[]){
  const values=numeric[id];
  for(const [key,value]of Object.entries(values))if(Object.hasOwn(buff.bb||{},key)||['refresh_limit','min_tier','any_bond','rounds'].includes(key)){buff.bb||={};buff.bb[key]=value;}
 }
 /*
  * 桑葚（band_mberry）70 分：药枚实验触发概率 28% → 30%（2026-11-15 清单）。
  * 休谟斯（band_humus）80 分：回收利用获得的技力 4 → 5。
  * 两者都是「同一数值换档」，直接覆盖 bb 里的对应字段。
  */
 /*
  * 绮良（band_kirara）分档（2026-11-15 清单）：每消费 20 资金获得 1 名随机干员
  *   20 分 → 19 资金一次；30 分 → 18 资金一次（65 分另有「额外再获得 1 名」，暂未接入）。
  */
 /*
  * 卡莱莎（band_qalaisa）分档（2026-11-15 清单）：叠加上限 250% → 55 分 300% → 100 分 350%。
  * 上限 = atk(每层) × max_stack_cnt(10 层)，所以直接换每层攻击加成。
  */
 /*
  * 杜宾（band_doberm）40 分：发放周期 每 2 回合 → **每回合**（2026-11-15 清单）。
  */
 /*
  * 马克维茨（band_malkie）55 分：初始获得的「商业包装方案」由普通换为**精锐**（2026-11-15 清单）。
  */
 /*
  * 变形者集群（band_damaztic）分档（2026-11-16 用户二次确认）：
  *   40 分 → 第 5 回合那件提前到第 4（4/10/15）
  *   60 分 → 基础 5/10/15 之外，第 8/16/24 回合各额外 1 个（共 6 件）
  */
 /*
  * 埃芒加德（band_ermengard）分档（2026-11-15 清单）：
  *   20 分不变（前 3 个），30 分 → 前 4 个，100 分 → 前 5 个。
  */
 if(id==='band_ermengard'){
  const n = sc>=100 ? 5 : sc>=30 ? 4 : 0;
  if(n)for(const p of b.buffs||[])if(p.bb&&Object.hasOwn(p.bb,'max_respawn_cnt'))p.bb.max_respawn_cnt=n;
  // 50 分（2026-11-16 清单）：每次因策略效果复活时【不屈】层数 +3
  if(sc>=50)for(const p of b.buffs||[])if(p.bb&&Object.hasOwn(p.bb,'max_respawn_cnt'))p.bb.revive_layer=3;
 }
 if(id==='band_damaztic'){
  const gifts=(b.buffs||[]).filter((p)=>p.key==='preparation_start_gain_chess_from_round');
  const first=gifts[0];
  // 基础 5/10/13；40 分改为 4/8/13/15；60 分改为 4/8/10/13/15（2026-11-17 用户修正）
  if(first){
   const rounds = sc>=60 ? [4,8,10,13,15] : sc>=40 ? [4,8,13,15] : [5,10,13];
   b.buffs=(b.buffs||[]).filter((p)=>p.key!=='preparation_start_gain_chess_from_round');
   for(const round of rounds)b.buffs.push({...first,bb:{...first.bb,round}});
  }
 }
 if(id==='band_malkie'&&sc>=55)for(const p of b.buffs||[])if(p.bbStr?.chess==='chess_item_5_07_e_a')p.bbStr.chess='chess_item_5_07_e_b';
 if(id==='band_doberm'&&sc>=40)for(const p of b.buffs||[])if(p.key==='preparation_start_gain_chess_every_n_round')p.bb.round=1;
 /*
  * 昆图斯（band_quintus）分档（2026-11-17 用户修正，全部在基础第 3 回合上改）：
  *   20 分 → 提前到第 2 回合
  *   45 分 → 提前到第 1 回合
  *   65 分 → 第 8 回合再额外获得 1 件
  */
 if(id==='band_quintus'){
  const src=(b.buffs||[]).find((p)=>p.key==='preparation_start_gain_chess_from_round');
  if(src&&sc>=20){
   src.bb={...src.bb,round: sc>=45 ? 1 : 2};
   if(sc>=65)b.buffs.push({...src,bb:{...src.bb,round:8}});
  }
 }
 // 夕：基础已有墨色真颜+画卷；30 分起额外获得主动技能「幻画为真」（复制1名干员，每场1次）
 if(id==='band_dusk'&&sc>=30&&!b.buffs.some((p)=>p.key==='skill_copy_char_with_equip')){
  b.buffs.push(special('skill_copy_char_with_equip'));
 }
 /*
  * 森蚺（band_regulation_mech）分档（2026-11-15 清单）：
  *   55 分 → 第 10 回合额外获得 1 个暴躁铁皮（追加在原有的第 1 回合之上）
  *   80 分 → 已有暴躁铁皮随机 1 个变精锐（需要精锐化钩子，未接）
  */
 if(id==='band_regulation_mech'){
   const src=(b.buffs||[]).find((p)=>p.key==='preparation_start_gain_chess_from_round');
   if(sc>=55&&src)b.buffs.push({...src,bb:{...src.bb,round:10}});
   // 80 分：已有的暴躁铁皮随机 1 个变精锐
   if(sc>=80)b.buffs.push({key:'owner_mech_promote_acrbot',bb:{},bbStr:{}});
 }
 if(id==='band_qalaisa')for(const p of b.buffs||[])if(p.bbStr&&Object.hasOwn(p.bb||{},'atk')){
  p.bb.atk = sc>=100 ? .35 : sc>=55 ? .3 : .25;
 }
 /*
  * 余（band_yu）50 分：文火慢炖触发回合由第 8 回合改为**第 6、第 10 回合各一次**（时刻表改写，不是追加）。
  */
 if(id==='band_yu'&&sc>=50){
  const src=(b.buffs||[]).find((p)=>p.key==='round_start_bond_check_gain_layer');
  if(src){ src.bb={...src.bb,round:6}; b.buffs.push({...src,bb:{...src.bb,round:10}}); }
 }
 if(id==='band_kirara')for(const p of b.buffs||[])if(p.bb&&Object.hasOwn(p.bb,'coin_cnt')){
  p.bb.coin_cnt= sc>=30 ? 18 : 19;
  // 65 分（2026-11-16 清单）：每使用 18 资金获得干员时，额外再获得 1 名比它低 1 阶的随机干员
  if(sc>=65)p.bb.lower_extra=1;
 }
 if(id==='band_humus'){
  // 40 / 60 分（2026-11-16 清单）：判定范围与人数；80 分的技力 4→5 见下
  for(const p of b.buffs||[])if(p.bb&&Object.hasOwn(p.bb,'sp')){
   if(sc>=40)p.bb.scope='any';
   if(sc>=60)p.bb.targets=2;
  }
 }
 if(id==='band_mberry'){
  for(const p of b.buffs||[])if(p.bb&&Object.hasOwn(p.bb,'prob'))p.bb.prob=sc>=70?.3:.28;
  // 55 分（2026-11-16 原始效果）：护盾从 1 层变成 2 层
  if(sc>=55)for(const p of b.buffs||[])if(p.bb&&Object.hasOwn(p.bb,'prob'))p.bb.layers=2;
 }
 if(id==='band_humus' && sc>=80)for(const p of b.buffs||[])if(p.bb&&Object.hasOwn(p.bb,'sp'))p.bb.sp=5;
 if(id==='band_orchid'){
  b.buffs.push(gift(7,'chess_item_4_01_e_a'),gift(13,'chess_item_5_04_e_a'));
  // 50 分（2026-11-15 清单）：特殊刷新出的两名同名干员价格 −1（最低 0）
  if(sc>=50)for(const p of b.buffs)if(p.key==='band_shop_refresh_copy_max_lv_char')p.bb={...(p.bb||{}),discount:1};
 }
 if(id==='band_justin'){
  /*
   * 2026-11-16 用户原始效果：基础效果是「点击使用（消耗0）随机获得 1~6 资金，冷却=获得资金」，
   * 储蓄罐只有 **100 分** 的 1/5/10/13 回合才有 —— 之前 20 分档挂过一张第 12 回合的表，规格里没有，去掉。
   * 20 分把 1~6 改成 1~8：在 sourceOf 里改 maxFunds（见 server/match/regulationStrategyActive20261110.js）。
   */
  // 50 分（2026-11-16 原始效果）：获得的资金 <4（1/2/3）时额外 +1，且这 1 点不计入冷却。
  if(sc>=50)b.justinLowRollBonus=true;
  // 100 分（2026-11-16 原始效果）：第 1/5/10/13 回合各获得 1 个骑士储蓄罐。
  if(sc>=100){
    b.buffs=(b.buffs||[]).filter((x)=>x.bbStr?.chess!=='chess_item_3_12_e_a');
    b.buffs.push(gift(1,'chess_item_3_12_e_a'),gift(5,'chess_item_3_12_e_a'),
      gift(10,'chess_item_3_12_e_a'),gift(13,'chess_item_3_12_e_a'));
  }
 }
 if(id==='band_lmlee'){
  // 20 分（2026-11-16 原始效果）：基础是 2、4 阶各一名，20 分起再加一名 3 阶 → 2/3/4 阶各一名
  b.buffs.push({key:'prep_start_gain_chess_from_pool_in_round',bb:{round:3,count:1},bbStr:{pool:'pool_chess_shop_3_reward'}});
  // 50 分（2026-11-16 原始效果，2026-11-18 用户改）：再多一名**高 1 阶**的随机干员（2/3/4 → 追加 5 阶），**第 6 回合发放**
  if(sc>=50)b.buffs.push({key:'prep_start_gain_chess_from_pool_in_round',bb:{round:6,count:1},bbStr:{pool:'pool_chess_shop_5_reward'}});
  /*
   * 100 分（2026-11-16 清单）：「第 1 回合不获得资金，第 2、3 回合资金暂存至第 4 回合发放；干员仍第 3 回合获得；
   * 开局商店即为 2 级」。收入部分：把原有的 R1/R2/R3 三档都压成 0，改由 `band_defer_income_to_round`
   * 在第 4 回合一次补齐 R2..R4 的正常收入（读收入表，不写死 15）。
   */
  if(sc>=100){
   for(const p of b.buffs||[])if(p.key==='give_coin_in_round')p.bb={...(p.bb||{}),coin:0};
   b.buffs.push({key:'band_defer_income_to_round',bb:{round:4,from:'2,3,4'},bbStr:{}});
   b.startShopLevel=2;
  }
 }
 if(id==='band_pepe')for(const p of b.buffs)if(p.key==='up_shop_next_refresh_must_present_bond_char')p.bb.discount=1;
 if(id==='band_makiri')for(const p of b.buffs)if(p.key==='round_start_gain_char_chess_in_shop_every_n_round'){p.bb.bonus_round=4;p.bb.bonus_count=1;}
 if(id==='band_malkie')b.buffs.push(special('owner_malkie_discount'));
 // Pith：「4 级后特殊干员转精锐」是**基础效果**，任何时候都要挂（不加分数开关）
 if(id==='band_pith')b.buffs.push(special('owner_pith_promotion'));
 // Pith 45 分（2026-11-16 原始效果）：获得的特殊干员换成 Pith（同样属调和盟约，4 级后同样转精锐）
 if(id==='band_pith'&&sc>=45)for(const p of b.buffs||[])if(p.bbStr?.chess==='chess_char_1_15_a')p.bbStr.chess='chess_proto_char_612_accast_a';
 if(id==='band_mlyss')b.buffs.push(special('owner_mlyss_projection'));
 if(id==='band_jesica')b.buffs.push(gift(1,'chess_item_4_01_e_a'),gift(15,'chess_item_4_01_e_a'));
 if(id==='band_fang')b.buffs.push(gift(6,'chess_item_5_04_e_a'),gift(16,'chess_item_5_04_e_a'));
 /*
  * 大帝（band_emperor）分档（2026-11-15 清单）：20 分不变（−30%），40 分 −50%，65 分 −80%。
  * 「附加而非覆盖」在这里体现为取「已达成最高档」的最终倍率。
  */
 if(id==='band_emperor'){
  const mul = sc>=65 ? .2 : sc>=40 ? .5 : .7;
  for(const p of b.buffs)if(p.bbStr?.key==='act1autochess_band16_buff')p.bb.deploy_cost_mul=mul;
 }
 if(id==='band_clementia')for(const p of b.buffs)if(p.bbStr?.key==='act1autochess_band13_buff')p.bb.revive_layers=1;
 if(id==='band_ducklord')for(const p of b.buffs)if(p.key==='round_start_all_player_change_enemy_2')p.bb.teammate_round=6;
 /*
  * 歌利亚（band_sarkazb）50 / 100 分（2026-11-16 清单）：每 2 / 每 1 回合获得 1 层临时生命值护盾。
  * 走 owner 策略处理器 `owner_sarkazb_shield`（server/sim/content/bands/owner-strategies.js），
  * 层数由 PlayerState.lpShield 在结算时抵扣漏怪扣血（match/match/settle.js）。
  */
 if(id==='band_sarkazb'&&sc>=50){
  b.buffs=(b.buffs||[]).filter((x)=>x.key!=='owner_sarkazb_shield');
  b.buffs.push({key:'owner_sarkazb_shield',bb:{every:sc>=100?1:2},bbStr:{}});
 }
 /*
  * 陈（band_chen）分档（2026-11-16 清单）：精锐干员
  *   20 分 +18% 攻击 / +18 攻速（基础是 +16% / +16）
  *   50 分 +20% 攻击
  *   80 分 其他玩家的精锐干员 +2% 攻击 / +1 攻速
  * 数值写在记录自己的 `regulationSource.nativeBuffs` 上，战斗侧
  * （bands/regulationCatalog20261110.js installRegulationCatalogStrategies）优先读记录。
  */
 if(id==='band_chen'){
  const src=b.regulationSource?.nativeBuffs;
  if(Array.isArray(src))for(const buf of src){
   if(buf?.bbStr?.key!=='attr_common_global_buff'||!buf.bb)continue;
   buf.bb.atk=sc>=50?0.20:sc>=20?0.18:buf.bb.atk;
   if(sc>=20)buf.bb.attack_speed=18;
  }
  if(sc>=80)b.regulationSource={...(b.regulationSource||{}),chenOtherBonus:{atk:0.02,aspd:1}};
 }
 memo.set(sc,b);return b;
}
