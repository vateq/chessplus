// Names follow Chess.com's Polish review; the glyphs are drawn here (24x24 box).
const word = (t, size = 15) => `<text x="12" y="${12 + size * .36}" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="900" font-size="${size}" fill="#fff">${t}</text>`;
const shape = d => `<path d="${d}" fill="#fff"/>`;
const stroke = d => `<path d="${d}" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
globalThis.SP_KINDS = {
  brilliant:  { label: 'Genialny',      color: '#26c2a3', glyph: word('!!'), text: 'to genialny ruch' },
  great:      { label: 'Wspaniały',     color: '#749bbf', glyph: word('!', 17), text: 'to wspaniały ruch' },
  tricky:     { label: 'Podchwytliwy',  color: '#8b6cf0', glyph: word('!?'), text: 'jest podchwytliwy' },
  book:       { label: 'Książkowy',     color: '#d5a47d', glyph: shape('M11.300 8.200C9.500 6.900 7.300 6.600 5.500 7v9.700c2-.4 4-.1 5.800 1.100zM12.700 8.200c1.800-1.300 4-1.600 5.800-1.200v9.700c-2-.4-4-.1-5.800 1.100z'), text: 'to ruch z teorii' },
  best:       { label: 'Najlepszy',     color: '#81b64c', glyph: shape('M12 4.800l2.100 4.700 5.100.5-3.900 3.400 1.200 5L12 15.800l-4.500 2.600 1.200-5L4.800 10l5.100-.5z'), text: 'to najlepszy ruch' },
  excellent:  { label: 'Bardzo dobry',  color: '#81b64c', glyph: shape('M6 11h2.600v7H6zM9.800 11l2.700-5.700c1.500 0 2 1.200 1.700 2.600L13.800 10h3.500c1 0 1.600.9 1.400 1.800l-1 4.700c-.2.900-.9 1.500-1.800 1.500H9.800z'), text: 'to bardzo dobry ruch' },
  good:       { label: 'Dobry',         color: '#95b776', glyph: stroke('M7 12.500l3.500 3.500L17 8.700'), text: 'to dobry ruch' },
  inaccuracy: { label: 'Niedokładność', color: '#f7c631', glyph: word('?!'), text: 'to niedokładność' },
  mistake:    { label: 'Błąd',          color: '#ffa459', glyph: word('?', 17), text: 'to błąd' },
  miss:       { label: 'Przeoczenie',   color: '#ff7769', glyph: stroke('M8 8l8 8M16 8l-8 8'), text: 'to przeoczenie: rywal się pomylił, a szansa przepadła' },
  blunder:    { label: 'Poważny błąd',    color: '#fa412d', glyph: word('??'), text: 'to poważny błąd' },
  forced:     { label: 'Wymuszony',     color: '#96af8b', glyph: stroke('M6.500 12h10M13 8l4 4-4 4'), text: 'to jedyny możliwy ruch' }
};

// Our own drawing of a coach
globalThis.SP_COACH = '<path d="M8 80c1-15 13-20 32-20s31 5 32 20z" fill="#3f6a73"/><path d="M30 60l10 11 10-11-4-9H34z" fill="#fff"/><path d="M33 46h14v13l-7 7-7-7z" fill="#d79f77"/><path d="M22 28c0-14 8-20 18-20s18 6 18 20c0 18-8 29-18 29S22 46 22 28z" fill="#e8b48c"/><path d="M22 34c2 5 5 6 9 5 5-2 13-2 18 0 4 1 7 0 9-5 0 16-8 26-18 26S22 50 22 34z" fill="#6b4128"/><path d="M34 46c3 3 9 3 12 0-2-3-10-3-12 0z" fill="#fff"/><path d="M20 30C17 12 27 4 41 4c13 0 21 9 19 26-2-7-5-11-9-13-8 3-18 3-25 0-3 3-5 7-6 13z" fill="#6b4128"/><g fill="#fff8" stroke="#3a2a20" stroke-width="1.600"><rect x="25" y="26" width="13" height="9" rx="4"/><rect x="42" y="26" width="13" height="9" rx="4"/><path d="M38 29h4" fill="none"/></g><circle cx="32" cy="30.500" r="1.700" fill="#2b2019"/><circle cx="48" cy="30.500" r="1.700" fill="#2b2019"/>';
