// Roland Atelier AT-90SL / AT-80SL / AT-60SL organs (2004), built from their two MIDI Implementations (1 March 2004) and the AT-90SL's Owner's
// Manual, not from a program and not checked on an organ. Two sound sources, both send only: docs/devices/roland-at90sl.md.
//   GS (model 42): 16 parts, two drum maps, reverb, chorus, no insertion effect (roland-gs-oneway.js over roland-sc-common.js), and all tones by CC 0 / 32
//   the keyboards (model 62), with MIDI IN Mode 2: the page of roland-atelier-keys.js with the settings that these organs have
import { upTo, wholeTranslator } from './roland-air-control.js';
import { PART_SIZE } from './roland-gs.js';
import * as SC_DATA from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';
import { oneWay } from './roland-gs-oneway.js';
import { atelierKeys } from './roland-atelier-keys.js';
import { VOICES, DRUM_SETS, PERC_SETS, TONES, MIDI_TONES } from './roland-at90sl-data.js';

const NAME = 'AT-90SL', DEV = 0x10, LAST_CC = 95, HARMONY = ['Duet', 'Traditional', 'Broadway', 'Octave 1', 'Octave 2', '1 Note', 'Dixieland', 'Organ', '2 Notes', 'Synth', 'Combo', 'Strings', '3 Notes', 'Flute', 'Harp', 'Hymn', 'Hymn 2', 'Jazz Scat', 'Gospel', 'Block', '4 Notes', 'Big Band', 'Brass', 'Country'];

// ------------------------------------------------------------------ the keyboards
const NOT_60 = ' The AT-60SL does not have those with *.', star = (rows, last) => rows.map((r) => (r[last] ? [`${r[0]} *`, ...r.slice(1, last)] : r));
const lists = { voices: Object.fromEntries(Object.entries(VOICES).map(([kind, rows]) => [kind, star(rows, 3)])), drums: star(DRUM_SETS, 3), perc: star(PERC_SETS, 3) };
/** What these organs have of the settings of model 62: 00 00 00-03 and 20-35, the parts without the D Beam, the footage of two keyboards. */
const has = ([a, b, c]) => (a === 0 ? c <= 3 || (c >= 0x20 && c <= 0x35) : a === 1 && c < 0x3a);
/** Starting values as the documents print them, where the shared page starts with others. */
const FIRST = { revType: 4, wall: 2, rotary: 1, rotaryFast: 1, uTouch: 11, lTouch: 11, uSustainLength: 2, lSustainLength: 1, pSustainLength: 1, pSustain: 1, soloMode: 1, bassSplitAt: 48, soloSplitAt: 71, bender: 0 };
const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], PERC = [[0, 'Off'], [1, "4' short"], [2, "2 2/3' short"], [0x41, "4' long"], [0x42, "2 2/3' long"]];
function adapt(settings) {
  const F = settings.filter((f) => has(f[6].at)).map(([key, label, group, what, first, help, more]) => {
    const start = FIRST[key] ?? (/Reverb$/.test(key) ? 64 : first);
    if (key === 'harmonyType') return [key, label, group, { options: HARMONY.map((n, i) => [i, n]) }, 0, '', more];
    if (/Voice$/.test(key)) return [key, label, group, what, start, `Voices of the three organs.${NOT_60}`, more];
    if (/Set$/.test(key)) return [key, label, group, what, start, NOT_60.trim(), more];
    return [key, label, group, what, start, help, more];
  });
  const put = (key, label, group, what, first, help, at, more = {}) => F.push([key, label, group, what, first, help, { at, section: 'organ', ...more }]);
  [['u', 'Upper'], ['l', 'Lower']].forEach(([k, side], n) => {
    const group = `${side} harmonic bars`;
    put(`vMute${k}`, 'Harmonic bars', group, { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, 1, 'Not on the AT-60SL', [2, n, 0], { wire: (v) => [v ? 0 : 127] });
    put(`vSet${k}`, 'Set', group, { options: [[0, 'Flute'], [2, 'Pipe'], [3, 'Theater']], control: 'list' }, 0, 'The AT-80SL has only Flute.', [2, n, 2]);
    FEET.forEach((f, i) => put(`v${k}${i}`, f, group, { options: [[0, 'Off'], [0x0f, 'On']], control: 'switch' }, i === 2 ? 0x0f : 0, '', [2, n, 3 + i]));
    put(`vPerc${k}`, 'Percussion', group, { options: PERC, control: 'list' }, 0, '', [2, n, 13]);
    put(`v${k}Level`, 'Level', group, 127, 100, '', [2, n, 1]);
    put(`v${k}Reverb`, 'Reverb send', group, 127, 64, '', [2, n, 14]);
  });
  return F;
}
export const KEYS = atelierKeys({ name: NAME, lists, adapt, organ: 'Harmonic bars' });
Object.assign(KEYS.page, wholeTranslator('roland-atelier-sl', 'program', () => KEYS.T.init(), ''));
KEYS.page.sections.find((s) => s.key === 'solo').label = 'Solo, drums';

// ------------------------------------------------------------------ the GS sound source
const kits = SC_DATA.UNITS.sc55.kits.filter(([pc]) => pc < 127);
export const SC = soundCanvas({
  id: 'roland-at90sl', name: NAME, data: { ...SC_DATA.UNITS.sc33, ident: '', kits, tones: 0 }, pools: { ...SC_DATA, TONES: [TONES] }, generation: 2, ident: /^$/, coverage: '',
  options: { voices: 64, fallback: true, kitRound: 0x40, bendMin: 0x40, voiceLimit: false, receiveBank: false },
});
const { GS } = SC;
for (const p of GS.PARTS) if (p.mid === 0x10 && (p.a === 0x1f || p.a === 0x20)) p.max = LAST_CC;
const noName = (d, ctx) => GS.systemMessages(d, ctx).filter((m) => !(m[6] === 1 && m[7] === 0)); // the map has no patch name
/** CC 32 has no address of its own. A program change with CC 32 at 0 brings a part back from a tone that All tones selected. */
const bankZero = upTo(16).flatMap((ch) => [[0xb0 | ch, 32, 0], [0xc0 | ch, 0]]);
const ONE = oneWay(SC, { name: NAME, build: { gsSystem: noName, gsParts: (d, ctx) => [...bankZero, ...GS.partsMessages(d, ctx)] }, unnamed: ['gsSystem', 'gsDrums'] });
const parts = ONE.def.objects.find((o) => o.key === 'gsParts'), NO_ADDRESS = new Set([0x14]); // no Repeated notes (40 1x 14)
parts.params = parts.params.filter((p) => !(p.mid === 0x10 && NO_ADDRESS.has(p.a)));
parts.toSyx = (d) => GS.partsMessages(d, { deviceId: DEV }).flat();
parts.sendParam = (p, v, d, ctx) => {
  const msg = GS.sendParam(p, v, d, ctx), at = p.block * PART_SIZE, ch = d[at + 4];
  if (p.mid !== 0x10 || p.a || d[at + 5] & 0x30 || ch > 15 || upTo(16).some((b) => b !== p.block && d[b * PART_SIZE + 4] === ch)) return msg;
  return [[0xb0 | ch, 32, 0], [0xc0 | ch, v & 127], msg];
};
/** Drum sets: [program, CC 0, CC 32, name]; those with CC 32 at 0 are in the list of the page. */
const MORE_KITS = [[3, 0, 64, 'POP'], [17, 0, 64, 'ROCK'], [43, 0, 64, 'JAZZ BRUSH'], [63, 0, 64, 'VOX DRUM'], [0, 0, 64, 'STANDARD 2'], [8, 0, 64, 'ROOM 2'], [25, 0, 64, 'DANCE'], [40, 0, 64, 'BRUSH 2']];
const LIST = [...MIDI_TONES.map(([pc, msb, lsb, n]) => ({ pc, msb, lsb, label: `${String(pc + 1).padStart(3, '0')} ${n}` })), ...MORE_KITS.map(([pc, msb, lsb, n]) => ({ pc, msb, lsb, label: `Drum set ${n} (drum parts)` }))].map((t, i) => ({ ...t, value: String(i) }));
const ALL_TONES = {
  label: 'All tones', title: 'Select any tone or drum set of the GS sound source for a MIDI channel',
  run: async (api) => {
    const r = await api.form('Select a tone', [
      { key: 'ch', label: 'MIDI channel', type: 'select', value: '0', options: upTo(16).map((c) => ({ value: String(c), label: String(c + 1) })) },
      { key: 'tone', label: 'Tone', type: 'select', value: '0', options: LIST.map(({ value, label }) => ({ value, label })) },
    ], 'Send', 'Goes out as CC 0, CC 32 and a program change. The Tone list of this page has only the tones with CC 32 = 0, so it stays as it is.');
    const t = r && LIST[Number(r.tone)], ch = Number(r?.ch); if (t) api.send([[0xb0 | ch, 0, t.msb], [0xb0 | ch, 32, t.lsb], [0xc0 | ch, t.pc]]);
  },
};
parts.actions = [...parts.actions, ALL_TONES];
for (const o of ONE.def.objects) if (o.key === 'gsDrums') o.note = `Send only. The levels and pans shown at first are those of a Sound Canvas: the manual does not print the ${NAME}'s own. Change single drums; Send to ${NAME} replaces all of them.`;
for (const o of ONE.def.objects) o.actions = o.actions.map((a) => (a.label === 'Send everything' ? { ...a, title: 'Parts, effects and master, without the drum maps and the keyboards', run: async (api) => { api.send(everything(api.g)); return true; } } : a));
function everything(g) { return ['gsSystem', 'gsParts'].flatMap((k) => { const o = ONE.def.objects.find((x) => x.key === k); return o.sendAll.build(g.objectData[k] ?? o.init(), g.ctx); }); }

// ------------------------------------------------------------------ the organ
/** Identity: in MODE 1 family 42 00, number 00 0B, then 06 (AT-90SL, AT-60SL) or 05 (AT-80SL); in MODE 2 family 62 00, number 04 03. The AT-60SL's document prints 04 03 and 03 03. */
const isUnit = (raw) => raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && !raw[7] && ((raw[6] === 0x42 && !raw[8] && raw[9] === 0x0b && (raw[10] === 5 || raw[10] === 6)) || (raw[6] === 0x62 && (raw[8] === 4 || raw[8] === 3) && raw[9] === 3));
function simulate() {
  const u = ONE.def.simulate(), state = { ...u.state, keys: KEYS.T.init() };
  return {
    state,
    handle(b) {
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, DEV, 6, 2, 0x41, 0x42, 0, 0, 0x0b, 6, 1, 0, 0, 0xf7])];
      const k = KEYS.is(b); if (k) { KEYS.take(state.keys, k); return null; }
      return u.handle(b);
    },
  };
}
export default {
  ...ONE.def,
  objects: [...ONE.def.objects, KEYS.page], simulate, identity: isUnit, deviceId: false, fromDocs: true, minGap: 50, // ms after a GS reset (p. 5); 40 between packets
  coverage: 'Edits both sound sources of the AT-90SL, AT-80SL and AT-60SL: 16 GS parts, both drum maps, reverb and chorus, and the voices and settings of the keyboards (page Keyboards). The organ cannot send any of it. Not covered: registrations, rhythms and songs, which have no messages. Built from the MIDI Implementations, not checked on an organ.',
  unitSetup: [
    { name: 'Computer switch', value: 'MIDI', where: 'On the bottom of the organ. Move it only while the organ is off.', need: 'the MIDI connectors.', required: true },
    { name: 'MIDI IN Mode', value: 'MODE 1 or MODE 2', where: 'Main screen, System, MIDI IN Mode', need: 'the GS pages (MODE 1) or the page Keyboards (MODE 2).', required: true, more: 'MODE 1: all channels play GS parts. MODE 2: 1 to 4 play Solo, Pedal, Lower, Upper; 11 drums, 16 control; the others GS.' },
  ],
  recognise: (raw) => ONE.def.recognise(raw) || !!KEYS.is(raw), isOwn: (raw) => ONE.def.recognise(raw) || !!KEYS.is(raw), describe: (raw) => KEYS.describe(raw) ?? ONE.def.describe(raw),
  libraryItems(msgs) {
    const own = msgs.filter(KEYS.is), data = own.length ? KEYS.fromMessages(own) : null;
    return [...ONE.def.libraryItems(msgs.filter((m) => !KEYS.is(m))), ...(data ? [{ key: 'keys', label: 'Keyboards', name: '', object: 'keys', data, msgs: own }] : [])];
  },
  midiNotes: ['What you play on the keyboards goes out on channel 4 (Upper), 3 (Lower), 2 (Pedal) and 1 (Solo) unless changed on the organ.', 'The voices of the keyboards change by System Exclusive only, not by program changes.'],
};
export const _test = { ONE, GS, KEYS, everything, LIST };
