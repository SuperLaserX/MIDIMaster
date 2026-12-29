// Oberheim OB-8 (1983) with the MIDI board of the maker: analog synthesizer, 8 voices, 120 programs, 12 splits and 12 doubles. How it was
// found and what the unit does with each message: docs/devices/oberheim-ob8.md; tests/oberheim-ob8*.test.js.
//   A program goes straight into the memory of the unit. It is heard after a program change. So a change is heard only when it is stored:
//   "Edit live" does that, into the program chosen for it.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import * as D from './oberheim-ob8-data.js';
import { simulate } from './oberheim-ob8-sim.js';
import { toCommon, fromCommon } from './oberheim-ob8-translate.js';

const FAMILY = 'oberheim-ob8', NAME = 'OB-8';
const syx = (m) => Uint8Array.from(m), pc = (ctx, n) => [0xc0 | ((ctx?.channel ?? 0) & 15), n], play = (n, d, ctx) => [D.message(n, d), pc(ctx, n)];
const read = (api, n) => api.request(D.request(n), (raw) => D.parse(raw)?.n === n, (raw) => D.parse(raw).data);
const question = (n) => `Store into program ${D.programName(n)} of the ${NAME}? This replaces what is there.`;

// ------------------------------------------------------------------ live editing: for one connection and one program
const work = { n: 0 }; let live = null;
const isLive = () => !!live && live.g.connected !== false && live.g.transport === live.tr && live.n === work.n;
async function startLive(api) {
  const n = work.n, what = `program ${D.programName(n)}`;
  if (!(await api.confirm(`Edit live in ${what}`, `The sound on this page goes into ${what} of the ${NAME} now, and so does each change. What is there is replaced: to keep it, read it first (Programs, Edit) and save it.`, 'Edit live'))) return false;
  api.send(play(n, api.data, api.g?.ctx)); live = { g: api.g, tr: api.g.transport, n }; api.refresh?.(); return true;
}

const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: D.SIZE, init: D.initProgram, name: () => '', cols: 3,
  params: D.PARAMS.map((p) => ({ ...p, sendKey: 'program' })), sections: D.SECTIONS,
  get notLive() { return !isLive(); },
  warning: () => (isLive() ? `Live: each change is stored in program ${D.programName(work.n)} of the ${NAME}.` : ''),
  note: 'The unit has no edit memory for MIDI: a sound is heard after it is stored. Choose a program that may be replaced, then Edit live.',
  groupInfo: {
    Modulation: { note: 'One LFO: FM is pitch, filter and level, PWM is the pulse width.' },
    'Filter envelope': { envelope: { keys: { attack: 'k4', decay: 'k2', sustain: 'k6', release: 'k0' } } }, 'Loudness envelope': { envelope: { keys: { attack: 'k5', decay: 'k3', sustain: 'k7', release: 'k1' } } },
    'LFO retrigger': { note: 'Only for the LFO wave Sine + S/H.' },
  },
  fetch: (api) => { live = null; return read(api, work.n); },
  sendParam: (_p, _v, d, ctx) => (isLive() ? play(work.n, d, ctx) : null),
  target: { label: 'Program', title: `The program of the ${NAME} that Send, Edit live and Get use`, options: () => D.PROGRAMS, value: () => work.n, set: (v) => { work.n = Number(v); live = null; } },
  sendAll: { label: 'Send', title: 'Store the sound into the program chosen here, and play it', question: () => question(work.n), build: (d, ctx) => play(work.n, d, ctx) },
  actions: [
    { label: 'Edit live', title: 'Hear each change at once. Each change is stored in the program chosen here.', available: () => !isLive(), run: startLive },
    { label: 'Stop live', title: 'Changes stay in the editor again', available: isLive, run: (api) => { live = null; api.refresh?.(); } },
    { label: 'Init', title: 'A plain sound to start from. Nothing goes to the unit yet.', run: (api) => { live = null; api.setData(D.initProgram()); } },
  ],
  toSyx: (d) => syx(D.message(D.COUNT - 1, d)), fromSyx: (msgs) => D.programsIn(msgs)[0]?.data ?? null,
  slots: {
    label: 'Programs', banks: Array.from({ length: D.COUNT / 8 }, (_, i) => [i, `Group ${D.groupName(i)}`]), count: 8, slotLabel: (b, i) => D.programName(8 * b + i), needs: 'reply', writable: () => true,
    scannable: () => false, note: () => 'Programs have no names. Groups are the lights A, B, C and D: AB is A and B together.',
    fetch: async (api, b, i) => { const d = await read(api, 8 * b + i); work.n = 8 * b + i; live = null; return d; },
    recall: (b, i, ctx) => pc(ctx, 8 * b + i), store: (b, i, ctx, d) => play(8 * b + i, d, ctx), storeQuestion: (b, i) => question(8 * b + i),
  },
  toCommon, fromCommon, generator: { send: 'none' },
};
const readLayers = async (api) => { const d = new Uint8Array(D.LAYERS); for (let i = 0; i < D.LAYER_PARTS; i++) d.set(await read(api, D.FIRST_LAYER + i), i * D.SIZE); return d; };
const layers = {
  key: 'layers', page: 'Splits and doubles', icon: '▤', label: 'Splits and doubles', size: D.LAYERS, init: D.initLayers, params: D.LAYER_PARAMS, sections: D.LAYER_SECTIONS, notLive: true, mainlib: false, name: () => '',
  note: 'Two programs each, for four voices. On the unit, hold SPLIT or DOUBLE and press A to D or 1 to 8 to play one. This memory is not in the MIDI document of the maker; the program of the unit gives it.',
  fetch: readLayers, sendAll: { label: 'Send all', title: 'All 12 splits and 12 doubles', question: () => `Store all 12 splits and all 12 doubles into the ${NAME}? This replaces what is there. Get them first if you have not.`, build: (d) => D.layerMessages(d) },
  toSyx: (d) => syx(D.layerMessages(d).flat()), fromSyx: D.layersIn,
};

// ------------------------------------------------------------------ files and texts
const list = (l) => (l.length > 1 ? `s ${D.programName(l[0])} to ${D.programName(l.at(-1))} (${l.length})` : ` ${D.programName(l[0])}`);
function describe(raw) {
  if (!D.isOwn(raw)) return null;
  const m = D.parse(raw), n = m?.n ?? (D.isRequest(raw) ? raw.at(-2) : null); if (n === null) return `${NAME}: damaged or unknown message`;
  return `${NAME}${m ? '' : ' request'}: ${n < D.COUNT ? `program ${D.programName(n)}` : `splits and doubles, part ${n - D.COUNT + 1} of ${D.LAYER_PARTS}`}`;
}
const step = (n) => ({ label: n < D.COUNT ? `Program ${D.programName(n)}` : `Splits and doubles ${n - D.COUNT + 1} of ${D.LAYER_PARTS}`, bytes: () => D.request(n), expect: 1, timeout: 2000, seconds: 0.1, accept: (raw) => D.parse(raw)?.n === n, entry: n < D.COUNT ? 'Programs' : 'Splits and doubles' });

const def = {
  simulate,
  coverage: 'Edits all settings of the 120 programs, with page 2 of the panel, and the 12 splits and 12 doubles. The unit has no edit memory for MIDI: Edit live stores each change in the program you choose. Needs a MIDI board. Checked with the unit\'s own programs (B3 and B5) in an emulator, not on hardware.',
  sysex: { manufacturer: [0x10], model: [0x01], deviceIdDefault: 0 }, deviceIds: compatibleIds(FAMILY), deviceId: false, identity: false,
  isOwn: D.isOwn, recognise: (raw) => !!D.parse(raw), isRequest: D.isRequest,
  unitSetup: [
    { name: 'MEMORY PROTECT', value: 'Off', where: 'Switch on the rear panel', required: true, need: 'storing. With it on, the unit drops what it gets and gives no message.' },
    { name: 'Program change', value: 'On (light A is lit)', where: 'Press PAGE 2 twice, then A', required: true, need: 'hearing what is stored, and choosing programs. Off after each power-on.' },
    { name: 'MANUAL', value: 'Off', where: 'Press a PROGRAM button', need: 'hearing the program. In manual mode the knobs of the panel play.' },
    { name: 'Pitch bend and modulation', value: 'On (light B is lit)', where: 'Press PAGE 2 twice, then B', need: 'the wheels and the sustain pedal of this editor. Off after each power-on.' },
    { name: 'MIDI channel', value: 'OMNI (light C), or channel of this editor', where: 'PAGE 2: C is OMNI. Hold D to see or select channel 1 to 8', need: 'playing the unit from here. OMNI is on after each power-on.' },
  ],
  // its input memory holds 128 bytes. Once it is full, the unit takes no MIDI until it is switched off: 40 and 60 ms keep it at half with 8 keys held
  gapAfter: (raw) => (D.parse(raw) ? 40 : (raw[0] & 0xf0) === 0xc0 ? 60 : 0),
  describe,
  libraryItems: (msgs) => {
    const out = D.programsIn(msgs).map(({ n, data }) => ({ key: `program${n}`, label: `Program ${D.programName(n)}`, name: '', object: 'program', data, msgs: [syx(D.message(n, data))] })), l = D.layersIn(msgs);
    if (l) out.push({ key: 'layers', label: 'Splits and doubles', name: '', object: 'layers', data: l, msgs: D.layerMessages(l).map(syx) }); return out;
  },
  sendQuestion: (msgs) => { const l = [...new Set(D.programsIn(msgs).map((x) => x.n))].sort((a, b) => a - b), what = l.length ? [`program${list(l)}`] : []; if (msgs.some((m) => D.parse(m)?.n >= D.COUNT)) what.push('splits and doubles'); return what.length ? `This replaces ${what.join(' and the ')} of the ${NAME}. Go on?` : null; },
  objects: [program, layers],
  fullDump: Array.from({ length: D.COUNT + D.LAYER_PARTS }, (_, n) => step(n)),
  midiNotes: [
    'Program change 0 to 119 selects a program (light A of page 2 lit). In a split or a double it changes the sound whose light, LOWER or UPPER, is lit.',
    'Notes C2 to C7 without velocity. Controller 1, controller 64 and pitch bend work with light B of page 2 lit.',
    'PAGE 2 and WRITE send the stored program from the panel.',
    'Works also with the later MIDI board that sends messages of its own maker. That board was not checked with this editor on hardware.',
    'Not in this editor: tuning over MIDI, the settings of the levers and of the arpeggiator (the unit does not send them), calibration, tests and the cassette.',
  ],
};
export default def;
export const _test = { program, layers, work, isLive, startLive, play, live: () => live };
