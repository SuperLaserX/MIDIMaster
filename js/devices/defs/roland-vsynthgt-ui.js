// V-Synth GT: how the pages present the OS's parameters: labels as its screens have them, the two lists of the
// AP-Synthesis phrase model, tone and patch numbers with names, what an effect type's change does. No UI code here.
// Sources: the captions and help pages inside the OS (its page scripts "SYSTEM/xpage_...", "HELP_..."), quoted in
// docs/devices/roland-vsynth-gt.md.

import { readParam, formatParam } from '../../core/model/memmap.js';
import { dt1Chunks, intToAddr } from '../../core/midi/roland.js';
import { CATEGORIES, TONE, PATCH } from './roland-vsynthgt-fw.js';
import {
  MODEL, LONGEST, SETUP, TEMP_PATCH, PATCHES, TONES, PART_KEYS, toneBuilt, patchBuilt, sysBuilt, TONE_SLOTS, PATCH_SLOTS, pOf, slotDefaults, writeAt,
  apParam, apOf, apNumber, AP_MODELS, AP_WAVES, AP_NUMBER,
} from './roland-vsynthgt-core.js';
import { blockChange } from './roland-vsynthxt.js';
import { ccLabel, presentOscillators, presentStepModulator, presentArpeggio } from './roland-vsynthxt-ui.js';

export const number = (n) => String(n + 1).padStart(3, '0');
/** The part whose temporary tone the Tone page edits (0 Upper, 1 Lower). */
export const edit = { part: 0 };

// ------------------------------------------------------------------ all pages
const ccNames = (p) => { if (p.options?.some(([, l]) => /^CC\d\d$/.test(l))) p.options = p.options.map(([v, l]) => [v, /^CC(\d\d)$/.test(l) ? ccLabel(Number(l.slice(2))) : l]); };
for (const b of [toneBuilt, patchBuilt, sysBuilt]) b.params.forEach(ccNames);
for (const b of [toneBuilt, patchBuilt]) for (const p of b.params) if (p.kind === 'char') p.group = 'Name';
for (const p of [pOf(toneBuilt, 'c', 'Tone Category'), pOf(patchBuilt, 'c', 'Patch Category')]) { p.options = CATEGORIES.map((c, i) => [i, c]); delete p.format; }

/** A bank select and program number as one list: `at` = the parameter with the MSB, `total` sounds in banks of 128. */
function soundList({ key, msb, lsb, pc, label, help, total, names, send, after }) {
  for (const p of [msb, lsb, pc]) p.hidden = true;
  return {
    key, label, name: label, section: msb.section, group: msb.group, offset: msb.offset, at: msb.at, size: 3, min: 0, max: 127 * 16384 + 16383, help,
    get: (d) => d[msb.offset] * 16384 + d[lsb.offset] * 128 + d[pc.offset],
    set: (d, v) => { d[msb.offset] = (v >> 14) & 127; d[lsb.offset] = (v >> 7) & 127; d[pc.offset] = v & 127; },
    send, after, generator: false, options: Array.from({ length: total }, (_, i) => [87 * 16384 + i, number(i)]),
    dynamic: (d, ctx) => {
      const list = ctx?.names?.[names];
      const options = Array.from({ length: total }, (_, i) => { const name = list?.get(`${i >> 7}:${i & 127}`); return [87 * 16384 + i, `${number(i)}${name ? ` ${name}` : ''}`]; });
      const v = d ? d[msb.offset] * 16384 + d[lsb.offset] * 128 + d[pc.offset] : options[0][0];
      if (!options.some(([x]) => x === v)) options.push([v, `Bank ${v >> 14}/${(v >> 7) & 127}, number ${(v & 127) + 1}`]);
      return { options };
    },
  };
}
const insertBefore = (built, p, extra) => built.params.splice(built.params.indexOf(p), 0, ...extra);
/** Values that the unit changed itself: read them again when their page opens. */
export const forget = (ctx, ...keys) => { for (const k of keys) ctx?.loaded?.delete?.(k); };

// ------------------------------------------------------------------ system
{
  const s = (name) => pOf(sysBuilt, 's0', name);
  const [msb, lsb, pc] = [s('Patch Bank Select MSB (CC# 0)'), s('Patch Bank Select LSB (CC# 32)'), s('Patch Program Number (PC)')];
  insertBefore(sysBuilt, msb, [soundList({
    key: 's0_patch', msb, lsb, pc, label: 'Patch', total: PATCHES, names: 'patch', help: 'The patch the V-Synth GT plays. A change here selects it.',
    send: (_v, ctx, d) => writeAt(ctx.deviceId, SETUP, d.slice(msb.offset, msb.offset + 3)),
    after: (_d, _v, ctx) => { forget(ctx, 'patch', 'tone'); return null; },
  })]);
  const rx = pOf(sysBuilt, 's1', 'Patch Receive Channel');
  rx.options = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]); delete rx.format;
}
// SYSTEM screens: the tab names and captions of the pages "System Common" and "System Controller"
const SYSTEM_LABELS = {
  'Clock Source': ['Clock Source', 'MIDI', 'What the tempo follows: the patch (INT), MIDI clock or USB MIDI clock.'],
  'Clock Out': ['Clock Out', 'MIDI', 'Transmits MIDI clock.'],
  'Receive Program Change': ['Receive Program Change', 'MIDI'], 'Receive Bank Select': ['Receive Bank Select', 'MIDI'],
  'Patch Receive Switch': ['Receive Sw', 'MIDI', 'OFF: the V-Synth GT ignores MIDI messages on its channel.'], 'Patch Receive Channel': ['Receive MIDI Ch', 'MIDI'],
  'Master Tune': ['Master Tune', 'Master'], 'Master Key Shift': ['Master Key Shift', 'Master'], 'Master Level': ['Master Level', 'Master'],
  'Patch Remain': ['Patch Remain', 'Master', 'ON: notes that sound go on when you select another patch.'],
  'Mix/Parallel': ['Mix/Parallel', 'Master'],
  'Transmit Program Change': ['Transmit Program Change', 'MIDI transmit'], 'Transmit Bank Select': ['Transmit Bank Select', 'MIDI transmit'], 'Patch Transmit Channel': ['Transmit MIDI Ch', 'MIDI transmit'],
  'Keyboard Velocity': [null, 'Keyboard'], 'Keyboard Sens': [null, 'Keyboard'], 'Aftertouch Sens': [null, 'Keyboard'],
  'Pad Assign X': ['Pad Assign X', 'Pad', 'The controller number the Time Trip Pad sends in X-Y mode, left to right.'],
  'Pad Assign Y': ['Pad Assign Y', 'Pad', 'The controller number the Time Trip Pad sends in X-Y mode, up and down.'],
  'Time Trip Assign X': ['Time Trip Assign X', 'Pad'], 'Time Trip Assign Y': ['Time Trip Assign Y', 'Pad'],
  'Knob 1 Assign': ['C1 Knob Assign', 'C1/C2 knob'], 'Knob 2 Assign': ['C2 Knob Assign', 'C1/C2 knob'],
  'S1 Assign': ['S1 Assign', 'S1/S2'], 'S2 Assign': ['S2 Assign', 'S1/S2'],
};
for (const p of sysBuilt.params) {
  const s = SYSTEM_LABELS[p.name] || (/^Beam/.test(p.name) ? [p.name.replace(/^Beam/, 'D Beam'), 'D Beam'] : /Pedal/.test(p.name) ? [null, 'Pedal'] : /^EQ/.test(p.name) ? [null, 'System EQ'] : null);
  if (!s) continue;
  if (s[0]) p.label = s[0];
  p.group = s[1];
  if (s[2]) p.help = s[2];
}
const eqKeys = (n) => pOf(sysBuilt, 's1', n).key;
export const SYSTEM_GROUPS = {
  'System EQ': { eq: { bands: [
    { type: 'lowshelf', freq: eqKeys('EQ Low Freq'), gain: eqKeys('EQ Low Gain'), label: 'Low' },
    { type: 'peak', freq: eqKeys('EQ Mid 1 Freq'), gain: eqKeys('EQ Mid 1 Gain'), q: eqKeys('EQ Mid 1 Q'), label: 'Mid 1' },
    { type: 'peak', freq: eqKeys('EQ Mid 2 Freq'), gain: eqKeys('EQ Mid 2 Gain'), q: eqKeys('EQ Mid 2 Q'), label: 'Mid 2' },
    { type: 'highshelf', freq: eqKeys('EQ Hi Freq'), gain: eqKeys('EQ Hi Gain'), label: 'High' },
  ] } },
};

// ------------------------------------------------------------------ patch
export const PATCH_GROUPS = {};
export const partTone = []; // each part's tone list
PART_KEYS.forEach((k, i) => {
  const at = (name) => pOf(patchBuilt, `p${i}`, name);
  const Part = i ? 'Lower' : 'Upper';
  for (const p of patchBuilt.params.filter((x) => x.section === k)) {
    p.group = /^Receive (?!Switch)/.test(p.name) ? 'Receive switch' : /^(Key Range|Chromatic)/.test(p.name) ? 'Key range and bender' : 'Tone';
  }
  const [msb, lsb, pc] = [at('Tone Bank Select MSB (CC# 0)'), at('Tone Bank Select LSB (CC# 32)'), at('Tone Program Number (PC)')];
  const list = soundList({
    key: `p${i}_tone`, msb, lsb, pc, label: 'Tone', total: TONES, names: 'tone', help: `The user tone the ${Part} part plays. A change loads the tone; changes not stored on the Tone page are lost.`,
    send: (_v, ctx, d) => writeAt(ctx.deviceId, TEMP_PATCH + msb.at, d.slice(msb.offset, msb.offset + 3)),
    after: (_d, _v, ctx) => { forget(ctx, 'tone'); return null; },
  });
  partTone.push(list);
  insertBefore(patchBuilt, msb, [list]);
  for (const p of patchBuilt.params) if (p.section === k && p.group === 'Receive switch') p.label = p.label.replace(/^Receive /, '');
  const sw = at('Receive Switch');
  sw.label = `${Part} switch`; sw.help = `OFF: the ${Part} part is silent.`;
});
for (const p of patchBuilt.params) {
  if (p.name === 'APM Tone Select') { p.label = 'AP-Synthesis Tone Select'; p.group = 'Common'; }
  if (/^Vocal Designer/.test(p.name)) p.group = 'Vocal Designer';
}
presentArpeggio(patchBuilt, PATCH_GROUPS);

// ------------------------------------------------------------------ tone
// the attack and release of these cards belong to a detector or change the phrase: not an envelope to draw
export const TONE_GROUPS = { 'Structure and MOD': { envelope: false }, Performance: { envelope: false }, 'Vocal Designer': { envelope: false } };
presentStepModulator(toneBuilt, TONE_GROUPS);
presentArpeggio(toneBuilt, TONE_GROUPS);
export { presentOscillators };

{
  const sw = (name, label, help) => { const p = pOf(toneBuilt, 'sw', name); p.label = label; p.help = help; p.group = 'Structure'; };
  sw('AP-Synthesis Switch', 'AP-Synthesis', 'Adds the AP-Synthesis sound of this tone (tab AP-Synthesis).');
  sw('Vocal Designer Structure Switch', 'Vocal Designer structure', 'ON: structure type 5 of the STRUCTURE screen. The Vocal Designer takes the place of the zones\' structure types 1 to 4.');
  sw('Vocal Designer Switch', 'Vocal Designer Switch', 'Switches the Vocal Designer on or off in structure type 5.');
  for (const p of toneBuilt.params) if (p.name === 'Structure Type') p.help = '1: OSC 1 and OSC 2 through MOD, COSM 1 and COSM 2. 2: OSC 2 joins after COSM 1. 3: each oscillator has its own COSM. 4: MOD and COSM work on the AP-Synthesis sound too.';
}

// what picks one of several things is a list, never a knob
const PICKS = /^(Current Zone|Zone \d+ Knob Set|Track \d Zone|Mic Setting Number|Structure Type|Sampling Template|Patch Palette (Bank|Number)|Control Number|Arpeggio End Point|Track \d End Point)$/;
for (const b of [toneBuilt, patchBuilt, sysBuilt]) for (const p of b.params) {
  if (!PICKS.test(p.name) || p.options) continue;
  p.options = Array.from({ length: p.max - p.min + 1 }, (_, i) => [p.min + i, formatParam(p, p.min + i)]);
  delete p.format;
}

// AP-Synthesis
const DESTS = ['Dynamics Ctrl1', 'Dynamics Ctrl2', 'Fade 1', 'Fade 2', 'Portamento', 'Vibrato', 'Tremolo', 'Pizzicato', 'Mono/Poly', 'Volume', 'Pan'];
const modelOf = (d) => (d ? apOf(readParam(d, apParam))[1] : 1);
// which phrase models have the target (1 Sax, 2 Erhu, 3 Flute, 4 Violin, 5 Multifade): the OS's "AP-Synth: Control" help
const DEST_MODELS = { 'Fade 1': [5], 'Fade 2': [5], Portamento: [1, 2, 4, 5], Tremolo: [4], Pizzicato: [4], 'Mono/Poly': [4] };
for (const p of toneBuilt.params) {
  if (p.section !== 'aps') continue;
  const m = /^Control Assign Dest (\d+) (Source|Polarity)$/.exec(p.name);
  if (m && !p.unused) {
    const dest = DESTS[Number(m[1]) - 1];
    p.group = 'Controllers'; p.label = `${dest} ${m[2]}`;
    const only = DEST_MODELS[dest];
    if (only) p.dynamic = (d) => ({ hidden: !only.includes(modelOf(d)) });
  } else if (p.fxSlot) p.group = 'Performance';
  else if (/^(Octave Shift|Coarse Tune|AP-S Pitch Fine Tune)$/.test(p.name)) { p.group = 'Pitch'; if (/Fine/.test(p.name)) p.label = 'Fine Tune'; } else if (/Send Level|Output/.test(p.name)) p.group = 'Output';
  else { p.group = 'Phrase model'; p.label = p.label.replace(/^AP-S /, ''); }
}
/** The messages of a block from parameter `p` (its type) to its last slot: a new type goes with its values. */
const blockFrom = (b, p, base, ctx, d) => {
  const last = b.slots.at(-1);
  return dt1Chunks(MODEL, ctx.deviceId, intToAddr(base + p.at), d.slice(p.offset, last.offset + last.nibbles), LONGEST);
};
const apBlock = TONE_SLOTS.find((b) => b.kind === 'aps');
{
  apParam.hidden = true; apParam.unused = false; apParam.combined = true;
  const put = (d, n) => { const was = apOf(d[apParam.offset])[1]; d[apParam.offset] = n; if (apOf(n)[1] !== was) slotDefaults(d, apBlock, TONE); };
  const common = { section: 'aps', group: 'Phrase model', offset: apParam.offset, at: apParam.at, size: 1, relayout: true, send: (_v, ctx, d, from) => (from ? writeAt(ctx.deviceId, tonePos() + apParam.at, [d[apParam.offset]]) : blockFrom(apBlock, apParam, tonePos(), ctx, d)) };
  insertBefore(toneBuilt, toneBuilt.params.find((p) => p.section === 'aps'), [
    {
      ...common, key: 'ap_wave', label: 'Source Waveform', name: 'Source Waveform', min: 0, max: AP_WAVES.length - 1, default: 0,
      options: AP_WAVES.map((n, i) => [i, i ? `${String(i).padStart(2, '0')} ${n}` : n]), help: 'The waveform the phrase model plays. It comes with a phrase model it works with.',
      get: (d) => apOf(d[apParam.offset])[0],
      set: (d, w) => { const [was, model] = apOf(d[apParam.offset]); if (w !== was) put(d, apNumber(w, model)); },
    },
    {
      ...common, key: 'ap_model', label: 'Phrase Model', name: 'Phrase Model', min: 0, max: 5, default: 0, help: 'How the sound behaves: the playing techniques of the instrument. A new model starts with its own values at 0.',
      get: (d) => apOf(d[apParam.offset])[1],
      set: (d, model) => { const [w, was] = apOf(d[apParam.offset]); if (model !== was && AP_NUMBER[w]?.[model - 1]) put(d, AP_NUMBER[w][model - 1]); },
      dynamic: (d) => { const w = d ? apOf(d[apParam.offset])[0] : 0; return { options: w ? AP_MODELS.map((n, i) => [i + 1, n]).filter(([m]) => AP_NUMBER[w][m - 1]) : [[0, 'OFF']] }; },
    },
  ]);
}

// Vocal Designer
for (const p of toneBuilt.params) {
  if (p.section !== 'vocal') continue;
  if (p.name === 'Vocoder Type') { p.label = 'Vocal Designer Type'; p.group = 'Vocal Designer'; } else if (/Send Level|Output/.test(p.name)) p.group = 'Output';
  else if (/Mic Setting|Natural/.test(p.name)) p.group = 'Mic';
}

// ------------------------------------------------------------------ effect types
// The OS keeps the old values when a message sets a type; this editor writes the new type's default values and sends the
// whole block, so a type never plays with another type's numbers.
export const tonePos = () => TEMP_PATCH_TONE(edit.part);
function TEMP_PATCH_TONE(part) { return 0x2000000 + part * 0x4000; } // A('10 00 00 00') + part x 00 01 00 00
for (const [blocks, T, base] of [[TONE_SLOTS, TONE, () => tonePos()], [PATCH_SLOTS, PATCH, () => TEMP_PATCH]]) {
  for (const b of blocks) {
    if (b.kind === 'aps') continue;
    const p = b.typeParam;
    p.relayout = true;
    p.set = (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; slotDefaults(d, b, T); };
    p.send = (_v, ctx, d, from) => (from ? writeAt(ctx.deviceId, base() + p.at, [d[p.offset]]) : blockFrom(b, p, base(), ctx, d));
  }
}

/** The addresses of a parameter's own bytes in a message. */
const own = (p, d) => d.slice(p.offset, p.offset + (p.nibbles || 1));
for (const p of toneBuilt.params) p.send ??= (_v, ctx, d, from) => (from && blockChange(toneBuilt, tonePos(), p, ctx, d, from, MODEL, LONGEST)) || writeAt(ctx.deviceId, tonePos() + p.at, own(p, d));
for (const p of patchBuilt.params) p.send ??= (_v, ctx, d) => writeAt(ctx.deviceId, TEMP_PATCH + p.at, own(p, d));
for (const p of sysBuilt.params) p.send ??= (_v, ctx, d) => writeAt(ctx.deviceId, p.at, own(p, d));
