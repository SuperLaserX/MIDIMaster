// Sequences page of the Sequential Circuits Z80 synths (the Prophet-600, the Six-Trak): the sequencer memory read from
// the unit or a file, each sequence as notes in time (a piano roll and its events, by track where the unit has
// tracks), exported to and imported from MIDI files, sent back; a unit's track programs and stacks as tables. The
// model's codec (def.sequences) holds what the bytes mean; this file only shows them:
//   { model, count, capacity, lowNote, highNote, ppq (MIDI file ticks a quarter), tracks (6 or 0), stacks (count),
//     request(), isReply(raw), memoryOf(raw), frameOf(mem), parse(mem) -> { sequences, stacks? } | [sequences],
//     build({ sequences, stacks }) | build(sequences), importSpeed(bpm) -> speed, tickMsOf(speed), note }
// A parsed sequence: { label, speed, tickMs, valid, ended, length, fillers, events: [{ tick, note, down, track? }],
//   tracks?: [{ program, volume }] }.
// See js/devices/defs/sequential-prophet-600.js and sequential-trak-sequences.js.

import { h, svg, clear, toast, confirmDialog, downloadBlob, pickFiles, shortNote } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { sysexMessages, smfNotes, smfTempo, writeSmf, isSmf } from '../../core/midi/smf.js';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
const states = new Map(); // per model: { mem, parsed, dirty, from }
const normal = (p) => (Array.isArray(p) ? { sequences: p, stacks: null } : p);

/** Key-down / key-up events as notes: [{ start, end, note, track }] (a note still down at the end lasts to `length`). */
export function notesOf(events, length) {
  const open = new Map();
  const out = [];
  for (const e of events) {
    const k = `${e.track ?? 0}:${e.note}`;
    if (e.down) { if (!open.has(k)) open.set(k, e); continue; }
    if (open.has(k)) { const s = open.get(k); out.push({ start: s.tick, end: e.tick, note: e.note, ...(e.track != null ? { track: e.track } : {}) }); open.delete(k); }
  }
  for (const s of open.values()) out.push({ start: s.tick, end: Math.max(s.tick, length), note: s.note, ...(s.track != null ? { track: s.track } : {}) });
  return out.sort((a, b) => a.start - b.start || a.note - b.note);
}

/** A sequence as a Standard MIDI File: the unit's ticks as MIDI ticks at its speed; a MIDI track and channel per
 *  unit track where it has tracks, else channel 1; the event's velocity where the unit keeps one, else 64. */
export function sequenceToSmf(seq, codec) {
  const ppq = codec.ppq || 96;
  const tempo = Math.round(ppq * seq.tickMs * 1000);
  const msg = (e, ch) => ({ tick: e.tick, bytes: e.down ? [0x90 | ch, e.note, Math.max(1, e.velocity ?? 64)] : [0x80 | ch, e.note, 64] });
  if (!codec.tracks) return writeSmf({ ppq, tempo, tracks: [{ name: `${codec.model} ${seq.label}`, events: seq.events.map((e) => msg(e, 0)), end: seq.length }] });
  const used = [...new Set(seq.events.map((e) => e.track))].sort((a, b) => a - b);
  return writeSmf({ ppq, tempo, tracks: [{ name: `${codec.model} ${seq.label}`, events: [], end: seq.length },
    ...used.map((t) => ({ name: `Track ${t + 1}`, events: seq.events.filter((e) => e.track === t).map((e) => msg(e, t)), end: seq.length }))] });
}

/**
 * The notes of a MIDI file as the unit's events: ticks at the speed the codec picks for the file's tempo (its first
 * one, else 120 BPM), from the first note; units with tracks get the notes spread over them (codec.assign).
 */
export function smfToEvents(bytes, codec) {
  const notes = smfNotes(bytes);
  if (!notes.length) return { events: [], length: 0, folded: 0, speed: 0x100 };
  const bpm = 60e6 / (smfTempo(bytes) || 500000);
  const speed = codec.importSpeed ? codec.importSpeed(bpm) : 0x100;
  // a unit whose ticks are clocks (codec.importTickMs) takes the file's beats; the others its time at their speed
  const tickMs = codec.importTickMs ? codec.importTickMs(bpm) : codec.tickMsOf(speed);
  const t0 = notes[0].time;
  let events = notes.map((n) => ({ tick: Math.round(((n.time - t0) * 1000) / tickMs), note: n.note, down: n.on, channel: n.channel, on: n.on, ...(n.on && n.velocity ? { velocity: n.velocity } : {}) }));
  let byChannel = false;
  if (codec.tracks && codec.assign) ({ events, byChannel } = codec.assign(events));
  events = events.map(({ tick, note, down, track, velocity }) => ({ tick, note, down, ...(track != null ? { track } : {}), ...(velocity ? { velocity } : {}) }));
  const folded = new Set(notes.filter((n) => n.note < codec.lowNote || n.note > codec.highNote).map((n) => n.note)).size;
  const length = Math.max(0, ...events.map((e) => e.tick));
  return { events, length, folded, speed, byChannel };
}

export function sequencesView(root, g, codec) {
  const S = states.get(codec.model) || { mem: null, parsed: null, dirty: false, from: '' };
  states.set(codec.model, S);
  const model = g.entry?.model || codec.model;
  const setMem = (mem, from, dirty = false) => { S.mem = mem; S.parsed = normal(codec.parse(mem)); S.from = from; S.dirty = dirty; render(); };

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
    if (!(await confirmDialog('Send sequences', `Write the sequencer memory to the ${model}? It replaces the sequences${codec.stacks ? ' and stacks' : ''} stored there.`, 'Send', true))) return;
    sendOut(g, [codec.frameOf(S.mem)]);
    S.dirty = false;
    render();
    if (!g.client?.canHear) { toast('Sequences sent', 'good', 2000); return; }
    // read back: the unit can lose bytes of a load this long (see codec.note)
    g.setBusy?.(1, 'Checking what arrived');
    try {
      await new Promise((r) => setTimeout(r, codec.settleMs || 1500));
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
  /** Rebuild the memory after `change(parsed copy)`; the unit's own layout is rewritten (sequence 1 first). */
  function rebuild(change) {
    const p = {
      sequences: S.parsed.sequences.map((s) => ({ events: s.events, length: s.length, speed: s.speed, tracks: s.tracks?.map((t) => ({ ...t })), ...(s.marks ? { marks: s.marks } : {}) })),
      stacks: S.parsed.stacks?.map((st) => st.map((v) => ({ ...v }))),
    };
    change(p);
    try { setMem(codec.build(codec.tracks || codec.stacks ? p : p.sequences), S.from, true); } catch (err) { toast(err.message, 'warn', 7000); }
  }
  async function importInto(n) {
    const [f] = await pickFiles('.mid,.midi');
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${f.name} is not a MIDI file`, 'warn', 4000); return; }
    const r = smfToEvents(bytes, codec);
    if (!r.events.length) { toast(`No notes in ${f.name}`, 'warn', 4000); return; }
    rebuild((p) => {
      const old = p.sequences[n];
      const used = new Set(r.events.map((e) => e.track));
      const tracks = old.tracks?.map((t, i) => ({ ...t, program: used.has(i) ? (t.program === 0xff ? 0 : t.program) : 0xff, volume: used.has(i) && !t.volume ? 15 : t.volume ?? 15 })); // a voice put to use plays (volume 0 would be silent)
      p.sequences[n] = { events: r.events, length: r.length, speed: r.speed, ...(tracks ? { tracks } : {}) };
    });
    const notes = [];
    if (r.folded) notes.push(`${r.folded} note${r.folded > 1 ? 's' : ''} outside ${noteName(codec.lowNote)}-${noteName(codec.highNote)} moved by octaves`);
    if (codec.tracks) notes.push(r.byChannel ? 'channels became tracks' : 'notes spread over the six one-voice tracks');
    if (notes.length) toast(`Imported: ${notes.join('; ')}.`, 'info', 6000);
  }
  function exportOf(seq) {
    downloadBlob(sequenceToSmf(seq, codec), `${codec.model} ${seq.label}.mid`, 'audio/midi');
  }

  // ---------------------------------------------------------------- drawing
  function roll(seq) {
    const notes = notesOf(seq.events, seq.length);
    const W = 960, H = 160;
    const lo = Math.min(...notes.map((n) => n.note)) - 2, hi = Math.max(...notes.map((n) => n.note)) + 2;
    const span = Math.max(1, seq.length, ...notes.map((n) => n.end));
    const X = (t) => (t / span) * W, Y = (n) => H - ((n - lo + 1) / (hi - lo + 1)) * H, rowH = H / (hi - lo + 1);
    const grid = [];
    const beat = codec.beatTicks || 1000 / seq.tickMs; // beats where the unit counts them, else seconds
    for (let t = beat; t < span; t += beat) grid.push(svg('line', { x1: X(t), x2: X(t), y1: 0, y2: H, class: codec.beatTicks && Math.round(t / beat) % 4 === 0 ? 'grid-major' : 'grid-minor' }));
    for (let n = Math.ceil(lo / 12) * 12; n <= hi; n += 12) grid.push(svg('line', { x1: 0, x2: W, y1: Y(n) + rowH, y2: Y(n) + rowH, class: 'grid-major' }));
    const secs = (t) => (t * seq.tickMs / 1000).toFixed(2);
    const bars = notes.map((n) => svg('rect', { x: X(n.start), y: Y(n.note), width: Math.max(1.5, X(n.end) - X(n.start)), height: Math.max(1, rowH - 1), class: `seq-note${n.track != null ? ` t${n.track}` : ''}` },
      svg('title', `${n.track != null ? `Track ${n.track + 1}: ` : ''}${noteName(n.note)}, ${secs(n.start)} s, ${secs(n.end - n.start)} s long`)));
    return svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'motion-draw seq-roll' }, ...grid, ...bars);
  }
  function events(seq) {
    return h('details', h('summary.small', `Events (${seq.events.length})`),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', h('th', 'Tick'), h('th', 'Time'), codec.tracks ? h('th', 'Track') : null, h('th', 'Key'), h('th', ''))),
        h('tbody', seq.events.slice(0, 3000).map((e) => h('tr', h('td.mono', String(e.tick)), h('td.small.muted', `${(e.tick * seq.tickMs / 1000).toFixed(3)} s`),
          codec.tracks ? h('td', String(e.track + 1)) : null, h('td', noteName(e.note)), h('td', e.down ? 'down' : 'up')))))));
  }
  /** Program / volume of six tracks or voices; FF = not used. edit(i, key, value) changes the parsed copy. */
  function sixTable(rows, what, edit) {
    const prog = (r, i) => h('select', { onchange: (e) => edit(i, 'program', Number(e.target.value)) },
      [h('option', { value: 255, selected: r.program === 0xff }, 'Off'), ...Array.from({ length: 100 }, (_, p) => h('option', { value: p, selected: r.program === p }, String(p).padStart(2, '0')))],
      r.program !== 0xff && r.program > 99 ? h('option', { value: r.program, selected: true }, `${r.program} (unlisted)`) : null);
    const vol = (r, i) => h('input', { type: 'number', min: 0, max: 15, value: r.volume, style: 'width:4.5em', onchange: (e) => edit(i, 'volume', Math.max(0, Math.min(15, Math.round(Number(e.target.value) || 0)))) });
    return h('div.table-wrap', h('table.list',
      h('thead', h('tr', h('th', ''), ...rows.map((_, i) => h('th', `${what} ${i + 1}`)))),
      h('tbody', h('tr', h('td.small', 'Program'), ...rows.map((r, i) => h('td', prog(r, i)))), h('tr', h('td.small', 'Volume'), ...rows.map((r, i) => h('td', vol(r, i)))))));
  }
  function card(seq, n) {
    const secs = (seq.length * seq.tickMs / 1000).toFixed(2);
    const speed = codec.speedText ? codec.speedText(seq.speed) : seq.speed === 0x100 ? 'as recorded' : `${((seq.speed / 0x100) * 100).toFixed(0)}% (${seq.speed.toString(16).toUpperCase().padStart(4, '0')})`;
    const count = notesOf(seq.events, seq.length).length;
    const info = !seq.valid ? 'Empty (no valid start).' : !seq.events.length ? 'Empty.' : `${count} notes, ${secs} s to the loop; speed ${speed}${seq.ended ? '' : '; no end found (the memory may be damaged)'}.`;
    return h('div.card',
      h('div.card-head', h('h2.grow', seq.label), h('span.small.muted', info),
        seq.valid && seq.events.length ? h('button.btn.small', { onclick: () => exportOf(seq) }, 'Export MIDI file') : null,
        h('button.btn.small', { onclick: () => importInto(n) }, 'Import MIDI file'),
        seq.events.length ? h('button.btn.small', { onclick: () => rebuild((p) => { p.sequences[n] = { events: [], length: 0, speed: seq.speed, tracks: seq.tracks?.map(() => ({ program: 0xff, volume: 15 })) }; }) }, 'Clear') : null),
      seq.valid && seq.events.length ? roll(seq) : null,
      seq.tracks ? sixTable(seq.tracks, 'Track', (i, k, v) => rebuild((p) => { p.sequences[n].tracks[i][k] = v; })) : null,
      seq.valid && seq.events.length ? events(seq) : null);
  }
  function stacksCard() {
    return h('div.card', h('div.card-head', h('h2.grow', 'Stacks'), h('span.small.muted', 'A program per voice for each stack (Off: the voice is not in it); one key plays them all.')),
      ...S.parsed.stacks.map((st, n) => h('div', h('h3.small', `Stack ${n + 1}`), sixTable(st, 'Voice', (i, k, v) => rebuild((p) => { p.stacks[n][i][k] = v; })))));
  }

  function render() {
    clear(root);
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
        h('button.btn', { onclick: () => setMem(codec.empty(), 'new', true) }, 'Start empty')));
      return;
    }
    const used = codec.used(S.parsed);
    root.append(h('p.small', `${codec.usedLabel || 'Events used'}: ${used} of ${codec.capacity}.`), ...S.parsed.sequences.map(card), S.parsed.stacks?.length ? stacksCard() : null);
  }

  render();
  return { destroy() {} };
}
