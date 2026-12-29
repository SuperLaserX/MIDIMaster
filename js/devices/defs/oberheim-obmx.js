// Oberheim OB-Mx (1994): analog synthesizer in a rack, 2 to 12 voices, 128 instruments and 128 multis of six parts. How it was found and
// what the unit does with each message: docs/devices/oberheim-obmx.md; tests/oberheim-obmx*.test.js.
//   It answers no request: it sends only from its own Send page. What it receives goes straight into its memory, and the program that
//   plays follows. So a change is heard only when it is written: "Edit live" does that, into the instrument chosen for it.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import * as D from './oberheim-obmx-data.js';
import { simulate } from './oberheim-obmx-sim.js';
import { instrumentToCommon, instrumentFromCommon, multiToCommon, multiFromCommon } from './oberheim-obmx-translate.js';

const FAMILY = 'oberheim-obmx', NAME = 'OB-Mx', KEEP = 600000;
const WORD = { instrument: 'Instr', multi: 'Multi', tuning: 'TuneT' }, WHAT = { instrument: 'instrument', multi: 'multi', tuning: 'tuning table', globals: 'global settings' };
const syx = (msg) => Uint8Array.from(msg), LAST = 127;
const blocksOf = { instrument: D.instrumentBlocks, multi: D.multiBlocks, tuning: (n, d) => [D.tuningBlock(n, d)] };

// ------------------------------------------------------------------ what the unit sent from its Send page
/** Kept 10 minutes and changed with every store; of one connection. */
const unit = { tr: null, at: 0, got: null };
function kept(api) { return unit.got && unit.tr === api.g?.transport && Date.now() - unit.at < KEEP ? unit.got : null; }
function take(api, raw) {
  unit.got = D.collect([raw], kept(api) ?? undefined); unit.tr = api.g.transport; unit.at = Date.now();
  const now = D.collect([raw]); for (const kind of ['instrument', 'multi', 'tuning']) for (const [n, d] of now[kind]) if (n < (kind === 'tuning' ? D.TABLES : D.COUNT)) api.g.setSlotName?.(kind, 'user', n, D.nameOf(d));
  return now;
}
const pages = (kind, n) => (kind === 'globals' ? 'Globals' : `${WORD[kind]}:${n + 1}`);
/** Waits until the unit has sent this item. */
function listen(api, kind, n = 0, { first = 60000 } = {}) {
  const tr = api.g?.transport, item = pages(kind, n), have = (got) => (kind === 'globals' ? D.globalsOf(got.globals) : got[kind].get(n));
  if (!tr?.on) return Promise.reject(new Error(`No MIDI input is open to receive the ${WHAT[kind]}.`));
  api.toast?.(`On the ${NAME}, open the page that starts with "Send:", choose ${item} and press Enter.`, 'info');
  return new Promise((resolve, reject) => {
    let off = null; const end = (f, x) => { clearTimeout(timer); off?.(); f(x); };
    const timer = setTimeout(() => end(reject, new Error(`Nothing arrived. On the ${NAME}, choose ${item} on the page that starts with "Send:" and press Enter.`)), first);
    off = tr.on('sysex', (raw) => { if (!D.parse(raw)) return; const now = take(api, raw), d = have(now); if (d) end(resolve, d); else end(reject, new Error(`The ${NAME} sent something else. Choose ${item} on its page that starts with "Send:".`)); });
    // demo mode: as if the buttons were pressed
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump(kind, n, 1).forEach((m) => tr._reply(m, 200));
  });
}
const fetchItem = async (api, kind, n) => { const known = kind === 'globals' ? D.globalsOf(kept(api)?.globals ?? new Map()) : kept(api)?.[kind].get(n); return Uint8Array.from(known ?? await listen(api, kind, n)); };
/** What the editor stores is what the unit holds then. */
const keep = (kind, n, d) => { unit.got?.[kind].set(n, Uint8Array.from(d)); };

// ------------------------------------------------------------------ playing, storing, live editing
/** Selects instrument or multi n (0-255) in its mode, about 1 s later. Not with a program change: when SysEx follows one in 1.3 to 1.5 s, the
 *  program loses its place in that message (docs/devices/oberheim-obmx.md). */
const select = (kind, n) => [D.wrap(D.globalBlock(D.G.mode, kind === 'multi' ? 1 : 0), D.globalBlock(kind === 'multi' ? D.G.multi : D.G.instrument, n))];
const work = { instrument: 0, multi: 0, tuning: 0 }, live = { instrument: null, multi: null };
/** Live editing holds for one connection and one number. */
const isLive = (kind) => { const l = live[kind]; return !!l && l.g.connected !== false && l.g.transport === l.tr && l.n === work[kind]; };
async function startLive(api, kind) {
  const n = work[kind], what = `${WHAT[kind]} ${n + 1}`, name = api.g.ctx?.names?.[kind]?.get?.(`user:${n}`);
  if (!(await api.confirm(`Edit live in ${what}`, `The sound on this page goes into ${what}${name ? ` ("${name}")` : ''} of the ${NAME} now, and so does each change. What is there is replaced. To keep it, first send it from the ${NAME} (page that starts with "Send:") and save it.`, 'Edit live'))) return false;
  const d = api.data; api.send([D.wrap(...blocksOf[kind](n, d)), ...select(kind, n)]); keep(kind, n, d);
  live[kind] = { g: api.g, tr: api.g.transport, n }; api.g.setSlotName?.(kind, 'user', n, D.nameOf(d)); api.refresh?.(); return true;
}
const change = (kind, make) => (_p, _v, d) => { if (!isLive(kind)) return null; keep(kind, work[kind], d); return [D.wrap(make(work[kind], d))]; };
const instrumentChange = (p, v, d) => change('instrument', p.section === 'mod' ? D.modBlock : D.paramBlock)(p, v, d), multiChange = (p, v, d) => change('multi', p.section === 'voices' ? D.commonBlock : D.partsBlock)(p, v, d);
const shared = (params, key) => params.map((p) => ({ ...p, sendKey: key(p) }));

function program(kind, size, more) {
  const name = WHAT[kind], Name = name[0].toUpperCase() + name.slice(1), nameBlock = kind === 'multi' ? D.multiNameBlock : D.nameBlock, plain = kind === 'multi' ? D.initMulti : D.initInstrument;
  const number = (n) => `${name} ${n + 1}`, holds = (n, ctx) => { const t = ctx?.names?.[kind]?.get?.(`user:${n}`); return t ? ` ("${t}")` : ''; };
  const question = (n, ctx) => `Store into ${number(n)}${holds(n, ctx)} of the ${NAME}? This replaces what is there.`;
  return {
    key: kind, page: Name, label: Name, size, init: () => plain(), fetchOnOpen: false, name: D.nameOf,
    get notLive() { return !isLive(kind); },
    warning: () => (isLive(kind) ? `Live: each change is stored in ${number(work[kind])} of the ${NAME}.` : ''),
    nameField: { length: D.NAME, get: D.nameOf, set: (d, t) => D.putName(d, t), allow: (c) => c >= 32 && c < 127, help: `Up to ${D.NAME} characters.`, send: (d) => (isLive(kind) ? [D.wrap(nameBlock(work[kind], d))] : null) },
    fetch: async (api) => { const n = work[kind]; live[kind] = null; return fetchItem(api, kind, n); },
    target: { label: Name, title: `The ${name} of the ${NAME} that Send, Edit live and Get use`, options: (ctx) => Array.from({ length: D.COUNT }, (_, i) => [i, `${i + 1} ${ctx?.names?.[kind]?.get?.(`user:${i}`) ?? ''}`.trim()]), value: () => work[kind], set: (v) => { work[kind] = Number(v); live[kind] = null; } },
    sendAll: { label: 'Send', title: `Store the whole ${name} into the number chosen here, and play it`, question: (_d, ctx) => question(work[kind], ctx), build: (d) => { keep(kind, work[kind], d); return [D.wrap(...blocksOf[kind](work[kind], d)), ...select(kind, work[kind])]; } },
    actions: [
      { label: 'Edit live', title: 'Hear each change at once. Each change is stored in the number chosen here.', available: () => !isLive(kind), run: (api) => startLive(api, kind) },
      { label: 'Stop live', title: 'Changes stay in the editor again', available: () => isLive(kind), run: (api) => { live[kind] = null; api.refresh?.(); } },
      { label: 'Init', title: `A plain ${name} to start from. Nothing goes to the unit yet.`, run: (api) => { live[kind] = null; api.setData(plain()); } },
    ],
    toSyx: (d) => syx(D.wrap(...blocksOf[kind](LAST, d))), fromSyx: (msgs) => { const [d] = D.collect(msgs)[kind].values(); return d ?? null; },
    slots: {
      label: `${Name}s`, banks: [['user', `${Name}s 1 to 128`], ['rom', `${Name}s 129 to 256 (ROM)`]], count: D.COUNT, slotLabel: (b, i) => `${b === 'rom' ? i + 129 : i + 1}`, name: D.nameOf, needs: 'reply',
      writable: (b) => b === 'user', scannable: () => false, note: (b) => (b === 'rom' ? 'In ROM: they can be played, not read.' : `Edit waits until you send the ${name} from the ${NAME}. What it sent is kept for 10 minutes.`),
      fetch: async (api, b, i) => { if (b === 'rom') throw new Error(`The ${NAME} cannot send its ROM ${name}s. Copy one to 1 to 128 on the unit first.`); const d = await fetchItem(api, kind, i); work[kind] = i; live[kind] = null; return d; },
      recall: (b, i) => select(kind, b === 'rom' ? i + D.COUNT : i),
      store: (_b, i, _ctx, d) => { keep(kind, i, d); return [D.wrap(...blocksOf[kind](i, d)), ...select(kind, i)]; }, storeQuestion: (_b, i, ctx) => question(i, ctx),
    },
    ...more,
  };
}

const seconds = (v, key) => { const n = Number(key.slice(1)) - 0x33, t = Number.parseFloat(n % 9 === 7 ? D.fallTime(v) : D.envTime(v)); return Number.isFinite(t) ? t : 40; };
const ENV_NOTE = 'The names of the five switches here are ours: the display of the unit does not name them.';
const instrument = program('instrument', D.INSTRUMENT, {
  icon: '◆', cols: 3, params: shared(D.INSTRUMENT_PARAMS, (p) => (p.section === 'mod' ? 'patches' : 'settings')), sections: D.INSTRUMENT_SECTIONS, sendParam: instrumentChange,
  note: 'The unit has no edit memory for MIDI: a sound is heard after it is stored. Choose an instrument that may be replaced, then Edit live.',
  groupInfo: {
    ...Object.fromEntries([1, 2, 3, 4].map((n) => [`Envelope ${n}`, { note: { 1: `Pitch and MM filter. ${ENV_NOTE}`, 2: 'OB filter and pulse width.', 3: 'Free: use it as a source in Modulation.', 4: 'The level (VCA).' }[n], envelope: { keys: D.envKeys(n), time: seconds } }])),
    'MM filter': { note: 'Low-pass. Both filters work side by side.' }, 'OB filter': { note: 'Low-pass, band-pass and high-pass at the same time: see Mix.' }, 'LFO 3': { note: 'Free: use it as a source in Modulation.' },
  },
  toCommon: instrumentToCommon, fromCommon: instrumentFromCommon, generator: { send: 'none' },
});
const multi = program('multi', D.MULTI, {
  icon: '▤', cols: 2, params: shared(D.MULTI_PARAMS, (p) => (p.section === 'voices' ? 'voices' : 'parts')), sections: D.MULTI_SECTIONS, namesFrom: ['instrument', 'tuning'], sendParam: multiChange,
  note: 'Six parts, each with an instrument and a MIDI channel. At least one part must be on.',
  groupInfo: { Voices: { note: 'With User, each voice belongs to one part. A unit has 2 to 12 voices.' } },
  multi: {
    page: 'MIDI channels', label: 'Parts', count: D.PARTS, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Instrument', params: ['Instrument'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Attenuation', params: ['Attenuation'] }, { label: 'Pan', params: ['Pan'] }],
  },
  toCommon: multiToCommon, fromCommon: multiFromCommon,
});

// ------------------------------------------------------------------ the tuning tables and the global settings
const tuning = {
  key: 'tuning', page: 'Tuning tables', icon: '♯', label: 'Tuning table', size: D.TUNING, init: () => D.equalTuning(), params: D.TUNING_PARAMS, notLive: true, fetchOnOpen: false, mainlib: false, cols: 3, name: D.nameOf,
  nameField: { length: D.NAME, get: D.nameOf, set: (d, t) => D.putName(d, t), allow: (c) => c >= 32 && c < 127, help: `Up to ${D.NAME} characters.` },
  note: 'The pitch of each key: a key and cents above it, for example C4 +28. The unit has steps of about 3 cents. Tables 10 to 19 are in ROM.',
  fetch: (api) => fetchItem(api, 'tuning', work.tuning),
  target: { label: 'Table', title: 'The tuning table that Send and Get use', options: (ctx) => Array.from({ length: D.TABLES }, (_, i) => [i, `${i + 1} ${ctx?.names?.tuning?.get?.(`user:${i}`) ?? ''}`.trim()]), value: () => work.tuning, set: (v) => { work.tuning = Number(v); } },
  sendAll: { label: 'Send', title: 'Store the whole table into the number chosen here', question: () => `Store into tuning table ${work.tuning + 1} of the ${NAME}? This replaces what is there.`, build: (d) => { keep('tuning', work.tuning, d); return [D.wrap(D.tuningBlock(work.tuning, d))]; } },
  actions: [{ label: 'Equal', title: 'Equal temperament. Send puts it in the unit.', run: (api) => api.setData(D.equalTuning()) }],
  toSyx: (d) => syx(D.wrap(D.tuningBlock(D.TABLES - 1, d))), fromSyx: (msgs) => { const [d] = D.collect(msgs).tuning.values(); return d ?? null; },
};
const settings = {
  key: 'global', page: 'Global settings', icon: '⚙', label: 'Global settings', size: D.GLOBALS, init: D.initGlobals, params: D.GLOBAL_PARAMS, fetchOnOpen: false, cols: 3, namesFrom: ['instrument', 'multi', 'tuning'],
  note: 'Each change is stored at once. SysEx is not here: with it off, the unit does not listen to this editor.',
  fetch: (api) => fetchItem(api, 'globals'), sendParam: (p, v) => { unit.got?.globals.set(p.offset, v); return [D.wrap(D.globalBlock(p.offset, v))]; },
  sendAll: { label: 'Send all', title: 'All global settings. The unit keeps them.', memory: true, build: (d) => [D.wrap(...D.globalBlocks(d))] },
  toSyx: (d) => syx(D.wrap(...D.globalBlocks(d))), fromSyx: (msgs) => D.globalsOf(D.collect(msgs).globals),
};

// ------------------------------------------------------------------ files and texts
const range = (l) => (l.length > 1 ? `s ${l[0] + 1} to ${l.at(-1) + 1}` : ` ${l[0] + 1}`), KIND_OF = { 8: 'multi', 9: 'multi', 10: 'multi', 11: 'instrument', 12: 'instrument', 13: 'instrument', 14: 'tuning' };
/** The numbers of each kind that messages hold, whole or in part. */
function numbersIn(msgs) { const out = { instrument: new Set(), multi: new Set(), tuning: new Set(), globals: new Set() }; for (const raw of msgs) for (const { type, n } of D.parse(raw) ?? []) out[KIND_OF[type] ?? 'globals'].add(n); return Object.fromEntries(Object.entries(out).map(([k, s]) => [k, [...s].sort((a, b) => a - b)])); }
function describe(raw) {
  if (!D.isOwn(raw)) return null; if (!D.parse(raw)) return `${NAME}: damaged message`;
  const l = numbersIn([raw]), out = ['instrument', 'multi', 'tuning'].filter((k) => l[k].length).map((k) => `${WHAT[k]}${range(l[k])}`);
  if (l.globals.length) { const p = l.globals.length === 1 && D.GLOBAL_PARAMS.find((q) => q.offset === l.globals[0]); out.push(p ? `global setting ${p.label}` : 'global settings'); }
  return `${NAME}: ${out.join(', ')}`;
}
function libraryItems(msgs) {
  const c = D.collect(msgs), out = [], add = (kind, n, d) => out.push({ key: `${kind}${n}`, label: `${WHAT[kind][0].toUpperCase()}${WHAT[kind].slice(1)} ${n + 1}`, name: D.nameOf(d), object: kind, data: d, msgs: [syx(D.wrap(...blocksOf[kind](n, d)))] });
  for (const kind of ['instrument', 'multi', 'tuning']) for (const [n, d] of c[kind]) if (kind !== 'tuning' || n < D.TABLES) add(kind, n, d); // (the unit sends its ROM tables too, and takes none back)
  const all = D.globalsOf(c.globals); if (all) out.push({ key: 'globals', label: 'Global settings', name: '', object: 'global', data: all, msgs: [settings.toSyx(all)] });
  return out;
}

const def = {
  simulate,
  coverage: 'Edits the instruments, the multis (six parts), the tuning tables and the global settings. The unit has no edit memory for MIDI: Edit live stores each change in the instrument you choose. It answers no request: to read it, send from its own Send page. Checked with its own programs (1.04 and 2.00) in an emulator, not on hardware.',
  sysex: { manufacturer: [0x10], model: [0x0a], deviceIdDefault: 0 }, deviceIds: compatibleIds(FAMILY), deviceId: false, identity: false,
  isOwn: D.isOwn, recognise: (raw) => D.isOwn(raw) && !!D.parse(raw), isRequest: () => false,
  unitSetup: [
    { name: 'SysEx', value: 'On', where: 'the page that starts with "Send:"', required: true, need: 'everything here. With it off, the unit shows "Sysex for OB-Mx Ignored".' },
    { name: 'BaseCh', value: 'the MIDI channel of this editor', where: 'the page that starts with "Send:"', need: 'playing the sounds from here.' },
  ],
  panelDump: { text: 'open the page that starts with "Send:", choose Dump All (or one group at a time), and press Enter', quiet: 3000 },
  // the unit takes about 0.15 s for a stored sound, 0.3 s until the voices follow, and 0.36 s for a global setting
  gapAfter: (raw) => { if (raw[0] !== 0xf0) return 0; const l = D.parse(raw); return !l ? 0 : l.some((x) => x.type !== D.T.global) ? 300 : 400; },
  describe, libraryItems,
  sendQuestion: (msgs) => { const l = numbersIn(msgs), what = ['instrument', 'multi', 'tuning'].filter((k) => l[k].length).map((k) => `${WHAT[k]}${range(l[k])}`); if (l.globals.length) what.push('global settings'); return what.length ? `This replaces ${what.join(', ')} of the ${NAME}. Go on?` : null; },
  objects: [instrument, multi, tuning, settings],
  midiNotes: [
    'Program change selects instrument 1 to 128 on the base channel (MPC:On). In Multi mode it selects the multi there, and the instrument of a part on the channel of the part.',
    'Controllers 1, 2, 4, 7, 10, 64 and 65, pitch bend, channel pressure and key pressure work. MIDI A to D have controller numbers of their own (Global settings).',
    'Tune Request (F6) tunes the voices.',
    'Not in this editor: the start of the memories, the calibration and the tests of the panel.',
  ],
};
export default def;
export const _test = { instrument, multi, tuning, settings, unit, work, live, select, isLive, listen, take };
