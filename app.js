{
const C = window.COURSE, KEY = 'marmelad-python';
const CHAPTER_BONUS = 30, DAY_BONUS = 5;
const TASKS = C.chapters.flatMap((ch, c) => ch.tasks.map((x, i) => ({ ...x, id: ch.id + '-' + (i + 1), c, i, ch })));
const HATS = [
  { id: 'bow', title: 'Бантик', price: 30, svg: '<path d="M0-29L-20-40V-18ZM0-29L20-40V-18Z" fill="#ff4f7b" stroke="#401026" stroke-width="2" stroke-linejoin="round"/><circle cy="-29" r="5" fill="#d81b48"/>' },
  { id: 'glasses', title: 'Крутые очки', price: 50, svg: '<path d="M-23-9H23V-3Q21 8 11 8T1-3H-1Q-1 8-11 8T-23-3Z" fill="#1b0a12"/><path d="M-17-5L-9 2M7-5L15 2" stroke="#fff8" stroke-width="3"/>' },
  { id: 'crown', title: 'Корона', price: 100, svg: '<path d="M-19-21L-23-45L-9-34L0-50L9-34L23-45L19-21Z" fill="#ffc928" stroke="#401026" stroke-width="2" stroke-linejoin="round"/><circle cy="-29" r="4" fill="#d81b48"/>' }
];
const app = document.getElementById('app');
const $ = q => app.querySelector(q);
const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m]);
const sign = C.from ? `<br>Твой ${esc(C.from)}` : '';
const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c;
const sweets = n => n + ' ' + plural(n, 'мармеладка', 'мармеладки', 'мармеладок');

// ---------- прогресс ----------
const fresh = () => ({ coins: 0, done: {}, code: {}, days: [], chapters: {}, hats: [], hat: '', bought: [] });
const isObj = x => x && typeof x === 'object' && !Array.isArray(x);
function clean(x) {
  if (!isObj(x) || !Number.isFinite(x.coins) || !isObj(x.done)) throw Error('bad save');
  const s = { ...fresh(), ...x };
  for (const k of ['code', 'chapters']) if (!isObj(s[k])) s[k] = {};
  for (const k of ['days', 'hats', 'bought']) if (!Array.isArray(s[k])) s[k] = [];
  return s;
}
let S = fresh();
try { const raw = localStorage.getItem(KEY); if (raw) S = clean(JSON.parse(raw)); } catch { }
let saveFailed = false;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); saveFailed = false; } catch { saveFailed = true; }
  purse();
}
const day = (back = 0) => { const d = new Date(); d.setDate(d.getDate() - back); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
function streak() {
  let k = S.days.includes(day()) ? 0 : 1, n = 0;
  while (S.days.includes(day(k++))) n++;
  return n;
}
function purse() {
  const n = streak();
  document.getElementById('purse').textContent = sweets(S.coins) + (n ? ', ' + n + ' ' + plural(n, 'день', 'дня', 'дней') + ' подряд' : '') + (saveFailed ? ' (браузер не сохраняет прогресс!)' : '');
}

// ---------- Python в отдельном потоке ----------
const WORKER = `
const CDN = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';
const PY = ${JSON.stringify(`
import sys, io, json, traceback
class _Out(io.StringIO):
    def write(self, s):
        if self.tell() > 20000:
            raise RuntimeError('TOO_MUCH_OUTPUT')
        return super().write(s)
def _run(src, text):
    lines = iter(text.split('\\n'))
    def _input(prompt=''):
        try:
            return next(lines)
        except StopIteration:
            raise EOFError from None
    out, err, line = _Out(), None, None
    old = sys.stdout, sys.stdin
    sys.stdout, sys.stdin = out, io.StringIO(text)
    try:
        exec(compile(src, 'main.py', 'exec'), {'__name__': '__main__', 'input': _input})
    except SystemExit:
        pass
    except BaseException as e:
        err = [type(e).__name__, str(e)]
        if isinstance(e, SyntaxError):
            line = e.lineno
        else:
            for f in traceback.extract_tb(e.__traceback__):
                if f.filename == 'main.py':
                    line = f.lineno
    finally:
        sys.stdout, sys.stdin = old
    return json.dumps({'out': out.getvalue(), 'err': err, 'line': line})
`)};
let ready = (async () => {
  importScripts(CDN + 'pyodide.js');
  const py = await loadPyodide({ indexURL: CDN });
  py.runPython(PY);
  return py.globals.get('_run');
})();
ready.then(() => postMessage({ ready: 1 }), e => postMessage({ fail: String(e) }));
onmessage = async e => { const run = await ready; postMessage({ results: e.data.inputs.map(t => JSON.parse(run(e.data.src, t))) }); };
`;
let worker = null, booted = null, finish = null;
function boot() {
  if (booted) return booted;
  booted = new Promise((ok, no) => {
    worker = new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' })));
    const fail = () => { worker.terminate(); booted = null; no(Error('load')); };
    const limit = setTimeout(fail, 120000);
    worker.onerror = () => { clearTimeout(limit); fail(); };
    worker.onmessage = e => {
      if (e.data.ready) { clearTimeout(limit); ok(); }
      else if (e.data.fail) { clearTimeout(limit); fail(); }
      else if (finish) finish(e.data.results);
    };
  });
  booted.catch(() => { });
  return booted;
}
async function python(src, inputs) {
  await boot();
  return new Promise(ok => {
    const timer = setTimeout(() => { worker.terminate(); booted = null; finish = null; boot(); ok([{ out: '', err: ['Timeout', ''], line: null }]); }, 5000);
    finish = r => { clearTimeout(timer); finish = null; ok(r); };
    worker.postMessage({ src, inputs });
  });
}
const ERR = {
  SyntaxError: 'Python не понял, что написано. Проверь скобки, кавычки и двоеточия.',
  IndentationError: 'Проблема с отступами. Внутри if, for и while нужны 4 пробела.',
  TabError: 'Отступы перемешаны: где-то Tab, а где-то пробелы.',
  NameError: 'Python не знает такого имени. Может, опечатка или забыты кавычки?',
  TypeError: 'Типы не подходят друг другу. Часто это значит, что текст смешали с числом.',
  ValueError: 'Значение не подходит. Например, int() получил не число.',
  IndexError: 'Такого номера нет. Помни, что счёт идёт с нуля.',
  AttributeError: 'У этого значения нет такой команды. Проверь, нет ли опечатки.',
  ZeroDivisionError: 'На ноль делить нельзя.',
  EOFError: 'Программа ждёт ещё один ввод, но данные закончились. Нет ли лишнего input()?',
  Timeout: 'Программа работает слишком долго. Кажется, цикл никогда не заканчивается.'
};
function errorHtml(r) {
  const [name, msg] = r.err;
  const text = msg === 'TOO_MUCH_OUTPUT' ? 'Программа выводит слишком много. Похоже, цикл не останавливается.' : ERR[name] || 'Во время работы что-то сломалось.';
  return `<p>${r.line ? `<b>Строка ${Number(r.line)}.</b> ` : ''}${text}</p>` + (msg && msg !== 'TOO_MUCH_OUTPUT' ? `<pre>${esc(name + ': ' + msg)}</pre>` : '');
}
// iPad подменяет обычные кавычки на «умные», Python таких не понимает
const quotes = s => s.replace(/[“”„«»]/g, '"').replace(/[‘’‚]/g, "'").replace(/\u00a0/g, ' ');
// кнопки над редактором: [надпись, текст до курсора, текст после]
const KEYS = [['print', 'print(', ')'], ['input', 'input(', ')'], ['int', 'int(', ')'], ['if', 'if ', ':'], ['elif', 'elif ', ':'], ['else', 'else:', ''], ['for', 'for i in range(', '):'], ['while', 'while ', ':'],
  ["' '", "'", "'"], ['( )', '(', ')'], ['[ ]', '[', ']'], [':', ':', ''], [',', ',', ''], ['=', '=', ''], ['==', '==', ''], ['<', '<', ''], ['>', '>', ''], ['+', '+', ''], ['-', '-', ''], ['*', '*', ''], ['/', '/', ''], ['%', '%', ''], ['!', '!', '']];
const TOKEN = /(#.*)|('(?:\\.|[^'\\])*'?|"(?:\\.|[^"\\])*"?)|\b(if|elif|else|for|while|in|and|or|not|def|return|import|from|break|continue|True|False|None)\b|\b(print|input|int|str|float|len|range|sum|max|min|list|map|sorted|abs)\b|\b(\d+(?:\.\d+)?)\b/g;
const color = src => src.split('\n').map(line => {
  let out = '', at = 0;
  for (const m of line.matchAll(TOKEN)) { out += esc(line.slice(at, m.index)) + `<i class="k${m.slice(1).findIndex(Boolean)}">${esc(m[0])}</i>`; at = m.index + m[0].length; }
  return `<div>${out + esc(line.slice(at))}&#8203;</div>`;
}).join('');
const norm = s => s.split('\n').map(x => x.trimEnd()).join('\n').trimEnd();

// ---------- змей ----------
function head(hat) {
  return `<g><path d="M0 18v15l-6 7m6-7l6 7" fill="none" stroke="#d81b48" stroke-width="4" stroke-linecap="round"/>
  <circle r="29" fill="#3fbf5f"/><path d="M-29 0a29 29 0 0 0 58 0a29 24 0 0 1-58 0" fill="#238d43"/><path d="M-20-15Q-12-25 1-25" fill="none" stroke="#fff9" stroke-width="5" stroke-linecap="round"/>
  <circle cx="-10" cy="-3" r="9" fill="#fff"/><circle cx="10" cy="-3" r="9" fill="#fff"/><circle cx="-9" cy="-2" r="5" fill="#2a0a18"/><circle cx="11" cy="-2" r="5" fill="#2a0a18"/><circle cx="-7" cy="-4" r="1.7" fill="#fff"/><circle cx="13" cy="-4" r="1.7" fill="#fff"/>
  <path d="M-8 13Q0 19 8 13" fill="none" stroke="#2a0a18" stroke-width="3" stroke-linecap="round"/><circle cx="-19" cy="9" r="4" fill="#ff8fab"/><circle cx="19" cy="9" r="4" fill="#ff8fab"/>
  ${HATS.find(h => h.id === hat)?.svg || ''}</g>`;
}
const nextTask = () => TASKS.find(x => !S.done[x.id]);
let ro = null;
function viewMap() {
  const nx = nextTask(), n = TASKS.filter(x => S.done[x.id]).length;
  app.innerHTML = `<div class="top"><div><h1>${C.name ? esc(C.name) + ', вырасти' : 'Вырасти'} своего питона</h1>
    <p>${nx ? `Решено задач: ${n} из ${TASKS.length}. Открыты все, начинай с любой.` : 'Все задачи решены, питон вырос!'}</p></div>
    <a class="btn" href="${nx ? '#t-' + nx.id : '#shop'}">${nx ? (n ? 'Дальше: ' : 'Начать: ') + esc(nx.t) : 'К плюшкам'}</a></div><div id="map"></div>`;
  const map = $('#map'), R = 148, H = C.chapters.length * R + 20;
  map.style.height = H + 'px';
  const draw = () => {
    const W = map.clientWidth; if (!W) return;
    const pos = x => { const len = x.ch.tasks.length, k = x.c % 2 ? len - 1 - x.i : x.i; return [W * (k + .5) / len, x.c * R + 98]; };
    let empty = '', full = '';
    TASKS.forEach((x, k) => {
      const y = TASKS[k + 1]; if (!y) return;
      const [a, b] = pos(x), [c, d] = pos(y), side = (x.c % 2 ? -1 : 1) * (W < 560 ? 12 : 34);
      const path = b === d ? `M${a} ${b}L${c} ${d}` : `M${a} ${b}C${a + side} ${b + 40} ${c + side} ${d - 40} ${c} ${d}`;
      empty += `<path d="${path}" stroke="#fff" stroke-opacity=".65" stroke-width="28"/>`;
      if (S.done[x.id]) full += `<path d="${path}" stroke="${x.ch.color}" stroke-width="32"/><path d="${path}" stroke="#fff" stroke-opacity=".4" stroke-width="5" transform="translate(0 -8)"/>`;
    });
    const at = pos(nx || TASKS[TASKS.length - 1]);
    const r2 = v => Math.max(32, Math.min(W - 32, v));
    map.innerHTML = `<svg aria-hidden="true" fill="none" stroke-linecap="round">${empty}${full}</svg>` +
      C.chapters.map((ch, c) => `<div class="ch" style="top:${c * R + 24}px;${c % 2 ? 'right' : 'left'}:${c ? W / ch.tasks.length : 4}px"><h2>${esc(ch.title)}</h2><small>${TASKS.filter(x => x.c === c && S.done[x.id]).length} из ${ch.tasks.length}</small></div>`).join('') +
      TASKS.map(x => { const [a, b] = pos(x); return `<a class="node${S.done[x.id] ? ' done' : ''}" style="left:${a}px;top:${b}px;--c:${x.ch.color}" href="#t-${x.id}" title="${esc(x.t)}" aria-label="${esc(x.t)}${S.done[x.id] ? ', решено' : ''}">${x.i + 1}</a>`; }).join('') +
      `<svg class="head" aria-hidden="true"><g transform="translate(${r2(at[0])} ${at[1]})">${head(S.hat)}</g></svg>`;
  };
  draw(); let last = map.clientWidth;
  ro = new ResizeObserver(() => { if (map.clientWidth !== last) { last = map.clientWidth; draw(); } }); ro.observe(map);
}

// ---------- задача ----------
function viewTask(x) {
  const [exIn, exOut] = x.tests[0];
  app.innerHTML = `<div class="work"><section class="ask"><a href="#map">${esc(x.ch.title)}, задача ${x.i + 1} из ${x.ch.tasks.length}</a>
    <h1>${esc(x.t)}</h1><p class="desc">${esc(x.d)}</p>
    <div class="io"><div><span class="lbl">Ввод</span><pre>${exIn ? esc(exIn) : 'ничего'}</pre></div><div><span class="lbl">Вывод</span><pre>${esc(exOut)}</pre></div></div>
    <p><b>${S.done[x.id] ? 'Уже решено, можно потренироваться ещё' : 'Награда: ' + sweets(x.p)}</b></p>
    </section><section class="know"><details ${S.done[x.id] ? '' : 'open'}><summary>Что нужно знать</summary><p>${x.ch.theory}</p><pre>${esc(x.ch.code)}</pre></details>
    <details><summary>Подсказка</summary><p>${esc(x.hint)}</p></details></section>
    <section class="edit"><div class="keys">${KEYS.map((k, i) => `<button type="button" data-k="${i}">${esc(k[0])}</button>`).join('')}<button type="button" data-do="more">Отступ</button><button type="button" data-do="less">Убрать отступ</button><button type="button" data-do="undo">Отменить</button></div><div class="ed"><div id="paint" aria-hidden="true"></div><textarea rows="1" id="code" aria-label="Код" spellcheck="false" autocapitalize="off" autocorrect="off"></textarea></div>
    <div class="row"><button id="check">Проверить</button><button id="run" class="ghost">Просто запустить</button><span id="state" class="lbl"></span></div>
    <details><summary>Свои данные для запуска</summary><textarea id="stdin" rows="3" aria-label="Данные для ввода">${esc(exIn)}</textarea></details>
    <div id="res" aria-live="polite"></div></section></div>`;
  const ta = $('#code'), paint = $('#paint'); ta.value = S.code[x.id] || '';
  const get = () => ta.value;
  const show = () => { paint.innerHTML = color(ta.value); };
  const changed = () => { show(); S.code[x.id] = ta.value; save(); };
  ta.oninput = e => {
    const q = quotes(ta.value);
    if (q !== ta.value && !e.isComposing) { const p = ta.selectionStart; ta.value = q; ta.setSelectionRange(p, p); }
    changed();
  };
  // execCommand сохраняет историю отмены; если браузер не умеет, вставляем напрямую
  const put = (text, a = ta.selectionStart, b = ta.selectionEnd) => {
    ta.focus(); ta.setSelectionRange(a, b);
    if (!document.execCommand(text ? 'insertText' : 'delete', false, text)) ta.setRangeText(text, a, b, 'end');
    changed();
  };
  const lineStart = () => ta.value.lastIndexOf('\n', ta.selectionStart - 1) + 1;
  const outdent = () => {
    const a = lineStart(), p = ta.selectionStart, n = ta.value.slice(a).match(/^ {0,4}/)[0].length;
    if (n) { put('', a, a + n); const q = Math.max(a, p - n); ta.setSelectionRange(q, q); }
  };
  const indent = () => { const a = lineStart(), p = ta.selectionStart; put('    ', a, a); ta.setSelectionRange(p + 4, p + 4); };
  ta.onkeydown = e => {
    if (e.isComposing) return;
    const p = ta.selectionStart, before = ta.value.slice(lineStart(), p), single = p === ta.selectionEnd;
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#check').click(); }
    else if (e.key === 'Enter') { e.preventDefault(); put('\n' + before.match(/^ */)[0] + (/:\s*$/.test(before) ? '    ' : '')); }
    else if (e.key === 'Tab') { e.preventDefault(); e.shiftKey ? outdent() : put('    '); }
    else if (e.key === 'Backspace' && single && /^( {4})+$/.test(before)) { e.preventDefault(); put('', p - 4, p); }
  };
  $('.keys').onmousedown = e => e.preventDefault(); // чтобы клавиатура iPad не пряталась
  app.querySelectorAll('.keys button').forEach(b => b.onclick = () => {
    const d = b.dataset.do;
    if (d === 'more') indent();
    else if (d === 'less') outdent();
    else if (d === 'undo') { ta.focus(); document.execCommand('undo'); changed(); }
    else {
      const [, l, r] = KEYS[b.dataset.k];
      put(l + ta.value.slice(ta.selectionStart, ta.selectionEnd) + r);
      const p = ta.selectionStart - r.length; ta.setSelectionRange(p, p);
    }
  });
  show();

  const state = $('#state'), res = $('#res'), check = $('#check'), run = $('#run');
  const here = () => app.contains(state);
  state.textContent = 'Python загружается…';
  boot().then(() => { if (here() && !check.disabled) state.textContent = ''; }, () => { if (here()) state.textContent = 'Python не загрузился. Проверь интернет и нажми кнопку ещё раз.'; });
  async function go(inputs, show) {
    if (!get().trim()) { res.innerHTML = '<div class="res"><p>Сначала напиши код в тёмном окошке.</p></div>'; return; }
    check.disabled = run.disabled = true; state.textContent = 'Питон думает… В первый раз это может занять до минуты.';
    try {
      const r = await python(quotes(get()), inputs);
      if (here()) { state.textContent = ''; show(r); res.scrollIntoView({ block: 'nearest' }); }
    } catch { if (here()) state.textContent = 'Python не загрузился. Проверь интернет и нажми кнопку ещё раз.'; }
    check.disabled = run.disabled = false;
  }
  run.onclick = () => go([$('#stdin').value], ([r]) => {
    res.innerHTML = `<div class="res"><h2>Результат</h2>${r.out ? `<pre>${esc(r.out)}</pre>` : r.err ? '' : '<p>Программа ничего не вывела. Нет ли забытого print?</p>'}${r.err ? errorHtml(r) : ''}</div>`;
  });
  check.onclick = () => go(x.tests.map(q => q[0]), rs => {
    const k = x.tests.findIndex((q, i) => !rs[i] || rs[i].err || norm(rs[i].out) !== norm(q[1]));
    if (k < 0) return win(x, res);
    const r = rs[k] || rs[0];
    res.innerHTML = `<div class="res"><h2>Почти! Проверка ${k + 1} из ${x.tests.length}</h2>${r.err ? errorHtml(r) : ''}
      ${x.tests[k][0] ? `<span class="lbl">Ввод</span><pre>${esc(x.tests[k][0])}</pre>` : ''}
      <div class="io"><div><span class="lbl">Нужно</span><pre>${esc(x.tests[k][1])}</pre></div><div><span class="lbl">Получилось</span><pre>${esc(r.out)}</pre></div></div></div>`;
  });
}
function win(x, res) {
  const gains = []; let note = '';
  if (!S.done[x.id]) {
    S.done[x.id] = 1; S.coins += x.p; gains.push('за задачу ' + x.p);
    if (!S.days.includes(day())) { S.days.push(day()); S.coins += DAY_BONUS; gains.push('за первую задачу дня ' + DAY_BONUS); }
    if (TASKS.filter(t => t.c === x.c).every(t => S.done[t.id])) {
      note = x.ch.note;
      if (!S.chapters[x.ch.id]) { S.chapters[x.ch.id] = 1; S.coins += CHAPTER_BONUS; gains.push('за всю главу ' + CHAPTER_BONUS); }
    }
    save(); sugar();
  }
  const nx = TASKS.slice(TASKS.findIndex(t => t.id === x.id) + 1).find(t => !S.done[t.id]) || nextTask();
  res.innerHTML = `<div class="res win"><h2>Верно!</h2><p>${gains.length ? 'Мармеладки: ' + gains.join(', ') + '.' : 'Все проверки пройдены. Мармеладки за эту задачу уже у тебя.'}</p>
    ${note ? `<div class="note">${esc(note)}${sign}</div>` : ''}<div class="row"><a class="btn" href="${nx ? '#t-' + nx.id : '#shop'}">${nx ? 'Дальше: ' + esc(nx.t) : 'К плюшкам'}</a><a class="btn ghost" href="#map">На карту</a></div></div>`;
}
function sugar() {
  for (let i = 0; i < 24; i++) {
    const d = document.createElement('i'); d.className = 'drop';
    d.style.cssText = `left:${Math.random() * 98}%;background:${C.chapters[i % C.chapters.length].color};animation-delay:${Math.random() * .6}s`;
    document.body.append(d); setTimeout(() => d.remove(), 3000);
  }
}

// ---------- плюшки ----------
function viewShop() {
  const buy = (kind, o) => `<button data-${kind}="${o.id}" ${S.coins < o.price ? 'disabled' : ''}>${S.coins < o.price ? 'Не хватает ' + (o.price - S.coins) : 'Взять за ' + o.price}</button>`;
  const notes = C.chapters.filter(ch => S.chapters[ch.id]);
  app.innerHTML = `<h1>Плюшки</h1><p>У тебя ${sweets(S.coins)}.</p>
    <div class="grid">${C.rewards.map(r => `<article class="tick"><h3>${esc(r.title)}</h3><p>${esc(r.text)}</p>${buy('buy', r)}</article>`).join('')}</div>
    <h2>Твои плюшки</h2>${S.bought.length ? S.bought.map((b, i) => `<div class="mine${b.used ? ' used' : ''}"><b>${esc(b.title)}</b>${b.used ? 'Получено' : `<button class="ghost" data-copy="${i}">Скопировать сообщение</button><button class="ghost" data-used="${i}">Уже получила</button>`}</div>`).join('') : '<p>Пока пусто. Возьми плюшку, скопируй сообщение и отправь его мне.</p>'}
    <h2 style="margin-top:40px">Наряды для питона</h2>
    <div class="grid">${HATS.map(h => `<article class="tick"><svg viewBox="-60 -54 120 98" aria-hidden="true">${head(h.id)}</svg><h3>${h.title}</h3><p></p>${S.hats.includes(h.id) ? `<button class="ghost" data-wear="${h.id}">${S.hat === h.id ? 'Снять' : 'Надеть'}</button>` : buy('hat', h)}</article>`).join('')}</div>
    ${notes.length ? `<h2>Записки</h2>${notes.map(ch => `<div class="note">${esc(ch.note)}${sign}</div>`).join('')}` : ''}
    <details><summary>Перенести прогресс на другое устройство</summary><p>Скопируй код здесь, открой сайт на другом устройстве и вставь код туда. Он заменит прогресс, который там был.</p>
    <textarea id="backup" rows="3" aria-label="Код прогресса"></textarea><div class="row"><button class="ghost" id="exp">Показать мой код</button><button class="ghost" id="imp">Загрузить код</button><span id="bmsg" class="lbl" aria-live="polite"></span></div></details>`;
  const twice = (b, fn) => b.onclick = () => { if (b.dataset.sure) fn(); else { b.dataset.sure = 1; b.textContent = 'Точно?'; } };
  const redo = () => { save(); const y = scrollY; viewShop(); scrollTo(0, y); };
  app.querySelectorAll('[data-buy]').forEach(b => twice(b, () => { const r = C.rewards.find(q => q.id === b.dataset.buy); if (S.coins < r.price) return; S.coins -= r.price; S.bought.unshift({ title: r.title, date: day() }); redo(); sugar(); }));
  app.querySelectorAll('[data-hat]').forEach(b => twice(b, () => { const h = HATS.find(q => q.id === b.dataset.hat); if (S.coins < h.price) return; S.coins -= h.price; S.hats.push(h.id); S.hat = h.id; redo(); }));
  app.querySelectorAll('[data-wear]').forEach(b => b.onclick = () => { S.hat = S.hat === b.dataset.wear ? '' : b.dataset.wear; redo(); });
  app.querySelectorAll('[data-used]').forEach(b => twice(b, () => { S.bought[b.dataset.used].used = 1; redo(); }));
  app.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
    const t = `${C.from ? C.from + ', я' : 'Я'} заработала плюшку: «${S.bought[b.dataset.copy].title}». Жду!`;
    try { await navigator.clipboard.writeText(t); b.textContent = 'Скопировано'; } catch { b.textContent = t; }
  });
  $('#exp').onclick = () => { $('#backup').value = btoa(Array.from(new TextEncoder().encode(JSON.stringify(S)), c => String.fromCharCode(c)).join('')); $('#backup').select(); $('#bmsg').textContent = 'Скопируй весь код целиком'; };
  twice($('#imp'), () => {
    try { S = clean(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob($('#backup').value.trim()), c => c.charCodeAt(0))))); redo(); }
    catch { $('#bmsg').textContent = 'Код не подошёл. Проверь, что он вставлен целиком.'; }
  });
}

function route() {
  ro?.disconnect(); ro = null;
  const h = location.hash.slice(1), x = h.startsWith('t-') && TASKS.find(q => q.id === h.slice(2));
  document.querySelectorAll('[data-nav]').forEach(a => a.dataset.nav === (h === 'shop' ? 'shop' : 'map') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  purse(); scrollTo(0, 0);
  if (x) viewTask(x); else if (h === 'shop') viewShop(); else viewMap();
}
navigator.storage?.persist?.().catch(() => { });
addEventListener('hashchange', route);
route();
}
