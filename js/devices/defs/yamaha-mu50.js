// Yamaha MU50 Tone Generator (V1.06): queue row 86. Live over MIDI: system and the unit's own settings, effects, the 16 parts
// with their MIDI channels page and mixer, the two drum setups, in the sound module modes XG, TG300B and C/M; the performances
// of the mode PERFORM with their 128 internal memories. docs/devices/yamaha-mu50.md.

import * as XG from './yamaha-mu50-xg.js';
import * as P from './yamaha-mu50-perf.js';
import * as TR from './yamaha-mu50-translate.js';
import { PRESETS } from './yamaha-mu50-data.js';
import { muPresets } from './yamaha-mu-presets.js';
import { mu50Simulator } from './yamaha-mu50-sim.js';
import { xgEditor } from './yamaha-xg-editor.js';

const X = { ...XG, objectMessages: XG.messagesFor };
const { MODE } = X;
// The MU50 needs a pause after each answer: 40 ms were enough in every check, with 5 ms it lost messages.
const REST = 40;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const eq = (a, b) => a.every((x, i) => x === b[i]);

const LABELS = { system: 'System', effects: 'Effects', parts: 'Parts 1-16', drums: 'Drum setups 1-2' };
const PERF_LABEL = 'Internal performances';
const { readObject, follow, apart, KIT, files, libraryItems: xgItems, fullDump: xgDump, request } = xgEditor({
  X, name: 'MU50', labels: LABELS, rest: REST, step: { gap: REST, seconds: 0.21 }, kitOf: X.kitOf,
  kitTexts: { playTitle: 'Play an instrument on the MU50 when its name is clicked.' },
});

// ------------------------------------------------------------------ reading
const answerTo = (addr) => (raw) => { const m = X.parseXg(raw); return !!m?.bulk && eq(m.addr, addr); };
const ownAnswer = (addr, bulk) => (raw) => { const m = X.parseOwn(raw); return !!m && m.bulk === bulk && eq(m.addr, addr); };
const bytes = (raw) => Array.from(raw);
const rest = (api) => (api.g.demo ? null : pause(REST));
const modeName = (m) => X.MODES[m][1];

/** The sound module mode, from the parts' answers (three parts are enough: the first two and the drum part). */
async function readModule(api, last) {
  const d = X.partsInit();
  const ask = async (p, timeout) => {
    const r = await api.g.client.request(Uint8Array.from(X.xgRequest(api.ctx, [8, p, 0])), { match: (_m, raw) => answerTo([8, p, 0])(raw), timeout });
    d.set(X.parseXg(r.raw ?? r).data, p * X.PART_SIZE);
    await rest(api);
  };
  try { await ask(0, 800); } catch { return MODE.PERFORM; } // in PERFORM the parts do not answer
  for (const p of [1, 9]) await ask(p, 1500);
  return X.moduleOfParts(d, last, [0, 1, 9]);
}
async function readSystem(api) {
  const last = api.g.objectData.system?.[7];
  const msgs = [await api.request(X.xgRequest(api.ctx, [0, 0, 0]), answerTo([0, 0, 0]), bytes)];
  await rest(api);
  msgs.push(await api.request(X.ownRequest(api.ctx, [0, 0, 0]), ownAnswer([0, 0, 0], true), bytes));
  await rest(api);
  const { data } = X.applySystem(msgs, X.systemInit());
  data[7] = await readModule(api, last);
  return data;
}
/** Parts, effects, drum setups: not there in the mode PERFORM. */
async function readXg(api, key) {
  let data;
  try { data = await readObject(api, key); } catch (err) {
    const mode = await readModule(api).catch(() => null);
    if (mode === MODE.PERFORM) { setMode(api.g, mode); throw new Error('The MU50 is in the sound module mode PERFORM: use the Performance page, or change the mode on the System page.'); }
    throw err;
  }
  if (key === 'parts') setMode(api.g, X.moduleOfParts(data, api.g.objectData.system?.[7]));
  return data;
}
function setMode(g, mode) {
  const s = g.objectData.system;
  if (!s || s[7] === mode) return;
  const d = Uint8Array.from(s);
  d[7] = mode;
  g.objectData.system = d;
  g.emit('object', 'system');
}

/** The edit buffer of the mode PERFORM: one request an address (about 45 s). */
async function readPerformance(api) {
  const d = P.perfInit();
  let i = 0;
  for (const [addr, at, n] of P.EDIT_ORDER) {
    api.g.setBusy?.(1, `Reading the performance (${++i}/${P.EDIT_ORDER.length})`);
    let m;
    try { m = X.parseOwn(await api.request(X.ownAsk(api.ctx, addr), ownAnswer(addr, false), bytes)); } catch (err) {
      if (i === 1) throw new Error('The MU50 does not answer for the performance: it does so only in the sound module mode PERFORM (System page).');
      throw err;
    }
    d.set(m.data.slice(0, n), at);
    await rest(api);
  }
  return d;
}
async function readStored(api, slot, blocks = P.STORED_BLOCKS) {
  const msgs = [];
  for (const [h, l] of blocks) {
    msgs.push(await api.request(X.ownRequest(api.ctx, [h, slot, l]), ownAnswer([h, slot, l], true), bytes));
    await rest(api);
  }
  return P.applyStored(msgs, P.perfInit()).data;
}

// ------------------------------------------------------------------ the sound module
async function changeModule(api) {
  const { g } = api;
  const now = api.data[7];
  const r = await api.form('Sound module', [{ key: 'mode', label: 'Mode', type: 'select', value: String(now), options: X.MODES.map(([v, l]) => ({ value: String(v), label: l })) }], 'Change',
    'The MU50 sets its effects, parts and drum setups back to the start values of the mode: save what you want to keep first.');
  if (!r) return;
  const mode = Number(r.mode);
  for (const m of X.moduleMessages(mode, api.ctx)) await g.client.send(Uint8Array.from(m));
  await (g.demo ? null : pause(500));
  for (const k of ['effects', 'parts', 'drums', 'performance']) { g.loadedKeys?.delete(k); delete g.objectData[k]; }
  const d = Uint8Array.from(api.data);
  d[7] = await readModule(api, mode);
  api.setData(d);
  for (const k of ['effects', 'parts', 'drums', 'performance']) g.emit('object', k);
  if ((d[7] === MODE.PERFORM) !== (mode === MODE.PERFORM)) api.toast(`The MU50 did not change to ${modeName(mode)}.`, 'warn', 6000);
}

// ------------------------------------------------------------------ libraries and the complete dump
const n3 = (i) => String(i + 1).padStart(3, '0');
function libraryItems(msgs) {
  const items = [], slots = new Map(), others = [];
  const system = { key: 'system', label: LABELS.system, name: '', object: 'system', msgs: [] };
  for (const m of msgs) {
    const o = X.parseOwn(m);
    if (o && o.addr[0] >= 0x30 && o.addr[0] <= 0x34) { if (!slots.has(o.addr[1])) slots.set(o.addr[1], []); slots.get(o.addr[1]).push(m); } else if ((o && !o.addr[0]) || X.placeOf(X.parseXg(m)?.addr ?? [])?.key === 'system') system.msgs.push(m); else others.push(m);
  }
  if (system.msgs.length) items.push(system);
  items.push(...xgItems(others));
  for (const [slot, list] of [...slots].sort((a, b) => a[0] - b[0])) items.push({ key: `perf-${slot}`, label: `Int ${n3(slot)}`, name: P.perfName(P.applyStored(list, P.perfInit()).data), object: 'performance', bank: 'int', slot, msgs: list });
  return items;
}
const dumpStep = (group, label, req, accept) => ({ label, group, entry: group, seconds: 0.21, expect: 1, retry: 1, timeout: 1500, gap: REST, bytes: req, accept });
const fullDump = [
  ...xgDump.slice(0, 1),
  dumpStep(LABELS.system, 'MU50 settings', (ctx) => X.ownRequest(ctx, [0, 0, 0]), ownAnswer([0, 0, 0], true)),
  ...xgDump.slice(1).map((s) => ({ ...s, silentOk: true })), // no answer in the mode PERFORM
  ...Array.from({ length: 128 }, (_, slot) => P.STORED_BLOCKS.map(([h, l], i) => dumpStep(PERF_LABEL, `Performance ${n3(slot)}, block ${i + 1}`, (ctx) => X.ownRequest(ctx, [h, slot, l]), ownAnswer([h, slot, l], true)))).flat(),
];

const isAllReset = (raw) => X.isXg(raw) && (raw[2] & 0xf0) === 0x10 && !raw[4] && !raw[5] && raw[6] === 0x7f;
/** Messages the editor never sends to the MU50: a text why, or null. */
const neverSend = (raw) => {
  if (isAllReset(raw)) return 'the message All Parameter Reset, which also clears the MU50\'s internal performances and settings';
  return X.isTestStart(raw) ? 'the message that starts the MU50\'s test program' : null;
};

// ------------------------------------------------------------------ pages
const LIVE = 'Live over MIDI.';
const xgNote = (text) => (ctx) => {
  const mode = X.modeOf(ctx);
  if (mode === MODE.PERFORM) return 'Not in use: the MU50 is in the sound module mode PERFORM. Change it on the System page.';
  if (mode === MODE.DOC) return 'The MU50 is in the sound module mode DOC: it takes no changes over SysEx there, and its parts answer with their start values. Change the mode on the System page to edit.';
  return `${LIVE} ${text}`;
};
const live = (p, v, d, ctx) => (X.modeOf(ctx) === MODE.DOC ? null : apart(X.sendParam(p, v, d, ctx), ctx));
const perfChannel = (ctx) => { const c = ctx.data?.system?.[X.SETTINGS_AT + 6] ?? 0; return c > 15 ? 0 : c; };
const recall = (bank, slot, ctx) => { const c = perfChannel(ctx); return [[0xb0 | c, 0, bank === 'pre' ? 1 : 2], [0xb0 | c, 32, 0], [0xc0 | c, slot]]; };
const PRE = muPresets({
  id: 'yamaha-mu50', unit: 'MU50', names: PRESETS, P, perform: MODE.PERFORM, pfm: 'PERFORM', seconds: 45, readSystem, recall: (n, ctx) => recall('pre', n, ctx),
  ask: (ctx, addr) => X.ownAsk(ctx, addr), answer: (addr) => ownAnswer(addr, false), values: (raw) => X.parseOwn(raw).data, restOf: () => REST,
  rom: { record: P.RECORD, file: "the MU50's program EPROM (512 KB)" },
});
const NAME = {
  length: 12,
  help: '12 characters: letters, digits, signs and spaces. The MU50\'s own names start with a category of two letters and a colon ("LD:Whistlead").',
  get: P.perfName, set: (d, name) => TR.setPerfName(d, name),
  send: (d, ctx) => P.nameMessages(d, ctx),
};

const def = {
  coverage: 'Edits the MU50 live: system and its own settings, the three effects with every type\'s parameters, the 16 parts (MIDI channels page and mixer) and the two drum setups, with every voice and kit by name in the sound module modes XG, TG300B and C/M; the performances of the mode PERFORM with their 128 internal memories. The mode DOC can be chosen, but the MU50 takes no edits there.',
  sysex: { manufacturer: [X.YAMAHA], deviceIdDefault: 0 },
  minGap: REST,
  // besides minGap: after a bulk dump; after a change of the sound module, until it plays again; after a panel key;
  // after a new DumpIntrval: a shorter one makes the OS's running counter miss its end and go round once, 3.7 s without an answer
  gapAfter: (b) => {
    if (X.isModuleChange(b)) return 500;
    if (b[0] !== 0xf0 || b[1] !== X.YAMAHA) return 0;
    const kind = b[2] & 0xf0;
    if (kind === 0x20 || kind === 0x30) return 0; // the client waits for the answer
    if (b[3] === X.OWN && !b[kind ? 4 : 6] && !b[kind ? 5 : 7] && (kind ? b[6] === 5 : kind === 0)) return 3800;
    if (kind === 0x00) return 100;
    return b[3] === X.OWN && b[4] === 0x0a ? 100 : 0;
  },
  unitSetup: [
    { name: 'RcvSysExcl', value: 'on', where: 'UTIL, SYSTEM, ENTER, then SELECT + to RcvSysExcl', need: 'everything this editor does.', required: true, more: 'On as delivered. Off: the MU50 neither answers nor takes a change.' },
    { name: 'Host select switch', value: 'MIDI', when: 'on the MIDI sockets', need: 'everything this editor does.', required: true, more: 'Its other positions are for the computer connection (TO HOST).' },
  ],
  recognise: (raw) => { const x = X.parseXg(raw), o = X.parseOwn(raw); return x ? !!X.placeOf(x.addr) : !!o && (o.addr[0] === 0 || o.addr[0] === 9 || (o.addr[0] >= 0x30 && o.addr[0] <= 0x34)); },
  isOwn: (raw) => X.isXg(raw) || X.isOwn(raw),
  isRequest: (raw) => raw?.length === 8 && raw[0] === 0xf0 && raw[1] === X.YAMAHA && [0x20, 0x30].includes(raw[2] & 0xf0) && (raw[3] === X.XG || raw[3] === X.OWN),
  simulate: () => mu50Simulator(),
  neverSend,
  skipOnSend: (raw) => neverSend(raw) ?? (X.isXg(raw) && X.parseXg(raw)?.addr[0] === 1 ? 'the unit\'s XG name (read only)' : null),
  requests: [
    request('System', [0, 0, 0]), { label: 'MU50 settings', bytes: (ctx) => X.ownRequest(ctx, [0, 0, 0]) }, request('XG name', [1, 0, 0]), request('Reverb', [2, 1, 0]), request('Chorus', [2, 1, 0x20]),
    request('Variation', [2, 1, 0x40]), request('Part 1', [8, 0, 0]), { label: 'Performance 001, name', bytes: (ctx) => X.ownRequest(ctx, [0x30, 0, 0]) },
  ],
  fullDump,
  libraryItems,
  connectTasks: [{ label: 'Following the MU50', run: follow }],
  groove: { pages: ['mixer'], mixer: { object: 'parts', label: (i) => X.partLabel(i) } },
  objects: [
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', size: X.SYSTEM_SIZE, autoLoad: true,
      init: X.systemInit, fetch: readSystem, params: X.PARAMS.system, sendParam: X.sendParam,
      note: `${LIVE} The sound module mode decides which pages work: Effects, Parts and Drum setup in XG, TG300B and C/M, Performance in PERFORM.`,
      sendAll: { label: 'Send to MU50', build: X.systemMessages },
      toSyx: (d, ctx) => X.systemMessages(d, ctx).flat(),
      fromSyx: (msgs) => { const r = X.applySystem(msgs, X.systemInit()); return r.count ? r.data : null; },
      actions: [{ label: 'Sound module…', title: 'Change the sound module mode: XG, TG300B, C/M, DOC or PERFORM', run: changeModule }],
    },
    {
      key: 'effects', page: 'Effects', icon: '≋', label: 'Effects', size: X.EFFECTS_SIZE, autoLoad: true,
      init: X.effectsInit, fetch: (api) => readXg(api, 'effects'), params: X.PARAMS.effects, sendParam: live, cols: 3,
      sections: [{ key: 'reverb', label: 'Reverb' }, { key: 'chorus', label: 'Chorus' }, { key: 'variation', label: 'Variation' }], sectionLabel: 'Effect',
      toCommon: TR.effectsToCommon, fromCommon: TR.effectsFromCommon,
      note: xgNote('Not kept at power off.'),
      groupInfo: { 'Not on the unit\'s screens': { note: 'Kept and used by the MU50, without a screen.' } },
      ...files('effects'),
    },
    {
      key: 'parts', page: 'Parts', icon: '▦', label: 'Parts', size: X.PARTS * X.PART_SIZE, autoLoad: true,
      init: X.partsInit, fetch: (api) => readXg(api, 'parts'), params: X.PARAMS.parts, sendParam: live, cols: 3,
      sections: Array.from({ length: X.PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), sectionLabel: 'Part',
      toCommon: TR.partsToCommon, fromCommon: TR.partsFromCommon,
      multi: {
        page: 'MIDI channels', label: 'Parts', count: X.PARTS, section: (i) => `p${i}`, partLabel: X.partLabel,
        columns: [
          { label: 'Channel', params: ['Channel'], role: 'channel' },
          { label: 'Bank', params: ['Bank'] },
          { label: 'Voice', params: ['Voice'], role: 'patch' },
          { label: 'Volume', params: ['Volume'], role: 'level' },
          { label: 'Pan', params: ['Pan'], role: 'pan' },
          { label: 'Reverb', params: ['Reverb Send'], role: 'send' },
          { label: 'Chorus', params: ['Chorus Send'], role: 'send' },
          { label: 'Variation', params: ['Variation Send'], role: 'send' },
          { label: 'Note shift', params: ['Note Shift'], role: 'keyShift' },
        ],
        on: (i, d) => d[i * X.PART_SIZE + 4] < 16,
        note: 'Not in use in the sound module mode PERFORM: its channel is on the System page.',
      },
      note: xgNote('Not kept at power off.'),
      ...files('parts'),
      // the parts make the MU50 load the kits' own settings into the drum setups: that page reads them again
      sendAll: { label: 'Send to MU50', build: (d, ctx) => { ctx.loaded?.delete('drums'); return X.objectMessages('parts', d, ctx); } },
    },
    {
      key: 'drums', page: 'Drum setup', icon: '▤', label: 'Drum setups', size: 2 * X.DRUM_SIZE,
      init: X.drumsInit, fetch: (api) => readXg(api, 'drums'), params: X.PARAMS.drums, sendParam: live, cols: 4,
      kit: KIT,
      toCommon: (d) => TR.drumsToCommon(d), fromCommon: (c, base) => TR.drumsFromCommon(c, base),
      note: xgNote('The kits of the parts set to drumS1 and drumS2, one row per instrument. Reading them takes about 35 s.'),
      ...files('drums'),
    },
    {
      key: 'performance', fetchOnOpen: false, /* only answered in the mode PERFORM */ page: 'Performance', icon: '◆', label: 'Performance', size: P.PERF_SIZE, init: P.perfInit, params: P.PERF, cols: 3,
      sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: P.PERF_PARTS }, (_, p) => ({ key: `p${p}`, label: X.partLabel(p) })), { key: 'effects', label: 'Effects' }], sectionLabel: 'Section',
      name: P.perfName, nameField: NAME, setName: (d, name) => NAME.set(d, name),
      fetch: readPerformance, sendParam: P.sendPerf,
      note: (ctx) => (X.modeOf(ctx) === MODE.PERFORM
        ? `${LIVE} Changes are lost when another performance is chosen: Store keeps them. Reading what is played now takes about 45 s; a memory is read in 2 s.`
        : 'Live edits and Play need the sound module mode PERFORM (System page). The memories can be read and stored in every mode.'),
      sendAll: { label: 'Send to MU50', title: 'Send the whole performance to what plays now (about 8 s); no memory is changed', build: P.editMessages },
      toSyx: (d, ctx) => P.storedMessages(d, 0, ctx).flat(),
      fromSyx: (msgs) => { const r = P.applyStored(msgs, P.perfInit()); return r.count ? r.data : null; },
      slots: {
        label: 'Memory', banks: [['int', 'Internal'], ['pre', 'Preset']], count: 128, slotLabel: (_b, i) => n3(i), name: P.perfName,
        note: (bank) => (bank === 'pre' ? PRE.note : ''),
        names: (bank) => (bank === 'pre' ? Array.from({ length: 128 }, (_, i) => P.PRESET_NAMES[i % 32]) : null),
        writable: (bank) => bank === 'int',
        fetch: (api, bank, slot) => (bank === 'pre' ? PRE.fetch(api, slot) : readStored(api, slot)),
        fetchName: async (api, _bank, slot) => P.perfName(await readStored(api, slot, [[0x30, 0]])),
        recall,
        store: (_bank, slot, ctx, data) => P.storedMessages(data, slot, ctx),
      },
      toCommon: TR.perfToCommon, fromCommon: TR.perfFromCommon,
    },
  ],
};

export default PRE.onto(def);

export const _test = { PRE, readSystem, readXg, readPerformance, readStored, readModule, changeModule, libraryItems, neverSend, live };
