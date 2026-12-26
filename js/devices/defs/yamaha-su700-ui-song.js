// Yamaha SU700: the Song page: the settings of its tracks, notes, recorded knob movements, tempo, scenes and MIDI (songs on disk).

import { h, toast, downloadBlob, safeFileName, confirmDialog } from '../../core/ui/dom.js';
import { writeSmf } from '../../core/midi/smf.js';
import { groovePane } from './yamaha-qy700-ui-tracks.js';
import { card, button, field, select, number, table } from './yamaha-disk-ui.js';
import { entries, measureInput } from './yamaha-remix-ui-song.js';
import { PAGE_UNDO } from './yamaha-item-undo.js';
import * as F from './yamaha-su700-files.js';
import * as P from './yamaha-su700-params.js';
import * as W from './yamaha-su700-work.js';
import { work, mark, filesPage, songHead, tabs } from './yamaha-su700-ui.js';

const { T, C, FN } = F;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const KEYS = Array.from({ length: 128 }, (_, k) => [k, `${NOTE_NAMES[k % 12]}${Math.floor(k / 12) - 2}`]); // 60 = C3
const CC = [[0, 'Off'], ...Array.from({ length: 119 }, (_, i) => [i + 1, String(i + 1)])];
const nameOf = (item, t) => `${F.trackName(t)} ${F.sampleName(item.song.tracks[t]).trimEnd()}`;

// ---- Tracks ----------------------------------------------------------------------------------------------------------------
function tracks(g, item, redraw) {
  const used = W.usedTracks(item);
  if (!used.length) return [card(null, h('p.small.muted', 'No track has a sample yet: add them on the Samples page.'))];
  const pick = (t, key, options, what, then) => select(options, F.get(item.song.tracks[t], T[key]), (v) => { F.set(item.song.tracks[t], T[key], v); mark(g, item); then?.(v); }, { 'aria-label': `${F.trackName(t)} ${what}` });
  const length = (t) => (F.kindOf(t) === 'free' ? '' : F.kindOf(t) === 'loop' ? h('span', { title: 'From the length of the sample' }, `${F.get(item.song.tracks[t], T.length)}`)
    : number(F.get(item.song.tracks[t], T.length), 1, 128, async (v) => { const l = W.notesList(item, t); if (l?.events.some((e) => e.pos >= v * 4) && !(await confirmDialog('Shorter loop', `The events of ${F.trackName(t)} after beat ${v} are removed.`, 'Shorten', true))) { redraw(); return; } W.setLength(item, t, v); mark(g, item); }, { 'aria-label': `${F.trackName(t)} loop length` }));
  // one channel plays one track: the unit moves it too
  const receive = (t) => pick(t, 'receive', P.CHANNELS, 'receive channel', (v) => { if (v === 16) return; let n = 0; item.song.tracks.forEach((b, k) => { if (k !== t && F.get(b, T.receive) === v) { F.set(b, T.receive, 16); n++; } }); if (n) { toast(`Channel ${v + 1} plays only one track: it is off on the other one.`); redraw(); } });
  return [
    card('Tracks', table(['Track', ['Loop (beats)', 'How many beats a composed loop has, 1 to 128'], ['Mode', 'Slice keeps the pitch when the tempo changes; Change pitch does not'], 'Filter', 'LFO wave', ['Output', 'The assignable outputs need the I/O expansion board'], ['Assign', 'Single: a new note ends the last one']],
      used.map((t) => [nameOf(item, t), length(t), pick(t, 'mode', F.kindOf(t) === 'loop' ? P.MODES.loop : P.MODES.other, 'mode'), pick(t, 'filter', P.FILTERS, 'filter type'), pick(t, 'lfoWave', P.WAVES, 'LFO wave'), pick(t, 'output', P.OUTPUTS, 'output'), pick(t, 'assign', P.ASSIGN, 'assign')]))),
    card('Pads, ribbon and MIDI', table(['Track', 'Pad does', 'Ribbon moves', ['MIDI in', 'Any note on this channel plays the track; controllers move its values'], ['MIDI out', 'The channel its pad sends on'], ['Note out', 'The note its pad sends']],
      used.map((t) => [nameOf(item, t), pick(t, 'pad', P.PADS, 'pad function'), pick(t, 'ribbon', P.RIBBON, 'ribbon function'), receive(t), pick(t, 'transmit', P.CHANNELS, 'transmit channel'), pick(t, 'note', KEYS, 'transmit note')]))),
  ];
}

// ---- Notes -----------------------------------------------------------------------------------------------------------------
const PLAYS = 'The notes go to the MIDI channel each track receives on (Song page, Tracks). The SU700 must have this song loaded and play the same track on that channel; tracks with MIDI in Off are silent.';
function notes(g, item, redraw) {
  const w = work(g), groups = W.noteGroups(item);
  if (!groups.length) return { cards: [card(null, h('p.small.muted', 'Only CL and FR tracks have notes. Put a sample on one on the Samples page.'))] };
  const group = groups.find((x) => x.key === w.at.group) ?? groups[0];
  const gr = { groove: {
    ppq: W.PPQ,
    patterns: { label: 'Notes', banks: [['x', group.label]], count: 1, slotLabel: () => group.label, embedded: true, undo: PAGE_UNDO, window: { bars: 8 }, open: () => W.groupPattern(item, group), keep: (_api, _bank, _i, p) => { const was = group.beats; W.keepGroup(item, group, p); mark(g, item); if (group.beats !== was) { w.at.group = `c${group.beats}`; redraw(); } }, writable: () => true,
      lengths: (p) => (group.beats ? Array.from({ length: 32 }, (_, i) => [i + 1, `${i + 1} measure${i ? 's' : ''}`]) : Array.from({ length: Math.max(64, Math.ceil(p.length / W.PPQ / 4) + 32) }, (_, i) => [i + 1, `${i + 1} measure${i ? 's' : ''}`])) },
    kits: (key) => { const t = Number(key.slice(1)); return { key, label: nameOf(item, t), map: [{ note: W.NOTE, sound: nameOf(item, t), label: nameOf(item, t) }] }; },
    transport: { tempo: { min: 40, max: 299.9 }, unit: false, clock: 'none', note: PLAYS }, preview: { label: 'Editor plays', note: PLAYS, channel: (part) => part.channel ?? null }, record: { trRec: true, tracker: true },
  } };
  (w.at.panes ??= new WeakMap()).has(item) || w.at.panes.set(item, {});
  const keys = w.at.panes.get(item), key = (keys[group.key] ??= {});
  const pane = groovePane(g, key, gr, w.grooves);
  return { pane, cards: [card(null, groups.length > 1 ? h('div.row', field('Edit', select(groups.map((x) => [x.key, x.label]), group.key, (v) => { w.at.group = v; redraw(); }))) : null, h('p.small.muted', group.beats ? 'These loops repeat while their tracks are on. Loops of another length have their own entry; the length of one track is on the tab Tracks.' : 'Each note plays the sample of its track once.'), pane.el)] };
}

// ---- Recorded movements ------------------------------------------------------------------------------------------------------
const SIMPLE = P.PARAMS.filter((p) => p.fn).map((p) => ({ fn: p.fn, label: p.label, min: p.min, max: p.max, options: p.options, text: p.text, zero: p.zero }));
const OTHERS = [{ fn: FN.mute, label: 'On / mute', options: [[0, 'On'], [1, 'Mute']] }, { fn: FN.restart, label: 'Loop restart', none: true }, { fn: FN.roll, label: 'Roll', roll: true }, { fn: FN.rollOff, label: 'Roll end', none: true }, { fn: FN.effect, label: 'Effect send', effect: true }, { fn: FN.scene, label: 'Scene', options: P.SCENES }];
const FUNCTIONS = new Map([...SIMPLE, ...OTHERS].map((x) => [x.fn, x]));
const PAGE = 64;
function movements(g, item, redraw) {
  const w = work(g), places = [['master', 'Master'], ['audio', 'Audio in'], ...W.usedTracks(item).map((t) => [t, nameOf(item, t)])];
  if (!places.some(([k]) => k === w.at.moves)) w.at.moves = places.at(places.length > 2 ? 2 : 0)[0];
  const at = w.at.moves, list = W.controlList(item, at), shown = list?.events.filter((e) => e.fn !== FN.on && e.fn !== FN.off) ?? [], rest = list?.events.filter((e) => e.fn === FN.on || e.fn === FN.off) ?? [];
  const pages = Math.max(1, Math.ceil(shown.length / PAGE)), page = Math.min(w.at.movesPage ?? 0, pages - 1);
  const put = (l) => { W.setEvents(item, list, [...rest, ...l]); mark(g, item); redraw(); }, change = (e, o) => put(shown.map((x) => (x === e ? { ...x, ...o } : x)));
  const allowed = [...FUNCTIONS.values()].filter((x) => (at === 'master' ? [FN.level, FN.pan, FN.eqHigh, FN.eqLow, FN.eqHighFreq, FN.eqLowFreq, FN.mute, FN.scene].includes(x.fn) : at === 'audio' ? [FN.level, FN.pan, FN.mute, FN.effect].includes(x.fn) : x.fn !== FN.scene)).map((x) => [x.fn, x.label]);
  const value = (e) => {
    const f = FUNCTIONS.get(e.fn), label = { 'aria-label': 'Value' };
    if (!f) return h('span.small.muted', `${e.fn}: ${e.value}`);
    if (f.none) return '';
    if (f.roll) return h('span.row', select(P.ROLLS.map((t, i) => [i, t]), e.value >> 8, (v) => change(e, { value: (v << 8) | (e.value & 255) }), { 'aria-label': 'Roll step' }), number(e.value & 127, 1, 127, (v) => change(e, { value: (e.value & 0xff00) | v }), { 'aria-label': 'Roll velocity' }));
    if (f.effect) return h('span.row', select([0, 1, 2].map((i) => [i, `Effect ${i + 1}`]), e.value >> 8, (v) => change(e, { value: (v << 8) | (e.value & 255) }), { 'aria-label': 'Effect' }), number(e.value & 127, 0, 127, (v) => change(e, { value: (e.value & 0xff00) | v }), label));
    const v = P.eventValue(e.fn, e.value), set = (x) => change(e, { value: P.toEvent(e.fn, x, e.value) });
    if (f.options) return select(f.options, v, set, label);
    const zero = f.zero ?? 0;
    return number(v - zero, f.min - zero, f.max - zero, (x) => set(x + zero), label);
  };
  const cells = (e) => {
    const p = W.placeOf(item, e.pos), move = (o) => { const q = { ...p, ...o }; change(e, { pos: Math.max(0, Math.min(0xfffe, W.measureStart(item, q.measure) + q.beat * 4 + q.sixteenth)) }); };
    return [measureInput(p.measure, (v) => move({ measure: v })), number(p.beat + 1, 1, 4, (v) => move({ beat: v - 1 }), { 'aria-label': 'Beat' }), number(p.sixteenth + 1, 1, 4, (v) => move({ sixteenth: v - 1 }), { 'aria-label': 'Sixteenth' }), number(e.tick, 0, 255, (v) => change(e, { tick: v }), { 'aria-label': 'Tick' }),
      select(allowed.some(([k]) => k === e.fn) ? allowed : [...allowed, [e.fn, FUNCTIONS.get(e.fn)?.label ?? `(${e.fn})`]], e.fn, (fn) => change(e, { fn, value: fn === FN.timing ? 2 : FUNCTIONS.get(fn)?.zero ?? 0 }), { 'aria-label': 'What moves' }), value(e)];
  };
  const first = allowed[0][0];
  return [card(null, h('div.row', field('Track', select(places, at, (v) => { w.at.moves = v; w.at.movesPage = 0; redraw(); })), pages > 1 ? field('Page', select(Array.from({ length: pages }, (_, i) => [i, `${i + 1} of ${pages}`]), page, (v) => { w.at.movesPage = v; redraw(); })) : null,
    shown.length ? button('Clear all', async () => { if (await confirmDialog('Clear the movements', `Remove all ${shown.length} recorded movements of this track? Notes stay.`, 'Clear', true)) put([]); }) : null)),
  entries('Recorded movements', 'Knobs, mutes, rolls and scenes that the SU700 recorded or plays from here. A tick is a 256th of a sixteenth note.', ['Measure', 'Beat', 'Sixteenth', 'Tick', 'What', 'Value'], shown.slice(page * PAGE, (page + 1) * PAGE).map((e) => ({ cells: cells(e), remove: () => put(shown.filter((x) => x !== e)) })),
    () => { const last = shown.at(-1); w.at.movesPage = Math.floor(shown.length / PAGE); put([...shown, { pos: last ? Math.min(0xfffe, last.pos + 4) : 0, tick: 0, fn: last && allowed.some(([k]) => k === last.fn) ? last.fn : first, value: last?.value ?? 100 }]); })];
}

// ---- Tempo, meter, markers, scenes, MIDI ---------------------------------------------------------------------------------------
function tempo(g, item, redraw) {
  const meters = W.metersOf(item), put = (l) => { W.setMeters(item, l); mark(g, item); redraw(); }, c = item.song.common;
  const byte = (label, at, max, title) => field(label, number(c[at], 0, max, (v) => { c[at] = v; mark(g, item); }, { 'aria-label': label }), title);
  return [card('Song', h('div.params', field('Tempo', number(W.tempoOf(item), 40, 299.9, (v) => { W.setTempo(item, v); mark(g, item); }, { step: 0.1, 'aria-label': 'Tempo' })))),
    entries('Time signatures', 'A song starts in 4/4. The SU700 has 1/4 to 4/4.', ['Measure', 'Time signature'], meters.map((e, i) => ({ cells: [measureInput(W.placeOf(item, e.pos).measure, (v) => put(meters.map((x, k) => (k === i ? { ...x, pos: W.measureStart(item, v) } : x)))), select([1, 2, 3, 4].map((n) => [n, `${n}/4`]), e.beats, (v) => put(meters.map((x, k) => (k === i ? { ...x, beats: v } : x))), { 'aria-label': 'Time signature' })],
      remove: () => put(meters.filter((_, k) => k !== i)) })), () => put([...meters, { pos: meters.length ? meters.at(-1).pos + meters.at(-1).beats * 4 : 0, beats: 3 }])),
    card('Markers', h('p.small.muted', 'Places in the song to go to: the measure, empty where none is set.'), h('div.params', Array.from({ length: F.MARKERS }, (_, i) => {
      const m = W.markerOf(item, i), set = (v) => { W.setMarker(item, i, v); mark(g, item); redraw(); };
      return field(`Marker ${i + 1}`, m === null ? button('Set', () => set(0), { 'aria-label': `Set marker ${i + 1}` }) : h('span.row', measureInput(W.placeOf(item, m).measure, (v) => set(W.measureStart(item, v))), button(['xmark'], () => set(null), { title: 'Remove', 'aria-label': `Remove marker ${i + 1}` })));
    }))),
    card('MTC start', h('p.small.muted', 'The time code at which the song starts when the SU700 follows MTC.'), h('div.params', byte('Hours', C.mtc[0], 23), byte('Minutes', C.mtc[0] + 1, 59), byte('Seconds', C.mtc[0] + 2, 59), byte('Frames', C.mtc[0] + 3, 29)))];
}
function midi(g, item) {
  const c = item.song.common, at = C.controls[0];
  return [card('Controller numbers', h('p.small.muted', 'Which controller moves which value of a track, received and sent on the channels of the tab Tracks.'), h('div.params', F.CONTROLS.map((label, i) => field(label, select(CC, c[at + i], (v) => { c[at + i] = v; mark(g, item); }, { 'aria-label': `Controller for ${label}` })))))];
}

export function songPage(root, g) {
  return filesPage(root, g, (box, render, undo) => {
    const w = work(g), head = songHead(g, 'Song', undo, [button(['file-export', 'Save MIDI file'], () => { const m = W.toMidi(current()); if (m.tracks.length < 2) { toast('The song has no notes.', 'warn'); return; } downloadBlob(writeSmf(m), `${safeFileName(current().name)}.mid`, 'audio/midi'); }, { title: 'Save the notes as a MIDI file; composed loops repeat to the end of the song' })]), { item } = head, current = () => item;
    box.append(head.el);
    if (!item) return null;
    box.append(tabs(g, 'song', [['tracks', 'Tracks'], ['notes', 'Notes'], ['moves', 'Recorded movements'], ['tempo', 'Tempo and markers'], ['midi', 'Controllers']], render));
    const t = w.tabs.song;
    if (t === 'notes') { const n = notes(g, item, render); w.pane = n.pane ?? null; box.append(...n.cards); } else box.append(...(t === 'moves' ? movements(g, item, render) : t === 'tempo' ? tempo(g, item, render) : t === 'midi' ? midi(g, item) : tracks(g, item, render)));
    return { destroy() { const p = w.pane; w.pane = null; p?.destroy(); head.destroy?.(); } };
  }, 'song');
}
