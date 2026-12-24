// The settings of a Waldorf Quantum or Iridium patch as editor controls: the shared table (waldorf-quantum-data.js) laid out after the
// unit's pages. Numbers are 0..1 in the file; a control counts them in millionths.

import { TABLE } from './waldorf-quantum-data.js';
import { shown, typed, TEXTS } from './waldorf-quantum-texts.js';
import * as F from './waldorf-quantum-file.js';

const FULL = 1e6;
const { getF, setF, getL } = F;
const LAYERS = [0, 1];
const layerKey = (layer) => 'ab'[layer];
export const paramKey = (key, layer = 0) => `${F.byKey.get(key).scope === 3 ? 'p' : layerKey(layer)}.${key}`;

/** How many waves the table of an oscillator has; known only for a table inside the patch. */
export function wavesOf(d, layer, osc) {
  const table = F.byKey.get(`Osc${osc}WavetableTable`);
  if (getL(d, layer, table.key) !== table.list.length - 1) return 0;
  const b = F.getResource(d, layer, 'wavetable', osc - 1);
  return b && b.length > 24 ? new DataView(b.buffer, b.byteOffset).getUint32(16, true) : 0;
}

/** What the text of a setting depends on: (data, layer) => value for waldorf-quantum-texts.js, or null. */
export function depOf(p, model) {
  const m = /^(V4)?Osc(\d)(?:Kernel(\d))?/.exec(p.key);
  switch (p.text) {
    case 'wtdrive': return (d, l) => getL(d, l, `Osc${m[2]}WavetableFXType`);
    case 'wtpos': return (d, l) => wavesOf(d, l, m[2]);
    case 'ratio': case 'detune': return (d, l) => getL(d, l, `V4Osc${m[2]}Kernel${m[3]}PitchMode`);
    case 'dfamt': return (d, l) => [getL(d, l, 'DigiFormerType'), getF(d, l, 'DigiFormerColor')];
    case 'dfcol': return (d, l) => getL(d, l, 'DigiFormerType');
    case 'cutoff': return model === 'quantum' ? (d, l) => getL(d, l, 'FilterDomain') : () => 1;
    case 'eqgain': case 'eqlow': case 'eqmid': case 'eqhigh': return (d, l) => [getF(d, l, 'EqMasterGain'), getF(d, l, 'EqFreqShift')];
    default: return null;
  }
}
const textOf = (p) => (/^Pot\dModSrc$/.test(p.key) ? (d, l) => (getL(d, l, p.key.replace('ModSrc', 'Polarity')) ? 'pct' : 'bi') : () => p.text);

// ------------------------------------------------------------------ where a setting is, and when it counts
const is = (key, ...names) => (d, l) => names.includes(F.nameAt(d, l, key));
const both = (...tests) => (d, l) => tests.every((t) => t(d, l));
const on = (key) => (d, l) => getL(d, l, key) > 0;
const not = (t) => (d, l) => !t(d, l);
const two = (d) => F.twoLayers(d);
const FX = { Tremolo: 'Tremolo', Phaser: 'Phaser', Chorus: 'Chorus', Flanger: 'Flanger', Delay: 'Delay', Reverb: 'Reverb', Eq: 'EQ', Drive: 'Drive', Compressor: 'Compressor' };
const inUse = (type) => (d, l) => [1, 2, 3, 4, 5].some((n) => F.nameAt(d, l, `FX${n}Type`) === type);
/** Two settings of which one counts: the free one, or the one in time with the clock. */
const SYNC = [[/^(Lfo\d|Komplex)Speed$/, '$1Sync', 0], [/^(Lfo\d|Komplex)SyncRatio$/, '$1Sync', 1], [/^TremoloSpeed$/, 'TremoloSync', 0], [/^TremoloSync(Ratio|Phase)$/, 'TremoloSync', 1],
  [/^DelayDelay[LR]$/, 'DelaySync', 0], [/^Delay(Left|Right)Sync$/, 'DelaySync', 1]];

const sect = (key, group, when = null, label = null) => ({ section: key, group, when, label });
/** Section, card, when it counts and label of a setting. */
function placeOf(p) {
  const k = p.key;
  let m;
  if (/^FXOff/.test(k)) return { ...sect('fx', 'Not used'), hidden: true };
  if ((m = /^V4Osc(\d)Macro(\d)(Dest|Amount)(\d)$/.exec(k))) return sect(`macro${m[1]}`, `Macro ${m[2]}`, is(`Osc${m[1]}Type`, 'Kernels'), m[3] === 'Dest' ? 'Destination' : 'Amount');
  if ((m = /^V4Osc(\d)Macro(\d)$/.exec(k))) return sect(`osc${m[1]}`, 'Kernels', is(`Osc${m[1]}Type`, 'Kernels'), p.label);
  if ((m = /^V4Osc(\d)Kernel(\d)(.+)$/.exec(k))) {
    const own = is(`Osc${m[1]}Type`, 'Kernels');
    const kn = `V4Osc${m[1]}Kernel${m[2]}`;
    const when = m[3] === 'Active' ? own : /^(Wavetable|WtbPos)$/.test(m[3]) ? both(own, on(`${kn}Active`), is(`${kn}Type`, 'Wavetable')) : both(own, on(`${kn}Active`));
    return sect(`kernels${m[1]}`, `Kernel ${m[2]}`, when, p.label.replace(/^K\d /, ''));
  }
  if ((m = /^V4Osc(\d)/.exec(k))) return { ...sect(`macro${m[1]}`, 'Names'), hidden: true };
  if ((m = /^Osc(\d)(Wavetable|Waveform|Particle|Resonator)(.+)$/.exec(k))) {
    const own = is(`Osc${m[1]}Type`, m[2]);
    const mode = `Osc${m[1]}ParticlePitchMode`;
    const when = /^PitchMapVal/.test(m[3]) ? both(own, is(mode, 'Mapped', 'Mapped Random')) : own;
    return sect(`osc${m[1]}`, m[2], when);
  }
  if ((m = /^Osc(\d)Destination$/.exec(k))) return sect('filter', 'Routing');
  if ((m = /^Osc(\d)/.exec(k))) return sect(`osc${m[1]}`, 'Oscillator');
  if ((m = /^RingModOsc1ToOsc(\d)$/.exec(k))) return sect(`osc${m[1]}`, 'Oscillator');
  if (/^DigiFormer/.test(k)) return sect('filter', 'Digital Former');
  if ((m = /^Filter([12])(Env(Attack|Decay|Sustain|Release|SingleTrig|Delay)|AttackCurve|DecayCurve|ReleaseCurve|LoopMode)$/.exec(k))) return sect('env', `Filter${m[1]} Env`);
  if (/^FilterFormerRouting$/.test(k)) return sect('filter', 'Routing');
  if (/^Filter(Link|StereoMode|Domain)$/.test(k)) return sect('filter', 'Dual Filter');
  if (/^Filter/.test(k)) return sect('filter', /^Filter2/.test(k) ? 'Filter 2' : 'Filter 1');
  if (/^(AmpEnv|AmpVelo|VcaPan)/.test(k)) return sect('env', 'Amp Env');
  if ((m = /^FreeEnv(\d)/.exec(k))) return sect('env', `Free Env${m[1]}`);
  if ((m = /^Lfo(\d)/.exec(k))) return sect('lfo', `LFO ${m[1]}`);
  if ((m = /^KomplexStep(\d+)([AB])(Level|CurveType|CurveVal)$/.exec(k))) return sect('komplex', `Curve ${m[2]}`, null, `Step ${m[1]} ${{ Level: 'Level', CurveType: 'Curve', CurveVal: 'Curve amount' }[m[3]]}`);
  if ((m = /^KomplexNumSteps([AB])$/.exec(k))) return sect('komplex', `Curve ${m[1]}`, null, 'Num Steps');
  if (/^Komplex/.test(k)) return sect('komplex', 'Komplex');
  if ((m = /^Matrix[A-Za-z]+(\d+)$/.exec(k))) return sect('matrix', m[1] <= 20 ? 'Slots 1-20' : 'Slots 21-40');
  if ((m = /^SeqStep(\d+)(.+)$/.exec(k))) return /^Param/.test(m[2]) ? sect('params', 'Param Seq', null, `Step ${m[1]} Param ${m[2].slice(5)}`) : sect('seq', 'Steps', null, `Step ${m[1]} ${p.label}`);
  if (/^Seq/.test(k)) return sect('seq', 'Sequencer');
  if (/^(TimeBpm|PlayerMode|ArpStepLength|ArpSwing|ArpGate)$/.test(k)) return sect('arp', 'Player');
  if (/^PolyArp/.test(k)) return sect('arp', 'Poly arpeggiator');
  if (/^Arp/.test(k)) return sect('arp', 'Arp');
  if (/^IRPad/.test(k)) {
    const when = /^IRPadNotesMap$/.test(k) ? is('IRPadMode', 'Notes') : /^IRPadScale/.test(k) ? is('IRPadMode', 'Scale') : /^IRPadChords/.test(k) ? is('IRPadMode', 'Chord') : null;
    return sect('pads', 'Pads', when, { IRPadLatchMode: 'Latch Mode', IRPadChordsMode: 'Chord Mode' }[k] ?? null);
  }
  if (/^Pad1/.test(k)) return sect('perform', 'XY pad');
  if ((m = /^Pot(\d)/.exec(k))) return sect('perform', `Pot ${m[1]}`);
  if (/^(Glide|PolyMono)/.test(k)) return sect('perform', 'Voices and glide');
  if (/^(Uniso)/.test(k)) return sect('perform', 'Unisono');
  if (/^(AfterTouch|PerNote|PitchVariation|EnvelopeVariation|KeyboardOct)/.test(k)) return sect('perform', 'Playing');
  if (/^FX\dType|^FX\dBypass/.test(k)) return sect('fx', 'Effects 1-5');
  if (/^FX/.test(k)) return sect('fx', 'Routing');
  if ((m = new RegExp(`^(${Object.keys(FX).join('|')})`).exec(k))) return sect('fx', FX[m[1]], inUse(FX[m[1]]));
  if (/^Layer/.test(k)) return sect('layer', 'Layer', p.scope === 2 ? two : null);
  if (/^(Sends|Input|Codec)/.test(k)) return sect('layer', 'Outputs and input');
  if (p.scope === 3) return sect('patch', 'Layer mode', k === 'TimbreMode' ? null : two);
  throw new Error(`Quantum: ${k} has no place`);
}

export const PAGES = [['osc1', 'OSC 1'], ['kernels1', 'OSC 1 kernels'], ['macro1', 'OSC 1 macros'], ['osc2', 'OSC 2'], ['kernels2', 'OSC 2 kernels'], ['macro2', 'OSC 2 macros'], ['osc3', 'OSC 3'], ['kernels3', 'OSC 3 kernels'], ['macro3', 'OSC 3 macros'],
  ['filter', 'Filters'], ['env', 'Envelopes'], ['lfo', 'LFOs'], ['matrix', 'Mod Matrix'], ['komplex', 'Komplex'], ['fx', 'Effects'], ['arp', 'Arp'], ['seq', 'Sequencer'], ['params', 'Param Seq'], ['pads', 'Pads'], ['perform', 'Perform'], ['layer', 'Layer']];
export const sectionKey = (page, layer) => `${layerKey(layer)}.${page}`;
/** A card of the second layer has a name of its own: what a card shows is found by its name. */
const card = (group, layer) => (layer ? `${group} (layer 2)` : group);

// ------------------------------------------------------------------ controls
const NOTES = F.byKey.get('Osc1MinNote').list;
const optionLists = new Map();
/** [[place, name]] of a list, in the model's order. */
function optionsOf(p, model) {
  const id = `${p.listId}|${F.placesOf(p, model) ? model : ''}`;
  if (!optionLists.has(id)) optionLists.set(id, (F.placesOf(p, model) || p.list.map((_, i) => i)).map((i) => [i, p.list[i]]));
  return optionLists.get(id);
}
/** A step's kind is kept as 0 On, 1 Off, 2 Tie; the grid draws Off as nothing. */
const OFF_FIRST = [1, 0, 2];
const DESTINATION = { 'Top-Left': 1, 'Top-Right': 2, Center: 3, 'Bottom-Left': 4, 'Bottom-Right': 5 };
const PLAIN = ['', 'Top-L', 'Top-R', 'Center', 'Bottom-L', 'Bottom-R'];
const destLists = new Map();
/** The matrix destinations: the unit names a kernel macro by the name the patch gives it. */
function destinations(d, layer, options) {
  const names = [1, 2, 3].map((o) => [1, 2, 3, 4, 5].map((n) => F.getText(d, layer, `V4Osc${o}Macro${n}Name`)));
  const id = `${options.length}|${JSON.stringify(names)}`;
  if (!destLists.has(id)) {
    if (destLists.size > 30) destLists.clear();
    destLists.set(id, options.map(([v, label]) => {
      const m = /^KN(\d) (.+)$/.exec(label);
      const own = m && names[m[1] - 1][DESTINATION[m[2]] - 1];
      return own && own !== PLAIN[DESTINATION[m[2]]] ? [v, `KN${m[1]} ${own}`] : [v, label];
    }));
  }
  return destLists.get(id);
}

const HELP = {
  FXTotalDryWet: 'How much of the effects is heard, for the whole layer', Osc1ForceRetrigger: 'In Mono mode each key starts the oscillator again',
  TimeBpm: 'The tempo when the unit runs on its own clock', LayerVoices: 'The most voices this layer takes', ArpGate: 'How much of a step a note lasts',
};
function control(p, model, layer) {
  const at = placeOf(p);
  const label = at.label ?? F.labelOf(p, model);
  const base = { key: paramKey(p.key, layer), src: p.key, layer, section: p.scope === 3 ? at.section : sectionKey(at.section, layer), group: p.scope === 3 ? at.group : card(at.group, layer), label, ...(HELP[p.key] ? { help: HELP[p.key] } : {}) };
  const tests = [layer ? two : null, at.when];
  if (model !== 'quantum' && p.key === 'FilterDomain') tests.push(() => false);
  for (const [re, key, want] of SYNC) if (re.test(p.key)) { const k = p.key.replace(re, key); tests.push((d, l) => (getL(d, l, k) > 0) === !!want); }
  const checks = tests.filter(Boolean);
  const hiddenIn = checks.length ? (d) => !checks.every((t) => t(d, layer)) : null;
  const dyn = (more) => (hiddenIn || more ? { dynamic: (d, ctx) => (hiddenIn?.(d) ? { hidden: true } : more ? more(d, ctx) : {}) } : {});
  if (/^SeqStep\d+Type$/.test(p.key)) return { ...base, options: [[0, 'Off'], [1, 'On'], [2, 'Tie']], get: (d) => OFF_FIRST[Math.round(getF(d, layer, p.key))] ?? 2, set: (d, v) => { setF(d, layer, p.key, OFF_FIRST[v]); return d; }, ...dyn() };
  if (p.kind === 'l') {
    const options = optionsOf(p, model);
    const all = options.length === p.list.length;
    // a patch of another model may hold an entry this one has not: it stays, by its name
    const foreign = all ? null : (d) => { const v = getL(d, layer, p.key); return options.some(([x]) => x === v) ? null : { options: [...options, [v, `${p.list[v]} (not on this model)`]] }; };
    const more = /^MatrixDst/.test(p.key) ? (d) => ({ options: destinations(d, layer, options) }) : foreign ? (d) => foreign(d) || {} : null;
    return { ...base, options, control: options.length === 2 && /^(On|Off|No|Yes|Active|Enabled|Disabled)$/i.test(options[1][1]) ? 'switch' : 'list', get: (d) => getL(d, layer, p.key), set: (d, v) => { if (getL(d, layer, p.key) !== v) setF(d, layer, p.key, v); return d; }, ...dyn(more) };
  }
  const dep = depOf(p, model);
  const text = textOf(p);
  const fixed = !dep && !/^Pot\dModSrc$/.test(p.key);
  const texts = (kind, x) => ({ format: (v) => shown(kind, v / FULL, x), parse: (t, now) => { const y = typed(kind, t, x, (now ?? FULL / 2) / FULL); return y === null ? null : Math.round(y * FULL); } });
  return {
    ...base, min: 0, max: FULL, control: 'knob', knobScale: 'raw', ...texts(TEXTS[p.text] ? p.text : '', undefined),
    get: (d) => Math.round(getF(d, layer, p.key) * FULL),
    set: (d, v) => { if (Math.round(getF(d, layer, p.key) * FULL) !== v) setF(d, layer, p.key, v / FULL); return d; },
    ...dyn(fixed ? null : (d) => texts(text(d, layer), dep?.(d, layer))),
  };
}

// ------------------------------------------------------------------ texts that hold numbers: the pads, and what a pot turns
const PADS = Array.from({ length: 16 }, (_, i) => i);
const signedByte = (b) => (b > 127 ? b - 256 : b);
const CHORDS = F.byKey.get('IRPadSelChordType').list;
const VOICINGS = F.byKey.get('IRPadSelChordVoicing').list;
/** rows x columns of the pads: Iridium Core 4 x 2, the others 4 x 4. */
const padName = (i) => `Pad ${i + 1}`;
function padParams(model, layer) {
  const base = (key, i, label, group) => ({ key: `${layerKey(layer)}.${key}.${i + 1}`, src: key, byte: i, layer, section: sectionKey('pads', layer), group: card(group, layer), label: `${padName(i)} ${label}`, hidden: false });
  const byte = (key, at) => ({ get: (d) => F.getBytes(d, layer, key)[at], set: (d, v) => { F.getBytes(d, layer, key)[at] = v & 0xff; return d; } });
  const octave = (d) => 12 * getL(d, layer, 'IRPadOct');
  // stored as a distance from the octave chosen for the pads
  const note = (key, at) => ({ min: -128, max: 127, control: 'number', get: (d) => signedByte(F.getBytes(d, layer, key)[at]), set: byte(key, at).set });
  const noteText = (d) => { const o = octave(d); return { min: Math.max(-128, -o), max: Math.min(127, 127 - o), format: (v) => NOTES[o + v] ?? String(v), parse: (t) => { const i = NOTES.findIndex((n) => n.split('/').some((x) => x.toLowerCase() === t.trim().toLowerCase()) || n.toLowerCase() === t.trim().toLowerCase()); return i >= 0 ? i - o : null; } }; };
  const show = (test, more) => ({ dynamic: (d) => ((layer && !two(d)) || !test(d, layer) ? { hidden: true } : more ? more(d) : {}) });
  const maps = model === 'core' ? ['IRPadNotesMap', 'IRPadNotesMap2', 'IRPadNotesMap3', 'IRPadNotesMap4'] : ['IRPadNotesMap'];
  const notes = is('IRPadMode', 'Notes');
  const chord = is('IRPadMode', 'Chord');
  return [
    ...maps.flatMap((key, k) => PADS.flatMap((i) => { const group = k ? `Pad notes ${k + 1}` : 'Pad notes'; return [
      { ...base(key, i, 'Note', group), ...note(key, i), ...show(notes, noteText) },
      { ...base(key, i, 'Plays', group), key: `${layerKey(layer)}.${key}.${i + 1}on`, options: [[0, 'Off'], [1, 'On']], get: (d) => (F.getBytes(d, layer, key)[16 + i] ? 0 : 1), set: (d, v) => { F.getBytes(d, layer, key)[16 + i] = v ? 0 : 1; return d; }, ...show(notes) },
    ]; })),
    ...PADS.flatMap((i) => [
      { ...base('IRPadChordsMap', i, 'Root', 'Pad chords'), ...note('IRPadChordsMap', i), ...show(chord, noteText) },
      { ...base('IRPadChordsMap', i, 'Chord', 'Pad chords'), key: `${layerKey(layer)}.IRPadChordsMap.${i + 1}type`, options: CHORDS.map((n, x) => [x, n]), ...byte('IRPadChordsMap', 16 + i), ...show(chord) },
      { ...base('IRPadChordsMap2', i, 'Voicing', 'Pad chords'), options: VOICINGS.map((n, x) => [x, n]), ...byte('IRPadChordsMap2', i), ...show(chord) },
    ]),
    ...PADS.map((i) => ({ ...base('IRPadLatchMap', i, 'Held', 'Pads held'), options: [[0, 'Off'], [1, 'On']], ...byte('IRPadLatchMap', i), get: (d) => (F.getBytes(d, layer, 'IRPadLatchMap')[i] ? 1 : 0), ...show(on('IRPadLatch')) })),
  ];
}
const POT_KEYS = TABLE.filter((p) => p.scope === 1 && p.kind !== 't' && !/^(SeqStep|KomplexStep|Matrix|FXOff|Pot)/.test(p.key));
const potLabels = new Map();
function potOptions(model) {
  if (!potLabels.has(model)) {
    const pages = new Map(PAGES);
    potLabels.set(model, [[0, 'None'], ...POT_KEYS.map((p, i) => { const at = placeOf(p); return [i + 1, `${pages.get(at.section)}: ${at.group}: ${at.label ?? F.labelOf(p, model)}`]; })]);
  }
  return potLabels.get(model);
}
function potParam(key, model, layer) {
  const options = potOptions(model);
  const OTHER = options.length;
  const get = (d) => { const t = F.getText(d, layer, key); if (!t) return 0; const i = POT_KEYS.findIndex((p) => p.key === t); return i < 0 ? OTHER : i + 1; };
  return {
    key: `${layerKey(layer)}.${key}`, src: key, layer, section: sectionKey('perform', layer), group: card(`Pot ${key[3]}`, layer), label: 'Turns', options, get,
    set: (d, v) => { if (v !== OTHER && v !== get(d)) F.setText(d, layer, key, v ? POT_KEYS[v - 1].key : ''); return d; }, generator: false,
    dynamic: (d) => (layer && !two(d) ? { hidden: true } : get(d) === OTHER ? { options: [...options, [OTHER, F.getText(d, layer, key)]] } : {}),
  };
}

export function makeParams(model) {
  const first = (p) => (/^Osc\d(WavetableTable|WaveformShape|ParticleSampleMode)$/.test(p.key) ? 0 : 1); // what is played comes before how
  const table = F.tableOf(model).filter((p) => p.scope <= 3 && p.kind !== 't').sort((a, b) => first(a) - first(b));
  const numbered = (p) => (/^FXOff/.test(p.key) ? { hidden: true, generator: false } : {});
  return [
    ...table.filter((p) => p.scope === 3).map((p) => control(p, model, 0)),
    ...LAYERS.flatMap((layer) => [
      ...table.filter((p) => p.scope < 3).map((p) => ({ ...control(p, model, layer), ...numbered(p) })),
      ...[1, 2, 3, 4].map((n) => potParam(`Pot${n}Param`, model, layer)),
      ...padParams(model, layer),
    ]),
  ];
}

// ------------------------------------------------------------------ pages
export const SECTIONS = [{ key: 'parts', label: 'Layers' }, { key: 'patch', label: 'Patch' }, ...LAYERS.flatMap((layer) => PAGES.map(([key, label]) => ({ key: sectionKey(key, layer), label: layer ? `L2 ${label}` : label }))), { key: 'names', label: 'Kernel names' }];
const slotRows = (layer, from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ label: String(from + i), keys: ['Src', 'Amount', 'Dst', 'Control', 'ControlAmount', 'OnOff'].map((k) => paramKey(`Matrix${k}${from + i}`, layer)) }));
const fxRows = (layer) => [1, 2, 3, 4, 5].map((n) => ({ label: String(n), keys: [`FX${n}Type`, `FX${n}Bypass`].map((k) => paramKey(k, layer)) }));
// a macro's rows are found by their place: the three oscillators share the card's name
export function layoutOf(params) {
  const order = [...new Set(params.filter((p) => !p.hidden).map((p) => p.group))];
  const plain = (g) => g.replace(' (layer 2)', '');
  const own = (g) => {
    const layer = g === plain(g) ? 0 : 1;
    switch (plain(g)) {
      case 'Slots 1-20': return { rows: slotRows(layer, 1, 20), wide: true };
      case 'Slots 21-40': return { rows: slotRows(layer, 21, 40), wide: true };
      case 'Effects 1-5': return { rows: fxRows(layer) };
      default: break;
    }
    const m = /^Macro (\d)$/.exec(plain(g));
    if (!m) return {};
    return { rows: [1, 2, 3, 4, 5, 6].map((n) => ({ label: String(n), keys: [1, 2, 3].flatMap((o) => [paramKey(`V4Osc${o}Macro${m[1]}Dest${n}`, layer), paramKey(`V4Osc${o}Macro${m[1]}Amount${n}`, layer)]) })) };
  };
  const RANK = ['Oscillator', 'Kernels', 'Player', 'Routing', 'Effects 1-5', 'Dual Filter', 'Filter 1', 'Filter 2'];
  const rank = (g) => { const i = RANK.indexOf(plain(g)); return i < 0 ? RANK.length : i; };
  return order.map((group, i) => ({ group, i })).sort((a, b) => rank(a.group) - rank(b.group) || a.i - b.i).map(({ group }) => ({ group, ...own(group) }));
}
const keysOf = (params, group, word) => PADS.map((i) => params.find((p) => p.group === group && p.label === `${padName(i)} ${word}`));
/** The pads as a grid: a column a pad. */
const padGrid = (group, lanes) => ({ params }) => ({
  length: 16, stepLabel: (i) => String(i + 1),
  lanes: lanes.map(([label, word, more = {}]) => ({ label, kind: 'bar', steps: keysOf(params, group, word), min: more.names ? 0 : -128, max: more.names ? more.names.length - 1 : 127, zero: 0, ...more })),
});
export function groupInfoOf() {
  const info = {};
  for (const layer of LAYERS) {
    const c = (g) => card(g, layer);
    const last = (key) => (d) => getL(d, layer, key);
    info[c('Curve A')] = { note: 'A bar sets the level at the start of a step, from -100 % to +100 %; Curve is the way to the next step.', steps: { end: (d) => 2 + last('KomplexNumStepsA')(d), lanes: { Level: 'Level', Curve: 'Curve', 'Curve amount': 'Amount' }, zero: { Level: FULL / 2 } } };
    info[c('Curve B')] = { ...info[c('Curve A')], steps: { ...info[c('Curve A')].steps, end: (d) => 2 + last('KomplexNumStepsB')(d) } };
    const end = (d) => 1 + last('SeqLength')(d);
    info[c('Steps')] = { note: 'Pitch: semitones from the key held. Trig Type: On plays a note, Off none, Tie holds the one before. Velocity and Gate: 0 to 1, Gate as part of the step.', steps: { end, height: 54 } };
    info[c('Param Seq')] = { note: 'A bar sets the value a step gives to the matrix source SeqParam 1-8, from -100 % to +100 %.', steps: { end, height: 34, zero: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`Param ${n}`, FULL / 2])) } };
    info[c('Pad notes')] = { note: 'The note each pad plays, counted from the octave of the pads. A pad that is off plays nothing.', wide: true, pattern: padGrid(c('Pad notes'), [['Note', 'Note', { height: 60 }], ['Plays', 'Plays', { names: ['Off', 'On'], height: 26 }]]) };
    for (const n of [2, 3, 4]) info[c(`Pad notes ${n}`)] = { ...info[c('Pad notes')], pattern: padGrid(c(`Pad notes ${n}`), [['Note', 'Note', { height: 60 }], ['Plays', 'Plays', { names: ['Off', 'On'], height: 26 }]]) };
    info[c('Pad chords')] = { note: 'The chord each pad plays: its root counted from the octave of the pads, its kind and how it is laid out.', wide: true, pattern: padGrid(c('Pad chords'), [['Root', 'Root', { height: 60 }], ['Chord', 'Chord', { names: CHORDS, height: 40 }], ['Voicing', 'Voicing', { names: VOICINGS, height: 40 }]]) };
    info[c('Pads held')] = { note: 'The pads that stay on.', wide: true, pattern: padGrid(c('Pads held'), [['Held', 'Held', { names: ['Off', 'On'], height: 26 }]]) };
    info[c('Not used')] = { steps: false };
    info[c('Playing')] = { envelope: false }; // the lag of the aftertouch, not an envelope
    info[c('Pots')] = { steps: false };
  }
  info['Layer mode'] = { note: 'Split and Layered play two layers; the pages of the second one start with L2.' };
  return info;
}
