// Yamaha YC61, YC73 and YC88: one editor for all, checked against their own program 2.00 (docs/devices/yamaha-yc61.md).
import { stageDevice, stageFormat, panelTaker } from './yamaha-stage.js';
import { stageSimulator } from './yamaha-stage-sim.js';
import { stageTranslators } from './yamaha-stage-translate.js';
import { stageSetup } from './yamaha-stage-setup.js';
import * as P from './yamaha-yc-params.js';

const F = stageFormat(0x09), L = P.SOUND, at = (b, o = 0) => L.at(b, o), C = (o) => at('common', o), EQ_ON = C(0x10), KEYS = [at('keys0'), at('keys1')];
const nameOf = (d) => String.fromCharCode(...d.subarray(C(0), C(15))).trimEnd(), setName = (d, t) => { String(t).padEnd(15).slice(0, 15).split('').forEach((c, i) => { const v = c.charCodeAt(0); d[C(i)] = v > 31 && v < 127 && v !== 58 ? v : 32; }); return d; };
const oct = (s) => (s ? KEYS[s - 1] + 0x0c : at('upper', 2)), onAt = (s) => (s ? KEYS[s - 1] + 0x0a : at('organ', 2)), DEPTH = [at('organ', 0x23), KEYS[0] + 0x39, KEYS[1] + 0x39];
const T = stageTranslators({
  family: 'yamaha-yc61', model: 'yamaha-yc61', L, init: P.soundInit, nameOf, setName, voices: P.VOICES, groupOf: P.groupOf, voiceAt: P.voiceAt, putVoice: P.putVoice,
  homeOf: (v) => (P.isOrgan(v) ? [0] : [1, 2]), // the organ has its own section
  likes: { grand: 'CFX', upright: 'U1', cp: 'CP80 1', rhodes: '78Rd', wurly: 'Wr Warm', clav: 'Clavi B', harpsi: 'Harpsichord', dx: 'FM DX Road', pad: 'Analog Pad', choir: 'Choir', strings: 'Slow Strings', organ: 'H1', pipe: 'GS PipeOrgan', glock: 'Glocken', vibes: 'Jazz Vibes', marimba: 'Marimba', bell: 'Heaven Bell', lead: 'Classic Mini', bass: 'Finger Bass', guitar: 'Steel Gt', brass: 'Brass 1' },
  on: onAt, volume: (s) => (s ? KEYS[s - 1] + 0x0e : at('organ', 5)), shift: (d, s) => 12 * (d[oct(s)] - 64), setShift: (d, s, v, r) => { const o = Math.max(-2, Math.min(2, Math.round(v / 12))); d[oct(s)] = 64 + o; if (!s) d[at('lower', 2)] = 64 + o; if (12 * o !== v) r.approximated.push('a transpose in octaves'); },
  split: (d) => { const p = d[C(0x16)], m = [0, d[KEYS[0] + 0x0b], d[KEYS[1] + 0x0b]]; return { point: m.some((x) => x) ? p : null, ranges: m.map((x) => (x === 1 ? [0, p - 1] : x === 2 ? [p, 127] : [0, 127])) }; },
  setSplit: (d, p, parts) => { d[C(0x16)] = p; for (const [s, low, high] of parts) if (s) d[KEYS[s - 1] + 0x0b] = high < p ? 1 : low >= p ? 2 : 0; },
  reverb: { on: C(0x26), level: (d) => Math.max(...[0, 1, 2].map((s) => (d[onAt(s)] ? d[DEPTH[s]] : 0))), put: (d, v) => DEPTH.forEach((o) => { d[o] = v; }) },
});
const DEMO = ['Plain grand', 'Warm tines', 'Full drawbars', 'Bass and keys', 'Transistor', 'Piano and pad', 'Round lead', 'Reeds'];
const byGroup = (g, n = 0) => P.VOICES.map((_, v) => v).filter((v) => P.groupOf(v) === g)[n], PICK = [[null, 'Grand'], [null, 'Rd'], [1], [null, 'Bass', 'Grand'], [3], [null, 'Grand', 'Pad'], [null, 'Lead'], [null, 'Wr']];
const demo = (n) => { const d = setName(P.soundInit(), `${DEMO[n % 8]}${n < 8 ? '' : ` ${(n >> 3) + 1}`}`); PICK[n % 8].forEach((v, s) => { d[onAt(s)] = v === null ? 0 : 1; if (v !== null) P.putVoice(d, s, s ? byGroup(v) : v); }); if (PICK[n % 8].length === 1) d[onAt(1)] = 0; if (n % 8 === 3) { d[KEYS[0] + 0x0b] = 1; d[KEYS[1] + 0x0b] = 2; } d[DEPTH[1]] = 20 + (n >> 3); return d; };
const note = (t) => ({ note: t }), takeSound = panelTaker(P.PANEL, P.SOUND_PARAMS), takeEq = panelTaker(P.EQ_PANEL, P.SOUND_PARAMS), takeMaster = panelTaker(P.EQ_PANEL, P.SYSTEM_PARAMS);

export default stageDevice({
  id: 'yamaha-yc61', name: 'YC61 / YC73 / YC88', format: F, pages: 40, codes: [0x5c, 0x60, 0x5f],
  coverage: 'Edits the YC61, YC73 and YC88 live, with everything of firmware 2.00: the organ with its ten voices, both sets of drawbars, percussion and vibrato, two keys sections with all 190 voices, their effects, envelope, filter, FM unison, mono and portamento, the insertion effect, rotary speakers and amplifiers with every speed, reverb, the EQ of the sound, levers and pedals, the zones of the master keyboard and the system settings; reads and stores all 320 Live Set Sounds and follows the panel. Every setting is checked against the program of the unit in an emulator; not yet with a unit.',
  unitSetup: stageSetup('YC61', { midi: '[MENU], General, MIDI Settings', device: '[MENU], Advanced Settings, MIDI Device Number', program: '[MENU], General, MIDI Settings' }),
  sound: {
    L, params: P.SOUND_PARAMS, init: P.soundInit, nameAt: C(0), eqSwitch: EQ_ON, category: T.category,
    sections: [{ key: 'common', label: 'Common' }, ...P.PARTS.map((t, s) => ({ key: `part${s}`, label: t })), { key: 'amp', label: 'Speaker / amp' }, { key: 'control', label: 'Levers and pedals' }, { key: 'zones', label: 'Zones' }],
    groupInfo: { 'Voice kept in each category': note('The voice that comes back when you choose the category.'), 'Zone 1': note('Zones send to other instruments when Master keyboard is on.') },
    multi: { label: 'Sections', page: 'Sections', count: 3, section: (i) => `part${i}`, partLabel: (i) => P.PARTS[i], note: 'All sections play on the receive channel of the unit.', columns: [{ label: 'On', params: ['Section'], role: 'on' }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Split', params: ['Split'] }, { label: 'Octave', params: ['Octave'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb depth'] }] },
  },
  system: { L: P.SYSTEM, params: P.SYSTEM_PARAMS, init: P.systemInit, sections: [{ key: 'settings', label: 'Settings' }, { key: 'panel', label: 'Panel and display' }, { key: 'eq', label: 'Master EQ' }], groupInfo: {}, note: 'Live over MIDI. While the sound that plays has its own EQ (Live Set EQ on), the page Master EQ shows and sets that one.' },
  controllers: [85, ...Object.keys(P.PANEL), ...Object.keys(P.EQ_PANEL)].map(Number),
  panel: () => { let now = null; return { open: (g) => { now = g; }, sound: (raw, d) => (P.EQ_PANEL[raw[1]] ? !!d[EQ_ON] && takeEq(raw, d) : P.takeRotary(raw, d) || takeSound(raw, d)), system: (raw, d) => !now?.objectData?.sound?.[EQ_ON] && takeMaster(raw, d) }; },
  simulate: () => stageSimulator({ F, pages: 40, sound: { L, eqSwitch: EQ_ON }, system: { L: P.SYSTEM, init: P.systemInit }, identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x5c, 6, 0x0a, 0, 0, 0x7f, 0xf7], demo }), toCommon: T.toCommon, fromCommon: T.fromCommon,
});
