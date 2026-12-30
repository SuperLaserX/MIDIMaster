// Orla DSE12 (FM expander written for Dr. Boehm, 1985/86): programs and MIDI channels, from its EPROM run in an emulator
// (docs/devices/orla-dse12.md). Not checked on hardware.
//   F0 00 42 6F 68 6D 05 nn <64> F7   program nn into its memory; the same message is its answer to
//   F0 00 42 6F 68 6D 09 nn F7        ask for program nn of the bank that channel 1 plays
//   F0 00 42 6F 68 6D 0A nn F7        program nn back to the one of factory bank 1
//   Cn nn, Bn 00 volume, 01 vibrato, 02 glide time, 40 pedal, 41 glide, 42-46 bank, 47-4B bank and lock, 7B-7F notes off; F6: tuning to 0
// nn above 99 would write over other memory: never sent. Program 0 is silent. Its panel edits in program 99, and so does this editor.
import { programList } from '../generic/program-list.js';
import { eg4Graph } from './yamaha-dx4.js';
import { algorithmCard, algorithmGallery, keyCurveGraph } from './yamaha-dx-draw.js';
import { voiceGenerator } from './yamaha-dx-voice.js';
import * as D from './orla-dse12-voice.js';

const { AT, at, V } = D;
const HEAD = [0xf0, 0x00, 0x42, 0x6f, 0x68, 0x6d], EDIT = 99, PROGRAMS = 99, two = (v) => String(v).padStart(2, '0');
const ch = (ctx) => (ctx?.channel ?? 0) & 15, cc = (c, n, v) => [0xb0 | c, n, v];
const number = (n) => { if (!Number.isInteger(n) || n < 1 || n > 99) throw new Error(`The DSE12 has no program ${n}.`); return n; };
export const programMsg = (n, d) => Uint8Array.from([...HEAD, 5, number(n), ...D.tidyVoice(d), 0xf7]);
export const requestMsg = (n) => Uint8Array.from([...HEAD, 9, number(n), 0xf7]);
export const restoreMsg = (n) => Uint8Array.from([...HEAD, 10, number(n), 0xf7]);
export function parse(m) {
  if (!m || HEAD.some((b, i) => m[i] !== b) || m[m.length - 1] !== 0xf7) return null;
  const n = m[7];
  if (m[6] === 5 && m.length === 73) return { kind: 'program', n, data: D.tidyVoice(m.slice(8, 72)) };
  if (m.length === 9 && (m[6] === 9 || m[6] === 10)) return { kind: m[6] === 9 ? 'request' : 'restore', n };
  return null;
}
const bankMsg = (c, bank, lock = 0) => cc(c, 66 + bank + (lock ? 5 : 0), 127);
/** Plays program n of a bank on the channel of the editor. */
const play = (bank, n, ctx) => [bankMsg(ch(ctx), bank), [0xc0 | ch(ctx), n]];

// ------------------------------------------------------------------ program
const ofUnit = (o) => `Number ${two(o)} on the unit.`;
const param = (o, key, label, section, group, more = {}) => ({ key, label, offset: o, size: 1, min: 0, max: D.MAX[o], section, group, control: 'knob', ...more, help: [more.help, ofUnit(o)].filter(Boolean).join(' ') });
const list = (names) => names.map((n, i) => [i, n]);
const LFO_HZ = 1 / (0.01008 * 256), TICK = 0.01008; // its clock: timer B of the first chip
const seconds = (s) => (s < 1 ? `${Math.round(s * 100) / 100} s` : `${s.toFixed(1)} s`);
const op = (n) => {
  const s = `op${n}`, p = (k, label, group, more) => param(at(n, k), `${s}_${k}`, label, s, `OP${n} ${group}`, more);
  return [
    p('multiple', 'Multiple', 'Pitch', { control: 'list', options: list(['.5', ...Array.from({ length: 15 }, (_, i) => String(i + 1))]) }),
    p('detune', 'Detune', 'Pitch', { control: 'list', options: [[0, '0'], [1, '+1'], [2, '+2'], [3, '+3'], [4, '0 (4)'], [5, '-1'], [6, '-2'], [7, '-3']] }),
    p('level', 'Level', 'Level', { help: 'At 0 only velocity and key follow count.' }),
    p('velocity', 'Velocity', 'Level', { help: 'Added to the level.' }),
    p('keyUp', 'Louder to the top', 'Level', { help: 'From key 36 to 99.' }),
    p('keyDown', 'Softer to the top', 'Level', { help: 'From key 36 to 99.' }),
    p('attack', 'Attack', 'Envelope', { help: 'Higher is faster; 0 stays silent.' }),
    p('decay', 'Decay 1', 'Envelope', { help: 'Higher is faster; 0 does not fall.' }),
    p('sustain', 'Sustain level', 'Envelope', { help: 'Where decay 2 takes over. Higher is louder.' }),
    p('decay2', 'Decay 2', 'Envelope', { help: 'While the key is held. Higher is faster; 0 holds.' }),
    p('release', 'Release', 'Envelope', { help: 'Higher is faster.' }),
    p('pedal', 'Release with pedal', 'Envelope', { help: 'Used when a key goes up while the sustain pedal is down. Higher is faster.' }),
    p('rateKey', 'Faster to the top', 'Envelope', { control: 'list', options: list(['0', '1', '2', '3']), help: 'High keys play faster envelopes.' }),
  ];
};
const flag = (bit, key, label, help) => ({ key, label, offset: AT.flags, size: 1, min: 0, max: 1, section: 'voice', group: 'Playing', control: 'switch', options: [[0, 'Off'], [1, 'On']], help: `${help} Bit ${bit} of number ${AT.flags} on the unit.`, get: (d) => (d[AT.flags] >> bit) & 1, set: (d, v) => { d[AT.flags] = (d[AT.flags] & ~(1 << bit)) | (v ? 1 << bit : 0); } });
export const PARAMS = [
  param(AT.algorithm, 'algorithm', 'Algorithm', 'voice', 'Algorithm', { control: 'list', options: list(['1', '2', '3', '4', '5', '6', '7', '8']) }),
  param(AT.feedback, 'feedback', 'Feedback', 'voice', 'Algorithm', { help: 'Of OP1.' }),
  param(AT.octave, 'octave', 'Octave', 'voice', 'Playing', { control: 'list', noRandom: true, options: [0, 1, 2, 3, 4, 5, 6, 7].map((v) => [v, `${v > 2 ? '+' : ''}${v - 2}`]), help: 'High keys stop at the top octave of the chip.' }),
  param(AT.double, 'double', 'Double', 'voice', 'Playing', { noRandom: true, format: (v) => (v ? `${(v * 6.25).toFixed(v % 4 ? 1 : 0)} cents` : 'Off'), help: 'Plays each key twice, the second one higher by this much. Takes two of the voices.' }),
  flag(0, 'mono', 'Mono', 'One voice for the channel.'),
  flag(1, 'glide', 'Glide pedal', 'CC 65 bends this program down a semitone while it is on, and lets it glide back.'),
  flag(2, 'output', 'Chip switch', 'Sets a switch output of the sound chip that plays it. What the unit does with it is not known.'),
  param(AT.lfoDepth, 'lfoDepth', 'Depth', 'voice', 'Vibrato'),
  param(AT.lfoSpeed, 'lfoSpeed', 'Speed', 'voice', 'Vibrato', { format: (v) => (v ? `${(v * LFO_HZ).toFixed(1)} Hz` : 'Stopped') }),
  param(AT.lfoDelay, 'lfoDelay', 'Delay', 'voice', 'Vibrato', { format: (v) => seconds(v * TICK), help: 'Before Depth starts. Pressure and the wheel act at once.' }),
  param(AT.touch, 'touch', 'Pressure and wheel', 'voice', 'Vibrato', { help: 'How much channel pressure and CC 1 add to Depth.' }),
  ...[1, 2, 3, 4].flatMap(op),
];

const levelOf = (d, n) => 1 - D.attenuation(d, n, 100, 60) / 127;
function levelGraph(d, n) {
  const points = Array.from({ length: 22 }, (_, i) => { const key = i ? 33 + 3 * i : 0; return { key, value: 127 - D.attenuation(d, n, 100, Math.max(36, key)) }; });
  return keyCurveGraph({ points, max: 127, caption: D.overruns(d, n) ? 'Too much: the sum runs over at velocity 127, and the level starts again from the other end. Lower one of the values.' : 'Level over the keys at velocity 100' });
}
const ALG_NOTE = 'The operators and how they connect: carriers on the output line, the others modulate the one below them. The loop is the feedback of OP1.';
const groupInfo = { Algorithm: { wide: true, note: ALG_NOTE, draw: ({ data }) => algorithmCard({ algorithms: D.ALGORITHMS, current: data[AT.algorithm] & 7, level: (n) => levelOf(data, n) }) } };
for (const n of [1, 2, 3, 4]) {
  groupInfo[`OP${n} Level`] = { draw: ({ data }) => levelGraph(data, n) };
  groupInfo[`OP${n} Envelope`] = { draw: ({ data }) => { const g = (k) => data[at(n, k)]; return eg4Graph({ ar: g('attack'), d1r: g('decay'), d1l: g('sustain'), d2r: g('decay2'), rr: Math.max(1, g('release')) }, 'Attack, decay 1, sustain level, decay 2, release'); } };
}

const live = new WeakSet(); // the connections on which the unit plays the edit program
const is = (n) => (raw) => { const m = parse(raw); return m?.kind === 'program' && m.n === n; };
/** Program n (1-99) of a bank. The unit answers from the bank that channel 1 plays. */
async function read(api, bank, n) {
  api.send([bankMsg(0, bank)]);
  return api.request(requestMsg(n), is(n), (raw) => parse(raw).data);
}
const toEdit = (d, ctx) => [programMsg(EDIT, d), ...play(0, EDIT, ctx)];
const BANKS = [[0, 'Memory'], [1, 'Factory 1'], [2, 'Factory 2'], [3, 'Factory 3'], [4, 'Factory 4']];

export const voiceObj = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: D.SIZE, cols: 2, init: D.initVoice, params: PARAMS, name: () => '',
  sections: [{ key: 'voice', label: 'Program' }, ...[1, 2, 3, 4].map((n) => ({ key: `op${n}`, label: `OP${n}` }))],
  layout: [{ group: 'Algorithm', wide: true }, { group: 'Playing' }, { group: 'Vibrato' }, ...[1, 2, 3, 4].flatMap((n) => ['Pitch', 'Level', 'Envelope'].map((g) => ({ group: `OP${n} ${g}` })))],
  groupInfo,
  galleries: [algorithmGallery({ algorithms: D.ALGORITHMS, param: 'algorithm', level: levelOf, note: ALG_NOTE })],
  note: 'Changes go to program 99, as on the unit\'s own panel, and are heard at the next key. Store keeps the program under another number.',
  warning: (ctx) => (ctx && live.has(ctx) ? null : 'Not in the unit yet: Send plays this program as number 99, or select one below with Edit.'),
  sendParam: (_p, _v, d) => programMsg(EDIT, d),
  sendAll: { label: 'Send', title: 'Into program 99, and plays it', memory: false, build: (d, ctx) => { if (ctx) live.add(ctx); return toEdit(d, ctx); } },
  toSyx: (d) => programMsg(EDIT, d),
  fromSyx: (msgs) => { for (const r of msgs) { const m = parse(r); if (m?.kind === 'program') return m.data; } return null; },
  receive: (raw) => { const m = parse(raw); return m?.kind === 'program' && m.n === EDIT ? m.data : null; },
  actions: [
    { label: 'Init', title: 'A plain sine on OP4', run: (api) => { const d = D.initVoice(); api.setData(d); live.add(api.ctx); api.send(toEdit(d, api.ctx)); } },
    { label: 'Factory program…', title: 'Puts a program of the memory back to the one of factory bank 1', sends: false, run: async (api) => {
      if (!api.needsConnection()) return false;
      const r = await api.form('Factory program', [{ key: 'n', label: 'Program', type: 'select', value: '1', options: Array.from({ length: PROGRAMS }, (_, i) => ({ value: String(i + 1), label: two(i + 1) })) }], 'Put back', 'This replaces the program in the memory of the DSE12.');
      if (!r) return false;
      api.send([restoreMsg(Number(r.n))]); api.toast(`Program ${two(r.n)} is the factory one again`, 'good', 3000); return false;
    } },
  ],
  slots: {
    label: 'Programs', banks: BANKS, count: PROGRAMS, slotLabel: (_b, i) => two(i + 1),
    note: (b) => (b === 4 ? 'The same programs as Factory 3 in this version. They have no names.' : b ? 'The unit gives its programs no names.' : 'Program 99 is the one that is edited. The unit gives its programs no names.'),
    recall: (b, i, ctx) => { live.delete(ctx); return play(b, i + 1, ctx); },
    fetch: async (api, b, i) => { const d = await read(api, b, i + 1); live.add(api.ctx); api.send(toEdit(d, api.ctx)); return d; },
    writable: (b) => b === 0,
    store: (_b, i, _ctx, d) => [programMsg(i + 1, d)],
    stored: async (api, b, i, d) => { const got = await read(api, b, i + 1), want = D.tidyVoice(d); return got.every((v, k) => v === want[k]); },
  },
  toCommon: D.toCommon, fromCommon: D.fromCommon,
};
voiceObj.generator = voiceGenerator(voiceObj, { algKey: 'algorithm', algorithms: D.ALGORITHMS, algAt: AT.algorithm, mask: 7, ops: 4 }, { exclude: ['output', 'glide'] });

// ------------------------------------------------------------------ MIDI channels
const C = { bank: 0, program: 1, lock: 2, volume: 3 }, WIDE = 4, GLIDE = 64, PEDAL = 65, VIBRATO = 66;
const ticks = (v) => v >> 1 || 256;
const channelParams = (c) => {
  const base = { section: `ch${c}`, group: `Channel ${c + 1}`, size: 1, min: 0, channel: c }, o = c * WIDE;
  return [
    { ...base, key: `c${c}_bank`, label: 'Bank', offset: o + C.bank, max: 4, options: BANKS, what: 'program', help: `CC 66 to 70` },
    { ...base, key: `c${c}_program`, label: 'Program', offset: o + C.program, max: 99, what: 'program', ...programList({ object: 'program', count: 100, label: (v) => (v ? two(v) : '00 (silent)'), slot: (v) => (v ? [0, v - 1] : null) }) },
    { ...base, key: `c${c}_lock`, label: 'Lock', offset: o + C.lock, max: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', what: 'program', help: 'The channel ignores program changes from a keyboard or sequencer (CC 71 to 75)' },
    { ...base, key: `c${c}_volume`, label: 'Volume', offset: o + C.volume, max: 127, control: 'knob', what: 'volume', help: 'CC 0. A bank select from a keyboard changes it too' },
  ];
};
const glideMsgs = (key, d, ctx) => [key === 'glideTime' ? cc(ch(ctx), 2, d[GLIDE]) : key === 'glidePedal' ? cc(ch(ctx), 65, d[PEDAL]) : cc(ch(ctx), 1, d[VIBRATO])];
const CHANNEL_PARAMS = [
  { key: 'glideTime', label: 'Glide time', offset: GLIDE, min: 0, max: 127, control: 'knob', section: 'common', group: 'Controllers', format: (v) => seconds(ticks(v) * 16 * TICK), help: 'CC 2, for all channels. 0 and 1 are the slowest' },
  { key: 'glidePedal', label: 'Glide pedal', offset: PEDAL, min: 0, max: 127, options: [[0, 'Up'], [127, 'Down']], control: 'switch', section: 'common', group: 'Controllers', help: 'CC 65: programs with Glide pedal on go a semitone down, and glide back when it goes up' },
  { key: 'vibrato', label: 'Modulation wheel', offset: VIBRATO, min: 0, max: 127, control: 'knob', section: 'common', group: 'Controllers', help: 'CC 1, on the channel of this editor' },
  ...Array.from({ length: 16 }, (_, c) => channelParams(c)).flat(),
];
const initChannels = () => { const d = new Uint8Array(67); for (let c = 0; c < 16; c++) d.set([0, 1, 0, 127], WIDE * c); d[GLIDE] = 6; return d; };
/** Bank, program and lock of a channel: a locked channel takes no program, so the lock comes last. */
const channelMsgs = (d, c) => { const [bank, n, lock] = d.subarray(WIDE * c); return [bankMsg(c, bank), [0xc0 | c, n], ...(lock ? [bankMsg(c, bank, 1)] : [])]; };
const volumeMsg = (d, c) => cc(c, 0, d[WIDE * c + C.volume]);
export const channelsObj = {
  key: 'channels', page: 'Channels', icon: '▤', label: 'Channels', size: 67, cols: 3, init: initChannels, params: CHANNEL_PARAMS, name: () => '', namesFrom: ['program'], mainlib: false, generator: false,
  sections: [{ key: 'common', label: 'Controllers' }, ...Array.from({ length: 16 }, (_, c) => ({ key: `ch${c}`, label: `Ch ${c + 1}` }))],
  note: 'The DSE12 receives on all 16 channels and shares its voices between them. It does not report these settings: a control is right once you move it or press Send all.',
  multi: {
    page: 'MIDI channels', label: 'Channels', count: 16, section: (c) => `ch${c}`, partLabel: (c) => `Channel ${c + 1}`, on: (c, d) => d[WIDE * c + C.program] > 0,
    columns: [{ label: 'Bank', params: ['Bank'] }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Lock', params: ['Lock'] }, { label: 'Volume', params: ['Volume'] }],
  },
  sendParam: (p, _v, d, ctx) => { if (p.what === 'program' && p.channel === ch(ctx)) live.delete(ctx); return p.what === 'program' ? channelMsgs(d, p.channel) : p.what === 'volume' ? volumeMsg(d, p.channel) : glideMsgs(p.key, d, ctx); },
  sendAll: { label: 'Send all', title: 'Bank, program, lock and volume of all channels, and the glide time', memory: false, needs: 'cc', build: (d, ctx) => { live.delete(ctx); return [...Array.from({ length: 16 }, (_, c) => [...channelMsgs(d, c), volumeMsg(d, c)]).flat(), ...glideMsgs('glideTime', d, ctx)]; } },
  actions: [
    { label: 'All notes off', title: 'CC 123 on every channel', sends: false, run: (api) => { if (api.needsConnection()) api.send(Array.from({ length: 16 }, (_, c) => cc(c, 123, 0))); return false; } },
    { label: 'Tuning to 0', title: 'Clears the tuning of the panel', sends: false, run: (api) => { if (api.needsConnection()) { api.send([[0xf6], cc(ch(api.ctx), 3, 0)]); api.toast('The tuning is 0. Keys that are held change at the next bend.', 'info', 4000); } return false; } },
  ],
};

// ------------------------------------------------------------------ demo mode: a DSE12 in memory, with programs of our own
function demoVoice(kind, i = 0) {
  const d = D.initVoice(), o = (n, x) => { for (const k in x) d[at(n, k)] = x[k]; };
  if (kind === 1) { d[AT.algorithm] = 4; d[AT.feedback] = 3; o(4, { decay: 8, decay2: 4, sustain: 10, release: 6 }); o(3, { multiple: 14, level: 30, velocity: 40, decay: 14, decay2: 6, sustain: 4 }); o(2, { level: 66, velocity: 25, detune: 1, decay: 8, decay2: 4, sustain: 10, release: 6 }); o(1, { multiple: 1, level: 36, velocity: 35, decay: 9, sustain: 8 }); }
  if (kind === 2) { d[AT.algorithm] = 7; o(1, { multiple: 1, level: 60 }); o(2, { multiple: 2, level: 58 }); o(3, { multiple: 3, level: 50 }); o(4, { multiple: 4, level: 40, velocity: 0 }); d[AT.touch] = 20; d[AT.lfoSpeed] = 17; }
  if (kind === 3) { d[AT.algorithm] = 4; o(4, { decay: 7, decay2: 5, sustain: 9, release: 4 }); o(3, { multiple: 7, level: 55, decay: 7, sustain: 6 }); o(2, { multiple: 2, level: 50, decay: 6, decay2: 5, sustain: 9, release: 4 }); o(1, { multiple: 11, level: 45, decay: 8, sustain: 5 }); }
  if (kind === 4) { d[AT.feedback] = 6; d[AT.flags] = 1; d[AT.octave] = 1; o(1, { level: 50, decay: 10, sustain: 8 }); o(2, { level: 40, decay: 12, sustain: 6 }); o(3, { level: 48, velocity: 30, decay: 13, sustain: 7 }); o(4, { release: 9 }); }
  d[AT.double] = (i >> 3) % 5; return d;
}
export function simulate() {
  const bank = (b) => Array.from({ length: 100 }, (_, i) => demoVoice((i + b) % 5, i + b)), rom = [null, bank(0), bank(1), bank(2), bank(2)];
  const st = { memory: rom[1].map((d) => Uint8Array.from(d)), rom, mode: new Uint8Array(16), program: new Uint8Array(16), volume: new Uint8Array(16).fill(127), glide: 6, pedal: 0, tune: 0 };
  return { state: st, handle(m) {
    const p = parse(m), c = m[0] & 15, kind = m[0] & 0xf0;
    if (p?.kind === 'program') st.memory[p.n] = p.data; else if (p?.kind === 'restore') st.memory[p.n] = Uint8Array.from(rom[1][p.n]);
    else if (p) return [programMsg(p.n, (st.mode[0] % 5 ? rom[st.mode[0] % 5] : st.memory)[p.n])];
    else if (kind === 0xc0) { if (st.mode[c] < 5) st.program[c] = m[1] >= 100 ? m[1] - 100 : m[1]; } else if (kind === 0xb0) {
      if (m[1] === 0) st.volume[c] = m[2]; else if (m[1] === 2) st.glide = m[2]; else if (m[1] === 65 && (m[2] === 0 || m[2] === 127)) st.pedal = m[2];
      else if (m[1] >= 66 && m[1] <= 75 && (m[2] === 0 || m[2] === 127)) st.mode[c] = m[1] - 66;
    } else if (m[0] === 0xf6) st.tune = 0;
    return [];
  } };
}

const describe = (raw) => { const m = parse(raw); return m ? `DSE12 ${{ program: 'program', request: 'request: program', restore: 'factory program back into' }[m.kind]} ${two(m.n)}` : null; };
const requestStep = (n) => ({ label: `Program ${two(n)}`, bytes: () => [bankMsg(0, 0), requestMsg(n)] });
export default {
  coverage: 'Edits, reads and stores all 99 programs and reads the four factory banks; bank, program, lock and volume of the 16 channels, glide and vibrato. Not over MIDI: the tuning (it can only be set to 0). Checked with its own program in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x42, 0x6f] }, deviceId: false, identity: false, minGap: 5,
  gapAfter: (m) => (m[0] === 0xf0 ? 4 : (m[0] & 0xf0) === 0xb0 && m[1] === 0 ? 38 : 16), // (it works out all 24 voices again at a volume; measured at 1 MHz)
  simulate, describe,
  recognise: (raw) => parse(raw)?.kind === 'program', isOwn: (raw) => parse(raw)?.kind === 'program', isRequest: (raw) => parse(raw)?.kind === 'request',
  unitSetup: [{ name: 'Cables', value: 'MIDI In and MIDI Out', where: 'Both to the interface', need: 'reading programs. Everything else works with MIDI In alone.', required: true, more: 'The DSE12 has no channel or SysEx setting: it receives on all channels.' }],
  libraryItems: (msgs) => msgs.flatMap((r, k) => { const m = parse(r); return m?.kind === 'program' ? [{ key: String(k), label: `Program ${two(m.n)}`, name: '', object: 'program', data: m.data, msgs: [r] }] : []; }),
  objects: [voiceObj, channelsObj],
  requests: Array.from({ length: PROGRAMS }, (_, i) => requestStep(i + 1)),
  fullDump: Array.from({ length: PROGRAMS }, (_, i) => ({ ...requestStep(i + 1), accept: is(i + 1), expect: 1, seconds: 0.06, retry: 2, timeout: 1500, group: 'Programs', entry: 'Programs' })),
  midiNotes: [
    'It does not check whose SysEx it gets: a message of another unit on the same cable can change its programs. Give it a MIDI output of its own.',
    'CC 0 is the volume here. A keyboard that sends bank selects can make a channel silent.',
    'Pitch bend moves four semitones up and down.',
    'A MIDI reset (FF) restarts the unit; its programs stay.',
    'It ignores polyphonic pressure, clock and song messages.',
  ],
};
export const _test = { live, V, AT, at, C, WIDE, GLIDE, demoVoice, read, toEdit };
