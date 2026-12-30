// Yamaha CK61, CK76 and CK88: one editor for all, checked against their own program 2.00 (docs/devices/yamaha-ck61.md).
import { stageDevice, stageFormat, panelTaker } from './yamaha-stage.js';
import { stageSimulator } from './yamaha-stage-sim.js';
import { stageTranslators } from './yamaha-stage-translate.js';
import { stageSetup } from './yamaha-stage-setup.js';
import { charRange } from '../generic/namefield.js';
import * as P from './yamaha-ck-params.js';

const F = stageFormat(0x0b), L = P.SOUND, at = (b, o = 0) => L.at(b, o), C = (o) => at('common', o);
const nameOf = (d) => String.fromCharCode(...d.subarray(C(0), C(15))).trimEnd(), setName = (d, t) => { String(t).padEnd(15).slice(0, 15).split('').forEach((c, i) => { const v = c.charCodeAt(0); d[C(i)] = v > 31 && v < 127 && v !== 58 ? v : 32; }); return d; };
const T = stageTranslators({
  family: 'yamaha-ck61', model: 'yamaha-ck61', L, init: P.soundInit, nameOf, setName, voices: P.VOICES, groupOf: P.groupOf, voiceAt: P.voiceAt, putVoice: P.putVoice,
  likes: { grand: 'CFX Stereo', upright: 'U1', cp: 'CP80 1', rhodes: '78Rd', wurly: 'Wr Warm', clav: 'Clavi B', harpsi: 'Harpsi 1', dx: 'DX Legend', pad: 'Soft Pad 1', choir: 'Choir 1', strings: 'Strings 1', organ: 'H', pipe: 'Pipe Organ 1', glock: 'Glocken 1', vibes: 'Vibraphone', marimba: 'Marimba 1', bell: 'Nice Bell', lead: 'Saw Lead 1', bass: 'Finger Bass 1', guitar: 'Nylon Guitar1', brass: 'BrassSection1' },
  on: (s) => at(`part${s}`, 0x19), volume: (s) => at(`part${s}`, 0x17), shift: (d, s) => d[at(`part${s}`, 0x16)] - 64, setShift: (d, s, v) => { d[at(`part${s}`, 0x16)] = 64 + Math.max(-24, Math.min(24, Math.round(v))); },
  split: (d) => { const m = d[C(0x16)], p = d[C(0x18)], a = d[C(0x19)], b = d[C(0x1a)], low = [0, p - 1], high = [p, 127], all = [0, 127];
    if (d[C(0x17)]) return { point: a, ranges: [0, 1, 2].map((s) => [all, [0, b - 1], [a, 127], [0, a - 1], [a, b - 1], [b, 127]][d[at(`part${s}`, 0x1d)]] ?? all) }; return { point: m ? (m === 3 ? a : p) : null, ranges: [[all, all, all], [low, high, high], [low, low, high], [[0, a - 1], [a, b - 1], [b, 127]]][m] ?? [all, all, all] }; },
  setSplit: (d, p, parts) => { d[C(0x16)] = parts.find(([s]) => s === 1)?.[2] < p ? 2 : 1; d[C(0x18)] = p; },
  delay: { on: C(0x27), type: C(0x28), names: ['Digital', 'Analog', 'Cross', 'Tempo'], time: C(0x2a), level: (d) => d[C(0x29)], put: (d, v) => { d[C(0x29)] = v; } }, reverb: { on: C(0x2c), level: (d) => d[C(0x2e)], put: (d, v) => { d[C(0x2e)] = v; } },
});
const DEMO = ['Plain grand', 'Warm tines', 'Slow strings', 'Bass and keys', 'Drawbars', 'Bell layer', 'Round lead', 'Horns'], PICK = [[0], [13], [180], [134, 13], [27], [343, 230], [282], [51]];
const demo = (n) => { const d = setName(P.soundInit(), `${DEMO[n % 8]}${n < 8 ? '' : ` ${(n >> 3) + 1}`}`); PICK[n % 8].forEach((v, s) => { P.putVoice(d, s, v); d[at(`part${s}`, 0x19)] = 1; }); if (n % 8 === 3) d[C(0x16)] = 1; d[C(0x2e)] = 20 + (n >> 3); return d; };
const pathAt = at('path'), pathOf = (d) => String.fromCharCode(...d.subarray(pathAt, pathAt + P.PATH)).replace(/\0.*$/, '').trimEnd();
const splitPath = (d) => { const t = pathOf(d), i = t.lastIndexOf('/'); return i < 0 ? ['', t] : [t.slice(0, i) || '/', t.slice(i + 1)]; };
const setPath = (d, t) => { d.fill(0, pathAt, pathAt + P.PATH); t.slice(0, P.PATH).split('').forEach((c, i) => { const v = c.charCodeAt(0); d[pathAt + i] = v > 31 && v < 127 ? v : 32; }); return d; };
const eqOf = (b) => ({ range: 12, bands: [['lowshelf', 1, 0], ['peak', 9, 8], ['highshelf', 17, 16]].map(([type, f, g]) => ({ type, freq: `${b}_${f.toString(16).padStart(2, '0')}`, gain: `${b}_${g.toString(16).padStart(2, '0')}` })) });
const note = (t) => ({ note: t }), takeSound = panelTaker(P.PANEL, P.SOUND_PARAMS), takeEq = panelTaker(P.EQ_PANEL, P.SOUND_PARAMS), takeMaster = panelTaker(P.EQ_PANEL, P.SYSTEM_PARAMS), ownEq = (d) => !!d?.[C(0x10)];

export default stageDevice({
  id: 'yamaha-ck61', name: 'CK61 / CK76 / CK88', format: F, pages: 20, codes: [0x62, 0x78, 0x63],
  coverage: 'Edits the CK61, CK76 and CK88 live, with everything of firmware 2.00: the three parts with all 367 voices, drawbars, filter, envelope, drive, two effects and pan, advanced split, delay, reverb, both rotary speakers, equalizer, audio input, audio trigger, pedals, the zones of the master keyboard and the system settings; reads and stores all 160 Live Set Sounds and follows the panel. Every setting is checked against the program of the unit in an emulator; not yet with a unit.',
  unitSetup: stageSetup('CK61', { midi: '[MENU], General, MIDI', device: '[MENU], General, MIDI, Advanced, Device Number', program: '[MENU], General, MIDI, Advanced' }),
  sound: {
    L, params: P.SOUND_PARAMS, init: P.soundInit, nameAt: C(0), eqSwitch: C(0x10), category: T.category,
    sections: [{ key: 'common', label: 'Common' }, ...P.PARTS.map((t, s) => ({ key: `part${s}`, label: t })), { key: 'rotary', label: 'Rotary speaker' }, { key: 'control', label: 'Wheel, pedals, trigger' }, { key: 'input', label: 'Audio input' }, { key: 'zones', label: 'Zones' }],
    groupInfo: { 'Live Set EQ': { eq: eqOf('eq') }, 'Voice kept in each category': note('The voice that comes back when you choose the category.'), 'Zone 1': note('Zones send to other instruments when Master keyboard is on.') },
    names: (f) => [['Folder', 0, 'The folder of the file on the USB drive in the unit; empty: none.'], ['Audio file', 1, 'The file of the audio trigger on the USB drive in the unit. A longer name stays until you type a new one.']].map(([label, n, help]) => ({
      length: 28, label, ...(n ? { chars: charRange(32, 126).replace('/', '') } : {}), card: 'Audio trigger file', section: 'control', help, get: (d) => splitPath(d)[n], set: (d, t) => { const p = splitPath(d); p[n] = String(t).trim(); return setPath(d, `${p[0]}${p[0] && !p[0].endsWith('/') ? '/' : ''}${p[1]}`); }, send: (d, ctx) => [f.change([0x46, 0x10, 0], pathOf(d) ? Array.from(pathOf(d), (c) => c.charCodeAt(0)) : [0], ctx)],
    })),
    multi: { label: 'Parts', page: 'Parts', count: 3, section: (i) => `part${i}`, partLabel: (i) => P.PARTS[i], note: 'All parts play on the receive channel of the unit.', columns: [{ label: 'On', params: ['Part'], role: 'on' }, { label: 'Category', params: ['Category'] }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Note shift', params: ['Note shift'] }] },
  },
  system: { L: P.SYSTEM, params: P.SYSTEM_PARAMS, init: P.systemInit, sections: [{ key: 'settings', label: 'Settings' }, { key: 'panel', label: 'Panel and display' }, { key: 'eq', label: 'Master EQ' }], groupInfo: { 'Master EQ': { eq: eqOf('eq') } }, note: 'Live over MIDI. The gains of the master EQ, octave and transpose are not kept at power off.' },
  controllers: [9, ...Object.keys(P.PANEL), ...Object.keys(P.EQ_PANEL)].map(Number),
  panel: () => { let now = null; return { open: (g) => { now = g; }, sound: (raw, d) => (P.EQ_PANEL[raw[1]] ? ownEq(d) && takeEq(raw, d) : P.takeRotary(raw, d) || takeSound(raw, d)), system: (raw, d) => !ownEq(now?.objectData?.sound) && takeMaster(raw, d) }; },
  simulate: () => stageSimulator({ F, sound: { L }, system: { L: P.SYSTEM, init: P.systemInit }, identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x62, 6, 0x0a, 0, 0, 0x7f, 0xf7], demo }), toCommon: T.toCommon, fromCommon: T.fromCommon,
});
