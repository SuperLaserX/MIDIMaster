// Yamaha CP88 and CP73: one editor for both, checked against their own program 2.00 (docs/devices/yamaha-cp88.md).
import { stageDevice, stageFormat, panelTaker } from './yamaha-stage.js';
import { stageSimulator } from './yamaha-stage-sim.js';
import { stageTranslators } from './yamaha-stage-translate.js';
import { stageSetup } from './yamaha-stage-setup.js';
import * as P from './yamaha-cp88-params.js';

const F = stageFormat(0x08), L = P.SOUND, at = (b, o) => L.at(b, o), SEC = [0, 1, 2], EQ_ON = at('common', 0x13);
const nameOf = (d) => String.fromCharCode(...d.subarray(at('common', 0), 15)).trimEnd(), setName = (d, t) => { String(t).padEnd(15).slice(0, 15).split('').forEach((c, i) => { const v = c.charCodeAt(0); d[at('common', i)] = v > 31 && v < 127 && v !== 58 ? v : 32; }); return d; };
const sends = (o) => ({ level: (d) => Math.max(...SEC.map((s) => (d[at(`sec${s}`, 7)] ? d[at(`sec${s}`, o)] : 0))), put: (d, v) => SEC.forEach((s) => { d[at(`sec${s}`, o)] = v; }) });
const T = stageTranslators({
  family: 'yamaha-cp88', model: 'yamaha-cp88', L, init: P.soundInit, nameOf, setName, voices: P.VOICES, groupOf: P.groupOf, voiceAt: P.voiceAt, putVoice: P.putVoice,
  homeOf: P.sectionOf, // the section that has the voice
  likes: { grand: 'CFX', upright: 'U1', cp: 'CP80 1', rhodes: '78Rd', wurly: 'Wr Warm', clav: 'Clavi B', harpsi: 'Harpsichord', dx: 'DX Legend', pad: 'Mellow Pad', choir: 'Air Choir', strings: 'Natural Str', organ: 'Draw Organ 1', pipe: 'Pipe Organ 1', glock: 'Glocken', vibes: 'Vibraphone', marimba: 'Marimba', bell: 'Nice Bell', lead: 'Syn Lead 1', bass: 'E.Bass', guitar: 'Steel Gt', brass: 'Syn Brass' },
  on: (s) => at(`sec${s}`, 7), volume: (s) => at(`sec${s}`, 0x0a), shift: (d, s) => 12 * (d[at(`sec${s}`, 9)] - 64), setShift: (d, s, v, r) => { const o = Math.max(-2, Math.min(2, Math.round(v / 12))); d[at(`sec${s}`, 9)] = 64 + o; if (12 * o !== v) r.approximated.push('a transpose in octaves'); },
  split: (d) => { const p = d[at('common', 0x16)], m = SEC.map((s) => d[at(`sec${s}`, 8)]), any = m.some((x) => x); return { point: any ? p : null, ranges: m.map((x) => (x === 1 ? [0, p - 1] : x === 2 ? [p, 127] : [0, 127])) }; },
  setSplit: (d, p, parts) => { d[at('common', 0x16)] = p; for (const [s, low, high] of parts) d[at(`sec${s}`, 8)] = high < p ? 1 : low >= p ? 2 : 0; },
  delay: { on: at('common', 0x24), type: at('common', 0x25), names: ['Analog', 'Digital', 'Tempo'], time: at('common', 0x27), ...sends(0x16) }, reverb: { on: at('common', 0x28), time: at('common', 0x2b), ...sends(0x17) },
});
const DEMO = ['Plain grand', 'Warm tines', 'Slow strings', 'Bass and keys', 'Soft reeds', 'Bell layer', 'Old combo', 'Clav walk'], PICK = [[0, 13, 24, 0], [4, 10, 28, 1], [1, 18, 31, 4], [6, 10, 52, 3], [2, 13, 26, 1], [8, 20, 47, 5], [5, 14, 37, 2], [3, 15, 51, 1]];
const demo = (n) => { const d = setName(P.soundInit(), `${DEMO[n % 8]}${n < 8 ? '' : ` ${(n >> 3) + 1}`}`), [a, b, c, on] = PICK[n % 8]; [a, b, c].forEach((v, s) => { P.putVoice(d, s, v); d[at(`sec${s}`, 7)] = on ? on >> s & 1 : s ? 0 : 1; }); if (n % 8 === 3) { d[at('sec2', 8)] = 1; d[at('sec1', 8)] = 2; } d[at('sec0', 0x17)] = 20 + (n >> 3); return d; };
const takeSound = panelTaker(P.PANEL, P.SOUND_PARAMS);
const note = (t) => ({ note: t }), takeEq = panelTaker(P.EQ_PANEL, P.SOUND_PARAMS), takeMaster = panelTaker(P.EQ_PANEL, P.SYSTEM_PARAMS);

export default stageDevice({
  id: 'yamaha-cp88', name: 'CP88 / CP73', format: F, pages: 40, codes: [0x59, 0x5a],
  coverage: 'Edits the CP88 and CP73 live, with everything of firmware 2.00: the three sections with all 129 voices, effects, mono and portamento, touch, pan, sends and switches, delay with tempo, reverb, the EQ of the sound, lever and pedals, the zones of the master keyboard and the system settings with the master EQ; reads and stores all 320 Live Set Sounds and follows the panel. Every setting is checked against the program of the unit in an emulator; not yet with a unit.',
  unitSetup: stageSetup('CP88', { midi: '[MENU], General, MIDI Settings', device: '[MENU], Advanced Settings, MIDI Device Number', program: '[MENU], General, MIDI Settings' }),
  sound: {
    L, params: P.SOUND_PARAMS, init: P.soundInit, nameAt: at('common', 0), eqSwitch: EQ_ON, category: T.category,
    sections: [{ key: 'common', label: 'Common' }, ...P.SECTIONS.map((t, s) => ({ key: `sec${s}`, label: t })), { key: 'zones', label: 'Zones' }],
    groupInfo: { 'Voice kept in each category': note('The voice that comes back when you choose the category.'), 'Zone 1': note('Zones send to other instruments when Master keyboard is on.') },
    multi: { label: 'Sections', page: 'Sections', count: 3, section: (i) => `sec${i}`, partLabel: (i) => P.SECTIONS[i], note: 'All sections play on the receive channel of the unit.', columns: [{ label: 'On', params: ['Section'], role: 'on' }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Split', params: ['Split'] }, { label: 'Octave', params: ['Octave'] }, { label: 'Delay', params: ['Delay send'] }, { label: 'Reverb', params: ['Reverb send'] }] },
  },
  system: { L: P.SYSTEM, params: P.SYSTEM_PARAMS, init: P.systemInit, sections: [{ key: 'settings', label: 'Settings' }, { key: 'panel', label: 'Panel and display' }, { key: 'eq', label: 'Master EQ' }], groupInfo: {}, note: 'Live over MIDI. While the sound that plays has its own EQ (Live Set EQ on), the page Master EQ shows and sets that one.' },
  controllers: [12, 18, 29, 44, ...Object.keys(P.PANEL), ...Object.keys(P.EQ_PANEL)].map(Number),
  panel: () => { let now = null; return { open: (g) => { now = g; }, sound: (raw, d) => (P.EQ_PANEL[raw[1]] ? !!d[EQ_ON] && takeEq(raw, d) : P.takeVoice(raw, d) || takeSound(raw, d)), system: (raw, d) => !now?.objectData?.sound?.[EQ_ON] && takeMaster(raw, d) }; },
  simulate: () => stageSimulator({ F, pages: 40, sound: { L, eqSwitch: EQ_ON }, system: { L: P.SYSTEM, init: P.systemInit }, identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x5a, 6, 0x0a, 0, 0, 0x7f, 0xf7], demo }), toCommon: T.toCommon, fromCommon: T.fromCommon,
});
