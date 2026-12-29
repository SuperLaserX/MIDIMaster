// E-mu Proteus MPS (1991), the Proteus/1 with a keyboard, two effects in each preset and performance maps. Written from its owner's
// manual only (docs/devices/emu-proteusmps.md): no unit and no firmware was here, so it is never called full. The first 128 values of a
// preset, the reading of names and the translator are the Proteus/1's. Messages: emu-proteusmps-messages.js.
import { charRange } from '../generic/namefield.js';
import { readLayout, readNames } from './emu-proteus-common.js';
import { KEYS, keyName, word, setWord, layoutOf, presetLabel, pairsOfInstruments } from './emu-proteus-params.js';
import * as P from './emu-proteusmps-params.js';
import * as X from './emu-proteusmps-messages.js';
import { mpsTranslator } from './emu-proteusmps-translate.js';

const { CMD, w14, message, isMps, isPreset, presetData, presetMessage, setMessages, TABLES } = X, M = P.MODEL, { BANK } = P;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15, lay = (ctx) => layoutOf(M, ctx), forms = (ctx) => ctx?.settings?.mpsForms ?? null;
const params = { preset: P.mpsPresetParams(), map: P.mapParams(), master: P.masterParams(), programs: P.programParams(), tuning: P.tuningParams() };
const TR = mpsTranslator(params.preset);
const groups = (list) => [...new Set(list.filter((p) => !p.hidden).map((p) => p.group))].map((group) => ({ group }));
const rows = (n, base, cols) => Array.from({ length: n }, (_, i) => ({ label: String(i + 1), keys: base.map((b) => `p${b + i}`), cols }));
const numberOf = (m) => m[5] | (m[6] << 7);

// ------------------------------------------------------------------ reading
const reply = async (api, bytes, match, timeout = 3000) => { const r = await api.g.client.request(bytes, { match: (_m, raw) => match(raw), timeout }); return Uint8Array.from(r.raw ?? r); };
const ask = (api, cmd, data, match, timeout) => reply(api, message(dev(api.ctx), cmd, ...data), match, timeout);
const readPreset = async (api, n) => presetData(await ask(api, CMD.askPreset, w14(n), (raw) => isPreset(raw) && numberOf(raw) === n));
const readValue = async (api, n) => X.pairOf(await ask(api, CMD.ask, w14(n), (raw) => X.isSet(raw) && X.pairOf(raw)[0] === n, 1500))[1];
/** What is being edited has no message of its own: the unit is asked for each value. */
const readEdit = (first, count) => async (api) => { const d = new Uint8Array(2 * count); for (let i = 0; i < count; i++) setWord(d, i, await readValue(api, first + i)); return d; };
async function readMaster(api) { const d = P.initMaster(); for (const n of P.MASTER) setWord(d, P.masterAt(n), await readValue(api, n)); return setWord(d, P.masterAt(P.DEVICE_ID), dev(api.ctx)); }
async function readTable(api, kind, n, form = forms(api.ctx)?.[kind]) {
  if (!form) throw new Error('The unit did not send this when the editor connected, so its form is not known.');
  const m = await reply(api, X.askTable(kind, dev(api.ctx), n, form), (raw) => { if (!X.formOf(kind, raw)) return false; const k = X.tableNumber(kind, raw, form); return k === null || k === n; });
  return X.tableData(kind, m);
}
const readTables = (kind) => async (api) => { const d = new Uint8Array(TABLES[kind].count * TABLES[kind].size); for (let n = 0; n < TABLES[kind].count; n++) d.set(await readTable(api, kind, n), n * TABLES[kind].size); return d; };
async function readPresetNames(api) { const l = readNames(await ask(api, CMD.askNames, [], (raw) => isMps(raw, CMD.names), 8000)); l.forEach((name, n) => api.g.setSlotName?.('preset', Math.floor(n / BANK), n % BANK, name)); return l; }

const quietly = async (run) => { try { return await run(); } catch (err) { if (err?.cancelled) throw err; return null; } };
/** How the unit writes a kind of table: asked for number 0, then, if there is none, for number 1. */
async function learnForm(api, kind) {
  for (const base of [0, 1]) {
    const m = await quietly(() => ask(api, TABLES[kind].ask, [base], (raw) => !!X.formOf(kind, raw), 1500));
    if (m) { const f = X.formOf(kind, m); return { ...f, base: f.lead ? m[5] : base }; }
  }
  return null;
}
async function learn(api) {
  const l = readLayout(await ask(api, CMD.askLayout, [], (raw) => isMps(raw, CMD.layout)), await ask(api, CMD.askInstruments, [], (raw) => isMps(raw, CMD.instruments), 6000));
  if (!l.presets || !l.list.length) throw new Error('The unit did not say which presets and instruments it holds.');
  known = { layout: l, forms: { tuning: await learnForm(api, 'tuning'), programs: await learnForm(api, 'programs'), map: await learnForm(api, 'map') } };
  api.g.host?.device?.update?.({ proteusLayout: l, mpsForms: known.forms });
  await readPresetNames(api); api.g.emit?.('names', 'preset');
}
let known = { layout: M.layout, forms: null }; // what the unit connected last holds: the steps of a complete dump have no other way to know

// ------------------------------------------------------------------ what the pages have in common
const envelope = (b) => ({ envelope: { times: [0, 1, 2, 4].map((i) => `p${b + i}`), levels: [1, 1, `p${b + 3}`, 0], start: 0, sustain: 2 } });
const valuesOf = (dv, d, first, places) => setMessages(dv, places.map((i) => [first + i, word(d, i)]));
const presetAll = (dv, d) => valuesOf(dv, d, 0, P.inUse(d, P.PRESET_WORDS, P.FX_AT).filter((i) => i !== 126));
const mapAll = (dv, d) => valuesOf(dv, d, P.MAP_FIRST, P.inUse(d, P.MAP_WORDS, P.MAP_FX));
/** One change; a new effect type goes out with its settings. */
const change = (first, count, fx) => (p, v, d, ctx) => { if (p.fx === undefined) return setMessages(dev(ctx), [[p.num, v]]); const x = Uint8Array.from(d); p.set(x, v); return valuesOf(dev(ctx), x, first, P.effectPlaces(x, count, fx, p.num - first)); };
const nameOf = (first, length, get, set, label) => ({ length, get, set, label, chars: charRange(32, 126), help: `Up to ${length} letters, digits and signs`, send: (d, ctx) => setMessages(dev(ctx), Array.from({ length }, (_, i) => [first + i, get === P.lineText ? word(d, P.masterAt(first + i)) : word(d, i)])) });
const swap = (d) => { const x = Uint8Array.from(d); for (const [a, b] of [...pairsOfInstruments(M), [128, 129]]) { setWord(x, a, word(d, b)); setWord(x, b, word(d, a)); } return x; };
const selectMap = (ctx, n) => [Uint8Array.from([0xb0 | ((ctx?.channel ?? 0) & 15), 80, n])];
const multiMode = (ctx) => { const m = ctx?.loaded?.has?.('master') ? ctx.data?.master : null; return m ? word(m, P.masterAt(264)) === 2 : null; };
const UNKNOWN = 'The unit did not send one when the editor connected: this page cannot be sent.';
const formNote = (kind) => (ctx) => { const f = forms(ctx); if (!f) return null; if (!f[kind]) return UNKNOWN; return kind === 'tuning' && !f[kind].lead ? 'The unit does not say which table it sends: only table 1 can be sent.' : null; };

/** The four program maps or the four user tunings: whole tables, one message each. */
const tables = (kind, more) => {
  const { size, count } = TABLES[kind], one = (d, n) => d.subarray(n * size, (n + 1) * size);
  const all = (d, ctx, form) => Array.from({ length: count }, (_, n) => X.tableMessage(kind, dev(ctx), n, one(d, n), form)).flat();
  const from = (msgs, d) => { let k = 0; for (const m of msgs) { const n = X.tableNumber(kind, m, known.forms?.[kind]) ?? k; if (n >= 0 && n < count) d.set(X.tableData(kind, m), n * size); k++; } return d; };
  return {
    size: size * count, params: params[kind], mainlib: false, generator: false, fetch: readTables(kind), warning: formNote(kind),
    sendAll: { label: 'Send', memory: true, title: 'Send the four tables; the unit keeps them at once', build: (d, ctx) => all(d, ctx, forms(ctx)?.[kind]) },
    // (a file needs a form too: the one the manual prints, with the number in front)
    toSyx: (d, ctx) => all(d, ctx, forms(ctx)?.[kind]?.lead ? forms(ctx)[kind] : { lead: true, sum: false, base: 0 }), fromSyx: (msgs) => { const l = msgs.filter((m) => X.formOf(kind, m)); return l.length ? from(l, more.init()) : null; }, _from: from,
    ...more,
  };
};
const one = (kind, d, n) => d.subarray(n * TABLES[kind].size, (n + 1) * TABLES[kind].size);
const zoneRows = (q) => Array.from({ length: P.ZONES }, (_, z) => ({ label: `Zone ${z + 1}`, keys: P.zoneKeys(q, z + 1), cols: P.ZONE_COLS }));

const objects = [
  {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: 2 * P.PRESET_WORDS, init: () => P.mpsInit(), autoLoad: true, fetch: readEdit(0, P.PRESET_WORDS), params: params.preset, cols: 4, sections: P.SECTIONS, namesFrom: ['preset'],
    layout: groups(params.preset).map(({ group }) => (group === 'Key and velocity' ? { group, rows: rows(6, [81, 87, 93]) } : group === 'Realtime' ? { group, rows: rows(8, [99, 107]) } : group === 'Links' ? { group, rows: [0, 1, 2].map((i) => ({ label: String(i + 1), keys: [`p${12 + i}`, `p${16 + i}`, `p${20 + i}`] })) } : { group })),
    groupInfo: { 'Alternate envelope pri': envelope(32), 'Alternate envelope sec': envelope(50), 'Auxiliary envelope': envelope(75) },
    sendParam: change(0, P.PRESET_WORDS, P.FX_AT), name: P.presetName, setName: P.setPresetName, nameField: { ...nameOf(0, 12, P.presetName, P.setPresetName), chars: charRange(32, 122), keys: Array.from({ length: 12 }, (_, i) => `p${i}`) },
    note: 'The preset of the channel the unit shows. Changes are heard at once and lost when another preset is selected: use Store.',
    warning: (ctx) => (multiMode(ctx) ? 'In Multi mode the effects are those of the performance map, not of the preset.' : null),
    sendAll: { label: 'Send to edit buffer', memory: false, title: 'Send the whole preset (heard at once, not stored)', build: (d, ctx) => presetAll(dev(ctx), d) },
    toSyx: (d, ctx) => presetMessage(dev(ctx), BANK, d), fromSyx: (msgs) => { const m = msgs.find(isPreset); return m ? presetData(m) : null; },
    actions: [
      { label: 'Init', title: 'A plain sound with the first instrument', run: (api) => api.setData(P.mpsInit()) },
      { label: 'Unit\'s default', title: 'Reads ROM preset 099, the plain preset of the unit', run: async (api) => api.setData(await readPreset(api, BANK - 1)) },
      { label: 'Swap instruments', title: 'Primary and secondary change places', run: (api) => api.setData(swap(api.data)) },
    ],
    slots: {
      label: 'Presets', banks: (ctx) => P.banksOf(lay(ctx)), count: BANK, slotLabel: (b, i) => presetLabel(b * BANK + i), name: P.presetName, fetch: (api, b, i) => readPreset(api, b * BANK + i),
      scanBank: async (api, b, onName) => { (await readPresetNames(api)).slice(b * BANK, (b + 1) * BANK).forEach((name, i) => onName(i, name)); },
      recall: (b, i, ctx) => setMessages(dev(ctx), [[259, b * BANK + i]]), writable: (b) => b > 0,
      store: (b, i, ctx, d) => [presetMessage(dev(ctx), b * BANK + i, d), ...setMessages(dev(ctx), [[259, b * BANK + i]])],
      stored: async (api, b, i, d) => { const back = await readPreset(api, b * BANK + i); return back.every((x, k) => x === d[k]); },
      note: 'Numbered as on the unit. Play selects the preset for the channel the unit shows.',
    },
    generator: { exclude: ['Links'] }, toCommon: TR.toCommon, fromCommon: TR.fromCommon,
  },
  {
    key: 'map', page: 'Performance map', icon: '▤', label: 'Performance map', size: 2 * P.MAP_WORDS, init: () => P.initPerf(), autoLoad: true, fetch: readEdit(P.MAP_FIRST, P.MAP_WORDS), params: params.map, cols: 4, sections: P.MAP_SECTIONS, namesFrom: ['preset', 'map'], mainlib: false, generator: false,
    layout: groups(params.map).map(({ group }) => (/^Quick key/.test(group) ? { group, wide: true, rows: zoneRows(Number(group.at(-1))) } : /^Commands/.test(group) ? { group, rows: rows(4, [1501, 1505, 1509], ['Channel', 'Type', 'Value']).map((r) => ({ ...r, keys: r.keys.map((k) => k.replace('p', 'n')) })) } : { group })),
    sendParam: change(P.MAP_FIRST, P.MAP_WORDS, P.MAP_FX), name: P.mapName, setName: P.setMapName, nameField: { ...nameOf(P.MAP_FIRST, P.MAP_NAME, P.mapName, P.setMapName), keys: Array.from({ length: P.MAP_NAME }, (_, i) => `n${P.MAP_FIRST + i}`) },
    note: 'The map in use: ten quick keys with four zones each, and the 16 channels and effects of Multi mode. Changes are heard at once and lost at power off: use Store.',
    sendAll: { label: 'Send', memory: false, title: 'Send the whole map (used at once, not stored)', build: (d, ctx) => mapAll(dev(ctx), d) },
    toSyx: (d, ctx) => X.tableMessage('map', dev(ctx), 0, d, forms(ctx)?.map?.lead ? forms(ctx).map : { lead: true, sum: false, base: 0 }), fromSyx: (msgs) => { const m = msgs.find((x) => X.formOf('map', x)); return m ? X.tableData('map', m) : null; },
    actions: [{ label: 'Init', title: 'Each quick key plays one preset over the whole keyboard, no effects', run: (api) => api.setData(P.initPerf()) }],
    slots: {
      label: 'Performance maps', banks: () => [[0, 'Internal'], [1, 'Card']], count: P.INTERNAL_MAPS, slotLabel: (b, i) => String(b * P.INTERNAL_MAPS + i), name: P.mapName, fetch: (api, b, i) => readTable(api, 'map', b * P.INTERNAL_MAPS + i),
      recall: (b, i, ctx) => selectMap(ctx, b * P.INTERNAL_MAPS + i), writable: (b, ctx) => !!forms(ctx)?.map?.lead,
      store: (b, i, ctx, d) => [...X.tableMessage('map', dev(ctx), b * P.INTERNAL_MAPS + i, d, forms(ctx)?.map), ...selectMap(ctx, b * P.INTERNAL_MAPS + i)],
      stored: async (api, b, i, d) => { const back = await readTable(api, 'map', b * P.INTERNAL_MAPS + i); return back.every((x, k) => x === d[k]); },
      note: 'Play selects the map with controller 80, on the channel the editor plays. Selecting a map also sends its own MIDI commands from the unit.',
    },
    multi: {
      page: 'MIDI channels', label: 'Channels', count: 16, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`,
      columns: [{ label: 'Preset', params: ['Preset'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Effect bus', params: ['Effect bus'] }, { label: 'Program change', params: ['Program change'] }],
    },
  },
  {
    key: 'master', page: 'Master', icon: '⚙', label: 'Master settings', size: 2 * P.MASTER.length, init: P.initMaster, autoLoad: true, fetch: readMaster, params: params.master, cols: 4, namesFrom: ['preset'], mainlib: false, generator: false,
    sections: [{ key: 'master', label: 'Master' }, { key: 'enable', label: 'MIDI enable' }], layout: groups(params.master),
    nameField: { ...nameOf(P.LINE_NUMBERS[0], P.LINE_NUMBERS.length, P.lineText, P.setLine, 'Startup message'), keys: P.LINE_NUMBERS.map((n) => `m${n}`) },
    sendParam: (p, v, d, ctx) => setMessages(dev(ctx), [[p.num, v]]),
    sendAll: { label: 'Send', memory: true, title: 'Send all master settings but the device ID; the unit keeps them at once', build: (d, ctx) => masterAll(dev(ctx), d) },
    toSyx: (d, ctx) => masterAll(dev(ctx), d), fromSyx: (msgs) => { const l = msgs.filter(X.isMasterPart); return l.length ? X.masterFrom(l) : null; },
    note: 'The unit keeps each change at once. The programs of the 16 channels are in the performance map.',
  },
  tables('programs', {
    key: 'programs', page: 'Program maps', icon: '⇄', label: 'Program maps', init: P.initPrograms, cols: 4, sections: P.mapSections, layout: groups(params.programs), namesFrom: ['preset'],
    // (map 1 has numbers of its own, the others go as whole tables)
    sendParam: (p, v, d, ctx) => { if (!p.map) return setMessages(dev(ctx), [[512 + p.n, v]]); const x = Uint8Array.from(d); p.set(x, v); return X.tableMessage('programs', dev(ctx), p.map, one('programs', x, p.map), forms(ctx)?.programs); },
    note: 'Which preset each MIDI program number selects. The performance map says which of the four is in use, or none. The unit keeps each change at once.',
    actions: [{ label: 'One to one', title: 'Program 0 selects preset 0, and so on, in all four maps', run: (api) => api.setData(P.initPrograms()) }],
  }),
  tables('tuning', {
    key: 'tuning', page: 'User tuning', icon: '♯', label: 'User tunings', init: P.initTunings,
    sendParam: (p, v, d, ctx) => { const x = Uint8Array.from(d); p.set(x, v); return X.tableMessage('tuning', dev(ctx), p.table, one('tuning', x, p.table), forms(ctx)?.tuning); },
    kit: {
      label: 'Keys', octave: -2, columns: [{ key: 'k', label: 'Sounds as' }, { key: 'f', label: 'Fine', help: '1/64 of a semitone' }], keepOrder: true,
      maps: () => [0, 1, 2, 3].map((t) => ({ key: `t${t}`, label: `Table ${t + 1}`, kit: { label: '', notes: KEYS.map(([n]) => ({ note: n, label: keyName(n) })) } })),
      param: (m, col, note) => params.tuning[2 * (128 * Number(String(m?.key ?? m).slice(1)) + note) + (col === 'f' ? 1 : 0)], channel: (_m, g) => g.ctx.channel,
    },
    note: 'For presets with Tuning at User 1-4. The unit keeps them at once.',
    actions: [{ label: 'Equal', title: 'Every key of the four tables at its own pitch', run: (api) => api.setData(P.initTunings()) }],
  }),
];
function masterAll(dv, d) { return setMessages(dv, P.MASTER.filter((n) => n !== P.DEVICE_ID).map((n) => [n, word(d, P.masterAt(n))])); }
const byKey = Object.fromEntries(objects.map((o) => [o.key, o]));

const libraryItems = (msgs) => {
  const out = [], master = msgs.filter(X.isMasterPart);
  msgs.forEach((m, k) => {
    if (isPreset(m)) { const n = numberOf(m), d = presetData(m); out.push({ key: `p${k}`, label: `Preset ${presetLabel(n)}`, name: P.presetName(d), object: 'preset', data: d, msgs: n < BANK ? presetAll(m[3], d) : [m] }); }
    else if (X.formOf('map', m)) { const d = X.tableData('map', m), n = X.tableNumber('map', m, known.forms?.map); out.push({ key: `f${k}`, label: `Performance map ${n ?? ''}`.trimEnd(), name: P.mapName(d), object: 'map', data: d, msgs: [m] }); }
    else if (isMps(m, CMD.data)) out.push({ key: `d${k}`, label: `MIDI data of performance map ${m[5] - (known.forms?.map?.base ?? 0)}`, name: '', msgs: [m] });
  });
  for (const [kind, label] of [['programs', 'Program maps'], ['tuning', 'User tunings']]) { const l = msgs.filter((m) => X.formOf(kind, m)); if (l.length) out.push({ key: kind, label, name: '', object: kind, data: byKey[kind]._from(l, byKey[kind].init()), msgs: l }); }
  if (master.length) { const data = X.masterFrom(master); out.push({ key: 'master', label: 'Master settings', name: '', object: 'master', data, msgs: masterAll(master[0][3], data) }); }
  return out;
};

export default {
  simulate: () => X.simulate(),
  identity: (raw) => raw[5] === 0x18 && raw[6] === 4 && raw[7] === 3 && raw[8] === 8,
  fromDocs: true,
  restore: (g) => { const s = g.host?.device?.value; known = { layout: layoutOf(M, { settings: s }), forms: s?.mpsForms ?? null }; },
  coverage: 'Edits every setting of the presets with their effects, the performance maps, the master settings, the four program maps and the four user tunings; reads, names and stores presets and maps. Not covered: the MIDI data a performance map sends (kept in a complete dump), viewing angle, calibration. Written from its owner\'s manual: not checked on a unit or in an emulator.',
  unitSetup: [{ name: 'ID', value: 'the device ID set here (0 at first)', where: 'MIDI MODE screen of the Master Edit menu', need: 'everything: the unit answers only its own ID.', required: true }],
  sysex: { manufacturer: [0x18], deviceIdDefault: 0, deviceIdMax: 15 },
  minGap: 5,
  // (the manual warns that much data at once chokes the unit; the longest pause is for whole maps)
  gapAfter: (b) => (isMps(b, CMD.map) || isMps(b, CMD.data) ? 200 : isMps(b, CMD.preset) ? 100 : isMps(b, CMD.programs) || b[4] === CMD.tuning ? 60 : 0),
  deviceIds: ['emu-proteusmps'],
  recognise: (raw) => isMps(raw),
  describe(raw) {
    if (!isMps(raw)) return null;
    const WHAT = { [CMD.set]: 'parameter', [CMD.ask]: 'request: parameter', [CMD.tuning]: 'user tuning', [CMD.programs]: 'program map', [CMD.map]: 'performance map', [CMD.data]: 'MIDI data of a performance map', [CMD.version]: 'version', [CMD.layout]: 'what it holds', [CMD.instruments]: 'instrument names', [CMD.names]: 'preset names' };
    return `E-mu Proteus MPS ${isPreset(raw) ? `preset ${presetLabel(numberOf(raw))} "${P.presetName(presetData(raw))}"` : WHAT[raw[4]] ?? `message ${raw[4]}`}`;
  },
  connectTasks: [{ label: 'Reading instruments and preset names', run: learn }],
  objects,
  libraryItems,
  get fullDump() {
    const { layout, forms: f } = known, steps = (kind, label, n, seconds, more) => (f && !f[kind] ? [] : Array.from({ length: n }, (_, k) => ({ label: `${label} ${kind === 'map' ? k : k + 1}`, bytes: (ctx) => X.askTable(kind, dev(ctx), k, f?.[kind]), expect: 1, timeout: 4000, seconds, accept: (raw) => !!X.formOf(kind, raw) && [null, k].includes(X.tableNumber(kind, raw, f?.[kind])), ...(more?.(k) ?? {}) })));
    const card = (k) => (k >= P.INTERNAL_MAPS ? { group: 'Memory card', optional: true } : {}), base = f?.map?.base ?? 0;
    return [
      ...P.banksOf(layout).map(([b, name]) => ({ label: `Presets ${name}`, bytes: (ctx) => message(dev(ctx), CMD.askPreset, ...w14(0x400 + b)), expect: BANK, timeout: 5000, quiet: 3000, seconds: 12, accept: (raw) => isPreset(raw) && Math.floor(numberOf(raw) / BANK) === b, ...(b === 1 ? {} : { group: b ? 'Memory card' : 'ROM presets', optional: true }) })),
      ...steps('map', 'Performance map', P.MAPS, 1, card),
      ...(f && !f.map ? [] : Array.from({ length: P.MAPS }, (_, k) => ({ label: `MIDI data of performance map ${k}`, bytes: (ctx) => message(dev(ctx), CMD.askData, k + base), expect: 1, timeout: 4000, seconds: 1, accept: (raw) => isMps(raw, CMD.data) && raw[5] === k + base, optional: true, group: k >= P.INTERNAL_MAPS ? 'Memory card' : 'MIDI data of the maps' }))),
      ...steps('programs', 'Program map', P.TABLES, 0.5), ...steps('tuning', 'User tuning', P.TABLES, 0.5),
      { label: 'Master settings', bytes: (ctx) => P.MASTER.filter((n) => n !== P.DEVICE_ID).map((n) => message(dev(ctx), CMD.ask, ...w14(n))), expect: P.MASTER.length - 1, timeout: 4000, seconds: 1, accept: X.isMasterPart },
    ];
  },
  requests: [['Version', CMD.askVersion], ['Presets and sound banks held', CMD.askLayout], ['Instrument names', CMD.askInstruments], ['Preset names', CMD.askNames], ['Master settings', CMD.askMaster]].map(([label, cmd]) => ({ label, bytes: (ctx) => message(dev(ctx), cmd) })),
  midiNotes: [
    'The SysEx device ID is ID on the unit\'s MIDI MODE screen (0-15).',
    'Controller 80 selects a performance map, 81 a quick key.',
    'Controllers 82 and 83 select effect A and B, 84-86 their amounts; 70-79 are the settings of effect A, 110-119 those of effect B.',
    'Volume is controller 7, pan controller 10. Bank select counts only while no program map is in use.',
  ],
  _params: P, _codec: X, _model: M,
};
