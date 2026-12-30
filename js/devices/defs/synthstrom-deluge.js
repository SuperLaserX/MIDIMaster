// Synthstrom Deluge with the community firmware c1.3.0: its synths, kits and songs (XML files of the SD card, in a card reader or in the unit over
// USB / MIDI) and its live controllers (MIDI-Follow). No setting of a sound goes over SysEx. Checked with the unit's own program
// (tests/synthstrom-deluge-emu.test.js); evidence: docs/devices/synthstrom-deluge.md.
import { h, clear, downloadBlob, pickFiles, safeFileName, shortNote, toast } from '../../core/ui/dom.js';
import { samplesPage } from '../../core/sample/page.js';
import { wavBytes } from '../../core/sample/file.js';
import { sysexMessages } from '../../core/midi/smf.js';
import { parseBulk } from './yamaha-dx-sysex.js';
import { bankVoices, voiceName } from './yamaha-dx-voice.js';
import * as D from './synthstrom-deluge-data.js';
import * as F from './synthstrom-deluge-files.js';
import * as P from './synthstrom-deluge-params.js';
import * as C from './synthstrom-deluge-card.js';
import * as Q from './synthstrom-deluge-seq.js';
import * as S from './synthstrom-deluge-song.js';
import { arrangerView } from './synthstrom-deluge-arranger.js';
import { synthToCommon, synthFromCommon, kitToCommon, kitFromCommon } from './synthstrom-deluge-translate.js';

const ID = 'synthstrom-deluge', KINDS = ['synth', 'kit', 'song'], PAGE = { synth: 'Synth', kit: 'Kit', song: 'Song' }, range = (n) => Array.from({ length: n }, (_, i) => i);
const chan = (ctx) => (ctx?.channel ?? 0) & 15;

// ---------------------------------------------------------------- new files
/** A song without clips, as the unit's own starting song has its settings. */
function newSong(name = 'New Song') {
  const c = (n) => `<${n} />`;
  return F.newSong(`<?xml version="1.0" encoding="UTF-8"?>\n<song firmwareVersion="c1.3.0" earliestCompatibleFirmware="4.1.0-alpha" timePerTimerTick="459" timerTickFraction="1610612736" rootNote="0" inputTickMagnitude="1" swingAmount="0" swingInterval="7"><modeNotes>${[0, 2, 4, 5, 7, 9, 11].map((n) => `<modeNote>${n}</modeNote>`).join('')}</modeNotes>${c('reverb')}${c('delay')}${c('sidechain')}${c('audioCompressor')}${c('songParams')}${c('instruments')}${c('sections')}${c('sessionClips')}</song>`, name);
}
const DEMO_WAVES = { 'SAMPLES/DRUMS/Kick 1.WAV': 22050, 'SAMPLES/DRUMS/Snare 1.WAV': 17640, 'SAMPLES/DRUMS/Closed Hat.WAV': 6615, 'SAMPLES/DRUMS/Open Hat.WAV': 26460, 'SAMPLES/Strings C3.WAV': 176400, 'SAMPLES/LOOPS/Texture.WAV': 176400 };
function demoFiles() {
  const lead = F.newSynth('Demo Lead'); F.put(lead, 0, 'osc1type', P.oscNo('analogSaw')); F.put(lead, 0, 'lpffreq', D.VIEW.u.to(28)); F.put(lead, 0, 'lpfres', D.VIEW.u.to(14));
  const bell = F.newSynth('Demo FM Bell'); F.put(bell, 0, 'mode', P.modeNo('fm')); F.put(bell, 0, 'mod1amount', D.VIEW.u.to(18)); F.put(bell, 0, 'mod1trans', 19); F.put(bell, 0, 'env1release', D.VIEW.u.to(30));
  const kit = F.newKit('Demo Kit', ['KICK', 'SNARE', 'HAT', 'OPEN HAT']); Object.keys(DEMO_WAVES).slice(0, 4).forEach((f, i) => { P.setWaves(Object.entries(DEMO_WAVES).map(([path, frames]) => ({ path, frames }))); P.chooseFile(kit, i + 1, 1, 0, f); });
  const tag = (d, name, from, folder) => F.text(d).replace(/^.*\n/, '').replace(new RegExp(`^<${from}`), `<${name} presetName="${F.nameOf(d)}" presetFolder="${folder}"`).replace(new RegExp(`</${from}>\\s*$`), `</${name}>`).replace(/^(<\w+ [^\n]*)\n\tfirmwareVersion="[^"]*"\n\tearliestCompatibleFirmware="[^"]*"/, '$1');
  const params = (d, to) => /<defaultParams[\s\S]*?<\/defaultParams>/.exec(F.text(d))[0].replace(/defaultParams/g, to);
  let song = F.read(new TextEncoder().encode(F.text(newSong()).replace(/<instruments \/>/, `<instruments>${tag(lead, 'sound', 'sound', 'SYNTHS')}${tag(kit, 'kit', 'kit', 'KITS')}</instruments>`)
    .replace(/<sessionClips \/>/, `<sessionClips><instrumentClip clipName="Beat" inKeyMode="1" instrumentPresetName="Demo Kit" instrumentPresetFolder="KITS" isPlaying="1" length="192" section="0">${params(kit, 'kitParams')}<noteRows>${range(4).map((i) => `<noteRow drumIndex="${i}" />`).join('')}</noteRows></instrumentClip><instrumentClip clipName="Line" inKeyMode="1" instrumentPresetName="Demo Lead" instrumentPresetFolder="SYNTHS" isPlaying="1" length="384" section="0">${params(lead, 'soundParams')}<noteRows /></instrumentClip></sessionClips>`)), 'Demo Song');
  const note = (tick, n, vel, gate, more = {}) => ({ part: 'x', tick, note: n, vel, gate, ...more });
  let p = Q.toPattern(song, 0); p.events = [0, 96].map((t) => note(t, 36, 110, 12)).concat([48, 144].map((t) => note(t, 37, 100, 12)), range(8).map((i) => note(i * 24, 38, i % 2 ? 60 : 90, 6)), [note(180, 39, 80, 12, { prob: 10 })]); song = Q.fromPattern(song, 0, p);
  p = Q.toPattern(song, 1); p.events = [60, 63, 67, 70, 67, 63, 65, 58].map((n, i) => note(i * 48, n, 90, 36)); song = Q.fromPattern(song, 1, p);
  const u = D.VIEW.u.to; song = S.setLane(song, 1, '', 'lpfFrequency', { now: u(15), points: [{ at: 0, value: u(15), ramp: false }, { at: 288, value: u(40), ramp: true }] }); song = S.setLane(song, 0, 'd2', 'pan', { now: 0, points: [0, 48, 96, 144].map((at, i) => ({ at, value: D.VIEW.p.to(i % 2 ? 12 : -12), ramp: false })) });
  song = S.newAudio(song, { file: 'SAMPLES/LOOPS/Texture.WAV', length: 384, frames: 176400 });
  for (const [clip, at, len] of [[0, 0, 1536], [1, 384, 1152], [2, 768, 768]]) { const k = S.tracks(song).findIndex((x) => S.clipsOf(song, x.index).includes(clip)); song = S.addPlace(song, k, clip, at, len); }
  return { 'SYNTHS/Demo Lead.XML': F.bytes(lead), 'SYNTHS/BELLS/Demo FM Bell.XML': F.bytes(bell), 'KITS/Demo Kit.XML': F.bytes(kit), 'SONGS/Demo Song.XML': F.bytes(song) };
}

// ---------------------------------------------------------------- the card in the editor
const cards = new WeakMap();
const cardOf = (g) => cards.get(g) ?? null;
const syncWaves = (g) => P.setWaves(cardOf(g)?.waves ?? []);
function setCard(g, card) { card.open ??= {}; cards.set(g, card); syncWaves(g); g.emit?.('deluge-card'); return card; }
async function ready(g) { if (g.demo && !cardOf(g)) setCard(g, await C.index(C.memoryCard(demoFiles(), DEMO_WAVES))); else syncWaves(g); }
const busy = async (g, text, fn) => { g.setBusy?.(1, text); try { return await fn((t) => g.setBusy?.(1, `${text}: ${t}`)); } finally { g.setBusy?.(0); } };
async function chooseFolder(g) {
  if (!window.showDirectoryPicker) throw new Error('This browser cannot open folders: use Chrome, Edge or the desktop app, or open single files.');
  let root; try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'deluge-card' }); } catch (err) { if (err?.name === 'AbortError') return null; throw err; }
  const card = C.folderCard(root); await busy(g, 'Reading the card', (say) => C.index(card, { onProgress: say }));
  if (!KINDS.some((k) => card.list[k].length) && !(await card.dir('')).some((x) => x.dir && Object.values(C.FOLDERS).includes(x.name.toUpperCase()))) throw new Error('No SYNTHS, KITS or SONGS folder in there. Select the Deluge\'s SD card itself, or a copy of it.');
  return setCard(g, card);
}
/** The card in the unit: every request waits for its answer. */
const askUnit = (g) => async (bytes, match) => { const r = await g.client.request(bytes, { match: (_m, raw) => match(raw), timeout: 3000 }); return r.raw ?? r; };
async function openUnit(g) {
  const card = C.unitCard(askUnit(g));
  try { await busy(g, 'Reading the card in the Deluge', (say) => C.index(card, { onProgress: say })); } catch (err) { if (err?.cancelled || !/time|answer|reply/i.test(String(err?.message))) throw err; throw new Error('The Deluge did not answer. Its community firmware 1.3 or later reads and writes card files over USB and MIDI.'); }
  return setCard(g, card);
}
async function openPath(g, kind, path) {
  const card = cardOf(g), d = await busy(g, 'Opening', () => card.read(path)).then((b) => F.read(b, C.split(path).name));
  if (F.kindOf(d) !== kind) throw new Error(`${path} holds a ${F.kindOf(d)}, not a ${kind}.`);
  card.open[kind] = path; g.setObjectData(kind, d); return d;
}
const missingWaves = (card, d) => { if (!card.wavesKnown) return []; const there = new Set(card.waves.map((w) => w.path.toLowerCase())); return F.files(d).filter((f) => !there.has(f.toLowerCase())); };
/** kind of an object page: its Save to card. */
async function saveCard(api, kind) {
  const g = api.g, card = cardOf(g) ?? await chooseFolder(g); if (!card) return;
  const d = Uint8Array.from(api.data), folder = card.open[kind] ? C.split(card.open[kind]).folder : C.FOLDERS[kind];
  const r = await api.form(`Save the ${kind}${card.unit ? ' to the card in the Deluge' : ' to the card'}`, [{ key: 'name', label: 'Name', type: 'text', value: F.nameOf(d) }, { key: 'folder', label: 'Folder', type: 'select', value: folder, options: C.foldersOf(card, kind).map((f) => ({ value: f, label: f })) }], 'Save'); if (!r) return;
  const name = C.cleanName(r.name); if (!name) throw new Error(`A ${kind} needs a name.`);
  const old = card.list[kind].find((p) => p.toLowerCase() === `${r.folder}/${name}.XML`.toLowerCase());
  if (old && !(await api.confirm(`Replace the ${kind}`, `${old} is already on the card. Replace it?`, 'Replace'))) return;
  const out = await busy(g, 'Saving', (say) => { if (card.unit) card.onProgress = (_p, a, n) => say(`${Math.round(a / n * 100)}%`); return C.save(card, kind, r.folder, name, F.bytes(d)); });
  card.open[kind] = out.path; F.setName(d, name); g.setObjectData(kind, d); g.emit?.('deluge-card');
  const lost = missingWaves(card, d);
  if (lost.length) api.toast(`${out.path} is saved, but these WAV files are not on the card: ${lost.slice(0, 4).join(', ')}${lost.length > 4 ? ` and ${lost.length - 4} more` : ''}.`, 'warn', 9000);
  else api.toast(`${out.path} is written and read back the same. Load it on the Deluge.`, 'good', 6000);
}
async function openFile(api, kind) {
  const [f] = await (api.pickFiles ?? pickFiles)('.xml,.XML', false) ?? []; if (!f) return;
  const d = F.read(new Uint8Array(await f.arrayBuffer()), String(f.name ?? '').replace(/\.xml$/i, '')), got = F.kindOf(d), card = cardOf(api.g); if (card) card.open[got] = null;
  api.g.setObjectData(got, d); if (got !== kind) api.toast(`This is a ${got}: it is on the ${PAGE[got]} page.`, 'good', 4000);
}
const saveFile = (api) => (api.download ?? downloadBlob)(F.bytes(api.data), `${safeFileName(F.nameOf(api.data)) || 'deluge'}.XML`);
const fileActions = (kind) => [
  { label: 'Save to card', title: `Into ${C.FOLDERS[kind]} of the open card, read back to check`, run: (api) => saveCard(api, kind) },
  { label: 'Open file', title: `A ${kind} file (.XML) of the Deluge`, run: (api) => openFile(api, kind) },
  { label: 'Save as file', title: 'An .XML file on this computer, without its WAV files', run: saveFile },
];

function cardPage(root, g) {
  const st = (g.delugeCard ??= { kind: 'synth', q: '', scroll: 0 }), top = h('div.obj-top.groove-top'), body = h('div'); root.append(top, body); let gone = false;
  const guard = (what, fn) => async () => { try { await fn(); } catch (err) { if (!err?.cancelled) g.error(err, what); } if (!gone) render(); };
  const rows = h('tbody');
  function list() {
    const c = cardOf(g); clear(rows); const q = st.q.toLowerCase(), all = c.list[st.kind].filter((p) => p.toLowerCase().includes(q));
    rows.append(...all.slice(0, 500).map((p) => { const x = C.split(p); return h('tr', h('td', { style: 'width: 8em' }, h('button.btn.small', { onclick: guard('Open', async () => { await openPath(g, st.kind, p); toast(`${x.name} is on the ${PAGE[st.kind]} page.`, 'good', 2500); }) }, p === c.open[st.kind] ? 'Open again' : 'Open')), h('td', x.name), h('td.muted', x.folder)); }), ...(all.length > 500 ? [h('tr', h('td', { colspan: 3 }, `${all.length - 500} more: type a part of the name above.`))] : []));
  }
  function render() {
    const c = cardOf(g); clear(top); clear(body);
    top.append(h('h1', 'Card'),
      h(`button.btn.small${c ? '' : '.primary'}`, { title: 'The SD card in a card reader, or a copy of it on this computer', onclick: guard('Open the card', () => chooseFolder(g)) }, 'Open a card folder...'),
      h('button.btn.small', { title: 'The card stays in the Deluge: files go over USB or MIDI. Community firmware 1.3 or later', onclick: guard('Card in the Deluge', () => (g.connected || g.demo ? openUnit(g) : toast('Connect the Deluge first.', 'warn'))) }, 'Card in the Deluge'),
      ...(c?.unit && !c.wavesKnown ? [h('button.btn.small', { title: 'The names of its WAV files, for the lists of the Synth and Kit pages. This can take minutes', onclick: guard('WAV files', async () => { await busy(g, 'Reading the WAV names', (say) => C.indexWaves(c, say)); syncWaves(g); }) }, 'Read WAV names')] : []),
      h('button.btn.small', { disabled: !c?.before, title: c?.before ? `${c.before.path} as it was before the last Save to card` : 'The file the last Save to card replaced', onclick: guard('Put back', async () => { const p = await busy(g, 'Writing', () => C.putBack(c)); if (p) toast(`${p} is as it was before.`, 'good', 3000); }) }, 'Put back'),
      shortNote('The Deluge keeps synths, kits and songs as files on its SD card. Take the card out, or leave it in and use USB. A saved file is heard when you load it on the Deluge.'));
    if (!c) { body.append(h('div.card.wide', h('div.empty', 'No card open. Single files: Open file on the Synth, Kit or Song page.'))); return; }
    const wrap = h('div.table-wrap.kit-wrap', { onscroll: () => { st.scroll = wrap.scrollTop; } }, h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Name'), h('th', 'Folder'))), rows)); list();
    body.append(h('div.card.wide', h('div.row', h('b', c.label), h('span.muted', c.wavesKnown ? `${c.waves.length} WAV files` : 'WAV names not read')),
      h('div.row', ...KINDS.map((k) => h(`button.btn.small${k === st.kind ? '.primary' : ''}`, { onclick: () => { st.kind = k; st.scroll = 0; render(); } }, `${PAGE[k]}s (${c.list[k].length})`)), h('input', { type: 'search', placeholder: 'Find', value: st.q, 'aria-label': 'Find', oninput: (e) => { st.q = e.target.value; list(); } })), wrap));
    setTimeout(() => { if (st.scroll) wrap.scrollTop = st.scroll; }, 0);
  }
  const off = g.on('deluge-card', render); render(); ready(g).then(() => { if (!gone && !body.childNodes.length) render(); });
  return { destroy() { gone = true; off?.(); } };
}

// ---------------------------------------------------------------- the Synth page
const groupsOf = (params) => [...new Set(params.map((p) => p.group))].map((group) => ({ group }));
const setName = (d, t) => F.setName(d, t);
const nameField = (what, get = F.nameOf, set = setName) => ({ length: 40, allow: C.NAME_CHARS, help: what, get, set: (d, t) => { set(d, t); return d; } });
const block = (g, kind) => (kind === 'kit' ? F.rowShown(g) : 0);
/** Voices of a .syx file, one or a bank of 32. */
export function dxVoices(bytes) { const out = []; for (const m of sysexMessages(bytes)) { const b = parseBulk(m); if (!b?.ok) continue; if (b.format === 0) out.push(Uint8Array.from([...b.data.subarray(0, 155), 63])); if (b.format === 9) out.push(...bankVoices(b.data).map((v) => Uint8Array.from([...v.subarray(0, 155), 63]))); } return out; }
async function loadDx(api, kind) {
  const d = Uint8Array.from(api.data), b = block(d, kind); if (F.blockKind(d, b) !== 0) return api.toast('This row has no sound of its own.', 'warn');
  const [f] = await (api.pickFiles ?? pickFiles)('.syx,.SYX', false) ?? []; if (!f) return;
  const list = dxVoices(new Uint8Array(await f.arrayBuffer())); if (!list.length) throw new Error('No DX7 voice in this file.');
  const r = list.length > 1 ? await api.form('DX7 voice', [{ key: 'n', label: 'Voice', type: 'select', value: '0', options: list.map((v, i) => ({ value: String(i), label: `${i + 1} ${voiceName(v).trim()}` })) }], 'Use') : { n: 0 }; if (!r) return;
  const v = list[Number(r.n)]; F.put(d, b, 'mode', P.modeNo('subtractive')); F.put(d, b, 'osc1type', P.DX); F.dx(d, b).set(v);
  if (!b && /^New Synth$/.test(F.nameOf(d))) F.setName(d, C.cleanName(voiceName(v)) || 'DX Voice'); api.g.setObjectData(kind, d);
}
/** One more or one less file of an oscillator, each for its own notes. */
async function rangeAction(api, kind, add) {
  const d = Uint8Array.from(api.data), b = block(d, kind), kinds = [1, 2].filter((o) => F.blockKind(d, b) === 0 && F.get(d, b, 'mode') !== P.FM && [P.SAMPLE, P.WAVE].includes(F.get(d, b, `osc${o}type`)) && (add || F.ranges(d, b, o) > 1));
  if (!kinds.length) return api.toast(add ? 'Set an oscillator to Sample or Wavetable first.' : 'No oscillator has more than one file.', 'warn');
  const r = kinds.length > 1 ? await api.form(add ? 'Add a file' : 'Remove a file', [{ key: 'o', label: 'Oscillator', type: 'select', value: '1', options: kinds.map((o) => ({ value: String(o), label: String(o) })) }], add ? 'Add' : 'Remove') : { o: kinds[0] }; if (!r) return;
  const o = Number(r.o), i = F.rangeShown(d, b, o); if (add && F.ranges(d, b, o) >= 128) return api.toast('One file for each note is the most.', 'warn');
  const n = F.editRanges(d, b, o, (l) => {
    if (!add) { l.splice(i, 1); if (l.length) l.at(-1).top = F.NONE; return l; }
    const low = i ? l[i - 1].top + 1 : 0, high = i === l.length - 1 ? 127 : l[i].top; if (high <= low) return l;
    const cut = i === l.length - 1 ? Math.max(low, Math.min(126, i ? low + 11 : 59)) : (low + high) >> 1, x = { top: l[i].top, trans: 0, cents: 0, start: 0, end: F.OPEN, loopStart: 0, loopEnd: 0, file: '' }; l[i].top = cut; l.splice(i + 1, 0, x); return l;
  });
  n[5 + o] = add ? Math.min(i + 1, F.ranges(n, b, o) - 1) : Math.min(i, F.ranges(n, b, o) - 1); api.g.setObjectData(kind, n);
}
const soundActions = (kind) => [
  { label: 'Load DX7 voice', title: 'From a .syx file: oscillator 1 becomes a DX7 with this voice', run: (api) => loadDx(api, kind) },
  { label: 'Add file range', title: 'One more WAV file for its own notes, above the one shown', run: (api) => rangeAction(api, kind, true) },
  { label: 'Remove file range', title: 'The WAV file shown under Oscillator files', run: (api) => rangeAction(api, kind, false) },
];
const NOTE = 'The Deluge loads this file from its card: changes are heard after Save to card and a new load there.';
const synthParams = P.soundParams(() => 0);
const synth = {
  key: 'synth', page: 'Synth', icon: '◆', label: 'Synth', cols: 3, init: () => F.newSynth(), notLive: true, params: synthParams, sections: P.soundSections(), maxTabs: 16, groupInfo: { Sidechain: { envelope: false } }, layout: groupsOf(synthParams), note: NOTE,
  name: F.nameOf, setName, nameField: nameField('The name of the file on the card: up to 40 letters, digits and signs, without " * / : < > ? \\ | &'),
  category: () => 'none', patchKinds: ['patch'], toCommon: synthToCommon, fromCommon: synthFromCommon,
  actions: [...fileActions('synth'), { label: 'New', title: 'Start from a plain synth', run: (api) => { const c = cardOf(api.g); if (c) c.open.synth = null; api.setData(F.newSynth()); } }, ...soundActions('synth')],
};

// ---------------------------------------------------------------- the Kit page
const TABLE = [['volume', 'Level'], ['pan', 'Pan'], ['trans', 'Transpose', 'Semitones'], ['poly', 'Polyphony', 'Choke: rows with it stop each other'], ['lpffreq', 'LPF'], ['delayfb', 'Delay'], ['reverb', 'Reverb'], ['sidesend', 'Sidechain Send']], ROWS = 92;
const rowName = (d, b) => F.rowName(d, b) || `Row ${b}`;
const rowParams = range(ROWS).flatMap((i) => {
  const there = (d) => F.rows(d) > i && F.blockKind(d, i + 1) === 0;
  return TABLE.map(([key, label, help]) => { const { view, ...rest } = P.shape(F.spec(0, key)); return { offset: 0, ...rest, key: `r${i + 1}.${key}`, label, group: `Row ${i + 1}`, section: 'rows', ...(help ? { help } : {}), get: (d) => (there(d) ? view.from(F.get(d, i + 1, key)) : 0), set: (d, v) => { if (there(d)) F.put(d, i + 1, key, view.to(v)); }, dynamic: (d) => (there(d) ? {} : { hidden: true }) }; });
});
/** The row the tabs show, on each tab of a row. */
const shownRow = (section) => ({ key: section === 'main' ? 'row' : `row.${section}`, label: 'Row Shown', group: 'Row', section, offset: 0, generator: false, options: [[1, '1']], control: 'list', relayout: true, help: 'The row whose settings the tabs show. The Deluge draws row 1 at the bottom', get: (d) => (F.rows(d) ? F.rowShown(d) : 1), set: (d, v) => { F.showRow(d, v); }, dynamic: (d) => (F.rows(d) && (section === 'main' || rowSound.some((p) => p.section === section && !p.dynamic?.(d)?.hidden)) ? { options: range(F.rows(d)).map((i) => [i + 1, `${i + 1} ${rowName(d, i + 1)}`]) } : { hidden: true }) });
const rowSound = P.soundParams((d) => (F.rows(d) ? F.rowShown(d) : -1), { drums: true });
const kitParams = [
  ...P.soundSections('', 'Row').map((x) => shownRow(x.key)),
  ...rowSound, ...P.wholeParams(D.KIT, 'k.'), ...rowParams,
];
const rowEdit = (fn, tell) => async (api) => {
  const d = Uint8Array.from(api.data); let show = F.rows(d) ? F.rowShown(d) - 1 : 0; const r = await fn(d, show, api); if (!r) return;
  const n = F.editRows(d, (l) => { show = r(l) ?? show; }); if (!n) return; if (F.rows(n)) F.showRow(n, Math.max(0, Math.min(show, F.rows(n) - 1)) + 1); api.g.setObjectData('kit', n); if (tell) api.toast(tell(n), 'good', 2000);
};
const copyNode = (n) => ({ ...n, attrs: new Map(n.attrs), children: n.children.map(copyNode) });
const kitActions = [
  { label: 'Add row', title: 'A sound, or a row that plays MIDI or a gate', run: rowEdit(async (d, i, api) => { if (F.rows(d) >= ROWS) { api.toast(`A kit has notes for ${ROWS} rows.`, 'warn'); return null; } const r = await api.form('Add row', [{ key: 'kind', label: 'Row', type: 'select', value: 'sound', options: [{ value: 'sound', label: 'Sound' }, { value: 'midi', label: 'MIDI' }, { value: 'gate', label: 'Gate' }] }, { key: 'name', label: 'Name', type: 'text', value: `ROW ${F.rows(d) + 1}` }], 'Add'); return r && ((l) => { l.push(F.newRow(r.kind, C.cleanName(r.name) || `ROW ${l.length + 1}`)); return l.length - 1; }); }) },
  { label: 'Duplicate row', title: 'The row shown, once more', run: rowEdit((d, i) => F.rows(d) > 0 && F.rows(d) < ROWS && ((l) => { const n = copyNode(l[i]); n.attrs.set('name', `${n.attrs.get('name') ?? 'ROW'} 2`); l.splice(i + 1, 0, n); return i + 1; })) },
  { label: 'Remove row', title: 'The row shown', run: rowEdit(async (d, i, api) => F.rows(d) > 0 && await api.confirm('Remove row', `Remove ${rowName(d, i + 1)} from this kit?`, 'Remove') && ((l) => { l.splice(i, 1); return i; })) },
  { label: 'Row up', title: 'The row shown changes places with the next one: its note goes one up', run: rowEdit((d, i) => i < F.rows(d) - 1 && ((l) => { [l[i], l[i + 1]] = [l[i + 1], l[i]]; return i + 1; })) },
  { label: 'Row down', title: 'The row shown changes places with the one before', run: rowEdit((d, i) => i > 0 && ((l) => { [l[i], l[i - 1]] = [l[i - 1], l[i]]; return i - 1; })) },
];
const BY_KEY = new Map(kitParams.map((p) => [p.key, p]));
const kitGrid = {
  label: 'Rows', section: 'rows', keepOrder: true, octave: -2,
  maps: (d) => [{ key: 'rows', label: 'Rows', kit: { label: '', notes: range(Math.min(ROWS, F.rows(d))).map((i) => ({ note: 36 + i, label: rowName(d, i + 1) })) } }],
  columns: TABLE.map(([key, label, help]) => ({ key, label, help })), param: (_m, col, note) => BY_KEY.get(`r${note - 35}.${col}`) ?? null,
  channel: (_m, g) => g?.channel ?? 0, playTitle: 'Play a row of the kit open on the Deluge, through MIDI-Follow',
  note: 'Every setting of a row is on the tabs from Row on. MIDI and gate rows have their settings there only.',
};
const kit = {
  key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', cols: 3, init: () => F.newKit(), notLive: true, params: kitParams, maxTabs: 20, note: NOTE, kit: kitGrid,
  sections: [{ key: 'rows', label: 'All rows' }, ...P.soundSections('', 'Row'), { key: 'k.main', label: 'Kit' }, { key: 'k.filter', label: 'Kit filters' }, { key: 'k.fx', label: 'Kit effects' }], groupInfo: { Sidechain: { envelope: false } }, layout: groupsOf(kitParams),
  name: F.nameOf, setName, nameField: [
    nameField('The name of the file on the card: up to 40 letters, digits and signs, without " * / : < > ? \\ | &'),
    { ...nameField('The row shown, up to 20 letters', (d) => (F.rows(d) ? F.rowName(d, F.rowShown(d)) : ''), (d, t) => (F.rows(d) ? F.setRowName(d, F.rowShown(d), t) : d)), length: 20, label: 'Row' },
  ],
  category: () => 'drums', patchKinds: ['rhythm'], toCommon: kitToCommon, fromCommon: kitFromCommon,
  actions: [...fileActions('kit'), { label: 'New', title: 'Start from a plain kit of four rows', run: (api) => { const c = cardOf(api.g); if (c) c.open.kit = null; api.setData(F.newKit()); } }, ...kitActions, ...soundActions('kit')],
};

// ---------------------------------------------------------------- the Song page
const tempo = { key: 'tempo', label: 'Tempo', group: 'Song', section: 'main', offset: 0, control: 'knob', generator: false, min: 200, max: 4000, format: (v) => (v / 10).toFixed(1), parse: (t) => { const n = Number(String(t).replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 10) : null; }, help: 'Beats a minute', get: (d) => Math.round(Q.tempoOf(d) * 10), set: (d, v) => { if (v !== Math.round(Q.tempoOf(d) * 10)) Q.setTempo(d, v / 10); } };
const songParams = [tempo, ...P.wholeParams(D.SONG)];
const song = {
  key: 'song', page: 'Song', icon: '♫', label: 'Song', cols: 3, init: () => newSong(), notLive: true, mainlib: false, params: songParams, groupInfo: { Sidechain: { envelope: false } }, layout: groupsOf(songParams),
  sections: [{ key: 'main', label: 'Song' }, { key: 'filter', label: 'Filters' }, { key: 'fx', label: 'Effects' }, { key: 'reverb', label: 'Reverb' }],
  name: F.nameOf, setName, nameField: nameField('The name of the file on the card: up to 40 letters, digits and signs, without " * / : < > ? \\ | &'),
  note: `${NOTE} Its notes, automation and audio clips are on the Clips page, the order of its clips on the Arranger page. New tracks and new clips with notes are made on the Deluge.`, actions: fileActions('song'),
};

// ---------------------------------------------------------------- the Live page: the unit's MIDI-Follow controllers
const LIVE_NAMES = new Map([...D.TARGETS, ['sidechainCompressorVolume', 'Sidechain ducking']]);
const LIVE_GROUPS = [['Sound', /^(volumePostFX|pan|pitch|portamento)$/], ['Oscillators', /^(osc|noise|carrier|waveFold)/], ['FM', /^modulator/], ['Filters', /^[lh]pf/], ['Envelope 1', /^env1/], ['Envelope 2', /^env2/], ['Envelope 3', /^env3/], ['Envelope 4', /^env4/], ['LFO', /^lfo/], ['Effects', /^(modFX|delay|reverb|stutter|bitcrush|sampleRate)/], ['EQ', /^(bass|treble)(Freq)?$/], ['Compressor and sidechain', /ompressor/], ['Arpeggiator', /./]];
const ENV = { Attack: 'Attack', Decay: 'Decay', Sustain: 'Sustain', Release: 'Release' };
const liveParams = D.FOLLOW.map(([name, cc], i) => { const group = LIVE_GROUPS.find(([, re]) => re.test(name))[0], e = /^env\d(\w+)$/.exec(name); return { key: name, label: e ? ENV[e[1]] : LIVE_NAMES.get(name), group, section: ['Arpeggiator'].includes(group) ? 'arp' : /^Env|LFO/.test(group) ? 'env' : /Effects|EQ|Compressor/.test(group) ? 'fx' : 'sound', offset: i, size: 1, min: 0, max: 127, help: `CC ${cc}`, send: (v, ctx) => [0xb0 | chan(ctx), cc, v] }; });
const CC = new Map(D.FOLLOW.map(([, cc], i) => [cc, i]));
const live = {
  key: 'live', page: 'Live', icon: '♪', label: 'Live', size: D.FOLLOW.length, init: () => new Uint8Array(D.FOLLOW.length).fill(64), cols: 3, mainlib: false, history: false, params: liveParams,
  layout: LIVE_GROUPS.map(([group]) => ({ group })), groupInfo: { 'Envelope 1': { envelope: false }, 'Envelope 2': { envelope: false }, 'Envelope 3': { envelope: false }, 'Envelope 4': { envelope: false } }, sections: [{ key: 'sound', label: 'Sound' }, { key: 'env', label: 'Envelopes, LFOs' }, { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggiator' }],
  note: 'Moves the clip or song open on the Deluge, at once. Values here start in the middle: a control takes its real place when you move it, or when the Deluge sends its own (Feedback). The page uses the controller numbers the Deluge comes with.',
  receive: (raw, d, ctx) => { const i = (raw[0] & 0xf0) === 0xb0 && (raw[0] & 15) === chan(ctx) ? CC.get(raw[1]) : undefined; if (i === undefined || d[i] === raw[2]) return null; const n = Uint8Array.from(d); n[i] = raw[2]; return n; },
  actions: [{ label: 'Play', title: 'MIDI Start. Needs MIDI clock in on the Deluge', run: (api) => api.send([0xfa]) }, { label: 'Stop', title: 'MIDI Stop', run: (api) => api.send([0xfc]) }],
};

// ---------------------------------------------------------------- samples
const DELUGE = { key: 'unit', label: 'Deluge', rates: { min: 5000, max: 96000 }, choices: [44100, 48000, 22050, 96000], bits: [16, 24, 32, 8], float: true, channels: 2, aiff: true, loops: true };
const demoSamples = () => { const tone = (s, fn) => wavBytes({ channels: [Float32Array.from({ length: Math.round(44100 * s) }, (_x, i) => fn(i / 44100))], rate: 44100, bits: 16 }); return { 'DRUMS/Kick 1.WAV': tone(0.5, (t) => Math.sin(2 * Math.PI * (45 * t + 9 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9)), 'DRUMS/Closed Hat.WAV': tone(0.15, (t) => (Math.sin(t * 91000) + Math.sin(t * 57000)) * 0.3 * Math.exp(-t * 60)) }; };
export const samples = samplesPage({
  key: 'deluge-samples', label: 'Samples', model: 'Deluge', medium: 'card', path: ['SAMPLES'], pickerId: 'deluge-card', uses: [DELUGE], kinds: [['unit', 'Deluge', DELUGE]], loops: true, name: { length: 40, chars: (c) => C.NAME_CHARS(c.charCodeAt?.(0) ?? c), help: 'Up to 40 letters, digits and signs' }, backup: 'MIDIMaster backup', keep: [], replace: true,
  open: ['Put the SD card into a card reader.', 'Press "Open the card..." here and select the card itself.'], close: ['Eject the card safely on this computer.', 'Put it back into the Deluge.'],
  openNote: 'Samples are WAV or AIFF files in the folder SAMPLES. This page needs the card in a card reader: over USB it would take too long.',
  guide: [{ title: 'Use a sample', steps: ['Open the card on the Card page here.', 'On the Synth page set an oscillator to Sample, or open a row of a kit.', 'Choose the file under Oscillator 1 files.', 'Save to card, then load the synth or kit on the Deluge.'] }],
  limitsNote: 'Mono or stereo, 8 to 32 bits, up to 96 kHz. The Deluge plays them from the card, so length is limited by the card only.', demo: demoSamples,
});

// ---------------------------------------------------------------- demo mode and tests
export function simulate(o = {}) {
  const card = C.memoryCard(o.files ?? demoFiles()), files = C.answerFiles(card), st = { cc: {}, notes: [], card };
  return { state: st, handle(b) {
    if (b[0] === 0xf0) { if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, 0x7f, 6, 2, 0, 0x21, 0x7b, 1, 0, 0, 0, 1, 3, 0, 0, 0xf7]]; return files(b) ?? []; }
    if ((b[0] & 0xf0) === 0xb0) st.cc[b[1]] = b[2]; if ((b[0] & 0xf0) === 0x90 && b[2]) st.notes.push(b[1]); return [];
  } };
}
function describe(raw) {
  if (raw?.[0] === 0xf0) { const m = C.parse(raw); return m ? `Deluge card ${m.kind === 5 ? 'answer' : 'request'}: ${m.what} ${m.body.path ?? ''}${m.data ? ` ${m.data.length} bytes` : ''}`.trim() : null; }
  const i = (raw?.[0] & 0xf0) === 0xb0 ? CC.get(raw[1]) : undefined; return i === undefined ? null : `Deluge ${LIVE_NAMES.get(D.FOLLOW[i][0])} ${raw[2]}`;
}
const songThere = (g) => { if (!g.objectData.song || (g.demo && !Q.clips(g.objectData.song).length)) g.setObjectData('song', g.demo ? F.read(cardOf(g).files['SONGS/Demo Song.XML'], 'Demo Song') : newSong()); };
const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x21 && raw[3] === 0x7b;
const usb = /deluge/i;

export default {
  credits: { text: 'Synthstrom Audible and the Deluge community published the source of this firmware. We used it for reference and checking only; no code was copied. Thanks to all of them.', link: 'DelugeFirmware', href: 'https://github.com/SynthstromAudible/DelugeFirmware' },
  coverage: 'Opens, edits and saves the Deluge\'s synths (every setting, modulation cables, gold knobs, DX7 voices, sample ranges), kits with their rows, and songs: tempo, scale, effects, reverb, the notes of every clip with probability, iterance and fill, automation of every setting (clips, kit rows, single notes, song), audio clips and the arranger. The card can stay in the unit: files go over USB or MIDI. 81 live controllers through MIDI-Follow, samples both ways. New tracks and new clips with notes are made on the Deluge. Written for the community firmware c1.3.0. Checked with its program in an emulator, not on hardware.',
  deviceId: false, identity: (raw) => raw[5] === 0 && raw[6] === 0x21 && raw[7] === 0x7b, sds: false,
  ports: { input: usb, output: usb },
  unitSetup: [
    { name: 'Channel A', value: 'the MIDI channel of this connection', where: 'hold SHIFT and press SELECT, then MIDI, MIDI-Follow, Channel A', need: 'the Live page and playing from here.', more: 'It is Off at first. The Deluge plays the clip that is open on it. Kit Root Note stays at 36.' },
    { name: 'Feedback Channel', value: 'Channel A', where: 'in the same menu: MIDI-Follow, Feedback, Channel', need: 'controls here that follow the Deluge.' },
  ],
  describe, recognise: own, isOwn: own, isRequest: (raw) => own(raw) && raw[5] === 4, libraryItems: () => [], simulate,
  pages: [
    { key: 'deluge-card', label: 'Card', icon: '▤', view: cardPage },
    { key: 'deluge-clips', label: 'Clips', icon: '▶', group: 'patterns', view: (root, g) => {
      let inner = null, gone = false;
      ready(g).then(() => { if (gone) return; songThere(g); inner = Q.clipsView(root, g, { openSound: (x) => { if (!x) return toast('This clip has no sound of its own.', 'warn'); const c = cardOf(g); if (c) c.open[x.kind] = null; g.setObjectData(x.kind, x.data); return toast(`${x.name} is on the ${PAGE[x.kind]} page.`, 'good', 3000); } }); });
      return { destroy() { gone = true; inner?.destroy?.(); } };
    } },
    { key: 'deluge-arranger', label: 'Arranger', icon: '♫', group: 'patterns', view: (root, g) => {
      let inner = null, gone = false;
      ready(g).then(() => { if (gone) return; songThere(g); inner = arrangerView(root, g); });
      return { destroy() { gone = true; inner?.destroy?.(); } };
    } },
    samples,
  ],
  files: [{
    kind: ID, label: 'Deluge file', accept: '.xml,.XML', ext: '.XML',
    identify: (bytes, name) => { const k = F.sniff(bytes); return k ? { name: String(name ?? `Deluge ${k}`).replace(/\.xml$/i, ''), notes: `A ${k} of the Deluge's card, without its WAV files` } : null; },
    patches: (bytes, e) => { const k = F.sniff(bytes); if (k !== 'synth' && k !== 'kit') return []; const d = F.read(bytes, String(e?.name ?? `Deluge ${k}`).replace(/\.xml$/i, '')); return [{ object: k, name: F.nameOf(d), data: d }]; },
    actions: [{ label: 'Open', title: 'On its page', run: async (api, e) => { const d = F.read(Uint8Array.from(e.bytes), String(e.name ?? '').replace(/\.xml$/i, '')), k = F.kindOf(d); api.g.setObjectData(k, d); api.toast(`It is on the ${PAGE[k]} page.`, 'good', 2500); } }],
  }],
  objects: [synth, kit, song, live],
  midiNotes: ['Synths, kits and songs: files on the SD card, also over USB and MIDI with SysEx F0 00 21 7B 01 04 (community firmware 1.3 and later).', 'Notes and controllers reach the open clip on the channels of MIDI-Follow. Rows of a kit play notes from 36 up.', 'MIDI clock, start and stop in and out. Program changes do not choose sounds.'],
};
export const _test = { newSong, demoFiles, setCard, cardOf, saveCard, openFile, openUnit, openPath, kitActions, rangeAction, loadDx, DELUGE, liveParams, kitParams, songParams, ready };
