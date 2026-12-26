// The Kurzweil K2500 family: one definition for the K2500, the K2600 and the K2661, from what each unit's own operating system says
// (kurzweil-k2500-data.js and its neighbours, written by tools/k2500/build.py). See docs/devices/kurzweil-k2500.md.
//
// SysEx: F0 07 <device ID> 78 <message> ... F7, the K2000's messages (devices/kurzweil-k2000-protocol.js). Objects have a type
// and an ID. The unit has no edit buffer: what is changed here is changed in its memory, by LOAD messages of the bytes that
// differ, or a WRITE of the whole object when its size changes. An object in ROM, or a sound from a file or the library, is
// changed only here until it is stored.

import { toast } from '../../core/ui/dom.js';
import { build, MSG } from './kurzweil-k2000-protocol.js';
import { HEAD, T, P, S, SIZE, hexBytes, label, readObject, objectForm, layersOf, layerAt, tripleAt, isKb3, extId, put16 } from './kurzweil-k2500-model.js';
import { k2Engine, BANKS, MASTER_ID, slotId, slotsIn, slotOf } from './kurzweil-k2-engine.js';
import { toolsOf } from './kurzweil-k2500-unit.js';
import { songPatch } from './kurzweil-k2500-song.js';
import { songsPage } from './kurzweil-k2500-songs.js';
import { samplesPage } from './kurzweil-k2500-samples.js';
import { filesPage } from './kurzweil-k2500-filespage.js';
import { keymapFor } from './kurzweil-k2500-files.js';
import { demoSamples, demoSong, demoTone } from './kurzweil-k2500-demo.js';
import { k2500Params, view } from './kurzweil-k2500-params.js';
import { k2500Translator } from './kurzweil-k2500-translate.js';

const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
export { slotId, slotsIn, slotOf };

/** The layers of a program over the keyboard (../generic/keyranges.js): one layer is shown at a time. */
const layerZones = {
  low: '82.0', high: '82.1', vel: ['82.2', '82.3'], show: 'layer@layer', count: (d) => (isKb3(d) ? 0 : layersOf(d)), name: (n) => `Layer ${n + 1}`,
  at: (n, fn) => { const was = view.layer; view.layer = n; try { return fn(); } finally { view.layer = was; } },
};

/** The objects of a .KRZ, .K25 or .K26 file: [{type, id, name, data}], or null for another file. Their samples stay in the file. */
export function readDisk(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), u16 = (a) => b[a] << 8 | b[a + 1], s32 = (a) => b[a] << 24 | b[a + 1] << 16 | b[a + 2] << 8 | b[a + 3];
  if (String.fromCharCode(...b.subarray(0, 4)) !== 'PRAM') return null;
  const out = [];
  for (let p = 32; p + 4 <= b.length && s32(p) < 0;) {
    const end = Math.min(b.length, p - s32(p));
    for (let o = p + 4; o + 6 <= end && u16(o + 2);) {
      const h = u16(o), size = u16(o + 2), at = o + 4 + u16(o + 4), stop = o + size;
      if (stop > end || at > stop) break;
      let name = ''; for (let i = o + 6; b[i] && i < at; i++) name += String.fromCharCode(b[i]);
      const type = h & 0x8000 ? (h >> 10) + 96 : h >> 8;
      out.push({ type, id: h & 0x8000 ? h & 1023 : extId(type, h & 255), name: name.trim(), data: b.slice(at, stop) }); // a file keeps an 8-bit ID for some types
      o += size + (size & 1);
    }
    p = end;
  }
  return out;
}

export function k2500Definition(u) {
  const { name: UNIT, data: D } = u, PAR = k2500Params(D, u), { NAMES, START } = D;
  /** Object kinds with an editor page (the K2600 and K2661 have no effects of the K2000's kind: their KDFX is always there). */
  const KINDS = {
    program: { type: T.PROGRAM, label: 'Program', many: 'Programs' }, setup: { type: T.SETUP, label: 'Setup', many: 'Setups' }, keymap: { type: T.KEYMAP, label: 'Keymap', many: 'Keymaps' },
    studio: { type: T.STUDIO, label: 'Studio', many: 'Studios' }, preset: { type: T.PRESET, label: 'FX Preset', many: 'FX Presets' }, effect: { type: T.EFFECT, label: 'Effect', many: 'Effects' },
    intonation: { type: T.INTONATION, label: 'Intonation Table', many: 'Intonation Tables' }, velocity: { type: T.VELOCITY, label: 'Velocity Map', many: 'Velocity Maps' }, pressure: { type: T.PRESSURE, label: 'Pressure Map', many: 'Pressure Maps' },
    qa: { type: T.QA, label: 'Quick Access Bank', many: 'Quick Access Banks' }, master: { type: T.MASTER, label: 'Master', many: 'Master' },
  };
  if (!NAMES[T.EFFECT]) delete KINDS.effect;
  const typeText = (type) => Object.values(KINDS).find((k) => k.type === type)?.label ?? { [T.SAMPLE]: 'Sample', [T.SONG]: 'Song', [T.OLDSETUP]: 'K2000 setup', 143: 'FX Algorithm' }[type] ?? `Object type ${type}`;
  const START_BYTES = Object.fromEntries(Object.entries(START).map(([t, x]) => [t, hexBytes(x)])), MASTER = hexBytes(D.MASTER);
  MASTER[1] |= 3; // MIDI Mode Multi, as the operating system sets it (1A4E4AA)
  const init = (key) => () => { const { type } = KINDS[key]; return label(readObject(type, type === T.MASTER ? MASTER : START_BYTES[type]), type === T.MASTER ? 'Master' : `New ${KINDS[key].label.replace(/ (Table|Bank)$/, '')}`.slice(0, 16)); };

  const { keyOf, dev, own, read, isWrite, decode, setLive, apply, readFrom, common, initAction, envelope, bankStep, master, fields } = k2Engine({ UNIT, KINDS, NAMES, SIZE, readObject, objectForm, init, PAR, view, typeText, onRead: readStudio });
  /** The studio of a program or setup, when it is one of the unit's own: its effects name the FXMods' parameters. */
  async function readStudio(api, key, d) {
    if (key !== 'program') return;
    const id = d[HEAD + P.KDFX + 2] << 8 | d[HEAD + P.KDFX + 3];
    if (!id || PAR.studioOf(id)) return;
    try { const s = await readFrom(api, T.STUDIO, id); PAR.learn(T.STUDIO, id, s.d); } catch { /* the parameters stay numbered */ }
  }

  // ------------------------------------------------------------------ programs: layers
  const tooMany = (n) => { if (n > P.LAYERS) toast(`A program has ${P.LAYERS} layers at most.`, 'warn'); return n > P.LAYERS; };
  /** The layers that belong to the one shown: itself, or the three of its triple. */
  const together = (d) => { const l = Math.min(view.layer, layersOf(d) - 1), t = tripleAt(d, l); return t ? [l - t + 1, 3] : [l, 1]; };
  /** Put layers (their bytes) at the end of the program shown. */
  function append(api, bytes) {
    const d = Uint8Array.from(api.data), n = layersOf(d), more = bytes.length / P.LAYER;
    if (isKb3(d)) { toast('A KB3 program has no layers to add.', 'warn'); return; }
    if (tooMany(n + more)) return;
    d.set(bytes, layerAt(n)); d[HEAD + 2] = n + more; view.layer = n; apply(api, 'program', d);
    if (n <= 3 && n + more > 3) toast('More than three layers: the unit plays it only on its drum channels.', 'warn', 7000);
  }
  const layerActions = [
    { label: 'Add layer', title: `A copy of the layer shown${D.TRIPLE ? ', or of its whole triple' : ''}, at the end`, run: async (api) => { const [from, n] = together(api.data); append(api, api.data.slice(layerAt(from), layerAt(from + n))); } },
    ...(D.TRIPLE ? [{ label: 'Add triple', title: 'Three layers that work as one, as the unit starts a new triple', run: async (api) => { append(api, readObject(T.PROGRAM, hexBytes(D.TRIPLE)).slice(layerAt(0), layerAt(3))); } }] : []),
    { label: 'Delete layer', title: `Takes the layer shown${D.TRIPLE ? ', or its whole triple,' : ''} out of the program`, run: async (api) => { const d = Uint8Array.from(api.data), n = layersOf(d), [from, k] = together(d); if (n <= k) { toast('A program keeps at least one layer.', 'warn'); return; } if (!(await api.confirm(k > 1 ? 'Delete triple' : 'Delete layer', `Take ${k > 1 ? `layers ${from + 1} to ${from + k}` : `layer ${from + 1}`} of ${n} out of the program?`, 'Delete', true))) return; d.copyWithin(layerAt(from), layerAt(from + k), layerAt(n)); d.fill(0, layerAt(n - k), layerAt(n)); d[HEAD + 2] = n - k; view.layer = Math.max(0, Math.min(from, n - k - 1)); apply(api, 'program', d); } },
  ];
  const TR = k2500Translator({ NAMES, family: u.id, init: init('program'), initSetup: init('setup') });

  // ------------------------------------------------------------------ files, dumps, the demo unit
  const FROM_FILE = new Set([T.PROGRAM, T.SETUP, T.KEYMAP, T.STUDIO, T.PRESET, ...(KINDS.effect ? [T.EFFECT] : []), T.INTONATION, T.VELOCITY, T.PRESSURE]);
  const fileObjects = (bytes) => (readDisk(bytes) || []).filter((x) => FROM_FILE.has(x.type)).flatMap((x) => { const d = readObject(x.type, x.data); return d ? [{ object: keyOf(x.type), name: x.name, data: label(d, x.name, x.id), id: x.id }] : []; });
  const DUMPED = [[T.INTONATION, 'Intonation Tables'], [T.VELOCITY, 'Velocity Maps'], [T.PRESSURE, 'Pressure Maps'], [T.KEYMAP, 'Keymaps'], [T.PRESET, 'FX Presets'], [T.STUDIO, 'Studios'], [T.EFFECT, 'Effects'], [T.PROGRAM, 'Programs'], [T.SETUP, 'Setups'], [T.QA, 'Quick Access Banks'], [T.SONG, 'Songs']].filter(([t]) => t !== T.EFFECT || KINDS.effect);

  function simulator() {
    const st = { id: 0, mem: new Map(), rom: new Map(), program: 200 };
    const put = (type, id, name, data) => st.mem.set(`${type}:${id}`, { type, id, name, data });
    for (const [t, all] of Object.entries(NAMES)) for (const [i, n] of Object.entries(all)) st.rom.set(`${t}:${i}`, n);
    const p1 = init('program')(), p2 = Uint8Array.from(p1), p3 = Uint8Array.from(p1);
    d2(p2, 2, 5); d2(p3, 3, 9);
    function d2(d, layers, studio) { for (let l = 1; l < layers; l++) d.copyWithin(layerAt(l), layerAt(0), layerAt(1)); d[HEAD + 2] = layers; for (let l = 0; l < layers; l++) { put16(d, layerAt(l) + 0x9c, [152, 6, 5][l]); d[layerAt(l) + 0xa3] = l * 7; d[layerAt(l) + 0xae] = 1; } put16(d, HEAD + P.KDFX + 2, studio); }
    [['Demo Default', p1], ['Demo Layers', p2], ['Demo Pad', p3]].forEach(([n, d], i) => put(T.PROGRAM, 200 + i, n, objectForm(T.PROGRAM, d)));
    const s1 = init('setup')(); s1[HEAD + 5] = 3; put(T.SETUP, 200, 'Demo Setup', objectForm(T.SETUP, s1));
    const audio = demoSamples(st.mem, () => st.id); st.audio = audio;
    audio.put(200, 'Demo Pluck', demoTone(8192, 169, 5), 22675, null); audio.put(201, 'Demo Organ', demoTone(6760, 169, 0), 22675, [0, 6759]);
    put(T.KEYMAP, 200, 'Demo Keymap', objectForm(T.KEYMAP, init('keymap')()));
    put(T.KEYMAP, 201, 'Demo Samples', objectForm(T.KEYMAP, keymapFor(def, [{ id: 200, root: 60 }, { id: 201, root: 72 }])));
    put(T.SONG, 200, 'Demo Song', demoSong());
    for (const k of ['studio', 'preset', 'velocity', 'pressure', 'intonation', 'qa', 'effect']) if (KINDS[k]) put(KINDS[k].type, KINDS[k].type === T.EFFECT || KINDS[k].type < 128 ? 100 : 200, `Demo ${KINDS[k].label}`.slice(0, 16), objectForm(KINDS[k].type, init(k)()));
    put(T.MASTER, MASTER_ID, '', MASTER);
    const info = (type, id) => { const o = st.mem.get(`${type}:${id}`), rom = st.rom.get(`${type}:${id}`), size = o?.data.length ?? (rom !== undefined ? 100 : 0), b = Array.from(build.new(st.id, type, id, size, o ? 1 : 0, o?.name ?? rom ?? '?')); b[4] = MSG.INFO; return b; };
    const romData = (type) => (START_BYTES[type] ? objectForm(type, readObject(type, START_BYTES[type])) : null);
    const ack = (type, id, offs, size, code) => { const b = Array.from(build.dump(st.id, type, id, offs, size)); b[4] = code ? MSG.DNAK : MSG.DACK; b.splice(-2, 2, ...(code ? [code] : []), 0xf7); return b; };
    const end = (type, bank) => { const b = Array.from(build.delBank(st.id, type, bank)); b[4] = MSG.ENDOFBANK; return b; };
    const inBank = (type, bank, ram) => { const ids = new Set([...st.mem.values()].filter((o) => o.type === type).map((o) => o.id)); if (!ram) for (const k of st.rom.keys()) { const [t, i] = k.split(':').map(Number); if (t === type) ids.add(i); } return [...ids].filter((i) => bank > 9 || Math.floor(i / 100) === bank).sort((a, b) => a - b); };
    const reply = (type, id) => { const o = st.mem.get(`${type}:${id}`), rom = st.rom.get(`${type}:${id}`), data = o?.data ?? (rom !== undefined ? romData(type) : null); return data ? Array.from(build.write(st.id, type, id, 0, o?.name ?? rom, data)) : null; };
    return {
      state: st,
      handle(raw) {
        if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [[0xf0, 0x7e, st.id, 6, 2, 7, 0x78, 0, u.member ?? 3, 0, 0, ...(u.version ?? [5, 0, 1]), 0xf7]];
        if (raw[1] === 0x7e) return audio.handle(raw);
        if (!own(raw)) return null;
        if (raw[2] !== st.id && raw[2] !== 127) return [];
        const m = read(raw);
        switch (m.msg) {
          case MSG.DIR: return [info(m.type, m.id)];
          case MSG.READ: { const r = reply(m.type, m.id); return [r ?? ack(m.type, m.id, 0, 0, 4)]; }
          case MSG.DIRBANK: return [...inBank(m.type, m.bank, m.ramOnly).map((i) => info(m.type, i)), end(m.type, m.bank)];
          case MSG.READBANK: return [...inBank(m.type, m.bank, m.ramOnly).map((i) => reply(m.type, i)).filter(Boolean), end(m.type, m.bank)];
          case MSG.WRITE: if (!m.checksumOk) return [ack(m.type, m.id, 0, m.size, 2)]; put(m.type, m.id, m.objName, m.data); if (m.type === T.SAMPLE) audio.tidy(); return [ack(m.type, m.id, 0, m.size)];
          case MSG.LOAD: { const o = st.mem.get(`${m.type}:${m.id}`); if (!o || m.offs + m.size > o.data.length) return [ack(m.type, m.id, m.offs, m.size, 4)]; o.data = Uint8Array.from(o.data); o.data.set(m.data, m.offs); return [ack(m.type, m.id, m.offs, m.size)]; }
          case MSG.CHANGE: { const o = st.mem.get(`${m.type}:${m.id}`); if (o && m.objName) o.name = m.objName; return [info(m.type, m.id)]; }
          case MSG.DEL: st.mem.delete(`${m.type}:${m.id}`); if (m.type === T.SAMPLE) audio.tidy(); return [info(m.type, m.id)];
          case MSG.MEMQUERY: return [audio.memory()];
          case MSG.SPLITBLOCK: audio.split(raw[5] << 7 | raw[6], raw[7] << 7 | raw[8]); return [];
          case MSG.SUBNAME: audio.subName(raw[5] << 7 | raw[6], raw[7] << 7 | raw[8], String.fromCharCode(...raw.slice(9, 41).filter(Boolean))); return [];
          default: return [];
        }
      },
    };
  }

  const fxSections = [{ key: 'kdfx', label: 'KDFX' }, { key: 'fxmod', label: 'FX mods' }, { key: 'fxctl', label: 'FX LFO, ASR, FUN' }];
  const small = (key, icon, page, more = {}) => ({ ...common(key), page, icon, params: more.params ?? PAR.smallParams[KINDS[key].type](), sections: [{ key: 'main', label: KINDS[key].label }], mainlib: false, actions: [initAction(key)], ...more.extra });
  const page = (key, label, icon, show) => ({ key, label, icon, view: (root, g, params) => show(root, toolsOf(g, u, D), params) });
  const def = {
    coverage: u.coverage,
    unitId: u.id, triples: !!D.TRIPLE, // which of the family (kurzweil-k2500-files.js)
    ...(u.deviceIds ? { deviceIds: u.deviceIds } : {}),
    pages: [
      page('songs', 'Songs', '♪', (root, K, params) => songsPage(root, K, params, { masterStart: D.MASTER })),
      page('samples', 'Samples', '∿', (root, K, params) => samplesPage(root, K, params, { def })),
      page('files', 'Object files', '🗎', (root, K, params) => filesPage(root, K, params, { def })),
    ],
    dataKinds: ['song'], sds: false, // songs go as they are stored; Sample Dumps have the Samples page
    identity: { family: [0x78, 0x00] },
    /** The K2661 answers with a number of its own; the K2500 and K2600 answer alike (4, 3, or 2 without KDFX). */
    describeIdentity: (raw) => (raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 7 && raw[6] === 0x78 && raw[8] >= 2 ? `${raw[8] === 4 ? 'K2661' : `K2500 or K2600${raw[8] === 2 ? ' without KDFX' : ''}`} (OS ${raw[11]}.${raw[12]}${raw[13]})` : null),
    unitSetup: [
      { name: 'SysEx ID', value: 'the device ID set here', where: 'MIDI mode, RECEIVE page', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 127 reaches the unit whatever its SysEx ID is.' },
      { name: 'ProgChgType', value: 'Extended', where: 'MIDI mode, RECEIVE page', need: 'selecting programs from here.' },
      { name: 'BankSelect', value: 'Ctl 32', where: 'MIDI mode, RECEIVE page', need: 'selecting programs from here.' },
      { name: 'Edit pages', value: 'closed', where: 'Press EXIT', when: 'while editing here', need: 'changing the same object: the unit refuses it while its own editor holds it.' },
    ],
    minGap: 20,
    speedTest: { read: { probe: { label: 'Object request', bytes: (ctx) => build.dir(dev(ctx), T.PROGRAM, 1), match: (raw) => read(raw)?.msg === MSG.INFO } } },
    recognise: (raw) => { const m = isWrite(raw) ? read(raw) : null; return !!m?.checksumOk && !!(decode(raw) || [T.SONG, T.SAMPLE, T.OLDSETUP].includes(m.type)); },
    prefer: (msgs) => (msgs.some((raw) => { const m = read(raw); return m?.data && (m.type === T.PROGRAM ? m.data[1] > 2 && (m.data[1] < 5 || !!D.TRIPLE) : [T.SETUP, T.STUDIO, T.PRESET].includes(m.type)); }) ? 2 : 0),
    ...fields,
    simulate: simulator,
    libraryItems: (msgs) => msgs.map((m, i) => {
      const x = decode(m), r = x ? null : read(m);
      if (x) return { key: String(i), label: x.key === 'master' ? 'Master' : `${typeText(x.type)} ${x.id}`, name: x.key === 'master' ? '' : x.name, object: x.key, data: x.data, msgs: [m] };
      if (r?.type === T.SONG && r.data) { const p = songPatch({ id: u.id }, { id: r.id, name: r.objName, data: r.data }); return { key: String(i), label: `Song ${r.id}`, name: r.objName, kind: 'song', settings: p.settings, msgs: [m] }; }
      return { key: String(i), label: r?.type !== undefined ? `${typeText(r.type)} ${r.id}` : `Message ${i + 1}`, name: r?.objName ?? '', msgs: [m] };
    }),
    fullDump: [...DUMPED.flatMap(([type, many]) => BANKS.map((b) => bankStep(type, many, b))), master],
    requests: [{ label: 'Programs in the unit\'s RAM', bytes: (ctx) => build.dirBank(dev(ctx), T.PROGRAM, 127, true) }],
    files: [{
      kind: 'k2500disk', label: `${UNIT} object file`, accept: '.krz,.k25,.k26', ext: u.ext,
      identify: (bytes, name) => { const all = readDisk(bytes); return all ? { name: String(name || '').replace(/\.[^.]*$/, ''), notes: `${all.length} objects${all.some((x) => x.type === T.SAMPLE) ? '; the Object files page sends its samples too' : ''}` } : null; },
      patches: fileObjects,
    }],
    readFile: (name, bytes) => (u.file.test(String(name?.name ?? name ?? '')) ? fileObjects(bytes).map((x) => ({ object: x.object, data: x.data, name: x.name, label: `${KINDS[x.object].label} ${x.id}` })) : null),
    objects: [
      {
        ...common('program'), page: 'Program', icon: '◆', params: PAR.programParams(), namesFrom: ['program', 'keymap', 'studio', 'effect'],
        sections: [{ key: 'kb3', label: 'KB3' }, { key: 'common', label: 'Common' }, { key: 'layer', label: 'Layer' }, { key: 'keymap', label: 'Keymap' }, { key: 'dsp', label: 'Algorithm' }, { key: 'pitch', label: 'Pitch' }, { key: 'output', label: 'Output' }, { key: 'env', label: 'Envelopes' }, { key: 'mod', label: 'LFO, ASR, FUN' }, ...fxSections, ...(KINDS.effect ? [{ key: 'effect', label: 'Effect (no KDFX)' }] : [])],
        groupInfo: { AMPENV: { envelope: envelope('AMPENV') }, ENV2: { envelope: envelope('ENV2', true) }, ENV3: { envelope: envelope('ENV3', true) }, ...Object.fromEntries(['ENVCTL Attack', 'ENVCTL Decay', 'ENVCTL Release', 'LFO1', 'LFO2', 'GLFO2', 'ASR1', 'ASR2', 'GASR2', 'FASR1', 'FASR2', 'PERC2', 'KEYCLK', 'PERC'].map((g) => [g, { envelope: false }])) },
        actions: [...layerActions, initAction('program')],
        note: 'Edit a program below, or store what is here to an ID: from then on the unit plays every change.',
        zones: layerZones, toCommon: TR.toCommon, fromCommon: TR.fromCommon,
      },
      {
        ...common('setup'), page: 'Setup', icon: '▤', params: PAR.setupParams(), namesFrom: ['program', 'setup', 'studio', 'effect'],
        sections: [{ key: 'common', label: 'Common' }, { key: 'arpeg', label: 'Arpeggiator' }, { key: 'ribbon', label: 'Ribbons' }, ...range(1, S.ZONES).map((n) => ({ key: `z${n}`, label: `Zone ${n}` })), ...fxSections],
        groupInfo: { ARPEG: { envelope: false } },
        multi: {
          page: 'MIDI channels', label: 'Zones', count: S.ZONES, section: (n) => `z${n + 1}`, partLabel: (n) => `Zone ${n + 1}`,
          columns: [{ label: 'Status', params: ['Status'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Destination', params: ['Destination'] }, { label: 'Keys', params: ['LoKey', 'HiKey'] }, { label: 'Velocity', params: ['LoVel', 'HiVel'] }, { label: 'Transpose', params: ['Transpose'] }, { label: 'Out', params: ['Out'] }],
          note: 'Each zone plays its program on its own channel. Zones that are not in use are left out: Common, Zones.',
        },
        actions: [initAction('setup')], note: 'The unit plays a setup while it is in Setup mode with it selected there.',
        toCommon: TR.setupToCommon, fromCommon: TR.setupFromCommon,
      },
      {
        ...common('keymap'), page: 'Keymap', icon: '▦', params: PAR.keymapParams(), groupInfo: PAR.keymapGroups, sections: [{ key: 'main', label: 'Keymap' }], namesFrom: ['keymap'], mainlib: false,
        actions: [{ label: 'New range', title: 'Splits the key range shown in the middle', run: async (api) => {
          const d = Uint8Array.from(api.data), P2 = PAR.keymapParams(), lo = P2.find((p) => p.key === 'lo'), hi = P2.find((p) => p.key === 'hi');
          const a = lo.get(d), b = hi.get(d);
          if (a === b) { toast('This range is one key: nothing to split.', 'warn'); return; }
          PAR.splitRange(d, Math.floor((a + b) / 2) + 1); apply(api, 'keymap', d);
          toast('Split in the middle. The upper half is a semitone off, or it would still be one range: set it as you want.', 'info', 7000);
        } }, initAction('keymap')],
        note: 'Which sample plays on which keys. One velocity zone and one key range is shown at a time.',
      },
      { ...common('studio'), page: 'Studio', icon: '◫', params: PAR.studioParams(), namesFrom: ['preset', 'studio'], sections: [{ key: 'inputs', label: 'Inputs' }, { key: 'buses', label: 'FX buses' }, { key: 'outputs', label: 'Outputs' }], mainlib: false, actions: [initAction('studio')], note: `Four effects buses and an auxiliary one, and what goes into them.${KINDS.effect ? ' Needs KDFX.' : ''}` },
      { ...common('preset'), page: 'FX Preset', icon: '✶', params: PAR.presetParams(), sections: [{ key: 'main', label: 'FX Preset' }], mainlib: false, actions: [initAction('preset')], note: `One effect with its settings, for a studio's buses.${KINDS.effect ? ' Needs KDFX.' : ''}` },
      ...(!KINDS.effect ? [] : [small('effect', '✶', 'Effect', { params: PAR.effectObjectParams(Object.fromEntries(Object.entries(D.EFFECTS || {}).map(([t, x]) => [t, hexBytes(x)]))), extra: { note: 'For units without KDFX: one that has it refuses these.' } })]),
      small('qa', '☰', 'Quick Access', { extra: { namesFrom: ['program', 'setup'], note: 'Ten programs or setups on the number keys of Quick Access mode.' } }),
      small('intonation', '♯', 'Intonation', { extra: { note: 'How far each note is from equal temperament, in cents.' } }), small('velocity', '↗', 'Velocity Map'), small('pressure', '↗', 'Pressure Map'),
      {
        ...common('master'), page: 'Master and MIDI', icon: '⚙', params: PAR.masterParams(), namesFrom: ['program', 'setup', 'effect', 'velocity', 'pressure', 'intonation'], mainlib: false,
        sections: [{ key: 'master', label: 'Master' }, { key: 'midi', label: 'MIDI' }, { key: 'fx', label: 'Effects' }, ...range(1, 16).map((n) => ({ key: `c${n}`, label: `Channel ${n}` }))],
        fetch: async (api) => { const { d } = await readFrom(api, T.MASTER, MASTER_ID); setLive('master', MASTER_ID, d); return d; },
        multi: { page: 'Channels', label: 'Channels', count: 16, section: (n) => `c${n + 1}`, partLabel: (n) => `Channel ${n + 1}`, columns: [{ label: 'Enable', params: ['Enable'], role: 'on' }, { label: 'Program', params: ['Program'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Out', params: ['OutPair', 'OutGain'] }, { label: 'Locks', params: ['Program Lock', 'Volume Lock', 'Pan Lock'] }], note: 'What the unit plays on each MIDI channel.' },
        note: 'Changed in the unit at once. A changed SysEx ID also has to be set here.',
      },
    ],
  };
  return def;
}
