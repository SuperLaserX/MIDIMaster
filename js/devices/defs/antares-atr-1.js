// Antares ATR-1 and ATR-1a (pitch correction, 1998): from the owner's manual of the ATR-1a (fromDocs, docs/devices/antares-atr-1.md).
//   F0 00 01 26 <device> <0 program mode | 1 song mode | 2 bypass on | 3 bypass off> F7
//   F0 00 01 26 <device> 04 0E <14 bytes> F7  system     05 1F <31 bytes>  a program     06 22 <34 bytes>  a song
// There is only a MIDI IN: nothing can be read. Programs, songs and system settings go to permanent memory at once, so
// each of these sends asks first; 200 ms of pause after each. The unit does not check values: out of range is never sent.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';

const ID = 'antares-atr-1', UNIT = 'Antares ATR-1', PROGRAMS = 50, SONGS = 20, CHARS = 13, range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from), chan = (ctx) => (ctx?.channel ?? 0) & 15, dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const msg = (ctx, ...body) => [0xf0, 0, 1, 0x26, dev(ctx), ...body, 0xf7];
export const DELAYS = [0, 10, 20, 45, 70, 100, 140, 190, 230, 270, 315, 370, 435, 510, 600, 710, 830, 970, 1140, 1340, 1575, 1850, 2170, 2550, 3000, 3500], NOTES = 'C|C♯|D|D♯|E|F|F♯|G|G♯|A|A♯|B'.split('|'), WAVES = ['Off', 'SINE', 'SQUARE', 'SAW'];
/** The limits of each byte: [lowest, highest]. A step of a song: 0, 1 to 50, or 7C to 7F. */
const r = (n, a, b) => Array.from({ length: n }, () => [a, b]), VIB = [[0, 3], [0, 100], [1, 97], [0, 25]], CC = [13, 31], TEXT = r(CHARS, 32, 127);
const KIND = {
  4: { size: 14, word: 'system settings', limits: [[0, 16], ...r(6, 0, 1), ...r(3, ...CC), [0, 1], [1, 25], [0, 100], [0, 1]] }, 5: { size: 31, word: 'program', top: PROGRAMS, limits: [[1, PROGRAMS], [0, 25], ...r(12, 0, 2), ...VIB, ...TEXT] },
  6: { size: 34, word: 'song', top: SONGS, limits: [[1, SONGS], [0, 25], ...VIB, ...TEXT, ...r(15, 0, 127)] },
};
const fits = (k, d) => d.length === KIND[k].size && KIND[k].limits.every(([a, b], i) => d[i] >= a && d[i] <= b) && (k !== 6 || Array.from(d.slice(19)).every((v) => v <= PROGRAMS || v > 0x7b));
/** {what: 0 to 6, data} of a whole message in range; null else. */
function parse(m) { if (m?.[0] !== 0xf0 || m[1] !== 0 || m[2] !== 1 || m[3] !== 0x26 || m[4] > 15 || m.at(-1) !== 0xf7) return null; const what = m[5]; if (what < 4) return m.length === 7 ? { what, data: [] } : null; const k = KIND[what], data = Array.from(m.slice(7, -1)); return k && m[6] === k.size && fits(what, data) ? { what, data } : null; }
function write(ctx, what, d) { if (!fits(what, d)) throw new Error(`These ${KIND[what].word} have values the unit does not have. Nothing was sent.`); return msg(ctx, what, KIND[what].size, ...d); }

// ------------------------------------------------------------------ names: the two last signs are arrows, 5C is a yen
const SIGNS = { 0x5c: '¥', 126: '→', 127: '←' }, BACK = { '¥': 0x5c, '→': 126, '←': 127 };
const textAt = (at) => (d) => Array.from(d.slice(at, at + CHARS), (c) => SIGNS[c] ?? String.fromCharCode(c)).join('').trimEnd(), putAt = (at) => (d, t) => { const s = [...String(t ?? '')]; for (let i = 0; i < CHARS; i++) { const c = s[i] ?? ' '; d[at + i] = BACK[c] ?? (/[ -[\]-}]/.test(c) ? c.charCodeAt(0) : 32); } return d; };
const nameField = (get, set) => ({ length: CHARS, get, set, label: 'Name', help: '13 letters, digits and signs' });
const SPEED = { min: 0, max: 25, help: '0 is the fastest. 6 to 10 is usual for voices' }, HZ = { min: 1, max: 97, format: (v) => `${(v / 10).toFixed(1)} Hz`, parse: (t) => { const n = Number.parseFloat(t); return Number.isFinite(n) ? clamp(10 * n, 1, 97) : null; } };
const DLY = { min: 0, max: 25, format: (v) => `${DELAYS[v]} ms`, parse: (t) => { const n = Number.parseFloat(t); return Number.isFinite(n) ? DELAYS.reduce((b, x, i) => (Math.abs(x - n) < Math.abs(DELAYS[b] - n) ? i : b), 0) : null; } };
const list = (names, from = 0) => ({ options: names.map((x, i) => [i + from, x]), control: 'list' }), ONOFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, knob = (key, offset, group, label, x) => ({ key, offset, group, label, control: 'knob', ...x, send: () => [] });
const vibrato = (at) => [knob('vtype', at, 'Vibrato', 'Wave', { ...list(WAVES), relayout: true }), knob('vdepth', at + 1, 'Vibrato', 'Depth', { min: 0, max: 100, format: (v) => `${v} cents`, parse: (t) => clamp(Number.parseFloat(t) || 0, 0, 100), help: 'Also the most that the modulation wheel can give' }), knob('vrate', at + 2, 'Vibrato', 'Rate', HZ), knob('vdelay', at + 3, 'Vibrato', 'Delay', DLY)];
const lost = (what, n, d) => `Store ${d}in ${what} ${n}? What it holds is lost: the unit cannot send it, so there is no copy.`;
/** The places of programs or songs: store asks, nothing is read; Play selects the mode, then the place. */
const places = (what, k, name) => ({
  label: `${what}s`, banks: [[0, `${what}s 1 to ${KIND[k].top}`]], count: () => KIND[k].top, slotLabel: (_b, i) => String(i + 1), name, needs: ['sysex'], recallNeeds: ['sysex', 'pc'], recall: (_b, i, ctx) => [msg(ctx, k - 5), [0xc0 | chan(ctx), i]],
  store: (_b, i, ctx, d) => { const x = Uint8Array.from(d); x[0] = i + 1; return [write(ctx, k, x)]; }, storeQuestion: (_b, i, _ctx, d) => lost(what.toLowerCase(), i + 1, name(d) ? `"${name(d)}" ` : ''), note: () => `The unit cannot tell what it holds. A stored ${what.toLowerCase()} is heard when it is selected again.`,
});

// ------------------------------------------------------------------ programs
const SCALES = { Chromatic: range(12), Major: [0, 2, 4, 5, 7, 9, 11], 'Natural minor': [0, 2, 3, 5, 7, 8, 10], 'Harmonic minor': [0, 2, 3, 5, 7, 8, 11], Dorian: [0, 2, 3, 5, 7, 9, 10], Phrygian: [0, 1, 3, 5, 7, 8, 10], Mixolydian: [0, 2, 4, 5, 7, 9, 10] };
export const scaleOf = (key, name) => range(12).map((n) => (SCALES[name].includes((n - key + 12) % 12) ? 1 : 0));
const progName = textAt(18), setProgName = putAt(18), initProgram = () => setProgName(Uint8Array.from([1, 8, ...range(12).fill(1), 0, 20, 50, 13, ...range(CHARS).fill(32)]), 'Init');
function toCommon(d) {
  const effects = { pitch: { type: 'Pitch correction', speed: d[1] / 25, notes: Array.from(d.slice(2, 14)), level: 1 } }; if (d[14]) effects.modulation = { type: 'Vibrato', wave: WAVES[d[14]], hz: d[16] / 10, rate: d[16] / 97, depth: d[15] / 100, delayMs: DELAYS[d[17]], level: 1 };
  return { model: 1, kind: 'effect', name: progName(d), effects, extra: { family: ID, model: ID, data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c) {
  const rep = emptyReport(), x = c?.extra; if (x?.family === ID && Array.isArray(x.data) && fits(5, x.data)) { rep.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data), report: tidy(rep) }; }
  const d = initProgram(), used = new Set(), { pitch, modulation: mod } = c?.effects ?? {}; if (c?.name) setProgName(d, c.name);
  if (Array.isArray(pitch?.notes) && pitch.notes.length === 12) { used.add('pitch'); pitch.notes.forEach((v, i) => { d[2 + i] = clamp(v, 0, 2); }); if (Number.isFinite(pitch.speed)) d[1] = clamp(25 * pitch.speed, 0, 25); rep.mapped.push('Notes and speed'); }
  if (mod && /vibr/i.test(mod.type ?? '') && (mod.level ?? 1) > 0) { used.add('modulation'); d[14] = Math.max(1, WAVES.indexOf(mod.wave)); if (Number.isFinite(mod.depth)) d[15] = clamp(100 * mod.depth, 0, 100); if (Number.isFinite(mod.hz ?? mod.rate)) d[16] = clamp(Number.isFinite(mod.hz) ? 10 * mod.hz : 97 * mod.rate, 1, 97); if (Number.isFinite(mod.delayMs)) d[17] = DLY.parse(mod.delayMs); rep.approximated.push('Vibrato'); }
  for (const k of Object.keys(c?.effects ?? {})) if (!used.has(k)) rep.dropped.push(`${k[0].toUpperCase()}${k.slice(1)}`); if (!used.size) rep.dropped.push('No pitch correction or vibrato in this sound'); return { data: d, report: tidy(rep) };
}
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: 31, cols: 3, notLive: true, generator: false, init: initProgram, name: progName, setName: setProgName, nameField: nameField(progName, setProgName), needs: ['sysex'], toCommon, fromCommon,
  params: [knob('speed', 1, 'Correction', 'Speed', SPEED), ...NOTES.map((n, i) => knob(`note${i}`, 2 + i, 'Scale', n, { ...list(['Not in the scale', 'Tune', 'Bypass']) })), ...vibrato(14)],
  layout: [{ group: 'Correction' }, { group: 'Vibrato' }, { group: 'Scale', wide: true }], groupInfo: { Scale: { note: 'Tune: the voice moves to this note. Bypass: near this note it stays as it is.' } },
  note: 'Changes stay here until you store the program.', toSyx: (d, ctx) => write(ctx, 5, d), fromSyx: (msgs) => { const p = msgs.map(parse).find((x) => x?.what === 5); return p ? Uint8Array.from(p.data) : null; },
  actions: [{ label: 'Scale...', title: 'Sets the twelve notes from a key and a scale', run: async (api) => {
    const v = await api.form('Notes of a scale', [{ key: 'key', label: 'Key', type: 'select', value: '0', options: NOTES.map((n, i) => ({ value: String(i), label: n })) }, { key: 'scale', label: 'Scale', type: 'select', value: 'Major', options: Object.keys(SCALES).map((n) => ({ value: n, label: n })) }], 'Set the notes');
    if (!v) return false; const d = Uint8Array.from(api.data); d.set(scaleOf(Number(v.key), v.scale), 2); api.setData(d); return false;
  } }], slots: places('Program', 5, progName),
};

// ------------------------------------------------------------------ songs
const songName = textAt(6), setSongName = putAt(6), STEPS = [[0, 'Empty'], ...range(PROGRAMS, 1).map((n) => [n, `Program ${n}`]), [0x7c, 'Bypass'], [0x7d, 'Loop'], [0x7e, 'End'], [0x7f, 'Link']];
const song = {
  key: 'song', page: 'Song', icon: '♫', label: 'Song', size: 34, cols: 2, notLive: true, generator: false, mainlib: false, init: () => { const d = setSongName(new Uint8Array(34), 'Init'); d.set([1, 8, 0, 20, 50, 13]); d.set([1, 0x7e], 19); return d; }, name: songName, setName: setSongName, nameField: nameField(songName, setSongName), needs: ['sysex'],
  params: [knob('speed', 1, 'Correction', 'Speed', SPEED), ...vibrato(2), ...range(15).map((i) => knob(`step${i}`, 19 + i, 'Song steps', `Step ${i + 1}`, { options: STEPS, control: 'list' }))], layout: [{ group: 'Correction' }, { group: 'Vibrato' }, { group: 'Song steps', wide: true }],
  groupInfo: { 'Song steps': { note: 'Each step uses the notes of one program. Loop goes to step 1, Link to the next song, End stops with bypass. Empty steps are left out.' } }, note: 'Speed and vibrato of the song replace those of its programs. Changes stay here until you store the song.',
  toSyx: (d, ctx) => write(ctx, 6, d), fromSyx: (msgs) => { const p = msgs.map(parse).find((x) => x?.what === 6); return p ? Uint8Array.from(p.data) : null; }, slots: places('Song', 6, songName),
};

// ------------------------------------------------------------------ system settings, and the controllers that act at once
const CCS = [[13, 'Off'], ...range(18, 14).map((n) => [n, String(n)])], sys = (key, i, group, text, x) => knob(key, i, group, text, x), ASK = 'Send the system settings? They replace those of the unit, which cannot be read first.';
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: 14, cols: 3, notLive: true, generator: false, mainlib: false, name: () => '', needs: ['sysex'], init: () => Uint8Array.from([0, 0, 1, 0, 0, 0, 0, 13, 13, 13, 0, 7, 0, 0]),
  params: [sys('chan', 0, 'MIDI', 'Channel', list(['OMNI', ...range(16, 1).map(String)])), sys('note', 3, 'MIDI', 'Note', { ...ONOFF, help: 'On: the notes that you hold are the scale. Without notes nothing is corrected' }), sys('sus', 1, 'MIDI', 'Sustain', ONOFF), sys('pgm', 2, 'MIDI', 'Program change', ONOFF), sys('bend', 4, 'MIDI', 'Pitch bend', { ...ONOFF, help: 'Up to 200 cents up and down' }), sys('mod', 5, 'MIDI', 'Modulation wheel', { ...ONOFF, help: 'Vibrato depth, up to the depth of the program' }),
    sys('cspeed', 7, 'Controllers', 'Speed', { options: CCS, control: 'list' }), sys('crate', 8, 'Controllers', 'Vibrato rate', { options: CCS, control: 'list' }), sys('cdelay', 9, 'Controllers', 'Vibrato delay', { options: CCS, control: 'list' }), sys('step', 10, 'Controllers', 'Step with controller 96', ONOFF),
    sys('sens', 11, 'Unit', 'Sensitivity', { min: 1, max: 25, help: 'Low: only steady sounds. 7 to 10 is usual, 15 to 20 for noisy sounds' }), { ...sys('detune', 12, 'Unit', 'Detune', { min: -100, max: 100, format: (v) => `${v > 0 ? '+' : ''}${v} cents`, parse: (t) => clamp(Number.parseFloat(t) || 0, -100, 100), help: 'From A = 440 Hz. 4 cents are about 1 Hz' }), size: 2, get: (d) => (d[13] ? -d[12] : d[12]), set: (d, v) => { d[12] = Math.abs(v); d[13] = v < 0 ? 1 : 0; } }, sys('foot', 6, 'Unit', 'Foot switch', list(['BYPASS', 'STEP']))],
  note: 'Changes stay here until you send them. The page starts with our own values, not with those of the unit.', sendAll: { label: 'Send to the ATR-1', title: 'Replaces the system settings of the unit', question: () => ASK, build: (d, ctx) => [write(ctx, 4, d)] },
  toSyx: (d, ctx) => write(ctx, 4, d), fromSyx: (msgs) => { const p = msgs.map(parse).find((x) => x?.what === 4); return p ? Uint8Array.from(p.data) : null; },
};
const direct = (key, i, text, x) => [{ ...knob(`${key}cc`, 2 * i, text, 'Controller', { options: CCS, control: 'list', help: 'The number set for it on the System page of the unit' }) }, { ...knob(key, 2 * i + 1, text, text, x), dynamic: (d) => (d[2 * i] === 13 ? { disabled: true, help: 'Choose the controller first' } : { disabled: false }), send: (v, ctx, d) => (d[2 * i] === 13 ? [] : [[0xb0 | chan(ctx), d[2 * i], v]]) }];
const live = {
  key: 'live', page: 'Live', icon: '◫', label: 'Live', size: 6, cols: 3, generator: false, mainlib: false, name: () => '', needs: ['sysex', 'cc'], init: () => Uint8Array.from([13, 8, 13, 50, 13, 13]), params: [...direct('speed', 0, 'Speed', SPEED), ...direct('rate', 1, 'Vibrato rate', HZ), ...direct('delay', 2, 'Vibrato delay', DLY)],
  layout: ['Speed', 'Vibrato rate', 'Vibrato delay'].map((group) => ({ group })), note: 'Acts at once and is not stored: it holds until another program or song is selected.', toSyx: null,
  actions: [['Program mode', 0], ['Song mode', 1], ['Bypass on', 2], ['Bypass off', 3]].map(([label, n]) => ({ label, title: n < 2 ? 'Program changes then select programs or songs' : 'As the BYPASS button', run: async (api) => { await api.send(msg(api.ctx, n)); return false; } })),
};

function simulate() {
  const st = { programs: new Map(), songs: new Map(), system: system.init(), mode: 0, bypass: 0, place: 0, cc: new Map(), refused: 0 };
  return { state: st, handle(raw) { if ((raw[0] & 0xf0) === 0xc0) st.place = raw[1]; if ((raw[0] & 0xf0) === 0xb0) st.cc.set(raw[1], raw[2]); if (raw[0] !== 0xf0) return []; const p = parse(raw); if (!p) { st.refused++; return []; } if (p.what < 2) st.mode = p.what; else if (p.what < 4) st.bypass = 3 - p.what; else if (p.what === 4) st.system = Uint8Array.from(p.data); else (p.what === 5 ? st.programs : st.songs).set(p.data[0], Uint8Array.from(p.data)); return []; } };
}
const WORDS = ['program mode', 'song mode', 'bypass on', 'bypass off'], ours = (m) => m?.[0] === 0xf0 && m[1] === 0 && m[2] === 1 && m[3] === 0x26;
export default {
  coverage: 'Edits and stores programs, songs and system settings. The unit cannot send anything back. Built from the owner\'s manual of the ATR-1a, not checked on a unit.',
  fromDocs: true, sendOnly: true, identity: false, minGap: 10, sysex: { manufacturer: [0, 1, 0x26], deviceIdDefault: 0 },
  unitSetup: [
    { name: 'SysEx Device Number', value: '0', where: 'SYSTEM button, then PAGE to MIDI Page 5', need: 'every message of this editor.', required: true, more: 'For another number, set the same here.' },
    { name: 'Channel', value: 'OMNI, or the channel on this page', where: 'SYSTEM button, then PAGE to MIDI Page 1', need: 'selecting programs, and the Live page.' },
    { name: 'Pgm_Chg', value: 'ON', where: 'SYSTEM button, then PAGE to MIDI Page 2', need: 'selecting programs and songs.' },
  ],
  recognise: (raw) => !!parse(raw), isOwn: (raw) => !!parse(raw), isRequest: () => false, describe: (raw) => { if (!ours(raw)) return null; const p = parse(raw); return !p ? `${UNIT} message with values the unit does not have` : p.what < 4 ? `${UNIT} ${WORDS[p.what]}` : `${UNIT} ${KIND[p.what].word}${p.what > 4 ? ` ${p.data[0]}` : ''}`; },
  skipOnSend: (raw) => (ours(raw) && !parse(raw) ? 'it has values the unit does not have, and the unit does not check them' : null),
  sendQuestion: (msgs) => { const w = msgs.map(parse).filter((p) => p?.what > 3), n = (k) => w.filter((p) => p.what === k).length, t = [[5, 'program'], [6, 'song']].flatMap(([k, s]) => (n(k) ? [n(k) === 1 ? `${s} ${w.find((p) => p.what === k).data[0]}` : `${n(k)} ${s}s`] : [])); if (n(4)) t.push('the system settings'); return w.length ? `This replaces ${t.join(', ')} of the unit. It cannot send what it holds, so there is no copy. Go on?` : null; },
  gapAfter: (raw) => (ours(raw) && raw[5] > 3 ? 250 : 0), simulate, objects: [program, song, live, system],
  libraryItems: (msgs) => msgs.flatMap((m, i) => { const p = parse(m), o = { 4: system, 5: program, 6: song }[p?.what]; return o ? [{ key: String(i), label: p.what > 4 ? `${o.label} ${p.data[0]}` : o.label, msgs: [m], name: o.name(p.data) || o.label, object: o.key, data: Uint8Array.from(p.data) }] : []; }),
  _test: { parse, write, msg, KIND, fits },
};
