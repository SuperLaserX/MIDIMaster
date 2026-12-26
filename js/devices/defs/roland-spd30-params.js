// Roland SPD-30: every value of a kit, a phrase, a trigger bank, a kit chain and the setup, with the texts of the display (roland-spd30-data.js, run from the unit's own program).
import * as D from './roland-spd30-data.js';
import * as F from './roland-spd30-files.js';
import { rowsOf } from './roland-td-rows.js';

const { upTo, get, put, N } = F, { shape, note } = rowsOf(D.LISTS, F), rowOf = (rows, key) => rows.find(([k]) => k === key), two = (n) => String(n + 1).padStart(2, '0');
export const STEPS = 'Effect steps', HIDDEN = 'Not on the display', noteText = note;
const texts = (row) => D.LISTS[row[5] - 1].split('|');
/** The controls that are knobs although their texts are words: 'L15 .. CTR .. 15R'. */
const LISTED = new Set(['sys.device', 'vlk.channel']), KNOB = new Set(['pan', 'clickpan', 'tone', 'autooff', 'measures']), NOTE = new Set(['closea', 'closeb', 'pedal', 'note']), WORD = { CTR: 'Center' };
function row(r, key, label, group, section, base = () => 0, more = {}) {
  const [name, at, size, min, max] = r, one = KNOB.has(name) ? { min, max, format: (v) => { const t = texts(r)[v - min]; return WORD[t] ?? t; } }
    : NOTE.has(name) ? { options: [...upTo(128).map((n) => [n, note(n)]), [128, 'Off']], control: 'list' }
    : r[5] && !/\d/.test(texts(r).join('')) && texts(r).length > 2 ? { options: (r[6] ?? texts(r).map((_, i) => min + i)).map((v) => [v, texts(r)[v - min]]), control: 'list' } : shape(['', at, size, min, max, r[5], r[6]]);
  if (LISTED.has(key)) Object.assign(one, { options: upTo(max - min + 1).map((i) => [min + i, r[5] ? texts(r)[i] : String(min + i)]), control: 'list', min: undefined, max: undefined, format: undefined });
  return { key, label, group, section, offset: 0, ...one, get: (d) => get(d, base(d) + at, size), set: (d, v) => put(d, base(d) + at, v, size), ...more };
}
const signed = (v) => (v > 0 ? `+${v}` : String(v)), ON_OFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };

// ---------------------------------------------------------------- names from the backup in use
let source = () => null;
/** fn(ctx) -> { kits, phrases, banks, chains }: the names in the backup in use, or null. */
export const namesFrom = (fn) => { source = fn; };
const listed = (key, n, from = 1) => (ctx) => { const l = source(ctx)?.[key]; return upTo(n).map((i) => [i + from, `${two(i)} ${l?.[i] ?? ''}`.trimEnd()]); };
const kits = listed('kits', F.M.kits), phrases = listed('phrases', F.PTN.count), banks = listed('banks', 3, 0), chains = listed('chains', 8, 0);
const choice = (key, label, group, section, at, list, more = {}, head = []) => ({ key, label, group, section, offset: 0, options: [...head, ...list()], control: 'list', get: (d) => d[at(d)], set: (d, v) => { d[at(d)] = v; }, dynamic: (_d, ctx) => ({ options: [...head, ...list(ctx)] }), ...more });

// ---------------------------------------------------------------- a kit
const KIT_ROWS = { // key -> [label, group, help]
  volume: ['Volume', 'Kit'], tempo: ['Kit tempo', 'Kit', 'Used when Kit tempo is on in the setup (Playing)'], protect: ['Protect', 'Kit', 'The unit does not write over the kit'],
  phrasetempo: ['Phrase tempo', 'Phrase', 'PHRASE TEMPO: the one of the phrase. CURRENT TEMPO: the one the unit has now'],
  closea: ['Closed note A', 'Hi-hat', 'Sent while the pedal is down, for the sounds whose HH control is not --'], closeb: ['Closed note B', 'Hi-hat', 'As Closed note A, for the rim or layer B'], pedal: ['Pedal note', 'Hi-hat', 'Sent when the pedal is pressed'], pedalcc: ['Pedal CC', 'Hi-hat', 'The control change of the pedal'], compat: ['Pedal values', 'Hi-hat', 'V-DRUMS: as V-Drums send them'],
  knobch: ['Channel', 'Knobs as control changes'], knob1: ['Knob 1 CC', 'Knobs as control changes'], knob2: ['Knob 2 CC', 'Knobs as control changes'], knob3: ['Knob 3 CC', 'Knobs as control changes'],
};
const LAYER_ROWS = { // key -> [label, help, more]
  volume: ['Volume'], pan: ['Pan'], tuning: ['Tuning', 'In cents: 100 is a semitone', { format: (v) => signed(v - 2400), parse: (t) => Number(t) + 2400 }], muffling: ['Muffling'], attack: ['Soft attack', 'Higher: the sound comes in softer'], tone: ['Tone color', 'L: darker. H: brighter'], sweep: ['Pitch sweep', 'The pitch falls or rises after the hit'],
  reverse: ['Reverse', 'Plays the sound backwards'], fxsend: ['FX send', 'How much of the sound goes to the effect'], hhctrl: ['HH control', 'What the hi-hat pedal does with the sound: heard while closed, half open or open. PEDAL: played by the pedal, on one pad only'],
  note: ['MIDI note', 'The note this sound sends and is played by'], channel: ['MIDI channel', 'GBL: the global channel of the setup'], gate: ['Gate time', 'In seconds. ALT: a hit starts the note, the next one stops it'],
};
const PAD_ROWS = { layer: ['Layer', 'How layer A and layer B sound together'], point: ['Layer point', 'The force from which layer B comes in'], mute: ['Mute group', 'A pad stops the others of its group'], dynamics: ['Dynamics', 'Off: each hit has the same force'] };
export const COLUMNS = [['group.0', 'Group A / head', 'Another group takes its first instrument'], ['inst.0', 'Instrument A / head'], ['volume.0', 'Volume A / head'], ['pan.0', 'Pan A / head'], ['group.1', 'Group B / rim', 'Another group takes its first instrument'], ['inst.1', 'Instrument B / rim', 'Pads 1 to 8: heard when Layer (Pad tab) is not OFF'], ['volume.1', 'Volume B / rim'], ['pan.1', 'Pan B / rim']];
const TABLE = new Set(COLUMNS.map(([k]) => k)), PAD_VIEW = F.KIT_SIZE;
export const padOf = (d) => (d[PAD_VIEW] < F.PADS ? d[PAD_VIEW] : 0);
const ALL = F.INSTS.flatMap((l, g) => l.map((t, i) => [(g << 8) | i, t]));
const cap = (t) => t.replace(/ \[semitone\]$/, '').replace(/([a-z\d]) ([A-Z])(?=[a-z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`).replace(/BPM Sync/i, 'BPM sync');
export function kitParams() {
  const out = [];
  const layer = (p, l, prefix, section, group) => {
    const at = (d) => F.layerAt(p(d), l), now = (d) => F.instOf(d, p(d), l), known = (k) => F.INSTS[k >> 8] ?? [], table = prefix !== 'pad.', side = table ? ` ${F.isExt(p()) ? (l ? 'rim' : 'head') : l ? 'B' : 'A'}` : '', only = table ? {} : { visible: true };
    const mine = (key, label, more) => ({ key: `${prefix}${key}.${l}`, label: `${label}${side}`, group, section, offset: 0, ...more });
    return [
      mine('group', 'Group', { options: F.GROUPS.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'Another group takes its first instrument', get: (d) => now(d) >> 8, set: (d, v) => { if (v !== now(d) >> 8) F.setGroup(d, p(d), l, v); } }),
      mine('inst', 'Instrument', { options: ALL, control: 'list', relayout: true, get: now, set: (d, v) => F.setInst(d, p(d), l, v), dynamic: (d) => ({ options: known(now(d)).map((t, i) => [(now(d) & 0xff00) | i, `${i + 1} ${t}`]) }) }),
      ...Object.entries(LAYER_ROWS).map(([k, [label, help, more]]) => { const r = rowOf(D.LAYER, k); return { ...row(r, `${prefix}${k}.${l}`, `${label}${side}`, group, section, at, { ...(help ? { help } : {}), ...more }), ...(only.visible && k === 'reverse' ? { dynamic: (d) => ({ hidden: !F.canReverse(now(d)) }) } : {}), ...(k === 'hhctrl' ? { set: (d, v) => F.setPedal(d, p(d), l, v), relayout: true } : k === 'reverse' ? ON_OFF : {}) }; }),
    ];
  };
  out.push({ key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: PAD_VIEW, options: F.PLACES.map((t, i) => [i, t]), control: 'list', relayout: true, help: 'The pad this tab shows', get: padOf, set: (d, v) => { d[PAD_VIEW] = v; } });
  for (const [k, [label, help]] of Object.entries(PAD_ROWS)) out.push({ ...row(rowOf(D.PAD, k), `pad.${k}`, label, 'Pad', 'pad', (d) => F.padAt(padOf(d)), { help }), ...(k === 'layer' ? { relayout: true, dynamic: (d) => ({ hidden: F.isExt(padOf(d)) }) } : k === 'point' ? { dynamic: (d) => ({ hidden: F.isExt(padOf(d)) || d[F.padAt(padOf(d))] < 2 }) } : {}) });
  for (const l of [0, 1]) out.push(...layer(padOf, l, 'pad.', 'pad', l ? 'Layer B or rim' : 'Layer A or head'));
  for (const [k, [label, group, help]] of Object.entries(KIT_ROWS)) out.push(row(rowOf(D.KIT, k), k, label, group, 'kit', undefined, { ...(help ? { help } : {}), ...(k === 'tempo' ? { format: (v) => (v < 40 ? 'Off' : String(v)) } : {}) }));
  out.splice(out.findIndex((p) => p.key === 'phrasetempo'), 0, choice('phrase', 'Phrase', 'Phrase', 'kit', () => 0x1c, phrases, { help: 'The phrase this kit plays' }, [[0, 'Off']]));
  // the effect
  const type = (d) => d[F.FX_TYPE], order = [...D.FX_ORDER.map((t) => [t, D.EFFECTS[t][0]]), ...D.EFFECTS.map(([t, shown], i) => [i, `${t} (not in the unit's list)`, shown]).filter((x) => !x[2]).map(([i, t]) => [i, t])];
  out.push({ key: 'fx.type', label: 'Effect', group: 'Effect', section: 'fx', offset: 0, options: order, control: 'list', relayout: true, help: 'Another effect starts with the SPD-30\'s own first values', get: type, set: (d, v) => { if (v !== type(d)) F.setFxType(d, v); } });
  D.EFFECTS.forEach(([, , rows], t) => rows.forEach(([name, min, max, , list, hidden, sync, at], i) => {
    if (min === max) return;
    const unit = / \[semitone\]$/.test(name) ? { help: 'In semitones' } : {}, asList = /Freq|HPF|LPF|Cutoff$/i.test(name) && list, text = typeof list === 'number' && list ? D.LISTS[list - 1].split('|') : null;
    const base = text && !asList && text.length > 12 && /\d/.test(text.join('')) ? { min, max, format: (v) => text[v - min] ?? String(v) } : shape(['', 0, 2, min, max, list], { list: !!asList });
    const note8 = max === 21 && text ? { options: text.map((x, k) => [min + k, x]), control: 'list', min: undefined, max: undefined, format: undefined, help: 'A note length in sixteenths: 4 is a quarter note' } : {};
    out.push({ key: `fx.${t}.${i}`, label: cap(name).replace(/^(Rate|Step rate)$/, (x) => (at === 1 ? `${x}, note` : x)), group: hidden ? HIDDEN : / Step \d$/.test(name) ? STEPS : 'Effect values', section: 'fx', offset: 0, ...base, ...note8, ...unit, ...(/BPM sync$/i.test(cap(name)) ? { relayout: true } : {}), get: (d) => F.fxGet(d, i), set: (d, v) => F.fxPut(d, i, v), dynamic: (d) => ({ hidden: type(d) !== t || (sync !== undefined && F.fxGet(d, sync) !== at) }) });
  }));
  F.PLACES.forEach((name, p) => { for (const l of [0, 1]) out.push(...layer(() => p, l, `p${p}.`, 'pads', name).filter((x) => TABLE.has(x.key.slice(x.key.indexOf('.') + 1)))); });
  return out;
}

// ---------------------------------------------------------------- a phrase: its settings; the hits are on the page Phrase
export function phraseParams() {
  const word = (key, label, at, more) => ({ key, label, group: 'Phrase', section: 'phrase', offset: 0, get: (d) => get(d, at, 2), set: (d, v) => put(d, at, v, 2), ...more }), out = [
    word('measures', 'Measures', 0xa4, { min: 1, max: 999, control: 'number', help: 'The unit offers 1 to 96' }), word('beats', 'Beats', 0xa0, { min: 1, max: 9, help: 'Quarter notes in a measure' }),
    word('tempo', 'Tempo', 0xa6, { min: 4000, max: 26000, format: (v) => (v / 100).toFixed(2), parse: (t) => Math.round(Number(t) * 100) }), word('part', 'Selected part', 0xa8, { options: upTo(3).map((i) => [i, `Part ${i + 1}`]), control: 'list', help: 'The part that is recorded and changed on the unit' }),
  ];
  for (const p of upTo(N.PARTS)) {
    const group = `Part ${p + 1}`, at = () => N.PART_AT + 16 * p, off = (s) => N.MUTE_AT + N.SPOTS * p + s;
    out.push({ ...choice(`kit${p}`, 'Kit', group, 'phrase', at, listed('kits', F.M.kits, 0), { help: 'The kit the part plays' }) }, { key: `level${p}`, label: 'Level', group, section: 'phrase', offset: N.PART_AT + 16 * p + 1, min: 0, max: 100 });
    for (const s of upTo(N.SPOTS)) out.push({ key: `on${p}.${s}`, label: s < F.PADS ? F.PLACES[s] : 'Pedal', group, section: 'phrase', offset: 0, ...ON_OFF, help: 'Off: the part leaves out what this pad plays', get: (d) => (d[off(s)] ? 0 : 1), set: (d, v) => { d[off(s)] = v ? 0 : 1; } });
  }
  return out;
}

// ---------------------------------------------------------------- a trigger bank
const INPUT_VIEW = F.PARTS.trig.size, inputOf = (d) => (d[INPUT_VIEW] < F.INPUTS ? d[INPUT_VIEW] : 0);
const TRIG_ROWS = {
  sensitivity: ['Sensitivity'], threshold: ['Threshold', 'Softer hits than this do not sound'], curve: ['Velocity curve', 'How the volume follows the force'], crosstalk: ['Crosstalk cancel', 'In percent. Against hits on other pads'],
  scan: ['Scan time', 'In milliseconds'], mask: ['Mask time', 'In milliseconds: a second hit within it is left out'], retrigger: ['Retrigger cancel'], rimgain: ['Rim gain', 'The force of the rim'], rimadjust: ['Rim adjust', 'How easily a hit counts as one on the rim'],
};
export function trigParams() {
  const at = (d) => F.inputAt(inputOf(d)), typeRow = rowOf(D.TRIG, 'type'), type = (d) => D.TRIG_TYPES[d[at(d) + 1] - 3];
  return [
    { key: 'input', label: 'Input', group: 'Input', section: 'inputs', offset: INPUT_VIEW, options: upTo(F.INPUTS).map((i) => [i, `Ext pad ${i + 1}`]), control: 'list', relayout: true, help: 'The jack this page shows', get: inputOf, set: (d, v) => { d[INPUT_VIEW] = v; } },
    { key: 'type', label: 'Pad type', group: 'Input', section: 'inputs', offset: 0, options: typeRow[6].map((v) => [v, D.TRIG_TYPES[v - 3][0]]), control: 'list', relayout: true, help: 'Sets everything below but the crosstalk, as on the unit', get: (d) => d[at(d) + 1], set: (d, v) => { if (v !== d[at(d) + 1]) F.setTrigType(d, inputOf(d), v); } },
    ...Object.entries(TRIG_ROWS).map(([k, [label, help]]) => ({ ...row(rowOf(D.TRIG, k), k, label, /^rim/.test(k) ? 'Rim' : 'Trigger', 'inputs', at, help ? { help } : {}), ...(/^rim/.test(k) ? { dynamic: (d) => ({ hidden: !type(d)?.[k === 'rimgain' ? 9 : 10] }) } : {}) })),
    { ...row(D.SETUP.tbk[0], 'pedalsens', 'Pedal sensitivity', 'Hi-hat pedal', 'inputs'), help: 'For the pedal at the jack HH CTRL, for all four pads' },
  ];
}

// ---------------------------------------------------------------- a kit chain
export function chainParams() {
  const at = (s) => F.STEP_AT + 2 * s, value = (d, s) => (d[at(s)] ? d[at(s) + 1] : 0), head = [[0, '--']];
  return upTo(F.STEPS).map((s) => ({
    key: `step${s}`, label: `Step ${s + 1}`, group: 'Kit chain', section: 'steps', offset: 0, options: [...head, ...kits()], control: 'list', relayout: true, help: '--: the chain ends here', get: (d) => value(d, s),
    set: (d, v) => { if (v) d.set([1, v], at(s)); else for (let k = s; k < F.STEPS; k++) d.set([0, 0], at(k)); }, dynamic: (d, ctx) => ({ options: [...head, ...kits(ctx)], hidden: s > 0 && !value(d, s - 1) }),
  }));
}

// ---------------------------------------------------------------- the setup
const SETUP_ROWS = { // block.key -> [label, group, section, help]
  'stp.standby': ['Phrase standby', 'Now', 'play', 'What the phrase page is ready for'],
  'seq.tempo': ['Tempo', 'Now', 'play'], 'seq.kittempo': ['Kit tempo', 'Now', 'play', 'On: each kit brings its own tempo'], 'seq.firstloop': ['Click in 1st loop only', 'Phrase recording', 'play'], 'seq.measures': ['Measures', 'Phrase recording', 'play', 'Of a new phrase. FREE: as long as it is recorded'], 'seq.beat': ['Beat', 'Phrase recording', 'play', 'Of a new phrase, in quarter notes'],
  'sys.hitstart': ['Hit pad start', 'Phrase recording', 'play', 'The first hit starts the recording. SENS 3: soft hits do too'], 'seq.clickon': ['Click', 'Click', 'play', 'Of a new phrase'], 'seq.click': ['Sound', 'Click', 'play'], 'seq.clickvolume': ['Volume', 'Click', 'play'], 'seq.clickpan': ['Pan', 'Click', 'play'],
  'sys.ambience': ['Ambience', 'Ambience', 'sound'], 'sys.ambtype': ['Type', 'Ambience', 'sound'], 'sys.ambdepth': ['Depth', 'Ambience', 'sound'], 'sys.eq': ['Equalizer', 'Equalizer', 'sound'], 'sys.low': ['Low', 'Equalizer', 'sound'], 'sys.mid': ['Mid', 'Equalizer', 'sound'], 'sys.high': ['High', 'Equalizer', 'sound'],
  'sys.limiter': ['Limiter', 'Limiter', 'sound'], 'sys.threshold': ['Threshold', 'Limiter', 'sound'], 'srv.gain': ['Output gain', 'Limiter', 'sound', 'Of the whole unit'],
  'sys.channel': ['Global channel', 'MIDI', 'midi', 'For the sounds whose channel is GBL, and for program changes'], 'sys.local': ['Local control', 'MIDI', 'midi', 'Off: the pads do not play the unit\'s own sounds'], 'sys.pcrx': ['Receive program changes', 'MIDI', 'midi', 'They select the kits'], 'sys.pctx': ['Send program changes', 'MIDI', 'midi'], 'sys.ccrx': ['Receive control changes', 'MIDI', 'midi'], 'sys.cctx': ['Send control changes', 'MIDI', 'midi'],
  'sys.thru': ['MIDI IN to OUT', 'MIDI', 'midi'], 'sys.usbthru': ['USB to MIDI OUT', 'MIDI', 'midi'], 'sys.device': ['Device ID', 'MIDI', 'midi'], 'sys.driver': ['USB driver', 'MIDI', 'midi', 'VENDER: Roland\'s own driver. Read at power on'],
  'seq.sync': ['MIDI sync', 'Clock and phrases', 'midi', 'Where the tempo comes from'], 'seq.starttx': ['Send start / stop', 'Clock and phrases', 'midi'], 'seq.startrx': ['Receive start / stop', 'Clock and phrases', 'midi'], 'sys.part1': ['Part 1 channel', 'Clock and phrases', 'midi', 'Of the notes a phrase sends'], 'sys.part2': ['Part 2 channel', 'Clock and phrases', 'midi', 'Of the notes a phrase sends'], 'sys.part3': ['Part 3 channel', 'Clock and phrases', 'midi', 'Of the notes a phrase sends'],
  'srv.mode': ['Control mode', 'Visual control', 'midi', 'How the pads and knobs control a video unit'], 'vlk.channel': ['Channel', 'Visual control', 'midi'], 'vlk.knob1': ['V-LINK knob 1 CC (speed)', 'Visual control', 'midi'], 'vlk.knob2': ['V-LINK knob 2 CC (color)', 'Visual control', 'midi'], 'vlk.knob3': ['V-LINK knob 3 CC (fade)', 'Visual control', 'midi'],
  'srv.knob1': ['MVC knob 1 CC', 'Visual control', 'midi'], 'srv.knob2': ['MVC knob 2 CC', 'Visual control', 'midi'], 'srv.knob3': ['MVC knob 3 CC', 'Visual control', 'midi'], 'pnl.vlinklock': ['V-LINK button lock', 'Visual control', 'midi'],
  'sys.foot1': ['Foot switch 1', 'Foot switches', 'pads'], 'sys.polarity1': ['Polarity 1', 'Foot switches', 'pads'], 'sys.foot2': ['Foot switch 2', 'Foot switches', 'pads'], 'sys.polarity2': ['Polarity 2', 'Foot switches', 'pads'],
  'sys.ext1': ['Ext pad 1', 'External pads as switches', 'pads'], 'sys.ext2': ['Ext pad 2', 'External pads as switches', 'pads'], 'sys.ext3': ['Ext pad 3', 'External pads as switches', 'pads'], 'sys.ext4': ['Ext pad 4', 'External pads as switches', 'pads'],
  'pnl.contrast': ['Contrast', 'Unit', 'unit'], 'pnl.brightness': ['Brightness', 'Unit', 'unit'], 'pnl.illumination': ['Illumination', 'Unit', 'unit', 'How the pads light up'], 'pnl.tempolight': ['Tempo light', 'Unit', 'unit'], 'pnl.extlight': ['Ext pad light', 'Unit', 'unit'], 'pnl.autooff': ['Auto off', 'Unit', 'unit', 'In minutes: turns itself off when nothing is played'], 'sec.protect': ['Write protect', 'Unit', 'unit'],
};
export function setupParams() {
  const { AT } = F, out = [
    choice('kit', 'Kit', 'Now', 'play', () => AT.stp + 1, kits), choice('bank', 'Trigger bank', 'Now', 'play', () => AT.stp + 2, banks), { key: 'chainon', label: 'Kit chain', group: 'Now', section: 'play', offset: AT.stp + 5, ...ON_OFF, help: 'The kit buttons go through the chain. The unit saves this, but a loaded backup does not change it' },
    choice('chain', 'Chain', 'Now', 'play', () => AT.stp + 3, chains), { key: 'chainstep', label: 'Chain step', group: 'Now', section: 'play', offset: AT.stp + 4, options: upTo(F.STEPS).map((s) => [s, String(s + 1)]), control: 'list' },
  ];
  for (const [name, [label, group, section, help]] of Object.entries(SETUP_ROWS)) {
    const [block, key] = name.split('.'), r = rowOf(D.SETUP[block], key), p = row(r, name, label, group, section, () => AT[block], help ? { help } : {});
    out.push(name === 'pnl.autooff' ? { ...p, format: (v) => (v ? `${v} min` : 'Off') } : p);
  }
  for (const i of upTo(F.OWN)) for (const [k, label, help] of [['sensitivity', 'Sensitivity'], ['threshold', 'Threshold', 'Softer hits than this do not sound'], ['curve', 'Curve', 'How the volume follows the force'], ['crosstalk', 'Crosstalk cancel', 'In percent. Against hits on other pads']]) out.push(row(rowOf(D.SETUP.ipd, k), `ipd${i}.${k}`, label, `Pad ${i + 1}`, 'own', () => AT.ipd + 4 * i, help ? { help } : {}));
  for (const i of upTo(12)) for (const [k, label] of [['bank', 'bank'], ['clip', 'clip']]) out.push(row(rowOf(D.SETUP.vlk, k), `${k}${i}`, `${F.PLACES[i]} ${label}`, 'V-LINK clip of each pad', 'midi', () => AT.vlk + i));
  for (const i of upTo(F.FAVORITES)) out.push(choice(`fav${i}`, `Favorite ${i + 1}`, 'Favorite kits', 'play', () => AT.fvk + 2 * i + 1, kits, { get: (d) => (d[AT.fvk + 2 * i] ? d[AT.fvk + 2 * i + 1] : 0), set: (d, v) => { d[AT.fvk + 2 * i] = v ? 1 : 0; if (v) d[AT.fvk + 2 * i + 1] = v; } }, [[0, '--']]));
  return out;
}
