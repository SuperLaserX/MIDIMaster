// The TOM's Patterns page: its 100 patterns (00-99) from the program memory (seq-tom-ui.js), each with the settings
// its PATTERN functions set (Time Signature, Number of Measures, Improv %, Stack) and its notes on a grid (a row per
// sound, named as the panel's pads: drum-pads.js; a column per step of a chosen note value), each note's pan, tuning,
// volume, reverse and improv flag (the three bytes a note takes), Copy/Append to, Reframe and Erase Pattern as the
// unit does them, MIDI files out and in. Times are the unit's: 24 ticks a quarter note.
import { h, svg, clear, toast, downloadBlob, pickFiles, shortNote, confirmDialog, formDialog } from '../../core/ui/dom.js';
import { writeSmf, smfNotes, smfTempo, isSmf } from '../../core/midi/smf.js';
import { padLabelEl } from './drum-pads.js';
import * as D from './seq-tom-data.js';
import { soundLabel, patternSummary } from './seq-tom.js';
import { memoryOf, setMemory, memoryButtons, memoryUndo, noteDefaults, pp2 } from './seq-tom-ui.js';

const CW = 16, RH = 18, LABEL_W = 120;
const st = { n: 0, res: 5, sel: null };
const ROWS = D.SOUNDS.length;
/** The velocity a note goes out with in a MIDI file: as the TOM sends it (volume x 16 + 8, 26CC). */
export const velocityOf = (e) => Math.min(127, (e.volume & 7) * 16 + 8);
/** The volume a received velocity gives (2367: velocity / 16 + 1, 7 at most). */
export const volumeOfVelocity = (v) => Math.min(7, (v >> 4) + 1);
const onOff = [[0, 'Off'], [1, 'On']];

export function patternsPage(root, g) {
  const U = memoryUndo(g, 'patterns', st);
  const pattern = () => D.parseMemory(memoryOf(g)).patterns[st.n];
  /** The pattern as an editable model: its settings and its notes. */
  const model = (p = pattern()) => ({ beats: p.beats, beatNote: p.beatNote, measures: p.measures, improv: p.improv, stack: p.stack, events: p.events.map((e) => ({ ...e })) });
  function commit(m, said) {
    try {
      setMemory(g, D.replacePattern(memoryOf(g), st.n, D.encodePattern(m)));
      if (said) toast(said, 'info', 3000);
    } catch (err) { toast(err.message, 'warn', 6000); }
  }
  const step = () => D.ERROR_TICKS[st.res];
  const location = (m, t) => {
    const tpb = D.BEAT_TICKS[m.beatNote], mt = m.beats * tpb;
    return `${Math.floor(t / mt) + 1}.${Math.floor((t % mt) / tpb) + 1}.${t % tpb}`;
  };

  // ---------------------------------------------------------------- editing
  function toggle(sound, col) {
    const m = model(), tick = col * step();
    const at = m.events.findIndex((e) => e.sound === sound && e.tick === tick);
    if (at >= 0) { st.sel = at; render(); return; }
    m.events.push({ tick, sound, improv: false, reverse: false, ...noteDefaults(g, sound) });
    m.events.sort((a, b) => a.tick - b.tick);
    st.sel = m.events.findIndex((e) => e.sound === sound && e.tick === tick);
    commit(m);
  }
  function remove(sound, col) {
    const m = model(), r = step();
    const before = m.events.length;
    m.events = m.events.filter((e) => !(e.sound === sound && e.tick >= col * r && e.tick < (col + 1) * r));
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
      const len = D.patternTicks(m), late = m.events.filter((e) => e.tick >= len).length;
      m.events = m.events.filter((e) => e.tick < len);
      st.sel = null;
      commit(m, late ? `${late} note${late > 1 ? 's' : ''} past the new end left out.` : null);
      return;
    }
    commit(m);
  }

  // ---------------------------------------------------------------- unit functions
  async function erase() {
    if (!(await confirmDialog('Erase pattern', `Erase pattern ${pp2(st.n)} (here, until you send)? As ERASE PATTERN does: it becomes empty.`, 'Erase', true))) return;
    st.sel = null;
    setMemory(g, D.replacePattern(memoryOf(g), st.n, Uint8Array.of(0)));
  }
  async function copyAppend() {
    const pats = D.parseMemory(memoryOf(g)).patterns;
    const r = await formDialog('Copy/Append to', [{ key: 'to', label: 'Pattern', type: 'select', value: String(st.n === 0 ? 1 : 0),
      options: Array.from({ length: D.COUNT }, (_, k) => ({ value: String(k), label: `${pp2(k)} (${patternSummary(pats[k])})` })) }], 'Copy/Append');
    if (!r) return;
    const to = Number(r.to), src = pats[st.n], dst = pats[to];
    if (to === st.n) { toast('Select another pattern.', 'warn', 3000); return; }
    const bytes = D.appendPattern(dst.bytes, src.bytes);
    if (!bytes) { toast(src.empty ? 'This pattern is empty.' : 'The TOM appends only onto a pattern of the same time signature, up to 99 measures.', 'warn', 5000); return; }
    try {
      setMemory(g, D.replacePattern(memoryOf(g), to, bytes));
      toast(`Pattern ${pp2(st.n)} ${dst.empty ? 'copied to' : 'appended to'} ${pp2(to)}.`, 'good', 3000);
    } catch (err) { toast(err.message, 'warn', 6000); }
  }
  async function reframe() {
    const m = model(), len = D.patternTicks(m);
    const r = await formDialog('Reframe', [{ key: 'at', label: `New start (tick 1-${len - 1})`, type: 'number', value: String(step()), min: 1, max: len - 1 }], 'Reframe');
    if (!r) return;
    const at = Math.round(Number(r.at));
    if (!(at > 0 && at < len)) { toast(`From 1 to ${len - 1}.`, 'warn', 3000); return; }
    m.events = D.reframeEvents(m.events, at, len);
    st.sel = null;
    commit(m, `Pattern ${pp2(st.n)} now starts at what was tick ${at}.`);
  }

  // ---------------------------------------------------------------- MIDI files
  function exportMidi() {
    const m = model(), len = D.patternTicks(m);
    const events = [];
    for (const e of m.events) {
      const k = D.SOUNDS[e.sound]?.key;
      events.push({ tick: e.tick, bytes: [0x99, k, velocityOf(e)] }, { tick: e.tick + 6, bytes: [0x89, k, 64] });
    }
    events.sort((a, b) => a.tick - b.tick || (a.bytes[0] & 0xf0) - (b.bytes[0] & 0xf0));
    downloadBlob(writeSmf({ ppq: D.TICKS_PER_QUARTER, tempo: Math.round(60e6 / D.exactBpm(D.POWER_ON_TEMPO)), tracks: [{ name: `TOM pattern ${pp2(st.n)}`, events, end: len }] }), `TOM pattern ${pp2(st.n)}.mid`, 'audio/midi');
  }
  async function importMidi() {
    const [file] = await pickFiles('.mid,.midi');
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${file.name} is not a MIDI file`, 'warn', 4000); return; }
    const m = model(), len = D.patternTicks(m);
    const perQuarter = (smfTempo(bytes) || 500000) / 1e6;
    let outside = 0, late = 0;
    const evs = [];
    for (const n of smfNotes(bytes)) {
      if (!n.on) continue;
      const sound = D.soundOfKey(n.note);
      if (sound == null) { outside++; continue; }
      const tick = Math.round((n.time / perQuarter) * D.TICKS_PER_QUARTER);
      if (tick >= len) { late++; continue; }
      evs.push({ tick, sound, improv: false, reverse: false, ...noteDefaults(g, sound), volume: volumeOfVelocity(n.velocity || 64) });
    }
    m.events = evs.sort((a, b) => a.tick - b.tick);
    st.sel = null;
    commit(m);
    const said = [`${evs.length} notes`];
    if (outside) said.push(`${outside} on keys without a sound left out`);
    if (late) said.push(`${late} past the pattern's end left out`);
    toast(`Imported ${said.join('; ')}.`, 'info', 7000);
  }

  // ---------------------------------------------------------------- drawing
  function grid(m) {
    const r = step(), len = D.patternTicks(m), tpb = D.BEAT_TICKS[m.beatNote], mt = m.beats * tpb;
    const cols = Math.max(1, Math.ceil(len / r));
    const W = cols * CW, H = ROWS * RH;
    const parts = [];
    for (let row = 0; row < ROWS; row++) parts.push(svg('rect', { x: 0, y: row * RH, width: W, height: RH, style: `fill: ${row === D.INTERNAL || row === D.TRIGGER ? 'color-mix(in oklab, var(--line) 60%, transparent)' : row % 2 ? 'color-mix(in oklab, var(--line) 35%, transparent)' : 'transparent'}` }));
    for (let c = 0; c <= cols; c++) {
      const t = c * r;
      const style = t % mt === 0 ? 'stroke: var(--muted); stroke-opacity: .8' : t % tpb === 0 ? 'stroke: var(--muted); stroke-opacity: .4' : 'stroke: var(--line); stroke-opacity: .6';
      parts.push(svg('line', { x1: c * CW, x2: c * CW, y1: 0, y2: H, style }));
    }
    let between = 0;
    m.events.forEach((e, i) => {
      const c = Math.floor(e.tick / r), off = e.tick % r;
      if (off) between++;
      const hgt = Math.max(3, Math.round(((RH - 4) * (e.volume + 1)) / 8));
      const sel = st.sel === i;
      const fill = sel ? 'var(--good)' : e.improv ? 'var(--warn, var(--accent))' : 'var(--accent)';
      parts.push(svg('rect', { x: c * CW + 2 + (off ? 3 : 0), y: e.sound * RH + (RH - 2 - hgt), width: CW - 4 - (off ? 3 : 0), height: hgt, rx: 2, style: `fill: ${fill}; fill-opacity: ${off ? 0.5 : 0.9}` },
        svg('title', `${soundLabel(e.sound).label} at ${location(m, e.tick)}: pan ${D.PAN_NAME[e.pan] ?? '?'}, tuning ${pp2(e.tuning)}, volume ${pp2(e.volume)}${e.reverse ? ', reversed' : ''}${e.improv ? ', improv' : ''}${off ? ' (between steps)' : ''}`)));
      if (e.reverse) parts.push(svg('line', { x1: c * CW + 3, x2: c * CW + CW - 3, y1: e.sound * RH + 3, y2: e.sound * RH + 3, style: 'stroke: var(--text); stroke-width: 1.5' }));
    });
    const el = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, style: 'display:block; cursor:pointer', role: 'grid', 'aria-label': 'Notes: a row per sound, a column per step' }, ...parts);
    const cell = (ev) => { const b = el.getBoundingClientRect(); return { col: Math.floor((ev.clientX - b.left) / CW), row: Math.floor((ev.clientY - b.top) / RH) }; };
    el.addEventListener('click', (ev) => { const { col, row } = cell(ev); if (row >= 0 && row < ROWS && col >= 0 && col < cols) toggle(row, col); });
    el.addEventListener('contextmenu', (ev) => { ev.preventDefault(); const { col, row } = cell(ev); if (row >= 0 && row < ROWS && col >= 0 && col < cols) remove(row, col); });
    const labels = h('div', { style: `width:${LABEL_W}px; flex:none` }, D.SOUNDS.map((_, s) => padLabelEl(soundLabel(s), 'div.small',
      { style: `height:${RH}px; line-height:${RH}px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis` })));
    return h('div.col',
      h('div.row', { style: 'align-items:flex-start; gap:8px; flex-wrap:nowrap' }, labels, h('div', { style: 'overflow-x:auto; flex:1; min-width:0' }, el)),
      between ? h('p.small.muted', `${between} note${between > 1 ? 's fall' : ' falls'} between the steps of this grid (drawn narrower): select a finer grid to edit ${between > 1 ? 'them' : 'it'}, or pick ${between > 1 ? 'them' : 'it'} in the list.`) : null);
  }

  const sel = (value, options, onchange, attrs = {}) => h('select', { ...attrs, onchange: (ev) => onchange(ev.target.value) }, options.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(value) }, t)));
  const num = (value, min, max, onchange, attrs = {}) => h('input', { type: 'number', min, max, value, style: 'width:5em', ...attrs,
    onchange: (ev) => { const v = Math.round(Number(ev.target.value)); if (Number.isFinite(v) && v >= min && v <= max) onchange(v); else { ev.target.value = value; toast(`From ${min} to ${max}.`, 'warn', 2500); } } });

  function settings(m, p) {
    return h('div.card', h('div.row', { style: 'flex-wrap:wrap; gap:12px' },
      h('label.field', { title: 'Time Signature (Pattern 11, "0404"): its first two digits, beats per measure, 01-63' }, 'Beats per measure', num(m.beats, 1, 63, (v) => setting('beats', v))),
      h('label.field', { title: 'Time Signature: its last two digits, the note value a beat lasts (04: a quarter note), set with < and >' }, 'Beat note', sel(m.beatNote, D.BEAT_NOTES.map((t, i) => [i, `${t} (1/${Number(t)})`]), (v) => setting('beatNote', Number(v)))),
      h('label.field', { title: 'Number of Measures (Pattern 10): 01-99' }, 'Number of measures', num(m.measures, 1, 99, (v) => setting('measures', v))),
      h('label.field', { title: 'Improv (Pattern 5, "0F50"): how often the improv notes play, 00-99 % of the passes (its on / off is the panel\'s improv recording)' }, 'Improv %', num(m.improv, 0, 99, (v) => setting('improv', v))),
      h('label.field', { title: 'Stack (Pattern 6, "5T0F" / "5Ton"): On lets a sound start again on another voice without cutting itself off; Off restarts it on its own voice (the two hi-hats share one)' }, 'Stack', sel(m.stack ? 1 : 0, onOff, (v) => setting('stack', v === '1'))),
      h('span.small.muted', { title: 'The TOM counts beats and measures and starts the pattern again after the last' },
        p.empty ? 'Empty: a note makes it a pattern' : `Loop: ${D.patternTicks(m)} ticks (${m.measures} measure${m.measures > 1 ? 's' : ''})`)));
  }

  function notePanel(m) {
    const e = m.events[st.sel];
    if (!e) return h('p.small.muted', 'Click a cell to add a note (with the sound\'s settings from the Instruments page) or pick one; right-click a cell to delete its notes.');
    const len = D.patternTicks(m);
    const values = (n) => Array.from({ length: n }, (_, i) => [i, pp2(i)]);
    return h('div.card',
      h('div.card-head', padLabelEl(soundLabel(e.sound), 'h2.grow'), h('span.small.muted', `at ${location(m, e.tick)}`),
        h('button.btn.small', { onclick: () => { const mm = model(); mm.events.splice(st.sel, 1); st.sel = null; commit(mm); } }, 'Delete note')),
      h('div.row', { style: 'flex-wrap:wrap; gap:12px' },
        h('label.field', { title: `Ticks from the pattern's start (24 a quarter note), 0-${len - 1}` }, 'Tick', num(e.tick, 0, len - 1, (v) => editSelected((x) => { x.tick = v; }))),
        h('label.field', 'Sound', sel(e.sound, D.SOUNDS.map((_, s) => [s, soundLabel(s).label]), (v) => editSelected((x) => { x.sound = Number(v); }))),
        h('label.field', { title: 'Instrument Pan as the note was recorded ("P  L", "P  C", "P  r")' }, 'Pan', sel(e.pan, D.PAN.map(([v, t]) => [v, `${t} (${D.PAN_NAME[v]})`]), (v) => editSelected((x) => { x.pan = Number(v); }))),
        h('label.field', { title: 'Instrument Tuning as the note was recorded ("T 16"): 00-31' }, 'Tuning', sel(e.tuning, values(32), (v) => editSelected((x) => { x.tuning = Number(v); }))),
        h('label.field', { title: 'Instrument Volume as the note was recorded ("U 05"): 00 is silent' }, 'Volume', sel(e.volume, values(8), (v) => editSelected((x) => { x.volume = Number(v); }))),
        h('label.field', { title: 'REVERSE: the sound plays backwards' }, 'Reverse', sel(e.reverse ? 1 : 0, onOff, (v) => editSelected((x) => { x.reverse = v === '1'; }))),
        h('label.field', { title: 'Recorded with Improv on: it plays only in the Improv % of the passes' }, 'Improv', sel(e.improv ? 1 : 0, onOff, (v) => editSelected((x) => { x.improv = v === '1'; })))),
      e.sound === D.TRIGGER ? h('p.small.muted', 'The Trigger Out pulses the TRIGGER OUT jack; volume and tuning 00 would make it a time filler, so keep one of them above 00.') : null);
  }

  function list(m) {
    return h('details', h('summary.small', `All notes (${m.events.length})`),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', ['Location', 'Tick', 'Sound', 'Pan', 'Tuning', 'Volume', 'Reverse', 'Improv'].map((x) => h('th', x)))),
        h('tbody', m.events.map((e, i) => h('tr', { onclick: () => { st.sel = i; render(); }, style: st.sel === i ? 'background: color-mix(in oklab, var(--good) 20%, transparent)' : '' },
          h('td.mono', location(m, e.tick)), h('td.mono', String(e.tick)), padLabelEl(soundLabel(e.sound), 'td'), h('td', D.PAN.find(([v]) => v === e.pan)?.[1] ?? '?'),
          h('td', pp2(e.tuning)), h('td', pp2(e.volume)), h('td', e.reverse ? 'On' : ''), h('td', e.improv ? 'On' : '')))))));
  }

  function render() {
    const mem = memoryOf(g), parsed = D.parseMemory(mem), p = parsed.patterns[st.n], m = model(p);
    if (st.sel != null && !m.events[st.sel]) st.sel = null;
    clear(root);
    root.append(
      h('div.row.obj-head', { style: 'flex-wrap:wrap; gap:8px' },
        h('h1.grow', 'Patterns'),
        h('label.row', h('span.muted', 'Pattern'), sel(st.n, Array.from({ length: D.COUNT }, (_, k) => [k, `${pp2(k)} (${patternSummary(parsed.patterns[k])})`]), (v) => { st.n = Number(v); st.sel = null; render(); })),
        h('label.row', { title: 'The grid\'s step (the TOM\'s Error Correct values; it is a panel setting, not kept with the pattern)' }, h('span.muted', 'Grid'),
          sel(st.res, D.ERROR_CORRECT.map((t, i) => [i, `1-${t}`]), (v) => { st.res = Number(v); render(); })),
        U.el, ...memoryButtons(g, render)),
      shortNote(`Pattern ${pp2(st.n)} of the TOM's memory: ${patternSummary(p)}. Changes stay here until you send (the TOM takes all patterns and songs at once). MIDI files: 24 ticks a quarter note, channel 10, the sounds on the keys the TOM sends (36 Bass, 40 Snare ...).`),
      settings(m, p),
      grid(m),
      notePanel(m),
      list(m),
      h('div.row', { style: 'flex-wrap:wrap; gap:8px; margin-top:8px' },
        h('button.btn', { onclick: copyAppend, title: 'Copy/Append to (Pattern 12): onto an empty pattern a copy; onto one of the same time signature this pattern after its end' }, 'Copy/Append to...'),
        h('button.btn', { onclick: reframe, title: 'Reframe (Pattern 7): the pattern starts at another point (the notes before it move to the end)' }, 'Reframe...'),
        h('button.btn', { onclick: erase }, 'Erase pattern'),
        h('button.btn', { onclick: exportMidi }, 'Export MIDI file'),
        h('button.btn', { onclick: importMidi, title: 'Notes on the TOM\'s keys (35-60) replace this pattern\'s notes, their velocity giving the volume' }, 'Import MIDI file')));
  }

  const off = g.on?.('object', (key) => { if (key === 'memory') U.changed(); if (key === 'memory' || key === 'mix') render(); });
  render();
  return { destroy() { off?.(); U.destroy(); } };
}
