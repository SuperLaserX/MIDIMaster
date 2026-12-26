// Yamaha RS7000: the pages for what only its files hold. This file: the file pages' common part (yamaha-disk-ui.js) for the RS7000 and the
// Setup page. The Song and Chain pages: yamaha-rs7000-ui-song.js; Pattern and Phrases: -ui-style.js; the settings of the 16 tracks: -ui-tracks.js;
// samples: -ui-samples.js. What the pages do to the data: yamaha-rs7000-work.js.

import { h, toast, shortNote } from '../../core/ui/dom.js';
import { diskUi, card, button, field, select, number, table } from './yamaha-disk-ui.js';
import * as W from './yamaha-rs7000-work.js';
import * as S from './yamaha-rs7000-setup.js';
import * as X from './yamaha-rs7000-tg.js';

const OFFLINE = 'Works on files, not live: the RS7000 has no MIDI message for songs, patterns, phrases and samples.';
const waves = (name) => /\.r3[asp]$/i.test(name);
/** A second file: its samples go to the file of the same name. */
async function openWaves(g, name, bytes) {
  if (W.kindOf(bytes) !== 'waves') return false;
  const w = work(g), r = W.takeWaves(w.ws, bytes, name.replace(/\.[^.]*$/, ''));
  if (r.known) toast(`${name}: ${r.count} samples`, 'good');
  else { w.unsaved.add('samples'); toast(`${name}: ${r.count} new samples. No file of the same name with songs or styles was open.`, 'good', 6000); }
  refresh(g);
  return true;
}
export const {
  work, unsavedNames, refresh, mark, current, REAL_DISK, filesPage, savedBadge, setupNumber, setupSelect, putByte, setupBit, tabs, pageHead, nothingOpen,
  openFiles, openBytes, addNew, saveMidi, newDisk, addToDisk, diskPage, voicePick,
} = diskUi({
  id: 'yamaha-rs7000', name: 'RS7000', key: 'rs7000Work', W, S, X,
  pages: { song: 'Song', style: 'Pattern', phrases: 'Phrases', chain: 'Pattern chain', setup: 'Setup' },
  kinds: {
    songs: { word: 'song', title: 'Songs', ext: 'R2S', page: 'song', holds: (x, count) => `${count(W.usedTracks(x), 'track')}, ${count(W.songMeasures(x), 'measure')}` },
    styles: { word: 'style', title: 'Styles', ext: 'R2P', page: 'pattern', holds: (x, count) => `${count(W.LETTERS.filter((_, s) => W.sectionUsed(x, s)).length, 'section')}, ${count(x.phrases.filter((t) => t.length).length, 'user phrase')}` },
    chains: { word: 'chain', title: 'Pattern chains', ext: null, page: 'chain', holds: (x, count) => count(W.readChain(x).measures, 'measure') },
  },
  all: 'R2A', accept: '.r2a,.r2s,.r2p,.r3a,.r3s,.r3p,.mid,.midi', addAccept: '',
  fileTypes: 'RS7000 files (.R2A, .R2S, .R2P and the .R3A, .R3S, .R3P with their samples), MIDI files',
  notOurs: 'Not an RS7000 file (.R2A, .R2S, .R2P, .R3A, .R3S, .R3P) or MIDI file. The RS7000 itself loads RM1x files.',
  types: {}, offline: OFFLINE, floppy: false, more: { samples: 'the samples' },
  texts: { page: 'Files', move: 'and move them on a SmartMedia card or SCSI disk.', badge: 'not checked with a real unit yet', real: 'Files were checked against the operating system of the RS7000 in an emulator, not yet with a real unit. Keep a copy of your files.',
    disk: 'Works on files on this computer. The RS7000 saves two files each time, .R2 and .R3 (the samples): open both, and copy both back to its SmartMedia card or SCSI disk.' },
  filesOf: W.filesOf, openOther: openWaves, adopt: W.takeSamples, inOrder: (a, b) => waves(a) - waves(b),
});

// ---- Setup page (UTILITY) -----------------------------------------------------------------------------------------
/** The control of one Utility setting; b: the settings. */
function utilityControl(b, [, label, at, how], onSet) {
  const byte = (v) => { b[at] = v; onSet(); }, attrs = { 'aria-label': label };
  if (how === 'tune') return h('span.row', number((((b[at] << 8) | b[at + 1]) - 1024) / 10, -102.4, 102.3, (v) => { const n = Math.round(v * 10) + 1024; b[at] = n >> 8; b[at + 1] = n & 255; onSet(); }, { ...attrs, step: 0.1 }), h('span.small.muted', 'cents'));
  if (how === 'pass') return select([[1, 'Pass'], [0, 'Cut']], b[at], byte, attrs);
  return typeof how[0] === 'number' ? number(b[at], how[0], how[1], byte, attrs) : select(how.map((t, v) => [v, t]), b[at], byte, attrs);
}
const live = (g, key) => g.objectData[key] ?? X.INIT[key]();
/** Master EQ and master effects: the same values as on the live pages, and copying them both ways. */
function masterCards(g, b, set, redraw) {
  const from = () => {
    const s = live(g, 'system'), m = live(g, 'master');
    S.MASTER_EQ.forEach((e, i) => { b[e.gain] = s[15 + i]; b[e.freq] = 0; b[e.freq + 1] = s[19 + i]; b[e.q] = s[23 + i]; });
    X.MASTER.forEach((_, i) => b.set(m.subarray(1 + i * 32, 33 + i * 32), S.MASTER_AT + i * 36 + 4));
    set(); redraw(); toast('The values of the live pages are in the settings', 'good');
  };
  const to = () => {
    const s = Uint8Array.from(live(g, 'system')), m = Uint8Array.from(live(g, 'master'));
    S.MASTER_EQ.forEach((e, i) => { s[15 + i] = b[e.gain]; s[19 + i] = b[e.freq + 1]; s[23 + i] = b[e.q]; });
    X.MASTER.forEach((_, i) => m.set(b.subarray(S.MASTER_AT + i * 36 + 4, S.MASTER_AT + i * 36 + 36), 1 + i * 32));
    g.setObjectData('system', s); g.setObjectData('master', m); toast('The live pages show the values of the settings. Nothing is sent yet.', 'good');
  };
  const num = (at, zero, min, max, label, step) => number((b[at] - zero) / (step ? 10 : 1), min, max, (v) => { b[at] = Math.round(v * (step ? 10 : 1)) + zero; set(); }, { 'aria-label': label, ...(step ? { step } : {}) });
  return [card('Live pages', h('div.row', button('Copy from the live pages', from, { title: 'Master EQ of the System page and all eight effects of the Master effect page' }), button('Copy to the live pages', to), h('span.small.muted', 'Edit the eight master effects on the Master effect page.'))),
    card('Master EQ', table(['Band', 'Gain (dB)', 'Frequency', 'Q'], S.MASTER_EQ.map((e) => [e.name, num(e.gain, 64, -24, 24, `${e.name} gain`), select(e.freqs, b[e.freq + 1], (v) => { b[e.freq + 1] = v; set(); }, { 'aria-label': `${e.name} frequency` }), num(e.q, 0, 0.1, 12, `${e.name} Q`, 0.1)])))];
}
export function setupPage(root, g) {
  const fresh = () => { const w = work(g); if (!w.ws.settings) { w.ws.settings = S.newSettings(); w.fresh = true; } };
  fresh();
  return filesPage(root, g, (box, render, undo) => {
    fresh();
    const w = work(g), b = w.ws.settings, saved = savedBadge(g, 'settings');
    box.append(h('div.obj-top', h('div.row', h('h1', 'Setup'), saved.el, undo, REAL_DISK()),
      shortNote('The Utility settings of a .R2A file, not live. Loading a .R2A on the unit replaces its Utility settings, songs, styles, chains and samples. Memory Protect is not in the file.'),
      w.fresh ? h('p.small.muted', 'No .R2A is open: these are the settings as delivered.') : null),
    tabs(g, 'setup', [...S.UTILITY.map((p) => [p.page, p.page]), ['master', 'Master']], render));
    const page = S.UTILITY.find((p) => p.page === w.tabs.setup), set = () => mark(g, 'settings');
    if (!page) box.append(...masterCards(g, b, set, render));
    else if (page.page === 'MIDI filter') {
      const n = S.FILTER_NAMES.length;
      box.append(card(null, table(['', 'IN', 'OUT'], S.FILTER_NAMES.map((name, i) => [name, utilityControl(b, page.items[i], set), utilityControl(b, page.items[n + i], set)]))));
    } else box.append(card(null, h('div.params', page.items.map((it) => field(it[1], utilityControl(b, it, set))))));
    return { destroy: saved.destroy };
  }, 'settings', 'setup');
}
