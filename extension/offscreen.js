import { prepare, report } from './vendor/reporter.js';
import { parseInfo } from './uci.js';

const LITE = 'vendor/stockfish-18-lite-single.js';
const MODES = {
  fast: { engine: LITE, depth: 12, share: 2 },
  standard: { engine: LITE, depth: 16, share: 2 },
  deep: { engine: LITE, depth: 20, share: 2 }
};

class Engine {
  constructor(mode) {
    this.mode = mode;
    this.worker = new Worker(mode.engine);
    this.listeners = new Set();
    this.worker.onmessage = e => { for (const line of String(e.data).split('\n')) for (const f of this.listeners) f(line.trim()); };
  }
  send(cmd) { this.worker.postMessage(cmd); }
  until(match, onLine) {
    return new Promise((resolve, reject) => {
      this.worker.onerror = e => reject(new Error(e.message || 'Silnik się wywalił'));
      const f = line => { onLine?.(line); if (match(line)) { this.listeners.delete(f); resolve(); } };
      this.listeners.add(f);
    });
  }
  async init() {
    const ok = this.until(l => l === 'uciok'); this.send('uci'); await ok;
    this.send('setoption name Hash value ' + (this.mode.hash ?? 32));
    this.send('setoption name MultiPV value 2');
    const ready = this.until(l => l === 'readyok'); this.send('isready'); await ready;
  }
  async search(startFen, moves, whiteToMove) {
    const byDepth = new Map();
    const done = this.until(l => l.startsWith('bestmove'), l => {
      const info = parseInfo(l, whiteToMove);
      if (!info) return;
      if (!byDepth.has(info.depth)) byDepth.set(info.depth, []);
      byDepth.get(info.depth)[info.index - 1] = info;
    });
    // A clean memory per position: the same game always gets the same labels,
    // whichever engine happens to take which position
    this.send('ucinewgame');
    this.send(`position fen ${startFen}${moves.length ? ' moves ' + moves.join(' ') : ''}`);
    this.send('go depth ' + this.mode.depth + (this.mode.time ? ' movetime ' + this.mode.time : ''));
    await done;
    const depths = [...byDepth.keys()].sort((a, b) => a - b);
    const width = Math.max(...depths.map(d => byDepth.get(d).filter(Boolean).length));
    const full = depths.filter(d => byDepth.get(d).filter(Boolean).length === width);
    return {
      lines: byDepth.get(full.at(-1)).filter(Boolean),
      history: depths.filter(d => byDepth.get(d)[0]).map(d => {
        const [a, b] = byDepth.get(d), score = l => l && { type: l.type, value: l.value };
        return { depth: d, move: a.pv[0], first: score(a), second: score(b) };
      })
    };
  }
}

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'review') return;
  let engines = [], stopped = false;
  const stop = () => { stopped = true; engines.forEach(e => e.worker.terminate()); engines = []; };
  const post = m => { if (!stopped) port.postMessage(m); };
  port.onDisconnect.addListener(stop);
  port.onMessage.addListener(async ({ startFen, sans, quality, ratings, bookPlies }) => {
    try {
      const { positions, uci } = prepare(startFen, sans);
      const searches = positions.map(() => ({ lines: [], history: [] }));
      const todo = positions.map((p, i) => i).filter(i => !positions[i].final);
      const mode = MODES[quality] ?? MODES.standard;
      const count = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 2) / mode.share), todo.length));
      engines = Array.from({ length: count }, () => new Engine(mode));
      const total = todo.length;
      let done = 0;
      await Promise.all(engines.map(async e => {
        await e.init();
        while (todo.length && !stopped) {
          const i = todo.shift();
          searches[i] = await e.search(startFen, uci.slice(0, i), positions[i].fen.split(' ')[1] === 'w');
          post({ progress: ++done / total });
        }
      }));
      post({ result: report(startFen, sans, searches, ratings, bookPlies) });
    } catch (e) { post({ error: e.message }); }
    engines.forEach(e => e.worker.terminate()); engines = [];
  });
});
