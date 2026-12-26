import * as store from '../lib/store.js';
import { esc, uid, modal, toast, confirmBox, copyText, today, rerender } from '../lib/ui.js';

export const meta = { key: 'vault', title: '账号密码', sub: '明文保存在本机，请勿外传备份文件' };

let filter = { group: '', q: '' };   // group 空字符串表示"还没初始化"，挂载时从设置里读
let onlyIssue = '';                  // 安全检查快捷筛选：weak / dup / old

function items() { return store.load().vault; }

function groups() {
  const s = new Set(items().map(v => v.group || '未分组'));
  return ['全部', ...Array.from(s)];
}

function pwdAge(v) {
  if (!v.pwdChangedAt) return null;
  // 老数据是 YYYY-MM-DD，导入的备份里可能是完整 ISO 时间戳：直接拼 'T00:00:00' 会得到 Invalid Date，
  // 卡片上就会显示「改密于 NaN 天前」
  const raw = String(v.pwdChangedAt);
  const t = /^\d{4}-\d{2}-\d{2}$/.test(raw)
    ? new Date(raw + 'T00:00:00').getTime()
    : new Date(raw).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

/* 安全检查：只在本地算，不外传。阈值故意保守，只提示明显有问题的 */
const WEAK_MIN = 8;
const OLD_DAYS = 180;

function weakReason(pwd) {
  const s = String(pwd || '');
  if (!s) return '';
  if (s.length < WEAK_MIN) return '太短';
  if (/^\d+$/.test(s)) return '纯数字';
  if (/^[a-zA-Z]+$/.test(s)) return '纯字母';
  if (new Set(s).size <= 2) return '字符单一';
  return '';
}

function analyze(list) {
  const byPwd = new Map();
  for (const v of list) {
    const p = String(v.password || '');
    if (!p) continue;
    if (!byPwd.has(p)) byPwd.set(p, []);
    byPwd.get(p).push(v.id);
  }
  const dupIds = new Set();
  for (const ids of byPwd.values()) if (ids.length > 1) ids.forEach(id => dupIds.add(id));

  const issues = new Map();
  let weak = 0, dup = 0, old = 0;
  for (const v of list) {
    const arr = [];
    const hasPwd = String(v.password || '').length > 0;
    const w = weakReason(v.password);
    if (w) { arr.push({ text: '弱·' + w, cls: 'red' }); weak++; }
    if (dupIds.has(v.id)) { arr.push({ text: '重复使用', cls: 'red' }); dup++; }
    // 没填密码的条目不该催「多少天没换」——它压根没密码
    const age = pwdAge(v);
    if (hasPwd && age !== null && age > OLD_DAYS) { arr.push({ text: age + ' 天未换', cls: 'amber' }); old++; }
    if (arr.length) issues.set(v.id, arr);
  }
  return { issues, weak, dup, old };
}

/* 生成强密码：四类字符各抽一个再洗牌，避免出现纯字母/纯数字 */
function genPassword(len = 16) {
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const num = '23456789';
  const sym = '!@#$%^&*-_=+';
  const all = lower + upper + num + sym;
  const rnd = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  const arr = [lower[rnd(lower.length)], upper[rnd(upper.length)], num[rnd(num.length)], sym[rnd(sym.length)]];
  while (arr.length < len) arr.push(all[rnd(all.length)]);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.join('');
}

/* 表单里的即时强度提示：只看长度和字符种类，做个粗略判断。
   卡片列表上的「弱 / 重复 / 长期未换」是 analyze() 那套，口径更严 */
function strengthOf(pwd) {
  const s = String(pwd || '');
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/].filter(re => re.test(s)).length;
  const level = s.length >= 16 && kinds >= 3 ? 3
    : s.length >= 12 && kinds >= 2 ? 2
      : s.length >= 8 && kinds >= 2 ? 1
        : 0;
  return [
    { text: '很弱：至少 8 位，并混合大小写、数字、符号', color: 'var(--red)' },
    { text: '一般：再长一点或补上符号会更稳', color: 'var(--amber)' },
    { text: '较强：长度和字符种类都够了', color: 'var(--green)' },
    { text: '很强：16 位以上，四类字符齐全', color: 'var(--green)' }
  ][level];
}

function formHTML(v) {
  v = v || {};
  return `
    <label class="field"><span>标题（账号 / 用途）</span><input type="text" data-f="title" value="${esc(v.title || '')}" placeholder="例：公司 VPN"></label>
    <label class="field"><span>分组</span><input type="text" data-f="group" value="${esc(v.group || '')}" placeholder="例：设备 / 服务器 / 后台"></label>
    <div class="grid grid-2">
      <label class="field"><span>账号</span><input type="text" data-f="account" value="${esc(v.account || '')}"></label>
      <label class="field"><span>密码</span>
        <div class="row">
          <input class="grow" type="text" data-f="password" value="${esc(v.password || '')}">
          <button type="button" class="btn sm" data-genpwd="1" title="生成 16 位随机密码">生成</button>
        </div>
        <div class="hint" id="pwdHint"></div>
      </label>
    </div>
    <label class="field"><span>地址 / IP</span><input type="text" data-f="url" value="${esc(v.url || '')}"></label>
    <label class="field"><span>备注</span><textarea rows="2" data-f="note" placeholder="端口、默认网关、注意事项…">${esc(v.note || '')}</textarea></label>
  `;
}

let presetGroup = '';       // 在某个分组下点「新增」时，表单默认带上这个分组

function editEntry(id, done) {
  const v = id ? items().find(x => x.id === id) : (presetGroup ? { group: presetGroup } : null);
  const m = modal({
    title: v ? '编辑条目' : '新增条目',
    body: formHTML(v),
    okText: '保存',
    done,
    onOk(body) {
      const g = f => body.querySelector('[data-f="' + f + '"]').value.trim();
      if (!g('title')) { toast('标题不能为空', 'warn'); return false; }
      const data = { title: g('title'), group: g('group') || '未分组', account: g('account'), password: g('password'), url: g('url'), note: g('note') };
      store.update(d => {
        const target = v ? d.vault.find(x => x.id === id) : null;
        if (target) {
          const pwdChanged = String(v.password || '') !== data.password;
          Object.assign(target, data, { updatedAt: today() });
          // 改了密码就重置「多少天未换」，否则这个提示永远消不掉
          if (pwdChanged) target.pwdChangedAt = today();
        } else if (!v) {
          d.vault.unshift(Object.assign({ id: uid(), createdAt: today(), pwdChangedAt: today() }, data));
        }
      });
      toast(v ? '已更新' : '已添加', 'ok');
      return true;
    }
  });

  const gen = m.body.querySelector('[data-genpwd]');
  if (gen) gen.addEventListener('click', () => {
    m.body.querySelector('[data-f="password"]').value = genPassword();
    toast('已生成 16 位随机密码，记得保存', 'ok');
  });

  const pwdEl = m.body.querySelector('[data-f="password"]');
  const hintEl = m.body.querySelector('#pwdHint');
  const updHint = () => {
    if (!hintEl) return;
    if (!pwdEl.value) { hintEl.textContent = '可以先留空，之后再补'; hintEl.style.color = ''; return; }
    const k = strengthOf(pwdEl.value);
    hintEl.textContent = k.text;
    hintEl.style.color = k.color;
  };
  pwdEl.addEventListener('input', updHint);
  gen && gen.addEventListener('click', updHint);   // 点「生成」也要立刻刷新提示
  updHint();
}

function cardHTML(v, reveal, issues) {
  const age = pwdAge(v);
  const marks = issues.get(v.id) || [];
  return `<div class="vault-card" data-id="${esc(v.id)}">
    <div class="row-between">
      <div class="vtitle">${esc(v.title)}</div>
      <span class="row" style="gap:4px">
        ${marks.map(m => `<span class="tag ${m.cls}">${esc(m.text)}</span>`).join('')}
        <span class="tag ${age && age > OLD_DAYS ? 'amber' : 'blue'}">${esc(v.group || '未分组')}</span>
      </span>
    </div>
    <div class="vault-field"><span class="k">账号</span><span class="v">${esc(v.account || '—')}</span>
      <button class="icon-btn" data-act="copy-acc" title="复制账号"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6a1 1 0 0 0-1 1v9"/></svg></button>
    </div>
    <div class="vault-field"><span class="k">密码</span><span class="v">${reveal.has(v.id) ? esc(v.password || '') : '••••••••'}</span>
      <button class="icon-btn" data-act="reveal" title="${reveal.has(v.id) ? '隐藏' : '显示'}"><svg viewBox="0 0 24 24"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg></button>
      <button class="icon-btn" data-act="copy-pwd" title="复制密码"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6a1 1 0 0 0-1 1v9"/></svg></button>
    </div>
    ${v.url ? `<div class="vault-field"><span class="k">地址</span><span class="v">${esc(v.url)}</span>
      <button class="icon-btn" data-act="copy-url" title="复制地址"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5H6a1 1 0 0 0-1 1v9"/></svg></button>
    </div>` : ''}
    ${v.note ? `<div class="hint" style="white-space:pre-wrap">${esc(v.note)}</div>` : ''}
    <div class="vault-foot">
      <span class="hint">${!v.password ? '还没填密码，只记了账号' : age === null ? '未记录改密时间' : age > 180 ? `<span style="color:var(--amber)">已 ${age} 天未改</span>` : `改密于 ${age} 天前`}${v.createdAt ? ' · 建于 ' + esc(String(v.createdAt).slice(0, 10)) : ''}</span>
      <span class="row">
        <button class="icon-btn" data-act="edit"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>
        <button class="icon-btn danger" data-act="del"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>
      </span>
    </div>
  </div>`;
}

const reveal = new Set();
let bound = false;
let clearTimer = null;      // 放模块级：重渲染后还要能取消上一次的清空定时器

export function mount(root) {
  const all = items();
  const gps = groups();
  if (!filter.group) filter.group = store.settings().vaultGroup || '全部';   // 记住上次看的分组
  // 分组被删或改名后，筛选值可能已不存在：不重置的话列表永久空白，下拉却显示「全部」
  if (filter.group !== '全部' && !gps.includes(filter.group)) filter.group = '全部';
  const chk = analyze(all);
  const flagTotal = chk.weak + chk.dup + chk.old;
  const sortBy = store.settings().vaultSort || 'updated';
  const list = all.filter(v => {
    if (filter.group !== '全部' && (v.group || '未分组') !== filter.group) return false;
    if (!filter.q) return true;
    const q = filter.q.toLowerCase();
    return [v.title, v.account, v.url, v.note, v.group].some(x => (x || '').toLowerCase().includes(q));
  }).filter(v => {
    if (!onlyIssue) return true;
    const tags = (chk.issues.get(v.id) || []).map(x => x.text);
    if (onlyIssue === 'weak') return tags.some(t => t.startsWith('弱·'));
    if (onlyIssue === 'dup') return tags.some(t => t === '重复使用');
    return tags.some(t => t.includes('天未换'));
  });
  const newest = all.map(v => String(v.updatedAt || v.createdAt || '')).filter(Boolean).sort().pop() || '';
  const countOf = g => (g === '全部' ? all.length : all.filter(v => (v.group || '未分组') === g).length);
  const stampOf = v => String(v.updatedAt || v.createdAt || '');  if (sortBy === 'title') list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh'));
  else if (sortBy === 'group') {
    list.sort((a, b) => String(a.group || '未分组').localeCompare(String(b.group || '未分组'), 'zh')
      || stampOf(b).localeCompare(stampOf(a)));   // 组内按最近更新，刚改过的排在前面
  } else if (sortBy === 'created') list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  else list.sort((a, b) => stampOf(b).localeCompare(stampOf(a)));   // 默认：最近改过的在前

  root.innerHTML = `
    <div class="row-between mb12 wrap">
      <div class="row wrap grow">
        <input type="text" id="vq" placeholder="搜索标题 / 账号 / 地址 / 备注" value="${esc(filter.q)}" style="max-width:280px">
        <select id="vsort" style="max-width:130px" title="排序方式">
          <option value="updated" ${sortBy === 'updated' ? 'selected' : ''}>最近更新</option>
          <option value="title" ${sortBy === 'title' ? 'selected' : ''}>按标题</option>
          <option value="group" ${sortBy === 'group' ? 'selected' : ''}>按分组</option>
          <option value="created" ${sortBy === 'created' ? 'selected' : ''}>按创建时间</option>
        </select>
      </div>
      <div class="row">
        <button class="btn primary" id="vadd"><svg viewBox="0 0 24 24" class="mini"><path d="M12 5v14M5 12h14"/></svg>新增条目</button>
      </div>
    </div>
    ${all.length ? `<div class="row wrap mb12" style="gap:6px">
      ${gps.map(g => `<span class="tag ${filter.group === g ? 'blue' : ''}" data-gchip="${esc(g)}" style="cursor:pointer" title="只看「${esc(g)}」">${esc(g)} · ${countOf(g)}</span>`).join('')}
      <span class="hint" style="align-self:center">共 ${all.length} 条 · 最近更新 ${esc(newest || '—')}</span>
    </div>` : ''}
    ${all.length ? `<div class="hint mb12">安全检查：${flagTotal
      ? `<span class="${onlyIssue === 'weak' ? 'tag red' : ''}" data-issue="weak" style="cursor:pointer"><b>${chk.weak}</b> 个弱密码</span> · <span class="${onlyIssue === 'dup' ? 'tag red' : ''}" data-issue="dup" style="cursor:pointer"><b>${chk.dup}</b> 个重复使用</span> · <span class="${onlyIssue === 'old' ? 'tag amber' : ''}" data-issue="old" style="cursor:pointer"><b>${chk.old}</b> 个超过 ${OLD_DAYS} 天未改</span>`
      : '没发现明显问题（弱密码 / 重复使用 / 长期未换）'}${onlyIssue ? ' · <span class="tag blue" data-issue="" style="cursor:pointer">显示全部</span>' : ''}</div>` : ''}
    ${list.length ? `<div class="grid grid-cards">${list.map(v => cardHTML(v, reveal, chk.issues)).join('')}</div>`
      : `<div class="card"><div class="empty">${all.length ? '没有匹配的条目' : '还没有保存任何账号，点右上角新增'}</div></div>`}
    <div class="hint mt12">密码在本机明文存储、默认打码显示。点「保存备份」导出的 JSON 里密码同样是明文，请妥善保管。</div>
  `;

  const q = root.querySelector('#vq');
  q.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !q.value) return;      // Esc 清空搜索，少点一次全选删除
    filter.q = '';
    rerender(() => mount(root));
    // 清空后焦点要回搜索框，否则想继续输还得再点一次
    requestAnimationFrame(() => { const n = document.querySelector('#vq'); if (n) n.focus(); });
  });
  q.addEventListener('input', () => {
    filter.q = q.value;
    const p = q.selectionStart;
    rerender(() => mount(root));
    const n = root.querySelector('#vq');
    if (n) { n.focus(); n.setSelectionRange(p, p); }
  });
  root.querySelectorAll('[data-issue]').forEach(el => el.addEventListener('click', () => {
    onlyIssue = el.dataset.issue || '';
    mount(root);
  }));
  root.querySelectorAll('[data-gchip]').forEach(el => el.addEventListener('click', () => {
    filter.group = el.dataset.gchip;
    store.setSetting('vaultGroup', filter.group);
    rerender(() => mount(root));
  }));
  root.querySelector('#vadd').addEventListener('click', () => {
    // 当前正筛着某个分组时，新增的条目默认归到这一组，省得再手打
    presetGroup = filter.group && filter.group !== '全部' ? filter.group : '';
    editEntry(null, () => mount(root));
    presetGroup = '';
  });
  root.querySelector('#vsort').addEventListener('change', e => {
    store.setSetting('vaultSort', e.target.value);
    rerender(() => mount(root));
  });

  async function smartCopy(text, what) {
    if (!String(text || '').trim()) { toast(`这条没有填${what}`, 'warn'); return; }
    const ok = await copyText(text);
    if (!ok) { toast('复制失败，请手动选择', 'warn'); return; }
    const raw = Number(store.load().settings.clipboardClear);
    const sec = Number.isFinite(raw) ? raw : 15;     // 0 表示不清空
    toast(sec > 0 ? `${what}已复制，${sec} 秒后自动清空剪贴板` : `${what}已复制`, 'ok');
    if (clearTimer) clearTimeout(clearTimer);
    if (sec > 0) {
      clearTimer = setTimeout(async () => {
        clearTimer = null;
        // 到点先确认剪贴板里还是刚才那条：这段时间用户可能已经复制了别的东西，别一起清掉
        try {
          const now = await navigator.clipboard.readText();
          if (now !== text) return;
        } catch (e) {
          // 读不到（浏览器没给读权限）就没法判断，仍然照原设定清掉：宁可误清别人的内容，也别把密码留在剪贴板
        }
        navigator.clipboard.writeText('').catch(() => { });
      }, sec * 1000);
    }
  }

  if (!bound) {
    bound = true;
    root.addEventListener('click', async e => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const card = btn.closest('.vault-card');
    if (!card) return;
    const v = items().find(x => x.id === card.dataset.id);
    // 另一个标签页删掉了这条时，v 会是 undefined，继续往下点会直接抛 TypeError
    if (!v) { toast('这条记录已不存在，刷新一下再试', 'warn'); mount(root); return; }
    switch (btn.dataset.act) {
      case 'reveal': reveal.has(v.id) ? reveal.delete(v.id) : reveal.add(v.id); mount(root); break;
      case 'copy-acc': smartCopy(v.account || '', '账号'); break;
      case 'copy-both': smartCopy((v.account || '') + '\n' + (v.password || ''), '账号和密码'); break;
      case 'copy-pwd':
        smartCopy(v.password || '', '密码');
        // 复制完就收起来：明文在屏幕上多留一秒都是风险
        if (reveal.has(v.id)) { reveal.delete(v.id); rerender(() => mount(root)); }
        break;
      case 'copy-url': smartCopy(v.url || '', '地址'); break;
      case 'edit': editEntry(v.id, () => mount(root)); break;
      case 'del':
        if (await confirmBox('删除条目', `确定删除「${v.title}」？此操作不可撤销。`)) {
          store.update(d => { d.vault = d.vault.filter(x => x.id !== v.id); });
          toast('已删除'); mount(root);
        }
        break;
    }
    });
  }
}
