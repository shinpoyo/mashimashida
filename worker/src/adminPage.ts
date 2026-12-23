/**
 * 自分用の「遊ばれた回数」のページ（https://api.shinpoyo.com/admin/plays）
 *
 * ページそのものには数を入れない。開いた人が管理用の合言葉（ADMIN_TOKEN）を入れると、
 * ページの中から GET /v1/admin/plays を読んで表示する。合言葉は、その端末の中にだけ保存する。
 * 作品名と画像は、サイトが書き出す https://shinpoyo.com/works.json から読む（読めなければ id のまま出す）。
 *
 * 下の HTML・CSS・JS はテンプレート文字列の中に書いているので、バッククォート・「${」・バックスラッシュは使わない。
 * （String.raw は使わない。ビルドで日本語が \uXXXX に書きかえられ、そのまま文字として出てしまうため）
 */

const HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#060609" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#f5f5f7" media="(prefers-color-scheme: light)">
<title>遊ばれた回数｜shinpoyo</title>
<link rel="icon" href="data:,">
<link rel="stylesheet" href="/admin/plays.css">
<script src="/admin/plays.js" defer></script>
</head>
<body>
<main class="wrap">
  <header class="head">
    <p class="brand">shin<span>poyo</span></p>
    <h1>遊ばれた回数</h1>
    <p class="sub">自分だけが見られるページ</p>
  </header>

  <section id="login" class="card login" hidden>
    <p>shinpoyo.com の作品が、どれだけ遊ばれているかを見るページです。管理用の合言葉を入れてください。</p>
    <form id="login-form">
      <input type="text" name="username" autocomplete="username" value="shinpoyo" hidden>
      <label for="token">合言葉</label>
      <input id="token" name="password" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" required>
      <label class="check"><input id="remember" type="checkbox" checked> この端末で覚えておく</label>
      <button type="submit" class="btn">見る</button>
      <p id="login-msg" class="msg" role="alert"></p>
    </form>
  </section>

  <div id="main" hidden>
    <div class="bar">
      <div class="seg" role="group" aria-label="期間">
        <button type="button" data-days="7" aria-pressed="false">7日</button>
        <button type="button" data-days="30" aria-pressed="true">30日</button>
        <button type="button" data-days="90" aria-pressed="false">90日</button>
      </div>
      <button type="button" id="reload" class="ghost">更新</button>
    </div>

    <div class="stats">
      <div class="stat"><span class="label">遊ばれた回数</span><b id="s-plays">–</b><span id="s-delta" class="delta"></span></div>
      <div class="stat"><span class="label">遊んだ人</span><b id="s-people">–</b><span class="hint">回線ごとの目安</span></div>
      <div class="stat"><span class="label">今日</span><b id="s-today">–</b><span id="s-yesterday" class="hint"></span></div>
    </div>

    <section class="card">
      <h2>日ごとの回数</h2>
      <div id="chart" class="chart"></div>
      <div class="axis"><span id="ax-from"></span><span>今日</span></div>
      <p id="caption" class="caption" aria-live="polite"></p>
    </section>

    <section class="card">
      <h2>作品ごと <span class="hint">押すと日ごとの回数</span></h2>
      <ol id="games" class="games"></ol>
    </section>

    <footer class="foot">
      <p id="status" class="status" aria-live="polite"></p>
      <p class="note">数え方：「遊ぶ」を押したときと、作品ページに埋め込んだゲームを触ったとき。1日・1作品・1人（回線）につき1回まで。ゲームのアドレスを直接開いた人は入りません。記録は90日分です。</p>
      <button type="button" id="logout" class="link">この端末から合言葉を消す</button>
    </footer>
  </div>
  <noscript><p class="card">このページは JavaScript を使います。</p></noscript>
</main>
</body>
</html>
`;

const CSS = `:root {
  color-scheme: dark light;
  --bg: #060609;
  --panel: #101017;
  --panel-2: #191922;
  --line: #262632;
  --text: #f3f3f6;
  --muted: #9b9bab;
  --bar: rgba(243, 243, 246, 0.32);
  --accent: #ffd23f;
  --on-accent: #16130a;
  --pick: #ff4f8b;
  --up: #4ade80;
  --down: #ff8a8a;
  --grad: linear-gradient(90deg, #ffd23f, #ff9a3c 55%, #ff4f8b);
  --radius: 18px;
}
@media (prefers-color-scheme: light) {
  :root {
    --bg: #f5f5f7;
    --panel: #ffffff;
    --panel-2: #eeeef3;
    --line: #e2e2ea;
    --text: #16161c;
    --muted: #686876;
    --bar: rgba(22, 22, 28, 0.28);
    --accent: #f4b400;
    --pick: #e0306f;
    --up: #15803d;
    --down: #c2410c;
  }
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font: 15px/1.7 system-ui, -apple-system, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif;
}
[hidden] { display: none !important; }
.wrap { max-width: 760px; margin: 0 auto; padding: calc(18px + env(safe-area-inset-top)) 16px calc(32px + env(safe-area-inset-bottom)); }
.head { margin: 0 0 16px; }
.brand { margin: 0; font-size: 14px; font-weight: 800; letter-spacing: 0.02em; }
.brand span { background: var(--grad); -webkit-background-clip: text; background-clip: text; color: transparent; }
h1 { margin: 2px 0 0; font-size: 26px; line-height: 1.3; }
.sub { margin: 2px 0 0; font-size: 13px; color: var(--muted); }
h2 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 10px; font-size: 15px; }
.card { margin: 0 0 14px; padding: 16px; border-radius: var(--radius); background: var(--panel); border: 1px solid var(--line); }
.login p { margin: 0 0 12px; }
.login form { display: grid; gap: 10px; }
.login label { font-size: 14px; font-weight: 700; }
.login input[type="password"] { width: 100%; padding: 12px 14px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel-2); color: var(--text); font: inherit; font-size: 16px; }
.login .check { display: flex; align-items: center; gap: 8px; font-weight: 400; }
.check input { width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
.btn { padding: 12px 20px; border: 0; border-radius: 999px; background: var(--accent); color: var(--on-accent); font: inherit; font-weight: 800; cursor: pointer; }
.msg { min-height: 1.4em; margin: 0; font-size: 14px; color: var(--down); }
.bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 0 12px; }
.seg { display: inline-flex; padding: 3px; border-radius: 999px; background: var(--panel); border: 1px solid var(--line); }
.seg button { padding: 6px 14px; border: 0; border-radius: 999px; background: transparent; color: var(--muted); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.seg button[aria-pressed="true"] { background: var(--text); color: var(--bg); }
.ghost { padding: 6px 16px; border: 1px solid var(--line); border-radius: 999px; background: var(--panel); color: var(--text); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.ghost:disabled { opacity: 0.5; cursor: progress; }
.stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 0 0 14px; }
.stat { display: flex; flex-direction: column; min-width: 0; padding: 12px 14px; border-radius: var(--radius); background: var(--panel); border: 1px solid var(--line); }
.label { font-size: 12px; font-weight: 700; color: var(--muted); }
.stat b { font-size: 30px; line-height: 1.25; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; }
.hint, .delta { font-size: 12px; font-weight: 400; color: var(--muted); }
.delta.up { color: var(--up); }
.delta.down { color: var(--down); }
.chart { position: relative; height: 150px; padding-top: 16px; touch-action: pan-y; -webkit-user-select: none; user-select: none; }
.chart.small { height: 84px; padding-top: 14px; }
.chart svg { display: block; width: 100%; height: 100%; cursor: crosshair; }
.chart rect { fill: var(--bar); }
.chart rect.zero { fill: var(--line); }
.chart rect.today { fill: var(--accent); }
.chart rect.pick { fill: var(--pick); }
.chart .max { position: absolute; top: 0; left: 0; font-size: 11px; line-height: 1; color: var(--muted); }
.axis { display: flex; justify-content: space-between; margin-top: 4px; font-size: 11px; color: var(--muted); }
.caption { min-height: 1.7em; margin: 6px 0 0; font-size: 14px; font-variant-numeric: tabular-nums; }
.games { margin: 0; padding: 0; list-style: none; }
.games li + li { border-top: 1px solid var(--line); }
.games summary { display: grid; grid-template-columns: 20px 64px minmax(0, 1fr) auto; align-items: center; gap: 10px; padding: 10px 0; list-style: none; cursor: pointer; }
.games summary::-webkit-details-marker { display: none; }
.games .empty { padding: 8px 0; color: var(--muted); }
.rank { font-size: 12px; text-align: right; color: var(--muted); font-variant-numeric: tabular-nums; }
.thumb { width: 64px; height: 36px; overflow: hidden; border-radius: 8px; background: var(--panel-2); }
.thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.body { display: grid; gap: 5px; min-width: 0; }
.name { overflow: hidden; font-size: 14px; font-weight: 700; white-space: nowrap; text-overflow: ellipsis; }
.meter { display: block; height: 6px; overflow: hidden; border-radius: 99px; background: var(--panel-2); }
.meter i { display: block; height: 100%; border-radius: 99px; background: var(--grad); }
.count { display: grid; justify-items: end; line-height: 1.3; }
.count b { font-size: 18px; font-variant-numeric: tabular-nums; }
.detail { padding: 0 0 14px 30px; }
.links { display: flex; gap: 16px; margin: 8px 0 0; font-size: 13px; }
.links a { color: var(--text); }
.foot { margin-top: 18px; }
.status { margin: 0 0 6px; font-size: 13px; color: var(--muted); }
.note { margin: 0 0 12px; font-size: 12px; color: var(--muted); }
.link { padding: 0; border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; text-decoration: underline; cursor: pointer; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 560px) {
  /* スマホでは、いちばん大事な「遊ばれた回数」を横いっぱいに */
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .stats .stat:first-child { grid-column: 1 / -1; }
}
@media (max-width: 370px) {
  .stat { padding: 10px; }
  .stat b { font-size: 24px; }
  .seg button { padding: 6px 10px; }
}
@media (min-width: 700px) {
  h1 { font-size: 30px; }
  .chart { height: 190px; }
}
`;

const JS = `(() => {
  'use strict';

  const TOKEN_KEY = 'shinpoyo-admin.token';
  const PERIOD_KEY = 'shinpoyo-admin.period';
  const WORKS_KEY = 'shinpoyo-admin.works';
  const WORKS_URL = 'https://shinpoyo.com/works.json';
  const PERIODS = [7, 30, 90];
  const WEEK = '日月火水木金土';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const $ = (id) => document.getElementById(id);
  const st = { token: '', data: null, works: new Map(), period: 30, loadedAt: 0, busy: false };

  // ---- 端末への保存（保存できないブラウザでも、開いている間は使える） ----
  const store = {
    get(key) {
      try { return localStorage.getItem(key) || sessionStorage.getItem(key) || ''; } catch (e) { return ''; }
    },
    set(key, value, keep) {
      try { (keep ? localStorage : sessionStorage).setItem(key, value); } catch (e) { /* 保存できなくてもよい */ }
    },
    remove(key) {
      try { localStorage.removeItem(key); sessionStorage.removeItem(key); } catch (e) { /* なにもしない */ }
    },
  };

  // ---- 小道具 ----
  const num = (n) => Number(n || 0).toLocaleString('ja-JP');
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const md = (day) => Number(day.slice(5, 7)) + '/' + Number(day.slice(8, 10));
  const weekday = (day) => WEEK[new Date(day + 'T12:00:00Z').getUTCDay()];
  const safeUrl = (u) => (typeof u === 'string' && u.indexOf('https://shinpoyo.com/') === 0 ? u : '');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const key of Object.keys(attrs)) node.setAttribute(key, String(attrs[key]));
    return node;
  }
  function link(href, text) {
    const a = el('a', '', text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  }
  /** 前の期間との差（+3 など）。比べられないときは空にする */
  function setDelta(node, diff, label) {
    node.classList.remove('up', 'down');
    if (diff === null) {
      node.textContent = '';
      return;
    }
    const sign = diff > 0 ? '+' : diff < 0 ? '−' : '±';
    node.textContent = sign + num(Math.abs(diff)) + (label ? '（' + label + '）' : '');
    if (diff > 0) node.classList.add('up');
    if (diff < 0) node.classList.add('down');
  }

  // ---- 画面の切り替え ----
  function show(view) {
    $('login').hidden = view !== 'login';
    $('main').hidden = view !== 'main';
  }
  function showLogin(message) {
    show('login');
    $('login-msg').textContent = message || '';
    $('token').value = '';
    // スマホでは、勝手にキーボードを出さない
    if (matchMedia('(pointer: fine)').matches) $('token').focus();
  }
  function setStatus(text) {
    $('status').textContent = text;
  }
  function forget() {
    store.remove(TOKEN_KEY);
    st.token = '';
  }

  // ---- 数を読む ----
  async function load() {
    if (st.busy || !st.token) return;
    st.busy = true;
    $('reload').disabled = true;
    setStatus('読み込み中…');
    try {
      const res = await fetch('/v1/admin/plays', { headers: { authorization: 'Bearer ' + st.token }, cache: 'no-store' });
      if (res.status === 401) {
        forget();
        st.data = null;
        showLogin('合言葉が違います。');
        return;
      }
      if (res.status === 429) {
        if (st.data) setStatus('短い時間に何度も読み込んだため、少し待ってから「更新」を押してください。');
        else showLogin('違う合言葉が何度も続いたため、しばらく見られません。10分ほど待ってから、もう一度ためしてください。');
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      st.data = prepare(await res.json());
      st.loadedAt = Date.now();
      show('main');
      render();
    } catch (e) {
      setStatus('読み込めませんでした。電波のよいところで「更新」を押してください。');
    } finally {
      st.busy = false;
      $('reload').disabled = false;
    }
  }

  /** サーバーの答えを、表示に使いやすい形にそろえる */
  function prepare(raw) {
    const dates = Array.isArray(raw.dates) ? raw.dates.map(String) : [];
    const at = (list, i) => Number((Array.isArray(list) && list[i]) || 0);
    const games = (Array.isArray(raw.games) ? raw.games : []).map((g) => ({
      id: String(g.game),
      daily: dates.map((_, i) => at(g.daily, i)),
    }));
    return {
      dates,
      games,
      totals: dates.map((_, i) => sum(games.map((g) => g.daily[i]))),
      people: dates.map((_, i) => at(raw.people, i)),
      unique: raw.unique || {},
    };
  }

  // ---- 作品名と画像（サイトの works.json） ----
  function setWorks(list) {
    if (!Array.isArray(list)) return false;
    const map = new Map();
    for (const w of list) {
      if (!w || typeof w.id !== 'string') continue;
      map.set(w.id, {
        id: w.id,
        name: String(w.name || w.id),
        show: w.show !== false,
        page: safeUrl(w.page),
        play: safeUrl(w.play),
        image: safeUrl(w.image),
      });
    }
    st.works = map;
    return true;
  }
  async function loadWorks() {
    try { setWorks(JSON.parse(store.get(WORKS_KEY) || 'null')); } catch (e) { /* 前の一覧がなくてもよい */ }
    try {
      const res = await fetch(WORKS_URL, { cache: 'no-cache' });
      if (!res.ok) return;
      const list = await res.json();
      if (setWorks(list)) {
        store.set(WORKS_KEY, JSON.stringify(list), true);
        if (st.data) render();
      }
    } catch (e) {
      // 作品名が読めないときは、id のまま出す
    }
  }
  const nameOf = (id) => (st.works.get(id) || { name: id }).name;

  // ---- 表示 ----
  function updateSeg() {
    for (const b of document.querySelectorAll('.seg button')) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.days) === st.period));
    }
  }

  function render() {
    updateSeg();
    const d = st.data;
    if (!d || !d.dates.length) return;
    const len = d.dates.length;
    const n = Math.min(st.period, len);
    const start = len - n;
    const hasPrev = start - n >= 0;

    const plays = sum(d.totals.slice(start));
    $('s-plays').textContent = num(plays);
    setDelta($('s-delta'), hasPrev ? plays - sum(d.totals.slice(start - n, start)) : null, '前の' + n + '日より');
    const people = d.unique[String(st.period)];
    $('s-people').textContent = people === undefined ? '–' : num(people);
    $('s-today').textContent = num(d.totals[len - 1]);
    $('s-yesterday').textContent = '昨日 ' + num(d.totals[len - 2]);

    $('ax-from').textContent = md(d.dates[start]);
    drawChart($('chart'), d.totals.slice(start), d.dates.slice(start), d.people.slice(start), $('caption'));
    renderGames(start, n, hasPrev);

    const t = new Date(st.loadedAt);
    const hm = String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0');
    setStatus('更新：' + (t.getMonth() + 1) + '/' + t.getDate() + ' ' + hm);
  }

  /** 日ごとの棒グラフ。指でなぞる・マウスを重ねると、その日の数を下に出す */
  function drawChart(box, values, dates, people, caption) {
    box.textContent = '';
    const n = values.length;
    const max = Math.max(1, ...values);
    const chart = svgEl('svg', {
      viewBox: '0 0 ' + n * 10 + ' 100',
      preserveAspectRatio: 'none',
      role: 'img',
      'aria-label': '日ごとの回数のグラフ。いちばん多い日は ' + max + ' 回',
    });
    const bars = values.map((v, i) => {
      const h = v > 0 ? Math.max(4, (v / max) * 100) : 1.5;
      const bar = svgEl('rect', { x: i * 10 + 1.5, y: 100 - h, width: 7, height: h });
      if (v === 0) bar.classList.add('zero');
      if (i === n - 1) bar.classList.add('today');
      chart.appendChild(bar);
      return bar;
    });
    box.append(chart, el('span', 'max', '最大 ' + num(max)));
    const pick = (i) => {
      bars.forEach((bar, j) => bar.classList.toggle('pick', j === i && i !== n - 1));
      const day = dates[i];
      let text = md(day) + '（' + weekday(day) + '）' + (i === n - 1 ? ' 今日' : '') + '：' + num(values[i]) + ' 回';
      if (people) text += '・' + num(people[i]) + ' 人';
      caption.textContent = text;
    };
    const at = (ev) => {
      const r = chart.getBoundingClientRect();
      return Math.min(n - 1, Math.max(0, Math.floor(((ev.clientX - r.left) / r.width) * n)));
    };
    chart.addEventListener('pointerdown', (ev) => pick(at(ev)));
    chart.addEventListener('pointermove', (ev) => {
      if (ev.pointerType === 'mouse' || ev.buttons) pick(at(ev));
    });
    pick(n - 1);
  }

  function renderGames(start, n, hasPrev) {
    const d = st.data;
    const list = $('games');
    list.textContent = '';
    const played = new Map(d.games.map((g) => [g.id, g.daily]));
    const ids = new Set(d.games.map((g) => g.id));
    for (const w of st.works.values()) if (w.show) ids.add(w.id);
    const rows = [...ids].map((id) => {
      const daily = played.get(id) || d.dates.map(() => 0);
      const part = daily.slice(start);
      return { id, part, total: sum(part), prev: hasPrev ? sum(daily.slice(start - n, start)) : null };
    });
    rows.sort((a, b) => b.total - a.total || nameOf(a.id).localeCompare(nameOf(b.id), 'ja'));
    const top = Math.max(1, rows.length ? rows[0].total : 0);
    const dates = d.dates.slice(start);
    rows.forEach((row, i) => list.appendChild(gameRow(row, i + 1, top, dates)));
    if (!rows.length) list.appendChild(el('li', 'empty', 'まだ記録がありません'));
  }

  function gameRow(row, rank, top, dates) {
    const w = st.works.get(row.id);
    const li = el('li');
    const box = el('details');
    const head = el('summary');
    const thumb = el('span', 'thumb');
    if (w && w.image) {
      const img = el('img');
      img.src = w.image;
      img.alt = '';
      img.width = 64;
      img.height = 36;
      img.loading = 'lazy';
      img.decoding = 'async';
      thumb.appendChild(img);
    }
    const meter = el('span', 'meter');
    const fill = el('i');
    fill.style.width = (row.total / top) * 100 + '%';
    meter.appendChild(fill);
    const body = el('span', 'body');
    body.append(el('span', 'name', nameOf(row.id)), meter);
    const delta = el('span', 'delta');
    setDelta(delta, row.prev === null ? null : row.total - row.prev);
    const count = el('span', 'count');
    count.append(el('b', '', num(row.total)), delta);
    head.append(el('span', 'rank', String(rank)), thumb, body, count);
    box.appendChild(head);
    // 開いたときに、その作品の日ごとのグラフを描く
    box.addEventListener('toggle', () => {
      if (!box.open || box.dataset.drawn) return;
      box.dataset.drawn = '1';
      const more = el('div', 'detail');
      const chart = el('div', 'chart small');
      const caption = el('p', 'caption');
      more.append(chart, caption);
      if (w && (w.page || w.play)) {
        const links = el('p', 'links');
        if (w.page) links.appendChild(link(w.page, '紹介ページ'));
        if (w.play) links.appendChild(link(w.play, '遊ぶ'));
        more.appendChild(links);
      }
      box.appendChild(more);
      drawChart(chart, row.part, dates, null, caption);
    });
    li.appendChild(box);
    return li;
  }

  // ---- 操作 ----
  $('login-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const token = $('token').value.trim();
    if (!token) return;
    forget();
    st.token = token;
    store.set(TOKEN_KEY, token, $('remember').checked);
    $('login-msg').textContent = '';
    show('main');
    load();
  });
  $('logout').addEventListener('click', () => {
    forget();
    st.data = null;
    showLogin('この端末から合言葉を消しました。');
  });
  $('reload').addEventListener('click', () => load());
  for (const b of document.querySelectorAll('.seg button')) {
    b.addEventListener('click', () => {
      st.period = Number(b.dataset.days);
      store.set(PERIOD_KEY, String(st.period), true);
      render();
    });
  }
  // スマホで別のアプリから戻ってきたら、1 分以上たっていれば読み直す
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && st.token && Date.now() - st.loadedAt > 60 * 1000) load();
  });

  // ---- はじめ ----
  const saved = Number(store.get(PERIOD_KEY));
  if (PERIODS.indexOf(saved) >= 0) st.period = saved;
  updateSeg();
  loadWorks();
  st.token = store.get(TOKEN_KEY);
  if (st.token) {
    show('main');
    load();
  } else {
    showLogin('');
  }
})();
`;

/** ページ・CSS・JS に付ける見出し。外のスクリプトは読まず、通信は自分とサイトの works.json だけ */
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https://shinpoyo.com",
  "connect-src 'self' https://shinpoyo.com",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const FILES = new Map<string, [type: string, body: string]>([
  ['/admin/plays', ['text/html; charset=utf-8', HTML]],
  ['/admin/plays.css', ['text/css; charset=utf-8', CSS]],
  ['/admin/plays.js', ['text/javascript; charset=utf-8', JS]],
]);

/** 打ちまちがえやすい住所は、ページへ案内する */
const ALIASES = new Set(['/admin', '/admin/', '/admin/plays/']);

/** 自分用のページのファイル。/admin/ の下でほかの住所なら null */
export function adminPage(url: URL): Response | null {
  const { pathname } = url;
  if (!ALIASES.has(pathname) && !FILES.has(pathname)) return null;
  // 合言葉を入れるページなので、暗号化なしの http では開かせない（手元の開発 wrangler dev だけは http のまま）
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol === 'http:' && !local) {
    return new Response(null, { status: 301, headers: { location: `https://${url.host}${ALIASES.has(pathname) ? '/admin/plays' : pathname}` } });
  }
  if (ALIASES.has(pathname)) return new Response(null, { status: 301, headers: { location: '/admin/plays' } });
  const [type, body] = FILES.get(pathname)!;
  return new Response(body, {
    headers: {
      'content-type': type,
      // no-transform：Cloudflare が計測のスクリプト（Web Analytics）をページに差し込まないようにする
      // （差し込まれても CSP でことわるので動かないが、コンソールにエラーが出るため）
      'cache-control': 'no-cache, no-transform',
      'content-security-policy': CSP,
      'strict-transport-security': 'max-age=31536000',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
    },
  });
}
