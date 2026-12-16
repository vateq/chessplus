const DAY = 86400;

/** Archives covering the last 30 days, and up to three before them (newest first). */
export function monthsToFetch(archives, now) {
  const d = new Date((now - 30 * DAY) * 1000);
  const first = d.getUTCFullYear() * 12 + d.getUTCMonth();
  const index = url => { const [y, m] = url.split('/').slice(-2).map(Number); return y * 12 + m - 1; };
  return {
    window: archives.filter(u => index(u) >= first),
    older: archives.filter(u => index(u) < first).slice(-3).reverse()
  };
}

const total = r => (r ? r.win + r.loss + r.draw : 0);

export function summarise(stats, games, tc, now) {
  const s = stats['chess_' + tc];
  const own = games.filter(g => g.tc === tc);
  const current = s?.last?.rating ?? own.at(-1)?.rating ?? null;
  const gain = days => {
    if (current == null || !own.length) return null;
    const cutoff = now - days * DAY;
    const recent = own.filter(g => g.at > cutoff);
    if (!recent.length) return { change: 0, games: 0 };
    const before = own.filter(g => g.at <= cutoff).at(-1);
    // With no earlier game the first one in the window is the baseline
    return { change: current - (before ?? recent[0]).rating, games: recent.length };
  };
  return {
    current, peak: s?.best?.rating ?? null, peakDate: s?.best?.date ?? null,
    record: s?.record ? { win: s.record.win, loss: s.record.loss, draw: s.record.draw } : null,
    games: total(s?.record),
    allGames: Object.entries(stats).filter(([k]) => k.startsWith('chess')).reduce((n, [, v]) => n + total(v?.record), 0),
    week: gain(7), month: gain(30)
  };
}
