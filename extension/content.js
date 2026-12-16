(async () => {
  const settings = await chrome.storage.sync.get(SP_DEFAULTS);
  const $ = (s, root = document) => root.querySelector(s);
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) k in n ? (n[k] = v) : n.setAttribute(k, v);
    n.append(...kids.filter(k => k != null));
    return n;
  };
  const svg = (tag, attrs) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };
  const num = n => n.toLocaleString('pl-PL');

  // ---------- Page board (bridge.js) ----------
  const waiting = new Map();
  let askId = 0;
  document.addEventListener('sp:answer', e => {
    const { id, data, error } = JSON.parse(e.detail);
    const w = waiting.get(id);
    if (!w) return;
    waiting.delete(id);
    if (error) w.reject(new Error(error)); else w.resolve(data);
  });
  const ask = (cmd, arg) => new Promise((resolve, reject) => {
    const id = ++askId;
    waiting.set(id, { resolve, reject });
    setTimeout(() => waiting.delete(id) && reject(new Error('Szachownica nie odpowiada.')), 3000);
    document.dispatchEvent(new CustomEvent('sp:ask', { detail: JSON.stringify({ id, cmd, arg }) }));
  });

  // ---------- Our own layer ----------
  const host = el('div');
  const root = host.attachShadow({ mode: 'open' });
  root.append(el('link', { rel: 'stylesheet', href: chrome.runtime.getURL('panel.css') }));
  document.documentElement.append(host);
  // Chess.com's own badges and colours, read from the page's board; our drawings are the fallback
  const native = {};
  async function loadIcons() {
    if (Object.keys(native).length) return;
    const found = await ask('icons').catch(() => ({}));
    for (const [kind, { svg: markup, color }] of Object.entries(found ?? {})) {
      if (!SP_KINDS[kind]) continue;
      if (markup) native[kind] = 'data:image/svg+xml,' + encodeURIComponent(markup);
      if (/^#[\da-f]{6}$/i.test(color)) SP_KINDS[kind].color = color;
    }
  }
  const icon = kind => {
    if (native[kind]) return el('img', { className: 'badge', src: native[kind], alt: '' });
    const i = svg('svg', { class: 'badge', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    i.innerHTML = `<circle cx="12" cy="12" r="12" fill="${SP_KINDS[kind].color}"/>${SP_KINDS[kind].glyph}`;
    return i;
  };

  // Control icons copied from the page's own buttons; a plain character when one is not there
  const glyphs = {};
  const GLYPHS = { start: 'arrow-chevron-start', left: 'arrow-chevron-left', right: 'arrow-chevron-right', end: 'arrow-chevron-end', cross: 'mark-cross', star: 'circle-fill-star' };
  function collectGlyphs() {
    for (const name in GLYPHS) {
      if (glyphs[name]) continue;
      const paths = [...document.querySelectorAll(`svg[data-glyph="${GLYPHS[name]}"] path`)].map(n => n.getAttribute('d'));
      if (paths.length) glyphs[name] = paths[0];
    }
  }
  const glyph = (name, text) => {
    collectGlyphs();
    if (!glyphs[name]) return text;
    const i = svg('svg', { class: 'glyph', viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    i.append(svg('path', { d: glyphs[name], fill: 'currentColor' }));
    return i;
  };

  // ---------- Which game is this ----------
  const gameRef = () => {
    const m = location.pathname.match(/\/(?:analysis\/)?game\/(?:(live|daily)\/)?(\d+)/);
    return m ? { type: m[1] || 'live', id: m[2], key: (m[1] || 'live') + ':' + m[2] } : null;
  };
  // A review is offered only once the server itself says the game is over.
  const finished = new Set();
  let checkedAt = 0;
  async function isFinished(ref) {
    if (finished.has(ref.key)) return true;
    if (Date.now() - checkedAt < 4000) return false;
    checkedAt = Date.now();
    try {
      const { game } = await (await fetch(`/callback/${ref.type}/game/${ref.id}`)).json();
      if (game?.isFinished === true) finished.add(ref.key);
    } catch { /* tried again on a later tick */ }
    return finished.has(ref.key);
  }

  // ---------- Players ----------
  const classOf = control => {
    if (!control) return null;
    if (control.includes('/')) return 'daily';
    const [base, inc = 0] = control.split('+').map(Number);
    const t = base + 40 * inc;
    return t < 180 ? 'bullet' : t < 600 ? 'blitz' : 'rapid';
  };
  const players = new Map();
  const playerKey = s => s.name.toLowerCase() + '|' + s.tc;
  let headerClass = null, headerFor = '';

  function load(seat) {
    const old = players.get(playerKey(seat));
    if (old && Date.now() - old.at < 3 * 60e3) return;
    const entry = { at: Date.now(), data: old?.data ?? null, error: null };
    players.set(playerKey(seat), entry);
    const get = async gains => {
      const r = await chrome.runtime.sendMessage({ type: 'player', name: seat.name, tc: seat.tc, gains });
      if (r?.error) throw Object.assign(new Error(r.error), { status: r.status });
      if (gains || !entry.data) entry.data = { ...r.data, full: gains };
      schedule();
    };
    get(false).then(() => get(true)).catch(e => {
      entry.error = e.status === 404 ? 'Brak publicznych statystyk.' : 'Nie udało się pobrać statystyk.';
      if (e.status !== 404) entry.at = Date.now() - 2.5 * 60e3;
      schedule();
    });
  }

  async function seats() {
    const out = [];
    for (const side of ['top', 'bottom']) {
      const box = $('#board-layout-player-' + side);
      const name = box && $('[data-test-element="user-tagline-username"]', box)?.textContent.trim();
      // Before the game loads the page shows stand-ins named "Opponent" and "Player", without a flag
      if (!name || !/^[\w-]+$/.test(name) || !$('[data-user-block-part="flag"]', box)) continue;
      let tc = $('[rating-type]', box)?.getAttribute('rating-type');
      if (!['bullet', 'blitz', 'rapid', 'daily'].includes(tc)) {
        if (headerFor !== location.pathname) {
          headerClass = classOf((await ask('game').catch(() => null))?.headers?.TimeControl);
          headerFor = headerClass ? location.pathname : '';
        }
        tc = headerClass;
      }
      if (tc) out.push({ box, name, tc });
    }
    return out;
  }

  // Chess.com measures this block and hides parts that do not fit, so nothing is inserted
  // into it: the peak is an attribute that theme.css prints after the rating.
  function showPeak(seat) {
    const peak = settings.peak && players.get(playerKey(seat))?.data?.peak;
    for (const n of seat.box.querySelectorAll('.rating-score-rating, [data-user-block-part="rating"]')) {
      if (!peak) n.removeAttribute('data-sp-peak');
      else if (n.dataset.spPeak !== `[${peak}]`) n.dataset.spPeak = `[${peak}]`;
    }
  }

  // Tiles in the player's own bar, between the name and the clock; the last ones drop out when it is narrow
  const TC = { bullet: 'Bullet', blitz: 'Blitz', rapid: 'Rapid', daily: 'Dzienne' };
  const item = (label, value, title) => el('span', { className: 'sp-item', title }, el('span', { className: 'sp-label' }, label), value);
  function gain(days, g, settled) {
    const sign = g?.change > 0 ? '+' : g?.change < 0 ? '−' : '';
    const value = el('b', { className: g?.change > 0 ? 'sp-up' : g?.change < 0 ? 'sp-down' : '' }, g ? sign + Math.abs(g.change) : settled ? '–' : '…');
    return item(days + ' dni', value, g ? `Zmiana elo z ${days} dni, partii: ${num(g.games)}` : 'Zmiana elo');
  }
  function showStats(seat) {
    const { data: d, error } = players.get(playerKey(seat)) ?? {};
    const old = $('.sp-bar', seat.box), tag = $('.player-tagline', seat.box), frame = $('.player-component', seat.box);
    frame?.toggleAttribute('data-sp-box', settings.panel);
    if (!settings.panel || !tag || !frame || (!d && !error)) { old?.remove(); return; }
    const bar = el('div', { className: 'sp-bar' });
    if (!d) bar.append(el('div', { className: 'sp-error' }, error));
    else {
      const settled = d.full || !!error, rec = d.record;
      bar.append(el('div', {}, gain(7, d.week, settled), gain(30, d.month, settled),
        item(TC[seat.tc], el('b', {}, num(d.games)), 'Partie w tym tempie'),
        item('Wszystkie', el('b', {}, num(d.allGames)), 'Wszystkie partie'),
        rec && d.games ? item('Wygrane', el('b', {}, Math.round(100 * rec.win / d.games) + '%'), `Wygrane ${num(rec.win)}, remisy ${num(rec.draw)}, porażki ${num(rec.loss)}`) : null));
    }
    // Fills the gap between the name (or captured pieces) and the clock
    const right = tag.getBoundingClientRect().right, left = frame.getBoundingClientRect().left;
    const used = Math.max(...[...tag.querySelectorAll('.cc-user-block-component > *, .player-game-over-component > *, .captured-pieces-cpiece')].map(n => n.getBoundingClientRect().right), 0);
    const from = Math.max(used - left + 14, 225), width = right - left - from - 8;
    if (width < 90) { old?.remove(); return; }
    bar.style.left = from + 'px';
    bar.style.width = width + 'px';
    if (old?.outerHTML === bar.outerHTML) return;
    if (old) old.replaceWith(bar); else frame.append(bar);
  }

  // The name block changes size between a finished game and its moves: refit at once
  const refit = new ResizeObserver(() => seatsNow.forEach(showStats));
  const refitted = new WeakSet();
  let seatsNow = [];
  function watchSize(found) {
    seatsNow = found;
    for (const { box } of found) for (const n of box.querySelectorAll('.cc-user-block-component, .player-game-over-component, wc-captured-pieces, .player-component'))
      if (!refitted.has(n)) { refitted.add(n); refit.observe(n); }
  }

  // ---------- Review button outside the end-of-game window ----------
  const pill = el('button', { className: 'card pill', hidden: true, onclick: () => launch() }, 'Darmowy przegląd');
  root.append(pill);
  addEventListener('resize', () => { fitReview(); for (const b of document.querySelectorAll('wc-chess-board')) fitToSquares(b, ...b.querySelectorAll(':scope > .sp-overlay, :scope > .sp-names')); });
  // First spot where the button covers no control, clock or board
  const SPOTS = [(w, h) => [innerWidth - w - 16, innerHeight - h - 16], (w, h) => [(innerWidth - w) / 2, innerHeight - h - 8],
    (w, h) => [8, innerHeight * .45], (w, h) => [8, innerHeight * .6], (w, h) => [(innerWidth - w) / 2, 4], (w, h) => [8, innerHeight - h - 8]];
  const BUSY = 'a, button, input, [role="button"], .clock-component, .player-component, wc-chess-board, dialog';
  function placePill() {
    if (pill.hidden) return;
    const { width: w, height: h } = pill.getBoundingClientRect();
    const free = ([x, y]) => {
      for (let i = 0; i <= 6; i++) for (let j = 0; j <= 2; j++)
        if (document.elementsFromPoint(x + 1 + (w - 2) * i / 6, y + 1 + (h - 2) * j / 2).some(n => n.closest(BUSY))) return false;
      return true;
    };
    const spots = SPOTS.map(f => f(w, h).map(Math.round));
    const [x, y] = spots.find(free) ?? spots[0];
    pill.style.left = x + 'px';
    pill.style.top = y + 'px';
  }

  // ---------- Review ----------
  let review = null;

  async function remember(key, value) {
    const { reviews = [] } = await chrome.storage.local.get('reviews');
    const next = [...reviews.filter(r => r !== key), key];
    const drop = next.splice(0, Math.max(0, next.length - 30));
    await chrome.storage.local.set({ [key]: value, reviews: next });
    if (drop.length) await chrome.storage.local.remove(drop);
  }

  function fitReview() {
    if (!review) return;
    drawEvalBar();
    const r = $('#board-layout-sidebar')?.getBoundingClientRect();
    const top = Math.max(8, r?.top ?? 8);
    Object.assign(review.box.style, r && r.width >= 260 && r.height >= 320
      ? { left: r.left + 'px', right: 'auto', top: top + 'px', width: r.width + 'px', height: Math.min(r.height, innerHeight - top - 8) + 'px' }
      : { left: 'auto', right: '8px', top: '8px', width: 'min(340px, calc(100vw - 16px))', height: 'calc(100vh - 16px)' });
  }

  function closeReview() {
    if (!review) return;
    review.port?.disconnect();
    review.box.remove();
    review.evalBar?.remove();
    review = null;
    document.querySelectorAll('.sp-overlay').forEach(n => n.remove());
    document.querySelectorAll('[data-sp-marked]').forEach(n => n.removeAttribute('data-sp-marked'));
    ask('watch', false).catch(() => {});
    schedule();
  }

  async function openReview(ref) {
    closeReview();
    const fill = el('i');
    const note = el('p', { className: 'note' }, 'Stockfish liczy na Twoim komputerze.');
    const main = el('div', { className: 'scroll' }, el('div', { className: 'wait' }, el('b', {}, 'Analizuję partię'),
      el('div', { className: 'bar' }, fill), note));
    const box = el('section', { className: 'card review', ariaLabel: 'Darmowy przegląd' },
      el('header', {}, el('b', {}, glyph('star', icon('best')), 'Przegląd partii'), el('button', { className: 'icon', ariaLabel: 'Zamknij przegląd', onclick: closeReview }, glyph('cross', '✕'))), main);
    root.append(box);
    const mine = review = { ref, box, main, ply: 0 };
    fitReview(); schedule();
    const fail = text => {
      if (review === mine) main.replaceChildren(el('div', { className: 'wait' }, el('b', {}, 'Nie udało się'), el('p', { className: 'note' }, text)));
    };
    try {
      const game = mine.game = await ask('game');
      await loadIcons();
      if (review !== mine) return;
      if (!game?.sans.length) return fail('Na szachownicy nie ma ruchów tej partii.');
      const key = `review8:${ref.key}:${settings.quality}`;
      const old = (await chrome.storage.local.get(key))[key];
      if (review !== mine) return;
      if (old?.sans.join() === game.sans.join()) return showResult(mine, old.result);
      const started = await chrome.runtime.sendMessage({ type: 'engine' });
      if (started?.error) return fail(started.error);
      if (review !== mine) return;
      const begun = Date.now();
      const port = mine.port = chrome.runtime.connect({ name: 'review' });
      port.onMessage.addListener(m => {
        if (review !== mine) return;
        if (m.progress) {
          fill.style.width = m.progress * 100 + '%';
          const left = (Date.now() - begun) * (1 / m.progress - 1) / 1000;
          if (m.progress > 0.1 && left > 5) note.textContent = left > 90 ? `Zostało około ${Math.round(left / 60)} min.` : `Zostało około ${Math.ceil(left / 10) * 10} s.`;
        }
        if (m.error) { mine.failed = true; fail(m.error); }
        if (m.result) { remember(key, { sans: game.sans, result: m.result }); showResult(mine, m.result); }
      });
      port.onDisconnect.addListener(() => {
        if (!mine.result && !mine.failed) fail('Silnik przestał odpowiadać. Otwórz przegląd jeszcze raz.');
      });
      port.postMessage({ startFen: game.startFen, sans: game.sans, quality: settings.quality,
        bookPlies: bookPlies(game.headers.ECOUrl), ratings: { white: +game.headers.WhiteElo, black: +game.headers.BlackElo } });
    } catch (e) { fail(e.message); }
  }

  // Chess.com's opening link ends with the last book move, e.g. "...-4...Bb4-5.Bg2"
  function bookPlies(url) {
    const m = [...(url ?? '').matchAll(/-(\d+)(\.{3}|\.)[^-]+/g)].at(-1);
    return m ? (m[1] - 1) * 2 + (m[2] === '...' ? 2 : 1) : 0;
  }

  const evalText = e => e.type === 'mate'
    ? (e.value ? 'M' + Math.abs(e.value) : 'Mat')
    : (e.value >= 0 ? '+' : '−') + (Math.abs(e.value) / 100).toFixed(1).replace('.', ',');
  const hasBetter = m => m.best && m.best.uci !== m.uci && !['book', 'forced'].includes(m.kind);

  function drawGraph(r, moves, go) {
    const x = i => moves.length < 2 ? 0 : i / (moves.length - 1) * 100, y = m => 100 - m.winWhite * 100;
    const graph = svg('svg', { class: 'graph', viewBox: '0 0 100 100', preserveAspectRatio: 'none', role: 'img', 'aria-label': 'Wykres oceny partii' });
    const fixed = { 'vector-effect': 'non-scaling-stroke' };
    graph.append(svg('path', { fill: '#fff', d: `M0 100 ${moves.map((m, i) => `L${x(i).toFixed(2)} ${y(m).toFixed(2)}`).join(' ')} L100 100Z` }),
      svg('path', { d: 'M0 50H100', stroke: '#9b9b9b', 'stroke-width': 1, ...fixed }));
    moves.forEach((m, i) => {
      if (['brilliant', 'great', 'tricky', 'mistake', 'miss', 'blunder'].includes(m.kind))
        graph.append(svg('path', { d: `M${x(i)} ${y(m)}h.001`, stroke: SP_KINDS[m.kind].color, 'stroke-width': 8, 'stroke-linecap': 'round', ...fixed }));
    });
    r.cursor = svg('path', { stroke: '#81b64c', 'stroke-width': 2, ...fixed });
    r.x = x;
    graph.append(r.cursor);
    graph.onclick = e => { const b = graph.getBoundingClientRect(); go(Math.round((e.clientX - b.x) / b.width * (moves.length - 1)) + 1); };
    return graph;
  }

  // The page's own "New 10 min" button, when it has one
  function newGame() {
    const own = [...document.querySelectorAll('#board-layout-sidebar button, #board-layout-sidebar a')].find(b => /^(new|nowa|nowe)\b.*\d/i.test(b.textContent.trim()));
    return own && el('button', { className: 'fresh', onclick: () => { closeReview(); own.click(); } }, own.textContent.trim());
  }

  const picture = name => {
    for (const side of ['top', 'bottom']) {
      const box = $('#board-layout-player-' + side);
      if (box && $('[data-test-element="user-tagline-username"]', box)?.textContent.trim() === name) return $('.player-avatar img', box)?.src;
    }
  };

  function drawTotals({ moves, accuracy, phases, gameRating, tactics, strategy }, h) {
    const count = (kind, white) => moves.filter(m => m.kind === kind && m.white === white).length;
    const pct = v => v == null ? '–' : v.toFixed(1);
    const row = (cls, label, a, mid, b, title = '') => el('tr', { className: cls, title }, el('th', { scope: 'row' }, label), el('td', {}, a), el('td', { className: 'mid' }, mid), el('td', {}, b));
    const box = (v, white) => el('span', { className: 'box' + (white ? ' white' : '') }, v);
    const face = (name, won) => { const src = picture(name); return src ? el('img', { src, alt: '', className: won ? 'won' : '' }) : '–'; };
    const grade = v => v == null ? '–' : icon(v >= 95 ? 'best' : v >= 88 ? 'excellent' : v >= 75 ? 'good' : v >= 62 ? 'inaccuracy' : v >= 48 ? 'mistake' : 'blunder');
    const graded = (label, v, cls = 'phase', title) => row(cls, label, grade(v.white), '', grade(v.black), title);
    const PHASE = { opening: 'Debiut', middlegame: 'Gra środkowa', endgame: 'Końcówka' };
    // Folded, the table keeps the labels people look for first
    const MAIN = ['brilliant', 'great', 'best', 'mistake', 'miss', 'blunder'];
    const kinds = Object.keys(SP_KINDS).filter(k => k !== 'forced').map(k => {
      const tr = row('kind' + (MAIN.includes(k) ? '' : ' extra'), SP_KINDS[k].label, String(count(k, true)), icon(k), String(count(k, false)));
      tr.style.setProperty('--kind', SP_KINDS[k].color);
      return tr;
    });
    const wide = node => el('tr', {}, el('td', { colSpan: 4 }, node));
    const fold = el('button', { className: 'fold', ariaLabel: 'Zwiń lub rozwiń oceny', ariaExpanded: 'true', onclick: () => {
      const shut = fold.ariaExpanded === 'true';
      fold.ariaExpanded = String(!shut);
      kinds.forEach(k => { if (k.classList.contains('extra')) k.hidden = shut; });
    } }, glyph('left', '‹'));
    const full = phases.slice(1).map(p => graded(PHASE[p.name], p));
    full.forEach(n => { n.hidden = true; });
    const more = el('button', { className: 'more', onclick: () => { full.forEach(n => { n.hidden = !n.hidden; }); more.textContent = full[0].hidden ? 'Zobacz pełne statystyki' : 'Zwiń statystyki'; } }, 'Zobacz pełne statystyki');
    return el('table', {}, el('thead', {}, el('tr', {}, el('td'), el('th', { title: h.White ?? '' }, h.White || 'Białe'), el('td', { className: 'mid' }), el('th', { title: h.Black ?? '' }, h.Black || 'Czarne'))),
      el('tbody', {}, row('faces', 'Gracze', face(h.White, h.Result === '1-0'), '', face(h.Black, h.Result === '0-1')),
        row('acc', 'Dokładność', box(pct(accuracy.white), true), '', box(pct(accuracy.black))), ...kinds, wide(fold),
        row('rank', 'Ranking na podstawie partii', box(String(gameRating.white ?? '–'), true), '', box(String(gameRating.black ?? '–')), 'Szacunek wtyczki na podstawie dokładności'),
        wide(el('h3', {}, 'Zaawansowane statystyki')),
        graded('Debiut', phases[0]), graded('Kombinacje', tactics, 'phase', 'Pozycje z biciem, szachem albo jednym dobrym ruchem'), graded('Strategia', strategy, 'phase', 'Spokojne pozycje'),
        ...full, wide(more)));
  }

  function verdict(moves, h) {
    const first = moves.findIndex(m => m.kind === 'brilliant');
    if (first >= 0) return first < 24 ? 'Wow! Genialny ruch już na początku partii! Zobaczmy go razem.' : `Wow! W tej partii padł genialny ruch: ${moves[first].san}!`;
    return story(moves, h);
  }
  function story(moves, h) {
    const side = h.Result === '1-0' ? 1 : h.Result === '0-1' ? -1 : 0;
    const edge = moves.map(m => (m.winWhite - .5) * 2);
    if (!side) return Math.max(...edge.map(Math.abs)) > .6 ? 'Remis, choć ktoś miał tu już wygraną w ręku.' : 'Równa partia zakończona remisem.';
    const name = side > 0 ? 'Białe' : 'Czarne';
    if (Math.max(...edge.map(e => -side * e)) > .6) return name + ' odwróciły przegraną partię.';
    const lead = edge.findIndex(e => side * e > .5);
    if (lead < 0) return name + ' wygrały, choć na szachownicy było blisko równowagi.';
    return edge.slice(lead).every(e => side * e > .1) ? name + ' wypracowały przewagę i jej nie oddały.' : name + ' wygrały po wymianie ciosów.';
  }

  function showResult(r, result) {
    r.result = result;
    const { moves } = result;
    const go = ply => { r.retry = 0; r.shown = null; return ask('go', Math.max(0, Math.min(moves.length, ply))).catch(() => {}); };
    const play = (ply, list) => { r.retry = 0; r.shown = ply; ask('play', { ply: ply - 1, moves: list }).catch(() => {}); };
    const KEY = ['brilliant', 'great', 'tricky', 'mistake', 'miss', 'blunder'];
    const keyAfter = ply => moves.findIndex((m, i) => i >= ply && KEY.includes(m.kind)) + 1;
    r.actions = el('div', { className: 'actions' });
    // Buttons that fit the move on the board; `drawActions` runs on every change of position
    r.drawActions = (m, ply) => {
      const b = (text, onclick, cls = '') => el('button', { className: cls, onclick }, text);
      const list = r.retry && r.solved ? [b('Wróć do partii', () => go(r.retry), 'next')] : r.retry
        ? [b('Podpowiedź', () => { r.hint = true; paint(r.state); }), b('Rozwiązanie', () => play(r.retry, [moves[r.retry - 1].best.uci])), b('Wróć', () => go(r.retry))]
        : m ? [...(hasBetter(m) ? [b('Najlepszy', () => play(ply, [m.best.uci])), b('Pokaż ruchy', () => play(ply, m.lineUci)),
            ...(['inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.kind) ? [b('Ponów', () => { go(ply - 1); r.retry = ply; r.hint = false; })] : [])] : [])]
        : r.state?.line ? [b('Wróć do partii', () => go(r.shown ?? r.ply))] : [];
      if (!r.retry && !r.state?.line) list.push(b(r.ply >= moves.length ? 'Podsumowanie' : 'Dalej', () => r.ply >= moves.length ? open(false) : go(r.ply + 1), 'next'));
      r.actions.replaceChildren(...list);
    };
    const face = () => { const i = svg('svg', { class: 'pawn', viewBox: '0 0 80 80', 'aria-hidden': 'true' }); i.innerHTML = SP_COACH; return i; };
    r.say = el('div', { className: 'bubble' });
    const talk = el('div', { className: 'coach say' }, face(), r.say);
    r.buttons = moves.map((m, i) => el('button', { className: 'move', title: SP_KINDS[m.kind].label, onclick: () => go(i + 1) }, icon(m.kind), m.san));
    const list = el('div', { className: 'moves' });
    let n = Number(r.game.startFen.split(' ')[5]) || 1;
    moves.forEach((m, i) => {
      if (m.white || !i) list.append(el('span', {}, n + '.'));
      if (!m.white && !i) list.append(el('span', {}, '…'));
      list.append(r.buttons[i]);
      if (!m.white) n++;
    });
    const graph = drawGraph(r, moves, ply => { open(true); go(ply); });
    const coach = el('div', { className: 'coach' }, face(), el('p', { className: 'bubble' }, verdict(moves, r.game.headers)));
    const opening = result.opening ? el('p', { className: 'opening' }, 'Debiut: ' + result.opening) : null;
    const summary = el('div', { className: 'scroll summary' }, coach, drawTotals(result, r.game.headers), opening);
    const details = el('div', { className: 'scroll' }, list);
    const step = (text, label, to) => el('button', { ariaLabel: label, onclick: () => go(to()) }, text);
    const begin = el('div', { className: 'begin' }, el('button', { className: 'go', onclick: () => { open(true); go(1); } }, 'Rozpocznij przegląd'));
    const again = newGame();
    if (again) begin.prepend(again);
    const nav = el('nav', {}, step(glyph('start', '«'), 'Początek', () => 0), step(glyph('left', '‹'), 'Poprzedni ruch', () => r.ply - 1), step(glyph('star', '★'), 'Następny kluczowy moment', () => keyAfter(r.ply) || keyAfter(0) || r.ply),
      step(glyph('right', '›'), 'Następny ruch', () => r.ply + 1), step(glyph('end', '»'), 'Koniec', () => moves.length));
    const back = el('button', { className: 'icon', ariaLabel: 'Wróć do podsumowania', onclick: () => open(false) }, glyph('left', '‹'));
    function open(moving) {
      r.moving = moving;
      summary.hidden = begin.hidden = moving;
      details.hidden = nav.hidden = back.hidden = !moving;
      talk.hidden = r.actions.hidden = !moving;
      if (!moving) r.retry = 0;
      if (moving) nav.before(graph); else coach.after(graph);
      if (r.state) paint(r.state);
    }
    $('header', r.box).prepend(back);
    r.main.replaceWith(summary, talk, r.actions, details);
    r.box.append(begin, nav);
    open(false);
    ask('watch', true).catch(() => {});
  }

  document.addEventListener('sp:state', e => {
    const s = JSON.parse(e.detail);
    if (!review?.result || !s) return;
    review.state = s;
    paint(s);
  });
  function paint(s) {
    const onMain = s.line === 0, m = onMain ? review.result.moves[s.ply - 1] : null;
    if (onMain && !review.retry) review.ply = s.ply;
    // Retrying: the board stands one move earlier until the player tries something
    if (review.retry && onMain && s.ply !== review.retry - 1 && s.ply !== review.lastPly) review.retry = 0;
    review.lastPly = s.ply;
    const retry = review.retry;
    review.buttons.forEach((b, i) => b.setAttribute('aria-current', String(!!m && i === s.ply - 1)));
    review.cursor.setAttribute('d', m && review.moving ? `M${review.x(s.ply - 1)} 0V100` : '');
    if (retry) drawRetry(s, onMain); else drawSay(m, onMain);
    review.drawActions(m, s.ply);
    drawBoard(review.moving && !retry ? m : null, s.flipped);
    if (retry && review.hint && onMain) drawHint(review.result.moves[retry - 1].best.uci.slice(0, 2), s.flipped);
    drawEvalBar();
    // Only the list scrolls; scrollIntoView could move the page as well
    const b = m && review.buttons[s.ply - 1], box = b?.closest('.scroll');
    if (b && review.moving) {
      const top = b.getBoundingClientRect().top - box.getBoundingClientRect().top;
      if (top < 0 || top > box.clientHeight - 40) box.scrollTop += top - box.clientHeight / 2;
    }
  }

  function drawRetry(s, onMain) {
    const m = review.result.moves[review.retry - 1], b = (...k) => el('b', {}, ...k);
    review.solved = !onMain && s.parentLine === 0 && s.ply === 1 && [m.best.uci, ...m.fine].some(u => u.slice(0, 4) === s.uci);
    const found = !onMain && s.parentLine === 0 && s.ply === 1;
    if (onMain) review.say.replaceChildren(icon(m.kind), el('p', {}, b('Znajdź lepszy ruch'), ` niż ${m.san}. Grają ${m.white ? 'białe' : 'czarne'}.`));
    else if (!found) return;
    else if (s.uci === m.best.uci.slice(0, 4)) review.say.replaceChildren(icon('best'), el('p', {}, b(s.san), ' to najlepszy ruch. Brawo!'));
    else if (m.fine.some(u => u.slice(0, 4) === s.uci)) review.say.replaceChildren(icon('excellent'), el('p', {}, b(s.san), ' też jest bardzo dobry!'));
    else {
      const ply = review.retry;
      review.say.replaceChildren(el('p', {}, b(s.san), ' to nie to. ', el('button', { className: 'again', onclick: () => ask('go', ply - 1).catch(() => {}) }, 'Spróbuj jeszcze raz')));
    }
  }

  function drawHint(square, flipped) {
    const board = $('wc-chess-board'), f = square.charCodeAt(0) - 97, k = +square[1] - 1;
    const o = svg('svg', { class: 'sp-overlay', viewBox: '0 0 8 8', 'aria-hidden': 'true' });
    o.append(svg('rect', { x: (flipped ? 7 - f : f) + .04, y: (flipped ? k : 7 - k) + .04, width: .92, height: .92, rx: .08, fill: 'none', stroke: '#81b64c', 'stroke-width': .08 }));
    if (board) { board.append(o); fitToSquares(board, o); }
  }

  // Evaluation bar left of the board, where the page leaves room and has none of its own
  function drawEvalBar() {
    const r = review;
    if (!r?.result) return;
    r.evalBar ??= root.appendChild(el('div', { className: 'evalbar', ariaHidden: 'true' }, el('i'), el('span')));
    const board = $('wc-chess-board'), box = board?.getBoundingClientRect(), m = r.result.moves[r.ply - 1];
    const taken = box && [...document.querySelectorAll('.evaluation-bar-bar, wc-evaluation-bar, .evaluation-bar-fill, [class*="evaluation-bar"]')].some(n => n.offsetHeight > 100 && n.offsetWidth > 5 && getComputedStyle(n).visibility !== 'hidden');
    r.evalBar.hidden = !r.moving || !box || box.left < 34 || taken;
    if (r.evalBar.hidden) return;
    const white = m ? m.winWhite : .5, flipped = !!r.state?.flipped, e = m?.evaluation;
    Object.assign(r.evalBar.style, { left: box.left - 30 + 'px', top: box.top + 'px', height: box.height + 'px' });
    r.evalBar.classList.toggle('flipped', flipped);
    r.evalBar.firstChild.style.height = white * 100 + '%';
    r.evalBar.lastChild.textContent = e ? evalText(e).replace(/^[+−]/, '') : '';
    r.evalBar.classList.toggle('black', white < .5);
  }

  function drawSay(m, onMain) {
    if (!m) {
      review.say.replaceChildren(el('p', { className: 'note' }, onMain ? 'Pozycja początkowa. Idź dalej strzałkami.' : review.shown ? 'Tak było lepiej: ' + review.result.moves[review.shown - 1].line.join(' ') : 'To wariant spoza partii.'));
      return;
    }
    const e = m.evaluation;
    const black = e.type === 'mate' && !e.value ? !m.white : e.value < 0;
    review.say.replaceChildren(icon(m.kind),
      el('p', {}, el('b', {}, m.san), ' ' + SP_KINDS[m.kind].text + '.',
        hasBetter(m) ? el('div', { className: 'sub' }, 'Najlepiej: ' + m.line.slice(0, 4).join(' ')) : null),
      el('span', { className: 'eval' + (black ? ' black' : '') }, evalText(e)));
  }

  function drawBoard(m, flipped) {
    const board = $('wc-chess-board');
    document.querySelectorAll('.sp-overlay').forEach(n => n.remove());
    document.querySelectorAll('[data-sp-marked]').forEach(n => n.removeAttribute('data-sp-marked'));
    if (!board || !m) return;
    const at = sq => { const f = sq.charCodeAt(0) - 97, k = +sq[1] - 1; return flipped ? [7 - f, k] : [f, 7 - k]; };
    const layer = cls => svg('svg', { class: 'sp-overlay ' + cls, viewBox: '0 0 8 8', 'aria-hidden': 'true' });
    const o = layer(''), under = layer('sp-under');
    const { color, glyph } = SP_KINDS[m.kind], to = at(m.uci.slice(2, 4));
    for (const [x, y] of [at(m.uci.slice(0, 2)), to]) under.append(svg('rect', { x, y, width: 1, height: 1, fill: color, opacity: .5 }));
    if (hasBetter(m)) {
      const [a, b] = [m.best.uci.slice(0, 2), m.best.uci.slice(2, 4)].map(q => at(q).map(v => v + .5));
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
      const ex = b[0] - ux * .34, ey = b[1] - uy * .34;
      o.append(svg('path', { d: `M${a[0] + ux * .3} ${a[1] + uy * .3}L${ex} ${ey}`, stroke: '#81b64c', 'stroke-width': .17, opacity: .85 }),
        svg('path', { d: `M${b[0]} ${b[1]}L${ex - uy * .24} ${ey + ux * .24}L${ex + uy * .24} ${ey - ux * .24}Z`, fill: '#81b64c', opacity: .85 }));
    }
    const cx = Math.min(7.76, to[0] + .93), cy = Math.max(.24, to[1] + .07);
    if (native[m.kind]) {
      // Scaled down from full size: an image under one unit wide is not painted
      const g = svg('g', { transform: `translate(${cx - .24} ${cy - .24}) scale(${.48 / 18})` });
      g.append(svg('image', { href: native[m.kind], width: 18, height: 19 }));
      o.append(g);
    }
    else {
    const mark = svg('g', { transform: `translate(${cx - .22} ${cy - .22}) scale(${.44 / 24})` });
    mark.innerHTML = `<circle cx="12" cy="13" r="12.500" fill="#0005"/><circle cx="12" cy="12" r="12" fill="${color}"/>${glyph}`;
    o.append(mark);
    }
    board.prepend(under);
    board.toggleAttribute('data-sp-marked', true); // hides the page's own highlight of the same move
    fitToSquares(board, o, under);
    board.append(o);
  }

  // With a frame or outside coordinates the board element is larger than its squares,
  // so their place is read from the pieces; the median ignores one being moved.
  function fitToSquares(board, ...layers) {
    const b = board.getBoundingClientRect(), flipped = board.classList.contains('flipped'), xs = [], ys = [], sizes = [];
    for (const p of board.querySelectorAll('.piece')) {
      const at = p.className.match(/square-(\d)(\d)/), q = p.getBoundingClientRect();
      if (!at || !q.width || p.classList.contains('dragging')) continue;
      const f = flipped ? 8 - at[1] : at[1] - 1, k = flipped ? at[2] - 1 : 8 - at[2];
      sizes.push(q.width); xs.push(q.left - b.left - f * q.width); ys.push(q.top - b.top - k * q.width);
    }
    const mid = a => a.sort((x, y) => x - y)[a.length >> 1];
    const size = sizes.length ? mid(sizes) * 8 : b.width, x = sizes.length ? mid(xs) : 0, y = sizes.length ? mid(ys) : 0;
    const css = { left: x - board.clientLeft + 'px', top: y - board.clientTop + 'px', width: size + 'px', height: size + 'px' };
    for (const layer of layers) for (const k in css) if (layer.style[k] !== css[k]) layer.style[k] = css[k];
    return { left: b.left + x, top: b.top + y, size };
  }

  // ---------- Square names ----------
  // Drawn for both sides of the board; theme.css shows the one that fits, so flipping is instant
  function squareNames() {
    const all = svg('svg', { class: 'sp-names', viewBox: '0 0 800 800', 'aria-hidden': 'true' });
    for (const side of ['white-side', 'black-side']) {
      const g = svg('g', { class: side });
      for (let i = 0; i < 64; i++) {
        const x = i % 8, y = i >> 3, file = side === 'white-side' ? x : 7 - x, rank = side === 'white-side' ? 8 - y : y + 1;
        const t = svg('text', { x: x * 100 + 50, y: y * 100 + 66, class: (x + y) % 2 ? 'on-dark' : 'on-light' });
        t.textContent = 'ABCDEFGH'[file] + rank;
        g.append(t);
      }
      all.append(g);
    }
    return all;
  }
  function showNames() {
    for (const board of document.querySelectorAll('wc-chess-board')) {
      const old = $(':scope > .sp-names', board), wanted = settings.squares && board.clientWidth >= 280;
      if (!wanted) { old?.remove(); continue; }
      if (old) { fitToSquares(board, old); continue; }
      const names = squareNames();
      board.prepend(names);
      fitToSquares(board, names);
    }
  }

  // ---------- Keep up with the page ----------
  const launch = () => { const ref = gameRef(); if (ref && finished.has(ref.key)) openReview(ref); };

  // Halves each big "Game Review" button of the page and puts ours in the other half.
  // The page's button stays where it is; only its parent becomes a two-column grid.
  const REVIEW = /^(game review|przegląd partii)$/i;
  function unsplit() {
    document.querySelectorAll('.sp-yellow').forEach(n => n.remove());
    document.querySelectorAll('.sp-split').forEach(n => n.classList.remove('sp-split'));
    document.querySelectorAll('.sp-half').forEach(n => n.classList.remove('sp-half'));
  }
  function splitReviewButtons() {
    let shown = 0;
    for (const b of document.querySelectorAll('.game-over-modal-shell-buttons a, .game-over-modal-shell-buttons button, #board-layout-sidebar a, #board-layout-sidebar button')) {
      if (b.classList.contains('sp-yellow') || b.offsetHeight < 34) continue;
      if (!b.classList.contains('sp-half')) {
        if (b.offsetWidth < 150 || !(REVIEW.test((b.ariaLabel || b.textContent).trim()) || /[?&]tab=review\b|\/review\b/.test(b.getAttribute('href') ?? ''))) continue;
        b.classList.add('sp-half');
      }
      const parent = b.parentElement;
      parent.classList.add('sp-split');
      if (!b.nextElementSibling?.classList.contains('sp-yellow')) b.after(el('button', { type: 'button', className: 'sp-yellow', onclick: e => {
        e.preventDefault(); e.stopPropagation();
        $('.game-over-modal-header-close')?.click();
        launch();
      } }, 'Darmowy przegląd'));
      shown++;
    }
    for (const y of document.querySelectorAll('.sp-yellow')) if (!y.previousElementSibling?.classList.contains('sp-half')) y.remove();
    return shown;
  }

  async function tick() {
    showNames();
    for (const b of document.querySelectorAll('wc-chess-board')) { const l = b.querySelectorAll(':scope > .sp-overlay'); if (l.length) fitToSquares(b, ...l); }
    collectGlyphs();
    const ref = gameRef();
    if (review && review.ref.key !== ref?.key) closeReview();
    const found = settings.peak || settings.panel ? await seats() : [];
    found.forEach(load);
    for (const seat of found) { showPeak(seat); showStats(seat); }
    watchSize(found);
    if (!settings.panel) {
      document.querySelectorAll('.sp-bar').forEach(n => n.remove());
      document.querySelectorAll('[data-sp-box]').forEach(n => n.removeAttribute('data-sp-box'));
    }
    if (!settings.peak) document.querySelectorAll('[data-sp-peak]').forEach(n => n.removeAttribute('data-sp-peak'));

    const canReview = !!(settings.review && ref && await isFinished(ref));
    if (review && !canReview) closeReview();

    const ours = canReview ? splitReviewButtons() : 0;
    if (!canReview) unsplit();
    pill.hidden = !canReview || !!review || !$('wc-chess-board') || ours > 0;
    placePill();
    fitReview();
  }

  let queued = false, running = false;
  function schedule() {
    if (queued) return;
    queued = true;
    setTimeout(async () => {
      queued = false;
      if (running) { schedule(); return; }
      running = true;
      try { await tick(); } catch (e) { console.debug('[Szachy Plus]', e); } finally { running = false; }
    }, 200);
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    for (const k in changes) settings[k] = changes[k].newValue ?? SP_DEFAULTS[k];
    schedule();
  });
  // A timer rather than a MutationObserver: the page changes its clocks many times a second.
  setInterval(schedule, 1000);
  schedule();
})();
