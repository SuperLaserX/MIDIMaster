// The Roland MC-909 and MC-808: one editor, made for a unit by mcUnit({...}) from the parameter tables of its own OS
// (cfg.fw, roland-mc909-fw.js, roland-mc808-fw.js). The sounds are the XV family's blocks (roland-xv-map.js, roland-xv-build.js), but the effects belong to the
// pattern, not to the sounds: MFX1, MFX2, reverb and compressor serve all 16 parts. docs/devices/roland-mc909.md has the address map.
//
// The 16 parts receive on the MIDI channels 1-16. Each part's sound is chosen by three bytes (bank MSB, LSB, program). The unit answers
// requests for its user memories. The MC-909 refuses writes to them: a sound goes to a part, and [WRITE] on the unit keeps it. The MC-808 takes them
// in its PC Mode (cfg.pcMode, roland-mc808-pcmode.js), and its samples have a page (cfg.samples, roland-sample-audio.js).

import { readText, readParam } from '../../core/model/memmap.js';
import { rq1, dt1, readBlock, intToAddr, addrToInt, parseDt1, isDamaged, DAMAGED } from '../../core/midi/roland.js';
import { categoryFromRoland } from '../../core/mainlib/categories.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { byteName, charRange, paramChanges } from '../generic/namefield.js';
import { addUnit, noteName, num3, srxLabel, SRX_TITLES } from './roland-xv-map.js';
import { xvBlocks, rangeEnds, TONE_CARDS, ENVELOPES, NAME_HELP } from './roland-xv-build.js';
import { xvTranslator, setXvName } from './roland-xv-translate.js';
import { clamp, tidy } from './translate-helpers.js';
import { SRX_BANKS, WRITTEN, sentence, by, waveChoice } from './roland-fantom.js';
import { patternPage } from './roland-mc909-pattern.js';
import { pcMode, SAVE, PC_MODE, PC_ANSWER } from './roland-mc808-pcmode.js';
import { SAMPLE_SIZE } from './roland-mc808-samples.js';
import { samplesWithAudio, simulatedAudio } from './roland-sample-audio.js';
import { unitNames } from './roland-mc909-names.js';

const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex4 = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const PARTS = 16;
const PADS = range(16, (i) => 59 + i); // the velocity pads: B3 to D5
const padName = (i) => `Pad ${i + 1} ${noteName(PADS[i])}`;
// what the maker's rhythm sets have on the pads (three kicks, three snares, rim, clap, three toms, hi-hats, crash, ride), as General MIDI notes
const PAD_DRUMS = [[35, 36], [35, 36], [35, 36], [38, 40], [38, 40], [38, 40], [37], [39], [41, 43, 45], [45, 47, 48], [48, 50, 47], [42], [44], [46], [49, 55, 57, 52], [51, 53, 59]];

const SETUP = A('01 00 00 00'), SYSTEM = A('02 00 00 00'), PART_INFO = A('10 00 00 00');
const RHYTHM_AT = A('00 10 00 00'), KEYS_AT = A('00 00 5C 00'); // a part's rhythm set above its patch; its first pad above that
const partSound = (p) => A('11 00 00 00') + p * A('00 20 00 00');
const ARP = A('15 00 00 00'), CHORD = A('18 00 00 00');
const COMMAND = 0x0f; // first address byte of commands: none of a file is ever sent
const QUICK = 0x5d; // model ID of the knob messages: F0 41 dev 5D 12 aa bb data mask sum F7
/** Knob message of a patch (address low byte): the parameters it sets; the mask says in which tones. */
const QUICK_TONE = {
  0x01: 'Tone pan', 0x02: 'Random pan depth', 0x05: 'P-env depth', 0x06: 'P-env time 1', 0x07: 'P-env time 3', 0x08: 'P-env level 3', 0x09: 'P-env time 4',
  0x0a: 'Filter type', 0x0b: 'Cutoff frequency', 0x0c: 'Resonance', 0x0d: 'F-env depth', 0x0e: 'F-env time 1', 0x0f: 'F-env time 3', 0x10: 'F-env level 3', 0x11: 'F-env time 4',
  0x12: 'A-env time 1', 0x13: 'A-env time 3', 0x14: 'A-env level 3', 0x15: 'A-env time 4', 0x17: 'LFO1 rate', 0x18: 'LFO1 pitch depth', 0x19: 'LFO1 filter depth', 0x1a: 'LFO1 level depth',
};
const QUICK_COMMON = { 0x00: 'Patch level', 0x03: 'Coarse tune', 0x04: 'Fine tune' };
const QUICK_KEY = { ...QUICK_TONE, 0x00: 'Key level', 0x01: 'Key pan', 0x03: 'Coarse tune' };
const SYNTH = { saw: 'Synth Saw', square: 'JP-6 Square', pulse: 'JP8PLS25 HD', triangle: 'MG Triangle', sine: 'Sine', noise: 'P5 Noise' };

const OWN_WRITTEN = {
  'Arpeggio Grid': WRITTEN['Arp/Ptn Grid'], 'Arpeggio Motif': ['UP (L)', 'UP (L&H)', 'UP (_)', 'DOWN (L)', 'DOWN (L&H)', 'DOWN (_)', 'UP&DOWN (L)', 'UP&DOWN (L&H)', 'UP&DOWN (_)', 'RANDOM (L)'],
  'Arpeggio Duration': ['30%', '40%', '50%', '60%', '70%', '80%', '90%', '100%', '120%', 'FULL'],
};

/** The unit's tables as roland-xv-map.js takes them. */
function unitBlocks({ TEXTS, ROWS, FX_TYPES }, waveTypes) {
  const texts = TEXTS.map((l) => (Array.isArray(l) ? l : l.split('|')));
  // "---" in a list is no choice: not offered
  const look = (l, min) => { if (typeof l !== 'number') return l; const t = texts[l]; return t.some((s) => !s || s === '---') ? t.map((s, i) => [min + i, s]).filter(([, s]) => s && s !== '---') : t; };
  const name = (s) => s.replace(/^(.* )?Name (\d+)$/, 'Name $2').replace(/^(Unison) (.)(.*)$/, (_, u, c, rest) => `${u} ${c.toLowerCase()}${rest.toLowerCase()}`);
  const row = ([n, bytes, min, max, def, l]) => [name(n), bytes, min, max, def, OWN_WRITTEN[n] ?? (/Group Type$/.test(n) ? waveTypes : look(l, min))];
  const fx = (list) => list.map((t) => ({ ...t, p: t.p.map((x) => [...x.slice(0, 5), look(x[5], x[2]), ...x.slice(6)]) }));
  const rows = Object.fromEntries(Object.entries(ROWS).map(([k, l]) => [k, l.map(row)]));
  const heads = { mfx1: ['MFX1 type', 'MFX1 reverb send', 'MFX1 output'], mfx2: ['MFX2 type', 'MFX2 reverb send'], reverb: ['Reverb type'] };
  for (const [k, list] of Object.entries(heads)) if (rows[k]) list.forEach((s, i) => { rows[k][i] = [s, ...rows[k][i].slice(1)]; });
  const mfx = fx(FX_TYPES.mfx);
  return {
    rows, fxBlocks: { mfx1: 'mfx1', mfx2: 'mfx2', reverb: 'mcReverb' },
    types: { mfx1: mfx.slice(0, ROWS.mfx1[0][3] + 1), mfx2: mfx, mcReverb: fx(FX_TYPES.reverb) },
    shape: { mfx1: { name: 'MFX1', first: 3, params: 32, place: 3 }, mfx2: { name: 'MFX2', first: 2, params: 32, place: 3 }, mcReverb: { name: 'Reverb', first: 1, params: 20, place: 3 } },
    cards: {
      setup: by([[/^(Compressor|MFX\d|Reverb) Switch$/, 'Effects'], [/^Arpeggio/, 'Arpeggio'], [/^Chord/, 'Chord'], [/./, 'Pads and D Beam']], ROWS.setup),
      sysCommon: by([[/^Receive/, 'MIDI'], [/./, 'Tuning and level']], ROWS.sysCommon),
      mastering: by([[/^(Low|Mid|High) band/, (s) => `${s} band`], [/./, 'Mastering']], ROWS.mastering),
      sysCtl: by([[/^Transmit/, 'MIDI'], [/^D Beam 1 (?!Solo)/, 'D Beam 1'], [/^D Beam 2/, 'D Beam 2'], [/^D Beam 1/, 'D Beam 1'], [/^D Beam/, 'D Beam'], [/^TTE/, 'Turntable emulation'], [/./, 'Pads']], ROWS.sysCtl),
      patch: (i) => (i >= 78 ? 'Unison' : undefined), tone: (i) => (i === 125 ? 'LFO 1' : i === 126 ? 'LFO 2' : undefined),
      mcPart: by([[/^(Receive|Part Auto)/, 'MIDI and sync'], [/Bank|Program/, 'Sound'], [/Tune$/, 'Tuning'], [/./, 'Level and output']], ROWS.mcPart),
      mcArp: () => 'Arpeggio',
    },
  };
}

/** Banks of a kind of sound: [{label, msb, lsb, from, count, user, card, board, known: names}]. */
function banksOf(fw, B) {
  const list = (s) => s.split('|');
  // letters: the unit counts its user memories A001 - H128
  const user = (kind) => range(Math.ceil(B.user[kind] / 128), (i) => ({ label: B.letters ? `USER ${'ABCDEFGH'[i]}` : `USER${B.user[kind] > 128 ? ` ${i * 128 + 1}-${i * 128 + 128}` : ''}`, msb: B.msb[kind], lsb: i, from: i * 128, first: B.letters ? 0 : i * 128, count: Math.min(128, B.user[kind]), user: true }));
  const cards = (kind) => user(kind).map((b) => ({ ...b, label: b.label.replace('USER', 'CARD'), lsb: 32 + b.lsb, user: false, card: true }));
  const srx = (msb) => (!msb ? [] : Object.entries(SRX_BANKS).flatMap(([id, l]) => l.map((lsb, k) => ({ label: `${srxLabel(Number(id))}${l.length > 1 ? ` ${k * 128 + 1}-${k * 128 + 128}` : ''}`, msb, lsb, from: k * 128, count: 128, board: Number(id) }))));
  // a sample chosen as the sound of a part
  const samples = ([label, msb, n, card]) => range(Math.ceil(n / 128), (i) => ({ label: `${label} ${i * 128 + 1}-${Math.min(n, i * 128 + 128)}`, msb, lsb: i, from: i * 128, count: Math.min(128, n - i * 128), sample: true, card }));
  const fixed = (label, msb, lsb, names) => ({ label, msb, lsb, from: 0, count: names.length, known: names });
  return {
    patch: [...user('patch'), ...Object.entries(fw.SOUNDS.patch).map(([k, s], i) => fixed(`PRESET ${k}`, B.msb.patch, 64 + i, list(s))), ...cards('patch'), ...srx(B.srx?.patch), ...(B.samples ?? []).flatMap(samples)],
    rhythm: [...user('rhythm'), ...(fw.SOUNDS.rhythm ? [fixed('PRESET', B.msb.rhythm, 64, list(fw.SOUNDS.rhythm))] : []), ...cards('rhythm'), ...srx(B.srx?.rhythm)],
  };
}

/**
 * cfg: { id, name, sysex (model ID bytes), identity (reply bytes after 41), answers(bytes): is a reply this unit's?, fw, unitSetup, coverage,
 *   banks: { msb: {patch, rhythm}, user: {patch, rhythm: how many}, srx: {patch, rhythm} or none,
 *   letters: user banks A, B, ...; samples: [[label, msb, how many, on the card]] }, waveTypes: names by wave group type,
 *   user: { kind: [first address, distance, how many] }, sync: how the unit's own sequencer is made to follow, keyboard: the setting that
 *   lets the parts be played on their channels, pattern: { note, save }: how a pattern gets to the unit, pcMode: user memories can be written (the
 *   MC-808's PC Mode), samples: the unit has the sample messages,
 *   sampleGroups: wave group IDs with samples, wholeNames, board: roland-mc909-names.js }
 */
export function mcUnit(cfg) {
  const { name: N, id, sysex: MODEL, fw } = cfg;
  addUnit(id, unitBlocks(fw, cfg.waveTypes));
  const BANKS = banksOf(fw, cfg.banks);
  const WAVES = [fw.WAVES_A];
  const USER = Object.fromEntries(Object.entries(cfg.user).map(([k, [a, s, n]]) => [k, [A(a), A(s), n]]));
  const CHORDS = fw.SOUNDS.chord.split('|');
  const userAddress = (kind, i) => USER[kind][0] + i * USER[kind][1];

  // ------------------------------------------------------------------ names of banks and numbers
  const bankIndex = (kind, msb, lsb) => BANKS[kind].findIndex((b) => b.msb === msb && b.lsb === lsb);
  const kindOfBank = (msb, lsb) => ['patch', 'rhythm'].find((k) => bankIndex(k, msb, lsb) >= 0) ?? null;
  const scanned = (ctx, kind, b) => ctx?.settings?.mcNames?.[`${kind} ${b.msb}/${b.lsb}`] ?? null;
  const soundName = (kind, b, i, ctx) => b.known?.[i] ?? (b.user ? ctx?.names?.[kind]?.get(`${BANKS[kind].indexOf(b)}:${i}`) : scanned(ctx, kind, b)?.[i]) ?? '';
  function bankOptions(kinds, now) {
    const out = kinds.flatMap((k) => BANKS[k].map((b) => [b.msb * 128 + b.lsb, `${kinds.length > 1 && k === 'rhythm' ? 'Rhythm ' : ''}${b.label}`]));
    return out.some(([v]) => v === now) ? out : [...out, [now, `Bank ${now >> 7}/${now & 127}`]];
  }
  function programOptions(kinds, msb, lsb, now, ctx) {
    const kind = kinds.find((k) => bankIndex(k, msb, lsb) >= 0);
    const b = kind && BANKS[kind][bankIndex(kind, msb, lsb)];
    const list = range(b?.count ?? 128, (i) => [i, `${num3((b?.first ?? b?.from ?? 0) + i + 1)} ${b ? soundName(kind, b, i, ctx) : ''}`.trim()]);
    return list.some(([v]) => v === now) ? list : [...list, [now, num3(now + 1)]];
  }
  const srxType = cfg.waveTypes.indexOf('SRX');
  const NAMES = unitNames({ N, MODEL, groups: cfg.sampleGroups, sampleType: cfg.waveTypes.indexOf('SAMPLE'), whole: cfg.wholeNames, board: cfg.board });
  const wave = NAMES.withNames(waveChoice(WAVES, cfg.waveTypes, ['INT'], {
    srx: srxType, ...(srxType > 0 ? { [srxType]: Object.keys(SRX_TITLES).map((k) => [Number(k), srxLabel(k)]) } : {}), [cfg.waveTypes.indexOf('SAMPLE')]: [[1, 'PRESET'], [2, 'USER'], [3, 'CARD']], first: { [cfg.waveTypes.indexOf('SAMPLE')]: 2 },
  }));
  const { build, soundPicker, defaults: first, cardOrder, nameFieldOf } = xvBlocks({ sysex: MODEL, model: id, caps: { wave }, bankOptions, programOptions });

  // ------------------------------------------------------------------ objects
  const target = { patch: 0, rhythm: 9 }; // the part whose sound each page edits: part 10 has the rhythm set in most patterns
  const PB = partSound(0), RB = PB + RHYTHM_AT;
  const patchBuilt = build([
    { fw: 'patch', key: 'p', address: PB, section: 'common' }, { fw: 'tmt', key: 'm', address: PB + A('00 00 10 00'), section: 'tmt' },
    ...range(4, (n) => ({ fw: 'tone', key: `t${n}`, address: PB + A('00 00 20 00') + n * A('00 00 02 00'), section: `t${n}` })),
  ], (a) => a - PB + partSound(target.patch));
  const rhythmBuilt = build([
    { fw: 'rhythm', key: 'r', address: RB, section: 'common' },
    ...PADS.map((k, i) => ({ fw: 'key', key: `k${k}`, address: RB + KEYS_AT + i * A('00 00 02 00'), section: `k${k}` })),
  ], (a) => a - PB + partSound(target.rhythm));
  for (const built of [patchBuilt, rhythmBuilt]) rangeEnds(built, MODEL);
  const partLabel = (l) => sentence(l.replace(/^Part (?=[A-Z])/, ''));
  const partsBuilt = build([
    { fw: 'reserve', key: 'v', address: PART_INFO, section: 'common', group: 'Voice reserve', label: (l) => l.replace('Voice Reserve', 'Part') },
    { fw: 'mfx1', key: 'x', address: PART_INFO + A('00 00 02 00'), section: 'mfx', group: 'MFX1' },
    { fw: 'mfx2', key: 'y', address: PART_INFO + A('00 00 04 00'), section: 'mfx', group: 'MFX2' },
    { fw: 'reverb', key: 'r', address: PART_INFO + A('00 00 06 00'), section: 'mfx', group: 'Reverb' },
    { fw: 'comp', key: 'c', address: PART_INFO + A('00 00 08 00'), section: 'mfx', group: 'Compressor and EQ', label: (l) => sentence(l.replace(/^Comp /, '')) },
    { fw: 'ext', key: 'e', address: PART_INFO + A('00 00 0A 00'), section: 'common', group: 'External input', label: (l) => sentence(l.replace(/^External /, '')) },
    ...range(PARTS, (n) => ({ fw: 'mcPart', key: `p${n}`, address: PART_INFO + A('00 00 20 00') + n * 128, section: `p${n}`, label: partLabel })),
  ]);
  const PART = partsBuilt.parts.filter((p) => p.fw === 'mcPart');
  for (const part of PART) soundPicker(partsBuilt, part, 1, ['patch', 'rhythm'], ['Bank', 'Sound']);
  // the last output (each pad's own) is only for a rhythm set: the OS refuses it for a patch
  for (const p of partsBuilt.params) if (p.block === 'mcPart' && p.label === 'Output select') {
    const list = p.options.map((o, i) => (Array.isArray(o) ? o : [i, o])), at = PART.find((q) => p.offset >= q.offset && p.offset < q.offset + q.size).offset + 1;
    Object.assign(p, { options: undefined, rhythmOnly: p.max, dynamic: (d) => ({ options: list.filter(([v]) => v < p.max || d[p.offset] === v || kindOfBank(d[at], d[at + 1]) === 'rhythm').map(([v, s]) => [v, v === p.max ? 'RHYTHM' : s]) }) });
  }
  const sysBuilt = build([
    { fw: 'setup', key: 's', address: SETUP, section: 'setup', label: sentence },
    { fw: 'sysCommon', key: 'g', address: SYSTEM, section: 'system', label: sentence },
    { fw: 'mastering', key: 'm', address: SYSTEM + A('00 00 02 00'), section: 'mastering', label: sentence },
    ...range(PARTS, (n) => ({ fw: 'partTune', key: `u${n}`, address: SYSTEM + A('00 00 10 00') + n * 128, section: 'tune', group: `Part ${n + 1}`, label: (l) => l.replace(/^Scale Tune for /, '') })),
    { fw: 'sysCtl', key: 'k', address: SYSTEM + A('00 00 40 00'), section: 'ctl', label: sentence },
  ]);
  soundPicker(sysBuilt, sysBuilt.parts.at(-1), 3, ['patch'], ['Solo synth bank', 'Solo synth patch']);
  const arpBuilt = build([{ fw: 'mcArp', key: 'c', address: ARP, section: 'notes', label: sentence },
    ...range(16, (n) => ({ fw: 'arpNote', key: `n${n}`, address: ARP + A('00 00 10 00') + n * 128, section: 'notes', group: `Note ${n + 1}`, label: (l) => sentence(l).replace(/^Step(\d+) data$/, 'Step $1') }))]);
  for (const p of arpBuilt.params) {
    if (p.label === 'Original note') Object.assign(p, { label: 'Note', format: (v) => (v > 127 ? 'OFF' : noteName(v)) });
    else if (/^Step \d/.test(p.label)) p.format = (v) => (v > 127 ? 'TIE' : v ? String(v) : '-');
  }
  const chordBuilt = build([{ fw: 'chord', key: 'c', address: CHORD, section: 'notes', label: (l) => l.replace(/^Chord Note(\d+)$/i, (_, n) => noteName(n - 1)) }]);
  for (const p of chordBuilt.params) p.group = `Octave ${Math.floor(p.offset / 12) - 1}`;

  const sysParam = (...labels) => { const p = sysBuilt.params.find((q) => labels.some((l) => q.label.toLowerCase() === l.toLowerCase())); if (!p) throw new Error(`${N}: no ${labels[0]}`); return p; };
  const ARP_NO = sysParam('Arpeggio patch style', 'Arpeggio style'), ARP_BANK = sysParam('Arpeggio patch group', 'Arpeggio group'), CHORD_NO = sysParam('Chord form'), CHORD_BANK = sysParam('Chord group');
  Object.assign(ARP_NO, { label: 'Arpeggio Style' }); Object.assign(ARP_BANK, { label: 'Arpeggio Bank' }); Object.assign(CHORD_BANK, { label: 'Chord Bank', relayout: true });
  Object.assign(ARP_NO, { options: range(128, (i) => [i, num3(i + 1)]), format: undefined, program: true, control: 'select' });
  Object.assign(CHORD_NO, { format: undefined, options: undefined, program: true, dynamic: (d) => { const v = d[CHORD_NO.offset], n = d[CHORD_BANK.offset] ? CHORDS.length : USER.chord[2]; return { options: range(Math.max(n, v + 1), (i) => i).filter((i) => i < n || i === v).map((i) => [i, `${num3(i + 1)} ${d[CHORD_BANK.offset] ? CHORDS[i] ?? '' : ''}`.trim()]) }; } });

  // the first sound of a kind that is always there
  const FIRST = Object.fromEntries(['patch', 'rhythm'].map((k) => { const b = BANKS[k].find((x) => x.known) ?? BANKS[k][0]; return [k, [b.msb, b.lsb, 0]]; }));
  const TONE1 = patchBuilt.params.find((p) => p.section === 'tmt' && /^Tone 1 switch$/i.test(p.label));
  const defaults = (built) => {
    const d = first(built);
    if (built === patchBuilt) d[TONE1.offset] = 1; // a new patch can be heard
    if (built === partsBuilt) d.set(FIRST.rhythm, PART[9].offset + 1); // part 10 with a rhythm set
    return d;
  };
  const BUILT = { system: sysBuilt, patch: patchBuilt, parts: partsBuilt, rhythm: rhythmBuilt, arp: arpBuilt, chord: chordBuilt };
  const LABEL = { system: 'System', patch: 'Patch', parts: 'Parts and effects', rhythm: 'Rhythm set', arp: 'Arpeggio', chord: 'Chord' };
  const NAMED = { patch: true, rhythm: true };
  const nameOf = (d) => readText(d, 0, 12);

  // ------------------------------------------------------------------ reading and writing
  const read = (api, a, size, opts) => readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(a), size, opts);
  const whereIs = (built, base) => (part) => (base === undefined ? built.rebase(part.address) : base + part.address - built.parts[0].address);
  const chooser = (kind) => PART[target[kind]].address + 1;
  async function fetchParts(api, built, base) {
    const kind = base === undefined && (built === patchBuilt ? 'patch' : built === rhythmBuilt ? 'rhythm' : null);
    if (kind) {
      const [msb, lsb] = await read(api, chooser(kind), 3);
      const is = kindOfBank(msb, lsb);
      if (is && is !== kind) throw new Error(`Part ${target[kind] + 1} plays ${is === 'rhythm' ? 'a rhythm set' : 'a patch'} now. Choose another part under Edit, or load a ${kind === 'patch' ? 'patch' : 'rhythm set'} from the list.`);
    }
    const out = defaults(built), at = whereIs(built, base);
    for (const part of built.parts) out.set(await read(api, at(part), part.size), part.offset);
    return out;
  }
  /** A block in messages of up to 128 bytes, never cut inside a value. */
  function writeParts(built, d, dev, base) {
    const inside = built.inside ??= new Set(built.params.flatMap((p) => range((p.nibbles || 1) - 1, (i) => p.offset + i + 1)));
    return built.parts.flatMap((part) => {
      const [to, end, out] = [whereIs(built, base)(part), part.offset + part.size, []];
      for (let at = part.offset; at < end;) {
        let next = Math.min(end, at + 128);
        while (next < end && inside.has(next)) next--;
        out.push(dt1(MODEL, dev, intToAddr(to + at - part.offset), Array.from(d.slice(at, next))));
        at = next;
      }
      return out;
    });
  }
  /** Lay a DT1 over an object's data; base: where the object lies in a file. */
  function lay(built, d, raw, base) {
    const p = parseDt1(raw, MODEL);
    if (!p?.ok) return false;
    const a = addrToInt(p.addr);
    let hit = false;
    for (const part of built.parts) {
      const k = a - whereIs(built, base)(part);
      for (let i = Math.max(0, -k); i < p.data.length && k + i < part.size; i++) { d[part.offset + k + i] = p.data[i]; hit = true; }
    }
    return hit;
  }
  /** A knob turned on the unit: F0 41 dev 5D 12 aa bb value mask sum F7. aa: 00 + part patch, 20 + part rhythm set, 40 + part sequencer. */
  function parseQuick(raw) {
    if (raw?.length !== 11 || raw[0] !== 0xf0 || raw[1] !== 0x41 || raw[3] !== QUICK || raw[4] !== 0x12 || (raw.slice(5, 10).reduce((s, b) => s + b, 0) & 127)) return null;
    return { kind: ['patch', 'rhythm', 'mute'][raw[5] >> 5], part: raw[5] & 15, at: raw[6], value: raw[7], mask: raw[8] };
  }
  const byLabel = Object.fromEntries(['patch', 'rhythm'].map((k) => [k, new Map(BUILT[k].params.map((p) => [`${p.section}|${p.index}`, p]))]));
  const rowIndex = (kind, block, label) => BUILT[kind].params.find((p) => p.block === block && p.label.toLowerCase() === label.toLowerCase())?.index;
  function layQuick(kind, d, q) {
    if (q.kind !== kind || q.part !== target[kind]) return false;
    let hit = false;
    const put = (section, block, label) => {
      const i = label === undefined ? undefined : rowIndex(kind, block, label), p = i === undefined ? null : byLabel[kind].get(`${section}|${i}`);
      if (!p || q.value < p.min || q.value > p.max) return;
      if (p.nibbles) for (let k = p.nibbles - 1, v = q.value; k >= 0; k--) { d[p.offset + k] = v & 15; v >>= 4; } else d[p.offset] = q.value;
      hit = true;
    };
    if (kind === 'rhythm') for (const k of PADS) put(`k${k}`, 'key', QUICK_KEY[q.at]);
    else if (QUICK_COMMON[q.at]) put('common', 'patch', QUICK_COMMON[q.at]);
    else for (const n of [0, 1, 2, 3]) if (q.mask >> n & 1) put(`t${n}`, 'tone', QUICK_TONE[q.at]);
    return hit;
  }
  /** The object an address belongs to and where that object starts. */
  function place(a) {
    const [aa, bb] = [a >> 21, (a >> 14) & 127];
    if ((aa === 1 || aa === 2) && bb === 0) return { object: 'system', base: SETUP, key: 'sys', label: 'System' };
    if (aa === 0x10 && bb === 0) return { object: 'parts', base: PART_INFO, key: 'parts', label: 'Parts and effects' };
    if (aa >= 0x11 && aa <= 0x14) {
      const low = bb & 31, kind = !low ? 'patch' : low === 16 || low === 17 ? 'rhythm' : null;
      if (!kind) return null;
      const base = (aa << 21) + ((bb >> 5) << 19) + (kind === 'rhythm' ? RHYTHM_AT : 0);
      return { object: kind, base, key: `${kind}${base}`, label: `${LABEL[kind]} of part ${(aa - 0x11) * 4 + (bb >> 5) + 1}` };
    }
    if (aa === 0x15 && bb === 0) return { object: 'arp', base: ARP, key: 'tarp', label: 'Arpeggio being played' };
    if (aa === 0x18 && bb === 0) return { object: 'chord', base: CHORD, key: 'tchord', label: 'Chord being played' };
    for (const [kind, [at, step, n]] of Object.entries(USER)) {
      const i = Math.floor((a - at) / step);
      if (i >= 0 && i < n) return { object: kind, base: at + i * step, key: `u${kind}${i}`, label: `User ${LABEL[kind].toLowerCase()} ${num3(i + 1)}` };
    }
    return null;
  }
  const parsed = (m) => parseDt1(Uint8Array.from(m), MODEL);
  const isCommand = (m) => parsed(m)?.addr[0] === COMMAND;
  const isUser = (m) => { const p = parsed(m); return !!p?.ok && p.addr[0] >= 0x20; };
  // reserved bytes come back as 0: only those that mean something are compared
  const usedBytes = (kind) => BUILT[kind].usedAt ??= [...new Set(BUILT[kind].params.filter((p) => !p.hidden || p.group === 'Name').flatMap((p) => range(p.nibbles || 1, (i) => p.offset + i)))];
  const PC = cfg.pcMode ? pcMode({
    N, MODEL, LABEL, isUser, usedBytes, read, parts: (kind) => BUILT[kind].parts, fetchMemory: (api, kind, i) => fetchParts(api, BUILT[kind], userAddress(kind, i)),
    fetchAt: (api, w) => fetchParts(api, BUILT[w.object], w.base), writeAt: (ctx, w, d) => writeParts(BUILT[w.object], d, ctx.deviceId, w.base), nameOf: (w, d) => (NAMED[w.object] ? nameOf(d).trim() : ''),
    memoryAt: (a) => { const w = place(a); return w?.key.startsWith('u') ? w : null; },
  }) : null;
  const tidySend = (msgs, ctx) => { const out = msgs.filter((m) => !isCommand(m) && !isDamaged(m, MODEL) && (PC || !isUser(m))); return PC && out.some(isUser) ? PC.keep(ctx, out) : out; };
  /** Store, for a user memory (where the unit takes writes to them). */
  const storing = (kind, number, isUserBank, label) => (PC ? {
    writable: isUserBank,
    store: (bank, i, ctx, data) => PC.keep(ctx, writeParts(BUILT[kind], data, ctx.deviceId, userAddress(kind, number(bank, i)))),
    stored: (api, bank, i, data) => PC.stored(api, kind, number(bank, i), data),
    storeQuestion: (bank, i) => PC.storeQuestion(label(bank, i)),
  } : { writable: () => false });
  const fromSyx = (built, kind) => (msgs) => {
    const d = defaults(built);
    let base = null;
    for (const m of msgs) {
      const p = parseDt1(m, MODEL);
      const w = p?.ok && place(addrToInt(p.addr));
      if (w && w.object === kind && (base === null || w.base === base) && lay(built, d, m, w.base)) base = w.base; // the first one of a dump
    }
    return base === null ? null : d;
  };

  // ------------------------------------------------------------------ selecting a sound
  const bytesOf = (b, i) => [b.msb, b.lsb, i];
  function selectMsgs(ctx, kind, b, i) {
    if (ctx?.loaded?.has('parts')) ctx.data.parts.set(bytesOf(b, i), PART[target[kind]].offset + 1);
    return [dt1(MODEL, ctx.deviceId, intToAddr(chooser(kind)), bytesOf(b, i))];
  }
  const soundAt = (kind) => partSound(target[kind]) + (kind === 'rhythm' ? RHYTHM_AT : 0);
  const readName = (api, a, opts) => read(api, a, 12, opts).then((d) => readText(d, 0, 12));
  const MARK = 'reading name'; // written over the name first: a sound that is not there leaves it
  async function loadedName(api, kind, ms) {
    const t0 = Date.now();
    for (;;) {
      await sleep(api.g?.demo ? 0 : 150);
      const n = await readName(api, soundAt(kind), { timeout: 600, retries: 1 }).catch(() => MARK);
      if (n.trim() !== MARK) return n;
      if (Date.now() - t0 > ms) return null;
    }
  }
  async function trySound(api, kind, b, i, ms) {
    api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(soundAt(kind)), Array.from(MARK, (c) => c.charCodeAt(0))));
    api.send(selectMsgs(api.ctx, kind, b, i));
    return loadedName(api, kind, api.g?.demo ? 0 : ms);
  }
  async function selectSound(api, kind, b, i) {
    const n = await trySound(api, kind, b, i, 3000);
    if (n === null) throw new Error(`The ${N} did not load ${b.label} ${num3(b.from + i + 1)}.${b.card ? ' Is a memory card with this bank inserted?' : b.board ? ' Is this board installed?' : ''}`);
    return n;
  }
  /** Names of a card or a board: its sounds are selected one after the other; then what was there comes back, with its edits. */
  async function scanBank(api, kind, bank, onName, stop) {
    const b = BANKS[kind][bank];
    if (PC && !b.sample) { // a whole bank in one answer, a memory card's too (0F 00 03 / 04, also not in the manual)
      const names = await PC.bankNames(api, kind, b);
      if (!names.length) { api.toast(`Nothing answers in ${b.label}.`, 'warn'); return; }
      range(b.count, (i) => onName(i, names[i] ?? ''));
      if (!b.user) api.g.host.device.update({ mcNames: { ...(api.ctx.settings?.mcNames || {}), [`${kind} ${b.msb}/${b.lsb}`]: names } });
      return;
    }
    if (b.sample) {
      const names = await NAMES.sampleNames(api, b.card ? 3 : 2, b.from, b.count, stop);
      if (stop?.()) return;
      if (!names.some(Boolean)) api.toast(`Nothing answers in ${b.label}.`, 'warn');
      names.forEach((n, i) => onName(i, n));
      api.g.host.device.update({ mcNames: { ...(api.ctx.settings?.mcNames || {}), [`${kind} ${b.msb}/${b.lsb}`]: names } });
      return;
    }
    if (b.user) { for (let i = 0; i < b.count && !stop?.(); i++) onName(i, await readName(api, userAddress(kind, b.from + i))); return; }
    const at = chooser(kind), part = target[kind], before = Array.from(await read(api, at, 3));
    const was = kindOfBank(before[0], before[1]) ?? kind;
    const keep = await fetchParts(api, BUILT[was], partSound(part) + (was === 'rhythm' ? RHYTHM_AT : 0));
    const names = [];
    try {
      for (let i = 0; i < b.count && !stop?.(); i++) {
        const n = await trySound(api, kind, b, i, 1500);
        if (n === null) { api.toast(i ? `${b.label} holds ${i} sounds.` : `Nothing answers in ${b.label}.`, i ? 'info' : 'warn'); break; }
        names[i] = n;
        onName(i, n);
      }
    } finally {
      api.send(dt1(MODEL, api.ctx.deviceId, intToAddr(at), before));
      if (api.ctx?.loaded?.has('parts')) api.ctx.data.parts.set(before, PART[part].offset + 1);
      await sleep(api.g?.demo ? 0 : 500);
      api.send(writeParts(BUILT[was], keep, api.ctx.deviceId, partSound(part) + (was === 'rhythm' ? RHYTHM_AT : 0)));
    }
    if (names.length) api.g.host.device.update({ mcNames: { ...(api.ctx.settings?.mcNames || {}), [`${kind} ${b.msb}/${b.lsb}`]: names } });
  }
  const slotLabelOf = (kind) => (bank, i) => { const b = BANKS[kind][bank]; return `${b.first === undefined || cfg.banks.letters ? b.label.replace(/ \d+-\d+$/, '') : b.label.replace(/^(USER|CARD) .*/, '$1')} ${num3((b.first ?? b.from) + i + 1)}`; };
  const slotsOf = (kind, label) => ({
    label,
    banks: () => BANKS[kind].map((b, i) => [i, b.label]),
    count: (bank) => BANKS[kind][bank].count,
    slotLabel: slotLabelOf(kind),
    name: nameOf,
    names: (bank, ctx) => { const b = BANKS[kind][bank]; const s = b.known ?? scanned(ctx, kind, b); return b.user || !s ? null : range(b.count, (i) => s[i] ?? ''); },
    recall: (bank, i, ctx) => selectMsgs(ctx, kind, BANKS[kind][bank], i),
    play: async (api, bank, i) => { try { await selectSound(api, kind, BANKS[kind][bank], i); } catch (e) { api.toast(e.message, 'warn'); } },
    fetch: async (api, bank, i) => { await selectSound(api, kind, BANKS[kind][bank], i); return fetchParts(api, BUILT[kind], soundAt(kind)); },
    fetchName: async (api, bank, i) => { const b = BANKS[kind][bank]; return b.user ? readName(api, userAddress(kind, b.from + i)) : b.known?.[i] ?? ''; },
    scanBank: (api, bank, onName, stop) => scanBank(api, kind, bank, onName, stop),
    scanNote: (bank) => (BANKS[kind][bank].user || PC ? null : `The ${N} tells these names only for the sound a part plays, so each one is selected in turn. What was selected comes back afterwards, with its edits.`),
    ...storing(kind, (bank, i) => BANKS[kind][bank].from + i, (bank) => !!BANKS[kind][bank].user, slotLabelOf(kind)),
    namesOnOpen: (bank) => !!BANKS[kind][bank].user,
    autoNames: BANKS[kind].flatMap((b, i) => (b.user ? [i] : [])),
    note: (bank, ctx) => { const b = BANKS[kind][bank]; return `Play selects it on part ${target[kind] + 1}; Edit also reads it.${b.user ? (PC ? ' Store keeps your version here.' : ` The ${N} takes no writes to this memory over MIDI: edit the part, then press [WRITE] on the unit.`) : b.sample ? ` A sample played as a sound${b.card ? '. Needs a memory card.' : '.'}` : b.card ? ' Needs a memory card with this bank.' : b.board ? NAMES.boardNote(b.board, ctx) : ''}`; },
  });
  const targetPart = (kind) => ({
    label: 'Edit', title: 'The part whose sound is edited',
    options: () => range(PARTS, (p) => [String(p), `Part ${p + 1}`]), value: () => String(target[kind]), set: (v) => { target[kind] = Number(v); },
  });
  /** User arpeggios and chords are read where they lie; the setting that chooses the one played is in the setup block. */
  const styleSlots = (kind, label, bank, number, presets) => {
    const select = (ctx, b, i) => {
      if (ctx?.loaded?.has('system')) { ctx.data.system[bank.offset] = b; ctx.data.system[number.offset] = i; }
      return [dt1(MODEL, ctx.deviceId, intToAddr(bank.address), [b]), dt1(MODEL, ctx.deviceId, intToAddr(number.address), [i])];
    };
    return {
      label, banks: () => [[0, 'USER'], [1, 'PRESET']], count: (b) => (b ? presets.length : USER[kind][2]), slotLabel: (b, i) => `${b ? 'PRESET' : 'USER'} ${num3(i + 1)}`,
      names: (b) => (b && presets[0] ? presets : null), recall: (b, i, ctx) => select(ctx, b, i),
      fetch: async (api, b, i) => { api.send(select(api.ctx, b, i)); await sleep(api.g?.demo ? 0 : 400); return fetchParts(api, BUILT[kind], b ? undefined : userAddress(kind, i)); },
      ...storing(kind, (_b, i) => i, (b) => !b, (_b, i) => `USER ${num3(i + 1)}`),
      note: (b) => `Play selects it.${b ? '' : PC ? ' Store keeps your version here.' : ` The ${N} takes no writes to this memory over MIDI: send your version, then press [WRITE] on the unit.`}`,
    };
  };

  const SAMPLE = cfg.samples ? samplesWithAudio({ N, MODEL, read, size: SAMPLE_SIZE }) : null;

  // ------------------------------------------------------------------ simulator (demo mode, tests)
  function simulate() {
    const mem = new Map();
    const D = Object.fromEntries(Object.entries(BUILT).map(([k, b]) => [k, defaults(b)]));
    const put = (kind, to, name) => {
      const built = BUILT[kind], d = D[kind];
      for (const p of built.parts) for (let i = 0; i < p.size; i++) mem.set(to + p.address - built.parts[0].address + i, d[p.offset + i]);
      if (name) for (let i = 0; i < 12; i++) mem.set(to + i, name.charCodeAt(i) || 32);
    };
    const copy = (kind, from, to) => { const built = BUILT[kind]; for (const p of built.parts) for (let i = 0; i < p.size; i++) { const o = p.address - built.parts[0].address + i; mem.set(to + o, mem.get(from + o)); } };
    for (const [kind, [, , n]] of Object.entries(USER)) range(n, (i) => put(kind, userAddress(kind, i), NAMED[kind] ? `${kind === 'rhythm' ? 'Drums' : 'Patch'} ${num3(i + 1)}` : null));
    put('system', SETUP); put('parts', PART_INFO); put('arp', ARP); put('chord', CHORD);
    range(PARTS, (p) => { put('patch', partSound(p), 'Demo Patch'); put('rhythm', partSound(p) + RHYTHM_AT, 'Demo Drums'); });
    const at = (a) => mem.get(a);
    function sound(n) {
      const a = PART[n].address + 1, kind = kindOfBank(at(a), at(a + 1)), b = kind && BANKS[kind][bankIndex(kind, at(a), at(a + 1))], pc = at(a + 2);
      if (!b || pc >= b.count) return; // the simulated unit has no boards and no card
      const to = partSound(n) + (kind === 'rhythm' ? RHYTHM_AT : 0);
      if (b.user) copy(kind, userAddress(kind, b.from + pc), to); else if (b.known) put(kind, to, b.known[pc]);
    }
    const touches = (a, n, from, size) => a < from + size && a + n > from;
    const sim = { mem, refused: 0, commands: 0, muted: new Set(), pc: false, saves: 0, pages: [], samples: cfg.samples ? simulatedAudio({ MODEL, init: SAMPLE.init }) : null };
    const say = (dev) => (addr, data) => dt1(MODEL, dev, addr, data), at4 = (a, b) => a.every((x, i) => x === b[i]);
    return Object.assign(sim, {
      handle(d) {
        if (d[0] !== 0xf0) return d[0] >= 0xf8 || (d[0] >= 0x80 && d[0] < 0xf0) ? [] : null;
        if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, ...cfg.identity, 0xf7]];
        const q = parseQuick(d);
        if (q) { if (q.kind === 'mute') sim.muted[q.value ? 'delete' : 'add'](q.part); return []; }
        if (d[1] !== 0x41 || !MODEL.every((b, i) => d[3 + i] === b)) return null;
        const op = 3 + MODEL.length;
        if (d[op] === 0x12) {
          const p = parseDt1(d, MODEL);
          if (!p?.ok) return [];
          if (p.addr[0] === COMMAND) {
            sim.commands++;
            if (PC && at4(PC_MODE, p.addr)) { const was = sim.pc; sim.pc = !!p.data[0]; sim.pages.push(sim.pc); return was === sim.pc ? [] : [say(d[2])(PC_ANSWER, [p.data[0] ? 1 : 0])]; }
            if (PC && at4(SAVE, p.addr)) { if (sim.pc && p.data[0] === 1) sim.saves++; return []; }
            return sim.samples?.dt1(p, say(d[2])) ?? [];
          }
          if (isUser(d) && !sim.pc) { sim.refused++; return []; }
          const [a, n] = [addrToInt(p.addr), p.data.length];
          p.data.forEach((b, i) => { if (mem.has(a + i)) mem.set(a + i, b); });
          PART.forEach((x, i) => { if (touches(a, n, x.address + 1, 3)) sound(i); });
          for (const [kind, bank, number, to] of [['arp', ARP_BANK, ARP_NO, ARP], ['chord', CHORD_BANK, CHORD_NO, CHORD]]) if (touches(a, n, bank.address, 1) || touches(a, n, number.address, 1)) { if (at(bank.address)) put(kind, to); else copy(kind, userAddress(kind, at(number.address)), to); }
          return [];
        }
        if (d[op] === 0x11) {
          const a = addrToInt(Array.from(d.slice(op + 1, op + 5))), size = addrToInt(Array.from(d.slice(op + 5, op + 9)));
          if (d[op + 1] === COMMAND) {
            const addr = Array.from(d.slice(op + 1, op + 5)), want = Array.from(d.slice(op + 5, op + 9));
            if (PC && at4(PC_MODE, addr)) return [say(d[2])(PC_MODE, [sim.pc ? 1 : 0])];
            if (PC && addr[1] === 0 && (addr[2] === 3 || addr[2] === 4) && addr[3] === 2) { // names of a bank; the simulated unit has no card
              const kind = addr[2] === 3 ? 'patch' : 'rhythm', b = BANKS[kind].find((x) => x.lsb === want[1] && x.user);
              const rows = b ? range(want[3], (i) => want[2] + i).filter((i) => i < b.count) : [];
              return [...rows.map((i) => { const m = userAddress(kind, b.from + i); return say(d[2])(addr, [b.msb, b.lsb, i, 0, 0, ...range(12, (k) => mem.get(m + k))]); }), say(d[2])(addr, Array(17).fill(0))];
            }
            return (sim.samples ? sim.samples.rq1(addr, want, say(d[2])) : NAMES.simulate(addr, want, say(d[2]))) ?? [];
          }
          const out = []; // block by block, gaps skipped
          for (let i = 0; i < size;) { const run = []; while (run.length < 128 && i < size && mem.has(a + i)) run.push(mem.get(a + i++)); if (run.length) out.push(dt1(MODEL, d[2], intToAddr(a + i - run.length), run)); else i++; }
          return out;
        }
        return [];
      },
    });
  }

  const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
  const MUTE_NAMES = { patch: 'patch knob', rhythm: 'rhythm set knob', mute: 'mute' };
  function describe(raw) {
    const p = parseDt1(raw, MODEL), at = 4 + MODEL.length, q = parseQuick(raw);
    if (q) return `${N} knob message: part ${q.part + 1} ${MUTE_NAMES[q.kind] ?? ''} ${q.kind === 'mute' ? (q.value ? 'PLAY' : 'MUTE') : `${q.at.toString(16).padStart(2, '0')} = ${q.value}`}`;
    if (p) { const a = addrToInt(p.addr); return `${N} DT1 ${hex4(a)} (${p.data.length} bytes)${p.addr[0] === COMMAND ? ': command' : place(a) ? `: ${place(a).label}` : ''}${p.ok ? '' : ' checksum error'}`; }
    if (isOurs(raw) && raw[at - 1] === 0x11) return `${N} RQ1 ${hex4(addrToInt(Array.from(raw.slice(at, at + 4))))} size ${addrToInt(Array.from(raw.slice(at + 4, at + 8)))}`;
    return null;
  }
  /** A SysEx file split into the memories it holds (Branch Library). */
  function libraryItems(msgs) {
    const items = new Map();
    for (const m of msgs) {
      const p = parseDt1(m, MODEL), a = p?.ok ? addrToInt(p.addr) : null;
      const w = (a !== null && place(a)) || { key: 'other', label: 'Other messages', object: null };
      if (!items.has(w.key)) items.set(w.key, { key: w.key, label: w.label, object: w.object, name: '', msgs: [] });
      const it = items.get(w.key);
      it.msgs.push(m);
      if (NAMED[w.object] && w.base === a && p.data.length >= 12) it.name = readText(p.data, 0, 12);
    }
    return [...items.values()];
  }

  // ------------------------------------------------------------------ the shared library
  const FAMILY = 'roland-mc';
  const TR = xvTranslator({ patch: patchBuilt, performance: partsBuilt, rhythm: rhythmBuilt }, {
    id, name: N, parts: PART, partCount: PARTS, family: FAMILY, sameBlocks: true, rhythmBanks: [cfg.banks.msb.rhythm, cfg.banks.srx?.rhythm].filter(Boolean),
    noFx: `they belong to the pattern on the ${N}, not to the sound`, rhythmKeys: [PADS[0], PADS.at(-1)], pads: PAD_DRUMS,
    waves: { id: 1, names: WAVES[0], synth: SYNTH, at: (i) => [0, 1, i + 1], nameOf: (type, g, n) => (type === 0 && g === 1 ? WAVES[0][n - 1] ?? null : null) },
  });
  const isRhythm = (msb) => msb === cfg.banks.msb.rhythm || msb === cfg.banks.srx?.rhythm;
  const PF = (n, label) => { const p = partsBuilt.params.find((q) => q.section === `p${n}` && q.label === label); if (!p) throw new Error(`${N}: no part ${label}`); return p; };
  function partsToCommon(d) {
    const g = (n, l) => d[PF(n, l).offset];
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
      parts: range(PARTS, (n) => ({
        on: !!g(n, 'Receive switch'), channel: n, program: { bank: d[PART[n].offset + 1] * 128 + d[PART[n].offset + 2], number: d[PART[n].offset + 3] }, level: g(n, 'Level') / 127, pan: (g(n, 'Pan') - 64) / 63,
        transpose: g(n, 'Coarse tune') - 64, fine: g(n, 'Fine tune') - 64, low: 0, high: 127, rhythm: isRhythm(d[PART[n].offset + 1]),
      })),
      extra: { family: FAMILY, model: id, performance: toBase64(d) },
    };
  }
  function partsFromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.performance && c.extra.model === id) { d.set(fromBase64(c.extra.performance).subarray(0, d.length)); r.mapped.push('all parts and effects'); return { data: d, report: r }; }
    const put = (n, l, v) => { const p = PF(n, l); d[p.offset] = clamp(Math.round(v), p.min, p.max); };
    const free = new Set(range(PARTS, (i) => i));
    (c.parts || []).filter(Boolean).forEach((p, i) => {
      const ch = typeof p.channel === 'number' ? p.channel & 15 : i;
      const n = free.has(ch) ? ch : [...free][0];
      if (n === undefined) { r.dropped.push(`Part ${i + 1}`); return; }
      free.delete(n);
      if (n !== ch) r.approximated.push(`Part ${i + 1}: channel ${ch + 1} → ${n + 1} (a part's number is its channel)`);
      put(n, 'Receive switch', p.on === false ? 0 : 1);
      if (!!p.rhythm !== isRhythm(d[PART[n].offset + 1])) { d.set(FIRST[p.rhythm ? 'rhythm' : 'patch'], PART[n].offset + 1); }
      if (p.level !== undefined) put(n, 'Level', p.level * 127);
      if (typeof p.pan === 'number') put(n, 'Pan', 64 + p.pan * 63);
      if (typeof p.transpose === 'number') put(n, 'Coarse tune', 64 + p.transpose);
      if (typeof p.fine === 'number') put(n, 'Fine tune', 64 + p.fine);
      if ((p.low ?? 0) > 0 || (p.high ?? 127) < 127) r.dropped.push(`Part ${i + 1} key range`);
      r.mapped.push(`Part ${n + 1}: level, pan, tuning`);
    });
    for (const n of free) put(n, 'Receive switch', 0);
    if (c.parts?.length) r.approximated.push('Sounds of the parts left to choose (another model\'s program numbers do not apply)');
    if (['modulation', 'chorus', 'delay', 'reverb'].some((k) => c.effects?.[k]?.level > 0)) r.dropped.push('Effects (choose MFX1, MFX2 and Reverb)');
    if (typeof c.tempo === 'number') r.dropped.push('Tempo (part of the pattern here)');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    return { data: d, report: tidy(r) };
  }

  const syx = (kind) => {
    const built = BUILT[kind];
    return {
      init: () => defaults(built), params: built.params, size: built.size,
      receive: (raw, data) => { const d = Uint8Array.from(data), q = NAMED[kind] ? parseQuick(raw) : null; return (q ? layQuick(kind, d, q) : lay(built, d, raw)) ? d : null; },
      sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => writeParts(built, d, ctx.deviceId) },
      toSyx: (d, ctx) => writeParts(built, d, ctx.deviceId, built.parts[0].address).flat(),
      fromSyx: fromSyx(built, kind), fetch: (api) => fetchParts(api, built),
    };
  };
  const ask = (address, size) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), size);
  const PLURAL = { patch: 'User patches', rhythm: 'User rhythm sets', arp: 'User arpeggios', chord: 'User chords' };
  const dumpOf = (kind) => range(USER[kind][2], (i) => ({ label: `User ${LABEL[kind].toLowerCase()} ${num3(i + 1)}`, entry: PLURAL[kind], group: PLURAL[kind], bytes: ask(userAddress(kind, i), USER[kind][1]) }));
  const kinds = Object.keys(USER);
  const muteMsg = (ctx, part, play) => { const b = [0x40 + part, 0, play ? 1 : 0, 0]; return [0xf0, 0x41, ctx.deviceId, QUICK, 0x12, ...b, (128 - (b.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7]; };
  const steps = { steps: { lanes: { '': 'Velocity' }, end: (d) => d[0] * 16 + d[1] }, wide: true, note: 'How hard each step plays the note. A dash is a rest, TIE holds the step before. Steps after End step do not play.' };
  const G = (...groups) => groups;
  const KEEP = PC ? 'Store keeps it in a user memory.' : `The ${N} keeps it only when you press [WRITE] on the unit.`;

  /** The sounds of the pads of a part, for the drum grid: {note, sound, pad, label}; names: the 16 key names, null: not known. */
  const padMap = (names) => ({ key: 'pads', label: 'Pads', map: PADS.map((note, i) => ({ note, sound: names?.[i] ?? '', pad: `Pad ${i + 1}`, label: `Pad ${i + 1}${names?.[i] ? ` ${names[i]}` : ''}` })) });
  const padNames = async (api, part) => { const out = []; for (let i = 0; i < 16; i++) out.push(await readName(api, partSound(part) + RHYTHM_AT + KEYS_AT + i * A('00 00 02 00'))); return out; };
  const pages = [patternPage({ N, PARTS, PART, kindOfBank, partsInit: () => defaults(partsBuilt), partParam: PF, padMap, padNames, soundLabel: (d, n) => { const o = PART[n].offset + 1, k = kindOfBank(d[o], d[o + 1]), b = k && BANKS[k][bankIndex(k, d[o], d[o + 1])]; return b?.known?.[d[o + 2]] ?? (b ? `${b.label.replace(/ \d+-\d+$/, '')} ${num3((b.first ?? b.from) + d[o + 2] + 1)}` : ''); }, muteMsg, cfg })];

  const def = {
    unitSetup: cfg.unitSetup, coverage: cfg.coverage,
    sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
    minGap: 25,
    // the unit takes its time to load a sound
    gapAfter: (raw) => { const p = isOurs(raw) ? parseDt1(raw, MODEL) : null; if (!p?.ok) return 0; const pause = PC?.gapAfter(raw); if (pause) return pause; const a = addrToInt(p.addr); return PART.some((q) => a < q.address + 4 && a + p.data.length > q.address + 1) ? 150 : 0; },
    speedTest: { target: { object: 'patch', label: 'Patch' } },
    describe, simulate, libraryItems, tidySend,
    ...(PC ? { beforeWrite: PC.beforeWrite, afterSend: PC.afterSend, awaitOnSend: PC.awaitOnSend, sendQuestion: PC.sendQuestion, connectTasks: [PC.connectTask] } : {}),
    ...(cfg.board ? { connectTasks: [{ label: 'Checking the expansion board', run: NAMES.checkBoard }] } : {}),
    skipOnSend: (m) => (isCommand(m) ? 'command' : isDamaged(m, MODEL) ? DAMAGED : isUser(m) && !PC ? `message(s) for user memories (the ${N} takes them only on its own panel)` : null),
    identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && cfg.answers(Array.from(raw.slice(6, 14))),
    recognise: (raw) => !!parseDt1(raw, MODEL)?.ok,
    isOwn: isOurs,
    isRequest: (raw) => isOurs(raw) && raw[3 + MODEL.length] === 0x11,
    fullDump: ['System', 'Parts and effects', ...range(PARTS, (p) => ({ request: `Sound of part ${p + 1}`, entry: 'Sounds of the parts' })), ...kinds.flatMap(dumpOf)],
    pages,
    groove: { pages: ['mixer'], mixer: 'parts' },
    objects: [
      {
        key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', ...syx('patch'),
        category: (d) => categoryFromRoland(d[12]), setCategory: (d, c) => TR.setCategory(d, c),
        setName: setXvName, toCommon: (d) => TR.patchToCommon(d), fromCommon: (c, base) => TR.patchFromCommon(c, base),
        sections: [{ key: 'common', label: 'Common' }, { key: 'tmt', label: 'Tone mix' }, ...range(4, (n) => ({ key: `t${n}`, label: `Tone ${n + 1}` }))],
        cols: 3, groupInfo: { ...ENVELOPES }, layout: cardOrder(patchBuilt, TONE_CARDS), name: nameOf, nameField: nameFieldOf(patchBuilt),
        generator: {
          exclude: ['Output', 'MIDI and controllers'],
          parts: [{ key: 'wave', label: 'Waves', groups: G('Wave') }, { key: 'mix', label: 'Tone mix', groups: G('Structure', 'Tone 1', 'Tone 2', 'Tone 3', 'Tone 4') }, { key: 'pitch', label: 'Pitch', groups: G('Pitch') }, { key: 'filter', label: 'Filter', groups: G('Filter') },
            { key: 'amp', label: 'Amplifier', groups: G('Amplifier', 'Pan') }, { key: 'lfo', label: 'LFOs', groups: G('LFO 1', 'LFO 2') }],
        },
        target: targetPart('patch'), note: `Edits the patch a part plays, heard at once. ${KEEP}`, slots: slotsOf('patch', 'Patches'), actions: NAMES.actions,
      },
      {
        key: 'rhythm', page: 'Rhythm set', icon: '▤', label: 'Rhythm set', ...syx('rhythm'),
        setName: setXvName, toCommon: (d) => TR.rhythmToCommon(d), fromCommon: (c, base) => TR.rhythmFromCommon(c, base),
        sections: [{ key: 'common', label: 'Common' }, ...PADS.map((k, i) => ({ key: `k${k}`, label: padName(i) }))],
        sectionLabel: 'Pad', cols: 3, groupInfo: { ...ENVELOPES }, layout: cardOrder(rhythmBuilt, TONE_CARDS), name: nameOf,
        nameField: [nameFieldOf(rhythmBuilt), ...PADS.map((k, i) => {
          const keys = rhythmBuilt.params.filter((p) => p.section === `k${k}` && p.group === 'Name').map((p) => p.key);
          return { ...byteName({ at: rhythmBuilt.parts[1 + i].offset, length: 12 }), chars: charRange(32, 126), help: NAME_HELP, label: 'Pad name', section: `k${k}`, card: 'Name', keys, send: (d, ctx, before) => paramChanges(rhythmBuilt, keys, d, ctx, before) };
        })],
        target: targetPart('rhythm'), note: `Edits the rhythm set a part plays, one pad at a time, with up to four waves on each pad. ${KEEP}`, slots: slotsOf('rhythm', 'Rhythm sets'), actions: NAMES.actions,
      },
      {
        key: 'parts', page: 'Parts', icon: '▦', label: 'Parts and effects', autoLoad: true, ...syx('parts'), toCommon: partsToCommon, fromCommon: partsFromCommon,
        sections: [{ key: 'common', label: 'Common' }, { key: 'mfx', label: 'Effects' }, ...range(PARTS, (n) => ({ key: `p${n}`, label: `Part ${n + 1}` }))],
        sectionLabel: 'Part', cols: 3,
        multi: {
          page: 'MIDI channels', label: 'Parts', count: PARTS, section: (i) => `p${i}`, partLabel: (i) => `Part ${i + 1}, channel ${i + 1}`, mixerLabel: 'Mixer',
          columns: [
            { label: 'Receive', params: ['Receive switch'], role: 'on' }, { label: 'Sound', params: ['Bank', 'Sound'], role: 'patch' }, { label: 'Level', params: ['Level'], role: 'level' },
            { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'Reverb', params: ['Reverb send level'], role: 'send' }, { label: 'Output', params: ['Output select'] },
          ],
          note: `The number of a part is its MIDI channel. ${cfg.keyboard}`,
        },
        note: 'The 16 parts and the effects they share. They belong to the pattern: another pattern brings its own.',
      },
      {
        key: 'arp', page: 'Arpeggio', icon: '⋰', label: 'Arpeggio', mainlib: false, ...syx('arp'),
        sections: [{ key: 'notes', label: 'Notes' }], cols: 3, groupInfo: Object.fromEntries(range(16, (n) => [`Note ${n + 1}`, steps])),
        note: `Up to 16 notes and 32 steps. The notes give the order; the pads you hold give the pitches. ${KEEP}`, slots: styleSlots('arp', 'Arpeggios', ARP_BANK, ARP_NO, range(128, () => '')),
      },
      {
        key: 'chord', page: 'Chord', icon: '♫', label: 'Chord', mainlib: false, ...syx('chord'),
        sections: [{ key: 'notes', label: 'Notes' }], cols: 3, note: `The notes one pad plays in the chord memory, as pad 2 (C4) plays them. ${KEEP}`, slots: styleSlots('chord', 'Chords', CHORD_BANK, CHORD_NO, CHORDS),
      },
      {
        key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...syx('system'), cols: 3,
        sections: [{ key: 'setup', label: 'Setup' }, { key: 'system', label: 'System' }, { key: 'mastering', label: 'Mastering' }, { key: 'tune', label: 'Scale tune' }, { key: 'ctl', label: 'Controllers' }],
        note: `These settings count at once and are gone at power off, ${PC ? `unless you save them with "Save on the unit" or ${cfg.saveSystem} on the ${N}` : `unless you save them on the ${N} with ${cfg.saveSystem}`}.`,
        ...(PC ? { actions: PC.actions } : cfg.board ? { actions: [NAMES.boardAction] } : {}),
      },
      ...(SAMPLE ? [SAMPLE] : []),
    ],
    requests: [
      { label: 'System', bytes: (ctx) => [...ask(SETUP, A('00 01 00 00'))(ctx), ...ask(SYSTEM, A('00 01 00 00'))(ctx)] }, { label: 'Parts and effects', bytes: ask(PART_INFO, A('00 01 00 00')) },
      ...range(PARTS, (p) => ({ label: `Sound of part ${p + 1}`, bytes: ask(partSound(p), A('00 20 00 00')) })),
      { label: 'Arpeggio being played', bytes: ask(ARP, A('00 01 00 00')) }, { label: 'Chord being played', bytes: ask(CHORD, 128) },
      ...kinds.map((k) => ({ label: PLURAL[k], bytes: ask(USER[k][0], USER[k][2] * USER[k][1]) })),
    ],
    templates: range(PARTS, (p) => [{ label: `Mute part ${p + 1}`, bytes: (ctx) => muteMsg(ctx, p, false) }, { label: `Play part ${p + 1}`, bytes: (ctx) => muteMsg(ctx, p, true) }]).flat(),
  };
  return { def, _test: { id, MODEL, BUILT, BANKS, WAVES, USER, PART, PADS, CHORDS, defaults, place, target, partSound, RHYTHM_AT, RHYTHM_SOUND: FIRST.rhythm, PART_INFO, SETUP, SYSTEM, ARP, CHORD, userAddress, NAMES, selectMsgs, writeParts, parseQuick, layQuick, muteMsg, padMap, readParam, kindOfBank, PC, SAMPLE } };
}
