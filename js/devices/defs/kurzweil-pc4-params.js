// The pages of the Kurzweil PC4, K2700 and K2088. A program's layers are the PC3's (kurzweil-vast-params.js) with a few more choices; what
// is new is here: FM layers, the step arpeggiator, the CC sequencer, pads that play notes, and a multi's zones with their controllers.
// Where each value sits was found by setting it on the unit's own pages in the emulator (docs/devices/kurzweil-pc4.md).

import * as DATA from './kurzweil-pc4-data.js';
import { FX as FXS, FX_TEXTS } from './kurzweil-pc4-fx.js';
import * as K from './kurzweil-pc4-model.js';
import { vastParams } from './kurzweil-vast-params.js';

const { Q, Z, A, CC, CTL, SW, PAD, LIST, r32, put32 } = K, { HEAD, T, P, u16, s16, put16, layersOf, layerAt, zonesOf, zoneAt, isKb3 } = K.M;
const range = (a, n) => Array.from({ length: n }, (_, i) => a + i);
// bits of a layer's byte 11h
const DOWN = 1, UP = 2, ON3 = 4, RESONANCE = 8;
/** What a program is found under: category -> its sub-categories, the first one being "Default". */
const CATEGORIES = [['None'], ['Piano', 'German', 'Japanese', 'Triple Strike'], ['E.Piano', 'Tine EP 77', 'Tine EP 73', 'Reed EP'], ['Clav', 'Clavier', 'Harpsichord', 'Celeste'], ['Organ', 'Tone Wheel (KB3)', 'Italian Combo', 'British Combo'], ['Strings', 'Tape Strings'], ['Pad'], ['Synth', 'Poly', 'Lead', 'Synth Bass'], ['Brass/Wind'], ['Ensemble', 'Tape Winds'], ['Hybrid'], ['Guitar/Bass', 'Guitar', 'Bass'], ['Drum/Perc', 'Drums', 'Percussion'], ['Misc', 'Tape Voices']];
/** The controllers and switches of a zone, in the unit's order: [name, where it is among the zone's]. */
export const CONTROLS = {
  ctl: [['Pitch Wheel Up', 0], ['Pitch Wheel Down', 1], ['Mod Wheel', 2], ['Pressure', 3]], sliders: range(0, 9).map((i) => [`Slider ${i + 1}`, i < 4 ? 4 + i : 10 + i]), knobs: range(0, 9).map((i) => [`Knob ${i + 1}`, 19 + i]),
  pedals: [['CC Pedal 1', 8], ['CC Pedal 2', 9], ['Ribbon Section 1', 11], ['Ribbon Section 2', 12], ['Ribbon Section 3', 13]],
};
export const SWITCHES = {
  switches: [['Variation', 4], ...range(0, 9).map((i) => [`Switch ${i + 1}`, 8 + i]), ['Arp On/Off', 3], ['Arp Latch', 2]], pedals: [['Sw.Pedal 1a', 5], ['Sw.Pedal 1b', 17], ['Sw.Pedal 2a', 6], ['Sw.Pedal 2b', 7]],
  keys: range(0, 12).map((i) => [`Key ${i + 1}`, 18 + i]), padsw: range(0, 16).map((i) => [`Pad ${i + 1}`, 30 + i]),
};
export const DUR = 167, ARPS = 168, TUNING = 173, CCSEQ = 174;

/** The parameters for one of the units; N: the names of its factory objects. V: what a follower (kurzweil-forte-def.js) has in place of the PC4's:
 *  data, effects, model, controls and switches; edit(page, parameters, tools): the last word on a page's parameters. */
export function pc4Params(N, V = {}) {
  const { D = DATA, FX = FXS, M = K.M, controls = CONTROLS, switches = SWITCHES, edit = (_page, list) => list } = V, { S } = M;
  const X = vastParams({ D, N, FX, FX_TEXTS, M, setupWord: 'Multi', qaFirst: true }), { value, count, table, OFF_ON, CHANNELS, SEND_WORDS, SEND, CURVES, NOTE, fxValues } = X.tools, { choicesOf, textOf, view, shownLayer, shownZone } = X;
  Object.assign(X.FACTORY, { [DUR]: table(N.DUR_PATTERNS), [ARPS]: table(N.ARPS), [TUNING]: table(N.TUNINGS), [CCSEQ]: table(N.CC_SEQS) });
  const none = (type, text = 'None') => (ctx, now) => choicesOf(type, ctx, now, [[0, text]]);
  const KEYS = [[255, 'None'], ...range(0, 128).map((v) => [v, textOf(1, v)])], NOTES = count(NOTE);

  // ---------------------------------------------------------------- an arpeggiator, 46 bytes and four lists of steps, at at(d)
  const arpMode = (d, a) => s16(d, a + 0x28), listAt = (a, k) => a + A.LISTS + k * LIST, stepsIn = (d, a) => r32(d, a + A.COUNT);
  /** Gives the four lists n steps; new ones play the note as it is: no shift, no change of velocity, 100%, a sixteenth. */
  const STEP = [0, 0, 100, 16];
  function setSteps(d, a, n) {
    for (let k = 0; k < 4; k++) {
      const l = listAt(a, k), had = d[l + 2] === 1 ? u16(d, l + 4) : 0;
      d[l] = 0; d[l + 1] = 1; d[l + 2] = 1; d[l + 3] = 2; put16(d, l + 4, n);
      for (let i = had; i < n; i++) d[l + 6 + i] = STEP[k];
      d.fill(0, l + 6 + n, l + LIST);
    }
    put32(d, a + A.COUNT, n);
  }
  function arpRows(section, key, at, o = {}) {
    const out = [], hidden = (d) => !!o.hide?.(d), put = (group, k, off, label, more = {}) => out.push(value((d) => at(d) + off, { key: `${key}.${k}`, section, group, label, ...more, hide: (d) => hidden(d) || !!more.hide?.(d) }));
    const mode = (d) => arpMode(d, at(d)), off = (d) => mode(d) < 0, seq = (d) => mode(d) === 1, classic = (d) => mode(d) === 0, W = (k, f, label, more = {}) => put('Arpeggiator', k, f, label, { ...more, hide: (d) => off(d) || !!more.hide?.(d) });
    put('Arpeggiator', 'mode', 0x28, 'Mode', { n: 2, choices: [[0, 'Classic'], [1, 'Step Sequencer'], [-1, 'Off']], relayout: true, after: (d, v) => { if (v === 1 && !stepsIn(d, at(d))) setSteps(d, at(d), 4); } });
    W('on', 6, 'State', { choices: OFF_ON }); W('tempo', 0x10, 'Tempo', { n: 2, lo: 0, hi: 32000, disp: 227, format: (v) => (v ? (v / 100).toFixed(2) : 'System'), parse: (t) => (/^s/i.test(t) ? 0 : Math.round(parseFloat(t) * 100)), help: 'System (0): the unit\'s own tempo.' });
    W('low', 4, 'Low Key', { disp: 1 }); W('high', 5, 'High Key', { disp: 1 }); W('latch', 7, 'Latch', { disp: 114, hi: 9 });
    W('order', 8, 'Play Order', { disp: 115, hi: 8, hide: seq }); W('gliss', 9, 'Glissando', { choices: OFF_ON, hide: seq, help: 'Not on the unit\'s panel.' });
    W('beats', 0x0c, 'Beats', { n: 2, disp: 113, lo: 1, hi: 384, input: 'number', hide: seq, help: '16: sixteenth notes.' });
    W('vel', 0x12, 'Velocity', { disp: 117, hi: 23, relayout: true }); W('fixed', 0x13, 'Fixed Velocity', { lo: 1, hi: 127, hide: (d) => d[at(d) + 0x12] !== 5 }); W('pattern', 0x0a, 'Velocity Pattern', { n: 2, list: none(T.VELPATTERN), hide: (d) => d[at(d) + 0x12] !== 6 });
    W('durmode', 0x24, 'Duration Mode', { n: 2, choices: count(['Fixed', 'Pattern']), relayout: true, hide: seq }); W('dur', 0x0e, 'Duration', { n: 2, disp: 78, lo: 0, hi: 100, hide: (d) => classic(d) && u16(d, at(d) + 0x24) === 1 }); W('durpattern', 0x26, 'Duration Pattern', { n: 2, list: none(DUR), hide: (d) => seq(d) || u16(d, at(d) + 0x24) !== 1 });
    const patt = (d) => u16(d, at(d) + 0x19) === 1, G = (k, f, label, more = {}) => put('Shift', k, f, label, { ...more, hide: (d) => off(d) || !!more.hide?.(d) });
    G('shiftmode', 0x19, 'Shift Mode', { n: 2, choices: count(['Alg', 'Patt']), relayout: true, hide: seq, help: 'Alg: by Shift Amount. Patt: by a pattern.' }); G('shift', 0x15, 'Shift Amount', { disp: 167, lo: -88, hi: 88, hide: (d) => seq(d) || patt(d) }); G('shiftpattern', 0x2c, 'Shift Pattern', { n: 2, list: none(T.SHIFT), hide: (d) => seq(d) || !patt(d) });
    G('limit', 0x16, 'Shift Limit', { lo: 0, hi: 60 }); G('option', 0x17, 'Limit Option', { disp: 116, hi: 6 });
    if (o.sync) { const Y = (k, f, label, more = {}) => put('Sync', k, f, label, { ...more, hide: off }); Y('sync', 0x1b, 'Sync Type', { n: 2, disp: 150, hi: 10 }); Y('syncto', 0x1d, 'Sync To', { n: 2, disp: 149, hi: 35 }); Y('nbeats', 0x1f, 'Num Beats', { lo: 1, hi: 32 }); }
    out.push({ key: `${key}.steps`, section, group: 'Shift steps', label: 'Number Steps', min: 0, max: 48, input: 'number', relayout: true, get: (d) => stepsIn(d, at(d)), set: (d, v) => setSteps(d, at(d), v), dynamic: (d) => (hidden(d) || !seq(d) ? { hidden: true } : {}) });
    [['Shift steps', 'sh', -88, 88, (v) => v < -88 ? 'Rest' : `${v > 0 ? '+' : ''}${v} ST`], ['Velocity steps', 'sv', -127, 127, (v) => v < -127 ? 'Rest' : `${v > 0 ? '+' : ''}${v}`], ['Duration steps', 'sd', 0, 127, (v) => `${v}%`], ['Step lengths', 'sl', 1, 127, (v) => `1/${v}`]].forEach(([group, k, lo, hi, format], n) => {
      for (const i of range(0, 48)) out.push({ key: `${key}.${k}${i + 1}`, section, group, label: `Step ${i + 1}`, min: lo < 0 ? lo - 1 : lo, max: hi, format, get: (d) => { const v = d[listAt(at(d), n) + 6 + i]; return lo < 0 ? Math.max(lo - 1, v << 24 >> 24) : v; }, set: (d, v) => { d[listAt(at(d), n) + 6 + i] = (lo < 0 && v < lo ? -128 : v) & 255; }, dynamic: (d) => (hidden(d) || !seq(d) || i >= stepsIn(d, at(d)) ? { hidden: true } : {}) });
    });
    return out;
  }

  // ---------------------------------------------------------------- the CC sequencer: 13 numbers, then four sequences, at at(d)
  function ccRows(section, key, at) {
    const out = [], put = (group, k, off, label, more = {}) => out.push(value((d) => at(d) + off, { key: `${key}.${k}`, section, group, label, n: 4, ...more }));
    put('CC sequencer', 'state', 0x0c, 'State', { choices: OFF_ON }); put('CC sequencer', 'tempo', 0x10, 'Tempo', { lo: 0, hi: 32000, format: (v) => (v ? (v / 100).toFixed(2) : 'System'), parse: (t) => (/^s/i.test(t) ? 0 : Math.round(parseFloat(t) * 100)), help: 'System (0): the unit\'s own tempo.' });
    put('CC sequencer', 'note', 0x14, 'Note Value', { disp: 255, lo: 1, hi: 128, input: 'number' }); put('CC sequencer', 'dest', 0x1c, 'MIDI Destination', { disp: 254, lo: 0, hi: 7 }); put('CC sequencer', 'sync', 0x20, 'Sync', { disp: 251, lo: 0, hi: 6 });
    out.push({ key: `${key}.steps`, section, group: 'CC sequencer', label: 'Number Steps', min: 1, max: CC.STEPS, input: 'number', relayout: true, get: (d) => r32(d, at(d) + 0x18), set: (d, v) => { const a = at(d), had = r32(d, a + 0x18); put32(d, a + 0x18, v); for (const s of range(0, CC.SEQS)) for (let i = had; i < v; i++) put32(d, seqAt(a, s) + CC.SEQ + 4 * i, 64); for (const s of range(0, CC.SEQS)) d.fill(0, seqAt(a, s) + CC.SEQ + 4 * v, seqAt(a, s) + CC.SEQ + 4 * CC.STEPS); } });
    const seqAt = (a, s) => a + CC.HEAD + s * (CC.SEQ + 4 * CC.STEPS);
    for (const s of range(0, CC.SEQS)) {
      const g = `Sequence ${s + 1}`, base = CC.HEAD + s * (CC.SEQ + 4 * CC.STEPS), k = (t) => `s${s + 1}.${t}`;
      put(g, k('state'), base, 'State', { choices: OFF_ON }); put(g, k('cc'), base + 4, 'MIDI CC', { disp: 253, lo: 0, hi: 127 }); put(g, k('mode'), base + 8, 'Mode', { disp: 252, lo: 0, hi: 17, relayout: true, help: 'User: the steps below.' });
      put(g, k('scale'), base + 12, 'Scale', { disp: 78, lo: 0, hi: 200 }); put(g, k('offset'), base + 16, 'Offset', { lo: -127, hi: 127 }); put(g, k('modscale'), base + 20, 'Scale Mod', { disp: 253, lo: 0, hi: 127 }); put(g, k('modoffset'), base + 24, 'Offset Mod', { disp: 253, lo: 0, hi: 127 });
      for (const i of range(0, CC.STEPS)) put(`${g} steps`, k(`v${i + 1}`), base + CC.SEQ + 4 * i, `Step ${i + 1}`, { disp: 76, lo: -1, hi: 127, format: (v) => (v < 0 ? 'None' : String(v)), hide: (d) => i >= r32(d, at(d) + 0x18) || r32(d, at(d) + base + 8) !== 0 });
    }
    return out;
  }

  // ---------------------------------------------------------------- programs
  function programParams() {
    const X0 = HEAD, layer = (o) => (d) => layerAt(shownLayer(d)) + o, notFm = (d) => !K.isFm(d, layerAt(shownLayer(d)));
    const out = X.programParams().filter((p) => !/^((arp|pad)\.|start\d)/.test(p.key)), at = (k) => out.findIndex((p) => p.key === k), put = (section, group, key, where, label, o) => value(where, { key, section, group, label, ...o });
    const swap = (k, p) => { out[at(k)] = p; }, after = (k, ...p) => out.splice(at(k) + 1, 0, ...p);
    // more choices than on the PC3: their second bit is in a byte of its own, F6h of the file's layer, 11h of ours
    const two = (key, group, label, o, get, set) => ({ key, section: 'layer', group, label, control: 'list', ...o, get: (d) => get(d, layerAt(shownLayer(d))), set: (d, v) => set(d, layerAt(shownLayer(d)), v), dynamic: (d) => (isKb3(d) ? { hidden: true } : {}) });
    swap('trig', two('trig', 'Playing', 'Trigger', { options: count(['Normal', 'Reverse', 'Pedal Down', 'Pedal Up']), help: 'Reverse: when the key is let go. Pedal: when the sustain pedal moves.' }, (d, l) => (d[l + 0x11] & DOWN ? 2 : d[l + 0x11] & UP ? 3 : d[l + 7] >> 7), (d, l, v) => { d[l + 7] = d[l + 7] & 127 | (v === 1 ? 128 : 0); d[l + 0x11] = d[l + 0x11] & ~(DOWN | UP) | [0, 0, DOWN, UP][v]; }));
    swap('suspdl', two('suspdl', 'Pedals and release', 'Sustain Pedal', { options: SUSTAIN }, (d, l) => sustainOf(d, l), (d, l, v) => { d[l + 6] = d[l + 6] & ~0x42 | [2, 0, 0x40, 0][v]; d[l + 0x11] = d[l + 0x11] & ~ON3 | (v === 3 ? ON3 : 0); }));
    after('playback', put('keymap', 'Keymap', 'resonance', layer(0x11), 'String Resonance', { mask: RESONANCE, choices: OFF_ON, hide: isKb3 }));
    swap('category', put('common', 'Program', 'category', X0 + 0x0a, 'Category', { choices: CATEGORIES.map(([n], i) => [i, n]), relayout: true, after: (d) => { d[X0 + SUBCAT] = 0; }, help: 'What the unit finds the program under.' }));
    after('category', { ...put('common', 'Program', 'subcategory', X0 + SUBCAT, 'Sub Category', { choices: count(['Default', '1', '2', '3']) }), dynamic: (d) => { const c = CATEGORIES[d[X0 + 0x0a]] ?? [], now = d[X0 + SUBCAT]; return c.length < 2 && !now ? { hidden: true } : { options: [[0, 'Default'], ...c.slice(1).map((n, i) => [i + 1, n]), ...(now >= c.length && now ? [[now, String(now)]] : [])] }; } });
    out.push(
      put('common', 'Tuning', 'inton', X0 + Q.EXTRA + 2, 'Intonation', { n: 2, list: none(T.INTONATION, 'The unit\'s') }), put('common', 'Tuning', 'intonkey', X0 + Q.EXTRA + 4, 'Intonation Key', { n: 2, choices: NOTES }), put('common', 'Tuning', 'tuning', X0 + Q.EXTRA + 0x2c, 'Tuning Map', { n: 4, list: none(TUNING) }),
    );
    // FM: a layer that is a six-operator voice in place of a keymap
    const fm = (o) => (d) => K.fmAt(shownLayer(d)) + o, F = (section, group, key, o, label, more = {}) => out.push(put(section, group, `fm.${key}`, fm(o), label, { n: 4, ...more, hide: (d) => notFm(d) || !!more.hide?.(d) }));
    const chooser = (section) => out.push({ ...out[at('layer@layer')], key: `layer@${section}`, section, dynamic: (d) => { const n = range(0, layersOf(d)).filter((l) => K.isFm(d, layerAt(l))); return !n.length || (n.length < 2 && !notFm(d)) ? { hidden: true } : { options: range(0, layersOf(d)).map((l) => [l, `${l + 1} of ${layersOf(d)}${n.includes(l) ? '' : ', no FM'}`]) }; } });
    chooser('fm');
    F('fm', 'Voice', 'alg', 4, 'Algorithm', { choices: range(1, 32).map((v) => [v, String(v)]) }); F('fm', 'Voice', 'feedback', 0x0c, 'Feedback', { lo: 0, hi: 7 }); F('fm', 'Voice', 'keysync', 0x10, 'Oscillator Key Sync', { choices: OFF_ON }); F('fm', 'Voice', 'transpose', 0x14, 'Transpose', { disp: 14, lo: -128, hi: 127 }); F('fm', 'Voice', 'detune', 0xa0, 'Detune', { disp: 17, lo: -100, hi: 100 });
    range(0, 4).forEach((i) => { F('fm', 'Pitch envelope', `pr${i + 1}`, 0x4c + 4 * i, `Rate ${i + 1}`, { lo: 0, hi: 99 }); F('fm', 'Pitch envelope', `pl${i + 1}`, 0x3c + 4 * i, `Level ${i + 1}`, { lo: 0, hi: 99 }); });
    F('fm', 'LFO', 'wave', 0x1c, 'FM LFO Shape', { disp: 248, lo: 0, hi: 5 }); F('fm', 'LFO', 'speed', 0x20, 'FM LFO Speed', { lo: 0, hi: 99 }); F('fm', 'LFO', 'delay', 0x24, 'FM LFO Delay', { lo: 0, hi: 99 }); F('fm', 'LFO', 'sync', 0x28, 'FM LFO Key Sync', { choices: OFF_ON });
    F('fm', 'LFO', 'amd', 0x2c, 'Amp Mod Depth', { lo: 0, hi: 99 }); F('fm', 'LFO', 'pmd', 0x30, 'Pitch Mod Depth', { lo: 0, hi: 99 }); F('fm', 'LFO', 'pms', 0x34, 'Pitch Mod Sensitivity', { lo: 0, hi: 7 });
    F('fm', 'Controllers', 'mwp', 0x64, 'Modwheel LFO->Pitch', { lo: 0, hi: 99 }); F('fm', 'Controllers', 'mwa', 0x68, 'Modwheel LFO->Amp', { lo: 0, hi: 99 }); F('fm', 'Controllers', 'atp', 0x94, 'Pressure LFO->Pitch', { lo: 0, hi: 99 }); F('fm', 'Controllers', 'ata', 0x98, 'Pressure LFO->Amp', { lo: 0, hi: 99 });
    for (const n of range(0, 6)) {
      const g = `op${n + 1}`, b = 0xc0 + 0x80 * n, O = (group, key, o, label, more) => F(g, group, `${g}.${key}`, b + o, label, more), fixed = (d) => r32(d, fm(b + 4)(d)) === 1;
      chooser(g);
      O('Frequency', 'fixed', 4, 'Mode', { disp: 238, lo: 0, hi: 1, relayout: true }); O('Frequency', 'int', 8, 'Coarse', { lo: 0, hi: 63 }); O('Frequency', 'frac', 0x0c, 'Fine', { disp: 240, lo: 0, hi: 199, show: (d) => (fixed(d) ? { format: (v) => String(v) } : {}) }); O('Frequency', 'detune', 0x14, 'Detune', { disp: 260, lo: 0, hi: 14 });
      O('Output', 'level', 0x10, 'Level', { lo: 0, hi: 99 }); O('Output', 'wave', 0x6c, 'Waveform', { disp: 262, lo: 0, hi: 2 }); O('Output', 'input', 0x5c, 'Input Source', { disp: 261, lo: 0, hi: 3, help: 'Keymap or another layer in place of the operators below.' }); O('Output', 'kvs', 0x40, 'KeyVel Sensitivity', { lo: 0, hi: 7 }); O('Output', 'ams', 0x44, 'AM Sensitivity', { lo: 0, hi: 3 });
      range(0, 4).forEach((i) => { O('Envelope', `r${i + 1}`, 0x2c + 4 * i, `Rate ${i + 1}`, { lo: 0, hi: 99 }); O('Envelope', `l${i + 1}`, 0x1c + 4 * i, `Level ${i + 1}`, { lo: 0, hi: 99 }); }); O('Envelope', 'krs', 0x3c, 'Key Rate Scaling', { lo: 0, hi: 7 });
      O('Level scaling', 'bp', 0x48, 'Break Point', { disp: 247, lo: 0, hi: 127 }); O('Level scaling', 'ld', 0x4c, 'Left Depth', { lo: 0, hi: 99 }); O('Level scaling', 'lc', 0x54, 'Left Curve', { disp: 249, lo: 0, hi: 3 }); O('Level scaling', 'rd', 0x50, 'Right Depth', { lo: 0, hi: 99 }); O('Level scaling', 'rc', 0x58, 'Right Curve', { disp: 249, lo: 0, hi: 3 });
      for (const [group, key, o, disp, deep] of [['Frequency modulation', 'fq', 0x60, 53, 123], ['Level modulation', 'lv', 0x66, 42, 127]]) for (const [k, off, label, more] of [['src1', 0, 'Source 1', 0], ['depth', 1, 'Depth', 1], ['src2', 5, 'Source 2', 0], ['dctl', 2, 'Depth Control', 0], ['min', 3, 'Min Depth', 1], ['max', 4, 'Max Depth', 1]]) O(group, `${key}.${k}`, o + off, label, { n: 1, ...(more ? { disp, lo: -deep, hi: deep } : { disp: 11, lo: 0, hi: 255 }) });
    }
    out.push(...arpRows('arp', 'arp', () => HEAD + Q.ARP), ...ccRows('ccseq', 'cc', () => HEAD + Q.CC), ...padRows(), ...X.tools.entryRows({ at: HEAD + Q.VPS + 6, many: (d) => (u16(d, HEAD + Q.VPS) >= 4 ? u16(d, HEAD + Q.VPS + 4) : 0), max: 63, disp: 194 }));
    return out;
  }
  const SUBCAT = 0x0b, SUSTAIN = count(['Off', 'On', 'On2', 'On3']);
  const sustainOf = (d, l) => (d[l + 6] & 2 ? 0 : d[l + 6] & 0x40 ? 2 : d[l + 0x11] & ON3 ? 3 : 1);
  /** Pads that play notes: 16 of them, up to eight keys each. */
  function padRows() {
    const out = [], N0 = HEAD + Q.NOTES, put = (group, key, at, label, o) => out.push(value(at, { key: `pads.${key}`, section: 'pads', group, label, ...o })), pad = () => view.pad;
    put('Pads', 'control', N0 + 0x0c, 'Pads Control', { n: 4, disp: 271, lo: 0, hi: 2 }); put('Pads', 'channel', N0 + 0x14, 'Pads Channel', { n: 4, choices: [[-1, 'Current'], [0, 'Auto'], ...range(1, 16).map((v) => [v, String(v)])] });
    out.push({ key: 'pad@pads', section: 'pads', group: 'Notes', label: 'Show pad', view: true, relayout: true, control: 'list', options: range(0, 16).map((v) => [v, String(v + 1)]), get: pad, set: (_d, v) => { view.pad = v; } });
    for (const i of range(0, 8)) {
      put('Notes', `key${i + 1}`, () => N0 + 0x18 + 8 * pad() + i, `Key ${i + 1}`, { choices: KEYS });
      put('Notes', `vel${i + 1}`, () => N0 + 0x98 + 8 * pad() + i, `Velocity ${i + 1}`, { disp: 179, lo: 0, hi: 127 });
    }
    return out;
  }

  // ---------------------------------------------------------------- multis
  /** Zone entry values: a list of [controller, value, value on leaving], at a. */
  const entryAt = (d, a, cc) => { for (let i = 0; i < u16(d, a + 2); i++) if (s16(d, a + 4 + 4 * i) === cc) return a + 4 + 4 * i; return -1; };
  function setEntry(d, a, cc, v) {
    let at = entryAt(d, a, cc); const n = u16(d, a + 2);
    if (v < 0 && at >= 0 && V.exits && d[at + 3] !== 255) { d[at + 2] = 255; return; }
    if (v < 0) { if (at >= 0) { d.copyWithin(at, at + 4, a + 4 + 4 * n); d.fill(0, a + 4 * n, a + 4 + 4 * n); put16(d, a + 2, n - 1); } return; }
    if (at < 0) { if (n >= K.ENTRIES) return; at = a + 4 + 4 * n; put16(d, a, 1); put16(d, a + 2, n + 1); put16(d, at, cc & 0xffff); d[at + 3] = 255; }
    d[at + 2] = v & 127;
  }
  const ctlAt = (a, k) => a + Z.CTL + 8 + k * CTL, swAt = (a, k) => a + Z.SW + 8 + k * SW;
  /** Entry volume and pan: in the list, and at the controllers that send them. */
  const entryParam = (a, cc) => ({
    get: (d) => { const e = entryAt(d, a + Z.VPS, cc); return e < 0 || d[e + 2] === 255 ? -1 : d[e + 2]; },
    set: (d, v) => { setEntry(d, a + Z.VPS, cc, v); for (let k = 0; k < Math.min(K.CTLS, r32(d, a + Z.CTL + 4)); k++) { const c = ctlAt(a, k); if (!d[c + 2] && s16(d, c + 3) === cc) d[c + 0x14] = v & 255; } },
  });
  /** What a zone sends of volume or pan when another multi is chosen. */
  const exitParam = (a, cc) => ({
    get: (d) => { const e = entryAt(d, a + Z.VPS, cc); return e < 0 || d[e + 3] === 255 ? -1 : d[e + 3]; },
    set: (d, v) => {
      let e = entryAt(d, a + Z.VPS, cc); if (e < 0) { if (v < 0) return; setEntry(d, a + Z.VPS, cc, 0); e = entryAt(d, a + Z.VPS, cc); if (e < 0) return; d[e + 2] = 255; }
      d[e + 3] = v & 255; if (v < 0 && d[e + 2] === 255) setEntry(d, a + Z.VPS, cc, -1);
    },
  });
  const DEST = [1, 3, 5, 7, 2, 4, 6, 0].map((v) => [v, ['None', 'Local', 'MIDI', 'Local+MIDI', 'USB MIDI', 'Local+USB', 'MIDI+USB', 'Local+MIDI+USB'][v]]);
  const SENDS = [[0xffff, '[P] Program\'s'], ...range(0, 101).map((v) => [v, `${v}%`])], ALL_KEYS = NOTE.map((t, i) => [i, t]);
  /** The effects block a multi and the global settings share, 18Ah bytes from base. */
  function sharedFx(put, base, master = false) {
    const own = [];
    for (const n of [0, 1, 2]) {
      // the third one is what the unit plays its audio input through
      const g = n === 2 ? 'Audio in' : `Aux ${n + 1}`, over = (d) => u16(d, base + 0xe8 + 2 * n) === 1;
      put('fx', g, `aux${n + 1}over`, base + 0xe8 + 2 * n, n === 2 ? 'FX' : 'Override', { n: 2, relayout: true, ...(n < 2 ? { choices: count(['No', 'Yes']), help: 'Yes: this chain in place of the one a program brings.' } : master ? { choices: count(['No', 'Yes']) } : { choices: count(['Use Global Mode effects', 'Multi specific effects']) }) });
      put('fx', g, `aux${n + 1}`, base + 0xe2 + 2 * n, 'Chain', { n: 2, list: (ctx, now) => choicesOf(T.CHAIN, ctx, now, [[0, '0 None']]), hide: (d) => !over(d) });
      put('fx', g, `aux${n + 1}out`, base + 0xee + 2 * n, 'Output', { n: 2, disp: 137, hi: 2 }); put('fx', g, `aux${n + 1}mod`, base + 0xf4 + n, 'Mod Override', { disp: 152, hi: 255, help: 'Moves the sends in place of what each program says.' });
      if (n < 2) for (const c of range(0, 16)) {
        put('fx', `Aux ${n + 1} sends`, `aux${n + 1}send${c}`, base + 0x22 + 0x20 * n + 2 * c, `Channel ${c + 1}`, { n: 2, choices: SENDS });
        put('fx', `Aux ${n + 1} pre or post`, `aux${n + 1}pre${c}`, base + 0x82 + 0x20 * n + 2 * c, `Channel ${c + 1}`, { n: 2, choices: [[0, '[P] Program\'s'], [1, 'Post'], [2, 'Pre']] });
      }
    }
    for (const c of range(0, 16)) put('fx', 'Insert effects', `alloc${c}`, base + 2 + c, `Channel ${c + 1}`, { choices: [[0, 'No'], [1, 'Yes'], [2, '(Yes)']], help: '(Yes): wanted, but there is no room for it.' });
    for (const c of range(0, 16)) put('fx', 'Outputs', `outpair${c}`, base + 0x168 + 2 * c, `Channel ${c + 1}`, { n: 2, disp: 137, hi: 2, help: 'Auto: as the program says.' });
    const F = (key, o, label, more) => put('masterfx', 'Master effects', `mfx.${key}`, base + o, label, more);
    F('mode', 0x163, 'Mode', { disp: 160, hi: 1, help: 'Multi: each multi brings its own.' }); F('order', 0x161, 'Order', { disp: 156, hi: 1 }); F('bypass', 0x162, 'Bypass', { disp: 157, hi: 1 });
    own.push(...fxValues((d) => ({ id: u16(d, base + 0xf9), a: base + 0xfd }), { section: 'masterfx', group: 'Equaliser', key: 'eq.', count: 15 }), ...fxValues((d) => ({ id: u16(d, base + 0x123), a: base + 0x127 }), { section: 'masterfx', group: 'Compressor', key: 'comp.', count: 26 }));
    return own;
  }
  const RIFF = (o) => Z.RIFF + o, ALL_SWITCHES = Object.values(switches).flat();

  function setupParams() {
    const out = [], put = (section, group, key, at, label, o) => out.push(value(at, { key, section, group, label, ...o })), G = (group, key, o, label, more) => put('common', group, key, HEAD + o, label, more), CHAN = CHANNELS.map(([v, t]) => [v - 1, t]);
    G('Multi', 'gain', 0x2b, 'Output Gain', { disp: 42, lo: -96, hi: 24 }); G('Multi', 'mutes', 0x13, 'Mutes', { disp: 144, hi: 1, help: 'What the zone buttons do.' }); G('Multi', 'auxchan', 0x19, 'Aux FX Channel', { n: 2, choices: CHAN, help: 'The channel whose program brings the Aux effects.' }); G('Multi', 'kb3chan', 0x1b, 'KB3 Channel', { n: 2, choices: CHAN, help: 'The one channel that can play KB3 programs.' });
    G('Multi', 'pads', 0x1f, 'Pads Control', { n: 4, disp: 265, lo: 0, hi: 32, help: 'What the 16 pads play.' });
    G('Arpeggiators', 'arpglobal', 0x17, 'Arp Global', { disp: 124, hi: 10, help: 'Which arpeggiator the panel button plays.' }); G('Arpeggiators', 'arpsync', 0x18, 'Arp Sync', { choices: OFF_ON, help: 'Not on the unit\'s panel.' });
    // the unit takes zone 1's for the whole multi
    const TEMPO = M.zoneAt(0) + Z.ARP + 0x10, tempo = (d) => u16(d, TEMPO);
    out.push({ key: 'clock', section: 'common', group: 'Tempo', label: 'Clock Source', control: 'list', relayout: true, options: count(['Internal', 'External']), get: (d) => (tempo(d) ? 0 : 1), set: (d, v) => { if (v !== (tempo(d) ? 0 : 1)) put16(d, TEMPO, v ? 0 : 12000); } });
    out.push({ key: 'tempo', section: 'common', group: 'Tempo', label: 'Tempo', min: 2000, max: 30000, format: (v) => (v / 100).toFixed(2), parse: (t) => Math.round(parseFloat(t) * 100), get: tempo, set: (d, v) => put16(d, TEMPO, v), dynamic: (d) => (tempo(d) ? (tempo(d) < 2000 || tempo(d) > 30000 ? { min: 1, max: 65535 } : {}) : { hidden: true }) });
    G('Ribbon', 'ribbon', 0x12, 'Configuration', { disp: 101, hi: 1, relayout: true });
    range(0, 3).forEach((i) => [['pos', 6, 'Position', { disp: 104, hi: 1 }], ['spring', 7, 'Spring', { disp: 105, hi: 1, help: 'On: goes back to its centre when let go.' }], ['center', 8, 'Center', { lo: 0, hi: 127 }]].forEach(([k, o, label, more]) => G('Ribbon', `ribbon${i + 1}${k}`, o + 4 * i, `${i + 1} ${label}`, { ...more, hide: (d) => i > 0 && !d[HEAD + 0x12] })));
    out.push(...sharedFx(put, HEAD + 0x30));
    for (const z of range(0, S.ZONES)) {
      const a = zoneAt(z), section = `z${z + 1}`, off = (d) => z >= zonesOf(d), W = (group, key, o, label, more = {}) => put(section, group, `${section}.${key}`, a + o, label, { ...more, hide: (d) => off(d) || !!more.hide?.(d) });
      W('Zone', 'status', 2, 'Status', { choices: [[2, 'Active'], [1, 'Muted'], [3, 'Solo'], [4, 'Solo, muted']] });
      W('Zone', 'program', Z.TAIL, 'Program', { n: 2, list: (ctx, now) => choicesOf(T.PROGRAM, ctx, now), after: (d, v) => { put16(d, a + 0x0b, v >> 7); d[a + 0x0d] = v & 127; }, help: 'Sets MIDI Bank and MIDI Program too.' });
      W('Zone', 'channel', 3, 'Channel', { choices: CHANNELS }); W('Zone', 'dest', 5, 'Destination', { choices: DEST }); W('Zone', 'out', 0x11, 'Output Gain', { disp: 42, lo: -96, hi: 24, help: 'Not on the unit\'s panel.' });
      put(section, 'Zone', `${section}.pair`, HEAD + 0x198 + 2 * z, 'Output', { n: 2, disp: 137, hi: 2, hide: off, help: 'Which outputs the zone goes to. Auto: as its program says.' });
      W('Zone', 'input', 4, 'Input Channel', { choices: [[255, 'None'], ...range(0, 35).map((v) => [v, textOf(189, v).replace(/[()]/g, '')])], help: 'L+M: the keyboard and this MIDI channel. M: MIDI only.' }); W('Zone', 'arpeg', 0x17, 'Arpeggiator', { choices: OFF_ON, help: 'Plays what an arpeggiator plays.' }); W('Zone', 'ccs', 0x18, 'CC Sequencer', { choices: [[0, 'On'], [1, 'Off']], help: 'Takes what a CC sequencer sends. Not on the unit\'s panel.' });
      W('Keys', 'low', 0x12, 'Low Key', { disp: 1 }); W('Keys', 'high', 0x13, 'High Key', { disp: 1 }); W('Keys', 'map', 0x14, 'Note Map', { disp: 74, hi: 12 }); W('Keys', 'transpose', 0x15, 'Transpose', { n: 2, disp: 14, lo: -127, hi: 127, input: 'number' }); W('Keys', 'tunest', 0x19, 'Tuning', { disp: 14, lo: -128, hi: 127, help: 'Not on the unit\'s panel.' }); W('Keys', 'tunect', 0x1a, 'Tuning Cents', { disp: 17, lo: -100, hi: 100, help: 'Not on the unit\'s panel.' });
      W('Velocity', 'vlow', 0x1f, 'Low Velocity', { lo: 1, hi: 127, input: 'number' }); W('Velocity', 'vhigh', 0x20, 'High Velocity', { lo: 1, hi: 127, input: 'number' }); W('Velocity', 'vmode', 0x22, 'Velocity Mode', { disp: 199, hi: 2, relayout: true }); W('Velocity', 'vfixed', 0x23, 'Fixed Velocity', { lo: 0, hi: 127, hide: (d) => d[a + 0x22] !== 1 });
      W('Velocity', 'vscale', 0x1b, 'Velocity Scale', { n: 2, disp: 21, lo: -300, hi: 300 }); W('Velocity', 'voffset', 0x1d, 'Velocity Offset', { n: 2, lo: -128, hi: 127 }); W('Velocity', 'vcurve', 0x21, 'Velocity Curve', { choices: CURVES });
      for (const [key, cc, label] of [['vol', 7, 'Entry Volume'], ['pan', 10, 'Entry Pan']]) out.push({ key: `${section}.${key}`, section, group: 'Volume and pan', label, control: 'list', options: range(-1, 129).map((v) => [v, v < 0 ? 'None' : String(v)]), ...entryParam(a, cc), dynamic: (d) => (off(d) ? { hidden: true } : {}) });
      if (V.exits) for (const [key, cc, label] of [['xvol', 7, 'Exit Volume'], ['xpan', 10, 'Exit Pan']]) out.push({ key: `${section}.${key}`, section, group: 'Volume and pan', label, control: 'list', help: 'Sent when another multi or program is chosen.', options: range(-1, 129).map((v) => [v, v < 0 ? 'None' : String(v)]), ...exitParam(a, cc), dynamic: (d) => (off(d) ? { hidden: true } : {}) });
      W('Pitch bend', 'bust', 6, 'Bend Up', { disp: 77, lo: -1, hi: 88, help: 'Prog: the program\'s own range.' }); W('Pitch bend', 'buct', 7, 'Bend Up Cents', { disp: 148, lo: -1, hi: 100 }); W('Pitch bend', 'bdst', Z.TAIL + 2, 'Bend Down', { disp: 77, lo: -1, hi: 88 }); W('Pitch bend', 'bdct', Z.TAIL + 3, 'Bend Down Cents', { disp: 148, lo: -1, hi: 100 });
      W('Pitch bend', 'aux1u', 8, 'Aux Bend Up', { disp: 14, hi: 60 }); W('Pitch bend', 'aux1d', 9, 'Aux Bend Down', { disp: 14, hi: 60 });
      W('Sent program change', 'entry', 0x0e, 'Entry Program Change', { choices: OFF_ON, help: 'Sends the zone\'s program change when the multi is selected.' }); W('Sent program change', 'bankmode', 0x0f, 'Bank Mode', { disp: 73, hi: 4 }); W('Sent program change', 'bank', 0x0b, 'MIDI Bank', { n: 2, lo: -1, hi: 16383, input: 'number', help: '-1: none.' }); W('Sent program change', 'pc', 0x0d, 'MIDI Program', { lo: 0, hi: 127, input: 'number' });
    }
    // the rest of a zone, for the zone chosen on the page
    const zone = (d) => zoneAt(shownZone(d)), chooser = (section) => out.push({ key: `zone@${section}`, section, group: 'Zone', label: 'Show zone', view: true, relayout: true, control: 'list', options: [[0, '1 of 1']], get: (d) => shownZone(d), set: (_d, v) => { view.zone = v; }, dynamic: (d, ctx) => ({ options: range(0, zonesOf(d)).map((z) => { const n = X.nameFor(T.PROGRAM, u16(d, zoneAt(z) + Z.TAIL), ctx); return [z, `${z + 1} of ${zonesOf(d)}${n ? ` (${n})` : ''}`]; }) }) });
    const CTRL = { n: 2, choices: range(-1, 188).map((v) => [v, textOf(194, v)]) };
    for (const [section, list] of Object.entries(controls)) {
      chooser(section);
      for (const [g, k] of list) {
        const at = (d) => ctlAt(zone(d), k), none = (d) => k >= r32(d, zone(d) + Z.CTL + 4), closed = (d) => none(d) || d[at(d) + 2] === 0xff, C = (key, o, label, more = {}) => put(section, g, `${g}.${key}`, (d) => at(d) + o, label, { hide: closed, ...more });
        C('mode', 2, 'Mode', { choices: [[255, 'Off'], [0, 'MIDI CC']], relayout: true, hide: none, after: (d, v) => { if (v === 0) openControl(d, at(d)); else d.fill(0, at(d) + 3, at(d) + CTL); } });
        const entry = (d) => { const a = at(d), cc = s16(d, a + 3), v = d[a + 0x14]; if (v !== 255) d[a + 0x15] = 1; /* the unit marks it so */ if (cc >= 0) setEntry(d, zone(d) + Z.VPS, cc, v > 127 ? -1 : v); };
        C('to', 3, 'Destination', { ...CTRL, after: entry }); C('scale', 0x0d, 'Scale', { n: 2, disp: 78, lo: -300, hi: 300 }); C('add', 0x0f, 'Add', { n: 2, lo: -128, hi: 127 }); C('curve', 0x11, 'Curve', { choices: CURVES }); C('entry', 0x14, 'Entry Position', { disp: 219, lo: -1, hi: 127, after: entry }); C('exit', 0x16, 'Exit Value', { disp: 76, lo: -1, hi: 127 });
      }
    }
    chooser('switches');
    out.push({ key: 'switch', section: 'switches', group: 'Zone', label: 'Show switch', view: true, relayout: true, control: 'list', options: ALL_SWITCHES.map(([t, k]) => [k, t]), get: () => view.sw, set: (_d, v) => { view.sw = v; }, dynamic: (d) => ({ options: ALL_SWITCHES.map(([t, k]) => [k, `${t}${{ 0: ' (MIDI CC)', 1: ' (Notes/Chord)' }[d[swAt(zone(d), k) + 3]] ?? ''}`]) }) });
    const sw = (d) => swAt(zone(d), view.sw), mode = (d) => d[sw(d) + 3], none = (d) => view.sw >= r32(d, zone(d) + Z.SW + 4), W = (key, o, label, more = {}) => put('switches', 'Switch', `sw.${key}`, (d) => sw(d) + o, label, { ...more, hide: (d) => none(d) || !!more.hide?.(d) }), notCc = (d) => mode(d) !== 0, notChord = (d) => mode(d) !== 1, notKey = (d) => view.sw < 18 || view.sw > 29 || mode(d) === 255;
    W('mode', 3, 'Mode', { choices: [[255, 'Off'], [0, 'MIDI CC'], [1, 'Notes/Chord']], relayout: true, after: (d, v) => { if (v === 255) d.fill(0, sw(d) + 4, sw(d) + SW); else openSwitch(d, sw(d), v); } });
    W('type', 2, 'Type', { disp: 107, hi: 1 }); W('trigger', 0x35, 'Key', { choices: KEYS, hide: notKey, help: 'The key that is this switch.' }); W('do', 0x36, 'Do', { choices: count(['Both', 'Only Switch']), hide: notKey, help: 'Only Switch: the key itself does not sound.' });
    W('to', 4, 'Destination', { ...CTRL, hide: notCc }); W('on', 0x18, 'On Value', { n: 2, disp: 225, lo: -1, hi: 127, hide: notCc }); W('off', 0x1a, 'Off Value', { n: 2, disp: 225, lo: -1, hi: 127, hide: notCc }); W('entry', 0x20, 'Entry State', { choices: [[-1, 'None'], [0, 'Off'], [1, 'On']], hide: notCc }); W('exit', 0x22, 'Exit State', { choices: [[-1, 'None'], [0, 'Off'], [1, 'On']], hide: notCc });
    const eachKey = (d) => notChord(d) || d[sw(d) + 0x2c] !== 0xff;
    W('vel', 0x2c, 'Velocity', { choices: [[255, 'Each key'], [0, 'Auto'], ...range(1, 127).map((v) => [v, String(v)])], relayout: true, hide: notChord, help: 'Auto: as hard as the switch is hit.' });
    for (const i of range(0, 8)) { W(`key${i + 1}`, 0x2d + i, `Key ${i + 1}`, { choices: KEYS, hide: notChord }); put('switches', 'Switch', `sw.vel${i + 1}`, (d) => zone(d) + Z.KEYVEL + 8 * view.sw + i, `Velocity ${i + 1}`, { disp: 179, lo: 0, hi: 127, hide: (d) => none(d) || eachKey(d) }); }
    chooser('arp'); out.push(...arpRows('arp', 'arp', (d) => zone(d) + Z.ARP, { sync: true }));
    chooser('ccseq'); out.push(...ccRows('ccseq', 'cc', (d) => zone(d) + Z.CC));
    chooser('riff');
    const riffOff = (d) => !d[zone(d) + RIFF(2)], F = (group, key, o, label, more = {}) => put('riff', group, `riff.${key}`, (d) => zone(d) + RIFF(o), label, { hide: riffOff, ...more });
    F('Riff', 'on', 2, 'Riff', { choices: OFF_ON, hide: null, relayout: true, help: 'A song the zone plays.', after: (d, v) => { if (v && r32(d, zone(d) + RIFF(3)) < 1) put32(d, zone(d) + RIFF(3), 1); } }); F('Riff', 'song', 3, 'Song', { n: 4, list: (ctx, now) => choicesOf(T.SONG, ctx, now) });
    F('Riff', 'loop', 7, 'Loop', { choices: [[1, 'On'], [2, 'Off']] }); F('Riff', 'track', 0x17, 'Source Track', { choices: [[255, 'All'], ...range(0, 128).map((v) => [v, String(v + 1)])] }); F('Riff', 'local', 0x10, 'Local', { choices: OFF_ON }); F('Riff', 'rechannel', 8, 'Re-Channel', { choices: OFF_ON });
    F('Riff', 'transpose', 9, 'Transpose', { choices: OFF_ON, relayout: true }); F('Riff', 'root', 0x0a, 'Root Note', { disp: 1, hide: (d) => riffOff(d) || !d[zone(d) + RIFF(9)] });
    F('Trigger keys', 'lo', 0x0b, 'Trigger Low', { disp: 1 }); F('Trigger keys', 'hi', 0x0c, 'Trigger High', { disp: 1 }); F('Trigger keys', 'rlo', 0x0d, 'Release Low', { disp: 1 }); F('Trigger keys', 'rhi', 0x0e, 'Release High', { disp: 1 }); F('Trigger keys', 'cond', 0x0f, 'Condit. Release', { choices: OFF_ON });
    F('Sync', 'zone', 0x11, 'Trigger Master', { disp: 149, hi: 35 }); F('Sync', 'type', 0x12, 'Trigger Type', { disp: 150, hi: 10 }); F('Sync', 'rzone', 0x26, 'Release Master', { disp: 149, hi: 35 }); F('Sync', 'rtype', 0x27, 'Release Type', { disp: 150, hi: 10 });
    F('Playing', 'bpm', 0x13, 'Riff Tempo', { n: 4, lo: -2, hi: 40000, format: (v) => ({ '-2': 'Sequence', '-1': 'Multi', 0: 'External' }[v] ?? String(v / 100)), parse: (t) => { const v = { sequence: -2, multi: -1, external: 0 }[String(t).trim().toLowerCase()] ?? parseFloat(t); return v > 0 ? Math.round(v * 100) : Math.round(v); }, help: 'A tempo, or -2: the song\'s own, -1: the multi\'s, 0: external clock.' });
    const place = (v) => `${Math.floor(v / 3840) + 1}:${Math.floor(v / 960) % 4 + 1}:${v % 960}`; // ticks, 960 a beat, shown as the unit does
    for (const [key, o, label] of [['start', 0x18, 'Start'], ['stop', 0x1c, 'Stop']]) F('Riff', key, o, label, { n: 4, lo: 0, hi: 384000, format: place, parse: (t) => { const [bar, beat = 1, tick = 0] = String(t).split(':').map(Number); return (bar - 1) * 3840 + (beat - 1) * 960 + tick; }, help: 'Bar : beat : tick, 960 ticks a beat.' });
    F('Playing', 'vel', 0x21, 'Velocity', { disp: 21, lo: 0, hi: 127 }); F('Playing', 'dur', 0x22, 'Duration', { n: 2, disp: 21, lo: 1, hi: 1000 }); F('Playing', 'offset', 0x24, 'Offset', { n: 2, lo: -1024, hi: 1024, help: 'In ticks.' });
    return out;
  }
  // ---------------------------------------------------------------- the global settings and the 16 MIDI channels
  /** Places are those of the OS's own list of the fields of its master table. */
  const channelAt = X.channelAt, BLOCK = 0x6b;
  function masterParams() {
    const out = [], put = (section, group, key, at, label, o) => out.push(value(at, { key, section, group, label, ...o })), P0 = (section) => (group, key, o, label, more) => put(section, group, key, HEAD + o, label, more);
    const map = (type) => ({ n: 2, list: (ctx, now) => choicesOf(type, ctx, now) }), V = P0('global'), I = P0('midi'), Y = P0('transport'), O = P0('overrides'), NO_YES = count(['No', 'Yes']);
    V('Sound', 'tune', 3, 'Tune', { n: 2, disp: 17, lo: -100, hi: 100 }); V('Sound', 'transpose', 7, 'Transpose', { n: 2, disp: 14, lo: -128, hi: 127, input: 'number' }); V('Sound', 'inton', 0x0f, 'Intonation', map(T.INTONATION)); V('Sound', 'intonkey', 0x11, 'Intonation Key', { n: 2, choices: NOTES }); V('Sound', 'remap', 0x17, 'Drum Remap', { n: 2, choices: count(['None', 'GM']) }); V('Sound', 'fmvel', 0x782, 'FM Velocity', { disp: 264, hi: 1 });
    V('Keyboard', 'velmap', 9, 'Velocity Map', map(T.VELOCITY)); V('Keyboard', 'padmap', 0x0b, 'Pad Velocity Map', map(T.VELOCITY)); V('Keyboard', 'pressmap', 0x0d, 'Pressure Map', map(T.PRESSURE)); V('Keyboard', 'xposebtn', 0x559, 'Transpose Buttons', { disp: 284, hi: 1 });
    out.push({ key: 'tempo', section: 'global', group: 'Clock', label: 'Tempo', min: 2000, max: 32000, format: (v) => (v / 100).toFixed(2), parse: (t) => Math.round(parseFloat(t) * 100), get: (d) => u16(d, HEAD + 0x19), set: (d, v) => put16(d, HEAD + 0x19, v), offset: HEAD + 0x19, dynamic: (d) => { const v = u16(d, HEAD + 0x19); return v < 2000 || v > 32000 ? { min: Math.min(2000, v), max: Math.max(32000, v) } : {}; } });
    V('Clock', 'clock', 0x1b, 'Clock Source', { n: 2, choices: count(['Internal', 'External']) }); V('Clock', 'clockout', 0x1d, 'Output Clock', { n: 2, choices: OFF_ON }); V('Clock', 'progtempo', 0x571, 'Program Tempo', { disp: 231, hi: 1, help: 'System: the tempo above in place of the program\'s.' }); V('Clock', 'blink', 0x77f, 'Blink Tempo', { disp: 278, hi: 2 });
    V('Outputs', 'pairb', 0x29, 'Out Pair B Mode', { n: 4, disp: 162, lo: 0, hi: 1 }); V('Outputs', 'digvol', 0x25, 'Digital Output Volume', { choices: count(['Variable', 'Fixed']) });
    range(0, 4).forEach((i) => V('Outputs', `stereo${i + 1}`, 0x52 + i, `Audio Out S/M ${i + 1}`, { choices: [[0, 'Stereo'], [2, 'Auto']], help: 'The unit\'s panel sets the four together.' }));
    V('Audio in', 'ingain', 0x567, 'Audio In Level', { n: 4, disp: 233, lo: -87, hi: 10 }); V('Audio in', 'ingate', 0x792, 'Audio In Gate', { choices: OFF_ON }); V('Audio in', 'inmono', 0x75c, 'Analog In', { disp: 275, hi: 1 });
    V('Panel', 'fxmode', 0x47, 'FX Mode', { n: 4, disp: 169, lo: 0, hi: 1 }); V('Panel', 'display', 0x54b, 'Display', { n: 4, disp: 190, lo: 0, hi: 2 }); V('Panel', 'select', 0x570, 'Sound Selection', { choices: [[1, 'Category Buttons'], [2, 'Enter Button']] }); V('Panel', 'zoneinfo', 0x753, 'Show Multi Info', { n: 4, disp: 281, lo: 0, hi: 3 }); V('Panel', 'proginfo', 0x784, 'Show Program Info', { choices: NO_YES }); V('Panel', 'showctls', 0x56f, 'Show Controllers', { disp: 241, hi: 4 });
    V('Panel', 'qadisplay', 0x55a, 'Quick Access Display', { disp: 285, hi: 1 }); V('Panel', 'ledmode', 0x767, 'LED Mode', { n: 4, disp: 244, lo: 0, hi: 1 }); V('Panel', 'lock', 0x21, 'Master Lock', { choices: OFF_ON }); V('Panel', 'demo', 0x22, 'Demo', { choices: OFF_ON });
    V('Power', 'autooff', 0x51, 'Auto Power Off', { choices: OFF_ON }); V('Power', 'offtime', 0x4f, 'Power Off Time', { n: 2, choices: [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours']] });
    V('Songs', 'song', 0x23, 'Default Song', { n: 2, list: none(T.SONG) }); V('Songs', 'rechannel', 0x76b, 'Song Rechannel', { n: 4, disp: 246, lo: 0, hi: 1 }); V('Songs', 'export', 0x75d, 'Export Songs as MIDI Files', { choices: NO_YES }); V('Songs', 'fill', 0x57d, 'Load Fill Limit', { disp: 280, hi: 1 });

    I('Receive', 'mode', 0x37, 'MIDI Mode', { choices: [[1, 'Omni'], [2, 'Poly'], [3, 'Multi']] }); I('Receive', 'basic', 0x36, 'Basic Channel', { choices: CHANNELS }); I('Receive', 'sysex', 0x3e, 'SysEx ID', { lo: 0, hi: 127, input: 'number', help: 'After a change, set the same ID on the Connect page.' }); I('Receive', 'bank', 0x3f, 'Bank Select', { choices: [[1, 'Ctl 0'], [2, 'Ctl 32'], [3, 'Ctl 0/32']], help: 'Ctl 0/32 or Ctl 32: programs can be selected from here in every bank.' });
    I('Receive', 'ano', 0x38, 'All Notes Off', { choices: count(['Normal', 'Ignore']) }); I('Receive', 'localkbd', 0x40, 'Local Keyboard Channel', { choices: [[0, 'None'], ...CHANNELS], help: 'Notes on this channel play as the unit\'s own keyboard does.' }); I('Receive', 'pcmode', 0x39, 'Program Change Mode', { choices: count(['Extended', 'K2600', 'QAccess']) }); I('Receive', 'rvmap', 0x3a, 'Velocity Map', map(T.VELOCITY)); I('Receive', 'rpmap', 0x3c, 'Pressure Map', map(T.PRESSURE));
    I('Transmit', 'ctlsetup', 0x2d, 'Control Multi', { n: 2, list: (ctx, now) => choicesOf(T.SETUP, ctx, now), help: 'Its zone 1 says what the controllers send in Program mode.' }); I('Transmit', 'dest', 0x2f, 'Destination', { choices: DEST }); I('Transmit', 'xpc', 0x34, 'Program Change', { choices: OFF_ON }); I('Transmit', 'xsetups', 0x35, 'Change Multis', { choices: count(['Immediate', 'All Keys Up'], 1), help: 'When a newly selected multi takes over.' });
    I('Transmit', 'xtrans', 0x41, 'Transpose', { n: 2, disp: 14, lo: -128, hi: 127, input: 'number' }); I('Transmit', 'xvmap', 0x30, 'Velocity Map', map(T.VELOCITY)); I('Transmit', 'xpmap', 0x32, 'Pressure Map', map(T.PRESSURE)); I('General MIDI', 'gm', 0x15, 'General MIDI', { n: 2, choices: OFF_ON });
    for (const c of range(0, 16)) I('Destination of each channel', `dest${c + 1}`, 0x76f + c, `Channel ${c + 1}`, { choices: DEST });
    Y('Receive', 'trx', 0x575, 'Receive Transport', { disp: 274, hi: 4 }); Y('Transmit', 'ttx', 0x56d, 'Send Transport', { disp: 274, hi: 4 }); Y('Transmit', 'tmode', 0x793, 'Send Mode', { n: 4, disp: 274, lo: 0, hi: 4 });
    for (const [k, o, t] of [['stop', 0x797, 'Stop'], ['play', 0x79b, 'Play'], ['rec', 0x79f, 'Record'], ['start', 0x7a3, 'Start'], ['back', 0x7a7, 'Back'], ['fwd', 0x7ab, 'Forward']]) Y('Controllers of the buttons', `cc${k}`, o, t, { n: 4, lo: 0, hi: 127, input: 'number' });

    range(0, 4).forEach((i) => O('Switch pedals', `sw${i}`, 0x5e + 2 * i, `${['1A', '2A', '1B', '2B'][i]} sends`, { n: 2, choices: SW_OVER, help: 'None: what the program or multi says.' })); range(0, 2).forEach((i) => O('CC pedals', `cc${i + 1}`, 0x56 + 2 * i, `${i + 1} sends`, { n: 2, choices: CC_OVER }));
    O('CC pedals', 'exp', 0x57c, 'Expression Pedal', { disp: 279, hi: 4 }); O('Playing', 'press', 0x66, 'Pressure Scale', { n: 2, disp: 230, lo: -1, hi: 300 }); O('Playing', 'multictl', 0x4b, 'Multi Controllers', { n: 4, disp: 187, lo: 0, hi: 1, help: 'Pass Entry Value: a slider counts once it passes the stored value.' }); O('Playing', 'hard', 0x57e, 'Controller Hardness', { lo: 0, hi: 16 }); O('Playing', 'pednoise', 0x69, 'Pedal Noise', { choices: OFF_ON });
    O('KB3', 'rotary', 0x68, 'Rotary Control', { choices: [[0, 'Button+Pedal'], [1, 'Button']] }); O('KB3', 'forcekb3', 0x75e, 'Force KB3 Controllers', { lo: -128, hi: 127, control: 'list', choices: NO_YES });
    out.push(...sharedFx(put, HEAD + BLOCK, true));
    const E = P0('masterfx');
    E('Output equaliser', 'oeq', 0x780, 'EQ', { choices: OFF_ON }); E('Output equaliser', 'oeqlo', 0x75f, 'Low Gain', { n: 4, disp: 257, lo: 0, hi: 255 }); E('Output equaliser', 'oeqmid', 0x783, 'Mid Gain', { disp: 257, lo: 0, hi: 255 }); E('Output equaliser', 'oeqfreq', 0x787, 'Mid Freq', { n: 4, disp: 258, lo: 0, hi: 255 }); E('Output equaliser', 'oeqhi', 0x763, 'High Gain', { n: 4, disp: 257, lo: 0, hi: 255 });
    E('Output compressor', 'ocomp', 0x781, 'Compressor', { choices: OFF_ON }); E('Output compressor', 'ocompamt', 0x78b, 'Amount', { n: 4, lo: 1, hi: 11 });
    for (const c of range(0, 16)) {
      const a = channelAt(c), section = `c${c + 1}`, C = (key, o, label, more) => put(section, `Channel ${c + 1}`, `${section}.${key}`, a + o, label, more), HELP = 'Taken while the channel is on and MIDI Mode is Multi.';
      C('on', 2, 'Enable', { choices: [[0, 'On'], [1, 'Off']] }); C('program', 0, 'Program', { n: 2, list: (ctx, now) => choicesOf(T.PROGRAM, ctx, now) }); C('vol', 4, 'Volume', { help: HELP }); C('pan', 3, 'Pan', { help: HELP });
      C('lockp', 5, 'Program Lock', { choices: OFF_ON, help: 'On: MIDI does not change it.' }); C('lockpan', 6, 'Pan Lock', { choices: [[0, 'Off'], [2, 'On']] }); C('lockv', 7, 'Volume Lock', { choices: OFF_ON });
    }
    return out;
  }
  const SW_OVER = [[-1, 'None'], [64, 'Sustain'], [66, 'Sostenuto'], [67, 'Soft'], [96, 'Data Inc'], [97, 'Data Dec'], [2000, 'Quick Acc Inc'], [2001, 'Quick Acc Dec'], [147, 'Arp On/Off'], [157, 'Arp Latch']], CC_OVER = [[-1, 'None'], [1, 'ModWheel'], [4, 'Foot'], [7, 'Volume'], [11, 'Expression'], [132, 'Pressure']];

  // ---------------------------------------------------------------- objects the PC3 does not have
  const durationParams = () => X.patternParams(false).map((p, i) => (i ? { ...p, min: 0, max: 127, format: (v) => `${v}%`, get: (d) => d[HEAD + 3 + i], set: (d, v) => { d[HEAD + 3 + i] = v; } } : { ...p, set: (d, v) => { const n = p.get(d); p.set(d, v); for (let k = n; k < v; k++) d[HEAD + 4 + k] = 100; } }));
  const arpParams = () => arpRows('main', 'arp', () => HEAD, { sync: true }), ccParams = () => ccRows('main', 'cc', () => HEAD);
  /** 128 keys, in cents from equal temperament. */
  const tuningParams = () => range(0, 128).map((n) => value(HEAD + 20 + 2 * n, { key: `k${n}`, section: 'main', group: `Octave ${Math.floor(n / 12) - 1}`, label: textOf(1, n), n: 2, disp: 17, lo: -1200, hi: 1200 }));

  /** A controller or switch that was off, at its standard values. */
  function openControl(d, a) { put16(d, a, 6); d.fill(255, a + 3, a + 0x0d); put16(d, a + 0x0d, 100); put16(d, a + 0x0f, 0); d.set([1, 0, 127, 255, 0, 255], a + 0x11); d.fill(0, a + 0x17, a + CTL); d.fill(255, a + 0x1a, a + 0x22); d[a + 0x23] = 2; }
  function openSwitch(d, a, mode) {
    if (d[a + 0x18] || d[a + 0x19] || d[a + 0x2d] || d[a + 4]) return; // it only goes from one kind to the other
    put16(d, a, 11); d.fill(0, a + 4, a + SW); d.fill(255, a + 4, a + 0x18); put16(d, a + 0x18, 127); put16(d, a + 0x1a, 0); d[a + 0x20] = 255; d[a + 0x22] = 255; d[a + 0x2c] = 100; d.fill(255, a + 0x2d, a + 0x36); d[a + 0x37] = 255;
    for (const [o, v] of [[0x27, 1], [0x39, 2], [0x4c, 1], [0x8a, 1], [0x94, 1]]) d[a + o] = v; // the layouts of its inner parts
    if (mode === 1) d[a + 0x2d] = 60;
  }
  Object.assign(view, { sw: 8, pad: 0 });

  return { ...X, programParams: () => edit('program', programParams(), X.tools), setupParams: () => edit('setup', setupParams(), X.tools), masterParams: () => edit('master', masterParams(), X.tools), durationParams, arpParams, ccParams, tuningParams, sharedFx, arpRows, ccRows, setSteps, stepsIn, KEYS, ALL_KEYS, DEST, setEntry, entryAt, openControl, openSwitch };
}
