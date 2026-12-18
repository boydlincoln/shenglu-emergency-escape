/*
 * 生路 · 方言模式
 * 浏览器原生 Web Speech API 没有“四川话/河南话/东北话”的独立识别模型：
 *   - 粤语：Chromium 系浏览器可尝试 yue-Hant-HK（Safari 使用 zh-HK 回退）；
 *   - 其他方言：按带口音的普通话（zh-CN）识别，并用下方方言词库补齐常见说法；
 *   - 播报：粤语、东北话、陕西话优先使用在线方言语音（msedge-tts / Edge 大声朗读），
 *     在线失败时回退设备上已安装的对应方言语音，再没有则回退普通话；
 *     四川话、河南话目前没有免密方言音色，仅保留 remoteTtsFallback（Azure）供后续接入。
 * lexicon 会由 engine.js 合并进分类器的类别/困境线索，属于“提高召回”的补充，不会替代原词库。
 */
(function (root, factory) {
  const data = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = data;
  } else {
    root.SHENGLU_DIALECTS = data;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const dialects = [
    {
      id: 'mandarin',
      name: '普通话',
      speechLang: 'zh-CN',
      fallbackLang: 'zh-CN',
      voiceLangs: ['zh-CN'],
      voicePatterns: [],
      shortNote: '普通话语音识别与播报'
    },
    {
      id: 'cantonese',
      name: '粤语',
      speechLang: 'yue-Hant-HK',
      speechLangFallback: 'zh-HK',
      fallbackLang: 'zh-CN',
      voiceLangs: ['zh-HK', 'yue'],
      voicePatterns: [/cantonese|粤语|粵語|香港|hiugaai|hiu|wan|sinji|lok/i],
      remoteTts: { engine: 'edge', voice: 'zh-HK-HiuGaaiNeural', label: '晓佳（粤语）' },
      shortNote: '粤语识别（取决于浏览器支持）与在线粤语播报'
    },
    {
      id: 'dongbei',
      name: '东北话',
      speechLang: 'zh-CN',
      fallbackLang: 'zh-CN',
      voiceLangs: ['zh-CN-liaoning', 'zh-CN-dongbei'],
      voicePatterns: [/liaoning|northeast|东北|xiaobei/i],
      remoteTts: { engine: 'edge', voice: 'zh-CN-liaoning-XiaobeiNeural', label: '晓北（东北话）' },
      shortNote: '带东北口音的普通话识别与在线东北话播报'
    },
    {
      id: 'shaanxi',
      name: '陕西话',
      speechLang: 'zh-CN',
      fallbackLang: 'zh-CN',
      voiceLangs: ['zh-CN-shaanxi'],
      voicePatterns: [/shaanxi|陕西|xiaoni/i],
      remoteTts: { engine: 'edge', voice: 'zh-CN-shaanxi-XiaoniNeural', label: '晓妮（陕西话）' },
      shortNote: '带陕西口音的普通话识别与在线陕西话播报'
    },
    {
      id: 'sichuan',
      name: '四川话',
      speechLang: 'zh-CN',
      fallbackLang: 'zh-CN',
      voiceLangs: ['zh-CN-sichuan', 'zh-CN-sc'],
      voicePatterns: [/sichuan|四川|yunxi.*sichuan/i],
      // Edge 公开朗读服务目前不提供四川话音色；保留字段，方便后续把 Azure 等 provider 接进来。
      remoteTtsFallback: { engine: 'azure', voice: 'zh-CN-sichuan-YunxiNeural', label: '云熙（四川话）' },
      shortNote: '带四川口音的普通话识别；暂无免密方言音色'
    },
    {
      id: 'henan',
      name: '河南话',
      speechLang: 'zh-CN',
      fallbackLang: 'zh-CN',
      voiceLangs: ['zh-CN-henan'],
      voicePatterns: [/henan|河南|yundeng/i],
      remoteTtsFallback: { engine: 'azure', voice: 'zh-CN-henan-YundengNeural', label: '云登（河南话）' },
      shortNote: '带河南口音的普通话识别；暂无免密方言音色'
    }
  ];

  const lexicon = {
    categoryCues: {
      fire: [
        { terms: ['火烛'], w: 8 },
        { terms: ['好大烟', '好多烟', '烟好大', '烟好浓', '烟贼大', '烟老大了', '烟可大', '冒大烟', '烟子大', '烟子好大', '烟子'], w: 4 },
        { terms: ['燃起来了', '房子燃了', '屋头燃了', '灶上燃了', '锅儿燃了', '燃火了', '燃火'], w: 8 },
        { terms: ['烫亲', '烧亲', '灼亲', '烫到了', '烫起泡了', '烫伤起泡', '烧伤起泡'], w: 3 }
      ],
      mudslide: [
        { terms: ['山泥倾泻', '山泥倒塌', '山泥塌下', '山泥塌落', '冧山'], w: 10 },
        { terms: ['垮山', '山垮', '山塌', '塌山', '山体垮', '山体塌'], w: 8 }
      ],
      earthquake: [
        { terms: ['好震', '震得好厉害', '摇得好凶', '房子摇得厉害', '震到好厉害'], w: 6 }
      ],
      flood: [
        { terms: ['水浸', '浸水', '发大水', '屋头进水', '屋头遭淹', '屋头被淹', '水淹屋', '房子遭淹', '街上面都是水', '街上面全是水', '街都淹了'], w: 6 },
        { terms: ['水浸街', '水浸屋', '屋企水浸', '水浸到车窗', '水浸到车顶', '水浸过车窗', '地库水浸', '地铁站水浸', '地铁水浸', '地下车库水浸', '地下通道水浸', '地下室水浸', '停车场水浸', '地下停车场水浸'], w: 8 }
      ],
      drowning: [
        { terms: ['遇溺', '浸亲', '浸亲人', '浸亲了', '有人浸亲', '我浸亲', '浸死'], w: 9 },
        { terms: ['跌落水', '跌了落水', '跌落海', '跌落河', '跌入水中', '掉到水里', '栽到水里', '滚到水里', '落到水里', '跌进水', '跌落泳池', '跌入泳池'], w: 7 },
        { terms: ['游水', '游水抽筋', '游水时抽筋', '浸水抽筋'], w: 4 },
        { terms: ['跌落冰窿', '跌了落冰窿', '冰窿', '冰面裂开', '跌入冰窿'], w: 8 }
      ],
      stampede: [
        { terms: ['人踩人'], w: 10 },
        { terms: ['逼爆', '迫爆', '好逼', '挤迫', '挤得很', '挤惨了', '挤得恼火', '挤得凶', '挤得遭不住', '人挤得很', '人群入面', '人群入边', '人堆里', '人堆入面'], w: 6 }
      ],
      gas: [
        { terms: ['漏煤气', '煤气漏', '漏燃气', '燃气漏', '石油气', '漏石油气', '石油气漏', '石油气泄漏'], w: 8 },
        { terms: ['烤炭火', '炭火烤火', '烧炭火', '烤火中毒', '烧炭中毒', '煤气炉取暖', '煤炉取暖'], w: 8 }
      ],
      elevator: [
        { terms: ['困䢂', '䢂坏', '升降机', '升降机坏', '电梯坏咗', '电梯唔郁', '电梯唔动', '电梯卡起', '电梯卡起了', '困在电梯头', '困在电梯里头', '电梯停咗', '电梯停下', '电梯唔行'], w: 8 }
      ]
    },
    guideCues: {
      'fire.smoke': [
        { terms: ['楼道好多烟', '楼梯好多烟', '楼梯间好多烟', '走廊好多烟', '门口好多烟', '门外好多烟', '楼道入面好多烟', '楼梯入面好多烟', '楼道烟子好大', '楼道头烟子好大', '成条楼道都系烟', '成条楼梯都系烟', '门口好大烟', '门外好大烟', '成条走廊都系烟'], w: 16 }
      ],
      'fire.doorhot': [
        { terms: ['门把手好辣', '门把手辣', '门把好热', '门把好辣', '门好热', '门好辣', '门烫得很', '门烫得遭不住', '门板好热', '门板好辣', '房门好热', '度门好辣', '道门好辣'], w: 30 }
      ],
      'fire.oil': [
        { terms: ['油镬起火', '油镬着火', '油镬烧着', '镬起火', '镬着火', '个镬着火', '个镬起火', '油锅儿起火', '油锅儿着火', '油锅儿燃了', '油锅儿燃起来', '锅儿起火', '锅儿着火', '锅儿燃了', '锅儿燃起来', '炒菜燃起来', '炒菜时燃起来'], w: 16 },
        { terms: ['油镬', '锅儿', '锅儿油'], w: 6 }
      ],
      'fire.clothes': [
        { terms: ['衫着火', '件衫着火', '衫烧着', '件衫烧着', '衫起火', '衣服燃起来', '衣服燃了', '身上燃起来', '身上燃了', '裤儿燃起来', '裤儿燃了', '裤儿着火', '裤子燃起来', '裤儿烧起来'], w: 16 }
      ],
      'fire.vehicle': [
        { terms: ['架车着火', '架车起火', '辆车着火', '辆车起火', '车子燃起来', '车子燃了', '车燃起来', '车燃了', '车头出烟', '车头好大烟', '电单车着火', '电单车起火', '电单车自燃'], w: 16 }
      ],
      'fire.elevator': [
        { terms: ['电梯门一开全是火', '电梯门一开全是烟', '电梯门一开全是浓烟', '䢂门一开全是火', '䢂门一开全是烟', '䢂着火', '䢂起火', '䢂入面着火', '电梯入面着火', '电梯入面起火', '升降机着火', '升降机起火', '升降机门一开全是烟', '升降机门一开全是火'], w: 18 }
      ],
      'fire.burn': [
        { terms: ['烫亲', '烧亲', '灼亲', '开水烫亲', '滚水烫亲', '热油烫亲', '热汤烫亲', '烫到', '烫到了', '烫惨了', '烫起泡了', '烫起泡', '烧伤起泡'], w: 18 }
      ],
      'mudslide.warning': [
        { terms: ['好似火车声', '似火车声', '火车声', '溪水变浊', '溪水浊', '水变浊', '水好浊', '沟水变浊'], w: 14 }
      ],
      'mudslide.buried': [
        { terms: ['把我埋倒', '把我埋起', '把我埋起了', '遭埋了', '被埋起了', '被埋倒了', '山泥埋了', '山泥埋住', '冧山埋', '山泥倾泻埋', '泥石流埋了', '泥石流埋住', '泥石流埋咗', '泥石流埋咗我', '山泥倾泻埋咗', '山泥埋咗', '冧山埋咗'], w: 18 }
      ],
      'earthquake.car': [
        { terms: ['揸紧车', '揸住车', '揸车', '开起车', '正在开起车', '开起车子', '开紧车'], w: 18 }
      ],
      'earthquake.outdoor': [
        { terms: ['在街', '出街', '出咗街', '街上面', '在街上面', '楼下空地', '在楼下空地'], w: 9 }
      ],
      'earthquake.elevator': [
        { terms: ['在䢂', '䢂入面', '坐䢂', '搭䢂', '升降机', '升降机入面', '升降机里'], w: 16 }
      ],
      'flood.car': [
        { terms: ['水浸到车窗', '水浸到车顶', '浸到车窗', '水浸过车窗', '水入咗车厢', '水入车厢', '架车水浸', '架车浸了', '架车浸咗', '车水浸', '车子水浸', '水浸架车', '车浸在水里', '车浸在水底', '车被水浸', '车遭淹了', '车子遭淹了', '车遭水淹', '车淹到了', '车浸咗', '水浸车', '水浸到车内', '水入车内'], w: 16 }
      ],
      'flood.underground': [
        { terms: ['地库水浸', '地库入水', '停车场水浸', '地下停车场水浸', '地下停车场入水', '地铁站水浸', '地铁水浸', '地铁站入水', '地铁入水', '隧道水浸', '隧道入水', '地下通道水浸', '地下室水浸', '地下车库水浸', '地下车库入水', '地下商场水浸'], w: 18 }
      ],
      'drowning.other': [
        { terms: ['有人浸亲', '有人遇溺', '有人跌落水', '有人跌落海', '有人跌落河', '有人跌咗落水', '有人掉到水里', '有人栽到水里', '有人滚到水里', '娃儿落水', '娃儿掉水里', '娃儿掉到水里', '娃儿掉进水里', '细路跌落水', '细路浸亲', '小朋友跌落水', '小朋友浸亲', '有人游水抽筋'], w: 18 }
      ],
      'drowning.self': [
        { terms: ['我浸亲', '我遇溺', '我跌落水', '我跌咗落水', '我跌落海', '我跌落河', '我掉到水里', '我栽到水里', '我滚到水里', '我落到水里', '我遭淹了', '我淹到了', '我游水抽筋', '游水抽筋', '我快浸死', '我浸亲啦', '我跌入泳池'], w: 18 }
      ],
      'drowning.ice': [
        { terms: ['跌落冰窿', '跌咗落冰窿', '冰窿', '冰面裂开', '跌入冰窿', '跌落冰湖'], w: 20 }
      ],
      'gas.co': [
        { terms: ['烤炭火', '炭火烤火', '烧炭火', '烤火中毒', '烧炭中毒', '煤气炉取暖', '煤炉取暖'], w: 16 }
      ],
      'gas.fire': [
        { terms: ['石油气着火', '石油气起火', '石油气罐着火', '石油气罐起火', '石油气炉着火', '石油气炉起火', '煤气炉着火', '煤气炉起火', '石油气火烛'], w: 20 }
      ],
      'stampede.fallen': [
        { terms: ['被人踩', '畀人踩', '俾人踩', '踩住我', '踩低我', '被人群踩', '俾人群踩', '畀人群踩', '踩低咗', '跌低咗', '瞓低咗', '瞓低在人群', '跌在人群', '跌咗在人群', '跌咗落地', '畀人推跌', '俾人推跌', '被人推跌'], w: 16 }
      ],
      'elevator.falling': [
        { terms: ['电梯跌落去', '电梯跌落嚟', '电梯掉咗落去', '升降机坠落', '升降机跌落', '升降机掉下去', '电梯跌落'], w: 20 }
      ]
    }
  };

  return {
    defaultId: 'mandarin',
    dialects: dialects,
    lexicon: lexicon
  };
});
