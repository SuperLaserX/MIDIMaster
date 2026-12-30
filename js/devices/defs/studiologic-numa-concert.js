// Studiologic Numa Concert (OS 2.3) and Numa Stage (OS 2.2): one program for both. The messages and values come from the
// maker's manual and from that program, run in an emulator (tools/studiologic/numa2_emu.mjs);
// docs/devices/studiologic-numa-concert.md.
//
// The unit plays from one record of 35 bytes, its presets have the same form. It takes a whole record as System Exclusive and
// sends one when a preset is chosen on the panel, both only at the MIDI sockets for input (USB sends, it does not receive).
import { emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { checksum } from '../../core/midi/roland.js';
import { hashBytes, tidy, clamp, nearestName } from './translate-helpers.js';

export const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), opts = (l) => l.map((t, i) => [i, t]);
const plus = (mid, unit = '') => (v) => `${v > mid ? '+' : ''}${v - mid}${unit}`;
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const note = (v) => `${NOTE[v % 12]}${Math.floor(v / 12) - 1}`;
const FAMILY = 'studiologic-numa-concert', PRESETS = 50;
/** The sounds in the order of the buttons: [name, program change]. */
export const SOUNDS = [['Concert Grand', 0], ['Stage Grand', 1], ['E Piano 1', 4], ['E Piano 2', 2], ['E Piano 3', 5], ['Clavi', 7], ['Pad 1', 50], ['Pad 2', 48], ['Organ 1', 17], ['Organ 2', 18], ['Bass 1', 32], ['Bass 2', 33]];
const STRINGS = [0, 16, 18, 20, 22, 24, 28, 33, 38, 43, 48]; // what the unit reports for the strings resonance Off to 10
export const cc = (ch, c, v) => [0xb0 | ch, c, v & 127];

// ---------------------------------------------------------------- the record: 35 bytes, then the number of the preset shown
const R = {
  upper: 0, lower: 1, layer: 2, split: 3, point: 4, octUpper: 5, octLower: 6, curve: 7, fixed: 8, strings: 9, reverb: 10, mix: 11, spare: 12, reverbTo: 13,
  mod: 14, amount: 15, speed: 16, modTo: 17, balance: 18, pedalTo: 19, holdTo: 20, a: 21, b: 26, volume: 31, flags: 32, bank: 33, mark: 34, number: 35,
}, RECORD = 35, SIZE = 36;
const HEAD = [0xf0, 0x00, 0x20, 0x1a, 0x01, 0x00];
export const toRecord = (d) => [...HEAD, d[R.number], ...d.slice(0, RECORD), 0xf7];
export const fromRecord = (raw) => (raw?.length === HEAD.length + RECORD + 2 && HEAD.every((b, i) => raw[i] === b) && raw[raw.length - 1] === 0xf7 ? check(Uint8Array.from([...raw.slice(HEAD.length + 1, -1), raw[HEAD.length]])) : null);
/** An own sound: Concert Grand alone. Zone A stands on channel 16: the unit then reports what is changed on its panel. */
function init() {
  const d = new Uint8Array(SIZE);
  Object.entries({ lower: 6, point: 54, octUpper: 64, octLower: 64, curve: 2, fixed: 100, strings: 3, mix: 40, spare: 64, amount: 64, speed: 64, modTo: 1, balance: 64, volume: 100, flags: 6, bank: 1, mark: 85 }).forEach(([k, v]) => { d[R[k]] = v; });
  d[R.a + 3] = 15; d[R.a + 4] = 64; d[R.b + 3] = 1; d[R.b + 4] = 64;
  return d;
}
export const TO = opts(['Both', 'Upper', 'Lower']), OCTAVES = seq(7, (i) => [28 + 12 * i, `${i > 3 ? '+' : ''}${i - 3}`]);
const HAS = [(d, a) => d[a] !== 2, (d, a) => d[a] !== 1];
const modeOf = (d) => (d[R.split] ? 2 : d[R.layer] ? 1 : 0), two = (x = {}) => ({ dynamic: (d) => ({ hidden: !modeOf(d) }), ...x });
// (the unit itself sets the level of an effect to 0 for a sound without it, and for both while the type is Off)
const both = (c, v, to, type) => (d) => [0, 1].map((ch) => cc(ch, c, d[R[type]] && HAS[ch](d, R[to]) ? d[R[v]] : 0));
const MIX = both(91, 'mix', 'reverbTo', 'reverb'), AMOUNT = both(93, 'amount', 'modTo', 'mod');
const flag = (bit) => ({ get: (d) => (d[R.flags] >> bit) & 1, set: (d, v) => { d[R.flags] = v ? d[R.flags] | (1 << bit) : d[R.flags] & ~(1 << bit); }, offset: undefined, max: 1, options: opts(['Off', 'On']), control: 'switch' });
const P = [], add = (key, label, group, x = {}) => P.push({ key, label, group, offset: R[key], min: 0, max: 127, ...x });
const LIST = opts(SOUNDS.map(([n]) => n));
add('upper', 'Sound', 'Sound', { options: LIST, keyRange: false, dynamic: (d) => ({ label: modeOf(d) === 2 ? 'Upper sound' : modeOf(d) ? 'Sound 1' : 'Sound' }), msgs: (d) => [[0xc0, SOUNDS[d[R.upper]][1]]] });
add('mode', 'Two sounds', 'Sound', { offset: undefined, max: 2, options: opts(['Off', 'Layer', 'Split']), get: modeOf, set: (d, v) => { d[R.layer] = +(v === 1); d[R.split] = +(v === 2); }, relayout: true });
add('lower', 'Lower sound', 'Sound', { options: LIST, keyRange: false, dynamic: (d) => ({ hidden: !modeOf(d), label: modeOf(d) === 2 ? 'Lower sound' : 'Sound 2' }), msgs: (d) => [[0xc1, SOUNDS[d[R.lower]][1]]] });
add('balance', 'Balance', 'Sound', two({ format: (v) => (v === 64 ? 'Center' : v < 64 ? `Lower +${64 - v}` : `Upper +${v - 64}`), msgs: (d) => [cc(0, 7, Math.min(127, 2 * d[R.balance])), cc(1, 7, Math.min(127, 2 * (127 - d[R.balance])))] }));
add('point', 'Split point', 'Sound', { min: 35, max: 95, format: note, dynamic: (d) => ({ hidden: modeOf(d) !== 2 }), help: 'The highest key of the lower sound.' });
add('octUpper', 'Octave', 'Sound', { options: OCTAVES, dynamic: (d) => ({ label: modeOf(d) === 2 ? 'Octave upper' : modeOf(d) ? 'Octave 1' : 'Octave' }) });
add('octLower', 'Octave lower', 'Sound', { options: OCTAVES, dynamic: (d) => ({ hidden: !modeOf(d), label: modeOf(d) === 2 ? 'Octave lower' : 'Octave 2' }) });
add('mod', 'Type', 'Modulation effect', { options: opts(['Off', 'Chorus', 'Phaser', 'Rotary', 'Tremolo']), msgs: (d) => [cc(0, 81, d[R.mod]), ...AMOUNT(d)] });
add('amount', 'Amount', 'Modulation effect', { msgs: AMOUNT });
add('speed', 'Speed', 'Modulation effect', { msgs: (d) => [cc(0, 13, d[R.speed])], help: 'The free wheel of the unit: tremolo speed, phaser speed and feedback, or rotary slow and fast.' });
add('modTo', 'Applies to', 'Modulation effect', two({ options: TO }));
add('reverb', 'Type', 'Reverb', { options: opts(['Off', 'Room', 'Hall', 'Delay']), msgs: (d) => [cc(0, 80, d[R.reverb]), ...MIX(d)] });
add('mix', 'Mix', 'Reverb', { msgs: MIX });
add('reverbTo', 'Applies to', 'Reverb', two({ options: TO }));
add('curve', 'Velocity', 'Keyboard', { options: opts(['Fatar Touch', 'Low', 'Mid', 'High', 'Fixed']), relayout: true, help: 'Fatar Touch is the curve that the unit made from your playing.' });
add('fixed', 'Fixed velocity', 'Keyboard', { min: 1, dynamic: (d) => ({ hidden: d[R.curve] !== 4 }) });
add('strings', 'Strings resonance', 'Keyboard', { max: 10, format: (v) => (v ? String(v) : 'Off'), help: 'The unit switches it off while a modulation effect is on.' });
add('holdTo', 'Hold pedal', 'Keyboard', two({ options: TO, help: 'The sound that the pedal plays on.' }));
add('pedalTo', 'Expression pedal', 'Keyboard', two({ options: TO, help: 'The sound that the pedal changes.' }));
add('bankOn', 'Sound bank', 'Keyboard', { offset: R.bank, max: 1, options: opts(['Off', 'On']), control: 'switch', help: 'Off: the keys do not play the sounds of the unit.' });
add('number', 'Preset shown', 'Keyboard', { max: PRESETS - 1, options: seq(PRESETS, (i) => [i, `P${String(i + 1).padStart(2, '0')}`]), help: 'The number on the display. STORE on the unit starts there.' });
add('module', 'MIDI module', 'MIDI module', { ...flag(0), help: 'On: the keys play other units with the two zones.' });
add('volume', 'Volume', 'MIDI module');
['a', 'b'].forEach((z, i) => {
  const G = `Zone ${z.toUpperCase()} (${['Lower', 'Upper'][i]})`, at = R[z], q = (key, label, n, x = {}) => add(`${z}.${key}`, label, G, { offset: at + n, ...x });
  add(`${z}.on`, 'On', G, flag(i + 1));
  q('channel', 'Channel', 3, { max: 15, options: seq(16, (n) => [n, String(n + 1)]), ...(i ? {} : { help: 'On 16, the unit reports each change on its panel, and this page follows.' }) });
  q('program', 'Program', 0, { options: seq(128, (n) => [n, String(n + 1)]) }); q('msb', 'Bank MSB', 2, { control: 'number' }); q('lsb', 'Bank LSB', 1, { control: 'number' });
  q('octave', 'Octave', 4, { options: OCTAVES });
});
for (const p of P) if (p.options) { p.max = Math.max(...p.options.map(([v]) => v)); p.min = Math.min(...p.options.map(([v]) => v)); }
for (const p of P) if (!p.msgs) p.sendKey = 'record'; // (each of these sends the whole record: a newer one takes the place of a waiting one)
/** Values that the unit can hold: a list value that does not exist goes to the nearest of the list. */
function check(d) {
  for (const p of P) { if (p.offset === undefined) continue; const v = d[p.offset]; d[p.offset] = p.options ? p.options.reduce((a, [x]) => (Math.abs(x - v) < Math.abs(a - v) ? x : a), p.options[0][0]) : clamp(v, p.min, p.max); }
  if (d[R.split]) { d[R.split] = 1; d[R.layer] = 0; } else d[R.layer] = d[R.layer] ? 1 : 0;
  d[R.flags] &= 7; d[R.spare] &= 127; d[R.mark] = 85;
  return d;
}
const nameOf = (d) => [SOUNDS[d[R.upper]]?.[0], modeOf(d) ? SOUNDS[d[R.lower]]?.[0] : null].filter(Boolean).join(' + ');
/** A change made on the panel (zone A on channel 16), or a preset chosen there. */
export const REPORTS = { 80: 'reverb', 81: 'mod', 91: 'mix', 93: 'amount', 13: 'speed', 8: 'balance' };
function receive(raw, data) {
  const got = fromRecord(raw); if (got) return got;
  const k = raw[0] & 0xf0, ch = raw[0] & 15, d = Uint8Array.from(data);
  if (k === 0xb0 && ch === 15 && REPORTS[raw[1]]) { d[R[REPORTS[raw[1]]]] = raw[2]; return check(d); }
  if (k === 0xb0 && ch === 15 && raw[1] === 113) { const i = STRINGS.indexOf(raw[2]); if (i < 0) return null; d[R.strings] = i; return d; }
  if (k === 0xc0 && ch < 2 && d[R.a + 3] === 15) { const i = SOUNDS.findIndex(([, n]) => n === raw[1]); if (i < 0) return null; d[ch ? R.lower : R.upper] = i; return d; }
  return null;
}

// ---------------------------------------------------------------- unit page: not part of a preset
const DB = (v) => `${((v * 24) / 127 - 12).toFixed(1)} dB`; // as the sound processor takes them: shelves at 180 Hz and 3500 Hz
export const UNIT = [
  { key: 'level', label: 'Volume', group: 'Output', offset: 0, max: 127, start: 100, msg: (v) => [0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x00, v, 0xf7] },
  { key: 'bass', label: 'Bass', group: 'Output', offset: 1, max: 127, start: 64, format: DB, msg: (v) => gs(0x40, 0x03, 0x04, v) },
  { key: 'treble', label: 'Treble', group: 'Output', offset: 2, max: 127, start: 64, format: DB, msg: (v) => gs(0x40, 0x03, 0x0c, v) },
  { key: 'tune', label: 'Master tune', group: 'Tuning', offset: 3, max: 198, start: 99, format: plus(99, ' cents'), msg: (v) => { const n = 0x400 + (v - 99) * 10; return gs(0x40, 0, 0, 0, n >> 8, (n >> 4) & 15, n & 15); } },
].map((p) => ({ min: 0, ...p }));
// The unit sends 0 as the sum and does not look at it; the editor sends the right one, so that the message is a whole one everywhere.
const gs = (...b) => [0xf0, 0x41, 0x00, 0x42, 0x12, ...b, checksum(b), 0xf7];
export const initUnit = () => Uint8Array.from(UNIT.map((p) => p.start));
export const unitValue = (raw) => {
  for (const p of UNIT) {
    const m = p.msg(0); if (raw?.length !== m.length) continue;
    if (p.key === 'tune') { if (m.slice(0, 9).every((b, i) => raw[i] === b)) return [p, clamp(Math.round(((raw[9] << 8 | raw[10] << 4 | raw[11]) - 0x400) / 10) + 99, 0, 198)]; } else {
      const at = p.key === 'level' ? 6 : 8; if (m.every((b, i) => i === at || (i === at + 1 && p.key !== 'level') || raw[i] === b)) return [p, raw[at]];
    }
  }
  return null;
};

// ---------------------------------------------------------------- library
/** Both ways to the common form, for a record with these places (the Numa Piano has the same record without some bytes). */
export function translator({ R, SIZE, FAMILY, init, check, modeOf, nameOf }) {
  function toCommon(d) {
    const mode = modeOf(d), bal = [Math.min(127, 2 * d[R.balance]), Math.min(127, 2 * (127 - d[R.balance]))];
    const parts = [0, 1].map((i) => {
      const [name, number] = SOUNDS[d[i ? R.lower : R.upper]], oct = d[i ? R.octLower : R.octUpper] - 64;
      return { label: mode === 2 ? ['Upper', 'Lower'][i] : `Sound ${i + 1}`, on: i ? !!mode : true, channel: i, name, program: { bank: 0, number }, level: mode ? bal[i] / 127 : 1, transpose: oct, keyLow: mode === 2 && !i ? d[R.point] + 1 : 0, keyHigh: mode === 2 && i ? d[R.point] : 127 };
    });
    return { model: COMMON_MODEL, kind: 'performance', name: nameOf(d), keyMode: mode === 2 ? 'split' : 'layer', parts, extra: { family: FAMILY, model: FAMILY, data: toBase64(d), match: hashBytes(d) } };
  }
  function fromCommonFor(NAME, c, base) {
    const r = emptyReport(), d = Uint8Array.from(base?.length === SIZE ? base : init());
    if (c?.extra?.family === FAMILY && c.extra.data) { const raw = fromBase64(c.extra.data); if (raw.length === SIZE) { r.mapped.push('every setting'); return { data: check(Uint8Array.from(raw)), report: r }; } }
    const parts = (c?.parts ?? []).filter((p) => p?.on !== false), names = SOUNDS.map(([n]) => n), level = [1, 1];
    // with a split, the higher part is the upper sound
    if (c?.keyMode === 'split' && parts.length > 1 && (parts[0].keyLow ?? 0) < (parts[1].keyLow ?? 0)) parts.splice(0, 2, parts[1], parts[0]);
    d[R.layer] = d[R.split] = 0;
    parts.forEach((p, i) => {
      if (i > 1) { r.dropped.push(`part ${i + 1}: the ${NAME} plays two sounds`); return; }
      const k = p?.name ? nearestName(p.name, names) : -1;
      if (k >= 0) { d[i ? R.lower : R.upper] = k; r.approximated.push(`sound ${i + 1}: ${names[k]} for ${p.name}`); } else r.dropped.push(`sound ${i + 1}: ${p?.name ?? 'no name'}`);
      if (Number.isFinite(p?.level)) level[i] = Math.max(0, Math.min(1, p.level));
      if (Number.isFinite(p?.transpose)) { const o = clamp(Math.round(p.transpose / 12), -3, 3); d[i ? R.octLower : R.octUpper] = 64 + 12 * o; }
    });
    if (parts.length > 1) {
      if (c.keyMode === 'split') { d[R.split] = 1; if (Number.isFinite(parts[1].keyHigh) && parts[1].keyHigh < 127) d[R.point] = clamp(parts[1].keyHigh, 35, 95); r.mapped.push('split'); } else d[R.layer] = 1;
      d[R.balance] = level[0] >= level[1] ? 127 - Math.round(63.5 * (level[1] / (level[0] || 1))) : Math.round(63.5 * (level[0] / level[1])); r.approximated.push('levels: as the balance');
    }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommonFor };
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
      if (k === 0xc0 && s >= 0 && ch === 0) d[R.upper] = s;
      if (k === 0xc0 && s >= 0 && ch === 1 && modeOf(d)) d[R.lower] = s;
      if (k === 0xb0 && ch < 2 && b[1] === 80) d[R.reverb] = b[2] < 4 ? b[2] : 0;
      if (k === 0xb0 && ch < 2 && b[1] === 81) d[R.mod] = b[2] < 5 ? b[2] : 0;
      return [];
    },
  };
}

export function build(NAME) {
  const sound = {
    key: 'preset', page: 'Preset', icon: '♪', label: 'Preset', size: SIZE, cols: 4, init, params: P, autoLoad: false, name: nameOf, receive,
    sendParam: (p, _v, d) => (p.msgs ? p.msgs(d) : [toRecord(d)]),
    note: `To read a preset, choose it on the ${NAME}. The unit sends it if its zone A is on channel 16. To store: Send all, then FUNCTION and STORE on the unit.`,
    sendAll: { label: 'Send all', title: `The whole sound to the ${NAME}. Notes that sound now stop. Nothing is stored`, memory: false, build: (d) => [toRecord(d)] },
    toSyx: (d) => [toRecord(d)], fromSyx: (msgs) => { for (const m of msgs) { const d = fromRecord(m); if (d) return d; } return null; },
    generator: { exclude: (p) => /^(a|b)\.|^(volume|module|bankOn|number|mode|curve|fixed|holdTo|pedalTo|octUpper|octLower|point)$/.test(p.key) },
    toCommon, fromCommon: (c, base) => fromCommonFor(NAME, c, base),
  };
  const unit = {
    key: 'unit', page: 'Unit', icon: '⚙', label: 'Unit settings', size: UNIT.length, cols: 4, init: initUnit, params: UNIT, mainlib: false, autoLoad: false, name: () => '',
    sendParam: (p, v) => p.msg(v),
    receive: (raw, data) => { const u = unitValue(raw); if (!u) return null; const d = Uint8Array.from(data); d[u[0].offset] = u[1]; return d; },
    note: 'These values are not part of a preset. The tuning lasts until you switch the unit off.',
    sendAll: { label: 'Send all', title: `All values of this page to the ${NAME}. Nothing is stored`, memory: false, build: (d) => UNIT.map((p) => p.msg(d[p.offset])) },
  };
  const own = (raw) => raw?.[0] === 0xf0 && raw[1] === 0 && raw[2] === 0x20 && raw[3] === 0x1a;
  return {
    sysex: { manufacturer: [0x00, 0x20, 0x1a] }, deviceId: false, identity: false, sds: false, defaultChannel: 0,
    coverage: `Edits all settings of a preset of the ${NAME}: two sounds with layer or split, both effects, the keyboard and the two MIDI zones, and also volume, bass, treble and tuning. The page follows the panel of the unit. The 50 presets are chosen and stored on the unit.`,
    unitSetup: [
      { name: 'Connection', value: 'MIDI IN and MIDI OUT', need: 'editing.', required: true, more: `The USB port of the ${NAME} sends MIDI, but it does not receive it.` },
      { name: 'Zone A channel', value: '16', where: 'EDIT, A-Lower, Channel', need: 'the page to follow the panel.', more: 'Send all sets it too, with Channel of zone A on 16. The unit sends a preset only if the preset was stored with this channel.' },
    ],
    simulate,
    recognise: (raw) => !!fromRecord(raw), isOwn: (raw) => !!fromRecord(raw) || !!unitValue(raw),
    describe: (raw) => { const d = fromRecord(raw), u = unitValue(raw); return d ? `${NAME} preset P${String(d[R.number] + 1).padStart(2, '0')} "${nameOf(d)}"` : u ? `${NAME} ${u[0].label.toLowerCase()} ${u[0].format ? u[0].format(u[1]) : u[1]}` : null; },
    libraryItems: (msgs) => msgs.map((m) => fromRecord(m)).filter(Boolean).map((d, k) => ({ key: `p${k}`, label: `P${String(d[R.number] + 1).padStart(2, '0')}`, name: nameOf(d), object: 'preset', data: d, msgs: [toRecord(d)] })),
    neverSend: (raw) => (own(raw) && !fromRecord(raw) ? `a message that the editor does not use on the ${NAME}` : null),
    objects: [sound, unit],
    midiNotes: [
      'Program change on channel 1 selects the sound, on channel 2 the second sound (with layer or split on).',
      'Controllers on channels 1 and 2: 7, 11, 64, 80 (reverb type), 81 (modulation type), 91 (reverb mix), 93 (modulation amount), 13 (modulation speed).',
      'Whole sound: F0 00 20 1A 01 00, number of the preset, 35 values, F7. The unit sends the same message when you choose a preset with zone A on channel 16.',
    ],
    _test: { R, P, UNIT, init, initUnit, check, toRecord, fromRecord, receive, unitValue, modeOf, STRINGS },
  };
}
export default build('Numa Concert');
