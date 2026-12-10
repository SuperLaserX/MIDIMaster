// The Tempest's Beat Events page: the notes of the beat on the Beat page (g.objectData.beat, dsi-tempest-beat.js) as
// a grid like the Tempest's own Beat Events screen (a row per sound, a column per time step at a chosen note value),
// each note's nine values as the Tempest shows them (its display routine 0x9D001D6C: dsi-tempest-beat-data.js NOTE),
// the list of all notes, MIDI files out and in, and Get / Send of the whole beat.
//
// A note sits on a step of 8 ticks (96 ticks a quarter note: 384 steps = 8 bars of 4/4); its 32nd-grid flag moves it 4
// ticks so straight 32nds fall between the steps (0x9D04AD2C, 0x9D04B9B4), its Time Shift moves it -7..+8 ticks.
// Pads are named as the Tempest's Beat Events rows name them: the pad and the Sound Type the Mixer gives it ("A1/Kick",
// 0x9D002CAC), the sound's own name after it, muted (B.padLabelOf); every render reads them from the beat.
import { h, svg, clear, toast, downloadBlob, pickFiles, shortNote, confirmDialog } from '../../core/ui/dom.js';
import { sendOut, objectApi } from '../generic/objects.js';
import { writeSmf, smfNotes, smfTempo, isSmf } from '../../core/midi/smf.js';
import * as B from './dsi-tempest-beat.js';
import { padLabelEl } from './drum-pads.js';
import { NOTE, BEAT } from './dsi-tempest-beat-data.js';

const SPB = [48, 24, 12, 6, 3]; // steps a beat for the Beat Value 1, 2, 4, 8, 16 (0x9D076930)
const RES = [['4th', 12], ['8th', 6], ['8T', 4], ['16th', 3], ['16T', 2], ['32nd', 1.5], ['32T', 1]]; // the Quantize values: steps a column
const FIRST_NOTE = 36; // pad A1 = MIDI note 36 (C2) ... B16 = 67 in MIDI files
const CW = 16, RH = 18, LABEL_W = 150;
const state = { res: null, sel: null };

/** The first step of column c at resolution r; 32nds fall between steps and take the 32nd-grid flag (0x9D04AD2C). */
function colStep(c, r) {
  if (r !== 1.5) return { step: c * r, grid32: 0 };
  if (c % 2 === 0) return { step: (3 * c) / 2, grid32: 0 };
  return { step: c % 4 === 1 ? (3 * c - 1) / 2 : (3 * c + 1) / 2, grid32: 1 };
}
const colOf = (step, r) => (r === 1.5 ? Math.round(step / 1.5) : Math.floor(step / r));
const withText = (el, t) => { el.append(t); return el; };
/** The tick of a note: its step x 8, the 32nd-grid flag's 4 ticks (0x9D04B9B4), its Time Shift. */
function tickOf(step, f, withShift = true) {
  let t = step * 8;
  if (f.grid32) t += step % 6 === 1 ? 4 : step % 6 === 5 ? -4 : 0;
  return t + (withShift ? f.timeShift - 7 : 0);
}

export function eventsView(root, g) {
  const obj = g.def.objects.find((o) => o.key === 'beat');
  const data = () => g.objectData.beat || (g.objectData.beat = B.initBeat());
  const set = (d) => g.setObjectData('beat', d); // the 'object' event redraws the page
  const model = g.entry?.model || 'Tempest';

  const geometry = (d) => {
    const nv = d[B.H.noteValue], beats = d[B.H.beats], bars = d[B.H.seqLen] + 1;
    const spb = SPB[nv] ?? 12;
    return { spb, beats, bars, steps: Math.min(B.STEPS, spb * beats * bars), tpb: spb * 8 };
  };
  const location = (d, tick) => {
    const { beats, tpb } = geometry(d);
    const t = Math.max(0, tick);
    return `${Math.floor(t / (tpb * beats)) + 1}.${Math.floor(t / tpb) % beats + 1}.${(t % tpb) + 1}`;
  };
  const resolution = (d) => {
    if (state.res != null) return state.res;
    const q = d[B.H.quantize];
    return RES[q]?.[1] ?? 3;
  };

  // ---------------------------------------------------------------- device and files
  async function getBeat() {
    try {
      const d = await obj.fetch(objectApi(g, obj));
      g.loadedKeys?.add('beat');
      set(d);
      toast('Beat received', 'good', 1500);
    } catch (err) { g.error(err, 'Beat'); }
  }
  async function sendBeat() {
    if (!(await confirmDialog('Send the beat', `Send the whole beat to the ${model}? It replaces the beat selected there (its settings, sounds and notes) in its RAM.`, 'Send'))) return;
    sendOut(g, [B.beatFrame(data())]);
    toast('Beat sent', 'good', 2000);
  }
  function exportMidi() {
    const d = data(), { steps } = geometry(d);
    const tempo = Math.round(60e6 / (B.tempoOf(d) / 10));
    const events = [];
    for (const e of B.eventsOf(d)) {
      const f = B.eventFields(e.w);
      if (!f.velocity) continue; // a note of velocity 0 does not play (0x9D04CAFC)
      const t = Math.max(0, tickOf(e.step, f));
      events.push({ tick: t, bytes: [0x99, FIRST_NOTE + f.sound, f.velocity] }, { tick: t + 4 * f.duration, bytes: [0x89, FIRST_NOTE + f.sound, 64] });
    }
    events.sort((a, b) => a.tick - b.tick || (a.bytes[0] & 0xf0) - (b.bytes[0] & 0xf0));
    downloadBlob(writeSmf({ ppq: 96, tempo, tracks: [{ name: `${model} ${B.beatName(d)}`, events, end: steps * 8 }] }), `${model} ${B.beatName(d) || 'beat'}.mid`, 'audio/midi');
  }
  async function importMidi() {
    const [file] = await pickFiles('.mid,.midi');
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${file.name} is not a MIDI file`, 'warn', 4000); return; }
    const d = data(), { steps } = geometry(d);
    const perQuarter = (smfTempo(bytes) || 500000) / 1e6;
    const open = new Map(), notes = [];
    for (const n of smfNotes(bytes)) {
      const k = `${n.channel}:${n.note}`;
      if (n.on) { if (!open.has(k)) open.set(k, n); continue; }
      const s = open.get(k);
      if (s) { notes.push({ note: s.note, velocity: s.velocity, on: s.time, off: n.time }); open.delete(k); }
    }
    for (const s of open.values()) notes.push({ note: s.note, velocity: s.velocity, on: s.time, off: s.time + perQuarter / 4 });
    let outside = 0, late = 0;
    const evs = [];
    for (const n of notes) {
      const pad = n.note - FIRST_NOTE;
      if (pad < 0 || pad > 31) { outside++; continue; }
      const tick = (n.on / perQuarter) * 96, step = Math.round(tick / 8);
      if (step >= steps) { late++; continue; }
      const shift = Math.max(-4, Math.min(3, Math.round(tick - step * 8))); // the panel's Time Shift range
      const duration = Math.max(1, Math.min(254, Math.round(((n.off - n.on) / perQuarter) * 24)));
      evs.push({ step, w: B.eventWords({ sound: pad, velocity: Math.max(1, Math.min(127, n.velocity || 100)), duration, tuning: 60, timeShift: 7 + shift, fx1: 0, fx2: 0, fx3: 0, fx4: 0, reverse: 0, grid32: 0, spare1: 0, spare3: 0 }) });
    }
    const out = B.withEvents(d, evs);
    const dropped = evs.length - B.eventCount(out);
    set(out);
    const said = [`${B.eventCount(out)} notes`];
    if (outside) said.push(`${outside} outside notes ${FIRST_NOTE}-${FIRST_NOTE + 31} left out`);
    if (late) said.push(`${late} past the beat's length left out`);
    if (dropped) said.push(`${dropped} left out (one note per sound and step, 8 a step)`);
    toast(`Imported ${said.join('; ')}. Send the beat to hear it.`, 'info', 7000);
  }

  // ---------------------------------------------------------------- editing
  function toggle(row, col) {
    const d = data(), r = resolution(d), { step, grid32 } = colStep(col, r);
    const evs = B.eventsOf(d);
    const at = evs.findIndex((e) => (e.w[0] & 31) === row && colOf(e.step, r) === col);
    if (at >= 0) { state.sel = { step: evs[at].step, sound: row }; render(); return; }
    const here = evs.filter((e) => e.step === step);
    if (here.length >= B.LANES) { toast('That step has 8 notes already (the most the Tempest keeps).', 'warn', 4000); return; }
    const w = B.newEvent(row);
    if (grid32) w[2] |= 1 << 14;
    state.sel = { step, sound: row };
    set(B.withEvents(d, [...evs, { step, w }]));
  }
  function remove(row, col) {
    const d = data(), r = resolution(d);
    const evs = B.eventsOf(d).filter((e) => !((e.w[0] & 31) === row && colOf(e.step, r) === col));
    if (state.sel?.sound === row) state.sel = null;
    set(B.withEvents(d, evs));
  }
  function editSelected(field, value) {
    const d = data(), evs = B.eventsOf(d);
    const e = evs.find((x) => x.step === state.sel?.step && (x.w[0] & 31) === state.sel.sound);
    if (!e) return;
    const f = B.eventFields(e.w);
    f[field] = value;
    e.w = B.eventWords(f);
    set(B.withEvents(d, evs));
  }

  // ---------------------------------------------------------------- drawing
  function grid(d) {
    const r = resolution(d), { steps, spb, beats } = geometry(d);
    const pads = Array.from({ length: 32 }, (_, s) => B.padLabelOf(d, s));
    const cols = Math.ceil(r === 1.5 ? steps / 1.5 : steps / r);
    const W = cols * CW, H = 32 * RH;
    const parts = [];
    for (let row = 0; row < 32; row++) parts.push(svg('rect', { x: 0, y: row * RH, width: W, height: RH, style: `fill: ${row % 2 ? 'color-mix(in oklab, var(--line) 35%, transparent)' : 'transparent'}` }));
    for (let c = 0; c <= cols; c++) {
      const s = colStep(c, r).step;
      const style = s % (spb * beats) === 0 ? 'stroke: var(--muted); stroke-opacity: .8' : s % spb === 0 ? 'stroke: var(--muted); stroke-opacity: .4' : 'stroke: var(--line); stroke-opacity: .6';
      parts.push(svg('line', { x1: c * CW, x2: c * CW, y1: 0, y2: H, style }));
    }
    for (const e of B.eventsOf(d)) {
      const f = B.eventFields(e.w), c = colOf(e.step, r);
      if (c >= cols) continue;
      const hgt = Math.max(3, Math.round(((RH - 4) * f.velocity) / 127));
      const sel = state.sel && state.sel.step === e.step && state.sel.sound === f.sound;
      parts.push(svg('rect', { x: c * CW + 2, y: f.sound * RH + (RH - 2 - hgt), width: CW - 4, height: hgt, rx: 2, style: `fill: ${sel ? 'var(--good)' : 'var(--accent)'}; fill-opacity: ${f.velocity ? 0.9 : 0.35}` },
        svg('title', `${pads[f.sound].text}, ${location(d, tickOf(e.step, f, false))}, velocity ${f.velocity}`)));
    }
    const el = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'tev-grid', style: 'display:block; cursor:pointer', role: 'grid', 'aria-label': 'Notes: a row per sound, a column per step' }, ...parts);
    const cell = (ev) => { const b = el.getBoundingClientRect(); return { col: Math.floor((ev.clientX - b.left) / CW), row: Math.floor((ev.clientY - b.top) / RH) }; };
    el.addEventListener('click', (ev) => { const { col, row } = cell(ev); if (row >= 0 && row < 32 && col >= 0 && col < cols) toggle(row, col); });
    el.addEventListener('contextmenu', (ev) => { ev.preventDefault(); const { col, row } = cell(ev); if (row >= 0 && row < 32 && col >= 0 && col < cols) remove(row, col); });
    const labels = h('div.tev-labels', { style: `width:${LABEL_W}px; flex:none` }, pads.map((lbl) => padLabelEl(lbl, 'div.tev-label.small',
      { style: `height:${RH}px; line-height:${RH}px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis` })));
    return h('div.row.tev-wrap', { style: 'align-items:flex-start; gap:8px; flex-wrap:nowrap' }, labels, h('div.tev-scroll', { style: 'overflow-x:auto; flex:1; min-width:0' }, el));
  }
  const fieldSelect = (label, field, value, opts, help) => h('label.field', { title: help || '' }, label,
    h('select', { onchange: (ev) => editSelected(field, Number(ev.target.value)) }, opts.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
  function notePanel(d) {
    const e = state.sel && B.eventsOf(d).find((x) => x.step === state.sel.step && (x.w[0] & 31) === state.sel.sound);
    if (!e) return h('p.small.muted', 'Click a cell to add a note or pick one; right-click a note to delete it.');
    const f = B.eventFields(e.w);
    const texts = (i, from, to) => Array.from({ length: to - from + 1 }, (_, k) => [from + k, NOTE[i].texts[from + k]]);
    const signed = (i) => Array.from({ length: 128 }, (_, k) => (k + 64) & 127).map((v) => [v, NOTE[i].texts[v]]);
    return h('div.card',
      h('div.card-head', withText(padLabelEl(B.padLabelOf(d, f.sound), 'h2.grow'), ` at ${location(d, tickOf(e.step, f, false))}`),
        h('span.small.muted', `step ${e.step + 1}`), h('button.btn.small', { onclick: () => { state.sel = null; set(B.withEvents(d, B.eventsOf(d).filter((x) => x !== e && !(x.step === e.step && (x.w[0] & 31) === f.sound)))); } }, 'Delete note')),
      h('div.params.tev-fields',
        fieldSelect(NOTE[0].name, 'velocity', f.velocity, texts(0, 0, 127), '0 does not play.'),
        fieldSelect(NOTE[1].name, 'duration', f.duration, texts(1, 1, 255), 'In 24ths of a quarter note; it gates the envelopes.'),
        fieldSelect(NOTE[2].name, 'tuning', f.tuning, texts(2, 0, Math.max(120, f.tuning)), 'Semitones.'),
        ...[3, 4, 5, 6].map((i) => fieldSelect(NOTE[i].name, `fx${i - 2}`, f[`fx${i - 2}`], signed(i), 'Moves this sound\'s Note FX destination (Beat page, Note FX).')),
        fieldSelect(NOTE[7].name, 'timeShift', f.timeShift, texts(7, 0, 15), 'Ticks earlier or later (the Tempest\'s panel sets -4..+3).'),
        fieldSelect(NOTE[8].name, 'reverse', f.reverse, texts(8, 0, 1)),
        fieldSelect('32nd grid', 'grid32', f.grid32, texts(9, 0, 1), 'Set by the Tempest for notes on the straight 32nd grid, which falls between its steps: the note plays 4 ticks later or earlier (no name on its screens).')),
      f.spare1 || f.spare3 ? h('p.small.muted', `Unused bits kept as read: word 2 bit 15 = ${f.spare1}, word 4 bits 14-15 = ${f.spare3} (the Tempest never sets or reads them).`) : null);
  }
  function list(d) {
    const evs = B.eventsOf(d);
    const pads = Array.from({ length: 32 }, (_, s) => B.padLabelOf(d, s));
    const hd = ['Location', 'Sound', NOTE[0].short, NOTE[1].short, NOTE[2].short, 'FX1', 'FX2', 'FX3', 'FX4', 'Shift', 'Rev', '32nd'];
    return h('details', h('summary.small', `All notes (${evs.length})`),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', hd.map((x) => h('th', x)))),
        h('tbody', evs.map((e) => {
          const f = B.eventFields(e.w);
          return h('tr', { onclick: () => { state.sel = { step: e.step, sound: f.sound }; render(); } },
            h('td.mono', location(d, tickOf(e.step, f, false))), padLabelEl(pads[f.sound], 'td'),
            ...[[0, f.velocity], [1, f.duration], [2, f.tuning], [3, f.fx1], [4, f.fx2], [5, f.fx3], [6, f.fx4], [7, f.timeShift], [8, f.reverse], [9, f.grid32]].map(([i, v]) => h('td', NOTE[i].texts[v] ?? String(v))));
        })))));
  }

  function render() {
    const d = data(), r = resolution(d), g2 = geometry(d);
    clear(root);
    root.append(
      h('div.row.obj-head',
        h('h1.grow', 'Beat Events', h('span.muted', `  ${B.beatName(d)}`)),
        h('label.row', h('span.muted', 'Columns'), h('select', { onchange: (ev) => { state.res = Number(ev.target.value); render(); } },
          RES.map(([t, v]) => h('option', { value: v, selected: v === r }, t)))),
        h('button.btn.primary', { onclick: getBeat, title: `Wait for the ${model}'s beat export (Save/Load, Export Beat in RAM over MIDI)` }, 'Get from device'),
        h('button.btn', { onclick: sendBeat }, 'Send to the current beat'),
        h('button.btn', { onclick: exportMidi }, 'Export MIDI file'),
        h('button.btn', { onclick: importMidi }, 'Import MIDI file'),
        h('button.btn', { onclick: async () => { if (await confirmDialog('Clear notes', 'Remove every note of this beat (here, until it is sent)?', 'Clear', true)) { state.sel = null; set(B.withEvents(d, [])); } } }, 'Clear notes')),
      shortNote(`The notes of the beat on the Beat page: ${B.tempoOf(d) / 10} BPM, ${g2.beats}/${BEAT[4].texts[d[B.H.noteValue]]}, ${g2.bars} bar${g2.bars > 1 ? 's' : ''}, ${B.eventCount(d)} notes (up to 8 a step). Changes stay here until the beat is sent. MIDI files: pad A1 = note ${FIRST_NOTE}, B16 = ${FIRST_NOTE + 31}, channel 10.`),
      grid(d), notePanel(d), list(d));
  }

  const off = g.on?.('object', (key) => { if (key === 'beat') render(); });
  render();
  return { destroy() { off?.(); } };
}
