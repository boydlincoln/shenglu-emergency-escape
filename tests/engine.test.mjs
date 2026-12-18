import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Engine = require('../engine.js');
const DATA = require('../data/guides.js');
const DIALECT_DATA = require('../data/dialects.js');

const ALL_GUIDE_IDS = Engine.guides.map((guide) => guide.id);

test('知识库：8 类险情、32 个困境，结构完整', () => {
  assert.equal(Engine.categories.length, 8);
  assert.equal(Engine.totalGuides, 32);
  assert.equal(ALL_GUIDE_IDS.length, new Set(ALL_GUIDE_IDS).size, '指南 ID 不应重复');
  assert.equal(Engine.getGuide('general').id, 'general');
  assert.equal(Engine.getGuide('does-not-exist'), null);

  for (const category of Engine.categories) {
    const list = Engine.guidesOf(category.id);
    assert.ok(list.length >= 2, `${category.name} 至少应有 2 条困境`);
    const fallback = Engine.getGuide(category.defaultGuide);
    assert.ok(fallback, `${category.name} 的默认指南应存在`);
    assert.equal(fallback.category, category.id);
    assert.match(category.accent, /^#[0-9A-Fa-f]{6}$/);
    assert.ok(category.icon);
    assert.ok(category.hint);
  }

  for (const guide of Engine.guides) {
    assert.ok(guide.title.length >= 6, `${guide.id} 标题过短`);
    assert.ok(guide.primary.length >= 18, `${guide.id} 首要动作过短`);
    assert.equal(guide.steps.length, 5, `${guide.id} 应有 5 个步骤`);
    for (const step of guide.steps) {
      assert.ok(step.title && step.body, `${guide.id} 的步骤不完整`);
    }
    assert.ok(guide.donts.length >= 4, `${guide.id} 至少应有 4 条禁忌`);
    assert.ok(guide.call && guide.call.numbers.length >= 1, `${guide.id} 缺少报警电话`);
    assert.ok(guide.call.script.length >= 20, `${guide.id} 缺少报警话术`);
    assert.ok(guide.speech.length >= 90 && guide.speech.length <= 190, `${guide.id} 的播报稿长度应在 90–190 字之间`);
    assert.ok(guide.followUps.length >= 1, `${guide.id} 应有可继续追问的入口`);
    const ids = guide.followUps.map((item) => item.guideId);
    assert.equal(ids.length, new Set(ids).size, `${guide.id} 的追问入口不应指向同一指南`);
    for (const item of guide.followUps) {
      assert.ok(item.label, `${guide.id} 的追问问法缺失`);
      assert.ok(Engine.getGuide(item.guideId), `${guide.id} 指向了不存在的指南 ${item.guideId}`);
    }
    for (const number of guide.call.numbers) {
      assert.match(number, /^(119|110|120|12119|96333)$/, `${guide.id} 的电话号码 ${number} 不在白名单内`);
    }
  }
});

test('方言元数据：6 种模式、在线方言音色与方言词库引用完整', () => {
  assert.deepEqual(DIALECT_DATA.dialects.map((dialect) => dialect.name), ['普通话', '粤语', '东北话', '陕西话', '四川话', '河南话']);
  assert.equal(DIALECT_DATA.defaultId, 'mandarin');
  for (const dialect of DIALECT_DATA.dialects) {
    assert.ok(dialect.id && dialect.name && dialect.speechLang && dialect.fallbackLang);
    assert.ok(Array.isArray(dialect.voiceLangs) && dialect.voiceLangs.length > 0);
    assert.ok(Array.isArray(dialect.voicePatterns));
    assert.ok(dialect.shortNote);
  }
  const remoteVoices = DIALECT_DATA.dialects.filter((dialect) => dialect.remoteTts).map((dialect) => dialect.id);
  assert.deepEqual(remoteVoices, ['cantonese', 'dongbei', 'shaanxi']);
  for (const dialect of DIALECT_DATA.dialects) {
    if (dialect.remoteTts) {
      assert.equal(dialect.remoteTts.engine, 'edge');
      assert.match(dialect.remoteTts.voice, /Neural$/);
    }
  }
  assert.ok(DIALECT_DATA.dialects.find((dialect) => dialect.id === 'sichuan').remoteTtsFallback);
  assert.ok(DIALECT_DATA.dialects.find((dialect) => dialect.id === 'henan').remoteTtsFallback);
  const categoryIds = new Set(Engine.categories.map((category) => category.id));
  const guideIds = new Set(Engine.guides.map((guide) => guide.id));
  for (const [categoryId, cues] of Object.entries(DIALECT_DATA.lexicon.categoryCues)) {
    assert.ok(categoryIds.has(categoryId), `方言类别词库指向了不存在的类别 ${categoryId}`);
    assert.ok(Array.isArray(cues) && cues.length > 0);
  }
  for (const [guideId, cues] of Object.entries(DIALECT_DATA.lexicon.guideCues)) {
    assert.ok(guideIds.has(guideId), `方言困境词库指向了不存在的指南 ${guideId}`);
    assert.ok(Array.isArray(cues) && cues.length > 0);
  }
});

const CLASSIFY_CASES = [
  // 火灾
  ['着火了', 'fire.general'],
  ['厨房油锅起火了', 'fire.oil'],
  ['楼道里全是浓烟，出不去', 'fire.smoke'],
  ['门把手很烫，门缝有烟', 'fire.doorhot'],
  ['我在20楼，着火了，下不去', 'fire.highrise'],
  ['电梯里着火了', 'fire.elevator'],
  ['身上着火了', 'fire.clothes'],
  ['汽车起火了', 'fire.vehicle'],
  ['森林着火了', 'fire.forest'],
  ['我烧伤了', 'fire.burn'],
  // 泥石流
  ['在野外遇到泥石流，往哪跑', 'mudslide.general'],
  ['听到山上传来像火车一样的轰鸣', 'mudslide.warning'],
  ['开车遇到泥石流怎么办', 'mudslide.car'],
  ['被泥石流埋住了', 'mudslide.buried'],
  // 地震
  ['地震了', 'earthquake.indoor'],
  ['地震时我在室外', 'earthquake.outdoor'],
  ['地震时在电梯里', 'earthquake.elevator'],
  ['开车时地震了', 'earthquake.car'],
  ['地震被埋在废墟里', 'earthquake.trapped'],
  // 洪水内涝
  ['洪水来了', 'flood.general'],
  ['车掉进水里了，车门打不开', 'flood.car'],
  ['地下车库进水了', 'flood.underground'],
  // 溺水
  ['我掉水里了', 'drowning.self'],
  ['有人落水了', 'drowning.other'],
  ['掉进冰窟窿里了', 'drowning.ice'],
  // 踩踏
  ['看演唱会人挤人，我快被挤倒了', 'stampede.crowd'],
  ['我在人群里摔倒了', 'stampede.fallen'],
  // 燃气
  ['家里有煤气味', 'gas.indoor'],
  ['烧炭取暖后头晕恶心', 'gas.co'],
  ['燃气已经着火了', 'gas.fire'],
  // 电梯
  ['被困在电梯里了', 'elevator.stuck'],
  ['电梯突然往下坠', 'elevator.falling']
];

test('自然语言分类：32 个困境均可被口语化描述命中', () => {
  const covered = new Set();
  for (const [query, expected] of CLASSIFY_CASES) {
    const result = Engine.resolve(query, null);
    assert.equal(result.matched, true, `“${query}” 应当命中`);
    assert.equal(result.guideId, expected, `“${query}” 应命中 ${expected}，实际为 ${result.guideId}`);
    covered.add(result.guideId);
  }
  // 32 条困境都必须至少被一条自然语言覆盖。
  const missing = ALL_GUIDE_IDS.filter((id) => !covered.has(id));
  assert.deepEqual(missing, [], '存在未被自然语言用例覆盖的指南');
});

test('口语变体、标点与常见说法', () => {
  const cases = [
    ['  门把手，很烫！！ ', 'fire.doorhot'],
    ['着火了，门很烫', 'fire.doorhot'],
    ['楼道里烟很大', 'fire.smoke'],
    ['高层着火了', 'fire.highrise'],
    ['电梯里起火了', 'fire.elevator'],
    ['我的车被困在水里了', 'flood.car'],
    ['我在地震时被埋在废墟下', 'earthquake.trapped'],
    ['在山上遇到暴雨，听到轰隆声', 'mudslide.warning'],
    ['泥石流有什么前兆', 'mudslide.warning'],
    ['车被水淹了怎么办', 'flood.car'],
    ['音乐节人太多，挤得喘不过气', 'stampede.crowd'],
    ['我被人群挤倒了', 'stampede.fallen'],
    ['炭火取暖，头晕恶心', 'gas.co'],
    ['电梯突然往下掉', 'elevator.falling']
  ];
  for (const [query, expected] of cases) {
    const result = Engine.resolve(query, null);
    assert.equal(result.guideId, expected, `“${query}” 应命中 ${expected}`);
  }
});

test('方言与繁体口语：粤语、四川话常见说法可命中', () => {
  assert.equal(Engine.normalize('火燭，水浸！'), '火烛水浸');
  assert.equal(Engine.normalize('我喺䢂入面'), '我在䢂入面');

  const cases = [
    // 粤语（部分按语音识别常见的繁体输出）
    ['火燭呀', 'fire.general'],
    ['廚房火燭', 'fire.general'],
    ['山泥傾瀉', 'mudslide.general'],
    ['山泥傾瀉埋咗我', 'mudslide.buried'],
    ['水浸街呀，點算', 'flood.general'],
    ['地庫水浸', 'flood.underground'],
    ['地鐵站水浸', 'flood.underground'],
    ['水浸到車窗，車門打不開', 'flood.car'],
    ['有人遇溺', 'drowning.other'],
    ['我浸親', 'drowning.self'],
    ['跌落冰窿', 'drowning.ice'],
    ['人踩人呀', 'stampede.crowd'],
    ['漏煤氣', 'gas.indoor'],
    ['石油氣著火', 'gas.fire'],
    ['困䢂', 'elevator.stuck'],
    ['升降機壞咗', 'elevator.stuck'],
    ['電梯卡起了', 'elevator.stuck'],
    ['樓梯間全是濃煙', 'fire.smoke'],
    ['樓梯好多煙', 'fire.smoke'],
    ['道門好熱', 'fire.doorhot'],
    ['度門好辣', 'fire.doorhot'],
    ['油鑊起火', 'fire.oil'],
    ['件衫著火', 'fire.clothes'],
    ['架車著火', 'fire.vehicle'],
    ['電梯門一開全是煙', 'fire.elevator'],
    ['地震時我揸緊車', 'earthquake.car'],
    ['地震時我喺街', 'earthquake.outdoor'],
    ['地震時我喺䢂入面', 'earthquake.elevator'],
    ['我喺地鐵入面聞到煤氣味', 'gas.indoor'],
    // 四川话 / 带口音普通话
    ['屋頭燃起來了', 'fire.general'],
    ['樓道頭全是煙', 'fire.smoke'],
    ['樓道煙子好大', 'fire.smoke'],
    ['門燙得遭不住', 'fire.doorhot'],
    ['油鍋兒起火', 'fire.oil'],
    ['衣服燃起來了', 'fire.clothes'],
    ['車子燃起來了', 'fire.vehicle'],
    ['山垮了咋個辦', 'mudslide.general'],
    ['水浸到車窗', 'flood.car'],
    ['娃兒掉到水裡', 'drowning.other'],
    ['我栽到水裡', 'drowning.self'],
    ['烤炭火後頭暈', 'gas.co'],
    ['開起車地震了', 'earthquake.car'],
    ['天然氣著火了', 'gas.fire'],
    ['擠得很', 'stampede.crowd']
  ];
  for (const [query, expected] of cases) {
    const result = Engine.resolve(query, null);
    assert.equal(result.matched, true, `“${query}” 应命中`);
    assert.equal(result.guideId, expected, `“${query}” 应命中 ${expected}，实际为 ${result.guideId}`);
  }
  // 方言误触发防护：没有拥挤语境时，“被人踩”不应被当成踩踏；没有人群语境时“我摔倒了”回落未命中。
  assert.equal(Engine.resolve('我被人踩').matched, false);
  assert.equal(Engine.resolve('我在人群里被人踩').guideId, 'stampede.fallen');
  assert.equal(Engine.resolve('我摔倒了').matched, false);
});

test('冲突场景：复合描述优先给出更紧急的指令', () => {
  // 火灾中电梯不能作为逃生通道，优先给火灾指令。
  assert.equal(Engine.resolve('电梯里着火了').guideId, 'fire.elevator');
  // 明确的地震 + 电梯组合，优先给地震电梯指引。
  assert.equal(Engine.resolve('地震时在电梯里').guideId, 'earthquake.elevator');
  // 燃气已经着火时，给“能安全关阀才关阀，否则立刻撤离”的专用指引，而不是建筑火灾固守卡。
  assert.equal(Engine.resolve('燃气泄漏了，着火了').guideId, 'gas.fire');
  assert.equal(Engine.resolve('燃气已经着火了').guideId, 'gas.fire');
  // 车辆落水不应被当成普通溺水，优先给车辆逃生。
  assert.equal(Engine.resolve('车掉进水里了').guideId, 'flood.car');
  // 否定表达：门不烫但楼道有烟，应固守而非开门。
  assert.equal(Engine.resolve('门把手不烫，但楼道里全是烟', 'fire').guideId, 'fire.smoke');
});

test('安全护栏：火在本户不劝固守，车辆起火不套用楼道场景', () => {
  // “楼道/门外有烟”才走固守方案；火就在自己家里时先组织撤离。
  assert.equal(Engine.resolve('家里着火了，烟很大').guideId, 'fire.general');
  assert.equal(Engine.resolve('卧室着火了，烟很大').guideId, 'fire.general');
  assert.equal(Engine.resolve('厨房着火了').guideId, 'fire.general');
  assert.equal(Engine.resolve('楼道里有浓烟').guideId, 'fire.smoke');
  assert.equal(Engine.resolve('烟很大', null).guideId, 'fire.general');
  // “门一开全是火”必须同时带有电梯语境才按电梯火情处理。
  assert.equal(Engine.resolve('我在电梯里，门一开全是火').guideId, 'fire.elevator');
  // 楼道里电动车起火属于建筑火灾，不能给“靠边停车、远离50米”的道路车辆方案。
  assert.equal(Engine.resolve('楼道里电动车着火了').guideId, 'fire.general');
  assert.equal(Engine.resolve('电动车着火了').guideId, 'fire.vehicle');
  // 燃气着火不再被普通建筑火灾卡接走。
  assert.equal(Engine.resolve('天然气着火了').guideId, 'gas.fire');
  assert.equal(Engine.resolve('森林着火了').guideId, 'fire.forest');
  assert.equal(Engine.resolve('孩子烫伤了').guideId, 'fire.burn');
  // 常见口语误判修正
  assert.equal(Engine.resolve('山体滑坡把我埋住了').guideId, 'mudslide.buried');
  assert.equal(Engine.resolve('地震了，我在路上开车').guideId, 'earthquake.car');
  assert.equal(Engine.resolve('地震了，我在楼下').guideId, 'earthquake.outdoor');
  assert.equal(Engine.resolve('车门打不开了，水已经到车窗').guideId, 'flood.car');
});

test('多轮上下文：省略险情名词时沿用当前险情', () => {
  assert.equal(Engine.resolve('那门把手很烫呢', 'fire').guideId, 'fire.doorhot');
  assert.equal(Engine.resolve('那在高层呢', 'fire').guideId, 'fire.highrise');
  assert.equal(Engine.resolve('有人头晕恶心', 'gas').guideId, 'gas.co');
  assert.equal(Engine.resolve('那地下车库呢', 'flood').guideId, 'flood.underground');
  // 同一句话在无上下文时优先按地震被埋处理；有泥石流上下文时按泥石流被埋处理。
  assert.equal(Engine.resolve('被埋了', null).guideId, 'earthquake.trapped');
  assert.equal(Engine.resolve('被埋了', 'mudslide').guideId, 'mudslide.buried');
  // 追问切换了险情话题时，不应被旧上下文绑住。
  assert.equal(Engine.resolve('车掉进水里了', 'fire').guideId, 'flood.car');
});

test('不确定时不乱给建议：空输入、无关问题与语气词', () => {
  for (const query of ['', '   ', '然后呢', '我该怎么办', '帮我叫外卖', '今天天气怎么样', '???']) {
    const result = Engine.resolve(query, null);
    assert.equal(result.matched, false, `“${query}” 不应命中任何困境`);
    assert.equal(result.guide, null);
  }
  // 有上下文但听不懂时同样返回未命中，让界面保留原指令。
  assert.equal(Engine.resolve('然后呢', 'fire').matched, false);
  // 没有明确险情关键词的否定句，不应把“门把手”误判成门烫。
  assert.equal(Engine.resolve('门把手不烫', null).matched, false);
  assert.equal(Engine.resolve('门把手不烫', 'fire').matched, false);
});

test('分类器的确定性：同一输入与上下文总是返回同一结果', () => {
  for (const [query] of CLASSIFY_CASES.slice(0, 10)) {
    const first = Engine.resolve(query, 'fire');
    const second = Engine.resolve(query, 'fire');
    assert.equal(first.guideId, second.guideId, `“${query}” 的结果应可复现`);
  }
});
