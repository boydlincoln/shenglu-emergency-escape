/*
 * 在线方言语音冒烟测试
 * 运行：npm run test:tts
 * 需要联网与已安装的 msedge-tts；会启动临时服务器（默认端口 4203），验证：
 *   1) /api/tts/status 返回可用方言
 *   2) 粤语 / 东北话 / 陕西话能真实合成 MP3，并且第二次请求命中磁盘缓存
 *   3) 四川话等无免密音色的方言返回明确的 unsupported_dialect
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = require('../data/guides.js');
const PORT = Number(process.env.TTS_SMOKE_PORT || 4203);
const BASE = 'http://127.0.0.1:' + PORT;
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: ROOT,
  env: Object.assign({}, process.env, { PORT: String(PORT), HOST: '127.0.0.1', TTS_DISABLED: '' }),
  stdio: ['ignore', 'pipe', 'pipe']
});
server.stdout.on('data', function (chunk) { process.stdout.write(chunk); });
server.stderr.on('data', function (chunk) { process.stderr.write(chunk); });

async function waitForServer() {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(BASE + '/api/tts/status');
      if (response.ok) return response.json();
    } catch (err) { /* 继续等待 */ }
    await new Promise(function (resolve) { setTimeout(resolve, 150); });
  }
  throw new Error('服务器未能启动');
}

async function main() {
  try {
    const status = await waitForServer();
    console.log('\nTTS 状态：' + JSON.stringify(status));
    if (!status.enabled) {
      throw new Error('在线方言语音未启用：请确认已执行 npm install（msedge-tts）且未设置 TTS_DISABLED=1');
    }
    const sample = DATA.guides.find(function (guide) { return guide.id === 'mudslide.general'; }).speech;
    const cases = [
      ['cantonese', '粤语'],
      ['dongbei', '东北话'],
      ['shaanxi', '陕西话']
    ];
    for (const [dialectId, label] of cases) {
      const info = status.dialects[dialectId];
      if (!info || !info.available) {
        console.log('跳过 ' + label + '：当前服务未声明可用');
        continue;
      }
      const url = BASE + '/api/tts?dialect=' + dialectId + '&text=' + encodeURIComponent(sample);
      const startedAt = Date.now();
      const response = await fetch(url);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!response.ok || response.headers.get('content-type') !== 'audio/mpeg' || buffer.length < 4096) {
        throw new Error(label + ' 合成失败：HTTP ' + response.status + '，' + buffer.length + ' 字节');
      }
      const firstMs = Date.now() - startedAt;
      const again = await fetch(url);
      const againBuffer = Buffer.from(await again.arrayBuffer());
      const cache = again.headers.get('x-tts-cache');
      if (againBuffer.length !== buffer.length || cache !== 'hit') {
        throw new Error(label + ' 的缓存复用不符合预期（cache=' + cache + '）');
      }
      console.log('✓ ' + label + '：' + buffer.length + ' 字节 MP3，首次 ' + firstMs + 'ms，二次命中缓存 ' + (Date.now() - startedAt - firstMs) + 'ms');
    }
    for (const [dialectId, label] of [['sichuan', '四川话'], ['henan', '河南话']]) {
      const response = await fetch(BASE + '/api/tts?dialect=' + dialectId + '&text=' + encodeURIComponent('测试'));
      const payload = await response.json();
      if (response.status !== 400 || payload.error !== 'unsupported_dialect') {
        throw new Error(label + ' 应返回 unsupported_dialect，实际为 HTTP ' + response.status);
      }
      console.log('✓ ' + label + '：暂无免密方言音色，接口明确返回 unsupported_dialect');
    }
    console.log('\n在线方言语音冒烟测试通过。');
  } finally {
    server.kill();
  }
}

main().catch(function (err) {
  console.error('\n在线方言语音冒烟测试失败：' + (err && err.stack ? err.stack : err));
  server.kill();
  process.exitCode = 1;
});
