// The bytes of the Dynacord ADS and ADS-K (software 2.00) and their translator. Every range and text is what their own operating
// systems draw for the value (tools/dynacord/check_ads.mjs); docs/devices/dynacord-ads.md. What the ADD-two has too: dynacord-common.js.
import {
  COMMON_MODEL, emptyReport, tidy, CMD as SAME, NAME, MIXES, upTo, two, list, OFF_ON, plain, around, amount, note, noteText, THRESHOLD, MIDI_IN, layer, envelope, lfo, levelSettings, pitchSettings, keySettings, tracking, keyBy, modulation, names, kindOf, KINDS,
  protocol, mixModel, levels, kitNotes, pickNotes, cleanName, kept, keptMix, pair,
} from './dynacord-common.js';
export { NAME, upTo, two, noteText, TARGETS, MIXES, STEPS, SAMPLES, sampleText, CHARS, CHAIN, CHAIN_PARAMS, CHAIN_SECTIONS, initChain, SAMPLE, sampleNumber, sampleName, sampleLength, RATES, SAMPLE_PARAMS, initSample } from './dynacord-common.js';

// ------------------------------------------------------------------ messages: F0 30 02 <SysEx channel> <command> ... F7, both models
export const CMD = SAME;
// The key of sample group 20: below 127 with keys left over, the unit runs past its groups and stops at the next note until it is switched off. Its
// display shows 128 for that group whatever is stored, so 80h is what is sent and kept.
const LAST_KEY = 0x120;
const X = protocol({ type: 2, last: 0x1a, channels: 8, size: 384, at: pair, safe: (v, o) => (o === LAST_KEY && v < 127 ? 0x80 : v) });
export const {
  CHANNELS, CHANNEL, MIX, message, isOwn, writeMsg, applyMsg, askMixMsg, nameMsg, storeDrumMsg, storeMixMsg, channelBytes, inUse, mixMsgs, storeMsgs, mixPart, mixesIn, safeWrite, chainMsg, chainOf, askSampleMsg, sampleMsg, sampleOf, countOf, drumsOf,
} = X;
export const FAMILY = 'dynacord-ads', IDS = ['dynacord-ads', 'dynacord-ads-k'];

const SOURCES = ['NOTE NUMBER', 'VELOCITY', 'RELEASE VELOCITY', 'PRESSURE', 'MODULATION WHEEL', 'PITCH BEND WHEEL', 'SUSTAIN PEDAL', 'ENVELOPE 1', 'ENVELOPE 2', 'ENVELOPE 3', 'LFO 1', 'LFO 2', 'RAMP GENERATOR', 'TRACK GENERATOR', 'RANDOM GENERATOR', 'TRIG RATE FOLLOW', 'MIDI CONTROL A', 'MIDI CONTROL B', 'MIDI CONTROL C'];

// ------------------------------------------------------------------ a channel: the mix's part (0A-15, 17F), then the sound (16-17E)
export const G = {
  level: 'Level and sends', pitch: 'Pitch', trig: 'Keys and MIDI', zone: (z) => `Sample group ${z}`, env: (n) => `Envelope ${n}`,
  lfo: (n) => `LFO ${n}`, ramp: 'Ramp generator', track: 'Tracking generator', by: 'Fixed modulation', mod: 'Modulation',
};
/** The amounts that need no source chosen: [offset, key, label, the unit's words]. (145 is on no page: left as it is.) */
export const FIXED = [
  [0x140, 'selVel', 'Sample select by velocity', 'SAMPLE SELECT|BY VELOCITY'], [0x141, 'startVel', 'Sample start by velocity', 'SAMPLE START|BY VELOCITY'],
  [0x142, 'pitchEnv', 'Pitch by envelope 1', 'PITCH BY|ENVELOPE 1'], [0x143, 'pitchLfo', 'Pitch by LFO 1', 'PITCH BY|LFO 1'], [0x144, 'volVel', 'Volume by velocity', 'VOLUME BY|VELOCITY'],
  [0x146, 'panPress', 'Panning by pressure', 'PANNING BY|PRESSURE'], [0x147, 'panEnv', 'Panning by envelope 2', 'PANNING BY|ENVELOPE 2'], [0x148, 'panLfo', 'Panning by LFO 2', 'PANNING BY|LFO 2'],
  [0x149, 's1Vel', 'Send 1 by velocity', 'SEND 1 BY|VELOCITY'], [0x14a, 's1Press', 'Send 1 by pressure', 'SEND 1 BY|PRESSURE'], [0x14b, 's2Vel', 'Send 2 by velocity', 'SEND 2 BY|VELOCITY'], [0x14c, 's2Press', 'Send 2 by pressure', 'SEND 2 BY|PRESSURE'],
  [0x14d, 'e1Ped', 'Envelope 1 release by sustain pedal', 'ENV1 RELEASE|BY SUST PED'], [0x14e, 'e2Ped', 'Envelope 2 release by sustain pedal', 'ENV2 RELEASE|BY SUST PED'], [0x14f, 'e3Ped', 'Envelope 3 release by sustain pedal', 'ENV3 RELEASE|BY SUST PED'],
  [0x150, 'e3Vel', 'Envelope 3 attack by velocity', 'ENV3 ATTACK|BY VELOCITY'], [0x151, 'l1Press', 'LFO 1 speed by pressure', 'LFO1 SPEED|BY PRESSURE'],
  [0x152, 'l1Wheel', 'LFO 1 amplitude by mod wheel', 'LFO1 AMPLITUDE|BY MOD WHEEL'], [0x153, 'l1Amp', 'LFO 1 amplitude by pressure', 'LFO1 AMPLITUDE|BY PRESSURE'], [0x154, 'l1Ramp', 'LFO 1 amplitude by ramp', 'LFO1 AMPLITUDE|BY RAMP GEN'],
  [0x155, 'l2Ramp', 'LFO 2 amplitude by ramp', 'LFO2 AMPLITUDE|BY RAMP GEN'],
];

// Sample groups: 20 of 14 bytes, in the order of the keys. A group holds its highest key (80h: all the keys left; the unit fills unused groups so) and plays from the key after the
// group before it; the unit goes up one group for each key, so the keys must rise.
export const ZONES = 20, ZONE = 14, UNUSED = 128;
export const FROM = 0x16, WIDE = true; // (the first byte of a stored sound; offsets in messages take two bytes)
const ZONES_AT = FROM, WORDS = ['soft', 'medium', 'loud'];
const EMPTY_ZONE = [0x80, 0, 0xc8, 0, 0, 0, 0xc8, 0, 0, 0, 0xc8, 0, 0, 0]; // (as the unit fills one)
const zoneAt = (c, z) => NAME + CHANNEL * c + ZONES_AT + ZONE * (z - 1);
/** The highest key of group z (1-20) of a channel; group 20 has all the keys left. */
export const highOf = (d, c, z) => (z === ZONES ? 127 : d[zoneAt(c, z)]);
export const lowOf = (d, c, z) => (z === 1 ? 0 : Math.min(UNUSED, highOf(d, c, z - 1) + 1));
/** A group with keys left for it: the first, and each one after a group that ends below 127. */
export const zoneShown = (d, c, z) => z === 1 || highOf(d, c, z - 1) < 127;
const keyOrNone = (v) => (v > 127 ? 'to the top' : noteText(v));
const zone = (z) => { const g = G.zone(z), at = ZONES_AT + ZONE * (z - 1), k = `z${z}`, x = { zone: z }; return [
  [at, `${k}low`, g, 'Low key', 'SAMPLE LIMIT', { min: 0, max: 128, control: 'number', readOnly: true, format: keyOrNone, help: 'The key after the group before' }],
  [at, `${k}high`, g, 'High key', 'SAMPLE LIMIT', { min: 0, max: 128, control: 'number', relayout: true, format: keyOrNone, help: '128: all the keys left' }],
  ...WORDS.flatMap((w, i) => [...layer(g, w, at + 2 + 4 * i, k), ...(i ? [[at + 1, `${k}${w}From`, g, 'Threshold', `${w.toUpperCase()} SAMPLE|THRESHOLD`, { shift: i === 1 ? 4 : 0, bits: 4, ...THRESHOLD, help: 'Harder hits play this sample' }]] : [])]),
]; };
/** A group's settings: hidden while the group has no keys; its keys lie between its neighbours'. */
function view(p) {
  const m = /^c\d+\.z(\d+)(low|high)?/.exec(p.key);
  if (!m) return p;
  const z = Number(m[1]), c = p.part, inner = p.dynamic;
  const range = (d) => { const next = z < ZONES - 1 ? highOf(d, c, z + 1) : UNUSED, max = next > 127 ? UNUSED : Math.max(0, next - 1); return { min: Math.min(127, lowOf(d, c, z), max), max }; };
  return { ...p, ...(m[2] === 'low' ? { get: (d) => lowOf(d, c, z), set: () => {} } : m[2] && z === ZONES ? { readOnly: true, help: 'The last group plays all the keys left', get: () => 127, set: () => {} } : {}), dynamic: (d, ctx) => ({ ...inner?.(d, ctx), ...(m[2] === 'high' && z < ZONES ? range(d) : {}), ...(zoneShown(d, c, z) ? {} : { hidden: true }) }) };
}
const MIX_SETTINGS = [...levelSettings(G.level), ...pitchSettings(G.pitch), ...keySettings(G.trig)];
/** Which of these play and send a channel: ADS-K only. The ADS shows none of them, and heeds only the first, for its test switch. */
const SWITCHES = [['keyboard', 'Keyboard', 'KEYBOARD', 3, 'Played from its own keyboard'], ['midiIn', 'MIDI in', 'MIDI IN', 2, 'Played over MIDI'], ['midiOut', 'MIDI out', 'MIDI OUT', 1, 'Its keyboard sends notes on the MIDI channel'], ['ctrlOut', 'MIDI controls out', 'MIDI CNTRLS OUT', 0, 'Its controls are sent on the MIDI channel']]
  .map(([k, label, unit, shift, help]) => [0x17f, k, G.trig, label, unit, { shift, bits: 1, ...OFF_ON, help }]);
const soundSettings = (sources) => [
  ...upTo(ZONES).flatMap((i) => zone(i + 1)),
  ...[1, 2, 3].flatMap((n) => envelope(n, G.env(n), 0x12e + 6 * (n - 1), 0x156 + n - 1, n !== 2)), ...[1, 2].flatMap((n) => lfo(n, G.lfo(n), 0x15d + n, 0x158 + 2 * n)), [0x159, 'ramp', G.ramp, 'Speed', 'RAMP GENERATOR|SPEED', plain(50, { bits: 7 })],
  ...tracking(G.track, 0x161, sources), ...keyBy(G.by, 0x160), ...FIXED.map(([at, k, label, unit]) => [at, k, G.by, label, unit, amount()]), ...modulation(G.mod, 0x167, sources),
];

// ------------------------------------------------------------------ settings: one message of 29 bytes
export const GLOBAL = 29, SET = { basic: 13, programChange: 14 };
const chan16 = list(upTo(16).map((n) => two(n + 1)));
const globals = (last) => {
  const g = (k, offset, group, label, unit, rest) => ({ key: k, offset, group, label, unitName: unit, ...rest });
  const control = (i, name, unit) => g(`ctrl${'ABCD'[i]}`, 16 + i, 'Controllers', name, unit, plain(121, { control: 'cc', help: `${last && i === 3 ? 'MOD PEDAL' : `MIDI CONTROL ${'ABCD'[i]}`} of the modulation sources` }));
  return [
    g('octave', 10, 'Tuning', 'Octave transpose', 'OCTAVE TRANSPOSE', around(4, 7, { format: (v) => (v < 0 ? String(v) : `+${v}`) })), g('semitone', 11, 'Tuning', 'Semitone transpose', 'SEMITONE TRANS', around(12, 24)), g('fine', 12, 'Tuning', 'Fine tune', 'FINE TUNE', around(63, 127)),
    g('basic', SET.basic, 'MIDI', 'Basic channel', 'MIDI BASIC|CHANNEL', { ...chan16, help: 'Where program changes are taken' }), g('programChange', SET.programChange, 'MIDI', 'Program change', 'MIDI PROGRAM|CHANGE', OFF_ON), g('echo', 15, 'MIDI', 'Input echo to output', 'MIDI INPUT ECHO', OFF_ON),
    ...upTo(4).map((i) => (last && i === 3 ? control(i, 'Mod pedal', last) : control(i, `Controller ${'ABCD'[i]}`, `CONTROLLER ${'ABCD'[i]}`))),
    g('defaults', 20, 'Default MIDI channels', 'Default channels', 'DEFAULT MIDI|CHANNELS', OFF_ON), ...upTo(8).map((n) => g(`def${n + 1}`, 21 + n, 'Default MIDI channels', `Mix channel ${n + 1}`, 'DEFAULT MIDI FOR', MIDI_IN)),
  ];
};
export const GLOBAL_LAYOUT = ['Tuning', 'MIDI', 'Controllers', 'Default MIDI channels'].map((group) => ({ group }));
export const setName = names(0);
export const setupMsg = (d) => message(CMD.setup, d), setupOf = X.block(CMD.setup, GLOBAL);
export const PARTS = [{ ask: CMD.askSetup, of: setupOf, msg: setupMsg, from: 0 }], globalOf = (msgs) => msgs.map(setupOf).findLast(Boolean) ?? null;
export function initGlobal() {
  const d = new Uint8Array(GLOBAL);
  setName.set(d, 'NEW SET'); d.set([4, 12, 63, 0, 1, 0, 1, 7, 4, 11], 10);
  return d;
}

const PLAIN = {
  volume: 40, high: 127, overlap: 63, post1: 1, post2: 1, aux2: 1, keyboard: 1, midiIn: 1, midiOut: 1, ctrlOut: 1, l1Level: 50, l2Level: 50, selVel: 99, volVel: 50, keyPitch: 1, wheel: 2, l1Speed: 30, l2Speed: 30,
  ...Object.fromEntries([1, 2, 3].flatMap((n) => [[`e${n}Sustain`, 99], [`e${n}Slope`, 99], [`e${n}Level`, 99], [`e${n}Release`, 10]])), ...Object.fromEntries(upTo(5).map((i) => [`track${i + 1}`, 15 * i])),
};
/** A group: its highest key and one sample for all strengths of a hit. */
const zoneBytes = (high, sample, ref = 60, volume = 50) => [high, 0xff, (volume << 2) | (sample >> 8), sample & 255, 0, ref, volume << 2, 0, 0, ref, volume << 2, 0, 0, ref];

/** All that depends on the model: k, the ADS-K. */
export function make(k) {
  const sources = [...SOURCES, k ? 'MOD PEDAL' : 'MIDI CONTROL D'], mixCards = k ? [...MIX_SETTINGS, ...SWITCHES] : MIX_SETTINGS, sound = soundSettings(sources), soundKeys = new Set(sound.map((s) => s[1]));
  const model = mixModel(X, {
    settings: [...mixCards, ...sound], section: (key) => (/^z\d/.test(key) ? 'zones' : soundKeys.has(key) ? 'sound' : 'ch'), view, from: ZONES_AT, to: 0x17f, mixToo: { 0x17f: 0x0f }, shortGates: [0x156, 0x158],
  });
  const { SETTINGS, read, write, mixName, setDrumName, drumName } = model, cards = [...new Set(SETTINGS.map((s) => s[2]))];
  const setZone = (d, c, z, bytes) => d.set(bytes, zoneAt(c, z)), zoneOf = (d, c, z) => d.slice(zoneAt(c, z), zoneAt(c, z) + ZONE);
  const clearZones = (d, c) => { for (let z = 1; z <= ZONES; z++) setZone(d, c, z, EMPTY_ZONE); };
  /** Every channel without a sound, all settings plain. */
  const emptyMix = (name = 'NEW MIX') => {
    const d = new Uint8Array(MIX);
    mixName.set(d, name);
    for (let c = 0; c < CHANNELS; c++) { for (const [, key] of SETTINGS) if (!/^z\d/.test(key)) write(d, c, key, PLAIN[key] ?? 0); d[NAME + CHANNEL * c + 0x17f] = 15; clearZones(d, c); setZone(d, c, 1, zoneBytes(127, 0)); setDrumName(d, c, ''); }
    return d;
  };
  /** Two sounds of ours on the built-in sine, the only sample the unit has when it is switched on: soft on MIDI channel 1, short on 2. */
  const initMix = () => {
    const d = emptyMix();
    [['SINE SOFT', 1, 12, 40], ['SINE SHORT', 2, 0, 25]].forEach(([n, midi, attack, release], c) => {
      setDrumName(d, c, n); setZone(d, c, 1, zoneBytes(127, 1));
      for (const [key, v] of Object.entries({ midi, e3Attack: attack, e3Release: release, ...(c ? { e3Decay: 40, e3Sustain: 0 } : {}) })) write(d, c, key, v);
    });
    return d;
  };
  /** After a new high key of group z, as the unit does: the keys before it fall below it, those after rise above it. */
  const settle = (d, c, z) => {
    for (let i = z; i > 1; i--) { const top = (d[zoneAt(c, i)] - 1) & 255; if (d[zoneAt(c, i - 1)] > top) d[zoneAt(c, i - 1)] = top; }
    for (let i = z; i < ZONES; i++) { const v = d[zoneAt(c, i)] + 1; if (v > 127) d[zoneAt(c, i + 1)] = 0x80; else if (d[zoneAt(c, i + 1)] < v) d[zoneAt(c, i + 1)] = v; }
    if (d[zoneAt(c, ZONES)] < 127) d[zoneAt(c, ZONES)] = 0x80;
    return d;
  };
  /** As the unit's INSERT: a copy of group z (1-19) before it, z itself two keys higher; the last group is lost. */
  const insertZone = (d, c, z) => { const out = Uint8Array.from(d); for (let i = ZONES; i > z; i--) setZone(out, c, i, zoneOf(d, c, i - 1)); out[zoneAt(c, z + 1)] = Math.min(0x80, out[zoneAt(c, z + 1)] + 2); return settle(out, c, z); };
  const deleteZone = (d, c, z) => { const out = Uint8Array.from(d); for (let i = z; i < ZONES; i++) setZone(out, c, i, zoneOf(d, c, i + 1)); setZone(out, c, ZONES, EMPTY_ZONE); return settle(out, c, z); };
  const GLOBAL_PARAMS = globals(k ? 'MOD PEDAL' : null);
  return {
    ...model, k, emptyMix, initMix, insertZone, deleteZone, GLOBAL_PARAMS,
    SECTIONS: upTo(CHANNELS).flatMap((c) => [{ key: `ch${c + 1}`, label: `Channel ${c + 1}` }, { key: `zones${c + 1}`, label: `Channel ${c + 1}: samples` }, { key: `sound${c + 1}`, label: `Channel ${c + 1}: sound` }]),
    LAYOUT: upTo(CHANNELS).flatMap((c) => { const id = `c${c + 1}.`; return cards.map((g) => {
      const z = /^Sample group (\d+)$/.exec(g)?.[1];
      return { group: `${c + 1} ${g}`, ...(g === G.mod ? { wide: true, rows: upTo(8).map((i) => ({ label: `Mod ${i + 1}`, keys: ['Source', 'Dest', 'Amount', 'Gate'].map((s) => `${id}m${i + 1}${s}`) })) } : {}),
        ...(z ? { wide: true, rows: [{ label: 'Keys', keys: ['low', 'high'].map((s) => `${id}z${z}${s}`) }, ...WORDS.map((w, i) => ({ label: `${w[0].toUpperCase()}${w.slice(1)}`, keys: [...['Sample', 'Volume', 'Start', 'Back', 'Ref'], ...(i ? ['From'] : [])].map((s) => `${id}z${z}${w}${s}`) }))] } : {}) };
    }); }),
    GROUP_INFO: Object.fromEntries(upTo(CHANNELS).flatMap((c) => [[`${c + 1} ${G.zone(1)}`, { note: 'A High key below 127 opens the next group, or insert one: it starts as a copy.' }], ...[1, 2, 3].map((n) => [`${c + 1} ${G.env(n)}`, { envelope: { keys: { attack: `c${c + 1}.e${n}Attack`, decay: `c${c + 1}.e${n}Decay`, sustain: `c${c + 1}.e${n}Sustain`, release: `c${c + 1}.e${n}Release` } }, ...(n === 3 ? { note: 'Envelope 3 is the volume of the sound.' } : {}) }])])),
    /** Channel `from` onto channel `to`; midi: with its MIDI channel and keys. */
    copyChannel: (d, from, to, { midi = true } = {}) => model.copyWith(d, from, to, midi ? [] : ['midi', 'low', 'high']),
    ...translator({ ...model, emptyMix, initMix, setZone, zoneOf }, k ? IDS[1] : IDS[0]),
  };
}

// ------------------------------------------------------------------ the common format
/** A mix as a drum kit: a note for every key of a channel's sample groups, one for a group of two octaves or more. */
function translator({ read, write, mixName, drumName, setDrumName, freeName, emptyMix, initMix, setZone, zoneOf }, id) {
  const used = (d, c, z) => WORDS.some((w) => read(d, c, `z${z}${w}Sample`));
  /** The groups of a channel that can be heard: [{z, lo, hi}]. */
  const groups = (d, c) => upTo(ZONES).map((i) => i + 1).filter((z) => zoneShown(d, c, z) && used(d, c, z)).map((z) => ({ z, lo: Math.max(lowOf(d, c, z), read(d, c, 'low')), hi: Math.min(127, highOf(d, c, z), read(d, c, 'high')) })).filter((g) => g.lo <= g.hi);
  const toCommon = (d) => {
    const notes = new Map();
    for (let c = 0; c < CHANNELS; c++) {
      if (!inUse(d, c)) continue;
      const list = groups(d, c), key = read(d, c, 'keyPitch'), semis = 12 * read(d, c, 'octave') + read(d, c, 'semitone');
      for (const { z, lo, hi } of list) {
        const name = list.length > 1 ? `${drumName(d, c)} ${z}` : drumName(d, c), wide = hi - lo >= 24, keys = [], word = WORDS.find((w) => read(d, c, `z${z}${w}Sample`));
        if (!wide) for (let n = lo; n <= hi; n++) keys.push(n);
        else { let n = KINDS[kindOf(name)][1]; while (notes.has(n)) n += 1; if (n < 128) keys.push(n); }
        for (const n of keys) if (!notes.has(n)) notes.set(n, { note: n, name, sound: drumName(d, c), level: (read(d, c, 'volume') / 52) * (read(d, c, `z${z}${word}Volume`) / 50), pan: read(d, c, 'pan') / 20, coarse: semis + (key && !wide ? n - read(d, c, `z${z}${word}Ref`) : 0), fine: Math.round((read(d, c, 'detune') * 100) / 128) });
      }
    }
    return { model: COMMON_MODEL, kind: 'rhythm', name: mixName.get(d), notes: [...notes.values()].sort((a, b) => a.note - b.note), extra: { ...kept(FAMILY, d), model: id } };
  };
  const fromCommon = (common, base) => {
    const r = emptyReport(), mine = keptMix(common, [FAMILY], MIX);
    if (mine) { r.mapped.push('the whole mix'); return { data: mine, report: r }; }
    const from = base?.length === MIX ? base : initMix(), d = emptyMix(), all = kitNotes(common), like = upTo(CHANNELS).filter((k) => inUse(from, k)), names2 = new Set();
    mixName.set(d, cleanName(common?.name || 'KIT'));
    // up to eight drums have a channel each; more share one by their kind, each on a sample group of its own
    const few = all.length <= CHANNELS, picked = few ? pickNotes(all, CHANNELS) : [], channels = few ? picked.map((n) => [n]) : KINDS.map((_, k) => all.filter((n) => n.kind === k)).filter((l) => l.length);
    let lost = few ? all.length - picked.length : 0;
    channels.forEach((given, i) => {
      const list = [];
      for (const n of [...given].sort((a, b) => a.note - b.note)) if (list.at(-1)?.note !== n.note) list.push(n); else lost += 1;
      // the sound of that name or kind in the mix now, else its first: the samples are the user's
      const n = list[0], k = like.find((x) => drumName(from, x) === n.text.trim()) ?? like.find((x) => kindOf(drumName(from, x)) === n.kind) ?? like[0], sample = k === undefined ? null : groups(from, k)[0];
      if (k !== undefined) d.set(channelBytes(from, k), NAME + CHANNEL * i);
      const source = sample ? zoneOf(from, k, sample.z) : null, loud = Math.max(...list.map((x) => x.level ?? 0.8), 0.01);
      for (let z = 1; z <= ZONES; z++) setZone(d, i, z, EMPTY_ZONE);
      let z = 0, next = 0;
      const put = (high, bytes) => { z += 1; setZone(d, i, z, bytes); d[zoneAt(i, z)] = z === ZONES ? 0x80 : high; next = high + 1; };
      for (const x of list) {
        const gap = x.note > next && z > 0 ? 1 : 0;
        if (z + gap + 1 > ZONES) { lost += 1; continue; }
        if (gap) put(x.note - 1, zoneBytes(0, 0));
        put(x.note, source ?? zoneBytes(0, 0));
        for (const w of WORDS) { const v = read(d, i, `z${z}${w}Volume`); if (!few) { write(d, i, `z${z}${w}Volume`, Math.round((v * (x.level ?? 0.8)) / loud)); write(d, i, `z${z}${w}Ref`, Math.max(0, Math.min(127, x.note - Math.round(x.coarse || 0)))); } }
      }
      setDrumName(d, i, freeName(n.text, names2, 'SOUND'));
      for (const [key, v] of Object.entries({ low: list[0].note, high: next - 1, mute: 0, keyPitch: few ? 0 : 1, ...levels({ ...n, level: loud, ...(few ? {} : { coarse: 0, fine: 0 }) }) })) write(d, i, key, v);
    });
    if (channels.length) { r.mapped.push(few ? 'names, keys, volume, pan and pitch of each drum' : 'keys, volume and pitch of each drum'); r.approximated.push('samples: those of the current mix by kind of drum; choose your own'); }
    if (!few) r.approximated.push('drums of one kind share a channel: its name and pan are those of the first');
    if (lost) r.dropped.push(`${lost} drum(s): no sample group left, or a key used twice`);
    if (all.some((n) => n.muteGroup)) r.dropped.push('mute groups');
    return { data: d, report: tidy(r) };
  };
  return { toCommon, fromCommon };
}
