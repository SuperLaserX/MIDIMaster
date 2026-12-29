// E-mu UltraProteus (1994): presets, hyperpresets, midimaps with their effects, master settings, program maps and user tuning.
// Written from the MIDI reference section of its owner's manual only (docs/devices/emu-ultraproteus.md): no unit and no
// firmware was here, so it is never called full. Messages: emu-ultraproteus-messages.js.
import { charRange } from '../generic/namefield.js';
import { KEYS, keyName, tuningParams, initTuning } from './emu-proteus-params.js';
import * as P from './emu-ultraproteus-params.js';
import * as X from './emu-ultraproteus-messages.js';
import { simulate } from './emu-ultraproteus-sim.js';
import { ultraTranslator } from './emu-ultraproteus-translate.js';

const { CMD, KINDS, w14, message, isUltra, setMessages } = X;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const params = { preset: P.presetParams(), hyper: P.hyperParams(), midimap: P.mapParams(), master: P.masterParams(), maps: P.mapsParams(), tuning: tuningParams() };
const TR = ultraTranslator(params.preset);
const groups = (list) => [...new Set(list.filter((p) => !p.hidden).map((p) => p.group))].map((group) => ({ group }));
const byGroup = (list, special) => groups(list).map((g) => special(g.group) ?? g);
const two = (n) => String(n).padStart(2, '0'), three = (n) => String(n).padStart(3, '0');

// ------------------------------------------------------------------ reading
const reply = async (api, bytes, match, timeout = 4000) => { const r = await api.g.client.request(bytes, { match: (_m, raw) => match(raw), timeout }); return Uint8Array.from(r.raw ?? r); };
const ask = (api, cmd, data, match, timeout) => reply(api, message(dev(api.ctx), cmd, ...data), match, timeout);
const readSound = async (api, kind, n) => X.soundData(await ask(api, KINDS[kind].ask, w14(n), (raw) => X.isSound(kind, raw) && X.soundNumber(raw) === n));
const readValue = async (api, n) => X.pairsOf(await ask(api, CMD.ask, w14(n), (raw) => X.isSet(raw) && raw.length === 10 && X.pairsOf(raw)[0][0] === n, 1500))[0][1];
/** An edit buffer has no message of its own: the unit is asked for each value. */
const readEdit = (kind) => async (api) => { const d = new Uint8Array(2 * P.WORDS[kind]); for (let i = 0; i < P.WORDS[kind]; i++) P.setWord(d, i, await readValue(api, P.BASE[kind] + i)); return d; };
async function readParts(api, part, complete) {
  const r = await api.g.client.request(message(dev(api.ctx), CMD.askMaster), { collect: (_m, raw) => part(raw), complete, timeout: 5000 });
  return r.messages.map((m) => Uint8Array.from(m.raw ?? m));
}
async function readMaster(api) {
  const l = await readParts(api, X.isMasterPart, (x) => x.length >= 1), d = X.masterFrom(l), told = new Set(l.flatMap(X.pairsOf).map(([n]) => n));
  for (const n of P.MASTER) if (!told.has(n)) P.setWord(d, P.masterAt(n), await readValue(api, n));
  return P.setWord(d, P.masterAt(274), dev(api.ctx)); // it answered with this one
}
const pairCount = (l) => l.reduce((a, m) => a + ((m.raw ?? m).length - 6) / 4, 0);
const readMap = async (api) => X.mapFrom(await readParts(api, X.isMapPart, (l) => pairCount(l) >= P.WORDS.midimap), P.initMap());

const LISTS = { preset: [CMD.askPresets, CMD.presets], hyper: [CMD.askHypers, CMD.hypers], midimap: [CMD.askMidimaps, CMD.midimaps] };
async function readNames(api, kind) {
  const [q, a] = LISTS[kind], l = X.readNames(await ask(api, q, [], (raw) => X.isNameList(raw, a), 10000)), n = KINDS[kind].bank;
  l.forEach((name, i) => api.g.setSlotName?.(kind, Math.floor(i / n), i % n, name));
  return l;
}
/** What the unit holds: its lists of instruments, filters and effects, and the names of its memories. */
async function learn(api) {
  const v = X.body(await ask(api, CMD.askVersion, [], (raw) => isUltra(raw, CMD.version)));
  if (v[0] !== 2) throw new Error(`Another unit answered (number ${v[0]}): the UltraProteus is number 2`);
  const c = X.readConfig(await ask(api, CMD.askConfig, [], (raw) => isUltra(raw, CMD.config)));
  const instruments = X.readInstruments(await ask(api, CMD.askInstruments, [], X.isInstrumentList, 10000));
  const filters = X.readFilters(await ask(api, CMD.askFilters, [], (raw) => isUltra(raw, CMD.filters), 10000));
  const [fxA, fxB] = X.readEffects(await ask(api, CMD.askEffects, [], (raw) => isUltra(raw, CMD.effects), 10000));
  const l = { version: `${v[1] - 48}.${v[2] - 48}${v[3] - 48}`, presets: c.presets, hypers: c.hypers, maps: c.maps, instruments, filters, fxA, fxB };
  P.setKnown(l); api.g.host?.device?.update?.({ ultraLayout: l });
  for (const k of Object.keys(LISTS)) await readNames(api, k);
  api.g.emit?.('names', 'preset');
}

// ------------------------------------------------------------------ the pages
const BANKS = { preset: ['RAM', 'ROM', 'Card'], hyper: ['RAM', 'Card'], midimap: ['RAM', 'Card'] };
const held = (kind, l) => ({ preset: Math.max(256, l.presets), hyper: Math.max(128, l.hypers), midimap: Math.max(16, l.maps) })[kind];
const banksOf = (kind, l) => BANKS[kind].map((name, b) => [b, name]).filter(([b]) => b * KINDS[kind].bank < held(kind, l));
const selectMessages = (kind, ctx, n) => setMessages(dev(ctx), [kind === 'midimap' ? [320, n] : [259, P.programOf(kind, n)]]);
const slotsOf = (kind, label, note) => {
  const size = KINDS[kind].bank;
  return {
    label, note, banks: (ctx) => banksOf(kind, P.layoutOf(ctx)), count: (b, ctx) => Math.min(size, held(kind, P.layoutOf(ctx)) - b * size), slotLabel: (b, i) => (kind === 'midimap' ? two(i) : three(i)), name: P.nameOf,
    fetch: (api, b, i) => readSound(api, kind, b * size + i),
    scanBank: async (api, b, onName) => { (await readNames(api, kind)).slice(b * size, (b + 1) * size).forEach((name, i) => onName(i, name)); },
    recall: (b, i, ctx) => selectMessages(kind, ctx, b * size + i),
    writable: (b) => BANKS[kind][b] !== 'ROM',
    store: (b, i, ctx, d) => [X.soundMessage(kind, dev(ctx), b * size + i, d), ...selectMessages(kind, ctx, b * size + i)],
    stored: async (api, b, i, d) => { const back = await readSound(api, kind, b * size + i); return back.every((x, k) => x === d[k]); },
  };
};
/** What the three kinds of sound have in common. */
const sound = (kind, more) => ({
  key: kind, size: 2 * P.WORDS[kind], params: params[kind],
  sendParam: (p, v, d, ctx) => { const x = Uint8Array.from(d); p.set(x, v); return setMessages(dev(ctx), (p.fx ? P.mapWords(x).filter((i) => i >= p.num && i <= p.num + P.M.values) : [p.num]).map((n) => [P.BASE[kind] + n, P.word(x, n)])); },
  name: P.nameOf, setName: P.setName,
  nameField: { length: P.NAME_LENGTH, get: P.nameOf, set: P.setName, chars: charRange(32, 122), help: 'Up to 12 letters, digits and signs', send: (d, ctx) => setMessages(dev(ctx), Array.from({ length: P.NAME_LENGTH }, (_, i) => [P.BASE[kind] + i, P.word(d, i)])), keys: Array.from({ length: P.NAME_LENGTH }, (_, i) => `p${i}`) },
  toSyx: (d, ctx) => X.soundMessage(kind, dev(ctx), 0, d), fromSyx: (msgs) => { const m = msgs.find((x) => X.isSound(kind, x)); return m ? X.soundData(m) : null; },
  ...more,
});
const compareNote = (ctx) => { const d = ctx?.loaded?.has?.('master') ? ctx.data?.master : null; return d && P.word(d, P.masterAt(326)) ? 'Compare is On in the unit: changes are heard only while its Preset menu is open. Set it to Off on the Master page.' : null; };
const envelope = (keys) => ({ envelope: { times: [0, 1, 2, 4].map((i) => `p${keys + i}`), levels: [1, 1, `p${keys + 3}`, 0], start: 0, sustain: 2 } });
const segments = (f, group) => ({ group, wide: true, rows: Array.from({ length: P.SEGMENTS }, (_, i) => ({ label: String(i + 1), keys: P.segmentKeys(f, i), cols: P.SEGMENT_COLS })) });
const shapeOf = (f) => ({ envelope: { times: Array.from({ length: P.SEGMENTS }, (_, i) => `${f}.${i}t`), levels: Array.from({ length: P.SEGMENTS }, (_, i) => `${f}.${i}lv`), start: 0, sustain: P.SEGMENTS, bipolar: true }, note: 'The generator goes through its eight segments: each has the level it goes to and the time it takes. A jump starts another segment when its condition is true.' });
const cordRows = (group, base) => ({ group, rows: Array.from({ length: P.CORDS }, (_, i) => ({ label: String(i + 1), keys: [0, 1, 2].map((k) => `p${base + 3 * i + k}`), cols: ['From', 'To', 'Amount'] })) });
const swapLayers = (d) => { const x = Uint8Array.from(d); for (let i = 0; i < 35; i++) { P.setWord(x, P.P.pri + i, P.word(d, P.P.sec + i)); P.setWord(x, P.P.sec + i, P.word(d, P.P.pri + i)); } return x; };
const DEFAULT_PRESET = 255; // "-defPreset-", the last one of the ROM

const libraryItems = (msgs) => {
  const out = [], master = msgs.filter(X.isMasterPart), maps = msgs.filter((m) => X.isProgramMap(m) && m[5] < 4), LABEL = { preset: 'Preset', hyper: 'Hyperpreset', midimap: 'Midimap' };
  msgs.forEach((m, k) => {
    const kind = X.kindOf(m);
    if (kind) { const n = X.soundNumber(m), size = KINDS[kind].bank, bank = BANKS[kind][Math.floor(n / size)] ?? '', data = X.soundData(m); out.push({ key: `${kind}${k}`, label: `${LABEL[kind]} ${(kind === 'midimap' ? two : three)(n % size)} ${bank}`, name: P.nameOf(data), object: kind, data, msgs: bank === 'ROM' ? X.editMessages(kind, m[3], data) : [m] }); }
    else if (X.isTuning(m)) out.push({ key: `t${k}`, label: 'User tuning', name: '', object: 'tuning', data: X.tableData(m), msgs: [m] });
  });
  const used = msgs.filter(X.isMapPart);
  if (used.length && pairCount(used) >= P.WORDS.midimap) { const data = X.mapFrom(used, P.initMap()); out.push({ key: 'used', label: 'Midimap in use', name: P.nameOf(data), object: 'midimap', data, msgs: X.editMessages('midimap', used[0][3], data) }); }
  if (maps.length) out.push({ key: 'maps', label: 'Program maps', name: '', object: 'maps', data: mapsFrom(maps), msgs: maps });
  if (master.length) out.push({ key: 'master', label: 'Master settings', name: '', object: 'master', data: X.masterFrom(master), msgs: X.masterMessages(master[0][3], X.masterFrom(master), true) });
  return out;
};
const mapsFrom = (msgs) => { const d = P.initMaps(); for (const m of msgs) if (m[5] < 4) d.set(X.tableData(m), 256 * m[5]); return d; };
const mapMessage = (ctx, d, m) => X.tableMessage(dev(ctx), CMD.map, m, d.subarray(256 * m, 256 * (m + 1)));

let shown = P.EMPTY; // what the unit connected last holds: the steps of a complete dump have no other way to know
export default {
  simulate,
  identity: false,
  fromDocs: true,
  restore: (g) => { shown = g.host?.device?.value?.ultraLayout ?? P.EMPTY; P.setKnown(shown); },
  coverage: 'Edits every setting of the presets, hyperpresets and midimaps with their effects, the master settings, the program maps and the user tuning; reads, names and stores the memories. Written from the owner\'s manual: not checked on a unit or in an emulator.',
  unitSetup: [
    { name: 'ID', value: 'the device ID set here (0 at first)', where: 'MIDI MODE page of the Master menu', need: 'everything: the unit answers only its own ID.', required: true },
    { name: 'Compare', value: 'Off', where: 'COMPARE page of the Master menu', need: 'hearing changes while the Preset menu is closed.' },
  ],
  sysex: { manufacturer: [0x18], deviceIdDefault: 0, deviceIdMax: 15 },
  minGap: 5,
  // (the manual asks for about 100 ms between presets, and warns that much at once fills the unit's buffer)
  gapAfter: (b) => (X.kindOf(b) ? 120 : X.isTuning(b) || X.isProgramMap(b) ? 100 : isUltra(b, CMD.set) && b.length > 40 ? 40 : 0),
  deviceIds: ['emu-ultraproteus'],
  recognise: (raw) => isUltra(raw) && (raw[4] !== CMD.version || raw[5] === 2),
  describe(raw) {
    if (!isUltra(raw)) return null;
    const kind = X.kindOf(raw), WHAT = { [CMD.set]: 'parameters', [CMD.ask]: 'request: parameter', [CMD.tuning]: 'user tuning', [CMD.map]: 'program map', [CMD.version]: 'version', [CMD.config]: 'what it holds', [CMD.instruments]: 'instrument names', [CMD.filters]: 'filter names', [CMD.effects]: 'effects', [CMD.presets]: 'preset names', [CMD.hypers]: 'hyperpreset names', [CMD.midimaps]: 'midimap names' };
    return `E-mu UltraProteus ${kind ? `${{ preset: 'preset', hyper: 'hyperpreset', midimap: 'midimap' }[kind]} ${X.soundNumber(raw)} "${P.nameOf(X.soundData(raw))}"` : WHAT[raw[4]] ?? `message ${raw[4]}`}`;
  },
  connectTasks: [{ label: 'Reading instruments, filters, effects and names', run: async (api) => { await learn(api); shown = P.layoutOf(null); } }],
  objects: [
    sound('preset', {
      page: 'Preset', icon: '◆', label: 'Preset', init: () => P.initPreset(), autoLoad: true, fetch: readEdit('preset'), cols: 4, sections: P.PRESET_SECTIONS, namesFrom: ['preset'],
      layout: byGroup(params.preset, (g) => (/^Segments/.test(g) ? segments(`fg${g.at(-1)}`, g) : g === 'Note-on cords' ? cordRows(g, P.P.on) : g === 'Realtime cords' ? cordRows(g, P.P.rt) : null)),
      groupInfo: { 'Alternate envelope pri': envelope(P.P.pri + P.L.attack), 'Alternate envelope sec': envelope(P.P.sec + P.L.attack), 'Auxiliary envelope': envelope(P.P.aux + 1), 'Segments of generator 1': shapeOf('fg1'), 'Segments of generator 2': shapeOf('fg2') },
      warning: compareNote,
      note: 'The preset of the basic channel. Changes are heard at once and lost when another preset is selected: use Store. Reading it takes some seconds: the unit gives one value at a time.',
      sendAll: { label: 'Send to edit buffer', memory: false, title: 'Send the whole preset (heard at once, not stored)', build: (d, ctx) => X.editMessages('preset', dev(ctx), d) },
      actions: [
        { label: 'Init', title: 'A plain sound with the first instrument', run: (api) => api.setData(P.initPreset()) },
        { label: 'Unit\'s default', title: 'Reads "-defPreset-", the plain preset in the unit\'s ROM', run: async (api) => api.setData(await readSound(api, 'preset', DEFAULT_PRESET)) },
        { label: 'Swap instruments', title: 'Primary and secondary change places', run: (api) => api.setData(swapLayers(api.data)) },
      ],
      slots: slotsOf('preset', 'Presets', 'Play selects the preset on the basic channel.'),
      generator: { exclude: ['Keyboard', 'Output'] },
      toCommon: TR.toCommon, fromCommon: TR.fromCommon,
    }),
    sound('hyper', {
      page: 'Hyperpreset', icon: '▤', label: 'Hyperpreset', init: () => P.initHyper(), fetch: readEdit('hyper'), cols: 4, sections: P.HYPER_SECTIONS, namesFrom: ['preset', 'hyper'], mainlib: false, generator: false,
      layout: byGroup(params.hyper, (g) => (g === 'Segments' ? segments('fr', g) : null)), groupInfo: { Segments: shapeOf('fr') },
      note: 'Up to 16 zones, each a preset with its own keys, velocities and level. It is heard when it is the program of a channel: Play selects it on the basic channel.',
      sendAll: { label: 'Send to edit buffer', memory: false, title: 'Send the whole hyperpreset (not stored)', build: (d, ctx) => X.editMessages('hyper', dev(ctx), d) },
      actions: [{ label: 'Init', title: 'One zone over the whole keyboard', run: (api) => api.setData(P.initHyper()) }],
      slots: slotsOf('hyper', 'Hyperpresets', 'Play selects the hyperpreset on the basic channel.'),
    }),
    sound('midimap', {
      page: 'Midimap', icon: '⇶', label: 'Midimap', init: () => P.initMap(), autoLoad: true, fetch: readMap, cols: 4, sections: P.MAP_SECTIONS, namesFrom: ['preset', 'hyper', 'midimap'], mainlib: false, generator: false,
      layout: groups(params.midimap),
      note: 'The programs of the 16 channels and the two effects. Changes are lost when another midimap is selected: use Store.',
      sendAll: { label: 'Send to edit buffer', memory: false, title: 'Send the whole midimap (heard at once, not stored)', build: (d, ctx) => X.editMessages('midimap', dev(ctx), d) },
      actions: [{ label: 'Init', title: 'The first 16 presets on the 16 channels, no effects', run: (api) => api.setData(P.initMap()) }],
      slots: slotsOf('midimap', 'Midimaps', 'Play selects the midimap.'),
      multi: {
        page: 'MIDI channels', label: 'Channels', count: 16, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, on: (i, d) => !!P.word(d, P.M.channels + i * P.M.words + 5),
        columns: [{ label: 'MIDI', params: ['MIDI'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Mix', params: ['Mix'] }, { label: 'MIDI bank', params: ['MIDI bank'] }, { label: 'Preset change', params: ['Preset change'] }],
      },
    }),
    {
      key: 'master', page: 'Master', icon: '⚙', label: 'Master settings', size: 2 * P.MASTER.length, init: P.initMaster, autoLoad: true, fetch: readMaster, mainlib: false, generator: false, params: params.master, cols: 4, namesFrom: ['midimap'], layout: groups(params.master),
      sendParam: (p, v, d, ctx) => setMessages(dev(ctx), [[p.num, v]]),
      sendAll: { label: 'Send', memory: true, title: 'Send all master settings but the midimap and the device ID; the unit keeps them at once', build: (d, ctx) => X.masterMessages(dev(ctx), d) },
      toSyx: (d, ctx) => X.masterMessages(dev(ctx), d, true), fromSyx: (msgs) => { const l = msgs.filter(X.isMasterPart); return l.length ? X.masterFrom(l) : null; },
      note: 'The unit keeps each change at once. A program on every channel needs Mode at Multi.',
    },
    {
      key: 'maps', page: 'Program maps', icon: '⇄', label: 'Program maps', size: 1024, init: P.initMaps, params: params.maps, mainlib: false, generator: false, cols: 4, namesFrom: ['preset', 'hyper'],
      sections: [0, 1, 2, 3].map((m) => ({ key: `m${m}`, label: `Map ${m + 1}` })), layout: groups(params.maps),
      fetch: async (api) => { const l = []; for (let m = 0; m < 4; m++) l.push(await ask(api, CMD.askMap, [m], (raw) => X.isProgramMap(raw, m))); return mapsFrom(l); },
      sendParam: (p, v, d, ctx) => { const x = Uint8Array.from(d); p.set(x, v); return mapMessage(ctx, x, p.map); },
      sendAll: { label: 'Send', memory: true, title: 'Send the four maps; the unit keeps them at once', build: (d, ctx) => [0, 1, 2, 3].map((m) => mapMessage(ctx, d, m)) },
      toSyx: (d, ctx) => [0, 1, 2, 3].map((m) => mapMessage(ctx, d, m)), fromSyx: (msgs) => { const l = msgs.filter((m) => X.isProgramMap(m)); return l.length ? mapsFrom(l) : null; },
      note: 'Which program each MIDI program number selects. The midimap says which map is in use; it counts on channels with MIDI bank 0. The unit keeps each change at once.',
      actions: [{ label: 'One to one', title: 'Program 0 selects RAM preset 0, and so on, in all four maps', run: (api) => api.setData(P.initMaps()) }],
    },
    {
      key: 'tuning', page: 'User tuning', icon: '♯', label: 'User tuning', size: 256, init: initTuning, params: params.tuning.map((p) => ({ ...p, sendKey: 'all' })), mainlib: false, generator: false,
      request: (ctx) => message(dev(ctx), CMD.askTuning, 0), match: (raw) => X.isTuning(raw), decode: X.tableData,
      sendParam: (p, v, d, ctx) => { const x = Uint8Array.from(d); p.set(x, v); return X.tableMessage(dev(ctx), CMD.tuning, 0, x); },
      sendAll: { label: 'Send', memory: true, title: 'Send the whole table; the unit keeps it at once', build: (d, ctx) => X.tableMessage(dev(ctx), CMD.tuning, 0, d) },
      toSyx: (d, ctx) => X.tableMessage(dev(ctx), CMD.tuning, 0, d), fromSyx: (msgs) => { const m = msgs.find((x) => X.isTuning(x)); return m ? X.tableData(m) : null; },
      kit: {
        label: 'Keys', octave: -2, columns: [{ key: 'tk', label: 'Sounds as' }, { key: 'tf', label: 'Fine', help: '1/64 of a semitone' }], keepOrder: true,
        maps: () => [{ key: 'keys', label: 'Keys', kit: { label: '', notes: KEYS.map(([n]) => ({ note: n, label: keyName(n) })) } }],
        param: (_m, col, note) => params.tuning.find((p) => p.key === `${col}${note}`), channel: (_m, g) => g.ctx.channel,
      },
      note: 'For presets with Tuning at User. The unit keeps it at once.',
      actions: [{ label: 'Equal', title: 'Every key at its own pitch', run: (api) => api.setData(initTuning()) }],
    },
  ],
  libraryItems,
  get fullDump() {
    const bank = (kind, label, seconds) => banksOf(kind, shown).map(([b, name]) => {
      const size = KINDS[kind].bank, count = Math.min(size, held(kind, shown) - b * size);
      return { label: `${label} ${name}`, bytes: (ctx) => message(dev(ctx), KINDS[kind].ask, ...w14(0x400 + b)), expect: count, timeout: 5000, quiet: 3000, seconds, accept: (raw) => X.isSound(kind, raw) && Math.floor(X.soundNumber(raw) / size) === b, ...(name === 'ROM' ? { group: 'ROM presets', optional: true } : {}) };
    });
    return [
      ...bank('preset', 'Presets', 45), ...bank('hyper', 'Hyperpresets', 40), ...bank('midimap', 'Midimaps', 8),
      ...[0, 1, 2, 3].map((m) => ({ label: `Program map ${m + 1}`, bytes: (ctx) => message(dev(ctx), CMD.askMap, m), expect: 1, timeout: 4000, seconds: 1, accept: (raw) => X.isProgramMap(raw, m) })),
      { label: 'User tuning', bytes: (ctx) => message(dev(ctx), CMD.askTuning, 0), expect: 1, timeout: 4000, seconds: 1, accept: (raw) => X.isTuning(raw) },
      { label: 'Master settings', bytes: (ctx) => message(dev(ctx), CMD.askMaster), expect: 2, timeout: 5000, seconds: 2, accept: (raw) => X.isMasterPart(raw) || X.isMapPart(raw) },
    ];
  },
  requests: [['Version', CMD.askVersion], ['What the unit holds', CMD.askConfig], ['Instrument names', CMD.askInstruments], ['Filter names', CMD.askFilters], ['Effects', CMD.askEffects], ['Preset names', CMD.askPresets], ['Hyperpreset names', CMD.askHypers], ['Midimap names', CMD.askMidimaps], ['Master settings', CMD.askMaster]].map(([label, cmd]) => ({ label, bytes: (ctx) => message(dev(ctx), cmd) })),
  midiNotes: [
    'The SysEx device ID is ID on the unit\'s MIDI MODE page (0-15).',
    'Controller 0 at 0, then controller 32 selects the bank of the program changes: 0 RAM presets, 1 ROM presets, 2 RAM hyperpresets, 3 card presets, 4 card hyperpresets.',
    'Volume is controller 7, pan controller 10.',
  ],
  _codec: X, _params: P,
};
