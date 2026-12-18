#!/usr/bin/env node
/*
 * 生路 · 推送前隐私检查
 *
 * 用法：
 *   node scripts/check-privacy.mjs                 扫描当前 HEAD 的完整文件树
 *   node scripts/check-privacy.mjs --file <path>   扫描一个工作区文件（自查/测试用）
 *   node scripts/check-privacy.mjs --pre-push      由 .githooks/pre-push 调用：
 *                                                  只扫描本次推送会带上的新提交
 *
 * 发现高风险内容时退出码为 1；Git 收到非零退出码会中止推送。
 * 退出码 2 表示检查器自身运行失败（同样会阻止推送，避免“没检查成功却放行”）。
 *
 * 说明：
 * - 只检测高置信度模式，目标是把本机路径、账号/令牌/私钥、个人邮箱/手机号、
 *   本地代理、DSH Session ID 等挡在公开仓库之外。
 * - 二进制文件（图片、音视频、压缩包）不做 OCR/内容扫描；提交作者邮箱也不在
 *   本脚本检查范围内。
 * - 本脚本自己和 .githooks/pre-push 不参与扫描，避免规则文本自触发。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const SELF_PATHS = new Set(['scripts/check-privacy.mjs', '.githooks/pre-push']);
const MAX_BLOB_BYTES = 2 * 1024 * 1024;
const ALLOWED_LOOPBACK_PORTS = new Set(['4173', '4180', '4199', '4203']);
const EMAIL_ALLOWLIST = /^(?:git@(?:github|gitee|gitlab)\.com|noreply@github\.com|[^@\s]+@users\.noreply\.github\.com|[^@\s]+@example\.(?:com|org|net))$/i;

const RULES = [
  {
    id: 'private-key',
    label: '私钥文件内容',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
    mask: true
  },
  {
    id: 'github-token',
    label: 'GitHub 令牌',
    regex: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    mask: true
  },
  {
    id: 'api-key',
    label: 'API 密钥/云访问密钥',
    regex: /\b(?:sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[abprs]-[A-Za-z0-9-]{10,})\b/g,
    mask: true
  },
  {
    id: 'bearer-token',
    label: 'Bearer 认证令牌',
    regex: /\bAuthorization\s*:\s*Bearer\s+[A-Za-z0-9._~+/-]{20,}=*/gi,
    mask: true
  },
  {
    id: 'hardcoded-credential',
    label: '硬编码密码/密钥',
    regex: /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\b\s*[:=]\s*['"][^'"\s]{8,}['"]/gi,
    mask: true
  },
  {
    id: 'windows-user-path',
    label: 'Windows 本机绝对路径/用户目录',
    regex: /(?<![A-Za-z0-9])[A-Za-z]:\\[^\s`"'<>|]+/g
  },
  {
    id: 'unix-home-path',
    label: 'macOS/Linux 用户主目录绝对路径',
    regex: /(?<![\w])(?:\/Users\/|\/home\/)[^\s/`"'<>]+/g
  },
  {
    id: 'personal-email',
    label: '个人邮箱地址',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    mask: true,
    accept: function (match) { return EMAIL_ALLOWLIST.test(match); }
  },
  {
    id: 'phone-number',
    label: '疑似手机号码',
    regex: /(?<!\d)1[3-9]\d{9}(?!\d)/g,
    mask: true
  },
  {
    id: 'nonstandard-loopback-port',
    label: '本机非项目常用端口（可能暴露本地代理/调试端口）',
    regex: /\b(?:127\.0\.0\.1|localhost):(\d{2,5})\b/gi,
    accept: function (match) {
      const port = match.slice(match.lastIndexOf(':') + 1);
      return ALLOWED_LOOPBACK_PORTS.has(port);
    }
  },
  {
    id: 'local-proxy-config',
    label: '本机代理环境变量/代理工具',
    regex: /\b(?:https?_proxy|all_proxy)\b\s*[:=]\s*\S+|\b(?:v2rayN?|xray)\b/gi
  },
  {
    id: 'dsh-session-id',
    label: 'DSH Session ID',
    regex: /\bsession-[0-9a-f]{8}-[0-9a-f-]{20,}\b/gi
  }
];

const BANNED_FILE_RULES = [
  { id: 'env-file', label: '环境变量/密钥文件', regex: /^\.env(?:\..+)?$/i, allow: /^\.env\.(?:example|sample|template)$/i },
  { id: 'ssh-private-key', label: 'SSH 私钥文件', regex: /^id_(?:rsa|dsa|ecdsa|ed25519)$/i },
  { id: 'keystore-like', label: '证书/密钥库文件', regex: /\.(?:pem|key|p12|pfx|jks|keystore)$/i },
  { id: 'local-properties', label: 'Android 本机配置文件', regex: /^local\.properties$/i }
];

function runGit(args, options) {
  return spawnSync('git', args, Object.assign({ encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }, options || {}));
}

function die(message) {
  console.error('privacy-check 运行失败：' + message);
  process.exit(2);
}

function maskExcerpt(text) {
  const compact = String(text).replace(/\s+/g, ' ').trim();
  if (compact.length <= 10) return '***';
  return compact.slice(0, 4) + '…' + compact.slice(-3);
}

function scanText(sourceLabel, text) {
  const findings = [];
  const lines = String(text).split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line) continue;
    for (const rule of RULES) {
      const re = new RegExp(rule.regex.source, rule.regex.flags);
      for (const match of line.matchAll(re)) {
        const value = match[0];
        if (rule.accept && rule.accept(value)) continue;
        findings.push({
          id: rule.id,
          label: rule.label,
          source: sourceLabel,
          line: index + 1,
          excerpt: rule.mask ? maskExcerpt(value) : value.slice(0, 180)
        });
      }
    }
  }
  return findings;
}

function scanPath(sourceLabel, filePath) {
  const base = path.posix.basename(String(filePath).replace(/\\/g, '/'));
  for (const rule of BANNED_FILE_RULES) {
    if (!rule.regex.test(base)) continue;
    if (rule.allow && rule.allow.test(base)) continue;
    return [{
      id: rule.id,
      label: rule.label,
      source: sourceLabel,
      line: 0,
      excerpt: sourceLabel
    }];
  }
  return [];
}

function isBinary(buffer) {
  const limit = Math.min(buffer.length, 8192);
  for (let i = 0; i < limit; i += 1) if (buffer[i] === 0) return true;
  return false;
}

function scanBuffer(sourceLabel, filePath, buffer) {
  const pathFindings = scanPath(sourceLabel, filePath);
  if (pathFindings.length) return pathFindings;
  if (buffer.length > MAX_BLOB_BYTES) return [];
  if (isBinary(buffer)) return [];
  return scanText(sourceLabel, buffer.toString('utf8'));
}

function getHead() {
  const r = runGit(['rev-parse', '--verify', 'HEAD']);
  if (r.status !== 0) die('当前目录不是 Git 仓库，或还没有提交（HEAD 不存在）');
  return r.stdout.trim();
}

function collectTree(commit) {
  const r = runGit(['ls-tree', '-r', '-z', '--full-tree', commit]);
  if (r.status !== 0) die('读取 ' + commit + ' 的文件树失败：' + (r.stderr || '').trim());
  const entries = [];
  for (const token of r.stdout.split('\0')) {
    if (!token) continue;
    const tab = token.indexOf('\t');
    if (tab === -1) continue;
    const meta = token.slice(0, tab).trim().split(/\s+/);
    const type = meta[1];
    const object = meta[2];
    const filePath = token.slice(tab + 1).replace(/\\/g, '/');
    if (type !== 'blob') continue;
    entries.push({ object, path: filePath });
  }
  return entries;
}

function scanCommits(commits, contextLabel) {
  const findings = [];
  const seenBlobs = new Set();
  const seenFiles = new Set();
  let scannedFiles = 0;
  for (const commit of commits) {
    const tree = collectTree(commit);
    for (const entry of tree) {
      if (SELF_PATHS.has(entry.path)) continue;
      const key = entry.object + ':' + entry.path;
      if (seenBlobs.has(key)) continue;
      seenBlobs.add(key);
      const blob = runGit(['cat-file', 'blob', entry.object], { encoding: 'buffer', maxBuffer: MAX_BLOB_BYTES + 1024 * 1024 });
      if (blob.status !== 0) die('读取 blob ' + entry.object + ' 失败');
      const label = entry.path + (contextLabel ? ' (' + contextLabel + ')' : '');
      const found = scanBuffer(entry.path, entry.path, blob.stdout);
      if (found.length) {
        for (const f of found) {
          f.source = entry.path;
          f.context = contextLabel;
        }
        findings.push.apply(findings, found);
      }
      scannedFiles += 1;
      seenFiles.add(entry.path);
    }
  }
  return { findings, scannedFiles, distinctFiles: seenFiles.size };
}

function summarizeFindings(findings) {
  if (!findings.length) return;
  console.error('✗ 隐私检查未通过：发现 ' + findings.length + ' 处需要处理的内容');
  const shown = findings.slice(0, 80);
  for (const f of shown) {
    console.error('  [' + f.id + '] ' + f.source + (f.line ? ':' + f.line : '') + (f.context ? ' — ' + f.context : '') + '：' + f.label);
    console.error('    ' + f.excerpt);
  }
  if (findings.length > shown.length) console.error('  …还有 ' + (findings.length - shown.length) + ' 处未显示');
  console.error('已阻止本次操作。请修改/移出相关内容后重新提交；确需绕过请自行确认风险。');
}

function fail(findings) {
  summarizeFindings(findings);
  process.exit(1);
}

function checkPrePush() {
  if (process.stdin.isTTY) die('--pre-push 应从 Git 标准输入读取待推送引用，请用 npm run privacy:check 手动扫描');
  const input = fs.readFileSync(0, 'utf8');
  const refs = input.split(/\r?\n/).map(function (line) { return line.trim(); }).filter(Boolean);
  if (!refs.length) {
    console.log('✓ 隐私检查通过：本次没有可推送的引用');
    return;
  }
  const zero = '0000000000000000000000000000000000000000';
  const commits = new Set();
  for (const line of refs) {
    const parts = line.split(/\s+/);
    if (parts.length < 4) continue;
    const localSha = parts[1];
    const remoteSha = parts[3];
    if (localSha === zero) continue;
    let range;
    if (remoteSha === zero) {
      range = [localSha];
    } else {
      const check = runGit(['cat-file', '-e', remoteSha + '^{commit}']);
      range = check.status === 0 ? [remoteSha + '..' + localSha] : [localSha];
    }
    const list = runGit(['rev-list'].concat(range));
    if (list.status !== 0) die('无法枚举待推送提交：' + (list.stderr || '').trim());
    for (const sha of list.stdout.split(/\r?\n/).filter(Boolean)) commits.add(sha);
  }
  if (!commits.size) {
    console.log('✓ 隐私检查通过：本次没有可推送的新提交');
    return;
  }
  const allFindings = [];
  let files = 0;
  for (const commit of commits) {
    const r = scanCommits([commit], 'commit ' + commit.slice(0, 7));
    files += r.scannedFiles;
    allFindings.push.apply(allFindings, r.findings);
  }
  if (allFindings.length) fail(allFindings);
  console.log('✓ 隐私检查通过：扫描 ' + commits.size + ' 个待推送提交，共 ' + files + ' 个文件');
}

function checkFile(filePath) {
  const full = path.resolve(filePath);
  if (!fs.existsSync(full)) die('文件不存在：' + filePath);
  const buffer = fs.readFileSync(full);
  const label = path.relative(process.cwd(), full).replace(/\\/g, '/') || full;
  const findings = scanBuffer(label, label, buffer);
  if (findings.length) fail(findings);
  console.log('✓ 隐私检查通过：' + label);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--pre-push')) {
    checkPrePush();
    return;
  }
  const fileIndex = args.indexOf('--file');
  if (fileIndex !== -1) {
    const filePath = args[fileIndex + 1];
    if (!filePath) die('--file 后面需要文件路径');
    checkFile(filePath);
    return;
  }
  const head = getHead();
  const r = scanCommits([head], 'HEAD ' + head.slice(0, 7));
  if (r.findings.length) fail(r.findings);
  console.log('✓ 隐私检查通过：扫描 HEAD 树中 ' + r.scannedFiles + ' 个文件');
}

main();
