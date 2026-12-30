// Yamaha SW1000XG (PCI sound card): the MU100R's tone generator without a display. Its operating system (V1.06.06) takes the XG messages and
// queues the answer to a request, but sends it only when the card's own driver fetches it; over the driver's MIDI ports nothing is
// expected back. So it has the receive-only editor of the DB50XG (yamaha-xg-boards.js) with the MU100R's tables.
// docs/devices/yamaha-sw1000xg.md.
//
// "System" data: as the MU family's (yamaha-xg-mu.js): 0-6 XG system, 7 sound module mode, 8-17 and 18-20 settings (model 49), 21 A/D
// Mono/Stereo.

import * as data from './yamaha-sw1000xg-data.js';
import { muTables, SWITCH } from './yamaha-xg-mu.js';
import { muPerformance } from './yamaha-xg-mu-perf.js';
import { muSimulator } from './yamaha-xg-mu-sim.js';
import { muTranslator } from './yamaha-xg-mu-translate.js';
import { xgBoard } from './yamaha-xg-boards.js';
import { withPlgVl } from './yamaha-plg-vl.js';
import { withPlgAn } from './yamaha-plg-an.js';
import { withPlgDx } from './yamaha-plg-dx.js';
import { withPlgDrums } from './yamaha-plg-drums.js';
import { withPlgAp } from './yamaha-plg-ap.js';
import { withPlgVh } from './yamaha-plg-vh.js';

const NAME = 'SW1000XG', ID = 'yamaha-sw1000xg';
const M = muTables({
  name: NAME, data, modes: [[0, 'XG'], [1, 'TG300B']],
  insertions: 2, wide: [5, 6, 7, 8], insertName: 'Insertion', insertPart: 'Ins# Part', eqType5: 'Concert',
  partEq: true, eqShapes: false, pushLimits: false, outSel: true, mapAt: 12, adStereo: true,
  adOnly: [0, 3, 4, 0x0b, 0x0e, 0x11, 0x12, 0x13, 0x14, 0x32, 0x33, 0x35, 0x39, 0x3a, 0x3b, 0x40, 0x59, 0x60],
  channelHelp: 'The MIDI channel the part receives: A01-A16 at the driver\'s first MIDI port, B01-B16 at the second. The third port is the card\'s MIDI OUT.',
  settingsMore: [
    [10, 'Drum edit by note', SWITCH],
    [11, 'OutSel Lock', { ...SWITCH, help: 'On: the card takes no change of the outputs (OutPtSel) over MIDI, from this editor either.' }],
    [12, 'Map', { options: [[0, 'MU basic'], [1, 'MU100Native']], relayout: true, help: 'The voices of bank 000: those of the MU basic or the MU100R\'s own (marked #). The parts change at once. Banks 126 (own) and 127 (basic) have them whatever is set here.' }],
  ],
});
const { MODE, PART_SIZE, SETTINGS_AT, MORE_AT } = M;

// ------------------------------------------------------------------ system: what the card has a use for
const LOCKS = [SETTINGS_AT + 1, SETTINGS_AT + 2, MORE_AT + 1]; // A/D parts, EQ, outputs
const HELP = {
  RcvGMExcl: 'Take the messages XG System On and GM System On and the reset of the mode TG300B, from a sequencer for example. The buttons Sound module and Start values switch it on.',
};
const params = [...['tune', 'volume', 'transpose', 'adStereo', 'set12', 'set3', 'set4', 'set1', 'set2', 'set11']].map((k) => {
  const p = M.PARAMS.system.find((x) => x.key === k);
  return HELP[p.label] ? { ...p, help: HELP[p.label] } : p;
});
const open = (d) => { const e = Uint8Array.from(d); for (const at of LOCKS) e[at] = 0; return e; };
const SYSTEM = {
  size: M.SYSTEM_SIZE, init: M.systemInit, params, apply: M.applySystem, open,
  messages: M.systemMessages,
  last: (d, ctx) => params.filter((p) => LOCKS.includes(p.offset) && d[p.offset]).map((p) => M.sendParam(p, 1, d, ctx)),
};
/** The settings at their start values first: a lock, or RcvGMExcl off, would keep the card from starting anew. */
const moduleMessages = (mode, ctx) => [...M.systemMessages(M.systemInit(), ctx), ...M.moduleMessages(mode, ctx)];

// ------------------------------------------------------------------ A/D parts: every program on both, and all that a program sets
const PROGRAMS = M.AD_LOAD.map(([name], v) => [v, `${String(v + 1).padStart(3, '0')} ${name}`]);
const hex = (s) => s.match(/../g).map((x) => parseInt(x, 16));
function adProgram(n, parts, effects, system) {
  const o = M.adAt(n), l = M.AD_LOAD[parts[o + 3]];
  M.adProgram(o, parts);
  parts[o] = 0; parts[o + 0x0e] = 64;
  if (!n && system) system[M.STEREO_AT] = 0; // one on A/D part 1 sets the input to Mono
  if (!l?.[4] || !effects) return;
  effects.set(hex(l[4]).slice(0, 22), 0x40); effects.set(hex(l[5]), 0x70); // its return, pan and controllers stay
  effects[0x5a] = 0; effects[0x5b] = 64 + n;
}
const parts = M.PARAMS.parts.map((p) => (p.kind !== 'adProgram' ? p : {
  ...p, options: PROGRAMS, max: PROGRAMS.length - 1, relayout: true,
  help: 'Off, or a setting for the input: it brings its own volume, pan and sends. From 006 on it also puts its own variation effect on this part. On A/D part 1 it sets the A/D input (System page) to Mono.',
  after: (d, _v, ctx) => { if (ctx?.data) ctx.data.effects ??= M.startOf('effects', M.modeOf(ctx)); adProgram(p.ad, d, ctx?.data?.effects, ctx?.data?.system); },
}));

// ------------------------------------------------------------------ the tables for the receive-only editor
const kitRow = (r) => Array.from({ length: M.NOTE_SIZE }, (_, k) => parseInt(data.KIT_ROWS[Number(r)].slice(k * 2, k * 2 + 2) || '0', 16));
function loadKit(mode, d, s, msb, pgm, ctx) {
  // with the setting Map at MU basic the first kit is kit 128
  if (mode !== MODE.TG300) { M.loadKit(d, s, msb, msb === 127 && !pgm && M.isBasic(ctx) ? 127 : pgm); return; }
  (data.TG_KIT_SETUPS[pgm] ?? data.TG_KIT_SETUPS[0]).split(' ').forEach((r, i) => { if (r !== '-') d.set(kitRow(r), M.drumAt(s, M.NOTE_LOW + i)); });
}
/** An A/D part's program loads its variation effect and sets the A/D input to Mono from a bulk dump as well: both are sent again as shown. */
function afterParts(d, ctx) {
  const { effects, system } = ctx?.data ?? {}, out = [];
  if (effects && [0, 1].some((n) => M.AD_LOAD[d[M.adAt(n, 3)]]?.[4])) for (const b of M.BLOCKS.effects) if (b.addr[1] === 1 && b.addr[2] >= 0x40) out.push(M.xgBulk(ctx, b.addr, Array.from(effects.subarray(b.at, b.at + b.size))));
  if (system?.[M.STEREO_AT] && d[M.adAt(0, 3)]) out.push(M.xgSet(ctx, [0x11, 0, 0], [1]));
  return out;
}
const noAsk = (out) => { const l = Array.isArray(out[0]) ? out.filter((m) => (m[2] & 0xf0) !== 0x20) : out; return l.length === 1 && Array.isArray(l[0]) ? l[0] : l; };
const tables = {
  MU: { ...M, PARAMS: { ...M.PARAMS, parts } }, startOf: M.startOf, loadKit, TG: MODE.TG300, tgKits: data.TG_KIT_SETUPS, reserve: 64, freed: true, joinLoads: true, afterParts,
  send: (p, v, d, ctx) => noAsk(M.sendParam(p, v, d, ctx)),
  SYSTEM, moduleMessages, programs: ['Program'], partKey: (p) => (p < M.PARTS ? `p${p}` : `ad${p - M.PARTS + 1}`),
  effects: [{ key: 'insert1', label: 'Insertion 1' }, { key: 'insert2', label: 'Insertion 2' }, { key: 'eq', label: 'EQ' }],
  labels: { system: 'System', effects: 'Effects', parts: 'Parts', drums: 'Drum setups 1-4' },
};

// ------------------------------------------------------------------ the simulator (demo and tests): the MU family's, without an answer
function simulate() {
  const sim = muSimulator({ X: M, P: muPerformance({ X: M, data }), identity: null }), { handle, mem, own } = sim;
  let voice = [];
  const fresh = () => { voice = Array.from({ length: M.PARTS }, () => [0, 0, 0]); };
  fresh();
  const load = (p) => { const d = mem.parts, o = p * PART_SIZE, m = d[o + 7]; if (m > 1) loadKit(own.mode, mem.drums, m - 2, d[o + 1], d[o + 3], { data: mem }); };
  /** TG300B: a voice changes no part mode, "drum" is drumS1, a kit the card does not have is not taken. */
  function tgPart(p, a, v) {
    const d = mem.parts, o = p * PART_SIZE, m = d[o + 7];
    if (a === 7) {
      if (!m) voice[p] = [...d.slice(o + 1, o + 4)];
      d[o + 7] = v === 1 ? 2 : Math.min(M.SETUPS + 1, v);
      d.set(d[o + 7] ? [0, 0, 0] : voice[p], o + 1); // the first kit, whatever the setup plays
    } else if (!m) d[o + a] = v;
    else if (a === 3 && data.TG_KIT_SETUPS[v] !== undefined) { d[o + 3] = v; M.shareKit(d, p); load(p); }
  }
  sim.handle = (raw) => {
    const d = Array.from(raw), m = M.isXg(d) ? M.parseXg(d) : null, [h, p, a] = m?.addr ?? [];
    if (M.isModuleChange(d) && M.takesModes(mem.system)) { handle(raw); mem.system.set(M.systemInit().subarray(0, 7)); fresh(); return null; }
    if (m && !m.bulk && own.mode === MODE.TG300 && h === 8 && p < M.PARTS && [1, 2, 3, 7].includes(a)) { tgPart(p, a, m.data[0]); return null; }
    if (m && !m.bulk && h === 0x10 && a === 3 && p < M.AD) {
      if (M.locks(mem.system).ad) return null;
      mem.parts[M.adAt(p, 3)] = m.data[0] < PROGRAMS.length ? m.data[0] : 1;
      adProgram(p, mem.parts, mem.effects, mem.system);
      return null;
    }
    if (m && h === 0x0a && a === 0x10 && mem.system[MORE_AT + 1]) return null;
    handle(raw);
    if (m?.bulk && h === 8 && !a && p < M.PARTS) { M.shareKit(mem.parts, p); load(p); } // a part's first block loads the kit of its drum setup
    return null;
  };
  return sim;
}

// ------------------------------------------------------------------ the definition
const ownItem = (raw) => { const o = M.parseOwn(raw); return !!o && !o.addr[0] && !o.addr[1]; };
function libraryItems(msgs, xgItems, labels) {
  const items = xgItems(msgs.filter((m) => !ownItem(m))), settings = msgs.filter(ownItem);
  if (!settings.length) return items;
  const system = items.find((x) => x.key === 'system');
  if (system) { system.msgs.push(...settings); return items; }
  return [{ key: 'system', label: labels.system, name: '', object: 'system', msgs: settings }, ...items];
}
function noteOf(key, ctx) {
  const on = (at) => !!ctx?.data?.system?.[at];
  const locks = [...(key === 'effects' && on(LOCKS[1]) ? [['EQ Lock', 'the EQ']] : []), ...(key === 'parts' && on(LOCKS[0]) ? [['AD PartLock', 'the A/D parts']] : []), ...(key !== 'system' && key !== 'effects' && on(LOCKS[2]) ? [['OutSel Lock', 'the outputs']] : [])];
  return locks.map(([l, what]) => ` ${l} is on (System page): the card takes no change of ${what}.`).join('');
}
const translator = muTranslator({
  X: M, P: null, family: ID, name: NAME, fxRelatives: ['yamaha-mu100'],
  relatives: ['yamaha-mu100', 'yamaha-mu90', 'yamaha-mu80', 'yamaha-mu50', 'yamaha-db50xg', 'yamaha-db60xg', 'yamaha-mu10', 'yamaha-qy700'],
});

const unit = xgBoard({
  id: ID, name: NAME, modes: [MODE.TG300], tables, translator, simulate, libraryItems, noteOf,
  connection: 'A MIDI port of the card\'s own Windows driver',
  note: 'Its first port reaches parts on channels A01-A16, the second B01-B16, the third only passes on to the card\'s MIDI OUT. From another computer: into its MIDI IN socket, passed on by software on the computer that holds the card.',
  coverage: 'Edits the SW1000XG live: system, effects, the 32 parts (MIDI channels page, mixer), the A/D parts and the drum setups. Nothing is read back: the card gives its data only to its own driver. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'MIDI port', value: 'the driver\'s first', when: 'selecting the MIDI output', where: 'the card\'s driver has three MIDI outputs of 16 channels', need: 'parts 1-16 to play from here.', more: 'The second plays parts 17-32, the third is the card\'s MIDI OUT. Close other programs that use the card\'s MIDI ports: each can be open in one program only.' },
  ],
  recognise: (raw) => { const x = M.parseXg(raw); return x ? !!M.placeOf(x.addr) : ownItem(raw); },
  isOwn: (raw) => M.isXg(raw) || (M.isOwn(raw) && raw[3] === M.OWN),
});

// it takes every device number, and its reply to an identity request does not come out of the driver's MIDI port as far as is known
export default withPlgVh(withPlgAp(withPlgDrums(withPlgDx(withPlgAn(withPlgVl(Object.assign(unit.def, { deviceId: false, identity: false }), NAME), NAME), NAME), NAME), NAME), NAME, 32);
export const _test = { X: unit.X, M, ...unit.test };
