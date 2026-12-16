/** Parse a UCI info line into a White-side score. Bound-only scores are ignored. */
export function parseInfo(line, whiteToMove) {
  if (!line.startsWith('info ') || / (lower|upper)bound/.test(line)) return null;
  const m = line.match(/ depth (\d+) .*? multipv (\d+) .*?score (cp|mate) (-?\d+) .*? pv (.+)$/);
  if (!m) return null;
  const value = Number(m[4]) * (whiteToMove ? 1 : -1);
  return { depth: +m[1], index: +m[2], type: m[3] === 'cp' ? 'centipawn' : 'mate', value, pv: m[5].trim().split(/\s+/) };
}
