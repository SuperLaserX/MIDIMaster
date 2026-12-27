// Boss VG-800: the parameters of a memory and of the system settings of its two modes (0 guitar, 1 bass), built from boss-vg800-data.js
// (Roland's MIDI implementation, compared with the tables of the OS). An object's data is its SysEx blocks one after the other as they
// travel: one byte for a value up to 127, wider values as nibbles, high first. docs/devices/boss-vg800.md has the source of each fact.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, intToAddr } from '../../core/midi/roland.js';
import { programChoices } from '../generic/program-list.js';
import * as D from './boss-vg800-data.js';
import { rowParam, rowReader } from './boss-gt-fx.js';

export const MODEL = [1, 6, 4], MODES = ['Guitar', 'Bass'], MEMORIES = 150;
/** An address of four 7-bit bytes as a number. */
export const A = (a, b = 0, c = 0, d = 0) => a * 2 ** 21 + b * 2 ** 14 + c * 128 + d;
const range = (n) => Array.from({ length: n }, (_, i) => i), section = (key, label) => ({ key, label });
const CENTRE = 32768, STEP = A(0, 4);
/** Where the settings of a mode are: the system settings, the memory being played, a stored memory. */
export const PLACES = { system: [A(0), A(0, 4)], common: A(0, 8), live: [A(0x10), A(0x10, 4)], user: (m, i) => A(0x30) + (m * MEMORIES + i) * STEP };
export const MEMORY_NUMBERS = range(MEMORIES).map((i) => `${String(Math.floor(i / 3) + 1).padStart(2, '0')}-${(i % 3) + 1}`);

// ------------------------------------------------------------------ layouts and rows
const plainRow = rowReader(D), rowsOf = (block) => D.BLOCKS[block] ?? [];
function lay(parts) {
  let size = 0;
  const l = parts.map(([block, name, address, bytes]) => { const p = { block, name, address, size: bytes, offset: size }; size += bytes; return p; }), names = new Map(l.map((p) => [p.name, p]));
  return { parts: l, size, at: (name) => names.get(name).offset, part: (name) => names.get(name) };
}
/** A parameter's send(): bytes of the object's data at their own address; base: where the object starts in the unit. */
const sender = (L, base) => (at, n) => (_v, ctx, data) => { const p = L.parts.findLast((q) => q.offset <= at); return dt1(MODEL, ctx.deviceId, intToAddr(base + p.address + at - p.offset), Array.from(data.slice(at, at + n))); };
const textCache = new Map();
/** The text of a block's setting in an object's data. */
function textAt(d, part, row) {
  const id = `${row[6]}:${row[2]}`; if (!textCache.has(id)) { const { options, format } = plainRow(row), texts = options && new Map(options); textCache.set(id, (v) => (texts ? texts.get(v) : format?.(v))); }
  return textCache.get(id)(d[part.offset + row[0]]);
}
const only = (...l) => (t) => l.includes(t);

// ------------------------------------------------------------------ what applies to what (parameter guide)
// a rule gets the label of a setting, t(label) = the text of a setting of the same block, and the type of the instrument
const FRETLESS = /^(TONE TYPE|SENS|DEPTH|ATTACK|RESONANCE|DIRECT MIX)$/, isFretless = (type) => /^FRETL/.test(type);
const guitar = (l, _t, type) => !FRETLESS.test(l) || isFretless(type);
const acoustic = (l, _t, type) => ({ BODY: !/^(RESO|BANJO)$/.test(type), RESONANCE: /^(RESO|BANJO)$/.test(type), ATTACK: /^(NYLON|BANJO|SITAR)$/.test(type), SUSTAIN: type === 'RESO' })[l] ?? (!/^(PICKUP SELECT|SENS|COLOR|DECAY|BUZZ)$/.test(l) || type === 'SITAR');
const bassOfGuitar = (l, _t, type) => (FRETLESS.test(l) ? isFretless(type) : !/^(REAR|FRONT) VOLUME$/.test(l) || type === 'JB' || type === 'PJ');
/** Bass mode; the guide's lists leave the PJ out: it shows its two pickups, the volume and the tone. */
const BASS = {
  'MASTER VOLUME': only('VINT JB', 'JB', 'RICK', 'T-BIRD', 'ACTIVE', 'VIOLIN', 'PJ'), VOLUME: only('VINT PB', 'PB', 'M-MAN', 'FRETLESS', 'PJ'), TONE: only('VINT JB', 'JB', 'VINT PB', 'PB', 'T-BIRD', 'FRETLESS', 'PJ'),
  'REAR TONE': only('RICK'), 'PU SELECT': only('RICK'), 'TREBLE ON': only('VIOLIN'), 'RHYTHM/SOLO': only('VIOLIN'), pair: only('M-MAN', 'ACTIVE'),
};
Object.assign(BASS, { 'REAR VOLUME': BASS['MASTER VOLUME'], 'FRONT VOLUME': BASS['MASTER VOLUME'], 'FRONT TONE': BASS['REAR TONE'], 'BASS ON': BASS['TREBLE ON'] });
const bass = (l, _t, type) => (FRETLESS.test(l) ? isFretless(type) : /\(pair \d\)$/.test(l) ? BASS.pair(type) : BASS[l]?.(type) ?? true);
/** The pickups a guitar type has. */
const THREE = ['REAR', 'R+C', 'CENTER', 'C+F', 'FRONT'];
const pickups = (type) => (type === 'LIPS' ? [...THREE, 'ALL'] : /^(CLA-ST|MOD-ST|ST)$/.test(type) ? THREE : isFretless(type) ? ['REAR', 'FRONT'] : ['REAR', 'R+F', 'FRONT']);
const INST = { ElectricGuitar: guitar, ElectricGuitarForBass: guitar, DualGuitarEGuitar: guitar, DualBassEGuitar: guitar, AcousticGuitar: acoustic, DualGuitarAGuitar: acoustic, ElectricBassForGuitar: bassOfGuitar, DualGuitarEBass: bassOfGuitar, ElectricBass: bass, DualBassEBass: bass };
const chorus = (l, t) => (/[12]$|^OUTPUT MODE$/.test(l) ? t('MODE') === 'DUAL' : t('MODE') !== 'DUAL' || /^(ON\/OFF|MODE|DIRECT LEVEL)$/.test(l));
const second = (l) => /^(HR2|PS2):/.test(l), isDualDelay = (x) => x.startsWith('DUAL');
const dualSplit = (l, t) => (l === 'SELECT' || /^(GUITAR|BASS) SELECT$/.test(l) ? t('MODE') === 'SINGLE' : l !== 'A/B BALANCE' || t('MODE') === 'DUAL');
const SHOWN = {
  DualGuitarCommon: dualSplit, DualBassCommon: dualSplit, SynthGr300: (l, t) => !/^(COMP|PITCH|FINE|DUET|SWEEP|VIBRATO)\b/.test(l) || t('MODE') !== 'DIST',
  FxChorus: chorus, Chorus: chorus, Reverb: (l, t) => l !== 'SPRING SENS' || t('TYPE') === 'SPRING', FxReverb: (l, t) => l !== 'SPRING SENS' || t('TYPE') === 'SPRING', Delay: (l, t) => l !== 'TAP TIME' || t('TYPE') === 'PAN',
  FxDelay: (l, t) => {
    const x = t('TYPE'), dual = isDualDelay(x);
    if (/^D[12] /.test(l)) return dual;
    if (l === 'DELAY TIME') return !dual && x !== 'TWIST';
    if (l === 'EFFECT LEVEL') return !dual;
    if (l === 'FEEDBACK' || l === 'HIGH CUT') return !dual && x !== 'WARP' && x !== 'TWIST';
    if (l === 'DIRECT LEVEL') return x !== 'WARP' && x !== 'TWIST';
    if (l === 'TAP TIME') return x === 'PAN';
    if (l.startsWith('MOD ')) return x === 'MOD';
    if (l === 'TRIGGER') return x === 'WARP' || x === 'TWIST';
    if (l === 'MODE' || l === 'RISE TIME') return x === 'TWIST';
    return l === 'FALL TIME' || l === 'FADE TIME' ? x === 'TWIST' && (t('MODE') === 'FADE') === (l === 'FADE TIME') : true;
  },
  FxHarmonist: (l, t) => { const own = /^HR(\d):[A-G][b#]?$/.exec(l); return (!second(l) || t('VOICE') !== '1VOICE') && (!own || t(`HR${own[1]}:HARMONY`) === 'USER'); },
  FxPitchShifter: (l, t) => !second(l) || t('VOICE') !== '1VOICE',
  FxHumanizer: (l, t) => (l === 'SENS' ? t('MODE') === 'PICKING' : !/^(RATE|DEPTH|MANUAL)$/.test(l) || t('MODE') === 'AUTO'),
  FxPan: (l, t) => (l === 'POSITION' ? t('TYPE') === 'MANUAL' : !/^(WAVEFORM|RATE|DEPTH)$/.test(l) || t('TYPE') === 'AUTO'),
  SendReturn: (l, t) => !/(RETURN LEVEL|ADJUST)$/.test(l) || t(l.startsWith('R:') ? 'R:MODE' : 'MODE') !== 'BRANCH',
  Divider: (l, t) => l === 'MODE' || t('MODE') === 'SINGLE',
  PlayOption: (l, t) => l === 'FOOT SW MODE' || (/^BANK /.test(l) ? t('FOOT SW MODE') === 'BANK/NUMBER' : t('FOOT SW MODE') === 'UP/DOWN'),
};
const setting = /^(SENS|DISTANCE|PIEZO)/, isPiezo = (x) => /^PIEZO/.test(x);
SHOWN.GkSettingGuitar = SHOWN.GkSettingBass = (l, t) => { const x = t('GK TYPE'); return l.startsWith('PIEZO') ? isPiezo(x) : l.startsWith('DISTANCE') ? !isPiezo(x) && x !== 'GC-1' : l !== 'GAIN' || !/^GK-?5/.test(x); };
for (const b of ['GuitarToMidiGuitar', 'GuitarToMidiBass']) SHOWN[b] = (l, t) => (/^STR(\d| \w+) (BANK|PC)/.test(l) ? t('MODE') === 'MONO' : /^(BANK|PC)/.test(l) ? t('MODE') === 'POLY' : l !== 'NO DYNA VELO' || t('PLAY FEEL') === 'NO DYNA');
/** The settings that decide what else is shown. */
const DECIDES = /^(TYPE|MODE|R:MODE|VOICE|HR[12]:HARMONY|FOOT SW MODE|GK TYPE|PLAY FEEL)$/;

// ------------------------------------------------------------------ the chain: 26 places
const [ROW2, BALANCER1, ROW3, BALANCER2, DIVIDER, SPLIT, MIXER] = [19, 20, 21, 22, 23, 24, 25], LENGTH = 26, FIRST_CHAIN = [19, 20, 21, 22, 15, 0, 1, 23, 6, 3, 8, 13, 24, 7, 4, 9, 14, 25, 16, 2, 5, 10, 11, 17, 18, 12];
const RETURNS = [17, 18];
/** Whether a chain is one the unit can draw: complete, its rows in order, the divider, split and mixer in one row. linked: SEND/RETURN 2 follows 1. */
export function validChain(c, linked = false) {
  if (c.length !== LENGTH || new Set(c).size !== LENGTH || c.some((x) => x >= LENGTH)) return false;
  const at = (e) => c.indexOf(e), rows = [ROW2, BALANCER1, ROW3, BALANCER2].map(at), [d, s, m] = [DIVIDER, SPLIT, MIXER].map(at);
  return rows.every((x, i) => !i || rows[i - 1] < x) && d < s && s < m && !rows.some((x) => x > d && x < m) && (!linked || at(RETURNS[1]) === at(RETURNS[0]) + 1);
}
const keepLink = (c, linked) => { if (!linked) return c; const l = c.filter((x) => x !== RETURNS[1]); l.splice(l.indexOf(RETURNS[0]) + 1, 0, RETURNS[1]); return l; };
export const CHAIN_NAMES = D.CHAIN.map((n) => ({ 'BALANCER1': 'BALANCER 1', 'BALANCER2': 'BALANCER 2', SPLIT: 'DIVIDER: path B' })[n] ?? n);

// ------------------------------------------------------------------ memory numbers as lists
const ALL = range(MEMORIES), plainMemories = ALL.map((v) => [v, MEMORY_NUMBERS[v]]);
export const objectOf = (m) => (m ? 'bass' : 'guitar');
/** Every memory of a mode with its number and, once read, its name. */
export const memoryChoices = (ctx, m) => (ctx?.names?.[objectOf(m)]?.size ? programChoices(ctx, { object: objectOf(m), values: ALL, label: (v) => MEMORY_NUMBERS[v], slot: (v) => [0, v] }) : plainMemories);
const memoryList = (m) => ({ min: undefined, max: undefined, format: undefined, parse: undefined, control: 'list', generator: false, options: plainMemories, dynamic: (_d, ctx) => ({ options: memoryChoices(ctx, m) }) });
const CHOICE = /(BANK [ML]SB|PC#?|CC\d?#|CC\d CC#|CONTROLLER|PROGRAM)$/;
/** A short range whose texts are mostly names (the tunings). */
const isNames = (p) => p.format && p.max - p.min < 64 && range(p.max - p.min + 1).filter((i) => /^[A-Z]{2}|STEP$/.test(p.format(p.min + i))).length * 2 > p.max - p.min;
const asList = (p) => (p.options || p.max === undefined || p.hidden || !(CHOICE.test(p.label) || isNames(p)) ? p : { ...p, min: undefined, max: undefined, format: undefined, parse: undefined, control: 'list', options: range(p.max - p.min + 1).map((i) => [p.min + i, p.format ? p.format(p.min + i) : String(p.min + i)]) });
export const nameParams = (at, length, sect, first, send, key = 'name') => range(length).map((i) => ({ key: `${key}_${i}`, label: `Name ${i + 1}`, section: sect, group: 'Name', offset: at + i, min: 32, max: 126, default: first.charCodeAt(i) || 32, hidden: true, generator: false, send: send(at + i, 1) }));

const FX_BLOCK = D.LISTS[D.BLOCKS.FxCommon.find((r) => r[5] === 'FX TYPE')[6]].split('|');
/** The FX types in the order of their numbers: name on the unit, full name, part. */
export const FX_TYPES = [['AC RESONANCE', 'FxAcResonance'], ['AUTO WAH', 'FxAutoWah'], ['CHORUS', 'FxChorus'], ['CLASSIC-VIBE', 'FxClassicVibe'], ['COMPRESSOR', 'FxCompressor'], ['DEFRETTER', 'FxDefretter'], ['DEFRETTER BASS', 'FxDefretterBass'], ['DELAY', 'FxDelay'], ['FLANGER', 'FxFlanger'], ['FLANGER BASS', 'FxFlangerBass'], ['FOOT VOLUME', 'FxFootVolume'], ['GRAPHIC EQ', 'FxGraphicEQ'], ['HARMONIST', 'FxHarmonist'], ['HUMANIZER', 'FxHumanizer'], ['ISOLATOR', 'FxIsolator'], ['LIMITER', 'FxLimiter'], ['LO-FI', 'FxLoFi'], ['OCTAVE', 'FxOctave'], ['OCTAVE BASS', 'FxOctaveBass'], ['PAN', 'FxPan'], ['PARAMETRIC EQ', 'FxParametricEQ'], ['PEDAL BEND', 'FxPedalBend'], ['PHASER', 'FxPhaser'], ['PITCH SHIFTER', 'FxPitchShifter'], ['REVERB', 'FxReverb'], ['RING MOD', 'FxRingModulation'], ['ROTARY', 'FxRotary'], ['SITAR SIM', 'FxSitarSim'], ['SLICER', 'FxSlicer'], ['SLOW GEAR', 'FxSlowGear'], ['SLOW GEAR BASS', 'FxSlowGearBass'], ['SOUND HOLD', 'FxSoundHold'], ['TOUCH WAH', 'FxTouchWah'], ['TOUCH WAH BASS', 'FxTouchWahBass'], ['TREMOLO', 'FxTremolo'], ['VIBRATO', 'FxVibrato'], ['WAH', 'FxWah']].map(([name, part], i) => ({ name, part, short: FX_BLOCK[i] }));

const PEDALS = { Down: 'DOWN', Up: 'UP', Ctl1: 'CTL1', Ctl2: 'CTL2', Ctl3: 'CTL3', Ctl4: 'CTL4', Ctl5: 'CTL5', Exp1: 'EXP1', Exp2: 'EXP2', GkSw1: 'GK SW1', GkSw2: 'GK SW2', GkVol: 'GK VOL', CurNum: 'CURRENT NUMBER' };
const NO_MEMORY_STEP = /^(MEMORY [+-]1|LEVEL [+-]\d+)$/, BANK_STEP = /^BANK (UP|DOWN)$/;
/** What a pedal can do: some functions cannot be set for some pedals (parameter guide, FUNCTION). */
const controlOptions = (options, pedal) => options.filter(([, t]) => !(pedal === 'CurNum' && NO_MEMORY_STEP.test(t)) && !(/^(Down|Up|Ctl1|CurNum)$/.test(pedal) && BANK_STEP.test(t)));

/** The parameters, layouts and addresses of one mode; m: 0 guitar, 1 bass. */
export function vg800Params(m) {
  const MEMORY = lay(D.MEMORY_PARTS[m]), SYSTEM = lay(D.SYSTEM_PARTS[m]), sendMemory = sender(MEMORY, PLACES.live[m]), sendSystem = sender(SYSTEM, PLACES.system[m]);
  const rowOf = (L, name, label) => rowsOf(L.part(name).block).find((r) => r[5] === label), textOfSetting = (L, name, label) => { const part = L.part(name), row = rowOf(L, name, label); return (d) => textAt(d, part, row); };
  const instType = textOfSetting(MEMORY, 'InstCommon', 'INST TYPE'), isDual = (d) => /^DUAL/.test(instType(d)), isPlucked = (d) => !/^(VIO|SYNTH|DUAL)/.test(instType(d));

  /** The settings of one part of an object. used(d): it applies at all; type(d): the instrument's type; more(label, row): additions. */
  function part(L, name, { section: sect, group, used = null, type = null, rule = null, card = () => null, more = () => ({}), key = name.replace(/\W/g, '').toLowerCase() }) {
    const p = L.part(name), rows = rowsOf(p.block), send = L === MEMORY ? sendMemory : sendSystem, shown = rule ?? INST[p.block] ?? SHOWN[p.block], byLabel = new Map(rows.map((r) => [r[5], r])), at = p.offset;
    return rows.filter((r) => r[7] !== 'text').map((row) => {
      const l = row[5], extra = more(l, row), fixed = row[7] === 'fixed', vary = !fixed && (used || shown);
      return rowParam(plainRow, row, { at, key, section: sect, group: card(l, row) ?? group, send }, fixed ? {} : {
        ...(DECIDES.test(l) ? { relayout: true } : {}), ...(l === 'BRIGHT' ? { help: 'Works with some amplifier types only' } : {}), ...extra,
        ...(vary ? { dynamic: (d, ctx) => ((used && !used(d)) || (shown && !shown(l, (x) => textAt(d, p, byLabel.get(x)), type?.(d) ?? '', d)) ? { hidden: true } : extra.dynamic?.(d, ctx) ?? {}) } : {}),
      });
    });
  }
  const mem = (name, where) => part(MEMORY, name, where), sys = (name, where) => part(SYSTEM, name, where);

  // ---------------------------------------------------------------- the instrument
  const INST_NAMES = m ? ['E.BASS', 'AC BASS', 'DUAL BASS', 'E.GUITAR', 'VIO BASS', 'SYNTH'] : ['E.GUITAR', 'ACOUSTIC', 'DUAL GTR', 'E.BASS', 'VIO GTR', 'SYNTH'];
  /** Which pickups are in the list: those of the type, and the one that is set. */
  const pickupRule = (name, type) => (l, row) => {
    if (l !== 'PICKUP SELECT' || !/Guitar|EGuitar/.test(MEMORY.part(name).block) || /AGuitar|Acoustic/.test(name)) return {};
    const all = plainRow(row).options, at = MEMORY.part(name).offset + row[0];
    return { dynamic: (d) => { const l2 = pickups(type(d)); return { options: all.filter(([v, t]) => l2.includes(t) || v === d[at]) }; } };
  };
  function instParams() {
    const single = m ? [['ElectricBass', 0], ['AcousticBass', 1], ['ElectricGuitar', 3], ['VioBass', 4]] : [['ElectricGuitar', 0], ['AcousticGuitar', 1], ['ElectricBass', 3], ['VioGuitar', 4]];
    const is = (k) => (d) => instType(d) === INST_NAMES[k], vio = m ? 'VioBass' : 'VioGuitar', dual = m ? 'DualBassCommon' : 'DualGuitarCommon', dualKinds = m ? ['EBass', 'ABass', 'EGuitar'] : ['EGuitar', 'AGuitar', 'EBass'], ends = m ? [11, 12, 15] : [12, 21, 25];
    const pairs = { more: (l) => (/\(pair \d\)$/.test(l) ? { help: 'Roland gives this setting twice and does not say which type uses which' } : {}) };
    const synths = [['SynthCommon', null], [m ? 'SynthAnalogGr' : 'SynthGr300', m ? 'ANALOG GR' : 'GR-300'], ['SynthSolo', 'SOLO'], ['SynthFilterBass', 'FILTER BS'], ['SynthCrystal', 'CRYSTAL'], ['SynthOrgan', 'ORGAN']], synthType = textOfSetting(MEMORY, 'SynthCommon', 'TYPE');
    return [
      ...mem('InstCommon', { section: 'inst', group: 'INST', more: (l) => (l === 'INST TYPE' ? { relayout: true } : {}) }), ...mem('InstMixer', { section: 'inst', group: 'INST' }),
      ...single.flatMap(([name, k]) => { const p = MEMORY.part(name), row = rowsOf(p.block).find((r) => r[5] === 'TYPE'), type = row ? (d) => textAt(d, p, row) : null, pick = type ? pickupRule(name, type) : () => ({}); return mem(name, { section: 'inst', group: INST_NAMES[k], used: is(k), type, more: (l, r) => ({ ...pairs.more(l), ...pick(l, r) }) }); }),
      ...mem(`${vio}Harmo`, { section: 'inst', group: 'HARMO', used: is(4) }), ...mem(`${vio}Filter`, { section: 'inst', group: 'FILTER', used: is(4) }),
      ...mem(dual, { section: 'inst', group: INST_NAMES[2], used: is(2), more: (l) => (/^[AB]:TYPE$/.test(l) ? { relayout: true } : /SELECT$/.test(l) ? { label: 'SELECT' } : {}) }),
      ...[1, 2].flatMap((n) => {
        const side = 'AB'[n - 1], q = MEMORY.part(dual), row = rowsOf(q.block).find((r) => r[5] === `${side}:TYPE`), at = q.offset + row[0], type = (d) => textAt(d, q, row);
        return dualKinds.flatMap((kind, k) => { const name = `${m ? 'DualBass' : 'DualGuitar'}${kind} ${n}`; return mem(name, { section: 'inst', group: `${side}: ${kind.endsWith('Guitar') ? (kind[0] === 'A' ? 'acoustic guitar' : 'electric guitar') : kind[0] === 'A' ? 'acoustic bass' : 'electric bass'}`, used: (d) => is(2)(d) && d[at] < ends[k] && d[at] >= (ends[k - 1] ?? 0), type, more: (l, r) => ({ ...pairs.more(l), ...pickupRule(name, type)(l, r) }) }); });
      }),
      ...synths.flatMap(([name, type]) => mem(name, { section: 'inst', group: type ?? 'SYNTH', used: (d) => is(5)(d) && (!type || synthType(d) === type), more: (l) => (name === 'SynthOrgan' && l.startsWith('FT') ? { label: `${l.slice(3)} ft` } : {}) })),
    ];
  }
  // the second copies (B) work for a DUAL instrument only
  const both = (name, where) => [1, 2].flatMap((n) => mem(`${name} ${n}`, { ...where(n === 1 ? '(A)' : 'B'), ...(n === 2 ? { used: isDual } : {}) }));
  function tuneParams() {
    const alt = both('AltTune', (x) => ({
      section: 'tune', group: `ALT TUNE ${x}`,
      card: (l) => (/^PITCH/.test(l) ? `ALT TUNE ${x}: pitch` : /^FINE/.test(l) ? `ALT TUNE ${x}: fine` : l.startsWith('HR:') ? `HARMONY ${x}: USER scale` : /^DELAY/.test(l) ? `ALT TUNE ${x}: string delay` : /BEND/.test(l) ? `STR BEND ${x}` : null),
      rule: (l, t, _y, d) => (l === 'TYPE' ? t('MODE') === 'ALT TUNE' : /^(PITCH|FINE)/.test(l) ? t('MODE') === 'ALT TUNE' && t('TYPE') === 'USER' : l === 'HARMONY' ? t('MODE') === 'HARMONY' : l.startsWith('HR:') ? t('MODE') === 'HARMONY' && t('HARMONY') === 'USER' : !l.startsWith('DELAY') || isDual(d)),
      more: (l) => (l === 'HARMONY' ? { relayout: true, help: 'The key is on the Memory page' } : /^(PITCH|FINE|DELAY) /.test(l) ? { label: `String ${l.replace(/^\w+ /, '')}` } : /^BEND DEPTH/.test(l) ? { label: `DEPTH ${l.slice(11)}` } : l === 'STR BEND SW' ? { label: 'ON/OFF' } : l === 'SW' ? { label: 'ON/OFF' } : l.startsWith('HR:') ? { label: l.slice(3) } : {}),
    }));
    const twelve = mem('AltTune12Strings', {
      section: 'tune', group: '12STR', card: (l) => { const x = /^(PITCH|FINE|LEVEL|DELAY) /.exec(l); return x && `12STR: ${x[1].toLowerCase()}`; }, used: (d) => isPlucked(d) || isDual(d),
      rule: (l, t, _y, d) => (l === 'A:SW' ? true : l === 'B:SW' ? isDual(d) : isPlucked(d) && (l === 'TYPE' || t('TYPE') === 'USER')), more: (l) => (/SW$/.test(l) ? { label: l === 'A:SW' ? 'ON/OFF (A)' : 'ON/OFF B', help: 'Works while ALT TUNE is on' } : /^(PITCH|FINE|LEVEL|DELAY) /.test(l) ? { label: `String ${l.replace(/^\w+ /, '')}` } : {}),
    });
    return [...alt, ...twelve];
  }
  const stringParams = () => [
    ...both('String', (x) => ({ section: 'string', group: `STRING ${x}`, rule: (l, _t, _y, d) => !l.startsWith('POSITION') || isDual(d), card: (l) => (l.startsWith('POSITION') ? `POSITION LIMIT ${x}` : `STRING ${x}: ${/LEVEL/.test(l) ? 'level' : 'pan'}`), more: (l) => ({ label: l.startsWith('POSITION') ? (l.endsWith('SW') ? 'ON/OFF' : l.slice(15)) : `String ${l.replace(/^STRING \w+ /, '')}` }) })),
    ...both('InstEqualizer', (x) => ({ section: 'string', group: `EQ ${x}` })), ...both('InstNoiseSuppressor', (x) => ({ section: 'string', group: `NS ${x}` })),
  ];

  // ---------------------------------------------------------------- FX slots
  const fxParams = (n) => {
    const key = `fx${n}`, common = MEMORY.part(`FxCommon ${n}`), at = common.offset + 1;
    return [
      ...mem(common.name, { section: key, group: `FX${n}`, key, more: (l) => (l === 'FX TYPE' ? { label: 'TYPE', relayout: true, control: 'list', options: FX_TYPES.map((x, i) => [i, x.name]) } : {}) }),
      ...FX_TYPES.flatMap(({ name, part: b }, t) => mem(`${b} ${n}`, { section: key, group: name, key: `${key}_${b.slice(2).toLowerCase()}`, used: (d) => d[at] === t,
        card: (l) => { const x = /^D([12]) /.exec(l) ?? (b === 'FxChorus' ? /([12])$/.exec(l) : null); return x ? `${name}: ${x[1]}` : b === 'FxHarmonist' && /^HR\d:[A-G][b#]?$/.test(l) ? `${name}: ${l.slice(0, 3)} USER scale` : null; } })),
    ];
  };

  // ---------------------------------------------------------------- the chain
  const CHAIN_AT = MEMORY.at('Chain'), LINK_AT = MEMORY.at('SendReturn') + rowOf(MEMORY, 'SendReturn', 'STEREO LINK')[0], linked = (d) => d[LINK_AT] === 1;
  const usable = (c, link) => (validChain(c, link) ? c : FIRST_CHAIN), chainOf = (d) => [...usable(Array.from(d.slice(CHAIN_AT, CHAIN_AT + LENGTH)), linked(d))];
  const moved = (c, e, to, link) => { const l = c.filter((x) => x !== e); l.splice(to, 0, e); const k = keepLink(l, link); return validChain(k, link) ? k : null; };
  const chainParams = range(LENGTH).map((e) => ({
    key: `chain_${e}`, label: CHAIN_NAMES[e], section: 'chain', group: 'Place', offset: CHAIN_AT + e, min: 0, max: LENGTH - 1, default: FIRST_CHAIN.indexOf(e), control: 'list', relayout: true, generator: false, options: range(LENGTH).map((i) => [i, String(i + 1)]),
    get: (d) => chainOf(d).indexOf(e), set: (d, v) => { const l = moved(chainOf(d), e, v, linked(d)); if (l) d.set(l, CHAIN_AT); }, send: sendMemory(CHAIN_AT, LENGTH),
    dynamic: (d) => {
      if (e === RETURNS[1] && linked(d)) return { hidden: true };
      const c = chainOf(d), now = c.indexOf(e), can = range(LENGTH).filter((i) => i === now || moved(c, e, i, linked(d))?.indexOf(e) === i);
      return { options: can.map((i) => [i, i === now ? String(i + 1) : `${i + 1} (${i < now ? 'before' : 'after'} ${CHAIN_NAMES[c[i]]})`]) };
    },
  }));
  const linkParam = { relayout: true, generator: false, help: 'SEND/RETURN 2 then follows 1 in the chain', get: (d) => d[LINK_AT], set: (d, v) => { const c = chainOf(d); d[LINK_AT] = v; d.set(keepLink(c, v === 1), CHAIN_AT); }, send: (v, ctx, d) => [sendMemory(CHAIN_AT, LENGTH)(v, ctx, d), sendMemory(LINK_AT, 1)(v, ctx, d)] };

  // ---------------------------------------------------------------- what an assignment can change
  const plain = (lo, hi) => [0, 1, lo, hi, lo, '', null, ''], ON_OFF = [0, 1, 0, 1, 0, '', D.LISTS.indexOf('OFF|ON'), ''], TARGETS = new Map();
  for (const [category, first, items] of D.TARGETS[m]) items.split('|').forEach((x, i) => {
    const k = x.lastIndexOf('~'), label = k < 0 ? x : x.slice(0, k), dot = x.lastIndexOf('.'), name = k < 0 ? null : x.slice(k + 1, dot), row = name ? rowsOf(MEMORY.part(name).block).find((r) => r[0] === Number(x.slice(dot + 1))) : label === 'MIDI CC#' ? plain(0, 127) : ON_OFF;
    TARGETS.set(first + i, { category, label, part: name, row });
  });
  const ranges = new Map();
  /** Lowest and highest TARGET MIN / MAX: the target's own values around 32768, a signed one with its sign. */
  function targetRange(t) {
    if (!ranges.has(t)) {
      const { row } = TARGETS.get(t) ?? { row: ON_OFF }, v = plainRow(row), f = typeof row[6] === 'string' ? D.FMTS[row[6].slice(1)] : null, move = CENTRE + (f && f[1] === 1 && f[0] < 0 ? f[0] : 0);
      ranges.set(t, { min: v.min + move, max: v.max + move, options: v.options?.map(([x, n]) => [x + move, n]), format: v.options ? undefined : (x) => (v.format ? v.format(x - move) : String(x - move)), parse: v.options ? undefined : (s) => { const x = v.parse ? v.parse(s) : parseInt(s, 10); return Number.isFinite(x) ? x + move : undefined; } });
    }
    return ranges.get(t);
  }
  const CATEGORIES = (() => { const c = new Map(); for (const [t, x] of TARGETS) { if (!c.has(x.category)) c.set(x.category, []); c.get(x.category).push([t, x.label]); } return [...c]; })();
  const allTargets = [...TARGETS].map(([t, x]) => [t, `${x.category}: ${x.label}`]), numberOf = (l) => [...TARGETS].find(([, x]) => x.label === l)[0], CC = numberOf('MIDI CC#'), PC = numberOf('MIDI PC#'), TAP = numberOf('BPM TAP');
  const ASSIGN = { SW: 'ON/OFF', 'TARGET MIN': 'MIN', 'TARGET MAX': 'MAX', 'ACTIVE LOW': 'ACTIVE FROM', 'ACTIVE HIGH': 'ACTIVE TO', 'WAVE PEDAL FORM': 'WAVE SHAPE', 'WAVE PEDAL RATE': 'WAVE RATE', 'MIDI CH': 'MIDI CHANNEL', 'MIDI CC#': 'CONTROLLER', 'MIDI PC#': 'PROGRAM', 'MIDI PC# BANK MSB': 'BANK MSB', 'MIDI PC# BANK LSB': 'BANK LSB' };
  function assignParams(n) {
    const p = MEMORY.part(`Assign ${n}`), at = p.offset, key = `assign${n}`, whole = sendMemory(at, p.size), sourceRow = rowsOf(p.block).find((r) => r[5] === 'SOURCE');
    const Q = Object.fromEntries(rowsOf(p.block).map((row) => [row[5], rowParam(plainRow, row, { at, key, section: n < 9 ? 'assign1' : 'assign2', group: `Assign ${n}`, send: () => whole }, { ...(ASSIGN[row[5]] ? { label: ASSIGN[row[5]] } : {}) })]));
    const get = (d, f) => readParam(d, Q[f]), is = (d, ...l) => l.includes(get(d, 'TARGET')), source = (d) => textAt(d, p, sourceRow);
    const catOf = (d) => Math.max(0, CATEGORIES.findIndex(([c]) => c === TARGETS.get(get(d, 'TARGET'))?.category));
    const setTarget = (d, t) => { writeParam(d, Q.TARGET, t); const r = targetRange(t); writeParam(d, Q['TARGET MIN'], r.min); writeParam(d, Q['TARGET MAX'], r.max); };
    const limits = (d) => { if (is(d, TAP, PC)) return { hidden: true }; const r = targetRange(get(d, 'TARGET')); return { min: r.min, max: r.max, options: r.options, format: r.format, parse: r.parse }; };
    const steady = (d) => is(d, TAP, PC) || /^(EXP\d|GK VOL|CC#\d+)$/.test(source(d)), wave = (d) => source(d) !== 'WAVE PDL';
    const hide = { MODE: (d) => is(d, TAP, PC), 'RISE TIME': steady, 'FALL TIME': steady, 'WAVE PEDAL FORM': wave, 'WAVE PEDAL RATE': wave, 'MIDI CH': (d) => !is(d, CC, PC), 'MIDI CC#': (d) => !is(d, CC), 'MIDI PC#': (d) => !is(d, PC), 'MIDI PC# BANK MSB': (d) => !is(d, PC), 'MIDI PC# BANK LSB': (d) => !is(d, PC) };
    const keep = { // the lower limit stays below the upper one
      'ACTIVE LOW': (d, v) => { writeParam(d, Q['ACTIVE LOW'], v); if (get(d, 'ACTIVE HIGH') <= v) writeParam(d, Q['ACTIVE HIGH'], v + 1); }, 'ACTIVE HIGH': (d, v) => { writeParam(d, Q['ACTIVE HIGH'], v); if (get(d, 'ACTIVE LOW') >= v) writeParam(d, Q['ACTIVE LOW'], v - 1); },
    };
    return Object.entries(Q).flatMap(([f, q]) => {
      if (f === 'TARGET') return [
        { ...q, key: `${key}c`, label: 'TARGET GROUP', min: undefined, max: undefined, options: CATEGORIES.map(([c], i) => [i, c]), default: undefined, get: catOf, set: (d, v) => { if (catOf(d) !== v) setTarget(d, CATEGORIES[v][1][0][0]); }, relayout: true, generator: false },
        { ...q, min: undefined, max: undefined, options: allTargets, get: (d) => get(d, 'TARGET'), set: setTarget, relayout: true, control: 'list', generator: false, dynamic: (d) => ({ options: CATEGORIES[catOf(d)][1] }) },
      ];
      if (f === 'TARGET MIN' || f === 'TARGET MAX') return [{ ...q, generator: false, dynamic: limits }];
      return [{ ...q, ...(f === 'MIDI CC#' ? { control: 'list', options: range(128).map((i) => [i, `CC#${i}`]) } : {}), ...(f === 'SOURCE' ? { relayout: true } : {}), ...(keep[f] ? { get: (d) => get(d, f), set: keep[f], relayout: true } : {}), ...(hide[f] ? { dynamic: (d) => (hide[f](d) ? { hidden: true } : {}) } : {}) }];
    });
  }

  // ---------------------------------------------------------------- pedals: the same blocks in a memory and in the system settings
  const controls = (L) => Object.entries(PEDALS).flatMap(([p, name]) => part(L, `Control${p}`, { section: 'pedals', group: /^(Exp|GkVol)/.test(p) ? 'Expression pedals and GK volume' : 'Pedals and switches',
    more: (l, row) => (l === 'CTL MODE' ? { label: `${name} mode` } : { label: name, control: 'list', options: controlOptions(plainRow(row).options, p), dynamic: (d) => { const o = controlOptions(plainRow(row).options, p), v = d[L.at(`Control${p}`) + row[0]]; return o.some(([x]) => x === v) ? {} : { options: plainRow(row).options.filter(([x]) => x === v || o.some(([y]) => y === x)) }; } }) }));

  // ---------------------------------------------------------------- a memory
  const toMidi = `${MODES[m].toUpperCase()} TO MIDI`, own = (name, sect, group) => mem(name, { section: sect, group, ...(name === 'Chorus' ? { card: (l) => { const x = /([12])$/.exec(l); return x && `CHORUS: ${x[1]}`; } } : {}) });
  const MEMORY_PARAMS = [
    ...nameParams(MEMORY.at('Master'), 16, 'main', 'INIT MEMORY', sendMemory), ...mem('Master', { section: 'main', group: 'MASTER', card: (l) => (/^(GK|OUTPUT)/.test(l) ? 'GK and output' : null), more: (l) => (l === 'LEVEL' ? { label: 'MEMORY LEVEL' } : l === 'KEY' ? { help: 'The key of HARMONY and of the HARMONIST' } : {}) }), ...own('NormalInput', 'main', 'NORMAL INPUT'),
    ...instParams(), ...tuneParams(), ...stringParams(), ...chainParams,
    ...own('Divider', 'chain', 'DIVIDER'), ...['Mixer', 'Balancer 1', 'Balancer 2'].flatMap((n) => mem(n, { section: 'chain', group: n.toUpperCase(), ...(n === 'Mixer' ? { rule: (l, _t, _y, d) => l !== 'A/B BALANCE' || textAt(d, MEMORY.part('Divider'), rowOf(MEMORY, 'Divider', 'MODE')) === 'DUAL' } : {}) })),
    ...mem('SendReturn', { section: 'chain', group: 'SEND/RETURN 1', card: (l) => (l.startsWith('R:') ? 'SEND/RETURN 2' : null), more: (l) => (l === 'STEREO LINK' ? linkParam : l.startsWith('R:') ? { label: l.slice(2) } : {}) }),
    ...own('Compressor', 'drive', 'COMPRESSOR'), ...own('Distortion', 'drive', 'DISTORTION'), ...[1, 2].flatMap((n) => own(`Amplifier ${n}`, 'amp', `AMPLIFIER ${n}`)), ...[1, 2].flatMap((n) => own(`Equalizer ${n}`, 'eq', `EQUALIZER ${n}`)), ...[1, 2].flatMap((n) => own(`NoiseSuppressor ${n}`, 'eq', `NOISE SUPPRESSOR ${n}`)),
    ...[1, 2].flatMap((n) => own(`Delay ${n}`, 'delay', `DELAY ${n}`)), ...own('Chorus', 'space', 'CHORUS'), ...own('Reverb', 'space', 'REVERB'), ...[1, 2, 3].flatMap(fxParams),
    ...[1, 2].flatMap((n) => own(`FootVolume ${n}`, 'pedals', `FOOT VOLUME ${n}`)), ...controls(MEMORY), ...mem('LedColor', { section: 'pedals', group: 'LED COLOR' }),
    ...range(16).flatMap((i) => assignParams(i + 1)), ...mem('AssignInputSens', { section: 'assign2', group: 'INPUT SENS' }),
    ...[1, 2, 3, 4].flatMap((n) => mem(`MemoryMidi ${n}`, { section: 'midi', group: `MEMORY MIDI ${n}` })),
    ...mem('GuitarToMidi', { section: 'midi', group: toMidi, card: (l) => (l.startsWith('STRING MUTE') ? 'STRING MUTE' : /^(CC\d|POS)/.test(l) ? `${toMidi}: controllers, position` : /BANK|PC$/.test(l) ? `${toMidi}: programs` : null), more: (l) => (l === 'MODE' ? { relayout: true } : l.startsWith('STRING MUTE') ? { label: `String ${l.slice(12)}` } : {}) }),
  ].map(asList);
  const MEMORY_SECTIONS = [section('main', 'Memory'), section('inst', 'INST'), section('tune', 'Tuning'), section('string', 'Strings / EQ / NS'), section('chain', 'Chain'), section('drive', 'Comp / Distortion'), section('amp', 'Amps'), section('eq', 'Equalizers / NS'), section('delay', 'Delays'), section('space', 'Chorus / Reverb'), ...[1, 2, 3].map((n) => section(`fx${n}`, `FX${n}`)), section('pedals', 'Pedals'), section('assign1', 'Assign 1-8'), section('assign2', 'Assign 9-16'), section('midi', 'MIDI')];

  // ---------------------------------------------------------------- system settings of the mode
  const KNOBS = D.KNOBS[m].flatMap(([c, first, l]) => l.split('|').map((n, i) => [first + i, `${c}: ${n}`])), GK_SETS = 10, setAt = (n) => SYSTEM.at(`GkSetting ${n}`), PC_AT = SYSTEM.at('PcMap');
  const pairs = (name, label) => { const p = SYSTEM.part(name), rows = rowsOf(p.block), lo = rows.find((r) => r[5] === `${label} MIN`), hi = rows.find((r) => r[5] === `${label} MAX`), at = p.offset + lo[0]; return sendSystem(at, hi[0] + hi[1] - lo[0]); };
  function systemParams() {
    const optionPairs = { MEMORY: pairs('PlayOption', 'MEMORY EXTENT'), BANK: pairs('PlayOption', 'BANK EXTENT') };
    return [
      ...sys('Setup', { section: 'panel', group: 'Unit', more: (l) => (l === 'MEMORY NUMBER' ? { ...memoryList(m), label: 'MEMORY', readOnly: true, help: 'Select memories on the page of the memories' } : l === 'TOP PAGE MODE' ? { hidden: true, generator: false } : l === 'RETURN' ? { label: 'RETURN GROUND', help: 'LIFT disconnects the ground of the RETURN jack' } : { label: 'GK SET', dynamic: (d) => ({ options: range(GK_SETS).map((i) => { const n = String.fromCharCode(...d.slice(setAt(i + 1), setAt(i + 1) + 8)).trim(); return [i, `SET${i + 1}${n ? `: ${n}` : ''}`]; }) }), relayout: true, help: 'Used by the memories whose GK SET is SYSTEM' }) }),
      ...sys('Tuner', { section: 'panel', group: 'Tuner' }), ...sys('KnobSetting', { section: 'panel', group: 'Knobs on the play screen', more: (l) => (l === 'KNOB LOCK' ? {} : { control: 'list', generator: false, min: undefined, max: undefined, options: KNOBS }) }),
      ...sys('PlayOption', { section: 'panel', group: 'Play option', more: (l) => (l.startsWith('MEMORY') ? { ...memoryList(m), send: optionPairs.MEMORY } : /^BANK EXTENT/.test(l) ? { control: 'list', min: undefined, max: undefined, format: undefined, parse: undefined, options: range(50).map((i) => [i, String(i + 1).padStart(2, '0')]), send: optionPairs.BANK } : {}) }),
      ...range(GK_SETS).flatMap((i) => [...nameParams(setAt(i + 1), 8, 'gk', '', sendSystem, `gk${i + 1}n`), ...sys(`GkSetting ${i + 1}`, { section: 'gk', group: `SET${i + 1}`, card: (l) => (setting.test(l) && !l.startsWith('PIEZO') ? `SET${i + 1}: strings` : null) })]),
      ...sys('OutputSelect', { section: 'out', group: 'Output' }), ...sys('Total', { section: 'out', group: 'Output' }), ...sys('GlobalEQCommon', { section: 'out', group: 'Global EQ' }), ...[1, 2, 3].flatMap((n) => sys(`GlobalEQ ${n}`, { section: 'out', group: `Global EQ ${n}` })), ...sys('UsbAudio', { section: 'out', group: 'USB audio' }), ...sys('GkAudio', { section: 'out', group: 'GK audio' }),
      ...controls(SYSTEM), ...sys('Preference', { section: 'pedals', group: 'Set by', more: (l) => ({ label: l.replace(' PREFERENCE', '').replace('CUR NUM', 'CURRENT NUMBER') }) }), ...sys('AssignHold', { section: 'pedals', group: 'Assign hold', more: (l) => ({ label: l.replace(' HOLD', '') }) }),
      ...sys('Midi', { section: 'midi', group: 'MIDI', card: (l) => (/ CC#$/.test(l) ? 'Controllers sent' : null), more: (l) => (/ CC#$/.test(l) ? { label: l.replace(' CC#', ''), control: 'list' } : {}) }), ...sys('GuitarToMidi', { section: 'midi', group: toMidi }),
      ...range(256).map((i) => ({ key: `map_${i}`, label: `Program ${(i & 127) + 1}`, section: `map${(i >> 7) + 1}`, group: `Programs ${((i & 127) >> 5) * 32 + 1}-${((i & 127) >> 5) * 32 + 32}`, offset: PC_AT + 2 * i, nibbles: 2, default: i % MEMORIES, ...memoryList(m), send: sendSystem(PC_AT + 2 * i, 2) })),
    ].map(asList);
  }
  const SYSTEM_PARAMS = systemParams();
  const SYSTEM_SECTIONS = [section('panel', 'Panel'), section('gk', 'GK settings'), section('out', 'Outputs / USB'), section('pedals', 'Pedals'), section('midi', 'MIDI'), section('map1', 'Program map bank 1'), section('map2', 'Program map bank 2')];

  // ---------------------------------------------------------------- first bytes
  function firsts(L) { const d = new Uint8Array(L.size); for (const p of L.parts) for (const r of rowsOf(p.block)) writeParam(d, { offset: p.offset + r[0], nibbles: r[1] > 1 ? r[1] : undefined, size: 1 }, r[4]); return d; }
  const blank = () => { const d = firsts(MEMORY); d.set(FIRST_CHAIN, CHAIN_AT); d.set([...'INIT MEMORY'.padEnd(16)].map((c) => c.charCodeAt(0)), MEMORY.at('Master')); return d; };
  const blankSystem = () => { const d = firsts(SYSTEM); for (const p of SYSTEM_PARAMS) if (p.key.startsWith('map_')) writeParam(d, p, p.default); return d; };
  const byKey = new Map(MEMORY_PARAMS.map((p) => [p.key, p]));
  /** 'Delay 1:FEEDBACK' -> a setting by its part and its label in the document. */
  const setOf = (name, label) => { const p = MEMORY.part(name), row = rowsOf(p.block).find((r) => r[5] === label); return { offset: p.offset + row[0], row, ...plainRow(row) }; };
  return { m, MEMORY, SYSTEM, MEMORY_PARAMS, MEMORY_SECTIONS, SYSTEM_PARAMS, SYSTEM_SECTIONS, TARGETS, KNOBS, targetRange, byKey, blank, blankSystem, chainOf, linked, moved, CHAIN_AT, LINK_AT, instType, setOf, INST_NAMES, NAME_AT: MEMORY.at('Master'), setAt, GK_SETS, textAt };
}

// ------------------------------------------------------------------ settings of the whole unit
export const UNIT_SIZE = 3;
export const UNIT_PARAMS = rowsOf('SystemCommon').map((row) => rowParam(plainRow, row, { at: 0, key: 'unit', group: 'Unit', send: (at, n) => (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(PLACES.common + at), Array.from(d.slice(at, at + n))) }, row[5] === 'MODE SELECT' ? { label: 'MODE', readOnly: true, generator: false, help: 'Change it on the unit: MENU > MODE SETTING, then switch the unit off and on' } : {}));
export const blankUnit = () => Uint8Array.from(rowsOf('SystemCommon').map((r) => r[4]));
