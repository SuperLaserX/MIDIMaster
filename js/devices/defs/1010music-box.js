// 1010music blackbox and nanobox Tangerine: the editor of a unit that keeps each preset as preset.xml in its own folder on the card. Over MIDI
// these units take notes, controllers, bend, program changes and clock, and throw SysEx away: presets are files on the card only
// (1010music-card.js). docs/devices/1010music-blackbox.md, 1010music-nanobox.md.
import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import * as C from './1010music-card.js';
import { sendOut } from '../generic/objects.js';

/** F: boxFormat, P: boxParams, T: boxTranslate, S: boxSeq. O: { id, settings (name of the unit's settings file), programNote, coverage, unitSetup,
 *  midiNotes, sections, names (more name fields), kitColumns, multiColumns, multiNote, demo: { waves(), presets() } }.
 *  -> { def, demoCard, evenSlices, test }. */
export function boxDef(F, P, T, S, O) {
  const { unit } = F.M, { sequencesView, liveView, fromPattern, toPattern } = S;
  const demoCard = () => C.memoryCard(Object.fromEntries(O.demo.presets().map((d) => [F.presetName(d), F.writePreset(d)])), O.demo.waves(), F.writeSettings(F.newSettings()));
  const PARAMS = P.presetParams(), BY = new Map(PARAMS.map((p) => [p.key, p]));
  const codec = {
    read: F.readPreset, write: F.writePreset, nameOf: F.presetName, setName: F.setPresetName,
    files: (d) => [...Array.from({ length: F.PADS }, (_, p) => F.fileOf(d, p)), ...Array.from({ length: F.ZONES }, (_, i) => (F.zoneOn(d, i) ? F.zoneFile(d, i) : ''))].filter(Boolean),
  };
  const NAME = { length: 40, allow: C.NAME_CHARS };
  /** The WAV lists follow the card and the preset folder that is open. */
  const syncWaves = (g) => { const c = C.cardOf(g); P.setWaves(c ? C.wavesFor(c, c.open ?? null) : []); };
  const cardOpts = {
    unit, id: `${O.id}-card`.slice(0, 32), codec, key: 'preset', page: 'Preset', settings: O.settings,
    program: (g, i) => { if (g.connected) sendOut(g, Uint8Array.from([0xc0 | (g.channel ?? 0), i])); },
    programNote: O.programNote,
  };

  async function openFile(api) {
    const [f] = await (api.pickFiles ?? pickFiles)('.xml', false) ?? []; if (!f) return;
    const c = C.cardOf(api.g); if (c) c.open = null;
    api.g.setObjectData('preset', F.readPreset(new Uint8Array(await f.arrayBuffer()), /^preset\.xml$/i.test(f.name ?? '') ? 'New Preset' : (f.name ?? 'New Preset').replace(/\.xml$/i, ''))); syncWaves(api.g);
  }
  const saveFile = (api) => (api.download ?? downloadBlob)(F.writePreset(api.data), `${safeFileName(F.presetName(api.data)) || 'preset'}.xml`);
  async function saveCard(api) {
    if (!C.cardOf(api.g)) { await C.chooseCard(api.g, cardOpts); if (!C.cardOf(api.g)) return; }
    const r = await C.savePreset(api.g, Uint8Array.from(api.data), { ...cardOpts, form: api.form, confirm: api.confirm }); if (!r) return;
    syncWaves(api.g); api.g.setObjectData('preset', api.g.objectData.preset);
    if (r.missing.length) api.toast(`${r.name} is saved, but these WAV files are not on the card: ${r.missing.slice(0, 5).join(', ')}${r.missing.length > 5 ? ` and ${r.missing.length - 5} more` : ''}. Copy them into its folder.`, 'warn', 9000);
    else api.toast(`${r.name} is written and read back the same${r.copied ? `, with ${r.copied} WAV files` : ''}. Load it again on the ${unit}.`, 'good', 6000);
  }
  const edit = (fn) => async (api) => { const d = Uint8Array.from(api.data); if (fn(d, api) === false) return; api.g.setObjectData('preset', d); };
  /** Slices of equal length over the whole sample. */
  function evenSlices(d, n) { const p = P.padOf(d), from = F.get(d, 'pad', p, 'samstart'), long = F.get(d, 'pad', p, 'samlen'); if (long <= 0) return false; F.setSlices(d, p, Array.from({ length: n }, (_, i) => from + Math.floor(long * i / n))); return true; }
  async function sliceEven(api) {
    if (F.get(api.data, 'pad', P.padOf(api.data), 'cellmode') !== 2) return api.toast('Set the pad\'s mode to Slicer first.', 'warn');
    const r = await api.form('Slices of equal length', [{ key: 'n', label: 'Slices', type: 'select', value: '16', options: [2, 4, 8, 16, 32, 64, 128].map((n) => ({ value: String(n), label: String(n) })) }], 'Slice'); if (!r) return;
    const d = Uint8Array.from(api.data); if (!evenSlices(d, Number(r.n))) return api.toast('The length of this sample is not known: open the card and choose the file again.', 'warn', 5000);
    api.g.setObjectData('preset', d);
  }

  // ---------------------------------------------------------------- the settings file
  async function settingsCard(g) { const c = C.cardOf(g) ?? await C.chooseCard(g, cardOpts); if (c) syncWaves(g); return c; }
  async function readUnit(api) { const c = await settingsCard(api.g); if (!c) return; const b = await c.readSettings(); if (!b) throw new Error(`No ${O.settings} on this card. The ${unit} writes it when you change a setting.`); api.g.setObjectData('settings', F.readSettings(b)); api.toast(`Read from ${O.settings}.`, 'good', 2500); }
  async function saveUnit(api) {
    const c = await settingsCard(api.g); if (!c) return;
    if (!(await api.confirm('Save the settings', `Replace the settings in ${O.settings} on the card?`, 'Replace'))) return;
    const from = await c.readSettings(), bytes = F.writeSettings(api.data, from); await c.writeSettings(bytes);
    const back = await c.readSettings(); if (!back || back.length !== bytes.length || !back.every((x, i) => x === bytes[i])) throw new Error('The settings read back from the card are not those written.');
    api.toast(`The settings are written and read back the same. Start the ${unit} with this card to use them.`, 'good', 5000);
  }

  // ---------------------------------------------------------------- the table of all pads, and MIDI channels
  const kitGrid = {
    label: 'Pads', section: 'pads', keepOrder: true, octave: -1,
    maps: (d) => {
      const tables = [];
      for (let p = 0; p < F.PADS; p++) { const note = T.padNote(d, p); let t = tables.find((x) => !x.some((y) => y.note === note)); if (!t) tables.push(t = []); t.push({ note, label: `Pad ${p + 1}`, p }); }
      return tables.map((t, i) => ({ key: t.map((x) => `${x.note}:${x.p}`).join(' '), label: i ? 'Same notes' : 'Pads', title: i ? 'Pads that share their note with a pad of the first table' : 'The pads by the notes that play them', kit: { label: '', notes: t.map(({ note, label }) => ({ note, label })) } }));
    },
    columns: O.kitColumns.map(([key, label, help]) => ({ key, label, help })),
    param: (key, col, note) => { const x = String(key).split(' ').find((y) => y.startsWith(`${note}:`)); return x ? BY.get(`p${x.split(':')[1]}.${col}`) ?? null : null; },
    channel: (_k, g) => g?.channel ?? 0,
    playTitle: `Play a pad of the preset loaded on the ${unit}`,
    note: 'Every setting of a pad is on the Pad tab.',
  };
  const multi = {
    page: 'MIDI channels', label: 'Pads', count: F.PADS, section: (i) => `pad${i}`, partLabel: (i) => `Pad ${i + 1}`,
    columns: O.multiColumns,
    channels: Array.from({ length: 16 }, (_, c) => [c + 1, `Ch ${c + 1}`]),
    on: (i, d) => F.fileOf(d, i) !== '',
    note: O.multiNote,
  };

  function simulate() {
    const st = { program: 0, notes: [], cc: {} };
    return { state: st, handle(b) { const s = b[0] & 0xf0; if (s === 0xc0) st.program = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); if (s === 0xb0) st.cc[b[1]] = b[2]; return []; } };
  }
  /** Demo mode opens its card by itself; the WAV lists follow it on every page. */
  function ready(g) { if (g.demo && !C.cardOf(g)) C.setCard(g, demoCard()); if (!g.boxWaves) { g.boxWaves = true; g.on?.('1010-card', () => syncWaves(g)); } syncWaves(g); }

  const def = {
    coverage: O.coverage,
    // no def.sysex: the unit has no SysEx and does not answer the identity request
    deviceId: false,
    sds: false, // WAV files on the card, no Sample Dump
    identity: false,
    unitSetup: O.unitSetup,
    describe: () => null,
    recognise: () => false,
    isOwn: () => false,
    isRequest: () => false,
    simulate,
    libraryItems: () => [],
    pages: [
      { key: `${O.id}-card`, label: 'Card', icon: '▤', view: (root, g) => { ready(g); return C.cardPage(root, g, cardOpts); } },
      { key: `${O.id}-seq`, label: 'Sequences', icon: '▦', view: (root, g) => { ready(g); return sequencesView(root, g); } },
      { key: `${O.id}-live`, label: 'Live', icon: '♪', view: (root, g) => { ready(g); return liveView(root, g); } },
    ],
    files: [{
      kind: `${O.id}-preset`, label: `${unit} preset`, accept: '.xml', ext: '.xml',
      identify: (bytes, name) => (F.isPresetFile(bytes) ? { name: String(name ?? `${unit} preset`).replace(/\.xml$/i, ''), notes: `A preset.xml of the ${unit}'s card, without its WAV files` } : null),
      patches: (bytes, e) => { const d = F.readPreset(bytes, String(e?.name ?? `${unit} preset`).replace(/\.xml$/i, '')); return [{ object: 'preset', name: F.presetName(d), data: d }]; },
      actions: [{ label: 'Open', title: 'On the Preset page', run: async (api, e) => { api.g.setObjectData('preset', F.readPreset(Uint8Array.from(e.bytes), String(e.name ?? 'New Preset').replace(/\.xml$/i, ''))); api.toast('The preset is on the Preset page.', 'good', 2500); } }],
    }],
    objects: [{
      key: 'preset', page: 'Preset', icon: '▦', label: 'Preset', init: () => F.newPreset(), notLive: true,
      params: PARAMS, cols: 3,
      sections: O.sections,
      layout: P.presetLayout, kit: kitGrid, multi,
      name: F.presetName, setName: F.setPresetName,
      nameField: [
        { ...NAME, help: 'The name of the preset\'s folder on the card: up to 40 letters, digits and signs, without " * / : < > ? \\ |', get: F.presetName, set: (d, t) => { F.setPresetName(d, t); return d; } },
        ...(O.names ?? []),
      ],
      category: () => 'drums', patchKinds: ['rhythm'],
      toCommon: T.presetToCommon, fromCommon: T.presetFromCommon,
      note: `A preset is a folder on the SD card: changes are heard after it is saved there and loaded again on the ${unit}.`,
      actions: [
        { label: 'Save to card', title: 'As a new preset or in place of one, read back to check', run: saveCard },
        { label: 'Open preset file', title: 'A single preset.xml', run: openFile },
        { label: 'Save as file', title: 'A preset.xml on this computer, without its WAV files', run: saveFile },
        { label: 'Slice evenly', title: 'Slices of equal length for the pad shown (Slicer mode)', run: sliceEven },
        { label: 'Add zone', title: 'One more WAV file with its own notes and velocities for the pad shown (Multisample)', run: edit((d, api) => { const p = P.padOf(d); if (!F.fileOf(d, p)) { api.toast('Give the pad a WAV file first.', 'warn'); return false; } if (!P.addZone(d, p)) { api.toast(`A preset holds ${F.ZONES} zones.`, 'warn'); return false; } return true; }) },
        { label: 'Remove zone', title: 'The zone shown under Multisample; with the last one the pad plays its own file again', run: edit((d) => { if (P.zoneNow(d) < 0) return false; P.removeZone(d); return true; }) },
      ],
    }, {
      key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: F.newSettings().length, init: F.newSettings, notLive: true, mainlib: false,
      params: P.settingParams(), layout: P.settingLayout, cols: 3,
      note: `The ${unit} keeps its settings in ${O.settings} on the card, and writes the file itself when you change one there.`,
      actions: [
        { label: 'Read from card', title: O.settings, run: readUnit },
        { label: 'Save to card', title: `Into ${O.settings}, read back to check`, run: saveUnit },
      ],
    }],
    midiNotes: O.midiNotes,
  };
  return { def, demoCard, evenSlices, test: { PARAMS, saveCard, saveFile, openFile, sliceEven, readUnit, saveUnit, cardOpts, kitGrid, syncWaves, toPattern, fromPattern } };
}
