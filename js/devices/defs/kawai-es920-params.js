// Kawai ES920: the settings of a registration (236 bytes) and of the instrument, and the message for each. See kawai-es920-data.js.
//
// p.msg = {at: [group, item, sub], out: raw values by stored value} or {at, to: (d) => data bytes}; without msg a setting goes only as a file.
// p.quiet: the unit takes the setting but never reports it. msg.reports: other values in its reports than in the messages it takes.
import * as F from './kawai-es920-data.js';

const upTo = (n, from = 0) => Array.from({ length: n - from }, (_, i) => i + from), list = (l) => l.map((n, i) => [i, n]), SW = [[0, 'Off'], [1, 'On']], signed = (v) => (v > 0 ? `+${v}` : String(v)), dB = (v) => `${signed(v)} dB`;
const LEVEL = [0, 12, 25, 38, 50, 63, 76, 88, 101, 114, 127], FINE = [0, 12, 25, 37, 50, 63, 75, 88, 101, 114, 127], NOISE = [0, 12, 25, 35, 42, 50, 60, 72, 86, 104, 127], RELEASE = [0, ...upTo(10).map((i) => 56 + 2 * i)], DEPTHS = [0, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120], HAMMER = [0, 12, 32, 42, 50, 57, 65, 73, 84, 97, 127];
const DYNAMICS = [0, ...upTo(9).map((i) => 55 + 8 * i), 127], same = (v) => v, by64 = (v) => v + 64;
const ten = { min: 0, max: 10, format: (v) => (v ? String(v) : 'Off') }, one = { min: 1, max: 10 }, sw = { options: SW, control: 'switch' };
/** Two's complement bytes. */
const minus = (o, min, max, format = signed) => ({ min, max, bipolar: true, format, get: (d) => Math.max(min, Math.min(max, d[o] << 24 >> 24)), set: (d, v) => { d[o] = v & 255; } });
const when = (mode) => (d) => ({ hidden: d[1] !== mode }), tidy = (v, n) => (v >= 0 && v < n ? v : 0);
/** 9:9 in the middle; from 9:1 (0) to 1:9 (127), as the unit shows it. */
const balance = (v) => { const n = Math.round((v - 64) / 8); return n >= 8 || v === 127 ? '1:9' : n > 0 ? `${9 - n}:9` : `9:${9 + n}`; };
const BALANCES = [...upTo(16).map((i) => 8 * i), 127], bal = { options: BALANCES.map((v) => [v, balance(v)]), get: (d, o) => o };
const note = (v) => `${F.KEYS[v % 12]}${Math.floor(v / 12) - 1}`;
const S = 'Sound', LAY = 'Layered sound', LOW = 'Lower section', FOUR = 'Four hands', REV = 'Reverb', FX = 'Effects', AMP = 'Amp simulator', TONE = 'Tone control', KEY = 'Touch and voicing', RES = 'Resonance', NOI = 'Noises', TIME = 'Decay and hammer', TUN = 'Tuning', PED = 'Pedals', MET = 'Metronome', RHY = 'Rhythm section', MIDI = 'MIDI', PARTS = 'Multi-timbral channels';

const fx = (d) => F.EFFECTS[d[0x19]] ?? F.EFFECTS[3];
/** The four values of an effect: 1 to 10, but for the compressor (0 to 127) and the vibrato of Rotary2. */
/** The unit makes 1 to 10 of a value from 0 to 127: the lowest value of each step, for setting i of effect type t; null: the value as it is. */
const STEPS = [0, 24, 36, 48, 60, 72, 84, 96, 108, 120], CHORUS = [0, 3, 4, 5, 7, 9, 13, 17, 21, 29], TREMOLO = [0, 8, 18, 28, 38, 49, 55, 62, 69, 76], TURN = [0, 1, 17, 33, 49, 65, 76, 86, 97, 113], PHASE = [0, 1, 2, 3, 4, 5, 7, 12, 18, 22], SLOW = [0, 1, 15, 29, 44, 57, 72, 86, 100, 114];
const SPEEDS = [[0, 4, 6, 12, 17, 22, 33, 44, 55, 65], [0, 4, 12, 22, 33, 44, 49, 55, 65, 71], [0, 4, 12, 22, 44, 55, 57, 60, 65, 71], CHORUS, [0, 3, 4, 5, 6, 8, 11, 15, 19, 25], CHORUS, TREMOLO, [0, 9, 22, 35, 48, 61, 69, 78, 86, 95], TURN, TREMOLO, TREMOLO, PHASE, PHASE, null, TURN, TURN];
/** The same for the time of each reverb type. */
const TIMES = [[0, 1, 7, 13, 20, 29, 33, 38, 42, 47], [0, 18, 21, 24, 28, 33, 35, 37, 39, 41], [0, 11, 17, 23, 31, 41, 45, 49, 53, 57], [0, 20, 25, 30, 35, 45, 51, 57, 65, 81], [0, 20, 24, 28, 33, 41, 45, 50, 55, 60], [0, 32, 35, 38, 41, 47, 64, 90, 100, 110]];
const steps = (t, i) => (t === F.COMPRESSOR ? null : i === 1 ? SPEEDS[t] : t === 14 && i > 1 ? SLOW : t === F.ROTARY2 && i === 2 ? PHASE.slice(0, 6) : STEPS) ?? null;
const effectValue = (i) => ({
  key: `fx${i}`, label: `Setting ${i + 1}`, offset: 0x1a + i, group: FX, min: 1, max: 10, quiet: true, msg: { at: [0x55, 0x12 + i, 0], to: (d) => { const v = d[0x1a + i], l = steps(d[0x19], i); return [l ? l[Math.max(1, Math.min(l.length, v)) - 1] : v & 127]; } },
  dynamic(d) {
    if (d[0x19] === 0xff) return { hidden: true }; const e = fx(d), label = e.settings[i]; if (!label) return { hidden: true };
    if (d[0x19] === F.COMPRESSOR) return { label, min: 0, max: 127, format: i === 1 ? (v) => `${(1 + v / 2).toFixed(1)} : 1` : (v) => String(v + 1) };
    if (d[0x19] === F.ROTARY2 && i === 2) return { label, options: F.VIBRATO.map((n, k) => [k + 1, n]) }; return { label };
  },
});
const sound = (key, label, group, o, sub, mode) => ({ key, label, group, offset: o, options: list(F.NAMES), relayout: true, msg: { at: [0x55, 0, sub], to: (d) => F.SOUNDS[tidy(d[o], F.SOUNDS.length)].slice(1) }, ...(mode === undefined ? {} : { dynamic: when(mode) }) });
const level = (key, label, group, o, at, out, more) => ({ key, label, group, offset: o, ...(out[0] === 0 && out !== DEPTHS ? ten : one), msg: { at, out }, ...more });

// What the unit never reports is FF until it is set here or comes with a file: shown as "?" and not sent.
const known = (p, d) => d[p.offset === 0x84 ? 0x85 : p.offset] !== 0xff;
/** The registration with everything unknown that the unit does not report. */
export function forget(d) { const o = Uint8Array.from(d); o.fill(0xff, 0x16, 0x24); o.fill(0xff, 0x84, 0x88); return o; }
/** For a file: what is unknown gets the value of a plain registration. */
export function filled(d) { const o = Uint8Array.from(d), plain = F.init(); if (o[0x19] === 0xff) o.set(plain.slice(0x19, 0x1e), 0x19); for (const i of [...upTo(0x24, 0x16), ...upTo(0x88, 0x84)]) if (o[i] === 0xff) o[i] = plain[i]; return o; }
export const init = () => forget(F.init());
function unread(p) {
  const look = (d) => ({ ...p, ...p.dynamic?.(d) }), below = (d) => { const q = look(d); return (q.options ? q.options[0][0] : q.min) - 1; };
  return {
    ...p, get: (d) => (known(p, d) ? (p.get ? p.get(d) : d[p.offset]) : below(d)), set: (d, v) => { if (v <= below(d)) return; if (p.set) p.set(d, v); else d[p.offset] = v; },
    dynamic: (d) => { const more = p.dynamic?.(d) ?? {}, q = look(d); if (known(p, d) || more.hidden) return more; return q.options ? { ...more, control: 'list', options: [[below(d), '?'], ...q.options] } : { ...more, min: q.min - 1, format: (v) => (v < q.min ? '?' : q.format ? q.format(v) : String(v)) }; },
  };
}

export const PARAMS = [
  { key: 'mode', label: 'Mode', offset: 1, group: S, section: 'sound', options: list(F.MODES), relayout: true, msg: { at: [0x53, 0, 15], out: same } },
  { ...sound('main', 'Sound', S, 2, 0), dynamic: (d) => ({ hidden: d[1] === 3, label: d[1] === 2 ? 'Upper sound' : d[1] === 1 ? 'Main sound' : 'Sound' }) },
  sound('layer', 'Sound', LAY, 3, 8, 1), { key: 'layerBalance', label: 'Balance, main : layered', offset: 9, group: LAY, ...bal, get: (d) => d[9], msg: { at: [0x53, 4, 8], out: same }, dynamic: when(1) },
  { key: 'layerOctave', label: 'Octave shift', offset: 7, group: LAY, ...minus(7, -2, 2), msg: { at: [0x53, 3, 8], out: by64 }, dynamic: when(1) }, { ...level('layerDynamics', 'Dynamics', LAY, 8, [0x53, 5, 8], LEVEL, { msg: { at: [0x53, 5, 8], out: LEVEL, reports: DYNAMICS } }), dynamic: when(1) },
  sound('lower', 'Sound', LOW, 4, 9, 2), { key: 'lowerBalance', label: 'Balance, upper : lower', offset: 13, group: LOW, ...bal, get: (d) => d[13], msg: { at: [0x53, 4, 9], out: same }, dynamic: when(2) },
  { key: 'lowerOctave', label: 'Octave shift', offset: 11, group: LOW, ...minus(11, 0, 3), msg: { at: [0x53, 3, 9], out: by64 }, dynamic: when(2) }, { key: 'lowerPedal', label: 'Damper pedal', offset: 12, group: LOW, ...sw, msg: { at: [0x50, 0x21, 15], out: same }, dynamic: when(2) },
  { key: 'splitPoint', label: 'Split point', offset: 10, group: LOW, min: 0, max: 127, format: note, control: 'list', help: 'The lowest key of the upper section', msg: { at: [0x53, 6, 9], out: same }, dynamic: when(2) },
  sound('fourUpper', 'Upper sound', FOUR, 5, 10, 3), sound('fourLower', 'Lower sound', FOUR, 6, 11, 3), { key: 'fourBalance', label: 'Balance, upper : lower', offset: 15, group: FOUR, ...bal, get: (d) => d[15], msg: { at: [0x53, 4, 11], out: same }, dynamic: when(3) },
  { key: 'fourOctave', label: 'Octave shift, lower', offset: 0x11, group: FOUR, ...minus(0x11, 0, 3), msg: { at: [0x53, 3, 11], out: by64 }, dynamic: when(3) },
  { key: 'fourSplit', label: 'Split point', offset: 14, group: FOUR, min: 0, max: 127, format: note, control: 'list', help: 'The lowest key of the upper section', msg: { at: [0x53, 6, 11], out: same }, dynamic: when(3) },
  { key: 'transposeOn', label: 'Transpose', offset: 0x55, group: TUN, ...sw, msg: { at: [0x53, 1, 15], out: same } }, { key: 'transpose', label: 'Transpose by', offset: 0x56, group: TUN, ...minus(0x56, -12, 12), set: (d, v) => { d[0x56] = v & 255; d[0x55] = 1; }, relayout: true, help: 'Semitones. A change switches Transpose on', msg: { at: [0x53, 2, 15], out: by64 } },

  { key: 'reverbOn', label: 'Reverb', offset: 0x14, group: REV, section: 'effects', ...sw, msg: { at: [0x55, 7, 0], out: same } }, { key: 'reverbType', label: 'Type', offset: 0x15, group: REV, options: list(F.REVERBS), msg: { at: [0x55, 8, 0], out: same } },
  level('reverbDepth', 'Depth', REV, 0x16, [0x55, 3, 0], DEPTHS, { quiet: true }), { key: 'reverbTime', label: 'Time', offset: 0x17, group: REV, ...one, quiet: true, msg: { at: [0x55, 9, 0], to: (d) => [TIMES[tidy(d[0x15], 6)][Math.max(1, Math.min(10, d[0x17])) - 1]] } },
  { key: 'fxOn', label: 'Effect', offset: 0x18, group: FX, ...sw, quiet: true, msg: { at: [0x55, 5, 0], out: same } },
  { key: 'fxType', label: 'Type', offset: 0x19, group: FX, options: list(F.EFFECTS.map((e) => e.name)), relayout: true, quiet: true, help: 'A new type starts with its own values, as on the unit', set: (d, v) => { if (d[0x19] !== v) { d[0x19] = v; d.set(F.EFFECTS[v].start, 0x1a); } }, msg: { at: [0x55, 0x11, 0], to: (d) => fx(d).bytes } },
  ...upTo(4).map(effectValue),
  { key: 'ampOn', label: 'Amp simulator', offset: 0x1e, group: AMP, ...sw, quiet: true, msg: { at: [0x55, 0x30, 0], out: same } }, { key: 'ampType', label: 'Type', offset: 0x1f, group: AMP, options: list(F.AMPS), quiet: true, msg: { at: [0x55, 0x31, 0], to: (d) => F.AMP_BYTES[tidy(d[0x1f], 3)] } },
  level('ampDrive', 'Drive', AMP, 0x20, [0x55, 0x32, 0], LEVEL, { ...one, quiet: true }), level('ampLevel', 'Level', AMP, 0x21, [0x55, 0x33, 0], LEVEL, { ...one, quiet: true }),
  ...[['ampLow', 'EQ low', 0x23, 0x34], ['ampHigh', 'EQ high', 0x22, 0x35]].map(([key, label, offset, item]) => ({ key, label, offset, group: AMP, min: 58, max: 70, bias: 64, bipolar: true, format: (v) => dB(v - 64), quiet: true, msg: { at: [0x55, item, 0], out: same } })),

  { key: 'tone', label: 'Type', offset: 0x49, group: TONE, section: 'tone', options: list(F.TONES), relayout: true, msg: { at: [0x51, 0x10, 0x7f], out: (v) => (v === 8 ? 64 : v) } }, { key: 'brilliance', label: 'Brilliance', offset: 0x53, group: TONE, ...minus(0x53, -10, 10), msg: { at: [0x50, 0x14, 0x7f], out: by64 }, dynamic: (d) => ({ hidden: d[0x49] !== 1 }) },
  ...[['Low', 0], ['Mid-low', 1, 0x4f], ['Mid-high', 2, 0x50], ['High', 3]].flatMap(([n, b, f]) => {
    const own = { group: TONE, dynamic: (d) => ({ hidden: d[0x49] !== 8 }) }, o = 0x4a + b;
    return [{ key: `eq${b}`, label: n, offset: o, ...minus(o, -6, 6, dB), ...own, msg: { at: [0x51, 0x1a, 0x7f], band: b, to: (d) => [b, (d[o] + 64) & 127, 0] } }, ...(f ? [{ key: `eqFreq${b}`, label: `${n} frequency`, offset: f, options: F.FREQUENCIES.map((v, i) => [i, v < 1000 ? `${v} Hz` : `${v / 1000} kHz`]), ...own, msg: { at: [0x51, 0x1b, 0x7f], to: (d) => [b, 42 + 2 * tidy(d[f], 33), 0] } }] : [])];
  }),
  { key: 'wallEQ', label: 'Wall EQ', offset: 0x52, group: 'Speakers', ...sw, help: 'On when the unit stands beside a wall', msg: { at: [0x51, 0x0f, 0x7f], out: same } },

  { key: 'touch', label: 'Touch curve', offset: 0x45, group: KEY, section: 'piano', options: list(F.TOUCH), msg: { at: [0x50, 0, 0], out: F.TOUCH_RAW } }, { key: 'voicing', label: 'Voicing', offset: 0x2e, group: KEY, options: list(F.VOICING), msg: { at: [0x50, 1, 0], out: (v) => (v > 5 ? v + 58 : v) } },
  { key: 'minTouch', label: 'Minimum touch', offset: 0xb5, group: KEY, min: 1, max: 20, msg: { at: [0x50, 0x0a, 0], out: same } }, { key: 'keyVolume', label: 'User key volume', offset: 0xbb, group: KEY, options: list(['Normal', 'User1', 'User2', 'User3', 'User4']), msg: { at: [0x50, 0x0f, 0], out: (v) => (v ? v + 63 : 0) } },
  level('damperReso', 'Damper resonance', RES, 0x2f, [0x50, 2, 0], LEVEL), level('stringReso', 'String resonance', RES, 0x30, [0x50, 4, 0], FINE), level('undamped', 'Undamped string resonance', RES, 0xc1, [0x50, 0x15, 0], FINE), level('cabinet', 'Cabinet resonance', RES, 0xc2, [0x50, 0x16, 0], LEVEL),
  level('damperNoise', 'Damper noise', NOI, 0x31, [0x50, 3, 0], NOISE), level('keyOff', 'Key-off effect', NOI, 0x34, [0x50, 5, 0], LEVEL), level('fallBack', 'Fall-back noise', NOI, 0x32, [0x50, 6, 0], NOISE), level('hammerNoise', 'Hammer noise', NOI, 0xc4, [0x50, 0x28, 0], HAMMER, { msg: { at: [0x50, 0x28, 0], out: HAMMER, reports: LEVEL } }),
  level('hammerDelay', 'Hammer delay', TIME, 0x33, [0x50, 7, 0], LEVEL), { key: 'topboard', label: 'Topboard', offset: 0xb4, group: TIME, options: list(['Closed2', 'Closed1', 'Open1', 'Open2', 'Open3']), msg: { at: [0x50, 8, 0], out: (v) => (v === 4 ? 127 : v) } },
  level('decay', 'Decay time', TIME, 0xb6, [0x50, 9, 0], LEVEL, one), level('release', 'Release time', TIME, 0xc3, [0x55, 0x45, 0], RELEASE, one),
  { key: 'temperament', label: 'Temperament', offset: 0x35, group: TUN, options: list(F.TEMPERAMENTS), relayout: true, msg: { at: [0x50, 0x0d, 0], to: (d) => [d[0x35] === 7 ? 64 : d[0x35], d[0x36]] } }, { key: 'temperKey', label: 'Temperament key', offset: 0x36, group: TUN, options: list(F.KEYS), msg: { at: [0x50, 0x0d, 0], to: (d) => [d[0x35] === 7 ? 64 : d[0x35], d[0x36]] }, dynamic: (d) => ({ hidden: !d[0x35] }) },
  { key: 'stretch', label: 'Stretch tuning', offset: 0xc0, group: TUN, options: [[0, 'Off'], [2, 'Piano only'], [1, 'On']], help: 'No message sets "Piano only": choose it on the unit, or load a file', msg: { at: [0x50, 0x0b, 0], to: stretch } },
  { key: 'curve', label: 'Stretch curve', offset: 0x44, group: TUN, options: list(['Normal', 'Wide', 'User1', 'User2', 'User3', 'User4']), msg: { at: [0x50, 0x0b, 0], to: stretch } },
  { key: 'tuning', label: 'Tuning', offset: 0x46, group: TUN, ...minus(0x46, -26, 26, (v) => `${(440 + v / 2).toFixed(1)} Hz`), msg: { at: [0x51, 3, 0x7f], out: by64 } },
  level('halfPedal', 'Half-pedal point', PED, 0xb9, [0x50, 0x11, 0], LEVEL, one), level('softPedal', 'Soft pedal depth', PED, 0xba, [0x50, 0x12, 0], LEVEL, one), { key: 'damperHold', label: 'Damper hold', offset: 0x47, group: PED, options: list(['Preset', 'On', 'Off']), msg: { at: [0x50, 0x20, 15], out: same } },
  { key: 'triplePedal', label: 'Triple pedal (GFP-3)', offset: 0x37, group: PED, options: list(['Sostenuto/Soft', 'Fill-in / Rhythm', 'Part / Rhythm', 'Variation / Rhythm']) },

  { key: 'style', label: 'Style', offset: 0x63, group: RHY, section: 'rhythm', options: list(F.STYLES.map((n, i) => `${i + 1} ${n}`)), get: (d) => d[0x63] >> 1, set: (d, v) => { d[0x63] = v * 2 + (d[0x63] & 1); }, help: 'On the unit a new style brings its own tempo and chord; here both stay' }, { key: 'variation', label: 'Variation', offset: 0x63, group: RHY, ...sw, get: (d) => d[0x63] & 1, set: (d, v) => { d[0x63] = (d[0x63] & 254) | v; } },
  { key: 'styleTempo', label: 'Tempo', offset: 0x60, group: RHY, min: 10, max: 400, control: 'number', get: (d) => d[0x60] | d[0x61] << 8, set: (d, v) => { d[0x60] = v & 255; d[0x61] = v >> 8; } }, { key: 'rhythmVolume', label: 'Volume', offset: 0x68, group: RHY, min: 0, max: 9, format: (v) => String(v + 1) },
  { key: 'parts', label: 'Parts', offset: 0x64, group: RHY, options: [[0, 'All'], [1, 'Bass and drums'], [2, 'Drums']], get: (d) => tidy(d[0x64], 3), set: (d, v) => { d[0x64] = v; d.set([[1, 1], [1, 0], [0, 0]][v], 0x66); } },
  { key: 'fillIn', label: 'Auto fill-in', offset: 0x6a, group: RHY, options: [[0, 'Off'], [4, '4 bars'], [8, '8 bars'], [12, '12 bars'], [16, '16 bars']] }, { key: 'adLib', label: 'One finger ad-lib', offset: 0x6b, group: RHY, ...sw },
  { key: 'acc', label: 'ACC mode', offset: 0x6e, group: RHY, options: list(['Normal', '1 finger chord', 'Preset chord']), get: (d) => tidy(d[0x6e], 3), set: (d, v) => { d.set([[0, 1, 0], [0, 0, 1], [1, 1, 2]][v], 0x6c); }, relayout: true }, { key: 'presetChord', label: 'Preset chord', offset: 0x6f, group: RHY, options: upTo(100).map((i) => [i, `Chord ${i + 1}`]), dynamic: (d) => ({ hidden: d[0x6e] !== 2 }) },
  { key: 'bassInversion', label: 'Bass inversion', offset: 0x7c, group: RHY, ...sw, dynamic: (d) => ({ hidden: tidy(d[0x6e], 3) !== 0 }), get: (d) => (d[0x7c] === 1 ? 1 : 0), set: (d, v) => { d[0x7c] = v ? 1 : 255; } },
  { key: 'tempo', label: 'Tempo', offset: 0x84, group: MET, min: 10, max: 400, control: 'number', quiet: true, get: (d) => d[0x84] | d[0x85] << 8, set: (d, v) => { d[0x84] = v & 255; d[0x85] = v >> 8; }, msg: { at: [0x56, 1, 0x7f], to: (d) => { const v = d[0x84] | d[0x85] << 8; return [v >> 7 & 127, v & 127]; } } },
  { key: 'beat', label: 'Beat', offset: 0x86, group: MET, options: list(F.BEATS), quiet: true, msg: { at: [0x56, 2, 0x7f], to: (d) => { const [n, m] = F.BEATS[tidy(d[0x86], 10)].split('/').map(Number); return [n, m === 8 ? 3 : 2]; } } }, level('clickVolume', 'Volume', MET, 0x87, [0x56, 3, 0x7f], DEPTHS, { min: 0, max: 10, format: String, quiet: true }),

  { key: 'channel', label: 'Channel', offset: 0x88, group: MIDI, section: 'midi', set: (d, v) => { d[0x88] = v; d[0x8d] = 0; }, anew: true, options: upTo(16).map((i) => [i, String(i + 1)]), help: 'The unit sends on it. Set here or over MIDI it no longer listens on all channels', msg: { at: [0x58, 0, 0x7f], out: same } }, { key: 'local', label: 'Local control', offset: 0x8a, group: MIDI, ...sw, help: 'Off: the keys do not play the sounds of the unit. It goes back to On when the unit ends the connection with the editor', msg: { at: [0x58, 1, 0x7f], out: same } },
  { key: 'sendProgram', label: 'Sends program changes', offset: 0x8b, group: MIDI, ...sw, msg: { at: [0x58, 9, 0x7f], to: (d) => [5, d[0x8b] & 1] } }, { key: 'multi', label: 'Multi-timbral mode', offset: 0x8c, group: MIDI, options: list(['Off', 'On1', 'On2']), relayout: true, msg: { at: [0x58, 16, 0x7f], out: same } },
  ...upTo(16).map((c) => ({ key: `part${c}`, label: `Channel ${c + 1}`, offset: 0x90 + c, group: PARTS, ...sw, msg: { at: [0x55, 6, 0x30 + c], out: same }, dynamic: (d) => ({ hidden: !d[0x8c] }) })),
].reduce((all, p) => { all.push({ ...p, section: p.section ?? all.at(-1).section }); return all; }, []).map((p) => (p.quiet ? unread(p) : p));
export const SECTIONS = [{ key: 'sound', label: 'Sounds' }, { key: 'effects', label: 'Effects' }, { key: 'tone', label: 'Tone' }, { key: 'piano', label: 'Virtual technician' }, { key: 'rhythm', label: 'Rhythm' }, { key: 'midi', label: 'MIDI' }];
/** Off, Normal, Wide or a user curve in one value; "Piano only" has none. */
function stretch(d) { return d[0xc0] === 2 ? null : [d[0xc0] === 0 ? 0 : [3, 8, 64, 65, 66, 67][tidy(d[0x44], 6)]]; }

/** The settings of the instrument itself: one byte each, in this order. */
export const SYSTEM = [
  { key: 'lowBalance', label: 'Low volume balance', group: 'Speakers', min: 0, max: 5, format: (v) => (v ? String(v) : 'Off'), first: 3, msg: { at: [0x51, 0x31, 0x7f], out: same } }, { key: 'speaker', label: 'Speaker volume', group: 'Speakers', options: [[0, 'Low'], [1, 'Normal']], first: 1, msg: { at: [0x51, 0x0b, 0x7f], out: same } },
  { key: 'shs', label: 'Spatial headphone sound', group: 'Headphones', options: list(['Off', 'Forward', 'Normal', 'Wide']), first: 2, msg: { at: [0x51, 8, 0x7f], out: same } }, { key: 'phones', label: 'Type', group: 'Headphones', options: list(['Normal', 'Open', 'Semi-open', 'Closed', 'Inner-ear', 'Canal']), first: 0, msg: { at: [0x51, 9, 0x7f], out: same } },
  { key: 'phonesVolume', label: 'Volume', group: 'Headphones', options: list(['Normal', 'High']), first: 0, msg: { at: [0x51, 0x0a, 0x7f], out: (v) => v + 1 } }, { key: 'btAudio', label: 'Audio', group: 'Bluetooth', ...sw, first: 0, msg: { at: [0x51, 0x2f, 0x7f], out: same } },
  { key: 'btVolume', label: 'Audio volume', group: 'Bluetooth', min: 48, max: 79, bias: 64, bipolar: true, format: (v) => signed(v - 64), first: 74, msg: { at: [0x51, 0x30, 0x7f], out: same } }, { key: 'btMidi', label: 'MIDI', group: 'Bluetooth', ...sw, first: 0, msg: { at: [0x51, 0x3d, 0x7f], out: same } },
  { key: 'autoOff', label: 'Auto power off', group: 'Power', options: list(['Off', '15 min.', '60 min.', '120 min.']), first: 0, msg: { at: [0x51, 0, 0x7f], out: same } },
].map((p, offset) => ({ ...p, offset, section: 'system' }));
export const initSystem = () => Uint8Array.from(SYSTEM, (p) => p.first);

// ------------------------------------------------------------------ messages
const own = (d, p) => (p.get ? p.get(d) : d[p.offset]), put = (d, p, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; }, raw = (out, v) => (typeof out === 'function' ? out(v) : out[v] ?? out.at(-1));
export const app = (kind, ...body) => [0xf0, 0x40, 0x7f, kind, 0x08, 0x02, ...body, 0xf7];
export const OPEN = app(0x7e, 1, 1), CLOSE = app(0x7e, 1, 0), READ = app(2, 0x5f, 0x7f, 0x7f);
/** The message that sets p as it is in d; null for a setting that no message sets. */
export function message(p, d, report = false) { const m = p.msg; if (!m || (p.quiet && !known(p, d))) return null; const v = m.to ? m.to(d) : [raw((report && m.reports) || m.out, own(d, p))]; return v && v.every((x) => x >= 0 && x < 128) ? app(0x10, ...m.at, ...v) : null; }
/** A new mode, sound, reverb, effect or amp type brings values of its own on the unit: what is shown here follows it. */
const FOLLOW = { mode: [LAY, LOW, FOUR, REV, FX, AMP], main: [REV, FX, AMP], fourUpper: [REV, FX, AMP], reverbType: [REV], fxType: [FX], ampType: [AMP] }, LAST = ['transposeOn', 'channel'];
export function messagesFor(p, d) { const g = FOLLOW[p.key]; return [p, ...(g ? PARAMS.filter((q) => q !== p && g.includes(q.group) && !q.dynamic?.(d).hidden) : [])].map((q) => message(q, d)).filter(Boolean); }
/** Everything, the mode and the sounds first. The MIDI channel goes last. */
export function all(d, list = PARAMS) { const seen = new Set(), order = [...list.filter((p) => !LAST.includes(p.key)), ...list.filter((p) => LAST.includes(p.key))]; return order.map((p) => message(p, d)).filter((m) => m && !seen.has(String(m)) && seen.add(String(m))); }

const MAP = new Map([...PARAMS, ...SYSTEM].filter((p) => p.msg && p.msg.band === undefined).map((p) => [p.msg.at.join(), p])), index = (l, v) => l.findIndex((x) => x.every((y, i) => y === v[i]));
/** The setting with that key. */
export const by = (key) => PARAMS.find((p) => p.key === key);
const nearest = (n, out, v) => { let best = 0; for (let i = 0; i < n; i++) if (Math.abs(raw(out, i) - v) < Math.abs(raw(out, best) - v)) best = i; return best; };
/** Puts what a message says of setting `at` into the registration d or the instrument settings s; false when it is about neither. */
function decode(at, v, d, s, report) {
  const p = MAP.get(at.join()), out = (report && p?.msg.reports) || p?.msg.out, key = p?.key ?? (at[0] === 0x51 && at[1] === 0x1a ? 'eq' : ''), o = p?.offset; if (p?.section === 'system') { if (s) s[o] = key === 'phonesVolume' ? Math.max(0, v[0] - 1) : v[0]; return !!s; }
  if (!key || !d) return false; const found = (l, k = o) => { const n = index(l, v); if (n >= 0) d[k] = n; return n >= 0; };
  if (at[0] === 0x55 && at[1] === 0) return found(F.SOUNDS.map((x) => x.slice(1))); if (key === 'fxType') return found(F.EFFECTS.map((e) => e.bytes)); if (key === 'ampType') return found(F.AMP_BYTES);
  if (key === 'reverbTime') { d[o] = TIMES[tidy(d[0x15], 6)].filter((x) => x <= v[0]).length; return true; }
  if (/^fx\d/.test(key)) { const l = steps(d[0x19], o - 0x1a); d[o] = l ? l.filter((x) => x <= v[0]).length : v[0]; return true; }
  if (key === 'temperament' || key === 'temperKey') { d[0x35] = v[0] === 64 ? 7 : tidy(v[0], 7); d[0x36] = tidy(v[1], 12); return true; }
  if (key === 'stretch' || key === 'curve') { if (v[0] < 3) d[0xc0] = 0; else { if (!report || d[0xc0] === 0) d[0xc0] = 1; d[0x44] = v[0] < 8 ? 0 : v[0] < 64 ? 1 : v[0] - 62; } return true; }
  if (key === 'eq') { if (v[0] < 4) d[0x4a + v[0]] = v[1] - 64; return v[0] < 4; } if (key.startsWith('eqFreq')) { const n = v[0]; if (n === 1 || n === 2) d[0x4e + n] = Math.max(0, Math.min(32, v[1] - 42 >> 1)); return true; }
  if (key === 'tempo') { d[0x84] = (v[0] << 7 | v[1]) & 255; d[0x85] = (v[0] << 7 | v[1]) >> 8; return true; } if (key === 'beat') { const n = F.BEATS.indexOf(`${v[0]}/${v[1] === 3 ? 8 : 4}`); if (n >= 0) d[o] = n; return true; }
  if (key === 'transpose' && report && !d[0x55]) return true; // reported as 0 while Transpose is off
  if (key === 'sendProgram') { d[o] = v[1] & 1; return true; } if (out === same) d[o] = v[0]; else if (out === by64) d[o] = v[0] - 64;
  else put(d, p, p.options ? p.options[nearest(p.options.length, (n) => raw(out, p.options[n][0]), v[0])][0] : p.min + nearest(p.max - p.min + 1, (n) => raw(out, p.min + n), v[0])); return true;
}
/** A setting that the unit reports. */
export function take(b, d, s) { return b[0] === 0xf0 && b[1] === 0x40 && b[3] === 0x10 && b[4] === 4 && b[5] === 0x21 && decode([...b.slice(6, 9)], [...b.slice(9, -1)], d, s, true); }
/** For the demo unit: a message taken, and what the unit reports of its settings. */
export function apply(b, d, s) { const ok = decode(b.slice(6, 9), b.slice(9, -1), d, s); if (String(b.slice(6, 9)) === String(by('transpose').msg.at)) d[0x55] = 1; return ok; }
export function reported(now, s) { const d = Uint8Array.from(now); if (!d[0x55]) d[0x56] = 0; const l = [...PARAMS.filter((p) => !p.quiet).map((p) => message(p, d, true)), ...SYSTEM.map((p) => message(p, s))].filter(Boolean).map((m) => m.slice(6, -1)); return l.filter((m, i) => l.findIndex((n) => n.join() === m.join()) === i); }
