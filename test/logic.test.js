import test from 'node:test'; import assert from 'node:assert/strict';
import { summarise, monthsToFetch } from '../extension/stats.js';
import { parseInfo } from '../extension/uci.js';
import { prepare, report } from '../extension/vendor/reporter.js';
const now = Date.UTC(2026, 11, 15) / 1000, day = 86400;
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
test('gain is measured from the last game before the window', () => {
  const games = [[40, 1000], [20, 1050], [8, 1100], [2, 1080]].map(([d, rating]) => ({ at: now - d * day, tc: 'blitz', rating }));
  const s = summarise({ chess_blitz: { last: { rating: 1090 }, best: { rating: 1200 }, record: { win: 5, loss: 3, draw: 2 } }, chess_rapid: { record: { win: 1, loss: 0, draw: 0 } }, fide: 0 }, games, 'blitz', now);
  assert.deepEqual([s.week, s.month], [{ change: -10, games: 1 }, { change: 90, games: 3 }]);
  assert.deepEqual([s.peak, s.games, s.allGames], [1200, 10, 11]);
});
test('no games in a window means no change', () => {
  const s = summarise({ chess_blitz: { last: { rating: 1000 } } }, [{ at: now - 50 * day, tc: 'blitz', rating: 1000 }], 'blitz', now);
  assert.deepEqual(s.week, { change: 0, games: 0 });
});
test('month selection crosses a year', () => {
  const a = ['2025/10', '2025/12', '2026/01'].map(m => 'x/' + m);
  assert.deepEqual(monthsToFetch(a, Date.UTC(2026, 0, 5) / 1000), { window: ['x/2025/12', 'x/2026/01'], older: ['x/2025/10'] });
});
test('scores are turned to White\'s side', () => {
  const l = 'info depth 9 seldepth 12 multipv 2 score cp 31 nodes 1 nps 1 hashfull 0 tbhits 0 time 1 pv e7e5 g1f3';
  assert.deepEqual(parseInfo(l, false), { depth: 9, index: 2, type: 'centipawn', value: -31, pv: ['e7e5', 'g1f3'] });
  assert.equal(parseInfo(l.replace('cp 31', 'cp 31 lowerbound'), true), null);
});
test('a mate is best for the winner and the move before it a blunder', () => {
  const sans = ['f3', 'e5', 'g4', 'Qh4#'];
  const cp = (v, a, b) => ({ history: [], lines: [{ index: 1, depth: 10, type: 'centipawn', value: v, pv: [a] }, { index: 2, depth: 10, type: 'centipawn', value: v, pv: [b] }] });
  const r = report(START, sans, [cp(30, 'e2e4', 'd2d4'), cp(-60, 'e7e5', 'd7d5'), cp(-70, 'b1c3', 'e2e4'),
    { history: [], lines: [{ index: 1, depth: 10, type: 'mate', value: -1, pv: ['d8h4'] }, { index: 2, depth: 10, type: 'centipawn', value: -80, pv: ['d7d5'] }] }, { lines: [], history: [] }]);
  assert.equal(prepare(START, sans).positions[4].final.type, 'mate');
  assert.equal(r.moves[2].kind, 'blunder'); assert.equal(r.moves[3].kind, 'best');
});
test('labels stay close to a real Chess.com review', async () => {
  // Read off Chess.com's own review of game 189744544520; indexes are plies from 0
  const { readFile } = await import('node:fs/promises');
  const { sans, se } = JSON.parse(await readFile(new URL('./reference.json', import.meta.url)));
  const r = report(START, sans, se, { white: 2853, black: 3442 }, 7);
  assert.equal(r.moves[71].kind, 'brilliant');
  for (const i of [30, 51, 61, 65]) assert.equal(r.moves[i].kind, 'great', sans[i]);
  for (const i of [44, 49, 54, 68, 70]) assert.equal(r.moves[i].kind, 'mistake', sans[i]);
  assert.ok(Math.abs(r.accuracy.white - 81) < 4 && Math.abs(r.accuracy.black - 91) < 4, JSON.stringify(r.accuracy));
});
test('sacrifices are brilliant, trades are not', async () => {
  const line = (pv, value, index = 1) => ({ index, depth: 12, type: 'centipawn', value, pv });
  // Legal's 5.Nxe5: the queen is left hanging because taking it runs into mate
  const sans = ['e4', 'e5', 'Nf3', 'd6', 'Bc4', 'Bg4', 'Nc3', 'g6', 'Nxe5'];
  const { uci } = prepare(START, sans);
  const searches = [...uci, null].map(u => ({ lines: [line([u ?? 'd6e5'], 250), line(['a2a3'], 20, 2)], history: [] }));
  assert.equal(report(START, sans, searches).moves.at(-1).kind, 'brilliant');
  const trade = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Bxc6'];
  const t = prepare(START, trade).uci;
  const s2 = [...t, null].map(u => ({ lines: [line([u ?? 'd7c6'], 30), line(['a2a3'], 0, 2)], history: [] }));
  assert.notEqual(report(START, trade, s2).moves.at(-1).kind, 'brilliant');
});
test('a rook offered for stalemate is brilliant', async () => {
  const line = (pv, value, index = 1) => ({ index, depth: 12, type: 'centipawn', value, pv });
  const fen = '1k6/4R3/1N6/5P2/6P1/R6P/7K/6r1 b - - 14 42';
  const searches = [{ lines: [line(['g1g2'], 0), line(['g1h1'], 1057, 2)], history: [] }, { lines: [line(['h2h1'], 0), line(['h2g2'], 0, 2)], history: [] }];
  assert.equal(report(fen, ['Rg2+'], searches, { white: 925, black: 912 }).moves[0].kind, 'brilliant');
});
test('trading down in a won position is not brilliant', async () => {
  const line = (pv, value, index = 1) => ({ index, depth: 12, type: 'centipawn', value, pv });
  const fen = '3N4/3R3p/8/8/P7/7P/1P1p1kP1/3K1n2 w - - 1 36';
  const searches = [{ lines: [line(['d7d2'], 690), line(['d8f7'], 687, 2)], history: [] }, { lines: [line(['f1d2'], 711), line(['f2e3'], 712, 2)], history: [] }];
  assert.notEqual(report(fen, ['Rxd2+'], searches, { white: 612, black: 593 }).moves[0].kind, 'brilliant');
});
test('great needs a gap that holds over several depths', async () => {
  const fen = '2rr2k1/1q3bbp/p4pp1/1pB1p3/1PP5/P6P/3NQPP1/2R1R1K1 b - - 2 26';
  const s = (value, pv, index) => ({ index, depth: 16, type: 'centipawn', value, pv: [pv] });
  const run = gaps => {
    const history = gaps.map((g, i) => ({ depth: 10 + i, move: 'f6f5', first: s(-50, 'f6f5', 1), second: s(-50 + g, 'h7h6', 2) }));
    return report(fen, ['f5'], [{ lines: [s(-50, 'f6f5', 1), s(0, 'h7h6', 2)], history }, { lines: [s(-50, 'c4b5', 1)], history: [] }], { white: 2850, black: 2850 }).moves[0].kind;
  };
  assert.equal(run([40, 40, 45, 50, 50, 45, 50]), 'great');
  assert.equal(run([5, 10, 5, 10, 5, 10, 50]), 'best');
});
test('material lost to a fork anyway is no sacrifice', async () => {
  const s = (value, pv, index) => ({ index, depth: 16, type: 'centipawn', value, pv: [pv] });
  const fen = 'r3k2r/ppN2ppp/5n2/3qp3/6b1/8/PP3PPP/R1B2RK1 b kq - 0 12';
  assert.notEqual(report(fen, ['Kf8'], [{ lines: [s(-510, 'e8f8', 1), s(-300, 'e8d8', 2)], history: [] }, { lines: [s(-510, 'c7d5', 1)], history: [] }], { white: 900, black: 900 }).moves[0].kind, 'brilliant');
});
