// Yamaha MU5 Tone Generator (V1.00): live over MIDI: the system settings and the 16 parts with their MIDI channels page and
// mixer. General MIDI with a protocol of its own; no XG, no effects, no memories. docs/devices/yamaha-mu5.md.

import * as M from './yamaha-mu5-common.js';
import { mu5Simulator } from './yamaha-mu5-sim.js';
import { partsToCommon, partsFromCommon } from './yamaha-mu5-translate.js';

const eq = (a, b) => a.every((x, i) => x === b[i]);
const answerTo = (addr) => (_m, raw) => { const m = M.parse(raw ?? _m); return !!m && !m.request && m.ok && eq(m.addr, addr); };
const REST = 100;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const LABELS = { system: 'System', parts: 'Parts' };
const systemAsk = (ctx) => M.request(ctx, [0, 0, 0], M.SYSTEM_SIZE);
const partAsk = (b) => (ctx) => M.request(ctx, [2, b, 0], M.PART_SIZE);
const BLOCKS = Array.from({ length: M.PARTS }, (_, b) => b);

async function readSystem(api) {
  return M.applyMessages('system', [await api.request(systemAsk(api.ctx), (raw) => answerTo([0, 0, 0])(null, raw), (raw) => Array.from(raw))], M.systemInit()).data;
}
async function readParts(api) {
  const msgs = [];
  for (const b of BLOCKS) {
    api.g.setBusy?.(1, `Reading the parts (${b + 1}/${M.PARTS})`);
    msgs.push(await api.request(partAsk(b)(api.ctx), (raw) => answerTo([2, b, 0])(null, raw), (raw) => Array.from(raw)));
    if (!api.g.demo) await pause(REST);
  }
  return M.applyMessages('parts', msgs, M.partsInit()).data;
}
const fromSyx = (key, init) => (msgs) => { const r = M.applyMessages(key, msgs, init()); return r.count ? r.data : null; };
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const key = M.placeOf(M.parse(m)?.addr ?? [])?.key ?? 'other';
    if (!items.has(key)) items.set(key, { key, label: LABELS[key] ?? 'Other messages', name: '', object: LABELS[key] ? key : null, msgs: [] });
    items.get(key).msgs.push(m);
  }
  return [...items.values()];
}
const step = (group, label, bytes, addr) => ({ label, group, entry: group, seconds: 0.15, expect: 1, retry: 1, timeout: 1500, gap: REST, bytes, accept: (raw) => answerTo(addr)(null, raw) });

const def = {
  coverage: 'Edits the MU5 live: its system settings and the 16 parts (MIDI channels page, mixer), with voices and drum kits by name. Reads and sends everything as a complete dump. The MU5 has no effects and no memories. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [M.YAMAHA], model: [M.MODEL], deviceIdDefault: 0 },
  minGap: 5,
  // after an answer the unit takes no request for a while: 60 ms were too short in its operating system, 80 enough
  gapAfter: (b) => (M.parse(b)?.request ? 60 + REST : 0),
  unitSetup: [
    { name: 'Host select switch', value: 'MIDI', when: 'on the MIDI sockets', need: 'everything this editor does.', required: true, more: 'Its other positions are for the computer connection (TO HOST).' },
    { name: 'Device Number', value: 'All, or the device ID selected here', where: 'the utility settings on the unit', need: 'everything this editor does.', required: true, more: 'All as delivered.' },
  ],
  recognise: (raw) => { const m = M.parse(raw); return !!m && !m.request && !!M.placeOf(m.addr); },
  isOwn: M.isOwn,
  isRequest: (raw) => !!M.parse(raw)?.request,
  simulate: mu5Simulator,
  requests: [
    { label: 'System', bytes: systemAsk }, { label: 'Part 1', bytes: partAsk(1) }, { label: 'Part 10', bytes: partAsk(0) },
    { label: 'Version', bytes: (ctx) => M.request(ctx, [3, 0, 0], 16) },
  ],
  fullDump: [step(LABELS.system, LABELS.system, systemAsk, [0, 0, 0]), ...BLOCKS.map((b) => step(LABELS.parts, M.partLabel(M.partOf(b)), partAsk(b), [2, b, 0]))],
  libraryItems,
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: M.partLabel } },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: M.SYSTEM_SIZE, autoLoad: true,
      init: M.systemInit, fetch: readSystem, params: M.SYSTEM, sendParam: M.sendParam,
      note: 'Live over MIDI.',
      sendAll: { label: 'Send to MU5', title: 'Send every setting but the Device Number', build: M.systemMessages },
      toSyx: (d, ctx) => M.systemMessages(d, ctx).flat(), fromSyx: fromSyx('system', M.systemInit),
    },
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: M.PARTS * M.PART_SIZE, autoLoad: true,
      init: M.partsInit, fetch: readParts, params: M.PARAMS, sendParam: M.sendParam, cols: 3,
      sections: Array.from({ length: M.PARTS }, (_, p) => ({ key: `p${p}`, label: M.partLabel(p) })), sectionLabel: 'Part',
      multi: {
        page: 'MIDI channels', label: 'Parts', count: M.PARTS, section: (p) => `p${p}`, partLabel: M.partLabel,
        columns: [
          { label: 'Channel', params: ['Receive Channel'], role: 'channel' },
          { label: 'Bank', params: ['Bank'] },
          { label: 'Voice', params: ['Voice'], role: 'patch' },
          { label: 'Volume', params: ['Volume'], role: 'level' },
          { label: 'Pan', params: ['Pan'], role: 'pan' },
          { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
        ],
        on: (p, d) => d[p * M.PART_SIZE + 2] < M.OFF,
      },
      note: 'Live over MIDI. Not kept as a memory on the unit: save a .syx file or a library entry.',
      sendAll: { label: 'Send to MU5', build: M.partMessages },
      toSyx: (d, ctx) => M.partMessages(d, ctx).flat(), fromSyx: fromSyx('parts', M.partsInit),
      toCommon: partsToCommon, fromCommon: partsFromCommon,
    },
  ],
};
export default def;
