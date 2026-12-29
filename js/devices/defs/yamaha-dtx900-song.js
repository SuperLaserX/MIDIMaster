// Yamaha DTX900: a user song: its record in the files (SNG) and as a Standard MIDI File, both ways (docs/devices/yamaha-dtx900.md).
// A song has two tracks (TR1, TR2); each plays all 16 channels: F9 starts a measure, F7 changes its meter, F4 names the channel of the events after it. The other
// events are those of the QY700 (yamaha-qy700-files.js) but for the program change (bank LSB, MSB, program); 480 ticks a quarter note.
import { eventLength, eventBytes, meterOf, meterByte, meterTicks } from './yamaha-qy700-files.js';
import { readChunks, writeMidi } from './yamaha-qy700-smf.js';

export const NAME = 10, CHANNELS = 16, TICKS = 480;
const START = 0xc4, w16 = (b, o) => b[o] << 8 | b[o + 1], w32 = (b, o) => b[o] * 2 ** 24 + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
/** Mixer of a song: [key, where it stands in the record, label, least, most, start]. */
export const MIXER = [['msb', 0x10, 'Bank MSB', 0, 127, 0], ['lsb', 0x20, 'Bank LSB', 0, 127, 0], ['program', 0x30, 'Voice', 0, 127, 0], ['volume', 0x40, 'Volume', 0, 127, 100], ['pan', 0x50, 'Pan', 1, 127, 64], ['reverb', 0x60, 'RevSend', 0, 127, 40], ['chorus', 0x70, 'ChoSend', 0, 127, 0], ['cutoff', 0x80, 'Cutoff', 0, 127, 64], ['transmit', 0x90, 'Transmit', 0, 2, 0]];
const clean = (s) => String(s).replace(/[^ -~]/g, ' ');
export const emptySong = (name = 'New song') => ({ name: clean(name).slice(0, NAME), measures: 1, tempo: 120, repeat: 0, meter: 0x1c, meters: [], tracks: [[], []], mixer: Array.from({ length: CHANNELS }, (_, c) => ({ ...Object.fromEntries(MIXER.map(([k, , , , , v]) => [k, v])), ...(c === 9 ? { msb: 125 } : {}) })) });

/** The record as { name, measures, tempo, repeat, meter, meters: [{ measure, meter }], tracks: [TR1 events, TR2 events], mixer }; an event has its channel (ch). */
export function readSong(d) {
  if (d[0] !== 0xf3 || d.length < START + 8) throw new Error('This song is damaged.');
  const s = emptySong(String.fromCharCode(...d.subarray(4, 4 + NAME)).trimEnd());
  Object.assign(s, { meter: d[1], measures: w16(d, 2), tempo: d[0xab] + d[0xad], repeat: d[0xac] ? 1 : 0, meters: [], tracks: [[], []] });
  for (const [k, at] of MIXER) for (let c = 0; c < CHANNELS; c++) s.mixer[c][k] = d[at + c];
  const table = w16(d, 0xa6), meters = new Map([[0, d[1]]]);
  for (let t = 0; t < 2; t++) {
    const list = w16(d, 0xa2 + 2 * t);
    for (let i = 0; i < d[0xa8 + t] && d[list + i] !== 0xf2; i++) { const r = readTrack(d, w32(d, table + 4 * d[list + i])); s.tracks[t].push(...r.events); for (const [m, v] of r.meters) meters.set(m, v); }
    s.tracks[t].sort((a, b) => a.tick - b.tick);
  }
  s.meters = [...meters].sort((a, b) => a[0] - b[0]).filter(([m]) => m).map(([measure, meter]) => ({ measure, meter }));
  return s;
}
function readTrack(b, from) {
  const events = [], meters = [];
  let o = from, tick = 0, measure = -1, ch = 0;
  for (;;) {
    const c = b[o], n = c === 0xf7 ? 2 : c === 0xfc ? 4 : eventLength(b, o), d = b.subarray(o + 1, o + n), add = (e) => events.push({ tick, ch, ...e });
    if (!n || o >= b.length) throw new Error(`Unknown data in a song track at byte ${o}.`);
    if (c === 0xf2 || c === 0xf1) return { events, meters, length: tick };
    if (c < 0xa0) tick += c & 31;
    else if (c < 0xc0) tick += (c & 31) << 7 | d[0];
    else if (c < 0xd0) add({ note: d[0], vel: d[1], gate: c & 15 });
    else if (c < 0xe0) add({ note: d[1], vel: d[2], gate: (c & 15) << 7 | d[0] });
    else if (c < 0xf0) add({ note: d[2], vel: d[3], gate: (c & 15) << 14 | d[0] << 7 | d[1] });
    else if (c === 0xf9) measure++;
    else if (c === 0xf7) meters.push([Math.max(0, measure), d[0]]);
    else if (c === 0xf4) ch = d[0] & 15;
    else if (c === 0xf5) add({ tempo: (d[0] | d[1] << 7) / 10 });
    else if (c === 0xfa) add({ polyTouch: d[0], value: d[1] });
    else if (c === 0xfb) add({ ctl: d[0], value: d[1] });
    else if (c === 0xfc) add({ program: d[2], flag: 0, bank: [d[1], d[0]] });
    else if (c === 0xfd) add({ touch: d[0] });
    else if (c === 0xfe) add({ bend: (d[1] << 7 | d[0]) - 8192 });
    else add({ code: [c, ...d] });
    o += n;
  }
}

/** The start of each measure in ticks: [from measure 0 to `count`]. */
export function measureStarts(s, count = s.measures) {
  const out = [0], change = new Map(s.meters.map((e) => [e.measure, e.meter]));
  let meter = s.meter;
  for (let m = 0; m < count; m++) { meter = change.get(m) ?? meter; out.push(out[m] + meterTicks(meter)); }
  return out;
}
function trackBytes(s, events, withMeters) {
  const out = [], starts = measureStarts(s), change = new Map(s.meters.map((e) => [e.measure, e.meter]));
  const end = events.reduce((n, e) => Math.max(n, e.tick), 0), list = [...events].sort((a, b) => a.tick - b.tick);
  let tick = 0, i = 0, ch = -1; // the channel is named when it changes and in every measure
  const rest = (to) => { let n = to - tick; while (n > 4095) { out.push(0xbf, 0x7f); n -= 4095; } if (n > 31) out.push(0xa0 | n >> 7, n & 127); else if (n > 0) out.push(0x80 | n); tick = to; };
  const put = (e) => { rest(e.tick); if (e.tempo === undefined && e.ch !== ch) { ch = e.ch; out.push(0xf4, ch & 15); } out.push(...(e.program !== undefined ? [0xfc, e.bank[1], e.bank[0], e.program] : e.note === undefined ? eventBytes(e) : [0xe0 | e.gate >> 14 & 15, e.gate >> 7 & 127, e.gate & 127, e.note, e.vel])); };
  for (let m = 0; m < s.measures; m++) {
    if (starts[m] > end && m && !(withMeters && s.meters.some((e) => e.measure >= m))) break;
    rest(starts[m]); out.push(0xf9); ch = -1;
    if (withMeters && m && change.has(m)) out.push(0xf7, change.get(m));
    while (i < list.length && (list[i].tick < starts[m + 1] || m === s.measures - 1)) put(list[i++]);
  }
  out.push(0xf2);
  return out;
}
/** The record of a song. */
export function writeSong(s) {
  const used = s.tracks.map((t) => (t.length ? 1 : 0)), total = used[0] + used[1], d = new Uint8Array(START), lists = [], blocks = [];
  d[0] = 0xf3; d[1] = s.meter; d[2] = s.measures >> 8; d[3] = s.measures & 255;
  clean(s.name).padEnd(NAME).slice(0, NAME).split('').forEach((c, i) => { d[4 + i] = c.charCodeAt(0); });
  for (const [k, at, , min, max] of MIXER) for (let c = 0; c < CHANNELS; c++) d[at + c] = Math.max(min, Math.min(max, s.mixer[c][k]));
  const at = []; let n = 0;
  for (const u of used) { at.push(START + lists.length); if (u) lists.push(n++); lists.push(0xf2); }
  while ((START + lists.length) % 4) lists.push(0);
  const table = START + lists.length; let from = table + 4 * total + 4;
  const places = [];
  s.tracks.forEach((t, i) => { if (!t.length) return; const b = trackBytes(s, t, !blocks.length); places.push(from); from += b.length; blocks.push(b); });
  d[0xa0] = 1; [at[0], at[1], table].forEach((v, i) => { d[0xa2 + 2 * i] = v >> 8; d[0xa3 + 2 * i] = v & 255; });
  d[0xa8] = used[0]; d[0xa9] = used[1]; d[0xaa] = total;
  const tempo = Math.max(30, Math.min(300, Math.round(s.tempo))); d[0xab] = Math.min(250, tempo); d[0xad] = tempo - d[0xab]; d[0xac] = s.repeat ? 1 : 0;
  return Uint8Array.from([...d, ...lists, ...places.flatMap((p) => [p >>> 24, p >> 16 & 255, p >> 8 & 255, p & 255]), 0xf2, 0, 0, 0, ...blocks.flat(), 0xf1]);
}

// ---------------------------------------------------------------- MIDI files
const START_CC = { 0: 'msb', 32: 'lsb', 7: 'volume', 10: 'pan', 91: 'reverb', 93: 'chorus', 74: 'cutoff' };
/** The channel messages as events. What a channel gets at the very start, before its first note, goes into the mixer as the unit does it. */
function channelEvents(list, m) {
  const events = [], open = new Map(), bank = [m.msb, m.lsb];
  let last = 0, start = true, some = false, program = false;
  for (const { tick, msg } of list) {
    const [status, a, v] = msg, kind = status & 0xf0, add = (e) => events.push({ tick, ...e }), on = kind === 0x90 && v > 0;
    last = tick; if (tick > 0 || on) start = false;
    if (kind === 0xb0 && a === 0) bank[0] = v; if (kind === 0xb0 && a === 32) bank[1] = v;
    if (on) { const e = { tick, note: a, vel: v, gate: 0 }; events.push(e); if (!open.has(a)) open.set(a, []); open.get(a).push(e); }
    else if (kind === 0x90 || kind === 0x80) { const e = open.get(a)?.shift(); if (e) e.gate = tick - e.tick; }
    else if (start && kind === 0xb0 && START_CC[a]) { m[START_CC[a]] = v; some = true; }
    else if (start && kind === 0xc0) { m.program = a; program = true; }
    else if (kind === 0xa0) add({ polyTouch: a, value: v });
    else if (kind === 0xb0) add({ ctl: a, value: v });
    else if (kind === 0xc0) add({ program: a, flag: 0, bank: [...bank] });
    else if (kind === 0xd0) add({ touch: a });
    else add({ bend: a + v * 128 - 8192 });
  }
  for (const l of open.values()) for (const e of l) e.gate = Math.max(1, last - e.tick);
  if (some || program) m.transmit = some ? 1 : 2;
  return events;
}
/** ... and back. */
const fromMixer = (m) => (m.transmit ? [{ tick: 0, program: m.program, flag: m.transmit === 1 ? 1 : 0, bank: [m.msb, m.lsb] }, ...(m.transmit === 1 ? Object.entries(START_CC).filter(([cc]) => cc !== '0' && cc !== '32').map(([cc, k]) => ({ tick: 0, ctl: Number(cc), value: m[k] })) : [])] : []);
/** A MIDI file as a song: { song, report }. Tracks named "TR2 ..." go into the second track. */
export function fromMidi(bytes, name = '') {
  const { format, tracks } = readChunks(bytes), report = [], s = emptySong(tracks[0]?.name.trim() || name || 'Song'), all = tracks.flatMap((t) => t.list);
  if (format === 2) throw new Error('A format 2 MIDI file (separate patterns) cannot be read as a song.');
  let sysex = 0;
  for (const t of tracks) {
    const to = /^TR2\b/.test(t.name) ? 1 : 0, by = Array.from({ length: CHANNELS }, () => []);
    for (const e of t.list) if (e.msg) { if (e.msg[0] < 0xf0) by[e.msg[0] & 15].push(e); else sysex++; }
    by.forEach((list, ch) => { if (list.length) s.tracks[to].push(...channelEvents(list, s.mixer[ch]).map((e) => ({ ch, ...e }))); });
  }
  if (sysex) report.push(`${sysex} SysEx message${sysex > 1 ? 's' : ''} left out: a song of the DTX900 has none.`);
  const metas = all.filter((e) => e.meta !== undefined).sort((a, b) => a.tick - b.tick), tempos = metas.filter((e) => e.meta === 0x51 && e.data.length === 3).map((e) => ({ tick: e.tick, bpm: 6e7 / (e.data[0] << 16 | e.data[1] << 8 | e.data[2]) }));
  const fit = (v) => Math.max(30, Math.min(300, v));
  if (tempos.some((e) => fit(e.bpm) !== e.bpm && Math.abs(fit(e.bpm) - e.bpm) > 0.05)) report.push('Tempos outside 30 to 300 became the nearest.');
  s.tempo = Math.round(fit(tempos[0]?.tick === 0 ? tempos[0].bpm : 120));
  for (const e of tempos) if (e.tick || Math.abs(e.bpm - s.tempo) > 0.05) s.tracks[0].push({ tick: e.tick, ch: 0, tempo: Math.round(fit(e.bpm)) }); // whole numbers, as the unit reads them
  let at = 0, measure = 0, meter = 0x1c;
  for (const e of metas.filter((x) => x.meta === 0x58 && x.data.length >= 2)) {
    let num = e.data[0], den = 1 << e.data[1];
    if (den === 2) { num *= 2; den = 4; }
    if (![4, 8, 16].includes(den) || num < 1 || num > 16) { report.push(`Meter ${e.data[0]}/${1 << e.data[1]} is not one of the DTX900's: left out.`); continue; }
    const steps = Math.max(0, Math.round((e.tick - at) / meterTicks(meter)));
    if (at + steps * meterTicks(meter) !== e.tick) report.push(`The meter ${num}/${den} starts inside a measure: it is at measure ${measure + steps + 1} now.`);
    at += steps * meterTicks(meter); measure += steps; meter = meterByte({ num, den });
    if (!measure) s.meter = meter; else { s.meters = s.meters.filter((x) => x.measure !== measure); s.meters.push({ measure, meter }); }
  }
  for (const t of s.tracks) t.sort((a, b) => a.tick - b.tick || (b.tempo !== undefined) - (a.tempo !== undefined));
  const end = Math.max(0, ...tracks.map((t) => t.last), ...s.tracks.flat().map((e) => e.tick + (e.gate ?? 0)));
  while (measureStarts(s).at(-1) < end && s.measures < 9999) s.measures++;
  s.measures = Math.max(s.measures, measure + 1);
  return { song: s, report };
}
/** A song as a MIDI file: one track for each channel of TR1 and TR2. */
export function toMidi(s) {
  const tempos = s.tracks.flat().filter((e) => e.tempo !== undefined).map((e) => ({ tick: e.tick, tempo: e.tempo })), end = measureStarts(s).at(-1), tracks = [];
  const first = Array.from({ length: CHANNELS }, (_, ch) => Math.max(0, s.tracks.findIndex((t) => t.some((e) => e.ch === ch)))); // the track that has the start values
  s.tracks.forEach((t, i) => { for (let ch = 0; ch < CHANNELS; ch++) { const events = [...(first[ch] === i ? fromMixer(s.mixer[ch]) : []), ...t.filter((e) => e.ch === ch && e.tempo === undefined)]; if (events.length) tracks.push({ name: `TR${i + 1} channel ${ch + 1}`, channel: ch, events, length: end }); } });
  return writeMidi({ name: s.name, tempo: s.tempo, tempos, meters: [{ measure: 0, meter: s.meter }, ...s.meters], tracks });
}
export const beatText = (meter) => { const m = meterOf(meter); return `${m.num}/${m.den}`; };
export const beatOptions = [4, 8, 16].flatMap((den) => Array.from({ length: 16 }, (_, i) => [meterByte({ num: i + 1, den }), `${i + 1}/${den}`]));
/** What a song holds in words. */
export const holds = (s) => { const n = s.tracks.map((t) => t.filter((e) => e.note !== undefined).length), ch = [...new Set(s.tracks.flat().filter((e) => e.note !== undefined).map((e) => e.ch + 1))].sort((a, b) => a - b); return `${n[0] + n[1]} notes${ch.length ? `, channel${ch.length > 1 ? 's' : ''} ${ch.join(', ')}` : ''}, ${s.measures} measure${s.measures === 1 ? '' : 's'}`; };
