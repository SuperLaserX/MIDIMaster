// Song list: the numbered steps of a song or pattern chain, each a pattern (number + name list) and its repeats plus a
// device's extra columns; insert, delete, move. Generic (intdocs/GROOVEBOX_CONTROLS.md 4.8).
//
//   songList({ steps: [{ pattern, repeats, ... }], patterns: [[value, label]], repeats: [min, max] | null,
//              columns: [{ key, label, options: [[value, label]] | null, min, max, initial }], maxSteps, onChange(steps),
//              (initial: a first step's value; else the first option or min)
//              onPlay(index) })
//
// Each step object keeps its other fields; onChange gets the new list. el.setCurrent(i | null) lights the step that
// plays (row class "now").

import { h, clear } from './dom.js';
import { icon } from './icons.js';

export function songList(opts) {
  let steps = opts.steps.map((s) => ({ ...s }));
  let current = null, rowEls = [];
  const el = h('div.songlist');
  const emit = () => opts.onChange?.(steps);
  const set = (i, patch) => { steps = steps.map((s, k) => (k === i ? { ...s, ...patch } : s)); emit(); };
  const sel = (options, value, onChange) => {
    const s = h('select', { onchange: () => onChange(Number(s.value)) }, options.map(([v, l]) => h('option', { value: v }, l)));
    if (!options.some(([v]) => v === value)) s.append(h('option', { value }, `${value} (unlisted)`));
    s.value = String(value);
    return s;
  };
  const num = (value, min, max, onChange) => {
    const n = h('input', { type: 'number', min, max, value });
    n.addEventListener('change', () => { const v = Math.max(min, Math.min(max, Math.round(Number(n.value) || min))); n.value = String(v); onChange(v); });
    return n;
  };
  // the first step of an empty song: every column starts with a value the unit knows
  const firstStep = () => ({
    pattern: opts.patterns[0]?.[0] ?? 0, repeats: Math.max(1, opts.repeats?.[0] ?? 1),
    ...Object.fromEntries((opts.columns || []).map((c) => [c.key, c.initial ?? c.options?.[0]?.[0] ?? c.min ?? 0])),
  });
  const full = () => opts.maxSteps != null && steps.length >= opts.maxSteps;
  function render() {
    clear(el);
    const rows = rowEls = steps.map((s, i) => h(`tr${i === current ? '.now' : ''}`,
      h('td.muted', String(i + 1)),
      h('td', sel(opts.patterns, s.pattern, (v) => set(i, { pattern: v }))),
      opts.repeats ? h('td', num(s.repeats ?? 1, opts.repeats[0], opts.repeats[1], (v) => set(i, { repeats: v }))) : null,
      ...(opts.columns || []).map((c) => h('td', c.options ? sel(c.options, s[c.key], (v) => set(i, { [c.key]: v })) : num(s[c.key] ?? c.min, c.min, c.max, (v) => set(i, { [c.key]: v })))),
      h('td.row',
        opts.onPlay ? h('button.btn.small.ghost', { title: 'Play from this step', 'aria-label': 'Play from this step', onclick: () => opts.onPlay(i) }, icon('play')) : null,
        h('button.btn.small.ghost', { title: 'Insert a step before this one', 'aria-label': 'Insert a step before this one', disabled: full(), onclick: () => { steps.splice(i, 0, { ...s }); emit(); render(); } }, icon('plus')),
        h('button.btn.small.ghost', { title: 'Remove this step', 'aria-label': 'Remove this step', onclick: () => { steps.splice(i, 1); emit(); render(); } }, icon('xmark')),
        h('button.btn.small.ghost', { title: 'Move up', 'aria-label': 'Move up', disabled: i === 0, onclick: () => { [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; emit(); render(); } }, icon('arrow-up')),
        h('button.btn.small.ghost', { title: 'Move down', 'aria-label': 'Move down', disabled: i === steps.length - 1, onclick: () => { [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]]; emit(); render(); } }, icon('arrow-down')))));
    el.append(h('table.songtable',
      h('thead', h('tr', h('th', '#'), h('th', 'Pattern'), opts.repeats ? h('th', 'Repeats') : null, ...(opts.columns || []).map((c) => h('th', c.label)), h('th', ''))),
      h('tbody', rows)),
    h('button.btn.small', {
      disabled: full(), title: full() ? `The song holds at most ${opts.maxSteps} steps` : 'Add a step at the end',
      onclick: () => { steps.push({ ...(steps.at(-1) || firstStep()) }); emit(); render(); },
    }, icon('plus'), 'Add step'));
  }
  el.setSteps = (list) => { steps = list.map((s) => ({ ...s })); render(); };
  el.steps = () => steps;
  el.setCurrent = (i) => {
    if (i === current) return;
    current = i;
    rowEls.forEach((tr, k) => tr.classList.toggle('now', k === current));
  };
  render();
  return el;
}
