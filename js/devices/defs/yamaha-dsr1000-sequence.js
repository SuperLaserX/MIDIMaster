// The DSR-1000's Sequencer page: what the sequencer recorder holds, as two lists of events that can be changed (the unit itself can only
// record them again). The bytes: yamaha-dsr1000-format.js, readTrack and writeTrack.
import { h } from '../../core/ui/dom.js';
import { icon } from '../../core/ui/icons.js';
import { noteName } from '../../core/music.js';
import * as M from './yamaha-dsr1000-format.js';
import { RHYTHMS } from './yamaha-dsr1000-data.js';

export const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
/** The chord kinds by number: what the unit writes for them, and their notes over the root. */
export const CHORDS = [['', [0, 4, 7]], ['m', [0, 3, 7]], ['7', [0, 4, 7, 10]], ['m7', [0, 3, 7, 10]], ['M7', [0, 4, 7, 11]], ['m7 b5', [0, 3, 6, 10]], ['7sus4', [0, 5, 7, 10]]];
const FIFTH = [' (root and fifth)', [0, 7]], NONE = 0xff;
const kindOf = (k) => (k === 14 ? FIFTH : CHORDS[k]);
export const chordText = (v) => (v === NONE ? 'No chord' : kindOf(v >> 4) ? `${ROOTS[v & 15]}${kindOf(v >> 4)[0]}` : `Chord ${v}`);
export const notesFor = (v) => (v === NONE ? [] : (kindOf(v >> 4)?.[1] ?? [0]).map((x) => 36 + (v & 15) + x));
const rhythmText = (v) => (v < 16 ? `A${v + 1} ${RHYTHMS[v]}` : `B${v - 15} user pattern`);
const s7 = (b) => ((b & 127) > 63 ? (b & 127) - 128 : b & 127);
/** A tempo event: a tempo, or so many steps of the TEMPO keys faster or slower. */
export const TEMPO_CHOICES = [...M.TEMPOS.map((bpm, i) => [(i + M.TEMPO_LOW) & 127, `${bpm} BPM`]), ...M.seq(40, (i) => i - 20).filter(Boolean).map((n) => [0x80 | n & 127, `${n > 0 ? '+' : ''}${n} step${Math.abs(n) === 1 ? '' : 's'}`])];
const tempoText = (v) => (v & 0x80 ? `${s7(v) > 0 ? '+' : ''}${s7(v)} steps` : `${M.TEMPOS[s7(v) - M.TEMPO_LOW] ?? '?'} BPM`);
const LEVELS = M.seq(128, (i) => [i, String(i)]);
/** The kinds of event of each track: [kind, name, choices of its value, start value]. */
export const KINDS = {
  rhythm: [
    ['rhythm', 'Rhythm', M.seq(32, (i) => [i, rhythmText(i)]), 0], ['tempo', 'Tempo', TEMPO_CHOICES, 0], ['volume', 'Rhythm volume', LEVELS, 100],
    ['fill', 'Fill in', [[1, 'On'], [0, 'Off']], 1], ['intro', 'Intro', null], ['ending', 'Ending', null], ['rit', 'Rit.', null],
  ],
  chord: [
    ['chord', 'Chord', [...[...CHORDS.keys(), 14].flatMap((k) => ROOTS.map((_, r) => [k * 16 + r, chordText(k * 16 + r)])), [NONE, 'No chord']], 0],
    ['volume', 'Chord volume', LEVELS, 100],
  ],
};
const kindRow = (track, kind) => KINDS[track].find(([k]) => k === kind);
export function eventText(track, e) {
  const [, name, choices] = kindRow(track, e.kind);
  if (!choices) return name;
  return `${name} ${choices.find(([v]) => v === e.value)?.[1] ?? (e.kind === 'tempo' ? tempoText(e.value) : e.value)}`;
}
/** A changed event: a new kind starts with its own value, a new chord gets its notes. */
export function changeEvent(track, e, patch) {
  const o = { ...e, ...patch };
  if (patch.kind && patch.kind !== e.kind) { const [, , choices, start] = kindRow(track, o.kind); if (!choices) delete o.value; else if (!('value' in patch)) o.value = start; }
  if (o.kind === 'chord' && (o.value !== e.value || !o.notes)) { o.notes = notesFor(o.value); o.bass = 7; delete o.code; }
  if (o.kind !== 'chord') { delete o.notes; delete o.code; delete o.bass; }
  return o;
}
export function sequenceWord(d) {
  const s = M.readSequence(d);
  if (!s) return 'damaged';
  const n = Math.ceil(Math.max(s.rhythm.end ?? 0, s.chord.end ?? 0) / M.TICKS);
  return n ? `${n} beat${n === 1 ? '' : 's'}, ${s.rhythm.events.length} rhythm and ${s.chord.events.length} chord events` : 'empty';
}
/** The whole memory with one track changed. */
export const withTrack = (d, track, t) => M.buildSequence({ ...M.readSequence(d), [track]: t });

const PAGE = 200;
const shown = { rhythm: PAGE, chord: PAGE };
let beats = 4; // the bars of the list: the unit counts beats only
/** The table of a track (a card's draw). put(bytes) makes the change. */
export function trackTable(track, data, put, say) {
  const s = M.readSequence(data);
  if (!s) return h('p.muted', 'This sequence is damaged.');
  const t = s[track], all = t.events;
  const save = (events, end = t.end) => { try { put(withTrack(data, track, { events, end: events.length ? end : null })); } catch (err) { say(err.message); } };
  const pick = (options, value, label, set, other) => {
    const el = h('select', { 'aria-label': label, title: label, onchange: () => set(Number.isNaN(Number(el.value)) ? el.value : Number(el.value)) },
      [...(options.some(([v]) => v === value) ? [] : [[value, other ?? String(value)]]), ...options].map(([v, l]) => h('option', { value: v }, l)));
    el.value = String(value);
    return el;
  };
  const bar = beats * M.TICKS, most = Math.floor(M.LAST_TICK / bar);
  const times = [[M.START, 'Start'], ...M.seq(bar, (x) => [x, `${Math.floor(x / M.TICKS) + 1}.${String(x % M.TICKS).padStart(2, '0')}`])];
  const barBox = (value, label, set, off = false) => { const el = h('input', { type: 'number', min: 1, max: most, value: off ? '' : value + 1, disabled: off, 'aria-label': label, title: label, style: 'width:70px', onchange: () => set(Math.max(0, Math.min(most - 1, (Math.round(Number(el.value)) || 1) - 1))) }); return el; };
  const rows = all.slice(0, shown[track]).map((e, i) => {
    const edit = (patch) => save(all.map((x, k) => (k === i ? changeEvent(track, x, patch) : x))), n = `event ${i + 1}`, [, , choices] = kindRow(track, e.kind);
    return h('tr',
      h('td', barBox(Math.floor(e.at / bar), `Bar of ${n}`, (b) => edit({ at: b * bar + e.at % bar }), e.at === M.START)),
      h('td', pick(times, e.at === M.START ? M.START : e.at % bar, `Beat of ${n}`, (x) => edit({ at: x === M.START ? x : Math.floor(Math.max(0, e.at) / bar) * bar + x }))),
      h('td', pick(KINDS[track].map(([k, l]) => [k, l]), e.kind, `Kind of ${n}`, (kind) => edit({ kind }))),
      h('td', choices ? pick(choices, e.value, `Value of ${n}`, (value) => edit({ value }), e.kind === 'tempo' ? tempoText(e.value) : undefined) : ''),
      track === 'chord' ? h('td.small', (e.notes ?? []).map((x) => noteName(x)).join(' ')) : null,
      h('td', h('button.btn.small.ghost', { type: 'button', 'aria-label': `Remove ${n}`, title: `Remove ${n}`, onclick: () => save(all.filter((_, k) => k !== i)) }, icon('trash'), 'Remove')));
  });
  const last = all.at(-1), next = !last ? M.START : last.at === M.START ? 0 : (Math.floor(last.at / bar) + 1) * bar;
  const add = () => save([...all, changeEvent(track, { at: next }, { kind: KINDS[track][0][0] })], Math.max(t.end ?? 0, Math.max(0, next) + bar));
  return h('div',
    h('div.table-wrap', { style: 'max-height:55vh' }, h('table.list', h('thead', h('tr', ['Bar', 'Beat', 'Event', 'Value', ...(track === 'chord' ? ['Notes'] : []), ''].map((x) => h('th', x)))), h('tbody', rows.length ? rows : h('tr', h('td.muted', { colspan: 6 }, 'Nothing recorded.'))))),
    h('div.row', { style: 'gap:10px;margin-top:8px;align-items:center;flex-wrap:wrap' },
      h('button.btn.small', { type: 'button', onclick: add, title: 'A new event a bar after the last one' }, icon('plus'), 'Add event'),
      t.end !== null ? h('label.small', 'Bars ', barBox(Math.ceil(t.end / bar) - 1, `Length of the ${track} track in bars`, (b) => save(all, (b + 1) * bar))) : null,
      pick([[4, '4 beats a bar'], [3, '3 beats a bar']], beats, 'Count the bars of this list so', (n) => { beats = n; put(null); }),
      all.length > shown[track] ? h('button.btn.small.ghost', { type: 'button', onclick: () => { shown[track] += PAGE; put(null); } }, `Show more (${all.length - shown[track]})`) : null,
      all.length ? h('button.btn.small.ghost', { type: 'button', onclick: () => save([], null) }, 'Clear track') : null));
}
