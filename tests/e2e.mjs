/*
 * 生路 · 浏览器端到端验收
 * 运行：npm run test:e2e
 * 需要本机已安装 Playwright 以及 Edge / Chrome；测试会自行启动临时服务器（默认端口 4199）。
 * 语音识别与 TTS 用可观测的假实现代替，以便验证状态机、打断、自动结束和降级路径。
 */
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.E2E_PORT || 4199);
const BASE = 'http://127.0.0.1:' + PORT + '/';
const SHOTS = path.join(ROOT, 'tests', 'screenshots');

function loadPlaywright() {
  try {
    return require('playwright');
  } catch (err) {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return require(path.join(globalRoot, 'playwright'));
  }
}

const { chromium } = loadPlaywright();

function fakeVoiceScript() {
  // TTS fake ─ 可调语速延迟，便于观察“正在播报”、打断与语速切换。
  const tts = { spoken: [], cancels: 0, delay: 45, pending: [], current: null };
  window.__tts = tts;
  window.__setTtsDelay = function (ms) { tts.delay = ms; };
  window.__ttsVoiceMode = 'bilingual';
  window.__setTtsVoiceMode = function (mode) { window.__ttsVoiceMode = mode; };
  const zhCNVoice = { name: 'Microsoft Xiaoxiao - Chinese (Simplified)', lang: 'zh-CN', localService: true };
  const zhHKVoice = { name: 'Microsoft HiuGaai Online (Natural) - Chinese (Cantonese)', lang: 'zh-HK', localService: false };

  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.rate = 1;
      this.pitch = 1;
      this.volume = 1;
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  const fakeSynth = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices() {
      if (window.__ttsVoiceMode === 'mandarin') return [zhCNVoice];
      if (window.__ttsVoiceMode === 'sichuan') {
        return [zhCNVoice, { name: 'Microsoft Yunxi (Sichuan) - Chinese (Sichuan)', lang: 'zh-CN-sichuan', localService: true }];
      }
      return [zhCNVoice, zhHKVoice];
    },
    addEventListener() {},
    removeEventListener() {},
    cancel() {
      tts.cancels += 1;
      tts.pending.forEach(function (id) { clearTimeout(id); });
      tts.pending = [];
      tts.current = null;
    },
    speak(utterance) {
      const item = { utterance: utterance };
      tts.spoken.push({
        text: utterance.text,
        rate: utterance.rate,
        lang: utterance.lang,
        voice: utterance.voice ? utterance.voice.name : null,
        voiceLang: utterance.voice ? utterance.voice.lang : null
      });
      tts.current = item;
      const id = window.setTimeout(function () {
        tts.pending = tts.pending.filter(function (pendingId) { return pendingId !== id; });
        if (tts.current !== item) return;
        tts.current = null;
        if (typeof utterance.onstart === 'function') utterance.onstart({ type: 'start', utterance: utterance });
        if (typeof utterance.onend === 'function') utterance.onend({ type: 'end', utterance: utterance });
      }, tts.delay);
      tts.pending.push(id);
    },
    pause() {},
    resume() {}
  };

  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: fakeSynth });
  window.SpeechSynthesisUtterance = FakeUtterance;

  // ASR fake ─ 测试脚本通过 window.__lastRecognition 注入识别结果。
  class FakeRecognition {
    constructor() {
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      this._ended = true;
      this._stopTimer = null;
      window.__lastRecognition = this;
      window.__recognitionStarts = (window.__recognitionStarts || 0) + 1;
    }
    start() {
      this._ended = false;
      window.setTimeout(() => {
        if (!this._ended && typeof this.onstart === 'function') this.onstart({ type: 'start' });
      }, 8);
    }
    stop() {
      if (this._ended) return;
      this._ended = true;
      window.clearTimeout(this._stopTimer);
      this._stopTimer = window.setTimeout(() => {
        if (typeof this.onend === 'function') this.onend({ type: 'end' });
      }, 18);
    }
    abort() {
      this._ended = true;
      window.clearTimeout(this._stopTimer);
      if (typeof this.onerror === 'function') this.onerror({ error: 'aborted' });
      if (typeof this.onend === 'function') this.onend({ type: 'end' });
    }
    _emit(items) {
      const results = items.map(function (item) {
        const result = [{ transcript: item[0], confidence: 0.96 }];
        result.isFinal = !!item[1];
        return result;
      });
      if (typeof this.onresult === 'function') this.onresult({ resultIndex: 0, results: results });
    }
    _error(code) {
      this._ended = true;
      window.clearTimeout(this._stopTimer);
      if (typeof this.onerror === 'function') this.onerror({ error: code });
      if (typeof this.onend === 'function') this.onend({ type: 'end' });
    }
  }

  window.SpeechRecognition = FakeRecognition;
  window.webkitSpeechRecognition = FakeRecognition;
}

function assert(condition, message) {
  if (!condition) throw new Error('断言失败：' + message);
}

function log(message) {
  console.log('  ✓ ' + message);
}

function makeTestWav(seconds) {
  const sampleRate = 8000;
  const samples = Math.floor(sampleRate * (seconds || 0.9));
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 10000);
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return true;
    } catch (err) { /* 继续等待 */ }
    await new Promise(function (resolve) { setTimeout(resolve, 140); });
  }
  throw new Error('服务器未在预期时间内启动：' + url);
}

async function waitForState(page, state, timeout) {
  await page.waitForFunction(function (expected) {
    return document.querySelector('#voiceConsole').dataset.state === expected;
  }, state, { timeout: timeout || 7000 });
}

async function waitForGuideTitle(page, text, timeout) {
  await page.waitForFunction(function (expected) {
    return (document.querySelector('#guideTitle').textContent || '').indexOf(expected) !== -1;
  }, text, { timeout: timeout || 7000 });
}

async function prepareRecognition(page) {
  await page.locator('#micButton').click();
  await waitForState(page, 'listening');
}

async function emitAndStop(page, text) {
  await page.evaluate(function (value) {
    window.__lastRecognition._emit([[value, true]]);
  }, text);
  await page.waitForTimeout(60);
  await page.locator('#micButton').click();
}

async function stopSpeech(page) {
  const state = await page.getAttribute('#voiceConsole', 'data-state');
  if (state === 'speaking') {
    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
  }
}

async function spokenCount(page) {
  return page.evaluate(function () { return window.__tts.spoken.length; });
}

async function newPage(context, name, errors) {
  const page = await context.newPage();
  page.on('pageerror', function (error) { errors.push(name + ' pageerror: ' + error.message); });
  page.on('console', function (message) {
    if (message.type() !== 'error') return;
    const text = message.text();
    // offline 与 remote-tts 用例会故意制造网络失败；浏览器把失败的资源请求记为 console error，
    // 这些由测试主动触发并由应用处理，不计入应用错误。
    if (name === 'offline' && /Failed to load resource/.test(text)) return;
    if (name === 'remote-tts' && /Failed to load resource.*502/.test(text)) return;
    errors.push(name + ' console: ' + text);
  });
  return page;
}

async function createContext(browser, viewport, options) {
  const context = await browser.newContext(Object.assign({
    viewport: viewport,
    locale: 'zh-CN',
    deviceScaleFactor: options && options.dpr ? options.dpr : 1
  }, options && options.extra || {}));
  await context.addInitScript(fakeVoiceScript);
  return context;
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const errors = [];

  // 启动一个独立的测试服务器
  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    // 默认关闭在线方言 TTS，避免自动化依赖外网；在线方言路径由单独的 mock 用例覆盖。
    env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', TTS_DISABLED: '1' }),
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  server.stdout.on('data', function (chunk) { serverLog += chunk.toString(); });
  server.stderr.on('data', function (chunk) { serverLog += chunk.toString(); });

  let browser;
  try {
    await waitForServer(BASE, 10000);
    browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge', headless: true });

    /* ══════════════ 主流程（桌面端） ══════════════ */
    console.log('▶ 桌面端主流程');
    const context = await createContext(browser, { width: 1440, height: 900 });
    const page = await newPage(context, 'desktop', errors);

    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForTimeout(350);
    assert((await page.title()) === '生路 · 语音应急逃生助手', '页面标题应正确');
    assert((await page.locator('.scenario-card').count()) === 8, '应有 8 个险情快捷卡');
    assert((await page.locator('#guideBadge').textContent()).trim() === '通用原则', '初始应显示通用原则');
    assert((await page.locator('#guideTitle').textContent()).trim() === '先保命，再求救', '初始指令卡标题应正确');
    assert((await page.locator('#guideSteps .step').count()) === 5, '初始指令卡应有 5 个步骤');
    assert((await page.locator('#offlineText').textContent()).includes('32 个困境'), '顶栏应显示内置困境数量');
    const pageOverflow = await page.evaluate(function () {
      return {
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        sh: document.documentElement.scrollHeight,
        ch: document.documentElement.clientHeight
      };
    });
    assert(pageOverflow.sw <= pageOverflow.cw + 1, '桌面端不应出现横向滚动');
    assert(pageOverflow.sh <= pageOverflow.ch + 1, '桌面端不应出现整页纵向滚动');
    await page.screenshot({ path: path.join(SHOTS, 'desktop-home.png') });
    log('首屏渲染、结构、数量与桌面端不溢出');

    // 真实语音状态可见性：放慢假 TTS，截取“正在播报”状态。
    await page.evaluate(function () { window.__setTtsDelay(380); });
    await page.locator('.scenario-card[data-category="fire"]').click();
    await waitForGuideTitle(page, '先判烟势');
    await waitForState(page, 'speaking');
    await page.waitForFunction(function () { return window.__tts.spoken.length > 0; }, null, { timeout: 3000 });
    assert((await page.locator('#speakingPill').isVisible()), '播报时应显示“正在播报”');
    assert(!(await page.locator('#stopButton').isDisabled()), '播报时停止按钮应可用');
    assert(await page.locator('.scenario-card[data-category="fire"]').evaluate(function (el) { return el.classList.contains('is-active'); }), '火灾快捷卡应处于选中态');
    const firstSpeak = await page.evaluate(function () { return window.__tts.spoken[0]; });
    assert(firstSpeak && firstSpeak.lang === 'zh-CN', '播报应使用中文');
    assert(firstSpeak && typeof firstSpeak.rate === 'number' && firstSpeak.rate >= 1, '播报应带语速');
    await page.waitForTimeout(320);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-fire.png') });
    log('点选火灾 → 立即切换到火灾指令卡并自动播报');

    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
    assert(await page.locator('#speakingPill').isHidden(), '停止后应隐藏播报指示');
    assert((await page.locator('#transcriptLabel').textContent()).trim() === '已选择', '快捷选择后应显示已选择');
    assert((await page.locator('#transcriptText').textContent()).trim() === '火灾', '快捷选择后应回显所选险情');
    log('停止播报后回到待命状态，指令卡保留');

    // 追问 chip（上下文 + 直接跳转）
    await page.locator('#followupChips .chip', { hasText: '门把手很烫' }).click();
    await waitForGuideTitle(page, '门把手发烫');
    await waitForState(page, 'speaking');
    assert((await page.locator('#guideBadge').textContent()).trim() === '火灾', '追问后仍应属于火灾类别');
    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
    log('点选「接着问」→ 门把手发烫指令');

    // 文字输入 + 上下文
    await page.locator('#textInput').fill('那楼道里也有浓烟呢');
    await page.locator('#textInput').press('Enter');
    await waitForGuideTitle(page, '楼道浓烟');
    await waitForState(page, 'speaking');
    assert((await page.locator('#transcriptText').textContent()).includes('那楼道里也有浓烟呢'), '文字输入应回显');
    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
    log('文字输入“楼道里也有浓烟” → 结合上下文命中楼道浓烟指令');

    // 切换到泥石流并截图
    await page.evaluate(function () { window.__setTtsDelay(380); });
    await page.locator('.scenario-card[data-category="mudslide"]').click();
    await waitForGuideTitle(page, '向两侧高处跑');
    await waitForState(page, 'speaking');
    assert((await page.locator('#guideBadge').textContent()).trim() === '泥石流', '应切换到泥石流类别');
    assert((await page.locator('#transcriptText').textContent()).trim() === '泥石流', '应回显泥石流');
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-mudslide.png') });
    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
    log('点选泥石流 → 立即给出“向两侧高处跑”指令');

    // 帮助弹窗
    await page.locator('#helpButton').click();
    await page.waitForSelector('#helpModal.is-open');
    assert(await page.locator('#helpModal .help-modal').isVisible(), '帮助弹窗应可见');
    assert(await page.evaluate(function () { return document.querySelector('#helpModal .help-modal').getAttribute('role') === 'dialog'; }), '帮助弹窗应有 dialog 语义');
    assert(await page.evaluate(function () { return document.activeElement && document.activeElement.id === 'helpClose'; }), '打开帮助后焦点应进入弹窗');
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(SHOTS, 'desktop-help.png') });
    await page.keyboard.press('Tab');
    assert(await page.evaluate(function () { return document.querySelector('#helpModal').contains(document.activeElement); }), 'Tab 后焦点应仍在弹窗内');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#helpModal', { state: 'hidden' });
    assert(await page.evaluate(function () { return document.activeElement && document.activeElement.id === 'helpButton'; }), '关闭弹窗后焦点应回到帮助按钮');
    log('帮助弹窗可打开、焦点留在弹窗内、Esc 可关闭并恢复焦点');

    /* ══════════════ 语音识别主流程 ══════════════ */
    console.log('▶ 语音识别与多轮对话');
    await page.evaluate(function () { window.__setTtsDelay(70); });
    await prepareRecognition(page);
    await page.evaluate(function () { window.__lastRecognition._emit([['厨房油锅', false]]); });
    await page.waitForTimeout(60);
    assert((await page.locator('#transcriptText').textContent()).includes('厨房油锅'), '识别中间结果应实时显示');
    await page.evaluate(function () { window.__lastRecognition._emit([['厨房油锅起火了', true]]); });
    // 不点结束，等待停顿 1.8 秒自动提交。
    await waitForGuideTitle(page, '油锅起火', 6000);
    await waitForState(page, 'speaking');
    assert((await page.locator('#transcriptLabel').textContent()).trim() === '你刚才说', '语音识别后应回显用户原话');
    assert((await page.locator('#transcriptText').textContent()).includes('厨房油锅起火了'), '应显示完整识别文本');
    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
    log('说完停顿自动结束 → 实时转写 → 命中油锅起火指令并播报');

    // 语音追问，用再点一次麦克风手动结束
    await prepareRecognition(page);
    await emitAndStop(page, '门把手很烫');
    await waitForGuideTitle(page, '门把手发烫');
    await waitForState(page, 'speaking');
    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
    log('语音追问“门把手很烫” → 上下文命中门把手发烫');

    // “再说一遍”语音指令
    const beforeRepeat = await spokenCount(page);
    await prepareRecognition(page);
    await emitAndStop(page, '再说一遍');
    await waitForState(page, 'speaking');
    await page.waitForFunction(function (count) { return window.__tts.spoken.length > count; }, beforeRepeat, { timeout: 3000 });
    assert((await spokenCount(page)) > beforeRepeat, '“再说一遍”应重新播报当前指令');
    assert((await page.locator('#guideTitle').textContent()).includes('门把手发烫'), '“再说一遍”不应切换指令卡');
    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
    log('语音说“再说一遍” → 重播当前指令，不丢失上下文');

    /* ══════════════ 语音识别错误与打断 ══════════════ */
    console.log('▶ 异常、打断与降级');
    await prepareRecognition(page);
    await page.evaluate(function () { window.__lastRecognition._error('not-allowed'); });
    await waitForState(page, 'idle');
    await page.waitForSelector('#toast.is-visible');
    assert((await page.locator('#toastText').textContent()).includes('麦克风权限被拒绝'), '权限被拒绝时应给出明确提示');
    await page.evaluate(function () { document.querySelector('#toast').classList.remove('is-visible'); });
    log('麦克风权限被拒绝 → 给出可执行的替代指引');

    await page.evaluate(function () { window.__setTtsDelay(450); });
    await page.locator('.scenario-card[data-category="earthquake"]').click();
    await waitForGuideTitle(page, '伏地、遮挡、抓牢');
    await waitForState(page, 'speaking');
    const cancelsBeforeBargeIn = await page.evaluate(function () { return window.__tts.cancels; });
    await prepareRecognition(page);
    const cancelsAfterBargeIn = await page.evaluate(function () { return window.__tts.cancels; });
    assert(cancelsAfterBargeIn > cancelsBeforeBargeIn, '播报中点麦克风应先打断播报');
    assert(await page.locator('#speakingPill').isHidden(), '打断后应隐藏播报指示');
    assert((await page.locator('#transcriptLabel').textContent()).trim() === '正在听', '打断后应进入聆听');
    await emitAndStop(page, '地震时我在室外');
    await waitForGuideTitle(page, '室外地震');
    await waitForState(page, 'speaking');
    assert((await page.locator('#guideBadge').textContent()).trim() === '地震', '应保持在地震类别');
    await page.locator('#stopButton').click();
    await waitForState(page, 'idle');
    await page.evaluate(function () { window.__setTtsDelay(70); });
    log('播报中点击麦克风可随时打断，并接着追问地震室外场景');

    /* ══════════════ 键盘快捷键 ══════════════ */
    console.log('▶ 键盘与无障碍');
    await page.locator('#heroTitle').click();
    await page.keyboard.press('Space');
    await waitForState(page, 'listening');
    await page.keyboard.press('Escape');
    await waitForState(page, 'idle');
    await page.waitForSelector('#toast.is-visible');
    assert((await page.locator('#toastText').textContent()).includes('已取消语音输入'), 'Esc 应取消语音输入');
    await page.locator('#textInput').focus();
    await page.keyboard.press('Space');
    assert((await page.locator('#textInput').inputValue()) === ' ', '输入框聚焦时空格应输入空格，而不是启动麦克风');
    assert((await page.getAttribute('#voiceConsole', 'data-state')) === 'idle', '输入框聚焦时空格不应触发语音识别');
    await page.locator('#textInput').fill('');
    await page.evaluate(function () { document.querySelector('#toast').classList.remove('is-visible'); });
    log('空格开始/取消语音、输入框内空格不误触、Esc 取消');

    /* ══════════════ 自动播报开关、手动播报与兜底 ══════════════ */
    console.log('▶ 设置、兜底与持久化');
    await page.locator('#autoSpeakToggle').click();
    assert((await page.getAttribute('#autoSpeakToggle', 'aria-pressed')) === 'false', '关闭后 aria-pressed 应为 false');
    assert((await page.locator('#autoSpeakState').textContent()).trim() === '关', '关闭后状态应为“关”');
    const beforeOff = await spokenCount(page);
    await page.locator('.scenario-card[data-category="gas"]').click();
    await waitForGuideTitle(page, '室内燃气泄漏');
    await page.waitForTimeout(450);
    assert((await page.getAttribute('#voiceConsole', 'data-state')) === 'idle', '关闭自动播报后点选险情不应自动播报');
    assert((await spokenCount(page)) === beforeOff, '关闭自动播报后不应新增播报');
    assert((await page.locator('#speakButtonText').textContent()).trim() === '播报指令', '关闭自动播报后按钮应显示“播报指令”');
    await page.locator('#speakButton').click();
    await waitForState(page, 'speaking');
    await page.waitForFunction(function (count) { return window.__tts.spoken.length > count; }, beforeOff, { timeout: 3000 });
    assert((await spokenCount(page)) > beforeOff, '手动播报应生效');
    await waitForState(page, 'idle', 9000);
    log('关闭自动播报 → 点选不自动播报 → 手动“播报指令”仍可播报');

    // 语速切换：1.0× → 1.25× → 1.5× → 1.0×
    assert((await page.locator('#rateButton').textContent()).trim() === '1.0×', '默认语速应为 1.0×');
    await page.locator('#rateButton').click();
    assert((await page.locator('#rateButton').textContent()).trim() === '1.25×', '语速应切换到 1.25×');
    await page.locator('#rateButton').click();
    assert((await page.locator('#rateButton').textContent()).trim() === '1.5×', '语速应切换到 1.5×');
    await page.locator('#rateButton').click();
    assert((await page.locator('#rateButton').textContent()).trim() === '1.0×', '语速应循环回 1.0×');
    log('播报语速可在 1.0× / 1.25× / 1.5× 间循环');

    // 刷新后保留偏好，同时清空上一轮上下文。
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    assert((await page.getAttribute('#autoSpeakToggle', 'aria-pressed')) === 'false', '刷新后应保留关闭自动播报的偏好');
    assert((await page.locator('#guideTitle').textContent()).trim() === '先保命，再求救', '刷新后应回到通用原则首页');
    log('刷新后保留自动播报偏好，首屏不自动出声');

    // 未知问题：没有上下文时回到通用原则
    await page.locator('#textInput').fill('今天天气怎么样');
    await page.locator('#textInput').press('Enter');
    await waitForGuideTitle(page, '先保命，再求救');
    await page.waitForFunction(function () {
      return document.querySelector('#toastText').textContent.indexOf('没听清具体险情') !== -1;
    }, null, { timeout: 4000 });
    log('无关问题 → 不硬编答案，给出通用原则与提示');

    // 有上下文但听不懂：保留原指令
    await page.locator('.scenario-card[data-category="fire"]').click();
    await waitForGuideTitle(page, '先判烟势');
    await page.locator('#textInput').fill('然后呢');
    await page.locator('#textInput').press('Enter');
    await page.waitForFunction(function () {
      return document.querySelector('#toastText').textContent.indexOf('没听清具体险情') !== -1;
    }, null, { timeout: 4000 });
    await page.waitForTimeout(300);
    assert((await page.locator('#guideTitle').textContent()).includes('先判烟势'), '有上下文但未识别时应保留原指令，不覆盖');
    log('有上下文但听不懂 → 保留当前指令，不覆盖为错误答案');

    // 安全护栏在真实页面中的表现
    await page.locator('#textInput').fill('森林着火了，往哪跑');
    await page.locator('#textInput').press('Enter');
    await waitForGuideTitle(page, '向侧风方向跑');
    assert((await page.locator('#callNumbers').textContent()).includes('12119'), '森林火灾应显示 12119');
    await page.locator('#textInput').fill('燃气已经着火了');
    await page.locator('#textInput').press('Enter');
    await waitForGuideTitle(page, '能安全关阀先关阀');
    const gasCallText = await page.locator('#callNumbers').textContent();
    assert(gasCallText.includes('119') && gasCallText.includes('120'), '燃气着火应显示 119 与 120');
    await page.locator('#textInput').fill('家里着火了，烟很大');
    await page.locator('#textInput').press('Enter');
    await waitForGuideTitle(page, '先判烟势');
    assert(!((await page.locator('#guideTitle').textContent()).includes('楼道浓烟')), '火在本户时不应进入楼道浓烟固守卡');
    log('森林火灾 12119、燃气着火专用卡、火在本户不劝固守，均在页面中生效');
    await context.close();

    /* ══════════════ 离线 / PWA ══════════════ */
    console.log('▶ 离线可用性（Service Worker）');
    const offlineContext = await createContext(browser, { width: 1366, height: 860 });
    const offlinePage = await newPage(offlineContext, 'offline', errors);
    await offlinePage.goto(BASE, { waitUntil: 'networkidle' });
    await offlinePage.evaluate(async function () { await navigator.serviceWorker.ready; });
    await offlinePage.waitForTimeout(500);
    if (!(await offlinePage.evaluate(function () { return !!navigator.serviceWorker.controller; }))) {
      await offlinePage.reload({ waitUntil: 'networkidle' });
      await offlinePage.waitForFunction(function () { return !!navigator.serviceWorker.controller; }, null, { timeout: 6000 });
    }
    await offlineContext.setOffline(true);
    await offlinePage.reload({ waitUntil: 'domcontentloaded' });
    await offlinePage.waitForTimeout(500);
    assert((await offlinePage.title()) === '生路 · 语音应急逃生助手', '断网后应仍能打开应用');
    assert((await offlinePage.locator('.scenario-card').count()) === 8, '断网后 8 个快捷卡应完整');
    assert((await offlinePage.locator('#offlineText').textContent()).includes('当前离线'), '断网后顶栏应提示当前离线');
    await offlinePage.locator('.scenario-card[data-category="fire"]').click();
    await waitForGuideTitle(offlinePage, '先判烟势');
    await offlineContext.setOffline(false);
    log('断网重载后应用、快捷卡、指令与离线提示均可用');
    await offlineContext.close();

    /* ══════════════ 方言模式 ══════════════ */
    console.log('▶ 方言模式');
    const dialectContext = await createContext(browser, { width: 1440, height: 900 });
    const dialectPage = await newPage(dialectContext, 'dialect', errors);
    await dialectPage.goto(BASE, { waitUntil: 'networkidle' });
    await dialectPage.waitForTimeout(350);

    const dialectOptions = await dialectPage.locator('#dialectSelect option').allTextContents();
    assert(JSON.stringify(dialectOptions) === JSON.stringify(['普通话', '粤语', '东北话', '陕西话', '四川话', '河南话']), '应提供普通话与 5 种方言模式');
    assert((await dialectPage.locator('#dialectSelect').inputValue()) === 'mandarin', '默认应为普通话模式');

    // 粤语：识别语言、繁体/粤语词命中、粤语语音播报
    await dialectPage.locator('#dialectSelect').selectOption('cantonese');
    await dialectPage.waitForFunction(function () {
      return document.querySelector('#statusHint').textContent.indexOf('粤语模式') !== -1;
    });
    await dialectPage.waitForSelector('#toast.is-visible');
    const cantoneseToast = await dialectPage.locator('#toastText').textContent();
    assert(cantoneseToast.indexOf('粤语') !== -1 && cantoneseToast.indexOf('本机粤语语音') !== -1, '在线方言语音关闭、本机有粤语语音时，切换提示应说明使用本机粤语语音');
    await dialectPage.evaluate(function () { window.__setTtsDelay(350); });
    await prepareRecognition(dialectPage);
    assert((await dialectPage.evaluate(function () { return window.__lastRecognition.lang; })) === 'yue-Hant-HK', '粤语模式应使用 yue-Hant-HK 识别');
    await emitAndStop(dialectPage, '水浸街呀，點算');
    await waitForGuideTitle(dialectPage, '快往高处撤');
    await waitForState(dialectPage, 'speaking');
    await dialectPage.waitForFunction(function () { return window.__tts.spoken.length > 0; }, null, { timeout: 3000 });
    const cantoneseSpoken = await dialectPage.evaluate(function () { return window.__tts.spoken[window.__tts.spoken.length - 1]; });
    assert(cantoneseSpoken.voice === 'Microsoft HiuGaai Online (Natural) - Chinese (Cantonese)' && cantoneseSpoken.voiceLang === 'zh-HK', '粤语模式应优先用粤语语音播报');
    assert((await dialectPage.locator('#guideBadge').textContent()).trim() === '洪水内涝', '粤语“水浸街”应命中洪水内涝');
    await dialectPage.evaluate(function () { document.querySelector('#toast').classList.remove('is-visible'); });
    await dialectPage.waitForTimeout(240);
    await dialectPage.screenshot({ path: path.join(SHOTS, 'desktop-dialect.png') });
    await dialectPage.locator('#stopButton').click();
    await waitForState(dialectPage, 'idle');
    log('粤语：识别语言为粤语，繁体“水浸街”命中洪水内涝，播报优先使用粤语语音');

    // 四川话：没有四川方言语音时回退普通话；方言词“山垮了”命中泥石流
    const spokenBeforeSichuan = await spokenCount(dialectPage);
    await dialectPage.evaluate(function () { window.__setTtsVoiceMode('mandarin'); });
    await dialectPage.evaluate(function () { window.__setTtsDelay(70); });
    await dialectPage.locator('#dialectSelect').selectOption('sichuan');
    await dialectPage.waitForFunction(function () { return document.querySelector('#dialectSelect').value === 'sichuan'; });
    await dialectPage.waitForFunction(function () {
      return document.querySelector('#toastText').textContent.indexOf('当前没有可用的四川话方言音色') !== -1;
    }, null, { timeout: 3000 });
    assert((await dialectPage.locator('.dialect-picker').getAttribute('title')).indexOf('四川话') !== -1, '方言选择器应提示当前模式');
    await prepareRecognition(dialectPage);
    assert((await dialectPage.evaluate(function () { return window.__lastRecognition.lang; })) === 'zh-CN', '四川话模式应按带四川口音的普通话识别');
    await emitAndStop(dialectPage, '山垮了咋个办');
    await waitForGuideTitle(dialectPage, '向两侧高处跑');
    await waitForState(dialectPage, 'speaking');
    await dialectPage.waitForFunction(function (count) { return window.__tts.spoken.length > count; }, spokenBeforeSichuan, { timeout: 3000 });
    const sichuanSpoken = await dialectPage.evaluate(function () { return window.__tts.spoken[window.__tts.spoken.length - 1]; });
    assert(sichuanSpoken.voice === 'Microsoft Xiaoxiao - Chinese (Simplified)' && sichuanSpoken.voiceLang === 'zh-CN', '没有四川话语音时应回退普通话语音播报');
    await dialectPage.locator('#stopButton').click();
    await waitForState(dialectPage, 'idle');
    log('四川话：按带口音普通话识别，“山垮了”命中泥石流，缺方言语音时自动回退普通话');

    // 方言偏好保存
    await dialectPage.reload({ waitUntil: 'networkidle' });
    await dialectPage.waitForTimeout(300);
    assert((await dialectPage.locator('#dialectSelect').inputValue()) === 'sichuan', '刷新后应保留方言偏好');
    await dialectPage.waitForFunction(function () {
      return document.querySelector('#statusHint').textContent.indexOf('四川话模式') !== -1;
    });
    log('刷新后保留方言偏好，待命提示同步显示四川话模式');
    await dialectContext.close();

    /* ══════════════ 在线方言播报（模拟服务） ══════════════ */
    console.log('▶ 在线方言播报（模拟服务）');
    const remoteContext = await createContext(browser, { width: 1440, height: 900 });
    const remotePage = await newPage(remoteContext, 'remote-tts', errors);
    let remoteCalls = 0;
    let failRemoteTts = false;
    const remoteWav = makeTestWav(0.9);
    await remotePage.route('**/api/tts/status', function (route) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          enabled: true,
          provider: 'msedge-tts',
          dialects: {
            mandarin: { available: false, engine: null },
            cantonese: { available: true, engine: 'edge', voice: 'zh-HK-HiuGaaiNeural', label: '晓佳（粤语）' },
            dongbei: { available: true, engine: 'edge', voice: 'zh-CN-liaoning-XiaobeiNeural', label: '晓北（东北话）' },
            shaanxi: { available: true, engine: 'edge', voice: 'zh-CN-shaanxi-XiaoniNeural', label: '晓妮（陕西话）' },
            sichuan: { available: false, engine: null },
            henan: { available: false, engine: null }
          }
        })
      });
    });
    await remotePage.route(/\/api\/tts\?/, function (route) {
      remoteCalls += 1;
      if (failRemoteTts) {
        return route.fulfill({ status: 502, contentType: 'application/json; charset=utf-8', body: '{"error":"tts_failed"}' });
      }
      return route.fulfill({ status: 200, contentType: 'audio/wav', body: remoteWav });
    });
    await remotePage.goto(BASE, { waitUntil: 'networkidle' });
    await remotePage.waitForTimeout(350);

    await remotePage.locator('#dialectSelect').selectOption('cantonese');
    await remotePage.waitForFunction(function () {
      return document.querySelector('#toastText').textContent.indexOf('在线粤语语音') !== -1;
    }, null, { timeout: 3000 });
    await remotePage.waitForFunction(function () {
      return document.querySelector('#statusHint').textContent.indexOf('粤语模式 · 方言播报') !== -1;
    });
    log('在线方言语音可用时，粤语模式提示使用在线粤语播报');

    await remotePage.evaluate(function () { window.__tts.spoken = []; });
    await remotePage.locator('.scenario-card[data-category="fire"]').click();
    await waitForGuideTitle(remotePage, '先判烟势');
    await waitForState(remotePage, 'speaking');
    const remoteDeadline = Date.now() + 3000;
    while (remoteCalls < 1 && Date.now() < remoteDeadline) await remotePage.waitForTimeout(40);
    assert(remoteCalls === 1, '选择在线方言播报时应请求 /api/tts 一次');
    await waitForState(remotePage, 'idle', 7000);
    assert((await remotePage.evaluate(function () { return window.__tts.spoken.length; })) === 0, '在线方言播报成功时不应回退本地 TTS');
    log('在线粤语播报：请求 /api/tts 播放音频，结束后回到待命且不回退本地 TTS');

    const spokenBeforeFallback = await spokenCount(remotePage);
    failRemoteTts = true;
    await remotePage.locator('.scenario-card[data-category="earthquake"]').click();
    await waitForGuideTitle(remotePage, '伏地、遮挡、抓牢');
    await waitForState(remotePage, 'speaking');
    await remotePage.waitForFunction(function (count) { return window.__tts.spoken.length > count; }, spokenBeforeFallback, { timeout: 4000 });
    assert((await remotePage.locator('#toastText').textContent()).indexOf('已回退本机粤语语音播报') !== -1, '在线 TTS 失败时应提示已回退');
    await waitForState(remotePage, 'idle', 7000);
    log('在线方言语音失败 → 自动回退本机粤语语音并提示，不中断指令');

    await remotePage.locator('#dialectSelect').selectOption('sichuan');
    await remotePage.waitForFunction(function () {
      return document.querySelector('#toastText').textContent.indexOf('当前没有可用的四川话方言音色') !== -1;
    }, null, { timeout: 3000 });
    log('四川话暂无可用的在线方言音色 → 明确提示播报回退普通话');
    await remoteContext.close();

    /* ══════════════ 移动端 ══════════════ */
    console.log('▶ 移动端 390×844');
    const mobileContext = await createContext(browser, { width: 390, height: 844 }, { dpr: 2 });
    const mobilePage = await newPage(mobileContext, 'mobile', errors);
    await mobilePage.goto(BASE, { waitUntil: 'networkidle' });
    await mobilePage.waitForTimeout(400);
    const mobileOverflow = await mobilePage.evaluate(function () {
      return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
    });
    assert(mobileOverflow.sw <= mobileOverflow.cw + 1, '移动端不应出现横向滚动');
    assert((await mobilePage.locator('#floatingMic').isHidden()), '首屏麦克风可见时不应显示悬浮麦克风');
    const gridCols = await mobilePage.locator('#scenarioGrid').evaluate(function (el) { return getComputedStyle(el).gridTemplateColumns.split(' ').length; });
    assert(gridCols === 2, '移动端快捷卡应排成 2 列');
    await mobilePage.screenshot({ path: path.join(SHOTS, 'mobile-home.png'), fullPage: true });
    log('移动端两列快捷卡、无横向溢出、首屏不显示悬浮麦克风');

    await mobilePage.evaluate(function () { window.__setTtsDelay(900); });
    await mobilePage.locator('.scenario-card[data-category="fire"]').click();
    await waitForGuideTitle(mobilePage, '先判烟势');
    await mobilePage.waitForFunction(function () {
      const top = document.querySelector('#guidePanel').getBoundingClientRect().top;
      return top >= 50 && top < 180;
    }, null, { timeout: 4000 });
    await mobilePage.waitForTimeout(650);
    assert(!(await mobilePage.locator('#floatingMic').isHidden()), '滚动到指令卡后应出现悬浮麦克风');
    assert((await mobilePage.locator('#floatingMic').evaluate(function (el) { return getComputedStyle(el).display; })) !== 'none', '悬浮麦克风应可见');
    await waitForState(mobilePage, 'speaking');
    await mobilePage.waitForTimeout(200);
    await mobilePage.screenshot({ path: path.join(SHOTS, 'mobile-fire.png') });
    log('移动端点选险情 → 自动滚动到指令卡 → 出现悬浮麦克风并播报');

    await mobilePage.locator('#floatingMic').click();
    await waitForState(mobilePage, 'listening');
    assert(await mobilePage.locator('#floatingMic').evaluate(function (el) { return el.classList.contains('is-listening'); }), '悬浮麦克风应进入聆听状态');
    await waitForState(mobilePage, 'listening');
    assert(await mobilePage.locator('#floatingBubble').isVisible(), '悬浮麦克风旁应出现实时识别气泡');
    await mobilePage.evaluate(function () { window.__lastRecognition._emit([['门把手', false]]); });
    await mobilePage.waitForFunction(function () {
      return document.querySelector('#floatingBubbleText').textContent.indexOf('门把手') !== -1;
    }, null, { timeout: 2000 });
    await mobilePage.waitForTimeout(280);
    await mobilePage.screenshot({ path: path.join(SHOTS, 'mobile-listening.png') });
    await mobilePage.evaluate(function () { window.__lastRecognition._emit([['门把手很烫', true]]); });
    await mobilePage.waitForTimeout(60);
    await mobilePage.locator('#floatingMic').click();
    await waitForGuideTitle(mobilePage, '门把手发烫');
    await waitForState(mobilePage, 'speaking');
    assert(await mobilePage.locator('#floatingBubble').isHidden(), '播报时应收起实时识别气泡');
    await mobilePage.keyboard.press('Escape');
    await waitForState(mobilePage, 'idle');
    assert((await mobilePage.locator('#transcriptText').textContent()).includes('门把手很烫'), '移动端语音回显应正确');
    log('悬浮麦克风可直接打断播报并追问，指令卡随上下文更新');

    await mobilePage.setViewportSize({ width: 320, height: 700 });
    await mobilePage.waitForTimeout(250);
    const smallOverflow = await mobilePage.evaluate(function () {
      return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth };
    });
    assert(smallOverflow.sw <= smallOverflow.cw + 1, '320px 窄屏不应出现横向溢出');
    log('320px 窄屏无横向溢出');
    await mobileContext.close();

    /* ══════════════ 手机车载模式 ══════════════ */
    console.log('▶ 手机车载模式');
    const carContext = await createContext(browser, { width: 390, height: 844 });
    const carPage = await newPage(carContext, 'car-mode', errors);
    await carPage.goto(BASE, { waitUntil: 'networkidle' });
    await carPage.waitForTimeout(350);
    await carPage.locator('.scenario-card[data-category="fire"]').click();
    await waitForGuideTitle(carPage, '先判烟势');
    await waitForState(carPage, 'speaking');
    await carPage.keyboard.press('Escape');
    await waitForState(carPage, 'idle');
    await carPage.locator('#carModeToggle').click();
    await carPage.waitForFunction(function () { return document.body.classList.contains('car-mode'); }, null, { timeout: 2500 });
    await carPage.waitForTimeout(350);
    assert(await carPage.locator('.topbar').isHidden(), '车载模式应隐藏常规顶栏');
    assert(await carPage.locator('#carExitButton').isVisible(), '车载模式应显示退出按钮');
    assert(await carPage.locator('#textForm').isHidden(), '车载模式不应显示打字输入');
    assert(await carPage.locator('#micButton').isVisible(), '车载模式应显示大麦克风');
    assert(await carPage.locator('#carModeToggle').isHidden(), '进入车载模式后首页入口应隐藏');
    const carMetrics = await carPage.evaluate(function () {
      const mic = document.querySelector('#micButton').getBoundingClientRect();
      const guide = document.querySelector('#guidePanel').getBoundingClientRect();
      const exit = document.querySelector('#carExitButton').getBoundingClientRect();
      return {
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        micHeight: Math.round(mic.height),
        micBottom: Math.round(mic.bottom),
        guideBottom: Math.round(guide.bottom),
        exitTop: Math.round(exit.top),
        innerHeight: window.innerHeight
      };
    });
    assert(carMetrics.sw <= carMetrics.cw + 1, '手机车载模式不应横向溢出');
    assert(carMetrics.micHeight >= 100, '车载模式麦克风触控目标应不小于 100px');
    assert(carMetrics.guideBottom <= carMetrics.innerHeight + 1 && carMetrics.micBottom <= carMetrics.innerHeight + 1, '手机竖屏车载模式主要控件应在首屏可见');
    assert(carMetrics.exitTop >= 0, '退出车载按钮应在视口内');
    await carPage.evaluate(function () {
      const toast = document.querySelector('#toast');
      toast.classList.remove('is-visible');
      toast.hidden = true;
    });
    await carPage.screenshot({ path: path.join(SHOTS, 'mobile-car.png') });
    await carPage.locator('#carExitButton').click();
    await carPage.waitForFunction(function () { return !document.body.classList.contains('car-mode'); }, null, { timeout: 2500 });
    assert(await carPage.locator('.topbar').isVisible(), '退出车载模式后应恢复顶栏');
    log('车载模式入口/退出、隐藏打字与常规顶栏、大麦克风和首屏适配');

    await carPage.goto(BASE + '?car=1', { waitUntil: 'networkidle' });
    await carPage.waitForTimeout(300);
    assert(await carPage.evaluate(function () { return document.body.classList.contains('car-mode'); }), '?car=1 应直接进入车载模式');
    assert(await carPage.locator('#carExitButton').isVisible(), '?car=1 应显示退出按钮');
    await carPage.screenshot({ path: path.join(SHOTS, 'mobile-car-home.png') });
    log('?car=1 可作为手机/车机快捷方式直接打开车载界面');
    await carContext.close();

    const carLandContext = await createContext(browser, { width: 844, height: 390 });
    const carLandPage = await newPage(carLandContext, 'car-landscape', errors);
    await carLandPage.goto(BASE + '?car=1', { waitUntil: 'networkidle' });
    await carLandPage.waitForTimeout(350);
    const carLandMetrics = await carLandPage.evaluate(function () {
      const mic = document.querySelector('#micButton').getBoundingClientRect();
      const guide = document.querySelector('#guidePanel').getBoundingClientRect();
      const footer = document.querySelector('.guide-footer').getBoundingClientRect();
      return {
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        innerHeight: window.innerHeight,
        micBottom: Math.round(mic.bottom),
        guideBottom: Math.round(guide.bottom),
        footerBottom: Math.round(footer.bottom),
        topbarHidden: getComputedStyle(document.querySelector('.topbar')).display === 'none'
      };
    });
    assert(carLandMetrics.sw <= carLandMetrics.cw + 1, '横屏车机模式不应横向溢出');
    assert(carLandMetrics.topbarHidden, '横屏车机模式应隐藏常规顶栏');
    assert(carLandMetrics.micBottom <= carLandMetrics.innerHeight + 1 && carLandMetrics.guideBottom <= carLandMetrics.innerHeight + 1 && carLandMetrics.footerBottom <= carLandMetrics.innerHeight + 1, '844×390 横屏车机模式主要控件应在一屏内');
    await carLandPage.screenshot({ path: path.join(SHOTS, 'car-landscape.png') });
    await carLandContext.close();
    log('844×390 横屏车机布局：指令、大麦克风与操作按钮均在一屏内');

    /* ══════════════ Android 原生桥接（模拟） ══════════════ */
    console.log('▶ Android 原生语音桥接（模拟）');
    const nativeContext = await createContext(browser, { width: 390, height: 844 });
    const nativePage = await newPage(nativeContext, 'native-bridge', errors);
    await nativePage.addInitScript(function () {
      window.__nativeLog = [];
      window.ShengluNative = {
        speak: function (text, lang, rate, id) {
          id = String(id);
          window.__nativeLog.push({ type: 'speak', text: text, lang: lang, rate: Number(rate), id: id });
          window.setTimeout(function () {
            if (window.ShengluNativeEvents) window.ShengluNativeEvents.tts({ type: 'start', id: id });
          }, 10);
          window.setTimeout(function () {
            if (window.ShengluNativeEvents) window.ShengluNativeEvents.tts({ type: 'end', id: id });
          }, 130);
        },
        stopSpeaking: function () { window.__nativeLog.push({ type: 'stopSpeaking' }); },
        startListening: function (lang) { window.__nativeLog.push({ type: 'startListening', lang: lang }); },
        stopListening: function () { window.__nativeLog.push({ type: 'stopListening' }); },
        cancelListening: function () { window.__nativeLog.push({ type: 'cancelListening' }); },
        setKeepScreenOn: function (on) { window.__nativeLog.push({ type: 'keepScreenOn', on: !!on }); }
      };
    });
    await nativePage.goto(BASE, { waitUntil: 'networkidle' });
    await nativePage.waitForTimeout(400);
    assert(await nativePage.evaluate(function () { return typeof window.ShengluNative.speak === 'function' && !!window.ShengluNativeEvents; }), '应识别到 Android 原生语音桥接');

    await nativePage.evaluate(function () { window.__nativeLog = []; window.__tts.spoken = []; });
    await nativePage.locator('.scenario-card[data-category="fire"]').click();
    await waitForGuideTitle(nativePage, '先判烟势');
    await nativePage.waitForFunction(function () {
      return window.__nativeLog.some(function (item) { return item.type === 'speak'; });
    }, null, { timeout: 3000 });
    const firstNativeSpeak = await nativePage.evaluate(function () {
      return window.__nativeLog.find(function (item) { return item.type === 'speak'; });
    });
    assert(firstNativeSpeak && firstNativeSpeak.lang === 'zh-CN' && firstNativeSpeak.text.length > 20, 'Android 原生 TTS 应收到中文指令文本');
    await waitForState(nativePage, 'idle', 5000);
    assert((await spokenCount(nativePage)) === 0, '存在原生 TTS 时不应使用 Web Speech 播报');
    log('原生 TTS 优先于 Web Speech，并正确接收指令文本、结束后回到待命');

    await nativePage.evaluate(function () { window.__nativeLog = []; });
    await nativePage.locator('#micButton').click();
    await waitForState(nativePage, 'listening');
    await nativePage.waitForFunction(function () {
      return window.__nativeLog.some(function (item) { return item.type === 'startListening'; });
    }, null, { timeout: 2000 });
    const nativeListen = await nativePage.evaluate(function () {
      return window.__nativeLog.find(function (item) { return item.type === 'startListening'; });
    });
    assert(nativeListen && nativeListen.lang === 'zh-CN', 'Android 原生识别应收到 zh-CN 语言');
    await nativePage.evaluate(function () { window.ShengluNativeEvents.speech({ type: 'partial', text: '门把手' }); });
    await nativePage.waitForFunction(function () { return document.querySelector('#transcriptText').textContent.indexOf('门把手') !== -1; }, null, { timeout: 2000 });
    await nativePage.evaluate(function () { window.ShengluNativeEvents.speech({ type: 'final', text: '门把手很烫' }); });
    await waitForGuideTitle(nativePage, '门把手发烫');
    await nativePage.waitForFunction(function () {
      return window.__nativeLog.filter(function (item) { return item.type === 'speak'; }).length > 0;
    }, null, { timeout: 3000 });
    await waitForState(nativePage, 'idle', 5000);
    assert((await spokenCount(nativePage)) === 0, '原生识别后的自动播报也不应回退 Web Speech');
    assert((await nativePage.locator('#transcriptText').textContent()).includes('门把手很烫'), '原生识别结果应进入既有状态机并回显');
    log('原生 ASR 部分/最终结果接入既有状态机，命中指令并自动用原生 TTS 播报');
    await nativeContext.close();

    /* ══════════════ 内置方言音频（离线静态文件） ══════════════ */
    console.log('▶ 内置方言音频（离线静态文件）');
    // Android 移动版没有 Service Worker；测试内置音频时同样禁用 SW，让请求可被路由拦截。
    const staticContext = await createContext(browser, { width: 390, height: 844 }, { extra: { serviceWorkers: 'block' } });
    const staticPage = await newPage(staticContext, 'static-audio', errors);
    await staticPage.addInitScript(function () {
      window.__audioEvents = [];
      const OriginalAudio = window.Audio;
      window.Audio = function () {
        const audio = new OriginalAudio(...arguments);
        window.__staticAudioElement = audio;
        ['playing', 'ended', 'error'].forEach(function (eventName) {
          audio.addEventListener(eventName, function () { window.__audioEvents.push(eventName); });
        });
        return audio;
      };
    });
    let staticAudioRequests = 0;
    let onlineTtsRequests = 0;
    staticPage.on('request', function (request) {
      if (request.url().indexOf('/api/tts?') !== -1) onlineTtsRequests += 1;
    });
    await staticPage.route('**/audio/manifest.js', function (route) {
      return route.fulfill({
        status: 200,
        contentType: 'text/javascript; charset=utf-8',
        body: "window.SHENGLU_AUDIO = { version: 1, source: 'bundled-test', files: { cantonese: { 'fire.general': 'audio/cantonese/fire.general.mp3' } } };"
      });
    });
    await staticPage.route('**/audio/cantonese/fire.general.mp3', function (route) {
      staticAudioRequests += 1;
      return route.fulfill({ status: 200, contentType: 'audio/wav', body: makeTestWav(0.65) });
    });
    await staticPage.goto(BASE, { waitUntil: 'networkidle' });
    await staticPage.waitForTimeout(350);
    await staticPage.locator('#dialectSelect').selectOption('cantonese');
    await staticPage.waitForFunction(function () {
      return document.querySelector('#toastText').textContent.indexOf('内置粤语方言语音') !== -1;
    }, null, { timeout: 3000 });
    await staticPage.waitForFunction(function () {
      return document.querySelector('#statusHint').textContent.indexOf('粤语模式 · 方言播报') !== -1;
    }, null, { timeout: 2000 });
    await staticPage.locator('.scenario-card[data-category="fire"]').click();
    await waitForGuideTitle(staticPage, '先判烟势');
    await staticPage.waitForFunction(function () { return window.__audioEvents.indexOf('playing') !== -1; }, null, { timeout: 4000 });
    assert(staticAudioRequests === 1, '内置方言音频应直接从本地静态文件播放一次');
    assert(onlineTtsRequests === 0, '存在内置音频时不应请求在线 /api/tts');
    await waitForState(staticPage, 'idle', 5000);
    assert((await spokenCount(staticPage)) === 0, '内置方言音频成功时不应回退本机 TTS');
    log('内置方言音频：粤语模式切换提示“内置”、离线静态播放、不请求在线 TTS 且不回退本机 TTS');
    await staticContext.close();

    /* ══════════════ 控制台错误检查 ══════════════ */
    assert(errors.length === 0, '浏览器控制台不应有错误：\n' + errors.join('\n'));
    log('全流程无控制台错误与未捕获异常');

    console.log('\n全部端到端验收通过。截图已保存到 tests/screenshots/。');
  } finally {
    if (browser) await browser.close();
    server.kill();
    if (errors.length && serverLog) {
      console.error('服务器日志：\n' + serverLog);
    }
  }
}

main().catch(function (error) {
  console.error('\n端到端验收失败：');
  console.error(error && error.stack ? error.stack : error);
  process.exitCode = 1;
});
