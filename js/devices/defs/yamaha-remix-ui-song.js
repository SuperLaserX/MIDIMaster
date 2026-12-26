// Yamaha's remixers with disk files (RM1x, RS7000): the Song page (the 16 tracks in the note editors, tempo and meters, the settings of the
// tracks) and the Chain page (which style and section play one after the other), on disk files and MIDI files.

import { h } from '../../core/ui/dom.js';
import { card, button, field, select, number, text, table } from './yamaha-disk-ui.js';
import { METERS } from './yamaha-qy700-ui-tracks.js';
import { PAGE_UNDO } from './yamaha-item-undo.js';

/** A list of entries, each a row of controls, with add and remove. rows: [{ cells, remove }]. */
export const entries = (title, note, columns, rows, add) => card(title, h('p.small.muted', note),
  rows.length ? table([...columns, ''], rows.map((r) => [...r.cells, h('td.row.slot-btns', button(['xmark'], r.remove, { title: 'Remove', 'aria-label': 'Remove' }))])) : h('p.small.muted', 'Nothing here yet.'), h('div.row', button('Add', add)));
export const measureInput = (v, on) => number(v + 1, 1, 999, (x) => on(x - 1), { 'aria-label': 'Measure' });

/**
 * unit: { F, S, W: its modules, ui: what diskUi() gave it, tracks: remixTracks() and its own voices(g, item, redraw) and general(g, item),
 *   more: further tabs [[key, name, (g, item, redraw) => cards]], chainMore(g, chain, redraw): cards in place of the chain's time signatures,
 *   generalLabel: name of the general tab, styleWord: what the unit calls a style }
 */
export function remixSong({ F, S, W, ui: { work, mark, refresh, current, addNew, filesPage, pageHead, nothingOpen, tabs, saveMidi, openFiles }, tracks: { grooveOf, groovePane, voices, gridGroove, playEffects, midiDelay, general, more = [] }, chainMore = null, generalLabel = 'Arpeggio, knobs, outputs', styleWord = 'Style' }) {
  const nameField = (g, kind, x) => text(S.SONG_FIELDS.name.size, W.nameOf(kind, x), (v) => { W.setName(kind, x, v); W.forget(x); mark(g, x); refresh(g); }, `${{ songs: 'Song', styles: styleWord, chains: 'Chain' }[kind]} name`);
  /** The table of time signatures of a song or a chain. */
  const meterCard = (note, meters, put) => entries('Time signatures', note, ['Measure', 'Time signature'], meters.map((e, i) => ({
    cells: [measureInput(e.measure, (v) => put(meters.map((x, k) => (k === i ? { ...x, measure: v } : x)))), select(METERS, e.meter, (v) => put(meters.map((x, k) => (k === i ? { ...x, meter: v } : x))), { 'aria-label': 'Time signature' })],
    remove: () => put(meters.filter((_, k) => k !== i)) })), () => { const last = meters.at(-1); put([...meters, { measure: last ? Math.min(998, last.measure + 1) : 0, meter: last?.meter ?? 0x1c }]); });

  function tempoMeter(g, song, redraw) {
    const meters = W.readMeterTrack(song).items, tempo = S.getField(song.setup, S.SONG_FIELDS.tempo) / 10, list = W.tempoList(song);
    const putT = (t, l) => { W.setTempos(song, t, l); W.forget(song); mark(g, song); redraw(); };
    const bpm = (v, on) => number(v, 25, 300, on, { step: 0.1, 'aria-label': 'Tempo' });
    return [
      card('Song', h('div.params', field('Tempo', bpm(tempo, (v) => putT(v, list))))),
      entries('Tempo changes', 'Changes after the start.', ['Measure', 'Beat', 'Clock', 'Tempo'], list.map((e, i) => {
        const at = W.placeOf(meters, e.tick), m = F.meterOf(W.meterAt(meters, at.measure)), change = (o) => putT(tempo, list.map((x, k) => (k === i ? { ...x, ...o } : x))), move = (o) => change({ tick: W.tickOf(meters, { ...at, ...o }) });
        return { cells: [measureInput(at.measure, (v) => move({ measure: v })), number(at.beat + 1, 1, m.num, (v) => move({ beat: v - 1 }), { 'aria-label': 'Beat' }), number(at.clock, 0, (F.PPQ * 4) / m.den - 1, (v) => move({ clock: v }), { 'aria-label': 'Clock' }), bpm(e.tempo, (v) => change({ tempo: v }))],
          remove: () => putT(tempo, list.filter((_, k) => k !== i)) };
      }), () => { const last = list.at(-1), at = last ? W.placeOf(meters, last.tick).measure + 1 : 1; putT(tempo, [...list, { tick: W.tickOf(meters, { measure: at, beat: 0 }), tempo: last?.tempo ?? tempo }]); }),
      meterCard('Without an entry at measure 1 the song starts in 4/4. Notes stay where they are in time.', meters, (l) => { W.setMeters(song, l); mark(g, song); redraw(); }),
    ];
  }

  function songPage(root, g) {
    return filesPage(root, g, (box, render, undo) => {
      const song = current(g, 'songs');
      if (!song) { box.append(nothingOpen(g, 'songs', 'Song')); return null; }
      const head = pageHead(g, 'songs', { title: 'Song', undo, name: nameField(g, 'songs', song), buttons: [button('New', () => addNew(g, 'songs')), button(['file-import', 'Open MIDI file'], () => openFiles(g, '.mid,.midi'), { title: 'Open a MIDI file as a new song' }),
        button(['file-export', 'Save MIDI file'], () => { const r = W.songToMidi(song); saveMidi(g, W.nameOf('songs', song), r.bytes, r.report); }, { title: 'Save as a MIDI file: the notes as recorded' })] });
      box.append(head.el, tabs(g, 'song', [['tracks', 'Tracks'], ['voices', 'Voices'], ['grid', 'Grid groove'], ['effects', 'Play effects'], ['delay', 'MIDI delay'], ['tempo', 'Tempo and meter'], ...more, ['general', generalLabel]], render));
      const w = work(g), t = w.tabs.song;
      if (t === 'tracks') { const pane = w.pane = groovePane(g, song, grooveOf(g, { label: W.itemLabel('songs', song), open: () => W.songPattern(song), keep: (p) => { W.keepSongPattern(song, p); mark(g, song); }, undo: PAGE_UNDO })); box.append(card(null, pane.el)); }
      else if (t === 'voices') box.append(...voices(g, song, render));
      else if (t === 'grid') box.append(gridGroove(g, song));
      else if (t === 'effects') box.append(playEffects(g, song));
      else if (t === 'delay') box.append(midiDelay(g, song));
      else if (t === 'tempo') box.append(...tempoMeter(g, song, render));
      else box.append(...(more.find(([k]) => k === t)?.[2] ?? general)(g, song, render));
      return { destroy() { const p = w.pane; w.pane = null; p?.destroy(); head.destroy?.(); } };
    }, 'songs', 'song');
  }

  // ---- Chains -------------------------------------------------------------------------------------------------------
  const styleKey = (s) => (s === undefined ? '' : s === F.NO_STYLE ? 'off' : s.preset !== undefined ? `p${s.preset}` : `u${s.user}`);
  const styleOf = (k) => (k === '' ? undefined : k === 'off' ? F.NO_STYLE : k[0] === 'p' ? { preset: Number(k.slice(1)) } : { user: Number(k.slice(1)) });
  function chainPage(root, g) {
    return filesPage(root, g, (box, render, undo) => {
      const chain = current(g, 'chains');
      if (!chain) { box.append(nothingOpen(g, 'chains', 'Pattern chain')); return null; }
      const w = work(g), items = W.readChain(chain).items, head = pageHead(g, 'chains', { title: 'Pattern chain', undo, name: nameField(g, 'chains', chain), buttons: [button('New', () => addNew(g, 'chains'))] });
      const put = (l) => { W.setChain(chain, l); mark(g, chain); render(); }, change = (i, o) => put(items.map((e, k) => (k === i ? { ...e, ...o } : e)));
      const styles = [['', '(as before)'], ['off', 'OFF (silence)'], ...Array.from({ length: F.PRESET_STYLES ?? 0 }, (_, n) => [`p${n}`, W.presetStyleLabel(n)]), ...Array.from({ length: F.STYLES }, (_, no) => { const s = W.find(w.ws, 'styles', no); return [`u${no}`, s ? W.itemLabel('styles', s) : `${W.itemLabel('styles', W.empty('styles', no)).split(' ')[0]} (not open)`]; })];
      const sections = [[undefined, '(as before)'], ...W.LETTERS.map((l, i) => [i, l])];
      box.append(head.el, entries('Styles and sections', 'Which style and section play from which measure.', ['Measure', 'Style', 'Section'], items.map((e, i) => ({
        cells: [measureInput(e.measure, (v) => change(i, { measure: v })), select(styles, styleKey(e.style), (v) => change(i, { style: styleOf(v) }), { 'aria-label': 'Style' }), select(sections, e.section, (v) => change(i, { section: v }), { 'aria-label': 'Section' })],
        remove: () => put(items.filter((_, k) => k !== i)) })), () => { const last = items.at(-1); put([...items, { measure: last ? Math.min(998, last.measure + 4) : 0, style: last ? undefined : F.PRESET_STYLES ? { preset: 0 } : { user: 0 }, section: last?.section ?? 0 }]); }),
      ...(chainMore ? chainMore(g, chain, render) : [meterCard('Without an entry at measure 1 the chain starts in 4/4.', W.chainMeters(chain).items, (l) => { W.setChainMeters(chain, l); mark(g, chain); render(); })]));
      return head;
    }, 'chains', 'chain');
  }
  return { nameField, songPage, chainPage };
}
