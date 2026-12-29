// Yamaha P-100 (1992): its whole setup and the two program change tables, read and written as dumps, changed live setting by setting. From its manual
// alone (fromDocs): docs/devices/yamaha-p-100.md.
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from), MODEL = 0x2a, ZEROS = new Array(16).fill(0);
export const VOICES = ['Piano 1', 'Piano 2', 'E.Piano 1', 'E.Piano 2', 'Clavinova Tone', 'Vibes', 'Strings', 'Organ', 'Bass 1', 'Bass 2'];
const list = (...l) => ({ options: l.map((x, i) => [i, x]) }), voice = { options: VOICES.map((x, i) => [i, `${i + 1} ${x}`]) }, ONOFF = { ...list('Off', 'On'), control: 'switch' };
const signed = (mid, unit = '') => ({ format: (v) => `${v > mid ? '+' : ''}${v - mid}${unit}`, parse: (t) => { const x = Number.parseInt(t, 10); return Number.isFinite(x) ? x + mid : null; } });
const SEMI = { min: 40, max: 88, def: 64, ...signed(64, ' semitones') }, BALANCE = { min: 48, max: 79, def: 64, ...signed(64), help: 'Up: more of the main voice' }, CURVE = list('Normal', 'Soft', 'Hard', 'Fixed');
const channels = (...more) => ({ options: [...range(16).map((i) => [i, String(i + 1)]), [16, 'Off'], ...more] }), OMNI = [17, 'All'];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], KEYS = { options: range(128).map((n) => [n, `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`]) };
const REVERBS = list('Off', 'Room', 'Stage', 'Hall'), MODULATIONS = list('Off', 'Chorus', 'Symphonic', 'Tremolo');
/** The factory's effects (page 45): reverb and depth, modulation and depth. */
const EFFECTS = [[2, 2, 0, 3], [1, 3, 0, 2], [1, 3, 2, 3], [3, 3, 1, 4], [2, 5, 2, 2], [2, 2, 3, 4], [3, 5, 0, 1], [1, 3, 3, 4], [1, 3, 0, 3], [1, 3, 1, 2]];

/** Table 1-1 by its place in the dump: the table prints the number 1A twice, and the dump counts 00 to 37. */
const SETUP = [
  [0, 'Voices', 'Transpose', SEMI, 76, 'Main voice'], [1, 'Unit', 'Master Tuning', { min: 0, max: 127, ...signed(64), help: 'A step is about 0.78 cents' }, 64], [2, 'Unit', 'Master Volume', {}, 127], [3, 'Voices', 'Mode', list('Single', 'Dual', 'Split'), 0],
  [5, 'MIDI', 'Program Change Channel', channels(OMNI), 0], [6, 'MIDI', 'Transmit Channel', channels(), 0], [7, 'MIDI', 'Receive Channel', channels(OMNI), 0], [8, 'MIDI', 'Local Control', ONOFF, 1], [9, 'MIDI', 'MIDI Merge', { ...ONOFF, help: 'On: the unit sends no dump' }, 0],
  [10, 'MIDI', 'Bulk Protect', { ...list('Off', 'Bulk', 'On'), help: 'On: the unit takes nothing from this editor' }, 0], [13, 'Unit', 'Pitch Bend Range', { max: 12, format: (v) => `${v} semitones` }, 2], [16, 'Unit', 'Modulation Wheel', ONOFF, 1], [17, 'Dual', 'Detune', { max: 7 }, 0],
  [18, 'Voices', 'Main Volume', {}, 127], [19, 'Voices', 'Sub Volume', {}, 127], [20, 'Dual', 'Balance', BALANCE, 64], [21, 'Split', 'Balance', BALANCE, 64], [22, 'Dual', 'Sub Voice', voice, 6], [23, 'Split', 'Sub Voice', voice, 8], [24, 'Voices', 'Main Voice', voice, 0], [25, 'Voices', 'Transpose On', ONOFF, 0],
  [26, 'MIDI', 'Main MIDI Transpose', SEMI, 76], [27, 'MIDI', 'Sub MIDI Transpose', SEMI, 64], [28, 'Dual', 'Sub Transpose', SEMI, 76], [29, 'Split', 'Sub Transpose', SEMI, 64], [30, 'Split', 'Split Point', KEYS, 48], [31, 'Split', 'Main Voice Area', list('Lower', 'Upper'), 1],
  [32, 'MIDI', 'MIDI Velocity Curve', CURVE, 0], [33, 'Unit', 'Velocity Curve', CURVE, 0], [34, 'Unit', 'CS Slider', { control: 'number', help: 'The function by number: the manual does not print which number is which' }, 7], [35, 'Unit', 'Foot Controller', { control: 'number', help: 'The function by number: the manual does not print which number is which' }, 0],
];
const setupInit = () => { const d = new Uint8Array(56); for (const [at, , , , v] of SETUP) d[at] = v; EFFECTS.forEach(([r, rd, m, md], i) => { d[36 + i] = (r << 4) | m; d[46 + i] = (rd << 4) | md; }); return d; };
const nib = (offset, high) => ({ offset, get: (d) => (high ? d[offset] >> 4 : d[offset]) & 7, set: (d, v) => { d[offset] = high ? (d[offset] & 0x0f) | (v << 4) : (d[offset] & 0x70) | v; } });
const setupParams = [
  ...SETUP.map(([at, group, label, o]) => ({ key: `s${at}`, section: 'setup', group, label, offset: at, min: 0, max: o.options ? undefined : 127, ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'def')) })),
  ...VOICES.flatMap((name, i) => [['Reverb', 36, true, REVERBS], ['Reverb Depth', 46, true, { min: 0, max: 7 }], ['Modulation', 36, false, MODULATIONS], ['Modulation Depth', 46, false, { min: 0, max: 7 }]].map(([label, base, high, o]) => ({ key: `e${i}_${label.replace(/\W/g, '')}`, section: 'effects', group: name, label, ...o, ...nib(base + i, high) }))),
];

const KINDS = {
  setup: { group: 0, tag: 'SY', size: 56, first: 0 }, transmit: { group: 0x0e, tag: 'PT', size: 20 }, receive: { group: 0x0f, tag: 'PR', size: 128 },
};
const header = (tag) => [...`SK  2306${tag}`].map((c) => c.charCodeAt(0)), sum = (l) => (128 - (l.reduce((a, b) => a + b, 0) & 127)) & 127, dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const askFor = (kind, ctx) => [0xf0, 0x43, 0x20 | dev(ctx), 0x7a, ...header(KINDS[kind].tag), ...ZEROS, 0xf7];
export const dumpOf = (kind, d, ctx) => { const body = [...header(KINDS[kind].tag), ...ZEROS, ...d]; return [0xf0, 0x43, dev(ctx), 0x7a, body.length >> 7, body.length & 127, ...body, sum(body), 0xf7]; };
/** A dump: { kind, data }, or null. The two characters after SK are blanks (the manual draws them as lines). */
export function readDump(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x43 || raw[2] & 0xf0 || raw[3] !== 0x7a || String.fromCharCode(raw[6], raw[7]) !== 'SK' || String.fromCharCode(...Array.from(raw).slice(10, 14)) !== '2306') return null;
  const tag = String.fromCharCode(raw[14], raw[15]), kind = Object.keys(KINDS).find((k) => KINDS[k].tag === tag); if (!kind || raw.length !== KINDS[kind].size + 34) return null;
  const body = Array.from(raw).slice(6, -2); return sum(body) === raw.at(-2) ? { kind, data: Uint8Array.from(body.slice(26)) } : null;
}
const change = (kind, n, v, ctx, high = 0) => [0xf0, 0x43, 0x10 | dev(ctx), MODEL, KINDS[kind].group, 0, 0, n, high, v, 0xf7];
/** A single setting: { kind, n, high, v }, or null. */
function readChange(raw) {
  if (raw?.length !== 11 || raw[0] !== 0xf0 || raw[1] !== 0x43 || (raw[2] & 0xf0) !== 0x10 || raw[3] !== MODEL) return null;
  const kind = Object.keys(KINDS).find((k) => KINDS[k].group === raw[4]); return kind ? { kind, n: raw[7], high: raw[8], v: raw[9] } : null;
}
function receiver(kind) {
  return (raw, d) => {
    const b = readDump(raw); if (b) return b.kind === kind ? b.data : null;
    const c = readChange(raw); if (c?.kind !== kind) return null; const o = Uint8Array.from(d);
    if (kind === 'transmit') { if (c.n > 9) return null; o[2 * c.n] = c.high; o[2 * c.n + 1] = c.v; } else { if (c.n >= o.length) return null; o[c.n] = c.v; }
    return o;
  };
}
const transmitInit = () => Uint8Array.from(VOICES.flatMap((_, i) => [0, i])), receiveInit = () => Uint8Array.from({ length: 128 }, (_, i) => (i < 10 ? i : 127));
const LABEL = { setup: 'Setup', transmit: 'Program change transmit table', receive: 'Program change receive table' }, INIT = { setup: setupInit, transmit: transmitInit, receive: receiveInit };
const pcParams = VOICES.flatMap((name, i) => [
  { key: `t${i}`, group: `${i + 1} ${name}`, label: 'Program', offset: 2 * i + 1, options: range(128).map((n) => [n, String(n + 1)]) }, { key: `t${i}off`, group: `${i + 1} ${name}`, label: 'Send', offset: 2 * i, options: [[0, 'On'], [1, 'Off']] },
]);
const rxParams = range(128).map((n) => ({ key: `r${n}`, group: `Programs ${16 * (n >> 4) + 1}-${16 * (n >> 4) + 16}`, label: `Program ${n + 1}`, offset: n, options: [[127, 'Off'], ...voice.options], get: (d) => (d[n] > 9 ? 127 : d[n]), set: (d, v) => { d[n] = v; } }));

const object = (key, o) => ({
  key, label: LABEL[key], size: KINDS[key].size, init: INIT[key], autoLoad: true, mainlib: false, name: () => '', receive: receiver(key),
  fetch: async (api) => { const raw = await api.request(askFor(key, api.ctx), (r) => readDump(r)?.kind === key, (r) => r); return readDump(raw).data; },
  sendAll: { label: 'Send to P-100', title: 'Writes this page to the unit. It keeps it', memory: false, build: (d, ctx) => [dumpOf(key, d, ctx)] },
  toSyx: (d, ctx) => [dumpOf(key, d, ctx)], fromSyx: (msgs) => msgs.map(readDump).find((x) => x?.kind === key)?.data ?? null, ...o,
});
export default {
  fromDocs: true, sysex: { manufacturer: [0x43], deviceIdDefault: 0 }, identity: false, minGap: 10,
  coverage: 'Reads and edits everything the P-100 sends: voices, dual and split, the effects of the ten voices, tuning, keyboard and MIDI settings, and both program change tables. The buttons that MIDI can press are not here: the settings do the same. Made from its manual, not checked on a unit.',
  gapAfter: (raw) => (readDump(raw) ? 300 : 0),
  unitSetup: [
    { name: 'HOST SELECT', value: 'MIDI', where: 'HOST SELECT switch', need: 'the MIDI connectors.', required: true },
    { name: 'Bulk protect', value: 'Off', where: '[MIDI] held, then [PROTECT]', need: 'everything this editor sends.', required: true },
    { name: 'MIDI merge', value: 'Off', where: '[MIDI] held, then [MERGE]', need: 'the unit to send its dumps.', required: true },
    { name: 'Transmit and receive channel', value: 'The device ID here plus 1', where: '[MIDI] held, then [CHANNEL]', need: 'the unit to accept and answer messages.', required: true, more: 'The unit uses its MIDI channels as the device number: channel 1 is ID 0. Do not set one of them to off.' },
  ],
  recognise: (raw) => !!readDump(raw), isOwn: (raw) => !!readDump(raw) || (raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[3] === MODEL), isRequest: (raw) => raw?.length === 31 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a,
  describe: (raw) => { const b = readDump(raw), c = readChange(raw); return b ? `P-100 ${LABEL[b.kind].toLowerCase()}` : c ? `P-100 ${LABEL[c.kind].toLowerCase()}, setting ${c.n} = ${c.v}` : null; },
  libraryItems: (msgs) => msgs.map(readDump).filter(Boolean).map((b, i) => ({ key: `${b.kind}${i}`, label: LABEL[b.kind], name: '', object: b.kind, data: b.data, msgs: [dumpOf(b.kind, b.data)] })),
  simulate() {
    const st = Object.fromEntries(Object.keys(KINDS).map((k) => [k, INIT[k]()])), rx = Object.fromEntries(Object.keys(KINDS).map((k) => [k, receiver(k)]));
    return { state: st, handle(raw) {
      if (raw[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x20 && raw[3] === 0x7a) { const tag = String.fromCharCode(raw[12], raw[13]), k = Object.keys(KINDS).find((x) => KINDS[x].tag === tag); return k ? [dumpOf(k, st[k], { deviceId: raw[2] & 15 })] : null; }
      let hit = false; for (const k in KINDS) { const d = rx[k](raw, st[k]); if (d) { st[k] = d; hit = true; } } return hit || raw[0] !== 0xf0 ? [] : null;
    } };
  },
  requests: Object.keys(KINDS).map((k) => ({ label: LABEL[k], bytes: (ctx) => askFor(k, ctx) })),
  fullDump: Object.keys(KINDS).map((k) => ({ entry: 'Settings', group: 'Settings', label: LABEL[k], bytes: (ctx) => [askFor(k, ctx)], timeout: 2000, seconds: 0.5, accept: (raw) => readDump(raw)?.kind === k, expect: (l) => l.length > 0 })),
  objects: [
    object('setup', { page: 'Setup', icon: '◆', cols: 3, params: setupParams, sections: [{ key: 'setup', label: 'Setup' }, { key: 'effects', label: 'Effects of the voices' }], sendParam: (p, _v, d, ctx) => change('setup', p.offset, d[p.offset], ctx) }),
    object('transmit', { page: 'Programs sent', icon: '⇥', cols: 3, params: pcParams, sendParam: (p, _v, d, ctx) => { const n = p.offset >> 1; return change('transmit', n, d[2 * n + 1], ctx, d[2 * n]); }, note: 'What each voice button sends.' }),
    object('receive', { page: 'Programs received', icon: '◇', cols: 2, params: rxParams, sendParam: (p, _v, d, ctx) => change('receive', p.offset, d[p.offset], ctx), note: 'Which voice a received program change selects. It needs a program change channel other than Off.' }),
  ],
  _test: { askFor, dumpOf, readDump, setupInit },
};
