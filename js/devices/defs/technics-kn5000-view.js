// Technics SX-KN5000: the pages Sequencer, Composer and MSP: names, settings and events of the copies that the Memories page reads
// and sends. The format is in technics-kn5000-tracks.js.
import { h, clear, toast, confirmDialog, downloadBlob, safeFileName, shortNote } from '../../core/ui/dom.js';
import { eventList, posText, parsePos } from '../../core/ui/eventlist.js';
import { icon } from '../../core/ui/icons.js';
import * as D from './technics-kn5000-data.js';
import * as P from './technics-kn5000-params.js';
import * as T from './technics-kn5000-tracks.js';
import { unit, BANKS, bankButtons, jobs, setBank, stepBank } from './technics-kn5000-banks.js';

const { PPQ } = T, LOST = { false: 'There is no room for this in the memory of the unit.', true: 'A track of this memory cannot be read. The editor does not change it.' };
/** A row of buttons of which one is on. */
const tabs = (label, list, now, pick) => h('div.row', { role: 'tablist', 'aria-label': label }, list.map(([v, text]) => h(`button.btn.small.toggle${v === now ? '.on' : ''}`, { role: 'tab', 'aria-selected': String(v === now), onclick: () => pick(v) }, text)));
const select = (label, options, value, pick, more = {}) => h('select', { 'aria-label': label, ...more, onchange: (e) => pick(options[e.target.selectedIndex][0]) }, options.map(([v, text]) => h('option', { value: String(v), selected: v === value }, text)));
const field = (label, control) => h('label.field', h('span', label), control);
const nameInput = (label, value, put, length = 16) => h('input', { type: 'text', maxLength: length, value, 'aria-label': label, title: `Up to ${length} characters`, onchange: (e) => put(e.target.value.replace(/[^ -~]/g, ' ')) });
const number = (label, value, lo, hi, put, text) => h('span', h('input', { type: 'number', min: lo, max: hi, value, 'aria-label': label, onchange: (e) => { const v = Math.round(Number(e.target.value)); if (e.target.value.trim() === '' || !(v >= lo && v <= hi)) e.target.value = value; else put(v); } }), text ? h('span.small.muted', ` ${text}`) : null);
const soundSelect = (label, v, put) => select(label, D.soundText.has(v) ? D.SOUNDS : [[v, `Sound ${v >> 8} / ${v & 255}`], ...D.SOUNDS], v, put);

/** A page of one memory: its head with the buttons, and `body` below it when there is a copy. */
function page(root, g, key, title, note, body) {
  const bank = BANKS.find((b) => b.key === key); let render = () => {}; const J = jobs(g, () => render());
  const change = (img) => { if (img) setBank(g, key, img, { edit: true }); else { toast(LOST[img === undefined], 'warn', 6000); render(); } };
  render = () => {
    if (J.ended) return; const top = root.scrollTop, past = unit.past[key]?.length, next = unit.next[key]?.length;
    clear(root).append(h('div.row.obj-head', h('h1.grow', title, h('span.muted', unit[key] ? '' : '  not read yet')), ...bankButtons(g, bank, J), h('button.btn', { disabled: J.busy || !past, onclick: () => stepBank(g, key, true) }, 'Undo'), h('button.btn', { disabled: J.busy || !next, onclick: () => stepBank(g, key, false) }, 'Redo')), J.status, shortNote(note));
    if (unit[key]) root.append(...body(unit[key], change, render).filter(Boolean)); root.scrollTop = top;
  };
  render(); const off = g.on?.('kn5000', (k) => { if (k === key) render(); }); return { destroy() { J.ended = true; off?.(); } };
}

/** The events of one track. `store(events, beats)` puts them back; `fixed`: the track has this many beats. */
function trackCards({ kind, title, parsed, beats, fixed, store, empty, chords, used, part }) {
  if (!parsed) return [h('div.notice.bad', 'The editor cannot read the events of this track. Send keeps them as they are.')];
  const items = parsed.events.map(T.toItem), rest = items.filter((e) => e.bytes), wheels = T.wheelsOf(kind), end = Math.max(0, ...items.map((e) => e.tick)), length = fixed ?? parsed.beats;
  const update = (list) => { let l = list; if (fixed) { l = list.filter((e) => e.tick < fixed * PPQ); if (l.length < list.length) toast(`The pattern ends after ${fixed} beats. Events after its end are left out.`, 'warn', 5000); } const last = Math.max(0, ...l.map((e) => Math.floor((e.tick + Math.max(0, (e.gate ?? 1) - 1)) / PPQ) + 1)); store(l.map((e) => T.fromItem(kind, e)), fixed ?? Math.max(parsed.beats, last)); };
  const at = items.length ? Math.min(Math.ceil((end + 1) / PPQ), Math.max(0, length - 1)) * PPQ : 0, add = (e) => update([...items, { tick: at, ...e }]);
  const wheel = select('Controller to add', Object.entries(wheels).map(([v, [n]]) => [Number(v), n]), 0xd2, (v) => { picked = v; }); let picked = 0xd2;
  const cards = [h('div.card', h('div.card-head', h('h2.grow', title), h('span.small.muted', `${length} beats. ${used}`),
    h('button.btn.small', { onclick: () => add({ note: 60, vel: 100, gate: PPQ - 6 }) }, icon('plus'), 'Add note'), wheel, h('button.btn.small', { onclick: () => add({ ctl: picked, value: wheels[picked][1] }) }, icon('plus'), 'Add controller'),
    items.length || parsed.beats ? h('button.btn.small', { onclick: async () => { if (await confirmDialog('Empty the track', 'Remove all events of this track in the editor?', 'Empty', true)) empty(); } }, icon('trash'), 'Empty track') : null),
  eventList({ part: 0, events: items.filter((e) => !e.bytes).map((e) => ({ ...e, part: 0 })), ppq: PPQ, beats, noteLabel: P.noteName, octave: -2, ctlLabel: (c) => wheels[c]?.[0] ?? `Controller ${c}`, ctlRange: (c) => [0, wheels[c]?.[2] ?? 127], maxTick: fixed ? fixed * PPQ : undefined,
    noteFields: chords ? [{ key: 'sev', label: '7th chords', options: T.RULES, default: 0, help: 'Semitones that the note moves in a 7th chord' }, { key: 'minor', label: 'Minor chords', options: T.RULES, default: 0, help: 'Semitones that the note moves in a minor chord' }] : [], onChange: (l) => update([...rest, ...l]) }))];
  if (kind !== 'sequencer' && !rest.length) return cards;
  const change = (e, x) => update(items.map((y) => (y === e ? { ...y, ...x } : y))), what = (e) => {
    const b = e.bytes, bytes = (x) => change(e, { bytes: x });
    if (kind !== 'sequencer') return `Sound ${b[2] | ((b[3] & 1) << 7)} / ${b[4]}`;
    if (b[0] === 0x80) return field('Tempo', number('Tempo', T.tempoOf(b), 40, 300, (v) => bytes(T.newTempo(v)))); if (b[0] === 0x85) return 'Rhythm: start'; if (b[0] === 0x86) return 'Rhythm: stop';
    const found = T.settingsIn(b); if (!found.length) { const s = T.settingOf(b); return `Setting ${s.section.toString(16).toUpperCase()}.${s.byte}: ${s.value}`; }
    return h('div.row', found.map((x) => { const { p, value } = x, group = /^(right[12]|left|part\d+|accomp\d|bass|drums|chord|rbass|control)[A-Z]/.exec(p.key)?.[1], label = `${group ? `${D.PARTS.find((y) => y.key === group)?.label ?? group}: ` : ''}${p.label}`, put = (v) => bytes(T.withSetting(b, x, v)); return field(label, p.options ? select(label, p.options, value, put) : number(label, value, p.min, p.max, put, p.format?.(value))); }));
  };
  const row = (e) => { const pos = h('input', { type: 'text', size: 9, value: posText(e.tick, PPQ, beats), 'aria-label': 'Position', onchange: () => { const v = parsePos(pos.value, PPQ, beats); if (v === null) pos.value = posText(e.tick, PPQ, beats); else change(e, { tick: v }); } }); return h('tr', h('td', pos), h('td', what(e)), h('td', h('button.btn.small.ghost', { title: 'Remove this event', 'aria-label': 'Remove this event', onclick: () => update(items.filter((x) => x !== e)) }, icon('xmark')))); };
  const NEW = [['tempo', 'Tempo'], ['start', 'Rhythm: start'], ['stop', 'Rhythm: stop'], ...T.TRACK_SETTINGS.map((p, i) => [i, p]).filter(([, p]) => p.section === part).map(([i, p]) => [i, p.label])]; let kindNow = 'tempo';
  const make = () => (kindNow === 'tempo' ? T.newTempo(120) : kindNow === 'start' ? Uint8Array.of(0x85, 0) : kindNow === 'stop' ? Uint8Array.of(0x86, 0) : (() => { const p = T.TRACK_SETTINGS[kindNow]; return T.newSetting(p, p.options ? p.options[0][0] : /Volume/.test(p.key) ? 100 : /Pan/.test(p.key) ? 64 : p.min); })());
  cards.push(h('div.card', h('div.card-head', h('h2.grow', 'Settings in the track'), kind === 'sequencer' ? select('Setting to add', NEW, 'tempo', (v) => { kindNow = v; }) : null, kind === 'sequencer' ? h('button.btn.small', { onclick: () => update([{ tick: 0, bytes: make() }, ...items]) }, icon('plus'), 'Add setting') : null),
    rest.length ? h('table.evtable', h('thead', h('tr', h('th', 'Position'), h('th', 'Setting'), h('th', ''))), h('tbody', rest.map(row))) : h('div.small.muted', 'No settings.'), kind === 'sequencer' ? h('p.small.muted', 'A track takes the settings of its own part. The unit does not use those of other parts, except the sound.') : null));
  return cards;
}
const usedText = (kind, img) => { const [n, all] = T.roomLeft(kind, img); return `${n} of ${all} blocks of the memory are used.`; };

export const sequencerPage = (root, g) => page(root, g, 'sequencer', 'Sequencer', 'The songs in the sequencer of the unit. Changes stay in the copy until you press Send, which replaces all 10 songs. Positions are bar, beat and tick, with 96 ticks a beat; the bars here have 4 beats. A MIDI file uses the channels 1 to 16 for the tracks 1 to 16.', (img, change, render) => {
  const n = unit.song, song = T.songOf(img, n), t = unit.track, x = song.tracks[t], part = T.TRACK_PARTS.some(([v]) => v === x.part) ? T.TRACK_PARTS : [[x.part, `Part ${x.part}`], ...T.TRACK_PARTS];
  return [
    h('div.card.col', h('div.row', field('Song', select('Song', Array.from({ length: T.SONGS }, (_, i) => [i, `${i + 1}  ${T.songOf(img, i).name}`]), n, (v) => { unit.song = v; render(); })), field('Name', nameInput('Name of the song', song.name, (v) => change(T.songNamed(img, n, v)))),
      h('button.btn', { disabled: !song.tracks.some((y) => y.used && y.parsed), title: 'Notes, controllers and tempo of all tracks', onclick: () => downloadBlob(T.songFile(img, n), `${safeFileName(song.name || `Song ${n + 1}`)}.mid`, 'audio/midi') }, 'Export MIDI file')),
    tabs('Track', song.tracks.map((y, i) => [i, `${i + 1}${y.used ? ` ${T.TRACK_PARTS.find(([v]) => v === y.part)?.[1] ?? ''}` : ''}`]), t, (v) => { unit.track = v; render(); }),
    h('div.row', field('Part of the track', select('Part of the track', part, x.part, (v) => change(T.withPart(img, n, t, v)))))),
    ...trackCards({ kind: 'sequencer', title: `Track ${t + 1}`, part: T.partKey(x.part), parsed: x.used ? x.parsed : { events: [], beats: 0 }, beats: 4, used: usedText('sequencer', img), empty: () => change(T.withTracks(img, (a, b) => (a === n && b === t ? null : undefined))),
      store: (events, beats) => change(T.withTracks(img, (a, b) => (a === n && b === t ? { bytes: T.buildTrack(events, beats), end: x.stream?.end ?? 0x82 } : undefined))) }),
  ];
});

export const composerPage = (root, g) => page(root, g, 'composer', 'Composer', 'The rhythm patterns that you made on the unit: memories A, B and C, each with 4 variations, intros, fill ins and endings. Changes stay in the copy until you press Send, which replaces all 30 patterns. The notes are written for the key and the chord of the pattern; the two chord columns say how a note moves in other chords.', (img, change, render) => {
  const n = unit.pattern, p = unit.part, x = T.patternTrack(img, n, p), at = T.partAt(n, p), fit = (d) => change(T.fitPattern(d, n));
  const set = (s) => { const v = T.patternSetting(img, n, s), put = (w) => { const d = T.patternSetting(img, n, s, w); if (s.key === 'measures' || s.key === 'signature') fit(d); else change(d); }; return field(s.label, s.options ? select(s.label, s.options.some(([w]) => w === v) ? s.options : [[v, `Value ${v}`], ...s.options], v, put) : number(s.label, v, s.min, Math.max(s.max, v), put)); };
  const byte = (o, v) => { const d = img.slice(); d[o] = v; change(d); }, pan = img[at + 2] & 127, point = img[at + 5];
  return [
    h('div.card.col', h('div.row', field('Pattern', select('Pattern', T.PATTERNS.map((label, i) => [i, `${label}  ${T.patternName(img, i)}`]), n, (v) => { unit.pattern = v; render(); })), field('Name', nameInput('Name of the pattern', T.patternName(img, n), (v) => change(T.renamed(img, T.patternNameAt(n), v))))), h('div.row', T.PATTERN_SETTINGS.map(set)),
      tabs('Part', T.PATTERN_PARTS.map((label, i) => [i, label]), p, (v) => { unit.part = v; render(); }),
      h('div.row', field('Sound', soundSelect('Sound of the part', T.soundIn(img, at), (v) => change(T.withSound(img, at, v)))), p ? field('Panning', number('Panning', pan, 0, 127, (v) => byte(at + 2, v), P.panText(pan))) : null, p ? field('Pitch point', select('Pitch point', T.PART_SETTINGS[2].options, point, (v) => byte(at + 5, v))) : null)),
    ...trackCards({ kind: 'composer', title: T.PATTERN_PARTS[p], parsed: x?.parsed, beats: T.signatureBeats(img, n), fixed: T.patternBeats(img, n), chords: p > 0, used: usedText('composer', img), empty: () => change(T.withPattern(img, n, p, { bytes: T.buildTrack([], T.patternBeats(img, n)), end: 0x83 })), store: (events, beats) => change(T.withPattern(img, n, p, { bytes: T.buildTrack(events, beats), end: x.stream.end })) }),
  ];
});

export const mspPage = (root, g) => page(root, g, 'msp', 'MSP', 'The manual sequence pads: two user banks of 6 phrases, and two compile banks that collect pads of other banks. Changes stay in the copy until you press Send, which replaces them all.', (img, change, render) => {
  const n = unit.pad, o = T.padAt(n), x = T.padTrack(img, n), put = (at, v, mask = 255) => { const d = img.slice(); d[at] = (d[at] & ~mask) | v; change(d); }, pan = img[o + 12] & 127;
  return [
    h('div.card.col', h('h2', 'Names of the banks'), h('div.row', T.PAD_NAMES.map(([label, at]) => field(label, nameInput(label, D.nameOf(img, at), (v) => change(T.renamed(img, at, v))))))),
    h('div.card.col', h('h2', 'Compile banks'), [0, 1].map((b) => h('div.row', h('b', `Bank ${b + 1}`), Array.from({ length: 6 }, (_, i) => { const at = T.compileAt(b, i), lists = T.PAD_BANKS, from = img[at], pad = img[at + 1]; return field(`Pad ${i + 1}`, h('span', select(`Bank ${b + 1} pad ${i + 1}: bank`, lists.some(([v]) => v === from) ? lists : [[from, `Bank ${from}`], ...lists], from, (v) => put(at, v)), select(`Bank ${b + 1} pad ${i + 1}: phrase`, Array.from({ length: Math.max(6, pad + 1) }, (__, k) => [k, `Pad ${k + 1}`]), pad, (v) => put(at + 1, v)))); })))),
    h('div.card.col', h('h2', 'User phrases'), tabs('User bank 1', Array.from({ length: 6 }, (_, i) => [i, `User 1, pad ${i + 1}`]), n, (v) => { unit.pad = v; render(); }), tabs('User bank 2', Array.from({ length: 6 }, (_, i) => [6 + i, `User 2, pad ${i + 1}`]), n, (v) => { unit.pad = v; render(); }),
      h('div.row', T.PAD_SETTINGS.map((s) => (s.key === 'sound' ? field(s.label, soundSelect(s.label, T.soundIn(img, o + 9), (v) => change(T.withSound(img, o + 9, v)))) : s.flag ? field(s.label, select(s.label, [[0, 'Off'], [1, 'On']], img[o + s.at] ? 1 : 0, (v) => put(o + s.at, v))) : s.options ? field(s.label, select(s.label, s.options, img[o + s.at] & s.mask, (v) => put(o + s.at, v, s.mask))) : field(s.label, number(s.label, pan, 0, 127, (v) => put(o + s.at, v), P.panText(pan))))))),
    ...trackCards({ kind: 'msp', title: `User ${n < 6 ? 1 : 2}, pad ${(n % 6) + 1}`, parsed: x?.parsed, beats: 4, chords: true, used: usedText('msp', img), empty: () => change(T.withPad(img, n, null)), store: (events, beats) => change(T.withPad(img, n, { bytes: T.buildTrack(events, beats), end: x.stream?.end ?? 0x83 })) }),
  ];
});
