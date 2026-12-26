// Drum grid: rows of instruments, columns of steps; a cell is off or on, its shade the velocity. Generic: it knows no
// device; the caller gives the rows and reads / writes the cells (intdocs/GROOVEBOX_CONTROLS.md 4.2).
//
//   drumGrid({ rows: [{ key, label, title, notation, name }] (notation, name: the label in two parts, the note's name muted), cols, cell(row, col) -> { on, vel, offset, count } | null,
//              set(row, col, { on, vel }), velocity(col, row | null) -> vel | null, setVelocity(col, vel, row | null),
//              stepLabel(col) -> text, beat: cols per beat, bar: cols per bar, defaultVel, onSelect(row), selected,
//              onAudition(row, vel) })
//
// A click turns a cell on (at defaultVel) or off; a drag paints the state of the first cell over the others; Shift +
// vertical drag on an on cell changes its velocity; right-click turns it off. A cell holding a note off the column
// (micro-timing) shows a dot; several notes in one cell show their count. The velocity lane under the grid shows the
// selected row's velocity per column (all rows when none is selected) and takes clicks / drags.
// By key (the grid has the focus): the arrow keys move a cursor (Home, End: the first and last step), Space or Enter
// turns its cell on or off, Delete turns it off, + and - change its velocity.
// A step is as wide as the room allows, 24 to 40 px (css .drumgrid: --cols, --beats).
// The element has refresh() (cells redrawn from cell()) and setPos(col | null) (the playing column).

import { h, clear } from './dom.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function drumGrid(opts) {
  const { rows, cols } = opts;
  const beat = opts.beat || 4;
  const bar = opts.bar || beat * 4;
  let selected = opts.selected ?? null;
  const el = h('div.drumgrid', { tabindex: 0, role: 'grid', 'aria-label': 'Drum grid. Arrow keys: move. Space: step on or off. Plus and minus: velocity.', style: `--cols: ${cols}; --beats: ${Math.ceil(cols / beat) - 1}` });
  const cellEls = new Map(); // `${r}:${c}` -> element
  const velEls = [];
  let drag = null;

  const shade = (vel) => clamp(0.25 + 0.75 * ((vel ?? 100) / 127), 0.25, 1);
  function paintCell(r, c) {
    const e = cellEls.get(`${r}:${c}`);
    if (!e) return;
    const v = opts.cell(rows[r], c) || {};
    e.classList.toggle('on', !!v.on);
    e.classList.toggle('micro', !!v.offset);
    e.style.opacity = v.on ? String(shade(v.vel)) : '';
    e.textContent = v.count > 1 ? String(v.count) : '';
    e.title = `${rows[r].label} · ${opts.stepLabel ? opts.stepLabel(c) : c + 1}${v.on ? ` · velocity ${v.vel}${v.offset ? ` · ${v.offset > 0 ? '+' : ''}${v.offset} ticks off the step` : ''}` : ''}`;
  }
  function paintVel(c) {
    const e = velEls[c];
    if (!e) return;
    const v = opts.velocity?.(c, selected == null ? null : rows[selected]);
    e.firstChild.style.height = v == null ? '0%' : `${Math.round((v / 127) * 100)}%`;
    e.title = v == null ? '' : `Velocity ${v}`;
  }
  function refresh() {
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < cols; c++) paintCell(r, c);
    for (let c = 0; c < cols; c++) paintVel(c);
    for (const [i, lab] of labelEls.entries()) lab.classList.toggle('sel', i === selected);
  }

  function apply(r, c, state) {
    opts.set(rows[r], c, state);
    paintCell(r, c);
    paintVel(c);
    if (state.on) opts.onAudition?.(rows[r], state.vel);
  }

  // head: step numbers
  const head = h('div.dg-row.dg-head', h('div.dg-label'), ...Array.from({ length: cols }, (_, c) => h(`div.dg-step${c % beat === 0 ? '.beat' : ''}${c === 0 ? '.first' : ''}${c % bar === 0 ? '.bar' : ''}`, opts.stepLabel ? opts.stepLabel(c) : c % beat === 0 ? String(c / beat + 1) : '')));
  const labelEls = [];
  const body = rows.map((row, r) => {
    const lab = h('div.dg-label', { title: row.title || row.label, onclick: () => { selected = selected === r ? null : r; opts.onSelect?.(selected == null ? null : rows[selected]); refresh(); } }, row.name === undefined ? row.label : [h('span.dg-note', row.notation), ' ', h('span.dg-name', row.name)]);
    labelEls.push(lab);
    const cells = Array.from({ length: cols }, (_, c) => {
      const e = h(`div.dg-cell${c % beat === 0 ? '.beat' : ''}${c === 0 ? '.first' : ''}${c % bar === 0 ? '.bar' : ''}`, {
        dataset: { r, c },
        onmousedown: (ev) => {
          ev.preventDefault?.();
          if (ev.button === 2) return;
          const cur = opts.cell(row, c) || {};
          if (ev.shiftKey && cur.on) { drag = { kind: 'vel', r, c, y: ev.clientY ?? 0, vel: cur.vel ?? opts.defaultVel ?? 100 }; return; }
          const state = cur.on ? { on: false } : { on: true, vel: opts.defaultVel ?? 100 };
          drag = { kind: 'paint', state, done: new Set([`${r}:${c}`]) };
          apply(r, c, state);
        },
        onmouseenter: () => {
          if (drag?.kind !== 'paint' || drag.done.has(`${r}:${c}`)) return;
          drag.done.add(`${r}:${c}`);
          const cur = opts.cell(row, c) || {};
          if (!!cur.on !== !!drag.state.on) apply(r, c, drag.state);
        },
        oncontextmenu: (ev) => { ev.preventDefault?.(); if ((opts.cell(row, c) || {}).on) apply(r, c, { on: false }); },
      });
      cellEls.set(`${r}:${c}`, e);
      return e;
    });
    return h('div.dg-row', lab, ...cells);
  });
  const velRow = h('div.dg-row.dg-vel', h('div.dg-label', { title: 'Velocity of the selected row (every row when none is selected): click or drag' }, 'Velocity'),
    ...Array.from({ length: cols }, (_, c) => {
      const e = h(`div.dg-velcell${c % beat === 0 ? '.beat' : ''}${c === 0 ? '.first' : ''}`, { dataset: { c } }, h('div.dg-velbar'));
      const setFrom = (ev) => {
        const r = e.getBoundingClientRect?.();
        const y = r && r.height ? 1 - (ev.clientY - r.top) / r.height : 0.8;
        opts.setVelocity?.(c, clamp(Math.round(y * 127), 1, 127), selected == null ? null : rows[selected]);
        for (let rr = 0; rr < rows.length; rr++) paintCell(rr, c);
        paintVel(c);
      };
      e.addEventListener('mousedown', (ev) => { ev.preventDefault?.(); drag = { kind: 'lane' }; setFrom(ev); });
      e.addEventListener('mouseenter', (ev) => { if (drag?.kind === 'lane') setFrom(ev); });
      velEls.push(e);
      return e;
    }));
  el.append(head, ...body, velRow);

  // the cursor of the keys: the cell it is on is named by its title (row, step, velocity)
  const cur = { r: 0, c: 0, el: null };
  const mark = (show = true) => {
    cur.el?.classList.remove('cur');
    if (cur.el) cur.el.id = '';
    cur.el = show ? cellEls.get(`${cur.r}:${cur.c}`) ?? null : null;
    if (!cur.el) { el.removeAttribute('aria-activedescendant'); return; }
    cur.el.classList.add('cur');
    cur.el.id = 'dg-cursor';
    cur.el.setAttribute('aria-label', cur.el.title);
    el.setAttribute('aria-activedescendant', 'dg-cursor');
  };
  el.addEventListener('blur', () => mark(false));
  el.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || !rows.length) return;
    const now = () => opts.cell(rows[cur.r], cur.c) || {};
    const go = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0], Home: [0, -cols], End: [0, cols] }[ev.key];
    if (go) { if (cur.el) { cur.r = clamp(cur.r + go[0], 0, rows.length - 1); cur.c = clamp(cur.c + go[1], 0, cols - 1); } }
    else if (ev.key === ' ' || ev.key === 'Enter') apply(cur.r, cur.c, now().on ? { on: false } : { on: true, vel: opts.defaultVel ?? 100 });
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { if (now().on) apply(cur.r, cur.c, { on: false }); }
    else if ((ev.key === '+' || ev.key === '=' || ev.key === '-') && now().on) {
      const vel = clamp((now().vel ?? 100) + (ev.key === '-' ? -5 : 5), 1, 127);
      opts.set(rows[cur.r], cur.c, { on: true, vel, keepTime: true });
      paintCell(cur.r, cur.c); paintVel(cur.c);
    } else return;
    ev.preventDefault();
    mark();
    cur.el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });

  const move = (ev) => {
    if (drag?.kind !== 'vel') return;
    const vel = clamp(Math.round(drag.vel + ((drag.y - (ev.clientY ?? 0)) / 2)), 1, 127);
    opts.set(rows[drag.r], drag.c, { on: true, vel, keepTime: true });
    paintCell(drag.r, drag.c);
    paintVel(drag.c);
  };
  const up = () => { drag = null; };
  globalThis.addEventListener?.('mousemove', move);
  globalThis.addEventListener?.('mouseup', up);
  el.destroy = () => { globalThis.removeEventListener?.('mousemove', move); globalThis.removeEventListener?.('mouseup', up); };
  el.refresh = refresh;
  let pos = null;
  el.setPos = (c) => {
    if (pos === c) return;
    for (let r = -1; r < rows.length; r++) {
      const old = r < 0 ? head.childNodes[pos + 1] : cellEls.get(`${r}:${pos}`);
      const now = r < 0 ? head.childNodes[c + 1] : cellEls.get(`${r}:${c}`);
      old?.classList.remove('pos');
      now?.classList.add('pos');
    }
    pos = c;
  };
  el.clear = () => clear(el);
  refresh();
  return el;
}
