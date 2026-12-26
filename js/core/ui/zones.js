// The zones of a combi, a setup, a performance or a multi over a keyboard: a row for each zone with its bar, its two
// ends as handles (drag, or the arrow keys) and the two keys as boxes to type in. Zones that overlap stand in rows of
// their own, so each end can always be reached. The bar itself moves the whole zone (on an end: Shift and an arrow key).
// The same picture shows the zones by velocity: marks: [[place, text]] stand under it in the place of the keyboard.
//
//   const pic = zonePicture({ get() -> { zones, more, nameOf, marks }, set(id, 'low' | 'high', note), typed(id, end, text) -> bool, go(id), all() })
//     zones: [{ id, name, low, high (MIDI notes), least, most (the notes the ends can take), lowText, highText,
//               fixed (only shown), current (the zone of the settings on the page) }]
//     more: a number of zones over the whole keyboard that are not shown; all(): show them
//     set() is called for every key that a drag passes: the caller sends it as it sends a turned dial
//   pic.el, pic.refresh(), pic.destroy()
// The element stays the same one: the page may be drawn again while an end is dragged (put it back and refresh()).

import { h, clear } from './dom.js';
import { noteName } from './stepgrid.js';

const BLACK = [1, 3, 6, 8, 10];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const KEYS = { low: 'lowest key', high: 'highest key', none: 'no key plays it as the lowest key is above the highest key', box: 'A key, e.g. C3', big: 12 };
const VELS = { low: 'lowest velocity', high: 'highest velocity', none: 'nothing plays it as the lowest velocity is above the highest velocity', box: 'A velocity', big: 10 };

/** The keys of a keyboard from note a to b, each C with its name: elements for a div.zone-keys. */
export function keyMarks(a, b, nameOf) {
  const out = [], place = (n) => `${(((n - a) / (b - a + 1)) * 100).toFixed(3)}%`;
  for (let n = a; n <= b; n++) {
    if (BLACK.includes(n % 12)) out.push(h('span.zk-black', { style: `left: ${place(n)}; width: ${(100 / (b - a + 1)).toFixed(3)}%` }));
    if (n % 12 === 0) out.push(h('span.zk-c', { style: `left: ${place(n)}` }, h('span', nameOf(n))));
  }
  return out;
}

export function zonePicture({ get, set, typed, go, all }) {
  const list = h('div.zone-list'), keys = h('div.zone-keys', { 'aria-hidden': 'true' }), more = h('div.zone-more.small.muted');
  const el = h('div.zones', list, h('div.zone-row.zone-foot', keys), more);
  let zones = [], rows = new Map(), from = 0, to = 127, drag = null, drawnKeys = '', drawnMore = -1, END = KEYS, drawnFor = null;
  const share = (note) => `${(((note - from) / (to - from + 1)) * 100).toFixed(3)}%`;
  const zoneOf = (id) => zones.find((z) => z.id === id);

  /** The end of a zone at a note: inside its limits, and not past the other end (a zone whose ends are crossed already: free). */
  function move(id, end, note) {
    const z = zoneOf(id);
    if (!z || z.fixed) return;
    const crossed = z.low > z.high;
    const n = clamp(note, end === 'high' && !crossed ? Math.max(z.least, z.low) : z.least, end === 'low' && !crossed ? Math.min(z.most, z.high) : z.most);
    if (n !== z[end]) set(id, end, n);
  }
  /** The whole zone, so many keys up or down from where it was: as wide as before, inside its limits. */
  function shift(id, was, by) {
    const z = zoneOf(id);
    if (!z || z.fixed || was.low > was.high) return;
    const d = clamp(by, z.least - was.low, z.most - was.high), low = was.low + d, high = was.high + d;
    // (the end in front goes first: the zone is never crossed on its way)
    for (const [end, n] of d > 0 || low > z.low ? [['high', high], ['low', low]] : [['low', low], ['high', high]]) if (zoneOf(id)?.[end] !== n) set(id, end, n);
  }
  const at = (ev, track) => { const r = track.getBoundingClientRect(); return from + clamp(Math.floor(((ev.clientX - r.left) / (r.width || 1)) * (to - from + 1)), 0, to - from); };
  const onMove = (ev) => { if (!drag || (drag.pointer !== undefined && ev.pointerId !== drag.pointer)) return; ev.preventDefault?.(); if (drag.was) shift(drag.id, drag.was, at(ev, drag.track) - drag.from); else move(drag.id, drag.end, at(ev, drag.track)); };
  const onUp = (ev) => {
    if (!drag || (ev?.pointerId !== undefined && drag.pointer !== undefined && ev.pointerId !== drag.pointer)) return;
    rows.get(drag.id)?.el.classList.remove('moving');
    drag = null;
    listen(false);
  };
  function listen(on) {
    if (typeof window === 'undefined') return;
    const f = on ? 'addEventListener' : 'removeEventListener';
    window[f]?.('pointermove', onMove); window[f]?.('pointerup', onUp); window[f]?.('pointercancel', onUp); window[f]?.('blur', onUp);
  }

  function handle(id, end, track) {
    return h(`div.zone-end.${end}`, {
      role: 'slider', tabindex: '0', 'aria-orientation': 'horizontal',
      onpointerdown: (ev) => {
        if (ev.button || zoneOf(id)?.fixed) return;
        ev.preventDefault();
        ev.currentTarget?.focus?.({ preventScroll: true });
        drag = { id, end, track, pointer: ev.pointerId };
        rows.get(id)?.el.classList.add('moving');
        listen(true);
      },
      onkeydown: (ev) => {
        const z = zoneOf(id), d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -END.big, PageUp: END.big }[ev.key];
        if (!z || z.fixed || ev.ctrlKey || ev.altKey || ev.metaKey) return;
        if (d && ev.shiftKey) shift(id, { low: z.low, high: z.high }, d); else if (d) move(id, end, z[end] + d); else if (ev.key === 'Home') move(id, end, z.least); else if (ev.key === 'End') move(id, end, z.most); else return;
        ev.preventDefault();
        ev.stopPropagation?.();
      },
    });
  }
  function box(id, end) {
    const inp = h('input.zone-key', { type: 'text', size: 5, spellcheck: false, autocomplete: 'off',
      onchange: () => { if (!typed(id, end, inp.value)) { inp.classList.add('limited'); setTimeout(() => inp.classList.remove('limited'), 600); } inp.value = zoneOf(id)?.[`${end}Text`] ?? ''; },
      onfocus: () => inp.select?.(),
      onkeydown: (ev) => { const d = { ArrowUp: 1, ArrowDown: -1 }[ev.key], z = zoneOf(id); if (!d || !z) return; ev.preventDefault(); move(id, end, z[end] + d); inp.value = zoneOf(id)?.[`${end}Text`] ?? ''; } });
    return inp;
  }
  function row(z) {
    const track = h('div.zone-track'), bar = h('div.zone-bar', { onpointerdown: (ev) => {
      const now = zoneOf(z.id);
      if (ev.button || !now || now.fixed || now.low > now.high) return;
      ev.preventDefault();
      drag = { id: z.id, was: { low: now.low, high: now.high }, from: at(ev, track), track, pointer: ev.pointerId };
      rows.get(z.id)?.el.classList.add('moving');
      listen(true);
    } }), low = handle(z.id, 'low', track), high = handle(z.id, 'high', track);
    track.append(bar, low, high);
    const name = h('button.zone-name', { type: 'button', onclick: () => go(z.id) }), boxes = { low: box(z.id, 'low'), high: box(z.id, 'high') };
    return { el: h('div.zone-row', { role: 'group' }, name, boxes.low, track, boxes.high), name, bar, low, high, boxes };
  }

  function show(r, z) {
    const crossed = z.low > z.high;
    r.el.className = `zone-row${z.current ? ' current' : ''}${crossed ? ' crossed' : ''}${z.fixed ? ' fixed' : ''}${z.low <= z.least && z.high >= z.most ? ' full' : ''}${drag?.id === z.id ? ' moving' : ''}`;
    r.el.setAttribute('aria-label', z.name);
    if (r.name.textContent !== z.name) r.name.textContent = z.name;
    r.name.setAttribute('title', `${z.name}: show its settings`);
    r.bar.style.left = share(Math.min(z.low, z.high));
    r.bar.style.right = `calc(100% - ${share(Math.max(z.low, z.high) + 1)})`;
    r.bar.setAttribute('title', crossed ? `${z.name}: ${END.none}` : `${z.name}: ${z.lowText} to ${z.highText}`);
    r.low.style.left = share(z.low);
    r.high.style.left = share(z.high + 1);
    for (const end of ['low', 'high']) {
      const s = r[end], text = z[`${end}Text`], inp = r.boxes[end];
      for (const [k, v] of [['aria-label', `${z.name}, ${END[end]}`], ['aria-valuemin', z.least], ['aria-valuemax', z.most], ['aria-valuenow', z[end]], ['aria-valuetext', text], ['aria-disabled', String(!!z.fixed)], ['title', `${END[end][0].toUpperCase()}${END[end].slice(1)}: ${text}. Shift and an arrow key move the whole zone.`]]) s.setAttribute(k, String(v));
      inp.setAttribute('aria-label', `${z.name}, ${END[end]}`);
      inp.disabled = !!z.fixed;
      inp.setAttribute('title', END.box);
      if (inp.value !== text && (typeof document === 'undefined' || document.activeElement !== inp || drag)) inp.value = text; // (not under the hands of the person who types)
    }
  }
  function drawKeys(nameOf, marks) {
    const sig = marks ? `${from}-${to}-${marks.join()}` : `${from}-${to}-${nameOf(60)}`;
    if (sig === drawnKeys) return;
    drawnKeys = sig;
    keys.classList.toggle('marks', !!marks);
    if (marks) { clear(keys).append(...marks.map(([n, text]) => h('span.zk-mark', { style: `left: ${share(n + 0.5)}` }, text))); return; }
    clear(keys).append(...keyMarks(from, to, nameOf));
  }

  function refresh() {
    const now = get();
    zones = now.zones;
    END = now.marks ? VELS : KEYS;
    from = Math.min(...zones.map((z) => z.least)); to = Math.max(...zones.map((z) => z.most));
    if (!zones.length) { from = 0; to = 127; }
    el.style?.setProperty?.('--octave', now.marks ? '12.5%' : `${((12 / (to - from + 1)) * 100).toFixed(3)}%`);
    el.style?.setProperty?.('--first-c', now.marks ? '0%' : `${((((12 - (from % 12)) % 12) / (to - from + 1)) * 100).toFixed(3)}%`); // (the lines of the octaves stand at each C)
    const ids = zones.map((z) => z.id);
    if (ids.length !== rows.size || ids.some((id) => !rows.has(id))) {
      rows = new Map(zones.map((z) => [z.id, rows.get(z.id) || row(z)]));
      clear(list).append(...[...rows.values()].map((r) => r.el));
    }
    for (const z of zones) show(rows.get(z.id), z);
    drawKeys(now.nameOf || noteName, now.marks);
    const n = now.more || 0;
    if (n === drawnMore && END === drawnFor) return; // (the button keeps the focus)
    drawnMore = n; drawnFor = END;
    clear(more);
    if (now.more) more.append(`${now.more} more over ${now.marks ? 'all velocities' : 'the whole keyboard'}. `, h('button.btn.small', { type: 'button', onclick: () => { all(); list.querySelector('.zone-name')?.focus(); } }, 'Show all'));
    more.hidden = !now.more;
  }
  return { el, refresh, destroy: () => onUp() };
}
