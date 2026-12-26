// Black Corporation Deckard's Dream, MK1 (OS 1.5.0) and MK2 (OS 2.3.0): programs, live changes, microtuning.
// Messages: black-corporation-dd-codec.js; the controls: -params.js; docs/devices/black-corporation-deckards-dream.md.
//
// SysEx works over USB only: the unit's serial receiver drops it. Controllers, programs and notes work on both connections.
// There is no edit buffer: the sound playing takes each slider and switch as a controller, and a program is changed as a whole
// where it is stored.

import * as X from './black-corporation-dd-codec.js';
import * as P from './black-corporation-dd-params.js';
import { toCommon, fromCommon, FAMILY } from './black-corporation-dd-translate.js';
import { simulate } from './black-corporation-dd-sim.js';
import { TUNING_SIZE, TUNING_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName, setKeyPitch, tuningToCommon, tuningFromCommon } from './oberheim-ob6-tuning.js';

const { M, unit, MK1, MK2, FACTORY, COUNT, SETTINGS_AT } = X;
const FACTORY_NAME = 'Factory';
const bankName = (b) => (b === FACTORY ? FACTORY_NAME : `Bank ${b + 1}`);
const placeName = (b, i) => `${bankName(b)}, ${i + 1}`;
const same = (a, b) => a?.length === b?.length && a.every((v, i) => v === b[i]);
const cc = (ctx, n, v) => [0xb0 | (ctx?.channel ?? 0), n, v];

async function ask(g, bytes, take, timeout = 1200) {
  const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => !!take(raw), timeout });
  return take(Uint8Array.from(r.raw ?? r));
}
/** Messages in turn, each followed by the pause the unit needs (gapAfter). */
const inTurn = async (g, msgs) => { for (const m of msgs) await g.client.send(Uint8Array.from(m)); };
async function readProgram(g, bank, number) {
  const p = await ask(g, M.request(unit.model, bank, number), (raw) => { const x = X.programIn(raw); return x && x.bank === bank && x.number === number ? x : null; });
  return p.data;
}
const recall = (bank, number, ctx) => [cc(ctx, 0, bank), [0xc0 | (ctx?.channel ?? 0), number]];

// ------------------------------------------------------------------ the connected unit
const heard = { g: null, off: null };
/** The panel's controllers move the sliders shown. */
export function applyController(d, number, v) {
  if (number === 126 || number === 127) { d[SETTINGS_AT] = number - 126; return true; }
  if (number === 9) { d[SETTINGS_AT + 12] = v < 64 ? 0 : 1; return true; }
  if (number === X.GLIDE_CC) { X.setGlide(d, X.glideFrom(v)); return true; }
  const place = X.sends(unit.model).get(number);
  if (place === undefined || place >= X.SLIDERS) return false;
  d[place] = 2 * v;
  return true;
}
function follow(g) {
  if (heard.g === g) return;
  heard.off?.(); heard.g = g; heard.off = null;
  if (!g.transport?.on) return;
  let drawn = null;
  const off = g.transport.on('midi', (raw) => {
    const d = g.objectData?.program;
    if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== (g.ctx?.channel ?? 0)) return;
    if (raw[1] === X.SUSTAIN_CC && g.objectData?.unit) { g.objectData.unit[P.UNIT.sustain] = raw[2]; drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'unit'); }, 80); return; }
    if (!d || !applyController(d, raw[1], raw[2])) return;
    drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'program'); }, 80);
  });
  heard.off = () => { off?.(); clearTimeout(drawn); };
}
/** Which of the two units answers: each ignores the other's form of the question. */
async function detect(g) {
  const version = (raw) => { const m = X.parse(raw); return m?.command === 0x15 && m.data.length === 3 ? m : null; };
  for (const model of [unit.model, unit.model === MK1 ? MK2 : MK1]) {
    try {
      const m = await ask(g, M.hello(model), version, 700);
      Object.assign(unit, { model: m.model, version: Array.from(m.data).join('.') });
      return unit;
    } catch (err) { if (err?.cancelled) throw err; }
  }
  throw new Error('The Deckard\'s Dream does not answer. Select its own USB port for both directions on the Connect page.');
}

// ------------------------------------------------------------------ program
/** The controllers for a change, or null when the unit has none for it. */
function live(p, v, d, ctx) {
  if (p.key === 'mode') return v === 2 ? null : cc(ctx, 126 + v, 0);
  if (p.key === 'playback') return cc(ctx, 9, v ? 127 : 0);
  if (p.place >= SETTINGS_AT) return null;
  if (p.key !== 'glide') return cc(ctx, X.ccOf(unit.model, p.place), d[p.place] >> 1);
  return afterFirst([cc(ctx, X.GLIDE_CC, X.GLIDE_SEND[(v + 1) % 3]), cc(ctx, X.GLIDE_CC, X.GLIDE_SEND[v])]);
}
/** The switch between portamento and glissando: a position the unit already heard is ignored, whatever the program holds, so another one
 *  goes first. It is queued here, and what follows waits its turn behind it (gapAfter). */
function afterFirst(msgs) {
  const g = heard.g;
  if (!g?.connected || !g.client?.send) return msgs;
  g.client.send(Uint8Array.from(msgs[0])).catch(() => {});
  return msgs.slice(1);
}
const sendSound = (d, ctx) => afterFirst(X.allControllers(d, unit.model, ctx?.channel ?? 0));
const programObj = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: X.PROGRAM, init: X.initProgram, params: P.PARAMS, sections: P.SECTIONS, layout: P.LAYOUT, groupInfo: P.GROUPS, cols: 3,
  name: () => '', needs: 'cc',
  note: (ctx) => (ctx?.link?.key === 'din' ? 'Changes play at once. Over the MIDI socket nothing can be read: select MK1 or MK2 on the Unit page.' : 'Changes play at once. The sound playing cannot be read: start with Edit on a stored program.'),
  sendParam: live,
  sendAll: { label: 'Send to the sound playing', title: 'Every slider and switch; the program\'s settings go only with Store', needs: 'cc', build: sendSound },
  toSyx: (d) => X.store(unit.model, 0, 0, d),
  fromSyx: (msgs) => { for (const m of msgs) { const p = X.programIn(m); if (p) return p.data; } return null; },
  actions: [{ label: 'Init', title: 'A plain sound, into the sound playing', needs: 'cc', run: (api) => { const d = X.initProgram(); api.setData(d); api.send(sendSound(d, api.ctx)); } }],
  slots: {
    label: 'Programs', banks: Array.from({ length: 10 }, (_, b) => [b, bankName(b)]), count: COUNT, slotLabel: (_b, i) => String(i + 1), writable: (b) => b !== FACTORY,
    scannable: () => false, needs: 'reply', recallNeeds: 'pc', storeNeeds: 'sysex',
    note: (b) => (b === FACTORY ? 'The unit\'s own programs, read only.' : 'The unit gives its programs no names.'),
    recall,
    play: ({ g, ctx }, b, i) => inTurn(g, recall(b, i, ctx)),
    fetch: async ({ g, ctx }, b, i) => { const d = await readProgram(g, b, i); await inTurn(g, recall(b, i, ctx)); return d; },
    store: (b, i, _ctx, d) => (b === FACTORY ? [] : X.store(unit.model, b, i, d)),
    stored: async ({ g }, b, i, d) => (b === FACTORY ? false : same(await readProgram(g, b, i), Uint8Array.from(d))),
  },
  generator: { exclude: (p) => p.section === 'settings' },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ the unit's own controls
const U = P.UNIT;
const OFF_ON = [[0, 'Off'], [1, 'On']];
const unitObj = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit', size: 4, init: P.initUnit, mainlib: false, cols: 3,
  note: 'Controls no program holds. Only Microtuning can be read back.',
  params: [
    { key: 'model', label: 'Model', group: 'Unit', offset: 0, size: 1, options: [[MK1, 'MK1 (OS 1.x)'], [MK2, 'MK2 (OS 2.x)']], help: 'Found by itself over USB', get: () => unit.model, set: (_d, v) => { unit.model = v; } },
    { key: 'panel', label: 'Panel mode', group: 'Unit', offset: U.panel, size: 1, options: OFF_ON, control: 'switch', help: 'On: the sound is what the sliders and switches show, not a program' },
    { key: 'volume', label: 'Volume', group: 'Play', offset: U.volume, size: 1, min: 0, max: 127, control: 'fader', help: 'Volume of the unit' },
    { key: 'sustain', label: 'Sustain', group: 'Play', offset: U.sustain, size: 1, min: 0, max: 127, control: 'fader', help: 'Lengthens the releases of both layers', dynamic: () => ({ hidden: unit.model === MK1 }) },
    { key: 'tuning', label: 'Microtuning', group: 'Play', offset: U.tuning, size: 1, options: OFF_ON, control: 'switch', help: 'On: the Microtuning page\'s tuning plays', send: (v) => M.tuningOn(unit.model, v) },
  ],
  needs: 'cc',
  fetch: async ({ g, data }) => { const d = Uint8Array.from(data); if (g.can('reply')) d[U.tuning] = await ask(g, M.tuningState(unit.model), (raw) => { const m = X.parse(raw); return m?.command === 0x30 && m.data.length === 1 ? { on: m.data[0] ? 1 : 0 } : null; }).then((x) => x.on); return d; },
  sendParam: (p, v, _d, ctx) => (p.key === 'panel' ? cc(ctx, 3, v ? 127 : 0) : p.key === 'volume' ? cc(ctx, 7, v) : p.key === 'sustain' ? cc(ctx, X.SUSTAIN_CC, v) : null),
};

// ------------------------------------------------------------------ microtuning
const SAVED = 10;
const tuningText = (raw, n) => { const m = X.parse(raw); return m?.command === 0x33 && m.data[0] === n ? { name: String.fromCharCode(...Array.from(m.data.slice(1)).filter((c) => c >= 32 && c < 127)).trim() } : null; };
/** A tuning message; one from the unit has its last eight keys empty: they get their own notes. */
function tuningOf(raw) {
  const { data } = decodeTuning(raw);
  if (data.subarray(17 + 3 * KEYS).every((x) => x === 0)) for (let k = KEYS; k < 128; k++) setKeyPitch(data, k, k << 14);
  return data;
}
const readTuning = async (g, n) => {
  const { name } = await ask(g, M.tuningName(unit.model, n), (raw) => tuningText(raw, n));
  if (name === 'empty') throw new Error(`Tuning ${n + 1} is empty.`);
  return ask(g, M.tuningRequest(unit.model, n), (raw) => (isTuning(raw) ? tuningOf(raw) : null), 2000);
};
const OB = 'oberheim-ob6';
const KEYS = 120; // the unit tunes keys 0 to 119 and leaves the last eight alone
const KEY_PARAMS = TUNING_PARAMS.slice(1, 1 + KEYS).map((p) => ({ ...p, group: 'Keys' })); const KEY_SET = new Set(KEY_PARAMS.map((p) => p.key));
const KEY_LAYOUT = TUNING_LAYOUT.filter((x) => x.group !== 'Slot').map((x) => ({ ...x, group: 'Keys', rows: x.rows.map((r) => ({ ...r, keys: r.keys.filter((k) => KEY_SET.has(k)) })).filter((r) => r.keys.length) }));
/** One key of the tuning that plays, the others left as they are (the MIDI Tuning Standard's single note change: not in the
 *  manual, taken by both OSes, stored nowhere). pitch: note x 16384 + fraction. */
export const tuneKey = (key, pitch) => [0xf0, 0x7f, 0x00, 0x08, 0x02, 0x00, 0x01, key, pitch >> 14, (pitch >> 7) & 0x7f, pitch & 0x7f, 0xf7];
const KEY_NAMES = Array.from({ length: 128 }, (_, n) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12) - 1}`);
const TUNE_KEY = {
  label: 'Tune one key...', title: 'Changes one key of the tuning that plays on the unit. The other keys stay as they are', needs: 'sysex',
  async run({ form, data, setData, send }) {
    const f = await form('Tune one key', [
      { key: 'key', label: 'Key', type: 'select', value: '60', options: KEY_NAMES.slice(0, KEYS).map((label, n) => ({ value: String(n), label })) },
      { key: 'note', label: 'Plays', type: 'select', value: '', options: [{ value: '', label: 'Its own note' }, ...KEY_NAMES.slice(0, 127).map((label, n) => ({ value: String(n), label }))] },
      { key: 'cents', label: 'Cents', type: 'number', value: '0', min: -100, max: 100 },
    ], 'Send', 'Switches microtuning on. Nothing is stored. Not in the manual: found in the OS.');
    if (!f) return;
    const key = Number(f.key), note = f.note === '' ? key : Number(f.note), cents = Math.max(-100, Math.min(100, Number(f.cents) || 0));
    const pitch = Math.max(0, Math.min(127 * 16384, Math.round((note + cents / 100) * 16384)));
    setData(setKeyPitch(Uint8Array.from(data), key, pitch));
    send(tuneKey(key, pitch));
  },
};
const tuningObj = {
  key: 'tuning', page: 'Microtuning', icon: '♯', label: 'Microtuning', size: TUNING_SIZE, init: () => { const d = tuningInit(); d[0] = 0; return d; }, needs: 'sysex', fetchOnOpen: false,
  params: KEY_PARAMS, layout: KEY_LAYOUT, cols: 4, name: tuningName,
  nameField: { length: 16, help: 'The name goes with the tuning when it is saved', get: tuningName, set: (d, t) => setTuningName(Uint8Array.from(d), t) },
  note: 'Changes play at once and switch microtuning on. The tuning playing cannot be read, the ten saved ones can.',
  sendParam: (_p, _v, d) => tuningFrame(d),
  sendAll: { label: 'Send to the unit', title: 'Plays this tuning and switches microtuning on', needs: 'sysex', build: (d) => tuningFrame(d) },
  toSyx: tuningFrame, fromSyx: (msgs) => { for (const m of msgs) if (isTuning(m)) return tuningOf(m); return null; },
  actions: [
    TUNE_KEY,
    ...TUNING_PRESETS.map(([label, title, make]) => ({ label, title, needs: 'sysex', run: ({ setData, data, send }) => { const d = make(data); setData(d); send(tuningFrame(d)); } })),
    { label: 'Save on the unit...', title: 'Sends the tuning and opens the unit\'s save page: select the place there', needs: 'sysex', run: ({ data, send, toast }) => { send([tuningFrame(data), M.tuningSave(unit.model, tuningName(data))]); toast('Select the place on the unit and press ENTER.', '', 6000); } },
  ],
  slots: {
    label: 'Saved tunings', banks: [[0, 'Saved']], count: SAVED, slotLabel: (_b, i) => String(i + 1), needs: 'reply', writable: () => false, namesOnOpen: true,
    note: 'Filled with Save on the unit...',
    fetchName: async ({ g }, _b, i) => { const { name } = await ask(g, M.tuningName(unit.model, i), (raw) => tuningText(raw, i)); return name === 'empty' ? '(empty)' : name; },
    fetch: ({ g }, _b, i) => readTuning(g, i),
    play: async ({ g, send }, _b, i) => { send(tuningFrame(await readTuning(g, i))); },
  },
  patchKinds: ['tuning', 'microtuning', 'microtune-oct', 'microtune-full', 'temperament'],
  toCommon: (d) => { const c = tuningToCommon(d); return { ...c, extra: { ...c.extra, family: FAMILY, model: FAMILY } }; },
  fromCommon: (c, base) => tuningFromCommon(c?.extra?.family === FAMILY && c.extra.tuning ? { ...c, extra: { ...c.extra, family: OB } } : c, base || tuningInit()),
};

// ------------------------------------------------------------------ files and dumps
const item = (bank, number, data, k) => ({ key: `${bank}:${number}:${k}`, label: placeName(bank, number), name: placeName(bank, number), object: 'program', data, msgs: bank === FACTORY ? [] : [X.store(unit.model, bank, number, data)] });
function libraryItems(msgs) {
  return msgs.flatMap((m, k) => {
    const p = X.programIn(m);
    if (p) return [item(p.bank, p.number, p.data, k)];
    if (isTuning(m)) { const data = tuningOf(m); return [{ key: `t${k}`, label: 'Microtuning', name: tuningName(data), object: 'tuning', data, msgs: [m] }]; }
    return [];
  });
}
/** A bank file from the unit's own memory (USB mode "disk"). */
function readFile(file, bytes) {
  const m = /dd_bank_([1-9f])\.p$/i.exec(file);
  const list = m && X.bankFile(bytes);
  if (!list) return null;
  const bank = m[1].toLowerCase() === 'f' ? FACTORY : Number(m[1]) - 1;
  return list.map((d, i) => item(bank, i, d, i));
}
const fullDump = [
  ...Array.from({ length: 10 * COUNT }, (_, n) => {
    const b = Math.floor(n / COUNT); const i = n % COUNT;
    return { entry: bankName(b), group: b === FACTORY ? 'Factory programs' : 'Programs', ...(b === FACTORY ? { optional: true } : {}), label: placeName(b, i), bytes: () => M.request(unit.model, b, i), expect: 1, timeout: 1500, quiet: 200, seconds: 0.05, retry: 1, accept: (raw) => { const p = X.programIn(raw); return p?.bank === b && p.number === i; } };
  }),
  ...Array.from({ length: SAVED }, (_, i) => ({ entry: 'Tunings', group: 'Tunings', label: `Tuning ${i + 1}`, bytes: () => M.tuningRequest(unit.model, i), expect: 1, timeout: 600, quiet: 200, seconds: 0.3, silentOk: true, accept: isTuning })),
];

// ------------------------------------------------------------------ messages
// F0 01 is Sequential's maker number: of OS 1.x only its program message, told by its length and its high bits, counts as the unit's
const REQUESTS = new Set([0x13, 0x32, 0x33]);
const isRequest = (raw) => { const m = X.parse(raw); return m?.model === MK2 && (REQUESTS.has(m.command) && m.data.length <= 2 || ([0x15, 0x30].includes(m.command) && !m.data.length)); };
const isOwn = (raw) => { const m = X.parse(raw); return !!m && (m.model === MK2 || m.command === 0x00); };
const TEXT = {
  0x00: (d) => `program ${placeName(d[0], d[1])}`, 0x11: () => 'save the tuning', 0x13: (d) => `request program ${placeName(d[0], d[1])}`, 0x15: (d) => (d.length ? `OS ${Array.from(d).join('.')}` : 'request version'),
  0x30: (d) => (d.length ? `microtuning ${d[0] ? 'on' : 'off'}` : 'request microtuning state'), 0x31: (d) => `microtuning ${d[0] ? 'on' : 'off'}`, 0x32: (d) => `request tuning ${d[0] + 1}`, 0x33: (d) => `tuning name ${d[0] + 1}`,
};
const NAMES = /deckard/i;

export default {
  simulate,
  // a stored program is written to the unit's memory by its main loop, a bank change to its settings, and its switches are looked at now and then
  gapAfter: (b) => ((b[0] & 0xf0) === 0xb0 ? (b[1] === 0 ? 150 : b[1] === X.GLIDE_CC ? 40 : 0) : (b[0] & 0xf0) === 0xc0 ? 100 : X.programIn(b) ? 600 : 0),
  coverage: 'Edits every slider, switch and setting of a program and the microtuning. Reads all ten banks and stores the nine user banks over USB. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x00, 0x48, 0x06], deviceIdDefault: 0 },
  deviceId: false, identity: false,
  ports: { input: NAMES, output: NAMES },
  link: ({ input, output }) => {
    if (NAMES.test(output)) return { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'pc', 'notes', ...(NAMES.test(input) ? ['reply'] : [])], gap: 5, note: NAMES.test(input) ? 'Everything works here.' : 'Select the unit\'s USB port for the input too: programs can be read then.' };
    return { key: 'din', label: 'MIDI', can: ['cc', 'pc', 'notes'], gap: 5, note: 'Live changes and Play work. Reading, storing and microtuning need USB.' };
  },
  linkNeeds: { sysex: 'the USB connection', reply: 'the USB connection' },
  unitSetup: [{ name: 'cc receive', value: 'on', where: 'SETTINGS > MIDI', need: 'live changes and Play.', more: 'Off when the unit is new. Reading and storing programs over USB work without it.' }],
  status: (g) => { follow(g); return []; },
  connectTasks: [{ label: 'Finding the model', needs: 'reply', run: async (api) => { await detect(api.g); api.refresh?.(); } }],
  describe: (raw) => { const m = X.parse(raw); return m && isOwn(raw) ? `Deckard's Dream ${TEXT[m.command]?.(m.data) ?? 'message'}` : null; },
  recognise: (raw) => !!X.programIn(raw) || isTuning(raw), isOwn, isRequest,
  prefer: (msgs) => (msgs.some((m) => X.programIn(m)) ? 2 : 0.5),
  libraryItems, readFile, sendItems: true,
  objects: [programObj, tuningObj, unitObj],
  requests: [{ label: 'Version', bytes: () => M.hello(unit.model), needs: 'reply' }, { label: 'Program 1 of bank 1', bytes: () => M.request(unit.model, 0, 0), needs: 'reply' }],
  fullDump,
};
export const _test = { detect, follow, heard, live };
