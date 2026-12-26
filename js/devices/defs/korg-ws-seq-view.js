// Korg Wavestation family: the settings of a wave sequence and its steps as a drawing and a table (korg-ws-objects.js). The steps'
// settings are parameters of their own (hidden: the table draws them), so that a change goes out as any other.

import { h, svg } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { lazySelect } from '../generic/views/lazyselect.js';
import { MAX_STEPS, MAX_DURATION, MAX_FADE, NEW_STEP, getStep, setStep, stepsOf, withSteps, settle, stepAt } from './korg-ws-seq.js';
import { SOURCES, waveOptions, waveText, waveCount, FIRST_WAVE } from './korg-ws-params.js';

const named = (a) => a.map((t, i) => [i, t]);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const stepNo = (v) => String(v + 1);
export const ROM = 2, CARD = 3;
/** A step's wave: its bank (2 ROM, 3 card) and number, as one value for the list. */
const LISTED = 0x4000;
export const waveValue = (w) => ((w >> 14) === CARD ? LISTED : 0) + (w & 0x3fff);
export const waveWord = (v) => ((v >= LISTED ? CARD : ROM) << 14) | (v % LISTED);

/** at: b2 the step chosen before the value. A wave goes as its bank, then its number (wire). */
const FIELDS = [
  ['Wave', 'wave', null, 0, LISTED + 999], ['Semi', 'semi', 0xb6, -24, 24], ['Fine', 'fine', 0xb7, -99, 99], ['Level', 'level', 0xb8, 0, 99], ['Dur', 'dur', 0xb9, 1, MAX_DURATION], ['Fade', 'xf', 0xba, 0, MAX_FADE],
];
const LABELS = { Wave: 'Wave', Semi: 'Semitone', Fine: 'Fine', Level: 'Level', Dur: 'Duration', Fade: 'Crossfade' };
export function seqParams() {
  // the loop is in the card of the steps: a card is drawn only when it has a setting to show
  const p = (key, label, offset, no, more) => ({ key, label, section: undefined, group: /^(loop|repeats)/.test(key) ? 'Steps' : 'Start', offset, no, ...more });
  const pick = (d) => ({ options: Array.from({ length: Math.max(1, d[8]) }, (_, i) => [i, stepNo(i)]) });
  const step = { options: Array.from({ length: MAX_STEPS }, (_, i) => [i, stepNo(i)]), dynamic: pick };
  return [
    // the unit keeps the start at or before the end
    p('loopStart', 'Loop Start', 9, 0xbb, { ...step, get: (d) => d[9], set: (d, v) => { d[9] = Math.min(v, d[10]); } }), p('loopEnd', 'Loop End', 10, 0xbc, { ...step, get: (d) => d[10], set: (d, v) => { d[10] = Math.max(v, d[9]); } }),
    p('loopDir', 'Loop Direction', 12, 0x152, { options: named(['FOR', 'B/F']), help: 'FOR: round and round; B/F: back and forth' }),
    p('repeats', 'Loop Repeats', 11, 0xbd, { min: 0, max: 127, format: (v) => (v === 0 ? 'OFF' : v === 127 ? 'INF' : String(v)), parse: (t) => (/off/i.test(t) ? 0 : /inf/i.test(t) ? 127 : Number(t)) }),
    p('startStep', 'Start Step', 13, 0xbe, step), p('modSource', 'Mod Source', 14, 0xbf, { options: named(SOURCES), help: 'Moves the step the sequence starts from' }),
    p('modAmount', 'Mod Amount', 15, 0xc0, { signed: true, min: -127, max: 127, format: signed }),
    ...Array.from({ length: MAX_STEPS }, (_, i) => FIELDS.map(([key, field, no, min, max]) => ({
      key: `s${i}${key}`, label: `Step ${i + 1} ${LABELS[key]}`, group: 'Steps', hidden: true, step: i, field, offset: stepAt(i), size: 10, no: no ?? 0xb4, min, max, ...(min < 0 ? { format: signed } : {}),
      get: (d) => (field === 'wave' ? waveValue(getStep(d, i).wave) : getStep(d, i)[field]),
      set: (d, v) => { if (i >= d[8]) return; const s = getStep(d, i); setStep(d, i, { ...s, [field]: field === 'wave' ? waveWord(v) : v }); },
    }))).flat(),
  ];
}

const W = 1000, H = 90;
/** The steps in time: width their duration, height their level, the slopes their crossfades; the loop below. */
function strip(d, pick) {
  const steps = stepsOf(d), total = steps.reduce((n, s) => n + s.dur, 0) || 1, x = (t) => (t / total) * W, y = (l) => H - 4 - (l / 99) * (H - 12);
  const els = [];
  let t = 0;
  const at = steps.map((s) => { const a = t; t += s.dur; return a; });
  steps.forEach((s, i) => {
    const before = i ? steps[i - 1].xf : 0, a = at[i], b = a + s.dur, top = y(s.level);
    const pts = [[a - before / 2, H - 4], [a + before / 2, top], [b - s.xf / 2, top], [b + s.xf / 2, H - 4]].map(([q, r]) => `${x(q).toFixed(1)},${r.toFixed(1)}`).join(' ');
    const el = svg('polygon', { points: pts, fill: i % 2 ? 'var(--accent)' : 'var(--accent-2, var(--accent))', 'fill-opacity': i % 2 ? 0.55 : 0.3, stroke: 'var(--accent)', 'stroke-width': 1, style: 'cursor:pointer' }, svg('title', `Step ${i + 1}: level ${s.level}, duration ${s.dur}, crossfade ${s.xf}`));
    el.addEventListener('click', () => pick(i));
    els.push(el);
  });
  if (d[11] && steps.length) {
    const a = x(at[Math.min(d[9], d[10])] ?? 0), last = Math.max(d[9], d[10]), b = x((at[last] ?? 0) + (steps[last]?.dur ?? 0));
    els.push(svg('rect', { x: a, y: H, width: Math.max(2, b - a), height: 5, fill: 'var(--accent)' }, svg('title', `Loop: step ${d[9] + 1} to ${d[10] + 1}`)));
  }
  return svg('svg', { viewBox: `0 0 ${W} ${H + 6}`, preserveAspectRatio: 'none', style: 'width:100%;height:110px;display:block' }, ...els);
}

/** The draw function of the Steps card. restructure(g, data): a sequence with other steps, to the page and the unit. */
export function stepsDraw(u, restructure) {
  const rom = waveOptions(u, true), cards = waveOptions(u, false).map(([v]) => [LISTED + v, `CARD ${v}`]);
  const options = [...rom, ...cards];
  return function draw({ data, set, g, prev }) {
    const d = data, count = d[8];
    const change = (steps) => restructure(g, settle(withSteps(d, steps)));
    if (prev?.count === count) { prev.update(d); return prev; }
    const holder = h('div'), rows = [];
    const num = (i, key) => {
      const [, field, , min, max] = FIELDS.find((f) => f[0] === key);
      const inp = h('input', { type: 'number', min, max, title: `${LABELS[key]} of step ${i + 1}: ${min}-${max}`, 'aria-label': `Step ${i + 1} ${LABELS[key]}`, style: 'width:4.2em', onchange: () => set(`s${i}${key}`, Math.max(min, Math.min(max, Math.round(Number(inp.value) || 0)))) });
      inp.show = (dd) => { inp.value = getStep(dd, i)[field]; };
      return inp;
    };
    const wave = (i, el) => {
      const now = () => waveValue(getStep(el.now, i).wave), text = (v) => (v >= LISTED ? `CARD ${v - LISTED}` : v - FIRST_WAVE < waveCount(u) && v >= FIRST_WAVE ? `${v} ${waveText(u, v)}` : String(v));
      const holderCell = h('span');
      let shown = null;
      holderCell.show = () => {
        if (now() === shown) return;
        shown = now();
        const sel = lazySelect(options.some(([v]) => v === shown) ? options : [...options, [shown, text(shown)]], now, { title: `Wave of step ${i + 1}`, 'aria-label': `Step ${i + 1} Wave`, style: 'max-width:10.5em', onchange: () => { shown = Number(sel.value); set(`s${i}Wave`, shown); } });
        holderCell.replaceChildren(sel);
      };
      return holderCell;
    };
    const el = h('div.col', { style: 'margin-bottom:12px' });
    el.now = d;
    const button = (label, title, run, off) => h('button.btn.small', { type: 'button', title, 'aria-label': title, disabled: !!off, onclick: run }, label);
    for (let i = 0; i < count; i++) {
      const cells = [wave(i, el), ...['Level', 'Dur', 'Fade', 'Semi', 'Fine'].map((k) => num(i, k))];
      const row = h('tr', h('td.mono', String(i + 1)), cells.map((c) => h('td', c)), h('td', h('div.row', { style: 'flex-wrap:nowrap;gap:2px' },
        button(icon('plus'), `Add a step after step ${i + 1}, a copy of it`, () => { const s = stepsOf(el.now); s.splice(i + 1, 0, { ...s[i] }); change(s); }, count >= MAX_STEPS),
        button(icon('arrow-up'), `Move step ${i + 1} up`, () => { const s = stepsOf(el.now); s.splice(i - 1, 0, s.splice(i, 1)[0]); change(s); }, i === 0),
        button(icon('arrow-down'), `Move step ${i + 1} down`, () => { const s = stepsOf(el.now); s.splice(i + 1, 0, s.splice(i, 1)[0]); change(s); }, i === count - 1),
        button(icon('xmark'), `Remove step ${i + 1}`, () => { const s = stepsOf(el.now); s.splice(i, 1); change(s); }, count === 1))));
      rows.push({ row, cells });
    }
    const scroll = h('div.table-wrap', { style: 'max-height:32em;overflow:auto' }, h('table.list', h('thead', h('tr', ['Step', 'Wave', 'Level', 'Duration', 'Crossfade', 'Semitone', 'Fine', ''].map((t) => h('th', t)))), h('tbody', rows.map((r) => r.row))));
    const pick = (i) => { rows.forEach((r, k) => r.row.classList.toggle('sel', k === i)); const r = rows[i]?.row; if (r) scroll.scrollTop = Math.max(0, r.offsetTop - 60); };
    el.count = count;
    el.update = (dd) => { el.now = dd; holder.replaceChildren(strip(dd, pick)); rows.forEach((r) => r.cells.forEach((c) => c.show(dd))); };
    el.append(holder, count ? scroll : h('p.small.muted', 'No steps.'), count ? null : button('Add a step', 'Add the first step', () => change([{ ...NEW_STEP }])));
    el.update(d);
    return el;
  };
}
