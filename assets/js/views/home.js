import * as store from '../lib/store.js';
import * as M from '../lib/model.js';
import * as fsa from '../lib/fsa.js';
import * as mdmod from '../lib/md.js';
import * as report from '../lib/report.js';
import * as tasksView from './tasks.js';
import * as health from '../lib/health.js';
import { esc, today, relDate, ring, modal, toast, download, dateAdd, copyText } from '../lib/ui.js';

export const meta = { key: 'home', title: '首页', sub: '' };

function recentNotes() {
  const all = [];
  ['work', 'know'].forEach(slot => {
    const r = store.notesSlotUI(slot).recent || {};
    Object.entries(r).forEach(([k, v]) => {
      const idx = k.indexOf('::');
      all.push({
        slot,
        note: idx < 0 ? k : k.slice(0, idx),
        section: idx < 0 ? '' : k.slice(idx + 2),
        count: v
      });
    });
  });
  return all.sort((a, b) => b.count - a.count).slice(0, 3);
}

export function mount(root) {
  const t = today();
  const dt = new Date();
  const week = ['日', '一', '二', '三', '四', '五', '六'][dt.getDay()];
  const st = store.settings();

  const todayTasks = M.dueToday();
  const over = M.overdue();
  const wk = M.weeklyDone();
  const log = health.logOf(t);
  const hcount = (v, goal) => `${v}/${goal}`;

  const showHealth = !!st.homeHealth && !st.privacy;
  const G = health.goals();

  const cards = [];

  cards.push(`
    <div class="card">
      <div class="card-head">
        <div class="card-title">今日待办</div>
        <a class="btn sm" href="#/tasks">去任务管理</a>
      </div>
      ${todayTasks.length ? todayTasks.map(x => `
        <div class="list-item" style="padding-left:2px">
          <i class="check" data-prj="${x.project.id}" data-task="${x.task.id}"></i>
          <div class="grow">
            <div>${esc(x.task.title)}</div>
            <div class="hint">${esc(x.project.name)}${x.module ? ' · ' + esc(x.module.name) : ''}
              ${x.task.repeat === 'none' && x.task.due && x.task.due < t ? ` · <span style="color:var(--red)">逾期 ${esc(x.task.due.slice(5))}</span>` : ''}
              ${x.task.repeat === 'weekly' ? ' · 每周' : x.task.repeat === 'weekday' ? ' · 工作日' : x.task.repeat === 'daily' ? ' · 每日' : ''}
            </div>
          </div>
        </div>`).join('') : '<div class="empty">今天没有安排，清清爽爽 ✦</div>'}
    </div>`);

  if (showHealth) {
    cards.push(`
      <div class="card">
        <div class="card-head"><div class="card-title">今日健康</div><a class="btn sm" href="#/health">设置提醒</a></div>
        <div class="ring-row" style="justify-content:space-around">
          ${ring(Math.min(1, log.water / G.water), 78, log.water, '喝水 ' + hcount(log.water, G.water))}
          ${ring(Math.min(1, log.move / G.move), 78, log.move, '起身 ' + hcount(log.move, G.move))}
          ${ring(Math.min(1, log.eye / G.eye), 78, log.eye, '护眼 ' + hcount(log.eye, G.eye))}
        </div>
        <div class="hint mt12">今天已在电脑前约 ${health.fmtMinutes(Math.max(1, health.activeMinutes()))}，${log.move >= 5 ? '起身目标已达成，不错' : '别忘了起来走走'}。</div>
      </div>`);
  }

  cards.push(`
    <div class="card">
      <div class="card-head"><div class="card-title">近期安排</div><span class="hint">未来 7 天</span></div>
      ${(() => {
      const up = M.upcoming(7);
      return up.length ? up.map(x => `
          <div class="list-item">
            <span class="tag ${x.task.due === t ? 'green' : 'blue'}">${esc(relDate(x.task.due))}</span>
            <div class="grow">
              <div>${esc(x.task.title)}</div>
              <div class="hint">${esc(x.project.name)}${x.module ? ' · 负责人 ' + esc(x.module.owner || '未指定') : ''}</div>
            </div>
          </div>`).join('') : '<div class="empty">近期暂无排期</div>';
    })()}
    </div>`);

  if (st.homeStudy) {
    const plans = store.load().study || [];
    const checked = plans.filter(s => (s.checkins || {})[t]);
    cards.push(`
      <div class="card">
        <div class="card-head">
          <div class="card-title">今日学习</div>
          <a class="btn sm" href="#/study">去打卡</a>
        </div>
        ${plans.length ? `
          <div class="hint mb8">已打卡 <b>${checked.length}</b>/${plans.length} 项</div>
          ${plans.map(s => {
      const ck = (s.checkins || {})[t];
      return `<div class="list-item" style="padding-left:2px">
              <span class="tag ${ck ? 'green' : ''}">${ck ? '已打卡' : '待打卡'}</span>
              <div class="grow">
                <div class="${ck ? 'done-text' : ''}">${esc(s.name)}</div>
                <div class="hint">${ck ? (Number(ck.minutes) || 0) + ' 分钟' : (s.goalMin ? '目标 ' + s.goalMin + ' 分钟' : '还没打卡')}</div>
              </div>
            </div>`;
    }).join('')}` : '<div class="empty">还没有学习计划，去「学习计划」建一个</div>'}
      </div>`);
  }

  if (st.homeNotes) {
    const rs = recentNotes();
    cards.push(`
      <div class="card">
        <div class="card-head">
          <div class="card-title">最近常看的笔记</div>
          <a class="btn sm" href="#/notes">笔记库</a>
        </div>
        ${rs.length ? `<div class="recent-chips">${rs.map(r =>
      `<span class="recent-chip" data-slot="${r.slot}" data-note="${esc(r.note)}" data-sec="${esc(r.section)}">
            ${r.slot === 'know' ? '<span class="tag">知识</span>' : ''}${esc(r.section || r.note.split('/').pop())}
            <span class="hint">${r.count} 次</span></span>`).join('')}</div>`
        : '<div class="empty">还没有阅读记录，去「学习笔记」看看</div>'}
        <div class="hint mt12">最近三次点击最多的章节会出现在这里，点一下直接跳转</div>
      </div>`);
  }

  /* 近 12 周完成热力：每格一天，颜色越深当天完成越多 */
  const heatCells = (() => {
    // 一次扫完所有任务的历史，按天计数；原来每天调一次 historyOn 等于 84 次全表扫描
    const counts = {};
    for (const x of M.allTasks()) {
      const t = x.task;
      const seen = new Set();
      for (const h of (t.history || [])) {
        const d = typeof h === 'string' ? h : h.date;
        if (d) seen.add(d);
      }
      if (!seen.size && t.repeat === 'none' && t.done && t.doneAt) seen.add(String(t.doneAt).slice(0, 10));
      for (const d of seen) counts[d] = (counts[d] || 0) + 1;
    }
    const out = [];
    // 对齐到周一：一列 = 一个整周，一行 = 同一个星期几；不对齐的话每行只是连续 12 天，读不出「哪周忙」
    const dow = new Date(t + 'T00:00:00').getDay() === 0 ? 7 : new Date(t + 'T00:00:00').getDay();
    const start = dateAdd(-(11 * 7 + dow - 1));
    for (let i = 0; i < 84; i++) {
      const ds = dateAdd(i, start);
      const n = counts[ds] || 0;
      const lv = n === 0 ? 0 : n <= 1 ? 1 : n <= 3 ? 2 : n <= 6 ? 3 : 4;
      const bg = ['var(--surface-3)', 'rgba(95,143,113,.25)', 'rgba(95,143,113,.45)', 'rgba(95,143,113,.7)', 'var(--green)'][lv];
      out.push(`<i title="${esc(ds)} · ${n} 项" style="display:block;width:11px;height:11px;border-radius:2px;background:${bg}"></i>`);
    }
    return out.join('');
  })();

  cards.push(`
    <div class="card">
      <div class="card-head"><div class="card-title">近 12 周完成情况</div><span class="hint">一列一周 · 越绿完成越多</span></div>
      <div style="display:grid;grid-template-rows:repeat(7,11px);grid-auto-flow:column;grid-auto-columns:11px;gap:3px">${heatCells}</div>
    </div>`);

  cards.push(`
    <div class="card">
      <div class="card-head"><div class="card-title">小结与报告</div><span class="hint">可直接丢给 AI 总结</span></div>
      <div class="hint mb12">周报统计本周一到今天，月报统计本月 1 号到今天。内容含完成的任务、项目进度、学习打卡、随手记与健康记录。</div>
      <div class="row wrap">
        <button class="btn primary sm" id="btnWeekly">生成周报</button>
        <button class="btn sm" id="btnMonthly">生成月报</button>
        <button class="btn sm" id="btnLastWeek">上周</button>
        <button class="btn sm" id="btnLastMonth">上月</button>
      </div>
    </div>`);

  if (!showHealth) {
    cards.push(`<div class="hint" style="grid-column:1/-1">健康提醒和统计已收进「健康管理」页，首页默认不显示（系统设置里可以打开）。</div>`);
  }

  root.innerHTML = `
    <div class="row-between mb12">
      <div>
        <div style="font-size:19px;font-weight:500">${esc(greet())}</div>
        <div class="hint">${t} 星期${week} · 今天也慢慢来${st.lastAutoBackup ? ' · 最近备份 ' + new Date(st.lastAutoBackup).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''}</div>
      </div>
    </div>

    <div class="grid grid-4 mb12">
      <div class="stat" data-to="today" style="cursor:pointer" title="去任务页看今天"><div class="stat-num">${todayTasks.length}</div><div class="stat-label">今日待办</div></div>
      <div class="stat" data-to="overdue" style="cursor:pointer" title="只看逾期任务"><div class="stat-num" style="color:${over.length ? 'var(--red)' : 'inherit'}">${over.length}</div><div class="stat-label">已逾期</div></div>
      <div class="stat" data-to="upcoming" style="cursor:pointer" title="看未来 7 天排期"><div class="stat-num">${M.upcoming(7).length}</div><div class="stat-label">未来 7 天</div></div>
      <div class="stat" data-to="stats" style="cursor:pointer" title="看数据统计"><div class="stat-num">${wk}</div><div class="stat-label">近 7 天已完成</div></div>
    </div>

    <div class="grid grid-2">${cards.join('')}</div>
  `;

  root.querySelectorAll('.check').forEach(c => c.addEventListener('click', () => {
    M.toggleTask(c.dataset.prj, c.dataset.task);
    mount(root);
  }));

  root.querySelectorAll('.recent-chip').forEach(ch => ch.addEventListener('click', () => {
    store.update(d => {
      d.notesUI.pendingOpen = { slot: ch.dataset.slot, note: ch.dataset.note, section: ch.dataset.sec };
      d.settings.notesSlot = ch.dataset.slot;
    });
    location.hash = '#/notes';
  }));

  // 「今日待办 / 已逾期」直接跳任务页，逾期那张顺手把筛选也打开
  root.querySelectorAll('[data-to]').forEach(el => el.addEventListener('click', () => {
    if (el.dataset.to === 'stats') { location.hash = '#/stats'; return; }
    if (el.dataset.to === 'overdue') tasksView.showOverdue();
    else if (el.dataset.to === 'upcoming') tasksView.showUpcoming();
    location.hash = '#/tasks';
  }));

  const bWeek = root.querySelector('#btnWeekly');
  if (bWeek) bWeek.addEventListener('click', () => reportModal('week'));
  const bMonth = root.querySelector('#btnMonthly');
  if (bMonth) bMonth.addEventListener('click', () => reportModal('month'));
  const bLastWeek = root.querySelector('#btnLastWeek');
  if (bLastWeek) bLastWeek.addEventListener('click', () => reportModal('lastweek'));
  const bLastMonth = root.querySelector('#btnLastMonth');
  if (bLastMonth) bLastMonth.addEventListener('click', () => reportModal('lastmonth'));
}

/* 生成并预览报告；确认后落到「中间文件目录/报告/」，没有目录就下载 */
function reportModal(kind) {
  const label = kind === 'month' ? '月报' : '周报';
  const { from, to } = report.rangeOf(kind);
  const md = report.build(kind);
  const name = report.fileName(kind);
  const m = modal({
    title: `工作台${label} · ${from} ~ ${to}`, wide: true,
    okText: '保存到中间文件目录',
    body: `<div class="row-between mb8 wrap">
        <div class="hint">文件名：<code>${esc(name)}</code> · ${md.split('\n').length} 行。保存位置：「中间文件目录/报告/」</div>
        <button class="btn sm" data-copymd="1">复制全文</button>
      </div>
      <div class="hint mb12">想让它更有内容，先把这段复制给 AI，让它按你的语气改一版再存。</div>
      <div class="mdview" style="max-height:50vh;overflow:auto;border:1px solid var(--border);border-radius:8px;padding:12px">${mdmod.render(md)}</div>`,
    onOk: async () => {
      try {
        await fsa.writeRuntime('报告', name, md);
        toast('已保存到「中间文件目录/报告/」', 'ok');
      } catch (e) {
        download(name, md, 'text/markdown;charset=utf-8');
        toast('中间文件目录不可用，已改为下载', 'warn');
      }
      return true;
    }
  });
  m.body.addEventListener('click', e => {
    if (!e.target.closest('[data-copymd]')) return;
    copyText(md).then(ok => toast(ok ? '报告全文已复制' : '复制失败', ok ? 'ok' : 'warn'));
  });
}

function greet() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了，早点休息';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  if (h < 23) return '晚上好';
  return '夜深了';
}
