// Generalmusic Genesys Ensemble Grand: presets and global settings. The records and messages are those of the WK8 (gem-wk-params.js); here is
// what its own OS 1.03 shows or does in another way: play modes, functions of the pedals and pads, texts, and what it answers.
// docs/devices/gem-genesys.md; tests/gem-genesys-emu.test.js checks it with the OS.
import * as P from './gem-wk-params.js';
import { list, nameAt, putName } from './gem-sound-params.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), NOTHING = '--------';
const track = (n) => P.TRACK + n * P.TRACK_SIZE;
export const BANKS = 16, STYLES = 128;
export const FAMILIES = ['Pop', 'Rock', 'Traditional', 'Dance', 'Jazz', 'Country', 'Latin', 'World'];
export const PLAY_MODES = ['Full - WK', 'Upper/lower', 'Multi - WK', 'Bass Split', 'Accomp.Split', 'Piano Style', 'Pro Split', 'FULL'];

// ------------------------------------------------------------------ which sound a part plays: the names are only those read from the unit
const number = (p) => String(p + 1).padStart(3, '0');
const programs = (bank, names) => upTo(128).map((p) => { const n = names?.unit?.get?.(`${bank}:${p}`)?.trim(); return [p, n ? `${number(p)} ${n}` : number(p)]; });
/** The unit finds the name itself when it loads the preset. */
export function setSound(d, t, bank, program) { d[t + 0x10] = program + 1; d[t + 0x11] = bank + 1; d[t + 14] = 0xc2; putName(d, t + 4, NOTHING); }
export const nameOnPart = (d, n) => nameAt(d, track(n) + 4).replace(/^-+$/, '');

// ------------------------------------------------------------------ functions of the pedals and pads: function byte * 256 + value byte
const PEDAL_TEXT = { 0x5028: 'Synchro', 0x5044: 'Memory >', 0x5045: 'Memory <', 0x5024: 'Bass inv.', 0x0d00: 'Vocal G. On/Off', 0x0c00: 'Vocal G. Vol.' };
const pedal = (options, more = []) => [...options.map(([v, t]) => [v, PEDAL_TEXT[v] ?? t]), ...more];
const PADS = [[0x8000, 'Off'], [0xc000, 'Note'], [0x503d, 'Rotary s/f'], [0x0d00, 'Vocal G. On/Off'],
  ...['Voc.Trio', 'Voc.Duet', 'Voc.2ndVoice', 'Voc.FullChoir', 'Voc.4Voice', 'Voc.Bass', 'Voc.RightVoc', ...upTo(9).map((i) => `Vocal Cstm ${i + 1}`)].map((t, i) => [0x0f00 + i, t]),
  ...['V1', 'V2', 'V3', 'V4', 'M', 'B'].map((v, i) => [0x5500 + i, `Vocal ${v} Mute`]), ...['Chord', 'Vocoder', 'Unison'].map((v, i) => [0x0e00 + i, `Vocal ${v}`]),
  [0xc102, 'Hardcopy'], [0xbe00, 'Tap Tempo'], [0xbd00, 'Mute/Demute'], [0xbc00, 'Scale'], [0xbb00, 'Scale Off']];
const plusOne = (v) => String(v + 1);

export function presetParams() {
  return P.performanceParams({ pads: true, outs: true }).flatMap((p) => {
    const [, part, what] = /^t(\d+)\.(.+)$/.exec(p.key) ?? [];
    if (what === 'bank' || what === 'program') {
      const t = track(part - 1); if (what === 'bank') return [{ ...p, set: (d, v) => setSound(d, t, v, P.getProgram(d, t)) }];
      return [{ ...p, options: programs(-1), set: (d, v) => setSound(d, t, P.getBank(d, t), v), dynamic: (d, ctx) => ({ options: programs(P.getBank(d, t), ctx?.names) }) }];
    }
    if (what === 'master') return [{ ...p, help: 'The part follows the master transpose' }];
    if (what === 'keys') return [{ ...p, help: 'The keyboard plays this part' }];
    if (what === 'sound') return [{ ...p, help: 'The part plays its sound' }];
    if (what === 'midiOut') return [{ ...p, help: 'The part sends to MIDI OUT' }];
    if (what === 'midiIn') return [{ ...p, help: 'MIDI IN plays this part' }];
    if (p.key === 'play') return [{ ...p, group: 'Keyb. mode', label: 'Keyb. mode', options: list(PLAY_MODES, 1) }];
    if (p.key === 'style.kind') return [{ ...p, options: list(['None', 'Style', 'User style']) }];
    if (p.key === 'style.number') { // 32 to a family of the panel, 16 to a user one
      const own = (names, each) => names.flatMap((f, k) => upTo(each).map((i) => [k * each + i, `${f} ${i + 1}`])), styles = own(FAMILIES, 32), users = own(['User 1', 'User 2', 'User 3', 'User 4'], 16);
      return [{ ...p, min: undefined, max: undefined, options: styles, dynamic: (d) => ({ hidden: !d[0xcf], options: d[0xcf] === 2 ? users : styles }) }];
    }
    if (/^ped\d\.does$/.test(p.key)) {
      const kinds = [0, 1].map((k) => { const d = new Uint8Array(P.PERFORMANCE); d.fill(k, 0x62, 0x65); return pedal(p.dynamic(d).options, k ? [[0x4000, 'Damper']] : []); });
      return [{ ...p, options: [...new Map([...kinds[0], ...kinds[1]])], dynamic: (d) => ({ options: kinds[d[p.offset - 3] ? 1 : 0] }) }];
    }
    const pad = /^pad(\d)\.(.+)$/.exec(p.key); if (!pad) return [p];
    const fn = 0x71 + +pad[1];
    if (pad[2] === 'does') return [{ ...p, options: PADS }];
    if (pad[2] === 'dynamic') return [{ ...p, label: 'Dyn', format: plusOne }];
    if (pad[2] !== 'program') return [p];
    const base = { group: p.group, section: p.section, offset: p.offset };
    return [p, { key: `pad${pad[1]}.track`, ...base, label: 'Track', options: upTo(32).map((i) => [i, String(i + 1)]), dynamic: (d) => (d[fn] === 0xbd ? {} : { hidden: true }) },
      { key: `pad${pad[1]}.scale`, ...base, label: 'User', options: upTo(8).map((i) => [i, String(i + 1)]), dynamic: (d) => (d[fn] === 0xbc ? {} : { hidden: true }) }];
  });
}

// ------------------------------------------------------------------ what it sends of the preset being played, by the single settings
/** [object, track, field, offset, count, what the answer has more than the byte]. */
export const PRESET_READS = [[0x13, 0, 0x46, 5], [0x13, 5, 0x50, 5], [0x13, 10, 0x5b, 1], [0x14, 0, 0xb6, 5], [0x14, 5, 0xc0, 5], [0x14, 10, 0xcb, 1]].map(([o, f, at, n]) => [o, 0, f, at, n, 0])
  .concat(upTo(P.TRACKS).flatMap((t) => [[0x15, 0, 0x10, 2, -1], [0x16, 0, 0x16, 10, 0], [0x17, 0, 0x20, 2, 0], [0x17, 3, 0x24, 2, 0], [0x18, 0, 0x26, 12, 0], [0x19, 0, 0x32, 7, 5], [0x1a, 0, 0x3a, 7, 5], [0x1b, 0, 0x45, 3, 0], [0x1c, 0, 0x4c, 8, 0]]
    .map(([o, f, at, n, more]) => [o, t, f, track(t) + at, n, more])));
/** The same to set it: the kinds of effects first, as the unit puts its own settings after each. */
export const PRESET_WRITES = [...PRESET_READS.filter((r) => r[4] === 5 && !r[1] && r[0] < 0x15).map(([o, t, f, at]) => [o, t, f, at, 1]), ...PRESET_READS.map((r) => (r[0] < 0x15 && r[4] === 5 ? [r[0], r[1], r[2] + 1, r[3] + 1, 4] : r))];
/** After such a read: what the unit works out from other bytes goes back into those. */
export function settle(d) {
  for (let n = 0; n < P.TRACKS; n++) {
    const t = track(n), from = d[t + 0x16], to = d[t + 0x17] & 3, both = (on, two) => (from & on ? (from & two ? 12 : 8) : 0);
    d[0xd4 + n] = both(1, 16) | to; d[0xf8 + n] = both(2, 32) | 3; d[t + 0x43] = d[t + 0x31]; d[t + 14] = 0xc2; putName(d, t + 4, NOTHING);
  }
  return d;
}

export function initPreset() {
  const d = P.initPerformance(); d[0xf5] = 0; d[0xd0] = d[0xd1] = 0;
  for (const n of upTo(P.TRACKS)) setSound(d, track(n), 0, 0);
  return d;
}

// ------------------------------------------------------------------ global settings: those that its pages show
const LEFT_OUT = new Set([0x42, 0x2c, 0x2f]); // no help language here; the two for a fixed chord mode are on no page
const GLOBAL_TEXT = { 0x3a: 'Pedal 1', 0x3b: 'Pedal 2', 0x3c: 'Damper' };
export function globalParams() {
  const own = P.globalParams({ bassFollow: false, outs: false, polarity: true }).filter((p) => !LEFT_OUT.has(p.offset) && (p.section !== 'inputs' || ['Volume', 'Pan'].includes(p.label))).map((p) => {
    const q = { ...p, label: GLOBAL_TEXT[p.offset] ?? p.label, group: { 'Footswitch polarity': 'Pedal polarity', 'Input 1': 'Mic', 'Input 2': 'Line' }[p.group] ?? p.group };
    if (p.offset === 0x2d || p.offset === 0x2e) delete q.dynamic;
    if (p.offset === 0x2d) Object.assign(q, { label: 'Split modes', help: 'Chords in the modes Up/Low, Multi and Acc. Split' });
    if (p.offset === 0x2e) Object.assign(q, { label: 'Full modes', options: list(['Normal', 'Extended'], 3), help: 'Chords in Full Keyb., Bass Split, Piano Style, Pro Split, Full and Manual Bass' });
    if (p.offset === 0x227 && !p.shift) q.options = [[0, 'Off'], [1, 'GM']];
    if (p.offset === 0x21f) q.help = 'On: every preset uses the channels and filters of this page';
    return q;
  });
  const at = own.findIndex((p) => p.offset === 0x36);
  own.splice(at + 1, 0, { key: 'g35', section: 'general', group: 'Arrange mode', label: 'Key Memory', offset: 0x35, options: [[0, 'Off'], [1, 'On']], control: 'switch' });
  return own;
}
export const GLOBAL_SECTIONS = P.GLOBAL_SECTIONS.map((s) => (/^lock/.test(s.key) ? { ...s, label: s.label.replace('track', 'part') } : s));
