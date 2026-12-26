// Yamaha RM1x: the pages for what only its disk files hold. This file: the file pages' common part (yamaha-disk-ui.js) for the RM1x and
// the Setup page. The Song and Chain pages: yamaha-rm1x-ui-song.js; Pattern and Phrases: -ui-style.js; the settings of the 16 tracks,
// the same in a song and a style: -ui-tracks.js. What the pages do to the data: yamaha-rm1x-work.js.

import { h, shortNote } from '../../core/ui/dom.js';
import { diskUi, card, field, select, number, table } from './yamaha-disk-ui.js';
import * as W from './yamaha-rm1x-work.js';
import * as S from './yamaha-rm1x-setup.js';
import * as X from './yamaha-rm1x-xg.js';

const OFFLINE = 'Works on disk files, not live: the RM1x has no MIDI message for songs, patterns and phrases.';
export const {
  work, unsavedNames, refresh, mark, current, REAL_DISK, filesPage, savedBadge, setupNumber, setupSelect, putByte, setupBit, tabs, pageHead, nothingOpen,
  openFiles, openBytes, addNew, saveMidi, newDisk, addToDisk, diskPage, voicePick,
} = diskUi({
  id: 'yamaha-rm1x', name: 'RM1x', key: 'rm1xWork', W, S, X,
  pages: { song: 'Song', style: 'Pattern', phrases: 'Phrases', chain: 'Pattern chain', setup: 'Setup' },
  kinds: {
    songs: { word: 'song', title: 'Songs', ext: 'R1S', page: 'song', holds: (x, count) => `${count(W.usedTracks(x), 'track')}, ${count(W.songMeasures(x), 'measure')}` },
    styles: { word: 'style', title: 'User styles', ext: 'R1P', page: 'pattern', holds: (x, count) => `${count(W.LETTERS.filter((_, s) => W.sectionUsed(x, s)).length, 'section')}, ${count(x.phrases.filter((t) => t.length).length, 'user phrase')}` },
    chains: { word: 'chain', title: 'Pattern chains', ext: null, page: 'chain', holds: (x, count) => count(W.readChain(x).measures, 'measure') },
  },
  all: 'R1A', accept: '.r1a,.r1s,.r1p,.mid,.midi,.img,.ima', addAccept: '.r1a,.r1s,.r1p,.mid',
  fileTypes: 'RM1x files (.R1A, .R1S, .R1P), MIDI files, floppy images (.IMG)',
  notOurs: 'Not an RM1x file (.R1A, .R1S, .R1P), MIDI file or floppy image.',
  types: { R1A: 'all songs, styles, chains and settings', R1S: 'song', R1P: 'style with its phrases', MID: 'MIDI file' },
  offline: OFFLINE,
});

// ---- Setup page (UTILITY) -----------------------------------------------------------------------------------------
/** The control of one Utility setting; b: the 112 bytes. */
function utilityControl(b, [, label, at, how], onSet) {
  const byte = (v) => { b[at] = v; onSet(); }, attrs = { 'aria-label': label };
  if (how === 'tune') { // kept twice
    const put = (v) => { const n = Math.round(v * 10) + 1024; for (const a of [at, at + 22]) { b[a] = n >> 8; b[a + 1] = n & 255; } onSet(); };
    return h('span.row', number((((b[at] << 8) | b[at + 1]) - 1024) / 10, -102.4, 102.3, put, { ...attrs, step: 0.1 }), h('span.small.muted', 'cents'));
  }
  if (Array.isArray(how)) return typeof how[0] === 'number' ? number(b[at], how[0], how[1], byte, attrs) : select(how.map((t, v) => [v, t]), b[at], byte, attrs);
  const word = () => (b[at] << 8) | b[at + 1];
  return select([[1, 'Pass'], [0, 'Cut']], (word() >> how.bit) & 1, (v) => { const x = (word() & ~(1 << how.bit)) | (v << how.bit); b[at] = (x >> 8) & 255; b[at + 1] = x & 255; onSet(); }, attrs);
}
export function setupPage(root, g) {
  const fresh = () => { const w = work(g); if (!w.ws.settings) { w.ws.settings = S.newSettings(); w.fresh = true; } };
  fresh();
  return filesPage(root, g, (box, render, undo) => {
    fresh();
    const w = work(g), b = w.ws.settings, saved = savedBadge(g, 'settings');
    box.append(h('div.obj-top', h('div.row', h('h1', 'Setup'), saved.el, undo, REAL_DISK()),
      shortNote('The UTILITY settings of a .R1A file, not live: the RM1x has no MIDI message for them. Loading a .R1A on the unit replaces its Utility settings, songs, styles and chains.'),
      w.fresh ? h('p.small.muted', 'No .R1A is open: these are the settings as delivered.') : null),
    tabs(g, 'setup', S.UTILITY.map((p) => [p.page, p.page]), render));
    const page = S.UTILITY.find((p) => p.page === w.tabs.setup), set = () => mark(g, 'settings');
    if (page.page === 'MIDI filter') {
      const n = S.FILTER_NAMES.length;
      box.append(card(null, table(['', 'IN', 'OUT'], S.FILTER_NAMES.map((name, i) => [name, utilityControl(b, page.items[i], set), utilityControl(b, page.items[n + i], set)]))));
    } else box.append(card(null, h('div.params', page.items.map((it) => field(it[1], utilityControl(b, it, set))))));
    return { destroy: saved.destroy };
  }, 'settings', 'setup');
}
