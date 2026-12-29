// Synthstrom Deluge: the arranger of a song, a time line with the clips of each track. The model: synthstrom-deluge-song.js.
import { h, clear, svg, shortNote, toast } from '../../core/ui/dom.js';
import * as S from './synthstrom-deluge-song.js';
import * as Q from './synthstrom-deluge-seq.js';
import { laneEditor, posField, field, pick, posText, GRIDS, tick, heading } from './synthstrom-deluge-lanes.js';

const KEY = 'song', ROW = 34, TOP = 18, EDGE = 7, KIND = { synth: 'Synth', kit: 'Kit', midi: 'MIDI', cv: 'CV', audio: 'Audio' };
const REPEATS = [[0, 'Infinite'], ...Array.from({ length: 64 }, (_, i) => [i + 1, `${i + 1} time${i ? 's' : ''}`]), [-1, 'Launch non-exclusively'], [-2, 'Launch exclusively']];
const colour = (c) => (c === null ? 'var(--panel-2)' : c.arranger ? '#e8e8e8' : `hsl(${(c.section * 137.5 + 210) % 360} 45% 42%)`);
const clipText = (c) => `${c.index + 1}: ${c.name || c.sound || KIND[c.kind]}`;

export function arrangerView(root, g) {
  const st = (g.delugeArranger ??= { track: 0, place: -1, px: 24, at: 0, lanes: {}, x: 0 }), top = h('div.obj-top.groove-top'), line = h('div.card.wide'), side = h('div.card.wide'), more = h('div.card.wide'), auto = h('div.card.wide'), autoBody = h('div');
  root.append(top, line, side, more, auto); auto.append(heading('Automation of the song'), autoBody);
  const data = () => g.objectData[KEY], guard = (what, fn) => async () => { try { await fn(); } catch (err) { if (!err?.cancelled) g.error(err, what); render(); } };
  let gone = false, drag = null;
  const store = (d) => { if (d) g.setObjectData(KEY, d, { edit: true, key: 'arranger' }); };
  const lane = laneEditor(autoBody, g, { clip: () => 'song', data, store, state: st.lanes, quarter: Q.quarter, until: (d) => S.arrangedLength(d), guard });
  const edit = (what, fn) => guard(what, () => store(fn(data())))();
  function render() {
    if (gone) return; drag = null; const d = data(), q = Q.quarter(d), bar = q * 4, tracks = S.tracks(d), clips = Q.clips(d), grids = GRIDS(q);
    if (!grids.some(([t]) => t === st.grid)) st.grid = bar; st.track = Math.max(0, Math.min(st.track, tracks.length - 1)); const t = tracks[st.track], end = S.arrangedLength(d);
    if (!t?.places[st.place]) st.place = -1;
    clear(top); top.append(h('h1', 'Arranger'), h('span.muted', end ? `The song ends at ${posText(end, q)} (${Math.round(end / q * 60 / Q.tempoOf(d))} s)` : 'Nothing is arranged yet.'), shortNote('The arranger is part of the song: Save to card on the Song page writes it.'));
    for (const x of [line, side, more]) { clear(x); x.hidden = x !== line && !tracks.length; }
    if (!tracks.length) { line.append(h('div.empty', 'Open a song on the Card page.')); auto.hidden = true; return; } auto.hidden = false;
    // the time line
    line.append(h('div.row', { style: 'flex-wrap: wrap; gap: 0.8em; margin-bottom: 0.5em' }, field('Snap', pick('Snap', grids, st.grid, (v) => { st.grid = v; })), field('Zoom', pick('Zoom', [[6, 'Far'], [12, 'Wide'], [24, 'Middle'], [48, 'Near'], [96, 'Close']], st.px, (v) => { st.px = v; render(); })), h('span.small.muted', 'Click a free place to add a clip there. Drag a clip to move it, its right edge to make it longer. White clips are of the arranger only.')));
    const bars = Math.max(16, Math.ceil(end / bar) + 8, Math.floor(((line.clientWidth || 940) - 240) / st.px)), w = bars * st.px, H = TOP + tracks.length * ROW, px = (x) => x / bar * st.px, each = Math.max(1, 2 ** Math.ceil(Math.log2(28 / st.px)));
    const sheet = svg('svg', { width: w, height: H, tabindex: 0, role: 'application', 'aria-label': 'Arranger', style: 'display: block; touch-action: pan-y; user-select: none; cursor: pointer' });
    sheet.append(svg('rect', { x: 0, y: 0, width: w, height: H, fill: 'var(--panel-2)' }));
    for (let b = 0; b < bars; b += st.px < 12 ? 4 : 1) sheet.append(svg('line', { x1: b * st.px, x2: b * st.px, y1: TOP, y2: H, stroke: b % 4 ? 'var(--line)' : 'var(--line-strong)' }));
    for (let b = 0; b < bars; b += each) sheet.append(svg('text', { x: b * st.px + 3, y: 12, 'font-size': 10, fill: 'var(--muted)' }, String(b + 1)));
    const solo = tracks.some((x) => x.solo), blocks = [];
    tracks.forEach((x, ti) => {
      const y = TOP + ti * ROW; sheet.append(svg('line', { x1: 0, x2: w, y1: y, y2: y, stroke: 'var(--line)' }));
      x.places.forEach((p, pi) => {
        const c = p.clip === null ? null : clips[p.clip] ?? null, on = ti === st.track && pi === st.place, box = svg('g', { opacity: x.muted || (solo && !x.solo) ? 0.4 : 1 }), rect = svg('rect', { x: px(p.at) + 0.5, y: y + 3, width: Math.max(2, px(p.len) - 1), height: ROW - 6, rx: 3, fill: colour(c), stroke: on ? 'var(--accent)' : 'var(--line-strong)', 'stroke-width': on ? 3 : 1, ...(c ? {} : { 'stroke-dasharray': '3 3' }) });
        box.append(rect, svg('title', {}, `${c ? clipText(c) : 'Empty place'}: ${posText(p.at, q)}, ${Q.lengthText(p.len, q)}`));
        if (c) for (let r = c.length; r < p.len && px(c.length) > 4; r += c.length) box.append(svg('line', { x1: px(p.at + r), x2: px(p.at + r), y1: y + 4, y2: y + ROW - 4, stroke: c.arranger ? '#0006' : '#fff6' }));
        const fit = Math.floor((px(p.len) - 8) / 6.5); if (fit > 1) box.append(svg('text', { x: px(p.at) + 5, y: y + ROW / 2 + 4, 'font-size': 11, fill: c ? (c.arranger ? '#222' : '#fff') : 'var(--muted)', style: 'pointer-events: none' }, (c ? c.name || c.sound || KIND[c.kind] : 'Empty').slice(0, fit)));
        sheet.append(box); blocks.push({ ti, pi, p, rect });
      });
    });
    if (st.place < 0) sheet.append(svg('rect', { x: px(st.at) - 1, y: TOP + st.track * ROW + 2, width: 3, height: ROW - 4, fill: 'var(--accent)' }));
    const where = (e) => { const r = sheet.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; return { x, tick: Math.max(0, x / st.px * bar), ti: Math.max(0, Math.min(tracks.length - 1, Math.floor((y - TOP) / ROW))) }; }, snap = (x) => Math.max(0, Math.round(x / st.grid) * st.grid);
    sheet.addEventListener('pointerdown', (e) => {
      if (e.button) return; const m = where(e), hit = blocks.find((b) => b.ti === m.ti && m.tick >= b.p.at && m.x < Math.max(px(b.p.at) + 4, px(b.p.at + b.p.len))); st.track = m.ti; sheet.focus?.({ preventScroll: true });
      if (!hit) { st.place = -1; st.at = Math.floor(m.tick / st.grid) * st.grid; render(); return; }
      st.place = hit.pi; drag = { ...hit, from: m, at: hit.p.at, len: hit.p.len, edge: px(hit.p.at + hit.p.len) - m.x < Math.min(EDGE, px(hit.p.len) / 3), moved: false }; hit.rect.setAttribute('stroke', 'var(--accent)'); sheet.setPointerCapture?.(e.pointerId);
    });
    sheet.addEventListener('pointermove', (e) => {
      if (!drag) return; const m = where(e), by = m.tick - drag.from.tick; if (!drag.moved && Math.abs(m.x - drag.from.x) < 3) return; drag.moved = true;
      if (drag.edge) drag.len = Math.max(1, snap(drag.p.at + drag.p.len + by) - drag.p.at) ; else drag.at = snap(drag.p.at + by);
      drag.rect.setAttribute('x', px(drag.at) + 0.5); drag.rect.setAttribute('width', Math.max(2, px(drag.len) - 1));
    });
    const done = () => { if (!drag) return; const m = drag; drag = null; if (!m.moved || (m.at === m.p.at && m.len === m.p.len)) { render(); return; } edit('Arranger', (x) => { const r = S.setPlace(x, m.ti, m.pi, { at: m.at, len: m.len }); st.place = S.tracks(r)[m.ti].places.findIndex((p) => p.at === m.at); return r; }); };
    sheet.addEventListener('pointerup', done); sheet.addEventListener('pointercancel', () => { drag = null; render(); });
    const remove = () => { const [a, b] = [st.track, st.place]; if (b < 0) return; st.at = t.places[b].at; st.place = -1; edit('Arranger', (x) => S.removePlace(x, a, b)); };
    sheet.addEventListener('keydown', (e) => { if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); } });
    const button = (x, key, sign, what) => h(`button.btn.small.toggle${x[what] ? '.on' : ''}`, { title: what === 'muted' ? 'Mute in the arranger' : 'Solo in the arranger', 'aria-label': `${x.name}: ${what === 'muted' ? 'mute' : 'solo'}`, 'aria-pressed': String(x[what]), style: 'padding: 0 0.5em; min-width: 0', onclick: () => edit('Arranger', (y) => S.setTrack(y, x.index, key, !x[what])) }, sign);
    const scroll = h('div', { style: 'overflow-x: auto; flex: 1; min-width: 0', onscroll: () => { st.x = scroll.scrollLeft; } }, sheet);
    line.append(h('div', { style: 'display: flex' }, h('div', { style: `padding-top: ${TOP}px; width: 13em; flex: none` }, ...tracks.map((x) => h('div', { title: `${x.name} (${KIND[x.kind]})`, style: `height: ${ROW}px; display: flex; align-items: center; gap: 0.3em; padding-right: 0.5em${x.index === st.track ? '; color: var(--accent-text)' : ''}` }, h('span', { style: 'flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap' }, x.name || KIND[x.kind]), button(x, 'isMutedInArrangement', 'M', 'muted'), button(x, 'isSoloingInArrangement', 'S', 'solo')))), scroll));
    if (st.x) scroll.scrollLeft = st.x;

    // the place chosen, or a new one
    const mine = S.clipsOf(d, st.track).map((i) => clips[i]), p = t.places[st.place], shared = mine.filter((c) => !c.arranger), row = (...x) => h('div.row', { style: 'flex-wrap: wrap; gap: 0.8em' }, ...x);
    if (p) {
      const c = p.clip === null ? null : clips[p.clip], options = [...(c?.arranger ? [[p.clip, `${clipText(c)} (own)`]] : []), ...shared.map((x) => [x.index, clipText(x)]), [null, 'Empty place']], [a, b] = [st.track, st.place];
      const change = (x) => edit('Arranger', (y) => { const r = S.setPlace(y, a, b, x); if (x.at !== undefined) st.place = S.tracks(r)[a].places.findIndex((z) => z.at === Math.round(x.at)); return r; });
      side.append(heading(`${t.name}, ${posText(p.at, q)}`), row(field('Clip', pick('Clip of this place', options, p.clip, (v) => edit('Arranger', (y) => S.swapPlace(y, a, b, v)), 'An empty place stops the clip that would go on')), field('Starts at', posField('Start', p.at, q, (v) => change({ at: v }))), field('Length', pick('Length', Q.lengths(q, p.len), p.len, (v) => change({ len: v })), 'Longer than the clip: it goes round'),
        h('button.btn.small', { title: 'The same once more behind it', onclick: () => edit('Arranger', (y) => S.repeatPlace(y, a, b)) }, 'Repeat'),
        h('button.btn.small', { disabled: !c || c.arranger, title: 'This place gets a copy of its own: changes in it do not reach the other places (white on the Deluge)', onclick: () => edit('Arranger', (y) => S.uniquePlace(y, a, b)) }, 'Make its own clip'),
        c ? h('button.btn.small', { title: 'Chooses this clip on the Clips page', onclick: () => { (g.delugeClips ??= { clip: 0, views: new Map() }).clip = p.clip; toast('It is open on the Clips page.', 'good', 2500); } }, 'Choose on Clips') : null,
        h('button.btn.small', { onclick: remove }, 'Delete')));
    } else {
      if (!shared.some((c) => c.index === st.add) && st.add !== null) st.add = shared[0]?.index ?? null; const c = clips[st.add];
      side.append(heading(`New place on ${t.name}`), row(field('Clip', pick('Clip to add', [...shared.map((x) => [x.index, clipText(x)]), [null, 'Empty place']], st.add, (v) => { st.add = v; render(); })), field('Starts at', posField('Start', st.at, q, (v) => { st.at = Math.round(v); render(); })),
        h('button.btn.small.primary', { onclick: () => { const [a, clip, at] = [st.track, st.add, st.at]; edit('Arranger', (y) => { const r = S.addPlace(y, a, clip, at); st.at = at + (c?.length ?? 384); st.place = -1; return r; }); } }, 'Add')));
    }
    // settings
    const flag = (key, label, help, off = '0') => tick(label, Number(S.songValue(d, key) ?? 0) === 1, (v) => edit('Arranger', (y) => S.setSong(y, key, v ? '1' : off)), help);
    more.append(heading('Song'), row(flag('inArrangementView', 'Opens in the arranger', 'The Deluge shows the arranger, and Play starts it, when this song is loaded', null), flag('arrangementAutoScrollOn', 'Follow while it plays', 'The view of the Deluge moves with the song')),
      h('div.small.muted', { style: 'margin-top: 0.8em' }, 'How long a section plays before the next one, when the clips play without the arranger:'), row(...S.sections(d).map((x) => field(`Section ${x.id + 1}`, pick(`Section ${x.id + 1}`, REPEATS.some(([v]) => v === x.repeats) ? REPEATS : [...REPEATS, [x.repeats, `${x.repeats} times`]], x.repeats, (v) => edit('Arranger', (y) => S.setRepeats(y, x.id, v)))))));
    lane.render();
  }
  const off = g.on('object', (key) => { if (key === KEY) render(); }); render();
  return { destroy() { gone = true; off?.(); lane.destroy(); } };
}
