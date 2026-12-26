// Yamaha QY700: the Song page, on songs from disk files or MIDI files (yamaha-qy700-ui.js): the 32 tracks in the note editors,
// their settings and play effects, the pattern, chord, tempo and meter tracks, and the song's own voices and effects.

import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { sendOut, loadObject } from '../generic/objects.js';
import * as F from './yamaha-qy700-files.js';
import * as S from './yamaha-qy700-setup.js';
import * as W from './yamaha-qy700-work.js';
import * as X from './yamaha-qy700-xg.js';
import { chordPlace, chordIndex, chordBeats } from './yamaha-qy700-smf.js';
import { work, mark, refresh, current, addNew, filesPage, pageHead, nothingOpen, tabs, card, button, field, select, number, text, check, table, setupNumber, setupBit, putByte, voicePick, saveMidi, openFiles, lines } from './yamaha-qy700-ui.js';
import { PAGE_UNDO } from './yamaha-item-undo.js';
import { grooveOf, groovePane, playEffects, drumTables, userTemplate, thru, ROOTS, TYPES, METERS } from './yamaha-qy700-ui-tracks.js';

const D = S.SONG_FIELDS;
const trackNames = (song) => Array.from({ length: 32 }, (_, i) => W.trackLabel(song, i));
const OUT = [[255, 'Off'], ...Array.from({ length: 16 }, (_, c) => [c, `Ch ${c + 1}`])], TG = [[255, 'Off'], ...Array.from({ length: 32 }, (_, p) => [p, X.partLabel(p)])];
const PAN = Array.from({ length: 128 }, (_, v) => [v, X.panText(v)]);
const EFFECT_NOTE = 'The pages System, Effects, Parts and Drum setup are live; these buttons copy between them and this song.';

/** The song's voices on the live parts for the editor's playback: only what its tracks with notes play, parts 1-16. */
export const songSoundsFor = (song) => (live) => {
  const { parts } = W.songSounds(song, { parts: live }), used = new Set();
  for (const x of W.songPattern(song).parts) if (x.channel !== null && x.part === x.channel && W.songPattern(song).events.some((e) => e.part === x.key && e.note !== undefined)) used.add(x.part);
  return { parts, used: [...used].sort((a, b) => a - b) };
};

// ---- Measure tracks ------------------------------------------------------------------------------------------------
/** A list of entries, each a row of controls, with add and remove. rows: [{ cells, remove }]. */
const entries = (title, note, columns, rows, add) => card(title, note ? h('p.small.muted', note) : null,
  rows.length ? table([...columns, ''], rows.map((r) => [...r.cells, h('td.row.slot-btns', button(['xmark'], r.remove, { title: 'Remove', 'aria-label': 'Remove' }))])) : h('p.small.muted', 'Nothing here yet.'), h('div.row', button('Add', add)));

function patternTrack(g, song, redraw) {
  const w = work(g), items = W.readPatternTrack(song).items;
  const put = (list) => { W.setPatterns(song, list); mark(g, song); redraw(); };
  const change = (i, o) => put(items.map((e, k) => (k === i ? { ...e, ...o } : e)));
  const styles = [[undefined, '(as before)'], ...Array.from({ length: F.STYLES }, (_, no) => { const s = W.find(w.ws, 'styles', no); return [no, s ? W.itemLabel('styles', s) : `${String(no + 1).padStart(2, '0')} (not open)`]; }), [126, '-- (no style)'], [127, 'End']];
  const sections = [[undefined, '(as before)'], ...W.LETTERS.map((l, i) => [i, l])];
  return entries('Pattern track', 'Which style and section play from which measure.', ['Measure', 'Style', 'Section'], items.map((e, i) => ({
    cells: [number(e.measure + 1, 1, 999, (v) => change(i, { measure: v - 1 }), { 'aria-label': 'Measure' }), select(styles, e.style, (v) => change(i, { style: v }), { 'aria-label': 'Style' }), select(sections, e.section, (v) => change(i, { section: v }), { 'aria-label': 'Section' })],
    remove: () => put(items.filter((_, k) => k !== i)),
  })), () => { const last = items.at(-1); put([...items, { measure: last ? Math.min(998, last.measure + 4) : 0, style: last ? undefined : w.ws.styles[0]?.no ?? 0, section: last?.section ?? 0 }]); });
}

const PUSH = [[0, 'on the beat'], [1, '16th early'], [2, '8th early'], [3, '16th triplet early'], [4, '8th triplet early']];
function chordTrack(g, song, redraw) {
  const meters = W.readMeterTrack(song).items, items = W.readChordTrack(song).items;
  const put = (list) => { W.setChords(song, list); mark(g, song); redraw(); };
  const change = (i, o) => put(items.map((e, k) => (k === i ? { ...e, ...o } : e)));
  return entries('Chord track', 'The chords the patterns follow. Beats are quarter notes.', ['Measure', 'Beat', 'Root', 'Type', 'On bass', 'Original bass chord', 'Push'], items.map((c, i) => {
    const at = chordPlace(meters, c.beat), beats = chordBeats(at.meter);
    const move = (measure, beat) => change(i, { beat: chordIndex(meters, measure, Math.min(beat, chordBeats(W.meterAt(meters, measure)) - 1)) });
    return { cells: [number(at.measure + 1, 1, 999, (v) => move(v - 1, at.beat), { 'aria-label': 'Measure' }), number(at.beat + 1, 1, beats, (v) => move(at.measure, v - 1), { 'aria-label': 'Beat' }),
      select(ROOTS, c.root, (v) => change(i, { root: v }), { 'aria-label': 'Root' }), select(TYPES, c.type, (v) => change(i, { type: v }), { 'aria-label': 'Type' }),
      select([[F.NO_BASS, '--'], ...ROOTS], c.bass, (v) => change(i, { bass: v }), { 'aria-label': 'On bass' }), select([[F.NO_BASS_CHORD, '--'], ...TYPES], c.bassType, (v) => change(i, { bassType: v }), { 'aria-label': 'Bass chord' }),
      select(PUSH, c.push, (v) => change(i, { push: v }), { 'aria-label': 'Push' })], remove: () => put(items.filter((_, k) => k !== i)) };
  }), () => { const last = items.at(-1); put([...items, last ? { ...last, beat: last.beat + chordBeats(chordPlace(meters, last.beat).meter), push: 0 } : { beat: 0, push: 0, root: 0, type: 1, bass: F.NO_BASS, bassType: F.NO_BASS_CHORD }]); });
}

function tempoMeter(g, song, redraw) {
  const meters = W.readMeterTrack(song).items, tempo = S.getField(song.setup, D.tempo) / 10, list = W.tempoList(song);
  const putT = (t, l) => { W.setTempos(song, t, l); W.forget(song); mark(g, song); redraw(); };
  const putM = (l) => { W.setMeters(song, l); mark(g, song); redraw(); };
  const bpm = (v, on) => number(v, 25, 300, on, { step: 0.1, 'aria-label': 'Tempo' });
  const n = (d, l) => setupNumber(g, song, d, 0, null, l), measure = (d, l) => number(S.getField(song.setup, d) + 1, 1, 999, (v) => { S.setField(song.setup, d, 0, v - 1); mark(g, song); }, { 'aria-label': l });
  return [
    card('Song', h('div.params', field('Tempo', bpm(tempo, (v) => putT(v, list))), field('Master volume', n(D.masterVolume, 'Master volume')), field('Master transpose', n(D.masterTranspose, 'Master transpose')), field('Play transpose', n(D.playTranspose, 'Play transpose')),
      field('Loop', check(!!S.getField(song.setup, D.loopOn), (v) => { S.setField(song.setup, D.loopOn, 0, v ? 1 : 0); mark(g, song); }, 'Loop')), field('Loop from measure', measure(D.loopFrom, 'Loop from')), field('Loop to measure', measure(D.loopTo, 'Loop to')))),
    entries('Tempo changes', 'Changes after the start.', ['Measure', 'Beat', 'Clock', 'Tempo'], list.map((e, i) => {
      const at = W.placeOf(meters, e.tick), move = (o) => putT(tempo, list.map((x, k) => (k === i ? { ...x, tick: W.tickOf(meters, { ...at, ...o }) } : x)));
      const m = F.meterOf(W.meterAt(meters, at.measure));
      return { cells: [number(at.measure + 1, 1, 999, (v) => move({ measure: v - 1 }), { 'aria-label': 'Measure' }), number(at.beat + 1, 1, m.num, (v) => move({ beat: v - 1 }), { 'aria-label': 'Beat' }), number(at.clock, 0, (F.PPQ * 4) / m.den - 1, (v) => move({ clock: v }), { 'aria-label': 'Clock' }),
        bpm(e.tempo, (v) => putT(tempo, list.map((x, k) => (k === i ? { ...x, tempo: v } : x))))], remove: () => putT(tempo, list.filter((_, k) => k !== i)) };
    }), () => { const last = list.at(-1), at = last ? W.placeOf(meters, last.tick).measure + 1 : 1; putT(tempo, [...list, { tick: W.tickOf(meters, { measure: at, beat: 0 }), tempo: last?.tempo ?? tempo }]); }),
    entries('Time signatures', 'Without an entry at measure 1 the song starts in 4/4. Notes stay where they are in time.', ['Measure', 'Time signature'], meters.map((e, i) => ({
      cells: [number(e.measure + 1, 1, 999, (v) => putM(meters.map((x, k) => (k === i ? { ...x, measure: v - 1 } : x))), { 'aria-label': 'Measure' }), select(METERS, e.meter, (v) => putM(meters.map((x, k) => (k === i ? { ...x, meter: v } : x))), { 'aria-label': 'Time signature' })],
      remove: () => putM(meters.filter((_, k) => k !== i)) })), () => { const last = meters.at(-1); putM([...meters, { measure: last ? Math.min(998, last.measure + 1) : 0, meter: last?.meter ?? 0x1c }]); }),
  ];
}

// ---- Outputs, voices -----------------------------------------------------------------------------------------------
function outputs(g, song) {
  const out = (d, i, list, l) => select(list, S.getField(song.setup, d, i), (v) => { putByte(song, d, i, v); W.forget(song); mark(g, song); }, { 'aria-label': `${l} ${i + 1}` });
  const row = (i) => [out(D.toTg, i, TG, 'To TG'), out(D.outA, i, OUT, 'MIDI OUT-A'), out(D.outB, i, OUT, 'MIDI OUT-B')];
  const cols = [['To TG', 'The part of the tone generator the track plays'], 'MIDI OUT - A', 'MIDI OUT - B'];
  return [
    card('Tracks 1-32', table(['Track', 'Name', ['Mute', 'The track is silent'], ['Thru', 'Play effects bypassed'], ...cols], Array.from({ length: 32 }, (_, i) => [i + 1, text(8, S.getField(song.setup, D.trackNames, i), (v) => { S.setField(song.setup, D.trackNames, i, v); W.forget(song); mark(g, song); }, `Name of track ${i + 1}`),
      mute(g, song, D.mutes, i, `Mute track ${i + 1}`), thru(g, song, D, i, `Track ${i + 1}`), ...row(i)]))),
    card('The pattern\'s tracks', table(['Track', 'Mute', ...cols], Array.from({ length: 16 }, (_, i) => [`Pattern track ${i + 1}`, mute(g, song, D.patternMutes, i, `Mute pattern track ${i + 1}`), ...row(32 + i)])),
      h('div.params', ['Pattern track', 'Chord track', 'Tempo track'].map((l, i) => field(`Mute ${l.toLowerCase()}`, mute(g, song, D.specialMutes, i, `Mute the ${l.toLowerCase()}`))))),
  ];
}
function mute(g, song, d, i, title) { const el = setupBit(g, song, d, i, title); el.addEventListener('change', () => W.forget(song)); return el; }

function voices(g, song, redraw) {
  const b = song.setup, at = (a, p) => S.PART_AT[a] + p;
  const num = (a, p, l, lo = 0, zero = 0) => number(b[at(a, p)] - zero, lo - zero, 127 - zero, (v) => { b[at(a, p)] = v + zero; mark(g, song); }, { 'aria-label': `${X.partLabel(p)} ${l}` });
  const pages = async (key) => (g.loadedKeys.has(key) && g.objectData[key] ? g.objectData[key] : loadObject(g, g.def.objects.find((o) => o.key === key)));
  const off = !g.connected;
  const fromLive = async () => {
    try { const s = { parts: await pages('parts'), effects: await pages('effects'), drums: await pages('drums') }, { lost } = W.setSongSounds(song, s); mark(g, song); redraw(); toast('The QY700\'s voices and effects are in the song', 'good'); await lines('Not in the song', lost); } catch (err) { g.error(err, 'Copy from the QY700'); }
  };
  const toLive = async () => {
    if (!(await confirmDialog('Send to the QY700', 'It replaces the parts, effects and drum setups the QY700 plays with now. Nothing is stored.', 'Send'))) return;
    try {
      const s = W.songSounds(song, { parts: await pages('parts'), drums: await pages('drums') });
      // a kit loads its own settings into a drum setup: the parts first
      for (const key of ['parts', 'effects', 'drums']) { g.setObjectData(key, s[key]); sendOut(g, X.objectMessages(key, s[key], g.ctx)); }
      await g.client.drain(); toast('Sent', 'good');
    } catch (err) { g.error(err, 'Send to the QY700'); }
  };
  return card('The song\'s voices', h('div.row', button('Copy from the QY700', fromLive, { disabled: off, title: 'The parts, effects and drum setups the QY700 plays with now' }), button('Send to the QY700', toLive, { disabled: off, title: 'Then edit every value on the live pages, and copy back' }), h('span.small.muted', EFFECT_NOTE)),
    table(['Part', 'Mode', 'Bank and voice', 'Volume', 'Pan', 'Reverb', 'Chorus', 'Variation', ['Note shift', 'Semitones']], Array.from({ length: X.PARTS }, (_, p) => [X.partLabel(p),
      select(X.PART_MODES, b[at(7, p)], (v) => { b[at(7, p)] = v; W.forget(song); mark(g, song); }, { 'aria-label': `${X.partLabel(p)} mode` }),
      voicePick(W.partVoice(song, p), (m, l, v) => { W.setPartVoice(song, p, m, l, v); mark(g, song); redraw(); }, X.partLabel(p)),
      num(0x0b, p, 'volume'), select(PAN, b[at(0x0e, p)], (v) => { b[at(0x0e, p)] = v; mark(g, song); }, { 'aria-label': `${X.partLabel(p)} pan` }), num(0x13, p, 'reverb'), num(0x12, p, 'chorus'), num(0x14, p, 'variation'),
      number(b[at(8, p)] - 64, -24, 24, (v) => { b[at(8, p)] = v + 64; mark(g, song); }, { 'aria-label': `${X.partLabel(p)} note shift` })])));
}

// ---- The page ------------------------------------------------------------------------------------------------------
export function songPage(root, g) {
  return filesPage(root, g, (box, render, undo) => {
    const song = current(g, 'songs');
    if (!song) { box.append(nothingOpen(g, 'songs', 'Song')); return null; }
    const w = work(g);
    const head = pageHead(g, 'songs', { title: 'Song', undo, name: text(12, W.nameOf('songs', song), (v) => { S.setField(song.setup, D.name, 0, v); W.forget(song); mark(g, song); refresh(g); }, 'Song name'),
      buttons: [button('New', () => addNew(g, 'songs')), button(['file-import', 'Open MIDI file'], () => openFiles(g, '.mid,.midi,.esq'), { title: 'Open a MIDI file as a new song' }), button(['file-export', 'Save MIDI file'], () => { const r = W.songToMidi(song); saveMidi(g, W.nameOf('songs', song), r.bytes, r.report); }, { title: 'Save as a MIDI file, as the QY700 writes it' })] });
    box.append(head.el, tabs(g, 'song', [['tracks', 'Tracks'], ['outputs', 'Names and outputs'], ['effects', 'Play effects'], ['drums', 'Drum tables'], ['pattern', 'Pattern track'], ['chords', 'Chords'], ['tempo', 'Tempo and meter'], ['voices', 'Voices']], render));
    const t = w.tabs.song;
    if (t === 'tracks') { const pane = w.pane = groovePane(g, song, grooveOf(g, { label: W.itemLabel('songs', song), open: () => W.songPattern(song), keep: (p) => { W.keepSongPattern(song, p); mark(g, song); }, sounds: songSoundsFor(song), undo: PAGE_UNDO })); box.append(card(null, pane.el)); }
    else if (t === 'outputs') box.append(...outputs(g, song));
    else if (t === 'effects') box.append(h('p.small.muted', 'The QY700 applies these as it plays; the notes stay as recorded.'), ...playEffects(g, song, D, trackNames(song), false));
    else if (t === 'drums') box.append(drumTables(g, song, D, render), userTemplate(g, song, D, render));
    else if (t === 'pattern') box.append(patternTrack(g, song, render));
    else if (t === 'chords') box.append(chordTrack(g, song, render));
    else if (t === 'tempo') box.append(...tempoMeter(g, song, render));
    else box.append(voices(g, song, render));
    return { destroy() { const p = w.pane; w.pane = null; p?.destroy(); head.destroy?.(); } };
  }, 'songs', 'song');
}
