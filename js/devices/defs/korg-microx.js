// Korg microX (OS 1.05; the X50 shares the OS): programs, combinations, multis, global settings, drum kits, arpeggio
// patterns and external control sets, every value as the unit's own screens show it (read from the OS image:
// re/korg/microx/work/fw_params.md), the UTILITY commands, Korg's microX Editor files and PCG import / export, and the
// realtime controls. Over USB ("microX 1 KEYBOARD" / "microX 1 SOUND") or MIDI IN / OUT. docs/devices/korg-microx.md.
//
// Modules: -midi (messages, mode, asking, connections), -params / -data (the tables from the OS image), -objects (the
// parameters of each object and how a change is sent), -commands (the UTILITY menus), -library (Branch Library, Korg's
// files), -sim (the simulator), -translate (the Head Library's shared model), -files / -pcg (Korg's file formats).

import * as X from './korg-microx-data.js';
import { SIZE, programLabel, kitOptions, arpOptions, specText, EFFECT_BLOCKS } from './korg-microx-params.js';
import * as M from './korg-microx-midi.js';
import * as O from './korg-microx-objects.js';
import * as SIM from './korg-microx-sim.js';
import * as C from './korg-microx-commands.js';
import * as L from './korg-microx-library.js';
import { microxTranslator, patternToCommon, patternFromCommon } from './korg-microx-translate.js';
import { blockChain } from './fx-blocks.js';
import { h } from '../../core/ui/dom.js';
import { readBankNames, objectApi } from '../generic/objects.js';
import { writeParam } from '../../core/model/memmap.js';

const { msg, unit } = M;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n, w = 3) => String(n).padStart(w, '0');
const PB = ['A', 'B', 'C', 'D', 'E'];
const [IFX, MFX1, MFX2] = EFFECT_BLOCKS;

// ------------------------------------------------------------------ parameters
const PROGRAM = O.programParams();
const COMBI = O.soundParams('combination');
const MULTI = O.soundParams('multi');
const GLOBAL = O.globalParams();
const KIT = O.kitParams();
const ARP = O.arpParams();
const EXT = O.extParams();
const P = { program: PROGRAM, combination: COMBI, multi: MULTI, drumkit: KIT };
const TR = microxTranslator(P);

// ------------------------------------------------------------------ keeping the unit's edit buffers in step
// What the microX holds for each object, as far as the editor knows (read from it or sent whole). A change sends a
// parameter change only when everything else is the same as the unit's copy; otherwise (a sound opened from a slot, a
// file or the Head Library, a command's result) the whole object goes first.
const synced = {};
export const keep = (object, d) => { synced[object] = d ? Uint8Array.from(d) : null; };
function inStep(object, p, data) {
  const s = synced[object];
  if (!s || s.length !== data.length || p.offset == null) return false;
  const lo = p.offset;
  const hi = lo + (p.fx ? 0x12 : (p.size || 1));
  for (let i = 0; i < data.length; i++) if ((i < lo || i >= hi) && s[i] !== data[i]) return false;
  return true;
}
const MODE_OF = { program: 3, combination: 1, multi: 4 };
const isSynced = (object, data) => { const s = synced[object]; return !!s && s.length === data.length && s.every((x, i) => x === data[i]); };
function liveSend(object) {
  const base = O.liveSend(object);
  const copy = O.copyChange(object);
  return (p, v, data, ctx) => {
    // a copy, not the page's own data (the Generator's changes from the sound sent before, the speed test's one-change
    // copies, a probe): the change alone, as asked; nothing is remembered, and a probe with the page's values leaves
    // the mode as known
    const page = ctx?.data?.[object];
    const probe = !ctx?.data; // no editor behind the call (the speed card choosing its method)
    if (probe || (page && data !== page)) {
      const was = unit.mode;
      const out = copy(p, v, data, ctx);
      if (probe || (page.length === data.length && page.every((x, i) => x === data[i]))) unit.mode = was;
      return out;
    }
    // nothing changed (a caller trying what a change would send, e.g. the self-tests): the mode stays as known
    const unchanged = isSynced(object, data);
    const was = unit.mode;
    if (!inStep(object, p, data) && [MODE_OF[object], MODE_OF[object] - 1].includes(unit.mode)) unit.mode = null; // send it whole
    keep(object, data);
    const out = base(p, v, data, ctx);
    if (unchanged) unit.mode = was;
    return out;
  };
}
const wholeIn = (object) => (data, ctx) => { keep(object, data); return O.wholeIn(object)(data, ctx); };
// a drum kit, pattern or external control set: a change goes to the item in the microX's memory (53 / 6D / 6F); the
// whole item (52 / 69 / 6E, one item) when the editor's copy is not the unit's
const ITEM = {
  drumkit: { n: () => O.kitState.kit, whole: (ctx, d, n) => msg.kits(ctx, d, 1, n), send: O.kitSend },
  arppattern: { n: () => O.arpState.pattern, whole: (ctx, d, n) => msg.arps(ctx, d, 1, n), send: O.arpSend },
  setup: { n: () => O.extState.set, whole: (ctx, d, n) => msg.exts(ctx, d, 1, n), send: O.extSend },
};
const itemWhole = (object) => (d, ctx) => { keep(object, d); return [ITEM[object].whole(ctx, d, ITEM[object].n())]; };
function itemSend(object) {
  return (p, v, data, ctx) => {
    if (p.test !== undefined) return p.send(v, ctx);
    const same = inStep(object, p, data);
    const unchanged = isSynced(object, data);
    const was = unit.mode;
    keep(object, data);
    if (!same || p.spare || p.si == null) return itemWhole(object)(data, ctx);
    const out = ITEM[object].send(p, v, data, ctx) ?? itemWhole(object)(data, ctx);
    if (unchanged) unit.mode = was;
    return out;
  };
}

// ------------------------------------------------------------------ reading
const current = (object, request, want) => M.serial(async (api) => {
  await M.modeNow(api);
  const d = M.dumpData(await M.ask(api, request(api.ctx), want)).slice(0, SIZE[object]);
  keep(object, d);
  return d;
});
const stored = (object, n) => M.serial(async (api) => { const d = await C.readStoredNow(api, object, 0, n()); keep(object, d); return d; });
/** Names of a whole bank from one dump. */
const scan = (object, request, want) => M.serial(async (api, bank, onName) => {
  const d = M.dumpData(await M.ask(api, request(api.ctx, bank), want));
  const size = L.keyOf(object) === 'setup' ? SIZE.extcontrol : SIZE[object];
  for (let i = 0; (i + 1) * size <= d.length; i++) onName(i, O.nameOf(d.subarray(i * size, (i + 1) * size)));
});
function fromSyx(object, single, many) {
  return (msgs) => {
    const m = msgs.find((r) => M.fn(r) === single) || msgs.find((r) => many.includes(M.fn(r)));
    if (!m) return null;
    let d = M.dumpData(m);
    if (M.fn(m) === 0x50) d = L.allParts(d)[object]?.[0] ?? (object === 'global' ? L.allParts(d).global : null);
    const size = object === 'setup' ? SIZE.extcontrol : SIZE[object];
    return d && d.length >= size ? d.slice(0, size) : null;
  };
}
// ------------------------------------------------------------------ what the unit sends
// Two-way editing, as Korg's editor: a change made on the microX (41 / 53 / 6D / 6F) or a dump it sends (after a write,
// the stored item) moves the page.
const s14 = (hi, lo) => { const v = (hi << 7) | lo; return v & 0x2000 ? v - 0x4000 : v; };
const ADDRESS = {};
function addressOf(object) {
  if (ADDRESS[object]) return ADDRESS[object];
  const m = new Map();
  const params = { program: PROGRAM, combination: COMBI, multi: MULTI, drumkit: KIT, arppattern: ARP, setup: EXT }[object] || [];
  for (const p of params) {
    if (p.spare || p.si == null || p.test !== undefined || p.perf !== undefined) continue;
    const k = object === 'drumkit' ? `${p.note}:${p.si}` : object === 'arppattern' ? `${p.step ?? 0}:${p.tone ?? 0}:${p.si}` : object === 'setup' ? String(p.si) : p.sg >= 0 ? `${p.sg}:${p.si}` : null;
    if (k != null && !m.has(k)) m.set(k, p);
  }
  ADDRESS[object] = m;
  return m;
}
// A play mode's 41 (the panel in PROG PLAY / COMBI PLAY, e.g. ARP ON/OFF: 41 02 00 01 00 01 00 vv) names the edit
// mode's parameter through the OS's tables (re/korg/microx/work/fw_params.md section 2): Prog Play group 1 / 2 = Prog
// Edit 1C / 1D (arp common, arpeggiator), group 3 index 0-4 = group 00 index 14, 15, 22, 25, 26 (table 0x0C14853C);
// Combi Play group g < 0B = Combi Edit g + 1, group 0B index 0-4 = group 00 index 6, 7, 14, 15, 16 (table 0x0C148546).
const PROG_PLAY_3 = [14, 15, 22, 25, 26];
const COMBI_PLAY_0B = [6, 7, 14, 15, 16];
/** The edit mode's sg:si of a 41 from the unit, or null when it is not about this object. */
export function editKey(object, mm, sg, si) {
  if ((object === 'program' && mm === 3) || (object === 'combination' && mm === 1) || (object === 'multi' && mm === 4)) return `${sg}:${si}`;
  if (object === 'program' && mm === 2) {
    if (sg === 1 || sg === 2) return `${sg + 0x1b}:${si}`;
    if (sg === 3 && si < PROG_PLAY_3.length) return `0:${PROG_PLAY_3[si]}`;
    return null;
  }
  if (object === 'combination' && mm === 0) {
    if (sg < 0x0b) return `${sg + 1}:${si}`;
    if (sg === 0x0b && si < COMBI_PLAY_0B.length) return `0:${COMBI_PLAY_0B[si]}`;
  }
  return null;
}
const DUMP_OF = { program: 0x40, combination: 0x49, multi: 0x4a };
/** The page's data after what the unit sent, or null when it is not about this page. */
export function incoming(object, raw, data) {
  const f = M.fn(raw);
  const put = (p, v) => {
    if (!p || !data) return null;
    const d = Uint8Array.from(data);
    writeParam(d, p, v);
    keep(object, d);
    return d;
  };
  if (f === 0x41 && raw.length >= 13) {
    const mm = raw[5];
    const sg = raw[7];
    const si = (raw[8] << 7) | raw[9];
    const v = s14(raw[10], raw[11]);
    if (object === 'program' && mm === 2 && sg === 0 && si < 8) { O.perf.values[si] = v; return Uint8Array.from(data); }
    return put(addressOf(object).get(editKey(object, mm, sg, si)), v);
  }
  if (f === 0x53 && object === 'drumkit' && raw.length >= 12 && raw[5] === O.kitState.kit) return put(addressOf(object).get(`${Math.max(0, raw[6] - 12)}:${raw[8]}`), s14(raw[9], raw[10]));
  if (f === 0x6d && object === 'arppattern' && raw.length >= 15 && ((raw[6] << 7) | raw[7]) === O.arpState.pattern) return put(addressOf(object).get(`${raw[8]}:${raw[9]}:${raw[11]}`), s14(raw[12], raw[13]));
  if (f === 0x6f && object === 'setup' && raw.length >= 11 && raw[5] === O.extState.set) return put(addressOf(object).get(String(raw[7])), s14(raw[8], raw[9]));
  if (DUMP_OF[object] === f) {
    const d = M.dumpData(raw).slice(0, SIZE[object]);
    if (d.length < SIZE[object]) return null;
    keep(object, d);
    return d;
  }
  return null;
}
const receive = (object) => (raw, data, ctx) => {
  // a mode button on the unit (PROGRAM [A]..[GM] -> 4E 02, COMBINATION [A]..[C] -> 4E 00, checked on the unit): the
  // mode moves, and the program or combination in the edit buffer may be another one now, so the next change sends
  // the page's object whole
  if (M.fn(raw) === 0x4e && raw[5] !== unit.mode) {
    for (const o of ['program', 'combination', 'multi']) keep(o, null);
    M.noteUnit(raw);
    unit.api?.g?.renderStatus?.();
    return null;
  }
  M.noteUnit(raw);
  O.afterRefusal(object, raw, data, ctx);
  return incoming(object, raw, data);
};

// ------------------------------------------------------------------ pictures
const fxName = (d, b) => `${(X.EFFECT_TYPES[d[b.type]] ?? '---').slice(0, 14)}${d[b.type + 1] & 0x40 ? '' : ' off'}`;
/** The insert effect, the two master effects (sends) and the master EQ, as on the routing pages. */
function fxChain({ data }) {
  return h('div.fx-chain', blockChain([
    { label: 'IFX', sub: fxName(data, IFX) }, { label: 'MFX1 (send 1)', sub: fxName(data, MFX1) },
    { label: 'MFX2 (send 2)', sub: fxName(data, MFX2) }, { label: 'Master EQ', sub: '3-band' },
  ], { perRow: 2, w: 84 }));
}
const FX_INFO = {
  'IFX Setup': { draw: fxChain, note: 'The insert effect, then the sends to the two master effects (in parallel, or chained) and the master EQ.' },
  'MFX Setup': { draw: fxChain },
};
const COMMON_SECTIONS = ['Common', 'Arp/Ctrls', 'InsertFX', 'MasterFX'].map((k) => ({ key: k, label: k }));

// ------------------------------------------------------------------ UTILITY commands: the result sent as the unit takes it
async function done(api, d) {
  const object = api.obj.key;
  api.setData(d);
  if (object === 'program' || object === 'combination' || object === 'multi') api.send(wholeIn(object)(d, api.ctx));
  else if (ITEM[object]) api.send(itemWhole(object)(d, api.ctx));
}
const commands = (object) => C.commandActions(object, P, done);
const initAction = (object, make, label) => ({
  label: 'Init', title: `Load ${label} (the microX's own) into the editor and its edit buffer`,
  run: (api) => { const d = make(); api.setData(d); api.send(wholeIn(object)(d, api.ctx)); },
});

// ------------------------------------------------------------------ slots
const GM_DRUMS = { 0: 0, 8: 1, 16: 2, 24: 3, 25: 4, 32: 5, 40: 6, 48: 7, 56: 8 };
const PROGRAM_SLOT_BANKS = [...PB.map((b, i) => [i, b]), [5, 'G (GM)'], [6, 'g(d) (GM drums)']];
const programSlots = {
  label: 'Programs', banks: PROGRAM_SLOT_BANKS, count: 128, name: O.nameOf,
  slotLabel: (bank, i) => programLabel((bank << 7) | i),
  names: (bank) => (bank === 5 ? X.GM_PROGRAMS.slice(0, 128) : bank === 6 ? Array.from({ length: 128 }, (_, i) => (GM_DRUMS[i] !== undefined ? X.GM_DRUM_KITS[GM_DRUMS[i]] : '')) : null),
  fetch: M.serial(async (api, bank, i) => {
    if (bank < 5) return C.readStoredNow(api, 'program', bank, i);
    // the GM banks are not in memory: selected, then the edit buffer read
    api.send([...M.enterMode(api.ctx, 2, null, [2]), ...M.selectMessages(api.ctx, 'program', bank, i)]);
    await wait(200);
    const d = M.dumpData(await M.ask(api, msg.programRequest(api.ctx), 0x40)).slice(0, SIZE.program);
    keep('program', d);
    return d;
  }),
  scanBank: scan('program', (ctx, bank) => msg.programsRequest(ctx, 1, bank, 0), 0x4c),
  scannable: (bank) => bank < 5,
  recall: (bank, i, ctx) => { keep('program', null); return [...M.enterMode(ctx, 2, null, [2]), ...M.selectMessages(ctx, 'program', bank, i)]; },
  // as Korg's Write Program: in and out of PROG EDIT (the Performance Editor's offsets go), the program, the write
  store: (bank, i, ctx, d) => { keep('program', d); unit.mode = 2; return [msg.mode(ctx, 3), msg.mode(ctx, 2), msg.program(ctx, d), msg.writeProgram(ctx, bank, i)]; },
  writable: (bank) => bank < 5,
  needs: 'reply',
  note: (bank, ctx) => (bank < 5
    ? `Play selects the program (bank select and program change on the global channel, ${((ctx?.deviceId ?? 0) & 15) + 1}). Store writes it (Memory Protect off).`
    : 'The GM programs are in the microX\'s ROM: Play and Edit select them; Store into banks A-E.'),
};
const combiSlots = {
  label: 'Combinations', banks: PB.slice(0, 3).map((b, i) => [i, b]), count: 128, name: O.nameOf,
  slotLabel: (bank, i) => `${PB[bank]}${pad(i)}`,
  fetch: M.serial((api, bank, i) => C.readStoredNow(api, 'combination', bank, i)),
  scanBank: scan('combination', (ctx, bank) => msg.combisRequest(ctx, 1, bank, 0), 0x4d),
  recall: (bank, i, ctx) => { keep('combination', null); return [...M.enterMode(ctx, 0, null, [0]), ...M.selectMessages(ctx, 'combination', bank, i)]; },
  store: (bank, i, ctx, d) => { keep('combination', d); unit.mode = 0; return [msg.mode(ctx, 0), msg.combi(ctx, d), msg.writeCombi(ctx, bank, i)]; },
  writable: () => true,
  needs: 'reply',
  note: 'Play selects the combination; Store writes it (Memory Protect off).',
};
const multiSlots = {
  label: 'Multis', banks: [[0, 'Multi']], count: 128, name: O.nameOf, slotLabel: (_b, i) => pad(i),
  fetch: M.serial((api, _b, i) => C.readStoredNow(api, 'multi', 0, i)),
  scanBank: scan('multi', (ctx) => msg.multisRequest(ctx, 0, 0), 0x48),
  recall: (_b, i, ctx) => { keep('multi', null); return [...M.enterMode(ctx, 4, null, [4]), ...M.selectMessages(ctx, 'multi', 0, i)]; },
  store: (_b, i, ctx, d) => { keep('multi', d); unit.mode = 4; return [msg.mode(ctx, 4), msg.multi(ctx, d), msg.writeMulti(ctx, i)]; },
  writable: () => true,
  needs: 'reply',
  note: 'Play selects the multi (Song Select); Store writes it (Memory Protect off).',
};
/** A drum kit, pattern or external control set: Edit reads it, Store writes the editor's copy over it. */
function itemSlots(object, label, count, slotLabel, request, want, state, key) {
  return {
    label, banks: [[0, label]], count, slotLabel, name: O.nameOf,
    fetch: M.serial(async (api, _b, i) => { state[key] = i; const d = await C.readStoredNow(api, object, 0, i); keep(object, d); return d; }),
    scanBank: scan(object, request, want),
    store: (_b, i, ctx, d) => { state[key] = i; keep(object, d); return [ITEM[object].whole(ctx, d, i)]; },
    writable: () => true,
    needs: 'reply',
    note: 'Edit reads it into the page (the page then edits it on the microX); Store writes the page over it.',
  };
}

// ------------------------------------------------------------------ the realtime controls
// The front panel's knobs (SELECT A: Cutoff, Resonance, EG Intensity, Release; B: the program's or combination's
// assignments), SW1 / SW2, the joystick, damper and foot pedal, and master volume: the messages they send.
const RT = [
  ['Knob 1-A: Cutoff', 'Knobs (SELECT A)', 74], ['Knob 2-A: Resonance / HPF', 'Knobs (SELECT A)', 71],
  ['Knob 3-A: EG Intensity', 'Knobs (SELECT A)', 79], ['Knob 4-A: EG Release', 'Knobs (SELECT A)', 72],
];
const knobB = (k) => {
  const label = `Knob${k + 1}-B Assign`;
  const of = (object) => P[object]?.find((p) => p.label === label && p.group === 'Controls');
  return (ctx) => {
    const object = unit.mode === 0 || unit.mode === 1 ? 'combination' : unit.mode === 4 ? 'multi' : 'program';
    const p = of(object);
    const d = ctx?.data?.[object];
    if (!p || !d) return { assign: null, object };
    return { assign: readAssign(d, p), object };
  };
};
function readAssign(d, p) { return (d[p.offset] >> (p.shift || 0)) & ((1 << (p.bits || 8)) - 1); }
const assignText = (v) => specText(11, v, 0);
const ccOfAssign = (v) => { const m = /CC#(\d+)/.exec(assignText(v)); return m ? Number(m[1]) : null; };
function realtimeParams() {
  const chan = (ctx) => (ctx?.deviceId ?? 0) & 15;
  const cc = (n) => (v, ctx) => [[0xb0 | chan(ctx), n, v & 0x7f]];
  const out = RT.map(([label, group, n], i) => ({ key: `rt${i}`, label, group, offset: i, min: 0, max: 127, send: cc(n), help: `Control change ${n} on the global channel` }));
  for (let k = 0; k < 4; k++) {
    const b = knobB(k);
    out.push({
      key: `rtb${k}`, label: `Knob ${k + 1}-B`, group: 'Knobs (SELECT B)', offset: 4 + k, min: 0, max: 127,
      dynamic: (_d, ctx) => { const { assign, object } = b(ctx); return { label: assign == null ? `Knob ${k + 1}-B` : `Knob ${k + 1}-B: ${assignText(assign)}`, help: assign == null ? `The ${object}'s Knob${k + 1}-B Assign is not read yet` : `The ${object}'s Knob${k + 1}-B Assign` }; },
      send: (v, ctx) => {
        const { assign } = b(ctx);
        if (assign == null || assign === 0) return null;
        if (assign === 5) return [msg.masterVolume(ctx, (v & 0x7f) << 7)];
        const n = ccOfAssign(assign);
        return n == null ? null : [[0xb0 | chan(ctx), n, v & 0x7f]];
      },
    });
  }
  out.push(
    { key: 'rtsw1', label: 'SW1 (CC#80)', group: 'Switches', offset: 8, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], send: (v, ctx) => [[0xb0 | chan(ctx), 80, v ? 127 : 0]], help: 'SW1 when its assign is SW1 Mod. (CC#80)' },
    { key: 'rtsw2', label: 'SW2 (CC#81)', group: 'Switches', offset: 9, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], send: (v, ctx) => [[0xb0 | chan(ctx), 81, v ? 127 : 0]], help: 'SW2 when its assign is SW2 Mod. (CC#81)' },
    { key: 'rtjy', label: 'Joystick +Y (CC#01)', group: 'Joystick and pedals', offset: 10, min: 0, max: 127, send: cc(1) },
    { key: 'rtjn', label: 'Joystick -Y (CC#02)', group: 'Joystick and pedals', offset: 11, min: 0, max: 127, send: cc(2) },
    {
      key: 'rtpb', label: 'Joystick X (pitch bend)', group: 'Joystick and pedals', offset: 12, size: 2, signed: true, min: -8192, max: 8191,
      send: (v, ctx) => { const x = v + 8192; return [[0xe0 | chan(ctx), x & 0x7f, (x >> 7) & 0x7f]]; },
    },
    { key: 'rtdp', label: 'Damper (CC#64)', group: 'Joystick and pedals', offset: 14, min: 0, max: 127, send: cc(64) },
    { key: 'rtfp', label: 'Foot pedal (CC#04)', group: 'Joystick and pedals', offset: 15, min: 0, max: 127, send: cc(4), help: 'Sent as a foot pedal on CC#04; what it does follows GLOBAL > Foot Pedal Assign' },
    { key: 'rtfs', label: 'Foot switch (CC#82)', group: 'Joystick and pedals', offset: 16, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], send: (v, ctx) => [[0xb0 | chan(ctx), 82, v ? 127 : 0]] },
    { key: 'rtmv', label: 'Master volume', group: 'Master', offset: 17, min: 0, max: 127, send: (v, ctx) => [msg.masterVolume(ctx, (v & 0x7f) << 7)], help: 'Universal master volume (F0 7F 0g 04 01 lsb msb F7), as Korg\'s editor sends it' },
  );
  return out;
}
const RT_PARAMS = realtimeParams();
function initRealtime() {
  const d = new Uint8Array(18);
  for (const k of [0, 1, 2, 3, 4, 5, 6, 7]) d[k] = 64;
  d[17] = 127;
  return d;
}
const allChannels = (f) => Array.from({ length: 16 }, (_, c) => f(c)).flat();

// ------------------------------------------------------------------ status and connect
const MODE_TEXT = (m) => M.MODES[m] ?? (m == null ? 'not read' : `mode ${m}`);
function status(g) {
  return [
    { label: 'Mode', value: MODE_TEXT(unit.mode), title: 'The microX\'s mode (as last read or set)' },
    { icon: '↻', title: 'Read the microX\'s mode again', run: (gg) => { M.readMode(objectApi(gg, gg.def.objects[0])).then(() => gg.renderStatus()).catch(() => {}); } },
  ];
}
const NAME_BANKS = [['program', [0, 1, 2, 3, 4]], ['combination', [0, 1, 2]], ['multi', [0]], ['drumkit', [0]], ['arppattern', [0]], ['setup', [0]]];
const connectTasks = [
  { label: 'Reading the microX\'s mode', run: async (api) => { await M.readMode(api); api.g.renderStatus?.(); } },
  {
    // over USB every name in about 15-20 s (all data reads at about 63 kB/s); over MIDI (about 5 minutes) the slot lists
    // read a bank when asked
    label: 'Reading the microX\'s names', enabled: (ctx) => ctx?.link?.key === 'usb',
    run: async (api) => {
      for (const [key, banks] of NAME_BANKS) {
        const obj = api.g.def.objects.find((o) => o.key === key);
        for (const b of banks) await readBankNames(api.g, obj, b, { onProgress: (n, t) => api.g.setBusy?.(1, `Reading ${obj.slots.label} names ${n}/${t}`) });
      }
    },
  },
];

// ------------------------------------------------------------------ the definition
const programObject = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE.program, autoLoad: true,
  init: () => SIM.initProgram(), fetch: current('program', msg.programRequest, 0x40), params: PROGRAM, name: O.nameOf, cols: 3,
  sections: O.PROGRAM_SECTIONS,
  groupInfo: {
    ...O.egInfo(PROGRAM, ['Pitch EG', 'Filter1 EG', 'Filter2 EG', 'Amp1 EG', 'Amp2 EG']),
    ...FX_INFO,
    'Perform. Edit': { note: 'PROG PLAY\'s Performance Editor: it moves the program\'s own values on the microX (read back after each change).' },
  },
  sendParam: liveSend('program'),
  receive: receive('program'),
  nameField: O.nameBox(0, 'Name', wholeIn('program')),
  note: 'Each change goes to the microX\'s program edit buffer at once (it shows PROG EDIT). Store writes it into a memory.',
  sendAll: { label: 'Send to microX', title: 'The whole program into the microX\'s edit buffer', build: wholeIn('program') },
  toSyx: (d, ctx) => msg.program(ctx, d),
  fromSyx: fromSyx('program', 0x40, [0x4c, 0x50]),
  toCommon: (d) => TR.programToCommon(d),
  fromCommon: (c, base) => TR.programFromCommon(c, base),
  actions: [initAction('program', () => SIM.initProgram(), 'Initial Program'), ...commands('program'), L.saveOneAction('program', '.X1prog', () => unit.program)],
  slots: programSlots,
};
const combiObject = {
  key: 'combination', page: 'Combination', icon: '▦', label: 'Combination', size: SIZE.combination,
  init: () => SIM.initCombi(), fetch: current('combination', msg.combiRequest, 0x49), params: COMBI, name: O.nameOf, cols: 3,
  sections: [...COMMON_SECTIONS, ...O.partSections('combination')],
  groupInfo: FX_INFO,
  multi: O.multiPage('combination'),
  namesFrom: ['program', 'arppattern'],
  sendParam: liveSend('combination'),
  receive: receive('combination'),
  nameField: O.nameBox(0, 'Name', wholeIn('combination')),
  note: 'Each change goes to the microX\'s combination edit buffer at once (COMBI EDIT). Store writes it into a memory.',
  sendAll: { label: 'Send to microX', title: 'The whole combination into the microX\'s edit buffer', build: wholeIn('combination') },
  toSyx: (d, ctx) => msg.combi(ctx, d),
  fromSyx: fromSyx('combination', 0x49, [0x4d, 0x50]),
  toCommon: (d) => TR.combiToCommon(d),
  fromCommon: (c, base) => TR.combiFromCommon(c, base),
  actions: [initAction('combination', () => SIM.initCombi(), 'an initial combination'), ...commands('combination'), L.saveOneAction('combination', '.X1combi', () => unit.combination)],
  slots: combiSlots,
};
const multiObject = {
  key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: SIZE.multi,
  init: () => SIM.initMulti(), fetch: current('multi', msg.multiRequest, 0x4a), params: MULTI, name: O.nameOf, cols: 3,
  sections: [...COMMON_SECTIONS, ...O.partSections('multi')],
  groupInfo: FX_INFO,
  multi: O.multiPage('multi'),
  namesFrom: ['program', 'arppattern'],
  sendParam: liveSend('multi'),
  receive: receive('multi'),
  nameField: [O.nameBox(0, 'Name', wholeIn('multi')), ...Array.from({ length: 16 }, (_, t) => O.nameBox(O.TRACK_NAME_AT(t), `Track ${t + 1}`, wholeIn('multi')))],
  note: 'Each change goes to the microX\'s multi edit buffer at once (MULTI). Store writes it into a memory.',
  sendAll: { label: 'Send to microX', title: 'The whole multi into the microX\'s edit buffer', build: wholeIn('multi') },
  toSyx: (d, ctx) => msg.multi(ctx, d),
  fromSyx: fromSyx('multi', 0x4a, [0x48, 0x50]),
  toCommon: (d) => TR.multiToCommon(d),
  fromCommon: (c, base) => TR.multiFromCommon(c, base),
  actions: [initAction('multi', () => SIM.initMulti(), 'an initial multi'), ...commands('multi'), L.saveOneAction('multi', '.X1multi', () => [0, unit.multi ?? 0])],
  slots: multiSlots,
};
const globalObject = {
  key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: SIZE.global, autoLoad: true, notLive: true,
  init: () => SIM.initGlobal(),
  fetch: M.serial(async (api) => { await M.modeNow(api); return M.dumpData(await M.ask(api, msg.globalRequest(api.ctx), 0x51)).slice(0, SIZE.global); }),
  params: GLOBAL, cols: 3, sections: O.GLOBAL_SECTIONS,
  nameField: Array.from({ length: 32 }, (_, i) => O.nameBox(0x148 + 16 * i, `${i < 16 ? 'Program' : 'Combination'} category ${pad(i & 15, 2)}`, null)),
  note: 'Changes stay in the editor until Send: the microX takes the global settings as one dump, as Korg\'s editor sends them (Memory Protect off).',
  sendAll: { label: 'Send to microX', title: 'The global settings (with the user scales and category names) into the microX', build: (d, ctx) => [msg.global(ctx, d)] },
  toSyx: (d, ctx) => msg.global(ctx, d),
  fromSyx: fromSyx('global', 0x51, [0x50]),
  actions: [...commands('global'), L.SAVE_FILE_ACTION, L.EXPORT_PCG_ACTION],
};
const kitObject = {
  key: 'drumkit', page: 'Drum kits', icon: '◎', label: 'Drum kit', size: SIZE.drumkit,
  init: () => SIM.initKit(),
  target: { label: 'Kit', options: (ctx) => kitOptions(ctx).slice(0, 40), value: () => O.kitState.kit, set: (v) => { O.kitState.kit = Number(v); } },
  fetch: stored('drumkit', () => O.kitState.kit), params: KIT, name: O.nameOf,
  sections: [{ key: 'Keys', label: 'Keys' }],
  kit: O.kitView(KIT),
  sendParam: itemSend('drumkit'),
  receive: receive('drumkit'),
  nameField: O.nameBox(0, 'Name', itemWhole('drumkit')),
  note: 'GLOBAL > Drum Kit: each change reaches the kit at once (the microX goes to Global for it). Send to microX writes the kit into memory, kept over power off. The GM kits (40-48) are in ROM.',
  sendAll: { label: 'Send to microX', title: 'Write this kit into the microX', build: itemWhole('drumkit') },
  toSyx: (d, ctx) => msg.kits(ctx, d, 1, O.kitState.kit),
  fromSyx: fromSyx('drumkit', 0x52, [0x50]),
  toCommon: (d) => TR.kitToCommon(d),
  fromCommon: (c, base) => TR.kitFromCommon(c, base),
  actions: [...commands('drumkit'), L.saveOneAction('drumkit', '.X1dkit', () => O.kitState.kit)],
  slots: itemSlots('drumkit', 'Drum kits', 40, (_b, i) => `${pad(i, 2)}(${i >= 32 ? 'User' : 'INT'})`, (ctx) => msg.kitsRequest(ctx, 0, 0), 0x52, O.kitState, 'kit'),
};
const arpObject = {
  key: 'arppattern', page: 'Arpeggio patterns', icon: '⋰', label: 'Arpeggio pattern', size: SIZE.arppattern,
  init: () => SIM.initArp(),
  target: { label: 'Pattern', options: (ctx) => arpOptions(ctx).slice(5).map(([v, l]) => [v - 5, l]), value: () => O.arpState.pattern, set: (v) => { O.arpState.pattern = Number(v); } },
  fetch: stored('arppattern', () => O.arpState.pattern), params: ARP, name: O.nameOf, cols: 3,
  sections: [{ key: 'Pattern', label: 'Pattern' }, { key: 'Test', label: 'Test' }],
  groupInfo: { Steps: O.arpGrid(ARP) },
  sendParam: itemSend('arppattern'),
  receive: receive('arppattern'),
  nameField: O.nameBox(0, 'Name', itemWhole('arppattern')),
  note: 'GLOBAL > Arpeggio Pattern: each change reaches the user pattern at once; Send to microX writes it into memory, kept over power off (U000-U250; P0-P4 are fixed).',
  sendAll: { label: 'Send to microX', title: 'Write this pattern into the microX', build: itemWhole('arppattern') },
  toSyx: (d, ctx) => msg.arps(ctx, d, 1, O.arpState.pattern),
  fromSyx: fromSyx('arppattern', 0x69, [0x50]),
  toCommon: (d) => patternToCommon(d),
  fromCommon: (c, base) => patternFromCommon(c, base),
  actions: [...commands('arppattern'), L.saveOneAction('arppattern', '.X1apat', () => O.arpState.pattern)],
  slots: itemSlots('arppattern', 'Arpeggio patterns', 251, (_b, i) => `U${pad(i)}`, (ctx) => msg.arpsRequest(ctx, 0, 0), 0x69, O.arpState, 'pattern'),
};
const extObject = {
  key: 'setup', page: 'External control', icon: '⎍', label: 'External control set', size: SIZE.extcontrol,
  init: () => SIM.initExt(O.extState.set),
  target: { label: 'Set', options: (ctx) => Array.from({ length: 64 }, (_, i) => { const n = String(ctx?.names?.setup?.get?.(`0:${i}`) ?? '').trim(); return [i, `${pad(i, 2)}${n ? ` ${n}` : ''}`]; }), value: () => O.extState.set, set: (v) => { O.extState.set = Number(v); } },
  fetch: stored('setup', () => O.extState.set), params: EXT, name: O.nameOf, cols: 4,
  sections: [{ key: 'Knobs', label: 'Knobs' }],
  sendParam: itemSend('setup'),
  receive: receive('setup'),
  nameField: O.nameBox(0, 'Name', itemWhole('setup')),
  note: 'GLOBAL > Ext. Control (knob SELECT C): each change reaches the set at once; Send to microX writes it into memory, kept over power off.',
  sendAll: { label: 'Send to microX', title: 'Write this set into the microX', build: itemWhole('setup') },
  toSyx: (d, ctx) => msg.exts(ctx, d, 1, O.extState.set),
  fromSyx: fromSyx('setup', 0x6e, [0x50]),
  actions: [...commands('setup'), L.saveOneAction('setup', '.X1extc', () => O.extState.set)],
  slots: itemSlots('setup', 'External control sets', 64, (_b, i) => pad(i, 2), (ctx) => msg.extRequest(ctx, 0, 0), 0x6e, O.extState, 'set'),
};
const realtimeObject = {
  key: 'master', page: 'Realtime controls', icon: '◐', label: 'Realtime controls', size: 18,
  init: initRealtime, params: RT_PARAMS, cols: 4,
  note: 'The microX\'s panel controls as the messages they send, on the global channel.',
  actions: [
    { label: 'All Sound Off', title: 'All Sound Off and All Notes Off on channels 1-16 (as Korg\'s editor)', run: (api) => api.send(allChannels((c) => [[0xb0 | c, 0x78, 0], [0xb0 | c, 0x7b, 0]])) },
    { label: 'Local Off', title: 'The microX\'s keyboard plays only through MIDI (Local Control off)', run: (api) => api.send([[0xb0 | ((api.ctx.deviceId ?? 0) & 15), 0x7a, 0]]) },
    { label: 'Local On', title: 'The microX\'s keyboard plays its sounds again (Local Control on)', run: (api) => api.send([[0xb0 | ((api.ctx.deviceId ?? 0) & 15), 0x7a, 0x7f]]) },
  ],
};

export default {
  coverage: 'Edits every microX object over USB or MIDI, every value as the microX shows it (read from its OS 1.05): programs (oscillators, filters, amps, LFOs, EGs, arpeggiator, insert and master effects with each type\'s settings, the Performance Editor), combinations and multis (8 timbres / 16 tracks with Tone Adjust, MIDI channels page), global settings (user scales, category names), drum kits (drum map), user arpeggio patterns (step grid) and external control sets. Each change is heard at once; Store, Play and Edit for every memory with names; the UTILITY commands (copy, swap, init, GM Initialize, step editing...); the realtime controls; Korg\'s microX Editor files and TRITON / KARMA PCG import and export; complete dumps and the Head Library.',
  sysex: { manufacturer: [0x42], model: M.MODEL, deviceIdDefault: 0 },
  minGap: 2,
  describe: M.describe,
  identity: M.isIdentity,
  describeIdentity: M.describeIdentity,
  ports: M.PORTS,
  link: M.link,
  linkNeeds: M.LINK_NEEDS,
  gapAfter: M.gapAfter,
  recognise: (raw) => M.isMx(raw),
  isOwn: M.isOwn,
  isRequest: M.isRequest,
  deviceIds: ['korg-microx'],
  simulate: SIM.simulate,
  libraryItems: L.libraryItems,
  rewriteOnSend: L.rewriteOnSend,
  skipOnSend: L.skipOnSend,
  awaitOnSend: L.awaitOnSend,
  fullDump: L.FULL_DUMP,
  requests: L.REQUEST_LIST,
  templates: [
    ...Object.entries(M.MODES).map(([m, t]) => ({ label: `Mode: ${t}`, bytes: (ctx) => msg.mode(ctx, Number(m)) })),
    { label: 'Mode request', bytes: (ctx) => msg.modeRequest(ctx) },
  ],
  connectTasks,
  status,
  files: L.FILES,
  readFile: L.readFile,
  objects: [programObject, combiObject, multiObject, globalObject, kitObject, arpObject, extObject, realtimeObject],
};

export const _test = { PROGRAM, COMBI, MULTI, GLOBAL, KIT, ARP, EXT, RT_PARAMS, P, TR, synced, keep, inStep, liveSend, itemSend, knobB, ccOfAssign, incoming, editKey };
