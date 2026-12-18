/*
 * 从 SVG 源文件生成 PWA / iOS 所需的 PNG 图标。
 * 运行：node scripts/generate-icons.mjs
 * 需要本机已安装 Playwright 与 Edge / Chrome；不参与应用运行。
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadPlaywright() {
  try {
    return require('playwright');
  } catch (err) {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return require(path.join(globalRoot, 'playwright'));
  }
}

const { chromium } = loadPlaywright();
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge', headless: true });
const jobs = [
  { src: 'icons/icon-maskable.svg', out: 'icons/icon-512.png', size: 512 },
  { src: 'icons/icon-maskable.svg', out: 'icons/icon-192.png', size: 192 },
  { src: 'icons/icon-maskable.svg', out: 'icons/apple-touch-icon.png', size: 180 },
  { src: 'icons/icon-maskable.svg', out: 'icons/icon-maskable-512.png', size: 512 }
];

for (const job of jobs) {
  const page = await browser.newPage({ viewport: { width: job.size, height: job.size }, deviceScaleFactor: 1 });
  const url = pathToFileURL(path.join(root, job.src)).href;
  await page.goto(url);
  await page.screenshot({ path: path.join(root, job.out), clip: { x: 0, y: 0, width: job.size, height: job.size } });
  await page.close();
  console.log('generated', job.out, job.size + 'x' + job.size);
}

await browser.close();
