// The loop structure of the Boss ES-8: 22 codes, output to input. Everything after IN is parked and unused. The rules are its OS's own
// (2.05, C27Ch-D1FAh): loops change places, one loop at a time starts a parallel or a left / right part, two mixers serve them all.
import { h } from '../../core/ui/dom.js';

export const LEN = 22, V = 0, IN = 9, MIX = 10, SEL = 11, BRA = 12, LEFT = 13, HALF = 14, RIGHT = 15;
export const START = [8, 7, 6, 5, 4, 3, 2, 1, V, IN, MIX, SEL, BRA, MIX, SEL, BRA, LEFT, HALF, RIGHT, LEFT, HALF, RIGHT];
const isLoop = (c) => c <= 8;
export const loopName = (c) => (c === V ? 'V' : `L${c}`);
export const endOf = (c) => { const k = c.indexOf(IN); return k < 0 ? LEN : k; };
/** Every element once, or it is no structure. */
export const isWhole = (c) => c.length === LEN && [...c].sort((a, b) => a - b).join() === [...START].sort((a, b) => a - b).join();
const turn = (c, from, to) => { const [x] = c.splice(from, 1); c.splice(to, 0, x); };
const inside = (c, i, open, close) => { let on = false; for (let j = 0; j < i; j++) if (c[j] === open) on = true; else if (c[j] === close) on = false; return on; };
const fromOut = (c, i) => { // no mono loop between here and the output
  for (;;) {
    if (i < 0) return true; const x = c[i]; if (x === 8) return true; if (isLoop(x)) return false;
    if (x === MIX) i--; else if (x === SEL) { i = c.lastIndexOf(MIX, i) - 1; if (i === -2) return true; }
    else if (x === BRA) { if (fromOut(c, i - 1)) return true; const k = c.lastIndexOf(SEL, i); if (k < 0) return true; if (c[k - 1] === MIX) return false; i = k - 1; } else return true;
  }
};
/** How many of the two mixers a structure needs. carry: loop codes that carry over; stereo: { 7, 8 }: that loop's return is stereo. */
export function mixers(c, carry, stereo) {
  let n = 0; const end = endOf(c); for (const l of carry) n += stereo[l] ? 2 : 1;
  const wide = (at) => { let bar = at; for (let j = at; j < end; j++) if (c[j] === SEL) { bar = j; break; } return [7, 8].some((l) => stereo[l] && (c[at + 1] === l || c[bar + 1] === l)); };
  let more = 0; for (let i = 0; i < end; i++) if (c[i] === MIX) { n++; if ((i === 0 || (c[i - 1] === 8 && stereo[8]) || c[i - 1] === RIGHT) && wide(i)) more = 1; }
  return n + more;
}
/** A left / right part starts at the output or right after loop 8 with a stereo return. */
const badSplit = (c, stereo) => { const end = endOf(c); for (let i = 1; i < end; i++) if (c[i] === LEFT && !(c[i - 1] === 8 && stereo[8])) return true; return false; };
export const FULL = 'Both mixers are in use', NOT_HERE = 'Not possible here';

/** One step on a loop: { path } or { why }. op: 'in' | 'out' (towards that end), 'parallel', 'split' (both on and off). */
export function step(path, loop, op, carry, stereo) {
  const c = [...path], i = c.indexOf(loop), end = endOf(c); if (i < 0 || i >= end) return { why: NOT_HERE };
  if (op === 'in' || op === 'out') {
    const to = i + (op === 'in' ? 1 : -1); if (to < 0 || to >= end) return { why: NOT_HERE };
    turn(c, i, to); if (mixers(c, carry, stereo) > 2) return { why: FULL }; if (badSplit(c, stereo)) return { why: NOT_HERE };
    const k = op === 'in' ? to - 3 : to + 1; if (k >= 0 && c[k] === MIX && c[k + 1] === SEL && c[k + 2] === BRA) { c.splice(k, 3); c.splice(end - 2, 0, MIX, SEL, BRA); } // an empty parallel goes
    return { path: c };
  }
  if (op === 'parallel') {
    if (inside(c, i, MIX, BRA)) { const a = c.lastIndexOf(MIX, i); turn(c, c.indexOf(BRA, a), end); turn(c, c.indexOf(SEL, a), end - 1); turn(c, a, end - 2); return { path: c }; }
    const src = c.indexOf(MIX, end); if (src < 0) return { why: FULL };
    if (mixers(c, carry, stereo) > (stereo[loop] && fromOut(c, i - 1) ? 0 : 1)) return { why: FULL };
    turn(c, src, i); turn(c, src + 1, i + 1); turn(c, src + 2, i + 3); return { path: c };
  }
  if (inside(c, i, LEFT, RIGHT)) { const b = c.indexOf(RIGHT, i), m = c.lastIndexOf(HALF, b), a = c.lastIndexOf(LEFT, b); turn(c, b, end); turn(c, m, end - 1); turn(c, a, end - 2); return { path: c }; }
  // from this loop to the output, or to loop 8 when its return is stereo; the unit asks for the place after it
  if (c[i + 1] > IN) return { why: NOT_HERE }; let at = 0; for (let j = i; j >= 0; j--) { if (c[j] >= MIX) return { why: NOT_HERE }; if (c[j] === 8 && stereo[8]) { at = j + 1; break; } }
  const src = c.indexOf(LEFT, end); if (src < 0 || at > i) return { why: NOT_HERE };
  turn(c, src, at); turn(c, src + 1, at + 1); turn(c, src + 2, i + 3); return { path: c };
}
export const isParallel = (c, loop) => inside(c, c.indexOf(loop), MIX, BRA);
export const isSplit = (c, loop) => inside(c, c.indexOf(loop), LEFT, RIGHT);

/** The used part as a tree: [code | { kind: 'mix' | 'split', a: [...], b: [...] }], output first. */
export function tree(c) {
  const end = endOf(c); let i = 0;
  const run = (stop) => { const out = []; while (i < end && !stop.includes(c[i])) { const x = c[i++]; if (x === MIX || x === LEFT) { const [m, z] = x === MIX ? [SEL, BRA] : [HALF, RIGHT], a = run([m, z]); if (c[i] === m) i++; const b = run([z]); if (c[i] === z) i++; out.push({ kind: x === MIX ? 'mix' : 'split', a, b }); } else if (isLoop(x)) out.push(x); } return out; };
  return run([]);
}
/** In words, input to output, for file names, tests and screen readers. */
export function words(c) { const say = (l) => [...l].reverse().map((x) => (typeof x === 'number' ? loopName(x) : x.kind === 'mix' ? `(${say(x.a) || 'direct'} | ${say(x.b) || 'direct'})` : `(L: ${say(x.a) || 'direct'} | R: ${say(x.b) || 'direct'})`)).join(' > '); return ['IN', say(tree(c)), 'OUT'].filter(Boolean).join(' > '); }

/** The picture with its buttons. o: { path, carry, on(loop), stereo, chosen, choose(loop), change(path) } */
export function picture(o) {
  const line = () => h('span', { 'aria-hidden': 'true', style: 'flex:1 0 10px;height:1px;background:currentColor;opacity:.6' }), row = 'display:flex;align-items:center;flex-wrap:wrap;row-gap:8px';
  const draw = (l, grow) => { const out = [line()]; for (const x of [...l].reverse()) { out.push(typeof x === 'number' ? block(x) : part(x), line()); } return h('div', { style: grow ? `${row};flex:1 1 auto` : row }, ...out); };
  const block = (x) => h('button.small', { type: 'button', class: x === o.chosen ? 'primary' : '', 'aria-pressed': String(x === o.chosen), title: `Loop ${x === V ? 'V (volume)' : x}: ${o.on(x) ? 'on' : 'off'}${o.carry.includes(x) ? ', carries over' : ''}`, style: `min-width:42px;${o.on(x) ? '' : 'opacity:.7;'}${x === o.chosen ? 'opacity:1;outline:2px solid var(--accent, currentColor)' : ''}`, onclick: () => o.choose(x) }, `${loopName(x)}${o.carry.includes(x) ? ' +' : ''}`);
  const part = (x) => h('div', { style: 'display:grid;gap:6px;border:1px solid var(--line-strong, currentColor);border-radius:4px;padding:6px' }, ...[['a', 'L'], ['b', 'R']].map(([k, side]) => h('div', { style: row }, x.kind === 'split' ? h('span.small.muted', { style: 'margin-right:4px' }, side) : null, draw(x[k], true))));
  const tool = (op, text, title) => { const r = step(o.path, o.chosen, op, o.carry, o.stereo); return h('button.small', { type: 'button', disabled: !r.path, title: r.path ? title : r.why, onclick: () => r.path && o.change(r.path) }, text); };
  const c = o.chosen, name = loopName(c), used = mixers(o.path, o.carry, o.stereo);
  return h('div', h('div', { style: `${row};margin:8px 0 12px`, role: 'group', 'aria-label': words(o.path) }, h('span.small.muted', 'IN'), draw(tree(o.path)), h('span.small.muted', 'OUT')),
    h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:12px' }, h('span.small', `Loop ${name}:`), tool('in', 'Towards IN', `Move ${name} one place towards the input`), tool('out', 'Towards OUT', `Move ${name} one place towards the output`),
      tool('parallel', isParallel(o.path, c) ? 'End parallel' : 'Put in parallel', isParallel(o.path, c) ? 'All in one line again' : `${name} beside the direct sound; move other loops in to join it`),
      tool('split', isSplit(o.path, c) ? 'End L / R' : 'Split L / R', isSplit(o.path, c) ? 'One line again' : `From ${name} on, left and right go their own ways`), h('span.small.muted', `Mixers: ${used} of 2 used`)));
}
