// The bytes of the Dynacord ADD-two (software 2.00) and its translator. Every range and text is what its own operating system
// draws for the value (tools/dynacord/check_addtwo.mjs); docs/devices/dynacord-addtwo.md. What the ADS has too: dynacord-common.js.
import {
  COMMON_MODEL, emptyReport, tidy, CMD as SAME, NAME, upTo, two, list, OFF_ON, plain, around, amount, signed2, note, THRESHOLD, MIDI_IN, layer, envelope, lfo, levelSettings, pitchSettings, keySettings, tracking, keyBy, modulation, names, kindOf, KINDS,
  protocol, mixModel, levels, kitNotes, pickNotes, cleanName, kept, keptMix,
} from './dynacord-common.js';
export { NAME, upTo, two, noteText, TARGETS, MIXES, STEPS, SAMPLES, sampleText, CHARS, CHAIN, CHAIN_PARAMS, CHAIN_SECTIONS, initChain, SAMPLE, sampleNumber, sampleName, sampleLength, RATES, SAMPLE_PARAMS, initSample } from './dynacord-common.js';

// ------------------------------------------------------------------ messages: F0 30 03 <SysEx channel> <command> ... F7
export const CMD = { ...SAME, askPads: 0x1b, pads: 0x1c };
const X = protocol({ type: 3, last: 0x1c, channels: 16, size: 128 });
export const {
  CHANNELS, CHANNEL, MIX, message, isOwn, writeMsg, applyMsg, askMixMsg, nameMsg, storeDrumMsg, storeMixMsg, channelBytes, inUse, mixMsgs, storeMsgs, mixPart, mixesIn, chainMsg, chainOf, askSampleMsg, sampleMsg, sampleOf, countOf, drumsOf,
} = X;

export const SOURCES = ['NOTE NUMBER', 'VELOCITY', 'RELEASE VELOCITY', 'PRESSURE', 'MODULATION WHEEL', 'PITCH BEND WHEEL', 'SUSTAIN PEDAL', 'ENVELOPE 1', 'ENVELOPE 2', 'ENVELOPE 3', 'LFO 1', 'LFO 2', 'RAMP GENERATOR', 'TRACK GENERATOR', 'RANDOM GENERATOR', 'TRIG RATE FOLLOW', 'MIDI CONTROL A', 'MIDI CONTROL B', 'PEDAL 1', 'PEDAL 2'];
export const isAddTwo = isOwn;

// ------------------------------------------------------------------ a channel: the mix's part (0A-1A), then the drum (1B-78)
export const G = {
  level: 'Level and sends', pitch: 'Pitch', trig: 'Trigger', repeat: 'Repeats', soft: 'Soft sample', medium: 'Medium sample', loud: 'Loud sample', env: (n) => `Envelope ${n}`,
  lfo: (n) => `LFO ${n}`, ramp: 'Ramp generator', track: 'Tracking generator', by: 'Fixed modulation', mod: 'Modulation',
};
/** The amounts that need no source chosen: [offset, key, label, the unit's words]. */
export const FIXED = [
  [0x3a, 'selVel', 'Sample select by velocity', 'SAMPLE SELECT|BY VELOCITY'], [0x3b, 'startVel', 'Sample start by velocity', 'SAMPLE START|BY VELOCITY'],
  [0x3c, 'pitchEnv', 'Pitch by envelope 1', 'PITCH BY|ENVELOPE 1'], [0x3d, 'pitchLfo', 'Pitch by LFO 1', 'PITCH BY|LFO 1'],
  [0x3e, 'volVel', 'Volume by velocity', 'VOLUME BY|VELOCITY'], [0x4c, 'volPed', 'Volume by pedal 2', 'VOLUME BY|PEDAL 2'], [0x4d, 'volTrack', 'Volume by tracking', 'VOLUME BY|TRACKING GEN'],
  [0x40, 'panPed', 'Panning by pedal 2', 'PANNING BY|PEDAL 2'], [0x41, 'panEnv', 'Panning by envelope 2', 'PANNING BY|ENVELOPE 2'], [0x42, 'panLfo', 'Panning by LFO 2', 'PANNING BY|LFO 2'],
  [0x43, 's1Vel', 'Send 1 by velocity', 'SEND 1 BY|VELOCITY'], [0x44, 's1Rate', 'Send 1 by trigger rate', 'SEND 1 BY|TRIG RATE'], [0x45, 's2Vel', 'Send 2 by velocity', 'SEND 2 BY|VELOCITY'], [0x46, 's2Rate', 'Send 2 by trigger rate', 'SEND 2 BY|TRIG RATE'],
  [0x47, 'e1Ped', 'Envelope 1 release by pedal 1', 'ENV1 RELEASE|BY PEDAL 1'], [0x48, 'e2Ped', 'Envelope 2 release by pedal 1', 'ENV2 RELEASE|BY PEDAL 1'], [0x49, 'e3Ped', 'Envelope 3 release by pedal 1', 'ENV3 RELEASE|BY PEDAL 1'],
  [0x4b, 'e3Rate', 'Envelope 3 release by trigger rate', 'ENV3 RELEASE|BY TRIG RATE'], [0x4a, 'e3Vel', 'Envelope 3 attack by velocity', 'ENV3 ATTACK|BY VELOCITY'],
  [0x4e, 'l1Ramp', 'LFO 1 amplitude by ramp', 'LFO1 AMPLITUDE|BY RAMP GEN'], [0x4f, 'l2Ramp', 'LFO 2 amplitude by ramp', 'LFO2 AMPLITUDE|BY RAMP GEN'],
];
/** [offset in the channel, key, card, label, the unit's words, the rest] */
export const MIX_SETTINGS = [
  ...levelSettings(G.level), ...pitchSettings(G.pitch),
  [0x16, 'pad', G.trig, 'Pad trigger', 'PAD|TRIGGER', { shift: 4, bits: 4, ...list(['OFF', ...upTo(8).map((n) => String(n + 1))]), help: 'The pad input that plays this channel' }],
  [0x16, 'dynamics', G.trig, 'Dynamics', 'DYNAMICS', { bits: 4, ...list(['NORM 1', 'NORM 2', 'NORM 3', ...upTo(8).map((n) => `CURVE${n + 1}`)]), help: 'CURVE1-8 are on the Settings page' }],
  [0x18, 'pedal', G.trig, 'Pedal trigger', 'PEDAL|TRIG', { bits: 3, ...list(['OFF', 'PED 1 LOW', 'PED 1 HIGH', 'PED 2 LOW', 'PED 2 HIGH']) }],
  ...keySettings(G.trig),
  [0x19, 'repeats', G.repeat, 'Number of repeats', 'NUMBER|OF REPEATS', plain(63, { bits: 6, format: (v) => (v === 63 ? 'INF' : String(v)) })], [0x17, 'delay', G.repeat, 'Delay time', 'DELAY TIME', plain(127, { bits: 7 })],
  [0x1a, 'decay', G.repeat, 'Repeat decay', 'REPEAT|DECAY', around(50, 50, { bits: 6, format: (v) => `${v ? signed2(v) : '00'} dB` })], [0x17, 'direct', G.repeat, 'Direct sound', 'DIRECT|SOUND', { shift: 7, bits: 1, ...OFF_ON, help: 'OFF: only the repeats are heard' }],
];
export const DRUM_SETTINGS = [
  ...layer(G.soft, 'soft', 0x1c), [0x1b, 'mediumFrom', G.medium, 'Threshold', 'MEDIUM SAMPLE|THRESHOLD', { shift: 4, bits: 4, ...THRESHOLD, help: 'Harder hits play this sample' }], ...layer(G.medium, 'medium', 0x20),
  [0x1b, 'loudFrom', G.loud, 'Threshold', 'LOUD SAMPLE|THRESHOLD', { bits: 4, ...THRESHOLD, help: 'Harder hits play this sample' }], ...layer(G.loud, 'loud', 0x24),
  ...[1, 2, 3].flatMap((n) => envelope(n, G.env(n), 0x28 + 6 * (n - 1), 0x50 + n - 1, n !== 2)), ...[1, 2].flatMap((n) => lfo(n, G.lfo(n), 0x57 + n, 0x52 + 2 * n)), [0x53, 'ramp', G.ramp, 'Speed', 'RAMP GENERATOR|SPEED', plain(50, { bits: 7 })],
  ...tracking(G.track, 0x5b, SOURCES), ...keyBy(G.by, 0x5a),
  ...FIXED.map(([at, k, label, unit]) => [at, k, G.by, label, unit, amount()]),
  ...modulation(G.mod, 0x61, SOURCES),
];
export const SETTINGS = [...MIX_SETTINGS, ...DRUM_SETTINGS];
const drumKeys = new Set(DRUM_SETTINGS.map((s) => s[1]));
export const FROM = 0x1b; // a stored drum: its name and bytes 1B-78; the mix keeps the name and 0A-1A
export const { PARAMS, read, write, mixName, drumName, setDrumName, copyWith, clashes, storedDrum, cutGates, settled, heldAs, freeName } = mixModel(X, {
  settings: SETTINGS, section: (k) => (drumKeys.has(k) ? 'drum' : 'ch'), from: FROM, to: 0x79, shortGates: [0x50, 0x52],
});
export const SECTIONS = upTo(CHANNELS).flatMap((c) => [{ key: `ch${c + 1}`, label: `Channel ${c + 1}` }, { key: `drum${c + 1}`, label: `Channel ${c + 1}: drum` }]);
const cards = [...new Set(SETTINGS.map((s) => s[2]))];
export const LAYOUT = upTo(CHANNELS).flatMap((c) => cards.map((g) => ({ group: `${c + 1} ${g}`, ...(g === G.mod ? { wide: true, rows: upTo(8).map((i) => ({ label: `Mod ${i + 1}`, keys: ['Source', 'Dest', 'Amount', 'Gate'].map((k) => `c${c + 1}.m${i + 1}${k}`) })) } : {}) })));
export const GROUP_INFO = Object.fromEntries(upTo(CHANNELS).flatMap((c) => [1, 2, 3].map((n) => [`${c + 1} ${G.env(n)}`, { envelope: { keys: { attack: `c${c + 1}.e${n}Attack`, decay: `c${c + 1}.e${n}Decay`, sustain: `c${c + 1}.e${n}Sustain`, release: `c${c + 1}.e${n}Release` } }, ...(n === 3 ? { note: 'Envelope 3 is the volume of the drum.' } : {}) }])));

const PLAIN = {
  volume: 40, octave: 0, pad: 0, high: 127, overlap: 63, post1: 1, post2: 1, aux2: 1, direct: 1, mediumFrom: 15, loudFrom: 15, l1Level: 50, l2Level: 50, selVel: 99, volVel: 50, keyPitch: 0,
  ...Object.fromEntries(['soft', 'medium', 'loud'].flatMap((w) => [[`${w}Volume`, 50], [`${w}Ref`, 60]])), ...Object.fromEntries([1, 2, 3].flatMap((n) => [[`e${n}Sustain`, 99], [`e${n}Slope`, 99], [`e${n}Level`, 99], [`e${n}Release`, 10]])),
  ...Object.fromEntries(upTo(5).map((i) => [`track${i + 1}`, 15 * i])),
};
/** Every channel without a drum, all settings plain. */
export function emptyMix(name = 'NEW MIX') {
  const d = new Uint8Array(MIX);
  mixName.set(d, name);
  for (let c = 0; c < CHANNELS; c++) { for (const [, k] of SETTINGS) write(d, c, k, PLAIN[k] ?? 0); setDrumName(d, c, ''); if (c < 8) write(d, c, 'pad', c + 1); }
  return d;
}
/** Four drums of ours on the built-in sine, the only sample the unit has when it is switched on. */
export function initMix() {
  const d = emptyMix();
  [['LOW', 36, -12, 40], ['MID', 41, 0, 30], ['HIGH', 45, 7, 25], ['TICK', 42, 12, 8]].forEach(([n, key, pitch, release], c) => {
    setDrumName(d, c, `SINE ${n}`);
    for (const [k, v] of Object.entries({ softSample: 1, low: key, high: key, semitone: pitch, e3Decay: release, e3Sustain: 0, e3Release: release })) write(d, c, k, v);
  });
  return d;
}
/** Channel `from` onto channel `to`; midi: with its pad, pedal, MIDI channel and keys. */
export const copyChannel = (d, from, to, { midi = true } = {}) => copyWith(d, from, to, midi ? [] : ['pad', 'pedal', 'midi', 'low', 'high']);

// ------------------------------------------------------------------ settings: two messages, 37 and 101 bytes, kept as one page
const SETUP = 37, PADS = 101;
export const GLOBAL = SETUP + PADS;
const global = (k, offset, section, group, label, unit, rest) => ({ key: k, offset, section, group, label, unitName: unit, ...rest });
const chan16 = list(upTo(16).map((n) => two(n + 1)));
const control = (more) => plain(121, { control: 'cc', ...more });
export const SET = { basic: 13, programChange: 14 };
const PEDALS = ['Pedal 1 low', 'Pedal 1 high', 'Pedal 2 low', 'Pedal 2 high'];
const pad = (n) => `Pad ${n + 1}`;
export const GLOBAL_PARAMS = [
  global('octave', 10, 'main', 'Tuning', 'Octave transpose', 'OCTAVE TRANSPOSE', around(4, 7, { format: (v) => (v < 0 ? String(v) : `+${v}`) })), global('semitone', 11, 'main', 'Tuning', 'Semitone transpose', 'SEMITONE TRANS', around(12, 24)), global('fine', 12, 'main', 'Tuning', 'Fine tune', 'FINE TUNE', around(63, 127)),
  global('basic', SET.basic, 'main', 'MIDI', 'Basic channel', 'MIDI BASIC|CHANNEL', { ...chan16, help: 'Where program changes are taken' }), global('programChange', SET.programChange, 'main', 'MIDI', 'Program change', 'MIDI PROGRAM|CHANGE', OFF_ON), global('echo', 15, 'main', 'MIDI', 'Input echo to output', 'MIDI INPUT ECHO', OFF_ON),
  global('ctrlA', 16, 'main', 'Controllers', 'Controller A', 'CONTROLLER A', control({ help: 'MIDI CONTROL A of the modulation sources' })), global('ctrlB', 17, 'main', 'Controllers', 'Controller B', 'CONTROLLER B', control({ help: 'MIDI CONTROL B of the modulation sources' })),
  global('ped1', 18, 'main', 'Controllers', 'Pedal 1 control', 'PEDAL 1 ASSIGNED', control()), global('ped2', 19, 'main', 'Controllers', 'Pedal 2 control', 'PEDAL 2 ASSIGNED', control()),
  global('defaults', 20, 'main', 'Default MIDI channels', 'Default channels', 'DEFAULT MIDI|CHANNELS', OFF_ON), ...upTo(16).map((n) => global(`def${n + 1}`, 21 + n, 'main', 'Default MIDI channels', `Mix channel ${n + 1}`, 'DEFAULT MIDI FOR', MIDI_IN)),
  ...PEDALS.flatMap((p, n) => [global(`pn${n}`, SETUP + 2 * n, 'pads', 'Pedals', 'Note', 'TRIG|NOTE', note()), global(`pc${n}`, SETUP + 2 * n + 1, 'pads', 'Pedals', 'MIDI channel', 'TRIG|CH', chan16),
    ...[['pt', 'Trigger point', 'TRIGGER POINT'], ['pa', 'Amplitude', 'AMPLITUDE'], ['pd', 'Dynamics', 'DYNAMICS']].map(([k, l, u], i) => global(`${k}${n}`, SETUP + 48 + 3 * n + i, 'pads', 'Pedals', l, u, plain(50)))]),
  ...upTo(8).flatMap((n) => [global(`dn${n}`, SETUP + 8 + n, 'pads', 'Pads', 'Note', 'PAD INPUT|NOTE', note()), global(`dc${n}`, SETUP + 16 + n, 'pads', 'Pads', 'MIDI channel', 'PAD INPUT|CH', chan16),
    global(`th${n}`, SETUP + 24 + n, 'pads', 'Pads', 'Threshold', 'PAD|THRESHOLD', plain(50)), global(`mt${n}`, SETUP + 32 + n, 'pads', 'Pads', 'Mask time', 'PAD|MASK TIME', plain(50)), global(`ac${n}`, SETUP + 40 + n, 'pads', 'Pads', 'Dynamics accuracy', 'PAD|ACCURACY', plain(7))]),
  global('crosstalk', SETUP + 100, 'pads', 'Crosstalk', 'Crosstalk rejection', 'PAD CROSSTALK|REJECTION', plain(50)),
  ...upTo(8).flatMap((c) => upTo(5).map((i) => global(`q${c + 1}.${i + 1}`, SETUP + 60 + 5 * c + i, 'curves', `CURVE${c + 1}`, `Step ${i + 1}`, 'DYNAMICS CURVE', plain(60)))),
];
export const GLOBAL_SECTIONS = [{ key: 'main', label: 'Tuning and MIDI' }, { key: 'pads', label: 'Pads and pedals' }, { key: 'curves', label: 'Dynamics curves' }];
const row = (label, ks, n) => ({ label, keys: ks.map((k) => `${k}${n}`) });
export const GLOBAL_LAYOUT = [
  ...['Tuning', 'MIDI', 'Controllers', 'Default MIDI channels', 'Crosstalk'].map((group) => ({ group })), { group: 'Pads', wide: true, rows: upTo(8).map((n) => row(pad(n), ['dn', 'dc', 'th', 'mt', 'ac'], n)) },
  { group: 'Pedals', wide: true, rows: PEDALS.map((p, n) => row(p, ['pn', 'pc', 'pt', 'pa', 'pd'], n)) }, ...upTo(8).map((c) => ({ group: `CURVE${c + 1}` })),
];
export const GLOBAL_INFO = { ...Object.fromEntries(upTo(8).map((c) => [`CURVE${c + 1}`, { note: 'Output for five strengths of a hit, softest first', steps: { lanes: { '': 'Output' } } }])) };
export const setName = names(0);
export const setupMsg = (d) => message(CMD.setup, d.subarray(0, SETUP)), padsMsg = (d) => message(CMD.pads, d.subarray(SETUP, GLOBAL));
export const setupOf = X.block(CMD.setup, SETUP), padsOf = X.block(CMD.pads, PADS);
/** The settings messages: what asks for each, reads it and makes it of the whole page. */
export const PARTS = [{ ask: CMD.askSetup, of: setupOf, msg: setupMsg, from: 0 }, { ask: CMD.askPads, of: padsOf, msg: padsMsg, from: SETUP }];
export const globalOf = (msgs) => { const a = msgs.map(setupOf).findLast(Boolean), b = msgs.map(padsOf).findLast(Boolean); return a && b ? Uint8Array.from([...a, ...b]) : null; };
export function initGlobal() {
  const d = new Uint8Array(GLOBAL), set = (k, v) => { const p = GLOBAL_PARAMS.find((q) => q.key === k); d[p.offset] = v + (p.bias || 0); };
  setName.set(d, 'NEW SET');
  for (const [k, v] of Object.entries({ octave: 0, semitone: 0, fine: 0, programChange: 1, ctrlA: 1, ctrlB: 7, ped1: 4, ped2: 64, crosstalk: 20 })) set(k, v);
  upTo(8).forEach((n) => { set(`dn${n}`, 36 + n); set(`th${n}`, 5); set(`mt${n}`, 8); upTo(5).forEach((i) => set(`q${n + 1}.${i + 1}`, Math.round(60 * ((i + 1) / 5) ** (0.5 + n / 4)))); });
  upTo(4).forEach((n) => { set(`pn${n}`, 44 + n); set(`pt${n}`, n & 1 ? 40 : 12); set(`pd${n}`, 20); });
  return d;
}

// ------------------------------------------------------------------ the common format
const FAMILY = 'dynacord-addtwo';
const semis = (d, c) => 12 * read(d, c, 'octave') + read(d, c, 'semitone');

export function toCommon(d) {
  const notes = new Map();
  for (let c = 0; c < CHANNELS; c++) {
    if (!inUse(d, c)) continue;
    const lo = read(d, c, 'low'), hi = read(d, c, 'high'), name = drumName(d, c), keys = [], wide = hi - lo >= 25;
    if (!wide) for (let n = lo; n <= hi; n++) keys.push(n);
    else { let n = KINDS[kindOf(name)][1]; while (notes.has(n)) n += 1; keys.push(n); }
    for (const n of keys) {
      if (notes.has(n)) continue; // (channels on one key: the first)
      notes.set(n, { note: n, name, sound: name, level: read(d, c, 'volume') / 52, pan: read(d, c, 'pan') / 20, coarse: semis(d, c) + (read(d, c, 'keyPitch') && !wide ? n - read(d, c, 'softRef') : 0), fine: Math.round((read(d, c, 'detune') * 100) / 128) });
    }
  }
  return { model: COMMON_MODEL, kind: 'rhythm', name: mixName.get(d), notes: [...notes.values()].sort((a, b) => a.note - b.note), extra: kept(FAMILY, d) };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = keptMix(c, [FAMILY], MIX);
  if (mine) { r.mapped.push('the whole mix'); return { data: mine, report: r }; }
  const from = base?.length === MIX ? base : initMix(), d = emptyMix(), all = kitNotes(c);
  mixName.set(d, cleanName(c?.name || 'KIT'));
  // sixteen channels: a drum of every kind first, then the rest from the lowest key up
  const picked = pickNotes(all, CHANNELS), used = new Set();
  picked.forEach((n, i) => {
    // the drum of that kind in the mix now, else its first drum: the samples are the user's
    const like = upTo(CHANNELS).filter((k) => inUse(from, k)), k = like.find((x) => drumName(from, x) === n.text.trim()) ?? like.find((x) => kindOf(drumName(from, x)) === n.kind) ?? like[0];
    if (k !== undefined) d.set(channelBytes(from, k), NAME + CHANNEL * i);
    setDrumName(d, i, freeName(n.text, used, 'DRUM'));
    for (const [key, v] of Object.entries({ pad: i < 8 ? i + 1 : 0, low: n.note, high: n.note, keyPitch: 0, mute: 0, ...levels(n) })) write(d, i, key, v);
  });
  if (picked.length) { r.mapped.push('names, keys, volume, pan and pitch of each drum'); r.approximated.push('samples: those of the current mix by kind of drum; choose your own'); }
  if (all.length > picked.length) r.dropped.push(`${all.length - picked.length} drum(s): a mix has sixteen channels`);
  if (picked.some((n) => n.muteGroup)) r.dropped.push('mute groups');
  return { data: d, report: tidy(r) };
}
