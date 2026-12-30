// Studiologic Numa Piano (panel program 1.19). The messages and values come from that program, run in an emulator
// (tools/studiologic/numapiano_emu.mjs); docs/devices/studiologic-numa-piano.md.
//
// The unit plays from one record of 29 bytes, its presets have the same form. It takes a whole record as System Exclusive and
// sends one when a preset with MIDI channel 16 is chosen on the panel, both only at the MIDI sockets for input.
import { SOUNDS, REPORTS, UNIT, initUnit, unitValue, translator, cc, note, seq, opts, OCTAVES, TO } from './studiologic-numa-concert.js';
import { clamp } from './translate-helpers.js';

const NAME = 'Numa Piano', FAMILY = 'studiologic-numa-piano', PRESETS = 50;
// ---------------------------------------------------------------- the record: 29 bytes, then the number of the preset shown
const R = {
  upper: 0, lower: 1, layer: 2, split: 3, point: 4, octUpper: 5, octLower: 6, curve: 7, fixed: 8, reverb: 9, mix: 10, spare: 11, reverbTo: 12, mod: 13, amount: 14, speed: 15, modTo: 16,
  balance: 17, pedalTo: 18, holdTo: 19, program: 20, msb: 21, lsb: 22, channel: 23, octave: 24, volume: 25, midiOn: 26, soundOn: 27, mark: 28, number: 29,
}, RECORD = 29, SIZE = 30;
const HEAD = [0xf0, 0x00, 0x20, 0x1a, 0x01, 0x00];
export const toRecord = (d) => [...HEAD, d[R.number], ...d.slice(0, RECORD), 0xf7];
export const fromRecord = (raw) => (raw?.length === HEAD.length + RECORD + 2 && HEAD.every((b, i) => raw[i] === b) && raw[raw.length - 1] === 0xf7 ? check(Uint8Array.from([...raw.slice(HEAD.length + 1, -1), raw[HEAD.length]])) : null);
/** An own sound: Concert Grand alone. The MIDI channel is 16: the unit then reports what is changed on its panel. */
function init() {
  const d = new Uint8Array(SIZE);
  Object.entries({ lower: 6, point: 54, octUpper: 64, octLower: 64, curve: 2, fixed: 100, mix: 40, spare: 64, amount: 64, speed: 64, modTo: 1, balance: 64, channel: 15, octave: 64, volume: 100, soundOn: 1, mark: 85 }).forEach(([k, v]) => { d[R[k]] = v; });
  return d;
}
const HAS = [(d, a) => d[a] === 0 || d[a] === 1, (d, a) => d[a] === 0 || d[a] === 2];
const modeOf = (d) => (d[R.split] ? 2 : d[R.layer] ? 1 : 0), two = (x = {}) => ({ dynamic: (d) => ({ hidden: !modeOf(d) }), ...x });
// (the unit itself sets the level of an effect to 0 for a sound without it, and for both while the type is Off)
const both = (c, v, to, type) => (d) => [0, 1].map((ch) => cc(ch, c, d[R[type]] && HAS[ch](d, R[to]) ? d[R[v]] : 0));
const MIX = both(91, 'mix', 'reverbTo', 'reverb'), AMOUNT = both(93, 'amount', 'modTo', 'mod');
const P = [], add = (key, label, group, x = {}) => P.push({ key, label, group, offset: R[key], min: 0, max: 127, ...x });
const LIST = opts(SOUNDS.map(([n]) => n)), SAME = 'The names are those of the Numa Concert, which has the same numbers.', SW = { max: 1, options: opts(['Off', 'On']), control: 'switch' };
add('upper', 'Sound', 'Sound', { options: LIST, keyRange: false, help: SAME, dynamic: (d) => ({ label: modeOf(d) === 2 ? 'Upper sound' : modeOf(d) ? 'Sound 1' : 'Sound' }), msgs: (d) => [[0xc0, SOUNDS[d[R.upper]][1]]] });
add('mode', 'Two sounds', 'Sound', { offset: undefined, max: 2, options: opts(['Off', 'Layer', 'Split']), get: modeOf, set: (d, v) => { d[R.layer] = +(v === 1); d[R.split] = +(v === 2); }, relayout: true });
add('lower', 'Lower sound', 'Sound', { options: LIST, keyRange: false, dynamic: (d) => ({ hidden: !modeOf(d), label: modeOf(d) === 2 ? 'Lower sound' : 'Sound 2' }), msgs: (d) => [[0xc1, SOUNDS[d[R.lower]][1]]] });
add('balance', 'Balance', 'Sound', two({ format: (v) => (v === 64 ? 'Center' : v < 64 ? `Lower +${64 - v}` : `Upper +${v - 64}`), msgs: (d) => [cc(0, 7, Math.min(127, 2 * d[R.balance])), cc(1, 7, Math.min(127, 2 * (127 - d[R.balance])))] }));
add('point', 'Split point', 'Sound', { min: 35, max: 95, format: note, dynamic: (d) => ({ hidden: modeOf(d) !== 2 }), help: 'The highest key of the lower sound.' });
add('octUpper', 'Octave', 'Sound', { options: OCTAVES, dynamic: (d) => ({ label: modeOf(d) === 2 ? 'Octave upper' : modeOf(d) ? 'Octave 1' : 'Octave' }) });
add('octLower', 'Octave lower', 'Sound', { options: OCTAVES, dynamic: (d) => ({ hidden: !modeOf(d), label: modeOf(d) === 2 ? 'Octave lower' : 'Octave 2' }) });
add('mod', 'Type', 'Modulation effect', { options: opts(['Off', 'Chorus', 'Phaser', 'Rotary', 'Tremolo']), help: SAME, msgs: (d) => [cc(0, 81, d[R.mod]), ...AMOUNT(d)] });
add('amount', 'Amount', 'Modulation effect', { msgs: AMOUNT });
add('speed', 'Speed', 'Modulation effect', { msgs: (d) => [cc(0, 1, d[R.speed])] });
add('modTo', 'Applies to', 'Modulation effect', two({ options: TO }));
add('reverb', 'Type', 'Reverb', { options: opts(['Off', 'Room', 'Hall', 'Delay']), help: SAME, msgs: (d) => [cc(0, 80, d[R.reverb]), ...MIX(d)] });
add('mix', 'Mix', 'Reverb', { msgs: MIX });
add('reverbTo', 'Applies to', 'Reverb', two({ options: TO }));
add('curve', 'Velocity', 'Keyboard', { options: opts(['Fixed', '1 (light)', '2 (medium)', '3 (heavy)', 'Own curve']), relayout: true, help: 'With 1, a soft touch plays loudest. Own curve is the one in the memory of the unit.' });
add('fixed', 'Fixed velocity', 'Keyboard', { min: 1, dynamic: (d) => ({ hidden: d[R.curve] !== 0 }) });
add('holdTo', 'Hold pedal', 'Keyboard', two({ options: TO, help: 'The sound that the pedal plays on.' }));
add('pedalTo', 'Expression pedal', 'Keyboard', two({ options: TO, help: 'The sound that the pedal changes.' }));
add('soundOn', 'Own sounds', 'Keyboard', { ...SW, help: 'Off: the keys do not play the sounds of the unit.' });
add('number', 'Preset shown', 'Keyboard', { max: PRESETS - 1, options: seq(PRESETS, (i) => [i, `P${String(i + 1).padStart(2, '0')}`]), help: 'The number on the display.' });
add('midiOn', 'MIDI notes', 'MIDI', { ...SW, help: 'On: the keys play other units.' });
add('channel', 'Channel', 'MIDI', { max: 15, options: seq(16, (n) => [n, String(n + 1)]), help: 'On 16, the unit reports each change on its panel, and this page follows.' });
add('program', 'Program', 'MIDI', { options: seq(128, (n) => [n, String(n + 1)]) }); add('msb', 'Bank MSB', 'MIDI', { control: 'number' }); add('lsb', 'Bank LSB', 'MIDI', { control: 'number' });
add('octave', 'Octave', 'MIDI', { options: OCTAVES }); add('volume', 'Volume', 'MIDI');
for (const p of P) if (p.options) { p.max = Math.max(...p.options.map(([v]) => v)); p.min = Math.min(...p.options.map(([v]) => v)); }
for (const p of P) if (!p.msgs) p.sendKey = 'record'; // (each of these sends the whole record: a newer one takes the place of a waiting one)
/** Values that the unit can hold: a list value that does not exist goes to the nearest of the list. */
function check(d) {
  for (const p of P) { if (p.offset === undefined) continue; const v = d[p.offset]; d[p.offset] = p.options ? p.options.reduce((a, [x]) => (Math.abs(x - v) < Math.abs(a - v) ? x : a), p.options[0][0]) : clamp(v, p.min, p.max); }
  if (d[R.split]) { d[R.split] = 1; d[R.layer] = 0; } else d[R.layer] = d[R.layer] ? 1 : 0;
  d[R.spare] &= 127; d[R.mark] = 85;
  return d;
}
const nameOf = (d) => [SOUNDS[d[R.upper]]?.[0], modeOf(d) ? SOUNDS[d[R.lower]]?.[0] : null].filter(Boolean).join(' + ');
/** A change made on the panel (MIDI channel 16), or a preset chosen there. */
function receive(raw, data) {
  const got = fromRecord(raw); if (got) return got;
  const k = raw[0] & 0xf0, ch = raw[0] & 15, d = Uint8Array.from(data); if (d[R.channel] !== 15) return null;
  if (k === 0xb0 && ch === 15 && REPORTS[raw[1]]) { d[R[REPORTS[raw[1]]]] = raw[2]; return check(d); }
  if (k === 0xc0 && ch < 2) { const i = SOUNDS.findIndex(([, n]) => n === raw[1]); if (i < 0) return null; d[ch ? R.lower : R.upper] = i; return d; }
  return null;
}
const { toCommon, fromCommonFor } = translator({ R, SIZE, FAMILY, init, check, modeOf, nameOf });

// ---------------------------------------------------------------- demo mode: the unit's side, as its program does it
function simulate() {
  const st = { record: init(), unit: {} };
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw), k = b[0] & 0xf0, ch = b[0] & 15, d = st.record, rec = fromRecord(b), u = unitValue(b);
      if (rec) st.record = rec; else if (u) st.unit[u[0].key] = u[1];
      const s = SOUNDS.findIndex(([, n]) => n === b[1]);
      if (k === 0xc0 && s >= 0 && ch < 2) d[ch ? R.lower : R.upper] = s;
      if (k === 0xb0 && ch < 2 && b[1] === 80) d[R.reverb] = b[2] < 4 ? b[2] : 0;
      if (k === 0xb0 && ch < 2 && b[1] === 81) d[R.mod] = b[2] < 5 ? b[2] : 0;
      return [];
    },
  };
}

const sound = {
  key: 'preset', page: 'Preset', icon: '♪', label: 'Preset', size: SIZE, cols: 4, init, params: P, autoLoad: false, name: nameOf, receive,
  sendParam: (p, _v, d) => (p.msgs ? p.msgs(d) : [toRecord(d)]),
  note: `To read a preset, choose it on the ${NAME}. The unit sends it only if it was stored with MIDI channel 16. To store: Send all, then hold Function and press Bass 2 on the unit, choose the number, press Function, then minus.`,
  sendAll: { label: 'Send all', title: `The whole sound to the ${NAME}. Notes that sound now stop. Nothing is stored`, memory: false, build: (d) => [toRecord(d)] },
  toSyx: (d) => [toRecord(d)], fromSyx: (msgs) => { for (const m of msgs) { const d = fromRecord(m); if (d) return d; } return null; },
  generator: { exclude: (p) => p.group === 'MIDI' || /^(soundOn|number|mode|curve|fixed|holdTo|pedalTo|octUpper|octLower|point)$/.test(p.key) },
  toCommon, fromCommon: (c, base) => fromCommonFor(NAME, c, base),
};
const unit = {
  key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit settings', size: UNIT.length, cols: 4, init: initUnit, params: UNIT, mainlib: false, autoLoad: false, name: () => '',
  sendParam: (p, v) => p.msg(v),
  note: 'These values are not part of a preset. The knobs of the unit set them again when you turn them.',
  sendAll: { label: 'Send all', title: `All values of this page to the ${NAME}. Nothing is stored`, memory: false, build: (d) => UNIT.map((p) => p.msg(d[p.offset])) },
};
const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x1a, shown = (d) => `P${String(d[R.number] + 1).padStart(2, '0')}`;
export default {
  sysex: { manufacturer: [0x00, 0x20, 0x1a] }, deviceId: false, identity: false, sds: false, defaultChannel: 0,
  coverage: `Edits all settings of a preset of the ${NAME}: two sounds with layer or split, both effects, the keyboard and MIDI, and also volume, bass, treble and tuning. The page follows the panel of the unit. The 50 presets are chosen and stored on the unit.`,
  unitSetup: [
    { name: 'Connection', value: 'MIDI IN and MIDI OUT', need: 'editing.', required: true, more: `The USB port of the ${NAME} sends MIDI, but it does not use what it receives.` },
    { name: 'MIDI channel', value: '16', need: 'the page to follow the panel.', more: 'Send all sets it too, with Channel on 16. The unit sends a preset only if the preset was stored with this channel.' },
  ],
  simulate,
  recognise: (raw) => !!fromRecord(raw), isOwn: (raw) => !!fromRecord(raw) || !!unitValue(raw),
  describe: (raw) => { const d = fromRecord(raw), u = unitValue(raw); return d ? `${NAME} preset ${shown(d)} "${nameOf(d)}"` : u ? `${NAME} ${u[0].label.toLowerCase()} ${u[0].format ? u[0].format(u[1]) : u[1]}` : null; },
  libraryItems: (msgs) => msgs.map((m) => fromRecord(m)).filter(Boolean).map((d, k) => ({ key: `p${k}`, label: shown(d), name: nameOf(d), object: 'preset', data: d, msgs: [toRecord(d)] })),
  neverSend: (raw) => (own(raw) && !fromRecord(raw) ? `a message that the editor does not use on the ${NAME}` : null),
  objects: [sound, unit],
  midiNotes: [
    'Program change on channel 1 selects the sound, on channel 2 the second sound (with layer or split on).',
    'Controllers on channels 1 and 2: 1 (effect speed), 7, 11, 64, 80 (reverb type), 81 (effect type), 91 (reverb mix), 93 (effect amount).',
    'Whole sound: F0 00 20 1A 01 00, number of the preset, 29 values, F7. The unit sends the same message when you choose a preset that has MIDI channel 16.',
  ],
  _test: { R, P, UNIT, init, initUnit, check, toRecord, fromRecord, receive, unitValue, modeOf },
};
