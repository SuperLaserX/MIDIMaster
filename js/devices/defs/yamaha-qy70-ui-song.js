// Yamaha QY70: the Song page, on a copy of a song (yamaha-qy70-ui.js): the 16 tracks in the note editors, the pattern, chord,
// tempo and meter tracks, the play effects, and the song's own voices and effects.

import { h, toast, confirmDialog } from '../../core/ui/dom.js';
import { sendOut, loadObject } from '../generic/objects.js';
import { button, card, check, field, lines, number, select, table, text, voicePick } from './yamaha-qy700-ui.js';
import { grooveOf, groovePane, METERS, ROOTS, TYPES } from './yamaha-qy700-ui-tracks.js';
import { chordBeats, chordIndex, chordPlace } from './yamaha-qy700-smf.js';
import * as F from './yamaha-qy700-files.js';
import { CHORD_TEMPLATES, DRUM_TABLES, GROOVES, PRESET_STYLES } from './yamaha-qy70-data.js';
import * as Q from './yamaha-qy70-format.js';
import { noteEdit } from './yamaha-qy70-seq.js';
import * as W from './yamaha-qy70-work.js';
import * as X from './yamaha-qy70-xg.js';
import { addNew, current, itemsPage, mark, nothingOpen, openFiles, pageHead, refresh, saveMidi, setupBit, setupNumber, setupSelect, tabs, work, PAGE_UNDO } from './yamaha-qy70-ui.js';

const D = Q.SONG_FIELDS;
export const PAN = Array.from({ length: 128 }, (_, v) => [v, X.panText(v)]);
export const LISTS = { banks: W.BANKS.map(([v, l]) => [v, l]), voices: W.voiceOptions };
const PLAYS = 'The editor plays on the QY70\'s own parts over MIDI: it gives the parts these voices first and puts the parts back at Stop.';
/** What the QY700's note editors need to know of the QY70. */
export const UNIT = { X, kitMap: W.kitMap, plays: PLAYS, note: `${PLAYS} Play effects and patterns play only on the QY70.` };
const track = (i) => `Track ${i + 1}`;

/** The song's voices on the live parts for the editor's playback: only the parts whose tracks have notes. */
export const songSoundsFor = (song) => (live) => {
  const p = W.songPattern(song), used = p.parts.filter((x) => p.events.some((e) => e.part === x.key && e.note !== undefined)).map((x) => x.part);
  return { parts: W.songSounds(song, { parts: live }).parts, used };
};

// ---- Measure tracks ------------------------------------------------------------------------------------------------
/** Rows of controls with add and remove. rows: [{ cells, remove }]. */
const entries = (title, note, columns, rows, add, more = null) => card(title, note ? h('p.small.muted', note) : null, more,
  rows.length ? table([...columns, ''], rows.map((r) => [...r.cells, h('td.row.slot-btns', button(['xmark'], r.remove, { title: 'Remove', 'aria-label': 'Remove' }))])) : h('p.small.muted', 'Nothing here yet.'), h('div.row', button('Add', add)));

function patternTrack(g, song, redraw) {
  const w = work(g), items = W.readPatternTrack(song).items;
  const put = (list) => { W.setPatterns(song, list); mark(g, song); redraw(); };
  const change = (i, o) => put(items.map((e, k) => (k === i ? { ...e, ...o } : e)));
  const nameOf = (no) => { const x = w.styles.find((s) => s.no === no); return x ? Q.nameOf(x) : w.lists?.styles[no]?.name ?? ''; };
  const styles = [[undefined, '(as before)'], [126, 'Off'], [127, 'End'], ...PRESET_STYLES.map((_, i) => [128 + i, W.styleText(128 + i)]), ...Array.from({ length: Q.STYLES }, (_, no) => [no, `${W.styleText(no)} ${nameOf(no)}`.trim()])];
  const sections = [[undefined, '(as before)'], ...Q.SECTION_NAMES.map((l, i) => [i, l]), [127, 'Blank']];
  return entries('Pattern track', 'Which style and section play from which measure.', ['Measure', 'Style', 'Section'], items.map((e, i) => ({
    cells: [number(e.measure + 1, 1, 999, (v) => change(i, { measure: v - 1 }), { 'aria-label': 'Measure' }), select(styles, e.style, (v) => change(i, { style: v }), { 'aria-label': 'Style' }), select(sections, e.section, (v) => change(i, { section: v }), { 'aria-label': 'Section' })],
    remove: () => put(items.filter((_, k) => k !== i)),
  })), () => { const last = items.at(-1); put([...items, { measure: last ? Math.min(998, last.measure + 4) : 0, style: last ? undefined : 128, section: last?.section ?? 1 }]); },
  h('div.params', field('Pattern volume', setupNumber(g, song, D.patternVolume, 0, 'Pattern volume')), field('Mute the pattern track', setupBit(g, song, D.specialMutes, 0, 'Mute the pattern track'))));
}

const PUSH = [[0, 'on the beat'], [1, '16th early'], [2, '8th early']];
function chordTrack(g, song, redraw) {
  const meters = W.readMeterTrack(song).items, items = W.readChordTrack(song).items, own = Q.getField(song.setup, D.template) > 98;
  const put = (list) => { W.setChords(song, list); mark(g, song); redraw(); };
  const change = (i, o) => put(items.map((e, k) => (k === i ? { ...e, ...o } : e)));
  const from = card('Chords from', h('div.params', field('Chord source', setupSelect(g, song, D.template, 0, [[255, 'The chord track below'], ...CHORD_TEMPLATES.map((t, i) => [i, `Template ${String(i + 1).padStart(2, '0')} ${t}`])], 'Chord source', redraw))),
    own ? null : h('p.small.muted', 'A template plays now: the chord track below is kept, but silent.'));
  return [from, entries('Chord track', 'The chords the patterns follow. Beats are quarter notes.', ['Measure', 'Beat', 'Root', 'Type', 'On bass', 'Push'], items.map((c, i) => {
    const at = chordPlace(meters, c.beat), beats = chordBeats(at.meter);
    const move = (measure, beat) => change(i, { beat: chordIndex(meters, measure, Math.min(beat, chordBeats(W.meterAt(meters, measure)) - 1)) });
    return { cells: [number(at.measure + 1, 1, 999, (v) => move(v - 1, at.beat), { 'aria-label': 'Measure' }), number(at.beat + 1, 1, beats, (v) => move(at.measure, v - 1), { 'aria-label': 'Beat' }),
      select(ROOTS, c.root, (v) => change(i, { root: v }), { 'aria-label': 'Root' }), select(TYPES, c.type, (v) => change(i, { type: v }), { 'aria-label': 'Type' }),
      select([[F.NO_BASS, '--'], ...ROOTS], c.bass, (v) => change(i, { bass: v }), { 'aria-label': 'On bass' }),
      select(PUSH, c.push, (v) => change(i, { push: v }), { 'aria-label': 'Push' })], remove: () => put(items.filter((_, k) => k !== i)) };
  }), () => { const last = items.at(-1); put([...items, last ? { ...last, beat: last.beat + chordBeats(chordPlace(meters, last.beat).meter), push: 0 } : { beat: 0, push: 0, root: 0, type: 1, bass: F.NO_BASS, bassType: F.NO_BASS_CHORD }]); })];
}

function tempoMeter(g, song, redraw) {
  const meters = W.readMeterTrack(song).items, tempo = Q.getField(song.setup, D.tempo) / 10, list = W.tempoList(song);
  const putT = (t, l) => { W.setTempos(song, t, l); W.forget(song); mark(g, song); redraw(); };
  const putM = (l) => { W.setMeters(song, l); mark(g, song); redraw(); };
  const bpm = (v, on) => number(v, 25, 300, on, { step: 0.1, 'aria-label': 'Tempo' });
  const put1 = (d, v) => { Q.setField(song.setup, d, 0, v); mark(g, song); };
  return [
    card('Song', h('div.params', field('Tempo', bpm(tempo, (v) => putT(v, list))), field('Mute the tempo track', setupBit(g, song, D.specialMutes, 2, 'Mute the tempo track')), field('Master volume', setupNumber(g, song, D.masterVolume, 0, 'Master volume')),
      field('Transpose', setupNumber(g, song, D.playTranspose, 0, 'Transpose'), 'TRNS on the Song page, in semitones'),
      field('Jump measure set', check(!!Q.getField(song.setup, D.jumpSet), (v) => put1(D.jumpSet, v ? 1 : 0), 'Jump measure set')), field('Jump to measure', number(Q.getField(song.setup, D.jump) + 1, 1, 999, (v) => put1(D.jump, v - 1), { 'aria-label': 'Jump to measure' }), 'JUMP on the Song page'))),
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

// ---- Play effects (a song's 16 or a style's 8 tracks) -----------------------------------------------------------------
const TEMPLATES = [[0, 'Off'], ...GROOVES.map((n, i) => [i + 1, `${i + 1} ${n}`])], TABLES = [[0, 'Off'], ...DRUM_TABLES.map((n, i) => [i + 1, `${i + 1} ${n}`])];
export const playEffects = (g, item, fields, names) => card('Play effects', h('p.small.muted', 'The QY70 applies these as it plays; the notes stay as recorded.'),
  table(['Track', ['Thru', 'On: this track plays without its play effects'], 'Groove template', ['Timing %', '0-200'], ['Velocity %', '0-200'], ['Drum table', 'Moves a drum track to other instruments, or mutes them']], names.map((n, i) => [n,
    setupBit(g, item, fields.effectsThru, i, `${n}: play effects bypassed`), setupSelect(g, item, fields.grooveTemplate, i, TEMPLATES, `${n} groove template`),
    setupNumber(g, item, fields.grooveTiming, i, `${n} timing`), setupNumber(g, item, fields.grooveVelocity, i, `${n} velocity`), setupSelect(g, item, fields.drumTable, i, TABLES, `${n} drum table`)])));

// ---- Voices ----------------------------------------------------------------------------------------------------------
/** The live pages' data, read when they are not yet. */
export const live = async (g, key) => (g.loadedKeys.has(key) && g.objectData[key] ? g.objectData[key] : loadObject(g, g.def.objects.find((o) => o.key === key)));
export const run = (g, what, fn) => async () => { try { await fn(); } catch (err) { g.error(err, what); } };
/** Send live data to the unit and show it on the live pages. */
export async function toLive(g, sounds) {
  for (const [key, data, part = (l) => l] of sounds) { g.setObjectData(key, data); sendOut(g, part(X.objectMessages(key, data, g.ctx))); }
  noteEdit(g.ctx);
  await g.client.drain(); toast('Sent', 'good');
}
function voices(g, song, redraw) {
  const off = !g.connected, n = (d, p, l) => setupNumber(g, song, d, p, `Part ${p + 1} ${l}`);
  const copy = run(g, 'Copy from the QY70', async () => { const { lost } = W.setSongSounds(song, { parts: await live(g, 'parts'), effects: await live(g, 'effects'), drums: await live(g, 'drums') }); mark(g, song); redraw(); toast('The QY70\'s voices and effects are in the song', 'good'); await lines('Not in the song', lost); });
  const send = run(g, 'Send to the QY70', async () => {
    if (!(await confirmDialog('Send to the QY70', 'It replaces the parts, effects and drum setups the QY70 plays with now, also in the song it shows.', 'Send'))) return;
    const s = W.songSounds(song, { parts: await live(g, 'parts'), drums: await live(g, 'drums') });
    await toLive(g, [['parts', s.parts], ['effects', s.effects], ['drums', s.drums]]); // the parts first: a kit loads its own drum setup
  });
  return card('The song\'s voices', h('div.row', button('Copy from the QY70', copy, { disabled: off, title: 'The parts, effects and drum setups the QY70 plays with now' }), button('Send to the QY70', send, { disabled: off, title: 'Then edit every value on the live pages, and copy back' }),
    h('span.small.muted', 'The pages System, Effects, Parts and Drum setup are live; these buttons copy between them and this song.')),
  table(['Part', 'Mode', 'Bank and voice', 'Volume', 'Pan', 'Reverb', 'Chorus', 'Variation', ['Dry', 'Dry level'], 'Cutoff', 'Resonance', 'Attack', 'Decay', 'Release', ['Bend', 'Pitch bend range in semitones']], Array.from({ length: Q.TRACKS }, (_, p) => [String(p + 1).padStart(2, '0'),
    select(X.PART_MODES, Q.getField(song.setup, D.partMode, p), (v) => { W.setPartMode(song, p, v); mark(g, song); redraw(); }, { 'aria-label': `Part ${p + 1} mode` }),
    voicePick({ msb: Q.getField(song.setup, D.bankMsb, p), lsb: Q.getField(song.setup, D.bankLsb, p), pgm: Q.getField(song.setup, D.program, p) }, (m, l, v) => { W.setPartVoice(song, p, m, l, v); mark(g, song); redraw(); }, `Part ${p + 1}`, LISTS),
    n(D.volume, p, 'volume'), setupSelect(g, song, D.pan, p, PAN, `Part ${p + 1} pan`), n(D.reverb, p, 'reverb'), n(D.chorus, p, 'chorus'), n(D.variation, p, 'variation'), n(D.dry, p, 'dry level'),
    n(D.cutoff, p, 'cutoff'), n(D.resonance, p, 'resonance'), n(D.attack, p, 'attack'), n(D.decay, p, 'decay'), n(D.release, p, 'release'), n(D.bendRange, p, 'bend range')])));
}
const mixer = (g, song) => card('Tracks', table(['Track', 'Voice', 'Mute', 'Notes'], W.songPattern(song).parts.map((x, i) => [track(i), x.sound.label, setupBit(g, song, D.mutes, i, `Mute track ${i + 1}`, () => W.forget(song)), String(W.songPattern(song).events.filter((e) => e.part === x.key && e.note !== undefined).length)])));

// ---- The page ------------------------------------------------------------------------------------------------------
export function songPage(root, g) {
  return itemsPage(root, g, (box, render, undo) => {
    const song = current(g, 'songs');
    if (!song) { box.append(nothingOpen(g, 'songs', 'Song')); return null; }
    const w = work(g);
    const head = pageHead(g, 'songs', { title: 'Song', undo, name: text(8, Q.nameOf(song), (v) => { Q.setField(song.setup, D.name, 0, v); W.forget(song); mark(g, song); refresh(g); }, 'Song name'),
      buttons: [button('New', () => addNew(g, 'songs')), button(['file-import', 'Open MIDI file'], () => openFiles(g, '.mid,.midi'), { title: 'Open a MIDI file as a new song' }), button(['file-export', 'Save MIDI file'], () => { const r = W.songToMidi(song); saveMidi(Q.nameOf(song), r.bytes, r.report); }, { title: 'Save as a MIDI file' })] });
    box.append(head.el, tabs(g, 'song', [['tracks', 'Tracks'], ['pattern', 'Pattern track'], ['chords', 'Chords'], ['tempo', 'Tempo and meter'], ['voices', 'Voices'], ['effects', 'Play effects'], ['mutes', 'Mutes']], render));
    const t = w.tabs.song;
    if (t === 'tracks') {
      const pane = groovePane(g, song, grooveOf(g, { label: W.itemLabel(song), open: () => W.songPattern(song), keep: (p) => { W.keepSongPattern(song, p); mark(g, song); }, sounds: songSoundsFor(song), unit: UNIT, undo: PAGE_UNDO }), w.grooves);
      w.pane = pane;
      box.append(card(null, pane.el));
    } else if (t === 'pattern') box.append(patternTrack(g, song, render));
    else if (t === 'chords') box.append(...chordTrack(g, song, render));
    else if (t === 'tempo') box.append(...tempoMeter(g, song, render));
    else if (t === 'voices') box.append(voices(g, song, render));
    else if (t === 'effects') box.append(playEffects(g, song, D, Array.from({ length: Q.TRACKS }, (_, i) => track(i))));
    else box.append(mixer(g, song));
    return { destroy() { const p = w.pane; w.pane = null; p?.destroy(); head.destroy(); } };
  }, 'songs', 'song');
}
