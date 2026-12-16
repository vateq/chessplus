// Page-side half: the board's own API is only reachable from the page's world.
(() => {
  const board = () => document.querySelector('wc-chess-board');
  const state = () => {
    const g = board()?.game;
    if (!g?.getRawLines) return null;
    const ids = g.getNodeIds();
    const s = { ply: (ids.move) + 1, line: ids.line, flipped: !!g.getOptions().flipped };
    if (ids.line !== 0) {
      const node = g.getSelectedNode(), from = g.getLine(ids.line);
      Object.assign(s, { uci: node?.from + node?.to, san: node?.san, parentLine: from?.parentId, at: from?.atMoveNode });
    }
    return s;
  };
  let playing = 0;
  const commands = {
    game() {
      const g = board()?.game;
      if (!g) return null;
      const main = g.getRawLines()[0] ?? [];
      return { startFen: main[0]?.beforeFen ?? null, sans: main.map(m => m.san), headers: { ...g.getHeaders() }, state: state() };
    },
    // The board draws Chess.com's own badges; borrow them once, out of sight
    async icons() {
      const b = board(), marks = b?.game?.markings;
      const TYPES = { brilliant: 'Brilliant', great: 'GreatFind', tricky: 'Tricky', book: 'Book', best: 'BestMove', excellent: 'Excellent', good: 'Good', inaccuracy: 'Inaccuracy', mistake: 'Mistake', miss: 'Miss', blunder: 'Blunder', forced: 'Forced' };
      const css = getComputedStyle(document.body), out = {};
      for (const kind in TYPES) out[kind] = { svg: null, color: css.getPropertyValue('--color-classification-' + kind).trim() };
      if (!marks?.addMany) return out;
      const hide = document.createElement('style');
      hide.textContent = 'wc-chess-board .effect { visibility: hidden !important; }';
      document.head.append(hide);
      const before = Object.values(marks.getAll());
      let added = [];
      const kinds = Object.keys(TYPES);
      try {
        added = marks.addMany(kinds.map((kind, i) => ({ type: 'effect', data: { square: 'abcdefgh'[i % 8] + (4 + (i >> 3)), type: TYPES[kind] } })));
        await new Promise(r => setTimeout(r, 120));
        kinds.forEach((kind, i) => {
          const svg = b.querySelector(`.effect.square-${i % 8 + 1}${4 + (i >> 3)} svg`);
          if (!svg) return;
          const copy = svg.cloneNode(true);
          copy.setAttribute('width', 18); copy.setAttribute('height', 19);
          out[kind].svg = new XMLSerializer().serializeToString(copy);
        });
      } finally {
        marks.removeMany(added);
        const lost = before.filter(m => added.includes(m.key));
        if (lost.length) marks.addMany(lost);
        hide.remove();
      }
      return out;
    },
    // Plays moves as a variation from the position after `ply` moves
    play({ ply, moves }) {
      const g = board()?.game, mine = ++playing;
      if (!g) return null;
      if (ply <= 0) { g.selectNode(0, 0); g.selectLineStart(); } else g.selectNode(0, ply - 1);
      let i = 0;
      const next = () => {
        if (mine !== playing || i >= moves.length) return;
        const u = moves[i++];
        g.move({ from: u.slice(0, 2), to: u.slice(2, 4), ...(u[4] ? { promotion: u[4] } : {}), animate: true, userGenerated: true });
        setTimeout(next, 800);
      };
      setTimeout(next, 250);
      return true;
    },
    go(ply) {
      const g = board()?.game;
      playing++;
      if (!g) return null;
      if (ply <= 0) { g.selectNode(0, 0); g.selectLineStart(); }
      else g.selectNode(0, ply - 1);
      return state();
    }
  };
  let timer, last = '';
  document.addEventListener('sp:ask', async e => {
    const { id, cmd, arg } = JSON.parse(e.detail);
    let data = null, error = null;
    try {
      if (cmd === 'watch') {
        clearInterval(timer); last = '';
        if (arg) timer = setInterval(() => {
          let s; try { s = JSON.stringify(state()); } catch { return; }
          if (s !== last) { last = s; document.dispatchEvent(new CustomEvent('sp:state', { detail: s })); }
        }, 80);
      } else data = await commands[cmd](arg);
    } catch (err) { error = String(err.message ?? err); }
    document.dispatchEvent(new CustomEvent('sp:answer', { detail: JSON.stringify({ id, data, error }) }));
  });
})();
