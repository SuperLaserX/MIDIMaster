// Boss DS-330 Dr. Synth: a 16-part GS sound module (28 voices) with two modes on its panel's Mode page.
//   SINGLE Mode   one of 128 tones and a drum set, edited on the panel; model 55h (this file)
//   MULTI Mode    GS: 16 parts, two drum maps, reverb and chorus; model 42h (roland-gs.js)
// Everything here was read from its ROM (C1.00 R1.00) and checked by running that ROM's own message handler and display
// routines (tools/boss/ds330_machine.mjs, tests/boss-ds330-emu.test.js). Notes: docs/devices/boss-ds330.md.
//
// Model 55h, 3-byte addresses:
//   20 00 00   program map, 128 bytes: the tone each program change selects
//   20 01 00   settings, 23 bytes: master tune (4 nibbles), key shift, PRG RX, VOL RX, the last tone of each of the 16 groups
//   21 00 00   the tone playing now: 39 bytes, then its number
//   22 nn 00   user tone nn, 39 bytes (heard once the tone is selected again)
//   23 00 00   drum set, 12 bytes
// The settings are stored but not applied when they arrive this way: the GS message for the same setting goes too, as the
// panel's own pages send it to the sound engine.

import { dt1, rq1, parseDt1, readBlock } from '../../core/midi/roland.js';
import { writeParam } from '../../core/model/memmap.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { gsModule, hexBytes, noteText, GS_MODEL } from './roland-gs.js';
import { ds330Translators } from './boss-ds330-translate.js';
import * as D from './boss-ds330-data.js';

const MODEL = [0x55];
const NAME = 'DS-330';
const dev = (ctx) => ctx?.deviceId ?? 0x10;
export const TONE_BYTES = 39, TONE_SIZE = 40, DRUM_SIZE = 12, SETUP_SIZE = 151, SETTINGS_AT = 128;

export const tuneText = (v) => { let t = D.TUNE[0][1]; for (const [from, text] of D.TUNE) { if (from > v) break; t = text; } return `${t} Hz`; };

// ------------------------------------------------------------------ the GS side
const CHORUSES = ['Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Feedback chorus', 'Flanger', 'Short delay', 'Short delay (FB)']; // the GS format's names: no DS-330 page shows this list
export const GS = gsModule({
  id: 'boss-ds330', name: NAME, tones: D.TONES, kits: D.KITS, kitValues: (i) => fromBase64(D.KIT_VALUES[i]),
  reverbs: D.REVERBS, choruses: CHORUSES, reverbPresets: D.REVERB_PRESETS, chorusPresets: D.CHORUS_PRESETS,
  system: hexBytes(D.GS_SYSTEM), drumPart: hexBytes(D.GS_DRUM_PART), part: hexBytes(D.GS_PART), tune: tuneText,
  multiNote: 'For Multi mode. Choosing a drum part\'s kit loads the kit\'s own values into its drum map.',
  partsNote: 'The 16 parts of Multi mode (GS).',
});

// ------------------------------------------------------------------ Single mode: the tones
const OFFON = [[0, 'Off'], [1, 'On']];
export const toneNo = (i) => `${(i >> 3) + 1}-${(i & 7) + 1}`; // as the MAP page shows it: group, number
const TONE_LIST = D.TONES.map((t, i) => [i, `${toneNo(i)} ${t[0][1]}`]);
const toneMax = hexBytes(D.TONE_MAX), toneMin = hexBytes(D.TONE_MIN), drumMax = hexBytes(D.DRUM_MAX);
const offset64 = (v) => `${v > 64 ? '+' : ''}${v - 64}`;
const variationName = (pc, v) => D.TONES[pc]?.find(([bank]) => bank === D.VARIATIONS[pc][v])?.[1] ?? D.TONES[pc]?.[0][1] ?? '';
const variationList = (pc) => D.VARIATIONS[pc].map((_, v) => [v, variationName(pc, v)]);

export const TONE = [];
const T = (offset, label, group, extra = {}) => TONE.push({
  key: `t${String(offset).padStart(2, '0')}`, offset, label, group,
  ...(extra.options ? {} : { min: toneMin[offset] ?? 0, max: toneMax[offset] ?? 127 }), ...extra,
});
const variation = (at, tone) => ({
  options: [[0, '1'], [1, '2'], [2, '3']], dynamic: (d) => ({ options: variationList(d[tone]) }), help: 'The tone or its variation, where it has one.',
});
T(39, 'Tone', 'Tone', { options: TONE_LIST, after: (d) => { d[36] = Math.min(d[36], D.VARIATIONS[d[39]].length - 1); }, help: 'The tone these settings play. Edit on a tone in the list reads its own settings.' });
T(36, 'Variation', 'Tone', variation(36, 39));
T(7, 'Level', 'Tone', { help: 'TONE Lev.' });
T(24, 'Mono / poly', 'Tone', { options: [[0, 'Mono'], [1, 'Poly']], control: 'switch' });
T(6, 'FAT', 'Tone', { options: OFFON, control: 'switch', help: 'Doubles the tone.' });
T(8, 'FAT type', 'Tone', { options: D.FATS.map((l, i) => [i, l]), help: 'Octave 1: one copy an octave down; Octave 2: one and two octaves down; Detune: two copies slightly apart, stronger in Detune 2.' });
T(5, 'LOW / SUB', 'LOW and SUB tones', { options: [[0, 'Off'], [1, 'LOW (split)'], [2, 'SUB (layer)']], help: 'LOW: a second tone below the split point. SUB: a second tone on every key.' });
T(0, 'Split point', 'LOW and SUB tones', { format: noteText, control: 'list', help: 'SplitPt: the highest key of the LOW tone.' });
const second = (tone, vari) => ({ options: TONE_LIST, resets: vari, after: (d) => { d[vari] = 0; } });
T(1, 'LOW tone', 'LOW and SUB tones', { ...second(1, 37), help: 'It plays with the settings stored for that tone.' });
T(37, 'LOW variation', 'LOW and SUB tones', variation(37, 1));
T(2, 'LOW level', 'LOW and SUB tones', { help: 'LOW Lev.' });
T(3, 'SUB tone', 'LOW and SUB tones', { ...second(3, 38), help: 'It plays with the settings stored for that tone.' });
T(38, 'SUB variation', 'LOW and SUB tones', variation(38, 3));
T(4, 'SUB level', 'LOW and SUB tones', { help: 'SUB Lev.' });
T(16, 'Reverb', 'Reverb', { options: OFFON, control: 'switch' });
T(9, 'Type', 'Reverb', { options: D.REVERBS.map((l, i) => [i, l]), help: 'REV.' });
T(18, 'Level', 'Reverb', { help: 'REV:Lev.' });
T(10, 'Time', 'Reverb', { help: 'REV:Time.' });
T(11, 'Delay feedback', 'Reverb', { help: 'REV:DlyFB, for Delay and PanDly.' });
T(17, 'Chorus', 'Chorus', { options: OFFON, control: 'switch' });
T(19, 'Level', 'Chorus', { help: 'CHO:Lev.' });
T(12, 'Delay', 'Chorus', { help: 'CHO:Dly.' });
T(13, 'Rate', 'Chorus', { help: 'CHO:Rate.' });
T(14, 'Depth', 'Chorus', { help: 'CHO:Dep.' });
T(15, 'Feedback', 'Chorus', { help: 'CHO:FBack.' });
T(31, 'Cutoff freq.', 'Filter and envelope', { format: offset64, help: 'CUTOFF F: added to the tone\'s own value.' });
T(32, 'Resonance', 'Filter and envelope', { format: offset64 });
T(33, 'Attack time', 'Filter and envelope', { format: offset64 });
T(34, 'Decay time', 'Filter and envelope', { format: offset64 });
T(35, 'Release time', 'Filter and envelope', { format: offset64 });
T(25, 'Rate', 'Vibrato', { format: offset64 });
T(26, 'Depth', 'Vibrato', { format: offset64 });
T(27, 'Delay', 'Vibrato', { format: offset64 });
T(20, 'Bend range', 'Controllers', { format: (v) => String(v - 64), help: 'BEND Rng, in semitones.' });
T(21, 'Modulation depth', 'Controllers', { help: 'MOD Dep.' });
T(22, 'Velocity depth', 'Controllers', { help: 'VEL Dep.' });
T(23, 'Velocity offset', 'Controllers', { help: 'VEL Offst.' });
T(28, 'Hold 1', 'Controllers', { options: OFFON, control: 'switch', help: 'The hold pedal reaches this tone.' });
T(29, 'Portamento', 'Controllers', { options: OFFON, control: 'switch', help: 'PORT.' });
T(30, 'Portamento time', 'Controllers', { help: 'PORT Time.' });

export function toneDefault(i = 0) {
  const d = new Uint8Array(TONE_SIZE);
  d.set(hexBytes(D.TONE_INIT));
  const own = hexBytes(D.TONE_OWN);
  [d[17], d[8], d[1], d[3]] = own.subarray(i * 4, i * 4 + 4);
  d[39] = i;
  return d;
}
export const toneName = (d) => variationName(d[39], d[36]);

// ------------------------------------------------------------------ Single mode: the drum set
export const DRUM = [];
const R = (offset, label, group, extra = {}) => DRUM.push({ key: `d${String(offset).padStart(2, '0')}`, offset, label, group, ...(extra.options ? {} : { min: 0, max: drumMax[offset] }), ...extra });
R(0, 'Level', 'Drum set', { help: 'TONE Lev.' });
R(8, 'Reverb', 'Reverb', { options: OFFON, control: 'switch' });
R(1, 'Type', 'Reverb', { options: D.REVERBS.map((l, i) => [i, l]), help: 'REV.' });
R(10, 'Level', 'Reverb', { help: 'REV:Lev.' });
R(2, 'Time', 'Reverb', { help: 'REV:Time.' });
R(3, 'Delay feedback', 'Reverb', { help: 'REV:DlyFB, for Delay and PanDly.' });
R(9, 'Chorus', 'Chorus', { options: OFFON, control: 'switch' });
R(11, 'Level', 'Chorus', { help: 'CHO:Lev.' });
R(4, 'Delay', 'Chorus', { help: 'CHO:Dly.' });
R(5, 'Rate', 'Chorus', { help: 'CHO:Rate.' });
R(6, 'Depth', 'Chorus', { help: 'CHO:Dep.' });
R(7, 'Feedback', 'Chorus', { help: 'CHO:FBack.' });

// ------------------------------------------------------------------ Single mode: the set-up (program map, settings)
const S0 = SETTINGS_AT;
export const SETUP = [
  { key: 'tune', label: 'Tune', offset: S0, nibbles: 4, min: 0x18, max: 0x7e8, format: tuneText, group: 'Settings', section: 'settings', help: 'TUNE: the pitch of A4.' },
  { key: 'keyShift', label: 'Key shift', offset: S0 + 4, min: 0x28, max: 0x58, format: offset64, group: 'Settings', section: 'settings', help: 'KEY Shift, in semitones.' },
  { key: 'prgRx', label: 'Receive program change', offset: S0 + 5, options: OFFON, control: 'switch', group: 'Settings', section: 'settings', help: 'PRG RX.' },
  { key: 'volRx', label: 'Receive volume', offset: S0 + 6, options: OFFON, control: 'switch', group: 'Settings', section: 'settings', help: 'VOL RX.' },
  ...Array.from({ length: 16 }, (_, g) => ({ key: `last${g}`, label: `Group ${g + 1}`, offset: S0 + 7 + g, options: TONE_LIST.slice(g * 8, g * 8 + 8).map(([i, l]) => [i & 7, l]), group: 'Tone each group recalls', section: 'settings', help: 'The tone the DS-330 goes to when this group is chosen on its panel.' })),
  ...Array.from({ length: 128 }, (_, p) => ({ key: `map${p}`, label: `Program ${p + 1}`, offset: p, options: TONE_LIST, group: `Programs ${(p & ~15) + 1}-${(p | 15) + 1}`, section: 'map', help: 'MAP: the tone this program change selects.' })),
];
export function setupDefault() {
  const d = new Uint8Array(SETUP_SIZE);
  for (let i = 0; i < 128; i++) d[i] = i;
  d.set([0, 4, 0, 0, 0x40, 1, 1], S0);
  return d;
}

// ------------------------------------------------------------------ messages
const set = (addr, data, ctx) => dt1(MODEL, dev(ctx), addr, data);
const gs = (addr, data, ctx) => dt1(GS_MODEL, dev(ctx), addr, data);
/** The GS messages that make the sound engine take a setting (the unit's own pages do the same). */
export const applySetting = {
  tune: (d, ctx) => [gs([0x40, 0, 0], Array.from(d.subarray(S0, S0 + 4)), ctx)],
  keyShift: (d, ctx) => [gs([0x40, 0, 5], [d[S0 + 4]], ctx)],
  prgRx: (d, ctx) => [1, 4, 5].map((b) => gs([0x40, 0x10 | b, 5], [d[S0 + 5]], ctx)),
};
const toneMessage = (d, ctx) => set([0x21, 0, 0], Array.from(d.subarray(0, TONE_SIZE)), ctx);
const storeMessage = (i, d, ctx) => set([0x22, i, 0], Array.from(d.subarray(0, TONE_BYTES)), ctx);
const drumMessage = (d, ctx) => set([0x23, 0, 0], Array.from(d), ctx);
const setupMessages = (d, ctx) => [set([0x20, 0, 0], Array.from(d.subarray(0, 128)), ctx), set([0x20, 1, 0], Array.from(d.subarray(S0)), ctx)];
const setupAndApply = (d, ctx) => [...setupMessages(d, ctx), ...Object.values(applySetting).flatMap((f) => f(d, ctx))];

function sendTone(p, v, data, ctx) {
  const d = Uint8Array.from(data);
  writeParam(d, p, v);
  const out = [set([0x21, 0, p.offset], [d[p.offset]], ctx)];
  if (p.resets !== undefined) out.push(set([0x21, 0, p.resets], [0], ctx)); // LOW / SUB tone: back to its first variation
  if (p.key === 't39') out.push(set([0x21, 0, 36], [Math.min(d[36], D.VARIATIONS[d[39]].length - 1)], ctx));
  return out;
}
function sendSetup(p, v, data, ctx) {
  const d = Uint8Array.from(data);
  writeParam(d, p, v);
  const at = p.offset < S0 ? [0x20, 0, p.offset] : [0x20, 1, p.offset - S0];
  return [set(at, Array.from(d.subarray(p.offset, p.offset + (p.nibbles ?? 1))), ctx), ...(applySetting[p.key]?.(d, ctx) ?? [])];
}

// ------------------------------------------------------------------ reads (Single mode answers, Multi mode does not)
const SINGLE_ONLY = `No answer. The ${NAME} sends this in Single mode only (Mode page: SINGLE Mode).`;
const single = async (f) => { try { return await f(); } catch (err) { if (err?.cancelled || !/no reply|timed? ?out|timeout|no answer/i.test(err?.message ?? '')) throw err; throw new Error(SINGLE_ONLY); } };
const read = (api, addr, size) => single(() => readBlock(api.g.client, MODEL, dev(api.ctx), addr, size, { timeout: 1500, quiet: 500, retries: 1 }));
async function readStored(api, i) {
  const d = new Uint8Array(TONE_SIZE);
  d.set(await read(api, [0x22, i, 0], TONE_BYTES));
  d[39] = i;
  return d;
}
async function play(api, _bank, i) {
  const d = await readStored(api, i);
  api.send(toneMessage(d, api.ctx));
  return d;
}

// ------------------------------------------------------------------ .syx files, Branch Library
const parse = (raw) => { const p = parseDt1(raw, MODEL, 3); return p?.ok ? p : null; };
const clampTo = (d, params) => { for (const p of params) { const at = p.offset; if (p.options && !p.options.some(([v]) => v === d[at])) d[at] = p.options[0][0]; else if (!p.options && !p.nibbles) d[at] = Math.max(p.min, Math.min(p.max, d[at])); } return d; };
const blockFrom = (hh, size, init, take) => (msgs) => {
  let d = null;
  for (const m of msgs) {
    const p = parse(m);
    if (p?.addr[0] !== hh) continue;
    d ??= init();
    const at = take(p);
    p.data.forEach((v, i) => { if (at + i < size) d[at + i] = v; });
  }
  return d;
};
const toneFrom = (msgs) => {
  const live = blockFrom(0x21, TONE_SIZE, toneDefault, (p) => p.addr[2])(msgs);
  if (live) return clampTo(live, TONE);
  const p = msgs.map(parse).find((x) => x?.addr[0] === 0x22);
  if (!p) return null;
  const d = toneDefault(p.addr[1]);
  p.data.forEach((v, i) => { if (p.addr[2] + i < TONE_BYTES) d[p.addr[2] + i] = v; });
  return clampTo(d, TONE);
};
const drumFrom = blockFrom(0x23, DRUM_SIZE, () => hexBytes(D.DRUM_INIT), (p) => p.addr[2]);
const setupBytes = blockFrom(0x20, SETUP_SIZE, setupDefault, (p) => p.addr[1] * 128 + p.addr[2]);
const setupFrom = (msgs) => setupBytes(mendTune(msgs));

// The DS-330 leaves the third digit of its master tune out (0) when it sends the settings: its ROM forgets to load the
// value there (42E80-42E8F). Its GS memory holds the same tune whole, so the digit is taken from there when the other
// three agree.
const mend = (three, whole) => (whole?.length >= 4 && three[2] === 0 && [0, 1, 3].every((i) => three[i] === whole[i]) ? Array.from(whole.slice(0, 4)) : null);
/** The messages of a dump, the master tune of the settings mended from the GS system message among them. */
export function mendTune(msgs) {
  const gsMsg = msgs.map((m) => parseDt1(m, GS_MODEL, 3)).find((p) => p?.ok && ((p.addr[0] === 0x48 && !p.addr[1] && !p.addr[2]) || (p.addr[0] === 0x40 && !p.addr[1] && !p.addr[2])));
  if (!gsMsg) return msgs;
  return msgs.map((m) => {
    const p = parse(m);
    if (p?.addr[0] !== 0x20 || p.addr[1] !== 1 || p.addr[2] !== 0 || p.data.length < 4) return m;
    const whole = mend(p.data, gsMsg.data);
    return whole ? Uint8Array.from(dt1(MODEL, p.dev, p.addr, [...whole, ...p.data.slice(4)])) : m;
  });
}
async function readSetup(api) {
  const d = await read(api, [0x20, 0, 0], SETUP_SIZE);
  if (!d[S0 + 2]) {
    const whole = mend(d.subarray(S0, S0 + 4), await readBlock(api.g.client, GS_MODEL, dev(api.ctx), [0x40, 0, 0], 4, { timeout: 1500, quiet: 300, retries: 1 }).catch(() => null));
    if (whole) d.set(whole, S0);
  }
  return d;
}

/** A model 55h message with a tone, the drum set or the set-up in it. */
const holds = (raw) => {
  const p = parse(raw);
  if (!p?.data.length) return false;
  const [hh, mm, ll] = p.addr;
  return hh === 0x20 ? mm * 128 + ll < SETUP_SIZE : hh === 0x21 ? !mm && ll < TONE_SIZE : hh === 0x22 ? ll < TONE_BYTES : hh === 0x23 && !mm && ll < DRUM_SIZE;
};

function libraryItems(msgs) {
  const out = [];
  for (const m of msgs) {
    const p = holds(m) && parse(m);
    if (p?.addr?.[0] !== 0x22 && p?.addr?.[0] !== 0x21) continue;
    const d = toneFrom([m]);
    const stored = p.addr[0] === 0x22;
    out.push({ key: stored ? `tone${p.addr[1]}` : 'tone', label: stored ? `Tone ${toneNo(p.addr[1])}` : 'Tone playing', name: toneName(d), object: 'tone', data: d, msgs: [toneMessage(d)] });
  }
  for (const [hh, from, key, label, build] of [[0x23, drumFrom, 'drumset', 'Drum set', (d) => [drumMessage(d)]], [0x20, setupFrom, 'setup', 'Set-up', setupAndApply]]) {
    const own = (hh === 0x20 ? mendTune(msgs) : msgs).filter((m) => holds(m) && parse(m).addr[0] === hh);
    if (own.length) { const d = from(own); out.push({ key, label, name: '', object: key, data: d, msgs: build(d) }); }
  }
  return [...out, ...GS.libraryItems(msgs)];
}

// ------------------------------------------------------------------ demo mode: a DS-330 in memory
export function simulate() {
  const st = {
    multi: false, device: 0x10, gsResetRx: true, gs: GS.memory(), setup: setupDefault(), drum: hexBytes(D.DRUM_INIT),
    tones: Array.from({ length: 128 }, (_, i) => toneDefault(i).subarray(0, TONE_BYTES)), now: toneDefault(0),
  };
  const ok = (v, p) => (p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max);
  const byteOf = (params) => { const m = []; for (const p of params) m[p.offset] = p; return m; };
  const TONE_AT = byteOf(TONE), DRUM_AT = byteOf(DRUM);
  const put = (d, from, data, at) => data.forEach((v, i) => { const p = at[from + i]; if (p && ok(v, p)) d[from + i] = v; }); // out of range: ignored
  const area = (hh, mm) => (hh === 0x21 && mm === 0 ? [st.now, TONE_AT] : hh === 0x22 ? [st.tones[mm], TONE_AT] : hh === 0x23 && mm === 0 ? [st.drum, DRUM_AT] : null);
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0 || b[1] !== 0x41 || b[2] !== st.device || (b[4] !== 0x11 && b[4] !== 0x12)) return null;
      const write = b[4] === 0x12, addr = Array.from(b.slice(5, 8)), data = Array.from(b.slice(8, -2));
      const size = write ? 0 : data[0] * 16384 + data[1] * 128 + data[2];
      const [hh, mm, ll] = addr;
      if (b[3] === 0x42) {
        if (!write) {
          if (hh === 0x40 && mm >= 0x30 && mm < 0x40 && ll === 0) return size === 32 ? [dt1(GS_MODEL, st.device, addr, [...IDENT.padEnd(32)].map((c) => c.charCodeAt(0)))] : null;
          return st.gs.read(addr, size)?.map(([a, x]) => dt1(GS_MODEL, st.device, a, x)) ?? null;
        }
        if (hh === 0x40 && mm === 0 && ll === 0x7f) { if (st.gsResetRx) { if (data[0] === 0x7f) st.multi = false; else if (!st.multi) { st.multi = true; st.gs.reset(); } } return null; }
        if (st.multi || hh === 0x40) st.gs.write(addr, data);
        return null;
      }
      if (b[3] !== 0x55 || st.multi) return null;
      if (hh === 0x20) {
        const at = mm * 128 + ll;
        if (write) { data.forEach((v, i) => { if (at + i < SETUP_SIZE) st.setup[at + i] = v; }); return null; }
        return size ? [dt1(MODEL, st.device, [0x20, 0, 0], Array.from(st.setup.subarray(0, 128))), dt1(MODEL, st.device, [0x20, 1, 0], Array.from(st.setup.subarray(S0)).map((v, i) => (i === 2 ? 0 : v)))] : null;
      }
      const a = area(hh, mm);
      if (!a) return null;
      if (write) { put(a[0], ll, data, a[1]); return null; }
      if (!size) return null;
      if (hh === 0x22) return Array.from({ length: Math.min(128 - mm, (data[1] || 0) + 1) }, (_, i) => dt1(MODEL, st.device, [0x22, mm + i, 0], Array.from(st.tones[mm + i])));
      return [dt1(MODEL, st.device, [hh, 0, 0], Array.from(a[0]))];
    },
  };
}
const IDENT = 'GS Standard  VER=1.20MA1.10';

// ------------------------------------------------------------------ mode changes
const MULTI_ACTION = {
  label: 'Multi mode', title: `GS reset: the ${NAME} goes to Multi mode, parts and effects at their starting values (GSresetRX On)`,
  run: async (api) => { if (await api.confirm('Multi mode', `The ${NAME} goes to Multi mode with every part and effect at its starting value.`, 'Switch')) api.send(GS.reset(api.ctx)); },
};
const SINGLE_ACTION = {
  label: 'Single mode', title: `The ${NAME} goes back to Single mode when it was switched on in Single mode (GSresetRX On); otherwise use its Mode page`,
  run: async (api) => api.send(gs([0x40, 0, 0x7f], [0x7f], api.ctx)),
};
const singleObject = { note: 'For Single mode (Mode page).', actions: [SINGLE_ACTION] };
const [gsParts, gsDrums, gsSystem] = GS.objects;
const flat = (f) => (d, ctx) => f(d, ctx).flat();
const TR = ds330Translators({ TONE, DRUM, D, toneDefault, toneName, variationName });

const STEP = { expect: 1, gap: 50, retry: 1, timeout: 1500, silentOk: true };
const takes = (hh) => (raw) => parse(raw)?.addr[0] === hh;
const ask = (addr, size) => (ctx) => rq1(MODEL, dev(ctx), addr, size);

export default {
  deviceIds: ['boss-ds330'],
  simulate,
  coverage: 'Every setting the DS-330 keeps, named and shown as its ROM shows it: the 128 tones of Single mode with their LOW and SUB tones, the drum set, the program map, and in Multi mode (GS) the 16 parts, both drum maps, reverb, chorus and master settings.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 40, // the DS-330 leaves this between its own packets
  unitSetup: [
    { name: 'Mode', value: 'SINGLE Mode', where: 'Mode page', need: 'the Tones, Drum set and Set-up pages.' },
    { name: 'Mode (GS)', value: 'MULTI Mode', where: 'Mode page', need: 'sending all parts and the drum maps.', more: 'The MIDI channels, Parts and Effects pages read, and change one value at a time, in both modes.' },
    { name: 'DEVICE No.', value: '17', where: 'DEVICE No. page', need: 'Everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
    { name: 'GSresetRX', value: 'On', where: 'GSresetRX page', need: 'the Multi mode and Single mode buttons.' },
  ],
  probe: { bytes: (ctx) => rq1(GS_MODEL, dev(ctx), [0x40, 0x30, 0], 32), match: (raw) => { const p = parseDt1(raw, GS_MODEL, 3); return !!p?.ok && String.fromCharCode(...p.data).trimEnd() === IDENT; } },
  // only what gives a library item: the rest (a GS reset) stays stored SysEx
  recognise: (raw) => holds(raw) || GS.carries(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0x55) || GS.carries(raw),
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && (raw[3] === 0x55 || raw[3] === 0x42) && raw[4] === 0x11,
  describe: (raw) => {
    const p = parse(raw);
    if (p) return ({ 0x20: 'DS-330 set-up', 0x21: 'DS-330 tone playing', 0x22: `DS-330 tone ${toneNo(p.addr[1])}`, 0x23: 'DS-330 drum set' })[p.addr[0]] ?? null;
    if (raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0x55 && raw[4] === 0x11) return 'DS-330 data request';
    return GS.describe(raw);
  },
  libraryItems,
  objects: [
    {
      key: 'tone', page: 'Tones', icon: '◆', label: 'Tone', size: TONE_SIZE, init: () => toneDefault(0), params: TONE, cols: 3, name: toneName,
      fetch: (api) => read(api, [0x21, 0, 0], TONE_SIZE), sendParam: sendTone,
      groupInfo: { 'Filter and envelope': { envelope: false } }, // offsets, not an envelope
      ...singleObject,
      note: 'For Single mode (Mode page). Changes are heard at once; Store keeps them in the tone.',
      sendAll: { label: `Send to ${NAME}`, title: 'Send the whole tone; it plays at once', build: toneMessage },
      slots: {
        label: 'Tones', banks: [[0, 'User tones']], count: 128, slotLabel: (_b, i) => toneNo(i), names: () => D.TONES.map((t) => t[0][1]), name: toneName,
        fetch: play, play, writable: () => true,
        store: (_b, i, ctx, data) => storeMessage(i, data, ctx),
        storeQuestion: (_b, i, _ctx, data) => `Store these settings in tone ${toneNo(i)}?${data[39] === i ? '' : ` They were made for ${toneNo(data[39])} ${toneName(data)}; tone ${toneNo(i)} always plays ${D.TONES[i][0][1]}.`}`,
        note: () => 'Each tone keeps its own settings. A stored change is heard the next time the tone is chosen.',
      },
      toSyx: toneMessage, fromSyx: toneFrom,
      toCommon: TR.toneToCommon, fromCommon: TR.toneFromCommon,
      actions: [
        { label: 'Factory settings', title: 'This tone\'s settings as the DS-330 leaves the factory, in the editor and the tone playing', run: async (api) => { const d = toneDefault(api.data[39]); api.setData(d); api.send(toneMessage(d, api.ctx)); } },
        SINGLE_ACTION,
      ],
    },
    {
      key: 'drumset', page: 'Drum set', icon: '◎', label: 'Drum set', size: DRUM_SIZE, init: () => hexBytes(D.DRUM_INIT), params: DRUM, cols: 3,
      fetch: (api) => read(api, [0x23, 0, 0], DRUM_SIZE),
      sendParam: (p, v, _d, ctx) => set([0x23, 0, p.offset], [v], ctx),
      ...singleObject,
      note: 'For Single mode (Mode page). The DS-330 plays with new values from the next button pressed on it in drum mode.',
      sendAll: { label: `Send to ${NAME}`, build: drumMessage }, toSyx: drumMessage, fromSyx: drumFrom,
      toCommon: TR.drumToCommon, fromCommon: TR.drumFromCommon,
    },
    {
      key: 'setup', page: 'Set-up', icon: '⚙', label: 'Set-up', size: SETUP_SIZE, init: setupDefault, params: SETUP, cols: 4,
      sections: [{ key: 'settings', label: 'Settings' }, { key: 'map', label: 'Program map' }],
      fetch: readSetup, sendParam: sendSetup,
      ...singleObject,
      sendAll: { label: `Send to ${NAME}`, build: setupAndApply }, toSyx: flat(setupMessages), fromSyx: setupFrom,
    },
    { ...gsParts, warning: 'Send to DS-330 works in Multi mode only.', actions: [MULTI_ACTION] },
    { ...gsDrums, warning: 'The DS-330 takes changes here in Multi mode only.', actions: [MULTI_ACTION] },
    { ...gsSystem, actions: [MULTI_ACTION] },
  ],
  fullDump: [
    { label: 'Set-up (Single mode)', bytes: ask([0x20, 0, 0], SETUP_SIZE), ...STEP, expect: 2, accept: takes(0x20) },
    { label: '128 tones (Single mode)', bytes: ask([0x22, 0, 0], 0x7f * 128), ...STEP, expect: 128, seconds: 12, accept: takes(0x22) },
    { label: 'Tone playing (Single mode)', bytes: ask([0x21, 0, 0], TONE_SIZE), ...STEP, accept: takes(0x21) },
    { label: 'Drum set (Single mode)', bytes: ask([0x23, 0, 0], DRUM_SIZE), ...STEP, accept: takes(0x23) },
    ...GS.REQUESTS.map((r) => ({ gap: 50, retry: 1, timeout: 2000, ...r })),
  ],
  // the master tune of the saved settings, whole (mendTune)
  afterFullDump: ({ results }) => {
    const all = results.flatMap((r) => r.messages ?? []);
    for (const r of results) if (r.messages?.some((m) => parse(m)?.addr[0] === 0x20)) { const fixed = mendTune(all); r.messages = r.messages.map((m) => fixed[all.indexOf(m)]); }
  },
  requests: [
    { label: 'Set-up (Single mode)', bytes: ask([0x20, 0, 0], SETUP_SIZE) },
    { label: 'Tone playing (Single mode)', bytes: ask([0x21, 0, 0], TONE_SIZE) },
    { label: '128 tones (Single mode)', bytes: ask([0x22, 0, 0], 0x7f * 128) },
    { label: 'Drum set (Single mode)', bytes: ask([0x23, 0, 0], DRUM_SIZE) },
    ...GS.REQUESTS.map(({ label, bytes }) => ({ label, bytes })),
  ],
};

export const _test = { MODEL, toneMessage, storeMessage, drumMessage, setupMessages, setupAndApply, sendTone, sendSetup, toneFrom, drumFrom, setupFrom, variationList, IDENT };
