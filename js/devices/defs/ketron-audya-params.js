// Ketron Audya: its settings and the message of each. From its manual (pages 184 to 200), checked and corrected in its OS 5.4C, which ran
// in an emulator (docs/devices/ketron-audya.md). The unit does not send its settings: a page's data is an image of our own.
import { centre, cents, list, more, NOTES, noteName, ONOFF, Page, panText, sign, take, upTo, valuesOf } from './ketron-common.js';
import { BANKS, DRUMS } from './ketron-audya-data.js';

export { noteName, take, upTo, valuesOf };
export const VOICETRON = BANKS.length, CHANNELS = [[0, 'Off'], ...upTo(16, 1).map((c) => [c, String(c)])];
export const G = { play: 'Sound', send: 'Effect sends', pitch: 'Pitch', filter: 'Filter and envelope', lfo: 'LFOs', fm: 'FM amplitude' };
const INFO = { [G.filter]: { note: 'Changes of the sound\'s own values: 0 leaves them.', envelope: false }, [G.lfo]: { note: 'Changes of the sound\'s own values.' }, [G.fm]: { note: 'For FM sounds.' } };

// ---------------------------------------------------------------- the parts of both inputs
/** What each part keeps besides volume, pan and sends, as its OS showed: w wah, m mode, c tuning, s portamento switch, t portamento time, f filter, envelope, LFO and FM. */
const FULL = 'wmcstf', TAKES = [[[0, 2, 3, 4], FULL], [[0x0c, 0x0d, 0x0e, 1], 'wmctf'], [[0x17, 9, 8, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x15, 0x16, 0x1d, 0x1e], 'wst']];
/** Keyboard parts by the number that the unit uses: name, channels at the start (send, receive), what the part takes. */
export const KEYBOARD = [
  [0x12, 'Right', 0, 1, 'right'], [0x11, 'Left', 0, 2, 'left'], [0x17, 'Bass', 5, 3], [0x09, 'Drum 1', 10, 10, 'drum'], [0x08, 'Drum 2', 9, 0, 'drum'], ...upTo(5).map((i) => [0x18 + i, `Chord ${i + 1}`, [6, 7, 8, 11, 12][i], 0]),
  [0x15, 'Lower 1', 3, 0], [0x16, 'Lower 2', 4, 0], ...upTo(3).map((i) => [0x0c + i, `Voice ${i + 1}`, 13 + i, 0]), [1, 'Second voice 1', 2, 0], [2, 'Second voice 2', 0, 0], [0x0f, 'Drawbar', 1, 0], [0, 'GM and RAM voices', 0, 0],
  [3, 'Percussion', 0, 0], [4, 'Click', 0, 0], [0x1d, 'Live chord L', 0, 0], [0x1e, 'Live chord R', 0, 0], [0x10, 'Global', 0, 0, 'channels'], [0x13, 'Registration', 16, 16, 'channels'], [0x14, 'Voicetron', 0, 0, 'channels'],
].map(([id, title, tx, rx, kind = 'sound']) => ({ id, title, tx, rx, kind, takes: TAKES.find(([ids]) => ids.includes(id))?.[1] ?? '' }));
export const GM = upTo(16).map((i) => ({ id: i, title: `Part ${i + 1}`, tx: i + 1, rx: i + 1, kind: i === 9 ? 'drum' : 'gm', takes: i === 9 ? 'cst' : FULL }));
const soundsOf = (k) => (k === VOICETRON ? [[0, '-']] : BANKS[k]?.sounds ?? BANKS[0].sounds);
/** The banks that a part takes: places in BANKS, and VOICETRON for a GM part. */
export const banksFor = (kind) => [...BANKS.map((b, k) => ({ ...b, k })).filter((b) => (kind === 'drum' ? b.kind !== 'voice' : kind === 'right' ? b.kind === 'voice' : kind === 'gm' ? b.all : b.all && b.kind === 'voice')).map((b) => [b.k, b.label]), ...(kind === 'gm' ? [[VOICETRON, 'Voicetron']] : [])];

function partsPage(parts) {
  const P = new Page(); P.parts = parts; P.banks = [];
  parts.forEach((part, i) => {
    const section = `p${i}`, base = P.size, { kind } = part;
    const add = (w, key, label, group, start, x = {}) => P.add(w, `${section}.${key}`, label, group, start, { section, part: i, ...x });
    const one = (wire, key, label, group, start, x = {}) => add(P.wire(`${i}:${wire}`), key, label, group, start, x);
    one('rx', 'rx', 'Receive', G.play, part.rx, { options: CHANNELS }); one('tx', 'tx', 'Send', G.play, part.tx, { options: CHANNELS });
    if (kind === 'channels') return;
    if (kind !== 'left') {
      const w = P.wire(`${i}:sound`), first = kind === 'drum' ? DRUMS : 0, at = base + 2;
      add(w, 'bank', 'Bank', G.play, first, { options: banksFor(kind), relayout: true, get: (d) => d[at], set: (d, v) => { if (d[at] === v) return; if (v === VOICETRON) for (const o of P.banks) if (d[o] === v) d[o] = 0; d[at] = v; d[at + 1] = 0; } }); // (the unit has one Voicetron part)
      P.banks.push(at);
      add(w, 'sound', 'Sound', G.play, 0, { options: BANKS[first].sounds, noRandom: true, dynamic: (d) => { if (d[at] === VOICETRON) return { hidden: true }; const l = soundsOf(d[at]), v = d[at + 1]; return { options: l.some(([x]) => x === v) ? l : [...l, [v, `${String(v + 1).padStart(3, '0')} (no name known)`]] }; } });
    }
    one('cc7', 'volume', 'Volume', G.play, 100);
    if (kind !== 'left' && kind !== 'right') one('cc10', 'pan', 'Pan', G.play, 64, panText);
    if (kind !== 'left') one('cc11', 'expression', 'Expression', G.play, 127);
    one('cc91', 'reverb', 'Reverb send', G.send, 40); one('cc93', 'effect', 'Effect send', G.send, 0);
    if (kind === 'left' || kind === 'right') return;
    const has = (c) => part.takes.includes(c);
    if (has('m')) one('mode', 'mono', 'Mode', G.play, 0, { options: [[0, 'Poly'], [1, 'Mono']] });
    if (has('w')) { one('cc84', 'wah', 'Wah', G.send, 0, { options: ONOFF }); one('cc85', 'wahamount', 'Wah amount', G.send, 64, { help: 'The unit takes it while Wah is on.' }); }
    if (parts === GM) one('x26', 'shift', 'Key shift', G.pitch, 64, { min: 28, max: 100, ...more('semitones') });
    if (has('c')) { one('rpn2', 'coarse', 'Coarse tuning', G.pitch, 64, { min: 40, max: 88, ...more('semitones') }); one('rpn1', 'fine', 'Fine tuning', G.pitch, 64, cents); one('rpn0', 'range', 'Bend range', G.pitch, 2, { max: 24, format: (v) => `${v} semitones` }); }
    if (has('s')) one('cc65', 'porta', 'Portamento', G.pitch, 0, { options: ONOFF });
    if (has('t')) one('cc5', 'portatime', 'Portamento time', G.pitch, 0);
    if (!has('f')) return;
    const nrpn = (n, key, label, group) => one(`nrpn${n}`, key, label, group, 64, centre);
    nrpn(0x120, 'cutoff', 'Cutoff', G.filter); nrpn(0x121, 'resonance', 'Resonance', G.filter); nrpn(0x163, 'attack', 'Attack', G.filter); nrpn(0x164, 'decay', 'Decay', G.filter); nrpn(0x16b, 'sustain', 'Sustain', G.filter); nrpn(0x166, 'release', 'Release', G.filter);
    nrpn(0x108, 'lfo1.rate', 'LFO 1 rate', G.lfo); nrpn(0x109, 'lfo1.pitch', 'LFO 1 to pitch', G.lfo); nrpn(0x10a, 'lfo1.delay', 'LFO 1 delay', G.lfo);
    nrpn(0x110, 'lfo2.rate', 'LFO 2 rate', G.lfo); nrpn(0x111, 'lfo2.delay', 'LFO 2 delay', G.lfo); nrpn(0x112, 'lfo2.filter', 'LFO 2 to filter', G.lfo); nrpn(0x113, 'lfo2.level', 'LFO 2 to level', G.lfo);
    for (const k of upTo(4)) nrpn(0x130 + k, `fm${k + 1}`, `Operator ${k + 1}`, G.fm);
  });
  P.at = (i, key) => P.params.find((p) => p.key === `p${i}.${key}`)?.offset;
  P.rx = parts.map((_, i) => P.at(i, 'rx')); P.info = INFO;
  return P;
}

// ---------------------------------------------------------------- pages without parts: wires x<code> (F0 26 7B code 00 value), y<code> (.. code 03 value)
const plainPage = () => {
  const P = new Page(), at = P.at = {};
  P.one = (wire, key, label, group, start, x = {}) => { const { once, ...rest } = x, w = typeof wire === 'string' ? P.wire(wire, once ? { once } : {}) : wire, p = P.add(w, key, label, group, start, rest); at[key] = p.offset; return p; };
  return P;
};
const REVERBS = list(['Studio 1', 'Studio 2', 'Club 1', 'Club 2', 'Hall 1', 'Hall 2', 'Theatre 1', 'Theatre 2', 'Stage 1', 'Stage 2', 'Church 1', 'Church 2', 'Hangar', 'Galaxy', 'Space', 'User 1', 'User 2', 'User 3', 'User 4', 'User 5']);
const CHORUSES = list(['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Chorus 5', 'Chorus 6', 'Tremolo 1', 'Tremolo 2', 'Tremolo 3', 'Phaser 1', 'Phaser 2', 'Phaser 3', 'Flanger 1', 'Flanger 2', 'Flanger 3', 'User 1', 'User 2', 'User 3', 'User 4', 'User 5']);
const ECHOES = list(['Mono 1', 'Mono 2', 'Mono 3', 'Mono 4', 'Mono 5', 'Stereo 1', 'Stereo 2', 'Stereo 3', 'Stereo 4', 'Stereo 5', 'Triple 1', 'Triple 2', 'Triple 3', 'Triple 4', 'Triple 5', 'Mono user 1', 'Stereo user 1', 'Stereo user 2', 'Triple user 1', 'Triple user 2']);
const DISTORSIONS = list(['Overdrive 1', 'Overdrive 2', 'Overdrive 3', 'Tube 1', 'Tube 2', 'Distorsion 1', 'Distorsion 2', 'Distorsion 3', 'Hyper Dist.', 'Grunge', 'Fuzz', 'Hot British', 'Org. Over. 1', 'Org. Over. 2', 'Org. Over. 3', 'Over. user 1', 'Over. user 2', 'Dist. user 1', 'Dist. user 2', 'Dist. user 3']);
export const E = { right: 'Types for Right', left: 'Types for Left and GM', style: 'Style', rev: 'Reverb', cho: 'Chorus', echo: 'Echo', dist: 'Distorsion', eq: 'Equalizer' };
function effectsPage() {
  const P = plainPage(), one = (wire, key, label, group, start, x = {}) => P.one(wire, key, label, group, start, x);
  [['right', E.right, 0x10], ['left', E.left, 0x14]].forEach(([k, g, code]) => [['rev', 'Reverb', REVERBS], ['cho', 'Chorus', CHORUSES], ['echo', 'Echo', ECHOES], ['dist', 'Distorsion', DISTORSIONS]].forEach(([t, label, options], i) => one(`y${code + i}`, `${k}.${t}`, label, g, 0, { options })));
  one('x31', 'style.rev', 'Reverb', E.style, 0, { options: REVERBS }); one('x32', 'style.level', 'Reverb level', E.style, 16, { max: 16 });
  one('x2', 'rev.level', 'Level', E.rev, 16, { max: 16, help: 'The manual says 0 to 127, but the unit counts in 16 steps.' });
  [['x59', 'level', 'Level'], ['x116', 'delay', 'Delay'], ['x117', 'feed', 'Feedback'], ['x118', 'rate', 'Rate'], ['x119', 'depth', 'Depth']].forEach(([w, k, l]) => one(w, `cho.${k}`, l, E.cho, 64));
  [['x41', 'time', 'Time'], ['x42', 'volume', 'Volume'], ['x43', 'feed', 'Feedback'], ['x44', 'filter', 'Filter']].forEach(([w, k, l]) => one(w, `echo.${k}`, l, E.echo, 64));
  [['x34', 'level', 'Level'], ['x37', 'tone', 'Tone'], ['x38', 'reso', 'Resonance']].forEach(([w, k, l]) => one(w, `dist.${k}`, l, E.dist, 64));
  const five = list(['1', '2', '3', '4', '5']); one('y10', 'eq.on', 'Equalizer', E.eq, 0, { options: ONOFF }); one('y9', 'eq.type', 'Type', E.eq, 0, { options: five }); one('y12', 'eq.wave', 'Wave equalizer', E.eq, 0, { options: ONOFF }); one('y11', 'eq.wavetype', 'Wave type', E.eq, 0, { options: five });
  const here = { note: 'For Right on the keyboard input, for Left and GM on the GM input. A new type brings its own values.' };
  P.info = { [E.rev]: here, [E.cho]: here, [E.echo]: here, [E.dist]: here };
  return P;
}

export const M = { tune: 'Tuning and split', level: 'Levels', vel: 'Velocity', bars: 'Drawbars', scale: 'Arabic scale' };
/** Who takes the scale: the OS counts the GM parts from 1 here. */
const SCALE_FOR = [[0, 'Right'], [0x7e, 'Lower'], [0x7f, 'All'], ...upTo(16, 1).map((n) => [n, `GM part ${n}`])];
function masterPage() {
  const P = plainPage(), { one, at } = P;
  one('x7', 'transpose', 'Transpose', M.tune, 64, { min: 40, max: 88, ...more('semitones') }); one('y25', 'keyonly', 'Transpose only the keyboard', M.tune, 0, { options: ONOFF });
  one(P.wire('x12', { build: (d) => [d[at.tune] >> 4, d[at.tune] & 15], take: (d, [a, b]) => { d[at.tune] = Math.min(200, a << 4 | b); } }), 'tune', 'Master tune', M.tune, 100, { max: 200, format: (v) => `${sign(v - 100)} %`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.round(v) + 100 : null; } });
  one('x3', 'split', 'Split point', M.tune, 60, { min: 1, note: true, format: noteName });
  one('x56', 'gm', 'GM volume', M.level, 100); one('x29', 'midifile', 'MIDI file', M.level, 100); one('x28', 'left', 'Left', M.level, 100); one('y13', 'mute', 'Mute the lead', M.level, 0, { options: ONOFF, help: 'Takes the melody out of a song.' });
  one('x48', 'diskport', 'MIDI file plays', M.level, 0, { options: [[0, 'GM parts'], [1, 'Keyboard parts']], help: 'Which parts the unit\'s own player uses.' });
  one('x27', 'curve', 'Curve', M.vel, 0, { options: [...upTo(6).map((v) => [v, `Velocity ${v + 1}`]), ...upTo(4).map((v) => [v + 6, `Filter ${v + 1}`])] }); one('x22', 'fixed', 'Fixed velocity', M.vel, 100, { min: 1 });
  ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"].forEach((l, i) => one(`bar${i}`, `bar${i}`, l, M.bars, 0, { control: 'drawbar' })); one('bar9', 'bar9', 'Percussion', M.bars, 0); one('bar10', 'bar10', 'Click', M.bars, 0);
  one('y15', 'arabic', 'Arabic scale', M.scale, 0, { options: ONOFF }); const w = P.wire('scale'); one(w, 'scale.for', 'For', M.scale, 0x7f, { options: SCALE_FOR }); NOTES.forEach((n, i) => one(w, `scale${i}`, n, M.scale, 64, centre));
  P.info = { [M.scale]: { note: 'Each note against equal tuning. 0 leaves it.' }, [M.vel]: { note: 'The unit has one curve at a time.' } };
  return P;
}

export const X = { preset: 'Preset', one: 'Micro 1', two: 'Micro 2', fx: 'Effects' };
function microPage() {
  const P = plainPage(), { one } = P;
  one('y0', 'preset', 'Preset', X.preset, 0, { once: true, options: list(['Dry', 'Reverb Small', 'Reverb Medium', 'Reverb Large', 'Reverb Gated', 'Boost', 'Echo Reverb', 'Echo Reverb Tap', 'Correction', 'Bear', 'Girl', 'Baby', 'Vibrato', 'Phone', 'Angel', 'MICRO01', 'MICRO02', 'MICRO03', 'MICRO04', 'MICRO05']) });
  [[X.one, 1, 'm1'], [X.two, 4, 'm2']].forEach(([g, c, k]) => { one(`y${c}`, `${k}.level`, 'Level', g, 100); one(`y${c + 1}`, `${k}.pan`, 'Pan', g, 64, panText); one(`y${c + 2}`, `${k}.send`, 'Effect send', g, 0); });
  one('y7', 'rev', 'Reverb', X.fx, 0, { options: list(['Off', 'Short Room', 'Room', 'Small Hall', 'Large Hall', 'Short Plate', 'Vocal Plate', 'Church', 'Cathedral', 'Gated Reverb', 'Gated Plate', 'User 1', 'User 2', 'User 3']) });
  one('y8', 'echo', 'Echo', X.fx, 0, { options: list(['Off', 'Mono', 'Stereo', 'Mono 3/4', 'Stereo 3/4', 'Mono 4/4', 'Stereo 4/4', 'Mono Triplet', 'Stereo Triplet', 'Mono Tap', 'Stereo Tap', 'Mono 3/4 Tap', 'Stereo 3/4 Tap', 'Mono 4/4 Tap', 'Stereo 4/4 Tap', 'Mono Triplet Tap', 'Stereo Triplet Tap', 'User 1', 'User 2', 'User 3']) });
  P.info = { [X.preset]: { note: 'A preset sets the other values in the unit. This page does not show them.' } };
  return P;
}

// ---------------------------------------------------------------- the Voicetron: wires n<block>.<number> are NRPN on its channel
export const V = { way: 'Channel and presets', sys: 'System', midi: 'Pitch to MIDI', lead: 'Lead voice', vib: 'Lead vibrato', harm: 'Harmony', comp: 'Compressor', leq: 'Lead EQ', heq: 'Harmony EQ', rev: 'Reverb', echo: 'Echo' };
export const voiceGroup = (i) => `Voice ${i + 1}`;
const BANDS = ['100 Hz', '160 Hz', '265 Hz', '430 Hz', '700 Hz', '1.1 kHz', '1.9 kHz', '3 kHz', '5 kHz', '8 kHz'], dB = more('dB');
/** The settings of a harmony voice: first number of block 99 (one after the other for the five voices). */
const VOICE = [['pan', 'Pan', 1, 64, panText], ['volume', 'Volume', 6, 127, {}], ['formant', 'Formant', 11, 64, centre], ['tone', 'Tone', 16, 38, { max: 38 }], ['reso', 'Resonance', 21, 64, { min: 64, max: 71, format: (v) => String(v - 64), parse: (t) => (/^\s*\d+\s*$/.test(t) ? Number(t) + 64 : null) }],
  ['detune', 'Detune', 26, 64, { format: (v) => `${sign(Math.round((v - 64) * 50 / 64))} cents`, parse: (t) => { const v = parseFloat(t); return Number.isFinite(v) ? Math.min(127, Math.round(v * 1.28) + 64) : null; } }], ['depth', 'Vibrato depth', 31, 0, {}], ['rate', 'Vibrato rate', 36, 48, {}], ['delay', 'Vibrato delay', 41, 100, {}],
  ['human', 'Humanization', 46, 48, {}], ['porta', 'Portamento', 51, 0, { options: ONOFF }], ['time', 'Portamento time', 56, 32, {}]];
function voicetronPage() {
  const P = plainPage(); let section = 'main'; const one = (wire, key, label, group, start, x = {}) => P.one(wire, key, label, group, start, { section, ...x }), n = (block, no, ...a) => one(`n${block}.${no}`, ...a);
  one('channel', 'channel', 'Channel', V.way, 5, { options: CHANNELS.slice(1), help: 'The channel of the Voicetron: a GM part with the bank Voicetron, or the keyboard part Voicetron.' }); P.byKey.get('channel').local = true;
  one('x55', 'preset', 'Preset', V.way, 0, { once: true, options: list(['Vocalizer', 'AutoTune Vocal.', 'BlueGrass Duet', 'Country Duet', 'Chained Duet', 'Standard Trio', 'Standard Trio 2', 'Chained Trio', 'Stand. Quartet', 'Jazz Quartet', ...upTo(9, 1).map((i) => `User ${i}`), 'MidiMode']) });
  n(96, 17, 'virtual', 'Virtual voice', V.way, 23, { once: true, options: list(['Pop', 'Mellow', 'Teen pop', 'Soft air', 'Dark', 'Energy', 'Delicate', 'Opera', 'Crooner', 'Light', 'Tremolo', 'Vibrato', 'Breathy', 'Shaky', 'Phone', 'Angel', 'Alien', 'Cartoon', 'Nasal', 'Strange', 'Deep', 'Girl', 'Drunk', 'Default']), help: 'Sets the lead voice, its vibrato and its EQ.' });
  one('x110', 'lead', 'Lead', V.sys, 127, { options: ONOFF, help: 'The switch of the unit itself.' }); n(96, 0, 'volume', 'Volume', V.sys, 127); n(96, 1, 'mode', 'Mode', V.sys, 0, { options: list(['MIDI', 'Auto-chord']) });
  n(96, 5, 'sw.lead', 'Lead voice', V.sys, 127, { options: ONOFF }); n(96, 6, 'sw.proc', 'Lead processing', V.sys, 0, { options: ONOFF, help: 'Off passes the lead voice unchanged.' }); n(96, 7, 'sw.harm', 'Harmony', V.sys, 127, { options: ONOFF });
  n(96, 10, 'octave', 'MIDI octave', V.sys, 5, { options: list(['-2', '-1', '0', '+1', '+2', 'Auto']) }); n(96, 19, 'out', 'Output', V.sys, 0, { options: list(['Main', 'Aux']) });
  n(96, 11, 'p2m', 'Pitch to MIDI', V.midi, 0, { options: ONOFF }); n(96, 12, 'p2m.trigger', 'Trigger sensitivity', V.midi, 2, { max: 4 }); n(96, 13, 'p2m.glide', 'Glide tolerance', V.midi, 2, { max: 4 }); n(96, 14, 'p2m.level', 'Level threshold', V.midi, 16);
  section = 'lead'; n(97, 0, 'lead.level', 'Level', V.lead, 127); n(97, 1, 'lead.pan', 'Pan', V.lead, 64, panText); n(97, 2, 'lead.transpose', 'Transpose', V.lead, 64, { min: 40, max: 88, ...more('semitones') }); n(97, 4, 'lead.formant', 'Formant', V.lead, 64, centre); n(97, 5, 'lead.tone', 'Tone', V.lead, 38, { max: 38 }); n(97, 6, 'lead.reso', 'Resonance', V.lead, 64, VOICE[4][4]);
  n(97, 7, 'lead.depth', 'Depth', V.vib, 0); n(97, 8, 'lead.style', 'Style', V.vib, 0, { options: list(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']) }); n(97, 9, 'lead.rate', 'Rate', V.vib, 48); n(97, 10, 'lead.delay', 'Delay', V.vib, 100);
  section = 'harmony'; n(99, 0, 'harm.level', 'Level', V.harm, 96); for (const i of upTo(5)) for (const [k, label, first, start, x] of VOICE) n(99, first + i, `v${i}.${k}`, label, voiceGroup(i), start, x);
  section = 'fx'; n(100, 6, 'comp.preset', 'Preset', V.comp, 0, { once: true, options: upTo(8).map((v) => [v, String(v + 1)]), help: 'Sets the other values of the compressor in the unit. This page does not show them.' }); n(100, 0, 'comp.on', 'Compressor', V.comp, 0, { options: ONOFF }); [['attack', 'Attack', 1, 0], ['release', 'Release', 2, 0], ['threshold', 'Threshold', 3, 0], ['ratio', 'Ratio', 4, 48], ['boost', 'Boost', 5, 48]].forEach(([k, l, no, s]) => n(100, no, `comp.${k}`, l, V.comp, s));
  for (const [g, block, k] of [[V.leq, 101, 'leq'], [V.heq, 102, 'heq']]) { n(block, 32, `${k}.gain`, 'Input gain', g, 64, { min: 40, max: 76, ...dB }); BANDS.forEach((b, i) => n(block, i, `${k}${i}`, b, g, 64, { min: 50, max: 78, ...dB })); }
  n(103, 10, 'rev.preset', 'Preset', V.rev, 0, { once: true, options: upTo(19).map((v) => [v, String(v + 1)]) }); [['lead', 'Lead send', 0, 0], ['harm', 'Harmony send', 1, 0], ['in', 'Input level', 12, 127], ['level', 'Level', 2, 127], ['time', 'Time', 4, 64], ['hpf', 'High pass', 6, 0], ['damp', 'Damp', 7, 64]].forEach(([k, l, no, s]) => n(103, no, `rev.${k}`, l, V.rev, s));
  n(103, 11, 'echo.preset', 'Preset', V.echo, 0, { once: true, options: upTo(9).map((v) => [v, String(v + 1)]) }); [['in', 'Input level', 13, 0], ['level', 'Level', 3, 127], ['time', 'Time', 5, 64], ['damp', 'Damp', 8, 64], ['feed', 'Feedback', 9, 0], ['torev', 'To reverb', 14, 0]].forEach(([k, l, no, s]) => n(103, no, `echo.${k}`, l, V.echo, s));
  P.info = { [V.way]: { note: 'A preset sets other values in the unit. This page does not show them.' }, [V.midi]: { note: 'The two sensitivities limit each other: the unit moves one when the other needs it.' }, [V.heq]: { note: 'For the harmony voices together.' } };
  return P;
}

// ---------------------------------------------------------------- the notes of the groove part on its channel: the OS keeps them only for bank 4
export const DRUM = [['coarse', 'Pitch', 0x18, 64, more('semitones')], ['fine', 'Fine', 0x19, 0, { help: '0 to half a tone up.' }], ['level', 'Level', 0x1a, 127, {}], ['pan', 'Pan', 0x1c, 64, panText], ['reverb', 'Reverb', 0x1d, 64, {}], ['effect', 'Effect', 0x1e, 0, {}]];
export const octaves = upTo(11), drumSection = (o) => `o${o}`, drumGroup = (o) => `Notes ${12 * o}-${Math.min(127, 12 * o + 11)}`;
const notesOf = (o) => upTo(12, 12 * o).filter((n) => n < 128);
function drumsPage() {
  const P = plainPage();
  P.one('channel', 'channel', 'Channel', 'Groove part', 11, { options: CHANNELS.slice(1).filter(([c]) => c !== 10), section: 'set', help: 'The channel of a GM part with a sound of the bank Grooves, but not part 10.' }); P.byKey.get('channel').local = true;
  for (const o of octaves) for (const n of notesOf(o)) for (const [key, label, msb, start, x] of DRUM) P.one(`d${msb}:${n}`, `n${n}.${key}`, label, drumGroup(o), start, { section: drumSection(o), ...x });
  P.rows = (o) => notesOf(o).map((n) => ({ label: `${n} ${noteName(n)}`, keys: DRUM.map(([k]) => `n${n}.${k}`) }));
  return P;
}
export const PAGES = { gm: partsPage(GM), keyboard: partsPage(KEYBOARD), effects: effectsPage(), master: masterPage(), micro: microPage(), voicetron: voicetronPage(), drums: drumsPage() };
