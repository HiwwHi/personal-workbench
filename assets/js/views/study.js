import * as store from '../lib/store.js';
import { esc, uid, modal, toast, confirmBox, today, dateAdd, relDate, download } from '../lib/ui.js';

export const meta = { key: 'study', title: '学习计划', sub: '目标 · 阶段 · 每日打卡' };

function form(s) {
  s = s || {};
  const stages = (s.stages || []).map(st => st.name).join('\n');
  return `
    <label class="field"><span>学习主题</span><input type="text" data-f="name" value="${esc(s.name || '')}" placeholder="例：拿下 CCIE 笔试"></label>
    <div class="grid grid-2">
      <label class="field"><span>目标完成日</span><input type="date" data-f="deadline" value="${esc(s.deadline || '')}"></label>
      <label class="field"><span>每日目标时长（分钟）</span><input type="number" data-f="goalMin" value="${esc(s.goalMin || 30)}"></label>
    </div>
    <label class="field"><span>阶段拆分（每行一个，从上到下递进）</span>
      <textarea rows="5" data-f="stages" placeholder="刷完教材前三章&#10;做完实验手册&#10;两套模拟题">${esc(stages)}</textarea></label>
  `;
}

function edit(id, done) {
  const s = store.load().study.find(x => x.id === id);
  modal({
    title: s ? '编辑学习计划' : '新建学习计划',
    body: form(s), okText: '保存',
    done,
    onOk(body) {
      const g = f => body.querySelector('[data-f="' + f + '"]').value;
      if (!g('name').trim()) { toast('请填写学习主题', 'warn'); return false; }
      const names = g('stages').split('\n').map(x => x.trim()).filter(Boolean);
      const old = (s && s.stages) || [];
      const stages = names.map(n => old.find(o => o.name === n) || { id: uid(), name: n, done: false });
      const data = {
        name: g('name').trim(), deadline: g('deadline'), goalMin: Number(g('goalMin')) || 30,
        stages, checkins: (s && s.checkins) || {}
      };
      store.update(d => {
        const t = s ? d.study.find(x => x.id === id) : null;
        if (t) Object.assign(t, data); else d.study.unshift(Object.assign({ id: uid(), createdAt: today() }, data));
      });
      toast('已保存', 'ok'); return true;
    }
  });
}

function heat() {
  const t = today();
  const all = store.load().study;
  const cols = [];
  let col = [];
  const startDate = new Date(t + 'T00:00:00');
  const dow = startDate.getDay() === 0 ? 7 : startDate.getDay();
  // 从 11 周前的周一开始：每列正好一周（周一到周日），列首尾不再是半周
  startDate.setDate(startDate.getDate() - (11 * 7) - (dow - 1));
  for (let i = 0; i < 12 * 7; i++) {
    const d = new Date(startDate);
    d.setDate(startDate.getDate() + i);
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let mins = 0;
    all.forEach(s => { const c = (s.checkins || {})[ds]; if (c) mins += Number(c.minutes) || 0; });
    const lv = mins === 0 ? '' : mins <= 30 ? 'l1' : mins <= 60 ? 'l2' : mins <= 120 ? 'l3' : 'l4';
    col.push(`<div class="heat-cell ${lv} ${ds === t ? 'today' : ''}" title="${ds} · ${mins} 分钟"></div>`);
    if (col.length === 7) { cols.push(`<div class="heat-col">${col.join('')}</div>`); col = []; }
  }
  return `<div class="heat-grid">${cols.join('')}</div>`;
}

function checkin(s, done) {
  const t = today();
  const cur = (s.checkins || {})[t] || { minutes: s.goalMin || 30, note: '' };
  modal({
    title: '今日打卡 · ' + s.name, okText: '打卡',
    done,
    body: `<label class="field"><span>今天投入（分钟）</span><input type="number" data-f="minutes" value="${esc(cur.minutes)}"></label>
           <label class="field"><span>学到哪了 / 心得（选填）</span><textarea rows="3" data-f="note">${esc(cur.note)}</textarea></label>`,
    onOk(body) {
      const minutes = Number(body.querySelector('[data-f="minutes"]').value) || 0;
      const note = body.querySelector('[data-f="note"]').value.trim();
      let missing = false;
      store.update(d => {
        const x = d.study.find(y => y.id === s.id);
        if (!x) { missing = true; return; }       // 别处删掉了这条计划
        x.checkins = x.checkins || {};
        x.checkins[t] = { minutes, note };
      });
      if (missing) { toast('这条学习计划已不存在，刷新一下', 'warn'); return false; }
      toast('打卡成功', 'ok'); return true;
    }
  });
}

export function mount(root) {
  const list = store.load().study;
  const t = today();
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const d = dateAdd(-i);
    const any = list.some(s => (s.checkins || {})[d]);
    if (any) { streak++; continue; }
    if (i === 0) continue;     // 今天还没打卡不算断签，从昨天往前数
    break;
  }

  root.innerHTML = `
    <div class="row-between mb12">
      <div class="hint">已连续打卡 <b style="color:var(--green)">${streak}</b> 天 · 今日已打卡 <b>${list.filter(s => (s.checkins || {})[t]).length}</b>/${list.length} 项</div>
      <span class="row">
        <button class="btn sm" id="sExport" title="导出学习记录为 Markdown">导出记录</button>
        <button class="btn primary" id="snew"><svg viewBox="0 0 24 24" class="mini"><path d="M12 5v14M5 12h14"/></svg>新建学习计划</button>
      </span>
    </div>

    <div class="card mb12">
      <div class="card-head"><div class="card-title">最近 12 周学习热力</div><span class="hint">颜色越深，当天投入越久</span></div>
      ${heat()}
    </div>

    ${list.length ? `<div class="grid grid-2">${list.map(s => {
    const done = (s.stages || []).filter(st => st.done).length;
    const pr = (s.stages || []).length ? Math.round(done / s.stages.length * 100) : 0;
    const checked = !!(s.checkins || {})[t];
    const totalMin = Object.values(s.checkins || {}).reduce((a, b) => a + (Number(b.minutes) || 0), 0);
    // 今日投入 vs 每日目标：打卡了但只做了 5 分钟，进度条一眼能看出还差多少
    const goalMin = Math.max(1, Number(s.goalMin) || 30);
    const todayMin = checked ? (Number(s.checkins[t].minutes) || 0) : 0;
    const dayPct = Math.min(100, Math.round(todayMin / goalMin * 100));
    const over = s.deadline && s.deadline < t;
    return `<div class="card" data-sid="${esc(s.id)}">
        <div class="row-between">
          <div class="card-title">${esc(s.name)}${(s.stages || []).length && done === s.stages.length ? ' <span class="tag green">阶段全部完成</span>' : ''}</div>
          <span class="row">
            <button class="icon-btn" data-sedit="${esc(s.id)}"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>
            <button class="icon-btn danger" data-sdel="${esc(s.id)}"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>
          </span>
        </div>
        <div class="hint mb8">${s.deadline
        ? `目标 ${esc(s.deadline)} · <span${over ? ' style="color:var(--red)"' : ''}>${esc(relDate(s.deadline))}</span> · `
        : ''}累计 ${totalMin} 分钟</div>
        <div class="progress"><i style="width:${pr}%"></i></div>
        <div class="hint mt6">阶段完成 ${done}/${(s.stages || []).length}</div>
        <div class="stack mt12">
          ${(s.stages || []).map(st => `
            <div class="list-item" style="padding:4px 6px;margin-left:-6px">
              <i class="check ${st.done ? 'on' : ''}" data-stage="${esc(st.id)}"></i>
              <span class="${st.done ? 'done-text' : ''}">${esc(st.name)}</span>
            </div>`).join('') || '<div class="hint">还没拆分阶段，点右上角编辑可以添加</div>'}
        </div>
        <div class="row-between mt12">
          <span class="tag ${checked ? (dayPct >= 100 ? 'green' : '') : ''}" title="${checked && s.checkins[t].note ? esc(s.checkins[t].note) : ''}">
            ${checked ? `今日 ${todayMin}/${goalMin} 分钟${s.checkins[t].note ? ' · ' + esc(String(s.checkins[t].note).slice(0, 12)) : ''}` : '今天还没打卡'}
          </span>
          <button class="btn sm ${checked ? '' : 'green'}" data-ci="${esc(s.id)}">${checked ? '补记' : '打卡'}</button>
        </div>
        ${checked ? `<div class="progress mt6" style="height:4px" title="今日 ${todayMin} / 目标 ${goalMin} 分钟"><i style="width:${dayPct}%"></i></div>` : ''}
      </div>`;
  }).join('')}</div>` : '<div class="card"><div class="empty">还没有学习计划</div></div>'}
  `;

  root.querySelector('#sExport').addEventListener('click', () => {
    const lines = [`# 学习记录（导出于 ${today()}）`, ''];
    for (const p of list) {
      const total = Object.values(p.checkins || {}).reduce((a, b) => a + (Number(b.minutes) || 0), 0);
      lines.push(`## ${p.name}`, '');
      lines.push(`- 每日目标：${p.goalMin || 30} 分钟 · 累计：${total} 分钟 · 目标日期：${p.deadline || '未设'}`);
      const st = p.stages || [];
      lines.push(`- 阶段：${st.length ? st.map(x => (x.done ? '[x] ' : '[ ] ') + x.name).join('；') : '无'}`);
      lines.push('', '### 打卡明细', '');
      const days = Object.keys(p.checkins || {}).sort();
      if (!days.length) lines.push('- （暂无打卡）');
      for (const d of days) {
        const c = p.checkins[d];
        lines.push(`- ${d}：${Number(c.minutes) || 0} 分钟${c.note ? ' · ' + c.note : ''}`);
      }
      lines.push('');
    }
    download(`学习记录-${today()}.md`, lines.join('\n'), 'text/markdown;charset=utf-8');
    toast(`已导出 ${list.length} 个计划`, 'ok');
  });
  root.querySelector('#snew').addEventListener('click', () => edit(null, () => mount(root)));
  root.querySelectorAll('[data-sedit]').forEach(b => b.addEventListener('click', () => edit(b.dataset.sedit, () => mount(root))));
  root.querySelectorAll('[data-sdel]').forEach(b => b.addEventListener('click', async () => {
    const plan = (store.load().study || []).find(x => x.id === b.dataset.sdel);
    if (!plan) { toast('计划已不存在，刷新一下再试', 'warn'); return; }
    const days = Object.keys(plan.checkins || {}).length;
    const mins = Object.values(plan.checkins || {}).reduce((a, b2) => a + (Number(b2.minutes) || 0), 0);
    const tail = days
      ? `它的 ${days} 天打卡、${mins} 分钟记录会一起消失，热力图和周报里的数字会变。`
      : '这个计划还没有打卡记录。';
    if (await confirmBox('删除计划', `删除「${plan.name}」？${tail}`)) {
      store.update(d => { d.study = d.study.filter(x => x.id !== plan.id); });
      toast('已删除'); mount(root);
    }
  }));
  root.querySelectorAll('[data-ci]').forEach(b => b.addEventListener('click', () => {
    const s = store.load().study.find(x => x.id === b.dataset.ci);
    checkin(s, () => mount(root));
  }));
  root.querySelectorAll('[data-stage]').forEach(c => c.addEventListener('click', () => {
    const sid = c.closest('.card').dataset.sid;
    store.update(d => {
      const s = d.study.find(x => x.id === sid);
      const st = s && (s.stages || []).find(x => x.id === c.dataset.stage);
      if (st) st.done = !st.done;
    });
    mount(root);
  }));
}
