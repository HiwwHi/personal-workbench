import * as store from './lib/store.js';
import * as H from './lib/health.js';
import * as fsa from './lib/fsa.js';
import * as mdmod from './lib/md.js';
import * as M from './lib/model.js';
import { $, esc, modal, toast, download, today, closeAllModals } from './lib/ui.js';

import * as home from './views/home.js';
import * as vault from './views/vault.js';
import * as tasks from './views/tasks.js';
import * as study from './views/study.js';
import * as skills from './views/skills.js';
import * as notes from './views/notes.js';
import * as jots from './views/jots.js';
import * as health from './views/health.js';
import * as system from './views/system.js';
import * as ai from './lib/aibridge.js';
import * as autobackup from './lib/autobackup.js';

import * as stats from './views/stats.js';

const views = { home, vault, tasks, study, skills, notes, jots, health, stats, system };
const SENSITIVE = ['vault', 'health', 'jots'];

/* 搜索框空着时先给几个常用入口：比让人对着空白框想关键词快得多 */
const QUICK = [
  { kind: '入口', title: '看今天要做什么', path: '任务管理', go: '#/tasks' },
  { kind: '入口', title: '记一条随手记', path: '回车即存', go: '#/jots', sensitive: true },
  { kind: '入口', title: '打开学习笔记', path: '笔记库', go: '#/notes' },
  { kind: '入口', title: '看完成情况统计', path: '数据统计', go: '#/stats' },
  { kind: '入口', title: '备份与导出', path: '系统设置', go: '#/system' },
  { kind: '入口', title: '看键盘快捷键', path: '按 ? 也能打开', act: 'shortcuts' },
];

let currentKey = null;

async function route() {
  let key = (location.hash.replace(/^#\//, '') || 'home').split('?')[0];
  if (store.settings().privacy && SENSITIVE.includes(key)) { location.hash = '#/home'; return; }
  // 切页先关掉所有弹窗：否则「新建项目」这类弹窗会浮在新页面上，
  // 点保存时还会把旧页面的内容画进新页面的 #view
  closeAllModals();
  const view = views[key] || home;
  currentKey = key;

  document.querySelectorAll('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.key === key));
  $('#pageTitle').textContent = view.meta.title;
  $('#pageSub').textContent = view.meta.sub || '';

  const root = $('#view');
  try {
    await view.mount(root);
  } catch (err) {
    console.error(err);
    root.innerHTML = `<div class="card"><div class="card-title">这个页面出了点问题</div>
      <div class="hint mt6">${esc(err.message || String(err))}</div></div>`;
  }
}

function refresh() { route(); }

/* 快捷键帮助：手离开键盘久了会忘，按 ? 随时查 */
function shortcutsModal() {
  const rows = [
    ['Ctrl + K', '全局搜索（任务 / 笔记 / 密码 / Skill）'],
    ['Alt + 1…9', '跳到侧栏第 1~9 项'],
    ['Alt + 0', '跳到第 10 项（系统设置）'],
    ['Ctrl + S', '笔记编辑时保存到磁盘'],
    ['Ctrl + F', '笔记页内查找（回车下一个，Shift+回车上一个）'],
    ['Ctrl + B / I / H', '笔记编辑：加粗 / 斜体 / 标题'],
    ['Ctrl + E / Ctrl + L', '笔记编辑：行内代码 / 链接'],
    ['Tab / Shift + Tab', '笔记缩进 / 反缩进'],
    ['Esc', '关掉最上层弹窗；密码搜索框里清空关键词'],
    ['?', '打开这份帮助'],
  ];
  modal({
    title: '键盘快捷键', wide: true, okText: '知道了', cancelText: '关闭',
    body: `<div class="hint mb12">在输入框里按这些键仍是正常输入，只有焦点不在输入框时才会触发。</div>
      ${rows.map(([k, d]) => `<div class="row-between" style="padding:6px 0;border-bottom:1px dashed var(--border)">
        <code>${esc(k)}</code><span class="hint">${esc(d)}</span>
      </div>`).join('')}`
  });
}

function backupModal() {
  modal({
    title: '备份与导出', okText: '导出全量 JSON',
    body: `
      <div class="hint mb12">所有模块的数据都在这一个文件里。笔记本体在你自己选的文件夹里，不打包进来（因为那才是唯一真源）。</div>
      <div class="grid grid-3 mb12">
        <div class="stat"><div class="stat-num">${store.load().vault.length}</div><div class="stat-label">账号密码</div></div>
        <div class="stat"><div class="stat-num">${store.load().projects.length}</div><div class="stat-label">项目</div></div>
        <div class="stat"><div class="stat-num">${store.load().skills.length}</div><div class="stat-label">Skill</div></div>
      </div>
      <label class="field"><span>恢复：把以前导出的 JSON 整段粘进来（会覆盖当前数据）</span>
        <textarea rows="4" id="impJson" placeholder='{"__app":"personal-workbench", ...}'></textarea></label>
      <div class="hint">提示：JSON 里账号密码是<b>明文</b>的，别随手丢到网盘或聊天里。</div>`,
    onOk(body) {
      const t = body.querySelector('#impJson').value.trim();
      if (t) {
        try {
          store.importAll(t);
          toast('数据已恢复', 'ok');
          setTimeout(refresh, 200);
          return true;
        } catch (e) {
          toast('JSON 解析失败：' + e.message, 'warn');
          return false;
        }
      }
      download(`工作台备份-${today()}.json`, store.exportAll(), 'application/json;charset=utf-8');
      toast('已导出备份文件', 'ok');
      return true;
    }
  });
}

async function buildIndex() {
  const items = [];
  const d = store.load();
  // 隐私模式下敏感页进不去，索引里也不能出现它们的标题
  const hide = !!store.settings().privacy;
  if (!hide) d.vault.forEach(v => items.push({ kind: '密码', title: v.title, path: (v.group || '未分组') + ' · ' + (v.account || ''), go: '#/vault' }));
  d.projects.forEach(p => {
    // 项目本身也进索引：搜项目名时不该只搜到它下面的任务
    const ts = p.tasks || [];
    items.push({
      kind: '项目', title: p.name,
      path: `${ts.filter(t => M.isDone(t)).length}/${ts.length} 完成${p.owner ? ' · ' + p.owner : ''}`,
      go: '#/tasks'
    });
    ts.forEach(t => items.push({ kind: '任务', title: t.title, path: (p.name || '') + (t.due ? ' · ' + t.due : ''), go: '#/tasks' }));
  });
  d.study.forEach(s => items.push({ kind: '学习', title: s.name, path: s.deadline || '', go: '#/study' }));
  d.skills.forEach(s => items.push({ kind: 'Skill', title: s.name, path: s.description || '', go: '#/skills' }));
  if (!hide) d.jots.forEach(j => items.push({ kind: '随手记', title: String(j.text || '').slice(0, 40), path: (j.tags || []).join(' '), go: '#/jots' }));
  for (const slot of ['work', 'know']) {
    const label = slot === 'work' ? '流程笔记' : '知识笔记';
    const cache = store.notesSlotUI(slot).textCache || {};
    if (fsa.supported() && await fsa.restoreDir(slot, { silent: true })) {
      for (const f of await fsa.listFiles(slot)) {
        items.push({
          kind: label, title: f.name.replace(/\.md$/i, ''), path: f.path, go: '#/notes', slot,
          body: ((cache[f.path] && cache[f.path].t) || '').toLowerCase()   // 打开过的笔记才能搜正文
        });
      }
    } else {
      (d.notesDocs || []).filter(n => (n.slot || 'work') === slot).forEach(n => {
        items.push({
          kind: label, title: n.name, path: '内置', go: '#/notes', slot,
          body: String(n.content || '').toLowerCase().slice(0, 20000)
        });
      });
    }
  }
  return items;
}

let recentQueries = [];   // 最近搜过的词（最多 5 个，存在设置里）
let indexCache = null;      // 上次建好的搜索索引：先秒开，再后台重建

function openPalette() {
  const box = $('#palette');
  box.hidden = false;
  const input = $('#paletteInput');
  const list = $('#paletteList');
  input.value = '';
  input.focus();
  let index = [];
  let rows = [];
  let cur = 0;
  // 隐私模式下别把「随手记」这个入口摆出来——点进去也会被弹回首页
  const quick = store.settings().privacy ? QUICK.filter(i => !i.sensitive) : QUICK;
  recentQueries = store.settings().recentSearch || [];
  const rememberQuery = q => {
    const t = String(q || '').trim();
    if (!t) return;
    recentQueries = [t, ...recentQueries.filter(x => x !== t)].slice(0, 5);
    store.setSetting('recentSearch', recentQueries);
  };

  if (indexCache) { index = indexCache; paint(''); }
  buildIndex().then(items => {
    index = items;
    indexCache = items;
    paint(input.value);          // 重建完再按当前关键词刷一次
  }).catch(() => {
    // 笔记文件夹权限失效 / 句柄丢了时 listFiles 会抛：说一声，别让面板空着让人以为没数据
    if (!index.length) list.innerHTML = '<div class="empty">索引没建起来（多半是笔记文件夹权限失效），刷新后再试</div>';
  });

  function paint(q) {
    const hay = q.toLowerCase();
    const recentBox = $('#paletteRecent');
    if (!hay && recentQueries.length) {
      recentBox.hidden = false;
      recentBox.innerHTML = '<span class="hint">最近搜过：</span>' + recentQueries.map(t => `<span class="tag" data-recentq="${esc(t)}" style="cursor:pointer">${esc(t)}</span>`).join('');
      recentBox.querySelectorAll('[data-recentq]').forEach(el => el.addEventListener('click', () => {
        input.value = el.dataset.recentq;
        paint(input.value);
        input.focus();
      }));
    } else recentBox.hidden = true;
    const res = hay
      ? index.filter(i => [i.kind, i.title, i.path, i.body || ''].join(' ').toLowerCase().includes(hay)).slice(0, 40)
      : quick;
    rows = res;
    input.placeholder = hay ? `搜索（${res.length} 条匹配）` : '输入关键词搜索，或直接选下面一项';
    if (!res.length) {
      list.innerHTML = `<div class="empty">没有匹配项
        <div class="hint mt6">换个短一点的关键词试试：任务标题、笔记名、项目名、标签、Skill 名都能搜到。</div>
      </div>`;
      return;
    }
    cur = 0;
    list.innerHTML = res.map((i, n) => `<div class="palette-row ${n === 0 ? 'sel' : ''}" data-n="${n}" data-go="${i.go}" data-slot="${i.slot || ''}">
        <span class="kind">${esc(i.kind)}</span>
        <span class="ptitle">${esc(i.title)}</span>
        <span class="ppath">${esc(i.path)}</span>
      </div>`).join('');
    Array.from(list.children).forEach((el, n) => {
      el.addEventListener('click', () => openResult(n));
      el.addEventListener('mouseenter', () => { cur = n; mark(); });
    });
  }

  /* 回车和点击走同一条路径：笔记类结果要带上 pendingOpen，落地才会打开那一篇 */
  function openResult(n) {
    const i = rows[n];
    if (!i) return;
    rememberQuery(input.value);
    if (i.act === 'shortcuts') { close(); shortcutsModal(); return; }
    if (i.slot) {
      store.setSetting('notesSlot', i.slot);
      if (String(i.kind).slice(-2) === '笔记') {
        store.update(d => { d.notesUI.pendingOpen = { slot: i.slot, note: i.path, section: '' }; });
      }
    }
    if (location.hash === i.go) window.dispatchEvent(new Event('hashchange'));
    else location.hash = i.go;
    close();
  }

  function mark() {
    Array.from(list.children).forEach((el, n) => el.classList.toggle('sel', n === cur));
    if (list.children[cur]) list.children[cur].scrollIntoView({ block: 'nearest' });
  }

  function close() { box.hidden = true; }
  box._close = close;

  input.oninput = () => paint(input.value);
  input.onkeydown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); cur = Math.min(cur + 1, list.children.length - 1); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(cur - 1, 0); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); openResult(cur); }
    else if (e.key === 'Escape') close();
    else if (e.key === 'End') { e.preventDefault(); cur = Math.max(0, list.children.length - 1); mark(); }
    else if (e.key === 'Home') { e.preventDefault(); cur = 0; mark(); }
  };
  $('#paletteMask').onclick = close;
  box._once = true;
}

function boot() {
  const st = store.settings();
  const tid = system.applyTheme(system.effectiveTheme());
  system.applyAccent(st.accent, tid);
  system.watchSystemTheme();          // 跟随系统模式：系统切深浅色时自动换主题
  document.body.classList.toggle('privacy-on', !!st.privacy);
  ai.registerRoots().catch(() => {});  // 异步告知本地服务信任根目录，用于后续一键用 Cursor / VSCode 打开
  autobackup.setup();                  // 数据变动后自动备份到「中间文件目录/备份/json/」
  if (location.hash === '') location.hash = '#/home';
  H.ensureDefaults();
  H.start();

  window.addEventListener('hashchange', route);
  window.addEventListener('wb:refresh', () => { if (currentKey === 'health' || currentKey === 'home') route(); });

  // Alt+1..9 直达侧栏前 9 项，Alt+0 打第 10 项（加了「数据统计」之后 9 个位置不够用了）
  document.addEventListener('keydown', e => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    // 弹窗里正在填表时别跳页：切页会关掉弹窗，输入的内容全丢
    if (document.querySelector('#modalWrap .modal-mask')) return;
    const n = Number(e.key);
    if (!Number.isInteger(n) || n < 0 || n > 9) return;
    const item = [...document.querySelectorAll('.nav-item')][n === 0 ? 9 : n - 1];
    if (!item || !item.dataset.key) return;
    e.preventDefault();
    location.hash = '#/' + item.dataset.key;
  });

  // 本地存储写满时只提醒一次，别刷屏
  let storageWarned = false;
  window.addEventListener('wb:storage-error', () => {
    if (storageWarned) return;
    storageWarned = true;
    toast('本地存储写满了，最近的改动可能没存上。先去「备份与导出」导一份，再清掉不用的旧数据。', 'warn', 6000);
  });
  $('#searchTrigger').addEventListener('click', openPalette);
  $('#backupBtn').addEventListener('click', backupModal);
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.shiftKey) {
      e.preventDefault();
      const pal = document.querySelector('#palette');
      if (pal && !pal.hidden && pal._close) pal._close(); else openPalette();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      const inEditor = document.querySelector('#mdCode');
      if (!inEditor) e.preventDefault();
    }
  });

  // ? 打开快捷键帮助：正在输入框里打字、或搜索面板开着时不抢
  document.addEventListener('keydown', e => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.repeat) return;                                             // 按住 ? 不要叠出十几层弹窗
    if (document.querySelector('#modalWrap .modal-mask')) return;      // 已经有弹窗时不再叠
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    const pal = document.querySelector('#palette');
    if (pal && !pal.hidden) return;
    e.preventDefault();
    shortcutsModal();
  });

  route();
}

boot();
