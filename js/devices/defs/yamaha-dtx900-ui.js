// Yamaha DTX900: the Files page: what is in a file of its USB memory (yamaha-dtx900-files.js). Kits, trigger setups, chains, click and utility go to their
// pages and back; songs go to and from MIDI files, user voices to and from WAV files.
import { h, toast, confirmDialog, downloadBlob, pickFiles, safeFileName, shortNote, badge, dialog } from '../../core/ui/dom.js';
import { card, button, field, select, number, text, table, lines } from './yamaha-disk-ui.js';
import * as player from '../../core/sample/player.js';
import { F, init } from './yamaha-dtx900-params.js';
import { n2, upTo } from './yamaha-dtx900-labels.js';
import * as X from './yamaha-dtx900-files.js';
import * as S from './yamaha-dtx900-song.js';
import * as V from './yamaha-dtx900-voices.js';
import * as MAP from './yamaha-dtx900-map.js';

const OPEN = new WeakMap(); // the open device -> { file, name, changed, note }
const PAGES = { UTL: ['Utility', 'Utility'], CLC: ['Click set', 'Click'], TRI: ['Trigger setups', 'Trigger'], KIT: ['Kits', 'Kit'], CHN: ['Chains', 'Chain'] };
const WORDS = { all: 'Everything (.T3A)', kits: 'Kits (.T3K)', triggers: 'Trigger setups (.T3T)', chains: 'Chains (.T3H)', click: 'Click set (.T3C)', utility: 'Utility (.T3U)', songs: 'Songs (.T3S)', voices: 'User voices (.T3V)' };
const stem = (name) => name.replace(/\.[^.]*$/, ''), diskName = (s) => (stem(String(s)).toUpperCase().replace(/[^A-Z0-9_-]/g, '_').slice(0, 8) || 'DTX900');
const COUNT = Object.fromEntries(Object.entries(X.RECORDS).map(([t, [, n]]) => [t, n])), tell = (g) => g.emit?.('dtx-files');
const stateOf = (g) => { if (!OPEN.has(g)) OPEN.set(g, { file: null, name: '', changed: false }); return OPEN.get(g); };

export function openFile(g, bytes, name = '') { Object.assign(stateOf(g), { file: X.readFile(bytes), name: diskName(name), changed: false }); tell(g); }
export function newFile(kind) { const f = { kind }; for (const t of X.KINDS[kind][2]) f[t] = X.emptySet(t); return f; }
/** The kit of the page as a file of its own. */
export function saveKitFile(api) {
  const d = Uint8Array.from(api.data), name = F.nameOf('kit')(d);
  const kits = X.emptySet('KIT'); kits[0] = X.recordOf('KIT', 0, d); // a whole set: the unit reads one kit of it, or all
  (api.download ?? downloadBlob)(X.writeFile({ kind: 'kits', KIT: kits }), `${diskName(name)}.T3K`);
  api.toast?.(`${name || 'The kit'} is kit 01 of the file. On the unit: FILE, LOAD, type Kit.`, 'good', 5000);
}

// ---------------------------------------------------------------- parts of the page
function objectCard(g, st, t, render) {
  const [title, page] = PAGES[t], [key, count] = X.RECORDS[t], list = st.file[t], put = (no, data) => { st.file[t] = [...list.filter((r) => r.no !== no), X.recordOf(t, no, data)].sort((a, b) => a.no - b.no); st.changed = true; render(); };
  const nameOf = (r) => (count === 1 ? title : F.nameOf(key)(r.data).slice(0, t === 'CHN' ? 8 : 12).trim() || '(no name)');
  const row = (r) => [n2(r.no + 1), nameOf(r), h('span.row.slot-btns',
    button('Edit', () => { g.setObjectData(key, X.dataOf(t, r)); toast(`${nameOf(r)} is on the ${page} page. Send it there, or change it and put it back here.`, 'good', 4000); }, { title: `Open it on the ${page} page` }),
    button(['file-import', 'Put'], async () => { if (!g.objectData[key]) { toast(`Nothing is open on the ${page} page.`, 'warn'); return; } if (count === 1 || await confirmDialog('Replace in the file', `Put what is on the ${page} page over ${n2(r.no + 1)} ${nameOf(r)}?`, 'Replace')) put(r.no, Uint8Array.from(g.objectData[key])); }, { title: `Replace it with what is on the ${page} page` }))];
  return card(title, list.length ? table(['Number', 'Name', ''], list.map(row)) : h('div.empty', 'None in this file.'),
    list.length < count ? button(['plus', `Add from the ${page} page`], () => { let no = 0; while (list.some((r) => r.no === no)) no++; put(no, Uint8Array.from(g.objectData[key] ?? init(key))); }) : null);
}
const bankOptions = [[0, 'GM'], [127 << 8, 'Kit (GM)'], [63 << 8, 'Preset (melodic)'], ...upTo(54, (i) => [125 << 8 | i, `Kit ${i ? (i === 1 ? 'USR' : `EXT-${'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[i - 2]}`) : 'PRE'}`])];
const voiceOptions = (bank) => (MAP.VOICES[`${bank >> 8}.${bank & 255}`] ?? upTo(128, () => '')).map((n, i) => [i, `${String(i).padStart(3, '0')} ${n}`.trim()]);
function mixerDialog(song) {
  const rows = song.mixer.map((m) => ({ ...m })), box = h('div');
  const draw = () => box.replaceChildren(table(['Channel', 'Bank', 'Voice', ...S.MIXER.slice(3).map((x) => x[2])], rows.map((m, c) => { const bank = m.msb << 8 | m.lsb; return [String(c + 1),
    select(bankOptions, bank, (v) => { m.msb = v >> 8; m.lsb = v & 127; draw(); }, { 'aria-label': 'Bank' }), select(voiceOptions(bank), m.program, (v) => { m.program = v; }, { 'aria-label': 'Voice' }),
    ...S.MIXER.slice(3).map(([k, , label, min, max]) => (k === 'transmit' ? select([[0, 'off'], [1, 'on']], m[k], (v) => { m[k] = v; }, { 'aria-label': label }) : number(m[k], min, max, (v) => { m[k] = v; }, { 'aria-label': label })))]; })));
  draw();
  return dialog(`Mixer of ${song.name}`, box, [{ label: 'Cancel', value: false }, { label: 'Keep', value: true, primary: true }], { wide: true }).then((ok) => (ok === true ? rows : null));
}
function songCard(g, st, render) {
  const list = st.file.SNG, songs = list.map((r) => { try { return S.readSong(r.data); } catch { return null; } });
  const keep = (i, x) => { const s = { ...songs[i], ...x }; st.file.SNG = list.map((r, k) => (k === i ? { no: r.no, name: s.name, data: S.writeSong(s) } : r)); st.changed = true; render(); };
  const add = async (at = null) => {
    const files = await pickFiles('.mid,.midi', at === null) ?? [], report = [];
    for (const f of files) {
      const { song, report: r } = S.fromMidi(new Uint8Array(await f.arrayBuffer()), stem(f.name)); report.push(...r.map((t) => `${f.name}: ${t}`));
      if (at === null) song.name = song.name.trim() || stem(f.name).slice(0, S.NAME); else Object.assign(song, { name: songs[at]?.name ?? song.name });
      let no = at === null ? 0 : st.file.SNG[at].no; if (at === null) { while (st.file.SNG.some((q) => q.no === no)) no++; if (no >= COUNT.SNG) throw new Error(`A DTX900 holds ${COUNT.SNG} user songs.`); }
      st.file.SNG = [...st.file.SNG.filter((q) => q.no !== no), { no, name: song.name, data: S.writeSong(song) }].sort((a, b) => a.no - b.no); st.changed = true;
    }
    render(); lines('Read from the MIDI file', report);
  };
  const guard = (run) => () => run().catch((err) => g.error(err, 'Songs'));
  return card('Songs', list.length ? table(['Number', 'Name', 'Tempo', 'Beat', 'Repeat', 'Holds', ''], list.map((r, i) => { const s = songs[i]; if (!s) return [n2(r.no + 1), r.name, '', '', '', badge('damaged', 'bad'), '']; return [n2(r.no + 1), text(S.NAME, s.name, (v) => keep(i, { name: v })), number(s.tempo, 30, 300, (v) => keep(i, { tempo: v })),
    S.beatText(s.meter) + (s.meters.length ? ` and ${s.meters.length} changes` : ''), select([[0, 'off'], [1, 'on']], s.repeat, (v) => keep(i, { repeat: v }), { 'aria-label': 'Repeat' }), h('span.small', S.holds(s)),
    h('span.row.slot-btns', button('Mixer', guard(async () => { const m = await mixerDialog(s); if (m) keep(i, { mixer: m }); }), { title: 'Voice, volume, pan and sends of the 16 channels' }), button(['file-export', 'Save MIDI'], () => downloadBlob(S.toMidi(s), `${safeFileName(s.name || 'Song')}.mid`), { title: 'As a MIDI file for a sequencer program' }),
      button(['file-import', 'Replace'], guard(() => add(i)), { title: 'With the notes of a MIDI file; the name stays' }), button(['xmark'], async () => { if (await confirmDialog('Remove the song', `Remove ${s.name || 'the song'} from this file?`, 'Remove', true)) { st.file.SNG = list.filter((_, k) => k !== i); st.changed = true; render(); } }, { title: 'Remove from this file' }))]; })) : h('div.empty', 'No songs in this file.'),
  h('div.row', button(['plus', 'Add MIDI files'], guard(() => add())), h('span.small.muted', 'In a MIDI file, the tracks named "TR2 ..." become track 2; all others are track 1.')));
}
function voiceCard(g, st, render) {
  const list = st.file.VCE, put = (i, data, no = list[i].no) => { st.file.VCE = list.map((r, k) => (k === i ? { no, name: V.voiceInfo(data).name, data } : r)).sort((a, b) => a.no - b.no); st.changed = true; render(); };
  const add = async () => {
    const report = [];
    for (const f of await pickFiles('.wav,.aif,.aiff', true) ?? []) {
      const r = await V.fromAudio(new Uint8Array(await f.arrayBuffer()), stem(f.name)).catch((err) => { throw new Error(`${f.name}: ${err.message}`); }), no = V.PLACES.find((n) => !st.file.VCE.some((q) => q.no === n)); if (r.text) report.push(`${f.name}: ${r.text}`);
      if (no === undefined) throw new Error('All 1016 places are in use.');
      st.file.VCE = [...st.file.VCE, { no, name: V.voiceInfo(r.data).name, data: r.data }].sort((a, b) => a.no - b.no); st.changed = true;
    }
    render(); lines('Changed to fit', report);
  };
  const hear = async (d) => { const x = V.voiceInfo(d), sides = V.sidesOf(d).map((s) => { const o = s.slice(x.start, x.end); return x.mode === 2 ? o.reverse() : o; }); await player.play({ channels: sides, rate: x.rate }); };
  const guard = (run) => () => Promise.resolve(run()).catch((err) => g.error(err, 'User voices'));
  return card('User voices', list.length ? table(['Place', 'Name', 'Sound', 'Play mode', 'Start', 'Loop', 'End', ''], list.map((r, i) => {
    const x = V.voiceInfo(r.data), free = V.PLACES.filter((n) => n === r.no || !list.some((q) => q.no === n)).map((n) => [n, V.placeText(n)]), set = (o) => put(i, V.setVoice(r.data, o)), most = Math.max(0, x.end - V.SHORTEST);
    return [select(free, r.no, (no) => put(i, r.data, no), { 'aria-label': 'Place' }), text(V.NAME, x.name, (v) => set({ name: v })), h('span.small', `${(x.frames / x.rate).toFixed(2)} s, ${x.rate / 1000} kHz, ${x.sides === 2 ? 'stereo' : 'mono'}`),
      select(V.MODES.map((t, k) => [k, t]), x.mode, (v) => set({ mode: v }), { 'aria-label': 'Play mode' }), number(x.start, 0, most, (v) => set({ start: v })), number(x.loop, 0, most, (v) => set({ loop: v })), number(x.end, Math.min(x.frames, Math.max(x.start, x.loop) + V.SHORTEST), x.frames, (v) => set({ end: v })),
      h('span.row.slot-btns', button(['play'], guard(() => hear(r.data)), { title: 'Hear it on this computer' }), button(['file-export', 'Save WAV'], () => downloadBlob(V.toWav(r.data), `${safeFileName(x.name || 'Voice')}.wav`)), button(['xmark'], async () => { if (await confirmDialog('Remove the voice', `Remove ${x.name || 'the voice'} from this file?`, 'Remove', true)) { st.file.VCE = list.filter((_, k) => k !== i); st.changed = true; render(); } }, { title: 'Remove from this file' }))];
  })) : h('div.empty', 'No user voices in this file.'),
  h('div.row', button(['plus', 'Add WAV files'], guard(add)), h('span.small.muted', 'A kit plays them from the voice banks USR-A to USR-H. The unit needs its memory module (DIMM) for user voices.')));
}

export function filesPage(root, g) {
  const box = h('div.obj-page'); root.append(box);
  const st = stateOf(g), guard = (run) => () => Promise.resolve(run()).catch((err) => g.error(err, 'Files'));
  const leave = async () => !st.changed || confirmDialog('Open another file', 'The changes in this file are not saved. Go on?', 'Go on', true);
  const open = async () => { if (!(await leave())) return; const [f] = await pickFiles(X.ACCEPT, false) ?? []; if (f) openFile(g, new Uint8Array(await f.arrayBuffer()), f.name); };
  const make = async (kind) => { if (kind && await leave()) { Object.assign(st, { file: newFile(kind), name: 'DTX900', changed: false }); } render(); };
  function save() { const f = st.file; downloadBlob(X.writeFile(f), `${st.name}.${X.KINDS[f.kind][1]}`); st.changed = false; render(); }
  function render() {
    const f = st.file;
    box.replaceChildren(h('div.obj-top', h('div.row', button(['folder-open', 'Open'], guard(open), { title: 'A file from the USB memory of the DTX900' }), field('New', select([[null, '...'], ...Object.entries(WORDS)], null, guard2(make), { 'aria-label': 'New file' })),
      f ? field('Name', text(8, st.name, (v) => { st.name = diskName(v); render(); }, 'File name')) : null, f ? button(['floppy-disk', 'Save file'], guard(save), { title: 'Copy it to the USB memory, then on the unit: FILE, LOAD' }) : null, f && st.changed ? badge('not saved', 'warn') : null),
    shortNote('Files of a USB memory of the DTX900 (FILE, SAVE and LOAD), system version 1.10. Loading on the unit replaces what the file holds there.')));
    if (!f) { box.append(h('div.empty', 'No file open. Open one, or make a new one.')); return; }
    for (const t of X.KINDS[f.kind][2]) box.append(t === 'SNG' ? songCard(g, st, render) : t === 'VCE' ? voiceCard(g, st, render) : objectCard(g, st, t, render));
  }
  const guard2 = (run) => (v) => run(v).catch((err) => g.error(err, 'Files'));
  const off = g.on('dtx-files', render); render();
  return { destroy() { off?.(); player.stop?.(); } };
}
export const _test = { stateOf, mixerDialog };
