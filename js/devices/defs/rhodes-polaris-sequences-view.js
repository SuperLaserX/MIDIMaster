// Sequences page of the Rhodes Chroma Polaris: its 12 sequences read from the unit or from a file. One is open at a time: tempo, first
// program, what follows it, its notes; MIDI file out and in; send, play and stop. The format is in rhodes-polaris-common.js.
import { h, svg, clear, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../core/ui/dom.js';
import { sysexMessages, smfNotes, smfTempo, writeSmf, isSmf } from '../../core/midi/smf.js';
import { noteName } from '../../core/music.js';
import { objectApi } from '../generic/objects.js';
import { programChoices } from '../generic/program-list.js';
import { readPieces, viaApi, asks, whole, panelReady, beforeWrite, ch, programObj, demoSequence } from './rhodes-chroma-polaris.js';
import * as P from './rhodes-polaris-common.js';

const LOW = 9, HIGH = 120; // the notes that the unit can hold
const state = { list: Array(P.SEQUENCES).fill(null), read: Array(P.SEQUENCES).fill(null), open: 0, from: '' }; // read: what the unit held when it was read
const signed8 = (v) => (v > 127 ? v - 256 : v);

/** One sequence as a MIDI file: notes, sustain, levers, pressure, programs and the parameters as the unit's own controllers. */
export function toSmf(s, name, channel = 0) {
  const events = P.sequenceNotes(s).flatMap((n) => [{ tick: n.start, bytes: [0x90 | channel, n.note, Math.max(1, n.velocity)] }, { tick: Math.max(n.end, n.start + 1), bytes: [0x80 | channel, n.note, 64] }]);
  for (const e of s.events) {
    const put = (...bytes) => events.push({ tick: e.tick, bytes: [bytes[0] | channel, ...bytes.slice(1)] });
    if (e.msg === 0x0c && (e.value === 0x7f || e.value === 0xff)) put(0xb0, 64, e.value === 0x7f ? 127 : 0);
    else if (e.msg === 0x7f && e.value >= 1 && e.value <= 127) put(0xc0, e.value);
    else if (e.msg === 0xfe) { const v = Math.max(0, Math.min(16383, 8192 + signed8(e.value) * 64)); put(0xe0, v & 127, v >> 7); } else if (e.msg === 0xfd) put(0xb0, 1, e.value & 127);
    else if (e.msg === 0xfc) put(0xd0, e.value >> 1); else if (e.msg === 0xff) put(0xb0, 0, e.value >> 1);
    else if (e.msg >= 0x80 && e.msg < 0xb2) { const n = e.msg - 0x80, key = Object.keys(P.FIELD).find((k) => P.FIELD[k].n === n); if (key) put(0xb0, n < 30 ? n + 2 : n + 66, (key === 'volume' || key === 'pedal' ? e.value >> 1 : e.value) & 127); }
  }
  events.sort((a, b) => a.tick - b.tick || (a.bytes[0] >> 4) - (b.bytes[0] >> 4)); // at one tick the note offs go first
  return writeSmf({ ppq: P.TICKS, tempo: Math.round(60e6 / (s.tempo || 120)), tracks: [{ name, events, end: s.ticks }] });
}
/** The notes of a MIDI file as a sequence: {data, notes, moved, tempo}. All channels go together: a sequence has one sound. */
export function fromSmf(bytes, { program = 1, chain = 0, cue = false } = {}) {
  const us = smfTempo(bytes) || 500000, on = new Map(), events = []; let last = 0, moved = 0, notes = 0;
  const off = (note, tick) => { events.push({ tick, msg: note + 4, value: 0x60 }); on.delete(note); };
  for (const n of smfNotes(bytes)) {
    const tick = Math.round((n.time * 1e6 * P.TICKS) / us); let note = n.note; while (note < LOW) note += 12; while (note > HIGH) note -= 12; last = Math.max(last, tick);
    if (n.on) { if (note !== n.note) moved++; if (on.has(note)) off(note, tick); on.set(note, tick); events.push({ tick, msg: note + 4, value: Math.max(0, Math.min(63, n.velocity >> 1)) }); notes++; } else if (on.has(note)) off(note, Math.max(tick, on.get(note) + 1));
  }
  for (const [note, start] of [...on]) off(note, Math.max(last, start + 1));
  const bar = 4 * P.TICKS, end = Math.max(...events.map((e) => e.tick), 0), tempo = Math.round(60e6 / us);
  return { notes, moved, tempo, data: P.encodeSequence({ tempo, program, chain, cue, events, ticks: Math.max(bar, Math.ceil(end / bar) * bar) }) };
}
const TEMPO_LIMITS = [30, 360];

/** The panel way: UPPER FUNCTION, F and the number select it. PLAY waits for the metronome; the second PLAY starts that. */
export const playMsgs = (c, n) => [P.KEY.upper, P.KEY.letter('F'), P.KEY.number(n), P.KEY.play, P.KEY.play].map((k) => P.press(c, k));
/** Stop mode with the metronome off. STOP alone is not enough: in stop mode it starts the metronome. */
export async function toStop(api, c) {
  const ask = viaApi(api);
  for (let k = 0; k < 3; k++) {
    const { bytes } = await readPieces(ask, c, P.RAM, [[P.METRONOME - 4, 1]]), stopped = await ask(...asks.lamp(c, P.KEY.stop));
    if (stopped && !bytes[0]) return;
    api.send([P.press(c, P.KEY.stop)]); await api.g.client?.drain?.();
  }
}

export function sequencesView(root, g) {
  const S = state; let alive = true;
  const api = () => objectApi(g, programObj), c = () => ch(g.ctx), seqName = (n) => `Sequence ${n + 1}`;
  const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
  const busy = async (text, run) => { g.setBusy?.(1, text); try { await run(); } catch (err) { g.error(err, 'Sequences'); } finally { g.setBusy?.(0); render(); } };
  const readOne = async (n) => { const { size, bytes } = await readPieces(viaApi(api()), c(), P.SEQUENCE + n, whole); return size ? bytes : null; };

  const readAll = () => busy('Reading the sequences', async () => {
    if (S.list.some((d, n) => d && !same(d, S.read[n])) && !(await confirmDialog('Get from device', 'Sequences that you changed here and did not send are replaced.', 'Get', true))) return;
    for (let n = 0; n < P.SEQUENCES; n++) { const d = await readOne(n); S.list[n] = d; S.read[n] = d; }
    S.from = 'read from the Polaris'; if (!S.list[S.open]) S.open = Math.max(0, S.list.findIndex(Boolean));
    toast(S.list.some(Boolean) ? 'Sequences read' : 'The Polaris has no sequences', 'good', 2000);
  });
  async function send(n) {
    const a = api(), d = S.list[n]; if (!a.needsConnection({ both: true })) return;
    await busy('Sending the sequence', async () => {
      const there = await readOne(n);
      if (there && !same(there, d) && !(await confirmDialog(`Send sequence ${n + 1}`, `This replaces sequence ${n + 1} in the Polaris.`, 'Replace', true))) return;
      const msgs = P.sequenceMsgs(c(), n + 1, d); if (!(await beforeWrite(a, msgs))) return;
      a.send(msgs); await g.client?.drain?.();
      const back = await readOne(n); S.read[n] = back;
      toast(same(back, d) ? `Sequence ${n + 1} sent and read back unchanged` : back ? 'The Polaris did not keep the sequence as sent.' : 'The Polaris has no room for this sequence.', same(back, d) ? 'good' : 'warn', same(back, d) ? 2500 : 7000);
    });
  }
  const play = (n) => busy('Starting the sequence', async () => {
    const a = api(); if (!a.needsConnection({ both: true })) return; await panelReady(a, viaApi(a), c()); await toStop(a, c()); a.send(playMsgs(c(), n + 1));
  });
  const stop = () => busy('Stopping the sequence', async () => { const a = api(); if (a.needsConnection({ both: true })) await toStop(a, c()); });

  function save() { downloadBlob(Uint8Array.from(S.list.flatMap((d, n) => (d ? P.sequenceMsgs(0, n + 1, d).flat() : []))), `${safeFileName('Chroma Polaris')} sequences.syx`); }
  async function load() {
    const [f] = await pickFiles('.syx,.mid,.midi'); if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (isSmf(bytes) && smfNotes(bytes).length) { into(S.open, bytes, f.name); return; }
    const found = P.writes(sysexMessages(bytes).flatMap((m) => P.splitParts(m))).filter((x) => x.object >= P.SEQUENCE && x.object < P.SEQUENCE + P.SEQUENCES && P.isSequence(x.data));
    if (!found.length) { toast(`No sequences of the Polaris in ${f.name}`, 'warn', 5000); return; }
    for (const x of found) S.list[x.object - P.SEQUENCE] = Uint8Array.from(x.data);
    S.open = found[0].object - P.SEQUENCE; S.from = f.name; render();
  }
  function into(n, bytes, file) {
    const old = S.list[n] ? P.decodeSequence(S.list[n]) : {}, r = fromSmf(bytes, old);
    if (!r.notes) { toast(`No notes in ${file}`, 'warn', 4000); return; }
    S.list[n] = r.data; toast(`${r.notes} notes imported${r.moved ? `; ${r.moved} moved by octaves` : ''}`, 'info', 4000); render();
  }
  async function importInto(n) {
    const [f] = await pickFiles('.mid,.midi'); if (!f) return; const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${f.name} is not a MIDI file`, 'warn', 4000); return; } into(n, bytes, f.name);
  }

  // ---------------------------------------------------------------- drawing
  const option = (v, label, now) => h('option', { value: v, selected: v === now }, label);
  const where = (t) => `${Math.floor(t / (4 * P.TICKS)) + 1}.${(Math.floor(t / P.TICKS) % 4) + 1}.${String(t % P.TICKS).padStart(2, '0')}`;
  function roll(s, notes) {
    const W = 960, H = 170, lo = Math.min(...notes.map((n) => n.note)) - 2, hi = Math.max(...notes.map((n) => n.note)) + 2, span = Math.max(1, s.ticks), X = (t) => (t / span) * W, rowH = H / (hi - lo + 1), Y = (n) => H - (n - lo + 1) * rowH, grid = [];
    if (span / P.TICKS < 200) for (let t = P.TICKS, k = 1; t < span; t += P.TICKS, k++) grid.push(svg('line', { x1: X(t), x2: X(t), y1: 0, y2: H, class: k % 4 ? 'grid-minor' : 'grid-major' }));
    for (let n = Math.ceil(lo / 12) * 12; n <= hi; n += 12) grid.push(svg('line', { x1: 0, x2: W, y1: Y(n) + rowH, y2: Y(n) + rowH, class: 'grid-major' }));
    return svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'motion-draw seq-roll', role: 'img', 'aria-label': `${notes.length} notes` }, ...grid,
      ...notes.map((n) => svg('rect', { x: X(n.start), y: Y(n.note), width: Math.max(1.5, X(n.end) - X(n.start)), height: Math.max(1, rowH - 1), class: 'seq-note t0' }, svg('title', `${noteName(n.note)}, ${where(n.start)}, ${((n.end - n.start) / P.TICKS).toFixed(2)} beats`))));
  }
  const paramLabel = (n) => { const key = Object.keys(P.FIELD).find((k) => P.FIELD[k].n === n), p = programObj.params.find((x) => x.key === key); return p ? `${p.group}: ${p.label}` : `Parameter ${n}`; };
  const eventText = (e) => {
    if (e.msg >= 13 && e.msg <= 0x7c) { const on = e.value < 0x40 || e.value >= 0xc0; return [`Note ${noteName(e.msg - 4)}`, on ? `velocity ${(e.value & 63) * 2 + 1}` : 'off']; }
    if (e.msg >= 0x80 && e.msg < 0xb2) return [paramLabel(e.msg - 0x80), String(e.value)];
    if (e.msg === 0x0c) return e.value === 1 ? ['End', ''] : ['Sustain pedal', e.value === 0x7f ? 'down' : 'up'];
    if (e.msg === 0x7f) return ['Program', e.value >= 1 && e.value <= P.PROGRAMS ? P.programLabel(e.value) : String(e.value)];
    return [{ 0xfe: 'Pitch bend', 0xfd: 'Mod lever', 0xfc: 'Pressure', 0xff: 'Volume' }[e.msg] ?? `Message ${e.msg}`, String(e.msg === 0xfe ? signed8(e.value) : e.value)];
  };
  function eventList(s) {
    const box = h('details', h('summary.small', `Events (${s.events.length})`));
    box.addEventListener('toggle', () => {
      if (!box.open || box.querySelector?.('table')) return;
      box.append(h('div.table-wrap', h('table.list', h('thead', h('tr', ['Bar.beat.tick', 'Event', 'Value'].map((x) => h('th', x)))), h('tbody', s.events.slice(0, 3000).map((e) => { const [a, b] = eventText(e); return h('tr', h('td.mono', where(e.tick)), h('td', a), h('td', b)); })))));
      if (s.events.length > 3000) box.append(h('p.small.muted', 'The first 3000 are shown.'));
    });
    return box;
  }
  const head = (n, x) => { S.list[n] = P.withHeader(S.list[n], x); render(); };
  function card(n) {
    const d = S.list[n], importButton = h('button.btn.small', { onclick: () => importInto(n) }, 'Import MIDI file');
    if (!d) return h('div.card', h('div.card-head', h('h2.grow', seqName(n)), importButton), h('p.small.muted', 'Empty.'));
    const s = P.decodeSequence(d), notes = P.sequenceNotes(s), names = programChoices(g.ctx, { object: 'program', values: Array.from({ length: P.PROGRAMS }, (_, i) => i + 1), label: P.programLabel, slot: (v) => [Math.floor((v - 1) / 12), (v - 1) % 12] });
    return h('div.card',
      h('div.card-head', h('h2.grow', seqName(n)),
        h('button.btn.small.primary', { onclick: () => send(n) }, 'Send'), h('button.btn.small', { title: 'Selects and starts the sequence that is in the Polaris', onclick: () => play(n) }, 'Play'), h('button.btn.small', { onclick: stop }, 'Stop'),
        h('button.btn.small', { onclick: () => downloadBlob(toSmf(s, seqName(n)), `Chroma Polaris ${seqName(n).toLowerCase()}.mid`, 'audio/midi') }, 'Export MIDI file'), importButton),
      h('div.row',
        h('label.field', { title: '0 keeps the tempo of the unit' }, h('span', 'Tempo'), h('input', { type: 'number', min: 0, max: TEMPO_LIMITS[1], value: Math.round(s.tempo), 'aria-label': 'Tempo', style: 'width:5em', onchange: (e) => { const v = Math.round(Number(e.target.value) || 0); head(n, { tempo: v ? Math.max(TEMPO_LIMITS[0], Math.min(TEMPO_LIMITS[1], v)) : 0 }); } })),
        h('label.field', h('span', 'First program'), h('select', { 'aria-label': 'First program', onchange: (e) => head(n, { program: Number(e.target.value) }) }, names.map(([v, l]) => option(v, l, s.program)))),
        h('label.field', h('span', 'Next sequence'), h('select', { 'aria-label': 'Next sequence', onchange: (e) => head(n, { chain: Number(e.target.value) }) }, option(0, 'None', s.chain), S.list.map((_, k) => option(k + 1, String(k + 1), s.chain)))),
        h('label.field', { title: 'The next sequence waits for PLAY' }, h('span', 'Stop at the end'), h('input', { type: 'checkbox', checked: s.cue, onchange: (e) => head(n, { cue: e.target.checked }) })),
        h('span.small.muted', `${(s.ticks / P.TICKS).toFixed(s.ticks % P.TICKS ? 2 : 0)} beats, ${notes.length} note${notes.length === 1 ? '' : 's'}`)),
      notes.length ? roll(s, notes) : h('p.small.muted', 'No notes.'), eventList(s));
  }
  function render() {
    if (!alive) return; clear(root); const any = S.list.some(Boolean), changed = S.list.some((d, n) => d && !same(d, S.read[n]));
    root.append(
      h('div.row.obj-head', h('h1.grow', 'Sequences', h('span.muted', any && S.from ? `  ${S.from}${changed ? ' (not sent)' : ''}` : '')),
        h('button.btn.primary', { onclick: readAll }, 'Get from device'), any ? h('button.btn', { onclick: save }, 'Save .syx') : null, h('button.btn', { onclick: load }, 'Load file')),
      shortNote('Changes stay in the editor until you press Send. The Polaris takes a sequence into an empty place, or over one of the same length. To replace a longer or shorter one, erase it on the unit first: UPPER FUNCTION, G and its number.'),
      h('div.card', h('div.table-wrap', h('table.list', h('thead', h('tr', ['Sequence', 'Beats', 'Tempo', 'Program', 'Next', 'Notes'].map((x) => h('th', x)))),
        h('tbody', S.list.map((d, n) => {
          const s = d && P.decodeSequence(d);
          return h('tr', { class: n === S.open ? 'sel' : '' }, h('td', h('button.btn.small', { 'aria-pressed': n === S.open, 'aria-label': seqName(n), onclick: () => { S.open = n; render(); } }, String(n + 1))),
            ...(s ? [(s.ticks / P.TICKS).toFixed(0), s.tempo ? s.tempo.toFixed(0) : 'As set', s.program >= 1 && s.program <= P.PROGRAMS ? P.programLabel(s.program) : '', s.chain ? String(s.chain) : '', String(P.sequenceNotes(s).length)] : ['Empty', '', '', '', '']).map((x) => h('td', x)));
        }))))),
      card(S.open));
  }
  const off = g.on?.('names', (key) => { if (key === 'program') render(); });
  render();
  return { destroy() { alive = false; off?.(); } };
}
export const _test = { state, demoSequence };
