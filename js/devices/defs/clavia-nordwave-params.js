// Nord Wave: the controls of a program (bits: clavia-nordwave-data.js). Names, lists and texts are the ones the OS shows
// (docs/devices/clavia-nordwave.md).
import * as D from './clavia-nordwave-data.js';
import * as T from './clavia-nordwave-texts.js';

const { range, SLOTS } = D;
const named = (list) => list.map((l, i) => [i, l]);
const lamp = { options: named(['Off', 'On']), control: 'switch' };
const show = (list) => ({ format: (v) => list[v] ?? String(v) });
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const TEN = show(T.SCALE);
const hide = { hidden: true };
export const CATEGORIES = ['Acoustic', 'Bass', 'Wind', 'Drum', 'Fantasy', 'FX', 'Lead', 'Organ', 'Pad', 'Piano', 'Pluck', 'Strings', 'Synth', 'Vocal', 'User1', 'User2', 'User3'];
export const WAVES1 = ['Sqr', 'Wave Table', 'FM', 'Misc', 'Tri', 'Saw'], WAVES2 = ['Sqr', 'Samples', 'FM', 'Sampled Wave', 'Tri', 'Saw'];
export const DESTS = {
  lfo1: ['Osc Mod', 'Shape 1', 'Shape 1+2', 'Shape 2', 'Osc 2', 'Filter', 'Pan'],
  lfo2: ['Osc Mod', 'Shape 1', 'Osc 1', 'Osc 1+2', 'Osc 2', 'Filter', 'Resonance'],
  mod: ['Osc Mod', 'Shape 2', 'Osc 1', 'Osc 1+2', 'Osc 2', 'Filter', 'Osc Mix'],
};
export const FILTERS = ['Low Pass', 'High Pass', 'Band Pass', 'Comb', 'Multi', 'Vocal'], VERBS = ['Room', 'Stage Soft', 'Stage', 'Hall Soft', 'Hall'];
/** The morph sources in the order of the data. */
export const MORPHS = ['Wheel/Ped', 'Velocity', 'Keyboard'];

export const G = {
  about: 'Category', slots: 'Slots', chord: 'Chord Memory', delay: 'Delay', tube: 'Tube Amp', verb: 'Reverb',
  voice: 'Mono Mode, Octave Shift', osc1: 'Oscillator 1', osc2: 'Oscillator 2', oscMod: 'Oscillator Mod and Mix', filter: 'Filter', filEnv: 'Filter Envelope', ampEnv: 'Amp Envelope', out: 'Output, EQ, Chorus',
  lfo1: 'LFO 1', lfo2: 'LFO 2', mod: 'Mod Envelope',
};
const morphGroup = (n) => `Morph: ${MORPHS[n]}`;

function adder(out, slot, section) {
  return (id, label, group, more = {}) => {
    const f = D.FIELDS[(more.field ?? id) + slot];
    out.push({ key: id + slot, id: f.id, label, group, section, offset: f.at >> 3, ...(more.options ? {} : { min: 0, max: f.max }), get: (d) => D.getBits(d, f), set: (d, v) => D.setBits(d, f, v), ...more });
  };
}
/** A control shown while `when` holds. */
const only = (when, more = {}) => ({ ...more, dynamic: (d) => (when(d) ? more.dynamic?.(d) ?? {} : hide) });

function slotParams(out, s) {
  const rd = (d, id) => D.read(d, id + s), wave = (n, ...l) => (d) => l.includes(rd(d, `wave${n}`));
  let add = adder(out, s, `sound${s}`);
  add('wave1', 'Waveform', G.osc1, { options: named(WAVES1), relayout: true });
  // a number beyond the list is played as the last one
  const pick = (list) => ({ options: named(list), get: (d) => Math.min(list.length - 1, rd(d, list === T.WAVETABLES ? 'table1' : 'misc1')) });
  add('table1', 'Wave Table', G.osc1, only(wave(1, 1), pick(T.WAVETABLES)));
  add('fm1', 'FM', G.osc1, only(wave(1, 2), { options: named(T.FM) }));
  add('misc1', 'Misc', G.osc1, only(wave(1, 3), pick(T.MISC)));
  add('shape1', 'Shape', G.osc1, only(wave(1, 0, 2, 3, 4, 5), { ...TEN, dynamic: (d) => (rd(d, 'wave1') === 2 ? { help: 'The amount of FM and feedback' } : {}) }));
  add('sync', 'Sync Mode', G.osc1, only(wave(1, 0, 4, 5), { ...lamp, help: 'Shape then sets the pitch of the sync oscillator' }));
  add('wave2', 'Waveform', G.osc2, { options: named(WAVES2), relayout: true });
  const number = (what) => ({ control: 'list', options: range(99).map((i) => [i, String(i + 1)]), help: `Which ${what} in the unit. The unit does not tell their names over MIDI` });
  add('sample2', 'Sample', G.osc2, only(wave(2, 1), number('sample instrument')));
  add('fm2', 'FM', G.osc2, only(wave(2, 2), { options: named(T.FM) }));
  add('misc2', 'Sampled Wave', G.osc2, only(wave(2, 3), number('sampled wave')));
  add('shape2', 'Shape', G.osc2, only(wave(2, 0, 2, 4, 5), { ...TEN, dynamic: (d) => (rd(d, 'wave2') === 2 ? { help: 'The amount of FM and feedback' } : {}) }));
  add('sampleDecay', 'Smp Decay', G.osc2, only(wave(2, 1, 3), { ...TEN, help: 'How fast oscillator 2 fades. 10.0: it does not' }));
  add('skip', 'Skip Attack', G.osc2, only(wave(2, 1, 3), { ...lamp, help: 'The sample starts after its attack' }));
  add('semi', 'Semi Tones', G.osc2, { format: (v) => signed(v - 24) });
  add('fine', 'Fine Tune', G.osc2, show(T.FINE));
  add('oscMod', 'Type', G.oscMod, { options: named(['Off', 'Freq Mod', 'Phase Mod']), help: 'Oscillator 2 modulates oscillator 1' });
  add('oscModAmt', 'Amount', G.oscMod, TEN);
  add('mix', 'Mix', G.oscMod, show(T.MIX));
  add('filter', 'Type', G.filter, { options: named(FILTERS) });
  add('slope', 'Slope', G.filter, { options: named(['24dB/oct', '12dB/oct']), help: 'Comb, Multi and Vocal use it for their character' });
  add('freq', 'Freq', G.filter, show(T.FREQ)); add('res', 'Resonance', G.filter, TEN);
  add('track', 'Kb Track', G.filter, { options: named(['Off', '1/3', '2/3', '1/1']) });
  add('filEnv', 'Env Amount', G.filter, TEN);
  add('filVel', 'Velocity', G.filter, { ...lamp, help: 'Velocity sets how much of Env Amount is used' });
  const envelope = (k, group) => { add(`${k}A`, 'Attack', group, show(T.ATTACK)); add(`${k}D`, 'Decay', group, show(T.DECAY)); add(`${k}S`, 'Sustain', group, TEN); add(`${k}R`, 'Release', group, show(T.DECAY)); };
  envelope('fil', G.filEnv); envelope('amp', G.ampEnv);
  add('level', 'Level', G.out, TEN); add('treble', 'Treble', G.out, show(T.EQ)); add('bass', 'Bass', G.out, show(T.EQ));
  add('chorus', 'Chorus', G.out, { options: named(['Off', '1', '2', '3']) });

  add = adder(out, s, `mod${s}`);
  add('mono', 'Mode', G.voice, { options: named(['Poly', 'Legato', 'Mono']) });
  add('glide', 'Glide', G.voice, TEN);
  add('octave', 'Octave Shift', G.voice, { options: range(5).map((i) => [i, signed(i - 2)]) });
  add('vibrato', 'Vibrato', G.voice, { options: named(['Off', 'Delay 1', 'Delay 2', 'Delay 3', 'Wheel', 'AfterTouch']) });
  // seven destinations, and the same seven once more with the modulation muted
  const dest = (k, group) => {
    const f = D.FIELDS[`${k}Dest${s}`], at = (d) => D.getBits(d, f);
    add(`${k}Dest`, 'Dest', group, { options: named(DESTS[k]), get: (d) => at(d) % 7, set: (d, v) => D.setBits(d, f, v + (at(d) > 6 ? 7 : 0)) });
    add(`${k}Mute`, 'Mute', group, { ...lamp, field: `${k}Dest`, get: (d) => (at(d) > 6 ? 1 : 0), set: (d, v) => D.setBits(d, f, (at(d) % 7) + (v ? 7 : 0)), help: 'As holding the Dest button on the unit' });
  };
  for (const [k, group, waves] of [['lfo1', G.lfo1, ['Tri', 'Saw Inv', 'Square', 'S&H', 'Random']], ['lfo2', G.lfo2, ['Tri', 'Saw', 'Square', 'S&H', 'Random']]]) {
    add(`${k}Wave`, 'Waveform', group, { options: named(waves) }); add(`${k}Rate`, 'Rate', group, show(T.LFO)); add(`${k}Amt`, 'Amount', group, TEN); dest(k, group);
    if (k === 'lfo1') add('lfo1Poly', 'Polyphonic', group, { ...lamp, help: 'Each voice has its own LFO' });
    else add('lfo2Single', 'Single Mode', group, { ...lamp, help: 'The wave runs once for each note' });
  }
  add('modA', 'Attack', G.mod, show(T.ATTACK)); add('modD', 'Decay / Release', G.mod, show(T.MOD_DECAY)); add('modAmt', 'Amount', G.mod, show(T.TWO_WAY)); dest('mod', G.mod);
  add('modRel', 'Mode', G.mod, { options: named(['AD', 'AR']), help: 'AR holds until the key is released' });

  morphParams(out, s, `morph${s}`, [
    ['lfo1Rate', 'LFO 1 Rate', T.LFO], ['lfo1Amt', 'LFO 1 Amount'], ['lfo2Rate', 'LFO 2 Rate', T.LFO], ['lfo2Amt', 'LFO 2 Amount'],
    ['modA', 'Mod Env Attack', T.ATTACK], ['modD', 'Mod Env Decay / Release', T.MOD_DECAY], ['modAmt', 'Mod Env Amount', T.TWO_WAY],
    ['shape1', 'Osc 1 Shape', T.SCALE, wave(1, 0, 2, 3, 4, 5)], ['shape2', 'Osc 2 Shape', T.SCALE, wave(2, 0, 2, 4, 5)], ['sampleDecay', 'Osc 2 Smp Decay', T.SCALE, wave(2, 1, 3)], ['semi', 'Osc 2 Semi Tones', range(49).map((i) => signed(i - 24))], ['fine', 'Osc 2 Fine Tune', T.FINE],
    ['oscModAmt', 'Osc Mod Amount'], ['mix', 'Osc Mix', T.MIX], ['freq', 'Filter Freq', T.FREQ], ['res', 'Filter Resonance'], ['filEnv', 'Filter Env Amount'],
    ...[['fil', 'Filter Env'], ['amp', 'Amp Env']].flatMap(([k, l]) => [[`${k}A`, `${l} Attack`, T.ATTACK], [`${k}D`, `${l} Decay`, T.DECAY], [`${k}S`, `${l} Sustain`], [`${k}R`, `${l} Release`, T.DECAY]]), ['level', 'Output Level'],
  ]);
}

/** Morph amounts of the values [id, label, text list, shown(d)?], in one group for each source. */
function morphParams(out, s, section, list) {
  for (const n of range(3)) for (const [id, label, text = T.SCALE, when] of list) {
    const f = D.FIELDS[id + s], m = f.morph[n], now = (d) => D.getBits(d, m);
    out.push({
      key: `m${'WVK'[n]}${id}${s}`, id: f.id, morph: n, label, group: morphGroup(n), section, offset: m.at >> 3, min: -f.max, max: f.max,
      get: (d) => Math.max(-f.max, Math.min(f.max, now(d))), set: (d, v) => D.setBits(d, m, v),
      dynamic: (d) => (when && !when(d) ? hide : { format: (v) => (v ? `${signed(v)}: ${text[Math.max(0, Math.min(f.max, D.getBits(d, f) + v))]}` : '0') }),
    });
  }
}

export const PROGRAM = (() => {
  const out = [], add = adder(out, '', 'common');
  out.push({ key: 'category', id: 'category', label: 'Category', group: G.about, section: 'common', offset: 32, options: named(CATEGORIES), generator: false, dynamic: (d) => (d[32] < CATEGORIES.length ? {} : { options: [...named(CATEGORIES), [d[32], `(${d[32]})`]] }), get: (d) => d[32], set: (d, v) => { d[32] = v; } });
  add('playing', 'Playing', G.slots, {
    field: 'layer', control: 'list', relayout: true, options: [[0, 'Slot A'], [1, 'Slot B'], [2, 'A + B, panel on A'], [3, 'A + B, panel on B']],
    get: (d) => D.read(d, 'layer') * 2 + D.read(d, 'focus'), set: (d, v) => { D.write(d, 'layer', v >> 1); D.write(d, 'focus', v & 1); },
  });
  add('chordOn', 'Chord', G.chord, lamp);
  // the unit keeps the notes in order, so Note 3 is above Note 2
  const above = (n) => [[0, 'None'], ...range(48 - n).map((i) => [i + n + 1, `+${i + n + 1} semi`])], note = (n) => (d) => D.chordOf(d)[n] ?? 0;
  add('note2', 'Note 2', G.chord, { field: 'chord1', control: 'list', relayout: true, options: above(0), get: note(0), set: (d, v) => D.setChord(d, v ? [v, ...D.chordOf(d).slice(1, 2).filter((x) => x > v)] : []), help: 'Added above each key' });
  add('note3', 'Note 3', G.chord, { field: 'chord1', control: 'list', options: above(0), get: note(1), set: (d, v) => D.setChord(d, [note(0)(d), v]), dynamic: (d) => (note(0)(d) ? { options: above(note(0)(d)) } : hide), help: 'Added above each key' });
  add('delOn', 'On', G.delay, lamp);
  // the unit's knob moves the time in 128 steps; Tap Tempo also uses what is between them
  add('tempo', 'Tempo', G.delay, { ...show(T.DELAY), max: 127, get: (d) => D.read(d, 'tempo') >> 9, set: (d, v) => D.write(d, 'tempo', v << 9) });
  add('tempoFine', 'Tempo Fine', G.delay, { field: 'tempo', max: 511, control: 'number', input: 'number', generator: false, get: (d) => D.read(d, 'tempo') & 511, set: (d, v) => D.write(d, 'tempo', (D.read(d, 'tempo') & ~511) | v), help: 'Between two steps of Tempo. Tap Tempo on the unit sets it; its Tempo knob puts it to 0' });
  add('delAmt', 'Amount', G.delay, TEN); add('feedback', 'Feedback', G.delay, { options: named(['0', '1', '2', '3']) }); add('stereo', 'Mode', G.delay, { options: named(['Mono', 'Stereo']) });
  add('ampOn', 'On', G.tube, lamp); add('drive', 'Drive', G.tube, TEN);
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Model', G.verb, { options: named(VERBS) }); add('wet', 'Dry/Wet', G.verb, TEN);
  morphParams(out, '', 'common', [['delAmt', 'Delay Amount']]);
  SLOTS.forEach((s) => slotParams(out, s));
  return out;
})();

export const SECTIONS = [{ key: 'slots', label: 'Slots' }, { key: 'common', label: 'Common' }, ...SLOTS.flatMap((s) => [['sound', 'Sound'], ['mod', 'Modulation'], ['morph', 'Morph']].map(([k, l]) => ({ key: k + s, label: `${l} ${s}` })))];
const MORPH_GROUPS = MORPHS.map((_, n) => morphGroup(n));
export const LAYOUT = [...Object.values(G).map((group) => ({ group })), ...MORPH_GROUPS.map((group) => ({ group, wide: true }))];
export const GROUP_INFO = Object.fromEntries(MORPHS.map((_, n) => [morphGroup(n), { note: `How far each value moves with ${['the wheel or control pedal at the top', 'the hardest key press', 'the top key (C6)'][n]}. 0: not at all.` }]));
