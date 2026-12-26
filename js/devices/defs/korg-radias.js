// Korg RADIAS (OS 2.00): programs, drum kits, formant motions, templates, global settings. Checked against its own program in
// an emulator (docs/devices/korg-radias.md).
//
// What shapes the messages:
//   a program and a drum kit have an edit buffer: single changes (41, 53) go into it, on any page; the unit answers none of them;
//   a store writes the place itself (4C, 52): the write requests (11, 02) only work in the mode they belong to;
//   formant motions and templates have no messages for one setting; templates travel only as a set of 128.

import { korgRefusal } from './korg-refusal.js';
import { storeWatched } from '../generic/answers.js';
import { h, toast } from '../../core/ui/dom.js';
import { formatParam } from '../../core/model/memmap.js';
import { changedAt } from '../generic/namefield.js';
import * as C from './korg-radias-codec.js';
import * as P from './korg-radias-params.js';
import * as T from './korg-radias-translate.js';
import { simulate, nameByte, applyChange, PROGRAM_IDS, KIT_IDS } from './korg-radias-sim.js';

const { FN, SIZE, COUNT, M } = C;
const NAME = 'RADIAS';
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const two = (n) => String(n).padStart(2, '0');
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const wire = (n) => 12 + n + Math.ceil(n / 7); // bytes of a message with n bytes of data
const waitFor = (bytes) => 3000 + bytes * 0.32 * 1.6;

// ready: the port the unit was asked on; global: its settings as last read; motion, template: the ones shown; first: the step
// window of the motion page; sets: the template sets as last read or sent, with the time
const unit = { api: null, ready: null, motion: 0, first: 0, moved: false, template: [0, 0, 0], sets: [null, null, null], job: null, timers: {} };
const ch = (ctx) => (ctx?.deviceId ?? 0) & 15;
const portOf = (api) => `${api.g.transport?.output?.name ?? ''}:${ch(api.ctx)}`;
const later = (key, run, ms) => { clearTimeout(unit.timers[key]); unit.timers[key] = setTimeout(() => Promise.resolve(run()).catch((err) => toast(err.message, 'bad', 8000)), ms); unit.timers[key]?.unref?.(); };
let before = Promise.resolve();
/** Jobs of several messages go one after the other. */
const inTurn = (run) => { const mine = before.then(run); before = mine.catch(() => {}); return mine; };

// ------------------------------------------------------------------ reading
async function exchange(api, bytes, ok, size, tries = 3) {
  unit.api = api;
  let failed = null;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await api.g.client.request(bytes, { timeout: waitFor(size), match: (_m, raw) => { const m = C.parse(raw); return !!m && (ok(m) || m.fn === FN.error || m.fn === FN.format); } });
      const m = C.parse(Uint8Array.from(r.raw ?? r));
      if (m.good && ok(m)) return m;
      failed = new Error(ok(m) ? `The ${NAME} sent damaged data. Try again.` : `The ${NAME} refused the request.`);
    } catch (err) { failed = err; }
  }
  throw failed;
}
const read = (req, fn, size, n) => async (api, i) => (await exchange(api, req(ch(api.ctx), i), (m) => m.fn === fn && (n === undefined || m[n] === i), wire(size))).data;
const readEdit = read(M.editReq, FN.edit, SIZE.program), readProgram = read(M.programReq, FN.program, SIZE.program, 'n');
const readKitEdit = read(M.kitEditReq, FN.kitEdit, SIZE.kit), readKit = read(M.kitReq, FN.kit, SIZE.kit, 'n');
const readMotion = read(M.motionReq, FN.motion, C.MOTION_SIZE, 'n');
const readSet = async (api, k) => { const data = await read(M.templateReq, FN.template, SIZE[C.KINDS[k]] * COUNT.templates, 'k')(api, k); unit.sets[k] = { data, at: Date.now() }; return data; };
/** The unit's category names, which the programs' Category shows. */
function heard(d) { P.categories.names = range(16, (i) => P.nameAt(d, 400 + 16 * i, 16)); return d; }
const readGlobal = async (api) => heard(await read(M.globalReq, FN.global, SIZE.global)(api));
/** Once a connection: the global settings, for the category names. */
async function ready(api) {
  unit.api = api;
  if (unit.ready === portOf(api)) return;
  unit.sets = [null, null, null];
  await readGlobal(api); unit.ready = portOf(api);
}
/** The page takes the unit's edit buffer once changes rest: the unit has loaded values of its own. */
const reread = (key) => { if (unit.api) later(key, async () => unit.api.g.setObjectData(key, await inTurn(() => (key === 'kit' ? readKitEdit : readEdit)(unit.api))), 250); };

// ------------------------------------------------------------------ what programs and drum kits share
const REFUSED = { [FN.error]: 'did not take it', [FN.writeError]: 'did not store it' };
function refused(m) { if (REFUSED[m?.fn] && !storeWatched()) toast(`The ${NAME} ${REFUSED[m.fn]}. Is Memory Protect off (Global, P02)?`, 'warn', 6000); }
const nameSend = (kit, at, id) => (d, ctx, was) => changedAt(d, was, at, 12).map((i) => (kit ? M.kitChange : M.change)(ch(ctx), id, i, d[at + i]));
/** The messages of one change. A new wave gives Control 1 and 2 another function, and the unit takes back what they had there last. */
const changes = (key) => (p, v, d, ctx) => {
  const c = ch(ctx), kit = key === 'kit', one = kit ? M.kitChange : M.change;
  if (p.whole) return [kit ? M.kitEdit(c, d) : M.edit(c, d)];
  if (p.id === undefined) return [];
  if (p.waveOf === undefined) return [one(c, p.id, p.sub, v), ...(p.alsoSend?.(d) ?? []).map((x) => one(c, ...x))];
  const b = p.waveOf, now = P.controls(d[b + 38]);
  const mod = p.sub === 0x17 && (d[b + 38] & 15) < 4 ? [one(c, p.id, 0x18, (d[b + 38] >> 4) & 3)] : [];
  return [one(c, p.id, p.sub, v), ...mod, ...now.flatMap((x, i) => (x ? [one(c, p.id, 0x19 + i, x.read(d[b + 39 + i]))] : []))];
};
const receive = (key) => (raw, d) => {
  const m = C.parse(raw), kit = key === 'kit';
  if (!m?.good) return null;
  if (!kit) refused(m);
  if (m.fn === (kit ? FN.kitEdit : FN.edit)) return m.data;
  if (m.fn !== (kit ? FN.kitChange : FN.change)) return null;
  const x = Uint8Array.from(d), at = nameByte(kit, m.id, m.sub);
  if (at >= 0) { x[at] = m.value; return x; }
  const p = applyChange(kit ? KIT_IDS : PROGRAM_IDS, x, m.id, m.sub, m.value);
  if (p && (p.waveOf !== undefined || p.alsoSend?.(x).length || (!kit && FX_TYPE.has(`${p.id}/${p.sub}`)))) reread(key);
  return p ? x : null;
};
const firstOf = (kind) => (msgs) => { for (const r of msgs) { const m = C.parse(r); if (m?.good && m.kind === kind) return Uint8Array.from(m.data); } return null; };
const eg = (ps) => { const k = (s) => ps.find((p) => p.label === s)?.key; return { keys: { attack: k('Attack'), decay: k('Decay'), sustain: k('Sustain'), release: k('Release') } }; };
const EGS = { EG1: { envelope: eg }, EG2: { envelope: eg, note: 'The volume of the sound.' }, EG3: { envelope: eg } };
const STEP = 'On: the step plays; Off: a rest. Gate is % of the step, TIE holds into the next; Velocity KEY: as played.';

// ------------------------------------------------------------------ program
const select = (n, ctx) => [[0xb0 | ch(ctx), 0, 0], [0xb0 | ch(ctx), 32, n >> 7], [0xc0 | ch(ctx), n & 127]].map((x) => Uint8Array.from(x));
const sendProgram = (d, ctx) => [M.edit(ch(ctx), d)];
const sendKit = (d, ctx) => [M.kitEdit(ch(ctx), d)];
const banks = range(16, (b) => [b, `Bank ${String.fromCharCode(65 + b)}`]);
const groups = (key, label, test) => ({ key, label, test });
const parts = [
  groups('common', 'Common', (p) => p.section === 'common'),
  ...range(4, (t) => [[`Timbre ${t + 1}`, `t${t + 1}`, /./], [`T${t + 1} Effects`, `t${t + 1}x`, /Effect|EQ/], [`T${t + 1} Mod Sequence`, `t${t + 1}x`, /Mod|Motion/]].map(([label, s, re], i) => groups(`t${t}${i}`, label, (p) => p.section === s && re.test(p.group)))).flat(),
  ...[['vocoder', 'Vocoder'], ['master', 'Master Effect'], ['arp', 'Arpeggiator'], ['seq1', 'Step Seq 1'], ['seq2', 'Step Seq 2']].map(([s, label]) => groups(s, label, (p) => p.section === s)),
];
const program = {
  key: 'program', page: 'Program', label: 'Program', icon: '◆', size: SIZE.program, cols: 3, maxTabs: 14, autoLoad: true, params: P.PROGRAM, sections: P.PROGRAM_SECTIONS, init: () => P.initProgram(),
  note: 'Changes play at once; Store keeps them.',
  groupInfo: {
    ...EGS, 'Formant Hold': { note: 'What E.F. Sens at its highest setting holds; not on the unit\'s display.' },
    'Drum Kit': { note: 'The Drum Timbre plays this kit in place of its own sound.' },
    'Audio Trigger': { note: 'Audio at the selected input plays these notes.' },
    'Virtual Patches': { wide: true }, Bands: { wide: true },
    'Arpeggio Steps': { note: STEP, steps: { lanes: { '': 'Play', Gate: 'Gate %', Velocity: 'Velocity' }, end: 'a_71_3' } },
    ...Object.fromEntries([1, 2].flatMap((q) => [
      [`Seq ${q} Steps`, { note: STEP, steps: { lanes: { '': 'Play', Gate: 'Gate %', Velocity: 'Velocity' }, end: `s${q}_78_3` } }],
      [`Seq ${q} Notes`, { note: 'Up to eight notes a step (C4, 60 or Off).', steps: { lanes: Object.fromEntries(range(8, (i) => [`Note ${i + 1}`, `Note ${i + 1}`])), end: `s${q}_78_3` } }],
    ])),
    ...Object.fromEntries(range(4, (t) => range(3, (s) => [`T${t + 1} Motion ${s + 1}`, { note: 'Each step moves the setting by this much. Smooth glides from step to step.', steps: { lanes: { '': 'Amount' }, end: `t${t + 1}_1c_1` } }])).flat()),
  },
  generator: { parts, exclude: (p) => p.section === 'common' || p.group === 'Formant Hold' || p.group === 'MIDI' || p.group === 'Zone' || p.whole },
  name: (d) => P.nameAt(d, 0), setName: (d, n) => P.setNameAt(d, 0, n),
  nameField: [P.nameField(0, { send: nameSend(false, 0, 0) }), ...range(4, (t) => P.nameField(P.AT.timbre[t] + 16, { label: `Timbre ${t + 1}`, section: `t${t + 1}`, card: 'Timbre Name', send: nameSend(false, P.AT.timbre[t] + 16, 0x15 + 16 * t) }))],
  fetch: (api) => inTurn(async () => { await ready(api); return readEdit(api); }),
  sendParam: changes('program'), receive: receive('program'),
  sendAll: { label: 'Send', title: 'Send the whole program to the edit buffer; nothing is stored', build: sendProgram },
  toSyx: (d, ctx) => M.edit(ch(ctx), d), fromSyx: firstOf('program'),
  actions: [{ label: 'Init', title: 'A plain program; nothing is stored', run: (api) => { const d = P.initProgram(); api.setData(d); api.send(sendProgram(d, api.ctx)); } }],
  multi: {
    page: 'MIDI channels', label: 'Timbres', count: 4, section: (i) => `t${i + 1}`, partLabel: (i) => `Timbre ${i + 1}`, on: (i, d) => !!(d[P.AT.timbre[i]] & 0x80),
    columns: [{ label: 'MIDI channel', params: ['MIDI Ch'], role: 'channel' }, { label: 'On', params: ['Timbre'] }, { label: 'Arp / Seq', params: ['Arp / Seq'] }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'From key', params: ['Bottom Key'] }, { label: 'To key', params: ['Top Key'] }],
    note: 'Global: the unit\'s own MIDI channel (Global page). Store the program to keep the channels.',
  },
  slots: {
    label: 'Programs', banks, count: 16, slotLabel: (b, i) => P.progLabel(16 * b + i), name: (d) => P.nameAt(d, 0), writable: () => true,
    scanBank: (api, b, onName) => inTurn(async () => { await ready(api); for (let i = 0; i < 16; i++) onName(i, P.nameAt(await readProgram(api, 16 * b + i), 0)); }),
    recall: (b, i, ctx) => select(16 * b + i, ctx),
    fetch: (api, b, i) => inTurn(async () => { await ready(api); const n = 16 * b + i, d = await readProgram(api, n); api.send([...select(n, api.ctx), M.edit(ch(api.ctx), d)]); return d; }),
    store: (b, i, ctx, d) => [M.program(ch(ctx), 16 * b + i, d)],
    stored: (api, b, i, d) => inTurn(async () => same(await readProgram(api, 16 * b + i), d)),
  },
  toCommon: T.programToCommon, fromCommon: T.programFromCommon,
};

// ------------------------------------------------------------------ drum kit
const setMode = (m) => async (api) => { api.send(M.setMode(ch(api.ctx), m)); };
const kit = {
  key: 'kit', page: 'Drum kit', label: 'Drum kit', icon: '▦', size: SIZE.kit, cols: 3, maxTabs: 17, autoLoad: true, params: P.KIT, sections: P.KIT_SECTIONS, init: () => P.initKit(),
  note: 'Changes play at once in the Drum Timbre of a program, or in Drum Kit mode. Store keeps them.',
  groupInfo: { ...EGS, 'Virtual Patches': { wide: true }, Instruments: { note: 'Of two instruments on the same note both play.' } },
  layout: undefined, // set below: the drum map in rows
  generator: { exclude: (p) => p.section === 'kit' },
  name: (d) => P.nameAt(d, 0), setName: (d, n) => P.setNameAt(d, 0, n),
  nameField: [P.nameField(0, { send: nameSend(true, 0, 0) }), ...range(16, (i) => P.nameField(P.instAt(i), { label: P.instLabel(i), section: `i${i + 1}`, card: 'Instrument Name', send: nameSend(true, P.instAt(i), 0x10 + 2 * i) }))],
  fetch: (api) => inTurn(async () => { await ready(api); return readKitEdit(api); }),
  sendParam: changes('kit'), receive: receive('kit'),
  sendAll: { label: 'Send', title: 'Send the whole kit to the edit buffer; nothing is stored', build: sendKit },
  toSyx: (d, ctx) => M.kitEdit(ch(ctx), d), fromSyx: firstOf('kit'),
  actions: [
    { label: 'Drum Kit mode', title: 'The unit plays the kit on all its keys', run: setMode(2) }, { label: 'Program mode', title: 'Back to the programs', run: setMode(0) },
    { label: 'Init', title: 'A plain kit; nothing is stored', run: (api) => { const d = P.initKit(); api.setData(d); api.send(sendKit(d, api.ctx)); } },
  ],
  slots: {
    label: 'Drum kits', banks: [[0, 'Drum kits']], count: COUNT.kits, slotLabel: (_b, i) => P.kitLabel(i), name: (d) => P.nameAt(d, 0), writable: () => true,
    scanBank: (api, _b, onName) => inTurn(async () => { await ready(api); for (let i = 0; i < COUNT.kits; i++) onName(i, P.nameAt(await readKit(api, i), 0)); }),
    play: (api, _b, i) => inTurn(async () => { api.send(sendKit(await readKit(api, i), api.ctx)); }),
    fetch: (api, _b, i) => inTurn(async () => { await ready(api); const d = await readKit(api, i); api.send(sendKit(d, api.ctx)); return d; }),
    store: (_b, i, ctx, d) => [M.kit(ch(ctx), i, d)],
    stored: (api, _b, i, d) => inTurn(async () => same(await readKit(api, i), d)),
  },
  toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
};
kit.layout = [{ group: 'Instruments', rows: P.KIT_ROWS, wide: true }, ...[...new Set(P.KIT.map((p) => p.group))].filter((g) => g !== 'Instruments').map((group) => ({ group }))];

// ------------------------------------------------------------------ formant motions: up to 750 steps of 16 band levels
const WINDOW = 16;
const stepAt = (s, b) => 2 + 16 * (unit.first + s) + b;
const motionName = (n) => `Motion ${n + 1}`;
const motionParams = [
  { key: 'steps', offset: 0, size: 2, littleEndian: true, min: 0, max: COUNT.steps, label: 'Steps', group: 'Motion', control: 'number', help: 'Its length: the unit records up to 750 steps, 7.5 seconds.', generator: false },
  ...range(16, (b) => range(WINDOW, (s) => ({
    key: `m${b}_${s}`, offset: 2 + 16 * s + b, min: 0, max: 255, label: `Step ${s + 1} Band ${b + 1}`, group: 'Band Levels', control: 'number', generator: false,
    dynamic: (d) => (unit.first + s < C.stepsOf(d) ? {} : { hidden: true }), get: (d) => d[stepAt(s, b)], set: (d, v) => { d[stepAt(s, b)] = v; },
  }))).flat(),
];
/** All steps as a picture: time to the right, band 1 at the bottom, louder is stronger. */
function drawMotion({ data, prev }) {
  const n = Math.max(1, C.stepsOf(data)), W = 768, H = 128, cv = prev || h('canvas', { width: W, height: H, style: 'width:100%;max-width:768px;height:128px;background:var(--bg-2, transparent)', title: 'The whole motion: time to the right, band 1 at the bottom' });
  const g = cv.getContext?.('2d'); if (!g) return cv;
  g.clearRect(0, 0, W, H);
  g.fillStyle = globalThis.getComputedStyle?.(document.documentElement).getPropertyValue('--accent').trim() || '#888';
  for (let s = 0; s < C.stepsOf(data); s++) for (let b = 0; b < 16; b++) { g.globalAlpha = data[2 + 16 * s + b] / 255; g.fillRect((s * W) / n, H - 8 * (b + 1), W / n + 0.5, 7); }
  g.globalAlpha = 0.9; g.fillRect((unit.first * W) / n, H - 1, (Math.min(WINDOW, n - unit.first) * W) / n, 1);
  return cv;
}
const motion = {
  key: 'motion', page: 'Formant motions', label: 'Formant motion', icon: '≋', size: C.MOTION_SIZE, cols: 3, autoLoad: true, notLive: true, noName: true, generator: false, params: motionParams, init: () => C.motionImage(new Uint8Array(16 * 16)),
  note: () => `${motionName(unit.motion)}. The vocoder plays it with Modulator Formant Play. Send or Store writes it into the unit.`,
  target: {
    label: 'Steps shown', title: 'The 16 steps in the grid', value: () => unit.first, set: (v) => { unit.first = Number(v); unit.moved = true; },
    options: () => range(COUNT.steps / WINDOW, (i) => i * WINDOW).filter((s) => s < Math.max(1, C.stepsOf(unit.api?.g.objectData?.motion ?? [255, 255])) || s === unit.first).map((s) => [s, `${s + 1}-${s + WINDOW}`]),
  },
  groupInfo: { Motion: { draw: drawMotion, wide: true }, 'Band Levels': { note: 'Each step sets the level (0-255) of the vocoder\'s 16 bands. Select which steps to see with Steps shown.', steps: { lanes: Object.fromEntries(range(16, (b) => [`Band ${b + 1}`, `Band ${b + 1}`])), end: () => WINDOW } } },
  name: () => motionName(unit.motion),
  fetch: (api) => inTurn(async () => {
    const held = api.g.objectData?.motion; if (unit.moved && held) { unit.moved = false; return held; } // only other steps to see
    unit.moved = false; await ready(api); return readMotion(api, unit.motion);
  }),
  sendAll: { label: 'Send', title: 'Write it into the unit, over the motion of this number', build: (d, ctx) => [M.motion(ch(ctx), unit.motion, d)], question: () => `This replaces ${motionName(unit.motion)} in the ${NAME}. Go on?` },
  toSyx: (d, ctx) => M.motion(ch(ctx), unit.motion, d), fromSyx: firstOf('motion'),
  slots: {
    label: 'Formant motions', banks: [[0, 'Motions']], count: COUNT.motions, slotLabel: (_b, i) => motionName(i), name: () => motionName(unit.motion), names: () => range(COUNT.motions, motionName), writable: () => true,
    fetch: (api, _b, i) => inTurn(async () => { await ready(api); const d = await readMotion(api, i); unit.motion = i; unit.first = 0; return d; }),
    store: (_b, i, ctx, d) => { unit.motion = i; return [M.motion(ch(ctx), i, d)]; },
    stored: (api, _b, i, d) => inTurn(async () => { const x = await readMotion(api, i); return same(x.subarray(0, 2 + 16 * C.stepsOf(x)), d.subarray(0, 2 + 16 * C.stepsOf(d))); }),
  },
  toCommon: T.motionToCommon, fromCommon: T.motionFromCommon,
};

// ------------------------------------------------------------------ templates: 128 of each kind, which travel together
const FRESH = 60000; // a set read or sent this short ago is taken as the unit's
const part = (set, size, i) => set.slice(size * i, size * (i + 1));
function templates(k, o) {
  const size = SIZE[C.KINDS[k]], bytes = wire(size * COUNT.templates), nameOff = k ? 0 : 16;
  const setOf = async (api, fresh) => { const s = unit.sets[k]; return s && (!fresh || Date.now() - s.at < FRESH) ? s.data : readSet(api, k); };
  /** The unit's set with one template changed, sent whole; true once the unit has taken it. */
  const put = (i, d) => { const api = unit.api; unit.job = inTurn(async () => {
    const all = Uint8Array.from(await setOf(api, true)); all.set(d, size * i);
    unit.sets[k] = null; await exchange(api, M.template(ch(api.ctx), k, all), (m) => m.fn === FN.ok, bytes, 1);
    unit.sets[k] = { data: all, at: Date.now() }; return true;
  }); unit.job.catch(() => {}); };
  return {
    size, cols: 3, autoLoad: false, notLive: true, name: (d) => P.nameAt(d, nameOff), setName: (d, n) => P.setNameAt(d, nameOff, n), nameField: P.nameField(nameOff), generator: false,
    fetch: (api) => inTurn(async () => { await ready(api); return part(await setOf(api, true), size, unit.template[k]); }),
    toSyx: null,
    slots: {
      label: `${o.label}s`, banks: [[0, 'Templates']], count: COUNT.templates, slotLabel: (_b, i) => String(i + 1).padStart(3, '0'), name: (d) => P.nameAt(d, nameOff), writable: () => true,
      scanBank: (api, _b, onName) => inTurn(async () => { await ready(api); const all = await setOf(api, true); for (let i = 0; i < COUNT.templates; i++) onName(i, P.nameAt(part(all, size, i), nameOff)); }),
      fetch: (api, _b, i) => inTurn(async () => { await ready(api); unit.template[k] = i; return part(await setOf(api, true), size, i); }),
      storeQuestion: (_b, i) => `Store it as template ${String(i + 1).padStart(3, '0')}? The unit takes templates only all together: the set is read, changed there and sent back (about ${Math.max(5, Math.round((bytes * 0.32 * 2) / 1000))} s on a MIDI cable).`,
      store: (_b, i, _ctx, d) => { unit.template[k] = i; put(i, Uint8Array.from(d)); return []; },
      stored: async () => { try { return await unit.job; } catch { return false; } },
    },
    ...o,
  };
}
/** The program shown with a template put in, sent to the edit buffer. */
async function into(api, change, what) {
  const g = api.g, d = Uint8Array.from(g.objectData?.program ?? await inTurn(() => readEdit(api)));
  change(d); g.setObjectData('program', d); api.send(sendProgram(d, api.ctx)); toast(`${what} of "${P.nameAt(d, 0)}" plays it now. Store the program to keep it.`, 'good', 5000);
}
const TIMBRES = range(4, (t) => ({ value: String(t), label: `Timbre ${t + 1}` }));
const ask = async (api, title, fields) => { const r = await api.form(title, fields); return r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)])); };
const timbreObj = templates(0, {
  key: 'timbre', page: 'Timbre templates', label: 'Timbre template', icon: '◇', params: P.TIMBRE_TEMPLATE, init: () => P.initTimbreTemplate(), groupInfo: { ...EGS, 'Virtual Patches': { wide: true } }, fromSyx: null,
  note: 'A timbre without its effects. Into timbre plays it in the program; Store keeps it as a template.',
  actions: [{ label: 'Into timbre...', title: 'Put it into the program being edited', run: async (api) => { const r = await ask(api, 'Into timbre', [{ key: 't', label: 'Timbre', type: 'select', options: TIMBRES, value: '0' }]); if (r) await into(api, (d) => d.set(api.data.subarray(8, 120), P.AT.timbre[r.t] + 8), `Timbre ${r.t + 1}`); } }],
  toCommon: T.templateToCommon, fromCommon: T.templateFromCommon,
});
const insertFx = T.fxTranslator(false), masterFx = T.fxTranslator(true);
const insertObj = templates(1, {
  key: 'insert', page: 'Insert effect templates', label: 'Insert effect template', icon: '▤', params: P.INSERT_TEMPLATE, init: () => P.initInsertTemplate(), fromSyx: null, note: 'Into timbre plays it in the program; Store keeps it as a template.',
  actions: [{ label: 'Into timbre...', title: 'Put it into the program being edited', run: async (api) => { const r = await ask(api, 'Into timbre', [{ key: 't', label: 'Timbre', type: 'select', options: TIMBRES, value: '0' }, { key: 'f', label: 'Insert effect', type: 'select', options: [{ value: '0', label: '1' }, { value: '1', label: '2' }], value: '0' }]); if (r) await into(api, (d) => d.set(api.data.subarray(12, 36), P.AT.timbre[r.t] + 120 + 24 * r.f), `Timbre ${r.t + 1}`); } }],
  ...insertFx,
});
const masterObj = templates(2, {
  key: 'masterfx', page: 'Master effect templates', label: 'Master effect template', icon: '▤', params: P.MASTER_TEMPLATE, init: () => P.initMasterTemplate(), fromSyx: null, note: 'Into program plays it; Store keeps it as a template.',
  actions: [{ label: 'Into program', title: 'Put it into the program being edited', run: (api) => into(api, (d) => d.set(api.data.subarray(12, 34), P.AT.master), 'The master effect') }],
  ...masterFx,
});

// ------------------------------------------------------------------ global
const globalObj = {
  key: 'global', page: 'Global', label: 'Global', icon: '⚙', size: SIZE.global, cols: 3, autoLoad: true, mainlib: false, notLive: true, generator: false, params: P.GLOBAL, sections: P.GLOBAL_SECTIONS, init: () => P.initGlobal(), nameField: P.categoryFields, noName: true,
  note: 'Changes stay here until Send writes them into the unit (Memory Protect off).',
  groupInfo: { 'Control Changes': { wide: true, note: 'The control change each knob and switch sends and follows.' }, 'User Scale': { note: 'Cents of each key, the same in every octave.' } },
  fetch: (api) => inTurn(async () => { unit.api = api; const d = await readGlobal(api); unit.ready = portOf(api); return d; }),
  sendAll: { label: 'Send', title: 'Write the global settings into the unit', build: (d, ctx) => [M.global(ch(ctx), heard(Uint8Array.from(d)))] },
  toSyx: (d, ctx) => M.global(ch(ctx), d), fromSyx: firstOf('global'),
  receive: (raw) => { const m = C.parse(raw); return m?.good && m.fn === FN.global ? heard(m.data) : null; },
};

// ------------------------------------------------------------------ files, dumps
const SETS = ['Timbre templates', 'Insert effect templates', 'Master effect templates'], SET_OBJECTS = [timbreObj, insertObj, masterObj];
function libraryItems(msgs) {
  return msgs.flatMap((r, i) => {
    const m = C.parse(r), item = (key, label, object, data, out, name = '') => ({ key: `${i}${key}`, label, name, object, data, msgs: out });
    if (!m?.good || !m.data) return [{ key: `${i}`, label: m ? `${NAME} ${describeOf(m)}` : `Message ${i + 1}`, name: '', msgs: [r] }];
    if (m.kind === 'program') return [item('', m.n === undefined ? 'Program (edit buffer)' : `Program ${P.progLabel(m.n)}`, 'program', m.data, [r], P.nameAt(m.data, 0))];
    if (m.kind === 'kit') return [item('', m.n === undefined ? 'Drum kit (edit buffer)' : `Drum kit ${P.kitLabel(m.n)}`, 'kit', m.data, [r], P.nameAt(m.data, 0))];
    if (m.kind === 'motion') return [item('', m.n === undefined ? 'Formant motion' : `Formant motion ${m.n + 1}`, 'motion', m.data, [r], m.n === undefined ? '' : motionName(m.n))];
    if (m.kind === 'global') return [item('', 'Global settings', 'global', m.data, [r])];
    const o = SET_OBJECTS[m.k]; // the set has one message: each template opens in the editor
    return [{ key: `${i}`, label: `${SETS[m.k]} (all 128)`, name: '', msgs: [r] }, ...range(COUNT.templates, (n) => { const d = part(m.data, o.size, n); return item(`:${n}`, `${o.label} ${String(n + 1).padStart(3, '0')}`, o.key, d, [], o.name(d)); })];
  });
}
const MODES = ['Program', 'Program edit', 'Drum Kit', 'Drum Kit edit', 'Global'];
const TEXT = {
  [FN.editReq]: () => 'request edit buffer', [FN.programReq]: (m) => `request program ${P.progLabel(m.n)}`, [FN.kitEditReq]: () => 'request drum kit edit buffer', [FN.kitReq]: (m) => `request drum kit ${P.kitLabel(m.n)}`, [FN.motionEditReq]: () => 'request formant motion',
  [FN.motionReq]: (m) => `request formant motion ${m.n + 1}`, [FN.globalReq]: () => 'request global settings', [FN.templateReq]: (m) => `request ${SETS[m.k]?.toLowerCase()}`, [FN.modeReq]: () => 'request mode',
  [FN.edit]: (m) => `program "${P.nameAt(m.data, 0)}"`, [FN.program]: (m) => `program ${P.progLabel(m.n)} "${P.nameAt(m.data, 0)}"`, [FN.kitEdit]: (m) => `drum kit "${P.nameAt(m.data, 0)}"`, [FN.kit]: (m) => `drum kit ${P.kitLabel(m.n)} "${P.nameAt(m.data, 0)}"`,
  [FN.motionEdit]: (m) => `formant motion, ${C.stepsOf(m.data)} steps`, [FN.motion]: (m) => `formant motion ${m.n + 1}, ${C.stepsOf(m.data)} steps`, [FN.global]: () => 'global settings', [FN.template]: (m) => SETS[m.k].toLowerCase(),
  [FN.mode]: (m) => `mode ${MODES[m.n] ?? m.n}`, [FN.setMode]: (m) => `mode ${MODES[m.n] ?? m.n}`, [FN.write]: (m) => `store program ${P.progLabel(m.n)}`, [FN.kitWrite]: (m) => `store drum kit ${P.kitLabel(m.n)}`, [FN.motionWrite]: (m) => `store formant motion ${m.n + 1}`,
  [FN.written]: () => 'stored', [FN.writeError]: () => 'not stored', [FN.ok]: () => 'received', [FN.error]: () => 'refused', [FN.format]: () => 'not understood',
};
function describeOf(m) {
  if (m.good && (m.fn === FN.change || m.fn === FN.kitChange)) {
    const kitMsg = m.fn === FN.kitChange, p = (kitMsg ? KIT_IDS : PROGRAM_IDS).get(`${m.id}/${m.sub}`), s = p && (kitMsg ? P.KIT_SECTIONS : P.PROGRAM_SECTIONS).find((x) => x.key === p.section)?.label;
    if (p) return `${s} ${p.group}: ${p.label} = ${p.dynamic ? m.value : formatParam(p, m.value)}`;
    return nameByte(kitMsg, m.id, m.sub) >= 0 ? `name character ${m.sub + 1} = "${String.fromCharCode(m.value)}"` : `change ${m.id.toString(16)} ${m.sub.toString(16)} = ${m.value}`;
  }
  return m.good ? TEXT[m.fn]?.(m) ?? 'message' : 'damaged message';
}
const FX_TYPE = new Set(P.PROGRAM.filter((p) => /fx\d?_type$/.test(p.key)).map((p) => `${p.id}/${p.sub}`)); // an effect takes about 170 ms to load; several at once leave one with the settings of the type before
const isMsg = (raw) => !!C.parse(raw);
const DUMPS = new Set([FN.edit, FN.program, FN.kitEdit, FN.kit, FN.motionEdit, FN.motion, FN.global, FN.template]);
const WRITES = new Set([FN.write, FN.kitWrite, FN.motionWrite]);
const step = (entry, label, bytes, ok, size) => ({ entry, label, group: entry, bytes: (ctx) => bytes(ch(ctx)), accept: (raw) => { const m = C.parse(raw); return !!m?.good && ok(m); }, expect: 1, retry: 2, timeout: waitFor(wire(size)), seconds: Math.max(0.1, wire(size) * 0.00032) });
const request = (label, make) => ({ label, bytes: (ctx) => make(ch(ctx)) });

export default {
  unitSetup: [
    { name: 'SystemEx', value: 'ENA', where: 'GLOBAL, page P06 MIDI FILTER', need: 'everything this editor reads and sends.', required: true },
    { name: 'Routing', value: 'USB+MIDI or MIDI', where: 'GLOBAL, page P04 MIDI', need: 'any answer on the MIDI sockets.', required: true, when: 'on the MIDI sockets' },
    { name: 'Protect', value: 'Off', where: 'GLOBAL, page P02 MEMORY', need: 'Store, and sending the global settings.' },
  ],
  coverage: 'Edits every program (four timbres, vocoder, effects, arpeggiator, both step sequencers), the 32 drum kits, 16 formant motions, all templates and the global settings; reads, stores and dumps them. Checked with its own OS in an emulator, not on hardware.',
  gapAfter: (b) => { const m = C.parse(b); return !m ? 0 : m.fn === FN.template || m.fn === FN.global ? 500 : DUMPS.has(m.fn) || WRITES.has(m.fn) ? 150 : m.fn === FN.setMode ? 200 : m.fn === FN.change && FX_TYPE.has(`${m.id}/${m.sub}`) ? 200 : 0; },
  simulate,
  sysex: { manufacturer: [0x42], model: [C.ID], deviceIdDefault: 0 },
  unitName: NAME, describe: (raw) => { const m = C.parse(raw); return m ? `${NAME} ${describeOf(m)}` : null; }, refusal: korgRefusal((raw) => C.parse(raw)?.fn, { [FN.error]: 'data load error; look at Memory Protect (Global, P02)', [FN.writeError]: 'write error; look at Memory Protect (Global, P02)' }), recognise: isMsg, isOwn: isMsg, isRequest: (raw) => C.REQUESTS.has(C.parse(raw)?.fn),
  identity: C.identity, describeIdentity: (raw) => (C.identity(raw) ? `Korg ${NAME} (OS ${raw[11]}.${two(raw[10] === 0 ? 0 : raw[10])})` : null), libraryItems,
  rewriteOnSend: (x, ctx) => { const m = C.parse(x); if (!m || m.ch === ch(ctx)) return null; const y = Uint8Array.from(x); y[2] = 0x30 | ch(ctx); return [y]; },
  skipOnSend: (x) => { const m = C.parse(x); return !m ? null : C.ANSWERS.has(m.fn) ? `answers of the ${NAME} (not data it takes)` : C.REQUESTS.has(m.fn) ? `requests (they ask the ${NAME} for data)` : DUMPS.has(m.fn) && !m.good ? 'incomplete dumps' : null; },
  awaitOnSend: (b) => {
    const fn = C.parse(b)?.fn;
    if (!DUMPS.has(fn) && !WRITES.has(fn)) return null;
    const good = WRITES.has(fn) ? FN.written : FN.ok;
    return { timeout: 5000 + b.length * 0.5, answer: (raw) => [good, FN.error, FN.writeError, FN.format].includes(C.parse(raw)?.fn), ok: (raw) => C.parse(raw)?.fn === good };
  },
  objects: [program, kit, motion, timbreObj, insertObj, masterObj, globalObj],
  requests: [request('Program edit buffer', M.editReq), request('Drum kit edit buffer', M.kitEditReq), request('Global settings', M.globalReq), ...SETS.map((label, k) => request(label, (c) => M.templateReq(c, k)))],
  fullDump: [
    step('Global settings', 'Global settings', M.globalReq, (m) => m.fn === FN.global, SIZE.global),
    ...range(COUNT.programs, (n) => step(`Programs ${String.fromCharCode(65 + (n >> 4))}`, `Program ${P.progLabel(n)}`, (c) => M.programReq(c, n), (m) => m.fn === FN.program && m.n === n, SIZE.program)),
    ...range(COUNT.kits, (n) => step('Drum kits', `Drum kit ${P.kitLabel(n)}`, (c) => M.kitReq(c, n), (m) => m.fn === FN.kit && m.n === n, SIZE.kit)),
    ...range(COUNT.motions, (n) => step('Formant motions', `Formant motion ${n + 1}`, (c) => M.motionReq(c, n), (m) => m.fn === FN.motion && m.n === n, C.MOTION_SIZE)),
    ...SETS.map((label, k) => step(label, label, (c) => M.templateReq(c, k), (m) => m.fn === FN.template && m.k === k, SIZE[C.KINDS[k]] * COUNT.templates)),
  ],
  _unit: unit,
};
