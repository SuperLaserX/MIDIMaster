// Roland GR-55 guitar synthesizer: patch (two PCM tones, modeling tone, amp, MOD, MFX, delay, chorus, reverb, EQ, controllers, assigns),
// GK sets, system settings with the pedals, program map.
// Every byte comes from the unit's own OS 1.50 (roland-gr55-fw.js); the OS was run in an emulator against this editor's messages.
// docs/devices/roland-gr55.md
//
// What the OS showed and this file relies on:
//   - the two setup bytes (01 00 00 00: bank MSB, program) load a patch when they arrive. User patch n: MSB n >> 7, program n & 127.
//     Preset i of the mode the unit is in: MSB 16 + (i >> 7), program i & 127;
//   - a DT1 to the temporary patch (18) changes RAM only. A DT1 to a user patch (20 - 22) changes the OS's copy of it; the message
//     0F 00 00 01 : 01 then writes the changed ones into flash memory, and the unit answers with the text EXECUTE there;
//   - system settings, GK sets and the program map (02) are written into flash memory a few seconds after the last change, by themselves;
//   - GUITAR<->BASS (system byte 26) counts from the next power-on only: each mode has its own presets, its own user patches and its own
//     modeling tones. This editor shows it and never sends it, nor the byte of a patch that says which mode it is for;
//   - a signed value of one byte goes over MIDI with 64 as its zero; a value outside its range becomes the first value.

import { readText } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { snBlocks, withNow } from './roland-sn-blocks.js';
import * as FW from './roland-gr55-fw.js';
import { gr55Translator } from './roland-gr55-translate.js';

const N = 'GR-55';
export const MODEL = [0x00, 0x00, 0x53];
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const two = (n) => String(n).padStart(2, '0');
const num3 = (n) => String(n).padStart(3, '0');
const plus = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ addresses
const [SETUP, SYSTEM, CONTROL, GKSET, MAP, PATCH] = ['01 00 00 00', '02 00 00 00', '02 00 02 00', '02 00 04 00', '02 01 00 00', '18 00 00 00'].map(A);
const GKSTEP = A('00 00 01 00'), MAPSTEP = A('00 00 04 00'), AREA = A('00 01 00 00');
const USER = { at: A('20 00 00 00'), step: AREA, count: 297 };
const STORE = A('0F 00 00 01');
const userAt = (i) => USER.at + i * USER.step;
const storeMsg = (ctx) => dt1(MODEL, ctx.deviceId, intToAddr(STORE), [1]);
const isStored = (raw) => { const p = parseDt1(raw, MODEL); return !!p?.ok && addrToInt(p.addr) === STORE && String.fromCharCode(...p.data) === 'EXECUTE'; };

// the unit's mode, as the last patch or system read said: 0 guitar, 1 bass
const MODES = ['guitar', 'bass'];
const unit = { mode: 0 };

// ------------------------------------------------------------------ patch numbers
const patchNo = (i) => `${two(Math.floor(i / 3) + 1)}-${(i % 3) + 1}`;
const PRESETS = Object.fromEntries(MODES.map((m) => [m, FW.PATCHES[m].map((s) => { const x = /^\[(\w+)\] ([\d-]+): (.*)$/.exec(s); return { group: x[1], no: x[2], name: x[3].trim() }; })]));
const GROUPS = ['LEAD', 'RHYTHM', 'OTHER'];
const perGroup = () => PRESETS[MODES[unit.mode]].length / GROUPS.length;
/** The setup bytes of a slot: bank 0 the user patches, 1 to 3 the presets. */
const setupBytes = (bank, i) => { const n = bank ? (bank - 1) * perGroup() + i : i; return [(bank ? 16 : 0) + (n >> 7), n & 127]; };
/** The program map's numbers in a mode: OFF, the presets, the user patches. */
function mapChoices(mode, ctx) {
  const names = mode === unit.mode ? ctx?.names?.patch : null;
  return [[0, 'OFF'], ...PRESETS[MODES[mode]].map((p, i) => [i + 1, `${p.group} ${p.no} ${p.name}`]),
    ...range(USER.count, (i) => [PRESETS[MODES[mode]].length + 1 + i, `USER ${patchNo(i)} ${names?.get?.(`0:${i}`) ?? ''}`.trim()])];
}

// ------------------------------------------------------------------ cards
const ACRONYMS = new Set(['PCM', 'PU', 'TVF', 'TVA', 'GK', 'MFX', 'MOD', 'CTL', 'EXP', 'EQ', 'CC', 'Q', 'SW', 'NS', 'LFO1', 'LFO2', 'USB', 'S1', 'S2']);
/** A name of the display in small letters: "TVF ATTACK TIME" -> "TVF Attack Time". */
const title = (s) => s.split(' ').map((w) => (ACRONYMS.has(w) || !/^[A-Z<>-]+$/.test(w) ? w : w[0] + w.slice(1).toLowerCase())).join(' ');
const CONTROLS = [
  [/^CTL[ =]/, 'CTL pedal'], [/^EXP PDL\(OFF\) /, 'EXP pedal'], [/^EXP PDL\(ON\) /, 'EXP pedal, switch on'], [/^EXP SW[ =]/, 'EXP switch'],
  [/^GK VOL /, 'GK volume'], [/^GK S1 (SW=)?/, 'GK switch S1'], [/^GK S2 (SW=)?/, 'GK switch S2'],
];
/** The seven controllers: their setting names are the same in a patch and in the system. */
function control(name) {
  const c = CONTROLS.find(([re]) => re.test(name));
  if (!c) return undefined;
  const label = name.replace(c[0], '').replace(/^(OFF|ON) /, '$1: ')
    .replace(/^(?:PCM )?TONE(\d) VOLUME$/, 'Volume Switch PCM Tone$1').replace('MODELING VOLUME', 'Volume Switch Modeling Tone').replace('NORMAL PU VOLUME', 'Volume Switch Normal PU')
    .replace('MOD CONTROL MIN', 'MOD Control Min').replace('MOD CONTROL MAX', 'MOD Control Max').replace(/PCM Tone(\d)/, 'PCM Tone $1');
  return [c[1], label];
}
// which function of a controller uses a setting, by the setting's name
const USED_BY = [
  [/^Hold /, 'HOLD'], [/^(OFF|ON): /, 'TONE SW'], [/^Volume Switch/, 'TONE VOLUME'], [/^Bend /, 'PITCH BEND'], [/^Modulation /, 'MODULATION'], [/^X-Fade/, 'CROSS FADER'],
  [/^Delay Level/, 'DELAY LEVEL'], [/^Reverb Level/, 'REVERB LEVEL'], [/^Chorus Level/, 'CHORUS LEVEL'], [/^MOD Control/, 'MOD CONTROL'],
];
const strip = (re) => (name) => name.replace(re, '');
const MFX = ['EQ', 'SUPER FILTER', 'PHASER', 'STEP PHASER', 'RING MODULATOR', 'TREMOLO', 'AUTO PAN', 'SLICER', 'VK ROTARY', 'HEXA-CHORUS', 'SPACE-D', 'FLANGER', 'STEP FLANGER', 'GTR AMP SIM', 'COMPRESSOR', 'LIMITER', '3TAP DELAY', 'TIME CTRL DELAY', 'LOFI COMPRESS', 'PITCH SHIFTER'];
const MOD = ['ODDS', 'WAH', 'COMP', 'LIMITER', 'OCTAVE', 'PHASER', 'FLANGER', 'TREMOLO', 'ROTARY', 'UNI-V', 'PAN', 'DELAY', 'CHORUS', 'EQ'];
const typeOf = (list, name) => list.findIndex((t) => name.startsWith(`${t} `));
const fxLabel = (list, name) => name.slice(list[typeOf(list, name)].length + 1).replace(/ \(sync sw\)$/, ' Sync').replace(/ \((msec|note)\)$/, (_m, x) => (x === 'note' ? ' Note' : '')).replace(/^SP type$/, 'Speaker Type');
const TONES = ['E.Guitar', 'Steel', 'Nylon', 'Sitar', 'Banjo', 'Reso', 'E.Bass', 'GR-300', 'Wave Synth', 'Filter Bass', 'Crystal', 'Organ', 'Brass'];
const modelName = (name) => name.replace(/ *\(GK mode:(Guitar|Bass)\)$/, '');
const CARDS = {
  system: (n) => {
    if (/^Guitar to MIDI/.test(n)) return ['Guitar to MIDI', n.replace(/^Guitar to MIDI /, '')];
    if (/^(GK SET|OUTPUT|Assign Hold|GUITAR)/.test(n)) return ['General', n];
    if (/^(Patch Control|Bank\/Program|V-LINK|RX MAP)/.test(n)) return ['MIDI', n];
    return [/^(USB|Audio)/.test(n) ? 'USB and audio player' : /^Tuner/.test(n) ? 'Tuner' : 'General', n];
  },
  control: (n) => control(n), pedal: (n) => control(n),
  common: (n) => {
    if (/^Patch Name/.test(n)) return ['Name', n];
    const c = control(n); if (c) return c;
    const a = /^ASSIGN(\d) (.*)$/.exec(n); if (a) return [`Assign ${a[1]}`, a[2]];
    if (/^V-LINK/.test(n)) return ['V-LINK', n.replace(/^V-LINK /, '').replace('Pallete', 'Palette')];
    if (/Tune/.test(n)) return ['Alternate tuning', n.replace(/^Alt Tune /, '').replace(/^User Tune Shift String/, 'User Shift String ')];
    const s = /^BYPASS (\w+) Send Level$/.exec(n); if (s) return [s[1], 'Bypass Send Level'];
    if (/^(EFFECT Structure|Line Select)/.test(n)) return ['Structure', n.replace('EFFECT ', '')];
    if (/^Normal PU/.test(n)) return ['Normal pickup', n.replace(/^Normal PU /, '')];
    return ['Patch', n === 'GK SET' ? 'GK Set' : n];
  },
  mfx: (n) => { const t = typeOf(MFX, n); return ['MFX', t < 0 ? n.replace(/^MFX /, '') : fxLabel(MFX, n)]; },
  fx: (n) => { const m = /^(Chorus|Delay|Reverb|EQ|EZ) (.*)$/.exec(n); return [m[1] === 'EZ' ? 'EQ' : m[1], m[1] === 'EZ' ? 'EZ Character' : m[2]]; },
  amp: (n) => {
    if (/^Amp /.test(n)) return ['Amplifier', n.replace(/^Amp /, '').replace('SP type', 'Speaker Type')];
    if (/^NS /.test(n)) return ['Noise suppressor', n.replace(/^NS /, '')];
    if (/^MOD /.test(n)) return ['MOD', n.replace(/^MOD /, '')];
    return ['MOD', fxLabel(MOD, n).replace(/^Dry Level$/, 'Direct Level')];
  },
  model: (n0) => {
    const n = modelName(n0);
    if (/^Tone (Category|Number)|^Level$|^Mute/.test(n)) return ['Modeling tone', n.replace(/:.*/, '')];
    if (/^String \d Level/.test(n)) return ['String levels', n];
    if (/^Pitch Shift/.test(n)) return /String1$/.test(n) ? ['Modeling tone', n.replace(/ String1$/, '')] : ['Strings 2 to 6', n.replace(/String/, 'String ')];
    if (/^12-STR/.test(n)) return ['12 strings', n.replace(/^12-STR /, '').replace(/String/, 'String ')];
    if (/^NS /.test(n)) return ['Noise suppressor', n.replace(/^NS /, '')];
    const pre = TONES.find((t) => n.startsWith(`${t} `));
    return ['Sound', n.slice(pre.length + 1).replace('Resoance', 'Resonance')];
  },
  tone: (n, _o, lcd) => [/^String/.test(n) ? 'String levels' : 'PCM tone', n === 'Part Output MFX Select' ? 'Output' : title(lcd).replace(/^String LEVEL(\d)$/, 'String $1 Level').replace(/ SW$/, ' Switch')],
  offset: (n, _o, lcd) => {
    const l = title(lcd);
    const m = /^(LFO\d) (.*)$/.exec(l); if (m) return [m[1].replace('LFO', 'LFO '), m[2]];
    if (/^Pitch/.test(l)) return ['Pitch envelope', l.replace(/^Pitch (Env )?/, '')];
    if (/^Portamento/.test(l)) return ['PCM tone', l];
    if (/^(TVF|Filter|Cutoff|Resonance)/.test(l)) return ['Filter', l.replace(/^TVF Atk/, 'Attack').replace(/^TVF /, '').replace(/^Filter /, '')];
    return ['Amplifier', l.replace(/^TVA Atk/, 'Attack').replace(/^TVA /, '')];
  },
};
const gk = (n) => { // both halves of a GK set
  const l = n.replace(/ *\(Mode:(Guitar|Bass)\)/, '').replace(/ +/g, ' ').trim();
  if (/^GK Set Name/.test(l)) return ['Name', l];
  if (/^GK PU BRIDGE/.test(l)) return ['Pickup to bridge', l.replace('GK PU BRIDGE ', 'String ')];
  if (/^GK PU Sens/.test(l)) return ['String sensitivity', l.replace('GK PU Sens ', 'String ')];
  if (/Velocity|Nuance/.test(l)) return ['Playing', l.replace('Velocity Dynamics', 'Play Feel').replace('PCM Velocity Sens', 'Velocity Dynamics').replace('Velocity Low Cut', 'Low Velocity Cut')];
  return ['Pickup', l.replace(/^GK /, '')];
};
CARDS.gkg = gk; CARDS.gkb = gk;

// the OS's rows as roland-sn-blocks.js takes them: two 7-bit bytes and the texts of delay times are filled in below
const cut = (rows, from, to) => rows.filter((r) => r[0] >= from && r[0] < to).map((r) => [r[0] - from, ...r.slice(1)]);
const plain = (rows) => rows.map((r) => { const x = [...r]; if (x[1] === -2) x[1] = 2; if (Array.isArray(x[7])) x[7] = 'n'; return x; });
const GKB = 35, GKB_END = 71; // a GK set: 35 bytes for guitar, 36 for bass, then reserved ones
const BLOCKS = {
  ...Object.fromEntries(Object.entries(FW.BLOCKS).map(([k, rows]) => [k, plain(rows)])),
  gkg: cut(FW.BLOCKS.gkset, 0, GKB), gkb: cut(FW.BLOCKS.gkset, GKB, GKB_END), map: range(128, (i) => [3 * i, 3, `Program ${i + 1}`, 0, 1023, 0, 0, 'n', 0]),
};
const lcdOf = Object.fromEntries(Object.entries(BLOCKS).map(([k, rows]) => [k, new Map(rows.map((r) => [r[0], r[8] || r[2]]))]));
const { build, defaults: firstValues, writeParts, lay, nameFieldOf, cardOrder } = snBlocks({
  sysex: MODEL, fw: { TEXTS: FW.TEXTS, BLOCKS, FX: {} }, cards: Object.fromEntries(Object.entries({ ...CARDS, map: (n) => [`Programs ${n}`, n] }).map(([k, f]) => [k, (n, o) => f(n, o, lcdOf[k].get(o))])),
});

// ------------------------------------------------------------------ objects
const target = { gkset: 0, map: 0 };
const P = (s) => PATCH + A(s);
const patchBuilt = build([
  { fw: 'common', key: 'c', address: PATCH, section: 'common' }, { fw: 'mfx', key: 'x', address: P('00 00 03 00'), section: 'mfx' }, { fw: 'fx', key: 'f', address: P('00 00 06 00'), section: 'fx' },
  { fw: 'amp', key: 'a', address: P('00 00 07 00'), section: 'amp' }, { fw: 'model', key: 'm', address: P('00 00 10 00'), section: 'model' },
  ...range(2, (n) => ({ fw: 'tone', key: `t${n}`, address: P('00 00 20 00') + n * GKSTEP, section: `t${n}` })),
  ...range(2, (n) => ({ fw: 'offset', key: `o${n}`, address: P('00 00 30 00') + n * GKSTEP, section: `t${n}` })),
]);
const systemBuilt = build([{ fw: 'system', key: 'y', address: SYSTEM, section: 'system' }, { fw: 'control', key: 'k', address: CONTROL, section: 'ctl' }]);
const gkAt = (a) => a + target.gkset * GKSTEP;
const gkgBuilt = build([{ fw: 'gkg', key: 'g', address: GKSET, section: 'set' }], gkAt);
const gkbBuilt = build([{ fw: 'gkb', key: 'b', address: GKSET + GKB, section: 'set' }], gkAt);
const mapBuilt = build([{ fw: 'map', key: 'p', address: MAP, section: 'm0' }], (a) => a + target.map * MAPSTEP);
const BUILT = { patch: patchBuilt, gkg: gkgBuilt, gkb: gkbBuilt, map: mapBuilt, system: systemBuilt };
const partOf = (key) => patchBuilt.parts.find((p) => p.key === key);
const at = (key, o) => partOf(key).offset + o;
const byOffset = (built, o) => built.params.find((p) => p.offset === o);
const shownText = (p, d) => { const v = p.read(d); return p.options?.find(([x]) => x === v)?.[1] ?? String(v); };

// two 7-bit bytes, and times that run into note values
for (const [k, built] of [['system', systemBuilt], ['fx', patchBuilt], ['amp', patchBuilt], ['mfx', patchBuilt]]) {
  const part = built.parts.find((p) => p.fw === k);
  for (const r of FW.BLOCKS[k]) {
    const p = r[2] ? byOffset(built, part.offset + r[0]) : null;
    if (!p) continue;
    if (r[1] === -2) { const o = p.offset; delete p.nibbles; Object.assign(p, { size: 2, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } }); p.read = p.get; }
    if (Array.isArray(r[7])) { const [, ms, list] = r[7]; p.format = (v) => (v > ms ? FW.TEXTS[list][v - ms - 1] ?? String(v) : `${v} ms`); }
  }
}
// long lists of names and of controller numbers are choices, not knobs
const CHOICES = /^(Amp Type|ASSIGN\d Source|V-LINK (Pallete|Patch Clip)|Guitar to MIDI .* CC|(Patch Control|V-LINK MIDI) Channel)$/;
for (const built of [patchBuilt, systemBuilt]) for (const p of built.params) if (p.format && CHOICES.test(p.plain)) { p.options = range(p.max - p.min + 1, (i) => [p.min + i, p.format(p.min + i)]); p.format = undefined; p.control = 'list'; }
Object.assign(systemBuilt.params.find((p) => p.plain === 'GK SET Select'), { control: 'list', format: undefined, options: range(10, (i) => [i, String(i + 1)]) }); // 1 to 10 on the display
/** Hide a parameter while test(d) is false. */
const showIf = (p, test) => { const was = p.dynamic; p.dynamic = (d, ctx) => { const x = was?.(d, ctx) ?? {}; return test(d) ? x : { ...x, hidden: true }; }; };

// a controller shows the settings of its function only
for (const built of [patchBuilt, systemBuilt]) {
  for (const [, card] of CONTROLS) {
    const ps = built.params.filter((p) => p.group === card), fn = ps.find((p) => p.label === 'Function');
    fn.relayout = true;
    for (const p of ps) { const use = USED_BY.find(([re]) => re.test(p.label)); if (use) showIf(p, (d) => shownText(fn, d) === use[1]); }
    if (built === patchBuilt) for (const p of ps) p.section = 'ctl';
  }
}
// MFX and MOD: the parameters of the chosen type, and a rate or time in the unit it is set in
function effect(list, group) {
  const ps = patchBuilt.params.filter((p) => p.group === group), type = ps.find((p) => p.label === 'Type');
  Object.assign(type, { relayout: true, label: `${group} Type` });
  for (const p of ps) {
    const t = typeOf(list, p.plain);
    if (t < 0) { if (p.label === 'Pan') p.label = `${group} Pan`; continue; } // the amp simulator has a pan of its own
    const m = /^(.*?)(?: \((sync sw|msec|note)\))?$/.exec(p.plain), sync = ps.find((q) => q.plain === `${m[1]} (sync sw)`);
    if (sync === p) Object.assign(p, { relayout: true, keepNext: true });
    showIf(p, (d) => type.read(d) === t && (!sync || sync === p || !!sync.read(d) === (m[2] === 'note')));
  }
  return type;
}
const mfxType = effect(MFX, 'MFX');
const modType = effect(MOD, 'MOD');
for (const p of patchBuilt.params.filter((x) => x.block === 'amp')) p.section = p.group === 'MOD' ? 'mod' : 'amp';
for (const p of patchBuilt.params.filter((x) => /^(Chorus|Delay|Reverb)$/.test(x.group))) p.section = 'fx';

// the modeling tone: its lists and settings depend on the mode the patch is for, the category and the number
const MODE = at('c', 0);
const M = (o) => byOffset(patchBuilt, at('m', o));
const id = (n) => n - 2470; // the OS's descriptor numbers, from the first one of the block
const CATEGORY = [M(id(2470)), M(id(2475))];
const NUMBER = [[2471, 2472, 2473, 2474].map((n) => M(id(n))), [2476, 2478, 2477].map((n) => M(id(n)))]; // bass: E.BASS, SYNTH, E.GTR
const modeOf = (d) => (d[MODE] === 1 ? 1 : 0);
/** [mode, category, number, "SYNTH" ...] of a patch's modeling tone. */
const modelOf = (d) => { const m = modeOf(d), c = CATEGORY[m].read(d), n = NUMBER[m][c]?.read(d) ?? 0; return { mode: m, category: shownText(CATEGORY[m], d), number: n, name: NUMBER[m][c] ? shownText(NUMBER[m][c], d) : '' }; };
// [mode, first, last descriptor number, category, the tones that use them (none: all of the category)]; from the OS's assign target
// names, its table of the panel's four knobs and the Owner's Manual (pages 31 to 37)
const SYNTHS = ['ANALOG GR', 'WAVE SYNTH', 'FILTER BASS', 'CRYSTAL', 'ORGAN', 'BRASS'];
const SOUND = [
  [0, 2516, 2516, 'E.GTR', ['H&H-ST', 'TE', 'LP', 'P-90', 'RICK', '335', 'L4']], [0, 2517, 2517, 'E.GTR', ['CLA-ST', 'MOD-ST']], [0, 2518, 2518, 'E.GTR', ['LIPS']], [0, 2519, 2520, 'E.GTR'],
  [0, 2521, 2523, 'AC', ['STEEL']], [0, 2524, 2526, 'AC', ['NYLON']], [0, 2527, 2534, 'AC', ['SITAR']], [0, 2535, 2537, 'AC', ['BANJO']], [0, 2538, 2540, 'AC', ['RESO']],
  [0, 2541, 2542, 'E.BASS', ['JB']], [0, 2543, 2544, 'E.BASS'],
  ...[[2545, 2563], [2564, 2565], [2566, 2570], [2571, 2576], [2577, 2580], [2581, 2584]].flatMap(([a, b], i) => [[0, a, b, 'SYNTH', [SYNTHS[i]]], [1, a + 87, b + 87, 'SYNTH', [SYNTHS[i]]]]),
  [1, 2614, 2614, 'E.GTR', ['LP']], [1, 2615, 2615, 'E.GTR', ['ST']], [1, 2616, 2617, 'E.GTR'],
  [1, 2618, 2619, 'E.BASS', ['JB', 'VINT JB', 'T-BIRD', 'RICK', 'ACTIVE', 'VIOLIN']], [1, 2620, 2620, 'E.BASS'], [1, 2621, 2621, 'E.BASS', ['JB', 'VINT JB', 'PB', 'VINT PB', 'T-BIRD']],
  [1, 2622, 2623, 'E.BASS', ['M-MAN']], [1, 2624, 2625, 'E.BASS', ['ACTIVE']], [1, 2626, 2628, 'E.BASS', ['RICK']], [1, 2629, 2631, 'E.BASS', ['VIOLIN']],
];
for (const m of [0, 1]) {
  CATEGORY[m].relayout = true; showIf(CATEGORY[m], (d) => modeOf(d) === m);
  NUMBER[m].forEach((p, c) => { p.relayout = true; showIf(p, (d) => modeOf(d) === m && CATEGORY[m].read(d) === c); });
}
for (const p of patchBuilt.params.filter((x) => x.block === 'model' && x.group === 'Sound')) {
  const n = p.offset - at('m', 0) + 2470, s = SOUND.find(([, a, b]) => n >= a && n <= b);
  if (!s) throw new Error(`${p.plain}: no tone uses it`);
  showIf(p, (d) => { const x = modelOf(d); return x.mode === s[0] && x.category === s[3] && (!s[4] || s[4].includes(x.name)); });
}
const STRINGS = [['1', '2', '3', '4', '5', '6'], ['H', '1', '2', '3', '4', 'L']]; // the display's names of the six strings
for (const p of patchBuilt.params.filter((x) => /^t\d$|^model$/.test(x.section) && / ?String ?\d/.test(x.plain))) {
  const k = Number(/String ?(\d)/.exec(p.plain)[1]) - 1, l = p.label;
  if (/\d/.test(l)) p.dynamic = ((was) => (d, ctx) => ({ ...(was?.(d, ctx) ?? {}), label: l.replace(/String (\d)/, () => `String ${STRINGS[modeOf(d)][k]}`) }))(p.dynamic);
}
for (const p of patchBuilt.params.filter((x) => x.block === 'model')) {
  if (p.group === '12 strings') showIf(p, (d) => modelOf(d).category !== (modeOf(d) ? 'E.GTR' : 'E.BASS') && modelOf(d).category !== 'SYNTH');
  if (p.group === 'Noise suppressor') showIf(p, (d) => modelOf(d).category !== 'SYNTH');
  if (p.group === 'Strings 2 to 6') p.help = 'The OS names and keeps it. The panel sets string 1 only.';
}
// a PCM tone: three bytes as a category and a tone, sent together
const CATS = FW.CATEGORIES.map(([from, name], i, l) => ({ from, to: l[i + 1]?.[0] ?? FW.TONES.length, name }));
const DRUMS = CATS.at(-1).from;
const toneBytes = (i) => (i < DRUMS ? [88, i >> 7, i & 127] : [86, (i - DRUMS) >> 7, (i - DRUMS) & 127]);
const toneIndex = (msb, lsb, pc) => { const i = msb === 88 ? lsb * 128 + pc : msb === 86 ? DRUMS + lsb * 128 + pc : -1; return i >= 0 && i < (msb === 88 ? DRUMS : FW.TONES.length) ? i : -1; };
const catOf = (i) => CATS.findIndex((c) => i >= c.from && i < c.to);
for (const n of [0, 1]) {
  const o = at(`t${n}`, 0), address = partOf(`t${n}`).address;
  const [cat, , tone] = [0, 1, 2].map((k) => byOffset(patchBuilt, o + k));
  const read = (d) => toneIndex(d[o], d[o + 1], d[o + 2]), set = (d, v) => { if (v >= 0) d.set(toneBytes(v), o); };
  const send = (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(address), Array.from(d.slice(o, o + 3)));
  Object.assign(cat, { label: 'Tone Category', min: 0, max: CATS.length - 1, default: 0, relayout: true, picker: true, format: undefined, help: undefined, send, options: CATS.map((c, i) => [i, c.name]), get: (d) => Math.max(0, catOf(read(d))), set: (d, v) => { if (catOf(read(d)) !== v) set(d, CATS[v].from); } });
  Object.assign(tone, {
    label: 'Tone', min: 0, max: FW.TONES.length - 1, default: 0, picker: true, format: undefined, help: undefined, send, get: read, set,
    options: FW.TONES.map((s, i) => [i, `${num3(i + 1)} ${s}`]),
    dynamic: (d) => { const c = CATS[cat.get(d)]; return { options: withNow(range(c.to - c.from, (i) => [c.from + i, `${num3(c.from + i + 1)} ${FW.TONES[c.from + i]}`]), read(d), () => 'Not a tone of the unit') }; },
  });
  cat.read = cat.get; tone.read = tone.get;
  patchBuilt.params.splice(patchBuilt.params.findIndex((p) => p.offset === o + 1), 1);
}
// control assigns: the target's own range and texts
const T0 = 1024; // the least and most values go out with this added
const targetText = (t, v) => { const l = t[3]; return l === 'n' ? String(v) : l === '+' ? plus(v) : l === 'x5' ? `${v * 5} ms` : l === 'tone' ? `${num3(v + 1)} ${FW.TONES[v]}` : FW.TEXTS[l][v - t[1]] ?? String(v); };
const targetName = (s) => s.split(': ').map(title).join(': ');
const TARGET_LIST = MODES.map((m) => FW.TARGETS[m].map((t, i) => [i, targetName(t[0])]));
for (let n = 1; n <= 8; n++) {
  const ps = patchBuilt.params.filter((p) => p.group === `Assign ${n}`), by = (l) => ps.find((p) => p.label === l);
  const [tg, lo, hi, src] = ['Target', 'Target Min', 'Target Max', 'Source'].map(by);
  const now = (d) => FW.TARGETS[MODES[modeOf(d)]][tg.read(d)];
  const single = tg.send;
  Object.assign(tg, {
    options: TARGET_LIST[0], format: undefined, relayout: true, help: 'A new target starts with its whole range.', keepNext: true,
    dynamic: (d) => ({ options: withNow(TARGET_LIST[modeOf(d)], tg.read(d), (v) => `none (${v})`) }),
    after: (d) => { const t = now(d); if (t) { put(d, lo, t[1]); put(d, hi, t[2]); } return null; },
    send: (v, ctx, d, from) => (from ? single(v, ctx, d) : [single(v, ctx, d), ...[lo, hi].map((p) => { const t = now(d), x = d.slice(p.offset, p.offset + 3); if (t) put({ set: (b) => x.set(b) }, { ...p, offset: 0 }, p === lo ? t[1] : t[2]); return dt1(MODEL, ctx.deviceId, intToAddr(p.address), Array.from(x)); })]),
  });
  for (const p of [lo, hi]) {
    Object.assign(p, { format: (v) => String(v), help: undefined });
    p.dynamic = (d) => {
      const t = now(d); if (!t) return {};
      const f = (v) => (v < t[1] || v > t[2] ? String(v) : targetText(t, v));
      return t[2] - t[1] < 24 && Number.isInteger(t[3]) ? { min: t[1], max: t[2], options: withNow(range(t[2] - t[1] + 1, (i) => [t[1] + i, f(t[1] + i)]), p.read(d)) }
        : t[3] === 'tone' ? { min: t[1], max: t[2], options: withNow(range(t[2] + 1, (i) => [i, f(i)]), p.read(d)) } : { min: Math.min(t[1], p.read(d)), max: Math.max(t[2], p.read(d)), format: f };
    };
  }
  src.relayout = true;
  for (const p of ps) { const w = /^(Internal|Wave) Pedal/.exec(p.label); if (w) showIf(p, (d) => shownText(src, d) === (w[1] === 'Wave' ? 'WAVE PDL' : 'INT PDL')); p.section = 'asg'; }
}
function put(d, p, v) { const s = v + T0; d.set([(s >> 8) & 15, (s >> 4) & 15, s & 15], p.offset); }
// read only: which mode a patch is for, and the unit's mode
Object.assign(byOffset(patchBuilt, MODE), { label: 'For Mode', readOnly: true, format: undefined, options: [[0, 'GUITAR'], [1, 'BASS']], help: 'Set by the unit: GUITAR<->BASS on the System page.', generator: false });
const BASS = systemBuilt.parts[0].offset + A('02 00 00 1A') - SYSTEM;
Object.assign(byOffset(systemBuilt, BASS), { label: 'GUITAR<->BASS', readOnly: true, help: 'Set it on the unit: EDIT, SYSTEM tab, OTHER, GUITAR<->BASS. It counts from the next power-on.' });
const alt = patchBuilt.params.find((p) => p.group === 'Alternate tuning' && p.label === 'Type'); alt.relayout = true;
for (const p of patchBuilt.params.filter((x) => x.group === 'Alternate tuning' && /^User/.test(x.label))) showIf(p, (d) => shownText(alt, d) === 'USER');
for (const p of patchBuilt.params.filter((x) => x.section === 'ctl' && x.label === 'Status')) p.help = 'Whether the switch is on when the patch is chosen.';
// the program map
const mapMode = () => (target.map < 64 ? 0 : 1);
mapBuilt.params.forEach((p, i) => Object.assign(p, {
  label: `Program ${i + 1}`, section: `m${i >> 4}`, group: `Programs ${(i & ~7) + 1} to ${(i | 7) + 1}`, format: undefined, options: mapChoices(0, null),
  dynamic: (d, ctx) => ({ options: withNow(mapChoices(mapMode(), ctx), p.read(d), (v) => `Patch ${v}`) }),
}));

const defaults = (built) => { const d = firstValues(built); if (built === patchBuilt) d[MODE] = unit.mode; return d; };
const NAMED = { patch: 1, gkg: 0, gkb: 0 };
for (const [k, n] of [['patch', 'INIT PATCH'], ['gkg', 'GK SET'], ['gkb', 'GK SET']]) BUILT[k].initName = n;
const init = (key) => { const d = defaults(BUILT[key]); if (key in NAMED) byteName({ at: NAMED[key], length: key === 'patch' ? 16 : 8 }).set(d, BUILT[key].initName); return d; };

// ------------------------------------------------------------------ reading and writing
const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
async function fetchParts(api, key, base) {
  const built = BUILT[key], out = defaults(built);
  for (const part of built.parts) out.set(await read(api, base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address, part.size), part.offset);
  if (key === 'patch') unit.mode = modeOf(out);
  if (key === 'system') unit.mode = out[BASS] === 1 && !api.ctx.loaded?.has?.('patch') ? 1 : unit.mode;
  return out;
}
const isUser = (a) => a >= USER.at && a < userAt(USER.count);
/** The object an address belongs to and where that object starts. */
function place(a) {
  if (a >= SETUP && a < SETUP + 2) return { object: null, base: SETUP, key: 'setup', label: 'Patch selection' };
  if (a >= SYSTEM && a < GKSET) return { object: 'system', base: SYSTEM, key: 'sys', label: 'System' };
  if (a >= GKSET && a < GKSET + 10 * GKSTEP) { const i = Math.floor((a - GKSET) / GKSTEP); return { object: 'gk', base: GKSET + i * GKSTEP, key: `gk${i}`, label: `GK set ${i + 1}` }; }
  if (a >= MAP && a < MAP + 128 * MAPSTEP) { const i = Math.floor((a - MAP) / MAPSTEP); return { object: 'map', base: MAP + i * MAPSTEP, key: `map${i}`, label: `Program map: ${mapBank(i)}` }; }
  if (a >= PATCH && a < PATCH + AREA) return { object: 'patch', base: PATCH, key: 'patch', label: 'Patch' };
  if (isUser(a)) { const i = Math.floor((a - USER.at) / USER.step); return { object: 'patch', base: userAt(i), key: `u${i}`, user: i, label: `User patch ${patchNo(i)}` }; }
  return null;
}
const mapBank = (i) => `${i < 64 ? 'guitar' : 'bass'}, bank select ${i & 63}`;
const nameOf = (d) => readText(d, 1, 16);
const fromSyx = (key) => (msgs) => {
  const built = BUILT[key], d = init(key), kind = key.startsWith('gk') ? 'gk' : key;
  let base = null, hit = false;
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok && place(addrToInt(p.addr));
    if (!w || w.object !== kind || (base !== null && w.base !== base)) continue; // the first one of a whole dump
    if (lay(built, d, m, w.base + (key === 'gkb' ? GKB : 0))) { base = w.base; hit = true; }
  }
  return hit ? d : null;
};
// the bytes that never go out inside a longer message: the setup bytes load a patch, the others say which mode a patch or the unit is in
const HELD = [{ at: SETUP, n: 2, select: true }, { at: PATCH, n: 1 }, { at: SYSTEM + BASS, n: 1 }];
const heldBy = (a, n) => HELD.find((x) => a < x.at + x.n && a + n > x.at) ?? (isUser(a) && (a - USER.at) % USER.step === 0 ? { at: a, n: 1 } : undefined);
const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((m, i) => raw[3 + i] === m);
/** Why a message of a file must not go to the unit, or null. */
function skipOnSend(m) {
  const raw = Uint8Array.from(m);
  if (!own(raw) || (raw[6] !== 0x11 && raw[6] !== 0x12)) return null;
  const a = addrToInt(Array.from(raw.slice(7, 11)));
  if (raw[6] === 0x11) return place(a) ? null : `a request outside the ${N}'s known memory`;
  const p = parseDt1(raw, MODEL);
  if (!p?.ok) return 'a damaged message (checksum)';
  if (a === STORE) return p.data.length === 1 && p.data[0] === 1 ? null : `an answer of the ${N}`;
  if (!place(a)) return 'an address this editor does not know';
  const h = heldBy(a, p.data.length);
  return h && !h.select && p.data.length === 1 ? 'the GUITAR<->BASS byte: set it on the unit' : null;
}
/** A DT1 without the bytes held back: the pieces before and after them. The two setup bytes go alone only. */
function withoutHeld(raw) {
  const p = parseDt1(Uint8Array.from(raw), MODEL);
  if (!p?.ok) return [raw];
  const a = addrToInt(p.addr), data = Array.from(p.data), end = a + data.length, h = heldBy(a, data.length);
  if (!h || (h.select && a === h.at && data.length === h.n)) return [raw];
  const out = [];
  if (a < h.at) out.push(dt1(MODEL, raw[2], intToAddr(a), data.slice(0, h.at - a)));
  if (end > h.at + h.n) out.push(dt1(MODEL, raw[2], intToAddr(h.at + h.n), data.slice(h.at + h.n - a)));
  return out;
}
const writesUser = (m) => { const p = own(m) ? parseDt1(Uint8Array.from(m), MODEL) : null; const a = p?.ok ? addrToInt(p.addr) : -1; return isUser(a) ? a : null; };
const isStoreMsg = (m) => own(m) && m[6] === 0x12 && addrToInt(Array.from(m.slice(7, 11))) === STORE;
/** A list of messages as it goes out: user patches first changed, then stored with one message at the end. */
function tidySend(msgs, ctx) {
  const l = msgs.filter((m) => !skipOnSend(m) && !isStoreMsg(m)).flatMap(withoutHeld);
  return l.some((m) => writesUser(m) !== null) || msgs.some(isStoreMsg) ? [...l, storeMsg(ctx ?? { deviceId: 0x10 })] : l;
}
function sendQuestion(msgs) {
  const users = new Set(msgs.map(writesUser).filter((a) => a !== null).map((a) => place(a).key));
  return users.size ? `This replaces ${users.size === 1 ? 'a user patch' : `${users.size} user patches`} of the ${N}, in the mode it is in now (GUITAR or BASS). Go on?` : null;
}

// ------------------------------------------------------------------ patches
const selectMsgs = (ctx, bank, i) => [dt1(MODEL, ctx.deviceId, intToAddr(SETUP), setupBytes(bank, i))];
const readName = async (api, a, opts) => String.fromCharCode(...await read(api, a + 1, 16, opts));
async function selectPatch(api, bank, i) {
  const name = (bank ? PRESETS[MODES[unit.mode]][(bank - 1) * perGroup() + i].name : await readName(api, userAt(i))).trimEnd();
  api.send(selectMsgs(api.ctx, bank, i));
  const t0 = Date.now();
  for (;;) { // the patch is there when it answers with its name
    await sleep(api.g?.demo ? 0 : 200);
    const n = await readName(api, PATCH, { timeout: 600, retries: 0 }).catch(() => null);
    if (n !== null && n.trimEnd() === name) return;
    if (api.g?.demo || Date.now() - t0 > 4000) { if (api.g?.demo) return; throw new Error(`The ${N} did not load ${bank ? GROUPS[bank - 1] : 'USER'} ${patchNo(i)}.`); }
  }
}
const otherMode = (d) => modeOf(d) !== unit.mode;
const slots = {
  label: 'Patches',
  banks: () => [[0, 'User'], ...GROUPS.map((g, i) => [i + 1, `Preset ${g}`])],
  count: (bank) => (bank ? perGroup() : USER.count),
  slotLabel: (_bank, i) => patchNo(i),
  name: nameOf,
  names: (bank) => (bank ? PRESETS[MODES[unit.mode]].slice((bank - 1) * perGroup(), bank * perGroup()).map((p) => p.name) : null),
  recall: (bank, i, ctx) => selectMsgs(ctx, bank, i),
  play: async (api, bank, i) => { try { await selectPatch(api, bank, i); } catch (e) { api.toast(e.message, 'warn'); } },
  fetch: async (api, bank, i) => { await selectPatch(api, bank, i); return fetchParts(api, 'patch'); },
  fetchName: async (api, _bank, i) => readName(api, userAt(i)),
  store(_bank, i, ctx, d) {
    if (otherMode(d)) throw new Error(`This patch is for ${MODES[modeOf(d)].toUpperCase()} mode and the ${N} is in ${MODES[unit.mode].toUpperCase()} mode.`);
    return [...writeParts(patchBuilt, d, ctx.deviceId, userAt(i)).flatMap(withoutHeld), storeMsg(ctx)];
  },
  stored: async (api, _bank, i, d) => { await sleep(api.g?.demo ? 0 : 1000); const out = defaults(patchBuilt); for (const p of patchBuilt.parts) out.set(await read(api, userAt(i) + p.address - PATCH, p.size), p.offset); return out.every((v, k) => v === d[k] || k === MODE); },
  writable: (bank) => bank === 0,
  autoNames: [0],
  note: () => `The ${N} is in ${MODES[unit.mode].toUpperCase()} mode. Each mode has its own presets and user patches.`,
};

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  const mem = new Map(), blocks = []; // [address, size]
  let stores = 0, pending = new Set();
  const lay0 = (built, d, base) => { for (const p of built.parts) { const a = base + p.address - built.parts[0].address; blocks.push([a, p.size]); for (let i = 0; i < p.size; i++) mem.set(a + i, d[p.offset + i]); } };
  const first = init('patch'); first[MODE] = 0;
  const kept = new Map(), stored = new Map(); // user patches: as they are now, as the flash memory holds them
  const back = (a) => { const rel = (a - USER.at) % USER.step, p = patchBuilt.parts.find((x) => rel >= x.address - PATCH && rel < x.address - PATCH + x.size); return p ? p.offset + rel - (p.address - PATCH) : -1; };
  lay0(systemBuilt, defaults(systemBuilt), SYSTEM); mem.set(SYSTEM + BASS, 0);
  for (let i = 0; i < 10; i++) {
    const rows = FW.BLOCKS.gkset, d = new Uint8Array(83); for (const r of rows) d[r[0]] = r[5];
    d.set(init('gkg'), 0); d.set(init('gkb'), GKB); const base = GKSET + i * GKSTEP; blocks.push([base, 83]); d.forEach((v, k) => mem.set(base + k, v));
  }
  for (let i = 0; i < 128; i++) { const a = MAP + i * MAPSTEP; blocks.push([a, 384]); for (let k = 0; k < 384; k++) mem.set(a + k, 0); }
  blocks.push([SETUP, 2]); mem.set(SETUP, 0); mem.set(SETUP + 1, 0);
  lay0(patchBuilt, first, PATCH);
  const has = (a) => mem.has(a) || (isUser(a) && back(a) >= 0);
  const get = (a) => mem.get(a) ?? kept.get(a) ?? first[back(a)];
  const startOf = (a) => (isUser(a) ? patchBuilt.parts.some((p) => (a - USER.at) % USER.step === p.address - PATCH) : blocks.some(([b]) => b === a));
  function load() {
    const [msb, pc] = [mem.get(SETUP), mem.get(SETUP + 1)], user = msb * 128 + pc, preset = (msb - 16) * 128 + pc;
    const own1 = msb < 16 && user < USER.count, list = PRESETS.guitar;
    if (!own1 && !(msb >= 16 && preset < list.length)) return; // nothing there: the patch stays
    for (const p of patchBuilt.parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, own1 ? get(userAt(user) + p.address - PATCH + i) : first[p.offset + i]);
    if (!own1) list[preset].name.padEnd(16).split('').forEach((c, i) => mem.set(PATCH + 1 + i, c.charCodeAt(0)));
  }
  return {
    mem: { has, get }, stores: () => stores, flash: (a) => stored.get(a),
    handle(d) {
      if (d[0] !== 0xf0) return (d[0] & 0xf0) === 0xb0 || (d[0] & 0xf0) === 0xc0 || (d[0] & 0xe0) === 0x80 ? [] : null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return d[2] === 0x10 || d[2] === 0x7f ? [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x53, 0x02, 0, 0, 0, 0, 0, 0, 0xf7]] : [];
      if (!own(d)) return null;
      if (d[2] !== 0x10 && d[2] !== 0x7f) return [];
      if (d[6] === 0x12) {
        const p = parseDt1(d, MODEL);
        if (!p?.ok) return [];
        const a = addrToInt(p.addr), n = p.data.length;
        if (a === STORE) { stores++; for (const k of pending) stored.set(k, kept.get(k)); pending = new Set(); return [dt1(MODEL, 0x10, intToAddr(STORE), [...'EXECUTE'].map((c) => c.charCodeAt(0)))]; }
        p.data.forEach((b, i) => { if (!has(a + i)) return; if (isUser(a + i)) { kept.set(a + i, b); pending.add(a + i); } else mem.set(a + i, b); });
        if (a < SETUP + 2 && a + n > SETUP) load();
        return [];
      }
      if (d[6] !== 0x11) return [];
      const a = addrToInt(Array.from(d.slice(7, 11))), size = addrToInt(Array.from(d.slice(11, 15))), out = [];
      for (let i = 0; i < size;) { // one message a block
        const from = a + i, run = [];
        while (i < size && has(a + i) && (!run.length || !startOf(a + i))) run.push(get(a + i++));
        if (run.length) out.push(dt1(MODEL, 0x10, intToAddr(from), run)); else i++;
      }
      return out;
    },
  };
}

function describe(raw) {
  if (!own(raw)) return null;
  const p = parseDt1(raw, MODEL);
  if (p) { const a = addrToInt(p.addr), w = place(a); return a === STORE ? `${N} ${isStored(raw) ? 'stored the user patches' : 'store the changed user patches'}` : `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${w ? `: ${w.label}` : ''}${p.ok ? '' : ' checksum error'}`; }
  if (raw[6] === 0x11) return `${N} RQ1 ${hex4(addrToInt(Array.from(raw.slice(7, 11))))} size ${addrToInt(Array.from(raw.slice(11, 15)))}`;
  return null;
}
/** A SysEx file split into the memories it holds (Branch Library). */
function libraryItems(msgs) {
  const items = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null;
    const w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
    if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object === 'gk' ? 'gkg' : w.object, name: '', msgs: [] });
    const it = items.get(w.key);
    it.msgs.push(m);
    if (w.object === 'patch' && a === w.base && p.data.length >= 17) it.name = readText(p.data, 1, 16);
    if (w.object === 'gk' && a === w.base && p.data.length >= 8) it.name = readText(p.data, 0, 8);
  }
  return [...items.values()];
}

// ------------------------------------------------------------------ the definition
const TR = gr55Translator(patchBuilt, { unit, modeOf, modelOf });
const parts = (key, d, ctx, base) => writeParts(BUILT[key], d, ctx.deviceId, base);
// OS proof (docs/devices/roland-gr55.md, "Memory"): 18 is RAM; everything in 02 is written into flash memory by the unit itself
const syx = (key, memory) => ({
  init: () => init(key), params: BUILT[key].params, size: BUILT[key].size,
  receive: (raw, data) => { const d = Uint8Array.from(data); return lay(BUILT[key], d, raw) ? d : null; },
  sendAll: { label: `Send to ${N}`, memory, build: (d, ctx) => parts(key, d, ctx).flatMap(withoutHeld) },
  toSyx: (d, ctx) => parts(key, d, ctx).flat(), fromSyx: fromSyx(key), fetch: (api) => fetchParts(api, key),
});
const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
const WHOLE = A('00 00 40 00'); // the OS answers block by block
const nowDump = [{ label: 'Patch', bytes: ask(PATCH, WHOLE), entry: 'What plays now', group: 'What plays now' }];
const settings = [
  { label: 'System and pedals', bytes: ask(SYSTEM, GKSET - SYSTEM) }, { label: 'GK sets', bytes: ask(GKSET, 10 * GKSTEP) },
  ...[0, 64].map((n) => ({ label: `Program map: ${n ? 'bass' : 'guitar'}`, bytes: ask(MAP + n * MAPSTEP, 64 * MAPSTEP) })),
].map((s) => ({ ...s, entry: 'Settings', group: 'Settings' }));
const PER = 30; // ten banks of three to an entry
const userDump = range(USER.count, (i) => { const f = Math.floor(i / PER) * PER, e = `User patches ${patchNo(f)} to ${patchNo(Math.min(f + PER, USER.count) - 1)}`; return { label: `User patch ${patchNo(i)}`, bytes: ask(userAt(i), WHOLE), entry: e, group: e }; });
const gkObject = (key, mode, icon) => ({
  key, page: `GK sets, ${mode}`, icon, label: `GK set (${mode})`, mainlib: false, ...syx(key, true), cols: 3, name: (d) => readText(d, 0, 8), nameField: nameFieldOf(BUILT[key], 8),
  target: { label: 'GK set', title: 'The GK set you edit', options: () => range(10, (i) => [String(i), `GK set ${i + 1}`]), value: () => String(target.gkset), set: (v) => { target.gkset = Number(v); } },
  layout: cardOrder(BUILT[key], ['Pickup', 'Pickup to bridge', 'String sensitivity', 'Playing']),
  note: `How the ${N} reads the GK pickup of an instrument in ${mode.toUpperCase()} mode. The unit keeps each change by itself.`,
});

const def = {
  coverage: 'Edits patches, GK sets, system and pedal settings and the program map. Reads, stores and backs up the 297 user patches. Not covered: audio player and USB memory. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'GUITAR<->BASS', value: 'GUITAR or BASS, as your instrument', where: '[EDIT], SYSTEM tab, OTHER, GUITAR<->BASS', need: 'the right presets and modeling tones.', more: 'Each mode has its own presets and user patches. The editor shows the mode and cannot change it.' },
  ],
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  deviceId: false, // the OS answers to 10 and 7F; no setting changes it
  keyboard: false, // the OS takes no notes (MIDI Implementation Chart: Note Number, recognized: x)
  minGap: 20,
  gapAfter: (raw) => {
    const p = own(raw) && raw[6] === 0x12 ? parseDt1(raw, MODEL) : null, a = p?.ok ? addrToInt(p.addr) : null;
    return a === null ? 0 : a < SETUP + 2 && a + p.data.length > SETUP ? 500 : a === STORE ? 2000 : 0;
  },
  speedTest: { target: { object: 'patch', label: 'Patch' } },
  describe, simulate, libraryItems, skipOnSend, tidySend, sendQuestion,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x53 && raw[7] === 0x02,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: own, isRequest: (raw) => own(raw) && raw[6] === 0x11,
  fullDump: [...settings, ...nowDump, ...userDump],
  objects: [
    {
      key: 'patch', page: 'Patch', icon: '▦', label: 'Patch', autoLoad: true, ...syx('patch', false),
      setName: (d, name) => byteName({ at: 1, length: 16 }).set(d, name), toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
      sections: [
        { key: 'common', label: 'Common' }, { key: 't0', label: 'PCM tone 1' }, { key: 't1', label: 'PCM tone 2' }, { key: 'model', label: 'Modeling tone' }, { key: 'amp', label: 'Amp' },
        { key: 'mod', label: 'MOD' }, { key: 'mfx', label: 'MFX' }, { key: 'fx', label: 'Delay, chorus, reverb, EQ' }, { key: 'ctl', label: 'Controllers' }, { key: 'asg', label: 'Assigns' },
      ],
      cols: 3, name: nameOf, nameField: nameFieldOf(patchBuilt, 17, { ...byteName({ at: 1, length: 16 }) }),
      groupInfo: { Filter: { envelope: false }, Amplifier: { envelope: false }, 'Pitch envelope': { envelope: false }, 'Strings 2 to 6': { note: 'Not on the panel of the unit.' } },
      layout: cardOrder(patchBuilt, ['Patch', 'Normal pickup', 'Structure', 'Alternate tuning', 'V-LINK', 'PCM tone', 'Filter', 'Amplifier', 'Modeling tone', 'Sound', 'Pitch envelope', 'LFO 1', 'LFO 2', 'String levels', '12 strings', 'Noise suppressor', 'Strings 2 to 6', 'MOD', 'MFX', 'Delay', 'Chorus', 'Reverb', 'EQ', ...CONTROLS.map((c) => c[1])]),
      note: `The patch you play now. Changes apply at once. Store puts it into a user patch of the ${N}.`,
      warning: (ctx) => (ctx?.data?.patch && ctx.loaded?.has?.('patch') && otherMode(ctx.data.patch) ? `This patch is for ${MODES[modeOf(ctx.data.patch)].toUpperCase()} mode; the ${N} is in ${MODES[unit.mode].toUpperCase()} mode.` : ''),
      slots,
    },
    gkObject('gkg', 'guitar', '◇'), gkObject('gkb', 'bass', '◆'),
    {
      key: 'map', page: 'Program map', icon: '≡', label: 'Program map', mainlib: false, ...syx('map', true), cols: 4, namesFrom: ['patch'],
      sections: range(8, (i) => ({ key: `m${i}`, label: `Programs ${16 * i + 1} to ${16 * i + 16}` })),
      target: { label: 'Bank', title: 'The bank select MSB whose programs you edit', options: () => range(128, (i) => [String(i), `${i < 64 ? 'Guitar' : 'Bass'}: MSB ${i & 63}`]), value: () => String(target.map), set: (v) => { target.map = Number(v); } },
      note: 'The patch each program change selects. It counts with MAP SELECT on PRG (System page). The unit keeps each change by itself.',
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, ...syx('system', true), cols: 3,
      sections: [{ key: 'system', label: 'System' }, { key: 'ctl', label: 'Pedals and GK controls' }], layout: cardOrder(systemBuilt, ['General', 'MIDI', 'Guitar to MIDI', 'USB and audio player', 'Tuner', ...CONTROLS.map((c) => c[1])]),
      note: 'The unit keeps each change by itself. The pedal functions here replace those of a patch, except PATCH SETTING.',
    },
  ],
  requests: [...settings, ...nowDump],
  templates: [],
};

export default def;
export const _test = { BUILT, PRESETS, TARGET_LIST, SOUND, SETUP, SYSTEM, CONTROL, GKSET, GKSTEP, MAP, MAPSTEP, PATCH, USER, STORE, BASS, MODE, GKB, MFX, MOD, unit, target, defaults, init, place, userAt, patchNo, setupBytes, selectMsgs, selectPatch, writeParts, withoutHeld, skipOnSend, tidySend, toneIndex, toneBytes, mfxType, modType, modelOf, isStored, mapChoices, targetText };
