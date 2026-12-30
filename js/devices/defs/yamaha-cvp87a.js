// Yamaha Clavinova CVP-87A, 1993 (the CVP-85A and the CVP-83S take the same messages): its panel settings and the tuning of its 88 keys, read and
// written, its 16 MIDI channels and its drum sounds. From its manual and its own program run in an emulator (docs/devices/yamaha-cvp87a.md).
import { UNKNOWN, liveObject, list, range, signed } from './live-rows.js';

const NAME = 'CVP-87A', PRODUCT = 0x34, COMMON = 1, SETTINGS = 22, SIZE = SETTINGS + 4, KEYS = 88, FIRST_KEY = 21, NONE = 255;
const HEAD = [...'SK  CVP\'93'].map((c) => c.charCodeAt(0)), TUNING_HEAD = [0xf0, 0x43, 0x73, PRODUCT, 6, 0, 0, 0, 0x0b, 0];
const ch = (ctx) => (ctx?.channel ?? 0) & 15, sum = (l) => (128 - (l.reduce((a, b) => a + b, 0) & 127)) & 127;
export const own = (...b) => [0xf0, 0x43, 0x73, PRODUCT, ...b, 0xf7], control = (cc, v, n = 0) => own(0x11, n, cc, v);
const ask = (ctx, format = 0x7c) => [0xf0, 0x43, 0x20 | ch(ctx), format, 0xf7];

// ------------------------------------------------------------------ the names, from the manual; their numbers are those of the messages
const VOICES = ('PIANO|CLAVINOVA TONE|E. PIANO|HARPSICHORD|VIBES|GUITAR|STRINGS|ORGAN|CHOIR|UPRIGHT BASS|E. BASS|DRUMS|BRASS|POP BRASS|TRUMPET|MUTE TRUMPET|HORN|SAX|SAX SOFT|CLARINET|OBOE|FLUTE|ACCORDION|HARMONICA|STRINGS SOFT|VIOLIN|VIOLIN HARD|FULL ORGAN|JAZZ ORGAN 1|'
  + 'SYNTH BRASS|SYNTH WOOD|SYNTH STRINGS|SYNTH CHOIR|PIANO BRIGHT|PIANO SOFT|E. PIANO DX|SYNTH CRYSTAL|CELESTA|MARIMBA|FOLK GUITAR|JAZZ GUITAR 1|JAZZ GUITAR 2|ROCK GUITAR 1|ROCK GUITAR 2|MUTE GUITAR|BANJO|PIZZICATO|HARP|U. BASS SOFT|E. BASS SOFT|E. BASS HEAVY|SYNTH BASS|TIMPANI & ORCH. HIT|'
  + 'BASSOON|CHAMBER STRINGS|JAZZ ORGAN 2|ROCK GUITAR 3|COSMIC 1|COSMIC 2|COSMIC 3').split('|').map((t, i) => [i, `${i + 1} ${t}`]);
const STYLES = 'POP 1|POP 2|DANCE POP 1|DANCE POP 2|16BEAT 1|16BEAT 2|ROCK\'N\'|16BEAT SHUFFLE|SLOW ROCK|SHUFFLE|COUNTRY 1|COUNTRY 2|SWING|JAZZ BALLAD|BIG BAND|BOOGIE|BOSSA|SAMBA|CHA-CHA|RHUMBA|MARCH|MARCH 6/8|WALTZ|J.WALTZ'.split('|').map((t, i) => [i, t]);
const MODES = list('Off', 'Dual', 'Split', 'Split, lower damper', 'Split, both damper', 'Split, lower octave up', 'Split, lower octave up, lower damper', 'Split, lower octave up, both damper');
const SWITCH = { options: [[0, 'Off'], [127, 'On']], control: 'switch' };
const key = (n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 2}`;

// ------------------------------------------------------------------ the panel. offset: the place in the panel data; from byte 22 on: settings that the unit does not tell
const row = (offset, k, group, label, send, o = {}) => ({ key: k, offset, group, label, min: 0, max: 127, send, ...o });
const quiet = (offset, k, group, label, options, send, help) => row(offset, k, group, label, (v) => (v === NONE ? [] : send(v)), { options: [[NONE, 'Not known'], ...options], help: `${help} The ${NAME} does not tell this setting: the page shows what was set here or on its panel.` });
/** After one of these the unit sets others too: it is asked for all of them. */
const thenRead = (make) => (v, ctx) => [make(v), ask(ctx)];
const whole = (_v, ctx, d) => panelDump(d, ch(ctx));
const PANEL = [
  row(3, 'voice', 'Voices', 'Voice', (v, ctx) => [0xc0 | ch(ctx), v], { options: VOICES }), row(4, 'volume', 'Voices', 'Volume', whole, { min: 1, help: 'The volume of the keyboard. This change goes out with the whole panel.' }),
  row(14, 'mode', 'Voices', 'Dual / Split', thenRead((v) => control(0x5a, v)), { ...MODES, help: 'Without "damper" the damper pedal holds the notes of the right hand.' }),
  row(15, 'voice2', 'Voices', 'Second Voice', (v) => control(0x5c, v), { options: VOICES, help: 'The second voice of Dual, or the left hand of Split. Each has its own.', enabled: (d) => d[14] > 0 }),
  row(16, 'balance', 'Voices', 'Balance', (v) => control(8, v), { help: '0: the second (left) voice loudest, 127: the first (right) voice loudest.', enabled: (d) => d[14] > 0 }),
  row(13, 'split', 'Voices', 'Split Point', (v) => control(0x14, v), { min: 21, max: 108, control: 'number', format: key, note: true, help: 'The highest note of the left hand.' }),
  row(17, 'reverb', 'Reverb and pedal', 'Reverb', (v) => control(0x59, v), list('Off', 'Room', 'Hall 1', 'Hall 2', 'Cosmic')), row(18, 'depth', 'Reverb and pedal', 'Reverb Depth', (v) => [0xbf, 0x5b, v]),
  row(19, 'pedal', 'Reverb and pedal', 'Left Pedal', (v) => control(0x5d, v), { options: [[0, 'Soft'], [2, 'Start / Stop'], [3, 'Solo Styleplay'], [1, 'Sostenuto (CVP-85A, CVP-83S)']], help: 'Solo Styleplay can be chosen while Solo Styleplay is on. The CVP-87A has a sostenuto pedal of its own.' }),
  row(5, 'style', 'Style', 'Style', thenRead((v) => control(0x15, v, 14)), { options: STYLES }), row(6, 'variation', 'Style', 'Variation', (v) => control(0x11, v), { options: [[0, 'Normal'], [1, 'Variation']] }),
  { key: 'tempo', group: 'Style', label: 'Tempo', offset: 7, size: 2, min: 32, max: 280, control: 'number', format: (v) => `${v} BPM`, get: (d) => d[7] | (d[8] << 7), set: (d, v) => { d[7] = v & 127; d[8] = v >> 7; }, send: (v) => own(0x11, 0x1f, v & 127, v >> 7) },
  quiet(22, 'abc', 'Style', 'Auto Bass Chord', [[0, 'Off'], [1, 'Single Finger'], [2, 'Fingered'], [3, 'Full Keyboard'], [4, 'Full Keyboard (IAS)']], (v) => control(0x10, v), 'How the chords are played.'),
  row(1, 'solo', 'Style', 'Solo Styleplay', (v) => control(0x22, v), { ...SWITCH, help: 'Adds a harmony to the melody. Needs Auto Bass Chord.' }), row(2, 'soloStyle', 'Style', 'Styleplay Style', (v) => control(0x21, v), { options: STYLES, help: 'The style whose harmony is used. Works while Solo Styleplay is on.', enabled: (d) => d[1] > 0 }),
  quiet(23, 'metronome', 'Style', 'Metronome', [[0, 'Off'], [1, 'On']], (v) => control(0x1b, v), 'The click of the beat.'),
  row(9, 'rhythm', 'Style volumes', 'Rhythm', (v) => control(0x1a, v, 14)), row(10, 'chord1', 'Style volumes', 'Chord 1', (v) => control(0x19, v, 4)), row(11, 'chord2', 'Style volumes', 'Chord 2', (v) => control(0x19, v, 5)), row(12, 'bass', 'Style volumes', 'Bass', (v) => control(0x19, v, 2)),
  quiet(24, 'clock', 'MIDI', 'Clock', [[2, 'Internal'], [3, 'External (MIDI)']], (v) => own(v), 'External: the style follows the clock that comes in.'),
  quiet(25, 'local', 'MIDI', 'Local Control', [[0, 'Off'], [127, 'On']], (v) => [0xb0, 122, v], 'Off: the keys play over MIDI only.'),
];
const initPanel = () => { const d = new Uint8Array(SIZE).fill(NONE, SETTINGS); d.set([0, 0, 0, 0, 127, 0, 0, 78, 0, 88, 88, 88, 88, 0x36, 0, 9, 64, 1, 64, 0, 0, 0]); return d; };
/** The panel data. Byte 0 (which chord buttons are lit), 20 and 21 are the unit's own state: it takes no notice of them, or the page does not show them. */
export function panelDump(d, c = 0) { const b = [...HEAD, 0x30, 0x30, ...d.subarray(0, SETTINGS)]; return [0xf0, 0x43, c, 0x7c, 0, 0x22, ...b, sum(b), 0xf7]; }
export const isPanel = (raw) => raw?.length === 42 && raw[0] === 0xf0 && raw[1] === 0x43 && raw[2] < 16 && raw[3] === 0x7c && raw[5] === 0x22 && HEAD.every((x, i) => raw[6 + i] === x) && sum(Array.from(raw.slice(6, 40))) === raw[40];
const isModel = (raw) => raw?.length === 24 && raw[0] === 0xf0 && raw[1] === 0x43 && raw[2] < 16 && raw[3] === 0x7d && HEAD.every((x, i) => raw[6 + i] === x);
const fromPanel = (raw, base) => { const d = Uint8Array.from(base ?? initPanel()); d.set(raw.slice(18, 40)); return d; };
/** The messages of the Clavinovas (F0 43 73, this product or 01 for all): their bytes, else null. */
export const parse = (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === 0x73 && (raw[3] === PRODUCT || raw[3] === COMMON) && raw.length > 5 ? Array.from(raw.slice(4, -1)) : null);
const BY_CC = { 8: 16, 0x10: 22, 0x11: 6, 0x14: 13, 0x15: 5, 0x1b: 23, 0x21: 2, 0x22: 1, 0x59: 17, 0x5a: 14, 0x5c: 15, 0x5d: 19 }, VOLUME = { 2: 12, 4: 10, 5: 11 };
function receivePanel(raw, d0, ctx) {
  if (isPanel(raw)) return fromPanel(raw, d0);
  const d = Uint8Array.from(d0), put = (at, v) => { const p = PANEL.find((x) => x.offset === at); if (p.options ? !p.options.some(([x]) => x === v) : v < p.min || v > p.max) return null; d[at] = v; return d; };
  if (raw[0] === (0xc0 | ch(ctx))) return put(3, raw[1]); if (raw[0] === 0xbf && raw[1] === 0x5b) return put(18, raw[2]);
  const b = parse(raw); if (!b) return null; if (b.length === 1) return b[0] === 2 || b[0] === 3 ? put(24, b[0]) : null;
  if (b[0] !== 0x11 || b.length !== 4) return null; const [, n, cc, v] = b;
  if (n >> 4 === 1) { const t = cc | (v << 7); if (t < 32 || t > 280) return null; d[7] = cc; d[8] = v; return d; } if (n > 15) return null;
  if (cc === 0x19) return VOLUME[n] ? put(VOLUME[n], v) : null; if (cc === 0x1a) return put(9, v); if (cc === 0x22) return put(1, v > 63 ? 127 : 0);
  if (cc === 0x15) { if (put(5, v)) d[2] = v; return v < 24 ? d : null; } return BY_CC[cc] === undefined ? null : put(BY_CC[cc], v);
}
const command = (label, title, ...msgs) => ({ label, title, run: (api) => { for (const m of msgs) api.send(m); } });
const read = (test, decode) => async (api) => api.request(ask(api.ctx), test, decode);
const panel = {
  key: 'panel', page: 'Panel', icon: '▣', label: 'Panel', size: SIZE, init: initPanel, params: PANEL, cols: 3, mainlib: false, generator: false, autoLoad: true, name: () => '',
  note: 'Live over MIDI. "Not known": the unit does not tell this setting.', fetch: async (api) => { const now = Uint8Array.from(api.data); return read(isPanel, (raw) => fromPanel(raw, now))(api); }, receive: receivePanel,
  sendAll: { memory: false, label: `Send to ${NAME}`, title: 'Sends all the settings of this page. Nothing is stored', build: (d, ctx) => [panelDump(d, ch(ctx)), ...PANEL.filter((p) => p.offset >= SETTINGS && d[p.offset] !== NONE).map((p) => p.send(d[p.offset], ctx, d))] },
  toSyx: (d, ctx) => [panelDump(d, ch(ctx))], fromSyx: (msgs) => { const m = msgs.find(isPanel); return m ? fromPanel(m) : null; },
  actions: [
    command('Start', 'Starts the style', [0xfa]), command('Stop', 'Stops the style', [0xfc]), command('Intro', 'The button INTRO/ENDING while the style is stopped', control(0x13, 1)), command('Ending', 'The button INTRO/ENDING while the style plays', control(0x13, 2)),
    command('Fill to Normal', 'A fill-in, then the normal section', control(0x12, 1), control(0x12, 0)), command('Fill to Variation', 'A fill-in, then the variation', control(0x12, 2), control(0x12, 3)),
  ],
};

// ------------------------------------------------------------------ the tuning of the keys: a step is 1200/1024 of a cent
const STEP = 1200 / 1024, LIMIT = 44, s8 = (x) => (x << 24) >> 24;
export const tuningDump = (d) => { const b = Array.from(d).flatMap((x) => [x & 15, x >> 4]); return [...TUNING_HEAD, ...b, sum(b), 0xf7]; };
export const isTuning = (raw) => raw?.length === 188 && TUNING_HEAD.every((x, i) => raw[i] === x || (i === 3 && raw[i] === COMMON)) && sum(Array.from(raw.slice(10, 186))) === raw[186];
const fromTuning = (raw) => Uint8Array.from({ length: KEYS }, (_, i) => { const v = s8((raw[10 + 2 * i] & 15) | ((raw[11 + 2 * i] & 15) << 4)); return Math.max(-LIMIT, Math.min(LIMIT, v)) & 255; });
const cents = (v) => `${v > 0 ? '+' : ''}${(v * STEP).toFixed(1)} cents`;
const tuning = {
  key: 'tuning', page: 'Key tuning', icon: '♯', label: 'Key tuning', size: KEYS, init: () => new Uint8Array(KEYS), cols: 1, mainlib: false, generator: false, autoLoad: true, name: () => '',
  note: 'Each key by itself. Switching off clears it, unless you saved it on a disk (utility functions u4 and u5).',
  params: range(KEYS).map((i) => ({
    key: `k${FIRST_KEY + i}`, offset: i, group: 'Tuning', label: key(FIRST_KEY + i), min: -LIMIT, max: LIMIT, control: 'number', format: cents, parse: (t) => { const x = Number.parseFloat(t); return Number.isFinite(x) ? Math.round(x / STEP) : null; },
    get: (d) => s8(d[i]), set: (d, v) => { d[i] = v & 255; }, send: (v) => [control(0x5e, FIRST_KEY + i), control(0x5f, v & 127)],
  })),
  fetch: read(isTuning, fromTuning), receive: (raw) => (isTuning(raw) ? fromTuning(raw) : null),
  sendAll: { memory: false, label: `Send to ${NAME}`, title: 'Sends the tuning of all the keys. Nothing is stored', build: (d) => tuningDump(d) }, toSyx: (d) => [tuningDump(d)], fromSyx: (msgs) => { const m = msgs.find(isTuning); return m ? fromTuning(m) : null; },
  actions: [{ label: 'Clear', title: 'All keys at their normal pitch', run: (api) => { const d = new Uint8Array(KEYS); api.setData(d); api.send(tuningDump(d)); } }],
};

// ------------------------------------------------------------------ the 16 MIDI channels
const SIDES = [[0, 'Left 6'], [0x18, 'Left 5'], [0x20, 'Left 4'], [0x28, 'Left 3'], [0x30, 'Left 2'], [0x38, 'Left 1'], [0x40, 'Center'], [0x50, 'Right 1'], [0x58, 'Right 2'], [0x60, 'Right 3'], [0x68, 'Right 4'], [0x70, 'Right 5'], [0x78, 'Right 6']];
const PAN = [...SIDES, [0x48, 'Voice default'], [0x49, 'Over the keys: standard'], [0x4a, 'Over the keys: wide'], [0x4b, 'Over the keys: narrow left'], [0x4c, 'Over the keys: narrow center'], [0x4d, 'Over the keys: narrow right'], [0x4e, 'Over the keys: half left'], [0x4f, 'Over the keys: half right']];
const side = (v) => SIDES.findLast(([x]) => x <= v)[0], RHYTHM = 14;
const rpn = (c, n, v) => [[0xb0 | c, 101, 0], [0xb0 | c, 100, n], [0xb0 | c, 6, v], [0xb0 | c, 101, 127], [0xb0 | c, 100, 127]];
const CHANNELS = range(16).flatMap((c) => {
  const r = (k, label, cc, o = {}) => ({ key: `${k}${c}`, section: `c${c}`, group: 'Channel', label, c, cc, ...o }), n = (k, label, no, o) => ({ ...r(k, label, undefined, o), rpn: no });
  return [
    ...(c === RHYTHM ? [] : [r('voice', 'Voice', undefined, { pc: true, options: VOICES })]), r('volume', 'Volume', 7, { def: 100 }), r('expression', 'Expression', 11, { def: 127 }), r('pan', 'Pan', 10, { options: PAN, near: (v) => (v >= 0x48 && v < 0x50 ? v : side(v)) }), r('reverb', 'Reverb Depth', 91, { def: 64 }),
    r('modulation', 'Vibrato', 1, { options: range(8).map((v) => [v << 4, v ? String(v) : 'Off']), near: (v) => v & 0x70 }),
    n('bend', 'Bend Range', 0, { min: 0, max: 12, def: 3, control: 'number', format: (v) => `${v} semitones` }), n('coarse', 'Coarse Tune', 2, { min: 52, max: 76, def: 64, control: 'number', ...signed(64, ' semitones') }),
    n('fine', 'Fine Tune', 1, { min: 32, max: 96, def: 64, format: (v) => `${v > 64 ? '+' : ''}${((v - 64) * 100 / 64).toFixed(0)} cents`, parse: (t) => { const x = Number.parseFloat(t); return Number.isFinite(x) ? Math.round(64 + x * 0.64) : null; } }),
  ];
});
const channelMessages = (r, v) => (r.pc ? [[0xc0 | r.c, v]] : r.rpn !== undefined ? rpn(r.c, r.rpn, v) : [[0xb0 | r.c, r.cc, v]]);
const readChannel = (raw) => { const k = raw[0] & 0xf0, c = raw[0] & 15; if (k !== 0xb0 && k !== 0xc0) return MODE_SETS(parse(raw), raw) ? 'new' : null; if (k === 0xb0 && raw[1] === 121) return null; const r = CHANNELS.find((x) => x.c === c && (k === 0xc0 ? x.pc : x.cc === raw[1])); return r ? [r, r.near ? r.near(raw[2]) : raw.at(-1)] : null; };
/** These put all the channels back to their first values. */
const MODE_SETS = (b, raw) => (b?.length === 1 && [0x13, 0x14, 0x15].includes(b[0])) || (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 9);
const forget = (o, ...msgs) => (api) => { for (const m of msgs) api.send(m); api.setData(o().init()); };
const channels = liveObject({
  key: 'channels', page: 'MIDI channels', icon: '⇶', label: 'MIDI channels', rows: CHANNELS, messages: channelMessages, read: readChannel, unit: NAME,
  note: 'For use with a sequencer: press "Multi-timbre" first, then each channel plays its own voice, and channel 15 the rhythm sounds.',
  sections: [{ key: 'parts', label: 'All channels' }, ...range(16).map((c) => ({ key: `c${c}`, label: c === RHYTHM ? 'Channel 15 (rhythm)' : `Channel ${c + 1}` }))],
  multi: {
    tab: 'parts', label: 'MIDI channels', count: 16, section: (i) => `c${i}`, partLabel: (i) => (i === RHYTHM ? '15 Rhythm' : String(i + 1)), channelOf: (i) => i,
    columns: [{ label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb Depth'], role: 'send' }],
  },
  actions: [
    { label: 'Multi-timbre', title: 'Each MIDI channel plays its own voice. All channels go back to their first values', run: (api) => forget(() => channels, own(0x15))(api) },
    { label: 'Common voices', title: 'As Multi-timbre, but program changes choose the voices that all Clavinovas have in common: the names on this page do not fit then', run: (api) => forget(() => channels, own(0x14))(api) },
    { label: 'General MIDI', title: 'GM on: program changes choose General MIDI voices, and channel 10 plays the drums. The names on this page do not fit then', run: (api) => forget(() => channels, [0xf0, 0x7e, 0x7f, 9, 1, 0xf7])(api) },
    { label: 'Normal', title: 'Ends these modes: the piano plays its panel voices again', run: (api) => forget(() => channels, own(0x13))(api) },
  ],
});

// ------------------------------------------------------------------ the drum sounds: reverb and pan of each, on channel 15
const DRUMS = {
  'Bass and snare drums': [[65, 'BASS DRUM NORMAL'], [59, 'BASS DRUM LIGHT'], [67, 'SNARE DRUM HEAVY'], [69, 'SNARE DRUM LIGHT'], [71, 'SNARE DRUM ECHO'], [60, 'SNARE DRUM + RIM HEAVY'], [62, 'SNARE DRUM + RIM LIGHT'], [66, 'RIM SHOT'], [68, 'BRUSH SHOT'], [54, 'BRUSH ROLL'], [105, 'BRUSH ROLL (A6)']],
  Toms: [[77, 'TOM 1'], [76, 'TOM 2'], [74, 'TOM 3'], [72, 'TOM 4'], [83, 'ELECTRIC TOM 1'], [81, 'ELECTRIC TOM 2'], [79, 'ELECTRIC TOM 3']],
  Cymbals: [[56, 'HI-HAT CLOSED HEAVY'], [73, 'HI-HAT CLOSED NORMAL'], [70, 'HI-HAT PEDAL'], [75, 'HI-HAT OPEN'], [78, 'RIDE CYMBAL NORMAL'], [61, 'RIDE CYMBAL CUP'], [82, 'CRASH CYMBAL NORMAL'], [58, 'CRASH CYMBAL LIGHT'], [80, 'CRASH CYMBAL'], [103, 'CRASH CYMBAL (G6)'], [45, 'CYMBAL DAMP']],
  Percussion: [[84, 'CONGA LOW'], [86, 'CONGA HIGH'], [100, 'BONGO LOW'], [88, 'BONGO HIGH'], [89, 'TIMBALE LOW'], [91, 'TIMBALE HIGH'], [85, 'CABASA'], [90, 'CLAVES'], [92, 'CASTANETS'], [93, 'CUICA LOW'], [101, 'CUICA LOW (F6)'], [95, 'CUICA HIGH'], [94, 'COWBELL'], [96, 'HAND CLAP'], [97, 'AGOGO LOW'], [99, 'AGOGO HIGH'], [102, 'TAMBOURINE'], [104, 'TRIANGLE CLOSED'], [106, 'TRIANGLE OPEN'], [87, 'METRONOME']],
};
const drum = (what, k, v) => (what ? own(0x11, RHYTHM, 0x30, 0x47, k, v) : own(0x11, RHYTHM, 0x30, 0x43, k, 0x5b, v));
const drumRow = (what, k, label, group, o) => ({ key: `${what ? 'pan' : 'rev'}${k}`, section: what ? 'pan' : 'reverb', group, label, what, k, ...o });
const SENDS = { def: 64, ...signed(64), help: 'Added to the reverb depth of the channel.' }, PLACES = { options: [...SIDES.filter(([v]) => v !== 0x40), [0x48, 'Center']].sort((a, b) => a[0] - b[0]), near: (v) => (v >= 0x40 && v < 0x50 ? 0x48 : side(v)) };
const sounds = (what, o) => Object.entries(DRUMS).flatMap(([group, l]) => l.map(([k, t]) => drumRow(what, k, t, group, o)));
const DRUM_ROWS = [
  { ...drumRow(0, 2, 'All sounds', 'All', SENDS), resets: (r) => !r.what }, ...sounds(0, SENDS),
  { ...drumRow(1, 1, 'Set', 'All', { options: ['Normal', 'Narrow, left', 'Narrow, center', 'Narrow, right', 'GM normal', 'GM narrow, left', 'GM narrow, center', 'GM narrow, right'].map((t, i) => [i, t]), help: 'A place for every sound.' }), resets: (r) => r.what }, ...sounds(1, PLACES),
];
const readDrum = (raw) => {
  const b = parse(raw); if (MODE_SETS(b, raw)) return 'new'; if (b?.[0] !== 0x11 || b[2] !== 0x30) return null; const what = b[3] === 0x47 ? 1 : b[3] === 0x43 && b[5] === 0x5b ? 0 : null; if (what === null) return null;
  const r = DRUM_ROWS.find((x) => x.what === what && x.k === b[4]), v = b.at(-1); return r ? [r, r.near ? r.near(v) : v] : null;
};
const drums = liveObject({
  key: 'drums', page: 'Drum sounds', icon: '▤', label: 'Drum sounds', rows: DRUM_ROWS, messages: (r, v) => [drum(r.what, r.k, v)], read: readDrum, unit: NAME, note: 'The rhythm sounds of MIDI channel 15.',
  sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'pan', label: 'Pan' }],
  actions: [{ label: 'Reset reverb', title: 'All drum sounds back to the reverb of their channel', run: (api) => { const d = Uint8Array.from(api.data); api.send(drum(0, 1, 0)); for (const [i, r] of DRUM_ROWS.entries()) if (!r.what) d.set(drums.init().subarray(4 * i, 4 * i + 4), 4 * i); api.setData(d); } }],
});

// ------------------------------------------------------------------ what a message is
const isAsk = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] >> 4 === 2 && (raw[3] === 0x7c || raw[3] === 0x7d) && raw.length === 5;
const MODES_OF = { 2: 'internal clock', 3: 'external clock', 0x13: 'normal mode', 0x14: 'common voices', 0x15: 'multi-timbre', 0x18: 'common voices with reverb for each track' };
function describe(raw) {
  if (isPanel(raw)) return `${NAME} panel settings`; if (isModel(raw)) return `${NAME} model, version ${raw[16] - 48}.${raw[17] - 48}`; if (isTuning(raw)) return `${NAME} tuning of the keys`; if (isAsk(raw)) return `${NAME} request: ${raw[3] === 0x7c ? 'panel settings' : 'model'}`;
  const b = parse(raw); if (!b) return null; if (b.length === 1) return `Clavinova: ${MODES_OF[b[0]] ?? (b[0] >> 4 === 7 ? `all notes off, channel ${(b[0] & 15) + 1}` : `message ${b[0].toString(16)}H`)}`;
  if (b[0] !== 0x11) return `Clavinova: message ${b[0].toString(16)}H`; if (b[1] >> 4 === 1) return `Clavinova: tempo ${b[2] | (b[3] << 7)}`;
  if (b[2] === 0x5e || b[2] === 0x5f) return `Clavinova: tuning of ${b[2] === 0x5e ? `key ${key(b[3])}` : `the key, step ${s8(b[3] << 1) >> 1}`}`;
  const p = b[2] === 0x19 ? PANEL.find((x) => x.offset === VOLUME[b[1]]) : b[2] === 0x1a ? PANEL.find((x) => x.key === 'rhythm') : PANEL.find((x) => x.offset === BY_CC[b[2]]); return p ? `Clavinova: ${p.label} = ${b[3]}` : b[2] === 0x30 ? 'Clavinova: a drum sound' : `Clavinova: control ${b[2].toString(16)}H`;
}
/** One-byte messages of the program that its manual does not name, and damaged ones: they stay out of what is sent. */
function skip(raw) {
  const b = parse(raw); if (b?.length === 1 && !MODES_OF[b[0]] && b[0] >> 4 !== 7) return 'a message whose purpose is not known';
  return raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] < 16 && raw[3] === 0x7c && !isPanel(raw) ? 'panel settings of another model, or damaged ones' : null;
}

// ------------------------------------------------------------------ demo unit: what the program does with these messages, as seen in the emulator
export function simulate() {
  const u = { d: initPanel(), keys: new Uint8Array(KEYS), key: 0, second: { 1: [0, 64], 2: [9, 64] } }, d = u.d, zone = () => (d[14] === 1 ? 1 : 2); d[5] = 0;
  const show = () => { const s = u.second[zone()]; d[15] = s[0]; d[16] = s[1]; };
  return {
    unit: u,
    handle(raw) {
      const k = raw[0] & 0xf0; if (k === 0xc0) { if (raw[1] < 60) d[3] = raw[1]; return []; } if (raw[0] === 0xbf && raw[1] === 0x5b) { d[18] = raw[2]; return []; } if (raw[0] !== 0xf0) return [];
      if (isAsk(raw)) return raw[3] === 0x7c ? [panelDump(d), tuningDump(u.keys)] : [[0xf0, 0x43, 0, 0x7d, 0, 0x10, ...HEAD, 0x30, 0x30, 32, 32, 32, 32, 0x46, 0xf7]];
      if (isPanel(raw)) { const n = raw.slice(18, 40); for (const p of PANEL) if (p.offset < SETTINGS && p.key !== 'tempo') { const v = n[p.offset]; if (p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max) d[p.offset] = v; } const t = n[7] | (n[8] << 7); if (t > 31 && t < 281) { d[7] = n[7]; d[8] = n[8]; } u.second[zone()] = [d[15], d[16]]; return []; }
      if (isTuning(raw)) { u.keys = fromTuning(raw); return []; }
      const b = parse(raw); if (!b || b[0] !== 0x11 || b.length < 4) return []; const [, n, cc, v] = b;
      if (n >> 4 === 1) { const t = cc | (v << 7); if (t > 31 && t < 281) { d[7] = cc; d[8] = v; } } else if (cc === 0x5e) { if (v >= 21 && v <= 108) u.key = v; } else if (cc === 0x5f) { const x = s8(v << 1) >> 1; if (u.key && Math.abs(x) <= LIMIT) u.keys[u.key - 21] = x & 255; u.key = 0; }
      else if (cc === 0x5a) { if (v < 8) { d[14] = v; if (v) show(); else { const s = u.second[2]; d[15] = s[0]; d[16] = s[1]; } } } else if (cc === 0x5c || cc === 8) { if (d[14] && (cc === 8 || v < 60)) { u.second[zone()][cc === 8 ? 1 : 0] = v; show(); } }
      else if (cc === 0x21) { if (d[1] && v < 24) d[2] = v; } else if (cc !== 0x10 && cc !== 0x1b) { const e = receivePanel(raw, d, { channel: 0 }); if (e) d.set(e.subarray(0, SETTINGS)); }
      return [];
    },
  };
}

export default {
  coverage: `Reads and sets the panel of the ${NAME} and the tuning of each key, live. Sets its 16 MIDI channels and its drum sounds. The CVP-85A and the CVP-83S take the same messages. Mapped from its own program in an emulator, not checked on hardware. MIDI cannot reach the songs, the disk and the utility functions.`,
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 5, gapAfter: (raw) => (isPanel(raw) || isTuning(raw) ? 60 : 0),
  unitSetup: [
    { name: 'Receive channel', value: 'the MIDI channel set here', where: 'Hold MIDI/TRANSPOSE, press CLAVINOVA TONE, then TEMPO', need: 'reading.', required: true, more: 'After switching on it receives on all channels, and reading works on channel 1.' },
    { name: 'Program change', value: 'on', where: 'Hold MIDI/TRANSPOSE, press HARPSI', need: 'choosing voices. It is on after switching on.' },
    { name: 'Control change', value: 'on', where: 'Hold MIDI/TRANSPOSE, press VIBES', need: 'volume, pan and reverb. It is on after switching on.' },
  ],
  isOwn: (raw) => isPanel(raw) || isTuning(raw) || isModel(raw) || !!parse(raw), isRequest: isAsk, recognise: (raw) => isPanel(raw) || isTuning(raw) || isModel(raw), describe, skipOnSend: skip,
  requests: [{ label: 'Panel and key tuning', bytes: (ctx) => ask(ctx) }, { label: 'Model', bytes: (ctx) => ask(ctx, 0x7d) }],
  fullDump: [{ request: 'Panel and key tuning', expect: 2, accept: (r) => isPanel(r) || isTuning(r), entry: 'Panel and key tuning' }],
  objects: [panel, tuning, channels, drums], simulate,
};
export const _test = { PANEL, CHANNELS, DRUM_ROWS, VOICES, STYLES, UNKNOWN, ask, drum, skip };
