// Ketron SD7, SD9, SD40, SD60 and SD90: their settings and the message of each, from their own program MediaJay, which ran in an emulator
// (docs/devices/ketron-sd9.md), names of sounds and presets from Ketron's tables. The units do not send their settings: a page's data is an
// image of our own.
//
// Wires: s<code> F0 26 7B code 05 value; s<code>.<efx> the same with the number of the EFX behind; z<code> F0 26 7B code 00 value;
// g<address> GS 40 01 address; n<msb>.<lsb> NRPN; c<number> controller. Parts: "<part>:<setting>"; there v<address> is GS 40 1x address and
// r<address> GS 40 2x address, x the place of the part in the sound chip.
import { centre, cents, list, more, noteName, ONOFF, Page, panText, take, upTo, valuesOf } from './ketron-common.js';
import { NAMES } from './ketron-sd-names.js';

export { noteName, take, upTo, valuesOf };
export const CHANNELS = [[0, 'Off'], ...upTo(16, 1).map((c) => [c, String(c)])];
const three = (v) => String(v + 1).padStart(3, '0'), numbers = (n = 128, from = 0) => upTo(n, from).map((v) => [v, three(v)]);
/** Banks: controller 0, name, the parts that take it (v voice parts, d drum parts, r Right), sounds. The places in the list are those in the data of a page. */
const bank = (cc, label, takes, sounds) => ({ bank: cc, label, takes, sounds });
const named128 = (names, count = names.length) => upTo(count).filter((v) => names[v]).map((v) => [v, `${three(v)} ${names[v]}`]);
function banksOf(unit) {
  const N = NAMES[unit], letter = (cc, l) => bank(cc, `Bank ${l}`, 'v', named128(N[cc])), none = bank(-1, '', '', []);
  return [
    letter(0, 'A'), letter(1, 'B'), letter(10, 'C'), letter(11, 'D'), bank(0, 'Drum sets', 'd', upTo(64).map((v) => [v, N.drums[v] ? `${three(v)} ${N.drums[v]}` : three(v)])), bank(4, 'Grooves', 'vd', numbers()), N[64] ? letter(64, 'E') : bank(64, 'RAM sounds', 'vd', numbers()),
    ...N.presets.map((l, i) => bank(i, `Preset voices ${'ABC'[i]}`, 'r', l.map((n, v) => [v, `${String(i * 128 + v + 1).padStart(3, '0')} ${n}`]))),
    ...upTo(4).map((i) => bank(30 + i, `User voices ${i * 128 + 1}-${i * 128 + 128}`, 'r', upTo(128).map((v) => [v, String(i * 128 + v + 1).padStart(3, '0')]))), bank(8, 'Voice list', 'r', numbers(32)), bank(6, 'RAM voices', 'r', numbers()),
    N[72] ? letter(72, 'E') : none, N[73] ? letter(73, 'F') : none,
  ];
}
export const DRUMS = 4, GROOVE = 5, PRESETS = 7;
/** The style folders in the order of the unit's own menu: controller 0 is 40 and up, 50 and up for its user styles. */
export const FOLDERS = ['Ballad', 'Pop', 'Dance', 'Party', 'Rock', 'Country', 'Swing', 'Latin', 'Unplugged', 'Folk'];

// ---------------------------------------------------------------- the parts of both inputs
export const G = { play: 'Sound', send: 'Effect sends', pitch: 'Pitch', filter: 'Filter and envelope' };
const INFO = { 'Controller 16': { note: 'Continuous controller 16 of your keyboard.' }, 'Controller 17': { note: 'Continuous controller 17 of your keyboard.' }, [G.filter]: { note: 'Changes of the sound\'s own values: 0 leaves them.', envelope: false } };
export const GM = upTo(16).map((i) => ({ title: `Part ${i + 1}`, kind: i === 9 ? 'drum' : 'voice', chip: true, place: i }));
/** Keyboard parts: name, channel at the start, what it is, its place (channel) in the sound chip. `efx`: the message that puts the part on an effect, with that place. */
export const KEYBOARD = [['Right', 1, 'right'], ['Left', 2, 'left'], ['Drum 1', 10, 'drum', 9], ['Drum 2', 9, 'drum', 8], ['Bass', 5, 'voice', 4], ...[6, 7, 8, 11, 12].map((c, i) => [`Chord ${i + 1}`, c, 'voice', c - 1]), ['Lower 1', 0, 'voice', 2], ['Lower 2', 0, 'voice', 3],
  ...[13, 14, 15].map((c, i) => [`Voice ${i + 1}`, c, 'voice', c - 1]), ['Second voice', 16, 'voice', 15]].map(([title, rx, kind, place]) => ({ title, rx, kind, place, efx: place && [place < 12 ? 0x1c : place < 15 ? 0x19 : 0x1b, place], chip: place !== undefined }));
/** What a controller changes: name, group, address of its first value in GS 40 2x; [address, key, label, start, more]. The sound chip has 16 and 17 as the numbers of the two free controllers. */
export const ROUTES = [['mod', 'Modulation wheel', 0], ['bend', 'Pitch bend', 0x10], ['touch', 'Aftertouch', 0x20], ['cc16', 'Controller 16', 0x40], ['cc17', 'Controller 17', 0x50]];
const TARGETS = [[0, 'pitch', 'Pitch', 64, { min: 40, max: 88, ...more('semitones') }], [1, 'cutoff', 'Cutoff', 64, centre], [2, 'level', 'Level', 64, centre], [3, 'rate', 'Vibrato rate', 64, centre], [4, 'vibrato', 'Vibrato depth', 0, {}], [5, 'wah', 'Cutoff vibrato', 0, {}], [6, 'tremolo', 'Tremolo depth', 0, {}]];
/** The pitch of the bend is the setting Bend range; only the modulation wheel has the rate, and the unit takes no other address. */
const targetsOf = (route) => TARGETS.filter(([a]) => (a !== 0 || route !== 'bend') && (a !== 3 || route === 'mod'));
const banksFor = (BANKS, kind) => BANKS.map((b, k) => ({ ...b, k })).filter((b) => b.takes.includes(kind[0])).map((b) => [b.k, b.label]);
const FIRST = { voice: 0, drum: DRUMS, right: PRESETS };

function partsPage(parts, BANKS) {
  const P = new Page(); P.parts = parts;
  parts.forEach((part, i) => {
    const section = `p${i}`, { kind } = part, one = (wire, key, label, group, start, x = {}) => P.add(P.wire(`${i}:${wire}`), `${section}.${key}`, label, group, start, { section, part: i, ...x });
    if (part.rx !== undefined) { one('channel', 'channel', 'Channel', G.play, part.rx, { options: CHANNELS, help: 'As the unit has it: MENU, MIDI, ARRANGER KEYBOARD. This box does not change the unit.' }); P.byKey.get(`${i}:channel`).local = true; }
    if (kind !== 'left') {
      const w = P.wire(`${i}:sound`), at = P.size, first = FIRST[kind], add = (key, label, start, x) => P.add(w, `${section}.${key}`, label, G.play, start, { section, part: i, ...x });
      add('bank', 'Bank', first, { options: banksFor(BANKS, kind), relayout: true, get: (d) => d[at], set: (d, v) => { if (d[at] !== v) { d[at] = v; d[at + 1] = BANKS[v].sounds[0][0]; } } });
      add('sound', 'Sound', BANKS[first].sounds[0][0], { options: BANKS[first].sounds, noRandom: true, dynamic: (d) => ({ options: BANKS[d[at]]?.sounds.length ? BANKS[d[at]].sounds : BANKS[first].sounds }) });
    }
    one('cc7', 'volume', 'Volume', G.play, 100); one('cc10', 'pan', 'Pan', G.play, 64, panText); one('cc11', 'expression', 'Expression', G.play, 127);
    one('mode', 'mono', 'Mode', G.play, 0, { options: [[0, 'Poly'], [1, 'Mono']] });
    one('cc91', 'reverb', 'Reverb', G.send, 40); one('cc93', 'chorus', 'Chorus', G.send, 0);
    if (parts === GM) { one('x26', 'efx', 'EFX 2', G.send, 0, { options: ONOFF }); one('x51', 'voicetron', 'Voicetron', G.send, 0, { options: [[0, 'Off'], [1, 'On']], help: 'The notes of this part drive the Voicetron.' }); }
    if (part.efx) one('efx', 'efx', part.efx[0] === 0x19 ? 'EFX 1' : 'EFX 2', G.send, 0, { options: ONOFF });
    one('cc65', 'porta', 'Portamento', G.pitch, 0, { options: ONOFF }); one('cc5', 'portatime', 'Portamento time', G.pitch, 0);
    if (!part.chip) return;
    one('rpn2', 'coarse', 'Coarse tuning', G.pitch, 64, { min: 40, max: 88, ...more('semitones') }); one('rpn1', 'fine', 'Fine tuning', G.pitch, 64, cents); one('rpn0', 'range', 'Bend range', G.pitch, 2, { max: 24, format: (v) => `${v} semitones` });
    for (const [n, key, label] of [[0x20, 'cutoff', 'Cutoff'], [0x21, 'resonance', 'Resonance'], [0x63, 'attack', 'Attack'], [0x64, 'decay', 'Decay'], [0x6b, 'sustain', 'Sustain'], [0x66, 'release', 'Release'], [8, 'vib.rate', 'Vibrato rate'], [9, 'vib.depth', 'Vibrato depth'], [10, 'vib.delay', 'Vibrato delay']]) one(`nrpn${n}`, key, label, G.filter, 64, centre);
    one('v26', 'velocity', 'Velocity depth', G.play, 64); one('v27', 'velocity.offset', 'Velocity offset', G.play, 64, centre);
    for (const [route, group, base] of ROUTES) for (const [a, key, label, start, x] of targetsOf(route)) one(`r${base + a}`, `${route}.${key}`, label, group, route === 'mod' && a === 4 ? 10 : start, x);
  });
  P.at = (i, key) => P.params.find((p) => p.key === `p${i}.${key}`)?.offset; P.info = INFO;
  P.channels = parts === GM ? () => GM.map((_, i) => i + 1) : (d) => parts.map((_, i) => d[P.at(i, 'channel')]);
  return P;
}

// ---------------------------------------------------------------- pages without parts
const plainPage = () => {
  const P = new Page(), at = P.at = {};
  P.one = (wire, key, label, group, start, x = {}) => { const { once, ...rest } = x, w = P.wire(wire, once ? { once } : {}), p = P.add(w, key, label, group, start, rest); at[key] = p.offset; return p; };
  return P;
};
/** The unit reads 127 as "the other way round" for its own switches, so On is 1. */
const SWITCH = [[0, 'Off'], [1, 'On']], once = { once: true }, presets = (n, from = 1, names = []) => ({ once: true, options: upTo(n, from).map((v) => [v, v ? names[v - 1] ?? `Preset ${v}` : 'Off']) });
const row = (name, n, from = 1) => upTo(n, from).map((i) => `${name} ${i}`), PRESETS_EFX = [...row('Chorus', 3), ...row('Phaser', 6), ...row('Flanger', 2), ...row('Tremolo', 2), ...row('Delay', 6), 'Delay 1 tap', 'Delay 2 tap', ...row('Distortion', 4), ...row('Overdrive', 4), 'Gtr lead and delay', 'Gtr dry lead', 'Gtr mod and delay', 'Gtr UK lead', 'Gtr crunch lead', 'Gtr wah and delay', 'Gtr heavy metal', 'Gtr clean delay', 'Gtr whole lead', 'Gtr flange mod', 'Gtr wah clean', 'Key chorus piano', 'Key stereo tremolo', 'Key RDX phaser', 'Key flange pad', 'Key organ over', 'Key warm tines', 'Key tonewheel', 'EQ middle high', 'EQ drum fx', 'EQ low boost', 'EQ drum fuzz', 'Heavy chorus', 'Phaser on delay', ...row('User', 10)];
/** Presets of the blocks of an EFX. */
const BLOCK_PRESETS = { comp: [...row('Compressor', 5), ...row('Limiter', 3), ...row('Compressor', 8, 9)], wah: ['Mono wah 1', 'Stereo wah 1', 'Mono wah 2', 'Stereo wah 2'], dist: [...row('Distortion', 4), ...row('Overdrive', 4)], amp: ['Clean', 'UK Combo', 'Metal', 'Acoustic', 'Crunch', 'Lead', 'Lo-Gain', 'Dyna-Amp', 'High-Drive'],
  eq: ['Rock', 'Dark', 'Flat', 'Pop', 'Stack', 'Mid', 'Acoustic', 'Soft'], cho: [...row('Chorus', 4), ...row('Flanger', 2), ...row('Phaser', 6), ...row('Tremolo', 2), 'Rotary'], delay: [...row('Delay', 6), 'Delay 1 tap', 'Delay 2 tap'], filter: row('Filter', 8) };
const GUITARS = ['Clean', 'Chorus 1', 'Chorus 2', 'Phaser 1', 'Phaser 2', 'Tremolo 1', 'Tremolo 2', 'Overdrive 1', 'Overdrive 2', 'Distortion 1', 'Distortion 2', 'Distortion 3', 'Wah distortion', 'Wah clean', 'Short delay', 'Fuzz'];
const named = (names, off = true) => ({ options: [...(off ? [[0, 'Off']] : []), ...list(names, off ? 1 : 0)] });
const hz = (low, span) => ({ format: (v) => { const f = Math.round(low + span * v / 127); return f < 1000 ? `${f} Hz` : `${(f / 1000).toFixed(1)} kHz`; }, parse: (t) => { const f = parseFloat(t) * (/k/i.test(t) ? 1000 : 1); return Number.isFinite(f) ? Math.max(0, Math.min(127, Math.round((f - low) * 127 / span))) : null; } });
const dB = { max: 24, format: (v) => `${v > 12 ? '+' : ''}${v - 12} dB`, parse: (t) => { const v = parseFloat(String(t).replace(/[−–]/g, '-')); return Number.isFinite(v) ? Math.round(v) + 12 : null; } };
const BANDS = ['Low', 'Low mid', 'High mid', 'High'], MICRO_HZ = [hz(80, 1920), hz(60, 2940), hz(60, 10240), hz(500, 14500)];

export const E = { rev: 'Reverb', cho: 'Chorus', eq: 'Global EQ', out: 'Outputs', chan: 'Channel levels', lines: 'Audio lines', key: 'Keyboard' };
function effectsPage() {
  const P = plainPage(), { one } = P;
  one('s41', 'rev.on', 'Reverb', E.rev, 1, { options: SWITCH }); one('s0', 'rev.preset', 'Preset', E.rev, 1, presets(17, 0, ['Delay', 'Church', 'GM', 'Room', 'Plate', 'Hall', 'Slap delay', 'Pan delay'])); one('g48', 'rev.macro', 'Type', E.rev, 4, { ...once, options: list(['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'Panning delay']) });
  one('s2', 'rev.level', 'Level', E.rev, 64); one('g49', 'rev.character', 'Character', E.rev, 4, { max: 7 }); one('g50', 'rev.filter', 'Pre filter', E.rev, 0, { max: 7 }); one('g52', 'rev.time', 'Time', E.rev, 64); one('g53', 'rev.feedback', 'Delay feedback', E.rev, 0); one('g55', 'rev.predelay', 'Pre delay', E.rev, 0);
  one('s42', 'cho.on', 'Chorus', E.cho, 1, { options: SWITCH }); one('s1', 'cho.preset', 'Preset', E.cho, 1, presets(17, 0, ['GM', 'Chorus 1', 'Flanger 1', 'Chorus 2', 'Tremolo', 'Chorus 3', 'Flanger 2', 'Phaser'])); one('g56', 'cho.macro', 'Type', E.cho, 2, { ...once, options: list(['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback chorus', 'Flanger', 'Short delay', 'Feedback delay']) });
  one('s3', 'cho.level', 'Level', E.cho, 64); [['g57', 'filter', 'Pre filter', 0, 7], ['g59', 'feedback', 'Feedback', 8], ['g60', 'delay', 'Delay', 80], ['g61', 'rate', 'Rate', 3], ['g62', 'depth', 'Depth', 19], ['g63', 'torev', 'To reverb', 0]].forEach(([w, k, l, s, max = 127]) => one(w, `cho.${k}`, l, E.cho, s, { max }));
  one('s43', 'eq.on', 'Global EQ', E.eq, 0, { options: SWITCH }); one('s4', 'eq.preset', 'Preset', E.eq, 1, presets(16, 1, ['Factory', 'Flat', 'Loudness', 'Bright', 'Jazz club', 'Warm', 'Pop', 'Boost']));
  BANDS.forEach((b, i) => one(`n55.${8 + i}`, `eq.gain${i}`, `${b} gain`, E.eq, 64)); BANDS.forEach((b, i) => one(`n55.${12 + i}`, `eq.freq${i}`, `${b} frequency`, E.eq, 64, i === 0 ? hz(20, 780) : i === 3 ? hz(1000, 4800) : {})); one('n55.1', 'eq.q1', 'Low mid width', E.eq, 64); one('n55.2', 'eq.q2', 'High mid width', E.eq, 64);
  one('n55.7', 'volume', 'Master volume', E.out, 127); [['Main', 94], ['Aux', 95], ['Reverb to main', 88], ['Reverb to aux', 89], ['Chorus to main', 90], ['Chorus to aux', 91]].forEach(([l, n], i) => one(`n55.${n}`, `out${i}`, l, E.out, i === 3 || i === 5 ? 0 : 64));
  upTo(16).forEach((i) => one(`n56.${i}`, `mix${i}`, `Channel ${i + 1}`, E.chan, 127));
  [1, 2].forEach((line, a) => ['Left', 'Right'].forEach((side, b) => ['main left', 'main right', 'aux left', 'aux right'].forEach((to, c) => one(`n57.${16 + 8 * a + 4 * b + c}`, `line${line}.${b}${c}`, `${line} ${side} to ${to}`, E.lines, 64, once))));
  one('z7', 'transpose', 'Transpose', E.key, 64, { min: 40, max: 88, ...more('semitones') }); one('z3', 'split', 'Split point', E.key, 60, { note: true, format: noteName });
  P.info = { [E.rev]: { note: 'A preset or type sets the other values in the unit. This page does not show them.' }, [E.chan]: { note: 'The mixer of the sound chip, not the volume of the parts.' }, [E.lines]: { note: 'The two stereo lines of the audio players in the mixer of the sound chip. The unit sets them from the volume of its players. Start values and Send to unit leave them as they are.' } };
  return P;
}

// ---------------------------------------------------------------- EFX 1, EFX 2 and the HQ distortion: NRPN on channel 1 of the GM input
const COMPRESSORS = ['Compressor 1', 'Compressor 2', 'Compressor 3', 'Compressor 4', 'Compressor 5', 'Limiter 1', 'Limiter 2', 'Limiter 3'], AMPS = ['JC Clean', 'Acoustic', 'Black Panel', 'British Combo', 'Tweed', 'Stack Classic', 'Metal', 'R-Fier', 'Dyna-Amp', 'Crunch', 'VO Drive', 'BG Lead', 'MS High Gain'];
const CHORUSES = ['Light 1', 'Light 2', 'Medium', 'Medium 2', 'Deep 1', 'Deep 2', 'Fast 1', 'Fast 2', 'Resonant', 'Long time', 'Flanger light', 'Flanger medium', 'Flanger slow deep', 'Flanger deep', 'Phaser light', 'Phaser medium', 'Phaser slow deep', 'Phaser fast', 'Tremolo slow', 'Tremolo medium 1', 'Tremolo medium 2', 'Tremolo fast', 'Rotary slow'];
const HQ = ['Soft drive', 'Warm drive', 'Tube', 'Tube overdrive', 'Overdrive', 'Crunch', 'Distortion', 'Bright distortion', 'Light saturation', 'Saturation', 'Saturation output stage', 'Light fuzz', 'Fuzz', 'Fuzzy distortion', 'Cross over distortion', 'Muffled tube', 'Valve distortion', 'Light clip', 'Damped saturation', 'Hard rock', 'Dirty peaky', 'Mellow fuzz', 'Heavy saturation'];
/** The blocks of an EFX (the unit reads the presets 10 and 14 of EFX 1 as other messages, so those two are not here): key, name, code of the switch, code of the preset of EFX 1 and how many there are, NRPN of the type and its names, settings [NRPN, key, label, more]. */
export const BLOCKS = [
  ['comp', 'Compressor', 51, 13, 16, 0x40, COMPRESSORS, [[0x42, 'attack', 'Attack'], [0x43, 'release', 'Release'], [0x44, 'threshold', 'Threshold'], [0x45, 'ratio', 'Ratio'], [0x46, 'boost', 'Boost'], [0x47, 'knee', 'Knee']]],
  ['wah', 'Wah', 48, 11, 10, 0x50, ['Auto 1', 'Auto 2', 'Auto 3', 'Wah 1', 'Wah 2'], [[0x51, 'filter', 'Filter type', { options: list(['1', '2']) }], [0x52, 'freq', 'Frequency', { help: 'The position of the pedal.' }], [0x53, 'reso', 'Resonance'], [0x54, 'sens', 'Sensitivity']]],
  ['dist', 'Distortion', 46, 9, 26, 0x60, ['Tube low 1', 'Tube low 2', 'Tube medium', 'Tube medium 2', 'Tube high 1', 'Tube high 2', 'Smooth overdrive', 'Distortion', 'Crunch', 'Fuzz', 'Grunge', 'Metal', 'Mess'], [[0x62, 'pre', 'Pre gain'], [0x63, 'curve', 'Curve'], [0x67, 'drive', 'Drive'], [0x64, 'lpf', 'Low pass'], [0x65, 'lpr', 'Low pass resonance'], [0x68, 'rc', 'RC low pass'], [0x66, 'post', 'Post gain']]],
  ['amp', 'Amp', 53, 16, 16, 0x20, AMPS, []],
  ['eq', 'Equalizer', 52, 14, 28, 0x70, AMPS, [...BANDS.map((b, i) => [0x72 + i, `gain${i}`, `${b} gain`]), ...BANDS.map((b, i) => [0x76 + i, `freq${i}`, `${b} frequency`]), [0x7a, 'q1', 'Low mid width'], [0x7b, 'q2', 'High mid width']]],
  ['cho', 'Chorus', 47, 10, 48, 0x30, CHORUSES, [[0x31, 'level', 'Level'], [0x32, 'delay', 'Delay'], [0x33, 'feedback', 'Feedback'], [0x36, 'rate', 'Rate'], [0x37, 'depth', 'Depth'], [0x34, 'high', 'High pass'], [0x35, 'damp', 'Damp'], [0x38, 'shape', 'Tremolo shape'], [0x39, 'rotary', 'Rotary', { options: [[0, 'Slow'], [127, 'Fast']] }]]],
  ['delay', 'Delay', 49, 12, 16, 0x58, ['Mono', 'Mono 2', 'Stereo', 'Stereo 2'], [[0x5a, 'stereo', 'Mode', { options: [[0, 'Mono'], [1, 'Stereo']] }], [0x5c, 'level', 'Level'], [0x5d, 'time', 'Time'], [0x5e, 'feedback', 'Feedback'], [0x5b, 'low', 'Low pass'], [0x5f, 'damp', 'Damp']]],
];
export const efxGroup = (k, name) => `EFX ${k + 1}${name ? ` ${name.toLowerCase()}` : ''}`, HQ_GROUP = 'HQ distortion', HQ_TONE = 'HQ distortion filters';
function efxPage() {
  const P = plainPage(); P.info = {};
  for (const k of [0, 1]) {
    const section = `efx${k + 1}`, one = (wire, key, label, group, start, x = {}) => P.one(wire, `${section}.${key}`, label, group, start, { section, ...x }), n = (no, ...a) => one(`n${0x3a + k}.${no}`, ...a), main = efxGroup(k);
    one(`s${44 + k}`, 'on', `EFX ${k + 1}`, main, 0, { options: SWITCH }); one(`s${5 + k}`, 'preset', 'Preset', main, 1, presets(64, 1, PRESETS_EFX)); n(0x21, 'gain', 'Input gain', main, 64); n(0x22, 'locut', 'Low cut', main, 0); n(0x23, 'hicut', 'High cut', main, 127); n(0x2b, 'pan', 'Pan', main, 64, panText); n(0x2c, 'aux', 'Main and aux', main, 0, { help: 'The balance between the main and the second output.' }); n(0x2d, 'rev', 'To reverb', main, 0); n(0x2e, 'cho', 'To chorus', main, 0);
    P.info[main] = { note: 'A preset or type sets other values in the unit. This page does not show them.' };
    one(`s50.${k}`, 'filter.on', 'Filter', main, 0, { options: SWITCH }); one(`s${15 + 8 * k}`, 'filter', 'Filter preset', main, 1, presets(15, 1, BLOCK_PRESETS.filter));
    for (const [b, name, sw, code, count, type, names, more] of BLOCKS) {
      const group = efxGroup(k, name); one(`s${sw}.${k}`, `${b}.on`, name, group, 0, { options: SWITCH }); if (k || (code !== 10 && code !== 14)) one(`s${code + 8 * k}`, `${b}.preset`, 'Preset', group, 1, presets(count, 1, BLOCK_PRESETS[b])); n(type, `${b}.type`, 'Type', group, 0, { ...once, ...named(names) });
      for (const [no, key, label, x = {}] of more) n(no, `${b}.${key}`, label, group, x.options ? 0 : 64, x);
    }
  }
  const one = (no, key, label, group, start, x = {}) => P.one(`n61.${no}`, `hq.${key}`, label, group, start, { section: 'hq', ...x });
  one(0, 'on', 'HQ distortion', HQ_GROUP, 0, { options: ONOFF }); one(0x15, 'algorithm', 'Filter type', HQ_GROUP, 0, { options: list(HQ) }); one(0x16, 'filterdrive', 'Filter drive', HQ_GROUP, 127); one(0x7f, 'linein', 'Line in', HQ_GROUP, 0, { options: ONOFF, help: 'The line input goes through the HQ distortion.' }); one(2, 'booster', 'Booster', HQ_GROUP, 0, { max: 3 }); one(3, 'full', 'Full boost', HQ_GROUP, 0); one(4, 'drive', 'Drive', HQ_GROUP, 64); one(5, 'tone', 'Tone', HQ_GROUP, 64); one(6, 'level', 'Output level', HQ_GROUP, 64); one(1, 'noise', 'Noise reduction', HQ_GROUP, 0, { max: 4 });
  one(0x10, 'hpf', 'High pass', HQ_TONE, 0); one(0x11, 'hpm', 'High pass mode', HQ_TONE, 0, { options: list(['1', '2', '3']) }); one(0x12, 'bias', 'Bias', HQ_TONE, 64); one(0x13, 'lpf', 'Low pass', HQ_TONE, 127); one(0x14, 'lpm', 'Low pass mode', HQ_TONE, 0, { options: list(['1', '2', '3', '4', '5', '6', '7', '8']) });
  return P;
}

// ---------------------------------------------------------------- microphone and Voicetron: NRPN on the channel of the part Micro of the keyboard input
const users = (n) => upTo(n, 1).map((i) => `User ${i}`);
export const X = { main: 'Microphone', guitar: 'Guitar and talk', eq: 'Micro EQ', gate: 'Noise gate', comp: 'Micro compressor', echo: 'Echo', pitch: 'Pitch shift' };
const channelBox = (P, group, x = {}) => { P.one('channel', 'channel', 'Channel', group, 4, { options: CHANNELS.slice(1), help: 'The channel of the part Micro on the unit: MENU, MIDI, ARRANGER KEYBOARD.', ...x }); P.byKey.get('channel').local = true; };
function microPage() {
  const P = plainPage(), { one } = P, n = (no, ...a) => one(`n112.${no}`, ...a);
  channelBox(P, X.main); one('s29', 'on', 'Micro 1', X.main, 1, { options: SWITCH }); one('s31', 'on2', 'Micro 2', X.main, 0, { options: SWITCH });
  one('s54', 'preset', 'Preset', X.main, 0, { ...once, options: list(['Standard', 'Mellow', 'Small', 'Large', 'Gated', 'Live', 'Solo echo', 'Special EFX1', 'EFX2', 'Double voice', ...users(10)]) }); one('c7', 'volume', 'Volume', X.main, 100); one('c91', 'reverb', 'Reverb', X.main, 40); one('c94', 'echo', 'Echo', X.main, 0);
  one('s33', 'talk', 'Talk', X.guitar, 0, { options: SWITCH }); one('s32', 'guitar', 'Guitar', X.guitar, 0, { options: SWITCH }); one('s56', 'setup', 'Guitar setup', X.guitar, 0, { ...once, options: list(GUITARS) });
  one('s35', 'eq.on', 'EQ', X.eq, 0, { options: SWITCH }); n(0x6b, 'eq.preset', 'Preset', X.eq, 0, { ...once, ...named(['Standard', 'Flat', 'Hi-fi', 'Studio', ...users(4)]) }); BANDS.forEach((b, i) => n(0x61 + i, `eq.gain${i}`, `${b} gain`, X.eq, 12, dB)); BANDS.forEach((b, i) => n(0x65 + i, `eq.freq${i}`, `${b} frequency`, X.eq, 64, MICRO_HZ[i]));
  one('s34', 'gate.on', 'Noise gate', X.gate, 0, { options: SWITCH }); n(0x23, 'gate.preset', 'Preset', X.gate, 0, { ...once, ...named(['Soft', 'Medium 1', 'Medium 2', 'Hard']) }); n(0x20, 'gate.level', 'Threshold', X.gate, 0); n(0x22, 'gate.filter', 'Input filter', X.gate, 0);
  one('s36', 'comp.on', 'Compressor', X.comp, 0, { options: SWITCH }); n(0x40, 'comp.preset', 'Preset', X.comp, 0, { ...once, ...named(['Compressor -15 dB', 'Compressor -18 dB', 'Compressor -21 dB', 'Compressor -24 dB', 'Limiter -6 dB', 'Limiter -18 dB']) }); n(0x42, 'comp.attack', 'Attack', X.comp, 64); n(0x43, 'comp.release', 'Release', X.comp, 64); n(0x44, 'comp.threshold', 'Threshold', X.comp, 64);
  one('s37', 'echo.on', 'Echo', X.echo, 0, { options: SWITCH }); n(0x30, 'echo.preset', 'Preset', X.echo, 0, { ...once, ...named(['Mono', 'Stereo', 'Triplet', 'Multitap', 'Reflection', 'Stage', 'Ping-pong', 'Echo tap']) }); n(0x28, 'echo.level', 'Level', X.echo, 64); n(0x29, 'echo.time', 'Time', X.echo, 64); n(0x2a, 'echo.feedback', 'Feedback', X.echo, 32); upTo(4, 1).forEach((i) => n(0x30 + i, `echo.value${i}`, `Value ${i}`, X.echo, 0, { once: true, help: 'The unit keeps this value with the echo preset and sends it to its effects processor. Its screens have no name for it.' }));
  one('s38', 'pitch.on', 'Pitch shift', X.pitch, 0, { options: SWITCH }); n(0x3a, 'pitch.preset', 'Preset', X.pitch, 0, { ...once, ...named(['Male', 'Female', 'Robot', 'Duck', 'Bear', 'Mouse', 'Dark', 'Cartoon', 'Double choir']) }); n(0x3b, 'pitch.mix', 'Mix', X.pitch, 64); n(0x3c, 'pitch.octave', 'Pitch', X.pitch, 64, { help: '0 is one octave down, 64 the original pitch, 127 one octave up.' }); n(0x3d, 'pitch.freq', 'Filter frequency', X.pitch, 127); n(0x3e, 'pitch.reso', 'Filter resonance', X.pitch, 0);
  P.info = { [X.main]: { note: 'A preset sets the other values in the unit. This page does not show them.' } };
  return P;
}
export const V = { main: 'Voicetron', eq: 'Voicetron EQ' }, voiceGroup = (i) => `Voice ${i + 1}`;
const VOICE = [['volume', 'Volume', 6, 100, {}], ['pan', 'Pan', 1, 64, panText], ['formant', 'Formant', 0x0b, 64, {}], ['detune', 'Detune', 0x15, 64, {}], ['style', 'Vibrato style', 0x1a, 6, { options: upTo(10).map((v) => [v, String(v)]) }], ['depth', 'Vibrato depth', 0x1f, 0, {}], ['porta', 'Portamento', 0x33, 0, { options: ONOFF }], ['time', 'Portamento time', 0x38, 32, {}]];
function voicetronPage() {
  const P = plainPage(), { one } = P;
  channelBox(P, V.main); one('s30', 'on', 'Voicetron', V.main, 0, { options: SWITCH });
  one('s55', 'preset', 'Preset', V.main, 0, { ...once, options: list(['Right manual', 'Left manual', 'Unison', 'MIDI mode', 'Duet', 'Trio', 'Chained close', 'Chained open', '2nd down', '2nd up', ...users(10), 'Autotune soft', 'Autotune hard', 'Autotune vibrato', 'Pitch correction 1', 'Pitch correction 2', 'Harmony natural', 'Harmonic', 'Melodic']) });
  one('n96.1', 'mode', 'Mode', V.main, 0, { ...once, options: list(['1', '2', '3', '4']) });
  for (const i of upTo(3)) for (const [k, label, first, start, x] of VOICE) one(`n99.${first + i}`, `v${i}.${k}`, label, voiceGroup(i), start, x);
  one('s40', 'eq.on', 'EQ', V.eq, 0, { options: SWITCH }); one('n96.107', 'eq.preset', 'Preset', V.eq, 0, { ...once, ...named(['Standard', 'Flat', 'Hi-fi', 'Studio', ...users(4)]) }); BANDS.forEach((b, i) => one(`n96.${0x71 + i}`, `eq.gain${i}`, `${b} gain`, V.eq, 12, dB)); BANDS.forEach((b, i) => one(`n96.${0x75 + i}`, `eq.freq${i}`, `${b} frequency`, V.eq, 64, MICRO_HZ[i]));
  P.info = { [V.main]: { note: 'A preset sets the other values in the unit. This page does not show them.' } };
  return P;
}

// ---------------------------------------------------------------- the notes of a drum part of the GM input
export const DRUM = [['coarse', 'Pitch', 0x18, 64, more('semitones')], ['fine', 'Fine', 0x19, 64, centre], ['level', 'Level', 0x1a, 127, {}], ['pan', 'Pan', 0x1c, 64, panText], ['reverb', 'Reverb', 0x1d, 64, {}], ['chorus', 'Chorus', 0x1e, 0, {}]];
export const octaves = upTo(11), drumSection = (o) => `o${o}`, drumGroup = (o) => `Notes ${12 * o}-${Math.min(127, 12 * o + 11)}`;
const notesOf = (o) => upTo(12, 12 * o).filter((n) => n < 128);
function drumsPage() {
  const P = plainPage(); channelBox(P, 'Drum part', { section: 'set', help: 'A GM part with drums or grooves. Part 10 has drums.' }); P.start[P.at.channel] = 10;
  for (const o of octaves) for (const n of notesOf(o)) for (const [key, label, msb, start, x] of DRUM) P.one(`n${msb}.${n}`, `n${n}.${key}`, label, drumGroup(o), start, { section: drumSection(o), ...x });
  P.rows = (o) => notesOf(o).map((n) => ({ label: `${n} ${noteName(n)}`, keys: DRUM.map(([k]) => `n${n}.${k}`) }));
  return P;
}
const SHARED = { effects: effectsPage(), efx: efxPage(), micro: microPage(), voicetron: voicetronPage(), drums: drumsPage() };
const made = new Map();
/** The banks and pages of a unit: the names of its sounds are its own, the rest is the same for all. */
export function setOf(unit) {
  if (!made.has(unit)) { const BANKS = banksOf(unit); made.set(unit, { BANKS, PAGES: { gm: partsPage(GM, BANKS), keyboard: partsPage(KEYBOARD, BANKS), ...SHARED } }); }
  return made.get(unit);
}
