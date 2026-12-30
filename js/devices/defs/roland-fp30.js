// Roland FP-30 digital piano (OS 1.05). Two maps: the piano's own settings (model 00 00 00 28, read and write) and its GS sound
// source (model 42, write only; roland-sc-common.js over roland-gs.js). Read from its OS and checked by running it
// (tools/roland/fp30, tests/roland-fp30-emu.test.js). Tones, kits, songs and effects: roland-fp30-data.js. Notes: docs/devices/roland-fp30.md.
//
// - The unit takes a piano setting only after 01 00 03 06 = 01. It reports its own changes after 01 00 03 00 = 00 01.
// - Play, metronome and the song's parts have a command that turns them over, and a status that the unit reports.
// - A GS tone chosen by SysEx keeps the bank number that CC 32 last gave the part, so every tone goes out with CC 32 = 0 first.
import { dt1, rq1, parseDt1, readBlock, addrToInt } from '../../core/midi/roland.js';
import { GS_MODEL, PART_SIZE, MAP_SIZE, drumByte } from './roland-gs.js';
import { soundCanvas } from './roland-sc-common.js';
import { gsPiano } from './roland-gs-piano.js';
import { pools, UNIT, PANEL, SONGS, MIDI_TONES, EFFECTS, EFX_TEXTS } from './roland-fp30-data.js';

const NAME = 'FP-30', DEV = 0x10, MODEL = [0, 0, 0, 0x28], upTo = (n) => Array.from({ length: n }, (_, i) => i);
const hex = (b) => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');
const OFFON = [[0, 'Off'], [1, 'On']];

// ------------------------------------------------------------------ the piano page: 02 xx (36 bytes), 01 xx (17, read only), 03 xx (12)
const BLOCKS = [[2, 0, 36], [1, 36, 17], [3, 53, 12]], SIZE = 65, NOW = 36, LINK = 53;
const own = (page, at, data) => dt1(MODEL, DEV, [1, 0, page, at], Array.from(data)), ask = (page, at, size) => rq1(MODEL, DEV, [1, 0, page, at], size);
const CONNECT = [own(3, 6, [1]), own(3, 0, [0, 1])];
const STATUS = () => ask(1, 0, 17), SONG = () => ask(2, 0x10, 20);
const seven = (at) => ({ get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; return d; } });
const TONE = PANEL.flatMap(([kind, tones], c) => tones.map(([name], n) => [c * 65536 + n, `${kind} ${n + 1}: ${name}`]));
const SONG_LIST = SONGS.map((name, n) => [65536 + n, `${n + 1} ${name}`]);
const withNow = (list, label) => (d, p) => { const v = d[p.offset] * 65536 + d[p.offset + 1] * 256 + d[p.offset + 2]; return { options: list.some(([x]) => x === v) ? list : [...list, [v, label(v)]] }; };
const PIANO = [];
function add(key, label, group, at, p, send) {
  const x = { key, label, group, offset: at, ...p }, size = p.size ?? 1;
  x.send = send ?? (p.readOnly ? undefined : (_v, _ctx, d) => own(2, at, d.slice(at, at + size)));
  if (p.list) { const f = withNow(p.options, p.list); x.dynamic = (d) => ({ ...f(d, x), ...(at === LEFT && group === 'Split' ? HALVES(d) : {}) }); delete x.list; }
  if (!x.options) x.min ??= 0;
  PIANO.push(x);
}
const TWIN = 3, MAIN = 7, LEFT = 0x0a, SECOND = 0x0d, copyTone = (d, from, to) => d.copyWithin(to, from, from + 3);
const HALVES = (d) => (d[0] === TWIN ? { readOnly: true } : {}); // Twinpiano sets the split itself
/** What else a tone moves, as in the unit: the main and the second tone of one kind are the same tone, and Twinpiano has one tone. */
const toneAfter = (at) => (d) => { const other = at === MAIN ? SECOND : MAIN; if (at !== LEFT && d[at] === d[other]) copyTone(d, at, other); if (d[0] === TWIN) copyTone(d, MAIN, LEFT); };
const tone = (key, label, group, at, help) => add(key, label, group, at, { size: 3, options: TONE, control: 'list', relayout: true, after: toneAfter(at), help, list: (v) => `Tone ${v >> 16}/${v & 0xffff}` });
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), balance = (a, b) => (v) => (v === 64 ? 'Even' : v < 64 ? `${a} ${64 - v}` : `${b} ${v - 64}`);
add('mode', 'Play mode', 'Keyboard', 0, { options: [[0, 'Single'], [1, 'Split'], [2, 'Dual'], [3, 'Twinpiano']], relayout: true, help: 'How the keys play: one sound, two halves, two layers or two equal pianos. Twinpiano starts with the first piano tone.',
  after: (d) => { if (d[0] === TWIN) { d[1] = 60; d.fill(0, MAIN, MAIN + 6); if (!d[SECOND]) d.fill(0, SECOND, SECOND + 3); } } }, (v) => [own(2, 0, [v]), ask(2, 0, 16)]);
tone('tone', 'Tone', 'Keyboard', MAIN, 'The main sound. With Split it is the right half.');
add('touch', 'Key touch', 'Keyboard', 0x1d, { options: ['Fix', 'Super light', 'Light', 'Medium', 'Heavy', 'Super heavy'].map((x, i) => [i, x]), help: 'Fix: every key press has the same volume.' });
add('transpose', 'Transpose', 'Keyboard', NOW + 1, { min: 58, max: 69, format: signed, help: 'Semitones, for the keyboard.' }, (v) => [own(3, 7, [v])]);
tone('leftTone', 'Left tone', 'Split', LEFT, 'The sound of the left half.');
add('splitPoint', 'Split point', 'Split', 1, { min: 35, max: 95, control: 'list', dynamic: HALVES, format: (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`, help: 'The first key above the left half.' });
add('splitBalance', 'Balance', 'Split', 3, { min: 56, max: 72, format: balance('Left', 'Right'), help: 'Volume of the two halves. The unit has five steps.' });
tone('dualTone', 'Second tone', 'Dual', SECOND, 'The sound under the main tone. Two tones of one kind are not possible: the main tone changes too.');
add('dualBalance', 'Balance', 'Dual', 5, { min: 56, max: 72, format: balance('Main', 'Second'), help: 'Volume of the two tones.' });
const OCTAVE = 'One setting for Split and Dual.';
add('octave', 'Octave shift', 'Dual', 2, { min: 62, max: 66, format: signed, help: OCTAVE, set: (d, v) => { d[2] = d[4] = v; return d; } }, (v) => own(2, 2, [v]));
add('twin', 'Twinpiano', 'Twinpiano', 6, { options: [[0, 'Pair'], [1, 'Individual']], help: 'Pair: low notes sound left, high notes right. Individual: each half has its own speaker.' });
const volumeTop = (d) => 20 * (Math.min(4, d[0x14]) + 1);
add('volume', 'Volume', 'Sound', 0x13, { max: 100, control: 'fader', dynamic: (d) => ({ max: volumeTop(d) }) });
add('volumeLimit', 'Volume limit', 'Sound', 0x14, { options: upTo(5).map((i) => [i, String(20 * (i + 1))]), relayout: true, after: (d) => { d[0x13] = Math.min(d[0x13], volumeTop(d)); }, help: 'The highest volume.' });
add('brilliance', 'Brilliance', 'Sound', 0x1c, { options: [[63, 'Darker'], [64, 'Default'], [65, 'Brighter']] });
add('ambience', 'Ambience', 'Sound', 0x1a, { options: upTo(5).map((i) => [i, String(i + 1)]), help: 'How much the room answers. The unit starts with 2.' });
add('tuning', 'Master tuning', 'Sound', 0x18, { size: 2, min: 9, max: 518, ...seven(0x18), format: (v) => `${((v + 4144) / 10).toFixed(1)} Hz`, help: 'The pitch of A4.' });
const over = (at) => () => [own(5, at, [0]), STATUS()];
add('song', 'Song', 'Song', 0x10, { size: 3, options: SONG_LIST, control: 'list', list: (v) => (v ? `USB flash drive ${(v & 0xffff) + 1}` : 'None'), help: 'The songs in the unit. The metronome takes the beat of the song.' }, (_v, _ctx, d) => [own(2, 0x10, d.slice(0x10, 0x13)), SONG(), STATUS()]);
add('playing', 'Playback', 'Song', NOW + 3, { options: [[0, 'Stop'], [1, 'Play']], control: 'switch' }, over(5));
const part = (key, label, at, command) => add(key, label, 'Song', NOW + at, { options: [[1, 'On'], [0, 'Muted'], [2, 'Not in song']], control: 'list', dynamic: (d) => (d[NOW + at] === 2 ? { readOnly: true, help: 'The song has no such part.' } : { options: [[1, 'On'], [0, 'Muted']] }) }, over(command));
part('accompaniment', 'Accompaniment', 0x0c, 6); part('leftPart', 'Left hand', 0x0d, 7); part('rightPart', 'Right hand', 0x0e, 8);
add('partBalance', 'Song volume', 'Song', LINK + 5, { min: 56, max: 72, format: signed, help: 'The song against the keyboard.' }, (v) => own(3, 5, [v]));
add('playAll', 'Play all songs', 'Song', 0x15, { options: [[0, 'Off'], [1, 'In order'], [2, 'Shuffled'], [3, 'Mode 3']], help: 'Starts the songs one after the other. The unit has a mode 3 too. How it differs from In order is not known.' }, (v) => [own(2, 0x15, [v]), STATUS()]);
add('tempo', 'Tempo', 'Metronome and tempo', NOW + 8, { size: 2, min: 10, max: 500, control: 'number', ...seven(NOW + 8), help: 'For the song and the metronome.' }, (v) => own(3, 9, [v >> 7, v & 127]));
add('metronome', 'Metronome', 'Metronome and tempo', NOW + 0x0f, { options: OFFON, control: 'switch' }, over(9));
add('beat', 'Beat', 'Metronome and tempo', 0x1f, { options: upTo(6).map((i) => [i, i ? `${i + 1}/4` : '0/4']) });
add('measure', 'Measure', 'Metronome and tempo', NOW + 5, { size: 2, min: 0, max: 16383, readOnly: true, ...seven(NOW + 5), help: 'Where the song is.' });
const firstPiano = () => {
  const d = new Uint8Array(SIZE), put = (at, x) => d.set(x, at);
  put(0, [0, 54, 64, 64, 64, 56, 0, 0, 0, 0, 2, 0, 19, 2, 0, 0, 1, 0, 0, 50, 4, 0, 64, 64, 2, 0, 1, 0, 64, 3, 0, 3]);
  put(NOW, [0, 64, 0, 0, 0, 0, 1, 0, 0, 108, 0, 0, 2, 1, 1, 0, 0]); put(LINK, [0, 1, 0, 0, 0, 64, 1, 64, 0, 0, 108, 0]);
  return d;
};
const piano = (raw) => { const x = raw?.[0] === 0xf0 && raw.at(-1) === 0xf7 && raw.length > 13 ? parseDt1(raw, MODEL) : null; return x?.ok && x.addr[0] === 1 && !x.addr[1] ? x : null; };
/** The bytes of a message of the unit into the page's; false when they are none of it. */
function put(d, x) {
  const b = BLOCKS.find(([page]) => page === x.addr[2]); let hit = false;
  if (b) x.data.forEach((v, i) => { const at = x.addr[3] + i; if (at < b[2]) { d[b[1] + at] = v; hit = true; } });
  // transpose and tempo are written at one address and read at another
  if (hit && x.addr[2] === 3 && x.addr[3] === 7) d[NOW + 1] = d[LINK + 7];
  if (hit && x.addr[2] === 3 && x.addr[3] === 9) d.copyWithin(NOW + 8, LINK + 9, LINK + 11);
  return hit;
}
/** The whole page, in the unit's order: the mode first, the volume after its limit, the beat after the song that sets it. 02 15 starts all songs: it stays out. */
const pianoMessages = (d) => [...CONNECT, own(2, 0, [d[0]]), own(2, MAIN, d.subarray(MAIN, MAIN + 3)), own(2, SECOND, d.subarray(SECOND, SECOND + 3)),
  ...(d[0] === TWIN ? [] : [own(2, 1, [d[1]]), own(2, LEFT, d.subarray(LEFT, LEFT + 3))]), own(2, 2, d.subarray(2, 7)), own(2, 0x14, [d[0x14]]), own(2, 0x10, d.subarray(0x10, 0x13)), own(2, 0x18, d.subarray(0x18, 0x1e)), own(2, 0x13, [d[0x13]]), own(2, 0x1f, [d[0x1f]]), own(3, 5, [d[LINK + 5]]), own(3, 7, [d[NOW + 1]]), own(3, 9, [d[NOW + 8], d[NOW + 9]])];
const command = (label, at, title, more = []) => ({ label, title, run: async (api) => { api.send([...CONNECT, own(5, at, [0]), ...more.map((f) => f())]); } });
const pianoPage = {
  key: 'piano', page: 'Piano', icon: '▥', label: 'Piano', size: SIZE, params: PIANO, init: firstPiano, cols: 3, autoLoad: true, mainlib: false, generator: false,
  fetch: async (api) => {
    for (const m of CONNECT) await api.g.client.send(Uint8Array.from(m));
    const d = firstPiano(); for (const [page, at, size] of BLOCKS) d.set(await readBlock(api.g.client, MODEL, DEV, [1, 0, page, 0], size), at);
    return d;
  },
  receive: (raw, d) => { const x = piano(raw), out = Uint8Array.from(d); return x && put(out, x) ? out : null; },
  sendAll: { label: `Send to ${NAME}`, title: 'Tones, sound, song and tempo. Playback and the metronome stay as they are.', memory: false, build: pianoMessages },
  toSyx: (d) => pianoMessages(d).flat(),
  fromSyx: (msgs) => { const d = firstPiano(); let hit = false; for (const m of msgs) { const x = piano(m); if (x && x.addr[2] === 2) { hit = put(d, x) || hit; } else if (x) put(d, x); } return hit ? d : null; },
  actions: [
    command('To the start', 2, 'The song goes back to its start'), command('Back', 0, 'One measure back'), command('Forward', 1, 'One measure on'),
    command('Previous song', 0x0a, 'Select the song before', [SONG]), command('Next song', 0x0b, 'Select the song after', [SONG]),
    { label: 'Tempo of the song', title: 'The tempo goes back to the song\'s own', run: async (api) => { api.send([...CONNECT, own(3, 0x0b, [1]), STATUS()]); } },
  ],
  note: `The page follows what you change on the ${NAME}. To keep key touch, brilliance, ambience and tuning at power off, use Memory Backup on the unit.`,
};

// ------------------------------------------------------------------ the GS sound source
const SC = soundCanvas({
  id: 'roland-fp30', name: NAME, data: UNIT, pools, generation: 2, ident: /^$/, unitSetup: [], coverage: '',
  options: { voices: 128, fallback: true, kitRound: 0x40, bendMin: 0x40, voiceLimit: false, receiveBankLsb: true },
});
const START_EFFECT = [0, 0x40, 0, 64, ...Array(19).fill(0), 14];
/** After a GS reset map 2, which no part plays then, holds the unit's other standard set (as at power on): what differs from map 1, by column and note. */
const OTHER_SET = [{ 95: 60, 96: 60, 105: 60, 106: 62, 107: 64, 108: 66 }, { 24: 127, 25: 127, 26: 127, 95: 102, 96: 85 }, {}, { 95: 34, 96: 34 }, { 24: 0, 25: 0, 26: 0, 95: 32, 96: 32, 105: 50, 106: 50, 107: 50, 108: 50 },
  { 24: 0, 26: 0, 95: 64, 96: 64, 105: 64, 106: 64, 107: 64, 108: 64 }, { 25: 16 }];
const otherSet = (d) => { OTHER_SET.forEach((cells, k) => { for (const [n, v] of Object.entries(cells)) d[drumByte(1, k, Number(n))] = v; }); return d; };
/** A GS reset sets back only the drum maps that a part plays, so both get one first. It leaves the key shift and the pan of all parts as they are: they go out after it. */
const resetMessages = (set, reset) => [set([0x40, 0x10, 0x15], [1]), set([0x40, 0x11, 0x15], [2]), reset, set([0x40, 0, 5], [0x40]), set([0x40, 0, 6], [0x40])];
const GSP = gsPiano({ name: NAME, family: 'roland-fp30-effect', SC, MIDI_TONES, EFFECTS, EFX_TEXTS, firstDrums: otherSet, resetMessages, startEffect: START_EFFECT }), { ONE, GS } = GSP;

// ------------------------------------------------------------------ the library
const recognise = (raw) => { const x = piano(raw); return x ? x.addr[2] === 2 : GSP.recognise(raw); };
function libraryItems(msgs) {
  const own2 = msgs.filter(piano), data = own2.length ? pianoPage.fromSyx(own2) : null;
  return [...(data ? [{ key: 'piano', label: pianoPage.label, name: '', object: 'piano', data, msgs: own2 }] : []), ...GSP.libraryItems(msgs.filter((m) => !piano(m)))];
}
const describe = (raw) => {
  const x = piano(raw);
  if (x) { const p = PIANO.find((y) => BLOCKS.some(([page, at]) => page === x.addr[2] && y.offset === at + x.addr[3])); return `${NAME} ${x.addr[2] === 5 ? 'command' : x.data.length < 4 && p ? p.label.toLowerCase() : 'piano settings'}`; }
  return GSP.describe(raw);
};

// ------------------------------------------------------------------ demo unit
function simulate() {
  const P = (key) => PIANO.find((p) => p.key === key);
  const gs = ONE.def.simulate(), fx = GSP.demoEffect(), st = { ...gs.state, piano: firstPiano(), open: false, ...fx.x };
  st.piano[LINK] = st.piano[LINK + 1] = st.piano[LINK + 6] = 0;
  otherSet(st.gs.drums);
  const say = (page, at, size) => own(page, at, st.piano.subarray(BLOCKS.find(([p]) => p === page)[1] + at, BLOCKS.find(([p]) => p === page)[1] + at + size));
  const told = () => st.piano[LINK] === 0 && st.piano[LINK + 1] === 1;
  function takePiano(x) {
    const [, , page, at] = x.addr, d = st.piano, report = [];
    if (page === 3 && at === 6) { st.open = !!x.data[0]; d[LINK + 6] = x.data[0]; return []; }
    if (!st.open) return [];
    if (page === 3) {
      put(d, x); if (!at) return []; 
      if (at === 0x0b && x.data[0] === 1) { d[NOW + 8] = 0; d[NOW + 9] = 108; }
      return told() ? (at === 7 ? [say(1, 1, 1)] : at === 9 || at === 0x0b ? [say(1, 8, 2)] : []) : [];
    }
    if (page === 2) {
      const song = hex(d.subarray(0x10, 0x13)), mode = d[0]; put(d, x);
      if (d[0] !== mode) P('mode').after(d); for (const [t, k] of [[MAIN, 'tone'], [SECOND, 'dualTone']]) if (at <= t && at + x.data.length > t) P(k).after(d); d[4] = at === 4 ? (d[2] = d[4]) : d[2]; d[0x13] = Math.min(d[0x13], volumeTop(d));
      if (hex(d.subarray(0x10, 0x13)) !== song) d[0x1f] = 3;
      return [];
    }
    if (page !== 5) return [];
    const flip = (i) => { if (d[NOW + i] < 2) d[NOW + i] ^= 1; report.push([1, i, 1]); };
    if (at === 5) flip(3); else if (at >= 6 && at <= 8) flip(at + 6); else if (at === 9) flip(15);
    else if (at === 0x0a || at === 0x0b) { d[0x12] = (d[0x12] + (at === 0x0b ? 1 : SONGS.length - 1)) % SONGS.length; d[0x1f] = 3; report.push([2, 0x10, 20]); }
    return told() ? report.map((r) => say(...r)) : [];
  }
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return b[2] === DEV || b[2] === 0x7f ? [Uint8Array.from([0xf0, 0x7e, DEV, 6, 2, 0x41, 0x42, 0, 0, 0x20, 0, 1, 0, 0, 0xf7])] : null;
      const x = b[2] === DEV ? parseDt1(b, MODEL, 4, [0x11, 0x12]) : null;
      if (x?.ok) {
        if (x.addr[0] !== 1 || x.addr[1]) return null;
        if (b[7] === 0x12) return takePiano(x).map((m) => Uint8Array.from(m));
        const block = BLOCKS.find(([p]) => p === x.addr[2]), size = addrToInt(x.data); return block && x.addr[3] + size <= block[2] ? [Uint8Array.from(say(block[0], x.addr[3], size))] : null;
      }
      if (fx.take(b)) return null;
      const kept = st.gs.system.slice(5, 7), other = st.gs.drums.slice(MAP_SIZE), used = upTo(16).some((p) => (st.gs.parts[p * PART_SIZE + 5] & 0x30) === 0x10), out = gs.handle(b);
      if (b[4] === 0x12 && b[5] === 0x40 && !b[6] && b[7] === 0x7f && b[8] !== 0x7f) { if (used) otherSet(st.gs.drums); else st.gs.drums.set(other, MAP_SIZE); st.gs.system.set(kept, 5); }
      return out;
    },
  };
}

const PORT = /Roland Digital Piano|FP-?30/i, isOwnPiano = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((v, i) => raw[3 + i] === v);
const step = ([page, , size], label) => ({ label, entry: 'Piano', group: 'Piano', bytes: () => [ask(page, 0, size)], expect: 1, accept: (raw) => piano(raw)?.addr[2] === page });
export default {
  ...ONE.def,
  simulate,
  credits: { text: 'fp30remote, an open source remote control for this piano, served as a reference for its messages. No code was copied. Thanks to its author.', link: 'fp30remote', href: 'https://github.com/bluebrother/fp30remote' },
  coverage: 'Edits the piano\'s own settings live: tones, split, dual, volume, touch, tuning, songs, tempo. Edits all GS settings: 16 parts, both drum maps, reverb, chorus, insertion effect. Checked with its own OS 1.05 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: GS_MODEL, deviceIdDefault: DEV }, deviceId: false,
  identity: { family: [0x42, 0], model: [0, 0x20] }, // F0 7E 10 06 02 41 42 00 00 20 00 01 00 00 F7
  minGap: 10,
  // a song takes up to 0.1 s to load, then it sets tempo and beat: what follows waits for it
  gapAfter: (b) => (isOwnPiano(b) && b[7] === 0x12 && ((b[10] === 2 && (b[11] === 0x10 || !b[11])) || (b[10] === 5 && b[11] >= 0x0a)) ? 300 : 0),
  ports: { input: PORT, output: PORT },
  link: ({ input = '' } = {}) => ({ key: 'usb', label: 'USB or Bluetooth', short: 'USB', can: ['sysex', 'cc', 'pc', 'notes', 'bend', ...(input ? ['reply'] : [])], note: input ? 'Everything works here.' : `Select the port of the ${NAME} as the input too. Then the Piano page can read the unit.` }),
  linkNeeds: { reply: 'the input port of the unit' },
  unitSetup: [
    { name: 'USB cable', value: 'In the USB COMPUTER port', where: 'On the back', need: 'everything this editor sends.', required: true, more: 'Bluetooth works too on units that have it: set Bluetooth to On and to MIDI.' },
    { name: 'Local control', value: 'On', where: 'Hold [FUNCTION] and press the key for On', need: 'hearing the unit when you play its keys.', when: 'You play on the unit itself.' },
  ],
  recognise, isOwn: (raw) => isOwnPiano(raw) || recognise(raw), isRequest: (raw) => isOwnPiano(raw) ? raw[7] === 0x11 : SC.def.isRequest(raw), describe, libraryItems,
  fullDump: BLOCKS.map((b, i) => step(b, ['Piano settings', 'Song and tempo', 'Connection'][i])),
  objects: [pianoPage, ...GSP.objects],
  midiNotes: ['The unit receives on all 16 channels. It sends what you play on one channel (MIDI transmit channel, 1-16).', 'Program changes with CC 0 and CC 32 select 458 tones.'],
};
export const _test = { ...GSP, MODEL, CONNECT, own, ask, follow: ONE.follow, firstPiano, pianoMessages };
