// Kurzweil K2000 (K2000, K2000R, K2VX; OS 3.87J): programs, keymaps, velocity and pressure maps, intonation tables, Quick Access banks and
// the Master table as editor pages, with its samples, songs, disk files, object list and front panel. See docs/devices/kurzweil-k2000.md.
//
// The unit has no edit buffer: what is changed here is changed in its memory (kurzweil-k2-engine.js, shared with the K2500 family).
// Every setting, value and text comes from the K2000's own OS: kurzweil-k2000-fwparams.js, placed by kurzweil-k2000-params.js.

import { toast, confirmDialog } from '../../core/ui/dom.js';
import { sleep } from '../../core/bits.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { objectApi } from '../generic/objects.js';
import { hashBytes } from './translate-helpers.js';
import { build, parse, BUTTONS, BTN_EVENT, MSG } from './kurzweil-k2000-protocol.js';
import { MASTER, typeName } from './kurzweil-k2000-types.js';
import { T, SIZE, readObject, objectForm, setForm, wholeForm, layersOf, copyLayer, deleteLayer } from './kurzweil-k2000-model.js';
import { NAMES, KEY, view, nameFor, programParams, programGroups, layerZones, masterParams, keymapParams, keymapGroups, smallParams, smallGroups } from './kurzweil-k2000-params.js';
import { DEFAULT_PROGRAM, MASTER_DEFAULT } from './kurzweil-k2000-fwparams.js';
import { newObjectData } from './kurzweil-k2000-smallobjects.js';
import { programToCommon, programFromCommon } from './kurzweil-k2000-translate.js';
import { k2Engine, MASTER_ID, slotOf } from './kurzweil-k2-engine.js';
import { hexBytes, label, nameOf, readObject as k2500Object } from './kurzweil-k2500-model.js';
import { k2Of, memoryChanged } from './kurzweil-k2000-unit.js';
import { describeK2 } from './kurzweil-k2000-decode.js';
import { fullDump, requests, RAM_TYPES } from './kurzweil-k2000-dump.js';
import { simulator, demoObjects } from './kurzweil-k2000-demo.js';
import { nativeObjects } from './kurzweil-k2000-join.js';
import { k2000Patch } from './kurzweil-k2000-mainlib.js';
import { sdsNumberForId } from './kurzweil-k2000-sds-ids.js';
import { Soundblock } from './kurzweil-k2000-soundblock.js';
import { romProgramInfo } from './kurzweil-k2000-song.js';
import { ROM_PROGRAMS, ROM_DRUM_PROGRAMS } from './kurzweil-k2000-romobjects.js';
import { libraryView } from './kurzweil-k2000-objects.js';
import { diskImportView } from './kurzweil-k2000-diskimport.js';
import { mountFrontPanel } from './kurzweil-k2000-frontpanel.js';
import { songsPage } from './kurzweil-k2500-songs.js';
import { samplesPage } from './kurzweil-k2500-samples.js';

const ID = 'kurzweil-k2000', range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
const KINDS = {
  program: { type: T.PROGRAM, label: 'Program', many: 'Programs' }, keymap: { type: T.KEYMAP, label: 'Keymap', many: 'Keymaps' },
  'velocity-map': { type: T.VELMAP, label: 'Velocity Map', many: 'Velocity Maps' }, 'pressure-map': { type: T.PRESSMAP, label: 'Pressure Map', many: 'Pressure Maps' },
  'intonation-table': { type: T.INTONATION, label: 'Intonation Table', many: 'Intonation Tables' }, 'qa-bank': { type: T.QABANK, label: 'Quick Access Bank', many: 'Quick Access Banks' },
  master: { type: T.TABLE, label: 'Master', many: 'Master' },
};
const typeText = (type) => Object.values(KINDS).find((k) => k.type === type)?.label ?? typeName(type);
const MASTER_BYTES = hexBytes(MASTER_DEFAULT);
MASTER_BYTES[1] |= 3; // MIDI Mode Multi
/** The bytes an object starts with: the OS's own, and for a keymap one zone of its first sample. */
const startBytes = (type) => (type === T.PROGRAM ? wholeForm(type, hexBytes(DEFAULT_PROGRAM)) : type === T.TABLE ? MASTER_BYTES : type === T.KEYMAP ? demoObjects.keymap([1]) : newObjectData(type));
const init = (key) => () => { const { type } = KINDS[key]; return label(readObject(type, startBytes(type)), type === T.TABLE ? 'Master' : `New ${KINDS[key].label.replace(/ (Table|Bank)$/, '')}`.slice(0, 16)); };

/** Play selects a program as on the unit itself: PROGRAM, the number, ENTER. That works whatever its ProgChgType is. */
function pick(id, ctx) {
  const press = (keys) => build.panel((ctx?.deviceId ?? 0) & 127, keys.flatMap((button, i) => [{ type: BTN_EVENT.DOWN, button }, ...(keys[i + 1] === button ? [] : [{ type: BTN_EVENT.UP, button }])]));
  return [press([BUTTONS.PROGRAM]), press([...String(id).split('').map(Number), BUTTONS.ENTER])];
}

const { dev, read, isWrite, decode, setLive, apply, readFrom, common, initAction, fetchId, fields } = k2Engine({
  UNIT: 'K2000', KINDS, NAMES, SIZE, readObject, objectForm, init, PAR: { nameFor }, view, typeText,
  fresh: () => { view.layer = 0; view.level = 4; view.range = 0; }, recall: pick, complete: wholeForm, onStore: memoryChanged,
});

// ------------------------------------------------------------------ programs: layers
const shownLayer = (d) => Math.min(view.layer, layersOf(d) - 1);
const layerActions = [
  { label: 'Duplicate layer', title: 'A copy of the layer shown, behind it', run: async (api) => {
    const at = shownLayer(api.data), n = layersOf(api.data), d = copyLayer(api.data, at);
    if (!d) { toast('The program is full.', 'warn'); return; }
    view.layer = at + 1; apply(api, 'program', d);
    if (n === 3) toast('More than three layers: the unit plays it only on its drum channel.', 'warn', 7000);
  } },
  { label: 'Delete layer', title: 'Takes the layer shown out of the program', run: async (api) => {
    const at = shownLayer(api.data), d = deleteLayer(api.data, at);
    if (!d) { toast('A program keeps one layer.', 'warn'); return; }
    if (!(await confirmDialog('Delete layer', `Delete layer ${at + 1}?`, 'Delete', true))) return;
    view.layer = Math.max(0, at - 1); apply(api, 'program', d);
  } },
];

// ------------------------------------------------------------------ the Head Library
const toCommon = (d) => programToCommon(objectForm(T.PROGRAM, d));
function fromCommon(c, base = null) {
  const r = programFromCommon(c, null), d = Uint8Array.from(base ?? init('program')()), raw = Uint8Array.from(r.data);
  const put = () => setForm(d, wholeForm(T.PROGRAM, raw));
  put();
  return { data: d, report: r.report, choices: (r.choices || []).map((ch) => ({ ...ch, apply: (into, value) => { ch.apply(raw, value, hexBytes(DEFAULT_PROGRAM)); setForm(into, wholeForm(T.PROGRAM, raw)); } })) };
}
/** Keymaps, maps, tables and banks are no sounds: the shared model carries their bytes, for this unit only. */
const keptWhole = (key) => {
  const { type, label: word } = KINDS[key], family = `${ID}-${key}`;
  return {
    toCommon: (d) => { const form = objectForm(type, d); return { model: COMMON_MODEL, kind: 'sequence', name: nameOf(d), extra: { family, model: ID, object: toBase64(form), match: hashBytes(form) } }; },
    fromCommon: (c, base) => {
      const report = emptyReport(), d = c?.extra?.family === family && c.extra.object ? readObject(type, fromBase64(c.extra.object)) : null;
      if (d) { report.mapped.push(`the whole ${word.toLowerCase()}`); return { data: label(d, c.name || 'New'), report }; }
      report.dropped.push('everything (it does not translate)');
      return { data: Uint8Array.from(base ?? init(key)()), report };
    },
  };
};
/** Patches keep the unit's objects as a disk file does: a program with its keymaps and samples (kurzweil-k2000-mainlib.js). */
const fromNative = (key) => (patch) => {
  const objects = nativeObjects(patch), { type } = KINDS[key], o = objects.find((x) => x.type === type);
  const d = o && readObject(type, wholeForm(type, o.data));
  if (!d) return null;
  const more = objects.filter((x) => x !== o && (x.type === T.KEYMAP || x.type === T.SOUNDBLOCK)).length;
  return { data: label(d, o.name || patch.name, o.id), dropped: more ? [`${more} keymap${more > 1 ? 's and samples' : ' or sample'} of its own: to send them too, use Load from Head Library on the Objects page`] : [] };
};

// ------------------------------------------------------------------ the pages for songs and samples
function songs(root, K, params) {
  const known = (id) => { const i = K.infos.get(`${T.PROGRAM}:${id}`); return i?.size ? { name: i.name, inRam: i.inRam, drum: !i.inRam && ROM_DRUM_PROGRAMS.includes(id) } : null; };
  return songsPage(root, K, params, {
    masterStart: MASTER_DEFAULT, last: 'midimaster.k2000.last.songs', rom: true, programInfo: (id) => known(id) ?? romProgramInfo(id),
    // a ROM program needs no read, unless this unit has another one there
    wants: (type, id) => { const i = K.infos.get(`${type}:${id}`); return id >= 200 || !!i?.inRam || (type === T.PROGRAM && !!i && (i.name ?? '').trim() !== (ROM_PROGRAMS[id] ?? '').trim()); },
    patch: (entry, { id, name, data, file = '' }) => k2000Patch(entry, { name: name || `Song ${id}`, kind: 'song', file, slot: `Song ${id}`, objs: [{ type: T.SONG, id, name, data }] }),
  });
}
/** A Sample Dump makes a sample of one part at its ID; its name and root key follow. */
const putSample = (K) => async (sds, { id, name, root, loop, rate, parts }, progress) => {
  for (const [i, pcm] of parts.entries()) {
    await sds.send(pcm, { number: sdsNumberForId(id + i), sampleRate: rate, ...(loop ?? {}), onProgress: (f) => progress((i + f) / parts.length) });
    await sleep(400);
    if (K.cancelled) throw new Error('Cancelled');
  }
  const { client } = K.g, held = client.hold;
  client.hold = null;
  try {
    await sleep(500);
    for (const i of parts.keys()) {
      await K.client.rename(T.SOUNDBLOCK, id + i, parts.length > 1 ? `${name.slice(0, 14)} ${i ? 'R' : 'L'}` : name);
      const block = new Soundblock((await K.client.fetchObject(T.SOUNDBLOCK, id + i)).data, { id: id + i });
      for (const hd of block.headers) { const p = block.setRootKey(hd, root); await K.client.load(T.SOUNDBLOCK, id + i, p.offset, p.bytes); }
    }
  } finally { client.hold = held; }
};
/** A new keymap has the K2500's layout: 128 keys in steps of a semitone, one table for all velocities. */
const keymapStart = { objects: [{ key: 'keymap', init: () => k2500Object(T.KEYMAP, demoObjects.keymap([1])) }] };
const samples = (root, K, params) => samplesPage(root, K, params, {
  def: keymapStart, put: putSample(K), stereo: 'Both, as two samples (ID and ID+1)', rootBytes: (b, hd, key) => b.setRootKey(hd, key).bytes,
  keeps: 'The unit frees the memory only after Delete Everything or a restart.',
  patches: (objects, refs) => objects.map((o) => k2000Patch(K.g.entry, { name: o.name || `Sample ${o.id}`, kind: 'sample', file: 'K2000', slot: `Sample ${o.id}`, objs: [o], samples: refs.get(o.id) ?? [] })),
});

/** Opens an object of the unit's lists on the page that edits it. */
function openOn(g) {
  const K = k2Of(g);
  K.setOpen(async (type, id) => {
    const key = KEY[type], obj = def.objects.find((o) => o.key === key);
    if (!obj) { g.nav(type === T.SONG ? 'songs' : 'samples', { id }); return; }
    try {
      g.setObjectData(key, await fetchId(objectApi(g, obj), key, id), { fromUnit: true });
      if (obj.slots) { // the page's list shows where it came from
        const [bank, i] = slotOf(id);
        (g.viewState ??= {})[key] = { ...g.viewState?.[key], bank, slotSel: { bank, i } };
        (g.slotFrom ??= {})[key] = { bank, i, data: g.objectData[key] };
      }
      g.nav(key);
    } catch (err) { g.error(err, 'Read'); }
  });
  return K;
}
const page = (key, title, icon, show, group) => ({ key, label: title, icon, group, view: (root, g, params) => show(root, openOn(g), params) });

/** What the old K2000 program of this author (KEdit2000) and the first editor kept in this browser. */
function carryOver(g) {
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  try {
    if (localStorage.getItem('midimaster.k2000.migrated')) return;
    const old = get('kedit2000.settings'), ports = get('kedit2000.ports'), patch = {};
    if (Number.isInteger(old?.deviceId)) patch.deviceId = old.deviceId;
    if (Number.isInteger(old?.auditionChannel)) patch.channel = old.auditionChannel;
    if (ports?.input) patch.input = ports.input;
    if (ports?.output) patch.output = ports.output;
    if (Object.keys(patch).length) g.host.device.update(patch);
    const panel = localStorage.getItem('kedit2000.frontpanel');
    if (panel !== null && localStorage.getItem('midimaster.k2000.frontpanel') === null) localStorage.setItem('midimaster.k2000.frontpanel', panel);
    localStorage.setItem('midimaster.k2000.migrated', '1');
  } catch { /* storage unavailable */ }
}

const small = (key, name, icon, extra = {}) => ({
  ...common(key), page: name, icon, params: smallParams[KINDS[key].type](), groupInfo: smallGroups[KINDS[key].type], sections: [{ key: 'main', label: KINDS[key].label }],
  fromNative: fromNative(key), actions: [initAction(key)], ...keptWhole(key), ...extra,
});

const def = {
  coverage: 'Edits every program setting (all layers, all 31 algorithms), keymaps, velocity and pressure maps, intonation tables, Quick Access banks, Master and MIDI (OS 3.87J). Samples to and from WAV files, songs to and from MIDI files, .KRZ files and disk images, every object listed, and the front panel with its display.',
  unitId: ID,
  pages: [
    page('library', 'Objects', '▤', libraryView, 'library'),
    page('samples', 'Samples', '∿', samples),
    page('songs', 'Songs', '♫', songs),
    page('import', 'Disk Import', '⇪', diskImportView, 'library'),
  ],
  /** The names the pages of the first editor had. */
  oldPages: { connect: 'intro', discover: 'program', remote: 'program', keymaps: 'keymap', velmaps: 'velocity-map', pressmaps: 'pressure-map', intonation: 'intonation-table', qabanks: 'qa-bank' },
  docks: [{ key: 'panel', label: 'Front Panel', icon: '▣', mount(box, g) { box.classList.add('frontpanel'); return mountFrontPanel(box, k2Of(g)); } }],
  sds: false, // Sample Dumps have the Samples page
  identity: { family: [0x78, 0x00], ownId: true }, // it answers its own device ID only, never 127
  describeIdentity: (raw) => (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 7 && raw[6] === 0x78 && raw[8] < 2 ? `K2000 (OS ${raw[11]}.${raw[12]}${raw[13]})` : null),
  probe: { bytes: (ctx) => [build.dir(dev(ctx), MASTER.type, MASTER.id)], match: (raw) => { const m = read(raw); return m?.msg === MSG.INFO && m.type === MASTER.type; } },
  connectTools: [{ label: 'Scan for device ID', title: 'Asks each SysEx ID in turn: up to a minute', async run(g, say) {
    say('Scanning device IDs (up to a minute)...');
    const was = g.deviceId, id = await k2Of(g).client.scanDeviceId();
    if (id === null) { g.deviceId = was; say('No device ID answered.'); return; }
    g.deviceId = id; say(`The K2000 answers on device ID ${id}.`);
    await g.identify(); await g.loadStandard();
  } }],
  unitSetup: [
    { name: 'SysEx ID', value: 'the device ID set here', where: 'MIDI mode, RECEIVE page', need: 'everything this editor reads and sends.', required: true, more: 'The K2000 answers its own ID only (0 from the factory), not 127.' },
    { name: 'ProgChgType', value: 'Extended', where: 'MIDI mode, RECEIVE page', need: 'Edit to select the program too.' },
    { name: 'BankSelect', value: 'Ctl 32', where: 'MIDI mode, RECEIVE page', need: 'Edit to select the program too.' },
    { name: 'Buttons', value: 'On', where: 'MIDI mode, TRANSMIT page', need: 'the Front Panel to follow buttons pressed on the unit.' },
    { name: 'Edit pages', value: 'closed', where: 'Press EXIT', when: 'while editing here', need: 'changing the same object: the unit refuses it while its own editor holds it.' },
  ],
  minGap: 120, // it can stall when messages come closer
  ownTiming: { gap: 120, note: 'Below 120 ms the K2000 can stall.' },
  restore: carryOver,
  status: (g) => {
    const m = k2Of(g).memoryNow;
    return m ? [{ label: 'Program RAM', value: `${m.programFreeK} K` }, { label: 'Sample RAM', value: `${m.sampleFreeK} K` }, { icon: '↻', title: 'Refresh free memory', run: () => k2Of(g).refreshMemory() }] : [];
  },
  connectTasks: [
    { label: 'Reading the free memory', run: async (api) => { if (!(await openOn(api.g).refreshMemory())) throw new Error('no reply'); } },
    { label: 'Reading the program list', run: async (api) => { const K = k2Of(api.g); for (const i of await K.client.dirBank(T.PROGRAM, 127, false)) K.rememberInfo(i); } },
    { label: 'Reading the names of RAM objects', run: async (api) => { const K = k2Of(api.g); for (const [type] of RAM_TYPES) if (type !== T.PROGRAM) for (const i of await K.client.dirBank(type, 127, true)) K.rememberInfo(i); } },
  ],
  ...fields,
  describe: describeK2,
  recognise: (raw) => !!isWrite(raw),
  prefer: () => 1,
  simulate: simulator,
  libraryItems: (msgs) => msgs.map((m, i) => [m, i]).filter(([m]) => isWrite(m)).map(([m, i]) => {
    const x = decode(m), p = parse(Uint8Array.from(m)), key = String(i);
    if (x) return { key, label: x.key === 'master' ? 'Master' : `${typeText(x.type)} ${x.id}`, name: x.key === 'master' ? '' : x.name, object: x.key, data: x.data, msgs: [m] };
    return { key, label: p ? `${typeName(p.type)} ${p.id}` : `Message ${i + 1}`, name: p?.objName || '', msgs: [m] };
  }),
  requests, fullDump,
  objects: [
    {
      ...common('program'), page: 'Program', icon: '◆', params: programParams(), groupInfo: programGroups, zones: layerZones, namesFrom: ['program', 'keymap', 'effect'],
      sections: [
        { key: 'common', label: 'Common' }, { key: 'layer', label: 'Layer' }, { key: 'keymap', label: 'Keymap' }, { key: 'dsp', label: 'Algorithm' }, { key: 'pitch', label: 'Pitch' }, { key: 'output', label: 'Output' },
        { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFO, ASR, FUN' }, { key: 'effect', label: 'Effect' }, { key: 'raw', label: 'Stored bytes' },
      ],
      actions: [...layerActions, initAction('program')],
      note: 'Edit a program below, or store what is here to an ID: from then on the unit plays every change.',
      toCommon, fromCommon, fromNative: fromNative('program'),
    },
    {
      ...common('keymap'), page: 'Keymap', icon: '▦', params: keymapParams(), groupInfo: keymapGroups, sections: [{ key: 'main', label: 'Keymap' }], namesFrom: ['sample'], fromNative: fromNative('keymap'), ...keptWhole('keymap'),
      actions: [initAction('keymap')], note: 'Which sample plays on which keys. One velocity and one zone is shown at a time. The Samples page makes new keymaps.',
    },
    small('velocity-map', 'Velocity Map', '⟋'), small('pressure-map', 'Pressure Map', '⤴'), small('intonation-table', 'Intonation', '♯'),
    small('qa-bank', 'Quick Access', '⚡', { namesFrom: ['program', 'setup'], note: 'Ten programs or setups on the number keys of Quick Access mode.' }),
    {
      ...common('master'), page: 'Master and MIDI', icon: '⚙', params: masterParams(), namesFrom: ['program', 'setup', 'effect', 'song', 'velocity-map', 'pressure-map', 'intonation-table', 'qa-bank'], mainlib: false,
      sections: [{ key: 'master', label: 'Master' }, { key: 'midi', label: 'MIDI' }, { key: 'song', label: 'Song' }, { key: 'sampling', label: 'Sampling and disk' }, ...range(1, 16).map((n) => ({ key: `c${n}`, label: `Channel ${n}` }))],
      autoLoad: true, fetch: async (api) => { const { d } = await readFrom(api, T.TABLE, MASTER_ID); setLive('master', MASTER_ID, d); return d; },
      multi: {
        page: 'MIDI channels', label: 'Channels', count: 16, section: (n) => `c${n + 1}`, partLabel: (n) => `Channel ${n + 1}`,
        columns: [{ label: 'Enable', params: ['Enable'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Out', params: ['Out Pair', 'Out Gain'] }, { label: 'Locks', params: ['Program Lock', 'Volume Lock', 'Pan Lock'] }],
        note: 'What the unit plays on each MIDI channel.',
      },
      note: 'Changed in the unit at once. A changed SysEx ID also has to be set here.',
    },
  ],
};
export default def;
