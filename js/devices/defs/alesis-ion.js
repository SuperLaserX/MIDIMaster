// Alesis Ion (2003, 8-voice analog modelling synthesizer, OS 1.06). alesis-ion-params.js holds every setting's place, text and
// number, alesis-ion-data.js the texts from the unit's OS, alesis-ion-common.js the SysEx container, alesis-ion-program.js the
// Program page shared with the Micron, alesis-ion-translate.js the Head Library translators. Everything was taken from the OS
// and checked by running it (tools/alesis/emu/check_ion.mjs, docs/devices/alesis-ion.md).
//
// SysEx F0 00 00 0E 22 <op> <bank> <x> <number> [content] F7, no device ID:
//   01 b 0 n / 41 b 0 n   program n of bank b (0 red, 1 green, 2 blue, 3 user; 315 bytes); 01 b 1 0 / 41 b 1 0 the whole bank
//   01 4 0 p / 41 4 0 p   edit buffer of part p (0-3 = A-D)
//   02 0 0 n / 42 0 0 n   setup n (126 bytes); 40 all 64 setups, 41 the setup edit buffer        03  four banks and the setups
// Other messages with this header hold an OS: the editor never sends them. A program's settings change live by NRPN on its
// part's MIDI channel; the few without a number, and all settings of a setup, go as a new edit buffer.
import { charRange } from '../generic/namefield.js';
import { programModel } from './alesis-ion-program.js';
import { PROGRAM_SIZE, codec } from './alesis-ion-params.js';
import { ION, isUnit, request, dump, content, nameAt, putName, nrpn, nrpnReader, followPanel, NAME_LENGTH } from './alesis-ion-common.js';
import { ionTranslator } from './alesis-ion-translate.js';
import { ION_CC } from './alesis-ion-data.js';

const SETUP_SIZE = 126, PARTS = 4, COUNT = 128, SETUPS = 64, USER = 3, EDIT = 4, ALL_SETUPS = 0x40, SETUP_EDIT = 0x41;
const BANKS = [[0, 'Red'], [1, 'Green'], [2, 'Blue'], [3, 'User']], PART = 'ABCD';
const pp3 = (v) => String(v).padStart(3, '0'), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const { u8, s8 } = codec;
const NAME_HELP = '14 characters: letters, digits, spaces and signs', NAME_CHARS = charRange(32, 126);
const getName = (d) => nameAt(d, 0), setName = (d, t) => putName(d, 0, t);

// ---------------------------------------------------------------- messages
export const msg = {
  program: (b, n) => request(ION, 0x41, [b, 0, n]), bank: (b) => request(ION, 0x41, [b, 1, 0]), setup: (n) => request(ION, 0x42, [0, 0, n]),
  programDump: (b, n, d) => dump(ION, 0x01, [b, 0, n], d), bankDump: (b, d) => dump(ION, 0x01, [b, 1, 0], d), setupDump: (n, d) => dump(ION, 0x02, [0, 0, n], d),
};
const isDump = (raw, op, b, x, n) => isUnit(raw, ION) && raw[5] === op && raw[6] === b && raw[7] === x && raw[8] === n && raw.length > 100;
const SIZES = { 0x01: [PROGRAM_SIZE, PROGRAM_SIZE * COUNT], 0x02: [SETUP_SIZE, SETUP_SIZE * SETUPS], 0x03: [4 * PROGRAM_SIZE * COUNT + SETUP_SIZE * SETUPS] };
/** A dump's data when it is a whole one of programs or setups. */
const sound = (raw) => { const s = isUnit(raw, ION) && SIZES[raw[5]]; if (!s || raw.length < 100) return null; const d = content(raw); return d && s.includes(d.length) ? d : null; };
const isRequest = (raw) => isUnit(raw, ION) && raw.length === 10 && (raw[5] === 0x41 || raw[5] === 0x42);
const data = (raw) => { const d = content(raw); if (!d) throw new Error('The dump arrived damaged: read again'); return d; };
const many = (d, size) => Array.from({ length: d.length / size }, (_, i) => d.slice(i * size, (i + 1) * size));

// ---------------------------------------------------------------- parts and their channels
const unit = { part: 0 };
const partAt = (p) => 15 + 27 * p;
const setupOf = (ctx) => (ctx?.loaded?.has?.('setup') ? ctx.data?.setup : null);
const channelOf = (ctx, p = unit.part) => { const s = setupOf(ctx); return s ? (s[partAt(p) + 3] || 1) - 1 : ctx?.channel ?? 0; };
/** NRPN reaches every part on the channel, and no part that is "local only": then the edit buffer goes instead. */
function alone(ctx) {
  const s = setupOf(ctx);
  if (!s) return true;
  const me = partAt(unit.part);
  return s[me + 4] !== 1 && !Array.from({ length: PARTS }, (_, p) => partAt(p)).some((b) => b !== me && s[b + 5] && s[b + 3] === s[me + 3]);
}
const sendBuffer = (d) => msg.programDump(EDIT, unit.part, d);
const change = (list, ctx, d) => (list && alone(ctx) ? list.flatMap(([n, v]) => nrpn(channelOf(ctx), n, v)) : sendBuffer(d));
const M = programModel('ion', change);

// ---------------------------------------------------------------- the setup
const semi = (v) => `${v > 0 ? '+' : ''}${v}`;
const key = (v) => `${v} (${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1})`; // the unit shows the number alone
const ONOFF = [[0, 'off'], [1, 'on']];
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i + 1, `${i + 1}`]);
const programName = (ctx, b, n) => ctx?.names?.program?.get?.(`${b}:${n}`) ?? '';
const PART_ROWS = [
  ['on', 'Part', 'Part', u8(5), { options: ONOFF }], ['bank', 'Bank', 'Part', u8(0), { options: BANKS, relayout: true }], ['program', 'Program', 'Part', u8(1), { options: Array.from({ length: COUNT }, (_, i) => [i, pp3(i)]) }],
  ['channel', 'MIDI channel', 'Part', u8(3), { options: CHANNELS }], ['local', 'MIDI / local', 'Part', u8(4), { options: [[0, 'midi only'], [1, 'local only'], [2, 'midi+local'], [3, 'midi receive only']] }],
  ['level', 'Level', 'Output', u8(9), { min: 0, max: 100, format: (v) => `${v} %` }], ['pan', 'Pan', 'Output', s8(12), { min: -100, max: 100, format: (v) => (v ? `${Math.abs(v)}% ${v < 0 ? 'L' : 'R'}` : 'center') }],
  ['out', 'Main / aux', 'Output', s8(10), { min: -100, max: 100, format: (v) => (v ? `${Math.abs(v)}% ${v < 0 ? 'main' : 'aux'}` : 'center') }], ['fx', 'Effect mix', 'Output', s8(11), { min: -100, max: 100, format: (v) => (v ? `${Math.abs(v)}% ${v < 0 ? 'dry' : 'wet'}` : '50-50%'), help: 'The effect is that of part A' }],
  ['low', 'Lowest key', 'Keyboard', u8(6), { min: 0, max: 127, format: key }], ['high', 'Highest key', 'Keyboard', u8(7), { min: 0, max: 127, format: key }],
  ['octave', 'Octave', 'Keyboard', s8(8), { min: -3, max: 3, format: semi }], ['transpose', 'Transpose', 'Keyboard', s8(2), { min: -12, max: 12, format: (v) => `${semi(v)} semi` }],
  ...[['wheel', 'Pitch wheel', 15], ['m1', 'M1 wheel', 16], ['m2', 'M2 wheel', 17], ['sus', 'Sustain pedal', 13], ['exp', 'Expression pedal', 14]].map(([k, l, at]) => [k, l, 'Controllers', u8(at), { options: ONOFF }]),
];
const SETUP_PARAMS = Array.from({ length: PARTS }, (_, p) => PART_ROWS.map(([key, label, group, where, spec]) => {
  const at = partAt(p), sub = (d) => d.subarray(at, at + 27);
  const x = { key: `p${p}.${key}`, label, group, section: `p${p}`, offset: at + where.at, ...spec, get: (d) => where.get(sub(d)), set: (d, v) => where.set(sub(d), v), send: (_v, _c, d) => msg.setupDump(SETUP_EDIT, d) };
  if (key === 'program') x.dynamic = (d, ctx) => ({ options: Array.from({ length: COUNT }, (_, i) => [i, `${pp3(i)} ${programName(ctx, d[at], i)}`.trimEnd()]) });
  if (key === 'fx' && !p) x.dynamic = () => ({ hidden: true }); // part A's mix is its program's
  return x;
})).flat();
function initSetup() {
  const d = new Uint8Array(SETUP_SIZE); setName(d, 'Init');
  for (let p = 0; p < PARTS; p++) d.set([0, 0, 0, p + 1, 2, p ? 0 : 1, 0, 127, 0, 80, 0, 0x9c, 0, 1, 1, 1, 1, 1], partAt(p));
  return d;
}

// ---------------------------------------------------------------- reading
const ask = (api, bytes, match, timeout = 0) => (timeout && api.g?.client?.request ? api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout }).then((r) => data(r.raw ?? r)) : api.request(bytes, match, data));
const readProgram = (api, b, n) => ask(api, msg.program(b, n), (raw) => isDump(raw, 0x01, b, 0, n));
const readSetup = (api, n) => ask(api, msg.setup(n), (raw) => isDump(raw, 0x02, 0, 0, n));
const BANK_MS = 15000;
const choose = (channel, b, n) => [[0xb0 | channel, 0, b], [0xb0 | channel, 32, b], [0xc0 | channel, n]];

// ---------------------------------------------------------------- following the panel
const read = nrpnReader();
/** A knob of the unit, sent as NRPN or as a controller (its "panel send midi" setting). */
const follow = followPanel((g, raw) => {
  const d = g.objectData?.program;
  if (!d || !g.loadedKeys?.has?.('program') || (raw[0] & 0xf0) !== 0xb0) return null;
  let r = read(raw);
  if (!r) { const cc = ION_CC[raw[1]]; if (cc) r = { channel: raw[0] & 15, number: cc[0], value: (raw[2] - (cc[2] ? 64 : 0)) * (1 << cc[1]) }; }
  return r && r.channel === channelOf(g.ctx) && M.take(d, r.number, r.value) ? 'program' : null;
});

// ---------------------------------------------------------------- demo mode: a unit answering as its OS does
function simulate() {
  const some = (text, k) => { const d = M.init(); setName(d, text); M.rowOf.get('f1.freq').set(d, 300 + ((k * 97) % 600)); M.rowOf.get('e1.r').set(d, (k * 31) % 200); M.rowOf.get('o1.wave').set(d, k % 3); return d; };
  const st = { banks: BANKS.map(([b, t]) => Array.from({ length: COUNT }, (_, n) => some(`${t} ${pp3(n)}`, b * 40 + n))), setups: Array.from({ length: SETUPS }, (_, n) => { const d = initSetup(); setName(d, `Setup ${n}`); return d; }), protect: true };
  st.setup = initSetup(); st.parts = Array.from({ length: PARTS }, () => Uint8Array.from(st.banks[0][0])); st.bank = Array(16).fill(0);
  const takes = Array.from({ length: PARTS }, () => nrpnReader()), join = (l) => { const out = new Uint8Array(l.length * l[0].length); l.forEach((d, i) => out.set(d, i * d.length)); return out; };
  const load = (p) => { st.parts[p] = Uint8Array.from(st.banks[st.setup[partAt(p)]]?.[st.setup[partAt(p) + 1]] ?? st.banks[0][0]); };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) {
        if (!isUnit(b, ION)) return null;
        const [op, a, x, n] = b.slice(5, 9);
        if (op === 0x41 && b.length === 10) return a === EDIT ? (n < PARTS ? [msg.programDump(EDIT, n, st.parts[n])] : []) : a > USER ? [] : [x ? msg.bankDump(a, join(st.banks[a])) : msg.programDump(a, n, st.banks[a][n])];
        if (op === 0x42 && b.length === 10) return n > SETUP_EDIT ? [] : [msg.setupDump(n, n === SETUP_EDIT ? st.setup : n === ALL_SETUPS ? join(st.setups) : st.setups[n])];
        const d = sound(b);
        if (!d) return [];
        const open = (bank) => bank === USER || !st.protect;
        if (op === 0x01) { if (a === EDIT && n < PARTS) st.parts[n] = d; else if (a <= USER && open(a)) { if (x) st.banks[a] = many(d, PROGRAM_SIZE); else st.banks[a][n] = d; } }
        if (op === 0x02) { if (n === SETUP_EDIT) { st.setup = d; for (let p = 0; p < PARTS; p++) load(p); } else if (n === ALL_SETUPS) st.setups = many(d, SETUP_SIZE); else if (n < SETUPS) st.setups[n] = d; }
        return [];
      }
      const c = b[0] & 15, s = b[0] & 0xf0, on = Array.from({ length: PARTS }, (_, p) => p).filter((p) => st.setup[partAt(p) + 3] === c + 1 && st.setup[partAt(p) + 4] !== 1);
      if (s === 0xb0 && b[1] === 0) st.bank[c] = b[2];
      else if (s === 0xb0) on.forEach((p) => { const r = takes[p](b); if (r) M.take(st.parts[p], r.number, r.value); });
      else if (s === 0xc0 && st.bank[c] <= USER) on.forEach((p) => { st.setup[partAt(p)] = st.bank[c]; st.setup[partAt(p) + 1] = b[1]; load(p); });
      return [];
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
const placeText = (op, a, x, n) => (op === 1 ? (a === EDIT ? `program (part ${PART[n] ?? n})` : x ? `bank ${BANKS[a]?.[1] ?? a}` : `program ${BANKS[a]?.[1] ?? a} ${pp3(n)}`) : n === SETUP_EDIT ? 'setup (edit buffer)' : n === ALL_SETUPS ? 'all setups' : `setup ${pp3(n)}`);
function describe(raw) {
  if (!isUnit(raw, ION)) return null;
  const [op, a, x, n] = raw.slice(5, 9);
  if (isRequest(raw)) return `Ion request: ${placeText(op & 3, a, x, n)}`;
  const d = sound(raw);
  if (!d) return 'Ion message';
  return op === 3 ? 'Ion: all programs and setups' : `Ion ${placeText(op, a, x, n)}${d.length <= PROGRAM_SIZE ? ` "${getName(d)}"` : ''}`;
}
function libraryItems(msgs) {
  const programs = (b, l) => l.map((d, n) => ({ key: `p${b}.${n}`, label: `Program ${BANKS[b][1]} ${pp3(n)}`, name: getName(d), object: 'program', data: d, msgs: [msg.programDump(b, n, d)] }));
  const setups = (l) => l.map((d, n) => ({ key: `s${n}`, label: `Setup ${pp3(n)}`, name: getName(d), object: 'setup', data: d, msgs: [msg.setupDump(n, d)] }));
  return msgs.flatMap((raw, i) => {
    const d = sound(raw), [op, a, x, n] = raw.slice(5, 9);
    if (!d) return [{ key: `o${i}`, label: describe(raw) || 'Other message', name: '', object: null, msgs: [raw] }];
    if (op === 3) return [...BANKS.flatMap(([b]) => programs(b, many(d.subarray(b * PROGRAM_SIZE * COUNT, (b + 1) * PROGRAM_SIZE * COUNT), PROGRAM_SIZE))), ...setups(many(d.subarray(4 * PROGRAM_SIZE * COUNT), SETUP_SIZE))];
    if (op === 1 && d.length > PROGRAM_SIZE && a <= USER) return programs(a, many(d, PROGRAM_SIZE));
    if (op === 2 && d.length > SETUP_SIZE) return setups(many(d, SETUP_SIZE));
    const own = op === 1 ? a <= USER : n < SETUPS;
    return [{ key: own ? (op === 1 ? `p${a}.${n}` : `s${n}`) : `e${i}`, label: placeText(op, a, x, n).replace(/^\w/, (c) => c.toUpperCase()), name: getName(d), object: op === 1 ? 'program' : 'setup', data: d, msgs: [raw] }];
  });
}
/** The parts of a setup as the Head Library knows them, and back. */
const commonParts = {
  max: PARTS, valid: (d) => d.length === SETUP_SIZE,
  read: (d) => Array.from({ length: PARTS }, (_, p) => { const x = partAt(p), s = (o) => (d[x + o] << 24) >> 24; return { on: !!d[x + 5], channel: d[x + 3] - 1, program: d[x] * COUNT + d[x + 1], level: d[x + 9] / 100, pan: s(12) / 100, transpose: 12 * s(8) + s(2), fine: 0, low: d[x + 6], high: d[x + 7] }; }),
  build(parts, base, r) {
    const d = base?.length === SETUP_SIZE ? Uint8Array.from(base) : initSetup();
    for (let p = 0; p < PARTS; p++) {
      const x = partAt(p), q = parts[p], t = Math.max(-48, Math.min(48, Math.round(q?.transpose || 0))), oct = Math.max(-3, Math.min(3, Math.round(t / 12)));
      d[x + 5] = q && q.on !== false ? 1 : 0;
      if (!q) continue;
      if (t !== (q.transpose || 0)) r.approximated.push('Transpose limited to 48 semitones');
      if (Number.isInteger(q.channel)) d[x + 3] = (q.channel & 15) + 1;
      if (typeof q.level === 'number') d[x + 9] = Math.round(Math.max(0, Math.min(1, q.level)) * 100);
      if (typeof q.pan === 'number') d[x + 12] = Math.round(Math.max(-1, Math.min(1, q.pan)) * 100) & 255;
      d[x + 8] = oct & 255; d[x + 2] = (t - 12 * oct) & 255; d[x + 6] = q.low ?? 0; d[x + 7] = q.high ?? 127;
    }
    return d;
  },
};
const T = ionTranslator({ unit: 'ion', model: M, id: 'alesis-ion', title: 'Ion', getName, setName, setup: commonParts });
const neverSend = (raw) => (isUnit(raw, ION) && !isRequest(raw) && !sound(raw) ? 'a message for the Ion that is no program or setup (it may hold an OS)' : null);
const first = (msgs, op, size) => { for (const m of msgs) { const d = m[5] === op ? sound(m) : null; if (d) return d.slice(0, size); } return null; };
const step = (label, bytes, match, entry, seconds) => ({ label, bytes: () => bytes, accept: (raw) => match(raw) && !!sound(raw), expect: 1, timeout: seconds * 1000 + 5000, retry: 1, entry, group: entry, seconds });

const def = {
  coverage: 'Edits every setting of the Ion\'s programs (oscillators, FM, sync, filters, mixer, drive, envelopes, LFOs, sample and hold, modulation, tracking generator, effect, arpeggiator) and of its setups of four parts, for all four banks. Knobs of the panel show in the editor. The unit\'s global settings can only be set on the unit.',
  sysex: { manufacturer: [0x00, 0x00, 0x0e], model: ION },
  deviceId: false,
  identity: false,
  minGap: 0,
  // the unit shows a message for a second after every dump and does nothing else in that time
  gapAfter: (b) => (!isUnit(b, ION) || isRequest(b) ? 0 : b.length > 1000 ? 4000 : 1200),
  describe,
  recognise: (raw) => !!sound(raw),
  isOwn: (raw) => isUnit(raw, ION),
  isRequest,
  neverSend, skipOnSend: neverSend,
  simulate,
  status: (g) => { follow(g); return []; },
  libraryItems,
  unitSetup: [
    { name: 'rgb write protect', value: 'off', where: 'GLOBAL pages', need: 'Store in the red, green and blue banks.', more: 'While it is on, the unit takes programs only for the user bank and says nothing about the others.' },
    { name: 'panel send midi', value: 'on - nrpn', where: 'GLOBAL pages', need: 'the editor to follow the knobs.', more: 'With "on - cc" only the settings with a controller number of their own show here.' },
    { name: 'midi pgm change', value: 'program change', where: 'GLOBAL pages', need: 'Play.', more: 'Play chooses the program by bank select and program change.' },
  ],
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true, namesFrom: ['program', 'setup'],
      init: M.init,
      fetch: (api) => readProgram(api, EDIT, unit.part),
      params: M.params, cols: 3, layout: M.layout, groupInfo: M.groupInfo, sections: M.sections,
      target: {
        label: 'Edit', title: 'The part whose program is edited. In program mode the unit plays part A',
        options: (ctx) => Array.from({ length: PARTS }, (_, p) => { const s = setupOf(ctx), b = partAt(p); return [p, `Part ${PART[p]}${s ? `: ${BANKS[s[b]]?.[1] ?? s[b]} ${pp3(s[b + 1])} ${programName(ctx, s[b], s[b + 1])}`.trimEnd() : ''}`]; }),
        value: () => unit.part, set: (v) => { unit.part = Number(v); },
      },
      name: getName, setName,
      nameField: { length: NAME_LENGTH, chars: NAME_CHARS, help: NAME_HELP, get: getName, set: setName, send: sendBuffer },
      category: T.category,
      patchKinds: ['program'],
      toCommon: T.toCommon, fromCommon: T.fromCommon,
      note: 'Changes go to the edit buffer of the chosen part.',
      sendAll: { label: 'Send to edit buffer', title: 'Sends the whole program to the edit buffer of the part; it is not stored', build: sendBuffer },
      toSyx: (d) => msg.programDump(USER, 0, d),
      fromSyx: (msgs) => first(msgs, 0x01, PROGRAM_SIZE),
      slots: {
        label: 'Programs', banks: BANKS, count: COUNT, slotLabel: (_b, i) => pp3(i),
        note: (b) => (b === USER ? 'Play chooses the program on the unit: changes there that are not stored are lost.' : 'Store works here only while "rgb write protect" is off on the unit.'),
        writable: () => true, scannable: () => true,
        name: getName,
        /** A bank comes as one message of 15 seconds. */
        scanBank: async (api, b, onName, stop) => { const d = await ask(api, msg.bank(b), (raw) => isDump(raw, 0x01, b, 1, 0), BANK_MS + 6000); many(d, PROGRAM_SIZE).forEach((x, n) => { if (!stop?.()) onName(n, getName(x)); }); },
        fetchName: async (api, b, i) => getName(await readProgram(api, b, i)),
        fetch: readProgram,
        store: (b, i, _ctx, d) => msg.programDump(b, i, d),
        stored: async (api, b, i, d) => { await wait(1200); const x = await readProgram(api, b, i); return d.every((v, k) => v === x[k]); },
        play: async (api, b, i) => { api.send(choose(channelOf(api.ctx), b, i)); await wait(300); api.setData(await readProgram(api, EDIT, unit.part)); },
      },
    },
    {
      key: 'setup', page: 'Setup', icon: '▤', label: 'Setup', size: SETUP_SIZE, autoLoad: true, namesFrom: ['program'],
      init: initSetup,
      fetch: (api) => readSetup(api, SETUP_EDIT),
      params: SETUP_PARAMS, cols: 3,
      sections: [{ key: 'parts', label: 'Parts' }, ...Array.from({ length: PARTS }, (_, p) => ({ key: `p${p}`, label: `Part ${PART[p]}` }))],
      layout: ['Part', 'Output', 'Keyboard', 'Controllers'].map((group) => ({ group })),
      multi: {
        page: 'MIDI channels', label: 'Parts', tab: 'parts', count: PARTS,
        section: (i) => `p${i}`, partLabel: (i) => `Part ${PART[i]}`, channels: CHANNELS,
        note: 'To edit a part\'s program, choose the part on the Program page.',
        columns: [{ label: 'On', params: ['Part'], role: 'on' }, { label: 'Program', params: ['Bank', 'Program'], role: 'patch' }, { label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }, { label: 'MIDI / local', params: ['MIDI / local'] }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Lowest key', params: ['Lowest key'] }, { label: 'Highest key', params: ['Highest key'] }],
      },
      name: getName, setName,
      nameField: { length: NAME_LENGTH, chars: NAME_CHARS, help: NAME_HELP, get: getName, set: setName, send: (d) => msg.setupDump(SETUP_EDIT, d) },
      category: () => 'none',
      patchKinds: ['performance'],
      toCommon: T.setupToCommon, fromCommon: T.setupFromCommon,
      note: 'Every change here makes the unit load the programs of the parts again: store changes of a program first. A setup holds the numbers of its programs, not the programs.',
      sendAll: { label: 'Send to edit buffer', title: 'Sends the setup to the unit; it is not stored', build: (d) => msg.setupDump(SETUP_EDIT, d) },
      toSyx: (d) => msg.setupDump(0, d),
      fromSyx: (msgs) => first(msgs, 0x02, SETUP_SIZE),
      slots: {
        label: 'Setups', banks: [[0, 'Setups']], count: SETUPS, slotLabel: (_b, i) => pp3(i),
        note: 'Play loads the setup into the edit buffer: changes there that are not stored are lost.',
        writable: () => true, scannable: () => true, name: getName,
        scanBank: async (api, _b, onName, stop) => { const d = await ask(api, msg.setup(ALL_SETUPS), (raw) => isDump(raw, 0x02, 0, 0, ALL_SETUPS), 9000); many(d, SETUP_SIZE).forEach((x, n) => { if (!stop?.()) onName(n, getName(x)); }); },
        fetchName: async (api, _b, i) => getName(await readSetup(api, i)),
        fetch: (api, _b, i) => readSetup(api, i),
        store: (_b, i, _ctx, d) => msg.setupDump(i, d),
        stored: async (api, _b, i, d) => { await wait(1200); const x = await readSetup(api, i); return d.subarray(0, 123).every((v, k) => v === x[k]); },
        play: async (api, _b, i) => { const d = await readSetup(api, i); api.send(msg.setupDump(SETUP_EDIT, d)); api.setData(d); },
      },
    },
  ],
  requests: [{ label: 'Program (part A)', bytes: () => msg.program(EDIT, 0) }, { label: 'Setup (edit buffer)', bytes: () => msg.setup(SETUP_EDIT) }, ...BANKS.map(([b, t]) => ({ label: `Bank ${t} (15 s)`, bytes: () => msg.bank(b) })), { label: 'All setups', bytes: () => msg.setup(ALL_SETUPS) }],
  fullDump: [...BANKS.map(([b, t]) => step(`Programs ${t}`, msg.bank(b), (raw) => isDump(raw, 0x01, b, 1, 0), `Programs ${t}`, 15)), step('Setups', msg.setup(ALL_SETUPS), (raw) => isDump(raw, 0x02, 0, 0, ALL_SETUPS), 'Setups', 3)],
  midiNotes: [
    'Each part plays on its MIDI channel (Setup page).',
    'Bank select (CC 0, or CC 32 by the unit\'s setting): 0 red, 1 green, 2 blue, 3 user; then program change 0-127.',
    'Every program setting has an NRPN number, except pitch wheel ranges and portamento on and time.',
    'CC 1 M1 wheel, CC 7 volume, CC 64 sustain pedal, pitch wheel, aftertouch; M2 wheel and expression pedal by the unit\'s settings.',
  ],
};
export default def;
export const _test = { msg, sound, unit, M, SETUP_PARAMS, initSetup, simulate, libraryItems, channelOf, alone, translator: T, SETUP_SIZE, partAt };
