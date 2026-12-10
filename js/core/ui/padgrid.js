// Pad grid: phrase / pattern pads laid out as the unit has them (a row of keyboard pads, a 4 x 4 square), each showing
// what it starts; a click picks a pad. Generic (intdocs/GROOVEBOX_CONTROLS.md 4.9).
//
//   padGrid({ pads: [{ pad, label, sub, title, empty }], columns (pads a row; default all in one row), selected,
//             onPick(index), onPlay(index) })

import { h, clear } from './dom.js';

export function padGrid(opts) {
  let selected = opts.selected ?? null;
  const el = h('div.padgrid', { style: { gridTemplateColumns: `repeat(${opts.columns || opts.pads.length}, minmax(0, 1fr))` } });
  function render() {
    clear(el);
    opts.pads.forEach((p, i) => el.append(h(`div.pad${i === selected ? '.sel' : ''}${p.empty ? '.empty' : ''}`, {
      title: p.title || '', tabindex: 0,
      onclick: () => { selected = i; opts.onPick?.(i); render(); },
      ondblclick: () => opts.onPlay?.(i),
    }, h('div.pad-num', p.pad ?? String(i + 1)), h('div.pad-label', p.label ?? '—'), p.sub ? h('div.pad-sub.small.muted', p.sub) : null)));
  }
  el.select = (i) => { selected = i; render(); };
  el.setPads = (pads) => { opts.pads = pads; render(); };
  render();
  return el;
}
