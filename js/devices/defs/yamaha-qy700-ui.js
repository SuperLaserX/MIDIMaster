// Yamaha QY700: the pages for what only its disk files hold. This file: the file pages' common part (yamaha-disk-ui.js) for the QY700,
// and the Setup page. The Song, Pattern and Phrases pages: yamaha-qy700-ui-song.js, -ui-style.js. What the pages do to the data:
// yamaha-qy700-work.js.

import { h, shortNote } from '../../core/ui/dom.js';
import { diskUi, card, field, select, number, table } from './yamaha-disk-ui.js';
import * as W from './yamaha-qy700-work.js';
import * as S from './yamaha-qy700-setup.js';
import * as X from './yamaha-qy700-xg.js';

export { n2, card, button, field, select, number, check, text, table, lines } from './yamaha-disk-ui.js';
export const {
  work, unsavedNames, refresh, mark, current, REAL_DISK, filesPage, savedBadge, setupNumber, setupSelect, putByte, setupBit, tabs, pageHead, nothingOpen,
  openFiles, openBytes, addNew, saveMidi, newDisk, addToDisk, diskPage, voicePick,
} = diskUi({
  id: 'yamaha-qy700', name: 'QY700', key: 'qy700Work', W, S, X,
  kinds: {
    songs: { word: 'song', title: 'Songs', ext: 'Q7S', page: 'song', holds: (x, count) => `${count(x.tracks.slice(0, 32).filter((t) => t.length).length, 'track')}, ${count(W.songMeasures(x), 'measure')}` },
    styles: { word: 'style', title: 'Styles', ext: 'Q7P', page: 'pattern', holds: (x, count) => `${count(x.sections.filter((t) => t.length).length, 'section')}, ${count(x.phrases.filter((t) => t.length).length, 'phrase')}` },
  },
  pages: { song: 'Song', style: 'Pattern', phrases: 'Phrases', setup: 'Setup' },
  all: 'Q7A', accept: '.q7a,.q7s,.q7p,.mid,.midi,.esq,.img,.ima', addAccept: '.q7a,.q7s,.q7p,.mid,.esq',
  fileTypes: 'QY700 files (.Q7A, .Q7S, .Q7P), MIDI files, ESEQ files, floppy images (.IMG)',
  notOurs: 'Not a QY700 file (.Q7A, .Q7S, .Q7P), MIDI file, ESEQ file or floppy image.',
  types: { Q7A: 'all songs, styles and settings', Q7S: 'song', Q7P: 'style with its phrases', MID: 'MIDI file', ESQ: 'ESEQ song' },
  offline: 'Works on disk files, not live: the QY700 has no MIDI message for songs, patterns and phrases.',
});

// ---- Setup page (UTILITY) -----------------------------------------------------------------------------------------
const NOTES = Array.from({ length: 128 }, (_, n) => [n, `${n} ${X.noteText(n)}`]);
const WHEEL = [[0xff, 'Off'], [0x80, 'Cat (channel after touch)'], [0x81, 'Vel (velocity)'], [0x82, 'Tmp (tempo)'], ...Array.from({ length: 128 }, (_, n) => [n, `CC ${n}`])];
const CHANNELS = Array.from({ length: 16 }, (_, c) => [c, `Ch ${c + 1}`]);
/** The control of one Utility setting; b: the 112 bytes. */
export function utilityControl(b, [, label, at, how], onSet) {
  const byte = (v) => { b[at] = v; onSet(); }, attrs = { 'aria-label': label };
  if (Array.isArray(how)) return typeof how[0] === 'number' ? number(b[at], how[0], how[1], byte, attrs) : select(how.map((t, v) => [v, t]), b[at], byte, attrs);
  if (how === 'note') return select(NOTES, b[at], byte, attrs);
  if (how === 'wheel') return select(WHEEL, b[at], byte, attrs);
  if (how === 'click') return select([[0xff, 'Off'], ...CHANNELS], b[at], byte, attrs);
  if (how === 'channel') return select([[0xff, 'ALL'], ...CHANNELS], b[at], byte, attrs);
  if (how.bit !== undefined) {
    const word = (b[at] << 8) | b[at + 1];
    return select([[1, 'Pass'], [0, 'Cut']], (word >> how.bit) & 1, (v) => { const x = ((b[at] << 8) | b[at + 1]) & ~(1 << how.bit) | (v << how.bit); b[at] = (x >> 8) & 255; b[at + 1] = x & 255; onSet(); }, attrs);
  }
  if (how.unit) return select(Array.from({ length: how.max - how.min + 1 }, (_, i) => [how.min + i, how.off && i === 0 ? how.off : `${how.min + i}${how.unit}`]), b[at], byte, attrs);
  const zero = how.zero ?? 0, v = how.size === 2 ? (b[at] << 8) | b[at + 1] : b[at];
  return number(v - zero, how.min - zero, how.max - zero, (x) => { const n = x + zero; if (how.size === 2) { b[at] = n >> 8; b[at + 1] = n & 255; } else b[at] = n; onSet(); }, attrs);
}
export function setupPage(root, g) {
  { const w = work(g); if (!w.ws.settings) { w.ws.settings = W.newSettings(); w.fresh = true; } }
  return filesPage(root, g, (box, render, undo) => {
    const w = work(g), mine = !w.ws.settings, b = (w.ws.settings ??= W.newSettings()), saved = savedBadge(g, 'settings');
    if (mine) w.fresh = true;
    box.append(h('div.obj-top', h('div.row', h('h1', 'Setup'), saved.el, undo, REAL_DISK()),
      shortNote('The UTILITY settings of a .Q7A file, not live: the QY700 has no MIDI message for them. Loading a .Q7A on the unit replaces its Utility settings, songs and styles.'),
      w.fresh ? h('p.small.muted', 'No .Q7A is open: these are the settings as delivered, with XG Parameter OUT at Out-A,B.') : null),
    tabs(g, 'setup', S.UTILITY.map((p) => [p.page, p.page]), render));
    const page = S.UTILITY.find((p) => p.page === w.tabs.setup), set = () => mark(g, 'settings');
    if (page.page === 'MIDI filter') {
      const ports = ['IN-A', 'IN-B', 'OUT-A', 'OUT-B'], n = page.items.length / 4;
      box.append(card(null, table(['', ...ports], Array.from({ length: n }, (_, i) => [page.items[i][1].replace(' IN-A', ''), ...ports.map((_p, k) => utilityControl(b, page.items[k * n + i], set))]))));
    } else box.append(card(null, h('div.params', page.items.map((it) => field(it[1], utilityControl(b, it, set))))));
    return { destroy: saved.destroy };
  }, 'settings', 'setup');
}
