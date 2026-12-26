// Yamaha QY700: what the Song, Pattern and Phrases pages share: the note editors on a song or a phrase with the editor's own
// playback, and the tables of the play effects, the drum tables and the user groove template (a song and a style have the same).

import { h } from '../../core/ui/dom.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';
import { loadObject } from '../generic/objects.js';
import { barTicks } from '../generic/groove/model.js';
import { ctlOfMessage, ctlLabel } from './kurzweil-k2000-songgroove.js';
import * as F from './yamaha-qy700-files.js';
import * as S from './yamaha-qy700-setup.js';
import * as W from './yamaha-qy700-work.js';
import * as QY700_XG from './yamaha-qy700-xg.js';
import { eventMessages } from './yamaha-qy700-smf.js';
import { DRUM_GROUPS, GROOVES } from './yamaha-qy700-data.js';
import { work, mark, card, field, select, number, table, setupNumber, setupSelect, setupBit } from './yamaha-qy700-ui.js';

const X = QY700_XG, PS = X.PART_SIZE;
const PLAYS = 'The editor plays on the QY700\'s own parts over MIDI: it gives the parts these voices first and puts the parts back at Stop.';

// ---- The editor plays ---------------------------------------------------------------------------------------------
/**
 * What the parts play, given for the time the editor plays. sounds(live parts) -> { parts (the parts' data), used: [part] }.
 * A kit plays in mode DRUM, so the two drum setups stay as they are; a part that was on one loads its kit there again when it
 * is put back, so that setup goes back too. X: the unit's XG tables (the QY70 uses this too).
 */
export function previewOf(g, sounds, X = QY700_XG, note = PLAYS) {
  const obj = (key) => g.def.objects.find((o) => o.key === key);
  const live = async (key) => (g.objectData[key] && g.loadedKeys.has(key) ? g.objectData[key] : loadObject(g, obj(key)));
  /** The blocks of a part as bulk dumps. */
  const partBlocks = (parts, p, ctx) => X.objectMessages('parts', parts, ctx).slice(p * 2, p * 2 + 2);
  let back = null;
  return {
    label: 'Editor plays', note, preparing: 'Giving the parts their voices',
    channel: (part) => part.channel ?? null,
    knob: (_part, ctl, _value, ch, e) => (e.ctl === 'sysex' || e.ctl === 'code' ? [] : eventMessages(W.fromGroove(e), ch)),
    async prepare(api, _pattern, { current }) {
      const before = Uint8Array.from(await live('parts')), { parts, used } = sounds(before);
      if (!used.length || !current()) return false;
      const setups = [...new Set(used.map((p) => before[p * PS + 7]).filter((m) => m > 1))];
      const drums = setups.length ? Uint8Array.from(await live('drums')) : null;
      if (!current()) return false;
      const next = Uint8Array.from(parts);
      for (const p of used) { next[p * PS + 4] = p; if (next[p * PS + 7] > 1) next[p * PS + 7] = 1; }
      back = { before, used, setups, drums };
      for (const p of used) for (const m of partBlocks(next, p, api.ctx)) api.send(m);
      await g.client.drain();
      return true;
    },
    async finish(api) {
      if (!back) return;
      const { before, used, setups, drums } = back;
      back = null;
      for (const p of used) for (const m of partBlocks(before, p, api.ctx)) api.send(m);
      for (const s of setups) for (const m of X.objectMessages('drums', drums, api.ctx).slice((s - 2) * X.NOTES, (s - 1) * X.NOTES)) api.send(m);
      await g.client.drain();
    },
  };
}

// ---- The note editors ---------------------------------------------------------------------------------------------
const LABELS = { param: 'RPN / NRPN data', sysex: 'SysEx', code: 'Other event' };
/** The controllers a part uses, as lanes. */
function lanesOf(p, part) {
  const used = new Set([1]);
  for (const e of p?.events ?? []) if (e.part === part?.key && e.ctl !== undefined && !['prog', 'poly', 'param', 'sysex', 'code', 0, 32].includes(e.ctl)) used.add(e.ctl);
  return [...used].sort((a, b) => (typeof a === 'string') - (typeof b === 'string') || (a > b ? 1 : -1)).map((k) => ({ key: k, label: ctlLabel(k), min: 0, max: k === 'bend' ? 16383 : 127 }));
}
/** def.groove for one song or phrase. unit: the tables and texts of another unit with the same tracks (the QY70); preview: its own playback;
 *  undo: the page around it has the undo (generic/views/groove-pattern.js patterns.undo). */
export function grooveOf(g, { label, open, keep, sounds = null, maxBars = 999, unit = {}, undo }) {
  return { groove: {
    ppq: F.PPQ,
    patterns: { label: 'Events', banks: [['x', label]], count: 1, slotLabel: () => label, embedded: true, undo, window: { bars: 8 }, open, keep: (_api, _bank, _i, p) => keep(p), writable: () => true,
      lengths: (p) => { const n = Math.ceil(p.length / barTicks(p)); return Array.from({ length: Math.min(maxBars, Math.max(64, n + 32)) }, (_, i) => [i + 1, `${i + 1} measure${i ? 's' : ''}`]); } },
    kits: (kit) => (unit.kitMap ?? W.kitMap)(kit),
    transport: { tempo: { min: 25, max: 300 }, unit: false, clock: 'none', note: unit.note ?? `${PLAYS} Tracks to parts 17-32 and to MIDI OUT are silent here; play effects and patterns play only on the QY700.` },
    preview: unit.preview ?? previewOf(g, sounds, unit.X, unit.plays),
    motion: { controls: lanesOf },
    ctlLabel: (k) => LABELS[k] ?? ctlLabel(k),
    ctlRange: (k) => (k === 'bend' ? { min: 0, max: 16383 } : null),
    record: { live: { ctl: (_part, b) => ctlOfMessage(b), note: 'Notes and controllers go into the track.' }, trRec: true, tracker: true },
  } };
}
/** The editors as an element; what is chosen in them (track, view, measures) is kept with `key` in `kept`. */
export function groovePane(g, key, gr, kept = work(g).grooves) {
  const before = g.grooveState, st = kept.get(key) ?? {}, el = h('div');
  kept.set(key, st);
  if (st.pattern) { st.pattern.pattern = null; st.pattern.kits = {}; }
  g.grooveState = st;
  const v = grooveView(el, g, gr);
  return { el, reopen: () => v?.reopen?.(), get recording() { return !!v?.recording; }, destroy() { v?.destroy?.(); if (g.grooveState === st) g.grooveState = before; } };
}

// ---- Play effects -------------------------------------------------------------------------------------------------
const QUANTIZE = ['--', '32nd', '16th triplet', '16th', '8th triplet', '8th', 'Quarter triplet', 'Quarter', '16th + 16th triplet', '8th + 8th triplet'].map((t, v) => [v, t]);
const TEMPLATES = [[0, '--'], ...GROOVES.map((n, i) => [i + 1, `${i + 1} ${n}`]), [128, 'US User template']];
const SCALE = [50, 66, 75, 100, 133, 150, 200].map((p, v) => [v, `${p}%`]);
export const thru = (g, item, D, i, name) => setupBit(g, item, D.effectsThru, i, `${name}: play effects bypassed (P.FX Thru)`);
/** The groove quantize and the timing / velocity / transpose tables of a song's 32 or a style's 16 tracks. */
export function playEffects(g, item, D, names, isStyle) {
  const num = (d, i, l) => setupNumber(g, item, d, i, null, `${names[i]} ${l}`), pick = (d, i, o, l) => setupSelect(g, item, d, i, o, null, `${names[i]} ${l}`);
  return [
    card('Groove quantize', table(['Track', ['Thru', 'On: this track plays without its play effects'], 'Template', 'Quantize value', ['Strength %', '0-100'], ['Groove timing %', '0-200'], ['Groove gate time %', '0-200'], ['Groove velocity %', '0-200']],
      names.map((n, i) => [n, thru(g, item, D, i, n), pick(D.template, i, TEMPLATES, 'template'), pick(D.quantize, i, QUANTIZE, 'quantize value'), num(D.strength, i, 'strength'), num(D.grooveTiming, i, 'groove timing'), num(D.grooveGate, i, 'groove gate time'), num(D.grooveVelocity, i, 'groove velocity')]))),
    card('Clock shift, gate time, velocity, transpose', table(['Track', ['Clock shift', '-999 to 999 clocks (480 a quarter note)'], ['Gate time %', '0-200'], ['Velocity rate %', '0-200'], ['Velocity offset', '-99 to 99'], ['Drum table', 'Which drum table replaces the track\'s notes'], ['Transpose', 'Semitones'],
      ...(isStyle ? [['Beat shift', 'In 16th notes'], ['Scale time', 'Note times stretched'], ['Inversion transpose', '-64 to 63'], ['Open harmony', '-15 to 15']] : [])],
    names.map((n, i) => [n, num(D.clockShift, i, 'clock shift'), num(D.gateTime, i, 'gate time'), num(D.velocityRate, i, 'velocity rate'), num(D.velocityOffset, i, 'velocity offset'),
      pick(D.drumTable, i, [[0, '--'], ...Array.from({ length: 8 }, (_, t) => [t + 1, `Table ${t + 1}`])], 'drum table'), num(D.transpose, i, 'transpose'),
      ...(isStyle ? [num(D.beatShift, i, 'beat shift'), pick(D.scaleTime, i, SCALE, 'scale time'), num(D.inversion, i, 'inversion transpose'), num(D.openHarmony, i, 'open harmony')] : [])]))),
  ];
}
const DRUM = X.kitNotes(127, 0).filter(([n]) => n >= 13 && n <= 84).map(([n, name]) => [n, `${n} ${X.noteText(n)} ${name}`]);
const FROM = [[127, '--'], ...DRUM, ...DRUM_GROUPS.map((n, i) => [128 + i, n])], TO = [[127, '--'], ...DRUM];
/** The 8 drum tables: what a track with one of them plays instead. */
export function drumTables(g, item, D, redraw) {
  const w = work(g), t = (w.at.drumTable ??= 0);
  return card('Drum tables', h('div.row', field('Table', select(Array.from({ length: 8 }, (_, i) => [i, `Table ${i + 1}`]), t, (v) => { w.at.drumTable = v; redraw(); })), h('span.small.muted', 'For drum tracks made for other instruments. A lower line counts before a higher one.')),
    table(['Line', 'From', 'To', ['Velocity rate %', '0-200']], Array.from({ length: 8 }, (_, r) => { const i = t * 8 + r; return [r + 1, setupSelect(g, item, D.drumFrom, i, FROM, null, `Line ${r + 1} from`), setupSelect(g, item, D.drumTo, i, TO, null, `Line ${r + 1} to`), setupNumber(g, item, D.drumRate, i, null, `Line ${r + 1} velocity rate`)]; })));
}
/** The user groove template (US). */
export function userTemplate(g, item, D, redraw) {
  const bytes = () => S.getField(item.setup, D.userGroove), t = W.readTemplate(bytes()), n = W.GROOVE_LINES[t.quantize] ?? 0, half = Math.floor((W.GROOVE_STEP[t.quantize] ?? 0) / 2);
  const put = (i, key) => (v) => { S.setField(item.setup, D.userGroove, 0, W.editTemplate(bytes(), i, key, v)); mark(g, item); if (key === 'quantize') redraw(); };
  return card('User groove template (US)', h('div.row', field('Quantize value', select(QUANTIZE.slice(1), t.quantize, put(0, 'quantize'))), h('span.small.muted', 'Each line of 8 beats: tracks use it with Template "US".')),
    table(['Line', ['Clock shift', `±${half}`], ['Gate time %', '0-200'], ['Velocity offset', '-99 to 99']], t.lines.slice(0, n).map((l, i) => [i + 1, number(l.clock, -half, half, put(i, 'clock'), { 'aria-label': `Line ${i + 1} clock shift` }), number(l.gate, 0, 200, put(i, 'gate'), { 'aria-label': `Line ${i + 1} gate time` }), number(l.velocity, -99, 99, put(i, 'velocity'), { 'aria-label': `Line ${i + 1} velocity offset` })])));
}

// ---- Chords and meters --------------------------------------------------------------------------------------------
export const ROOTS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].map((t, v) => [v, t]);
export const TYPES = ['M7', 'M', '6', 'm7(11)', 'M7(9)', 'add9', 'm', 'm6', 'm7', 'm7(b5)', 'mM7', 'm7(9)', 'madd9', '7', '7(#5)', '7(b9)', '7(9)', '7(#9)', '7(#11)', '7(b13)', '7(13)', '7sus4', 'sus4', 'dim', 'aug', '6(9)', '7(b5)', '--- (THRU)'].map((t, v) => [v, t]);
export const METERS = [[4, 8], [8, 16], [16, 16]].flatMap(([den, n]) => Array.from({ length: n }, (_, i) => [F.meterByte({ num: i + 1, den }), `${i + 1}/${den}`]));
