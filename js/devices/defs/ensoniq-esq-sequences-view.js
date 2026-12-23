// Sequences page of the Ensoniq ESQ-1 and SQ-80: the sequencer memory read from the unit or a file. One sequence is open
// at a time: its notes (piano roll, events), its tempo and loop, and its eight tracks as a table (program, where each
// plays, MIDI channel, volume); the songs with their steps. Sending all replaces the unit's sequencer memory; one
// sequence can go into a free place instead. The format is in ensoniq-esq-sequences.js.

import { h, svg, clear, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../core/ui/dom.js';
import { sysexMessages, smfNotes, smfTempo, writeSmf, isSmf } from '../../core/midi/smf.js';
import { programChoices } from '../generic/program-list.js';
import { frame, isEsq, nybbles, unnybble, slotLabel, noteName, COUNT } from './ensoniq-esq.js';
import { split, join, decodeSequence, decodeSong, encodeSong, editSequence, buildSequence, emptySequence, recordText, SIGNATURES, TRACK_STATUS, CONTROLLERS, LOW_NOTE, HIGH_NOTE, TICKS_A_BEAT } from './ensoniq-esq-sequences.js';

const states = new Map(); // per model: { parts, from, dirty, open }
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const pad2 = (n) => String(n).padStart(2, '0');

/** One sequence as a Standard MIDI File: a MIDI track per track, on its MIDI channel. */
export function toSmf(seq, name) {
  const events = (t) => {
    const ch = seq.tracks[t].channel, out = [];
    for (const n of seq.notes.filter((x) => x.track === t)) out.push({ tick: n.start, bytes: [0x90 | ch, n.note, Math.max(1, n.velocity << 2)] }, { tick: Math.max(n.end, n.start + 1), bytes: [0x80 | ch, n.note, 64] });
    for (const e of seq.events.filter((x) => x.kind === 'controller' && x.track === t)) {
      const cc = [null, 64, 1, 4, null, null, 7, null][e.type];
      const v = e.value & 0x7f;
      if (cc !== null) out.push({ tick: e.tick, bytes: [0xb0 | ch, cc, v] });
      else if (e.type === 0) out.push({ tick: e.tick, bytes: [0xe0 | ch, 0, v] });
      else if (e.type === 5) out.push({ tick: e.tick, bytes: [0xd0 | ch, v] });
    }
    // at one tick the note offs go first
    return out.sort((a, b) => a.tick - b.tick || (a.bytes[0] >> 4) - (b.bytes[0] >> 4));
  };
  const used = [...new Set(seq.events.filter((e) => e.track !== undefined).map((e) => e.track))].sort((a, b) => a - b);
  return writeSmf({ ppq: TICKS_A_BEAT, tempo: Math.round(60e6 / seq.tempo), tracks: [{ name, events: [], end: seq.ticks }, ...used.map((t) => ({ name: `Track ${t + 1}`, events: events(t), end: seq.ticks }))] });
}

/** The notes of a MIDI file for buildSequence: beats kept, one track per channel (`most`). */
export function fromSmf(bytes, low = LOW_NOTE, high = HIGH_NOTE, beat = TICKS_A_BEAT, most = 8) {
  const tempo = smfTempo(bytes) || 500000, open = new Map(), notes = [];
  const channels = [];
  let last = 0;
  for (const n of smfNotes(bytes)) {
    const tick = Math.round((n.time * 1e6 * beat) / tempo), k = `${n.channel}:${n.note}`;
    last = tick;
    const was = open.get(k);
    if (was) { was.end = Math.max(was.start + 1, tick); open.delete(k); }
    if (!n.on) continue;
    if (!channels.includes(n.channel)) channels.push(n.channel);
    const x = { start: tick, end: tick + 1, note: n.note, velocity: n.velocity || 64, track: channels.indexOf(n.channel) };
    notes.push(x);
    open.set(k, x);
  }
  for (const x of open.values()) x.end = Math.max(x.end, last);
  const kept = notes.filter((n) => n.track < most);
  return { notes: kept, tempo: Math.max(25, Math.min(250, Math.round(60e6 / tempo))), lost: Math.max(0, channels.length - most), moved: kept.filter((n) => n.note < low || n.note > high).length };
}

export function sequencesView(root, g, M) {
  const L = M.layout;
  const S = states.get(M.name) || { parts: null, from: '', dirty: false, open: 0 };
  states.set(M.name, S);
  let alive = true;
  const ch = () => (g.ctx.deviceId ?? 0) & 15;
  const setMem = (mem, from) => { S.parts = split(L, Uint8Array.from(mem)); S.from = from; S.dirty = false; if (!S.parts.sequences[S.open]) S.open = Math.max(0, S.parts.sequences.findIndex(Boolean)); render(); };
  const changed = () => { S.dirty = true; render(); };

  // ---------------------------------------------------------------- the unit
  /** Ask for all (the unit says the size, and sends the data by itself a second later). */
  async function readMemory() {
    const r = await g.client.request(Uint8Array.from(frame(ch(), M.ask)), { match: (_m, raw) => isEsq(raw, M.data), timeout: 70000 });
    await sleep(g.demo ? 0 : 800); // the unit hears nothing for a while after a dump
    return unnybble(r.raw ?? r);
  }
  /** Size first, the unit's answer, then the data. */
  async function transfer(sizeCmd, dataCmd, bytes, size) {
    const r = await g.client.request(Uint8Array.from(frame(ch(), sizeCmd, ...nybbles([size & 255, size >> 8]))), { match: (_m, raw) => isEsq(raw) && [0x04, 0x05, 0x0d].includes(raw[4]), timeout: 3000 });
    const code = (r.raw ?? r)[4];
    if (code === 0x05) throw new Error(`The ${M.name} has no room for it.`);
    if (code !== 0x04) throw new Error(`The ${M.name} refused it.`);
    await g.client.send(Uint8Array.from(frame(ch(), dataCmd, ...nybbles(bytes))));
  }
  async function busy(text, run) {
    g.setBusy?.(1, text);
    try { await run(); } catch (err) { g.error(err, 'Sequences'); } finally { g.setBusy?.(0); }
  }
  const read = () => busy('Reading the sequencer memory', async () => { setMem(await readMemory(), `read from the ${M.name}`); toast('Sequencer memory read', 'good', 2000); });
  async function send() {
    if (!(await confirmDialog('Send all sequences', `This replaces every sequence and song in the ${M.name}. Its sequencer must be stopped. The editor reads the unit first and stops if that fails.`, 'Replace all', true))) return;
    await busy('Sending the sequencer memory', async () => {
      const before = await readMemory(); // nothing is written to a unit that cannot be read
      S.before = before;
      const mem = join(L, S.parts);
      await transfer(M.size, M.data, mem, mem.length - L.header);
      await g.client.drain();
      await sleep(g.demo ? 0 : Math.ceil(mem.length * 0.64) + 1500);
      const back = split(L, await readMemory()), want = split(L, mem);
      const list = (p) => [...p.sequences.map((r) => recordText(r)), ...p.songs.map((r) => recordText(r, true))].join('|') + p.names.join('|');
      const same = list(back) === list(want);
      S.dirty = !same;
      toast(same ? 'Sequences sent and read back unchanged' : `The ${M.name} did not keep the sequences as sent. "Undo last send" puts the old ones back.`, same ? 'good' : 'warn', same ? 2500 : 9000);
      render();
    });
  }
  async function undo() {
    if (!(await confirmDialog('Undo last send', `Put back the sequences the ${M.name} held before the last send?`, 'Put back', true))) return;
    await busy('Putting the sequences back', async () => {
      await transfer(M.size, M.data, S.before, S.before.length - L.header);
      const mem = S.before;
      S.before = null;
      setMem(mem, `put back into the ${M.name}`);
    });
  }
  const sendOne = (rec, n) => busy('Sending the sequence', async () => {
    await transfer(0x07, 0x08, rec, rec.length);
    toast(`Sequence ${pad2(n + 1)} sent into the ${M.name}'s highest free place`, 'good', 4000);
  });

  // ---------------------------------------------------------------- files
  function save() { downloadBlob(Uint8Array.from(sysexFiles()), `${safeFileName(M.name)} sequences.syx`); }
  function sysexFiles() {
    const mem = join(L, S.parts), n = mem.length - L.header;
    return [...frame(0, M.size, ...nybbles([n & 255, n >> 8])), ...frame(0, M.data, ...nybbles(mem))];
  }
  async function load() {
    const [f] = await pickFiles('.syx,.mid,.midi');
    if (!f) return;
    const msgs = sysexMessages(new Uint8Array(await f.arrayBuffer())).map((m) => Array.from(m));
    const all = msgs.find((m) => isEsq(m, M.data));
    if (!all) { toast(`No ${M.name} sequencer memory in ${f.name}`, 'warn', 5000); return; }
    try { setMem(unnybble(all), f.name); } catch (err) { g.error(err, f.name); }
  }
  async function importInto(n) {
    const [f] = await pickFiles('.mid,.midi');
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${f.name} is not a MIDI file`, 'warn', 4000); return; }
    const r = fromSmf(bytes);
    if (!r.notes.length) { toast(`No notes in ${f.name}`, 'warn', 4000); return; }
    const old = S.parts.sequences[n] ? decodeSequence(S.parts.sequences[n]) : null;
    try {
      S.parts.sequences[n] = buildSequence({ number: n, notes: r.notes, tempo: r.tempo, tracks: old?.tracks.map((t) => ({ program: t.program === 0xff ? 0 : t.program })) });
    } catch (err) { g.error(err, f.name); return; }
    const said = [];
    if (r.lost) said.push(`${r.lost} channel${r.lost > 1 ? 's' : ''} beyond eight left out`);
    if (r.moved) said.push(`${r.moved} notes outside ${noteName(LOW_NOTE)}-${noteName(HIGH_NOTE)} moved by octaves`);
    toast(`Imported in 4/4${said.length ? `: ${said.join('; ')}` : ''}.`, 'info', 5000);
    changed();
  }

  // ---------------------------------------------------------------- drawing
  const option = (v, label, now) => h('option', { value: v, selected: v === now }, label);
  const programOptions = (now) => {
    const names = programChoices(g.ctx, { object: 'program', count: COUNT, label: (v) => slotLabel(M, v), slot: (v) => [Math.floor(v / 10), v % 10] });
    return [option(255, 'Not used', now), ...names.map(([v, l]) => option(v, l, now)), now >= COUNT && now !== 255 ? option(now, `Cartridge (${now})`, now) : null];
  };
  const num = (value, min, max, label, onchange) => h('input', { type: 'number', min, max, value, 'aria-label': label, style: 'width:5em', onchange: (e) => onchange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0)))) });

  function roll(seq) {
    const W = 960, H = 170, notes = seq.notes;
    const lo = Math.min(...notes.map((n) => n.note)) - 2, hi = Math.max(...notes.map((n) => n.note)) + 2;
    const span = Math.max(1, seq.ticks, seq.length), X = (t) => (t / span) * W, rowH = H / (hi - lo + 1), Y = (n) => H - (n - lo + 1) * rowH;
    const grid = [], bar = seq.bars ? seq.ticks / seq.bars : 96;
    for (let t = bar; t < span; t += bar) grid.push(svg('line', { x1: X(t), x2: X(t), y1: 0, y2: H, class: 'grid-major' }));
    if (span / TICKS_A_BEAT < 130) for (let t = TICKS_A_BEAT; t < span; t += TICKS_A_BEAT) grid.push(svg('line', { x1: X(t), x2: X(t), y1: 0, y2: H, class: 'grid-minor' }));
    for (let n = Math.ceil(lo / 12) * 12; n <= hi; n += 12) grid.push(svg('line', { x1: 0, x2: W, y1: Y(n) + rowH, y2: Y(n) + rowH, class: 'grid-major' }));
    return svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'motion-draw seq-roll', role: 'img', 'aria-label': `${notes.length} notes` }, ...grid,
      ...notes.map((n) => svg('rect', { x: X(n.start), y: Y(n.note), width: Math.max(1.5, X(n.end) - X(n.start)), height: Math.max(1, rowH - 1), class: `seq-note t${n.track}` },
        svg('title', `Track ${n.track + 1}: ${noteName(n.note)}, bar ${Math.floor(n.start / bar) + 1}, ${((n.end - n.start) / TICKS_A_BEAT).toFixed(2)} beats`))));
  }
  const place = (seq, t) => { const bar = seq.bars ? seq.ticks / seq.bars : 96, b = Math.floor(t / bar), r = t - b * bar; return `${b + 1}.${Math.floor(r / TICKS_A_BEAT) + 1}.${pad2(r % TICKS_A_BEAT)}`; };
  const eventText = (e) => (e.kind === 'controller' ? [CONTROLLERS[e.type], String(e.value)] : [`${e.kind === 'note' ? 'Note' : e.kind === 'note off' ? 'Note off' : 'Key pressure'} ${noteName(e.note)}`, e.kind === 'note' ? `velocity ${e.velocity} of 31, ${e.length ? `${e.length} ticks` : 'until its note off'}` : e.value !== undefined ? String(e.value) : '']);
  function eventList(seq) {
    const box = h('details', h('summary.small', `Events (${seq.events.length})`));
    box.addEventListener('toggle', () => {
      if (!box.open || box.querySelector?.('table')) return;
      box.append(h('div.table-wrap', h('table.list', h('thead', h('tr', ['Bar.beat.tick', 'Track', 'Event', 'Value'].map((x) => h('th', x)))),
        h('tbody', seq.events.slice(0, 3000).map((e) => { const [a, b] = eventText(e); return h('tr', h('td.mono', place(seq, e.tick)), h('td', String(e.track + 1)), h('td', a), h('td', b)); })))));
      if (seq.events.length > 3000) box.append(h('p.small.muted', 'The first 3000 are shown.'));
    });
    return box;
  }
  function trackTable(seq, n) {
    const edit = (t, x) => { S.parts.sequences[n] = editSequence(S.parts.sequences[n], { tracks: { [t]: x } }); changed(); };
    return h('div.table-wrap', h('table.list',
      h('thead', h('tr', ['Track', 'Program', 'Plays', 'MIDI channel', 'Volume', 'Notes'].map((x) => h('th', x)))),
      h('tbody', seq.tracks.map((t, i) => {
        const off = t.program === 0xff;
        return h('tr', h('td', String(i + 1)),
          h('td', h('select', { 'aria-label': `Track ${i + 1} program`, onchange: (e) => edit(i, { program: Number(e.target.value) }) }, programOptions(t.program))),
          h('td', h('select', { disabled: off, 'aria-label': `Track ${i + 1} plays`, title: 'LOCAL: the unit\'s own voices; MIDI: MIDI out; BOTH; -SEQ-: neither', onchange: (e) => edit(i, { status: Number(e.target.value) }) }, TRACK_STATUS.map(([v, l]) => option(v, l, t.status)))),
          h('td', h('select', { disabled: off, 'aria-label': `Track ${i + 1} MIDI channel`, onchange: (e) => edit(i, { channel: Number(e.target.value) }) }, Array.from({ length: 16 }, (_, c) => option(c, String(c + 1), t.channel)))),
          h('td', off ? '' : num(t.volume, 0, 63, `Track ${i + 1} volume`, (v) => edit(i, { volume: v }))),
          h('td.small.muted', String(seq.notes.filter((x) => x.track === i).length || '')));
      }))));
  }
  function sequenceCard(n) {
    const rec = S.parts.sequences[n];
    if (!rec) return null;
    const seq = decodeSequence(rec);
    const edit = (x) => { S.parts.sequences[n] = editSequence(rec, x); changed(); };
    return h('div.card',
      h('div.card-head', h('h2.grow', `Sequence ${pad2(n + 1)}`),
        seq.notes.length ? h('button.btn.small', { onclick: () => downloadBlob(toSmf(seq, `${M.name} sequence ${n + 1}`), `${safeFileName(M.name)} sequence ${pad2(n + 1)}.mid`, 'audio/midi') }, 'Export MIDI file') : null,
        h('button.btn.small', { onclick: () => importInto(n) }, 'Import MIDI file'),
        seq.events.length ? h('button.btn.small', { title: `Adds it to the ${M.name}; nothing there is replaced`, onclick: () => sendOne(rec, n) }, 'Send into a free place') : null,
        seq.events.length ? h('button.btn.small', { onclick: () => { S.parts.sequences[n] = emptySequence(n, rec); changed(); } }, 'Clear') : null),
      h('div.row', h('label.field', h('span', 'Tempo'), num(seq.tempo, 25, 250, 'Tempo', (v) => edit({ tempo: v }))),
        h('label.field', h('span', 'Loop'), h('input', { type: 'checkbox', checked: seq.loop, onchange: (e) => edit({ loop: e.target.checked }) })),
        h('span.small.muted', `${SIGNATURES[seq.signature] ?? '?'}, ${seq.bars} bar${seq.bars === 1 ? '' : 's'}, ${seq.notes.length} notes${seq.ok || !seq.events.length ? '' : '; the end is missing (damaged)'}`)),
      seq.notes.length ? roll(seq) : h('p.small.muted', 'Nothing recorded.'),
      trackTable(seq, n),
      seq.events.length ? eventList(seq) : null);
  }
  function songCard(s) {
    const rec = S.parts.songs[s];
    const steps = decodeSong(rec).steps;
    const put = (list) => { S.parts.songs[s] = encodeSong(L, s, list); changed(); };
    const set = (i, x) => put(steps.map((y, k) => (k === i ? { ...y, ...x } : y)));
    const defined = S.parts.sequences.map((r, i) => (r ? i : null)).filter((i) => i !== null);
    return h('div.card',
      h('div.card-head', h('h2.grow', `Song ${s + 1}`),
        h('input', { type: 'text', value: S.parts.names[s].trimEnd(), maxLength: 6, spellcheck: false, 'aria-label': `Song ${s + 1} name`, style: 'width:9ch', onchange: (e) => { S.parts.names[s] = e.target.value.toUpperCase().replace(/[^\x20-\x5f]/g, '').padEnd(6).slice(0, 6); changed(); } }),
        h('button.btn.small', { disabled: steps.length >= 99, onclick: () => put([...steps, { sequence: defined[0] ?? 0, repeats: 1, transpose: 0 }]) }, 'Add step')),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', ['Step', 'Sequence', 'Repeats', 'Transpose', ''].map((x) => h('th', x)))),
        h('tbody', steps.map((x, i) => h('tr', h('td', String(i + 1)),
          h('td', h('select', { 'aria-label': `Step ${i + 1} sequence`, onchange: (e) => set(i, { sequence: Number(e.target.value) }) }, defined.includes(x.sequence) ? null : option(x.sequence, `${pad2(x.sequence + 1)} (not defined)`, x.sequence), defined.map((q) => option(q, pad2(q + 1), x.sequence)))),
          h('td', num(x.repeats, 1, 99, `Step ${i + 1} repeats`, (v) => set(i, { repeats: v }))),
          h('td', num(x.transpose, -12, 12, `Step ${i + 1} transpose`, (v) => set(i, { transpose: v }))),
          h('td', h('button.btn.small', { disabled: steps.length < 2, onclick: () => put(steps.filter((_, k) => k !== i)) }, 'Remove'))))))));
  }

  function render() {
    if (!alive) return;
    clear(root);
    const p = S.parts;
    root.append(
      h('div.row.obj-head', h('h1.grow', 'Sequences', h('span.muted', p ? `  ${S.from}${S.dirty ? ' (edited, not sent)' : ''}` : '')),
        h('button.btn.primary', { onclick: read }, 'Get from device'),
        p ? h('button.btn', { onclick: send }, 'Send all') : null,
        S.before ? h('button.btn', { onclick: undo }, 'Undo last send') : null,
        p ? h('button.btn', { onclick: save }, 'Save .syx') : null,
        h('button.btn', { onclick: load }, 'Load .syx')),
      shortNote(`Changes here stay in the editor until you press Send all, which replaces every sequence and song in the ${M.name}. Stop its sequencer first.`));
    if (!p) { root.append(h('p', 'Read the sequencer memory from the unit, or load a .syx file.')); return; }
    const free = p.sequences.findIndex((r) => !r);
    root.append(
      h('div.card', h('div.card-head', h('h2.grow', 'Sequences'),
        free >= 0 ? h('button.btn.small', { onclick: () => { p.sequences[free] = emptySequence(free); S.open = free; changed(); } }, `Add sequence ${pad2(free + 1)}`) : null),
      h('div.table-wrap', { style: 'max-height:15em;overflow:auto' }, h('table.list',
        h('thead', h('tr', ['Sequence', 'Bars', 'Time', 'Tempo', 'Tracks', 'Notes'].map((x) => h('th', x)))),
        h('tbody', p.sequences.map((r, n) => {
          if (!r) return null;
          const q = decodeSequence(r);
          return h('tr', { class: n === S.open ? 'sel' : '' }, h('td', h('button.btn.small', { 'aria-pressed': n === S.open, onclick: () => { S.open = n; render(); } }, pad2(n + 1))), h('td', String(q.bars)), h('td', SIGNATURES[q.signature] ?? '?'), h('td', String(q.tempo)), h('td', String(q.tracks.filter((t) => t.program !== 0xff).length)), h('td', String(q.notes.length)));
        }))))),
      sequenceCard(S.open) ?? '', ...p.songs.map((r, s) => (r ? songCard(s) : null)).filter(Boolean));
    const song = p.songs.findIndex((r) => !r);
    if (song >= 0) root.append(h('div.row', h('button.btn', { onclick: () => { p.songs[song] = encodeSong(L, song, [{ sequence: Math.max(0, p.sequences.findIndex(Boolean)), repeats: 1, transpose: 0 }]); p.names[song] = `SONG${pad2(song)}`; changed(); } }, 'Add a song')));
  }
  const off = g.on?.('names', (key) => { if (key === 'program') render(); });
  render();
  return { destroy() { alive = false; off?.(); } };
}
