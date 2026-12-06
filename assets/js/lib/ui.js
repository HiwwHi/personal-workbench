export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function toEl(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function toast(msg, type = '', ms = 2200) {
  const w = $('#toastWrap');
  const d = document.createElement('div');
  d.className = 'toast ' + type;
  d.setAttribute('role', 'status');    // 读屏软件会念出来，不用靠看
  d.textContent = msg;
  // 最多同时留 4 条：连着点几下，提示会一路糊到半个屏幕
  while (w.children.length >= 4) w.firstElementChild.remove();
  w.appendChild(d);
  requestAnimationFrame(() => d.classList.add('show'));
  setTimeout(() => {
    d.classList.remove('show');
    setTimeout(() => d.remove(), 220);
  }, ms);
}

/* 当前打开的弹窗：路由切换前要统一关掉，否则旧弹窗会浮在新页面上，
   用户点「保存」时还会把旧页面的内容画进新页面 */
const openModals = new Set();

export function closeAllModals() {
  for (const close of [...openModals]) {
    try { close(); } catch { /* 关不掉也要继续关下一个 */ }
  }
  openModals.clear();
}

export function confirmBox(title, msg, okText = '确定', danger = true) {
  return new Promise(resolve => {
    const prevFocus = document.activeElement;
    const mask = toEl(`<div class="modal-mask"><div class="modal" style="width:420px" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><div class="modal-title">${esc(title)}</div></div>
      <div class="modal-body" style="font-size:13.5px;color:var(--text-2)">${esc(msg)}</div>
      <div class="modal-foot">
        <button class="btn" data-a="no">取消</button>
        <button class="btn ${danger ? 'danger' : 'primary'}" data-a="yes">${esc(okText)}</button>
      </div></div></div>`);
    mask.addEventListener('click', e => {
      if (e.target === mask) finish(false);
      const a = e.target.closest('[data-a]');
      if (a) finish(a.dataset.a === 'yes');
    });
    // Esc 取消：modal() 一直支持，确认框之前只能点按钮，手在键盘上时很别扭
    const onKey = e => { if (e.key === 'Escape' && topMask() === mask) finish(false); };
    document.addEventListener('keydown', onKey);
    function finish(v) {
      document.removeEventListener('keydown', onKey);
      openModals.delete(cancelMe);
      mask.remove();
      if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus();
      resolve(v);
    }
    const cancelMe = () => finish(false);
    openModals.add(cancelMe);
    $('#modalWrap').appendChild(mask);
  });
}

/* 弹窗会叠层：Esc 只关最上面那个，否则一次 Esc 把列表和确认框一起关掉 */
const topMask = () => {
  const all = document.querySelectorAll('#modalWrap .modal-mask');
  return all.length ? all[all.length - 1] : null;
};

/* title / 按钮文案一律当纯文本转义；body 由调用方负责（它本来就是 HTML） */
export function modal({ title, body, okText = '确定', onOk, wide = false, cancelText = '取消', done }) {
  const prevFocus = document.activeElement;
  const mask = toEl(`<div class="modal-mask"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head">
        <div class="modal-title">${esc(title)}</div>
        <button class="icon-btn" data-a="x"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot">
        <button class="btn" data-a="no">${esc(cancelText)}</button>
        <button class="btn primary" data-a="yes">${esc(okText)}</button>
      </div></div></div>`);
  const bodyEl = $('.modal-body', mask);
  let closed = false;
  // 唯一的关闭出口：顺手把 document 上的 Esc 监听摘掉，否则每开一次弹窗就多一个
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    openModals.delete(close);
    mask.remove();
    // 关掉后把焦点还给打开它的那个按钮，键盘用户不用再 Tab 一遍
    if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus();
  };
  openModals.add(close);
  mask.addEventListener('click', e => {
    if (e.target === mask) close();
    const a = e.target.closest('[data-a]');
    if (!a) return;
    if (a.dataset.a === 'x' || a.dataset.a === 'no') close();
    if (a.dataset.a === 'yes') {
      if (onOk && onOk(bodyEl, close) === false) return;
      close();
      if (done) done();
    }
  });
  const onKey = e => { if (e.key === 'Escape' && topMask() === mask) close(); };
  document.addEventListener('keydown', onKey);
  $('#modalWrap').appendChild(mask);
  const firstInput = mask.querySelector('input,textarea,select');
  if (firstInput) firstInput.focus();
  return { el: mask, body: bodyEl, close };
}

/* 重渲染前记住 #view 的滚动位置，渲染完再还回去。
   点个主题 / 换排序就跳回页面顶部，在长列表和设置页里特别烦 */
export function rerender(fn) {
  const view = () => document.querySelector('#view');
  const top = (view() || {}).scrollTop || 0;
  const restore = () => { const v = view(); if (v) v.scrollTop = top; };
  const r = fn();
  if (r && typeof r.then === 'function') r.then(() => requestAnimationFrame(restore), () => requestAnimationFrame(restore));
  else requestAnimationFrame(restore);
}

export function ring(pct, size = 74, label = '', sub = '') {
  const r = (size - 12) / 2, c = 2 * Math.PI * r;
  const off = c * (1 - Math.max(0, Math.min(1, pct)));
  return `<div class="ring-box">
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="width:${size}px;height:${size}px">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="8"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--green)" stroke-width="8"
        stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"
        transform="rotate(-90 ${size / 2} ${size / 2})"/>
      <text x="${size / 2}" y="${size / 2 + 1}" text-anchor="middle" dominant-baseline="central"
        style="font-size:16px;font-weight:500;fill:var(--text);stroke:none">${esc(label)}</text>
    </svg>
    <div class="ring-label">${esc(sub)}</div>
  </div>`;
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function dateAdd(n, base = today()) {
  const d = new Date(base + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function relDate(s) {
  if (!s) return '';
  const t = today();
  if (s === t) return '今天';
  if (s === dateAdd(1)) return '明天';
  if (s === dateAdd(-1)) return '昨天';
  if (s < t) return '已逾期 ' + s.slice(5);
  const d = Math.round((new Date(s + 'T00:00:00') - new Date(t + 'T00:00:00')) / 86400000);
  if (d <= 7) return d + ' 天后';
  return s.slice(5);
}

export { download, copyText } from './store.js';

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
