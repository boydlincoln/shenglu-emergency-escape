/*
 * 生路 · 险情识别引擎
 * 轻量、确定性、可离线运行：把自然语言描述映射到最贴近的逃生指令。
 * 说明：这不是大模型，而是为“紧急场景下必须稳定、快速”设计的关键词加权分类器。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    let dialectData = null;
    try { dialectData = require('./data/dialects.js'); } catch (err) { dialectData = null; }
    module.exports = factory(require('./data/guides.js'), dialectData);
  } else {
    root.EscapeEngine = factory(root.SHENGLU_DATA, root.SHENGLU_DIALECTS);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DATA, DIALECTS) {
  'use strict';

  if (!DATA || !Array.isArray(DATA.categories) || !Array.isArray(DATA.guides)) {
    throw new Error('EscapeEngine: 缺少知识库数据');
  }

  // 没有任何灾难关键词时，一条困境自带线索至少要达到这个权重，才能单独触发该困境。
  const INFER_THRESHOLD = 12;
  // 多轮追问时，用户省略了险情名词（如“那门把手很烫呢”），给当前险情类别一点加权。
  const CONTEXT_BOOST = 4;

  const STRIP_RE = /[\s\u3000，。！？、；：,.!?;:…—–\-"'“”‘’（）()【】\[\]《》<>·~～]/g;

  // 方言语音识别（尤其粤语）可能返回繁体字；在匹配前统一转成简体，并把粤语常用字“係/喺”转成“是/在”。
  // 只做与逃生语料相关的字符映射，不追求完整的繁简转换。
  const TRAD_SIMP_PAIRS = (
    '電电 燭烛 煙烟 濃浓 樓楼 門门 開开 關关 氣气 車车 輛辆 廂厢 鑊镬 鍋锅 兒儿 褲裤 燒烧 著着 熱热 傷伤 燙烫 滾滚 湯汤 ' +
    '傾倾 瀉泻 親亲 壞坏 機机 時时 間间 頭头 進进 發发 場场 庫库 頂顶 過过 裡里 裏里 邊边 係是 喺在 緊紧 細细 滅灭 ' +
    '災灾 難难 轎轿 墜坠 層层 號号 護护 醫医 險险 報报 區区 離离 遠远 從从 後后 於于 對对 給给 讓让 聽听 見见 說说 ' +
    '話话 會会 與与 為为 個个 們们 麼么 這这 還还 沒没 嗎吗 點点 樣样 辦办 請请 問问 題题 幫帮 謝谢 應应 該该 當当 ' +
    '將将 員员 內内 兩两 橋桥 澇涝 嘯啸 濕湿 乾干 淨净 髒脏 亂乱 衝冲 沖冲 決决 況况 凍冻 涼凉 塵尘 飄飘 霧雾 燈灯 ' +
    '戶户 陽阳 臺台 颱台 風风 樹树 斷断 渾浑 鳴鸣 轟轰 響响 壓压 牆墙 縫缝 雙双 隻只 條条 張张 麵面 鎖锁 擊击 嗆呛 ' +
    '廚厨 廁厕 廳厅 臥卧 書书 寫写 讀读 練练 網网 線线 號号 碼码 鉛铅 筆笔 傘伞 藥药 繃绷 帶带 繩绳 鏈链 鉤钩 ' +
    '鐵铁 來来 擠挤 擁拥 閉闭 聲声 體体 腳脚 臉脸 頸颈 胸胸 腹腹 臟脏 腎肾 腦脑 聽听 覺觉 睜睁 開开 關关'
  );
  const TRAD_MAP = Object.create(null);
  TRAD_SIMP_PAIRS.split(' ').forEach(function (pair) {
    if (pair.length === 2) TRAD_MAP[pair.charAt(0)] = pair.charAt(1);
  });

  function normalize(input) {
    return String(input == null ? '' : input)
      .toLowerCase()
      .replace(STRIP_RE, '')
      .replace(/[\u3400-\u9fff]/g, function (ch) { return TRAD_MAP[ch] || ch; });
  }

  function prepCues(cues) {
    if (!Array.isArray(cues)) return [];
    const prepared = [];
    cues.forEach(function (cue) {
      if (!cue || !Array.isArray(cue.terms)) return;
      const terms = cue.terms.map(normalize).filter(Boolean);
      if (terms.length) {
        prepared.push({ terms: terms, w: Number(cue.w) || 0 });
      }
    });
    return prepared;
  }

  function prepTerms(terms) {
    if (!Array.isArray(terms)) return [];
    return terms.map(normalize).filter(Boolean);
  }

  function anyTermPresent(text, terms) {
    for (let i = 0; i < terms.length; i += 1) {
      if (text.indexOf(terms[i]) !== -1) return true;
    }
    return false;
  }

  function matchCues(text, cues) {
    let score = 0;
    const hits = [];
    for (let i = 0; i < cues.length; i += 1) {
      const cue = cues[i];
      for (let j = 0; j < cue.terms.length; j += 1) {
        if (text.indexOf(cue.terms[j]) !== -1) {
          score += cue.w;
          hits.push(cue.terms[j]);
          break;
        }
      }
    }
    return { score: score, hits: hits };
  }

  const LEXICON = (DIALECTS && DIALECTS.lexicon) || {};
  const CATEGORY_EXTRA = LEXICON.categoryCues || {};
  const GUIDE_EXTRA = LEXICON.guideCues || {};

  function mergedCues(baseCues, extraCues) {
    return (Array.isArray(baseCues) ? baseCues : []).concat(Array.isArray(extraCues) ? extraCues : []);
  }

  const categories = DATA.categories.map(function (cat, index) {
    return {
      id: cat.id,
      name: cat.name,
      hint: cat.hint,
      icon: cat.icon,
      accent: cat.accent,
      defaultGuide: cat.defaultGuide,
      order: index,
      cues: prepCues(mergedCues(cat.cues, CATEGORY_EXTRA[cat.id]))
    };
  });

  const categoryById = Object.create(null);
  categories.forEach(function (cat) {
    categoryById[cat.id] = cat;
  });

  const guides = DATA.guides.map(function (guide, index) {
    return {
      id: guide.id,
      category: guide.category,
      title: guide.title,
      primary: guide.primary,
      steps: guide.steps,
      donts: guide.donts,
      call: guide.call,
      followUps: guide.followUps || [],
      speech: guide.speech,
      order: index,
      rawCues: prepCues(mergedCues(guide.cues, GUIDE_EXTRA[guide.id])),
      // 可选的安全护栏：requires 满足任一才启用该困境的专属线索；exclude 出现任一就停用。
      requires: prepTerms(guide.requires),
      exclude: prepTerms(guide.exclude)
    };
  });

  const guideById = Object.create(null);
  guides.forEach(function (guide) {
    guideById[guide.id] = guide;
  });

  function getStartGuide() {
    return DATA.generalGuide;
  }

  function getGuide(id) {
    if (!id) return null;
    if (id === DATA.startGuideId || id === DATA.generalGuide.id) {
      return DATA.generalGuide;
    }
    return guideById[id] || null;
  }

  function getCategory(id) {
    return categoryById[id] || null;
  }

  function getDefaultGuide(categoryId) {
    const cat = getCategory(categoryId);
    return cat ? getGuide(cat.defaultGuide) : null;
  }

  function guidesOf(categoryId) {
    return guides.filter(function (g) { return g.category === categoryId; });
  }

  /**
   * 计算所有候选的得分（用于调试与测试）。
   * @param {string} query
   * @param {string|null} contextCategory 上一轮答案所属的险情类别
   */
  function scoreAll(query, contextCategory) {
    const text = normalize(query);
    const context = categoryById[contextCategory] ? contextCategory : null;

    const baseScores = Object.create(null);
    let topBase = 0;
    categories.forEach(function (cat) {
      const res = matchCues(text, cat.cues);
      baseScores[cat.id] = res.score;
      if (res.score > topBase) topBase = res.score;
    });

    const rows = guides.map(function (guide) {
      const raw = matchCues(text, guide.rawCues);
      const cat = categoryById[guide.category];
      const base = baseScores[guide.category] || 0;
      let rawScore = raw.score;
      let guardApplied = false;
      if (rawScore > 0) {
        if (guide.exclude.length && anyTermPresent(text, guide.exclude)) {
          rawScore = 0;
          guardApplied = true;
        }
        if (guide.requires.length && !anyTermPresent(text, guide.requires)) {
          rawScore = 0;
          guardApplied = true;
        }
      }
      return {
        guide: guide,
        id: guide.id,
        category: guide.category,
        raw: rawScore,
        rawHits: rawScore > 0 ? raw.hits : [],
        guardApplied: guardApplied,
        base: base,
        isDefault: cat && cat.defaultGuide === guide.id,
        order: guide.order,
        eligible: false,
        total: 0
      };
    });

    rows.forEach(function (row) {
      if (topBase > 0) {
        row.eligible = row.base > 0 || row.raw >= INFER_THRESHOLD;
      } else {
        row.eligible = row.raw >= INFER_THRESHOLD || (context !== null && row.category === context && row.raw > 0);
      }
      if (row.eligible) {
        row.total = row.base + row.raw + (context !== null && row.category === context ? CONTEXT_BOOST : 0);
      }
    });

    const candidates = rows.filter(function (row) { return row.eligible; });
    candidates.sort(function (a, b) {
      if (b.total !== a.total) return b.total - a.total;
      const ctxDiff = (b.category === context ? 1 : 0) - (a.category === context ? 1 : 0);
      if (ctxDiff) return ctxDiff;
      const defDiff = (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0);
      if (defDiff) return defDiff;
      return a.order - b.order;
    });

    return {
      text: text,
      topBase: topBase,
      baseScores: baseScores,
      rows: rows.filter(function (row) { return row.raw > 0 || row.base > 0; }),
      candidates: candidates
    };
  }

  /**
   * 将一段自然语言描述解析为一条逃生指令。
   * 没有把握时返回 matched=false，让界面保留当前指令或展示通用原则，而不是乱给建议。
   */
  function resolve(query, contextCategory) {
    const normalized = normalize(query);
    if (!normalized) {
      return { matched: false, guide: null, category: null, score: 0, reason: 'empty' };
    }
    const scored = scoreAll(query, contextCategory);
    if (!scored.candidates.length) {
      return { matched: false, guide: null, category: null, score: 0, reason: 'no-match', topBase: scored.topBase };
    }
    const best = scored.candidates[0];
    return {
      matched: true,
      guide: best.guide,
      guideId: best.id,
      category: best.category,
      score: best.total,
      reason: 'matched',
      topBase: scored.topBase
    };
  }

  return {
    normalize: normalize,
    resolve: resolve,
    scoreAll: scoreAll,
    getGuide: getGuide,
    getStartGuide: getStartGuide,
    getCategory: getCategory,
    getDefaultGuide: getDefaultGuide,
    guidesOf: guidesOf,
    categories: categories,
    guides: guides,
    totalGuides: guides.length,
    INFER_THRESHOLD: INFER_THRESHOLD,
    CONTEXT_BOOST: CONTEXT_BOOST,
    version: DATA.version
  };
});
