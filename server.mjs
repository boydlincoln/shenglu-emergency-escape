/*
 * 生路 · 本地服务器
 * - 静态资源：零依赖提供页面、脚本、知识库与 PWA 资源
 * - 在线方言语音：/api/tts/status 与 /api/tts，使用可选的 msedge-tts（微软 Edge 大声朗读服务）
 *   需要联网；首次合成后写入 .cache/tts，之后的相同文本直接复用缓存。
 * 环境变量：
 *   PORT=4173           服务端口
 *   HOST=127.0.0.1      监听地址
 *   TTS_DISABLED=1      关闭在线方言语音（测试/纯离线时使用）
 *   TTS_CACHE_DIR=...   自定义在线语音缓存目录（默认 .cache/tts）
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';

const require = createRequire(import.meta.url);
let DIALECT_DATA = { dialects: [] };
try {
  DIALECT_DATA = require('./data/dialects.js');
} catch (err) {
  console.warn('[tts] 读取方言配置失败：' + (err && err.message));
}
const DIALECTS = Array.isArray(DIALECT_DATA.dialects) ? DIALECT_DATA.dialects : [];
const DIALECT_BY_ID = new Map(DIALECTS.map(function (dialect) { return [dialect.id, dialect]; }));

const TTS_DISABLED = process.env.TTS_DISABLED === '1';
const TTS_CACHE_DIR = path.resolve(ROOT, process.env.TTS_CACHE_DIR || '.cache/tts');

let edgeProvider = null;
if (!TTS_DISABLED) {
  try {
    const mod = await import('msedge-tts');
    if (mod && mod.MsEdgeTTS && mod.OUTPUT_FORMAT) edgeProvider = mod;
  } catch (err) {
    console.warn('[tts] 未安装 msedge-tts，在线方言语音不可用；可执行 npm install 后重启。');
  }
}
const ttsEnabled = !!edgeProvider && !TTS_DISABLED;
const ttsInflight = new Map();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({
    'Content-Type': 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  }, headers || {}));
  res.end(body);
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(body);
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function ttsStatusPayload() {
  const dialects = {};
  DIALECTS.forEach(function (dialect) {
    const remote = dialect.remoteTts;
    const available = !!(ttsEnabled && remote && remote.engine === 'edge');
    dialects[dialect.id] = available
      ? { available: true, engine: remote.engine, voice: remote.voice, label: remote.label || '' }
      : { available: false, engine: remote ? remote.engine : null };
  });
  return {
    enabled: ttsEnabled,
    provider: 'msedge-tts',
    dialects: dialects
  };
}

function ttsCachePath(voice, text) {
  const hash = crypto.createHash('sha256').update(voice + '\n' + text, 'utf8').digest('hex');
  return path.join(TTS_CACHE_DIR, hash + '.mp3');
}

async function synthesizeWithEdge(voice, text) {
  if (!edgeProvider) throw new Error('edge provider unavailable');
  const { MsEdgeTTS, OUTPUT_FORMAT } = edgeProvider;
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
      reject(new Error('在线语音合成超时'));
    }, 35000);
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
      if (buffer.length < 512) finish(new Error('在线语音没有返回音频'));
      else finish(null, buffer);
    });
    audioStream.on('error', function (err) { finish(err); });
    audioStream.on('close', function () {
      if (settled) return;
      const buffer = Buffer.concat(chunks);
      if (buffer.length >= 512) finish(null, buffer);
      else finish(new Error('在线语音音频流提前关闭'));
    });
  });
}

async function getOrCreateTts(dialect, text) {
  const remote = dialect.remoteTts;
  const voice = remote.voice;
  const cachePath = ttsCachePath(voice, text);
  try {
    const cached = await fs.promises.readFile(cachePath);
    if (cached.length > 512) return { buffer: cached, cache: 'hit' };
  } catch (err) {
    if (err && err.code !== 'ENOENT') console.warn('[tts] 读取缓存失败：' + err.message);
  }

  const key = voice + '\n' + text;
  if (!ttsInflight.has(key)) {
    const task = (async function () {
      const buffer = await synthesizeWithEdge(voice, text);
      await fs.promises.mkdir(TTS_CACHE_DIR, { recursive: true });
      const tempPath = cachePath + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tempPath, buffer);
      await fs.promises.rename(tempPath, cachePath);
      return buffer;
    })().finally(function () { ttsInflight.delete(key); });
    ttsInflight.set(key, task);
  }
  const buffer = await ttsInflight.get(key);
  return { buffer: buffer, cache: 'miss' };
}

async function handleApi(req, res, url, pathname) {
  if (pathname === '/api/tts/status') {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed' });
      return;
    }
    sendJson(res, 200, ttsStatusPayload());
    return;
  }

  if (pathname === '/api/tts') {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed' });
      return;
    }
    const dialectId = url.searchParams.get('dialect') || '';
    const dialect = DIALECT_BY_ID.get(dialectId);
    if (!dialect) {
      sendJson(res, 400, { error: 'unknown_dialect' });
      return;
    }
    const remote = dialect.remoteTts;
    if (!remote || remote.engine !== 'edge') {
      sendJson(res, 400, { error: 'unsupported_dialect', message: '该方言暂无免密方言音色' });
      return;
    }
    if (!ttsEnabled) {
      sendJson(res, 503, { error: 'tts_unavailable', message: '在线方言语音未启用' });
      return;
    }
    const text = (url.searchParams.get('text') || '').replace(/\s+/g, ' ').trim();
    if (!text) {
      sendJson(res, 400, { error: 'empty_text' });
      return;
    }
    if (text.length > 600) {
      sendJson(res, 413, { error: 'text_too_long' });
      return;
    }
    try {
      const result = await getOrCreateTts(dialect, text);
      res.writeHead(200, {
        'Content-Type': 'audio/mpeg',
        'Content-Length': result.buffer.length,
        'Cache-Control': 'public, max-age=86400',
        'X-TTS-Cache': result.cache,
        'X-TTS-Voice': remote.voice,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(result.buffer);
    } catch (err) {
      console.error('[tts] 合成失败：' + (err && err.message));
      sendJson(res, 502, { error: 'tts_failed', message: '在线方言语音合成失败' });
    }
    return;
  }

  sendJson(res, 404, { error: 'not_found' });
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }

  if (pathname.endsWith('/')) pathname += 'index.html';
  const filePath = path.resolve(ROOT, '.' + pathname);

  // 防止目录穿越：解析后的真实路径必须位于项目目录内。
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    send(res, 403, 'Forbidden');
    return;
  }

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    send(res, 404, 'Not Found');
    return;
  }

  if (stat.isDirectory()) {
    res.writeHead(302, { Location: pathname + '/' });
    res.end();
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache, no-store, must-revalidate',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  };

  if (req.method === 'HEAD') {
    res.writeHead(200, headers);
    res.end();
    return;
  }

  res.writeHead(200, headers);
  const stream = fs.createReadStream(filePath);
  stream.on('error', function () { res.destroy(); });
  stream.pipe(res);
}

const server = http.createServer(function (req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === '/api' || pathname.indexOf('/api/') === 0) {
      handleApi(req, res, url, pathname).catch(function (err) {
        console.error('[api] 处理失败：' + (err && err.message));
        if (!res.headersSent) sendJson(res, 500, { error: 'internal_error' });
        else res.destroy();
      });
      return;
    }
    serveStatic(req, res, pathname);
  } catch (err) {
    send(res, 400, 'Bad Request');
  }
});

server.on('error', function (err) {
  if (err && err.code === 'EADDRINUSE') {
    console.error('端口 ' + PORT + ' 已被占用。请换一个端口，例如：PORT=4180 npm start');
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, function () {
  console.log('生路 · 语音应急逃生助手');
  console.log('本地地址：http://' + HOST + ':' + PORT + '/');
  if (ttsEnabled) {
    console.log('在线方言语音：已启用（粤语、东北话、陕西话；首次合成后缓存到 .cache/tts）');
  } else {
    console.log('在线方言语音：未启用（TTS_DISABLED=1 或未安装 msedge-tts），方言播报将回退本机/普通话语音');
  }
  console.log('按 Ctrl+C 停止服务');
});
