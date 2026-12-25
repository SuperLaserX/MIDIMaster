// Yamaha RS7000: the Song page and the Chain page, both shared with the RM1x (yamaha-remix-ui-song.js); a chain has a tempo and tempo changes
// in place of the RM1x's time signatures.

import { remixSong, entries, measureInput } from './yamaha-remix-ui-song.js';
import { h } from '../../core/ui/dom.js';
import { card, field, number } from './yamaha-disk-ui.js';
import * as F from './yamaha-rs7000-files.js';
import * as S from './yamaha-rs7000-setup.js';
import * as W from './yamaha-rs7000-work.js';
import * as UI from './yamaha-rs7000-ui.js';
import * as TRACKS from './yamaha-rs7000-ui-tracks.js';
import { sceneEvents } from './yamaha-rs7000-ui-scenes.js';

function chainMore(g, chain, redraw) {
  const list = W.chainTempos(chain), put = (t, l) => { W.setChainTempos(chain, t, l); UI.mark(g, chain); redraw(); };
  const bpm = (v, on) => number(v, 25, 300, on, { step: 0.1, 'aria-label': 'Tempo' });
  return [card('Tempo', h('div.params', field('Tempo', bpm(chain.tempo, (v) => put(v, list))))),
    entries('Tempo changes', 'Changes after the start. Measures are counted as 4/4.', ['Measure', 'Tempo'], list.map((e, i) => ({
      cells: [measureInput(e.measure, (v) => put(chain.tempo, list.map((x, k) => (k === i ? { ...x, measure: Math.max(1, v) } : x)))), bpm(e.tempo, (v) => put(chain.tempo, list.map((x, k) => (k === i ? { ...x, tempo: v } : x))))],
      remove: () => put(chain.tempo, list.filter((_, k) => k !== i)) })), () => { const last = list.at(-1); put(chain.tempo, [...list, { measure: (last?.measure ?? 0) + 1, tempo: last?.tempo ?? chain.tempo }]); }),
    sceneEvents(g, chain, redraw)];
}
export const { nameField, songPage, chainPage } = remixSong({ F, S, W, ui: UI, tracks: TRACKS, chainMore });
