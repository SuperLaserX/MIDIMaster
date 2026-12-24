// Akai MPC3000: the settings of a program (akai-mpc3000-files.js has the bytes), each with the texts and the range of the unit's
// own pages, found by turning every field of OS 3.12 and watching the memory (docs/devices/akai-mpc3000.md).
import { PAD_NAMES, listed, see } from './akai-mpc2k-params.js';
import { padLabel } from './drum-pads.js';
import { BODY, PROGRAM, NOTES, NAME, FIRST, NONE, NOTE_AT, NOTE_LEN, MIX_AT, MIX_LEN, PADS_AT, soundAt, soundName, putText } from './akai-mpc3000-files.js';

export { PAD_NAMES, listed, see };
/** The note of each pad as the unit comes. */
export const PADS0 = [37, 36, 42, 82, 40, 38, 46, 44, 48, 47, 45, 43, 49, 55, 51, 53, 54, 69, 81, 80, 65, 66, 76, 77, 56, 62, 63, 64, 73, 74, 71, 39, 52, 57, 58, 59, 60, 61, 67, 68, 70, 72, 75, 78, 79, 35, 41, 50, ...Array.from({ length: 16 }, (_, i) => 83 + i)];
/** "General MIDI name for note", as its display writes them, from note 35. */
const GM = 'ACOUS BASS,BASS DRUM 1,SIDE STICK,ACOUS SNARE,HAND CLAP,ELEC SNARE,LO FLOR TOM,CLOSD HIHAT,HI FLOR TOM,PEDAL HIHAT,LOW TOM,OPEN HIHAT,LOW-MID TOM,HI-MID TOM,CRASH CYM 1,HIGH TOM,RIDE CYM 1,CHINESE CYM,RIDE BELL,TAMBOURINE,SPLASH CYM,COWBELL,CRASH CYM 2,VIBRASLAP,RIDE CYM 2,HIGH BONGO,LOW BONGO,MUT HI CNGA,OPN HI CNGA,LOW CONGA,HI TIMBALE,LO TIMBALE,HI AGOGO,LO AGOGO,CABASA,MARACAS,SHRT WHISTL,LONG WHISTL,SHORT GUIRO,LONG GUIRO,CLAVES,HI WOOD BLK,LO WOOD BLK,MUTE CUICA,OPEN CUICA,MUT TRIANGL,OPN TRIANGL'.split(',');
export const gmName = (n) => GM[n - FIRST] ?? '';
/** A new program as the unit makes it. */
export function newProgram(name = 'PROGRAM_01') {
  const d = new Uint8Array(PROGRAM); putText(d, 0, name); d.set([NONE, 136, 120, 12, 45, 0, 20, 206, 50, 0, 0, 50, 0, 0, 50, 50, 50, 100, 0, 200, 0, 44, 1], 0x11);
  for (let i = 0; i < NOTES; i++) { d.set([255, 0, 44, NONE, 88, NONE, 0, NONE, NONE, 0, 0, 0, 6, 0, 100, 0, 0, 0, 0, 100, 0, 0, 0, 0], NOTE_AT + NOTE_LEN * i); d.set([100, 50, 0, 9], MIX_AT + MIX_LEN * i); putText(d, soundAt(i), ''); }
  d.set(PADS0, PADS_AT); return d;
}
/** The pads that play a note. */
export const padsOf = (d, note) => PAD_NAMES.filter((_, i) => d[PADS_AT + i] === note);
/** "37/A01-KICK", as the unit writes a note. */
export const noteText = (d, n) => { const p = padsOf(d, n)[0], s = soundName(d, n - FIRST); return `${n}${p ? `/${p}` : ''}${s ? `-${s}` : ''}`; };
export const labelOf = (d, i) => { const pads = padsOf(d, FIRST + i); return padLabel(pads.length ? pads.join(' ') : `Note ${FIRST + i}`, '', soundName(d, i), { sep: '/' }).label; };
/** Times go up with the square: 0-100 is 0-5000 ms. */
export const msOf = (v) => Math.floor((v * v + 1) / 2);
/** The unit's way to write a place in a sound: seconds, milliseconds, samples (000.022.29). */
export function placeText(n) { const from = (m) => Math.floor(m * 44.1); let ms = Math.floor(n / 44.1); if (from(ms + 1) <= n) ms++; const p = (v, w) => String(v).padStart(w, '0'); return `${p(Math.floor(ms / 1000), 3)}.${p(ms % 1000, 3)}.${p(n - from(ms), 2)}`; }

const plus = (v) => (v > 0 ? `+${v}` : String(v)), s8 = (v) => (v << 24) >> 24, pick = (...l) => l.map((t, i) => [i, t]);
export const panText = (v) => (v === 50 ? 'C' : v < 50 ? `${50 - v}L` : `${v - 50}R`);
export const parsePan = (t) => { const m = /(\d+)\s*([lr])|([lr])\D*(\d+)|(c)/i.exec(t); if (!m) return null; if (m[5]) return 50; const left = /l/i.test(m[2] ?? m[3]), v = Math.min(50, Number(m[1] ?? m[4])); return left ? 50 - v : 50 + v; };
export const pan = { format: panText, parse: parsePan, bipolar: true };
export const OUTS = pick('OFF', 'OUT1', 'OUT2', 'OUT3', 'OUT4', 'OUT5', 'OUT6', 'OUT7', 'OUT8', 'EFCT');
const time = { format: (v) => `${msOf(v)} ms`, parse: (t) => { const n = parseFloat(t); return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(Math.sqrt(2 * n)))) : null; } };
const allNotes = (d) => [[NONE, '--/OFF'], ...Array.from({ length: NOTES }, (_, i) => [FIRST + i, noteText(d, FIRST + i)])];
const plainNotes = (none) => [[NONE, none], ...Array.from({ length: NOTES }, (_, i) => { const n = FIRST + i, k = PADS0.indexOf(n); return [n, `${n}/${PAD_NAMES[k]}`]; })];

/** All settings of a program. cur: { note, names }. */
export function programParams(cur) {
  const out = [], P = (section, group, key, label, offset, o = {}) => { const p = { section, group, key, label, offset, size: 1, min: 0, max: 100, ...o }; if (o.signed) { p.signed = undefined; p.get ??= (d) => s8(d[offset]); p.set ??= (d, v) => { d[offset] = v & 255; }; p.format ??= plus; p.bipolar = true; } out.push(p); return p; };
  const noteList = { min: NONE, max: 98, options: plainNotes('--/OFF'), control: 'list' };

  // ---- one note
  for (let i = 0; i < NOTES; i++) {
    const at = NOTE_AT + NOTE_LEN * i, note = FIRST + i, show = (f) => (d) => (cur.note !== i ? { hidden: true } : f?.(d) ?? {});
    const N = (group, key, label, o, help, more = {}, dyn = null) => P('note', group, `${key}_${note}`, label, at + o, { help, ...more, dynamic: show(dyn) }), notes = (f) => (d) => ({ options: allNotes(d), ...f?.(d) });
    const mode = (d) => d[at + 1], over = (max, from) => (d) => (mode(d) < 2 ? { hidden: true } : { label: from ? 'If over 2' : 'If over', min: from ? Math.min(max, d[at + 2] + 1) : 0, ...(mode(d) === 3 ? { max: from ? 100 : 99, ...time } : { max }) });
    P('note', 'Sound', `sound_${note}`, 'Sound', soundAt(i), { size: NAME, max: 4095, options: [[0, 'OFF']], control: 'list', help: 'The sound this note plays, by its name', get: (d) => see(cur, soundName(d, i)), set: (d, v) => { putText(d, soundAt(i), cur.names[v] ?? ''); }, dynamic: show((d) => ({ options: listed3(cur, d).map((n, k) => [k, n || 'OFF']) })) });
    N('Sound', 'mode', 'Mode', 1, 'SIMULT plays other notes with it. VEL SW and DCY SW play another note in its place, by velocity or by decay', { max: 3, options: pick('NORMAL', 'SIMULT', 'VEL SW', 'DCY SW') });
    N('Sound', 'over1', 'If over', 2, 'Above this velocity or decay "use" plays in its place', { max: 127, input: 'number' }, over(126, 0));
    N('Sound', 'also1', 'Also play note', 3, 'The note played with it, or in its place', noteList, notes((d) => ({ hidden: !mode(d), label: mode(d) === 1 ? 'Also play note' : 'use' })));
    N('Sound', 'over2', 'If over 2', 4, 'Above this the second note plays in its place; higher than the first', { max: 127, input: 'number' }, over(127, 1));
    N('Sound', 'also2', 'Also play note 2', 5, 'The second note', noteList, notes((d) => ({ hidden: !mode(d), label: mode(d) === 1 ? 'Also play note 2' : 'use 2' })));
    N('Envelope', 'attack', 'Attack', 11, 'Attack time', time); N('Envelope', 'decay', 'Decay', 12, 'Decay time', time); N('Envelope', 'dcymd', 'Dcy md', 13, 'END: the decay ends with the sound. START: it starts with the note', { max: 1, options: pick('END', 'START') });
    N('Velocity', 'vattack', 'Attack', 20, 'How velocity changes the attack', time); N('Velocity', 'vstart', 'Sft st', 21, 'How velocity moves the start of the sound', time); N('Velocity', 'vlevel', 'Volume', 19, 'How much velocity changes the volume'); N('Velocity', 'vfreq', 'Vel>Freq', 22, 'How much velocity opens the filter');
    N('Tune, poly', 'tune', 'Tune', 9, 'Tenths of a semitone', { size: 2, min: -240, max: 240, format: plus, bipolar: true, get: (d) => ((d[at + 9] | (d[at + 10] << 8)) << 16) >> 16, set: (d, v) => { d[at + 9] = v & 255; d[at + 10] = (v >> 8) & 255; } });
    N('Tune, poly', 'poly', 'Poly', 6, 'POLY lets hits ring on, MONO cuts the last one, NOTE OFF stops with the note', { max: 2, options: pick('POLY', 'MONO', 'NOTE OFF') });
    N('Tune, poly', 'cut1', 'Cutoff', 7, 'A note this one cuts off, as a closed hi-hat does an open one', noteList, notes()); N('Tune, poly', 'cut2', 'Cutoff 2', 8, 'A second note this one cuts off', noteList, notes());
    N('Filter', 'freq', 'Frequency', 14, 'Filter frequency'); N('Filter', 'reson', 'Reson', 15, 'Resonance', { max: 15 });
    N('Filter envelope', 'fattack', 'Attack', 16, 'Attack time of the filter', time); N('Filter envelope', 'fdecay', 'Decay', 17, 'Decay time of the filter', time); N('Filter envelope', 'famount', 'Amount', 18, 'How far the envelope opens the filter');
    N('Note variation', 'slider', 'Param', 23, 'What the NOTE VARIATION slider changes for this note', { max: 3, options: pick('TUNING', 'DECAY', 'ATTACK', 'FILTER') });
  }
  // ---- the mixer, a table
  for (let i = 0; i < NOTES; i++) {
    const at = MIX_AT + MIX_LEN * i, note = FIRST + i, M = (key, label, o, help, more = {}) => P('mixer', 'Mixer', `${key}_${note}`, label, at + o, { help, ...more });
    M('vol', 'Volume', 0, 'Volume in the stereo mix'); M('pan', 'Pan', 1, 'Place in the stereo mix', pan); M('ivol', 'Indiv volume', 2, 'Volume at the individual output, or into the delays');
    M('out', 'Output select', 3, 'The individual output, or EFCT for the delays. A stereo sound takes a pair: 1 and 2, 3 and 4 ...', { max: 9, options: OUTS, get: (d) => Math.min(9, d[at + 3] & 127), set: (d, v) => { d[at + 3] = (d[at + 3] & 128) | v; } });
    M('follow', 'Follow ster vol', 3, 'The individual output follows the stereo volume', { max: 1, options: pick('NO', 'YES'), control: 'switch', get: (d) => d[at + 3] >> 7, set: (d, v) => { d[at + 3] = (d[at + 3] & 127) | (v << 7); } });
  }
  // ---- the pads
  PAD_NAMES.forEach((n, i) => P('pads', `Bank ${n[0]}`, `pad_${n}`, n, PADS_AT + i, { min: NONE, max: 98, options: [[NONE, '--'], ...Array.from({ length: NOTES }, (_, k) => [FIRST + k, `${FIRST + k} ${gmName(FIRST + k)}`.trim()])], control: 'list', help: `The note pad ${n} plays in this program` }));
  // ---- note variation slider: low never above high, as on the unit
  P('slider', 'Assign Note Var Slider', 'svNote', 'Note', 0x11, { ...noteList, dynamic: (d) => ({ options: allNotes(d) }), help: 'The note the slider changes. What it changes is set per note' });
  for (const [key, at, o] of [['TUNING', 0x12, { min: -120, max: 120, signed: true }], ['DECAY', 0x14, time], ['ATTACK', 0x16, time], ['FILTER', 0x18, { min: -50, max: 50, signed: true }]]) {
    const g = (d, a) => (o.signed ? s8(d[a]) : d[a]);
    for (const k of [0, 1]) P('slider', key, `sv${key}${k}`, k ? 'High range' : 'Low range', at + k, { ...o, get: (d) => g(d, at + k), set: (d, v) => { d[at + k] = v & 255; if (k ? g(d, at) > v : g(d, at + 1) < v) d[at + 1 - k] = v & 255; }, relayout: true, help: `With the slider at its ${k ? 'top' : 'bottom'}` });
  }
  // ---- three delays
  P('effects', 'Effects', 'fx', 'FX', 0x1a, { max: 1, options: pick('OFF', 'ON'), control: 'switch', help: 'All three delays' });
  for (let n = 0; n < 3; n++) {
    const D = (key, label, at, help, more = {}) => P('effects', `Delay${n + 1}`, `d${n + 1}${key}`, label, at, { help, ...more }), t = 0x22 + 2 * n;
    D('vol', 'Vol', 0x1c + n, 'Volume of this delay'); D('pan', 'Pan', 0x1f + n, 'Its place', pan); D('time', 'Time', t, 'Time to the repeat', { size: 2, min: 1, max: 1486, format: (v) => `${v} ms`, get: (d) => d[t] | (d[t + 1] << 8), set: (d, v) => { d[t] = v & 255; d[t + 1] = v >> 8; } }); D('fb', 'Fdbk', 0x2e + n, 'How long it goes on repeating');
  }
  return out;
}
/** listed() of the MPC2000 looks for names where that unit's programs keep them. */
export const listed3 = (cur, d) => { for (let i = 0; i < NOTES; i++) see(cur, soundName(d, i)); return cur.names; };
const span = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
/** Bytes that no page shows; zero in every program the unit makes (FF: the sound number, kept by name here). */
export const UNSHOWN = [16, 0x1b, ...span(0x28, 0x2e), ...span(0x31, 0x3e), ...Array.from({ length: NOTES }, (_, i) => NOTE_AT + NOTE_LEN * i)];
export { BODY };
