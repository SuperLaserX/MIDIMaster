// 1010music nanobox Lemondrop, Fireball and Razzmatazz: what their three editors have in common: the card, preset and settings files, the Live
// page and the pages of the def. Over MIDI the units take notes, controllers, program changes and clock and throw SysEx away: presets are files
// in the top folder of the card. docs/devices/1010music-nanobox.md.
import { h, clear, downloadBlob, pickFiles, safeFileName, shortNote, toast } from '../../core/ui/dom.js';
import * as C from './1010music-card.js';
import { sendOut } from '../generic/objects.js';

/** o: { F (nanoFormat), P (nanoParams), id, unit, ext, settings (file name), preset: { params, layout, sections, ... } (more of the preset object), demo: { presets: { name: image }, waves }, coverage, notes, live, pages, actions, category } */
export function nanoDef(o) {
  const { F, P, id, unit, ext } = o, base = (n) => String(n ?? '').replace(new RegExp(`\\${ext}$`, 'i'), '');
  const files = (d) => F.slots.map((s) => F.fileOf(d, s)).filter(Boolean);
  const cardOpts = {
    unit, id: `${id}-card`.slice(0, 32), key: 'preset', page: 'Preset', single: { ext, settings: o.settings }, codec: { read: F.readPreset, write: F.writePreset, nameOf: F.presetName, setName: F.setPresetName, files },
    program: (g, i) => { if (g.connected) sendOut(g, Uint8Array.from([0xc0 | (g.channel ?? 0), i])); },
    programNote: `Sends this program change. The ${unit} counts the presets of its card by name, the first is 1; MIDI ProgChg must be on`,
  };
  const syncWaves = (g) => { const c = C.cardOf(g); P.setWaves(c ? C.wavesFor(c) : []); };
  const demoCard = () => { const d = o.demo(); return C.memoryCard(Object.fromEntries(d.presets.map((x) => [F.presetName(x), F.writePreset(x)])), d.waves, F.writeSettings(F.newSettings()), 'Demo card', cardOpts.single); };
  /** Demo mode opens its card by itself; the WAV lists follow it on every page. */
  function ready(g) { if (g.demo && !C.cardOf(g)) C.setCard(g, demoCard()); g.nanoWaves ??= g.on?.('1010-card', () => syncWaves(g)) ?? true; syncWaves(g); }

  async function openFile(api) {
    const [f] = await (api.pickFiles ?? pickFiles)(ext, false) ?? []; if (!f) return;
    const c = C.cardOf(api.g); if (c) c.open = null;
    api.g.setObjectData('preset', F.readPreset(new Uint8Array(await f.arrayBuffer()), base(f.name) || 'New Preset')); syncWaves(api.g);
  }
  const saveFile = (api) => (api.download ?? downloadBlob)(F.writePreset(api.data), `${safeFileName(F.presetName(api.data)) || 'preset'}${ext}`);
  async function saveCard(api) {
    if (!C.cardOf(api.g)) { await C.chooseCard(api.g, cardOpts); if (!C.cardOf(api.g)) return; }
    const r = await C.savePreset(api.g, Uint8Array.from(api.data), { ...cardOpts, form: api.form, confirm: api.confirm }); if (!r) return;
    syncWaves(api.g); api.g.setObjectData('preset', api.g.objectData.preset);
    if (r.missing.length) api.toast(`${r.name} is saved, but these WAV files are not on the card: ${r.missing.slice(0, 5).join(', ')}${r.missing.length > 5 ? ` and ${r.missing.length - 5} more` : ''}.`, 'warn', 9000);
    else api.toast(`${r.name} is written and read back the same. Load it again on the ${unit}.`, 'good', 6000);
  }
  async function settingsCard(g) { const c = C.cardOf(g) ?? await C.chooseCard(g, cardOpts); if (c) syncWaves(g); return c; }
  async function readUnit(api) { const c = await settingsCard(api.g); if (!c) return; const b = await c.readSettings(); if (!b) throw new Error(`No ${o.settings} on this card. The ${unit} writes it when you change a setting.`); api.g.setObjectData('settings', F.readSettings(b)); api.toast(`Read from ${o.settings}.`, 'good', 2500); }
  async function saveUnit(api) {
    const c = await settingsCard(api.g); if (!c) return;
    if (!(await api.confirm('Save the settings', `Replace the settings in ${o.settings} on the card?`, 'Replace'))) return;
    const bytes = F.writeSettings(api.data, await c.readSettings()); await c.writeSettings(bytes);
    const back = await c.readSettings(); if (!back || back.length !== bytes.length || !back.every((x, i) => x === bytes[i])) throw new Error('The settings read back from the card are not those written.');
    api.toast(`The settings are written and read back the same. Start the ${unit} with this card to use them.`, 'good', 5000);
  }

  // ---- Live: what the preset and the settings open in the editor listen to
  function liveView(root, g) {
    const body = h('div'), values = (g.nanoLive ??= {});
    root.append(h('div.obj-top', h('h1', 'Live'), shortNote(`Plays the preset loaded on the ${unit}. The names are those of the preset open here: load the same one on the ${unit}.`)), body);
    const send = (b) => { if (!g.connected) return toast(`Connect the ${unit} first.`, 'warn'); sendOut(g, Uint8Array.from(b)); };
    const slider = (key, label, title, bytes) => { const out = h('span.mono', String(values[key] ?? 0)); return h('tr', h('td', { title }, label), h('td', h('input', { type: 'range', min: 0, max: 127, value: values[key] ?? 0, 'aria-label': label, oninput: (e) => { values[key] = Number(e.target.value); out.textContent = e.target.value; send(bytes(values[key])); } }), ' ', out)); };
    function render() { clear(body); const d = g.objectData.preset ?? F.newPreset(), s = g.objectData.settings ?? F.newSettings(); body.append(...o.live({ d, s, g, h, send, slider, ch: g.channel ?? 0 })); }
    const off = g.on('object', render); render(); return { destroy() { off?.(); } };
  }
  function simulate() {
    const st = { program: 0, notes: [], cc: {} };
    return { state: st, handle(b) { const s = b[0] & 0xf0; if (s === 0xc0) st.program = b[1]; if (s === 0x90 && b[2]) st.notes.push(b[1]); if (s === 0xb0) st.cc[b[1]] = b[2]; return []; } };
  }
  const read = (e, name) => F.readPreset(Uint8Array.from(e), base(name) || 'New Preset');
  return {
    coverage: o.coverage,
    // no def.sysex: the unit has no SysEx and does not answer the identity request
    deviceId: false, sds: false, identity: false,
    unitSetup: [
      { name: 'MIDI In', value: 'the channel of this connection, or Omni', need: 'playing and controllers from here.', more: 'Omni is the start value. On the settings page of the unit.' },
      { name: 'MIDI ProgChg', value: 'On', need: 'selecting presets from the editor.', more: 'It is Off at first.' },
    ],
    describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false, libraryItems: () => [], simulate,
    pages: [
      { key: `${id}-card`, label: 'Card', icon: '▤', view: (root, g) => { ready(g); return C.cardPage(root, g, cardOpts); } },
      ...(o.pages ?? []).map((p) => ({ ...p, view: (root, g) => { ready(g); return p.view(root, g); } })),
      { key: `${id}-live`, label: 'Live', icon: '♪', view: (root, g) => { ready(g); return liveView(root, g); } },
    ],
    files: [{
      kind: `${id}-preset`, label: `${unit} preset`, accept: ext, ext,
      identify: (bytes, name) => (F.isPresetFile(bytes) ? { name: base(name ?? `${unit} preset`), notes: `A ${ext} file of the ${unit}'s card, without its WAV files` } : null),
      patches: (bytes, e) => { const d = read(bytes, e?.name ?? `${unit} preset`); return [{ object: 'preset', name: F.presetName(d), data: d }]; },
      actions: [{ label: 'Open', title: 'On the Preset page', run: async (api, e) => { api.g.setObjectData('preset', read(e.bytes, e.name)); api.toast('The preset is on the Preset page.', 'good', 2500); } }],
    }],
    objects: [{
      key: 'preset', page: 'Preset', icon: '▦', label: 'Preset', init: () => F.newPreset(), notLive: true, cols: 3,
      name: F.presetName, setName: F.setPresetName,
      note: `A preset is a ${ext} file in the top folder of the SD card: changes are heard after it is saved there and loaded again on the ${unit}.`,
      ...o.preset,
      nameField: [{ length: 40, allow: C.NAME_CHARS, help: 'The name of the file on the card: up to 40 letters, digits and signs, without " * / : < > ? \\ |', get: F.presetName, set: (d, t) => { F.setPresetName(d, t); return d; } }, ...(o.names ?? [])],
      actions: [
        { label: 'Save to card', title: 'As a new preset or in place of one, read back to check', run: saveCard },
        { label: 'Open preset file', title: `A single ${ext} file`, run: openFile },
        { label: 'Save as file', title: `A ${ext} file on this computer, without its WAV files`, run: saveFile },
      ],
    }, {
      key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: F.newSettings().length, init: F.newSettings, notLive: true, mainlib: false,
      params: P.settingParams(), layout: P.settingLayout, cols: 3,
      note: `The ${unit} keeps its settings in ${o.settings} on the card, and writes the file itself when you change one there.`,
      actions: [{ label: 'Read from card', title: o.settings, run: readUnit }, { label: 'Save to card', title: `Into ${o.settings}, read back to check`, run: saveUnit }],
    }],
    midiNotes: [`Presets: ${ext} files in the top folder of its SD card.`, ...o.notes],
    _parts: { cardOpts, demoCard, syncWaves, saveCard, saveFile, openFile, readUnit, saveUnit },
  };
}
