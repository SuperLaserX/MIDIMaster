// Vox ToneLab EX: from the maker's MIDI Implementation 1.0 (18 July 2012) and the owner's manual. Documents only (fromDocs): the
// licence of the maker's librarian forbids taking it apart, so it was not read.
//
// F0 42 30 00 01 10 <function> <data> F7, over USB only.
//   12 -> 42 s p         where the unit is: user (0) or preset (1), program 0-99       4E s p   go there; the unit also sends it
//   10 -> 40 <data>      the program that plays, both ways                     1C 20 p -> 4C 20 p <data>   a user program, both ways
//   11 00 p              store what plays (not used: 4C stores what the page shows)
//   23 24 26 21 22       done, not done, form error, written, not written
// <data>: 32 bytes as 37: a byte with the top bits, then up to 7 low halves. No controllers, no message for one setting.
// The document gives numbers for models and types, not their names. The order of the names here is the numbered order of the manual;
// for the amps, whose banks the manual does not number, it is dial position x 3 + bank. Assumed: a unit has to confirm it.
// The document does not say the byte order of the two-byte values; low byte first, as the maker writes it for the later VTX amps.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { storeKeeper } from './store-keeper.js';

const ID = 'vox-tonelab-ex', HEAD = [0xf0, 0x42, 0x30, 0x00, 0x01, 0x10], NAME = 'ToneLab EX';
export const SIZE = 32, PROGRAMS = 100;
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
export const pack = (b) => { const out = []; for (let i = 0; i < b.length; i += 7) { const g = Array.from(b.slice(i, i + 7)); out.push(g.reduce((a, x, k) => a | ((x >> 7) << k), 0), ...g.map((x) => x & 127)); } return out; };
export const unpack = (b) => { const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return Uint8Array.from(out); };
const msg = (...x) => [...HEAD, ...x, 0xf7];
export const M = { askMode: () => msg(0x12), askNow: () => msg(0x10), ask: (n) => msg(0x1c, 0x20, n), now: (d) => msg(0x40, ...pack(d)), store: (n, d) => msg(0x4c, 0x20, n, ...pack(d)), go: (preset, n) => msg(0x4e, preset ? 1 : 0, n) };
const ours = (raw) => !!raw && raw.length > 7 && HEAD.every((x, i) => raw[i] === x) && raw.at(-1) === 0xf7;
const LENGTHS = { 0x12: 8, 0x10: 8, 0x1c: 10, 0x40: 45, 0x4c: 47, 0x4e: 10, 0x42: 10, 0x23: 8, 0x24: 8, 0x26: 8, 0x21: 10, 0x22: 10, 0x11: 10 };
/** { f, n, data }, or null */
export function read(raw) {
  if (!ours(raw)) return null;
  const f = raw[6]; if (raw.length !== LENGTHS[f]) return null;
  if ([0x1c, 0x4c, 0x4e, 0x42].includes(f) && raw[8] >= PROGRAMS) return null;
  if (f === 0x40) return { f, data: unpack(raw.slice(7, -1)) };
  if (f === 0x4c) return raw[7] === 0x20 ? { f, n: raw[8], data: unpack(raw.slice(9, -1)) } : null;
  return { f, ...(raw.length === 10 ? { n: raw[8], preset: raw[7] === 1 } : {}) };
}
const is = (f, n) => (raw) => { const x = read(raw); return x?.f === f && (n === undefined || x.n === n); };

// ------------------------------------------------------------------ the parameters
export const AMPS = ['CLEAN', 'CALI CLEAN', 'US BLUES', 'US 2x12', 'VOX AC15', 'VOX AC30', 'UK ROCK', 'UK METAL', 'US HIGAIN', 'US METAL', 'BTQ METAL'], AMP_BANKS = ['STANDARD', 'SPECIAL', 'CUSTOM'];
export const ALONE = ['TONE DRIVE', 'BRIT LEAD', 'FAT DIST', 'METAL DIST', 'ROCK PLANET', 'TUBE DX', 'BIG FUZZ', 'VOX TONE BENDER', 'OCTA FUZZ', 'TECHNO FUZZ', 'CRUSHER'];
export const MODELS = [...AMPS.flatMap((a) => AMP_BANKS.map((b) => `${a} ${b}`)), ...ALONE];
export const PEDAL1 = [['COMP', 'Sens'], ['VOX V847', 'Manual'], ['TONE', 'Tone'], ['ENERGIZER', 'Energize']];
export const PEDAL2 = [['VOX V845', 'Manual'], ['BRN OCTAVE', 'Level'], ['ACOUSTIC', 'Tone'], ['RING MOD', 'Manual'], ['U-VIBE', 'Speed'], ['CLASSIC +', 'Gain'], ['TUBE OD', 'Gain'], ['BLUE DRIVER', 'Gain'], ['GOLD DRIVE', 'Gain'], ['ORG DIST', 'Gain'], ['GERMANIUM FUZZ', 'Gain']];
export const CABS = ['TWEED 1x8', 'TWEED 1x12', 'TWEED 4x10', 'BLACK 2x10', 'BLACK 2x12', 'VOX AC15', 'VOX AC30', 'VOX AD120VTX', 'UK H30 4x12', 'UK T75 4x12', 'US V30 4x12'];
/** type, what the EDIT knob sets */
export const MODS = [['CE CHORUS', 'Depth'], ['MULTI CHORUS', 'Depth'], ['FLANGER', 'Resonance'], ['ORG PHASE', 'Resonance'], ['TWIN TREM', 'Depth'], ['VIBRATO', 'Depth'], ['G4 ROTARY', 'Depth'], ['SLOW ATTACK', 'Attack'], ['PITCH', 'Balance'], ['FILTRON', 'Sens'], ['TALK MOD', 'Sens']];
export const DELAYS = ['ANALOG DELAY', 'TAPE ECHO', 'SDD DELAY', 'MULTI DELAY'], REVERBS = ['SPRING', 'ROOM', 'HALL'];
const TARGETS = [[0, 'Off'], [1, 'Volume'], [4, 'Pedal 1'], [8, 'Pedal 2'], [12, 'Gain'], [16, 'Modulation, parameter 1'], [17, 'Modulation, parameter 2'], [18, 'Modulation, parameter 3'], [20, 'Delay input'], [21, 'Delay feedback'], [24, 'Reverb input']];
const listed = (a) => a.map((x, i) => [i, `${i + 1} ${Array.isArray(x) ? x[0] : x}`]);
const scaled = (top, by) => ({ min: 0, max: top, control: 'knob', format: (v) => (v / by).toFixed(1), parse: (t) => { const x = Number(String(t).replace(',', '.')); return Number.isFinite(x) && String(t).trim() ? Math.round(x * by) : NaN; } }), tenth = scaled(100, 10);
const on = (i, group) => ({ key: `on${i}`, offset: 0, shift: i, bits: 1, group, label: 'On', options: [[0, 'Off'], [1, 'On']], control: 'switch' });
const row = (offset, group, label, x) => ({ key: `p${offset}`, offset, group, label, ...x }), list = (offset, group, label, a, more) => row(offset, group, label, { options: listed(a), control: 'list', ...more });
const word = (offset, group, label, x) => row(offset, group, label, { size: 2, littleEndian: true, min: 0, max: 65535, control: 'number', ...x });
const as = (offset, names) => (d) => ({ label: names[d[offset]]?.[1] ?? 'Parameter' });
const RAW = 'The maker gives no range: the number as the unit keeps it';
const LINE = 'The scale follows the target: 0-100 is 0.0-10.0, for Pedal 1 it is 0-30';
export const PARAMS = [
  on(2, 'Amp'), list(5, 'Amp', 'Model', MODELS, { help: 'Amp models, then the stand alone pedals. The maker gives numbers without names: check the name on the unit' }), row(6, 'Amp', 'Gain', tenth), row(8, 'Amp', 'Treble', tenth), row(9, 'Amp', 'Middle', tenth), row(10, 'Amp', 'Bass', tenth), row(7, 'Amp', 'Volume', tenth),
  on(3, 'Cabinet'), list(13, 'Cabinet', 'Type', CABS), row(11, 'Cabinet', 'Presence', tenth), row(12, 'Cabinet', 'Noise reduction', scaled(50, 5)),
  on(0, 'Pedal 1'), list(1, 'Pedal 1', 'Type', PEDAL1), row(2, 'Pedal 1', 'Parameter', { min: 0, max: 30, control: 'knob', dynamic: as(1, PEDAL1) }),
  on(1, 'Pedal 2'), list(3, 'Pedal 2', 'Type', PEDAL2), row(4, 'Pedal 2', 'Parameter', { ...tenth, dynamic: as(3, PEDAL2) }),
  on(4, 'Modulation'), list(16, 'Modulation', 'Type', MODS), row(17, 'Modulation', 'Parameter 1', { ...tenth, dynamic: as(16, MODS) }),
  row(18, 'Modulation', 'Parameter 2', { min: 0, max: 255, control: 'number', help: RAW }), word(19, 'Modulation', 'Parameter 3', { help: RAW }),
  on(5, 'Delay'), list(21, 'Delay', 'Type', DELAYS), row(22, 'Delay', 'Level', { min: 0, max: 30, control: 'knob' }), row(23, 'Delay', 'Feedback', tenth), word(24, 'Delay', 'Time (ms)', { min: 40, max: 1480 }),
  on(6, 'Reverb'), list(14, 'Reverb', 'Type', REVERBS), row(15, 'Reverb', 'Level', { min: 0, max: 40, control: 'knob' }),
  row(26, 'Expression pedal', 'Target', { options: TARGETS, control: 'list' }), word(27, 'Expression pedal', 'Minimum', { help: LINE }), word(29, 'Expression pedal', 'Maximum', { help: LINE }),
];
const HIDDEN = [{ key: 'b7', offset: 0, shift: 7, bits: 1, group: 'Reserved', label: 'Bit 7' }, { key: 'p31', offset: 31, group: 'Reserved', label: 'Byte 31' }].map((p) => ({ ...p, min: 0, max: p.bits ? 1 : 255, readOnly: true, hidden: true, generator: false, send: () => null }));
export function initProgram() {
  const d = new Uint8Array(SIZE);
  d[0] = 0x0c; d[6] = 30; d[7] = 60; d[8] = d[9] = d[10] = 50; d[11] = 50; d[13] = 4; d[15] = 12; d[17] = 50; d[22] = 10; d[23] = 30; d[24] = 400 & 255; d[25] = 400 >> 8;
  return d;
}
const text = (d) => (MODELS[d[5]] ? (d[0] & 4 ? MODELS[d[5]] : 'No amp') : '');

// ------------------------------------------------------------------ the page
const whole = (d) => Object.assign([M.now(d)], { sendKey: 'program:all' });
export const slotText = (preset, n) => `${String(Math.floor(n / 4) + 1 + (preset ? 25 : 0)).padStart(2, '0')}-${(n % 4) + 1}`;
const keeper = storeKeeper({ unit: `Vox ${NAME}`, what: 'program', keyOf: (m) => (read(m)?.f === 0x4c ? read(m).n : null), ask: (n) => M.ask(n), answers: (n) => is(0x4c, n), label: (n) => `Program ${slotText(false, n)}` });
const readNow = (api) => api.request(M.askNow(), is(0x40), (raw) => read(raw).data);
const readUser = (api, i) => api.request(M.ask(i), is(0x4c, i), (raw) => read(raw).data);
const watched = new WeakSet();
/** A program chosen with the pedals: the unit tells which one, the editor asks for what plays now (the page takes the answer). */
function follow(g) {
  if (!g?.client?.on || watched.has(g)) return; watched.add(g);
  const heard = (_m, raw) => { if (read(raw)?.f === 0x4e && !g.client.hold) Promise.resolve(g.client.send(Uint8Array.from(M.askNow()))).catch(() => {}); };
  g.client.on('unsolicited', heard); g.on?.('destroyed', () => g.client.off?.('unsolicited', heard));
}
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, autoLoad: true, init: initProgram, cols: 3, name: text, needs: ['sysex', 'reply'],
  params: [...PARAMS.map((p) => ({ ...p, section: 'all', send: (_v, _ctx, d) => whole(d) })), ...HIDDEN.map((p) => ({ ...p, section: 'all' }))],
  sections: [{ key: 'all', label: 'Program' }],
  layout: ['Pedal 1', 'Amp', 'Cabinet', 'Pedal 2', 'Modulation', 'Delay', 'Reverb', 'Expression pedal', 'Reserved'].map((group) => ({ group })),
  groupInfo: { Amp: { note: 'Names in the order of the panel: check them on the unit.' } },
  note: 'What plays now: changes are heard at once. Store keeps them in a user program.',
  fetch: (api) => { follow(api.g); return readNow(api); },
  sendAll: { label: `Send to the ${NAME}`, title: 'The program that plays (heard at once, not stored)', memory: false, build: (d) => whole(d) },
  toSyx: (d) => M.now(d), fromSyx: (msgs) => { const m = msgs.find((x) => read(x)?.data); return m ? read(m).data : null; },
  receive: (raw) => (read(raw)?.f === 0x40 ? read(raw).data : null),
  actions: [{ label: 'Init', title: 'A plain sound to start from (not sent until you change something or press Send)', run: (api) => api.setData(initProgram()) }, keeper.putBack],
  slots: {
    label: 'Programs', banks: [[0, 'User 01 to 25'], [1, 'Preset 26 to 50']], count: () => PROGRAMS, slotLabel: (b, i) => slotText(Number(b) === 1, i), name: text, namesOnOpen: false, needs: ['sysex', 'reply'], storeNeeds: ['sysex', 'reply'], writable: (b) => Number(b) === 0,
    note: (b) => (Number(b) ? 'Presets cannot be replaced. To read one, the unit goes to it.' : 'Programs have no names: Read names shows the amp model.'),
    recall: (b, i) => [M.go(Number(b) === 1, i)],
    fetch: async (api, b, i) => { api.send([M.go(Number(b) === 1, i)]); return readNow(api); },
    fetchName: (api, b, i) => (Number(b) ? Promise.resolve('') : readUser(api, i).then(text)),
    store: (b, i, _ctx, d) => (Number(b) ? [] : M.store(i, d)),
    stored: async (api, _b, i, d) => { const now = await readUser(api, i); return now.every((x, k) => x === d[k]); },
  },
  generator: { exclude: ['Expression pedal', 'Cabinet'] },
  toCommon, fromCommon,
};

// ------------------------------------------------------------------ translator: effects of the shared model
const P = new Map(PARAMS.map((p) => [p.key, p])), get = (d, k) => readParam(d, P.get(k)), put = (d, k, v) => writeParam(d, P.get(k), v);
function toCommon(d) {
  const e = {}, g = (k) => get(d, k);
  if (g('on2')) e.distortion = { type: MODELS[g('p5')] ?? 'Amp', drive: g('p6') / 100, level: g('p7') / 100 };
  if (g('on0') && g('p1') === 0) e.compressor = { type: 'Compressor', threshold: 1 - g('p2') / 30, level: 1 };
  if ((g('on0') && g('p1') === 1) || (g('on1') && g('p3') === 0)) e.wah = { type: 'Pedal wah', level: 1 };
  if (g('on4') && MODS[g('p16')]) e.modulation = { type: MODS[g('p16')][0], depth: g('p17') / 100, level: 1 };
  if (g('on5')) e.delay = { type: DELAYS[g('p21')] ?? DELAYS[0], time: Math.min(1, g('p24') / 2000), feedback: g('p23') / 100, level: g('p22') / 30 };
  if (g('on6')) e.reverb = { type: REVERBS[g('p14')] ?? REVERBS[0], time: [0.08, 0.05, 0.12][g('p14')] ?? 0.08, level: g('p15') / 40 };
  return { model: 1, kind: 'effect', name: text(d), effects: e, extra: { family: ID, model: ID, data: Array.from(d), match: hashBytes(d) } };
}
const live = (e) => e && (e.level ?? 1) > 0, plain = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra, fx = c?.effects || {}, mod = [fx.modulation, fx.chorus].find(live);
  if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data), report: tidy(r) }; }
  const d = initProgram(), up = (k, v, top) => put(d, k, clamp(Math.round((v ?? 0.5) * top), 0, top));
  if (![fx.distortion, fx.compressor, fx.wah, fx.delay, fx.reverb, mod].some(live)) { r.dropped.push('No effect in the source sound: the program keeps its settings'); return { data: base ? Uint8Array.from(base) : d, report: tidy(r) }; }
  if (live(fx.distortion)) {
    const t = fx.distortion.type, drive = fx.distortion.drive ?? 0.5, same = MODELS.findIndex((m) => plain(m) === plain(t)), a = AMPS.indexOf(/FUZZ|METAL|HIGH|HEAVY/i.test(t || '') || drive > 0.75 ? 'US HIGAIN' : drive > 0.35 ? 'VOX AC30' : 'CLEAN');
    put(d, 'p5', same >= 0 ? same : 3 * a); r.approximated.push(`Distortion → ${MODELS[get(d, 'p5')]}`); up('p6', drive, 100); if (fx.distortion.level !== undefined) up('p7', fx.distortion.level, 100);
  }
  if (live(fx.wah)) { put(d, 'on0', 1); put(d, 'p1', 1); r.approximated.push('Wah → VOX V847, moved by the pedal'); if (live(fx.compressor)) r.dropped.push('Compressor (Pedal 1 is the wah)'); }
  else if (live(fx.compressor)) { put(d, 'on0', 1); put(d, 'p1', 0); up('p2', 1 - (fx.compressor.threshold ?? 0.5), 30); r.approximated.push('Compressor → COMP'); }
  if (mod) {
    const t = String(mod.type || '').toUpperCase(), same = MODS.findIndex((m) => plain(m[0]) === plain(t)), k = same >= 0 ? same : /FLANG/.test(t) ? 2 : /PHAS|VIBE/.test(t) ? 3 : /TREM|PAN/.test(t) ? 4 : /VIBR/.test(t) ? 5 : /ROT|LESL/.test(t) ? 6 : /PITCH|DETUNE|HARMON/.test(t) ? 8 : 0;
    put(d, 'on4', 1); put(d, 'p16', k); up('p17', mod.depth, 100); r.approximated.push(`Modulation → ${MODS[k][0]}`); if (mod.rate !== undefined) r.dropped.push('Modulation speed (its number is not documented)');
  }
  if (live(fx.delay)) { const t = fx.delay.type || '', k = /TAPE/i.test(t) ? 1 : /MULTI/i.test(t) ? 3 : /ANALOG/i.test(t) ? 0 : 2; put(d, 'on5', 1); put(d, 'p21', k); put(d, 'p24', clamp(Math.round((fx.delay.time ?? 0.2) * 2000), 40, 1480)); up('p23', fx.delay.feedback ?? 0.3, 100); up('p22', fx.delay.level, 30); r.mapped.push('Delay'); }
  if (live(fx.reverb)) { const t = fx.reverb.type || ''; put(d, 'on6', 1); put(d, 'p14', /SPRING/i.test(t) ? 0 : /HALL|PLATE/i.test(t) || (fx.reverb.time ?? 0) > 0.1 ? 2 : 1); up('p15', fx.reverb.level, 40); r.mapped.push('Reverb'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the demo unit: what the document says, our own sounds
function simulate() {
  const st = { user: range(PROGRAMS).map((i) => { const d = initProgram(); d[5] = (i * 7) % MODELS.length; d[16] = i % MODS.length; if (i % 3 === 1) d[0] |= 0x10; if (i % 4 === 2) d[0] |= 0x20; return d; }), presets: range(PROGRAMS).map((i) => { const d = initProgram(); d[5] = i % MODELS.length; return d; }), preset: 0, n: 0 };
  st.edit = Uint8Array.from(st.user[0]);
  return { state: st, handle(raw) {
    const m = read(raw); if (!m) return ours(raw) ? [msg(0x26)] : [];
    switch (m.f) {
      case 0x12: return [msg(0x42, st.preset, st.n)];
      case 0x10: return [M.now(st.edit)];
      case 0x1c: return [M.store(m.n, st.user[m.n])];
      case 0x40: st.edit = m.data; return [msg(0x23)];
      case 0x4c: st.user[m.n] = m.data; return [msg(0x23)];
      case 0x4e: st.preset = m.preset ? 1 : 0; st.n = m.n; st.edit = Uint8Array.from((m.preset ? st.presets : st.user)[m.n]); return [msg(0x23)];
      default: return [];
    }
  } };
}

// ------------------------------------------------------------------ the definition
const WORDS = { 0x12: 'question: which program', 0x10: 'question: the program that plays', 0x42: 'which program', 0x40: 'the program that plays', 0x4e: 'go to a program', 0x23: 'done', 0x24: 'not done', 0x26: 'message not understood', 0x21: 'written', 0x22: 'not written', 0x11: 'store what plays' };
const label = (x) => (x.f === 0x1c ? `question: program ${slotText(false, x.n)}` : x.f === 0x4c ? `program ${slotText(false, x.n)}` : WORDS[x.f]);
export default {
  coverage: 'Edits every setting of a program and stores the 100 user programs. Built from the maker\'s MIDI document and the manual, not checked on hardware. The names of the amp models follow the order of the panel, and two modulation settings are plain numbers, as the document says no more. The output equalizer and the pedal calibration are set on the unit only.',
  fromDocs: true, deviceId: false, identity: false, sysex: { manufacturer: [0x42], model: 0x10 },
  unitSetup: [{ name: 'USB cable', value: 'connected to this computer', need: 'everything.', more: `The ${NAME} has no MIDI sockets.` }],
  link: () => ({ key: 'usb', label: 'USB', short: 'USB', can: ['sysex', 'reply', 'cc', 'pc'], note: `The ${NAME} is connected by USB only.` }),
  recognise: (raw) => read(raw) !== null, isOwn: ours, isRequest: (raw) => [0x10, 0x12, 0x1c].includes(read(raw)?.f),
  describe: (raw) => { const x = read(raw); return x ? `${NAME} ${label(x)}` : null; },
  skipOnSend: (raw) => { if (!ours(raw)) return null; const f = read(raw)?.f; return [0x40, 0x4c, 0x4e, 0x10, 0x12, 0x1c].includes(f) ? null : 'it is no program and no request'; },
  gapAfter: (b) => ({ 0x40: 60, 0x4c: 200, 0x4e: 100 }[read(b)?.f] ?? 0),
  beforeWrite: keeper.beforeWrite, simulate,
  libraryItems: (msgs) => msgs.map((m, i) => { const x = read(m); return x?.data ? { key: String(i), label: x.f === 0x4c ? `Program ${slotText(false, x.n)}` : 'Program that plays', msgs: [m], name: text(x.data), object: 'program', data: x.data } : null; }).filter(Boolean),
  objects: [program],
  requests: [{ label: 'The program that plays', bytes: () => M.askNow() }, { label: 'Which program', bytes: () => M.askMode() }],
  fullDump: range(PROGRAMS).map((n) => ({ label: `Program ${slotText(false, n)}`, entry: `Bank ${String(Math.floor(n / 4) + 1).padStart(2, '0')}`, group: 'User programs', bytes: () => M.ask(n), expect: 1, timeout: 2000, seconds: 0.2, accept: is(0x4c, n) })),
};
