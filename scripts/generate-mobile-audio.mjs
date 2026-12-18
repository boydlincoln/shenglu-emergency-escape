/*
 * 为 Android 移动版预生成内置方言音频
 * 运行：npm run mobile:audio
 *
 * 使用与 Web 版相同的 Edge 大声朗读神经音色，为 32 个困境 + 通用原则卡生成
 * 粤语 / 东北话 / 陕西话 MP3，并写入 assets/web/audio/manifest.js。
 * 生成的音频会被打包进 APK：Android 端无需 Node 服务器，也能离线、即时播放方言指令。
 * 该脚本只在开发/发版时运行；需要联网与 msedge-tts，不需要应用运行时联网。
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GUIDES = require('../data/guides.js');
const DIALECTS = require('../data/dialects.js').dialects;
const OUT_DIR = path.resolve(ROOT, process.env.MOBILE_AUDIO_DIR || path.join('android-app', 'app', 'src', 'main', 'assets', 'web', 'audio'));
// Edge 公共朗读接口对突发并发较敏感：默认顺序生成，失败后退避重试。
const CONCURRENCY = Math.max(1, Math.min(4, Number(process.env.MOBILE_AUDIO_CONCURRENCY || 1)));
const RETRIES = 5;

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function synthesize(voice, text) {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 10000, synthesisTimeoutMs: 30000 });
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  const { audioStream } = tts.toStream(escapeXml(text));
  return await new Promise(function (resolve, reject) {
    const chunks = [];
    let settled = false;
    const timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      try { audioStream.destroy(); } catch (err) { /* 忽略 */ }
      reject(new Error('合成超时'));
    }, 40000);
    function finish(err, buffer) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(buffer);
    }
    audioStream.on('data', function (chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    audioStream.on('end', function () {
      const buffer = Buffer.concat(chunks);
      if (buffer.length < 512) finish(new Error('没有返回音频'));
      else finish(null, buffer);
    });
    audioStream.on('error', function (err) { finish(err); });
    audioStream.on('close', function () {
      if (settled) return;
      const buffer = Buffer.concat(chunks);
      if (buffer.length >= 512) finish(null, buffer);
      else finish(new Error('音频流提前关闭'));
    });
  });
}

const allGuides = [GUIDES.generalGuide].concat(GUIDES.guides);
const dialects = DIALECTS.filter(function (dialect) { return dialect.remoteTts && dialect.remoteTts.engine === 'edge'; });
const jobs = [];
for (const dialect of dialects) {
  for (const guide of allGuides) {
    jobs.push({ dialect: dialect, guide: guide, url: 'audio/' + dialect.id + '/' + guide.id + '.mp3' });
  }
}

console.log('目标目录：' + OUT_DIR);
console.log('待生成：' + jobs.length + ' 个音频（' + allGuides.length + ' 条指令 × ' + dialects.length + ' 种方言）');
fs.mkdirSync(OUT_DIR, { recursive: true });

let nextIndex = 0;
let completed = 0;
let skipped = 0;
let failed = 0;
const manifest = { version: 1, source: 'bundled-edge-tts', generatedAt: new Date().toISOString(), files: {} };

async function processJob(job) {
  const outPath = path.join(OUT_DIR, job.dialect.id, job.guide.id + '.mp3');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 512) {
    skipped += 1;
    return;
  }
  let lastError = null;
  for (let attempt = 1; attempt <= RETRIES; attempt += 1) {
    try {
      const buffer = await synthesize(job.dialect.remoteTts.voice, job.guide.speech);
      const tmp = outPath + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, buffer);
      fs.renameSync(tmp, outPath);
      return;
    } catch (err) {
      lastError = err;
      if (attempt < RETRIES) await new Promise(function (resolve) { setTimeout(resolve, attempt * 1600); });
    }
  }
  failed += 1;
  console.error('✗ ' + job.dialect.id + ' / ' + job.guide.id + '：' + (lastError && lastError.message));
}

async function worker() {
  while (true) {
    const index = nextIndex;
    nextIndex += 1;
    if (index >= jobs.length) return;
    await processJob(jobs[index]);
    await new Promise(function (resolve) { setTimeout(resolve, 250); });
    completed += 1;
    if (completed % 10 === 0 || completed === jobs.length) {
      console.log('进度：' + completed + '/' + jobs.length + '（跳过已有 ' + skipped + '，失败 ' + failed + '）');
    }
  }
}

async function main() {
  const startedAt = Date.now();
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  if (failed > 0) {
    throw new Error('有 ' + failed + ' 个音频生成失败，请检查网络后重试（已成功的文件会跳过）');
  }
  for (const dialect of dialects) {
    manifest.files[dialect.id] = {};
    for (const guide of allGuides) {
      const job = jobs.find(function (item) { return item.dialect.id === dialect.id && item.guide.id === guide.id; });
      const filePath = path.join(OUT_DIR, dialect.id, guide.id + '.mp3');
      if (!fs.existsSync(filePath) || fs.statSync(filePath).size <= 512) {
        throw new Error('缺少音频：' + dialect.id + '/' + guide.id);
      }
      manifest.files[dialect.id][guide.id] = job.url;
    }
  }
  const manifestPath = path.join(OUT_DIR, 'manifest.js');
  const content = '/* 由 scripts/generate-mobile-audio.mjs 生成，请勿手工修改。 */\n'
    + 'window.SHENGLU_AUDIO = ' + JSON.stringify(manifest, null, 2) + ';\n';
  fs.writeFileSync(manifestPath, content, 'utf8');
  console.log('完成：' + jobs.length + ' 个音频，跳过已有 ' + skipped + ' 个，用时 ' + ((Date.now() - startedAt) / 1000).toFixed(1) + ' 秒');
  console.log('清单：' + manifestPath);
}

main().catch(function (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
