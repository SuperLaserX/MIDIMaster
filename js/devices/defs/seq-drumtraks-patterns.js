// The Drumtraks's Patterns page: its 99 patterns (00-98; 99 is the always-empty stop pattern) from the program memory
// (seq-drumtraks-ui.js), each with the settings its SELECT PATTERN FUNCTIONS set (time signature, # of measures,
// error correct, swing) and its notes on a grid (a row per drum, as the panel's keys name them: drum-pads.js, a column
// per step of a chosen note value), each note's accent and own volume and tuning (the three-byte events of Table 6),
// Erase, Copy and Append as the unit does them, MIDI files out and in. Times are the unit's: 24 ticks a quarter note.
import { h, svg, clear, toast, downloadBlob, pickFiles, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import { writeSmf, smfNotes, smfTempo, isSmf } from '../../core/midi/smf.js';
import { padLabelEl } from './drum-pads.js';
import * as D from './seq-drumtraks-data.js';
import { drumLabel, patternSummary } from './seq-drumtraks.js';
import { memoryOf, setMemory, memoryButtons, memoryUndo, pp2 } from './seq-drumtraks-ui.js';

const CW = 16, RH = 20, LABEL_W = 130;
const st = { n: 0, res: null, sel: null };
const DRUM_COUNT = D.DRUMS.length;
/** The velocity a hit goes out with in a MIDI file: as the Drumtraks sends it (volume x 8, 1012), plus 31 accented. */
const velocityOf = (e) => Math.max(1, Math.min(127, (e.volume ?? 12) * 8 + (e.accent ? 31 : 0)));
const ACCENT_VELOCITY = 112;

export function patternsPage(root, g) {
  const U = memoryUndo(g, 'patterns', st);
  const pattern = () => D.parseMemory(memoryOf(g)).patterns[st.n];
  /** The pattern as an editable model: its settings, its notes, its loop length (the END's tick). */
  const model = (p = pattern()) => ({ beats: p.beats, beatNote: p.beatNote, errorCorrect: p.errorCorrect, swing: p.swing, measures: p.measures, events: p.events.map((e) => ({ ...e })), length: p.length });
  const lengthOf = (m) => (m.length || D.patternTicks(m));
  function commit(m, said) {
    try {
      // an empty pattern keeps its END at 0 (it stops at once when run) until it has notes
      setMemory(g, D.replacePattern(memoryOf(g), st.n, D.encodePattern({ ...m, length: m.length || (m.events.length ? D.patternTicks(m) : 0) })));
      if (said) toast(said, 'info', 3000);
    } catch (err) { toast(err.message, 'warn', 6000); }
  }
  const resolution = (p) => D.ticksOfNote(st.res ?? p.errorCorrect);
  const location = (m, t) => {
    const tpb = D.ticksOfNote(m.beatNote), mt = m.beats * tpb;
    return `${Math.floor(t / mt) + 1}.${Math.floor((t % mt) / tpb) + 1}.${t % tpb}`;
  };

  // ---------------------------------------------------------------- editing
  function toggle(drum, col) {
    const m = model(), r = resolution(m), tick = col * r;
    if (!m.length) m.length = D.patternTicks(m); // the first note of an empty pattern: its loop is the time signature's
    const at = m.events.findIndex((e) => e.drum === drum && e.tick === tick);
    if (at >= 0) { st.sel = at; render(); return; }
    m.events.push({ tick, drum, accent: false });
    m.events.sort((a, b) => a.tick - b.tick);
    st.sel = m.events.findIndex((e) => e.drum === drum && e.tick === tick);
    commit(m);
  }
  function remove(drum, col) {
    const m = model(), r = resolution(m);
    const before = m.events.length;
    m.events = m.events.filter((e) => !(e.drum === drum && e.tick >= col * r && e.tick < (col + 1) * r));
    if (m.events.length === before) return;
    st.sel = null;
    commit(m);
  }
  function editSelected(f) {
    const m = model(), e = m.events[st.sel];
    if (!e) return;
    f(e, m);
    const keep = e;
    m.events.sort((a, b) => a.tick - b.tick);
    st.sel = m.events.indexOf(keep);
    commit(m);
  }
  function setting(key, value) {
    const m = model();
    m[key] = value;
    if (['beats', 'beatNote', 'measures'].includes(key)) {
      // the unit sets these on an empty pattern only; here the loop follows them and notes past its end go
      const len = D.patternTicks(m), late = m.events.filter((e) => e.tick >= len).length;
      m.events = m.events.filter((e) => e.tick < len);
      m.length = m.events.length || m.length ? len : 0;
      st.sel = null;
      commit(m, late ? `${late} note${late > 1 ? 's' : ''} past the new end left out.` : null);
      return;
    }
    commit(m);
  }

  // ---------------------------------------------------------------- unit functions
  async function erase() {
    if (!(await confirmDialog('Erase pattern', `Erase pattern ${pp2(st.n)} (here, until you send)? As ERASE PATTERN does: no notes, 4/4, one measure, error correct 1/16, swing 50 %.`, 'Erase', true))) return;
    st.sel = null;
    setMemory(g, D.replacePattern(memoryOf(g), st.n, D.EMPTY_PATTERN));
  }
  async function copyOrAppend(append) {
    const pats = D.parseMemory(memoryOf(g)).patterns;
    const r = await formDialog(append ? 'Append to a pattern' : 'Copy to a pattern', [{ key: 'to', label: append ? 'Append to the end of pattern' : 'Copy to pattern', type: 'select', value: String(st.n === 0 ? 1 : 0),
      options: Array.from({ length: D.USER }, (_, k) => ({ value: String(k), label: `${pp2(k)} (${patternSummary(pats[k])})` })) }], append ? 'Append' : 'Copy');
    if (!r) return;
    const to = Number(r.to), src = pats[st.n], dst = pats[to];
    let bytes;
    if (!append || (!dst.events.length && !dst.length)) bytes = src.bytes; // COPY, or APPEND to an empty pattern
    else {
      // APPEND (as the unit does it): the destination's notes, then this pattern's after the destination's end; the
      // destination keeps its settings (the shown time signature does not change)
      const a = model(dst), b = model(src);
      a.events = [...a.events, ...b.events.map((e) => ({ ...e, tick: e.tick + dst.length }))];
      a.length = dst.length + src.length;
      bytes = D.encodePattern(a);
    }
    try {
      setMemory(g, D.replacePattern(memoryOf(g), to, bytes));
      toast(`Pattern ${pp2(st.n)} ${append ? 'appended to' : 'copied to'} ${pp2(to)}.`, 'good', 3000);
    } catch (err) { toast(err.message, 'warn', 6000); }
  }

  // ---------------------------------------------------------------- MIDI files
  function exportMidi() {
    const m = model(), len = lengthOf(m);
    const events = [];
    for (const e of m.events) {
      const k = D.DRUMS[e.drum]?.send;
      if (k == null) continue;
      events.push({ tick: e.tick, bytes: [0x99, k, velocityOf(e)] }, { tick: e.tick + 6, bytes: [0x89, k, 64] });
    }
    events.sort((a, b) => a.tick - b.tick || (a.bytes[0] & 0xf0) - (b.bytes[0] & 0xf0));
    const tempo = Math.round(60e6 / 100);
    downloadBlob(writeSmf({ ppq: D.TICKS_PER_QUARTER, tempo, tracks: [{ name: `Drumtraks pattern ${pp2(st.n)}`, events, end: len }] }), `Drumtraks pattern ${pp2(st.n)}.mid`, 'audio/midi');
  }
  async function importMidi() {
    const [file] = await pickFiles('.mid,.midi');
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${file.name} is not a MIDI file`, 'warn', 4000); return; }
    const m = model();
    if (!m.length) m.length = D.patternTicks(m);
    const perQuarter = (smfTempo(bytes) || 500000) / 1e6;
    let outside = 0, late = 0;
    const evs = [];
    for (const n of smfNotes(bytes)) {
      if (!n.on) continue;
      const drum = D.drumOfKey(n.note);
      if (drum == null) { outside++; continue; }
      const tick = Math.round((n.time / perQuarter) * D.TICKS_PER_QUARTER);
      if (tick >= m.length) { late++; continue; }
      evs.push({ tick, drum, accent: (n.velocity || 0) >= ACCENT_VELOCITY });
    }
    m.events = evs.sort((a, b) => a.tick - b.tick);
    st.sel = null;
    commit(m);
    const said = [`${evs.length} notes`];
    if (outside) said.push(`${outside} on keys without a drum left out`);
    if (late) said.push(`${late} past the pattern's end left out`);
    toast(`Imported ${said.join('; ')}.`, 'info', 7000);
  }

  // ---------------------------------------------------------------- drawing
  function grid(m) {
    const r = resolution(m), len = lengthOf(m), tpb = D.ticksOfNote(m.beatNote), mt = m.beats * tpb;
    const cols = Math.max(1, Math.ceil(len / r));
    const W = cols * CW, H = DRUM_COUNT * RH;
    const parts = [];
    for (let row = 0; row < DRUM_COUNT; row++) parts.push(svg('rect', { x: 0, y: row * RH, width: W, height: RH, style: `fill: ${row % 2 ? 'color-mix(in oklab, var(--line) 35%, transparent)' : 'transparent'}` }));
    for (let c = 0; c <= cols; c++) {
      const t = c * r;
      const style = t % mt === 0 ? 'stroke: var(--muted); stroke-opacity: .8' : t % tpb === 0 ? 'stroke: var(--muted); stroke-opacity: .4' : 'stroke: var(--line); stroke-opacity: .6';
      parts.push(svg('line', { x1: c * CW, x2: c * CW, y1: 0, y2: H, style }));
    }
    let between = 0;
    m.events.forEach((e, i) => {
      const c = Math.floor(e.tick / r);
      if (e.tick % r) between++;
      const level = e.volume ?? 12;
      const hgt = Math.max(4, Math.round(((RH - 4) * (level + (e.accent ? 6 : 0))) / 21));
      const sel = st.sel === i;
      parts.push(svg('rect', { x: c * CW + 2 + (e.tick % r ? 3 : 0), y: e.drum * RH + (RH - 2 - hgt), width: CW - 4 - (e.tick % r ? 3 : 0), height: hgt, rx: 2,
        style: `fill: ${sel ? 'var(--good)' : e.accent ? 'var(--warn, var(--accent))' : 'var(--accent)'}; fill-opacity: ${e.tick % r ? 0.5 : 0.9}` },
      svg('title', `${drumLabel(e.drum).label} at ${location(m, e.tick)}${e.accent ? ', accented' : ''}${e.volume != null ? `, volume ${pp2(e.volume)}, tuning ${pp2(e.pitch)}` : ''}${e.tick % r ? ' (between steps)' : ''}`)));
    });
    const el = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, style: 'display:block; cursor:pointer', role: 'grid', 'aria-label': 'Notes: a row per drum, a column per step' }, ...parts);
    const cell = (ev) => { const b = el.getBoundingClientRect(); return { col: Math.floor((ev.clientX - b.left) / CW), row: Math.floor((ev.clientY - b.top) / RH) }; };
    el.addEventListener('click', (ev) => { const { col, row } = cell(ev); if (row >= 0 && row < DRUM_COUNT && col >= 0 && col < cols) toggle(row, col); });
    el.addEventListener('contextmenu', (ev) => { ev.preventDefault(); const { col, row } = cell(ev); if (row >= 0 && row < DRUM_COUNT && col >= 0 && col < cols) remove(row, col); });
    const labels = h('div', { style: `width:${LABEL_W}px; flex:none` }, D.DRUMS.map((_, d) => padLabelEl(drumLabel(d), 'div.small',
      { style: `height:${RH}px; line-height:${RH}px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis` })));
    return h('div.col',
      h('div.row', { style: 'align-items:flex-start; gap:8px; flex-wrap:nowrap' }, labels, h('div', { style: 'overflow-x:auto; flex:1; min-width:0' }, el)),
      between ? h('p.small.muted', `${between} note${between > 1 ? 's fall' : ' falls'} between the steps of this grid (drawn narrower): select a finer grid to edit ${between > 1 ? 'them' : 'it'}, or pick ${between > 1 ? 'them' : 'it'} in the list.`) : null);
  }

  const sel = (value, options, onchange, attrs = {}) => h('select', { ...attrs, onchange: (ev) => onchange(ev.target.value) }, options.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(value) }, t)));
  const num = (value, min, max, onchange, attrs = {}) => h('input', { type: 'number', min, max, value, style: 'width:5em', ...attrs,
    onchange: (ev) => { const v = Math.round(Number(ev.target.value)); if (Number.isFinite(v) && v >= min && v <= max) onchange(v); else { ev.target.value = value; toast(`From ${min} to ${max}.`, 'warn', 2500); } } });

  function settings(m) {
    const swingOk = m.beatNote === 1;
    return h('div.card', h('div.row', { style: 'flex-wrap:wrap; gap:12px' },
      h('label.field', { title: 'TIME SIGNATURE, its first two digits: beats per measure, 1-99' }, 'Beats per measure', num(m.beats, 1, 99, (v) => setting('beats', v))),
      h('label.field', { title: 'TIME SIGNATURE, set with INC / DEC: the beat\'s note value (the metronome plays on it)' }, 'Beat note', sel(m.beatNote, D.BEAT_NOTES.map((t, i) => [i, t]), (v) => setting('beatNote', Number(v)))),
      h('label.field', { title: '# OF MEASURES: 1-99' }, '# of measures', num(m.measures, 1, 99, (v) => setting('measures', v))),
      h('label.field', { title: 'ERROR CORRECT: where notes recorded on the unit land (it moves nothing already recorded)' }, 'Error correct', sel(m.errorCorrect, D.ERROR_CORRECT.map((t, i) => [i, t]), (v) => setting('errorCorrect', Number(v)))),
      h('label.field', { title: swingOk ? 'SWING %: how much longer the first eighth of each quarter plays' : 'SWING %: the unit changes and plays it only when the beat note is 1/4' }, 'Swing',
        sel(m.swing, D.SWING.map((t, i) => [i, `${t} %`]), (v) => setting('swing', Number(v)))),
      h('span.small.muted', { title: 'The pattern loops at its END: the time signature\'s length, unless patterns were appended to it' },
        m.length ? `Loop: ${m.length} ticks (${(m.length / (m.beats * D.ticksOfNote(m.beatNote))).toFixed(2).replace(/\.00$/, '')} measures)` : 'Empty: it stops at once when run')));
  }

  function notePanel(m) {
    const e = m.events[st.sel];
    if (!e) return h('p.small.muted', 'Click a cell to add a note or pick one; right-click a cell to delete its notes.');
    const len = lengthOf(m);
    const own = e.volume != null;
    const levels = [['mix', 'Mix (the instrument\'s own)'], ...Array.from({ length: 16 }, (_, i) => [i, pp2(i)])];
    return h('div.card',
      h('div.card-head', padLabelEl(drumLabel(e.drum), 'h2.grow'), h('span.small.muted', `at ${location(m, e.tick)}`),
        h('button.btn.small', { onclick: () => { const mm = model(); mm.events.splice(st.sel, 1); st.sel = null; commit(mm); } }, 'Delete note')),
      h('div.row', { style: 'flex-wrap:wrap; gap:12px' },
        h('label.field', { title: `Ticks from the pattern's start (24 a quarter note), 0-${len - 1}` }, 'Tick', num(e.tick, 0, len - 1, (v) => editSelected((x) => { x.tick = v; }))),
        h('label.field', 'Drum', sel(e.drum, D.DRUMS.map((_, d) => [d, drumLabel(d).label]), (v) => editSelected((x) => { x.drum = Number(v); }))),
        h('label.field', { title: 'ACCENT: 80 more volume units on the hit' }, 'Accent', sel(e.accent ? 1 : 0, [[0, 'Off'], [1, 'On']], (v) => editSelected((x) => { x.accent = v === '1'; }))),
        h('label.field', { title: 'The hit\'s own volume, recorded with it (PER INSTRUMENT VOLUME in RECORD MODE): Mix plays it at the instrument\'s volume' }, 'Volume',
          sel(own ? e.volume : 'mix', levels, (v) => editSelected((x) => { if (v === 'mix') { delete x.volume; delete x.pitch; } else { x.volume = Number(v); x.pitch ??= 8; } }))),
        h('label.field', { title: 'The hit\'s own tuning, recorded with it (PER INSTRUMENT TUNING in RECORD MODE): Mix plays it at the instrument\'s tuning' }, 'Tuning',
          sel(own ? e.pitch : 'mix', levels, (v) => editSelected((x) => { if (v === 'mix') { delete x.volume; delete x.pitch; } else { x.pitch = Number(v); x.volume ??= 12; } })))),
      own ? h('p.small.muted', 'A note with its own volume and tuning keeps both (3 bytes); Mix on either plays it at the instrument\'s settings (2 bytes).') : null);
  }

  function list(m) {
    return h('details', h('summary.small', `All notes (${m.events.length})`),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', ['Location', 'Tick', 'Drum', 'Accent', 'Volume', 'Tuning'].map((x) => h('th', x)))),
        h('tbody', m.events.map((e, i) => h('tr', { onclick: () => { st.sel = i; render(); }, style: st.sel === i ? 'background: color-mix(in oklab, var(--good) 20%, transparent)' : '' },
          h('td.mono', location(m, e.tick)), h('td.mono', String(e.tick)), padLabelEl(drumLabel(e.drum), 'td'), h('td', e.accent ? 'On' : ''),
          h('td', e.volume != null ? pp2(e.volume) : 'Mix'), h('td', e.pitch != null ? pp2(e.pitch) : 'Mix')))))));
  }

  function render() {
    const mem = memoryOf(g), parsed = D.parseMemory(mem), p = parsed.patterns[st.n], m = model(p);
    if (st.sel != null && !m.events[st.sel]) st.sel = null;
    const resIndex = st.res ?? p.errorCorrect;
    clear(root);
    root.append(
      h('div.row.obj-head', { style: 'flex-wrap:wrap; gap:8px' },
        h('h1.grow', 'Patterns'),
        h('label.row', h('span.muted', 'Pattern'), sel(st.n, Array.from({ length: D.USER }, (_, k) => [k, `${pp2(k)} (${patternSummary(parsed.patterns[k])})`]), (v) => { st.n = Number(v); st.sel = null; render(); })),
        h('label.row', { title: 'The grid\'s step (the pattern\'s own ERROR CORRECT value until another is selected)' }, h('span.muted', 'Grid'),
          sel(resIndex, D.ERROR_CORRECT.map((t, i) => [i, t]), (v) => { st.res = Number(v); render(); })),
        U.el, ...memoryButtons(g)),
      shortNote(`Pattern ${pp2(st.n)} of the Drumtraks's memory: ${patternSummary(p)}. Changes stay here until you send (the Drumtraks takes all patterns and songs at once). MIDI files: 24 ticks a quarter note, channel 10, the drums on the keys the Drumtraks sends (36 Bass, 40 Snare ...).`),
      settings(m),
      grid(m),
      notePanel(m),
      list(m),
      h('div.row', { style: 'flex-wrap:wrap; gap:8px; margin-top:8px' },
        h('button.btn', { onclick: () => copyOrAppend(false), title: 'COPY/APPEND TO onto an empty pattern: the same pattern under another number' }, 'Copy to...'),
        h('button.btn', { onclick: () => copyOrAppend(true), title: 'COPY/APPEND TO onto a pattern with notes: this pattern after its end (it keeps its own time signature)' }, 'Append to...'),
        h('button.btn', { onclick: erase }, 'Erase pattern'),
        h('button.btn', { onclick: exportMidi }, 'Export MIDI file'),
        h('button.btn', { onclick: importMidi, title: `Notes on the Drumtraks's keys (35-58) replace this pattern's notes; velocities of ${ACCENT_VELOCITY} or more come in accented` }, 'Import MIDI file')));
  }

  const off = g.on?.('object', (key) => { if (key === 'memory') U.changed(); if (key === 'memory') render(); });
  render();
  return { destroy() { off?.(); U.destroy(); } };
}

export const _test = { velocityOf, ACCENT_VELOCITY };
