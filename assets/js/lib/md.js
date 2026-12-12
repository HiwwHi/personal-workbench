import { esc } from './ui.js';

/* 链接只放行 http/https/mailto 和相对路径：javascript:、data:、file: 一律不认 */
const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
function safeUrl(u) {
  const s = String(u || '').trim();
  if (/^(https?:|mailto:)/i.test(s)) return s;
  if (s.startsWith('//')) return '';     // 协议相对地址（//evil.com）会真的跳外站，不放行
  if (SCHEME_RE.test(s)) return '';
  return s;                       // 相对路径、#锚点
}

/* 内联替换的占位符：用 Unicode 私用区字符。
   原来用 @S0S@，用户正文里真写了这个字符串就会被替换成 undefined */
const PH_L = '\uE000';
const PH_R = '\uE001';
const PH_RE = new RegExp(PH_L + '(\\d+)' + PH_R, 'g');
const PH_TEST = new RegExp(PH_L + '\\d+' + PH_R);     // 不带 g：test 不会推进 lastIndex

/* 强调 / 删除线：链接文字也要过一遍，否则 [**粗链接**](url) 会把 ** 原样吐出来 */
function emphasis(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');
}

function inline(s) {
  const stash = [];
  const put = html => { stash.push(html); return PH_L + (stash.length - 1) + PH_R; };
  // 反斜杠转义：\* \# \[ 这类要按字面显示，先抽成占位符，别让后面的规则吃掉
  s = s.replace(/\\([\\`*_{}\[\]()#+\-.!~|>])/g, (m, ch) => put(esc(ch)));
  s = s.replace(/`([^`]+)`/g, (m, c) => put('<code>' + c + '</code>'));
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, a, u) => {
    const src = safeUrl(u);
    return src ? put('<img src="' + src + '" alt="' + a + '">') : m;
  });
  // [[笔记名]] 双链：渲染成可点的链接，由页面负责跳转
  s = s.replace(/\[\[([^\[\]]{1,60})\]\]/g, (m, n) => put('<a href="#" class="wikilink" data-wiki="' + n + '">' + n + '</a>'));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, a, u) => {
    const href = safeUrl(u);
    // 链接文字里的 **粗** / *斜* 要按强调渲染（之前整段被存进占位符，星号原样显示）
    return href ? put('<a href="' + href + '" target="_blank" rel="noreferrer noopener">' + emphasis(a) + '</a>') : a;
  });
  s = emphasis(s);
  // 占位符会嵌套（例如链接文字里有行内代码）：还原一轮后可能还有内层，再还原一轮
  for (let i = 0; i < 8 && PH_TEST.test(s); i++) {
    s = s.replace(PH_RE, (m, n) => stash[Number(n)]);
  }
  return s;
}

function splitRow(line) {
  let s = String(line).trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  // 按未转义的 | 切分：\| 是单元格里的竖线，不能当分隔符
  const out = [];
  let cur = '', esc = false;
  for (const ch of s) {
    if (esc) { cur += ch === '|' ? '|' : '\\' + ch; esc = false; continue; }
    if (ch === '\\') { esc = true; continue; }
    if (ch === '|') { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (esc) cur += '\\';
  out.push(cur.trim());
  return out;
}

/* 对齐标记：:--- 左（默认）、:---: 居中、---: 右 */
function alignOf(cell) {
  const t = String(cell).trim();
  const left = t.startsWith(':');
  const right = t.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  return '';
}

function buildTable(head, rows, alignRow) {
  const aligns = alignRow ? splitRow(alignRow).map(alignOf) : [];
  const attr = i => (aligns[i] ? ` style="text-align:${aligns[i]}"` : '');
  const th = head.map((h, i) => `<th${attr(i)}>` + inline(esc(h)) + '</th>').join('');
  const tb = rows.map(r => '<tr>' + r.map((c, i) => `<td${attr(i)}>` + inline(esc(c)) + '</td>').join('') + '</tr>').join('');
  return '<table><thead><tr>' + th + '</tr></thead><tbody>' + tb + '</tbody></table>';
}

/* ---------- 列表：按缩进搭嵌套结构 ---------- */

/* 连续收集列表项，记下缩进深度和是有序还是无序 */
function readListItems(lines, start) {
  const items = [];
  let i = start;
  while (i < lines.length) {
    const om = lines[i].match(/^(\s*)\d+\.\s+(.*)$/);
    const um = lines[i].match(/^(\s*)[-*+]\s+(.*)$/);
    if (!om && !um) break;
    const indent = String((om || um)[1] || '').replace(/\t/g, '  ').length;
    let txt = (om || um)[2], checked = null;
    const t = txt.match(/^\[([ xX])\]\s+(.*)$/);
    if (t) { checked = t[1].toLowerCase() === 'x'; txt = t[2]; }
    items.push({ indent, ordered: !!om, txt, checked });
    i++;
  }
  return { items, next: i };
}

/* 同一层的连续同类项；遇到更深的缩进就递归成子列表，遇到同层换类型就交回上层另开一个 */
function oneList(items, start) {
  const base = items[start].indent;
  const ordered = items[start].ordered;
  const tag = ordered ? 'ol' : 'ul';
  let html = '<' + tag + '>';
  let i = start;
  while (i < items.length && items[i].indent === base && items[i].ordered === ordered) {
    const it = items[i];
    const cb = it.checked === null ? '' : '<input type="checkbox" disabled' + (it.checked ? ' checked' : '') + '> ';
    let li = '<li' + (it.checked === null ? '' : ' class="task"') + '>' + cb + inline(esc(it.txt));
    i++;
    if (i < items.length && items[i].indent > base) {
      const sub = lists(items, i, items[i].indent);
      li += sub.html;
      i = sub.next;
    }
    html += li + '</li>';
  }
  html += '</' + tag + '>';
  return { html, next: i };
}

function lists(items, start = 0, minIndent = null) {
  // floor：只处理缩进不浅于它的项；比它浅的留给上层继续消费，否则内层会把外层后面的项吃掉
  const floor = minIndent === null ? items[start].indent : minIndent;
  let html = '', i = start;
  while (i < items.length && items[i].indent >= floor) {
    const r = oneList(items, i);
    if (r.next <= i) break;            // 防御：一项都没消费就别死循环
    html += r.html;
    i = r.next;
  }
  return { html, next: i };
}

const SEP_RE = /^(-{3,}|\*{3,}|_{3,})\s*$/;
const ROWSEP_RE = /^\s*\|?[\s:|-]+\|[\s:|-]*$/;

export function render(src) {
  const lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
  const isTableStart = idx => lines[idx] && lines[idx].indexOf('|') >= 0 && idx + 1 < lines.length && ROWSEP_RE.test(lines[idx + 1]);
  const isBlockStart = (l, idx) => /^(#{1,6}\s|>|```|\s*([-*+]|\d+\.)\s)/.test(l) || SEP_RE.test(l) || isTableStart(idx);
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(.*)$/);
    if (fence) {
      const lang = String(fence[1] || '').trim().split(/\s+/)[0].slice(0, 16);
      const buf = []; i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++;
      // 记下语言，CSS 用它做一个小角标（不做语法高亮，只是让人知道这是什么代码）
      out.push((lang ? `<pre data-lang="${esc(lang)}">` : '<pre>') + '<code>' + esc(buf.join('\n')) + '</code></pre>');
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { out.push('<h' + h[1].length + ' id="ln-' + i + '">' + inline(esc(h[2])) + '</h' + h[1].length + '>'); i++; continue; }
    if (SEP_RE.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^>\s?/.test(line)) {
      const buf = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
      out.push('<blockquote>' + render(buf.join('\n')) + '</blockquote>');
      continue;
    }
    if (isTableStart(i)) {
      const head = splitRow(line);
      const alignRow = lines[i + 1];
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].indexOf('|') >= 0 && lines[i].trim()) { rows.push(splitRow(lines[i])); i++; }
      out.push(buildTable(head, rows, alignRow));
      continue;
    }
    if (/^\s*([-*+])\s+/.test(line) || /^\s*\d+\.\s+/.test(line)) {
      const r = readListItems(lines, i);
      i = r.next;
      out.push(lists(r.items).html);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i], i)) { buf.push(lines[i]); i++; }
    out.push('<p>' + inline(esc(buf.join('\n'))).replace(/\n/g, '<br>') + '</p>');
  }
  return out.join('\n');
}

export function sliceDoc(src) {
  const lines = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split('\n');
  const heads = [];
  let inFence = false;
  lines.forEach((ln, idx) => {
    if (/^\s*```/.test(ln)) { inFence = !inFence; return; }
    if (inFence) return;
    const m = ln.match(/^(#{1,6})\s+(.*)$/);
    if (m) heads.push({ level: m[1].length, title: m[2].trim(), line: idx });
  });
  const secs = [];
  const first = heads.length ? heads[0].line : lines.length;
  const pre = lines.slice(0, first);
  if (pre.join('').trim()) secs.push({ level: 0, title: '开头', start: 0, end: Math.max(0, first - 1), lines: pre });
  heads.forEach((h, i) => {
    const end = (i + 1 < heads.length ? heads[i + 1].line - 1 : lines.length - 1);
    secs.push({ level: h.level, title: h.title, start: h.line, end, lines: lines.slice(h.line, end + 1) });
  });
  return secs;
}

export function outline(src) {
  return sliceDoc(src).filter(s => s.level >= 1 && s.level <= 3);
}

export function trimLines(arr) {
  const a = arr.slice();
  while (a.length && !a[a.length - 1].trim()) a.pop();
  return a.join('\n');
}

export function toPlain(src) {
  return String(src == null ? '' : src)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]/g, ' ');
}
