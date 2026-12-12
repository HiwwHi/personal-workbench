#!/usr/bin/env node
/*
 * 语法检查：把每个前端 .js 复制成 .mjs 交给 node --check（ES module 的 .js 直接 --check 会被当 CJS）。
 * 临时文件建在系统临时目录，跑完删掉，不碰项目目录。也不联网。
 * 用法：npm run check（之后还会跑一遍 selfcheck）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const startedAt = Date.now();

function collect(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) collect(full, out);
    else if (/\.js$/i.test(e.name)) out.push(full);
  }
}

function check(file) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    return true;
  } catch (e) {
    const msg = String((e.stderr && e.stderr.toString()) || e.message || '');
    console.error('  ' + msg.split('\n').slice(0, 3).join('\n  '));
    return false;
  }
}

const front = [];
collect(path.join(ROOT, 'assets', 'js'), front);
// node 侧脚本：CJS，直接 --check
const nodeFiles = ['server.js', 'electron/main.js', 'electron/preload.js', 'scripts/selfcheck.js', 'scripts/check.js', 'scripts/changelog-section.js']
  .map(f => path.join(ROOT, f))
  .filter(f => fs.existsSync(f));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-check-'));
let bad = 0;
try {
  for (const f of front) {
    const copy = path.join(tmp, 'x.mjs');
    fs.copyFileSync(f, copy);
    if (!check(copy)) { bad++; console.error('语法错误：' + path.relative(ROOT, f)); }
  }
  for (const f of nodeFiles) {
    if (!check(f)) { bad++; console.error('语法错误：' + path.relative(ROOT, f)); }
  }
} finally {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 删不掉也不影响结果 */ }
}

/* package.json 基本结构 + 两份文件版本号一致：这类问题等到打包 / 发版才发现最亏 */
function checkPackage() {
  let pkg, lock;
  try { pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')); }
  catch (e) { console.error('  package.json 解析失败：' + e.message); return false; }
  const need = ['name', 'version', 'main', 'build', 'scripts'];
  const missing = need.filter(k => !pkg[k]);
  if (missing.length) { console.error('  package.json 缺少字段：' + missing.join(', ')); return false; }
  if (!pkg.scripts.check) { console.error('  package.json 缺少 scripts.check'); return false; }
  try { lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')); }
  catch { console.error('  package-lock.json 解析失败'); return false; }
  const lockVer = lock.version || (lock.packages && lock.packages[''] && lock.packages[''].version);
  if (lockVer !== pkg.version) {
    console.error(`  package.json(${pkg.version}) 与 package-lock.json(${lockVer}) 版本不一致`);
    return false;
  }
  return true;
}

if (!checkPackage()) { bad++; console.error('package.json 校验未通过'); }
/* workflows 至少要有 name / on / jobs，缺一个 GitHub 会静默忽略整个文件 */
function checkWorkflows() {
  const dir = path.join(ROOT, '.github', 'workflows');
  if (!fs.existsSync(dir)) return true;
  let ok = true;
  for (const f of fs.readdirSync(dir).filter(n => /\.ya?ml$/i.test(n))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    const missing = ['name', 'on', 'jobs'].filter(k => !new RegExp('^' + k + ':', 'm').test(text));
    if (missing.length) { console.error('  workflows/' + f + ' 缺少：' + missing.join(', ')); ok = false; }
  }
  return ok;
}
if (!checkWorkflows()) { bad++; console.error('workflow 校验未通过'); }


if (bad) {
  console.error(`\n${bad} 个文件没过语法检查`);
  process.exit(1);
}
console.log();
console.log(`语法检查通过：${front.length} 个前端模块 + ${nodeFiles.length} 个 node 脚本；package.json 结构 / 版本号一致`);
console.log(`耗时 ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
