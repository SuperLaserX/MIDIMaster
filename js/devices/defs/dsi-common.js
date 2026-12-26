// What the Dave Smith Instruments synths of the Prophet '08 line share (Mopho, Tetra, Prophet '08; docs/devices/
// dsi-*.md): their SysEx framing (F0 01 <id> ...), the "packed MS bit" data format, NRPN parameter changes (99, 98,
// 6, 38), and one parameter catalogue by NRPN number, from which each model's program is built through its own
// program byte -> NRPN map. Sources: the operation manuals' MIDI chapters (Mopho 1.2 + 1.4 addendum, Tetra 1.0,
// Prophet '08 1.0 / 1.3) and the Tetra's Main OS 1.5 (PIC32, readable; the Mopho and Prophet '08 OS updates are
// encrypted): its display texts, its per-byte range table and its byte / NRPN maps, which also cover the Mopho and
// Prophet '08 program formats it imports (tools/sequential/check_dsi_tables.mjs).

export const DSI = 0x01;

/** Packed MS bit (each manual's last page): 7 data bytes -> 8 MIDI bytes, the first holding their bit 7s (bit 0 =
 *  the first byte). */
export function packMS(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 7) {
    const g = Array.from(bytes.slice ? bytes.slice(i, i + 7) : bytes.subarray(i, i + 7));
    out.push(g.reduce((ms, b, k) => ms | (((b >> 7) & 1) << k), 0), ...g.map((b) => b & 0x7f));
  }
  return out;
}
export function unpackMS(midi, count) {
  const out = new Uint8Array(count);
  let o = 0;
  for (let i = 0; i < midi.length && o < count; i += 8) {
    const ms = midi[i];
    for (let k = 0; k < 7 && o < count && i + 1 + k < midi.length; k++) out[o++] = midi[i + 1 + k] | (((ms >> k) & 1) << 7);
  }
  return out;
}
/** The packed size of n bytes (256 -> 293, 384 -> 439, 1024 -> 1171; the manuals' 300 / 446 / 1177 count the whole
 *  message). */
export const packedLength = (n) => Math.ceil(n / 7) * 8 - ((7 - (n % 7)) % 7);

/** An NRPN parameter change as the manuals give it: 99 number MSB, 98 number LSB, 6 value MSB, 38 value LSB. */
export const nrpn = (ch, number, value) => {
  const c = 0xb0 | (ch & 15);
  return [[c, 0x63, (number >> 7) & 0x7f], [c, 0x62, number & 0x7f], [c, 0x06, (value >> 7) & 0x7f], [c, 0x26, value & 0x7f]];
};

// ------------------------------------------------------------------ value lists (the Tetra OS's display texts)
const list = (names, first = 0) => names.map((n, i) => [first + i, n]);
export const named = (names) => list(names);
export const OFF_ON = list(['Off', 'On']);
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Oscillator frequency 0-120: semitones over 10 octaves, C0-C10 (the OS's note table). */
export const OSC_FREQ = Array.from({ length: 121 }, (_, v) => [v, `${NOTE[v % 12]}${Math.floor(v / 12)}`]);
/** A note number as C0..C10 (0 = C0: the Push It note). */
export const NOTES_C0 = Array.from({ length: 128 }, (_, v) => [v, `${NOTE[v % 12]}${Math.floor(v / 12)}`]);
/** A note number with 60 = C3 (the split point). */
export const NOTES_C3 = Array.from({ length: 128 }, (_, v) => [v, `${NOTE[v % 12]}${Math.floor(v / 12) - 2}`]);
export const OSC_SHAPES = [[0, 'Off'], [1, 'Sawtooth'], [2, 'Triangle'], [3, 'Saw-Tri'], ...Array.from({ length: 100 }, (_, w) => [4 + w, `Pulse ${w}`])];
export const GLIDE_MODES = list(['Fixed Rate', 'Fixed Rate Auto', 'Fixed Time', 'Fixed Time Auto']);
export const KEY_MODES = list(['Low Note', 'Low Note Retrigger', 'High Note', 'High Note Retrigger', 'Last Note', 'Last Note Retrigger']);
export const POLES = list(['2 Pole', '4 Pole']);
export const LFO_SHAPES = list(['Triangle', 'Reverse Saw', 'Sawtooth', 'Square', 'Random']);
const SYNCED = ['32 steps', '16 steps', '8 steps', '6 steps', '4 steps', '3 steps', '2 steps', '1.5 steps', '1 step', '2/3 step', '1/2 step', '1/3 step',
  '1/4 step', '1/6 step', '1/8 step', '1/16 step'];
/** LFO frequency: 0-150 free, 151-166 one cycle per that many sequencer steps. */
export const LFO_FREQ = [...Array.from({ length: 151 }, (_, v) => [v, String(v)]), ...list(SYNCED, 151)];
export const CLOCK_DIVIDE = list(['Half', 'Quarter', 'Eighth', 'Eighth half swing', 'Eighth full swing', 'Eighth triplets', 'Sixteenth', 'Sixteenth half swing',
  'Sixteenth full swing', 'Sixteenth triplets', '32nd', '32nd triplets', '64th triplets']);
/** The 15 arpeggiator modes of Tetra OS 1.5, Mopho 1.4 and Prophet '08 2.x (the manuals before them: 0-3). */
export const ARP_MODES = list(['Up', 'Down', 'Up Down', 'Assign', 'Random', '2 Oct Up', '2 Oct Down', '2 Oct Up Down', '2 Oct Assign', '2 Oct Random',
  '3 Oct Up', '3 Oct Down', '3 Oct Up Down', '3 Oct Assign', '3 Oct Random']);
export const SEQ_TRIGGERS = list(['Normal', 'No Reset', 'No Gate', 'No Gate / No Reset', 'Key Step']);
/** Modulation destinations 0-43, the same in the three; each model adds its own after 43. */
export const MOD_DESTS_BASE = ['Off', 'Osc 1 Freq', 'Osc 2 Freq', 'Osc 1 and 2 Freq', 'Osc Mix', 'Noise Level', 'Osc 1 Pulse Width', 'Osc 2 Pulse Width',
  'Osc 1 and 2 Pulse Width', 'Filter Frequency', 'Resonance', 'Filter Audio Mod', 'VCA Level', 'Pan Spread', 'LFO 1 Freq', 'LFO 2 Freq', 'LFO 3 Freq',
  'LFO 4 Freq', 'All LFO Freq', 'LFO 1 Amt', 'LFO 2 Amt', 'LFO 3 Amt', 'LFO 4 Amt', 'All LFO Amt', 'Filter Env Amt', 'Amp Env Amt', 'Env 3 Amt',
  'All Env Amt', 'Filter Env Attack', 'Amp Env Attack', 'Env 3 Attack', 'All Env Attack', 'Filter Env Decay', 'Amp Env Decay', 'Env 3 Decay', 'All Env Decay',
  'Filter Env Release', 'Amp Env Release', 'Env 3 Release', 'All Env Release', 'Mod 1 Amt', 'Mod 2 Amt', 'Mod 3 Amt', 'Mod 4 Amt'];
export const MOD_SOURCES_BASE = ['Off', 'Sequence 1', 'Sequence 2', 'Sequence 3', 'Sequence 4', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4',
  'Filter Envelope', 'Amp Envelope', 'Envelope 3', 'Pitch Bend', 'Mod Wheel', 'Pressure', 'MIDI Breath', 'MIDI Foot', 'MIDI Expression', 'Velocity',
  'Key Number', 'Noise'];

/** -127..+127 stored 0-254. */
export const bipolar127 = (v) => (v === 127 ? '0' : v > 127 ? `+${v - 127}` : String(v - 127));
/** -50..+50 cents stored 0-100. */
export const cents = (v) => (v === 50 ? '0' : v > 50 ? `+${v - 50}` : String(v - 50));

// ------------------------------------------------------------------ the voice parameters by NRPN
/**
 * The program parameters by NRPN number (the Prophet '08's numbering, which the Mopho and Tetra keep): NRPN ->
 * [key, label, group, values, help]. `m` gives a model's lists: dests, sources, seqTriggers, unisonModes, pushModes,
 * nrpn116 (the Mopho's audio input level, the Tetra's feedback volume), slew (the extra destination value of
 * sequences 2 and 4, or none), has (the model's NRPNs: the assignable knobs list only those), over (per-NRPN changes).
 */
export function voiceCatalogue(m) {
  const D = m.dests, AMT = [0, 254, bipolar127], N = [0, 127];
  const seqDest = (t) => (m.slew != null && (t === 2 || t === 4) ? [...D, [m.slew, `Seq ${t - 1} Slew`]] : D);
  const c = {
    0: ['osc1Freq', 'Frequency', 'Oscillator 1', OSC_FREQ], 1: ['osc1Fine', 'Fine', 'Oscillator 1', [0, 100, cents]],
    2: ['osc1Shape', 'Shape', 'Oscillator 1', OSC_SHAPES], 3: ['osc1Glide', 'Glide', 'Oscillator 1', N], 4: ['osc1Key', 'Keyboard', 'Oscillator 1', OFF_ON],
    5: ['osc2Freq', 'Frequency', 'Oscillator 2', OSC_FREQ], 6: ['osc2Fine', 'Fine', 'Oscillator 2', [0, 100, cents]],
    7: ['osc2Shape', 'Shape', 'Oscillator 2', OSC_SHAPES], 8: ['osc2Glide', 'Glide', 'Oscillator 2', N], 9: ['osc2Key', 'Keyboard', 'Oscillator 2', OFF_ON],
    10: ['sync', 'Sync 2 -> 1', 'Oscillators', OFF_ON], 11: ['glideMode', 'Glide Mode', 'Oscillators', GLIDE_MODES], 12: ['slop', 'Oscillator Slop', 'Oscillators', [0, 5]],
    13: ['oscMix', 'Osc 1 - 2 Mix', 'Mixer', N], 14: ['noise', 'Noise Level', 'Mixer', N],
    15: ['cutoff', 'Frequency', 'Filter', [0, 164], 'In semitones.'], 16: ['resonance', 'Resonance', 'Filter', N], 17: ['filtKey', 'Keyboard Amount', 'Filter', N],
    18: ['filtAudioMod', 'Audio Modulation', 'Filter', N], 19: ['poles', 'Poles', 'Filter', POLES], 20: ['filtEnvAmt', 'Envelope Amount', 'Filter', AMT],
    21: ['filtVel', 'Envelope Velocity', 'Filter', N],
    22: ['filtDel', 'Delay', 'Filter Envelope', N], 23: ['filtAtt', 'Attack', 'Filter Envelope', N], 24: ['filtDec', 'Decay', 'Filter Envelope', N],
    25: ['filtSus', 'Sustain', 'Filter Envelope', N], 26: ['filtRel', 'Release', 'Filter Envelope', N],
    27: ['vcaLevel', 'VCA Level', 'Amplifier', N], 28: ['spread', 'Pan Spread', 'Amplifier', N], 29: ['volume', 'Voice Volume', 'Amplifier', N],
    30: ['ampEnvAmt', 'Envelope Amount', 'Amplifier', N], 31: ['ampVel', 'Envelope Velocity', 'Amplifier', N],
    32: ['ampDel', 'Delay', 'Amplifier Envelope', N], 33: ['ampAtt', 'Attack', 'Amplifier Envelope', N], 34: ['ampDec', 'Decay', 'Amplifier Envelope', N],
    35: ['ampSus', 'Sustain', 'Amplifier Envelope', N], 36: ['ampRel', 'Release', 'Amplifier Envelope', N],
    57: ['env3Dest', 'Destination', 'Envelope 3', D], 58: ['env3Amt', 'Amount', 'Envelope 3', AMT], 59: ['env3Vel', 'Velocity Amount', 'Envelope 3', N],
    60: ['env3Del', 'Delay', 'Envelope 3', N], 61: ['env3Att', 'Attack', 'Envelope 3', N], 62: ['env3Dec', 'Decay', 'Envelope 3', N],
    63: ['env3Sus', 'Sustain', 'Envelope 3', N], 64: ['env3Rel', 'Release', 'Envelope 3', N], 98: ['env3Repeat', 'Repeat', 'Envelope 3', OFF_ON],
    81: ['wheelAmt', 'Mod Wheel Amount', 'Controllers', AMT], 82: ['wheelDest', 'Mod Wheel Destination', 'Controllers', D],
    83: ['pressAmt', 'Pressure Amount', 'Controllers', AMT], 84: ['pressDest', 'Pressure Destination', 'Controllers', D],
    85: ['breathAmt', 'Breath Amount', 'Controllers', AMT], 86: ['breathDest', 'Breath Destination', 'Controllers', D],
    87: ['velAmt', 'Velocity Amount', 'Controllers', AMT], 88: ['velDest', 'Velocity Destination', 'Controllers', D],
    89: ['footAmt', 'Foot Control Amount', 'Controllers', AMT], 90: ['footDest', 'Foot Control Destination', 'Controllers', D],
    91: ['bpm', 'BPM', 'Clock', [30, 250]], 92: ['clockDiv', 'Clock Divide', 'Clock', CLOCK_DIVIDE],
    93: ['bendRange', 'Pitch Bend Range', 'Oscillators', [0, 12], 'In semitones.'],
    94: ['seqTrigger', 'Trigger', 'Sequencer', m.seqTriggers || SEQ_TRIGGERS],
    95: ['unisonMode', 'Unison Mode', 'Unison', m.unisonModes || []], 96: ['keyMode', 'Key Assign', 'Unison', KEY_MODES],
    97: ['arpMode', 'Mode', 'Arpeggiator', ARP_MODES], 99: ['unison', 'Unison', 'Unison', OFF_ON], 100: ['arp', 'Arpeggiator', 'Arpeggiator', OFF_ON],
    101: ['seqGated', 'Gated', 'Sequencer', OFF_ON],
    105: ['assign1', 'Assignable Parameter 1', 'Assignable Parameters', [0, 183], 'The program parameter (NRPN 0-183) the knob edits.'],
    106: ['assign2', 'Assignable Parameter 2', 'Assignable Parameters', [0, 183], 'The program parameter (NRPN 0-183) the knob edits.'],
    107: ['assign3', 'Assignable Parameter 3', 'Assignable Parameters', [0, 183], 'The program parameter (NRPN 0-183) the knob edits.'],
    108: ['assign4', 'Assignable Parameter 4', 'Assignable Parameters', [0, 183], 'The program parameter (NRPN 0-183) the knob edits.'],
    110: ['fbGain', 'Feedback Gain', 'Feedback', N],
    111: ['pushNote', 'Note', 'Push It', NOTES_C0.slice(0, 121)], 112: ['pushVel', 'Velocity', 'Push It', N], 113: ['pushMode', 'Mode', 'Push It', m.pushModes || []],
    114: ['sub1', 'Sub Osc 1 Level', 'Oscillator 1', N, 'A square wave an octave below oscillator 1.'],
    115: ['sub2', 'Sub Osc 2 Level', 'Oscillator 2', N, 'A square wave two octaves below oscillator 2.'],
    116: m.nrpn116 || ['fbVol', 'Feedback Volume', 'Feedback', N],
    117: ['editorByte', 'Editor Byte', 'Program', N, 'Kept for the editor software; the unit does not use it.'],
    118: ['split', 'Split Point', 'Program', NOTES_C3, 'The key where layer B starts in Split mode.'],
    119: ['kbdMode', 'Keyboard Mode', 'Program', named(['Normal', 'Stack', 'Split']), 'Layer A only, both layers stacked, or split at the split point.'],
  };
  for (let n = 0; n < 4; n++) {
    const r = 37 + 5 * n, g = `LFO ${n + 1}`;
    Object.assign(c, { [r]: [`lfo${n + 1}Freq`, 'Frequency', g, LFO_FREQ], [r + 1]: [`lfo${n + 1}Shape`, 'Shape', g, LFO_SHAPES],
      [r + 2]: [`lfo${n + 1}Amt`, 'Amount', g, N], [r + 3]: [`lfo${n + 1}Dest`, 'Destination', g, D], [r + 4]: [`lfo${n + 1}Sync`, 'Key Sync', g, OFF_ON] });
    const q = 65 + 3 * n, mg = `Mod ${n + 1}`;
    Object.assign(c, { [q]: [`mod${n + 1}Src`, 'Source', mg, m.sources], [q + 1]: [`mod${n + 1}Amt`, 'Amount', mg, AMT], [q + 2]: [`mod${n + 1}Dest`, 'Destination', mg, D] });
    c[77 + n] = [`seq${n + 1}Dest`, `Track ${n + 1} Destination`, 'Sequencer', seqDest(n + 1)];
  }
  // the sequencer steps: track 1 0-125 a value, 126 reset, 127 rest; tracks 2-4 0-125, 126 reset
  const STEP1 = [...Array.from({ length: 126 }, (_, v) => [v, String(v)]), [126, 'Reset'], [127, 'Rest']];
  const STEP = [...Array.from({ length: 126 }, (_, v) => [v, String(v)]), [126, 'Reset']];
  for (let t = 0; t < 4; t++) for (let s = 0; s < 16; s++) c[120 + 16 * t + s] = [`seq${t + 1}s${s + 1}`, `Track ${t + 1} Step ${s + 1}`, 'Sequencer Steps', t ? STEP : STEP1];
  for (const [n, o] of Object.entries(m.over || {})) c[n] = Object.assign([...c[n]], o);
  // the assignable knobs pick a program parameter by NRPN: a list of them by name
  const picks = Array.from({ length: 184 }, (_, n) => [n, c[n] && (!m.has || m.has.has(n)) ? `${n} ${c[n][2] === 'Sequencer Steps' ? '' : `${c[n][2]}: `}${c[n][1]}` : `${n} (none)`]);
  for (const n of [105, 106, 107, 108]) c[n] = [c[n][0], c[n][1], c[n][2], picks, 'The program parameter the knob edits (its NRPN number).'];
  return c;
}

/** The sequencer card as a step grid: four lanes of 16 steps (track 1: 126 Reset, 127 Rest; the others 126 Reset). */
export const stepGrid = (suffix = '') => ({
  wide: true,
  pattern: ({ params }) => ({
    length: 16, stepLabel: (i) => String(i + 1),
    lanes: [1, 2, 3, 4].map((t) => ({
      label: `Track ${t}`, kind: 'bar', min: 0, max: t === 1 ? 127 : 126, zero: 0, names: t === 1 ? { 126: 'Reset', 127: 'Rest' } : { 126: 'Reset' },
      steps: Array.from({ length: 16 }, (_, s) => params.find((p) => p.key === `seq${t}s${s + 1}${suffix}`)).filter(Boolean),
    })),
  }),
});

/** The sections a program page is split into, by group. */
export const SECTION_OF = (group) => (/^(LFO|Envelope 3|Mod \d|Controllers)/.test(group) ? 'mod'
  : /^(Sequencer|Arpeggiator|Clock|Push It|Assignable)/.test(group) ? 'seq' : 'voice');

/**
 * A program's parameters from its byte -> NRPN map ([[byte, nrpn], ...]) and catalogue; `o` = { byteBase, nrpnBase,
 * keySuffix, section (a function of the group, or a fixed key) }. Each parameter keeps its byte (offset) and NRPN.
 */
export function programParams(map, cat, o = {}) {
  const { byteBase = 0, nrpnBase = 0, keySuffix = '', section, groupOf = (g) => g, noNrpn = [] } = o;
  return map.map(([byte, n]) => {
    const [key, label, group0, spec, help] = cat[n];
    const group = groupOf(group0);
    const p = { key: key + keySuffix, label, group, offset: byteBase + byte, size: 1, number: byteBase + byte, nrpn: noNrpn.includes(n) ? null : nrpnBase + n, ...(help ? { help } : {}) };
    if (section) p.section = typeof section === 'function' ? section(group) : section;
    const q = Array.isArray(spec[0]) ? { ...p, options: spec } : { ...p, min: spec[0], max: spec[1], control: 'knob', ...(spec[2] ? { format: spec[2] } : {}) };
    return { ...q, get: (d) => d[q.offset], set: (d, v) => { d[q.offset] = v; } };
  });
}

/**
 * The universal identity reply (the manuals' Device Inquiry): F0 7E cc 06 02 01 <family LS = the model's ID> 00 00 00
 * <main OS 0jjj nnnn: jjj minor, nnnn major> <two more bytes (the Prophet '08: the voice OS)> F7 (the Tetra OS sends
 * family MS 01, not the manual's 00).
 */
export function dsiIdentity(ids, model) {
  const ours = (raw) => raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === DSI && ids.includes(raw[6]);
  return {
    identity: ours,
    describeIdentity: (raw) => (ours(raw) ? `${typeof model === 'function' ? model(raw[6]) : model} (main OS ${raw[10] & 15}.${(raw[10] >> 4) & 7})` : null),
    reply: (ch, id, major, minor, familyMs = 0) => [0xf0, 0x7e, ch & 0x7f, 0x06, 0x02, DSI, id, familyMs, 0, 0, ((minor & 7) << 4) | (major & 15), 0, 0, 0xf7],
  };
}
/** An oscillator's pitch in the common model: semitones and cents, 0 = a key plays its own (concert) pitch; null where
 *  the sound gives none. Records from before 2026-12-25 name them semitone and cents. */
export const pitchOf = (o) => {
  const n = (...v) => v.find(Number.isFinite) ?? null;
  return { coarse: n(o?.coarse, o?.semitone), fine: n(o?.fine, o?.cents) };
};
/** The pitch of a common oscillator in half steps from the key, cents included; null when the sound does not say. */
export const semisOf = (o) => { const { coarse, fine } = pitchOf(o); return coarse == null && fine == null ? null : (coarse ?? 0) + (fine ?? 0) / 100; };
/** Half steps as the common model's coarse and fine (cents, -50 to 50). */
export const pitchFields = (semis) => { const coarse = Math.round(semis); return { coarse, fine: Math.round((semis - coarse) * 100) }; };
export const isIdentityRequest = (b) => b?.[0] === 0xf0 && b[1] === 0x7e && b[3] === 0x06 && b[4] === 0x01;

/** The 16-character name at `at` (ASCII 32-127). */
export const nameAt = (d, at) => String.fromCharCode(...Array.from(d.subarray(at, at + 16), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setNameAt(d, at, text) {
  const t = String(text).padEnd(16).slice(0, 16);
  for (let i = 0; i < 16; i++) { const c = t.charCodeAt(i); d[at + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}

/** Globals from rows [index, nrpn or null, key, label, group, spec, help]: the dump's bytes in order. */
export function globalParams(rows) {
  return rows.map(([i, n, key, label, group, spec, help]) => {
    const p = { key, label, group, offset: i, size: 1, number: i, nrpn: n, ...(help ? { help } : {}), ...(n == null ? { readOnly: true } : {}) };
    const q = Array.isArray(spec[0]) ? { ...p, options: spec } : { ...p, min: spec[0], max: spec[1], control: 'knob', ...(spec[2] ? { format: spec[2] } : {}) };
    return { ...q, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
  });
}
/** The globals dump (0F): two nibbles per value, LS then MS. */
export const globalsFromNibbles = (raw, count) => Uint8Array.from({ length: count }, (_, i) => (raw[4 + 2 * i] & 15) | ((raw[5 + 2 * i] & 15) << 4));
export const globalsToNibbles = (d) => Array.from(d).flatMap((x) => [x & 15, (x >> 4) & 15]);
/** Shared global value texts. */
export const TRANSPOSE = [0, 24, (v) => (v === 12 ? '0' : v > 12 ? `+${v - 12}` : String(v - 12))];
export const CHANNELS = [[0, 'All'], ...Array.from({ length: 16 }, (_, c) => [c + 1, String(c + 1)])];
export const PARAM_SEND = named(['NRPN', 'CC', 'Off']);
export const PARAM_RECEIVE = named(['All', 'NRPN', 'CC', 'Off']);
