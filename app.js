/*
 * 生路 · 交互控制器
 * 负责：语音识别、语音播报、文字/点选快速查询、指令卡渲染、帮助弹窗与离线注册。
 * 紧急场景的原则：先给答案，少让用户操作；识别不确定时不乱给建议。
 */
(function () {
  'use strict';

  const DATA = window.SHENGLU_DATA;
  const Engine = window.EscapeEngine;
  const ICONS = window.SHENGLU_ICONS;
  const DIALECT_DATA = window.SHENGLU_DIALECTS;
  const NATIVE_BRIDGE = window.ShengluNative || null;
  const STATIC_AUDIO_DATA = (window.SHENGLU_AUDIO && window.SHENGLU_AUDIO.files) ? window.SHENGLU_AUDIO : null;
  let nativeSpeechListener = null;
  let nativeTtsListener = null;

  // Android 原生桥接事件入口。原生侧通过 evaluateJavascript 调用这两个方法，
  // 把 SpeechRecognizer / TextToSpeech 的异步结果送回共享的 Web 状态机。
  window.ShengluNativeEvents = {
    speech: function (payload) {
      if (typeof nativeSpeechListener === 'function') nativeSpeechListener(payload || {});
    },
    tts: function (payload) {
      if (typeof nativeTtsListener === 'function') nativeTtsListener(payload || {});
    }
  };

  if (!DATA || !Engine || !ICONS) {
    const fallback = document.createElement('div');
    fallback.className = 'noscript';
    fallback.textContent = '生路加载失败。若你正处于危险中，请立即拨打 119（火警/救援）、110（报警）或 120（急救）。';
    document.body.appendChild(fallback);
    return;
  }

  const $ = function (id) { return document.getElementById(id); };

  const FALLBACK_DIALECT = {
    id: 'mandarin',
    name: '普通话',
    speechLang: 'zh-CN',
    fallbackLang: 'zh-CN',
    voiceLangs: ['zh-CN'],
    voicePatterns: [],
    shortNote: '普通话语音识别与播报'
  };
  const DIALECTS = (DIALECT_DATA && Array.isArray(DIALECT_DATA.dialects) && DIALECT_DATA.dialects.length)
    ? DIALECT_DATA.dialects
    : [FALLBACK_DIALECT];
  const DIALECT_BY_ID = Object.create(null);
  DIALECTS.forEach(function (dialect) { DIALECT_BY_ID[dialect.id] = dialect; });
  const DEFAULT_DIALECT_ID = (DIALECT_DATA && DIALECT_BY_ID[DIALECT_DATA.defaultId])
    ? DIALECT_DATA.defaultId
    : DIALECTS[0].id;

  const GUIDE_BY_SPEECH = (function () {
    const map = new Map();
    if (DATA.generalGuide && DATA.generalGuide.speech) map.set(DATA.generalGuide.speech, DATA.generalGuide.id);
    Engine.guides.forEach(function (guide) { map.set(guide.speech, guide.id); });
    return map;
  })();

  const els = {
    app: $('app'),
    voiceConsole: $('voiceConsole'),
    statusText: $('statusText'),
    statusHint: $('statusHint'),
    transcript: $('transcript'),
    transcriptLabel: $('transcriptLabel'),
    transcriptText: $('transcriptText'),
    micButton: $('micButton'),
    micCore: $('micCore'),
    micHint: $('micHint'),
    micSub: $('micSub'),
    textForm: $('textForm'),
    textInput: $('textInput'),
    textSubmit: $('textSubmit'),
    scenarioGrid: $('scenarioGrid'),
    guidePanel: $('guidePanel'),
    speakingPill: $('speakingPill'),
    guideScroll: $('guideScroll'),
    guideBadge: $('guideBadge'),
    guideCounter: $('guideCounter'),
    guideTitle: $('guideTitle'),
    guidePrimary: $('guidePrimary'),
    guideSteps: $('guideSteps'),
    guideDonts: $('guideDonts'),
    callNumbers: $('callNumbers'),
    callScript: $('callScript'),
    callNote: $('callNote'),
    followupsSection: $('followupsSection'),
    followupChips: $('followupChips'),
    speakButton: $('speakButton'),
    speakButtonText: $('speakButtonText'),
    stopButton: $('stopButton'),
    rateButton: $('rateButton'),
    floatingMic: $('floatingMic'),
    floatingMicCore: $('floatingMicCore'),
    floatingBubble: $('floatingBubble'),
    floatingBubbleLabel: $('floatingBubbleLabel'),
    floatingBubbleText: $('floatingBubbleText'),
    carModeToggle: $('carModeToggle'),
    carToggleLabel: $('carToggleLabel'),
    carExitButton: $('carExitButton'),
    carIcon: $('carIcon'),
    carExitIcon: $('carExitIcon'),
    toast: $('toast'),
    toastIcon: $('toastIcon'),
    toastText: $('toastText'),
    helpModal: $('helpModal'),
    helpButton: $('helpButton'),
    helpClose: $('helpClose'),
    helpDone: $('helpDone'),
    autoSpeakToggle: $('autoSpeakToggle'),
    autoSpeakIcon: $('autoSpeakIcon'),
    autoSpeakState: $('autoSpeakState'),
    offlineBadge: $('offlineBadge'),
    offlineText: $('offlineText'),
    offlineBanner: $('offlineBanner'),
    dialectIcon: $('dialectIcon'),
    dialectSelect: $('dialectSelect'),
    // 静态图标占位
    helpIcon: $('helpIcon'),
    keyboardIcon: $('keyboardIcon'),
    hotlineIcon: $('hotlineIcon'),
    primaryIcon: $('primaryIcon'),
    dontsIcon: $('dontsIcon'),
    callIcon: $('callIcon'),
    noteIcon: $('noteIcon'),
    speakIcon: $('speakIcon'),
    stopIcon: $('stopIcon'),
    helpDoneIcon: $('helpDoneIcon')
  };

  const STORAGE_AUTO = 'shenglu.autoSpeak.v1';
  const STORAGE_RATE = 'shenglu.rate.v1';
  const STORAGE_DIALECT = 'shenglu.dialect.v1';
  const RATES = [1, 1.25, 1.5];
  const RATE_LABELS = ['1.0×', '1.25×', '1.5×'];
  const RESOLVE_DELAY_MS = 240;
  const SILENCE_MS = 1800;
  const EXAMPLES = '“厨房油锅起火了”　“楼道里全是烟，门把手很烫”　“在山上听到像火车一样的轰鸣”';

  const PHONE_LABELS = {
    '119': '火警 / 救援',
    '110': '报警',
    '120': '急救',
    '12119': '森林火警',
    '96333': '电梯应急救援'
  };

  const RECOGNITION_ERRORS = {
    'not-allowed': '麦克风权限被拒绝。请在浏览器地址栏允许麦克风访问，或直接打字、点选险情。',
    'service-not-allowed': '当前浏览器禁用了语音识别服务。请改用 Chrome / Edge，或直接打字、点选险情。',
    'network': '语音识别需要联网，当前网络不可用。请直接打字或点选险情，逃生方案仍可离线查看。',
    'audio-capture': '没有检测到麦克风。请检查设备连接，或直接打字、点选险情。',
    'language-not-supported': '当前浏览器不支持中文语音识别。请改用 Chrome / Edge，或直接打字、点选险情。',
    'no-speech': '没有听到声音。再点一次麦克风试试，或直接打字、点选险情。',
    'aborted': ''
  };

  const REPEAT_COMMAND_RE = /^(再说一遍|再说一次|再播一遍|再播一次|重播|重复一下|重复一遍|没听清|听不清|再讲一遍|再说下)[。.!！?？]*$/;

  const state = {
    guide: null,
    category: null,
    lastQuery: null,
    voice: 'idle', // idle | listening | processing | speaking
    liveText: '',
    autoSpeak: true,
    rateIndex: 0,
    dialectId: DEFAULT_DIALECT_ID,
    ttsStatus: { enabled: false, dialects: {}, loaded: false },
    remoteTtsFailed: {},
    ttsPreparing: false,
    carMode: false,
    wakeLock: null,
    requestSeq: 0,
    activeSpeechText: '',
    modalOpen: false,
    lastFocusedBeforeModal: null,
    toastTimer: null,
    toastHideTimer: null
  };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function svgIcon(name) {
    return '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (ICONS[name] || '') + '</svg>';
  }

  function setIcon(el, name) {
    if (el) el.innerHTML = svgIcon(name);
  }

  function safeRead(key) {
    try { return window.localStorage.getItem(key); } catch (err) { return null; }
  }

  function safeWrite(key, value) {
    try { window.localStorage.setItem(key, value); } catch (err) { /* 隐私模式或禁用存储时忽略 */ }
  }

  function normalizeDialectId(value) {
    return DIALECT_BY_ID[value] ? value : DEFAULT_DIALECT_ID;
  }

  function getDialect(id) {
    return DIALECT_BY_ID[id || state.dialectId] || DIALECTS[0];
  }

  function getSpeechLang() {
    const dialect = getDialect();
    const base = dialect.speechLang || 'zh-CN';
    if (!dialect.speechLangFallback) return base;
    if (NATIVE_BRIDGE) return dialect.speechLangFallback;
    // Chromium 的 Web Speech 使用 yue-Hant-HK；Safari/WebKit 系更常用 zh-HK。
    const ua = navigator.userAgent || '';
    const chromiumLike = /Chrome|Chromium|CriOS|Edg|OPR|SamsungBrowser/.test(ua);
    return chromiumLike ? base : dialect.speechLangFallback;
  }

  function dialectMicSub(dialect) {
    if (dialect.id === 'mandarin') return '中文语音 · 说完自动识别';
    if (dialect.id === 'cantonese') return '粤语语音 · 说完自动识别';
    return dialect.name + ' · 带口音的普通话识别';
  }

  function recognitionErrorMessage(code) {
    if (NATIVE_BRIDGE) {
      if (code === 'not-allowed') return '麦克风权限被拒绝。请在系统设置中允许生路使用麦克风，或直接打字、点选险情。';
      if (code === 'service-not-allowed') return '当前设备的语音识别服务不可用。请检查系统语音服务设置，或直接打字、点选险情。';
      if (code === 'language-not-supported') {
        const dialect = getDialect();
        return dialect.id === 'mandarin'
          ? '当前设备的语音识别不支持中文。请直接打字、点选险情。'
          : '当前设备的语音识别不支持' + dialect.name + '。请改用普通话模式，或直接打字、点选险情。';
      }
    }
    if (code === 'language-not-supported') {
      const dialect = getDialect();
      if (dialect.id !== 'mandarin') {
        return '当前浏览器不支持' + dialect.name + '语音识别。请改用普通话模式，或直接打字、点选险情。';
      }
    }
    return RECOGNITION_ERRORS[code] || '语音识别出错，请再试一次，或直接打字、点选险情。';
  }

  function remoteTtsInfoFor(dialect) {
    if (!dialect || !state.ttsStatus || !state.ttsStatus.enabled) return null;
    const info = state.ttsStatus.dialects && state.ttsStatus.dialects[dialect.id];
    if (!info || !info.available) return null;
    return info;
  }

  function staticAudioFor(dialect, text) {
    if (!dialect || !STATIC_AUDIO_DATA || !STATIC_AUDIO_DATA.files) return null;
    const files = STATIC_AUDIO_DATA.files[dialect.id];
    if (!files || typeof files !== 'object') return null;
    const guideId = GUIDE_BY_SPEECH.get(String(text || '').trim());
    if (!guideId) return null;
    const url = files[guideId];
    return (typeof url === 'string' && url) ? url : null;
  }

  function staticAudioAvailableForDialect(dialect) {
    if (!dialect || !STATIC_AUDIO_DATA || !STATIC_AUDIO_DATA.files) return false;
    const files = STATIC_AUDIO_DATA.files[dialect.id];
    return !!(files && typeof files === 'object' && Object.keys(files).length > 0);
  }

  function onlineTtsAvailableFor(dialect) {
    if (!dialect || navigator.onLine === false) return false;
    if (state.remoteTtsFailed && state.remoteTtsFailed[dialect.id]) return false;
    return !!remoteTtsInfoFor(dialect);
  }

  function remoteTtsAvailableFor(dialect) {
    return staticAudioAvailableForDialect(dialect) || onlineTtsAvailableFor(dialect);
  }

  function localDialectVoiceAvailable(dialect) {
    return !!(SpeechOut && SpeechOut.supported && SpeechOut.hasDialectVoice && SpeechOut.hasDialectVoice(dialect));
  }

  function dialectPlaybackTag(dialect) {
    if (!dialect || dialect.id === 'mandarin') return '';
    if (remoteTtsAvailableFor(dialect)) return '方言播报';
    if (localDialectVoiceAvailable(dialect)) return '本机方言播报';
    return '播报普通话';
  }

  async function loadTtsStatus() {
    if (NATIVE_BRIDGE || navigator.onLine === false) {
      state.ttsStatus = { enabled: false, dialects: {}, loaded: true };
      syncChrome();
      syncVoiceUI();
      return;
    }
    let next = { enabled: false, dialects: {}, loaded: true };
    try {
      const response = await fetch('./api/tts/status', { cache: 'no-store' });
      if (!response.ok) throw new Error('status_' + response.status);
      const data = await response.json();
      next = {
        enabled: !!data.enabled,
        dialects: data.dialects && typeof data.dialects === 'object' ? data.dialects : {},
        loaded: true
      };
    } catch (err) {
      next = { enabled: false, dialects: {}, loaded: true };
    }
    state.ttsStatus = next;
    state.ttsStatus.loaded = true;
    syncChrome();
    syncVoiceUI();
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function pad2(number) {
    return String(number).padStart(2, '0');
  }

  /* ───────────────────────── 提示条 ───────────────────────── */

  function hideToast() {
    if (state.toastHideTimer) window.clearTimeout(state.toastHideTimer);
    els.toast.classList.remove('is-visible');
    state.toastHideTimer = window.setTimeout(function () {
      els.toast.hidden = true;
    }, 220);
  }

  function showToast(message, type, duration) {
    if (!message) return;
    const kind = type || 'info';
    els.toast.hidden = false;
    els.toast.dataset.type = kind;
    els.toastText.textContent = message;
    setIcon(els.toastIcon, kind === 'error' ? 'alert' : (kind === 'success' ? 'check' : 'info'));
    // 先取消隐藏，再在下一帧加类，保证过渡动画生效。
    window.requestAnimationFrame(function () {
      els.toast.classList.add('is-visible');
    });
    if (state.toastTimer) window.clearTimeout(state.toastTimer);
    if (state.toastHideTimer) window.clearTimeout(state.toastHideTimer);
    state.toastTimer = window.setTimeout(hideToast, duration || 4200);
  }

  /* ───────────────────────── 语音播报（TTS） ───────────────────────── */

  const SpeechOut = (function () {
    const synth = ('speechSynthesis' in window) ? window.speechSynthesis : null;
    const webSupported = !!(synth && typeof window.SpeechSynthesisUtterance === 'function');
    const nativeTts = (NATIVE_BRIDGE && typeof NATIVE_BRIDGE.speak === 'function' && typeof NATIVE_BRIDGE.stopSpeaking === 'function')
      ? NATIVE_BRIDGE
      : null;
    const supported = webSupported || !!nativeTts;
    let voices = [];
    let token = 0;
    let startTimer = null;
    let nativeTtsId = null;

    function loadVoices() {
      if (!webSupported) return;
      try { voices = synth.getVoices() || []; } catch (err) { voices = []; }
    }

    const STANDARD_VOICE_PREFS = [/xiaoxiao/i, /xiaoyi/i, /yunxi/i, /yunyang/i, /xiaohan/i, /huihui/i, /yaoyao/i, /kangkang/i, /ting-?ting/i, /mei-?jia/i, /sin-?ji/i, /google.*(普通话|中文)/i];

    function liveVoices() {
      if (!webSupported) return [];
      let list = [];
      try { list = synth.getVoices() || []; } catch (err) { list = []; }
      return list.length ? list : voices;
    }

    function isChineseVoice(voice) {
      return /^zh([-_]|$)/i.test(voice.lang || '') || /^yue([-_]|$)/i.test(voice.lang || '') || /chinese|中文|普通话|国语|粤语|粵語|cantonese/i.test(voice.name || '');
    }

    function voiceMatchesDialect(voice, dialect) {
      const lang = String(voice.lang || '').toLowerCase();
      const langs = dialect.voiceLangs || [];
      for (let i = 0; i < langs.length; i += 1) {
        const tag = String(langs[i]).toLowerCase();
        if (lang === tag || lang.indexOf(tag + '-') === 0 || lang.indexOf(tag + '_') === 0) return true;
      }
      const patterns = dialect.voicePatterns || [];
      for (let i = 0; i < patterns.length; i += 1) {
        try {
          if (patterns[i] && patterns[i].test(voice.name || '')) return true;
        } catch (err) { /* 忽略非法正则 */ }
      }
      return false;
    }

    function pickDialectVoice(dialect) {
      if (!webSupported) return null;
      const zh = liveVoices().filter(isChineseVoice);
      if (!zh.length) return null;

      const matching = zh.filter(function (voice) { return voiceMatchesDialect(voice, dialect); });
      if (matching.length) {
        for (let i = 0; i < STANDARD_VOICE_PREFS.length; i += 1) {
          const found = matching.find(function (voice) { return STANDARD_VOICE_PREFS[i].test(voice.name || ''); });
          if (found) return found;
        }
        return matching.find(function (voice) { return voice.localService; }) || matching[0];
      }

      // 没有对应方言语音时回退到标准普通话，而不是硬用别的方言朗读标准中文。
      const standard = zh.filter(function (voice) {
        return /^zh[-_](cn|hans|sg)/i.test(voice.lang || '') || /simplified|prc|普通话|mandarin/i.test(voice.name || '');
      });
      const pool = standard.length ? standard : zh;
      for (let i = 0; i < STANDARD_VOICE_PREFS.length; i += 1) {
        const found = pool.find(function (voice) { return STANDARD_VOICE_PREFS[i].test(voice.name || ''); });
        if (found) return found;
      }
      return pool.find(function (voice) { return voice.localService; }) || pool[0] || null;
    }

    function hasDialectVoice(dialect) {
      if (!webSupported) return false;
      const target = dialect || getDialect();
      return liveVoices().filter(isChineseVoice).some(function (voice) {
        return voiceMatchesDialect(voice, target);
      });
    }

    function splitText(text) {
      const parts = String(text || '').match(/[^。！？!?；;]+[。！？!?；;]?/g) || [];
      return parts.map(function (part) { return part.trim(); }).filter(Boolean);
    }

    function clearStartTimer() {
      if (startTimer) {
        window.clearTimeout(startTimer);
        startTimer = null;
      }
    }

    let remoteAudio = null;
    let remoteAudioUrl = '';
    let remoteAbort = null;
    let remoteActive = false;

    function cleanupRemoteAudio() {
      if (remoteAbort) {
        try { remoteAbort.abort(); } catch (err) { /* 忽略 */ }
        remoteAbort = null;
      }
      if (remoteAudio) {
        remoteAudio.onplaying = null;
        remoteAudio.onended = null;
        remoteAudio.onerror = null;
        try { remoteAudio.pause(); } catch (err) { /* 忽略 */ }
        try {
          remoteAudio.removeAttribute('src');
          remoteAudio.load();
        } catch (err) { /* 忽略 */ }
        remoteAudio = null;
      }
      if (remoteAudioUrl) {
        try { URL.revokeObjectURL(remoteAudioUrl); } catch (err) { /* 忽略 */ }
        remoteAudioUrl = '';
      }
      remoteActive = false;
    }

    function stopNativeTts() {
      if (nativeTts) {
        try { nativeTts.stopSpeaking(); } catch (err) { /* 忽略 */ }
      }
      nativeTtsId = null;
    }

    function stop() {
      token += 1;
      clearStartTimer();
      state.ttsPreparing = false;
      cleanupRemoteAudio();
      stopNativeTts();
      if (webSupported) {
        try { synth.cancel(); } catch (err) { /* 忽略 */ }
      }
      if (state.voice === 'speaking') {
        state.voice = 'idle';
        syncVoiceUI();
      }
    }

    function beginSpeech() {
      token += 1;
      clearStartTimer();
      state.ttsPreparing = false;
      cleanupRemoteAudio();
      stopNativeTts();
      if (webSupported) {
        try { synth.cancel(); } catch (err) { /* 忽略 */ }
      }
      return token;
    }

    function startNativeTts(text, myToken) {
      state.ttsPreparing = false;
      state.voice = 'speaking';
      syncVoiceUI();
      nativeTtsId = String(myToken);
      try {
        nativeTts.speak(String(text || ''), getSpeechLang(), RATES[state.rateIndex] || 1, nativeTtsId);
      } catch (err) {
        nativeTtsId = null;
        token += 1;
        if (state.voice === 'speaking') {
          state.voice = 'idle';
          syncVoiceUI();
        }
        showToast('语音播报启动失败，请直接阅读右侧文字指令。', 'error', 4500);
      }
    }

    function startLocalSpeech(text, myToken) {
      const parts = splitText(text);
      if (!parts.length) {
        state.voice = 'idle';
        state.ttsPreparing = false;
        syncVoiceUI();
        return false;
      }
      if (nativeTts) {
        startNativeTts(text, myToken);
        return true;
      }
      state.ttsPreparing = false;
      state.voice = 'speaking';
      syncVoiceUI();

      let index = 0;

      function finish() {
        if (myToken !== token) return;
        clearStartTimer();
        if (state.voice === 'speaking') {
          state.voice = 'idle';
          syncVoiceUI();
        }
      }

      function speakNext() {
        if (myToken !== token) return;
        if (index >= parts.length) {
          finish();
          return;
        }
        let utterance;
        try {
          utterance = new window.SpeechSynthesisUtterance(parts[index]);
        } catch (err) {
          finish();
          showToast('语音播报启动失败，请直接阅读右侧文字指令。', 'error', 4500);
          return;
        }
        index += 1;
        const dialect = getDialect();
        const voice = pickDialectVoice(dialect);
        utterance.lang = (voice && voice.lang) || dialect.fallbackLang || 'zh-CN';
        utterance.rate = RATES[state.rateIndex] || 1;
        utterance.pitch = 1;
        utterance.volume = 1;
        if (voice) {
          try { utterance.voice = voice; } catch (err) { /* 部分浏览器只读，忽略 */ }
        }
        utterance.onstart = function () {
          if (myToken !== token) return;
          state.voice = 'speaking';
          syncVoiceUI();
        };
        utterance.onend = function () {
          if (myToken !== token) return;
          speakNext();
        };
        utterance.onerror = function (event) {
          if (myToken !== token) return;
          const reason = event && event.error;
          if (reason === 'interrupted' || reason === 'canceled') return;
          token += 1;
          if (state.voice === 'speaking') {
            state.voice = 'idle';
            syncVoiceUI();
          }
          showToast('语音播报没有成功，请直接阅读右侧文字指令。', 'error', 4500);
        };
        try {
          synth.speak(utterance);
        } catch (err) {
          finish();
          showToast('语音播报启动失败，请直接阅读右侧文字指令。', 'error', 4500);
        }
      }

      // Chrome / Edge 在 cancel() 之后立即 speak() 偶发不发声，留一个很短的间隔。
      startTimer = window.setTimeout(speakNext, 50);
      return true;
    }

    function playAudioSource(src, myToken, dialect, text) {
      if (myToken !== token) return;
      const audio = new Audio();
      remoteAudio = audio;
      remoteAudioUrl = src && src.indexOf('blob:') === 0 ? src : '';
      audio.preload = 'auto';
      audio.playbackRate = RATES[state.rateIndex] || 1;
      audio.onplaying = function () {
        if (myToken !== token) return;
        state.ttsPreparing = false;
        state.voice = 'speaking';
        syncVoiceUI();
      };
      audio.onended = function () {
        if (myToken !== token) return;
        finishRemote(myToken);
      };
      audio.onerror = function () {
        if (myToken !== token) return;
        failRemote(dialect, text, myToken);
      };
      audio.src = src;
      let playResult = null;
      try {
        playResult = audio.play();
      } catch (err) {
        failRemote(dialect, text, myToken);
        return;
      }
      if (playResult && typeof playResult.catch === 'function') {
        playResult.catch(function (err) {
          if (myToken !== token) return;
          if (err && err.name === 'AbortError') return;
          failRemote(dialect, text, myToken);
        });
      }
    }

    function startStaticSpeech(url, dialect, text, myToken) {
      state.ttsPreparing = false;
      state.voice = 'speaking';
      remoteActive = true;
      syncVoiceUI();
      playAudioSource(url, myToken, dialect, text);
    }

    function finishRemote(myToken) {
      if (myToken !== token) return;
      cleanupRemoteAudio();
      state.ttsPreparing = false;
      if (state.voice === 'speaking') {
        state.voice = 'idle';
        syncVoiceUI();
      }
    }

    function failRemote(dialect, text, myToken) {
      if (myToken !== token) return;
      if (!state.remoteTtsFailed || typeof state.remoteTtsFailed !== 'object') state.remoteTtsFailed = {};
      state.remoteTtsFailed[dialect.id] = true;
      token += 1;
      const newToken = token;
      cleanupRemoteAudio();
      state.ttsPreparing = false;
      const fallbackToLocalDialect = supported && hasDialectVoice(dialect);
      showToast(
        dialect.name + '方言语音暂时不可用，已回退' + (fallbackToLocalDialect ? '本机' + dialect.name + '语音' : '普通话语音') + '播报。',
        'info',
        5200
      );
      if (supported) {
        if (webSupported) {
          try { synth.cancel(); } catch (err) { /* 忽略 */ }
        }
        stopNativeTts();
        startLocalSpeech(text, newToken);
      } else {
        state.voice = 'idle';
        syncVoiceUI();
      }
    }

    function startRemoteSpeech(dialect, text, myToken) {
      state.ttsPreparing = true;
      state.voice = 'speaking';
      remoteActive = true;
      syncVoiceUI();

      let controller = null;
      if (typeof AbortController !== 'undefined') {
        controller = new AbortController();
        remoteAbort = controller;
      }
      const url = './api/tts?dialect=' + encodeURIComponent(dialect.id) + '&text=' + encodeURIComponent(text);
      fetch(url, { cache: 'no-store', signal: controller ? controller.signal : undefined })
        .then(function (response) {
          if (!response.ok) throw new Error('tts_http_' + response.status);
          return response.blob();
        })
        .then(function (blob) {
          if (myToken !== token) return;
          if (!blob || blob.size < 512) throw new Error('tts_empty_audio');
          remoteAbort = null;
          const objectUrl = URL.createObjectURL(blob);
          playAudioSource(objectUrl, myToken, dialect, text);
        })
        .catch(function (err) {
          if (myToken !== token) return;
          if (err && err.name === 'AbortError') return;
          failRemote(dialect, text, myToken);
        });
    }

    function isRemoteActive() {
      return remoteActive;
    }

    function setPlaybackRate(rate) {
      if (!remoteActive) return false;
      if (remoteAudio) {
        try { remoteAudio.playbackRate = rate; } catch (err) { /* 忽略 */ }
      }
      return true;
    }

    function speak(text) {
      if (!String(text || '').trim()) return false;
      const dialect = getDialect();
      const staticUrl = staticAudioFor(dialect, text);
      const useOnline = !staticUrl && onlineTtsAvailableFor(dialect);
      const myToken = beginSpeech();
      if (staticUrl) {
        startStaticSpeech(staticUrl, dialect, text, myToken);
        return true;
      }
      if (useOnline) {
        startRemoteSpeech(dialect, text, myToken);
        return true;
      }
      if (!supported) {
        state.voice = 'idle';
        syncVoiceUI();
        showToast('当前浏览器不支持语音播报，请阅读右侧文字指令。', 'error', 5000);
        return false;
      }
      return startLocalSpeech(text, myToken);
    }

    loadVoices();
    if (webSupported && typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', loadVoices);
    }
    if (webSupported) {
      // 有的浏览器首次 getVoices() 为空，稍后再取一次。
      window.setTimeout(loadVoices, 350);
    }
    if (nativeTts) {
      nativeTtsListener = function (payload) {
        if (!payload) return;
        const type = payload.type;
        const id = payload.id != null ? String(payload.id) : '';
        if (!nativeTtsId || id !== nativeTtsId || nativeTtsId !== String(token)) return;
        if (type === 'start') {
          state.voice = 'speaking';
          syncVoiceUI();
        } else if (type === 'end') {
          nativeTtsId = null;
          if (state.voice === 'speaking') {
            state.voice = 'idle';
            syncVoiceUI();
          }
        } else if (type === 'error') {
          nativeTtsId = null;
          token += 1;
          if (state.voice === 'speaking') {
            state.voice = 'idle';
            syncVoiceUI();
          }
          showToast('语音播报没有成功，请直接阅读右侧文字指令。', 'error', 4500);
        }
      };
    }

    return {
      get supported() { return supported || remoteTtsAvailableFor(getDialect()); },
      speak: speak,
      stop: stop,
      hasDialectVoice: hasDialectVoice,
      isRemoteActive: isRemoteActive,
      setPlaybackRate: setPlaybackRate,
      getVoices: function () { return voices; }
    };
  })();

  function say(text) {
    state.activeSpeechText = text;
    return SpeechOut.speak(text);
  }

  /* ───────────────────────── 语音识别（ASR） ───────────────────────── */

  const SpeechRec = (function () {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    const NATIVE_ASR = (NATIVE_BRIDGE && typeof NATIVE_BRIDGE.startListening === 'function'
      && typeof NATIVE_BRIDGE.stopListening === 'function'
      && typeof NATIVE_BRIDGE.cancelListening === 'function')
      ? NATIVE_BRIDGE
      : null;
    const supported = !!Ctor || !!NATIVE_ASR;
    const FATAL_ERRORS = ['not-allowed', 'service-not-allowed', 'network', 'audio-capture', 'language-not-supported'];

    let rec = null;
    let active = false;
    let sessionId = 0;
    let sessionHandled = true;
    let finalText = '';
    let interimText = '';
    let errorCode = null;
    let silenceTimer = null;

    function clearSilence() {
      if (silenceTimer) {
        window.clearTimeout(silenceTimer);
        silenceTimer = null;
      }
    }

    function armSilence() {
      clearSilence();
      silenceTimer = window.setTimeout(function () {
        silenceTimer = null;
        if (!active) return;
        try { rec.stop(); } catch (err) { /* 忽略 */ }
      }, SILENCE_MS);
    }

    function finishSession(text) {
      if (sessionHandled) return;
      sessionHandled = true;
      active = false;
      clearSilence();
      const err = errorCode;
      errorCode = null;
      rec = null;
      const cleaned = (text || '').trim();

      if (cleaned) {
        state.liveText = '';
        state.voice = 'idle';
        submitRecognizedText(cleaned);
        return;
      }

      if (state.voice === 'listening') {
        state.voice = 'idle';
        state.liveText = '';
        syncVoiceUI();
      }
      if (err && err !== 'aborted') {
        showToast(recognitionErrorMessage(err), 'error', 6500);
      } else if (!err) {
        showToast('没有听到声音。再点一次麦克风试试，或直接打字、点选险情。', 'info', 4500);
      }
    }

    function start() {
      if (!supported) {
        showToast('当前浏览器不支持语音识别。请改用 Chrome / Edge，或直接打字、点选险情。', 'error', 6500);
        els.textInput.focus();
        return false;
      }
      if (state.voice === 'processing') return false;

      // 开始听之前打断播报，实现“随时插话”。
      SpeechOut.stop();
      if (state.voice === 'listening') return true;

      if (NATIVE_ASR) {
        sessionId += 1;
        sessionHandled = false;
        active = true;
        finalText = '';
        interimText = '';
        errorCode = null;
        state.liveText = '';
        state.activeSpeechText = '';
        state.voice = 'listening';
        syncVoiceUI();
        try {
          NATIVE_ASR.startListening(getSpeechLang());
        } catch (err) {
          active = false;
          sessionHandled = true;
          state.voice = 'idle';
          syncVoiceUI();
          showToast('语音识别没有启动成功，请再试一次，或直接打字、点选险情。', 'error', 5000);
          return false;
        }
        return true;
      }

      sessionId += 1;
      const sid = sessionId;
      sessionHandled = false;
      active = true;
      finalText = '';
      interimText = '';
      errorCode = null;
      state.liveText = '';
      state.activeSpeechText = '';

      let instance;
      try {
        instance = new Ctor();
      } catch (err) {
        active = false;
        sessionHandled = true;
        showToast('语音识别没有启动成功，请再试一次，或直接打字、点选险情。', 'error', 5000);
        return false;
      }
      rec = instance;
      instance.lang = getSpeechLang();
      instance.continuous = true;
      instance.interimResults = true;
      instance.maxAlternatives = 1;

      instance.onstart = function () {
        if (sid !== sessionId) return;
        setSessionListening();
      };

      instance.onresult = function (event) {
        if (sid !== sessionId) return;
        finalText = '';
        interimText = '';
        const results = event.results || [];
        for (let i = 0; i < results.length; i += 1) {
          const result = results[i];
          const alt = result && result[0];
          const chunk = (alt && alt.transcript) ? alt.transcript : '';
          if (result && result.isFinal) finalText += chunk;
          else interimText += chunk;
        }
        state.liveText = (finalText + interimText).trim();
        if (state.voice !== 'listening') {
          state.voice = 'listening';
        }
        syncVoiceUI();
        if (state.liveText) armSilence();
      };

      instance.onerror = function (event) {
        if (sid !== sessionId) return;
        errorCode = (event && event.error) || 'unknown';
        // 某些实现触发致命错误后不会调用 onend，加一个兜底，避免麦克风状态卡住。
        if (FATAL_ERRORS.indexOf(errorCode) !== -1) {
          window.setTimeout(function () {
            if (sid === sessionId && active) {
              try { instance.abort(); } catch (err) { /* 忽略 */ }
              finishSession('');
            }
          }, 550);
        }
      };

      instance.onend = function () {
        if (sid !== sessionId) return;
        finishSession((finalText + interimText).trim());
      };

      state.voice = 'listening';
      state.liveText = '';
      syncVoiceUI();

      try {
        instance.start();
      } catch (err) {
        if (err && err.name === 'InvalidStateError') {
          // 已经在启动中，保持 listening 状态即可。
          return true;
        }
        active = false;
        sessionHandled = true;
        rec = null;
        state.voice = 'idle';
        syncVoiceUI();
        showToast('语音识别没有启动成功，请再试一次，或直接打字、点选险情。', 'error', 5000);
        return false;
      }
      return true;
    }

    function stop() {
      if (NATIVE_ASR) {
        if (active) {
          clearSilence();
          try { NATIVE_ASR.stopListening(); } catch (err) { /* 忽略 */ }
        }
        return;
      }
      if (active && rec) {
        clearSilence();
        try { rec.stop(); } catch (err) { /* 忽略 */ }
      }
    }

    function cancel() {
      if (NATIVE_ASR) {
        sessionId += 1;
        sessionHandled = true;
        active = false;
        clearSilence();
        if (state.voice === 'listening') {
          state.voice = 'idle';
          state.liveText = '';
          syncVoiceUI();
        }
        try { NATIVE_ASR.cancelListening(); } catch (err) { /* 忽略 */ }
        return;
      }
      if (!active && !rec) {
        if (state.voice === 'listening') {
          state.voice = 'idle';
          state.liveText = '';
          syncVoiceUI();
        }
        return;
      }
      sessionId += 1;
      sessionHandled = true;
      active = false;
      clearSilence();
      const current = rec;
      rec = null;
      if (current) {
        try { current.abort(); } catch (err) { /* 忽略 */ }
      }
      if (state.voice === 'listening') {
        state.voice = 'idle';
        state.liveText = '';
        syncVoiceUI();
      }
    }

    if (NATIVE_ASR) {
      nativeSpeechListener = function (payload) {
        if (!active || !payload) return;
        const type = payload.type;
        if (type === 'partial') {
          interimText = String(payload.text || '').trim();
          finalText = '';
          state.liveText = interimText;
          if (state.voice !== 'listening') state.voice = 'listening';
          syncVoiceUI();
        } else if (type === 'final') {
          finalText = String(payload.text || '').trim();
          interimText = '';
          finishSession(finalText);
        } else if (type === 'error') {
          errorCode = payload.error || 'unknown';
          finishSession('');
        } else if (type === 'end') {
          finishSession((finalText + interimText).trim());
        }
      };
    }

    return {
      supported: supported,
      start: start,
      stop: stop,
      cancel: cancel,
      isActive: function () { return active; }
    };
  })();

  function setSessionListening() {
    if (state.voice !== 'listening') {
      state.voice = 'listening';
      syncVoiceUI();
    }
  }

  /* ───────────────────────── 界面同步 ───────────────────────── */

  function updateSpeakButton() {
    const supported = SpeechOut.supported;
    els.speakButton.disabled = !supported;
    els.rateButton.disabled = !supported;
    els.rateButton.textContent = RATE_LABELS[state.rateIndex];
    if (!supported) {
      els.speakButtonText.textContent = '设备不支持播报';
    } else if (state.voice === 'speaking') {
      els.speakButtonText.textContent = '重新播报';
    } else {
      els.speakButtonText.textContent = state.autoSpeak ? '再播一遍' : '播报指令';
    }
  }

  function syncChrome() {
    const dialect = getDialect();
    if (els.dialectSelect) {
      if (els.dialectSelect.value !== dialect.id) els.dialectSelect.value = dialect.id;
      const picker = els.dialectSelect.closest('.dialect-picker');
      if (picker) {
        picker.title = dialect.name + '：' + dialect.shortNote + '；播报优先使用本机方言语音，没有则用普通话。';
      }
    }

    const autoActive = state.autoSpeak && SpeechOut.supported;
    els.autoSpeakToggle.disabled = !SpeechOut.supported;
    els.autoSpeakToggle.setAttribute('aria-pressed', autoActive ? 'true' : 'false');
    els.autoSpeakToggle.classList.toggle('is-off', !autoActive);
    els.autoSpeakToggle.title = !SpeechOut.supported
      ? '当前浏览器不支持语音播报'
      : (state.autoSpeak ? '自动播报已开启，点击关闭' : '自动播报已关闭，点击开启');
    els.autoSpeakToggle.setAttribute('aria-label', !SpeechOut.supported
      ? '自动播报不可用'
      : (state.autoSpeak ? '自动播报已开启，点击关闭' : '自动播报已关闭，点击开启'));
    setIcon(els.autoSpeakIcon, autoActive ? 'speaker' : 'speakerOff');
    els.autoSpeakState.textContent = !SpeechOut.supported ? '不可用' : (state.autoSpeak ? '开' : '关');

    const offline = navigator.onLine === false;
    els.offlineBadge.classList.toggle('is-offline', offline);
    els.offlineText.textContent = offline ? '当前离线 · 逃生方案仍可查' : (Engine.totalGuides + ' 个困境 · 方案离线可用');
    if (els.offlineBanner) els.offlineBanner.hidden = !offline;
  }

  function setTranscript(label, text, muted) {
    els.transcriptLabel.textContent = label;
    els.transcriptText.textContent = text;
    els.transcript.classList.toggle('is-muted', !!muted);
  }

  function syncVoiceUI() {
    const mode = state.voice;
    const listening = mode === 'listening';
    const canListen = SpeechRec.supported;
    const dialect = getDialect();

    els.voiceConsole.dataset.state = mode;
    els.voiceConsole.classList.toggle('is-unsupported', !canListen);
    els.micButton.disabled = mode === 'processing';
    els.floatingMic.disabled = mode === 'processing';
    els.micButton.setAttribute('aria-pressed', listening ? 'true' : 'false');
    els.floatingMic.setAttribute('aria-pressed', listening ? 'true' : 'false');
    els.micButton.setAttribute('aria-label', listening ? '结束语音输入' : '开始语音描述险情');
    els.floatingMic.setAttribute('aria-label', listening ? '结束语音输入' : '开始语音描述险情');
    els.floatingMic.classList.toggle('is-listening', listening);
    els.floatingMic.classList.toggle('is-speaking', mode === 'speaking');

    els.speakingPill.hidden = mode !== 'speaking' || state.ttsPreparing;
    els.stopButton.disabled = mode !== 'speaking' || !SpeechOut.supported;
    updateSpeakButton();

    if (mode === 'listening') {
      els.statusText.textContent = '正在听你说';
      els.statusHint.textContent = dialect.id === 'mandarin' ? '说完停顿一下，或再点一次结束' : dialect.name + '模式 · 说完停顿或再点一次';
      if (state.liveText) setTranscript('正在听', state.liveText, false);
      else setTranscript('正在听', '请直接说：在哪里、发生了什么…', true);
      els.micHint.textContent = '正在听…';
      els.micSub.textContent = dialectMicSub(dialect);
      syncFloatingBubble();
      return;
    }

    if (mode === 'processing') {
      els.statusText.textContent = '正在辨别险情';
      els.statusHint.textContent = '马上给出对应指令';
      const text = state.liveText || (state.lastQuery && state.lastQuery.text) || '';
      setTranscript('识别到', text, false);
      els.micHint.textContent = '正在辨别险情…';
      els.micSub.textContent = '马上就好，请稍等';
      syncFloatingBubble();
      return;
    }

    if (mode === 'speaking') {
      if (state.ttsPreparing) {
        els.statusText.textContent = '正在准备方言语音';
        els.statusHint.textContent = '首次加载稍慢，马上开始播报';
        if (state.lastQuery) setTranscript(state.lastQuery.label, state.lastQuery.text, false);
        els.micHint.textContent = '正在准备方言语音…';
        els.micSub.textContent = '点麦克风可取消';
        syncFloatingBubble();
        return;
      }
      els.statusText.textContent = '正在播报指令';
      els.statusHint.textContent = '点麦克风可随时打断';
      if (state.lastQuery) setTranscript(state.lastQuery.label, state.lastQuery.text, false);
      els.micHint.textContent = '正在播报…';
      els.micSub.textContent = '点麦克风可打断，直接追问';
      syncFloatingBubble();
      return;
    }

    // idle
    if (state.lastQuery) {
      els.statusText.textContent = '指令已就绪';
      if (!canListen) {
        els.statusHint.textContent = '此浏览器不支持语音识别，请打字或点选';
      } else if (!SpeechOut.supported) {
        els.statusHint.textContent = '此浏览器不支持语音播报，请阅读指令卡';
      } else if (dialect.id !== 'mandarin') {
        els.statusHint.textContent = dialect.name + ' · ' + dialectPlaybackTag(dialect);
      } else if (!state.autoSpeak) {
        els.statusHint.textContent = '自动播报已关闭，可点右侧「播报指令」';
      } else {
        els.statusHint.textContent = '可以继续追问，或再点一次播报';
      }
      setTranscript(state.lastQuery.label, state.lastQuery.text, false);
      if (canListen) {
        els.micHint.textContent = '按一下，继续问';
        els.micSub.textContent = '可以直接补充：“门把手很烫”';
      } else {
        els.micHint.textContent = '当前浏览器不支持语音识别';
        els.micSub.textContent = '请用 Chrome / Edge，或直接打字';
      }
    } else {
      els.statusText.textContent = '语音待命';
      els.statusHint.textContent = canListen
        ? (dialect.id === 'mandarin'
          ? (state.carMode ? '点击大麦克风，直接说' : '点击麦克风，或直接打字')
          : dialect.name + '模式 · ' + dialectPlaybackTag(dialect) + (state.carMode ? ' · 点击麦克风直接说' : ' · 点击麦克风或打字'))
        : '此浏览器不支持语音识别，请打字或点选';
      setTranscript('试着说', EXAMPLES, true);
      if (canListen) {
        els.micHint.textContent = '按一下，直接说';
        els.micSub.textContent = dialectMicSub(dialect);
      } else {
        els.micHint.textContent = '当前浏览器不支持语音识别';
        els.micSub.textContent = '请用 Chrome / Edge，或直接打字';
      }
    }
    syncFloatingBubble();
  }

  function syncFloatingBubble() {
    if (!els.floatingBubble) return;
    const mode = state.voice;
    const show = !els.floatingMic.hidden && (mode === 'listening' || mode === 'processing');
    els.floatingBubble.hidden = !show;
    if (!show) return;
    if (mode === 'listening') {
      els.floatingBubbleLabel.textContent = '正在听';
      els.floatingBubbleText.textContent = state.liveText || '请直接说，说完会自动识别…';
    } else {
      els.floatingBubbleLabel.textContent = '正在辨别险情';
      els.floatingBubbleText.textContent = state.liveText || (state.lastQuery && state.lastQuery.text) || '马上就好…';
    }
  }

  /* ───────────────────────── 内容渲染 ───────────────────────── */

  function renderScenarioCards() {
    els.scenarioGrid.innerHTML = Engine.categories.map(function (cat) {
      return '<button class="scenario-card" type="button" data-category="' + esc(cat.id) + '" data-guide-id="' + esc(cat.defaultGuide) + '" style="--card-accent:' + esc(cat.accent) + '" title="' + esc(cat.name + '：' + cat.hint) + '">' +
        '<span class="scenario-icon" aria-hidden="true">' + svgIcon(cat.icon) + '</span>' +
        '<span class="scenario-copy"><span class="scenario-name">' + esc(cat.name) + '</span><span class="scenario-hint">' + esc(cat.hint) + '</span></span>' +
        '</button>';
    }).join('');
  }

  function renderGuide(guide) {
    const category = guide.category ? Engine.getCategory(guide.category) : null;
    const accent = category ? category.accent : '#F3EEE3';

    state.guide = guide;
    state.category = category ? category.id : null;
    els.guidePanel.dataset.category = category ? category.id : 'general';
    els.guidePanel.style.setProperty('--accent', accent);

    els.guideBadge.textContent = category ? category.name : '通用原则';
    if (category) {
      const index = Engine.guides.findIndex(function (item) { return item.id === guide.id; });
      els.guideCounter.textContent = pad2(index + 1) + ' / ' + pad2(Engine.totalGuides);
    } else {
      els.guideCounter.textContent = 'START HERE';
    }

    els.guideTitle.textContent = guide.title;
    els.guidePrimary.textContent = guide.primary;

    els.guideSteps.innerHTML = guide.steps.map(function (step, index) {
      return '<li class="step">' +
        '<span class="step-num" aria-hidden="true">' + pad2(index + 1) + '</span>' +
        '<div class="step-content"><h4>' + esc(step.title) + '</h4><p>' + esc(step.body) + '</p></div>' +
        '</li>';
    }).join('');

    els.guideDonts.innerHTML = guide.donts.map(function (item) {
      return '<li><span class="dont-mark" aria-hidden="true">×</span><span>' + esc(item) + '</span></li>';
    }).join('');

    const numbers = (guide.call && guide.call.numbers) || [];
    els.callNumbers.innerHTML = numbers.map(function (number) {
      const label = PHONE_LABELS[number] || '紧急电话';
      return '<a class="call-num" href="tel:' + esc(number) + '" title="拨打 ' + esc(label + ' ' + number) + '" aria-label="拨打 ' + esc(label + ' ' + number) + '">' +
        svgIcon('phone') + '<span>' + esc(number) + '</span></a>';
    }).join('');
    els.callScript.textContent = (guide.call && guide.call.script) || '';
    const note = guide.call && guide.call.note;
    els.callNote.hidden = !note;
    els.callNote.textContent = note || '';

    if (guide.followUps && guide.followUps.length) {
      els.followupsSection.hidden = false;
      els.followupChips.innerHTML = guide.followUps.map(function (item) {
        return '<button class="chip" type="button" data-guide-id="' + esc(item.guideId) + '" data-label="' + esc(item.label) + '">' +
          '<span>' + esc(item.label) + '</span>' + svgIcon('arrowUpRight') + '</button>';
      }).join('');
    } else {
      els.followupsSection.hidden = true;
      els.followupChips.innerHTML = '';
    }

    if (els.guideScroll) els.guideScroll.scrollTop = 0;

    const buttons = els.scenarioGrid.querySelectorAll('.scenario-card');
    buttons.forEach(function (button) {
      const active = button.dataset.category === state.category;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    updateSpeakButton();
  }

  function requestGuide(guideId, meta) {
    const guide = Engine.getGuide(guideId);
    if (!guide) return;

    state.requestSeq += 1;
    SpeechRec.cancel();
    SpeechOut.stop();
    state.voice = 'idle';
    state.liveText = '';
    if (meta) {
      state.lastQuery = { label: meta.label || '已选择', text: meta.text || guide.title };
    }
    renderGuide(guide);

    if (state.autoSpeak && SpeechOut.supported) {
      say(guide.speech);
    } else {
      syncVoiceUI();
    }

    if (meta && meta.scroll) maybeScrollToGuide();
  }

  function maybeScrollToGuide() {
    if (!window.matchMedia('(max-width: 1060px)').matches) return;
    window.requestAnimationFrame(function () {
      const rect = els.guidePanel.getBoundingClientRect();
      const mostlyVisible = rect.top < window.innerHeight * 0.45 && rect.bottom > window.innerHeight * 0.35;
      if (mostlyVisible) return;
      els.guidePanel.scrollIntoView({
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
        block: 'start'
      });
    });
  }

  /* ───────────────────────── 查询处理 ───────────────────────── */

  function isRepeatCommand(text) {
    return REPEAT_COMMAND_RE.test(String(text || '').replace(/\s+/g, ''));
  }

  function submitRecognizedText(text) {
    processQuery(text, { label: '你刚才说', delay: RESOLVE_DELAY_MS });
  }

  function processQuery(rawText, options) {
    const text = String(rawText || '').trim();
    if (!text) return;
    const opts = options || {};

    state.requestSeq += 1;
    const seq = state.requestSeq;

    SpeechRec.cancel();
    if (state.voice === 'speaking') SpeechOut.stop();

    // 语音“再说一遍”直接重播当前指令，不打断当前险情上下文。
    if (state.guide && isRepeatCommand(text)) {
      state.lastQuery = { label: '你刚才说', text: text };
      state.voice = 'idle';
      state.liveText = '';
      syncVoiceUI();
      if (SpeechOut.supported) say(state.guide.speech);
      return;
    }

    state.lastQuery = { label: opts.label || '你刚才说', text: text };
    state.liveText = text;
    state.voice = 'processing';
    syncVoiceUI();

    const contextCategory = state.category;

    window.setTimeout(function () {
      if (seq !== state.requestSeq) return;
      const result = Engine.resolve(text, contextCategory);
      state.liveText = '';

      if (result.matched) {
        state.voice = 'idle';
        renderGuide(result.guide);
        if (state.autoSpeak && SpeechOut.supported) {
          say(result.guide.speech);
        } else {
          syncVoiceUI();
        }
        maybeScrollToGuide();
        return;
      }

      if (state.category && state.guide && state.guide.category === state.category) {
        // 有上下文但没听清：保留当前指令，避免用错误答案覆盖关键步骤。
        state.lastQuery = { label: '没听清', text: text };
        state.voice = 'idle';
        syncVoiceUI();
        showToast('没听清具体险情。可以点右侧的「接着问」，或再说一次关键信息。', 'info', 5200);
        if (state.autoSpeak && SpeechOut.supported) {
          say('我没听清具体险情。请再说一次，或者点一条追问。');
        }
        return;
      }

      // 没有上下文也没识别出险情：给出通用原则，并提示可以点选。
      state.lastQuery = { label: '没听清', text: text };
      state.voice = 'idle';
      const general = Engine.getStartGuide();
      renderGuide(general);
      showToast('没听清具体险情，先给你通用原则。可直接点选险情卡片，或再说一次关键信息。', 'info', 5600);
      if (state.autoSpeak && SpeechOut.supported) {
        say(general.speech);
      } else {
        syncVoiceUI();
      }
      maybeScrollToGuide();
    }, opts.delay == null ? RESOLVE_DELAY_MS : opts.delay);
  }

  function toggleListening() {
    if (state.voice === 'listening') {
      SpeechRec.stop();
      return;
    }
    if (state.voice === 'processing') return;
    if (SpeechRec.isActive()) {
      SpeechRec.stop();
      return;
    }
    SpeechRec.start();
  }

  function submitTextInput() {
    const text = els.textInput.value.trim();
    if (!text) {
      els.textInput.focus();
      return;
    }
    els.textInput.value = '';
    SpeechRec.cancel();
    processQuery(text, { label: '你刚才说', delay: 160 });
  }

  /* ───────────────────────── 帮助弹窗 ───────────────────────── */

  function getModalFocusable() {
    const nodes = els.helpModal.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])');
    return Array.prototype.slice.call(nodes).filter(function (node) {
      return !node.disabled && node.offsetParent !== null;
    });
  }

  function openHelp() {
    if (state.modalOpen) return;
    state.modalOpen = true;
    state.lastFocusedBeforeModal = document.activeElement;
    els.helpModal.hidden = false;
    document.body.classList.add('modal-open');
    window.requestAnimationFrame(function () {
      els.helpModal.classList.add('is-open');
    });
    els.helpClose.focus();
  }

  function closeHelp() {
    if (!state.modalOpen) return;
    state.modalOpen = false;
    els.helpModal.classList.remove('is-open');
    els.helpModal.hidden = true;
    document.body.classList.remove('modal-open');
    const target = state.lastFocusedBeforeModal;
    state.lastFocusedBeforeModal = null;
    if (target && typeof target.focus === 'function') target.focus();
  }

  /* ───────────────────────── 快捷交互与设置 ───────────────────────── */

  function toggleAutoSpeak() {
    if (!SpeechOut.supported) return;
    state.autoSpeak = !state.autoSpeak;
    safeWrite(STORAGE_AUTO, state.autoSpeak ? '1' : '0');
    if (!state.autoSpeak && state.voice === 'speaking') {
      SpeechOut.stop();
    }
    syncChrome();
    updateSpeakButton();
    syncVoiceUI();
    showToast(
      state.autoSpeak ? '已开启自动播报：收到指令后会自动读给你听。' : '已关闭自动播报：可随时点右侧「播报指令」。',
      'info',
      3200
    );
  }

  function cycleRate() {
    state.rateIndex = (state.rateIndex + 1) % RATES.length;
    safeWrite(STORAGE_RATE, String(state.rateIndex));
    els.rateButton.textContent = RATE_LABELS[state.rateIndex];
    els.rateButton.setAttribute('aria-label', '切换播报语速，当前 ' + RATE_LABELS[state.rateIndex]);
    if (state.voice === 'speaking' && state.activeSpeechText && SpeechOut.supported) {
      if (SpeechOut.isRemoteActive && SpeechOut.isRemoteActive()) {
        SpeechOut.setPlaybackRate(RATES[state.rateIndex]);
      } else {
        SpeechOut.speak(state.activeSpeechText);
      }
      showToast('播报语速已切换为 ' + RATE_LABELS[state.rateIndex] + '。', 'info', 2400);
    } else {
      showToast('播报语速已切换为 ' + RATE_LABELS[state.rateIndex] + '。', 'info', 2400);
    }
  }

  function renderDialectOptions() {
    if (!els.dialectSelect) return;
    els.dialectSelect.innerHTML = DIALECTS.map(function (dialect) {
      return '<option value="' + esc(dialect.id) + '">' + esc(dialect.name) + '</option>';
    }).join('');
    els.dialectSelect.value = state.dialectId;
  }

  function isCarModeRequestedByUrl() {
    try {
      const params = new URLSearchParams(window.location.search || '');
      return params.get('car') === '1';
    } catch (err) {
      return false;
    }
  }

  async function requestCarWakeLock() {
    if (!state.carMode || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return;
    if (state.wakeLock) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!state.carMode) {
        try { lock.release(); } catch (err) { /* 忽略 */ }
        return;
      }
      state.wakeLock = lock;
      lock.addEventListener('release', function () {
        if (state.wakeLock === lock) state.wakeLock = null;
      });
    } catch (err) {
      state.wakeLock = null;
    }
  }

  function releaseCarWakeLock() {
    if (!state.wakeLock) return;
    const lock = state.wakeLock;
    state.wakeLock = null;
    try { lock.release(); } catch (err) { /* 忽略 */ }
  }

  function setCarMode(enabled, options) {
    const on = !!enabled;
    if (state.carMode === on) return;
    state.carMode = on;
    document.body.classList.toggle('car-mode', on);
    if (els.carModeToggle) els.carModeToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (els.carToggleLabel) els.carToggleLabel.textContent = on ? '退出车载' : '车载模式';

    if (window.ShengluNative && typeof window.ShengluNative.setKeepScreenOn === 'function') {
      try { window.ShengluNative.setKeepScreenOn(on); } catch (err) { /* 忽略 */ }
    }

    if (on) {
      requestCarWakeLock();
      try { window.scrollTo(0, 0); } catch (err) { /* 忽略 */ }
      if (!options || options.announce !== false) {
        showToast('车载模式已开启：大按钮、语音优先、屏幕常亮。行车中请勿长时间看屏幕。', 'info', 4600);
      }
    } else {
      releaseCarWakeLock();
      if (!options || options.announce !== false) {
        showToast('已退出车载模式。', 'info', 2200);
      }
    }
    syncVoiceUI();
  }

  function toggleCarMode() {
    setCarMode(!state.carMode);
  }

  function dialectSwitchMessage(dialect) {
    if (dialect.id === 'mandarin') return '已切换回普通话模式。';
    const how = dialect.id === 'cantonese'
      ? '识别会尝试使用粤语'
      : '识别将按带口音的普通话进行，并启用' + dialect.name + '常见说法';
    if (staticAudioAvailableForDialect(dialect)) {
      return '已切换到' + dialect.name + '：' + how + '；播报使用内置' + dialect.name + '方言语音（离线可用）。';
    }
    if (onlineTtsAvailableFor(dialect)) {
      return '已切换到' + dialect.name + '：' + how + '；播报使用在线' + dialect.name + '语音（需联网）。';
    }
    if (localDialectVoiceAvailable(dialect)) {
      return '已切换到' + dialect.name + '：' + how + '；播报使用本机' + dialect.name + '语音。';
    }
    if (!SpeechOut.supported) {
      return '已切换到' + dialect.name + '：' + how + '；当前浏览器不支持语音播报。';
    }
    return '已切换到' + dialect.name + '：' + how + '；当前没有可用的' + dialect.name + '方言音色，播报将使用普通话。';
  }

  function selectDialect(nextId, options) {
    const id = normalizeDialectId(nextId);
    if (els.dialectSelect) els.dialectSelect.value = id;
    if (id === state.dialectId) return;

    state.dialectId = id;
    if (state.remoteTtsFailed) delete state.remoteTtsFailed[id];
    safeWrite(STORAGE_DIALECT, id);
    const dialect = getDialect();
    const wasSpeaking = state.voice === 'speaking';
    const restartGuideSpeech = wasSpeaking && !!state.guide && state.activeSpeechText === state.guide.speech;

    if (state.voice === 'listening') {
      SpeechRec.cancel();
    } else if (wasSpeaking) {
      SpeechOut.stop();
    }

    syncChrome();
    if (restartGuideSpeech) {
      say(state.guide.speech);
    } else {
      syncVoiceUI();
    }

    if (!options || options.announce !== false) {
      if (!state.ttsStatus.loaded) {
        loadTtsStatus().then(function () {
          if (state.dialectId === dialect.id) showToast(dialectSwitchMessage(dialect), 'info', 6400);
        });
      } else {
        showToast(dialectSwitchMessage(dialect), 'info', 6400);
      }
    }
  }

  function setupFloatingMic() {
    if (!('IntersectionObserver' in window)) return;
    let mainMicVisible = true;
    const observer = new IntersectionObserver(function (entries) {
      mainMicVisible = !!(entries[0] && entries[0].isIntersecting);
      els.floatingMic.hidden = mainMicVisible;
      syncFloatingBubble();
    }, { threshold: 0.2 });
    observer.observe(els.micButton);
  }

  /* ───────────────────────── 事件绑定 ───────────────────────── */

  function bindEvents() {
    els.micButton.addEventListener('click', toggleListening);
    els.floatingMic.addEventListener('click', toggleListening);

    els.textForm.addEventListener('submit', function (event) {
      event.preventDefault();
      submitTextInput();
    });

    els.scenarioGrid.addEventListener('click', function (event) {
      const button = event.target.closest('button[data-guide-id]');
      if (!button) return;
      const category = Engine.getCategory(button.dataset.category);
      requestGuide(button.dataset.guideId, {
        label: '已选择',
        text: category ? category.name : button.dataset.guideId,
        scroll: true
      });
    });

    els.followupChips.addEventListener('click', function (event) {
      const button = event.target.closest('button[data-guide-id]');
      if (!button) return;
      requestGuide(button.dataset.guideId, {
        label: '继续问',
        text: button.dataset.label || button.textContent.trim(),
        scroll: true
      });
    });

    els.speakButton.addEventListener('click', function () {
      if (!SpeechOut.supported || !state.guide) return;
      if (state.voice === 'listening') SpeechRec.cancel();
      if (state.voice === 'processing') return;
      say(state.guide.speech);
    });

    els.stopButton.addEventListener('click', function () {
      SpeechOut.stop();
    });

    els.rateButton.addEventListener('click', cycleRate);
    els.autoSpeakToggle.addEventListener('click', toggleAutoSpeak);
    if (els.dialectSelect) {
      els.dialectSelect.addEventListener('change', function () {
        selectDialect(els.dialectSelect.value);
      });
    }
    if (els.carModeToggle) els.carModeToggle.addEventListener('click', toggleCarMode);
    if (els.carExitButton) els.carExitButton.addEventListener('click', function () { setCarMode(false); });

    els.helpButton.addEventListener('click', openHelp);
    els.helpClose.addEventListener('click', closeHelp);
    els.helpDone.addEventListener('click', closeHelp);
    els.helpModal.addEventListener('click', function (event) {
      if (event.target === els.helpModal) closeHelp();
    });

    document.addEventListener('keydown', function (event) {
      if (state.modalOpen) {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeHelp();
          return;
        }
        if (event.key === 'Tab') {
          const focusable = getModalFocusable();
          if (!focusable.length) return;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          const active = document.activeElement;
          if (event.shiftKey) {
            if (active === first || !els.helpModal.contains(active)) {
              event.preventDefault();
              last.focus();
            }
          } else if (active === last || !els.helpModal.contains(active)) {
            event.preventDefault();
            first.focus();
          }
        }
        return;
      }

      if (event.key === 'Escape') {
        if (state.voice === 'speaking') {
          SpeechOut.stop();
          return;
        }
        if (state.voice === 'listening') {
          SpeechRec.cancel();
          showToast('已取消语音输入。', 'info', 2000);
        }
        return;
      }

      if (event.code === 'Space' || event.key === ' ') {
        const target = event.target;
        const tag = target && target.tagName ? target.tagName.toLowerCase() : '';
        const interactive = tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button' || tag === 'a' || (target && target.isContentEditable);
        if (interactive) return;
        event.preventDefault();
        toggleListening();
      }
    });

    window.addEventListener('online', function () {
      state.remoteTtsFailed = {};
      loadTtsStatus();
      syncChrome();
    });
    document.addEventListener('visibilitychange', function () {
      if (state.carMode && document.visibilityState === 'visible') requestCarWakeLock();
    });
    window.addEventListener('offline', function () {
      syncChrome();
      showToast('网络已断开。逃生方案与识别引擎仍可离线使用，语音识别可能需要网络。', 'info', 4200);
    });
  }

  /* ───────────────────────── 启动 ───────────────────────── */

  function initIcons() {
    setIcon(els.helpIcon, 'help');
    setIcon(els.keyboardIcon, 'keyboard');
    setIcon(els.hotlineIcon, 'phone');
    setIcon(els.primaryIcon, 'bolt');
    setIcon(els.dontsIcon, 'ban');
    setIcon(els.callIcon, 'phone');
    setIcon(els.noteIcon, 'info');
    setIcon(els.speakIcon, 'speaker');
    setIcon(els.stopIcon, 'stop');
    setIcon(els.helpDoneIcon, 'arrowRight');
    setIcon(els.helpClose, 'close');
    setIcon(els.textSubmit, 'send');
    setIcon(els.micCore, 'mic');
    setIcon(els.floatingMicCore, 'mic');
    setIcon(els.dialectIcon, 'language');
    setIcon(els.carIcon, 'car');
    setIcon(els.carExitIcon, 'close');
  }

  function init() {
    // 读取偏好
    const savedAuto = safeRead(STORAGE_AUTO);
    state.autoSpeak = savedAuto !== '0';
    const savedRate = parseInt(safeRead(STORAGE_RATE), 10);
    state.rateIndex = Number.isInteger(savedRate) && savedRate >= 0 && savedRate < RATES.length ? savedRate : 0;
    state.dialectId = normalizeDialectId(safeRead(STORAGE_DIALECT));

    initIcons();
    renderDialectOptions();
    renderScenarioCards();
    bindEvents();
    setupFloatingMic();

    // 初始展示通用原则卡，但不自动播报，避免打开页面就出声。
    state.voice = 'idle';
    state.lastQuery = null;
    renderGuide(Engine.getStartGuide());
    syncChrome();
    syncVoiceUI();
    loadTtsStatus();
    if (isCarModeRequestedByUrl()) {
      setCarMode(true, { announce: false });
    }
    if (NATIVE_BRIDGE && typeof NATIVE_BRIDGE.pageReady === 'function') {
      try { NATIVE_BRIDGE.pageReady(); } catch (err) { /* 忽略原生加载页收起失败 */ }
    }

    if (!SpeechRec.supported) {
      // 静默提示：通过界面 hint 已说明，不主动弹 toast 打扰。
    }

    if ('serviceWorker' in navigator && !NATIVE_BRIDGE && window.location.protocol !== 'file:') {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () { /* 离线注册失败不影响在线使用 */ });
      });
    }
  }

  // Android 原生层返回键先调用这里：优先关闭弹窗、退出车载模式、停止播报/聆听。
  window.__shengluBack = function () {
    if (els.helpModal && !els.helpModal.hidden) {
      closeHelp();
      return true;
    }
    if (state.carMode) {
      setCarMode(false);
      return true;
    }
    if (state.voice === 'speaking') {
      SpeechOut.stop();
      return true;
    }
    if (state.voice === 'listening') {
      SpeechRec.cancel();
      showToast('已取消语音输入。', 'info', 2000);
      return true;
    }
    return false;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
