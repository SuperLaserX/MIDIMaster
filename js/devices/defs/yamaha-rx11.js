// Yamaha RX11 (1984): 100 patterns, 10 songs, a chain and the sounds of its 16 pads. Made from its OS 1.0, which answers the editor in an
// emulator (tools/yamaha/rx11_emu.mjs, tests/yamaha-rx11-emu.test.js); docs/devices/yamaha-rx11.md.
//
// Two dumps: the whole memory (patterns, songs, chain; a cassette recording holds the same bytes) and the setup of the pads. A setting of the setup also has its own message.
import { lmSimulator, YAMAHA } from './yamaha-lm.js';
import { rxEditor, each, pad2, noteText } from './yamaha-rx.js';
import * as F from './yamaha-rx11-format.js';
import * as TR from './yamaha-rx11-translate.js';

const NAME = 'RX11', { PADS, CHOICES } = F, dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
/** One setting: the parameter number and its value. 7D 0: SYS EXCL to AVAIL, which it needs for its dumps. */
export const oneSetting = (ctx, n, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), 3, n, v, 0xf7];
export const AVAILABLE = (ctx) => oneSetting(ctx, 0x7d, 0);
const isOne = (r) => r[0] === 0xf0 && r[1] === YAMAHA && r[2] >> 4 === 1 && r[3] === 3 && r.length === 7;
const numberOf = (offset) => (offset < 0x50 ? offset : offset + 0x24), offsetOf = (n) => (n < 0x50 ? n : n >= 0x74 && n < 0x7d ? n - 0x24 : -1);

const SETS = [['level', 'INST LEVEL', 0x20], ['accent', 'ACCENT LEVEL', 0x30], ['pan', 'PANNING', 0x40]];
const setupIn = (ctx) => { const x = ctx?.data ?? ctx?.objectData; return x?.setup ?? F.emptySetup(); };
const u = {
  name: NAME, id: 'yamaha-rx11', F, def: () => def, songText: (i) => String(i),
  notes: (ctx) => Array.from(setupIn(ctx).slice(0x10, 0x20)),
  windows: { chain: { at: F.CHAIN_AT, size: F.STEPS, label: () => 'Song chain' } },
  wake: (ctx) => [AVAILABLE(ctx)], asks: true,
  marks: [[200, 'Repeat'], [201, 'Tempo change']],
  step: (r) => (r.pattern !== undefined ? { pattern: r.pattern, a: 1, b: 1 } : r.tempo !== undefined ? { pattern: 201, a: r.tempo, b: 1 } : { pattern: 200, a: r.times, b: r.to }),
  row: (x) => (x.pattern === 201 ? { tempo: Math.max(-63, Math.min(63, x.a ?? 0)) } : { to: Math.max(1, x.b ?? 1), times: Math.max(1, x.a ?? 1) }),
  columns: [{ key: 'a', label: 'Times / tempo change', min: -63, max: 99, initial: 1 }, { key: 'b', label: 'From part', min: 1, max: 99, initial: 1 }],
  lists: {
    patterns: [
      ['Beats', (pick, p, set, _c, t) => pick(each(99, (i) => [i + 1, String(i + 1)]), p.beats, `Beats of a bar of ${t}`, (v) => set({ beats: v }))],
      ['Beat length', (pick, p, set, _c, t) => pick(F.UNITS.map(([n], i) => [i, `1/${n}`]), p.unit, `Length of a beat of ${t}`, (v) => set({ unit: v }))],
      ['Bars', (pick, p, set, _c, t) => pick(each(99, (i) => [i + 1, String(i + 1)]), p.bars, `Bars of ${t}`, (v) => set({ bars: v }))],
    ],
    songs: SETS.map(([key, label, at]) => [`${label} SET`, (pick, s, set, ctx, t) => pick([[0, 'none'], ...(s[key] ? [[1, 'in the song']] : []), [2, 'as on the Setup page']], s[key] ? 1 : 0, `${label} of all pads, set when ${t} starts`, (v) => { if (v !== 1) set({ [key]: v ? F.setOf(key, Array.from(setupIn(ctx).slice(at, at + 16))) : null }); })]),
  },
  texts: {
    tapeOut: 'On the RX11: hold FUNCTION and press 1, then 4 (LOAD), and YES twice; then play the file into its cassette input. It replaces all patterns and songs.',
    noAnswer: 'Check that MIDI goes both ways, that its SYS EXCL CH is this editor\'s device number, and that it shows a pattern or a song and is stopped.',
    notTaken: 'Stop it, leave its edit and function pages, and send again.',
    before: 'It must be stopped, with a pattern or song in its display.',
    pattern: 'A hit is plain or accented: velocities from 90 up are accents. Bars, meter and copy: Pattern list page. Its swing and tempo stay on the unit.',
    song: 'A row is a pattern or a mark. Repeat: goes back to the part given in "From part" that many more times; parts are counted without the marks. Tempo change: faster or slower from there on, by up to 63. Levels and pans at the start of a song: Pattern list page.',
    transport: `The ${NAME} plays the pattern or song in its display. It needs its clock on MIDI (FUNCTION 0).`,
    preview: `Editor plays: the notes go to the ${NAME}'s pads, by the notes of the Setup page. It needs CH INFO on AVAIL and the right channel (FUNCTION 8).`,
    lists: 'Meters, levels, copy and clear. The hits are edited on the Pattern page, the rows of a song on the Song page. The level and pan sets of a song keep levels in steps of 2. Nothing is written until Send.',
    memory: `All patterns, songs and the chain, as read. Not in it: the Setup page, and the tempo, swing and quantize, which stay on the ${NAME}.`,
  },
};
const R = rxEditor(u), { E } = R;

// ------------------------------------------------------------------ the pads: live, one message a setting
const at = (offset, more) => ({ offset, ...more });
const COLUMNS = [
  ['sound', 'Sound', 'Some pads have two to eight sounds', (p) => { const c = CHOICES.find(([pad]) => pad === p); return c && at(0x50 + CHOICES.indexOf(c), { options: c[1].map((t, i) => [i, t]) }); }],
  ['level', 'INST LEVEL', 'How loud a plain hit is', (p) => at(0x20 + p, { min: 0, max: 31 })],
  ['accent', 'ACCENT LEVEL', 'How loud an accented hit is', (p) => at(0x30 + p, { min: 0, max: 31 })],
  ['pan', 'PAN', 'Left and right parts, as in its display; L08 R08 is the centre', (p) => at(0x40 + p, { options: each(15, (i) => [i + 1, `L${pad2(15 - i)} R${pad2(i + 1)}`]) })],
  ['note', 'Note', 'The note that plays the pad, and that it sends', (p) => at(0x10 + p, { options: each(64, (n) => [n + 36, `${noteText(n + 36)} (${n + 36})`]) })],
  ['channel', 'TRNS CH', 'The MIDI channel the pad sends on', (p) => at(p, { options: each(16, (i) => [i, String(i + 1)]) })],
];
const PAD_PARAMS = each(16, (p) => COLUMNS.flatMap(([key, label, help, f]) => { const x = f(p); return x ? [{ key: `p${p}.${key}`, label: `${PADS[p]} ${label}`, group: PADS[p], help, ...x }] : []; })).flat(), padParam = new Map(PAD_PARAMS.map((p) => [p.key, p]));
const SETUP = {
  key: 'setup', page: 'Setup', icon: '▦', label: 'Setup', size: F.SETUP, init: F.emptySetup, name: () => '', params: PAD_PARAMS,
  note: `Every change goes to the ${NAME} at once. Set on the unit, not here: outputs (FUNCTION 6), receive channel (FUNCTION 8), swing, quantize and tempo.`,
  kit: {
    label: 'Pads', places: true, keepOrder: true, columns: COLUMNS.map(([key, label, help]) => ({ key, label, help })), channel: () => null,
    maps: () => [{ key: 'm', label: 'Pads', kit: { label: '', notes: PADS.map((label, note) => ({ note, label })) } }], param: (_m, c, p) => padParam.get(`p${p}.${c}`),
  },
  sendParam: (p, v, _d, ctx) => oneSetting(ctx, numberOf(p.offset), v),
  receive: (raw, d) => { if (F.SETUP_BULK.isDump(raw)) return F.SETUP_BULK.bytesOf(raw); const o = isOne(raw) ? offsetOf(raw[4]) : -1; if (o < 0) return null; const n = Uint8Array.from(d); n[o] = raw[5]; return n; },
  fetch: async (api) => {
    try {
      await api.g.client.send(Uint8Array.from(AVAILABLE(api.ctx)));
      const r = await api.g.client.request(Uint8Array.from(F.SETUP_BULK.ask(api.ctx)), { match: (_m, raw) => F.SETUP_BULK.isDump(raw), timeout: 3000 }), d = F.SETUP_BULK.bytesOf(r.raw ?? r);
      if (d) return d;
    } catch (err) { if (err?.cancelled) throw err; }
    throw new Error(`The ${NAME} did not send its setup. ${u.texts.noAnswer}`);
  },
  sendAll: { label: `Send to ${NAME}`, title: `Send all settings of this page; the ${NAME} keeps them`, memory: true, build: (d, ctx) => F.SETUP_BULK.message(ctx, d) },
  toSyx: (d, ctx) => F.SETUP_BULK.message(ctx, d), fromSyx: (msgs) => { for (const m of msgs) { const b = F.SETUP_BULK.bytesOf(m); if (b) return b; } return null; },
  toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
};

// ------------------------------------------------------------------ the chain of songs
const CHAIN = E.page('chain', {
  page: 'Song chain', icon: '⇄', label: 'Song chain', cols: 5,
  params: each(F.STEPS, (s) => ({ key: `s${s}`, label: `Step ${s + 1}`, group: 'Chain', offset: s, options: [[0xfe, 'END'], ...each(F.SONGS, (i) => [i, `Song ${i}`])] })),
  groupInfo: { Chain: { note: 'The songs play in this order, up to the first END. CHAIN on the unit plays it.' } },
  toCommon: TR.chainToCommon, fromCommon: TR.chainFromCommon,
});

const SET = F.SETUP_BULK, known = (n) => PAD_PARAMS.find((p) => p.offset === offsetOf(n));
function describe(raw) {
  if (SET.isAsk(raw)) return `${NAME} request: setup`;
  if (SET.isDump(raw)) return `${NAME} setup${SET.bytesOf(raw) ? '' : ' (damaged or cut short)'}`;
  if (isOne(raw)) return raw[4] === 0x7d ? `${NAME} SYS EXCL ${raw[5] ? 'UNAVAIL' : 'AVAIL'}` : known(raw[4]) ? `${NAME} ${known(raw[4]).label} = ${raw[5]}` : null;
  return R.describe(raw);
}
const def = {
  coverage: `Edits the ${NAME}'s 100 patterns, 10 songs and song chain through its whole memory, and the sounds, levels, pans, notes and channels of its 16 pads live. Checked with its own OS 1.0 in an emulator, not on hardware.`,
  sysex: { manufacturer: [YAMAHA], deviceIdDefault: 0 }, identity: false, sds: false,
  unitSetup: [
    { name: 'SYS EXCL CH', value: 'this editor\'s device number', where: 'FUNCTION 9, MIDI TRANSMIT', need: 'everything this editor reads and sends.', required: true, more: 'Channel 1 is SysEx device ID 0 here.' },
    { name: 'CH INFO', value: 'AVAIL', where: 'FUNCTION 8, MIDI RECEIVE', need: 'playing its pads over MIDI.', more: 'With OMNI on, or its RECEIVE CH on the channel used here.' },
    { name: 'Sync clock', value: 'MIDI', where: 'FUNCTION 0', need: 'Start and Stop from the editor.' },
  ],
  describe, recognise: (raw) => R.good(raw) || !!SET.bytesOf(raw), isOwn: (raw) => F.BULK.isDump(raw) || SET.isDump(raw), isRequest: (raw) => F.BULK.isAsk(raw) || SET.isAsk(raw),
  simulate: () => rx11Simulator(), pages: [R.listsPage], groove: R.groove,
  libraryItems: (msgs) => msgs.flatMap((raw, i) => { const d = SET.bytesOf(raw); return d ? [{ key: `s${i}`, label: 'Setup', name: 'Setup', object: 'setup', data: d, msgs: [raw] }] : R.libraryItems([raw]).map((x) => ({ ...x, key: `${i}${x.key}` })); }),
  objects: [SETUP, CHAIN, R.memory],
  requests: [{ label: 'Whole memory', bytes: F.BULK.ask, needs: 'reply' }, { label: 'Setup', bytes: SET.ask, needs: 'reply' }],
  fullDump: [
    { label: 'Setup', entry: 'Setup', bytes: SET.ask, accept: SET.isDump, expect: 1, timeout: 3000, retry: 1, seconds: 1 },
    { label: 'Whole memory', entry: 'Whole memory', bytes: F.BULK.ask, accept: F.BULK.isDump, expect: 1, timeout: 8000, retry: 1, seconds: 3 },
  ],
  midiNotes: [
    'A note plays the pad that has it (Setup page). Its velocity sets the level of that hit.',
    'Its pads and patterns send notes, each pad on its own channel; an accent has a higher velocity.',
    'Reading switches SYS EXCL to AVAIL: without it the unit sends no dumps.',
    'Start, Stop, Continue and MIDI clock run it with its clock on MIDI.',
  ],
};
export default def;

/** Something to show: a plain beat of two patterns, and a song of them. */
function demo() {
  const m = F.empty(), beat = (extra) => F.withHits({ ...F.emptyPattern(), bars: 2 }, each(16, (i) => ({ tick: 24 * i, inst: 12, acc: i % 4 === 0 })).concat([0, 120, 192, 312, ...extra].map((tick) => ({ tick, inst: 3 })), [48, 144, 240, 336].map((tick) => ({ tick, inst: 0, acc: true }))));
  m.patterns[0] = beat([]); m.patterns[1] = beat([360, 372]); m.songs[0] = { ...F.emptySong(), rows: [{ pattern: 0 }, { to: 1, times: 2 }, { pattern: 1 }] }; m.chain = [0, ...Array(F.STEPS - 1).fill(0xfe)];
  return F.build(m);
}
/** Demo unit: both dumps, both requests, the messages of single settings. */
export function rx11Simulator() {
  const mem = lmSimulator(F.BULK, demo()), set = lmSimulator(SET, F.emptySetup());
  return { state: { mem: mem.state, set: set.state }, handle(b) { if (isOne(b)) { const o = offsetOf(b[4]); if (o >= 0) set.state.bytes[o] = b[5]; return []; } return SET.isAsk(b) || SET.isDump(b) ? set.handle(b) : mem.handle(b); } };
}
export const _test = { R, E, u };
