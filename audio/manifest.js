/*
 * 生路 · 内置方言音频清单（占位）
 * Web 版通常没有内置方言音频，由 server.mjs 的 /api/tts 在线合成；
 * Android 移动版会把 scripts/generate-mobile-audio.mjs 生成的真实音频清单
 * 覆盖到 assets/web/audio/manifest.js，使方言播报可离线、即时播放。
 */
(function (root) {
  root.SHENGLU_AUDIO = { version: 1, source: 'none', files: {} };
})(typeof globalThis !== 'undefined' ? globalThis : this);
