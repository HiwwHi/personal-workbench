import * as store from './store.js';
import { toast } from './ui.js';

const DB_NAME = 'wb-notes-fs';
const STORE = 'handles';

/* 槽位：work = 工作流程笔记，know = 知识笔记，runtime = 中间文件目录 */
export const SLOTS = ['work', 'know'];
export const SLOT_LABEL = { work: '工作流程笔记', know: '知识笔记' };
const KEY = { work: 'dir:work', know: 'dir:know', runtime: 'dir:runtime' };
const SLOT_NAME = { work: '工作笔记', know: '知识笔记', runtime: '中间文件' };

export const supported = () => typeof window.showDirectoryPicker === 'function';

let handles = { work: null, know: null, runtime: null };

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, val) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(val, key);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

async function idbDel(key) {
  const db = await idb();
  return new Promise(resolve => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve(true);
  });
}

export async function pickDir(slot = 'work') {
  if (!supported()) throw new Error('当前浏览器不支持文件夹直连，请用 Chrome / Edge');
  const h = await window.showDirectoryPicker({ id: 'wb-' + slot, mode: 'readwrite' });
  handles[slot] = h;
  await idbSet(KEY[slot], h);
  await syncAbsPath(slot, h.name);
  return h.name;
}

export async function restoreDir(slot = 'work', { silent = true } = {}) {
  if (!supported()) return null;
  if (handles[slot]) return handles[slot];
  try {
    const h = await idbGet(KEY[slot]);
    if (!h) return null;
    const opts = { mode: 'readwrite' };
    let perm = await h.queryPermission(opts);
    if (perm !== 'granted') {
      if (silent) return null;
      perm = await h.requestPermission(opts);
      if (perm !== 'granted') return null;
    }
    handles[slot] = h;
    return h;
  } catch (e) { return null; }
}

/* 目录绝对路径：浏览器拿不到，桌面版由主进程的原生选择框提供，浏览器版仍需手填 */
export function absPath(slot = 'work') {
  const paths = store.settings().dirPaths || {};
  const p = paths[slot];
  return typeof p === 'string' ? p.trim() : '';
}

export function setAbsPath(slot = 'work', p = '') {
  store.update(d => {
    d.settings.dirPaths = d.settings.dirPaths || {};
    d.settings.dirPaths[slot] = String(p || '').trim();
  });
}

/* 桌面版才有原生选择框 */
export const canAskPath = () => !!(window.workbenchDesktop && typeof window.workbenchDesktop.pickDir === 'function');

export async function askAbsPath(slot = 'work') {
  if (!canAskPath()) return '';
  let p;
  // 主进程没起来/通道没注册时退回手填，不要让英文 IPC 报错糊到界面上
  try { p = await window.workbenchDesktop.pickDir(absPath(slot)); } catch { return ''; }
  if (!p) return '';
  setAbsPath(slot, p);
  return p;
}

/* 取绝对路径：没填过且是桌面版就顺手问一次，省得用户先去设置页补 */
export async function ensureAbsPath(slot = 'work') {
  const cur = absPath(slot);
  if (cur) return cur;
  const label = SLOT_NAME[slot] || '该目录';
  const p = canAskPath() ? await askAbsPath(slot) : '';
  if (p) return p;
  throw new Error(`没能拿到${label}的绝对路径，请到「系统设置 → AI 联动」里填写或点「选择」`);
}

const baseName = p => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop();

/* 已存路径和当前文件夹名对不上时问一次；对得上就不打扰 */
async function syncAbsPath(slot, name) {
  if (!canAskPath()) return;
  const want = String(name || '').toLowerCase();
  const cur = absPath(slot);
  if (cur && baseName(cur).toLowerCase() === want) return;
  let p;
  try { p = await askAbsPath(slot); } catch { return; }
  if (!p) return;                                   // 取消：保留原值
  if (baseName(p).toLowerCase() === want) {
    toast(SLOT_NAME[slot] + '目录路径已记录', 'ok');
  } else {
    setAbsPath(slot, '');
    toast(`选的路径（${baseName(p)}）和文件夹名（${name}）不一致，请到系统设置里手动填`, 'warn', 4000);
  }
}

export async function currentDir(slot = 'work') {
  const h = handles[slot] || await restoreDir(slot);
  if (!h) return null;
  return { name: h.name, root: absPath(slot) };
}

export function clearDir(slot = 'work') {
  handles[slot] = null;
  return idbDel(KEY[slot]);
}

async function walk(dir, prefix, depth, out) {
  for await (const [name, handle] of dir.entries()) {
    if (name.startsWith('.')) continue;
    const rel = prefix ? prefix + '/' + name : name;
    if (handle.kind === 'directory') {
      if (depth < 3) await walk(handle, rel, depth + 1, out);
    } else if (/\.md$/i.test(name)) {
      out.push({ name, path: rel, handle, parent: dir });
    }
  }
}

export async function listFiles(slot = 'work') {
  const root = await restoreDir(slot);
  if (!root) return [];
  const out = [];
  await walk(root, '', 1, out);
  out.sort((a, b) => a.path.localeCompare(b.path, 'zh'));
  return out;
}

export async function readFile(fh) {
  const file = await fh.getFile();
  return { text: await file.text(), modified: file.lastModified };
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  // 带毫秒：同一秒内保存两次时，备份文件名不能撞，否则第二次会覆盖第一份快照
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${String(d.getMilliseconds()).padStart(3, '0')}`;
}

async function writeTo(parent, name, content) {
  const fh = await parent.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(content);
  await w.close();
  return fh;
}

async function ensurePath(dir, rel) {
  let d = dir;
  for (const part of rel.split('/')) {
    if (!part) continue;
    d = await d.getDirectoryHandle(part, { create: true });
  }
  return d;
}

/* 只解析不创建：读路径（看图、列目录）绝不能顺手在用户目录里造文件夹 */
async function resolvePath(dir, rel) {
  let d = dir;
  for (const part of String(rel || '').split('/')) {
    if (!part) continue;
    d = await d.getDirectoryHandle(part);
  }
  return d;
}

/* ---------- 运行时目录：所有中间文件都落在这里，笔记源目录保持干净 ---------- */

export class NoRuntimeError extends Error {
  constructor() { super('还没有选择「中间文件目录」'); this.code = 'NO_RUNTIME'; }
}

export async function runtimeReady() {
  return !!(await restoreDir('runtime'));
}

export async function runtimeName() {
  const h = await restoreDir('runtime');
  return h ? h.name : null;
}

/* 写入运行时目录的子目录，返回相对路径；未设置时抛 NO_RUNTIME */
export async function writeRuntime(sub, name, content) {
  const root = await restoreDir('runtime');
  if (!root) throw new NoRuntimeError();
  const dir = sub ? await ensurePath(root, sub) : root;
  await writeTo(dir, name, content);
  return sub ? `${sub}/${name}` : name;
}

export async function runtimePath() {
  const h = await restoreDir('runtime');
  if (!h) return null;
  return { name: h.name, root: absPath('runtime') };
}

/* 列运行时目录某个子目录下的文件名（不递归）；目录不存在时返回空数组 */
export async function listRuntime(sub) {
  const root = await restoreDir('runtime');
  if (!root) return [];
  let dir;
  try { dir = sub ? await resolvePath(root, sub) : root; } catch { return []; }
  const out = [];
  for await (const [name, handle] of dir.entries()) {
    if (handle.kind === 'file') out.push(name);
  }
  return out.sort();
}

/* 读运行时目录里的一个文件（列自动备份、从备份恢复要用） */
export async function readRuntime(sub, name) {
  const root = await restoreDir('runtime');
  if (!root) throw new NoRuntimeError();
  const dir = sub ? await resolvePath(root, sub) : root;
  const fh = await dir.getFileHandle(name);
  const f = await fh.getFile();
  return { text: await f.text(), modified: f.lastModified };
}

export async function removeRuntime(sub, name) {
  const root = await restoreDir('runtime');
  if (!root) return false;
  const dir = sub ? await ensurePath(root, sub) : root;
  await dir.removeEntry(name);
  return true;
}

/* ---------- 笔记文件操作 ---------- */

export async function saveWithBackup(slot, file, content, expectedModified) {
  const cur = await file.handle.getFile();
  if (typeof expectedModified === 'number' && Math.abs(cur.lastModified - expectedModified) > 1000) {
    return { conflict: true, diskModified: cur.lastModified };
  }
  const base = file.name.replace(/\.md$/i, '');
  const bakName = `${base}.${stamp()}.bak.md`;
  await writeRuntime('备份/' + (SLOT_LABEL[slot] || slot), bakName, cur.lastModified ? await cur.text() : '');
  await writeTo(file.parent, file.name, content);
  const nf = await file.handle.getFile();
  return { ok: true, modified: nf.lastModified, backup: `备份/${SLOT_LABEL[slot] || slot}/${bakName}` };
}

/* 往笔记目录里写二进制（粘贴的图片）：目录不存在会自动建 */
export async function writeBinary(slot, parentPath, name, blob) {
  const root = await restoreDir(slot);
  if (!root) throw new Error('笔记文件夹未连接');
  const dir = parentPath ? await ensurePath(root, parentPath) : root;
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
  return name;
}

/* 相对路径的图片读成 blob URL：浏览器不能直接加载本地相对路径 */
export async function blobUrlFor(slot, parentPath, name) {
  const root = await restoreDir(slot);
  if (!root) return '';
  try {
    const dir = parentPath ? await resolvePath(root, parentPath) : root;
    const fh = await dir.getFileHandle(name);
    const f = await fh.getFile();
    return URL.createObjectURL(f);
  } catch { return ''; }
}

/* 重命名：优先用 FileSystemFileHandle.move（Chromium 支持），
   不支持时退化成「先写新文件、再删旧文件」，保证内容先落地再动旧文件 */
export async function renameFile(file, newName) {
  const dir = file.parent;
  const exists = await dir.getFileHandle(newName).then(() => true, () => false);
  if (exists) { const e = new Error('已经有一个同名文件了'); e.code = 'EXISTS'; throw e; }
  const fh = file.handle;
  if (typeof fh.move === 'function') {
    await fh.move(dir, newName);
    return newName;
  }
  const text = await (await fh.getFile()).text();
  await writeTo(dir, newName, text);
  await fh.remove();
  return newName;
}

export async function createDir(slot, parentPath, name) {
  const root = await restoreDir(slot);
  if (!root) throw new NoRuntimeError();
  const parent = parentPath ? await resolvePath(root, parentPath) : root;
  return parent.getDirectoryHandle(name, { create: true });
}

export async function createFile(slot, parentPath, name, content) {
  const root = await restoreDir(slot);
  if (!root) throw new Error('笔记文件夹未连接');
  let target = root;
  if (parentPath) target = await ensurePath(root, parentPath);
  // 同名文件已存在就不写：getFileHandle(create) + createWritable 会把原笔记直接截断
  try {
    await target.getFileHandle(name);
    const e = new Error('这个文件名已经存在，换一个吧');
    e.code = 'EXISTS';
    throw e;
  } catch (e) { if (e && e.code === 'EXISTS') throw e; }
  return writeTo(target, name, content);
}

export async function moveToTrash(slot, file) {
  const content = await (await file.handle.getFile()).text();
  // 回收站文件名直接用路径拼的，含冒号 / 星号 / 过长路径时 Windows 会写失败；
  // 净化后再写，保证先落副本再删原文件
  const name = ((SLOT_LABEL[slot] || slot) + '__' + file.path.replace(/\//g, '__'))
    .replace(/[\\:*?"<>|\r\n\t]/g, '_')
    .replace(/\.{2,}/g, '.')
    .slice(0, 120);
  const rel = await writeRuntime('回收站', name, content);
  await file.handle.remove();
  return rel;
}

