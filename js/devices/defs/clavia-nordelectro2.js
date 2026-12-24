// Clavia Nord Electro 2 (2002, OS 3.04; 61 and 73 keys, Sixty One, Seventy Three, Rack): its 48 programs.
// Bytes: clavia-nordelectro2-data.js; controls: clavia-nordelectro2-params.js; evidence and hand-over:
// docs/devices/clavia-nordelectro2.md.
//
// The unit takes programs over MIDI (edit buffer and memory) but has no request for them: it sends them from its own
// Dump menu, so every read asks the user for that and waits for what arrives. Programs have no names.
import * as D from './clavia-nordelectro2-data.js';
import { PARAMS, LAYOUT, SECTIONS, GROUP_INFO, describeProgram } from './clavia-nordelectro2-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordelectro2-translate.js';
import { simulator } from './clavia-nordelectro2-sim.js';

const MODEL_NAME = 'Nord Electro 2';
const chan = (ctx) => (ctx?.channel ?? 0) & 15;
/** Six banks of eight, as the panel has them. */
const place = (_b, i) => `${'ABCDEF'[i >> 3]}${(i & 7) + 1}`;
const DUMP = 'On the unit hold SHIFT and press DUMP (the left OCTAVE SHIFT button)';
const ALL_STEPS = `${DUMP}, press UP until the display shows AL, then press STORE.`;
const ONE_STEPS = `${DUMP}, press UP until the display shows Pr, then press STORE.`;

/** Wait for what the user starts on the unit's Dump menu. take(raw): undefined to go on waiting. */
function waitFor(api, what, steps, take, stop) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive programs.'));
  api.toast?.(`${steps} Waiting for it...`, 'info', 20000);
  return new Promise((resolve, reject) => {
    let off = null, tick = null;
    const end = (f, v) => { clearInterval(tick); off?.(); f(v); };
    const until = Date.now() + 60000;
    tick = setInterval(() => { if (stop?.()) end(resolve, null); else if (Date.now() > until) end(reject, new Error(`Nothing arrived. ${steps}`)); }, 250);
    off = tr.on('sysex', (raw) => { if (!D.isProgram(raw)) return; const v = take(raw); if (v !== undefined) end(resolve, v); });
    if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(what).forEach((m) => tr._reply(m, 300)); // the demo's panel
  });
}
const fetchStored = (api, _b, i) => waitFor(api, 'all', ALL_STEPS, (raw) => (raw[4] === D.STORE && D.numberOf(raw) === i ? D.decodeProgram(raw) : undefined));

const edit = (d) => D.encodeProgram(D.EDIT, 0, d);
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: D.SIZE, init: D.initProgram, params: PARAMS, cols: 3,
  sections: SECTIONS, layout: LAYOUT, groupInfo: GROUP_INFO, autoLoad: false, fetchOnOpen: false, name: describeProgram,
  note: 'Get from device waits until you send the program from the unit\'s Dump menu (Pr). Changes are heard at once; use Store to keep them.',
  fetch: (api) => waitFor(api, 'program', ONE_STEPS, (raw) => (raw[4] === D.EDIT ? D.decodeProgram(raw) : undefined)),
  match: (raw) => D.isProgram(raw) && raw[4] === D.EDIT, decode: D.decodeProgram,
  // the piano is loaded by the sub type's controller, so a change of either sends both
  sendParam: (p, _v, d, ctx) => (p.at === D.PIANO || p.at === D.SUBTYPE ? [D.PIANO, D.SUBTYPE] : [p.at]).map((at) => [0xb0 | chan(ctx), ...D.controllerFor(at, d)]),
  sendAll: { label: 'Send to the edit buffer', title: 'Send the whole program (heard at once, not stored)', build: edit },
  receive: (raw, data, ctx) => {
    if (D.isProgram(raw) && raw[4] === D.EDIT) return D.decodeProgram(raw);
    if (raw[0] !== (0xb0 | chan(ctx))) return null;
    const d = Uint8Array.from(data);
    return D.applyController(d, raw[1], raw[2]) ? D.clean(d) : null;
  },
  toSyx: edit,
  fromSyx: (msgs) => { const m = msgs.find(D.isProgram); return m ? D.decodeProgram(m) : null; },
  actions: [{ label: 'Init', title: 'Start from a plain organ (not sent until you change something or press Send)', run: (api) => api.setData(D.initProgram()) }],
  slots: {
    label: 'Programs', banks: [[0, 'A1-F8']], count: D.COUNT, slotLabel: place, name: describeProgram,
    fetch: fetchStored,
    // choosing the program that is selected already does nothing in the OS, so another one goes first
    recall: (_b, i, ctx) => [[0xc0 | chan(ctx), i ^ 1], [0xc0 | chan(ctx), i]],
    scanBank: async (api, _b, onName, shouldStop) => {
      const seen = new Set();
      let last = 0; // the unit leaves out a memory that holds nothing valid: then the dump is over when it goes quiet
      await waitFor(api, 'all', ALL_STEPS, (raw) => {
        const n = D.numberOf(raw);
        if (raw[4] !== D.STORE || n >= D.COUNT) return undefined;
        seen.add(n); last = Date.now(); onName(n, describeProgram(D.decodeProgram(raw)));
        return seen.size === D.COUNT ? true : undefined;
      }, () => shouldStop?.() || (seen.has(D.COUNT - 1) && Date.now() - last > 1500));
    },
    scanNote: () => `The unit sends its programs from its own menu. Press Read names, then: ${ALL_STEPS}`,
    store: (_b, i, _ctx, d) => D.encodeProgram(D.STORE, i, d),
    note: 'Programs have no names: the list shows the upper drawbars or the piano. Edit and Read names wait for the unit\'s All Programs dump (AL).',
  },
  generator: true, category: programCategory,
  toCommon: programToCommon, fromCommon: programFromCommon,
};

const def = {
  simulate: simulator,
  sysex: { manufacturer: [0x33], model: D.MODEL, deviceIdDefault: D.ID },
  deviceId: false, identity: false, // the OS takes any ID and answers no identity request
  minGap: 1,
  // how long a message keeps the OS busy, measured in the emulator (stored up to 20 ms, edit buffer 192, program change
  // 209: longest when the instrument changes) and doubled or more for a slower unit
  gapAfter: (b) => (b[0] !== 0xf0 ? ((b[0] & 0xf0) === 0xc0 ? 400 : 0) : b[4] === D.STORE ? 100 : b[4] === D.EDIT ? 400 : 0),
  unitSetup: [
    { name: 'MIDI CH', value: 'as on this page', where: 'SHIFT + PROGRAM 1, then {up} UP or {down} DOWN', need: 'live edits and Play.' },
    { name: 'MEM LOCK', value: 'OF', where: 'SHIFT + PROGRAM 5, then {down} DOWN', need: 'storing.', more: 'The manual asks for it. OS 3.04 stores either way.' },
  ],
  panelDump: { text: `${DUMP.replace('On the unit hold', 'hold')}, press UP until the display shows AL, then press STORE`, quiet: 3000, expect: D.COUNT },
  recognise: D.isProgram,
  isOwn: D.isOurs,
  isRequest: (raw) => D.isOurs(raw) && raw[4] === 0 && raw.length === 6,
  describe: (raw) => {
    if (!D.isOurs(raw)) return null;
    if (D.isProgram(raw)) return `${MODEL_NAME} program ${raw[4] === D.STORE ? place(0, D.numberOf(raw)) : '(edit buffer)'}`;
    if (D.isVersion(raw)) return `${MODEL_NAME} OS ${D.versionOf(raw).os}`;
    return raw[4] === 0 ? `${MODEL_NAME} version request` : null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (!D.isProgram(m)) return [];
    const data = D.decodeProgram(m), n = D.numberOf(m);
    return [{ key: String(i), label: m[4] === D.STORE ? `Program ${place(0, n)}` : 'Program', name: describeProgram(data), object: 'program', data, msgs: [m] }];
  }),
  sendQuestion: (msgs) => {
    const n = new Set(msgs.filter((m) => D.isProgram(m) && m[4] === D.STORE).map(D.numberOf)).size;
    return n ? { title: 'Store', ok: 'Send', text: `This replaces ${n === D.COUNT ? 'all 48 programs' : `${n} program${n === 1 ? '' : 's'}`} in the unit's memory.`, more: 'Save the unit\'s own programs first: Complete dump.' } : null;
  },
  objects: [program],
  requests: [{ label: 'OS version', bytes: () => D.askVersion(), needs: 'reply' }],
  usage: 'Use the MIDI sockets: the USB port only loads pianos.',
  coverage: 'Edits every value of a Nord Electro 2 program live and stores programs into A1 to F8, for OS 3.04. The unit sends programs only from its own Dump menu: the editor says how. Not covered: system settings (tuning, key click, pedals). Checked with its own OS in an emulator, not on hardware.',
};
export default def;
