// Sequences page of the Sequential Circuits Z80 synths (the Prophet-600 first): the sequencer memory read from the
// unit or a file, each sequence as notes in time (a piano roll and its events), exported to and imported from MIDI
// files, sent back. The model's codec (def.sequences: parse, build, request, frames) holds what the bytes mean; this
// file only shows them. See js/devices/defs/sequential-prophet-600.js (SEQUENCES).

import { h, svg, clear, toast, confirmDialog, downloadBlob, pickFiles, shortNote } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { sysexMessages, smfNotes, writeSmf, isSmf } from '../../core/midi/smf.js';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
const states = new Map(); // per model: { mem, seqs, dirty, from }

/** Key-down / key-up events as notes: [{ start, end, note }] (a note still down at the end lasts to `length`). */
export function notesOf(events, length) {
  const open = new Map();
  const out = [];
  for (const e of events) {
    if (e.down) { if (!open.has(e.note)) open.set(e.note, e.tick); continue; }
    if (open.has(e.note)) { out.push({ start: open.get(e.note), end: e.tick, note: e.note }); open.delete(e.note); }
  }
  for (const [note, start] of open) out.push({ start, end: Math.max(start, length), note });
  return out.sort((a, b) => a.start - b.start || a.note - b.note);
}

/** A sequence as a Standard MIDI File (channel 1, velocity 64), the unit's ticks as MIDI ticks at its speed. */
export function sequenceToSmf(seq, codec) {
  const ppq = 96;
  const tempo = Math.round(ppq * codec.tickMs * 1000 * (0x100 / (seq.speed || 0x100)));
  const events = seq.events.map((e) => ({ tick: e.tick, bytes: e.down ? [0x90, e.note, 64] : [0x80, e.note, 64] }));
  return writeSmf({ ppq, tempo, tracks: [{ name: `${codec.model} ${seq.label}`, events, end: seq.length }] });
}

/** The notes of a MIDI file as the unit's events (all channels; ticks of codec.tickMs from the first note). */
export function smfToEvents(bytes, codec) {
  const notes = smfNotes(bytes);
  if (!notes.length) return { events: [], length: 0, folded: 0 };
  const t0 = notes[0].time;
  const tick = (t) => Math.round(((t - t0) * 1000) / codec.tickMs);
  const events = notes.map((n) => ({ tick: tick(n.time), note: n.note, down: n.on }));
  const folded = new Set(notes.filter((n) => n.note < codec.lowNote || n.note > codec.highNote).map((n) => n.note)).size;
  const length = Math.max(0, ...events.map((e) => e.tick));
  return { events, length, folded };
}

export function sequencesView(root, g, codec) {
  const S = states.get(codec.model) || { mem: null, seqs: null, dirty: false, from: '' };
  states.set(codec.model, S);
  const model = g.entry?.model || codec.model;
  const setMem = (mem, from, dirty = false) => { S.mem = mem; S.seqs = codec.parse(mem); S.from = from; S.dirty = dirty; render(); };

  async function readMemory() {
    const reply = await g.client.request(Uint8Array.from(codec.request()), { match: (_m, r) => codec.isReply(r), timeout: 8000 });
    return codec.memoryOf(reply.raw ?? reply);
  }
  async function read() {
    g.setBusy?.(1, 'Reading the sequencer memory');
    try { setMem(await readMemory(), `read from the ${model}`); toast('Sequencer memory read', 'good', 2000); }
    catch (err) { g.error(err, 'Sequencer memory'); } finally { g.setBusy?.(0); }
  }
  async function send() {
    if (!S.mem) return;
    if (!(await confirmDialog('Send sequences', `Write both sequences to the ${model}? They replace the sequences stored there.`, 'Send', true))) return;
    sendOut(g, [codec.frameOf(S.mem)]);
    S.dirty = false;
    render();
    if (!g.client?.canHear) { toast('Sequences sent', 'good', 2000); return; }
    // read back: the unit can lose bytes of a load this long (see codec.note)
    g.setBusy?.(1, 'Checking what arrived');
    try {
      await new Promise((r) => setTimeout(r, 1500));
      const back = await readMemory();
      const same = back.length === S.mem.length && back.every((x, i) => x === S.mem[i]);
      toast(same ? 'Sequences sent and read back unchanged' : `The ${model} did not store the sequences whole (it may be too slow for a load this long): send again, or check them here after Get from device.`, same ? 'good' : 'warn', same ? 2500 : 9000);
      if (!same) setMem(back, `read back from the ${model} after sending`);
    } catch (err) { g.error(err, 'Sequencer memory (read back)'); } finally { g.setBusy?.(0); }
  }
  function save() {
    if (!S.mem) return;
    downloadBlob(Uint8Array.from(codec.frameOf(S.mem)), `${codec.model} sequences.syx`);
  }
  async function load() {
    const [f] = await pickFiles('.syx,.mid,.midi');
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const msg = sysexMessages(bytes).find((m) => codec.isReply(Array.from(m)));
    if (!msg) { toast(`No ${codec.model} sequencer memory in ${f.name}`, 'warn', 5000); return; }
    setMem(codec.memoryOf(Array.from(msg)), f.name);
  }
  function rebuild(change) {
    const seqs = S.seqs.map((s) => ({ events: s.events, length: s.length, speed: s.speed }));
    change(seqs);
    try { setMem(codec.build(seqs), S.from, true); } catch (err) { toast(err.message, 'warn', 7000); }
  }
  async function importInto(n) {
    const [f] = await pickFiles('.mid,.midi');
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${f.name} is not a MIDI file`, 'warn', 4000); return; }
    const r = smfToEvents(bytes, codec);
    if (!r.events.length) { toast(`No notes in ${f.name}`, 'warn', 4000); return; }
    rebuild((seqs) => { seqs[n] = { events: r.events, length: r.length, speed: 0x100 }; });
    if (r.folded) toast(`${r.folded} note${r.folded > 1 ? 's' : ''} outside ${noteName(codec.lowNote)}-${noteName(codec.highNote)} moved by octaves into the unit's range`, 'info', 6000);
  }
  function exportOf(seq) {
    downloadBlob(sequenceToSmf(seq, codec), `${codec.model} ${seq.label}.mid`, 'audio/midi');
  }

  function roll(seq) {
    const notes = notesOf(seq.events, seq.length);
    const W = 960, H = 160;
    if (!notes.length) return h('p.small.muted', 'Empty.');
    const lo = Math.min(...notes.map((n) => n.note)) - 2, hi = Math.max(...notes.map((n) => n.note)) + 2;
    const span = Math.max(1, seq.length, ...notes.map((n) => n.end));
    const X = (t) => (t / span) * W, Y = (n) => H - ((n - lo + 1) / (hi - lo + 1)) * H, rowH = H / (hi - lo + 1);
    const grid = [];
    const second = 1000 / codec.tickMs;
    for (let t = second; t < span; t += second) grid.push(svg('line', { x1: X(t), x2: X(t), y1: 0, y2: H, class: 'grid-minor' }));
    for (let n = Math.ceil(lo / 12) * 12; n <= hi; n += 12) grid.push(svg('line', { x1: 0, x2: W, y1: Y(n) + rowH, y2: Y(n) + rowH, class: 'grid-major' }));
    const bars = notes.map((n) => svg('rect', { x: X(n.start), y: Y(n.note), width: Math.max(1.5, X(n.end) - X(n.start)), height: Math.max(1, rowH - 1), class: 'seq-note' },
      svg('title', `${noteName(n.note)}: ${(n.start * codec.tickMs / 1000).toFixed(2)} s, ${((n.end - n.start) * codec.tickMs / 1000).toFixed(2)} s`)));
    return svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'motion-draw seq-roll' }, ...grid, ...bars);
  }
  function events(seq) {
    return h('details', h('summary.small', `Events (${seq.events.length})`),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', h('th', 'Tick'), h('th', 'Time'), h('th', 'Key'), h('th', ''))),
        h('tbody', seq.events.slice(0, 2000).map((e) => h('tr', h('td.mono', String(e.tick)), h('td.small.muted', `${(e.tick * codec.tickMs / 1000).toFixed(3)} s`),
          h('td', noteName(e.note)), h('td', e.down ? 'down' : 'up')))))));
  }
  function card(seq, n) {
    const secs = (seq.length * codec.tickMs / 1000).toFixed(2);
    const speed = seq.speed === 0x100 ? 'as recorded' : `${((seq.speed / 0x100) * 100).toFixed(0)}% (${seq.speed.toString(16).toUpperCase().padStart(4, '0')})`;
    const info = !seq.valid ? 'Empty (no valid start).' : !seq.events.length ? 'Empty.' : `${notesOf(seq.events, seq.length).length} notes, ${secs} s to the loop; speed ${speed}${seq.ended ? '' : '; no end found (the memory may be damaged)'}.`;
    return h('div.card',
      h('div.card-head', h('h2.grow', seq.label), h('span.small.muted', info),
        seq.valid && seq.events.length ? h('button.btn.small', { onclick: () => exportOf(seq) }, 'Export MIDI file') : null,
        h('button.btn.small', { onclick: () => importInto(n) }, 'Import MIDI file'),
        seq.events.length ? h('button.btn.small', { onclick: () => rebuild((seqs) => { seqs[n] = { events: [], length: 0, speed: 0x100 }; }) }, 'Clear') : null),
      seq.valid && seq.events.length ? roll(seq) : null,
      seq.valid && seq.events.length ? events(seq) : null);
  }

  function render() {
    clear(root);
    const used = S.seqs ? S.seqs.reduce((a, s) => a + (s.valid ? s.events.length + s.fillers + 1 : 0), 0) : 0;
    root.append(
      h('div.row.obj-head',
        h('h1.grow', 'Sequences', h('span.muted', S.mem ? `  ${S.from}${S.dirty ? ' (edited, not sent)' : ''}` : '')),
        h('button.btn.primary', { onclick: read }, 'Get from device'),
        S.mem ? h('button.btn', { onclick: send }, `Send to ${model}`) : null,
        S.mem ? h('button.btn', { onclick: save }, 'Save .syx') : null,
        h('button.btn', { onclick: load }, 'Load .syx')),
      shortNote(codec.note));
    if (!S.mem) {
      root.append(h('div.row', h('p.grow', 'Read the sequencer memory from the unit or load a .syx; a sequence can also start from a MIDI file.'),
        h('button.btn', { onclick: () => setMem(codec.build([{ events: [] }, { events: [] }]), 'new', true) }, 'Start empty')));
      return;
    }
    root.append(h('p.small', `Events used: ${used} of ${codec.capacity}.`), ...S.seqs.map(card));
  }

  render();
  return { destroy() {} };
}
