// AlphaTheta Chordcat (2025): a groovebox of eight tracks with a chord function, sixteen patterns a track, 64 projects and 100
// chordsets. Everything here comes from its own firmware 1.41, run in tools/alphatheta/chordcat_emu.py.
// docs/devices/alphatheta-chordcat.md.
//
// MIDI: it plays notes on a channel per track and follows clock, Start and Stop; no SysEx, no controllers. USB HID
// (alphatheta-chordcat-link.js): reads projects and chordsets, adds new ones, reads and sends the pattern selected on it.
import { h, clear, toast, shortNote } from '../../core/ui/dom.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';
import * as M from '../generic/groove/model.js';
import { showReport, saveFile, openFile } from '../generic/views/groove-common.js';
import * as F from './alphatheta-chordcat-format.js';
import * as P from './alphatheta-chordcat-params.js';
import { linkAvailable } from './alphatheta-chordcat-link.js';
import { FILES, readLibraryFile, completeDump, linkPage, project, chordset, addProject, addChordsets } from './alphatheta-chordcat-library.js';

// ------------------------------------------------------------------ the Pattern page: pattern n of the eight tracks
const PAGE_TICKS = P.TICKS * F.STEPS, KEYS13 = Array.from({ length: F.CHORDS }, (_, i) => ({ note: 60 + i, label: `Key ${i + 1}` }));
export function grooveOf(g, n) {
  return { groove: {
    ppq: P.PPQ, noteOctave: -1,
    patterns: {
      label: 'Notes', banks: [['x', 'Pattern']], count: 1, slotLabel: () => '', embedded: true, open: () => P.toGroove(project(g), n, `Pattern ${n + 1}`), writable: () => true,
      keep: (_api, _bank, _i, p) => { const { data, crowded } = P.fromGroove(project(g), n, p); g.setObjectData('project', data); if (crowded) toast(`A step plays up to ${F.NOTES} notes: the highest ones were left out.`, 'warn'); },
      lengthTicks: true, lengths: () => Array.from({ length: F.PAGES }, (_, i) => [(i + 1) * PAGE_TICKS, `${i + 1} page${i ? 's' : ''}`]), grids: [[P.TICKS, '1/16']],
      limits: { length: F.PAGES * PAGE_TICKS, grid: P.TICKS, gateGrid: P.TICKS / 4, maxGate: 64 * P.TICKS },
    },
    kits: () => ({ key: 'keys', label: 'Keys', map: KEYS13.map((k) => ({ ...k, sound: '' })) }),
    transport: { tempo: { min: 30, max: 300 }, clock: 'send', clockNote: 'The Chordcat follows it when Sync Source (MIDI IN Settings) names this connection.', unitNote: 'Start and Stop play the project loaded on the Chordcat, not the edits here.' },
    preview: { label: 'Editor plays', note: 'Plays these notes with the sounds loaded on the Chordcat, track 1 on channel 1 to track 8 on channel 8.', channel: (part) => part.channel, warning: () => 'Set MIDI IN of track 1 to channel 1, of track 2 to channel 2 and so on. The chords and effects of the pattern are not in the notes.' },
    record: { live: true, trRec: true, tracker: true },
  } };
}
/** What a MIDI file brings to pattern n (not its tempo): { data, report }. */
export function importMidi(d, n, bytes) {
  const base = P.toGroove(d, n), opt = grooveOf({ objectData: { project: d } }, n).groove.patterns.limits, { pattern, report } = M.smfToPattern(bytes, { ...base, length: opt.length }, { limits: opt });
  const last = Math.max(0, ...pattern.events.map((e) => e.tick)), out = P.fromGroove(d, n, { ...pattern, tempo: base.tempo, length: (Math.floor(last / PAGE_TICKS) + 1) * PAGE_TICKS });
  if (out.crowded) report.push(`${out.crowded} steps had more than ${F.NOTES} notes: the highest ones were left out.`);
  return { data: out.data, report };
}
function patternPage(root, g) {
  const st = (g.chordcatPattern ??= { n: P.shownPattern(project(g)), views: new Map() }), top = h('div.obj-top.groove-top'), pane = h('div'), before = g.grooveState; root.append(top, pane);
  let view = null, mine = false, known = null, gone = false;
  const fail = (f, what) => async () => { try { await f(); } catch (err) { g.error?.(err, what); } };
  function mount() {
    view?.destroy?.(); clear(pane); const own = st.views.get(st.n) ?? {}; st.views.set(st.n, own); if (own.pattern) { own.pattern.pattern = null; own.pattern.kits = {}; }
    const gr = grooveOf(g, st.n), keep = gr.groove.patterns.keep; gr.groove.patterns.keep = (...a) => { mine = true; try { keep(...a); } finally { mine = false; } known = g.objectData.project; };
    g.grooveState = own; view = grooveView(pane, g, gr);
  }
  function render() {
    if (gone) return; const d = project(g); clear(top);
    top.append(h('h1', 'Pattern'), h('select', { 'aria-label': 'Pattern', onchange: (e) => { st.n = Number(e.target.value); render(); } }, Array.from({ length: F.PLACES }, (_, i) => { const used = Array.from({ length: F.TRACKS }, (_x, t) => !F.isEmpty(d, t, i)).filter(Boolean).length; return h('option', { value: String(i), selected: i === st.n }, `Pattern ${i + 1}${used ? ` (${used} track${used > 1 ? 's' : ''})` : ''}`); })),
      h('button.btn', { title: 'A MIDI file into this pattern: channel 1 to track 1, and so on', onclick: fail(async () => { const f = await openFile('.mid,.midi'); if (!f || gone) return; const { data, report } = importMidi(project(g), st.n, f.bytes); g.setObjectData('project', data); showReport('MIDI file', report); }, 'MIDI file') }, 'Open MIDI file'),
      h('button.btn', { title: 'This pattern of the eight tracks', onclick: () => saveFile(M.patternToSmf(P.toGroove(project(g), st.n, `Pattern ${st.n + 1}`)).bytes, `${F.projectName(project(g)) || 'Chordcat'} pattern ${st.n + 1}.mid`) }, 'Save MIDI file'),
      shortNote('The same pattern number of all eight tracks. On the Chordcat each track selects its own. A track with fewer pages repeats. Arpeggio, delay, swing and automation are on the Project page.'));
    mount(); known = d;
  }
  const off = g.on('object', (key) => { if (key === 'project' && !mine && g.objectData.project !== known) render(); });
  render(); return { destroy() { gone = true; off?.(); view?.destroy?.(); g.grooveState = before; } };
}

// ------------------------------------------------------------------ objects
const FREE_NOTE = 'Add makes a new project in a free place of the Chordcat: nothing there is replaced.';
const field = (length, get, set) => ({ length, get, set: (d, t) => set(d, t), help: `Up to ${length} letters, digits and signs` });
/** The chords of a chordset into a project, and back. */
export const chordsInto = (set, d) => { const o = Uint8Array.from(d); o.set(set.subarray(8, 0x70), 0x10); return o; };
export const chordsFrom = (d, set) => { const o = Uint8Array.from(set); o.set(d.subarray(0x10, 0x78), 8); return o; };
const projectObject = {
  key: 'project', mainlib: false, generator: false, page: 'Project', icon: '◆', label: 'Project', size: F.PROJECT_BYTES, init: F.newProject, notLive: true, params: P.PROJECT_PARAMS, cols: 4,
  sections: P.PROJECT_SECTIONS, layout: P.PROJECT_LAYOUT, groupInfo: P.PROJECT_GROUPS, name: F.projectName, nameField: field(12, F.projectName, F.setProjectName), note: FREE_NOTE,
  actions: [
    { label: 'Add to the Chordcat...', title: 'As a new project in a free place, over USB', needs: 'link', run: (api) => addProject(api.g, project(api.g)) },
    { label: 'Save as file', title: 'A .chordcat file on this computer', run: (api) => saveFile(F.joinBlocks(F.projectBlocks(project(api.g))), `${F.projectName(project(api.g)) || 'Project'}.chordcat`, 'application/octet-stream') },
    { label: 'Chords to Chordset', title: 'The thirteen chords of this project, on the Chordset page', run: (api) => { api.g.setObjectData('chordset', chordsFrom(project(api.g), chordset(api.g))); api.toast('On the Chordset page.', 'good', 2500); } },
  ],
};
const chordsetObject = {
  key: 'chordset', mainlib: false, generator: false, page: 'Chordset', icon: '♫', label: 'Chordset', size: F.CHORDSET_BYTES, init: F.newChordset, notLive: true, params: P.CHORDSET_PARAMS, cols: 4,
  layout: [{ group: 'Chords' }], groupInfo: P.CHORDSET_GROUPS, name: F.chordsetName, nameField: field(15, F.chordsetName, F.setChordsetName), note: 'Add makes a new chordset in a free place of the Chordcat: nothing there is replaced.',
  actions: [
    { label: 'Add to the Chordcat...', title: 'In a free place, over USB', needs: 'link', run: (api) => addChordsets(api.g, [chordset(api.g)]) },
    { label: 'Save as file', title: 'A .chordset file on this computer', run: (api) => saveFile(F.chordsetBlock(chordset(api.g)), `${F.chordsetName(chordset(api.g)) || 'Chordset'}.chordset`, 'application/octet-stream') },
    { label: 'Use in the project', title: 'These thirteen chords in place of those of the project here', run: async (api) => { if (!(await api.confirm('Use in the project', 'Replace the thirteen chords of the project here with these?', 'Replace'))) return; api.g.setObjectData('project', chordsInto(chordset(api.g), project(api.g))); api.toast('On the Project page.', 'good', 2500); } },
  ],
};

function simulate() { const st = { notes: [] }; return { state: st, handle(b) { if ((b[0] & 0xf0) === 0x90 && b[2]) st.notes.push([b[0] & 15, b[1]]); return null; } }; }
const USB = /chordcat/i, can = () => ['notes', 'clock', ...(linkAvailable() ? ['link'] : [])];

export default {
  simulate,
  unitSetup: [
    { name: 'MIDI IN', value: 'Track 1: Ch.1, up to track 8: Ch.8', where: 'Menu, Track MIDI Settings', need: 'playing notes from the Pattern page.', required: true, more: 'USB Ch. for a USB connection, MIDI Ch. for the MIDI IN terminal.' },
    { name: 'Sync Source', value: 'USB MIDI or DIN MIDI', where: 'Menu, MIDI IN Settings', need: 'following the tempo of the editor.' },
    { name: 'MIDI IN Start/Stop', value: 'Receive', where: 'Menu, MIDI IN Settings', need: 'Start and Stop from here.' },
  ],
  coverage: 'Edits every setting of a project (eight tracks, their 16 patterns with steps, automation, arpeggio, delay, ducker, chain and drum levels) and of a chordset. Over USB (Chrome, Edge or the desktop app): reads all projects and chordsets, adds new ones in free places, renames, reads and sends the pattern selected on the Chordcat. MIDI files in and out. Checked with its own firmware 1.41 in an emulator, not on hardware.',
  deviceId: false, identity: false, sds: false, speedTest: { only: true },
  ports: { input: USB, output: USB },
  link: ({ output }) => (USB.test(output) ? { key: 'usb', label: 'USB', can: can(), note: 'MIDI plays notes. Projects and chordsets are read and added on the USB page.' } : { key: 'din', label: 'MIDI', can: can(), note: 'Notes and clock only. Projects and chordsets need USB: see the USB page.' }),
  linkNeeds: { link: 'USB, and Chrome, Edge or the desktop app', reply: 'a message the Chordcat does not have', sysex: 'a message the Chordcat does not have' },
  recognise: () => false, isOwn: () => false, isRequest: () => false, describe: () => null, libraryItems: () => [],
  files: FILES, readFile: readLibraryFile, completeDump, completeDumpTitle: 'Every saved project and the chordsets, over USB',
  pages: [{ key: 'chordcat-pattern', label: 'Pattern', icon: '▦', view: patternPage }, { key: 'link', label: 'USB', icon: '⇄', view: linkPage }],
  objects: [projectObject, chordsetObject],
  midiNotes: 'Notes on a channel per track, clock, Start and Stop. No SysEx and no controllers.',
};
