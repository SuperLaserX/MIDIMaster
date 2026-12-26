// The songs and phrases of a Fantom-G project, from the files in its folders SEQ/SNG (songs, .SVQ) and SEQ/PHS (phrases, .SVP), and the page
// Songs, which makes MIDI files of them. The unit does not send them over MIDI. docs/devices/roland-fantom-g.md, "Files"
//
//   phrase   "MPhd", size (32 bits, low byte first), ... ticks of a quarter note at 12, name (16) at 14; "MPdt", size, events
//   song     "STcf", size, state of the unit; "SThd", size, ... name (16) at 26 of its data; for each track "STrk", size, 26 bytes (name at 10), events
//   event    16 bytes: ticks to the next event (16 bits), what it is, channel, 3 bytes, data
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName } from '../../core/ui/dom.js';
import { writeSmf } from '../../core/midi/smf.js';

const u16 = (b, i) => b[i] | b[i + 1] << 8, u32 = (b, i) => (u16(b, i) | b[i + 2] << 16) + b[i + 3] * 16777216;
const word = (b, i) => String.fromCharCode(...b.subarray(i, i + 4));
const text = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n)).split('\0')[0].trim();
const bytesOf = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
const NOTE_LIMIT = 0x80, SYSEX = 0x91, SYSEX_DATA = 0x92, CONTROL = 0x9b, PROGRAM = 0x9c, PRESSURE = 0x9d, BEND = 0x9e, METER = 0x82, TEMPO = 0x83, PHRASE = 0x87;

function* eventsOf(b, from, to) {
  for (let i = from, tick = 0; i + 16 <= to; i += 16) { const e = b.subarray(i, i + 16); yield { tick, kind: e[2], channel: e[3] & 15, e }; tick += u16(e, 0); }
}
const lengthOf = (b, from, to) => { let n = 0; for (let i = from; i + 16 <= to; i += 16) n += u16(b, i); return n; };

/** A phrase: {name, ppq, length, notes, events: [{tick, bytes}]}, or null when the bytes are something else. */
export function readPhrase(file) {
  const b = bytesOf(file);
  if (b.length < 58 || word(b, 0) !== 'MPhd') return null;
  const at = 8 + u32(b, 4);
  if (at + 8 > b.length || word(b, at) !== 'MPdt') return null;
  const from = at + 8, to = Math.min(b.length, from + u32(b, at + 4)), events = [];
  let notes = 0, sysex = null;
  for (const { tick, kind, channel, e } of eventsOf(b, from, to)) {
    const add = (...bytes) => events.push({ tick, bytes });
    if (kind < NOTE_LIMIT) { add(0x90 | channel, kind, Math.max(1, e[7] & 127)); events.push({ tick: tick + Math.max(1, u32(e, 8)), bytes: [0x80 | channel, kind, e[12] & 127], off: true }); notes++; }
    else if (kind === CONTROL) add(0xb0 | channel, e[8] & 127, e[9] & 127);
    else if (kind === PROGRAM) add(0xc0 | channel, e[8] & 127);
    else if (kind === PRESSURE) add(0xd0 | channel, e[8] & 127);
    else if (kind === BEND) add(0xe0 | channel, e[8] & 127, e[9] & 127);
    else if (kind === SYSEX) sysex = { tick, left: u16(e, 8), bytes: [] };
    else if (kind === SYSEX_DATA && sysex) {
      const n = Math.min(9, sysex.left); sysex.bytes.push(...e.subarray(7, 7 + n)); sysex.left -= n;
      if (!sysex.left) { if (sysex.bytes[0] === 0xf0 && sysex.bytes.at(-1) === 0xf7 && sysex.bytes.length < 129) events.push({ tick: sysex.tick, bytes: [0xf0, sysex.bytes.length - 1, ...sysex.bytes.slice(1)] }); sysex = null; }
    }
  }
  return { name: text(b, 14, 16), ppq: u16(b, 12), length: lengthOf(b, from, to), notes, events: inOrder(events) };
}
/** A note ends before the next one starts at the same time. */
const inOrder = (l) => l.map((x, i) => [x, i]).sort(([a, i], [b, j]) => a.tick - b.tick || (b.off ?? false) - (a.off ?? false) || i - j).map(([x]) => x);

/** A song: {name, length, meters: [{tick, over, under}], tempos: [{tick, bpm}], tracks: [{name, phrases: [{tick, number}]}]}, or null. */
export function readSong(file) {
  const b = bytesOf(file);
  if (b.length < 16 || word(b, 0) !== 'STcf') return null;
  const song = { name: '', length: 0, meters: [], tempos: [], tracks: [] };
  let head = false;
  for (let p = 8 + u32(b, 4); p + 8 <= b.length;) {
    const id = word(b, p), from = p + 8, to = Math.min(b.length, from + u32(b, p + 4));
    if (id === 'SThd') { head = true; song.name = text(b, from + 30, 16); } else if (id === 'STrk') {
      const track = { name: text(b, from + 10, 10), phrases: [] };
      for (const { tick, kind, e } of eventsOf(b, from + 26, to)) {
        if (kind === METER && e[7]) song.meters.push({ tick, over: e[7], under: 2 ** e[8] });
        else if (kind === TEMPO && u32(e, 8)) song.tempos.push({ tick, bpm: Math.round(30000 * u32(e, 12) / u32(e, 8)) / 10 });
        else if (kind === PHRASE) track.phrases.push({ tick, number: u16(e, 8) });
      }
      if (track.phrases.length) song.tracks.push(track);
    }
    p = to;
  }
  return head ? song : null;
}
/** The numbers of the phrases a song plays. */
export const phrasesOf = (song) => [...new Set(song.tracks.flatMap((t) => t.phrases.map((p) => p.number)))].filter(Boolean).sort((a, b) => a - b);
const micros = (bpm) => Math.round(6e7 / bpm);

export const phraseMidi = (phrase, bpm = 120) => writeSmf({ ppq: phrase.ppq, tempo: micros(bpm), tracks: [{ name: phrase.name, events: phrase.events, end: phrase.length }] });
/** The song as a MIDI file: a track for each of its tracks. phrases: Map of number -> phrase. */
export function songMidi(song, phrases) {
  const first = song.tempos[0]?.bpm ?? 120, meta = [];
  for (const m of song.meters) meta.push({ tick: m.tick, bytes: [0xff, 0x58, 4, m.over, Math.log2(m.under), 24, 8] });
  for (const t of song.tempos.slice(1)) { const v = micros(t.bpm); meta.push({ tick: t.tick, bytes: [0xff, 0x51, 3, v >> 16 & 255, v >> 8 & 255, v & 255] }); }
  const tracks = song.tracks.map((t) => {
    const events = t.phrases.flatMap((p) => (phrases.get(p.number)?.events ?? []).map((e) => ({ ...e, tick: e.tick + p.tick })));
    return { name: t.name, events: inOrder(events) };
  }).filter((t) => t.events.length);
  return writeSmf({ ppq: 480, tempo: micros(first), tracks: [{ name: song.name, events: meta }, ...tracks] });
}

// ------------------------------------------------------------------ the page
const opened = new WeakMap(), nobody = {};
const stateOf = (g) => { const k = g ?? nobody; if (!opened.has(k)) opened.set(k, { songs: [], phrases: new Map() }); return opened.get(k); };
const numberIn = (name) => Number(/(\d{4})\.svp$/i.exec(name)?.[1] ?? 0);
const barsText = (n) => { const bars = Math.round(n / 1920 * 100) / 100; return `${bars} bar${bars === 1 ? '' : 's'}`; };
const num = (n) => String(n).padStart(4, '0');

/** Takes the files of a project in: how many songs and phrases came, and the names of the files that are neither. */
export async function openFiles(state, files) {
  const got = { songs: 0, phrases: 0, others: [] };
  for (const f of files) {
    const b = f.size > 32e6 ? null : new Uint8Array(await f.arrayBuffer()), song = b && readSong(b), phrase = b && !song && numberIn(f.name) ? readPhrase(b) : null;
    if (song) { state.songs = [...state.songs.filter((s) => s.file !== f.name), { ...song, file: f.name }].sort((x, y) => (x.file < y.file ? -1 : 1)); got.songs++; } else if (phrase) { state.phrases.set(numberIn(f.name), phrase); got.phrases++; } else got.others.push(f.name);
  }
  return got;
}
const SHOWN = 200;
function view(root, g) {
  const st = stateOf(g), content = h('div.col');
  let find = '';
  const save = (bytes, name) => downloadBlob(bytes, `${safeFileName(name) || 'Song'}.mid`, 'audio/midi');
  const open = async () => {
    try {
      const files = await pickFiles('.svq,.svp', true); if (!files?.length) return;
      const got = await openFiles(st, files);
      toast(`${got.songs} song${got.songs === 1 ? '' : 's'} and ${got.phrases} phrase${got.phrases === 1 ? '' : 's'} opened.${got.others.length ? ` Not a song or phrase of the Fantom-G: ${got.others.slice(0, 3).join(', ')}.` : ''}`, got.others.length ? 'warn' : 'good', 7000);
    } catch (e) { if (!e?.cancelled) toast(`Open files: ${e.message}`, 'bad', 12000); }
    draw();
  };
  const button = (title, run) => h('button.btn', { type: 'button', title, onclick: run }, 'MIDI file');
  const table = (heads, rows) => h('div.table-wrap', h('table.list', h('thead', h('tr', heads.map((t) => h('th', t)))), h('tbody', rows)));
  function draw() {
    clear(content);
    if (!st.songs.length && !st.phrases.size) { content.append(h('p.muted', 'No files are open.')); return; }
    if (st.songs.length) {
      content.append(h('h3', 'Songs'), table(['Song', 'Tempo', 'Tracks', 'Phrases', ''], st.songs.map((s) => {
        const want = phrasesOf(s), missing = want.filter((n) => !st.phrases.has(n));
        return h('tr', h('td', s.name || s.file), h('td', s.tempos.length ? String(s.tempos[0].bpm) : ''), h('td', String(s.tracks.length)), h('td', missing.length ? `${want.length}, ${missing.length} not open` : String(want.length)),
          h('td', missing.length < want.length ? button(missing.length ? `Without the phrases that are not open: ${missing.slice(0, 8).map(num).join(', ')}${missing.length > 8 ? ' ...' : ''}` : 'The song with all its phrases, a track for each of its tracks', () => save(songMidi(s, st.phrases), s.name)) : h('span.small.muted', 'Open its phrases')));
      })));
    }
    if (st.phrases.size) {
      const all = [...st.phrases].sort(([a], [b]) => a - b).filter(([n, p]) => !find || `${num(n)} ${p.name}`.toLowerCase().includes(find.toLowerCase()));
      const box = h('input.input', { type: 'search', value: find, placeholder: 'Find a phrase', 'aria-label': 'Find a phrase', onchange: (e) => { find = e.target.value.trim(); draw(); } });
      content.append(h('h3', 'Phrases'), h('div.row', box, all.length > SHOWN ? h('span.small.muted', `The first ${SHOWN} of ${all.length}`) : null),
        table(['No.', 'Phrase', 'Length', 'Notes', ''], all.slice(0, SHOWN).map(([n, p]) => h('tr', h('td', num(n)), h('td', p.name), h('td', barsText(p.length)), h('td', String(p.notes)), h('td', button('This phrase alone, at tempo 120', () => save(phraseMidi(p), `${num(n)} ${p.name}`)))))));
    }
  }
  root.append(h('div.card.col', h('div.row', h('button.btn', { type: 'button', title: 'Songs (.SVQ, in the folder SEQ/SNG) and phrases (.SVP, in the folder SEQ/PHS) of a project', onclick: open }, 'Open files')),
    shortNote('Makes MIDI files of the songs and phrases of a project. Open the songs and all the phrases. The unit does not send songs over MIDI. Copy its project to the computer with USB storage or a USB memory. Songs are in the folder SEQ/SNG, phrases in SEQ/PHS. Audio tracks are not part of the MIDI file. The files that you open do not change.')), h('div.card.col', content));
  draw();
  return () => {};
}
export const songsPage = { key: 'fgsongs', label: 'Songs', icon: '♫', view };
