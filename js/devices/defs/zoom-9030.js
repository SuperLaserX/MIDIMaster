// Zoom 9030: from its operation manual, MIDI implementation p. 57-69 (fromDocs). The maker does not say what the bytes of a patch
// mean, so patches are kept, sent and stored whole. The effect modules are switched by controllers.
//
// F0 52 ch 03 <function> <data> F7   (ch 7F: any)     all of it only while page UTY 3-6 BULK LOAD is open on the unit
//   11 -> 21 <129 bytes>   the patch that plays, both ways     12 n   stores what plays as patch n (1-99), answer 14
//   13 -> 22 <12900 bytes>   all patches, both ways            16 -> 23   settings, both ways       15   a dump was taken
// Dumps: seven bytes in eight, the high bits first (bit 0: the first byte).

import { storeKeeper } from './store-keeper.js';
import { liveTable, steps } from './cc-live.js';

const UNIT = 'Zoom 9030', SIZE = 129, ALL = 12900, COUNT = 99, ANY = 0x7f;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export function pack(d) { const o = []; for (let i = 0; i < d.length; i += 7) { const b = Array.from(d.slice(i, i + 7)); o.push(b.reduce((a, x, k) => a | ((x >> 7) << k), 0), ...b.map((x) => x & 127)); } return o; }
export function unpack(m) { const o = []; for (let i = 0; i < m.length; i += 8) for (let k = 1; k < 8 && i + k < m.length; k++) o.push(m[i + k] | (((m[i] >> (k - 1)) & 1) << 7)); return Uint8Array.from(o); }
const msg = (fn, data = []) => [0xf0, 0x52, ANY, 0x03, fn, ...data, 0xf7];
export const M = { askNow: () => msg(0x11), now: (d) => msg(0x21, pack(d)), store: (n) => msg(0x12, [n + 1]), askAll: () => msg(0x13), all: (d) => msg(0x22, pack(d)), askSystem: () => msg(0x16) };
const ours = (raw) => !!raw && raw.length > 5 && raw[0] === 0xf0 && raw[1] === 0x52 && raw[3] === 0x03 && raw.at(-1) === 0xf7;
const LENGTH = { 0x11: 0, 0x12: 1, 0x13: 0, 0x14: 0, 0x15: 0, 0x16: 0, 0x21: pack(new Uint8Array(SIZE)).length, 0x22: pack(new Uint8Array(ALL)).length };
/** The function of a message of the right length (settings: any), or null. */
export const kind = (raw) => (ours(raw) && (raw[4] === 0x23 ? raw.length > 100 : LENGTH[raw[4]] === raw.length - 6) ? raw[4] : null);
const is = (fn) => (raw) => kind(raw) === fn, dataOf = (raw) => unpack(raw.slice(5, -1));
const keeper = storeKeeper({ unit: UNIT, what: 'copy of all patches', keyOf: (m) => ([0x12, 0x22].includes(kind(m)) ? 'all' : null), ask: () => M.askAll(), answers: () => is(0x22), label: () => 'all patches' });

const ON = { ...steps([0, 'Off'], [127, 'On']), control: 'switch', def: 127 };
const T = liveTable([
  ...[['comp', 'Compressor', 70], ['ext', 'External effect', 71], ['dist', 'Distortion', 72], ['eq', 'Equalizer', 73], ['amp', 'Amp simulator', 74], ['eff1', 'Effect 1', 75], ['eff2', 'Effect 2', 76], ['sfx', 'Special effects', 78], ['rev', 'Reverb', 77]].map(([key, label, cc]) => ({ key, group: 'Modules', label, cc, ...ON })),
  { key: 'bypass', group: 'Output', label: 'Bypass', cc: 91, ...ON, def: 0 }, { key: 'level', group: 'Output', label: 'Master level', cc: 7, def: 100 },
]);
const WHERE = 'UTY 3-6 BULK LOAD', kept = (d) => (d.some((x) => x) ? 'Kept whole (129 bytes)' : 'Nothing read yet');
const modules = {
  key: 'modules', page: 'Modules', icon: '◫', label: 'Modules', size: T.size, init: T.init, params: T.params, cols: 3, name: () => '', mainlib: false, generator: false, needs: 'cc', layout: [{ group: 'Modules' }, { group: 'Output' }],
  note: 'Switches the effects of the patch that plays. The unit does not tell how they are set, so the page may show another state at first.',
  sendAll: { label: 'Send to the 9030', title: 'All switches of this page', memory: false, build: (d, ctx) => T.all(d, ctx) }, receive: T.receiver(), toSyx: null,
};
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE, autoLoad: false, mainlib: false, generator: false, notLive: true, init: () => new Uint8Array(SIZE), cols: 1, name: () => '', needs: ['sysex', 'reply'],
  params: [{ key: 'state', offset: 0, group: 'Patch', label: 'Contents', control: 'text', readOnly: true, min: 0, max: 255, get: kept, set: () => {} }], layout: [{ group: 'Patch', wide: true }],
  note: `The maker does not say what is in a patch, so it is edited on the unit. Here it can be read, kept in the library, sent back and stored. Open ${WHERE} on the unit first.`,
  request: M.askNow, match: is(0x21), decode: dataOf, sendAll: { label: 'Send to the 9030', title: 'The patch that plays (not stored)', memory: false, build: (d) => (d.some((x) => x) ? [M.now(d)] : []) },
  toSyx: (d) => M.now(d), fromSyx: (msgs) => { const m = msgs.find(is(0x21)); return m ? dataOf(m) : null; }, receive: (raw) => (kind(raw) === 0x21 ? dataOf(raw) : null),
  actions: [{ label: 'Store as...', needs: ['sysex', 'reply'], title: 'Stores what plays now as a patch of the unit', run: async (api) => {
    const v = await api.form('Store what plays', [{ key: 'n', label: 'Patch', type: 'select', value: '0', options: range(COUNT).map((i) => ({ value: String(i), label: String(i + 1) })) }], 'Store');
    if (!v) return false; const n = Number(v.n);
    if (!(n >= 0 && n < COUNT) || !(await keeper.beforeWrite(api, [M.store(n)]))) return false;
    await api.request(M.store(n), is(0x14), () => true); api.toast(`Stored as patch ${n + 1}.`, 'good'); return false;
  } }, keeper.putBack],
};

/** The demo unit: its Bulk Load page is always open. */
function simulate() {
  const st = { all: Uint8Array.from(range(ALL), (i) => (i * 37 + 11) & 255), edit: null, cc: new Map(), system: range(516).map((i) => i % 100) }; st.edit = st.all.slice(0, SIZE);
  return { state: st, handle(raw) {
    if ((raw[0] & 0xf0) === 0xc0) { st.edit = st.all.slice(SIZE * (raw[1] % COUNT), SIZE * (raw[1] % COUNT + 1)); return []; }
    if ((raw[0] & 0xf0) === 0xb0) { st.cc.set(raw[1], raw[2]); return []; }
    switch (kind(raw)) {
      case 0x11: return [M.now(st.edit)];
      case 0x13: return [M.all(st.all)];
      case 0x16: return [msg(0x23, st.system)];
      case 0x21: st.edit = dataOf(raw); return [msg(0x15)];
      case 0x22: st.all = dataOf(raw); return [msg(0x15)];
      case 0x23: st.system = Array.from(raw.slice(5, -1)); return [msg(0x15)];
      case 0x12: st.all.set(st.edit, SIZE * (raw[5] - 1)); return [msg(0x14)];
      default: return [];
    }
  } };
}

const WORDS = { 0x11: 'question: the patch that plays', 0x12: 'store', 0x13: 'question: all patches', 0x14: 'stored', 0x15: 'taken', 0x16: 'question: settings', 0x21: 'the patch that plays', 0x22: 'all patches', 0x23: 'settings' };
export default {
  coverage: 'Switches the nine effect modules, reads, keeps, sends and stores patches as a whole. The maker does not publish what a patch contains, so its settings are edited on the unit. Built from the maker\'s MIDI document, not checked on hardware.',
  fromDocs: true, deviceId: false, sysex: { manufacturer: [0x52], model: 0x03 }, identity: (r) => r?.[0] === 0xf0 && r[1] === 0x7e && r[3] === 6 && r[4] === 2 && r[5] === 0x52 && r[6] === 3,
  unitSetup: [
    { name: 'MIDI/remote mode', value: 'MIDI OUT MODE', where: 'UTY 3-4', need: 'everything.', required: true },
    { name: 'Bulk Load page', value: 'open', where: WHERE, when: 'to read, send or store patches', need: 'patches.', more: 'The unit takes and answers messages about patches only while this page is open.' },
    { name: 'MIDI channel', value: 'the channel on this page', where: 'UTY 3-1 MIDI CH SEL', need: 'the switches on the Modules page.' },
  ],
  recognise: (raw) => kind(raw) !== null, isOwn: ours, isRequest: (raw) => [0x11, 0x13, 0x16].includes(kind(raw)), describe: (raw) => { const k = kind(raw); return k === null ? null : `${UNIT} ${WORDS[k]}${k === 0x12 ? ` as patch ${raw[5]}` : ''}`; },
  skipOnSend: (raw) => (!ours(raw) || [0x11, 0x12, 0x13, 0x16, 0x21, 0x22, 0x23].includes(kind(raw)) ? null : 'it is no patch and no request'),
  sendQuestion: (msgs) => (msgs.some(is(0x22)) ? 'This replaces all 99 patches of the 9030. Go on?' : null),
  gapAfter: (b) => (b[0] !== 0xf0 ? 0 : { 0x12: 300, 0x21: 150, 0x22: 3000, 0x23: 500 }[b[4]] ?? 0), beforeWrite: keeper.beforeWrite, simulate,
  libraryItems: (msgs) => msgs.map((m, i) => (kind(m) === 0x21 ? { key: String(i), label: 'Patch', msgs: [m], name: '', object: 'patch', data: dataOf(m) } : null)).filter(Boolean),
  objects: [modules, patch],
  requests: [{ label: 'The patch that plays', bytes: () => M.askNow() }, { label: 'All patches', bytes: () => M.askAll() }, { label: 'Settings', bytes: () => M.askSystem() }],
  fullDump: [
    { label: 'Patches 1 to 99', entry: 'Patches', group: 'Patches', bytes: () => M.askAll(), expect: 1, timeout: 8000, seconds: 5, accept: is(0x22) },
    { label: 'Settings', entry: 'Settings', group: 'Settings', bytes: () => M.askSystem(), expect: 1, timeout: 3000, seconds: 0.3, accept: is(0x23) },
  ],
  midiNotes: ['Program changes select patches by the program change table of the unit (UTY 3-2).'],
};
