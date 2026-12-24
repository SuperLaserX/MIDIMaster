// Small icons inside our own texts, beside the word they belong to: "Press {up} UP" shows an up arrow before
// "UP". The text is complete without the icon, so the icon is hidden from screen readers and a tooltip (plain
// text) shows a plain symbol in its place: plainIcons('Press {up} UP') is "Press ↑ UP".
//
// Markup: {name} directly before the word; names below. Anything else in braces stays as typed.
// Only for texts written in the app (unitSetup lines, notes, shortNote): rich() builds elements and text nodes,
// never HTML, so a text can never become markup; texts from a unit or a file are not passed through it at all,
// which keeps their braces as they came. Rules for writers: intdocs/UI_TEXT_GUIDE.md, "Icons".

const SVG_NS = 'http://www.w3.org/2000/svg';

// name -> [path (16 x 16 box), filled?, plain symbol for tooltips ('' = none: the word says it)]
export const INLINE_ICONS = {
  up: ['M8 13V3M3.5 7.5 8 3l4.5 4.5', false, '↑'],
  down: ['M8 3v10M3.5 8.5 8 13l4.5-4.5', false, '↓'],
  left: ['M13 8H3M7.5 3.5 3 8l4.5 4.5', false, '←'],
  right: ['M3 8h10M8.5 3.5 13 8l-4.5 4.5', false, '→'],
  plus: ['M8 3v10M3 8h10', false, '+'],
  minus: ['M3 8h10', false, '−'],
  play: ['M4.5 2.8v10.4L13 8z', true, '▶'],
  stop: ['M3.5 3.5h9v9h-9z', true, '■'],
  record: ['M8 3a5 5 0 1 0 0 10A5 5 0 0 0 8 3z', true, '●'],
  pause: ['M4 3h3v10H4zM9 3h3v10H9z', true, ''],
  power: ['M8 2v6M4.6 4.2a5 5 0 1 0 6.8 0', false, ''],
  enter: ['M13 3v5.5H4M7 5.5 4 8.5l3 3', false, '↵'],
  turn: ['M13 8a5 5 0 1 1-1.6-3.7M13 2.2v2.6h-2.6', false, '↻'],
};

const TOKEN = new RegExp(`\\{(${Object.keys(INLINE_ICONS).join('|')})\\}`, 'g');

/** True when a text holds icon markup. */
export const hasIcons = (text) => typeof text === 'string' && text.search(TOKEN) >= 0;

/** The icon element for a name (decorative: hidden from screen readers), or null for an unknown name. */
export function inlineIcon(name) {
  const def = INLINE_ICONS[name];
  if (!def || typeof document === 'undefined') return null;
  const [d, filled] = def;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', d);
  if (filled) path.setAttribute('fill', 'currentColor');
  else { path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '1.8'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round'); }
  svg.appendChild(path);
  const span = document.createElement('span');
  span.className = `ii ii-${name}`;
  span.setAttribute('aria-hidden', 'true');
  span.appendChild(svg);
  return span;
}

/**
 * A text of ours as what an element takes: the text itself when it has no markup, otherwise a list of text
 * and elements. Each icon and the word after it are kept on one line; the text content is the text without
 * the markup ("Press {up} UP" reads "Press UP").
 */
export function rich(text) {
  if (text === null || text === undefined || text === false) return null;
  const t = String(text);
  if (!hasIcons(t) || typeof document === 'undefined') return t;
  const out = [];
  let last = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(t); m; m = TOKEN.exec(t)) {
    let before = t.slice(last, m.index);
    let end = m.index + m[0].length;
    // the word the icon belongs to: after it (one space between), or the one before it at the end of a text
    const word = /^ ?([^\s{]+)/.exec(t.slice(end));
    const pair = document.createElement('span');
    pair.className = 'ii-word';
    if (word) {
      pair.append(inlineIcon(m[1]), word[1]);
      end += word[0].length;
    } else {
      const prev = /(\S+) ?$/.exec(before);
      const ic = inlineIcon(m[1]);
      ic.className += ' ii-after';
      if (prev) { before = before.slice(0, prev.index); pair.append(prev[1], ic); } else pair.append(ic);
    }
    if (before) out.push(before);
    out.push(pair);
    last = end;
    TOKEN.lastIndex = end;
  }
  if (last < t.length) out.push(t.slice(last));
  return out;
}

/** A text of ours as plain text, for tooltips and other places that take no elements: "Press ↑ UP". */
export function plainIcons(text) {
  if (typeof text !== 'string' || !hasIcons(text)) return text;
  return text.replace(TOKEN, (_, name) => INLINE_ICONS[name][2]).replace(/ {2,}/g, ' ').replace(/ ([,.;:])/g, '$1').trim();
}
