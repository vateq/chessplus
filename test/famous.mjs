// Manual check, not part of `npm test`: node test/famous.mjs <stockfish.js>
import { spawn } from 'node:child_process';
import { Chess } from 'chess.js';
import { prepare, report } from '../extension/vendor/reporter.js';
import { parseInfo } from '../extension/uci.js';
const START = new Chess().fen();
const games = {
  'Morphy, Opera': 'e4 e5 Nf3 d6 d4 Bg4 dxe5 Bxf3 Qxf3 dxe5 Bc4 Nf6 Qb3 Qe7 Nc3 c6 Bg5 b5 Nxb5 cxb5 Bxb5+ Nbd7 O-O-O Rd8 Rxd7 Rxd7 Rd1 Qe6 Bxd7+ Nxd7 Qb8+ Nxb8 Rd8#',
  'Byrne-Fischer': 'Nf3 Nf6 c4 g6 Nc3 Bg7 d4 O-O Bf4 d5 Qb3 dxc4 Qxc4 c6 e4 Nbd7 Rd1 Nb6 Qc5 Bg4 Bg5 Na4 Qa3 Nxc3 bxc3 Nxe4 Bxe7 Qb6 Bc4 Nxc3 Bc5 Rfe8+ Kf1 Be6 Bxb6 Bxc4+ Kg1 Ne2+ Kf1 Nxd4+ Kg1 Ne2+ Kf1 Nc3+ Kg1 axb6 Qb4 Ra4 Qxb6 Nxd1',
  'Blackburne-Shilling': 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#',
  'Legal': 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#'
};
const depth = Number(process.argv[4]) || 16;
if (process.argv[3]) { // a Chess.com monthly archive URL instead of the classics
  for (const k in games) delete games[k];
  const { games: list } = await (await fetch(process.argv[3])).json();
  for (const g of list.filter(g => g.rules === 'chess' && g.time_class !== 'daily').slice(-14)) {
    const c = new Chess(); c.loadPgn(g.pgn); if (c.history().length > 20) games[g.url] = c.history().join(' ');
  }
}
const sf = spawn(process.execPath, [process.argv[2]]);
let buf = '', on = () => {};
sf.stdout.on('data', d => { buf += d; const l = buf.split('\n'); buf = l.pop(); l.forEach(x => on(x.trim())); });
const run = (cmds, end, f) => new Promise(r => { on = l => { f?.(l); if (l.startsWith(end)) r(); }; cmds.forEach(c => sf.stdin.write(c + '\n')); });
await run(['uci'], 'uciok'); await run(['setoption name MultiPV value 2', 'isready'], 'readyok');
for (const [name, text] of Object.entries(games)) {
  const sans = text.split(' '), { positions, uci } = prepare(START, sans), searches = [];
  for (const [i, p] of positions.entries()) {
    if (p.final) { searches.push({ lines: [], history: [] }); continue; }
    const by = new Map();
    await run([`position fen ${START} moves ${uci.slice(0, i).join(' ')}`, 'go depth ' + depth], 'bestmove', l => {
      const x = parseInfo(l, p.fen.split(' ')[1] === 'w'); if (!x) return;
      if (!by.has(x.depth)) by.set(x.depth, []); by.get(x.depth)[x.index - 1] = x;
    });
    const ds = [...by.keys()], w = Math.max(...ds.map(d => by.get(d).filter(Boolean).length));
    searches.push({ lines: by.get(ds.filter(d => by.get(d).filter(Boolean).length === w).at(-1)), history: ds.map(d => ({ depth: d, move: by.get(d)[0]?.pv[0], first: by.get(d)[0], second: by.get(d)[1] })) });
  }
  const r = report(START, sans, searches, { white: 1500, black: 1500 });
  console.log(`${name}  ${r.accuracy.white.toFixed(0)}/${r.accuracy.black.toFixed(0)}`);
  console.log('  ' + r.moves.map((m, i) => (m.white ? i / 2 + 1 + '.' : '') + m.san + ({ brilliant: '(GENIALNY)', great: '(ŚWIETNY)', tricky: '(PODCHWYTLIWY)', miss: '(pudło)', blunder: '(wtopa)', mistake: '(błąd)' }[m.kind] || '')).join(' '));
}
sf.stdin.write('quit\n'); sf.kill();
