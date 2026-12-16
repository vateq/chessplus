import { summarise, monthsToFetch } from './stats.js';

// Chess.com asks API users to send requests one at a time.
let queue = Promise.resolve();
const cache = new Map();
const MAX_ENTRIES = 60;

function getJson(url, ttl) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.promise;
  const promise = (queue = queue.catch(() => {}).then(async () => {
    const res = await fetch(url);
    if (!res.ok) throw Object.assign(new Error('HTTP ' + res.status), { status: res.status });
    return res.json();
  }));
  promise.catch(() => cache.delete(url));
  cache.set(url, { at: Date.now(), promise });
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
  return promise;
}

// Only ratings are kept from the monthly archives; the raw files can be several MB.
const months = new Map();
async function month(url, player) {
  const key = url;
  const hit = months.get(key);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.games;
  const { games } = await getJson(url, 0);
  cache.delete(url);
  const slim = games.filter(g => g.rules === 'chess' && g.rated).map(g => ({
    at: g.end_time, tc: g.time_class,
    rating: (g.white.username.toLowerCase() === player ? g.white : g.black).rating
  })).sort((a, b) => a.at - b.at);
  months.set(key, { at: Date.now(), games: slim });
  if (months.size > 40) months.delete(months.keys().next().value);
  return slim;
}

async function player(name, tc) {
  const id = name.toLowerCase();
  if (!/^[\w-]{1,40}$/.test(id)) throw new Error('Zła nazwa gracza');
  const base = 'https://api.chess.com/pub/player/' + id;
  const stats = await getJson(base + '/stats', 60e3);
  const basic = summarise(stats, [], tc, Date.now() / 1000);
  const loadGains = async () => {
    const { archives } = await getJson(base + '/games/archives', 5 * 60e3);
    const now = Date.now() / 1000;
    let games = [];
    const { window, older } = monthsToFetch(archives, now);
    for (const url of window) games.push(...await month(url, id));
    const cutoff = now - 30 * 86400;
    // The rating 30 days ago is that of the last game before then
    for (const url of older) {
      if (games.some(g => g.tc === tc && g.at <= cutoff)) break;
      games = [...await month(url, id), ...games];
    }
    return summarise(stats, games, tc, now);
  };
  return { basic, loadGains };
}

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({
    url: 'offscreen.html', reasons: ['WORKERS'], justification: 'Stockfish analizuje zakończone partie.'
  });
}
let starting;

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const run = async () => {
    if (msg.type === 'player') {
      const p = await player(msg.name, msg.tc);
      return msg.gains ? p.loadGains() : p.basic;
    }
    if (msg.type === 'engine') {
      starting ??= ensureOffscreen().finally(() => { starting = null; });
      await starting;
      return true;
    }
  };
  if (msg.type !== 'player' && msg.type !== 'engine') return;
  run().then(data => reply({ data }), e => reply({ error: e.message, status: e.status }));
  return true;
});
