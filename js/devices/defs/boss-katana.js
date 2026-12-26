// Boss KATANA guitar amplifier (the first series, OS 4.00): patches with amp, booster, MOD, FX, two delays, reverb, equalizer and pedals,
// the effects behind the panel's colours, what the knobs and pedals change, the chain, the system and MIDI settings
// (docs/devices/boss-katana.md). The pages are in boss-gt100-kit.js.

import * as D from './boss-katana-data.js';
import { hidden, range, slug } from './boss-gt100-base.js';
import { gtxParams } from './boss-gtx-params.js';
import { gt100Translator } from './boss-gt100-translate.js';
import { gt100Editor } from './boss-gt100-kit.js';

const TOP = 128 ** 3, USERS = 9, PRESETS = 9, SYSTEM_SIZE = 0x24b, SIZE = 0xaed, CHAIN_AT = 0x3a0;
/** The panel's own settings, then the channels of the two banks. */
export const patchName = (v) => `${v < USERS ? '' : 'Preset '}${v % USERS ? `${v % USERS > 4 ? 'B' : 'A'}: CH${((v % USERS) - 1) % 4 + 1}` : 'PANEL'}`;
const system = [{ address: 0, size: SYSTEM_SIZE, offset: 0 }, { address: 2 * 128 * 128, size: 0x480, offset: SYSTEM_SIZE }];
const N = Object.fromEntries(D.CHAIN.map((l, i) => [l, i])), SHOWN = ['BOOSTER', 'MOD', 'FX', 'AMP', 'EQ', 'NS', 'SEND/RETURN', 'DELAY', 'REVERB', 'PEDAL FX', 'FOOT VOLUME'];

// ---------------------------------------------------------------- the usual chains
const ORDER = { type: 0x900, sr: 0x917, eq: 0x918, pedal: 0x890 };
/** The chain that the unit writes itself when one of the four order settings changes. */
export function usualChain(d) {
  const front = [N.BOOSTER, N.MOD], echo = [N.DELAY, N.FX], sr = [N['SEND/RETURN']], eq = [N.EQ], pedal = [N['PEDAL FX']], after = !!d[ORDER.sr];
  const amp = [...(d[ORDER.eq] ? [] : eq), N.AMP, ...(d[ORDER.pedal] ? pedal : []), N.NS, N['FOOT VOLUME'], ...(d[ORDER.eq] ? eq : []), ...(after ? [] : sr)];
  const main = d[ORDER.type] === 0 ? [...amp, ...front, ...echo] : d[ORDER.type] === 1 ? [...front, ...amp, ...echo] : [...front, ...echo, ...amp];
  return [N.DIVIDER, ...(d[ORDER.pedal] ? [] : pedal), ...main, N.CHORUS, N.REVERB, ...(after ? sr : []), N['CHANNEL B'], N.COMP, N['PREAMP B'], N.ACCEL, N.MIXER, N.NS2, N.USB];
}
const setUsual = (d) => d.set(usualChain(d), CHAIN_AT);

// ---------------------------------------------------------------- what the knobs and pedals change
const FUNCTION = 0x91f, KNOBS = 0x930, PEDALS = [0x980, 0xa00, 0xa80], MIN_AT = 0x20;
const KINDS = D.KINDS.fx.map(([t]) => t), [, , , modAt, modKind] = D.SLOTS[0], [, , , , fxKind] = D.SLOTS[1];
/** The effects a pedal with this function works on: the ones chosen now and those of the three colours. */
function effectsOf(d, f) {
  const kinds = (at, colours) => [d[at], ...range(3).map((i) => d[colours + i])].map((k) => KINDS[k]);
  return f === 3 ? ['BOOSTER'] : f === 5 || f === 7 ? ['DELAY'] : f === 8 ? ['REVERB'] : f === 4 ? kinds(modKind, 0x904) : f === 6 ? kinds(fxKind, 0x90a) : [];
}
function controls(B, { rowAt, values, word, watch }) {
  const fits = [], DEFAULT = [null, 1, 0, 100, 0, 'Default', null]; // the usual range of the effect, in percent
  for (const p of ['type', 'send_return', 'equalizer', 'pedal_fx'].map((k) => B.byKey.get(k === 'type' ? 'order_amp' : `order_${k}`))) {
    p.relayout = true; p.size = 1; p.set = (d, v) => { if (d[p.offset] !== v) { d[p.offset] = v; setUsual(d); } }; p.get = (d) => d[p.offset];
  }
  for (const at of [modKind, fxKind, ...range(3).flatMap((i) => [0x904 + i, 0x90a + i, FUNCTION + i])]) watch.add(at);
  for (const [name, choice, inBlock, low, bytes, targets] of D.CONTROLS) {
    const rows = targets.map((o) => rowAt.get(o)), names = rows.map((r) => r[5]), options = [[0, 'DEFAULT'], ...names.map((n, i) => [i + 1, n])], title = name === 'DELAY' ? 'DELAY, DELAY 2' : name;
    const list = (key, section, group, offset, more) => B.add({ key, label: title, section, group, offset, min: 0, max: targets.length, default: 0, options, control: 'list', send: (_v, ctx, d) => B.send(ctx, d, offset, 1), ...more });
    list(`knob_${slug(name)}`, 'knobs', 'Panel knob of each effect', KNOBS + choice);
    PEDALS.forEach((base, n) => {
      const group = `Pedal ${n + 1}`, key = `pd${n + 1}_${slug(name)}`, at = base + inBlock, lo = base + MIN_AT + low, hi = lo + bytes, shown = hidden((d) => effectsOf(d, d[FUNCTION + n]).includes(name));
      const row = (d) => rows[d[at] - 1] ?? DEFAULT, cell = (o) => (bytes > 1 ? word(o) : { size: 1, get: (d) => d[o], set: (d, v) => { d[o] = v; } });
      const whole = (d) => { const r = row(d); cell(lo).set(d, r[2]); cell(hi).set(d, r[3]); };
      list(key, 'pedal', group, at, { label: `${title} setting`, relayout: true, size: 1, get: (d) => d[at], set: (d, v) => { if (d[at] !== v) { d[at] = v; whole(d); } }, dynamic: shown }); // the unit does the same
      for (const [end, o] of [['min', lo], ['max', hi]]) {
        B.add({ key: `${key}_target_${end}`, label: `${title} ${end}`, section: 'pedal', group, offset: o, min: 0, max: bytes > 1 ? 2000 : 127, default: 0, ...cell(o), generator: false, send: (_v, ctx, d) => B.send(ctx, d, o, bytes),
          dynamic: (d) => { if (shown(d).hidden) return { hidden: true }; const v = values(row(d)); return { min: v.min, max: v.max, options: v.options, format: v.format, parse: v.parse }; } });
        fits.push((d) => { const r = row(d), c = cell(o), v = c.get(d); if (v < r[2] || v > r[3]) c.set(d, v < r[2] ? r[2] : r[3]); });
      }
      fits.push(Object.assign(() => {}, { whole }));
    });
  }
  return { fit: (d) => fits.forEach((f) => f(d)), preset: (d) => { setUsual(d); fits.forEach((f) => f.whole?.(d)); } };
}

export const P = gtxParams(D, {
  model: [0, 0, 0, 0x33], live: 0x60 * TOP, size: SIZE, system, users: USERS, presets: PRESETS, patchName, chainAt: CHAIN_AT, nameSize: 16,
  chainShown: SHOWN.map((l) => N[l]), chainRule: (c) => c.indexOf(17) < c.indexOf(18) && c.indexOf(18) < c.indexOf(19), // divider, channel B, mixer: unused here, but checked
  own: controls, chainLast: true, mapUnused: 504, written: (d, from, n) => { if (Object.values(ORDER).some((o) => o >= from && o < from + n)) setUsual(d); },
  sections: [['main', 'Amp'], ['boost', 'Booster'], ['mod', 'MOD'], ['fx', 'FX'], ['space', 'Delays, reverb'], ['tone', 'EQ, NS, send/return'], ['chain', 'Chain'], ['pedal', 'Pedals'], ['colours', 'Colours'], ['knobs', 'Knobs']],
  systemSections: [['out', 'Output'], ['eq', 'Global EQ'], ['midi', 'MIDI']],
});
export const T = gt100Translator(P, D, { family: 'boss-katana', model: 'Katana' });
const pedalNote = { note: 'The setting it moves, between min and max. DEFAULT is the amp\'s own choice, from 0 to 100.' };
const { def, _test } = gt100Editor({
  id: 'katana', name: 'Katana', D, P, T, users: USERS, presets: PRESETS, patchName, live: 0x60 * TOP, userAt: 0x10 * TOP, presetAt: 0x20 * TOP, system, identity: { family: [0x33, 3], model: [0, 0] },
  on: { MOD: 'mod_on', FX: 'fx_on', BOOSTER: 'od_on', NS: 'ns1_on' }, kind: { AMP: 'pre_a_type', MOD: 'mod_type', FX: 'fx_type', BOOSTER: 'od_type', 'PEDAL FX': 'pfx_type', EQ: 'eq_type' }, chainNote: 'What comes before what, from the input. A change in Order puts the effects back in the usual order.', noAnswer: 'Check the USB cable and the driver.',
  groupInfo: {
    Order: { note: 'The usual order is BOOSTER, MOD, DELAY, FX, REVERB. These settings place the rest.' }, 'Pedal FX': { note: 'Played with a pedal whose function is PEDAL FX.' }, 'Panel knob of each effect': { note: 'What the knob of BOOSTER, MOD, DELAY, FX and REVERB changes while the effect is chosen.' },
    'REVERB knob works on': { note: 'For each colour of the REVERB button.' }, 'Pedal 1': pedalNote, 'Pedal 2': pedalNote, 'Pedal 3': pedalNote,
  },
  systemInfo: { 'Global EQ': { eq: { range: 20, bands: [{ type: 'lowshelf', freq: 100, gain: 'eq_low_gain', label: 'Low' }, { type: 'peak', freq: 'eq_low_mid_freq', q: 'eq_low_mid_q', gain: 'eq_low_mid_gain', label: 'Low-mid' }, { type: 'peak', freq: 'eq_high_mid_freq', q: 'eq_high_mid_q', gain: 'eq_high_mid_gain', label: 'High-mid' }, { type: 'highshelf', freq: 10000, gain: 'eq_high_gain', label: 'High' }] } }, 'Program changes': { note: 'The program number that selects each channel.' }, 'Control changes': { note: 'The controllers that the amp answers to.' } },
  demo: [
    ['INIT PATCH', () => {}], ['CLEAN CHORUS', (put, on) => { on('mod', 'rev'); put('pre_a_type', 8); }], ['BIG LEAD', (put, on) => { on('od', 'dly', 'rev'); put('pre_a_type', 23); }], ['PHASE IT', (put, on) => { on('mod'); put('mod_type', 35); }],
    ['HARMONY', (put, on) => { on('fx', 'od'); put('fx_type', 16); }], ['TWO ECHOS', (put, on) => { on('dly', 'dl2', 'rev'); put('dly_type', 10); }], ['ECHO ROOM', (put, on) => { on('rev'); put('rev_type', 1); }], ['CRUNCH', (put) => { put('pre_a_type', 10); }], ['METAL', (put, on) => { on('od', 'ns1'); put('pre_a_type', 21); }],
  ],
  more: {
    keyboard: false,
    unitSetup: [{ name: 'USB', value: 'The KATANA on the computer with its driver', where: 'USB port', need: 'every message of this editor.', required: true }],
    coverage: 'Edits every setting the first KATANA series (OS 4.00) uses: amp, booster, MOD and FX with all their types, both delays, reverb, equalizer, pedals, colours, knobs, the chain, the system and MIDI settings. Reads the presets. For the first series only, not for the MkII or later. Checked with its own OS in an emulator, not on hardware.',
  },
});
export default def;
export { _test };
