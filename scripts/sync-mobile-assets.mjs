/*
 * 把根目录的 Web 应用同步到 Android 项目中，供 WebView 从 assets/web 离线加载。
 * 运行：npm run mobile:assets
 *
 * 注意：assets/web/audio 下的内置方言音频由 mobile:audio 生成，同步时会保留，
 * 不会用根目录的占位 manifest.js 覆盖已生成的移动端音频清单。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST = path.join(ROOT, 'android-app', 'app', 'src', 'main', 'assets', 'web');

const ENTRIES = [
  'index.html',
  'styles.css',
  'app.js',
  'engine.js',
  'icons.js',
  'manifest.webmanifest',
  'data',
  'icons',
  'assets'
];

function removeOtherEntries() {
  if (!fs.existsSync(DEST)) return;
  for (const name of fs.readdirSync(DEST)) {
    if (name === 'audio') continue;
    fs.rmSync(path.join(DEST, name), { recursive: true, force: true });
  }
}

function copyEntry(name) {
  const source = path.join(ROOT, name);
  const target = path.join(DEST, name);
  if (!fs.existsSync(source)) {
    throw new Error('缺少源文件：' + source);
  }
  fs.cpSync(source, target, { recursive: true });
}

function ensureAudio() {
  const targetDir = path.join(DEST, 'audio');
  fs.mkdirSync(targetDir, { recursive: true });
  const targetManifest = path.join(targetDir, 'manifest.js');
  if (!fs.existsSync(targetManifest)) {
    fs.copyFileSync(path.join(ROOT, 'audio', 'manifest.js'), targetManifest);
    fs.writeFileSync(path.join(targetDir, '.placeholder'), '请在打包前运行 npm run mobile:audio 生成内置方言音频。\n', 'utf8');
  } else {
    const placeholder = path.join(targetDir, '.placeholder');
    if (fs.existsSync(placeholder)) fs.rmSync(placeholder, { force: true });
  }
}

fs.mkdirSync(DEST, { recursive: true });
removeOtherEntries();
for (const entry of ENTRIES) copyEntry(entry);
ensureAudio();

const audioManifest = fs.readFileSync(path.join(DEST, 'audio', 'manifest.js'), 'utf8');
const populated = audioManifest.indexOf('bundled-edge-tts') !== -1;
console.log('Web 资源已同步到：' + DEST);
console.log('内置方言音频清单：' + (populated ? '已生成（离线方言音频可用）' : '占位（运行 npm run mobile:audio 生成）'));
