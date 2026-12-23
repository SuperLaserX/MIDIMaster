// Sequences page of the Ensoniq SQ-1, SQ-2 and KS-32, and of the TS-10 and TS-12 (ensoniq-ts-sequences-view.js), which
// differ in what KIND holds: the sequencer memory read from the unit or a file. One place is open at a time: its notes
// (piano roll, events), tempo, time and loop, and its tracks as a table; the songs with their steps. Sending all replaces the
// unit's sequencer memory; one place can go into a free one instead. The SQ's format is in ensoniq-sq-sequences.js; a
// place's tracks in full (key ranges, timbre, effect) are the Preset page.
import { h, svg, clear, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote } from '../../core/ui/dom.js';
import { sysexMessages, writeSmf, isSmf } from '../../core/midi/smf.js';
import { programChoices } from '../generic/program-list.js';
import { fromSmf } from './ensoniq-esq-sequences-view.js';
import { link, frame, body, command, isSq, sameMemory, initPreset, TYPE } from './ensoniq-sq.js';
import { trackSound, keyName, pct, romNames, FIRST_TRACK, TRACK, STATUS, INTERNAL, ROM } from './ensoniq-sq-params.js';
import * as Q from './ensoniq-sq-sequences.js';

const saveFor = (to) => (mem) => [...command(to, 7, ...Q.memorySize(mem)), ...frame(to, TYPE.places, mem)];
/** What the page needs to know of the SQ-1's memory: the format, where a header has what, the sounds, the words. */
export const SQ = {
  Q, link, sameMemory, bars: 0x12, beats: 0x14, tempo: 0x1e, name: 16, blank: Q.NO_DATA,
  sequences: [0, Q.FIRST_SONG], songs: [Q.FIRST_SONG, Q.PLACES], replaces: 'preset, sequence and song',
  save: saveFor(0), saveFor,
  find: (msgs) => { const m = msgs.find((x) => isSq(x, TYPE.places)); return m ? body(m) : null; },
  header: (name, song, M) => { const y = initPreset(name, M); if (song) { y[1] = 0x1b; y[0x1e] = 0; } return y; },
  statuses: STATUS,
  track(d, t) { const o = FIRST_TRACK + TRACK * t, s = trackSound(d, t); return { sound: s ? `${s.bank}:${s.number}` : NOT_USED, on: !!(d[2 + t] & 0x80), status: (d[o + 8] >> 4) & 3, channel: d[o + 8] & 15, volume: d[o + 2] }; },
  setTrack(y, t, k, v) {
    const o = FIRST_TRACK + TRACK * t;
    if (k === 'on') y[2 + t] = (y[2 + t] & 0x7f) | (v ? 0x80 : 0);
    else if (k === 'status') y[o + 8] = (y[o + 8] & 0xcf) | (v << 4);
    else if (k === 'channel') y[o + 8] = (y[o + 8] & 0xf0) | v;
    else if (k === 'volume') y[o + 2] = v;
    else if (v === NOT_USED) y[o] = y[o + 1] = 255;
    else { const [b, n] = v.split(':').map(Number); y[o] = b << 6; y[o + 1] = n; y[2 + t] |= 0x80; }
  },
  firstSound: `${1}:0`, // ROM 00
  volume: { max: 99, show: pct, value: (v) => Math.min(127, Math.ceil((v * 128 - 32) / 100)) },
  sounds(g, M, now) {
    const { romNames: names, INTERNAL_ROM = INTERNAL } = M.P ?? { romNames }, rom = names(M), [b, n] = now.split(':').map(Number);
    return [...(b > 1 ? [['', [[now, `CARD ${b === 2 ? 'A' : 'B'} ${Q.placeLabel(n)}`]]]] : []), ['Internal', programChoices(g.ctx, { object: 'program', count: INTERNAL }).map(([v, l]) => [`0:${v}`, `INT ${l}`]).concat(rom.slice(INTERNAL, INTERNAL_ROM).map((x, i) => [`0:${INTERNAL + i}`, `INT ${INTERNAL + i} ${x}`]))], ['ROM', Array.from({ length: ROM }, (_, v) => [`1:${v}`, `ROM ${Q.placeLabel(v)} ${rom[v]}`])]];
  },
};
const states = new Map(); // per model: { parts, from, dirty, open }
const pad2 = (n) => String(n).padStart(2, '0');
export const NOT_USED = 'x';

/** One sequence as a Standard MIDI File: a MIDI track per track, on its MIDI channel. */
export function toSmf(x, K = SQ) {
  const { Q } = K;
  const seq = Q.decodePlace(x);
  const channel = (t) => K.track(x.header, t).channel;
  const events = (t) => {
    const ch = channel(t), out = [];
    for (const e of seq.events.filter((y) => y.track === t)) {
      if (e.kind === 'note') out.push({ tick: e.tick, bytes: [0x90 | ch, e.note, Math.max(1, e.velocity)] }, { tick: e.tick + Math.max(1, e.length), bytes: [0x80 | ch, e.note, 64] });
      else if (e.kind === 'key pressure') out.push({ tick: e.tick, bytes: [0xa0 | ch, e.note, e.value] });
      else if (e.kind === 'controller' && e.type === 0xb0) out.push({ tick: e.tick, bytes: [0xe0 | ch, 0, e.value & 0x7f] });
      else if (e.kind === 'controller' && e.type === Q.PRESSURE) out.push({ tick: e.tick, bytes: [0xd0 | ch, e.value & 0x7f] });
      else if (e.kind === 'controller' && Q.CONTROL_CC[e.type] !== undefined) out.push({ tick: e.tick, bytes: [0xb0 | ch, Q.CONTROL_CC[e.type], e.value & 0x7f] });
      else if (e.kind === 'controller' && e.type === 0xd9) out.push({ tick: e.tick, bytes: [0xc0 | ch, e.value & 0x7f] });
    }
    return out.sort((a, b) => a.tick - b.tick || (a.bytes[0] >> 4) - (b.bytes[0] >> 4)); // at one tick the note offs go first
  };
  const used = [...new Set(seq.events.map((e) => e.track))].filter((t) => t >= 0).sort((a, b) => a - b);
  return writeSmf({ ppq: Q.TICKS_A_BEAT, tempo: Math.round(60e6 / Math.max(25, seq.tempo)), tracks: [{ name: seq.name, events: [], end: seq.ticks }, ...used.map((t) => ({ name: `Track ${t + 1}`, events: events(t), end: seq.ticks }))] });
}
/** Notes put into a place: whole bars in 4/4, the header's tracks kept (one with notes and no sound gets the first). */
export function withNotes(x, notes, tempo, K = SQ) {
  const { Q } = K;
  const header = Uint8Array.from(x.header), bar = 4 * Q.TICKS_A_BEAT;
  const bars = Math.max(1, Math.min(999, Math.ceil(Math.max(...notes.map((n) => n.start + 1)) / bar)));
  header[K.bars] = bars >> 8; header[K.bars + 1] = bars & 255; header[K.beats] = 4; header[K.beats + 1] = 2; header[K.tempo] = tempo; header[1] &= ~1;
  for (const t of new Set(notes.map((n) => n.track))) { if (K.track(header, t).sound === NOT_USED) K.setTrack(header, t, 'sound', K.firstSound); K.setTrack(header, t, 'on', true); }
  return { header, data: Q.buildData(notes, bars * bar) };
}

export function sequencesView(root, g, M, { changed: told = () => {}, kind: K = SQ } = {}) {
  const { Q } = K, placeName = Q.placeLabel, allPlay = 'P'.repeat(Q.TRACKS);
  const S = states.get(M.name) || { parts: null, from: '', dirty: false, open: 0 };
  states.set(M.name, S);
  let alive = true;
  const unit = K.link(g, M);
  const setMem = (mem, from) => { S.parts = Q.splitMemory(Uint8Array.from(mem)); S.from = from; S.dirty = false; if (!S.parts.places[S.open]) S.open = Math.max(0, S.parts.places.findIndex(Boolean)); render(); };
  const changed = () => { S.dirty = true; render(); };

  // ---------------------------------------------------------------- the unit
  async function busy(text, run) {
    g.setBusy?.(1, text);
    try { await run(); } catch (err) { g.error(err, 'Sequences'); } finally { g.setBusy?.(0); told(); }
  }
  const read = () => busy('Reading the sequencer memory', async () => { setMem(await unit.memory(), `read from the ${M.name}`); toast('Sequencer memory read', 'good', 2000); });
  async function send() {
    if (!(await confirmDialog('Send all', `This replaces every ${K.replaces} in the ${M.name}. Stop its sequencer first. The editor reads the unit before and stops if that fails.`, 'Replace all', true))) return;
    await busy('Sending the sequencer memory', async () => {
      S.before = await unit.memory(); // nothing is written to a unit that cannot be read
      const mem = Q.joinMemory(S.parts);
      await unit.writeMemory(mem);
      const same = K.sameMemory(await unit.memory(), mem);
      S.dirty = !same;
      toast(same ? 'Sent and read back unchanged' : `The ${M.name} did not keep everything as sent. "Undo last send" puts the old memory back.`, same ? 'good' : 'warn', same ? 2500 : 9000);
      render();
    });
  }
  async function undo() {
    if (!(await confirmDialog('Undo last send', `Put back what the ${M.name} held before the last send?`, 'Put back', true))) return;
    await busy('Putting the old memory back', async () => { const mem = S.before; await unit.writeMemory(mem); S.before = null; setMem(mem, `put back into the ${M.name}`); });
  }
  const sendOne = (n) => busy('Sending it', async () => {
    const x = S.parts.places[n];
    await unit.addPlace(x);
    toast(`"${Q.headerName(x.header)}" sent into the ${M.name}'s first free place`, 'good', 4000);
  });

  // ---------------------------------------------------------------- files
  function save() {
    const mem = Q.joinMemory(S.parts);
    downloadBlob(Uint8Array.from(K.save(mem)), `${safeFileName(M.name)} sequences.syx`);
  }
  async function load() {
    const [f] = await pickFiles('.syx');
    if (!f) return;
    const all = K.find(sysexMessages(new Uint8Array(await f.arrayBuffer())).map((m) => Uint8Array.from(m)));
    if (!all) { toast(`No ${M.name} sequencer memory in ${f.name}`, 'warn', 5000); return; }
    try { setMem(all, f.name); } catch (err) { g.error(err, f.name); }
  }
  async function importInto(n) {
    const [f] = await pickFiles('.mid,.midi');
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (!isSmf(bytes)) { toast(`${f.name} is not a MIDI file`, 'warn', 4000); return; }
    const r = fromSmf(bytes, Q.LOW_NOTE, Q.HIGH_NOTE, Q.TICKS_A_BEAT, Q.TRACKS);
    if (!r.notes.length) { toast(`No notes in ${f.name}`, 'warn', 4000); return; }
    S.parts.places[n] = withNotes(S.parts.places[n], r.notes, r.tempo, K);
    const said = [];
    if (r.lost) said.push(`${r.lost} channel${r.lost > 1 ? 's' : ''} beyond ${Q.TRACKS === 8 ? 'eight' : 'twelve'} left out`);
    if (r.moved) said.push(`${r.moved} notes outside ${keyName(Q.LOW_NOTE)}-${keyName(Q.HIGH_NOTE)} moved by octaves`);
    toast(`Imported in 4/4${said.length ? `: ${said.join('; ')}` : ''}.`, 'info', 5000);
    changed();
  }

  // ---------------------------------------------------------------- drawing
  const option = (v, label, now) => h('option', { value: v, selected: v === now }, label);
  const num = (value, min, max, label, onchange) => h('input', { type: 'number', min, max, value, 'aria-label': label, style: 'width:5em', onchange: (e) => onchange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0)))) });
  const header = (n, change) => { const x = S.parts.places[n], y = Uint8Array.from(x.header); change(y); S.parts.places[n] = { ...x, header: y }; changed(); };
  function soundOptions(now) {
    return [option(NOT_USED, 'Not used', now), ...K.sounds(g, M, now).map(([label, list]) => (label ? h('optgroup', { label }, list.map(([v, l]) => option(v, l, now))) : list.map(([v, l]) => option(v, l, now))))];
  }

  function roll(seq) {
    const W = 960, H = 170, notes = seq.notes;
    const lo = Math.min(...notes.map((n) => n.note)) - 2, hi = Math.max(...notes.map((n) => n.note)) + 2;
    const span = Math.max(1, seq.ticks), X = (t) => (t / span) * W, rowH = H / (hi - lo + 1), Y = (n) => H - (n - lo + 1) * rowH, grid = [];
    for (let t = seq.bar; t < span; t += seq.bar) grid.push(svg('line', { x1: X(t), x2: X(t), y1: 0, y2: H, class: 'grid-major' }));
    if (span / Q.TICKS_A_BEAT < 130) for (let t = Q.TICKS_A_BEAT; t < span; t += Q.TICKS_A_BEAT) grid.push(svg('line', { x1: X(t), x2: X(t), y1: 0, y2: H, class: 'grid-minor' }));
    for (let n = Math.ceil(lo / 12) * 12; n <= hi; n += 12) grid.push(svg('line', { x1: 0, x2: W, y1: Y(n) + rowH, y2: Y(n) + rowH, class: 'grid-major' }));
    return svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'motion-draw seq-roll', role: 'img', 'aria-label': `${notes.length} notes` }, ...grid,
      ...notes.map((n) => svg('rect', { x: X(n.tick), y: Y(n.note), width: Math.max(1.5, X(n.length)), height: Math.max(1, rowH - 1), class: `seq-note t${n.track}` },
        svg('title', `Track ${n.track + 1}: ${keyName(n.note)}, bar ${Math.floor(n.tick / seq.bar) + 1}, ${(n.length / Q.TICKS_A_BEAT).toFixed(2)} beats`))));
  }
  const at = (seq, t) => { const b = Math.floor(t / seq.bar), r = t - b * seq.bar; return `${b + 1}.${Math.floor(r / Q.TICKS_A_BEAT) + 1}.${pad2(r % Q.TICKS_A_BEAT)}`; };
  const eventText = (e) => (e.kind === 'controller' ? [Q.controlName(e.type), String(e.type <= 0xd9 ? e.value & 0x7f : e.value)] : [`${e.kind === 'note' ? 'Note' : 'Key pressure'} ${keyName(e.note)}`, e.kind === 'note' ? `velocity ${e.velocity}, ${e.length} ticks` : String(e.value)]);
  function eventList(seq) {
    const box = h('details', h('summary.small', `Events (${seq.events.length})`));
    box.addEventListener('toggle', () => {
      if (!box.open || box.querySelector?.('table')) return;
      box.append(h('div.table-wrap', h('table.list', h('thead', h('tr', ['Bar.beat.tick', 'Track', 'Event', 'Value'].map((x) => h('th', x)))),
        h('tbody', seq.events.slice(0, 3000).map((e) => { const [a, b] = eventText(e); return h('tr', h('td.mono', at(seq, e.tick)), h('td', String(e.track + 1)), h('td', a), h('td', b)); })))));
      if (seq.events.length > 3000) box.append(h('p.small.muted', 'The first 3000 are shown.'));
    });
    return box;
  }
  function trackTable(x, seq, n) {
    return h('div.table-wrap', h('table.list',
      h('thead', h('tr', ['Track', 'On', 'Sound', 'Status', 'MIDI channel', 'Volume', 'Notes'].map((y) => h('th', y)))),
      h('tbody', Array.from({ length: Q.TRACKS }, (_, t) => {
        const w = K.track(x.header, t), off = w.sound === NOT_USED, put = (k) => (v) => header(n, (y) => K.setTrack(y, t, k, v));
        return h('tr', h('td', String(t + 1)),
          h('td', h('input', { type: 'checkbox', disabled: off, checked: w.on, 'aria-label': `Track ${t + 1} on`, onchange: (e) => put('on')(e.target.checked) })),
          h('td', h('select', { 'aria-label': `Track ${t + 1} sound`, onchange: (e) => put('sound')(e.target.value) }, soundOptions(w.sound))),
          h('td', h('select', { disabled: off, 'aria-label': `Track ${t + 1} status`, onchange: (e) => put('status')(Number(e.target.value)) }, K.statuses.map((l, v) => option(v, l, w.status)))),
          h('td', h('select', { disabled: off, 'aria-label': `Track ${t + 1} MIDI channel`, onchange: (e) => put('channel')(Number(e.target.value)) }, Array.from({ length: 16 }, (_c, c) => option(c, String(c + 1), w.channel)))),
          h('td', off ? '' : num(K.volume.show(w.volume), 0, K.volume.max, `Track ${t + 1} volume`, (v) => put('volume')(K.volume.value(v)))),
          h('td.small.muted', String(seq.notes.filter((y) => y.track === t).length || '')));
      }))));
  }
  const nameBox = (n) => h('input', { type: 'text', value: Q.headerName(S.parts.places[n].header), maxLength: K.name, spellcheck: false, 'aria-label': 'Name', style: 'width:19ch', onchange: (e) => header(n, (y) => Q.setHeaderName(y, e.target.value.replace(/[^\x20-\x7e]/g, ''))) });
  const kindOf = (x) => (Q.isSong(x) ? 'Song' : Q.hasNotes(x) ? 'Sequence' : 'Preset');
  const remove = (n) => h('button.btn.small', { title: 'Here only, until you press Send all', onclick: () => { S.parts.places[n] = null; S.open = Math.max(0, S.parts.places.findIndex(Boolean)); changed(); } }, 'Remove');

  function sequenceCard(n) {
    const x = S.parts.places[n], seq = Q.decodePlace(x);
    return h('div.card',
      h('div.card-head', h('h2.grow', `${kindOf(x)} ${placeName(n)}`), nameBox(n),
        seq.notes.length ? h('button.btn.small', { onclick: () => downloadBlob(toSmf(x, K), `${safeFileName(`${M.name} ${placeName(n)} ${seq.name}`)}.mid`, 'audio/midi') }, 'Export MIDI file') : null,
        h('button.btn.small', { onclick: () => importInto(n) }, 'Import MIDI file'),
        h('button.btn.small', { title: `Adds it to the ${M.name}; nothing there is replaced`, onclick: () => sendOne(n) }, 'Send into a free place'), remove(n)),
      h('div.row', h('label.field', h('span', 'Tempo'), num(seq.tempo, 25, 250, 'Tempo', (v) => header(n, (y) => { y[K.tempo] = v; }))),
        h('label.field', h('span', 'Loop'), h('input', { type: 'checkbox', checked: seq.loop, onchange: (e) => header(n, (y) => { y[1] = (y[1] & ~2) | (e.target.checked ? 2 : 0); }) })),
        h('span.small.muted', seq.preset ? 'A preset: tracks and an effect, no notes' : `${seq.signature}, ${seq.bars} bar${seq.bars === 1 ? '' : 's'}, ${seq.notes.length} notes${seq.ok ? '' : '; the end is missing (damaged)'}`)),
      seq.notes.length ? roll(seq) : null,
      trackTable(x, seq, n),
      seq.events.length ? eventList(seq) : null);
  }
  function songCard(n) {
    const x = S.parts.places[n], steps = Q.decodeSong(x);
    const put = (list) => { S.parts.places[n] = { ...x, data: Q.encodeSong(list, x.data) }; changed(); };
    const set = (i, y) => put(steps.map((s, k) => (k === i ? { ...s, ...y } : s)));
    const playable = S.parts.places.map((p, i) => (p && !Q.isSong(p) && Q.hasNotes(p) ? i : null)).filter((i) => i !== null);
    const label = (i) => `${placeName(i)} ${S.parts.places[i] ? Q.headerName(S.parts.places[i].header) : '(empty)'}`;
    return h('div.card',
      h('div.card-head', h('h2.grow', `Song ${placeName(n)}`), nameBox(n),
        h('button.btn.small', { disabled: steps.length >= 99, onclick: () => put([...steps, { place: playable[0] ?? 0, repeats: 1, transpose: 0, tracks: allPlay }]) }, 'Add step'), remove(n)),
      h('div.table-wrap', h('table.list',
        h('thead', h('tr', ['Step', 'Sequence', 'Repeats', 'Transpose', `Tracks 1-${Q.TRACKS}`, ''].map((y) => h('th', y)))),
        h('tbody', steps.map((s, i) => h('tr', h('td', String(i + 1)),
          h('td', h('select', { 'aria-label': `Step ${i + 1} sequence`, onchange: (e) => set(i, { place: Number(e.target.value) }) }, playable.includes(s.place) ? null : option(s.place, label(s.place), s.place), playable.map((q) => option(q, label(q), s.place)))),
          h('td', num(s.repeats, 1, 99, `Step ${i + 1} repeats`, (v) => set(i, { repeats: v }))),
          h('td', num(s.transpose, -12, 12, `Step ${i + 1} transpose`, (v) => set(i, { transpose: v }))),
          h('td', h('span.row', Array.from(s.tracks, (c, t) => h('select', { 'aria-label': `Step ${i + 1} track ${t + 1}`, title: `Track ${t + 1}: P plays, T transposed, M mute`, onchange: (e) => set(i, { tracks: s.tracks.slice(0, t) + e.target.value + s.tracks.slice(t + 1) }) }, Q.STEP_TRACK.map(([v]) => option(v, v, c)))))),
          h('td', h('button.btn.small', { disabled: steps.length < 2, onclick: () => put(steps.filter((_, k) => k !== i)) }, 'Remove'))))))),
      h('p.small.muted', 'Tracks: P plays, T plays with the step\'s transpose, M is mute.'));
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
      shortNote(`Changes stay in the editor until you press Send all, which replaces every ${K.replaces} in the ${M.name}. Stop its sequencer first.`));
    if (!p) { root.append(h('p', 'Read the sequencer memory from the unit, or load a .syx file.')); return; }
    const blank = ([from, to]) => p.places.findIndex((x, i) => !x && i >= from && i < to), free = blank(K.sequences), song = blank(K.songs);
    const add = (n, x) => { p.places[n] = x; S.open = n; changed(); };
    root.append(
      h('div.card', h('div.card-head', h('h2.grow', `Places ${placeName(0)} to ${placeName(Q.PLACES - 1)}`),
        free >= 0 ? h('button.btn.small', { onclick: () => { add(free, { data: K.blank.slice(), header: K.header(`SEQUENCE ${placeName(free)}`, false, M) }); } }, `Add sequence ${placeName(free)}`) : null,
        song >= 0 ? h('button.btn.small', { onclick: () => { add(song, { header: K.header(`SONG ${placeName(song)}`, true, M), data: Q.encodeSong([{ place: Math.max(0, p.places.findIndex((q) => q && !Q.isSong(q) && Q.hasNotes(q))), repeats: 1, transpose: 0, tracks: allPlay }]) }); } }, `Add song ${placeName(song)}`) : null),
      h('div.table-wrap', { style: 'max-height:15em;overflow:auto' }, h('table.list',
        h('thead', h('tr', ['Place', 'Name', 'Kind', 'Bars', 'Time', 'Tempo', 'Notes'].map((x) => h('th', x)))),
        h('tbody', p.places.map((x, n) => {
          if (!x) return null;
          const q = Q.decodePlace(x), notes = q.notes.length;
          return h('tr', { class: n === S.open ? 'sel' : '' }, h('td', h('button.btn.small', { 'aria-pressed': n === S.open, onclick: () => { S.open = n; render(); } }, placeName(n))), h('td', q.name), h('td', kindOf(x)), h('td', notes ? String(q.bars) : ''), h('td', notes ? q.signature : ''), h('td', q.song ? '' : String(q.tempo)), h('td', notes ? String(notes) : ''));
        }))))),
      p.places[S.open] ? (Q.isSong(p.places[S.open]) ? songCard(S.open) : sequenceCard(S.open)) : '');
  }
  const off = g.on?.('names', (key) => { if (key === 'program') render(); });
  render();
  return { destroy() { alive = false; off?.(); } };
}
