import * as store from '../lib/store.js';
import * as H from '../lib/health.js';
import { esc, modal, toast, ring, today, uid, confirmBox, dateAdd } from '../lib/ui.js';

export const meta = { key: 'health', title: '健康管理', sub: '轻量检测 · 不打断你的弱提醒' };

function ruleForm(r) {
  r = r || {};
  return `
    <label class="field"><span>提醒名称</span><input type="text" data-f="name" value="${esc(r.name || '')}" placeholder="例：喝水"></label>
    <div class="grid grid-2">
      <label class="field"><span>间隔（分钟）</span><input type="number" data-f="interval" min="1" max="1440" value="${esc(r.interval || 30)}"></label>
      <label class="field"><span>是否在用</span>
        <select data-f="enabled">
          <option value="1" ${r.enabled === false ? '' : 'selected'}>启用</option>
          <option value="0" ${r.enabled === false ? 'selected' : ''}>停用</option>
        </select>
      </label>
    </div>
    <label class="field"><span>提醒文案（只在你专注时轻轻出现在右下角）</span>
      <input type="text" data-f="msg" value="${esc(r.msg || '')}" placeholder="起身接一杯水吧"></label>
  `;
}

export function mount(root) {
  H.ensureDefaults();
  const d = store.load().health;
  const log = H.logOf(today());
  const G = H.goals();
  const pausedUntil = Number(store.load().health.settings.pausedUntil) || 0;
  const paused = pausedUntil > Date.now();
  const pauseText = paused ? new Date(pausedUntil).toLocaleString('zh-CN') + ' 恢复' : '';
  // 最近 7 天打卡强度小条：比单个圆环更能看出是不是连着几天没动
  const goalSum = Math.max(1, G.water + G.move + G.eye);
  const spark = [6, 5, 4, 3, 2, 1, 0].map(i => {
    const ds = dateAdd(-i);
    const l = (d.health.logs || {})[ds] || {};
    const n = (Number(l.water) || 0) + (Number(l.move) || 0) + (Number(l.eye) || 0);
    const h = Math.min(100, Math.round(n / goalSum * 100));
    return `<i title="${ds} · ${n} 次" style="display:block;flex:1;height:${Math.max(6, h)}%;background:var(--green);opacity:${n ? .8 : .15};border-radius:2px"></i>`;
  }).join('');

  root.innerHTML = `
    <div class="grid grid-2">
      <div class="card">
        <div class="card-head"><div class="card-title">今天的小目标</div><span class="hint">${today()}</span></div>
        <div class="ring-row" style="justify-content:space-around">
          ${ring(Math.min(1, log.water / G.water), 84, log.water, '喝水 / 目标 ' + G.water + ' 杯')}
          ${ring(Math.min(1, log.move / G.move), 84, log.move, '起身 / 目标 ' + G.move + ' 次')}
          ${ring(Math.min(1, log.eye / G.eye), 84, log.eye, '护眼 / 目标 ' + G.eye + ' 次')}
        </div>
        <div class="row wrap mt12">
          <button class="btn sm green" data-add="water">+1 杯水</button>
          <button class="btn sm green" data-add="move">+1 次起身</button>
          <button class="btn sm green" data-add="eye">+1 次护眼</button>
          <button class="btn sm" id="hGoals">调整目标</button>
          <button class="btn sm" id="hClearToday" title="把今天的三个计数归零">清零今天</button>
        </div>
        <div class="row-between mt12" style="align-items:flex-end;gap:12px">
          <span class="hint">近 7 天打卡趋势</span>
          <div style="display:flex;align-items:flex-end;gap:3px;height:28px;width:140px">${spark}</div>
        </div>
        <div class="hint mt12">今天在电脑前的累计时长约 <b>${H.fmtMinutes(H.activeMinutes())}</b>（每 20 秒统计一次，离开超过 5 分钟自动暂停；关掉页面也会记住，不影响累计）。</div>
      </div>

      <div class="card">
        <div class="card-head">
          <div class="card-title">提醒规则</div>
          <button class="btn sm" id="hrNew">+ 新增规则</button>
        </div>
        ${d.rules.map(r => `
          <div class="rule-row" data-rid="${esc(r.id)}">
            <input type="checkbox" ${r.enabled ? 'checked' : ''} data-toggle="${esc(r.id)}" style="width:auto">
            <div class="grow">
              <div>${esc(r.name)} · 每 ${r.interval} 分钟</div>
              <div class="hint">${esc(r.msg || '（无文案）')}</div>
            </div>
            <span class="hint">${r.enabled ? H.nextIn(r) + ' 分钟后' : '已停用'}</span>
            <button class="btn sm" data-test="${esc(r.id)}">试试</button>
            <button class="btn sm" data-reset="${esc(r.id)}">重新计时</button>
            <button class="icon-btn" data-rdup="${esc(r.id)}" title="复制一份规则"><svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a1 1 0 0 0-1 1v10"/></svg></button>
            <button class="icon-btn" data-redit="${esc(r.id)}"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>
            <button class="icon-btn danger" data-rdel="${esc(r.id)}"><svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button>
          </div>`).join('')}
        <label class="row mt12" style="font-size:13px;color:var(--text-2)">
          <input type="checkbox" id="hEnable" ${d.settings.enabled === false ? '' : 'checked'} style="width:auto;margin-right:6px">
          开启健康提醒（关掉后所有计时暂停）
        </label>
        <div class="row wrap mt12">
          <button class="btn sm" id="hPause1">暂停 1 小时</button>
          <button class="btn sm" id="hPauseToday">暂停到今天结束</button>
          ${paused ? '<button class="btn sm green" id="hResume">恢复提醒</button>' : ''}
        </div>
        ${paused ? `<div class="hint mt6">已暂停，${esc(pauseText)}</div>` : ''}
      </div>
    </div>

    <div class="card mt12">
      <div class="card-title mb8">它是怎么检测到你在电脑前的</div>
      <div class="eye-box">
        没有轮询、没有后台扫进程。工作台只在你移动鼠标、敲击键盘、滚动页面时更新一次「最后活跃时间」，并且做了 5 秒节流 ——
        也就是说最密集的操作下每 5 秒才记录一次，CPU 占用可以忽略不计。超过 5 分钟没有任何动静就认为你离开了，
        计时自动暂停，不会因为你去开会回来被一堆补提醒轰炸。
      </div>
      <div class="hint mt12">提醒方式是右下角一张淡入的小卡，15 秒后自己消失：<b>不抢输入焦点、不弹系统通知、不放提示音</b>。
        你可以点「已完成」记录一次，或者点「稍后 10 分钟」让它安静一会儿。</div>
    </div>
  `;

  root.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
    const kind = b.dataset.add;
    const g = H.goals()[kind] || 0;
    const before = H.logOf(today())[kind] || 0;
    H.bump(kind);
    const after = H.logOf(today())[kind] || 0;
    // 刚好跨过目标的这一次给个正反馈，之后再加就不再提示
    if (g && before < g && after >= g) {
      const name = { water: '喝水', move: '起身', eye: '护眼' }[kind] || '今日目标';
      toast(`${name}目标达成（${after}/${g}）`, 'ok', 3200);
    }
    mount(root);
  }));
  root.querySelectorAll('[data-toggle]').forEach(c => c.addEventListener('change', () => {
    let found = false;
    store.update(st => {
      const r = st.health.rules.find(x => x.id === c.dataset.toggle);
      if (r) { r.enabled = c.checked; found = true; }
    });
    if (!found) { toast('这条规则已经不存在，刷新一下', 'warn'); }
    mount(root);
  }));
  root.querySelectorAll('[data-test]').forEach(b => b.addEventListener('click', () => {
    const r = store.load().health.rules.find(x => x.id === b.dataset.test);
    // 规则在别的标签页删掉了：直接传 undefined 进去会在 fire() 里读 r.id 崩掉
    if (!r) { toast('这条规则已经不存在，刷新一下', 'warn'); mount(root); return; }
    H.previewNotice(r);
  }));
  root.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', () => { H.resetTimer(b.dataset.reset); toast('已重新开始计时'); mount(root); }));
  root.querySelectorAll('[data-redit]').forEach(b => b.addEventListener('click', () => {
    const r = store.load().health.rules.find(x => x.id === b.dataset.redit);
    if (!r) { toast('这条规则已经不存在，刷新一下', 'warn'); mount(root); return; }
    modal({
      title: '编辑规则', body: ruleForm(r), okText: '保存',
      done: () => mount(root),
      onOk(body) {
        const g = f => body.querySelector('[data-f="' + f + '"]').value;
        if (!g('name').trim()) { toast('请填写名称', 'warn'); return false; }
        store.update(st => {
          const t = st.health.rules.find(x => x.id === r.id);
          if (t) Object.assign(t, {
            name: g('name').trim(), interval: Math.min(1440, Math.max(1, Math.round(Number(g('interval')) || 30))),
            enabled: g('enabled') === '1', msg: g('msg').trim()
          });
        });
        toast('已保存', 'ok'); return true;
      }
    });
  }));
  root.querySelectorAll('[data-rdup]').forEach(b => b.addEventListener('click', () => {
    const r = (store.load().health.rules || []).find(x => x.id === b.dataset.rdup);
    if (!r) { toast('规则已不存在，刷新一下', 'warn'); return; }
    store.update(st => { st.health.rules.push(Object.assign({}, r, { id: uid(), name: r.name + '（副本）', enabled: false })); });
    toast('已复制一份，默认停用，改好再启用', 'ok');
    mount(root);
  }));

  root.querySelectorAll('[data-rdel]').forEach(b => b.addEventListener('click', async () => {
    const n = b.closest('.rule-row').querySelector('.card-title, div > div').textContent;
    if (await confirmBox('删除规则', `删除「${n.split('·')[0].trim()}」提醒？`)) {
      store.update(st => { st.health.rules = st.health.rules.filter(x => x.id !== b.dataset.rdel); });
      mount(root);
    }
  }));
  root.querySelector('#hrNew').addEventListener('click', () => {
    modal({
      title: '新增提醒规则', body: ruleForm({ interval: 60 }), okText: '添加',
      done: () => mount(root),
      onOk(body) {
        const g = f => body.querySelector('[data-f="' + f + '"]').value;
        if (!g('name').trim()) { toast('请填写名称', 'warn'); return false; }
        store.update(st => {
          st.health.rules.push({
            id: uid(), name: g('name').trim(), interval: Math.min(1440, Math.max(1, Math.round(Number(g('interval')) || 30))),
            enabled: g('enabled') === '1', msg: g('msg').trim()
          });
        });
        toast('已添加', 'ok'); return true;
      }
    });
  });
  const setPause = (until, msg) => {
    store.update(d => { d.health.settings.pausedUntil = until; });
    toast(msg, 'ok');
    mount(root);
  };
  const bp1 = root.querySelector('#hPause1');
  if (bp1) bp1.addEventListener('click', () => setPause(Date.now() + 3600 * 1000, '已暂停 1 小时'));
  const bpt = root.querySelector('#hPauseToday');
  if (bpt) bpt.addEventListener('click', () => {
    const d = new Date();
    d.setHours(23, 59, 59, 999);
    setPause(d.getTime(), '已暂停到今天结束');
  });
  const brs = root.querySelector('#hResume');
  if (brs) brs.addEventListener('click', () => setPause(0, '已恢复提醒'));

  const bclr = root.querySelector('#hClearToday');
  if (bclr) bclr.addEventListener('click', async () => {
    if (!(await confirmBox('清零今天的记录', '把今天喝的水、起身、护眼的次数都归零？累计时长不受影响。', '清零'))) return;
    store.update(d => { if (d.health.logs) delete d.health.logs[today()]; });
    toast('已清零', 'ok');
    mount(root);
  });

  root.querySelector('#hGoals').addEventListener('click', () => {
    modal({
      title: '每日健康目标', okText: '保存',
      body: H.GOAL_META.map(m => `
        <label class="field"><span>${m.label}（${m.unit} / 天）</span>
          <input type="number" min="1" max="999" data-goal="${m.key}" value="${G[m.key]}"></label>`).join(''),
      done: () => mount(root),
      onOk(body) {
        const patch = {};
        for (const m of H.GOAL_META) {
          const v = Math.round(Number(body.querySelector('[data-goal="' + m.key + '"]').value));
          patch[m.key] = Number.isFinite(v) && v > 0 && v <= 999 ? v : m.def;
        }
        H.setGoals(patch);
        toast('目标已保存', 'ok');
        return true;
      }
    });
  });

  root.querySelector('#hEnable').addEventListener('change', e => {
    store.update(st => { st.health.settings.enabled = e.target.checked; });
    toast(e.target.checked ? '健康提醒已开启' : '健康提醒已暂停');
  });
}
