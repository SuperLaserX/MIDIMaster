// Korg SV-2: the settings of what plays, the global settings, the tuning curve, and the messages. From its MIDI Implementation
// (docs/devices/korg-sv2.md). A message carries one setting: F0 42 30 60 00, what to do, a group, a number (14 bits), a value (28 bits), F7.
import { INSTRUMENTS } from './korg-sv2-programs.js';
import { SOUND_PARAMS as SV1 } from './korg-sv1-params.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const HEAD = [0xf0, 0x42, 0x30, 0x60, 0x00], FAMILY = 'korg-sv2', SOUNDS = 72, FAVORITES = 64, PLACES = SOUNDS + FAVORITES;
/** The document gives no length for a name: the longest name in it has 17 characters, 16 are offered. NAME: room kept for what the unit sends. */
export const NAME = 24, NAMED = 16;
/** set: a value, both ways; ask: a request; run: a command; event: news from the unit. */
export const FN = { set: 0x60, ask: 0x62, run: 0x64, event: 0x65 };
export const G = { edit: 0, sound: 1, unit: 2, loaded: 3, saved: 4, busy: 5, pre: 6, amp: 7, eq: 8, cab: 9, mod: 10, amb: 11, total: 13, panic: 16 };
/** Numbers of group 0 from 128 on (ADDR_MSB = 1). 0 to 71: the names of the sounds; 72 to 135: of the favorites. */
export const N = { sound: 136, favorite: 137, type: 138, feedback: 144, channel: 145, major: 146, minor: 147, build: 148, preview: 149, bpm: 150, dest: 151, calibrate: 152, restore: 153, revision: 154 };
export const isOurs = (b) => b?.length >= 10 && HEAD.every((x, i) => b[i] === x) && b[5] >= 0x60 && b[5] < 0x66 && b.at(-1) === 0xf7;
export const fnOf = (b) => (isOurs(b) ? b[5] : null), numberOf = (b) => b[7] | (b[8] << 7);
export const is = (fn, g, i) => (b) => fnOf(b) === fn && (g === undefined || b[6] === g) && (i === undefined || numberOf(b) === i);
const low = (v) => [v & 127, (v >> 7) & 127], m = (fn, g, i, ...data) => [...HEAD, fn, g, ...low(i), ...data, 0xf7], chars = (t) => Array.from(t, (c) => c.charCodeAt(0) & 127);
export const M = {
  set: (g, i, v) => m(FN.set, g, i, ...low(v), ...low(v >> 14)), ask: (g, i) => m(FN.ask, g, i), run: (g, i) => m(FN.run, g, i),
  text: (g, i, t) => m(FN.set, g, i, ...low(t.length), ...chars(t), 0),
  select: (n) => (n < SOUNDS ? M.set(G.edit, N.sound, n) : M.set(G.edit, N.favorite, n - SOUNDS)),
};
/** Is it a name (a string message)? The same code as a value: only the number tells. */
export const isText = (b) => is(FN.set)(b) && ((b[6] === G.edit && numberOf(b) < PLACES) || (b[6] === G.sound && [1, 16].includes(numberOf(b))) || (b[6] === G.unit && numberOf(b) >= 5 && numberOf(b) <= 13) || b[6] === 15);
export const isValue = (b) => is(FN.set)(b) && b.length === 14 && !isText(b);
/** The value in a message: 28 bits with a sign. */
export const valueOf = (b) => { const v = b[9] | (b[10] << 7) | (b[11] << 14) | (b[12] << 21); return v > 0x7ffffff ? v - 0x10000000 : v; };
export const textOf = (b) => String.fromCharCode(...b.slice(11, -1)).split('\0')[0];

export const TYPES = ['EP 1', 'EP 2', 'Piano 1', 'Piano 2', 'Clavier', 'Other'];
/** A factory sound: 12 of each type, A.1 to A.6 and B.1 to B.6. A favorite: A.1 to H.8. */
export const placeName = (n) => (n < SOUNDS ? `${TYPES[Math.floor(n / 12)]} ${'AB'[Math.floor((n % 12) / 6)]}.${(n % 6) + 1}` : `Fav ${'ABCDEFGH'[(n - SOUNDS) >> 3]}.${((n - SOUNDS) & 7) + 1}`);

// ---- the effects: [key, label, number, lowest, highest, start, x]
const list = (...t) => t.map((x, i) => [i, x]), sw = { options: list('Off', 'On'), control: 'switch' }, signed = (v) => (v > 0 ? `+${v}` : String(v)), half = (v) => `${v > 0 ? '+' : ''}${(v / 2).toFixed(1)}`, tenth = (v) => (v / 10).toFixed(1);
/** Texts of the SV-1 where both have the same number, range and ends (the manual gives the ends only). */
const as1 = (key) => { const p = SV1.find((x) => x.key === key); return { ...(p.format ? { format: p.format } : { options: p.options }), ...(p.unit ? { unit: p.unit } : {}) }; };
const SPEED = { ...as1('f178_0'), unit: 'Hz' }, NOTE = as1('f65_2'), dB = { format: half, unit: 'dB' };
const pct = (label, i, start = 50, x) => [label, i, 0, 100, start, x], ninety = (label, i, start = 50, x) => [label, i, 0, 99, start, x], speed = [['Speed', 0, 5, 210, 60, SPEED]];
const STACK = [pct('Pre Vol', 0), pct('Amp Vol', 1), pct('Bass', 2), pct('Middle', 3), pct('Treble', 4), pct('Presence', 5)];
const ROOM = [ninety('Time', 0), pct('Lo Damp', 2, 0), pct('Hi Damp', 1, 30), ['Pre Delay', 3, 0, 70, 0], pct('Mix', 4, 30)];
export const SLOTS = [
  { key: 'pre', card: 'Pre FX', g: G.pre, on: 10, types: [
    ['Red Comp', [ninety('Sens', 0), pct('Level', 2), ninety('Attack', 1)]], ['Treble Boost', [ninety('Drive', 0), pct('Level', 1), ninety('Tone', 2)]],
    ['U-Vibe', [['Speed', 0, 50, 210, 100, { ...as1('f173_0'), unit: 'Hz' }], pct('Depth', 1), pct('Mix', 2, 50, { help: '50 is chorus, 100 is vibrato.' })]],
    ['Vibrato', [['Mode', 1, 0, 1, 0, { options: list('Preset', 'Custom') }], ['Type', 2, 0, 5, 5, { options: list('V1', 'C1', 'V2', 'C2', 'V3', 'C3'), help: 'Used in the mode Preset.' }], pct('Vib/Ch Mix', 5, 50, { help: 'Used in the mode Custom.' }), pct('Depth', 8, 50, { help: 'Used in the mode Custom.' }), ['Speed', 11, 1, 230, 100, { ...as1('f53_11'), unit: 'Hz', help: 'Used in the mode Custom.' }], pct('Mix', 14, 100)]],
    ['Tremolo', [...speed, pct('Depth', 1), pct('Spread', 2), pct('Mix', 4, 100)]],
    ['VOX Wah', [['Model', 0, 0, 1, 0, { options: list('V847', 'V848') }], ninety('Open', 1, 99), ninety('Close', 2, 0), ninety('Manual', 5, 50, { help: 'Works with the Auto/Pedal button on Pedal.' })]]] },
  { key: 'amp', card: 'Amplifier', g: G.amp, on: 11, types: [['Clean', STACK], ['Twin', STACK], ['Tweed', STACK],
    ['AC30', [pct('Pre Vol', 4), ['Amp Vol', 17, -18, 18, 0, { format: signed }], pct('Bass', 8), pct('Middle', 9), pct('Treble', 10), pct('Presence', 11, 50, { help: 'Tone Cut of this amp: more cuts the high tones.' })]], ['Boutique', STACK],
    ['Organ', [['Amp Type', 4, 0, 2, 0, { options: list('Type 1', 'Type 2', 'Pre Amp') }], pct('Amp Gain', 5, 20), ...[['Bass', 8], ['Middle', 9], ['Treble', 10]].map(([t, i]) => [t, i, -10, 10, 0, { format: signed }]), pct('Output Level', 11), pct('Mix', 14, 100)]]] },
  { key: 'cab', card: 'Cabinet', g: G.cab, on: 12, types: ['Tweed 1x12', 'Tweed 4x10', 'Black 2x10', 'Black 2x12', 'VOX AC15 1x12', 'VOX AC30 2x12', 'VOX AD412 4x12', 'UK H30 4x12', 'UK T75 4x12', 'US V30 4x12'].map((n) => [n, [pct('Power Att', 1, 100), pct('Prog Level', 4, 100), pct('NR Sens', 0, 0)]]).concat([['Bypass', []]]) },
  { key: 'mod', card: 'Modulation', g: G.mod, on: 13, types: [
    ['Classic Chorus', [...speed, pct('Depth', 1), ninety('Manual', 2), ['Mode', 3, 0, 1, 1, { options: list('Mono', 'Stereo') }]]],
    ['Black Chorus', [...speed, ninety('Intensity', 1), ['Type', 2, 0, 2, 0, { options: list('Chorus', 'Pitch Mod', 'Flanger') }], pct('Width', 3), ['Mode', 5, 0, 1, 1, { options: list('Mono', 'Stereo') }]]],
    ['Orange Phaser', [...speed, pct('Depth', 1), ninety('Manual', 3), pct('Resonance', 2)]], ['Small Phaser', [...speed, ['Color', 1, 0, 1, 0, { options: list('0', '1') }]]],
    ['MX Flanger', [...speed, pct('Depth', 1), ninety('Manual', 3), pct('Resonance', 2), pct('Offset', 5, 0)]],
    ['Rotary', [['Rotor/Horn Balance', 34, 0, 100, 50, { format: (v) => (v === 0 ? 'Rotor' : v === 100 ? 'Horn' : String(v)) }], ['Amp Type', 37, 1, 2, 1, { options: [[1, 'Type 1'], [2, 'Type 2']] }], ['Speaker Type', 36, 0, 6, 0, { options: list('Natural', 'Natural+Direct', 'Resonance', 'Resonance+Direct', 'Bright', 'Bright+Direct', 'Original') }], ['Mode', 7, 0, 1, 0, { options: list('Rotate', 'Stop') }], ['Speed', 10, 0, 1, 0, { options: list('Slow', 'Fast') }], pct('Mix', 38, 100)]]] },
  { key: 'amb', card: 'Ambient', g: G.amb, on: 14, types: [['Room', ROOM],
    ['Plate', [['Time', 0, 1, 30, 15], ['Lo Gain', 5, -30, 30, 0, dB], ['Hi Gain', 6, -30, 30, 0, dB], ['Pre Delay', 2, 0, 200, 0], pct('Mix', 7, 30)]],
    ['Hall', [pct('Time', 14), ['Size', 13, 5, 100, 60], pct('Damping', 15), pct('Rolloff', 1), ['Pre Delay', 10, 0, 226, 0, { help: 'As a number: the unit shows up to 1360.' }], pct('Mix', 21, 30)]], ['Spring', ROOM],
    ['Tape Echo', [['Time', 0, 0, 2700, 400], pct('Feedback', 1, 30), ninety('Tone', 2), pct('Lo Damp', 3, 0), pct('Mix', 6, 30)]],
    ['Stereo Delay', [['BPM', N.bpm, 800, 6000, 2400, { g: G.edit, format: (v) => (v / 20).toFixed(2), help: 'TAP on the panel.' }], ['L Delay', 2, 0, 9, 6, NOTE], ['R Delay', 6, 0, 9, 6, NOTE], ['Feedback', N.feedback, 0, 100, 30, { g: G.edit }], pct('Hi Damp', 18, 0), pct('Mix', 10, 30)]]] },
  { key: 'total', card: 'Total FX', g: G.total, on: 15, types: [
    ['Stereo Limiter', [['Ratio', 1, 0, 131, 40, as1('f2_1')], ['Threshold', 2, -40, 0, 0, { unit: 'dB' }], ['Attack', 3, 1, 100, 10, { unit: 'ms' }], ['Release', 4, 1, 100, 50, { unit: 'ms' }], ['Gain', 5, -39, 24, 0, { format: (v) => (v === -39 ? '-Inf' : signed(v)), unit: 'dB' }]]],
    ['Stereo Mastering Limiter', [['Threshold', 3, -300, 0, 0, { format: tenth, unit: 'dB' }], ['Out Ceiling', 4, -300, 0, 0, { format: tenth, unit: 'dB' }], ['Release', 5, 10, 290, 100, { ...as1('f4_5'), unit: 'ms' }]]]] },
];
export const TRACKS = [
  { key: 'main', card: 'Main', program: 58, volume: 32, mute: 33, octave: 36, detune: 35, fx: 34, eqOff: 7, bass: 4, mid: 5, treble: 6, damper: 37, pedal1: 38, pedal2: 39 },
  { key: 'lay1', card: 'Layer 1', program: 59, volume: 20, mute: 21, octave: 41, detune: 40, fx: 22, eqOff: 26, bass: 23, mid: 24, treble: 25, damper: 42, pedal1: 43, pedal2: 44 },
  { key: 'lay2', card: 'Layer 2', program: 60, volume: 45, mute: 46, octave: 49, detune: 48, fx: 47, eqOff: 56, bass: 53, mid: 54, treble: 55, damper: 50, pedal1: 51, pedal2: 52 },
];
export const CURVES = ['Equal Temperament', 'G.Piano 1 Stretch', 'G.Piano 2 Stretch', 'E.Piano Stretch', 'Electric Grand', 'Upright Stretch', 'User 1', 'User 2'];
export const TOUCH = ['Normal', 'Soft 1', 'Soft 2', 'Medium 1', 'Medium 2', 'Hard 1', 'Hard 2', 'Fixed'];

// ---- the instruments: bank * 256 + program under 79h
export const GROUPS = INSTRUMENTS.filter(([, l]) => l.length), OTHER = GROUPS.length;
const PLACE_OF = new Map(); GROUPS.forEach(([, l], g) => l.forEach(([v, name]) => { if (!PLACE_OF.has(v)) PLACE_OF.set(v, { g, name }); }));
export const instrumentName = (v) => PLACE_OF.get(v)?.name ?? `Bank ${v >> 8}, program ${(v & 255) + 1}`;
export const groupOf = (v) => PLACE_OF.get(v)?.g ?? OTHER;
const BYTE79 = 0x79;

// ---- the sound: words of 16 bits, then the name
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteText = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`;
const get = (d, w) => { const v = (d[2 * w] << 8) | d[2 * w + 1]; return v > 32767 ? v - 65536 : v; }, set = (d, w, v) => { d[2 * w] = (v >> 8) & 255; d[2 * w + 1] = v & 255; };
const word = (w, min, max, x) => ({ offset: 2 * w, min, max, ...(min < 0 ? { signed: true } : {}), get: (d) => get(d, w), set: (d, v) => set(d, w, v), ...x });
export const SOUND_PARAMS = [], START = [];
let words = 1; const TYPE_AT = [];
{
  const P = (key, label, section, group, min, max, start, msg, x = {}) => { SOUND_PARAMS.push({ key, label, section, group, ...word(words, min, max, x), msg }); START.push([words, start]); words++; };
  const s = (key, label, group, i, min, max, start, x) => P(key, label, 'sound', group, min, max, start, [G.sound, i], x);
  for (const [k, t] of TRACKS.entries()) {
    const at = words, high = words + 1; START.push([at, GROUPS[0][1][0][0]], [high, BYTE79]); words += 2;
    const now = (d) => get(d, at), put = (d, v) => { set(d, at, v); set(d, high, BYTE79); }, base = { section: 'sound', group: t.card, offset: 2 * at, msg: [G.sound, t.program], track: k };
    SOUND_PARAMS.push({ ...base, key: `${t.key}Group`, label: 'Category', min: 0, max: OTHER, options: list(...GROUPS.map(([n]) => n), 'Not in the list'), get: (d) => groupOf(now(d)), set: (d, v) => { if (v < OTHER && v !== groupOf(now(d))) put(d, GROUPS[v][1][0][0]); } });
    SOUND_PARAMS.push({ ...base, key: `${t.key}Program`, label: 'Program', program: true, min: 0, max: 0x7f7f, high, get: now, set: put, dynamic: (d) => { const g = groupOf(now(d)); return { options: g < OTHER ? GROUPS[g][1] : [[now(d), instrumentName(now(d))]] }; } });
    s(`${t.key}Volume`, 'Volume', t.card, t.volume, 0, 127, 100); s(`${t.key}Mute`, 'Mute', t.card, t.mute, 0, 1, k ? 1 : 0, sw);
    s(`${t.key}Octave`, 'Octave', t.card, t.octave, -3, 3, 0, { format: signed }); s(`${t.key}Detune`, 'Detune', t.card, t.detune, -64, 63, 0, { format: signed, help: '-64 is a quarter tone down, +63 a quarter tone up.' });
    s(`${t.key}FxOff`, 'FX Bypass', t.card, t.fx, 0, 1, 0, sw); s(`${t.key}EqOff`, 'EQ Bypass', t.card, t.eqOff, 0, 1, 0, sw);
    s(`${t.key}Bass`, 'Bass', t.card, t.bass, -36, 36, 0, dB); s(`${t.key}Mid`, 'Middle', t.card, t.mid, -36, 36, 0, dB); s(`${t.key}Treble`, 'Treble', t.card, t.treble, -36, 36, 0, dB);
    s(`${t.key}Damper`, 'Damper pedal', t.card, t.damper, 0, 1, 1, sw); s(`${t.key}Pedal1`, 'Pedal 1', t.card, t.pedal1, 0, 1, 1, sw); s(`${t.key}Pedal2`, 'Pedal 2', t.card, t.pedal2, 0, 1, 1, sw);
  }
  s('mode', 'Mode', 'Keyboard', 30, 0, 1, 0, { options: list('Layer', 'Split') }); const mode = words - 1;
  s('split', 'Split point', 'Keyboard', 31, 0, 127, 60, { options: upTo(128).map((v) => [v, noteText(v)]), dynamic: (d) => ({ hidden: get(d, mode) !== 1 }) });
  s('touch', 'Touch', 'Keyboard', 17, 0, 7, 0, { options: list(...TOUCH) }); const touch = words - 1;
  s('fixed', 'Fixed velocity', 'Keyboard', 18, 1, 127, 100, { dynamic: (d) => ({ hidden: get(d, touch) !== 7 }) });
  s('curve', 'Tuning curve', 'Keyboard', 9, 0, 7, 0, { options: list(...CURVES), help: 'The page Tuning curve changes it key by key.' });
  P('eqOn', 'On', 'effects', 'Equalizer', 0, 1, 0, [G.sound, 61], sw); const eq = (key, label, i, min, max, start, x) => P(key, label, 'effects', 'Equalizer', min, max, start, [G.eq, i], x);
  eq('eqBass', 'Bass', 7, -36, 36, 0, dB); eq('eqFreq', 'Middle Freq', 8, 0, 995, 95, { format: (v) => { const f = 50 + 10 * v; return f < 1000 ? String(f) : `${(f / 1000).toFixed(2)}k`; }, unit: 'Hz' });
  eq('eqQ', 'Middle Q', 9, 0, 95, 5, { format: (v) => ((v + 5) / 10).toFixed(1) }); eq('eqMid', 'Middle', 10, -36, 36, 0, dB); eq('eqTreble', 'Treble', 16, -36, 36, 0, dB);
  SLOTS.forEach((fx, i) => {
    P(`${fx.key}On`, 'On', 'effects', fx.card, 0, 1, 0, [G.sound, fx.on], sw); TYPE_AT[i] = words;
    P(`${fx.key}Type`, 'Type', 'effects', fx.card, 0, fx.types.length - 1, 0, [G.edit, N.type + i], { options: list(...fx.types.map(([n]) => n)), typeOf: i });
    // types with the same settings share them, as cabinets do
    const shared = new Map(); fx.types.forEach(([, ps], t) => { const k = ps === STACK || ps === ROOM || fx.key === 'cab' ? ps.map((p) => p.slice(0, 5).join()).join('|') : t; shared.set(k, [...(shared.get(k) ?? []), t]); });
    for (const at of shared.values()) for (const [label, n, min, max, start, { g = fx.g, ...x } = {}] of fx.types[at[0]][1]) P(`${fx.key}${at[0]}_${n}`, label, 'effects', fx.card, min, max, start, [g, n], { ...x, slot: i, at, dynamic: (d) => ({ hidden: !at.includes(typeOf(d, i)) }) });
  });
}
export const WORDS = words, SOUND = 2 * WORDS + NAME;
export const placeOf = (d) => get(d, 0), withPlace = (d, n) => { const o = Uint8Array.from(d); set(o, 0, n); return o; };
export const typeOf = (d, s) => get(d, TYPE_AT[s]);
export const nameOf = (d) => String.fromCharCode(...d.slice(2 * WORDS)).split('\0')[0];
export const withName = (d, t) => { const o = Uint8Array.from(d); o.fill(0, 2 * WORDS); o.set(chars(String(t).slice(0, NAME)), 2 * WORDS); return o; };
export const by = (k) => SOUND_PARAMS.find((p) => p.key === k);
export const used = (p, d) => p.at === undefined || p.at.includes(typeOf(d, p.slot));
/** Every setting has one message; the category of an instrument has none of its own. */
export const SENT = SOUND_PARAMS.filter((p) => p.options === undefined || !p.key.endsWith('Group'));
export const byMessage = (g, i, d) => SENT.find((p) => p.msg[0] === g && p.msg[1] === i && used(p, d));
export const setting = (p, d) => { const [g, i] = p.msg; if (p.track !== undefined) p = by(`${TRACKS[p.track].key}Program`); return M.set(g, i, p.high ? ((get(d, p.high) & 0xffff) << 16) | (p.get(d) & 0xffff) : p.get(d)); };
export function initSound(name = 'Init') { const d = new Uint8Array(SOUND); for (const [w, v] of START) set(d, w, v); return withName(d, name); }
/** Every setting that counts now: the instruments and the types of effect first, as another type can bring its own settings. */
export function soundMessages(d) { const live = SENT.filter((p) => used(p, d)), first = live.filter((p) => p.program || p.typeOf !== undefined); return [...first, ...live.filter((p) => !first.includes(p))].map((p) => setting(p, d)); }
export const fxMessages = (d, i) => SENT.filter((p) => p.slot === i && used(p, d)).map((p) => setting(p, d));
/** Store: everything to what plays, the favorite, then the name, which stores. */
export const storeMessages = (d, fav) => { if (!(fav >= 0 && fav < FAVORITES)) throw new Error('Only the 64 favorites can be stored.'); return [...soundMessages(d), M.set(G.edit, N.dest, fav), M.text(G.sound, 1, nameOf(d) || placeName(SOUNDS + fav))]; };
/** The favorites that messages store to. */
export const storesTo = (msgs) => { let at = null; const out = []; for (const b of msgs) { if (is(FN.set, G.edit, N.dest)(b)) at = valueOf(b); else if (is(FN.set, G.sound, 1)(b)) { if (at !== null) out.push(at); at = null; } } return out; };

/** What is asked for one sound: this list, then the settings of its effects. */
export const READS = SENT.filter((p) => p.slot === undefined).map((p) => p.msg), fxReads = (types) => { const d = initSound(); types.forEach((t, i) => set(d, TYPE_AT[i], t)); return SENT.filter((p) => p.slot !== undefined && used(p, d)).map((p) => p.msg); };
/** Values -> the sound, over `base`. Types count before the settings, wherever they stand. */
export function soundFrom(msgs, base = initSound()) {
  let d = Uint8Array.from(base), n = null; const all = msgs.map((b) => Uint8Array.from(b)), vals = all.filter(isValue), type = (b) => b[6] === G.edit && numberOf(b) >= N.type && numberOf(b) < N.type + SLOTS.length;
  for (const b of [...vals.filter(type), ...vals.filter((b) => !type(b))]) {
    const g = b[6], i = numberOf(b), v = valueOf(b), p = byMessage(g, i, d);
    if (g === G.edit && i === N.dest) { if (v >= 0 && v < FAVORITES) n = SOUNDS + v; } else if (p?.high) { p.set(d, v & 0xffff); set(d, p.high, (v >> 16) & 0xffff); } else if (p && v >= p.min && v <= p.max) p.set(d, v);
  }
  for (const b of all.filter(isText)) { const i = numberOf(b); if (b[6] === G.sound) d = withName(d, textOf(b)); else if (b[6] === G.edit) { d = withName(d, textOf(b)); n ??= i; } }
  return n === null ? d : withPlace(d, n);
}

// ---- the whole unit
const byte = (at, min) => (min < 0 ? { signed: true, get: (d) => (d[at] > 127 ? d[at] - 256 : d[at]), set: (d, v) => { d[at] = v & 255; } } : {});
const U = (key, label, group, at, min, max, msg, x = {}) => ({ key, label, group, offset: at, min, max, ...byte(at, min), msg, ...x });
const LOST = 'Back to the start at power off.';
export const GLOBAL_PARAMS = [
  U('channel', 'MIDI channel', 'MIDI', 0, 0, 15, [G.edit, N.channel], { options: upTo(16).map((v) => [v, String(v + 1)]) }), U('localOff', 'Local Off', 'MIDI', 1, 0, 1, [G.unit, 15], { ...sw, help: `On: the keys play over MIDI only. ${LOST}` }),
  U('transpose', 'Transpose', 'Pitch', 2, -12, 12, [G.unit, 14], { format: signed, unit: 'semitones', help: LOST }), U('tune', 'Master Tune', 'Pitch', 3, -100, 100, [G.unit, 17], { format: signed, unit: 'cents' }),
  U('power', 'Auto Power Off', 'Unit', 4, 0, 1, [G.unit, 33], { ...sw, help: 'On: off after two hours. MIDI does not count as use.' }),
];
export const VERSION = [N.major, N.minor, N.revision, N.build], GLOBAL = 5 + VERSION.length, versionOf = (d) => `${d[5]}.${d[6]}.${d[7]}`;
export const initGlobal = () => Uint8Array.from([0, 0, 0, 0, 1, 0, 0, 0, 0]);
const of = (p, d) => (p.get ? p.get(d) : d[p.offset]);
export const globalMessage = (p, d) => M.set(...p.msg, of(p, d)), globalMessages = (d) => GLOBAL_PARAMS.map((p) => globalMessage(p, d));
export function globalFrom(msgs, base) {
  const d = Uint8Array.from(base ?? initGlobal()); let any = false;
  for (const b of msgs) { if (!isValue(b)) continue; const g = b[6], i = numberOf(b), v = valueOf(b), p = GLOBAL_PARAMS.find((q) => q.msg[0] === g && q.msg[1] === i); if (p && v >= p.min && v <= p.max) { d[p.offset] = v & 255; any = true; } const k = g === G.edit ? VERSION.indexOf(i) : -1; if (k >= 0) d[5 + k] = v & 255; }
  return any ? d : null;
}

// ---- the tuning curve in use: its number, -99 to 99 cents for each key from 28 to 108 (the document's range), its name
export const LOWEST = 28, KEYS = 81, CURVE = 1 + KEYS + NAME, USER = [6, 7];
export const CURVE_PARAMS = upTo(KEYS).map((k) => ({ key: `k${k}`, label: noteText(k + LOWEST), group: 'Cents', offset: 1 + k, min: -99, max: 99, format: signed, ...byte(1 + k, -99) }));
export const curveName = (d) => String.fromCharCode(...d.slice(1 + KEYS)).split('\0')[0];
export const withCurveName = (d, t) => { const o = Uint8Array.from(d); o.fill(0, 1 + KEYS); o.set(chars(String(t).slice(0, NAME)), 1 + KEYS); return o; };
export const initCurve = () => { const d = new Uint8Array(CURVE); d[0] = 6; return withCurveName(d, 'My curve'); };
export const keyMessages = (d, k) => [M.set(G.unit, 1, LOWEST + k), M.set(G.unit, 2, CURVE_PARAMS[k].get(d))], curveMessages = (d) => upTo(KEYS).flatMap((k) => keyMessages(d, k));
/** Where it goes and its name come before the command, as the document asks. */
export const curveStore = (d, n) => { if (!USER.includes(n)) throw new Error('Only the user curves 1 and 2 can be stored.'); return [...curveMessages(d), M.set(G.unit, 4, n), M.text(G.unit, 5, curveName(d) || CURVES[n]), M.run(G.unit, 3)]; };
export function curveFrom(msgs, base = initCurve()) {
  let o = Uint8Array.from(base), key = -1, any = false;
  for (const b of msgs) { const g = b[6], i = numberOf(b); if (isText(b)) { if (g === G.unit && i === 5) o = withCurveName(o, textOf(b)); continue; } if (!isValue(b)) continue; const v = valueOf(b); if (g === G.sound && i === 9) o[0] = v & 7; if (g !== G.unit) continue; if (i === 1) key = v - LOWEST; else if (i === 2 && key >= 0 && key < KEYS && Math.abs(v) < 100) { o[1 + key] = v & 255; any = true; } else if (i === 4 && USER.includes(v)) o[0] = v; }
  return any ? o : null;
}
