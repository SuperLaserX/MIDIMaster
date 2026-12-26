// Yamaha RX5 (1986): 100 patterns, 20 songs, 3 chains and 64 voices (24 inside, 12 copies, 28 of a cartridge). Made from its two OS ROMs,
// which answer the editor in an emulator (tools/yamaha/rx5_emu.mjs, tests/yamaha-rx5-emu.test.js); docs/devices/yamaha-rx5.md.
//
// One dump: the whole memory. It sends it only while its display shows "Transmit Bulk ?" and takes it only at "Receive Bulk ?", so the user
// turns the page between reading and sending.
import { lmSimulator, YAMAHA } from './yamaha-lm.js';
import { rxEditor, each } from './yamaha-rx.js';
import { gateMs } from './yamaha-ptx8-data.js';
import * as F from './yamaha-rx5-format.js';
import * as TR from './yamaha-rx5-translate.js';

const NAME = 'RX5', { PADS } = F, SEND = 'Transmit Bulk ?', TAKE = 'Receive Bulk ?', INNER = F.INTERNAL.length;
const plus = (v) => (v > 0 ? `+${v}` : String(v)), within = (v, a, b) => Math.max(a, Math.min(b, Math.round(v || 0)));
const PAGE = { read: [SEND, 10], check: [SEND, 10], send: [TAKE, 9] };
const turnText = (what) => `On the ${NAME}: press MIDI, then the job key, then ${String(PAGE[what][1]).padStart(2, '0')}. The display shows "${PAGE[what][0]}". Leave it there and go on.`;

// ------------------------------------------------------------------ a hit: a level around that of the voice, and settings of its own
const HIT_FIELDS = [
  { key: 'pitch', label: 'Pitch', min: -600, max: 600, default: 0, help: 'In steps of 10 cents, added to the pitch of the voice: 120 is an octave' },
  { key: 'attack', label: 'Attack', min: -63, max: 63, default: 0, help: 'Added to the attack rate of the voice' },
  { key: 'decay', label: 'Decay', min: -63, max: 63, default: 0, help: 'Added to both decay rates of the voice' },
  { key: 'rev', label: 'Reverse', min: 0, max: 1, default: 0, options: [[0, 'OFF'], [1, 'ON']], help: 'Plays the wave backwards' },
  { key: 'damp', label: 'Damp', min: 0, max: 1, default: 0, options: [[0, 'OFF'], [1, 'ON']], help: 'Stops the sound instead of playing it. The other settings of the hit are not used' },
];
const CENTRE = 64, play = (h) => ({ vel: within(CENTRE + 2 * h.level, 1, 127), ...Object.fromEntries(HIT_FIELDS.filter((f) => h[f.key]).map((f) => [f.key, h[f.key]])) });
const hit = (e) => ({ level: within((e.vel - CENTRE) / 2, -31, 31), ...Object.fromEntries(HIT_FIELDS.map((f) => [f.key, within(e[f.key], f.min, f.max)])) });

// ------------------------------------------------------------------ song rows: marks are codes from 200, texts from 300
const START = 200, AGAIN = 201, TEMPO = 202, VOLUME = 203, TEXT = 300, WORDS = ['INTRO', 'VERSE', 'CHORUS', 'BRIDGE', 'FILL', 'SOLO', 'BREAK', 'ENDING', 'A', 'B', 'C', 'D', 'E', 'F'];
const words = (st) => (st.words ??= [...WORDS]);
const wordCode = (st, t) => { const l = words(st); let i = l.indexOf(t); if (i < 0) i = l.push(t) - 1; return TEXT + i; };
const signed = (r, v) => (r.down ? -v : v);
function step(r, st) {
  if (r.pattern !== undefined) return { pattern: r.pattern, a: 1, b: 0 };
  if (r.start) return { pattern: START, a: 1, b: 0 };
  if (r.times !== undefined) return { pattern: AGAIN, a: r.times, b: 0 };
  if (r.tempo !== undefined) return { pattern: TEMPO, a: signed(r, r.tempo) || 0, b: r.beats, down: r.down };
  if (r.volume !== undefined) return { pattern: VOLUME, a: signed(r, r.volume) || 0, b: 0, down: r.down };
  return { pattern: wordCode(st, r.mark), a: 1, b: 0 };
}
function row(x, st) {
  const a = Math.round(x.a ?? 0), down = a < 0 || (a === 0 && !!x.down);
  if (x.pattern === START) return { start: 1 };
  if (x.pattern === AGAIN) return { times: within(a, 1, 99) };
  if (x.pattern === TEMPO) return { tempo: within(Math.abs(a), 0, 99), beats: within(x.b, 0, 99), down };
  if (x.pattern === VOLUME) return { volume: within(Math.abs(a), 0, 31), down };
  return { mark: words(st)[x.pattern - TEXT] ?? '' };
}

const copyOf = (ctx, i) => { const b = E.image(E.stateOf(ctx)); return b[F.COPY_AT + i]; };
const voiceLabel = (n, ctx) => (n < INNER || n >= INNER + F.COPIES || !ctx ? PADS[n] : `${PADS[n]} (${PADS[copyOf(ctx, n - INNER)] ?? '?'})`);
const u = {
  name: NAME, id: 'yamaha-rx5', F, def: () => def, songText: (i) => String(i).padStart(2, '0'), notes: () => F.NOTES,
  play, hit, noteFields: HIT_FIELDS,
  shown: (st, i) => i < INNER + F.COPIES || (st.cartFor !== st.copy ? ((st.cartFor = st.copy), (st.cart = !!st.copy && F.parse(st.copy).patterns.some((p) => F.hitsOf(p).some((h) => h.inst >= INNER + F.COPIES)))) : !!st.cart),
  windows: {
    voice: { at: F.VOICE_AT, size: F.VOICE_SIZE, count: F.VOICES, label: (n, ctx) => `Voice ${voiceLabel(n, ctx)}` },
    copies: { at: F.COPY_AT, size: F.COPY_SIZE, label: () => 'Copies and outputs' },
    chain: { at: F.CHAIN_AT, size: F.CHAIN_SIZE, count: F.CHAINS, label: (n) => `Chain ${n}` },
  },
  marks: (st) => [[START, 'Repeat from here'], [AGAIN, 'Repeat to here'], [TEMPO, 'Tempo change'], [VOLUME, 'Volume change'], ...words(st).map((t, i) => [TEXT + i, `Mark "${t}"`])],
  step, row, tempo: { get: (s) => s.tempo || null, set: (s, v) => ({ ...s, tempo: within(v, 40, 250) }) },
  columns: [{ key: 'a', label: 'Times / change', min: -99, max: 99, initial: 1 }, { key: 'b', label: 'Over beats', min: 0, max: 99, initial: 0 }],
  lists: {
    patterns: [
      ['Beats', (pick, p, set, _c, t) => pick(each(99, (i) => [i + 1, String(i + 1)]), p.beats, `Beats of a bar of ${t}`, (v) => set({ beats: v }))],
      ['Beat length', (pick, p, set, _c, t) => pick(F.UNITS.map(([n], i) => [i, `1/${n}`]), p.unit, `Length of a beat of ${t}`, (v) => set({ unit: v }))],
      ['Bars', (pick, p, set, _c, t) => pick(each(99, (i) => [i + 1, String(i + 1)]), p.bars, `Bars of ${t}`, (v) => set({ bars: v }))],
    ],
    songs: [
      ['Name', (pick, s, set, _c, t) => pick.text(s.name, F.NAME, `Name of ${t}, up to ${F.NAME} characters`, (v) => set({ name: F.songName(v) }))],
      ['Init Tempo', (pick, s, set, _c, t) => pick([[0, 'OFF'], ...each(211, (i) => [40 + i, String(40 + i)])], s.tempo, `Tempo set when ${t} starts; OFF: the tempo of the unit stays`, (v) => set({ tempo: v }))],
    ],
  },
  editor: {
    timeout: 14000,
    turn: (api, what) => api.confirm(what === 'send' ? 'Now sending' : what === 'check' ? 'Now reading back' : `Read the ${NAME}`, turnText(what), 'Go on'),
  },
  texts: {
    noAnswer: `Its display must show "${SEND}" (MIDI, job 10), its Device# must be this editor's device number, and MIDI must go both ways.`,
    notTaken: `It takes it only while its display shows "${TAKE}" (MIDI, job 09), and with Mem. Protect off.`,
    before: turnText('read'),
    pattern: 'Velocity 64 is the level of the voice; 2 up or down are one level step. Event list: pitch, attack, decay, reverse and damp of a hit. Sounds of a wave cartridge: switch on all notes; they are 65 to 92.',
    song: 'A row is a pattern or a mark. Repeat to here: goes back to Repeat from here that many more times. Tempo change: faster or slower by up to 99, over so many quarter notes (0: at once). Volume change: levels up or down by up to 31. Names and first tempos: Pattern list page.',
    transport: `The ${NAME} plays the pattern or song in its display. It needs CLOCK: MIDI (CLOCK key).`,
    preview: `Editor plays: the notes go to the ${NAME}, by the notes it has after Initialize Note (MIDI, job 05). Levels change half as much as in its own patterns; pitch, attack, decay, reverse and damp are not heard.`,
    lists: 'Meters, song names, first tempos, copy and clear. The hits are edited on the Pattern page, the rows of a song on the Song page. Nothing is written until Send.',
    memory: `All patterns, songs, chains and voices, as read. Not in it: notes and channels, pads, accents, swing, tempo and the outputs of the 24 sounds inside. They stay on the ${NAME}.`,
  },
};
const R = rxEditor(u), { E } = R;

// ------------------------------------------------------------------ voices
const num = (key, label, group, offset, min, max, more) => ({ key, label, group, offset, min, max, ...more });
const cents = (v) => `${plus(10 * v)} cent`, fromCents = (t) => { const v = Math.round(parseFloat(t) / 10); return Number.isFinite(v) ? v : null; };
const VOICE = E.page('voice', {
  page: 'Voice', icon: '♪', label: 'Voice', cols: 3, layout: [{ group: 'Voice' }, { group: 'Envelope' }, { group: 'Bend' }],
  params: [
    num('level', 'Voice Level', 'Voice', 11, 0, 31),
    num('pitch', 'Pitch', 'Voice', 0, -360, 240, { covers: [0, 1], format: cents, parse: fromCents, get: (d) => (d[0] & 7) * 120 + d[1] - 360, set: (d, v) => { d[0] = (d[0] & 0xf8) | Math.floor((v + 360) / 120); d[1] = (v + 360) % 120; }, help: 'In steps of 10 cents' }),
    { key: 'loop', label: 'Sound Loop', group: 'Voice', offset: 0, options: [[0, 'OFF'], [1, 'ON']], get: (d) => (d[0] & 0x40 ? 0 : 1), set: (d, v) => { d[0] = (d[0] & ~0x40) | (v ? 0 : 0x40); }, help: 'ON: the end of the wave goes round until the envelope or the gate time ends it' },
    num('gate', 'Gate Time', 'Voice', 7, 1, 92, { format: (v) => `${gateMs(v)} ms`, parse: (t) => { const ms = parseFloat(t); return Number.isFinite(ms) ? each(92, (i) => i + 1).reduce((a, b) => (Math.abs(gateMs(b) - ms) < Math.abs(gateMs(a) - ms) ? b : a)) : null; }, help: 'How long the voice sounds before its release' }),
    num('attack', 'Attack Rate', 'Envelope', 2, 1, 99), num('decay1', 'Decay1 Rate', 'Envelope', 3, 1, 99), num('decay1Level', 'Decay1 Level', 'Envelope', 6, 1, 60), num('decay2', 'Decay2 Rate', 'Envelope', 5, 1, 99), num('release', 'Release Rate', 'Envelope', 4, 1, 99),
    num('bendRate', 'Bend Rate', 'Bend', 8, 0, 60, { help: 'How fast the pitch moves' }),
    num('bendRange', 'Bend Range', 'Bend', 9, -60, 60, { format: plus, get: (d) => (d[9] & 0x80 ? -(d[9] & 0x7f) || 0 : d[9]), set: (d, v) => { d[9] = v < 0 ? 0x80 | -v : v; }, help: 'How far the pitch moves during the hit' }),
  ],
  groupInfo: { Envelope: { note: 'Rates: a higher number is faster.' } },
  note: `${E.waits} Voices as stored with Store Voice. Crt: only with a wave cartridge in the slot.`,
  toCommon: TR.voiceToCommon, fromCommon: TR.voiceFromCommon,
});

// ------------------------------------------------------------------ the 12 copies, and the outputs of all but the inner sounds
const OUT = 17, OUTPUT = each(12, (i) => [i, String(i + 1)]), SOURCES = each(F.VOICES, (n) => n).filter((n) => n < INNER || n >= INNER + F.COPIES).map((n) => [n, PADS[n]]);
const COPIES = E.page('copies', {
  page: 'Copies', icon: '⧉', label: 'Copies and outputs', params: [
    ...each(F.COPIES, (i) => [{ key: `src${i}`, label: 'Copy of', group: PADS[INNER + i], offset: i, options: SOURCES }, { key: `out${i}`, label: 'Output', group: PADS[INNER + i], offset: OUT + i, options: OUTPUT }]).flat(),
    ...each(28, (i) => ({ key: `cart${i}`, label: PADS[INNER + F.COPIES + i], group: 'Cartridge sounds: output', offset: OUT + F.COPIES + i, options: OUTPUT })),
  ],
  note: `${E.waits} A copy plays the wave of its source with a voice of its own (Voice page, Cp 1 to Cp 12). The 24 sounds inside have fixed outputs, two on each.`,
  toCommon: TR.keepToCommon('copies', 'RX5 copies and outputs'), fromCommon: TR.keepFromCommon('copies'),
});

// ------------------------------------------------------------------ chains of songs
const CHAIN = E.page('chain', {
  page: 'Chains', icon: '⇄', label: 'Chain', cols: 5, name: (d) => String.fromCharCode(...d.subarray(0, F.NAME)).trimEnd(),
  nameField: { length: F.NAME, help: 'The name of the chain, up to 8 characters. Empty: no name', get: (d) => String.fromCharCode(...d.subarray(0, F.NAME)).trimEnd(), set: (d, t) => { const s = F.songName(t).padEnd(F.NAME); for (let i = 0; i < F.NAME; i++) d[i] = s.charCodeAt(i); return d; } },
  params: each(F.STEPS, (s) => ({ key: `s${s}`, label: `Step ${s + 1}`, group: 'Chain', offset: F.NAME + s, options: [[F.END, 'END'], ...each(F.SONGS, (i) => [i, `Song ${u.songText(i)}`])], dynamic: (d) => ({ hidden: d.subarray(F.NAME, F.NAME + s).includes(F.END) }) })),
  groupInfo: { Chain: { note: `The songs play in this order, up to END. All three chains together have room for ${F.STEPS} songs; a name takes 8 of them.` } },
  toCommon: TR.keepToCommon('chain', 'RX5 chain'), fromCommon: TR.keepFromCommon('chain'),
});

const def = {
  coverage: `Edits the ${NAME}'s 100 patterns, 20 songs, 3 chains and 64 voices through its whole memory. Nothing is live: it has no messages for single settings. Its MIDI notes, pads and accents stay on the unit. Checked with its own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [YAMAHA], deviceIdDefault: 0 }, identity: false, sds: false,
  unitSetup: [
    { name: 'Device#', value: 'this editor\'s device number', where: 'MIDI key, job 08', need: 'reading and sending.', required: true, more: 'Number 01 is SysEx device ID 0 here. OFF: it neither sends nor takes its memory.' },
    { name: SEND, value: 'in the display while the editor reads', where: 'MIDI key, job 10', need: 'reading its memory.', required: true, more: 'On any other page it does not answer. The editor says when to turn the page.' },
    { name: TAKE, value: 'in the display while the editor sends', where: 'MIDI key, job 09', need: 'taking what the editor sends.', required: true, more: '"Bulk Received !" in the display: it has what was sent.' },
    { name: 'Mem. Protect', value: 'OFF', where: 'UTILITY key, job 03', need: 'taking what the editor sends.', required: true },
    { name: 'CLOCK', value: 'MIDI', where: 'CLOCK key', need: 'Start and Stop from the editor.' },
  ],
  describe: R.describe, recognise: R.good, isOwn: F.BULK.isDump, isRequest: F.BULK.isAsk,
  simulate: () => lmSimulator(F.BULK, demo()), pages: [R.listsPage], groove: R.groove,
  libraryItems: (msgs) => R.libraryItems(msgs).flatMap((x) => (x.object !== 'memory' ? [x] : [x, ...each(F.VOICES, (n) => ({ key: `${x.key}v${n}`, label: `Voice ${PADS[n]}`, name: PADS[n], object: 'voice', data: E.part(x.data, 'voice', n), msgs: x.msgs }))])),
  objects: [VOICE, COPIES, CHAIN, R.memory],
  requests: [{ label: 'Whole memory', bytes: F.BULK.ask, needs: 'reply' }],
  fullDump: [{ label: `Whole memory (the display must show "${SEND}")`, entry: 'Whole memory', bytes: F.BULK.ask, accept: F.BULK.isDump, expect: 1, timeout: 14000, retry: 1, seconds: 11 }],
  midiNotes: [
    'With Ch Message on, a note on the Receive Ch plays the sound that has it. A velocity of 64 is the level of the voice; 4 up or down are one level step.',
    'With Note# Asgn on VOICE each sound has one note. After Initialize Note: 40-63 the sounds inside, 24-35 the copies, 65-92 the cartridge.',
    'Song Select, Start, Stop, Continue and MIDI clock work with CLOCK on MIDI.',
  ],
};
export default def;

/** Something to show: a beat of two patterns, and a song of them. */
function demo() {
  const m = F.empty(), h = (tick, inst, more) => ({ tick, inst, ...F.HIT, ...more });
  const beat = (extra) => F.withHits(F.emptyPattern(), [...each(8, (i) => h(12 * i, 14, { level: i % 2 ? -6 : 0 })), h(0, 0), h(42, 0, { level: -4 }), h(48, 0), h(24, 2), h(72, 2), ...extra]);
  m.patterns[0] = beat([]); m.patterns[1] = beat([h(84, 6, { pitch: 30 }), h(90, 8)]); m.songs[0] = { name: 'DEMO', tempo: 112, rows: [{ mark: 'A' }, { start: 1 }, { pattern: 0 }, { times: 2 }, { pattern: 1 }] };
  const b = F.build(m); b.set([0], F.CHAIN_AT + F.NAME); return b;
}
export const _test = { R, E, u, turnText };
