// Kawai Spectra KC10 (1990), from its owner's manual (docs/devices/kawai-spectra.md): waves, messages and the settings of singles, multis and the drum section.
import { programList } from '../generic/program-list.js';

export const SIZES = { single: 25, multi: 40, drum: 65 }, COUNTS = { single: 32, multi: 16, drum: 1 }, FIRST = { single: 64, multi: 96, drum: 0 }, SHORT = 24;
const words = (s) => s.split('|'), upTo = (n) => Array.from({ length: n }, (_, i) => i);
/** The 128 waves: two sounds each, one for every envelope. */
export const WAVES = [
  ...words('PIANO & PIANO 1|PIANO & PIANO 2|PIANO & PIANO 3|PIANO & PIANO 4|PIANO & PIANO 5|PIANO & PIANO 6|PIANO & RIDE|PIANO & PIANO E 1|PIANO & PIANO E 2|PIANO E & PIANO E 1|PIANO E & PIANO E 2|PIANO E & RIDE'),
  ...words('BASS E & BASS E|BASS E & BASS SYN 1|BASS E & BASS SYN 2|BASS E & BASS WOOD|BASS E & GUITAR A|BASS E & RANDOM|BASS SYN & BASS SYN|BASS SYN & BASS WOOD|BASS SYN & GUITAR A|BASS SYN & CONGA|BASS SYN & SD H|BASS WOOD & BASS WOOD 1|BASS WOOD & BASS WOOD 2|BASS WOOD & GUITAR A'),
  ...words('GUITAR A & GUITAR A|GUITAR A & GUITAR FUZZ|GUITAR A & CONGA|GUITAR A & SD H|GUITAR FUZZ & GUITAR FUZZ|STRINGS & STRINGS 1|STRINGS & STRINGS 2|STRINGS & STRINGS 3|STRINGS & STRINGS 4|STRINGS & VOICE 1|STRINGS & VOICE 2|STRINGS & CRASH|STRINGS & RIDE|STRINGS & RANDOM'),
  ...words('VOICE & VOICE|VOICE & CRASH|VOICE & RIDE|BRASS AC & BRASS AC|BRASS AC & BRASS SYN|BRASS AC & PIANO|BRASS AC & PIANO E|BRASS SYN & PIANO HI|BRASS AC & CRASH|BRASS AC & RIDE|BRASS SYN & BRASS SYN|BRASS SYN & PIANO E|BRASS SYN & RANDOM'),
  ...words('FLUTE & FLUTE|FLUTE & BASS AC|FLUTE & BASS E|FLUTE & GUITAR A|FLUTE & SD H|DC SIN 1 & 2|DC SAW 1|DC SAW 2|DC SAW 3|DC SAW 1 & RANDOM|DC TRIANGLE|DC BASS FRETLESS|DC BASS FRETLESS & BASS SLAP|DC FLUTE & BASS FRETLESS|DC GUITAR A|DC GUITAR E|DC GUITAR A & GUITAR E|DC GUITAR E & GUITAR A|DC GUITAR A & GUITAR DIST|DC GUITAR E & GUITAR DIST'),
  ...words('DC HARP|DC CLAVI & SQR H|DC SQR LEAD|DC SQR LEAD & RANDOM|DC ORGAN E1|DC ORGAN E1 & ORGAN E2|DC ORGAN E2|DC ORGAN E2 & ORGAN E1|DC BIG PIPE & FLUTE|DC FLUTE & BIG PIPE|DC ORGAN BIG PIPE|DC CLAVI|DC HARPSICHORD|DC HARPSICHORD & RANDOM|DC PIANO E|DC PIANO E & MALLET|DC PIANO E & RANDOM|DC BELL|DC BELL & RANDOM|DC MALLET|DC STEEL DRUM|DC STEEL DRUM & RANDOM|DC VIBE|DC VIBE & RANDOM'),
  ...words('DC VIOLIN|DC VIOLIN & RANDOM|DC HARMONICA|DC HARMONICA & RANDOM|DC CLARINET|DC OBOE|DC OBOE & RANDOM|DC SAX 1|DC SAX & RANDOM|DC SAX 2|SE PIANO & COWBELL|SE PIANO & PIANO|SE STRINGS & BRASS AC|SE STRINGS & PIANO|SE STRINGS & PIANO E|SE STRINGS & PIANO E (L)|SE VOICE & BRASS AC|SE VOICE & PIANO E|SE BASS SYN & BD|SE PRG & BANK 10|SE DC OMNI|DR RIDE & CRASH'),
  ...words('SP BASS E & CLAVI|SP BASS E & PIANO E|SP BASS SYN & STRINGS|SP BASS SYN & VOICE|SP BASS WOOD & PIANO|SP STRINGS & BRASS AC|SP VOICE & BRASS AC|SP VOICE & BRASS SYN|10 SPLIT REV DRUM'),
];
/** The XS-1 (kawai-xs1.js), its manual p. 59: another text at these numbers. */
const XS1_WAVE = { 18: 'BASS E & PRG', 20: 'BASS SYN & RANDOM', 40: 'VIBRAPHONE', 45: 'BRASS AC & BRASS AC 2', 53: 'BRASS SYN & PRG', 67: 'DC BASS FRETLESS & ORGAN', 72: 'DC GUITAR E & GUITAR DIST', 73: 'DC GUITAR A & GUITAR DIST', 92: 'DC PIANO E & MALLET 2', 117: 'SE PRG & RANDOM', 124: 'SP BASS WOOD & VIB' };
export const XS1_WAVES = WAVES.map((t, i) => XS1_WAVE[i + 1] ?? t);
export const XS1_PRESETS = words('PIANO 1|LOW PIANO|BRIGHT PIANO|PIANO 2|SYN BRASS|AC BRASS|OCT BRASS|LIPS|CONDENCER|RHODOS|WURL EP|DC EP|PALLAS|E. ORGAN|Bee 52|CHURCH ORGAN|SPINETT|CLAVI|FLUTE|RECORDER|TIN WHISTLE|ALTO|OBOE|SPINETT|BELLS|SPIELUHR|WATER BELL|MALLET|VIBRAPHONE|SQR LEAD|SAW LEAD|BELLS|SYN BASS|CONTRABASS|FRETLESS|SHARP BASS|DC BASS|PULL BASS|NORM VOICE|CHA CHA|FAT STRINGS|NORM STRING|SPACE STRINGS|FAST STRINGS|OCT STRINGS|W. BASS/VIBE|STRINGS/BRASS|E. BASS/E. PIANO|NYLON|DIST|BANJO|WATER DANCE|STEELY GTR|SYN BASS/STRINGS|E. BASS/CLAVI|SYN BASS/VOICE|ACCORDION|SITAR|WATER DREAM|LUCY|PIANO STRING|STRING VOICE|BRASS VOICE|11 CC');
/** The 64 preset singles, 111 to 188. */
export const PRESETS = words('STRING VOICE|SYN BRASS|PIANO 1|CONDENCER|NORM VOICE|SYN BASS|E. ORGAN|W. BASS/PIANO|NORM STRING|AC BRASS|LOW PIANO|BELLS|FLUTE|CONTRABASS|Bee 52|STRINGS/BRASS|PIANO STRING|SQR LEAD|BRIGHT PIANO|RHODOS|ALTO|FRETLESS|CHURCH ORGAN|E. BASS/E. PIANO|FAT STRINGS|OCT BRASS|SPINETT|SPIELUHR|RECORDER|NYLON|HARPO|SYN BASS/STRINGS|SPACE STRINGS|SAW LEAD 1|WURL EP|WATER BELL|OBOE|GUITAR/BASS|SITAR|E. BASS/CLAVI|FAST STRINGS|LIPS|PIANO 2|MALLET|TENOR SAX|SEQ BASS|BANJO|SYN BASS/VOICE|OCT STRINGS|BRASS VOICE|CLAVI|WATER DANCE|TIN WHISTLE|SHARP BASS|HARMONICA|JIVE CHIMES|WATER DREAM|BRASS STRINGS|STEELY GTR|PALLAS|CHA CHA|PULL BASS|WARM BASS|LUCY');
/** The instruments on the keys C1 to G3, from the factory. */
export const DRUMS = words('Bass Drum|Rimshot|Snare Drum 1|Hand Clap|Snare Drum 2|Low Tom|Closed High Hat 1|Low Tom|Closed High Hat 2|Mid Tom|Open High Hat|Mid Tom|High Tom|Side Cymbal 1|High Tom|Top Cymbal|Side Cymbal 2|African Bell|Tambourine|Splash|High Cowbell|Side Cymbal 3|Low Cowbell|Agogo|High Bongo|Low Bongo|Shaker|High Conga|Low Conga|High Timbale|Low Timbale|Claves');
export const KEYS = 32, FIRST_KEY = 36;

// ------------------------------------------------------------------ messages: F0 40 <channel> <function> 00 05 s1 s2 ... F7, no checksum
export const channel = (ctx) => (ctx?.deviceId ?? 0) & 15;
const head = (ctx, fn, s1, s2) => [0xf0, 0x40, channel(ctx), fn, 0, 5, s1, s2], place = (object, i) => [object === 'drum' ? 1 : 0, FIRST[object] + i], low = (d) => Array.from(d, (x) => x & 127);
/** A single is 25 bytes in the data list and 24 in the drawings of the messages: `len` is what the unit sent. */
const body = (object, d, len) => low(object === 'single' ? d.subarray(0, len) : d);
export const request = (object, i, ctx) => [...head(ctx, 0, ...place(object, i)), 0xf7];
export const requestBank = (object, ctx) => (object === 'drum' ? request('drum', 0, ctx) : [...head(ctx, 1, ...place(object, 0)), 0xf7]);
export const buildOne = (object, d, i, ctx, len = SIZES.single) => [...head(ctx, 0x20, ...place(object, i)), ...body(object, d, len), 0xf7];
export const buildBank = (object, list, ctx, len = SIZES.single) => [...head(ctx, 0x21, ...place(object, 0)), ...list.flatMap((d) => body(object, d, len)), 0xf7];
export const buildAll = (mem, ctx, len = SIZES.single) => [...head(ctx, 0x22, 0, 0), ...['single', 'multi', 'drum'].flatMap((o) => mem[o].flatMap((d) => body(o, d, len))), 0xf7];
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[4] === 0 && raw[5] === 5 && raw.length > 8;
export const isRequest = (raw) => isOwn(raw) && raw[3] <= 2;

function cut(object, b, from, len) { const n = object === 'single' ? len : SIZES[object]; return Array.from({ length: b.length / n }, (_, i) => { const data = new Uint8Array(SIZES[object]); data.set(b.subarray(i * n, i * n + n)); return { object, slot: from + i, data }; }); }
/** What a dump holds: { len (bytes of a single, or null), items: [{object, slot, data}] }, or null when it is no whole dump. */
export function decode(raw) {
  if (!isOwn(raw) || raw[3] < 0x20 || raw[3] > 0x22) return null;
  const b = Uint8Array.from(raw).subarray(8, -1), [, , , fn, , , s1, s2] = raw, both = [SIZES.single, SHORT], multis = COUNTS.multi * SIZES.multi;
  if (s1 > 1) return null;
  if (fn === 0x22) { const len = both.find((n) => b.length === 32 * n + multis + SIZES.drum); return s1 || s2 || !len ? null : { len, items: [...cut('single', b.subarray(0, 32 * len), 0, len), ...cut('multi', b.subarray(32 * len, 32 * len + multis), 0), ...cut('drum', b.subarray(32 * len + multis), 0)] }; }
  if (s1) return fn === 0x20 && !s2 && b.length === SIZES.drum ? { len: null, items: cut('drum', b, 0) } : null;
  const object = s2 >= 96 && s2 < 112 ? 'multi' : s2 >= 64 && s2 < 96 ? 'single' : null; if (!object) return null;
  const slot = s2 - FIRST[object], times = fn === 0x20 ? 1 : COUNTS[object]; if (times > 1 && slot) return null;
  if (object === 'multi') return b.length === times * SIZES.multi ? { len: null, items: cut('multi', b, slot) } : null;
  const len = both.find((n) => b.length === times * n); return len ? { len, items: cut('single', b, slot, len) } : null;
}
/** The same dump with singles of `len` bytes. */
export function withLength(raw, len) {
  const x = decode(raw); if (!x?.len || !len || x.len === len) return raw;
  const cx = { deviceId: raw[2] }, of = (o) => x.items.filter((y) => y.object === o).map((y) => y.data);
  return raw[3] === 0x20 ? buildOne('single', x.items[0].data, x.items[0].slot, cx, len) : raw[3] === 0x21 ? buildBank('single', of('single'), cx, len) : buildAll({ single: of('single'), multi: of('multi'), drum: of('drum') }, cx, len);
}

// ------------------------------------------------------------------ texts
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`; // C1 is 36, as the unit writes it
/** 111 to 188 the presets, 211 to 248 your singles; multis 111 to 128. */
export const singleText = (n) => `${n < 64 ? 1 : 2}${((n & 63) >> 3) + 1}${(n & 7) + 1}`;
export const multiText = (i) => `1${(i >> 3) + 1}${(i & 7) + 1}`;
const list = (l, from = 0) => l.map((t, i) => [i + from, t]), ON = list(['Off', 'On']), plus = (z) => (v) => (v > z ? `+${v - z}` : String(v - z)), keys = (a, b) => upTo(b - a + 1).map((i) => [a + i, noteName(a + i)]);
const amount = (bits) => ({ bits, min: 0, max: 2 ** bits - 1 }), around = (z, bits) => ({ bits, min: 0, max: 2 * z, center: z, format: plus(z) });

/** What the two units name differently. xs1: no chorus, a section is on or off, the drums on a channel of choice. */
export function spectraLists({ WAVES: waves, PRESETS: presets, xs1 = false }) {
  const waveOf = (d) => waves[d[1] & 127];
  const partName = (n) => (n < 64 ? presets[n] : `Single ${singleText(n)}`);
  const multiName = (d) => { const on = [0, 1, 2, 3].filter((i) => d[i * 10] & 3).map((i) => partName(Math.min(95, d[i * 10 + 1]))); return on.length ? on.join(' + ') : 'No section on'; };

  function singleParams() {
    const S = (key, offset, group, label, x) => ({ key, group, label, offset, ...x });
    const env = (n, at) => [
      S(`e${n}.level`, at, `Envelope ${n}`, 'Level', amount(5)), S(`e${n}.attack`, at + 1, `Envelope ${n}`, 'Attack', amount(5)), S(`e${n}.decay`, at + 2, `Envelope ${n}`, 'Decay', amount(5)), S(`e${n}.sustain`, at + 3, `Envelope ${n}`, 'Sustain', amount(5)), S(`e${n}.release`, at + 4, `Envelope ${n}`, 'Release', amount(5)),
      S(`e${n}.key`, at + 5, `Envelope ${n}`, 'Key scaling', { ...around(15, 5), help: 'Plus: louder on high keys. Minus: louder on low keys' }), S(`e${n}.curve`, at + 6, `Envelope ${n}`, 'Velocity curve', { bits: 2, options: list(['0 Always loud', '1 Fast, flat, fast', '2 Straight', '3 Soft, then fast']) }),
    ];
    return [
      S('wave', 1, 'Sound', 'Wave', { bits: 7, options: waves.map((t, i) => [i, `${i + 1} ${t}`]), help: 'Two sounds: envelope 1 shapes the first, envelope 2 the second' }), S('volume', 0, 'Sound', 'Volume', amount(6)), S('solo', 2, 'Sound', 'Solo', { bits: 1, options: ON, help: 'On: one note at a time' }), ...(xs1 ? [] : [S('chorus', 24, 'Sound', 'Chorus', { bits: 1, options: ON })]),
      S('fix', 22, 'Sound', 'Pitch', { bits: 1, options: list(['Fixed', 'Normal']), help: xs1 ? 'The manual says both ways round: if the keys do not change the pitch, choose the other' : 'As page 24 of the manual says: 1 is normal. Its data list can also be read the other way' }), S('fixKey', 23, 'Sound', 'Fixed key', { bits: 7, options: keys(24, 108) }),
      S('vibSpeed', 3, 'Vibrato', 'Speed', amount(5)), S('vibDepth', 4, 'Vibrato', 'Depth', amount(5)), S('vibShape', 5, 'Vibrato', 'Shape', { bits: 2, options: list(['Triangle', 'Saw', 'Square', 'Random']) }),
      S('bendTime', 6, 'Auto bend', 'Time', { ...amount(5), help: 'Also the wait before the vibrato starts' }), S('bendDepth', 7, 'Auto bend', 'Depth', { ...around(31, 6), help: 'Plus: the pitch falls to the note. Minus: it rises to the note' }),
      ...env(1, 8), ...env(2, 15),
    ];
  }
  function multiParams() {
    const single = programList({ object: 'single', count: 96, label: (v) => (v < 64 ? `${singleText(v)} ${presets[v]}` : singleText(v)), slot: (v) => (v < 64 ? null : [0, v - 64]) }), channels = upTo(16).map((v) => [v, !xs1 && v === 9 ? '10 (drums only)' : String(v + 1)]);
    return upTo(4).flatMap((s) => {
      const M = (key, rel, label, x) => ({ key: `s${s + 1}.${key}`, section: `s${s + 1}`, group: `Section ${s + 1}`, label, offset: s * 10 + rel, ...x });
      return [M('play', 0, 'Plays', { bits: 2, options: list(xs1 ? ['Off', 'On'] : ['Off', 'Keyboard', 'MIDI', 'Both']) }), M('single', 1, 'Single', { bits: 7, control: 'list', ...single }), M('channel', 2, 'Receive channel', { bits: 4, options: channels }), M('level', 4, 'Level', amount(5)), M('tune', 3, 'Tune', { ...around(10, 5), help: '10 steps are a semitone' }), M('transpose', 5, 'Transpose', around(12, 5)), M('low', 7, 'Lowest key', { bits: 7, options: keys(36, 96) }), M('high', 6, 'Highest key', { bits: 7, options: keys(36, 96) })];
    });
  }
  return { waveOf, partName, multiName, singleParams, multiParams, WAVES: waves, PRESETS: presets, xs1, initMulti: () => initMulti(xs1 ? 1 : 3) };
}
export const { waveOf, partName, multiName, singleParams, multiParams } = spectraLists({ WAVES, PRESETS });
export function drumParams() {
  return [{ key: 'volume', section: 'common', group: 'Drum section', label: 'Volume', offset: 0, ...amount(5) }, ...upTo(KEYS).flatMap((k) => [
    { key: `k${k}.sound`, section: 'keys', group: 'Keys', label: `${noteName(FIRST_KEY + k)} sound`, offset: 1 + 2 * k, bits: 5, control: 'list', options: upTo(32).map((v) => [v, `Sound ${v}`]) },
    { key: `k${k}.level`, section: 'keys', group: 'Keys', label: `${noteName(FIRST_KEY + k)} level`, offset: 2 + 2 * k, ...amount(5), control: 'number' }])];
}

// ------------------------------------------------------------------ plain contents; the settings are ours, not the unit's
export function initSingle() { const d = new Uint8Array(SIZES.single); d.set([50, 60, 0, 15, 0, 0, 0, 31, 31, 0, 0, 31, 5, 15, 2, 31, 0, 0, 31, 5, 15, 2, 1, 60, 0]); return d; }
export function initMulti(on = 3) { const d = new Uint8Array(SIZES.multi); for (let s = 0; s < 4; s++) d.set([s ? 0 : on, s, s, 10, 25, 12, 96, 36, 0, 0], s * 10); return d; }
export function initDrum() { const d = new Uint8Array(SIZES.drum); d[0] = 25; for (let k = 0; k < KEYS; k++) { d[1 + 2 * k] = k; d[2 + 2 * k] = 25; } return d; }
