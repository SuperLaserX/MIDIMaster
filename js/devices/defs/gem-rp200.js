// Generalmusic RP200 / RP220 / GRP300 digital pianos (docs/devices/gem-rp200.md): the 64 User presets. Read from the operating system (v1.02) and
// checked by running it (tools/gem/rp_board.mjs, tests/gem-rp200-emu.test.js), not on hardware.
//
// The unit stores each preset it receives and sends its 64 presets only from its panel. After a Program Change it plays a User preset from its memory,
// so a preset is sent as the message, then the Program Change that plays it. Three settings of the Main sound are controllers, heard at once.
// Everything else the unit takes as SysEx (service commands that write to its sound chips) and CC 117 / 118 (its panel buttons, which reach Restore
// and Store) is left out on purpose: see `tidySend`.

import { toast } from '../../core/ui/dom.js';
import * as P from './gem-rp200-params.js';
import * as T from './gem-rp200-translate.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), chan = (ctx) => (ctx?.channel ?? 0) & 15, LAST = P.PRESETS - 1;
const DUMP_STEPS = 'GENERAL, > (MIDI menu), ENTER, > > > to PRESET MIDI DUMP, ENTER, ENTER';
const states = new WeakMap(), none = {};
/** What is known for this session: the presets read or stored (place -> bytes), and whether each change is sent. */
function stateOf(ctx) { const key = ctx?.data ?? none; if (!states.has(key)) states.set(key, { bank: new Map(), live: false }); return states.get(key); }
const user = (ctx, n) => [0xc0 | chan(ctx), 64 + n];
const storeAt = (d, n, ctx) => { stateOf(ctx).bank.set(n, Uint8Array.from(d)); return [P.buildPreset(d, n), user(ctx, n)]; };
const presets = (msgs) => msgs.map((m) => P.parsePreset(m)).filter(Boolean);

// ------------------------------------------------------------------ the dump that the panel starts
const heard = { g: null, off: null };
/** Keeps the presets of a dump when one comes. Called from def.status, as that runs when a connection opens. */
function follow(g) {
  if (heard.g === g) return; heard.off?.(); Object.assign(heard, { g, off: null }); if (!g?.transport?.on) return; let timer = null;
  const off = g.transport.on('sysex', (raw) => { const p = P.parsePreset(raw); if (!p) return; stateOf(g.ctx).bank.set(p.n, p.data); timer ??= setTimeout(() => { timer = null; g.emit?.('object', 'preset'); g.emit?.('names', 'preset'); }, 300); });
  heard.off = () => { off?.(); clearTimeout(timer); };
}
/** Waits for the dump: the presets that came, once all are there or none came for a while. */
function listen(g, { first, start }) {
  return new Promise((resolve, reject) => {
    const got = new Map(); let timer, off;
    const end = (done) => { clearTimeout(timer); off?.(); done(); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(() => end(() => (got.size ? resolve(got) : reject(new Error('No presets came. Start the dump on the unit.')))), ms); };
    off = g.transport.on('sysex', (raw) => { const p = P.parsePreset(raw); if (!p) return; got.set(p.n, p.data); if (got.size === P.PRESETS) end(() => resolve(got)); else wait(4000); });
    wait(first); start?.();
  });
}
async function fetchAll(api) {
  const { g } = api, sim = g.transport.sim; if (!sim) api.toast?.(`On the ${g.entry?.model ?? 'unit'}: ${DUMP_STEPS}.`, '', 15000);
  const got = await listen(g, { first: sim ? 3000 : 90000, start: sim ? () => { for (const m of sim.dump()) setTimeout(() => g.transport.emit('sysex', Uint8Array.from(m)), 1); } : null }), st = stateOf(api.ctx);
  for (const [n, d] of got) st.bank.set(n, d); g.emit?.('names', 'preset');
  return Uint8Array.from(got.get(0) ?? [...got.values()][0]);
}

// ------------------------------------------------------------------ the preset page
const LAST_NAME = P.placeLabel(LAST);
const preset = {
  key: 'preset', page: 'Preset', icon: '♪', label: 'Preset', size: P.SIZE, init: P.init, params: P.PARAMS, cols: 3, layout: P.LAYOUT.map((group) => ({ group })),
  fetchOnOpen: false, readNeedsButton: 'start the dump on the unit', name: P.nameOf, setName: P.putName,
  nameField: { length: P.NAME_LENGTH, chars: P.CHARS, upper: true, get: P.nameOf, set: P.putName, help: 'Up to 16 characters: capitals, digits and , . _ ` ! / ? < > - $ *' },
  warning: () => `Volume and sends of Main change at once. You hear other changes after Send, or with Live on.`,
  note: `Send and Live use User preset ${LAST_NAME} as their place. The unit has no edit memory for MIDI.`,
  fetch: fetchAll,
  sendParam: (p, _v, d, ctx) => (p.cc ? [0xb0 | chan(ctx), p.cc, d[p.offset]] : stateOf(ctx).live ? storeAt(d, LAST, ctx) : []),
  sendAll: { label: `Send (writes User preset ${LAST_NAME})`, memory: true, build: (d, ctx) => storeAt(d, LAST, ctx) },
  badge: (g) => (stateOf(g.ctx).live ? { text: 'Live', kind: 'live', title: `Each change is written to User preset ${LAST_NAME} and played` } : null),
  actions: [
    { label: 'Live', title: `On or off: write each change to User preset ${LAST_NAME} and play it`, run: async (api) => {
      const st = stateOf(api.ctx);
      if (!st.live && !(await api.confirm('Live', `Each change then replaces User preset ${LAST_NAME} on the unit. Sound follows after about a second.`, 'Turn on'))) return;
      st.live = !st.live; api.g.emit?.('badge', 'preset'); if (st.live) api.send(storeAt(api.data, LAST, api.ctx));
    } },
    { label: 'Init', title: 'One piano with a room reverb', run: async (api) => api.setData(P.init()) },
  ],
  toSyx: (d) => P.buildPreset(d, LAST), fromSyx: (msgs) => presets(msgs)[0]?.data ?? null,
  slots: {
    label: 'Presets', banks: [[0, 'User'], [1, 'Internal']], count: P.PRESETS, slotLabel: (_b, i) => P.placeLabel(i), name: P.nameOf, writable: (b) => b === 0, scannable: () => false,
    names: (b, ctx) => { const { bank } = stateOf(ctx); return b === 0 && bank.size ? upTo(P.PRESETS).map((i) => (bank.has(i) ? P.nameOf(bank.get(i)) : null)) : null; },
    recall: (b, i, ctx) => (b ? [0xc0 | chan(ctx), i] : user(ctx, i)),
    fetch: async (api, b, i) => {
      if (b) throw new Error('The unit does not send Internal presets. Store it as a User preset on the unit first.');
      const d = stateOf(api.ctx).bank.get(i); if (!d) throw new Error('Click Get from device and start the dump on the unit first.');
      api.send(user(api.ctx, i)); return Uint8Array.from(d);
    },
    store: (_b, i, ctx, d) => storeAt(d, i, ctx),
    storeQuestion: (_b, i, ctx) => { const was = stateOf(ctx).bank.get(i); return `Replace User preset ${P.placeLabel(i)}${was ? ` (${P.nameOf(was)})` : ''} on the unit?`; },
    note: (b) => (b ? 'Fixed presets: they can only be played.' : 'Get from device reads all 64 once you start the dump on the unit.'),
  },
  toCommon: T.toCommon, fromCommon: T.fromCommon,
};

// ------------------------------------------------------------------ demo unit
function simulate() {
  const make = (name, values) => { const d = P.putName(P.init(), name); for (const [k, v] of Object.entries(values)) { const p = P.PARAMS.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v & 255; } return d; };
  const own = [make('Demo Piano', {}), make('Demo Pno+Str', { mode: 1, 'layer.sound': 28, 'layer.volume': 70, reverbType: 3 }), make('Demo Bass/EP', { mode: 2, 'main.sound': 7, 'split.sound': 43, effectType: 1 })];
  const bank = upTo(P.PRESETS).map((i) => own[i] ?? make(`Demo ${P.placeLabel(i)}`, { 'main.sound': i })); let now = Uint8Array.from(bank[0]);
  return {
    bank, now: () => now, dump: () => bank.map((d, i) => P.buildPreset(d, i)),
    handle(raw) {
      const m = Array.from(raw), p = P.parsePreset(m); if (p) { bank[p.n] = p.data; return []; } if (m[0] === 0xf0) return null;
      if ((m[0] & 0xf0) === 0xc0) { now = Uint8Array.from(m[1] > 63 ? bank[m[1] - 64] : P.init()); return []; }
      if ((m[0] & 0xf0) === 0xb0) { const x = P.PARAMS.find((q) => q.cc === m[1]); if (x) now[x.offset] = m[2]; return x ? [] : null; } return null;
    },
  };
}

// ------------------------------------------------------------------ the definition
const isButton = (m) => (m[0] & 0xf0) === 0xb0 && (m[1] === 117 || m[1] === 118);
export default {
  coverage: 'Edits, stores and plays the 64 User presets. The unit sends them only when you start the dump on its panel. Tuning, touch, master EQ and 3D DSP have no MIDI message. Checked with its operating system in an emulator, not on hardware.',
  sysex: { manufacturer: [P.MAKER], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 10,
  // it collects messages in 256 bytes and one preset takes 166; choosing a preset keeps it busy
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 2500 : b[0] === 0xf0 ? 100 : 0),
  unitSetup: [
    { name: 'MIDI CHANNEL', value: 'The MIDI channel selected here', where: 'GENERAL, > to MIDI MENU, ENTER.', need: 'choosing presets and the live controls.', required: true },
    { name: 'MIDI MODE', value: 'COMMON', where: 'GENERAL, > to MIDI MENU, ENTER.', need: 'choosing presets.', required: true, more: 'With DUAL, a Program Change picks a single sound.' },
    { name: 'MIDI IN FILTER', value: 'OFF', where: 'GENERAL, > to MIDI MENU, ENTER.', need: 'choosing presets and the live controls.', required: true },
  ],
  status: (g) => { follow(g); return []; },
  isOwn: P.isMaker, isRequest: () => false, recognise: (raw) => !!P.parsePreset(raw),
  panelDump: { text: DUMP_STEPS, quiet: 4000, expect: P.PRESETS },
  describe: (raw) => { const p = P.parsePreset(raw); return p ? `User preset ${P.placeLabel(p.n)}: ${P.nameOf(p.data)}` : P.isMaker(raw) ? 'Service message' : null; },
  libraryItems: (msgs) => presets(msgs).map(({ n, data }) => ({ key: String(n), label: `User preset ${P.placeLabel(n)}`, name: P.nameOf(data), object: 'preset', data, msgs: [P.buildPreset(data, n)] })),
  sendQuestion: (msgs) => { const l = presets(msgs); return l.length ? `This replaces ${l.length === 1 ? `User preset ${P.placeLabel(l[0].n)}` : `${l.length} User presets`} on the unit.` : null; },
  /** Only presets go. A preset the unit plays is loaded while it comes, too slowly for the next ones: another choice comes first, and at the end. */
  tidySend: (msgs, ctx) => {
    const safe = msgs.filter((m) => (m[0] === 0xf0 && m[1] === P.MAKER ? P.parsePreset(m) : !isButton(m))), list = presets(safe);
    if (safe.length < msgs.length) toast(`${msgs.length - safe.length} message(s) left out: not a whole preset.`, 'warn', 8000);
    if (!list.length) return safe; for (const { n, data } of list) stateOf(ctx).bank.set(n, data);
    const choose = user(ctx, list[0].n); return [...(list.length > 1 ? [choose] : []), ...safe.filter((m) => (m[0] & 0xf0) !== 0xc0), choose];
  },
  simulate, objects: [preset],
};
export const _test = { stateOf, follow };
