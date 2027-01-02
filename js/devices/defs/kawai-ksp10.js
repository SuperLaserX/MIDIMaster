// Kawai KSP10 digital piano with styles. Messages, lists and names from its own program (docs/devices/kawai-ksp10.md). It answers no request, but sends its
// own messages when the panel changes: live-rows.js keeps what the page knows.
import { liveObject, UNKNOWN, ON, list, signed } from './live-rows.js';
import { follow } from './hammond-live.js';

const HEAD = [0xf0, 0x40], MID = [0x10, 4, 3];
/** One of the unit's own messages: one or two values. The program takes any channel in the third byte. */
export const own = (n, ...v) => [...HEAD, 0, ...MID, n, ...v, 0xf7];
export const isOwn = (raw) => HEAD.every((v, i) => raw?.[i] === v) && raw[2] < 16 && MID.every((v, i) => raw[3 + i] === v);
export const parse = (raw) => (isOwn(raw) && raw.length === (raw[6] >= 0x20 ? 10 : 9) && raw.at(-1) === 0xf7 ? { ch: raw[2], n: raw[6], v: Array.from(raw.slice(7, -1)) } : null);

const words = (s) => s.split(' ');
export const SOUNDS = words('GrPiano BrPiano ElGrand HnkyTonk ElPiano1 ElPiano2 Hrpschrd Clavi Celesta Glocken MusicBox Vibes Marimba Xylophon TubulBel Dulcimer DrawOrgn PercOrgn RockOrgn ChrcOrgn ReedOrgn Acordion Harmnica TangoAcd NylonGtr SteelGtr JazzGtr CleanGtr MuteGtr Ovrdrive Distortd Harmnics WoodBass FngrBass PickBass Fretless SlapBas1 SlapBas2 SynBass1 SynBass2 Violin Viola Cello Contra TremStrg Pizzicto Harp Timpani StrgEns1 StrgEns2 SynStrg1 SynStrg2 AahChoir OohChoir SynChoir OrchHit Trumpet Trombone Tuba MuteTrmp FrenchHr BrasSect SynBras1 SynBras2 SprnoSax AltoSax TenorSax BariSax Oboe EnglHorn Bassoon Clarinet Piccolo Flute Recorder PanFlute Bottle Shakhach Whistle Ocarina SquareLd SawLd CaliopLd ChiffLd CharanLd VoiceLd FifthLd Bass&Ld NewAgePd WarmPd PolySyPd ChoirPd BowedPd MetalPd HaloPd SweepPd Rain SoundTrk Crystal Atmosphr Bright Goblin Echoes SciFi Sitar Banjo Shamisen Koto Kalimba Bagpipe Fiddle Shanai TnklBell Agogo StlDrum WoodBlok TaikoDrm MelodTom SynthTom RevCymbl FretNoiz BrthNoiz Seashore BrdTweet Telphone Helicptr Applause Gunshot');
export const KITS = words('STANDARD ROOM POWER ELECTRO BOB JAZZ ORCHSTR');
export const STYLES = ['POPS 1', 'POPS 2', '8 BEAT', '16 BEAT', "ROCK'nROLL", 'SHUFFLE', 'BLUES', 'OLDIES', 'DANCE', 'SOFT ROCK', 'BOOGIE', 'SHOW BEAT', 'FOLK', 'BLUEGRASS', 'COUNTRY', 'COUNTRYPOP', 'SWING', 'DIXIELAND', 'NEWORLEANS', 'BIG BAND', 'SAMBA', 'LATIN', 'JAMAICA', 'PARADISE', 'WALTZ', 'EUROPE', 'POLKA', 'MARCH', 'BOSSANOVA', 'GOSPEL', 'SALSA', 'TANGO'];
/** Two styles have another name in their second version. */
export const SECOND = { 30: 'MAMBO', 31: 'BEGUINE' };
/** The tones of the panel: twelve groups, then the GM sounds that the unit keeps on its three other tone buttons. */
export const TONES = ['PIANO', 'BRASS', 'E.PIANO', 'STRINGS', 'VIBES', 'SAX', 'DRAWBARS', 'HARMONICA', 'PIPES', 'FLUTE', 'CHOIR', 'GUITAR', 'GM button 1', 'GM button 2', 'GM button 3'].map((n, i) => [i, n]);
export const LOWER = [...TONES, ...['W.BASS', 'Fingrd', 'Frtles', 'PAD 1', 'PAD 2', 'PAD 3'].map((n, i) => [16 + i, n])];
/** The program that chooses a tone while Multi timber is off, and the GM sound that the unit sends for a tone while it is on. */
export const PROGRAM = [0, 6, 1, 7, 2, 8, 3, 9, 4, 10, 5, 11, 12, 14, 13], GM = [0, 61, 5, 49, 11, 65, 16, 22, 19, 73, 52, 24];

const ALL = { ...ON, options: [[0, 'Off'], [127, 'On']], on: 127 }, pct = { format: (v) => `${v}`, parse: (t) => { const x = Number.parseInt(t, 10); return Number.isFinite(x) ? x : null; } };
const ROWS = [
  { key: 'mode', group: 'Keyboard', label: 'Keyboard', ...list('Single', 'Dual', 'Split'), help: 'Dual: two tones on every key. Split: the lower tone left of the split point' },
  { key: 'tone', group: 'Keyboard', label: 'Tone', options: TONES, help: 'In split mode the tone on the right side' },
  { key: 'dual', group: 'Keyboard', label: 'Second tone (dual)', options: TONES },
  { key: 'lower', group: 'Keyboard', label: 'Lower tone (split)', options: LOWER },
  { key: 'bal1', group: 'Keyboard', label: 'Balance: first or lower tone', min: 0, max: 99, def: 99, ...pct, help: 'The level of this tone' },
  { key: 'bal2', group: 'Keyboard', label: 'Balance: second or right tone', min: 0, max: 99, def: 99, ...pct, help: 'The level of this tone' },
  { key: 'reverb', group: 'Keyboard', label: 'Reverb type', n: 0x0e, ...list('OFF', 'SMALL ROOM', 'LARGE ROOM', 'HALL', 'CHURCH', 'COSMIC', 'DELAY') },
  { key: 'style', group: 'Style', label: 'Style', n: 2, options: STYLES.flatMap((n, i) => [[i, n], [i + 32, `*${SECOND[i] ?? n}`]]), help: '*: the second version of the style, as on the display' },
  { key: 'setting', group: 'Style', label: 'Settings of the style', n: 0x16, ...ALL, resets: (r) => !['setting', 'style', 'multi', 'local'].includes(r.key), help: 'On: each style brings its own tones, tempo and levels. Off: your settings come back' },
  { key: 'chord', group: 'Style', label: 'Chord mode', n: 3, ...list('Off', 'One finger', 'Fingered', 'Full keyboard'), help: 'One finger: one key is a major chord. Fingered: whole chords left of the split point. Full keyboard: chords from all keys' },
  { key: 'harmony', group: 'Style', label: 'Harmony', n: 9, ...ALL, help: 'Adds notes of the chord under the melody' },
  { key: 'fill', group: 'Style', label: 'Automatic fill-in', n: 5, ...ALL, help: 'A fill-in in every fourth bar' },
  { key: 'range', group: 'Style', label: 'Range', n: 0x17, ...list('LOW', 'NORMAL', 'HIGH'), help: 'Where the chord parts play' },
  { key: 'drums', group: 'Style levels', label: 'Drums', n: 0x11, min: 0, max: 127, def: 100 },
  { key: 'bass', group: 'Style levels', label: 'Bass', n: 0x13, min: 0, max: 127, def: 100 },
  { key: 'chords', group: 'Style levels', label: 'Chords', n: 0x12, min: 0, max: 127, def: 100 },
  { key: 'multi', group: 'MIDI', label: 'Multi timber', n: 0x0c, ...ALL, help: 'On: the 16 channels play the parts of the GM page. Off: only the channel of the unit plays, with the tone of the keyboard' },
  { key: 'local', group: 'MIDI', label: 'Local control', cc: 122, ...ALL, help: 'Off: the keys send MIDI only' },
];
const KEYS = ['mode', 'tone', 'dual', 'lower', 'bal1', 'bal2'], channel = (ctx) => (ctx?.channel ?? 0) & 15;

const piano = liveObject({
  key: 'piano', page: 'Piano', icon: '♪', label: 'Piano', unit: 'KSP10', rows: ROWS,
  messages: (r, v, ctx) => (r.n !== undefined ? [own(r.n, v)] : r.cc ? [[0xb0 | channel(ctx), r.cc, v]] : []),
  read: (raw, ctx) => {
    const m = parse(raw); if (m) { const r = ROWS.find((x) => x.n === m.n); return r ? [r, m.v[0]] : null; }
    return raw[0] === (0xb0 | channel(ctx)) && raw[1] === 122 ? [ROWS.at(-1), raw[2]] : null;
  },
  note: 'The panel of the unit sends most of them.',
});
const at = Object.fromEntries(piano.params.map((p) => [p.key, p])), blank = piano.init();
const known = (d, k) => d[at[k].offset] === 1, val = (d, k, other) => (known(d, k) ? at[k].get(d) : other);
const forget = (d, k) => { const o = at[k].offset; d.set(blank.slice(o, o + 4), o); };
/** The tones go out together: a single tone only as a program change with Multi timber off, which is then put back. */
function keyboard(d, ctx) {
  const tone = val(d, 'tone', 0), mode = val(d, 'mode', 0);
  if (mode === 1) return [own(0x20, tone, val(d, 'dual', 0))]; if (mode === 2) return [own(0x21, val(d, 'lower', 16), tone)];
  return [own(0x0c, 0), [0xc0 | channel(ctx), PROGRAM[tone]], ...(val(d, 'multi', 127) ? [own(0x0c, 127)] : [])];
}
const balance = (d) => [own(0x23, val(d, 'bal1', 99), val(d, 'bal2', 99))];
for (const k of KEYS) {
  const p = at[k], i = { bal1: balance, bal2: balance }[k] ?? keyboard;
  p.send = (v, ctx, d) => { if (v === UNKNOWN) return []; const n = Uint8Array.from(d ?? blank); p.set(n, v); return i(n, ctx); };
}
Object.assign(at.style, { relayout: true, after: (d) => { if (val(d, 'setting', 0)) for (const r of ROWS) if (!['setting', 'style', 'multi', 'local'].includes(r.key)) forget(d, r.key); } });
const build = piano.sendAll.build;
piano.sendAll.build = (d, ctx) => {
  const rest = Uint8Array.from(d); for (const k of ['multi', 'style', 'setting', ...KEYS]) forget(rest, k);
  return [...['multi', 'style', 'setting'].filter((k) => known(d, k)).map((k) => own(ROWS.find((r) => r.key === k).n, val(d, k))),
    ...(['mode', 'tone', 'dual', 'lower'].some((k) => known(d, k)) ? keyboard(d, ctx) : []), ...(known(d, 'bal1') || known(d, 'bal2') ? balance(d) : []), ...build(rest, ctx)];
};
const receive = piano.receive;
piano.receive = (raw, d, ctx) => {
  const m = parse(raw), n = Uint8Array.from(d), put = (o) => { for (const [k, v] of Object.entries(o)) if (v === UNKNOWN) forget(n, k); else at[k].set(n, v); return n; };
  if (m?.n === 0x20) return put({ mode: 1, tone: m.v[0], dual: m.v[1] });
  if (m?.n === 0x21) return put({ mode: 2, lower: m.v[0], tone: m.v[1] });
  if (m?.n === 0x23) return put({ bal1: m.v[0], bal2: m.v[1] });
  if (m?.n === 8) return m.ch === channel(ctx) ? put({ mode: 0, tone: UNKNOWN }) : null; // (the drum button)
  if (raw[0] === (0xc0 | channel(ctx))) { const t = (val(d, 'multi', 127) ? GM : PROGRAM).indexOf(raw[1]); return put({ mode: 0, tone: t < 0 ? UNKNOWN : t }); }
  const out = receive(raw, d, ctx); if (out && m?.n === 2) at.style.after(out); return out;
};

// ---- the sixteen GM parts
const DRUM = 9, START = { sound: 0, volume: 100, expression: 127, pan: 64, reverb: 127, bend: 2, coarse: 64, fine: 64 };
const sounds = SOUNDS.map((n, i) => [i, `${i + 1} ${n}`]), kits = KITS.map((n, i) => [128 + i, `Drums: ${n}`]);
const PARTS = Array.from({ length: 16 }, (_, ch) => {
  const row = (key, label, o) => ({ key: `p${ch + 1}.${key}`, kind: key, ch, section: `Parts ${ch < 8 ? '1-8' : '9-16'}`, group: `Part ${ch + 1}`, label, ...o });
  return [
    row('sound', 'Sound', { options: ch === DRUM ? kits : [...sounds, ...kits], help: ch === DRUM ? undefined : 'A part with a drum kit keeps drums until GM reset' }),
    row('volume', 'Volume', { cc: 7, def: 100 }), row('expression', 'Expression', { cc: 11, def: 127 }), row('pan', 'Pan', { cc: 10, def: 64, ...signed(64) }), row('reverb', 'Reverb', { cc: 91, ...ALL }),
    row('bend', 'Bend range', { rpn: 0, min: 0, max: 12, def: 2, format: (v) => `${v} semitones`, parse: pct.parse }), ...(ch === DRUM ? [] : [row('coarse', 'Coarse tuning', { help: 'Not for drum kits', rpn: 2, min: 52, max: 76, def: 64, ...signed(64, ' semitones') })]), row('fine', 'Fine tuning', { rpn: 1, min: 32, max: 96, def: 64, ...signed(64), help: 'In 64ths of a semitone' }),
  ];
}).flat();
const partMessages = (r, v) => {
  if (r.kind === 'sound') return v > 127 ? [[...HEAD, r.ch, ...MID, 8, v - 128, 0xf7]] : [[0xc0 | r.ch, v]];
  const c = 0xb0 | r.ch; return r.cc ? [[c, r.cc, v]] : [[c, 101, 0], [c, 100, r.rpn], [c, 6, v], [c, 101, 127], [c, 100, 127]];
};
const GM_ON = [0xf0, 0x7e, 0x7f, 9, 1, 0xf7];
const parts = liveObject({
  key: 'parts', page: 'GM parts', icon: '☰', label: 'GM parts', unit: 'KSP10', rows: PARTS, messages: partMessages, read: () => null, // (what the unit sends on these channels is its style)
  note: 'They play notes that come in by MIDI, with Multi timber on. The unit does not keep them.',
  actions: [{ label: 'GM reset', needs: 'sysex', title: 'All parts back to their start values, the drum kits to channel 10', run: (api) => { const d = parts.init(); for (const [r, p] of PARTS.map((x, i) => [x, parts.params[i]])) p.set(d, r.kind === 'sound' && r.ch === DRUM ? 128 : START[r.kind]); api.setData(d); api.send(GM_ON); return true; } }],
});

const NAMES = { 2: 'style', 3: 'chord mode', 5: 'automatic fill-in', 8: 'drum kit', 9: 'harmony', 0x0c: 'multi timber', 0x0d: 'song', 0x0e: 'reverb type', 0x11: 'drum level', 0x12: 'chord level', 0x13: 'bass level', 0x16: 'settings of the style', 0x17: 'range', 0: 'ending', 1: 'fill-in', 0x20: 'dual tones', 0x21: 'split tones', 0x23: 'balance' };
const objects = [piano, parts];
export default {
  sysex: { manufacturer: [0x40], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 20,
  isOwn, isRequest: () => false, recognise: (raw) => { const m = parse(raw); return !!m && m.n in NAMES; },
  describe: (raw) => { const m = parse(raw); return m ? `KSP10: ${NAMES[m.n] ?? `setting ${m.n}`}` : isOwn(raw) ? 'KSP10: not a whole message' : null; },
  skipOnSend: (raw) => (isOwn(raw) && !parse(raw) ? 'a damaged message' : null),
  simulate: follow(objects), objects,
  coverage: 'Every setting that the program of the KSP10 takes by MIDI: the tones of the keyboard, balance, reverb type, style, chord mode, harmony, fill-in, range and levels, and its 16 GM parts. Tempo, split point, touch, temperament, songs and the stored registrations are on the unit only.',
  unitSetup: [
    { name: 'MIDI channel', value: 'The channel on this page', where: 'Menu page 12 SYSTEM CH.', need: 'the tone of the keyboard and local control.', required: true },
    { name: 'Multi timber', value: 'ON', where: 'Menu page 14 MULTI TIMBER', need: 'the GM parts.', more: 'The unit starts with ON each time.' },
  ],
  follows: 'The pages follow the panel of the unit.',
  midiNotes: ['Pedals: damper 64, soft 67; 69 works as 64.', 'Modulation 1 and aftertouch work on every part.'],
};
export const _test = { piano, parts, PARTS };
