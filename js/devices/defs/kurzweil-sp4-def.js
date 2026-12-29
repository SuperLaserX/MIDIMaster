// The definition of the Kurzweil SP4-7 and SP76II, which run the same OS file (2.41, "2.40" in its own words), and the base of the Artis's
// (kurzweil-artis-def.js): the PC3's (kurzweil-pc3-def.js) with what the SP4 has in place of it. Checked against that OS in an emulator
// (docs/devices/kurzweil-sp4-7.md).

import { SP4 } from './kurzweil-sp4-model.js';
import { sp4Params, startNames } from './kurzweil-sp4-params.js';
import { TEXTS } from './kurzweil-pc3-data.js';
import { toast } from '../../core/ui/dom.js';
import { pc3Def, KINDS, RAW } from './kurzweil-pc3-def.js';

const { HEAD, T, P, G, put16, vpsOf, infoOf, setInfo } = SP4, ENTRIES = HEAD + P.VPS;
// what its panel has no place for is read, kept and sent back
export const { qa: _qa, pressure: _pressure, intonation: _intonation, ...OWN_KINDS } = KINDS;
/** The global settings as the unit starts with them, where they are not the PC3's. first: [place, value] in the first part. */
export const starting = (first) => (d) => {
  for (const [o, v] of first) d[HEAD + o] = v;
  const two = HEAD + G.AT[2], five = HEAD + G.AT[4];
  d[two + 1] = 4; d[two + 0x35d] = 1; for (let n = 0; n < 8; n++) d.set([n, 1, n, 0x81], two + 6 + 4 * n);
  for (let i = 0; i < 128; i++) put16(d, five + 2 * i, 0x1000 + i);
  for (let i = 0; i < 10; i++) put16(d, five + 256 + 2 * i, 951 + i);
  for (let i = 0; i < 16; i++) d[five + 278 + 3 * i] = i + 1;
  return d;
};
const start = starting([[1, 0x0f], [0x0e, 0], [0x12, 0x10], [0x17, 0x31], [0x18, 0x9c], [0x1e, 1], [0x22, 100], [0x26, 6], [0x2c, 126], [0x34, 1], [0x41, 1], [0x42, 1]]);

const controls = TEXTS[11][1].split('|').slice(0, 128);
/** Entry values: the unit keeps one for every control that the program's own list names, and puts those of the effects chains behind them. So a
 *  control gets an entry together with its name, and loses both. */
const more = ({ apply, range }) => [
  { label: 'Add entry value', title: 'Names one more control of the program and says where it stands when the program is chosen', run: async (api) => {
    const d = Uint8Array.from(api.data), all = [...vpsOf(d)], own = infoOf(d), at = all.findIndex((v, i) => i % 4 === 0 && v !== 1), end = at < 0 ? all.length : at;
    if (all.length >= 4 * P.VPS_MAX) { toast(`Programs have ${P.VPS_MAX} entry values at most.`, 'warn'); return; }
    const free = range(0, 128).filter((cc) => !own.some((x) => x.cc === cc)), numbers = range(0, 128).map((v) => ({ value: String(v), label: String(v) }));
    const v = await api.form('Add entry value', [
      { key: 'to', label: 'Control', type: 'select', value: String(free[0]), options: free.map((cc) => ({ value: String(cc), label: `${cc} ${controls[cc] ?? ''}`.trim() })) },
      { key: 'name', label: 'Name', type: 'text', value: '', maxLength: 32 },
      { key: 'start', label: 'Entry value', type: 'select', value: '0', options: [{ value: '255', label: 'None' }, ...numbers] },
      { key: 'by', label: 'Moved by controller', type: 'select', value: '255', options: [{ value: '255', label: 'None' }, ...numbers] },
    ], 'Add');
    if (!v) return;
    const cc = Number(v.to), start = Number(v.start), rest = all.slice(0, end).some((x, i) => i % 4 === 0 && all[i + 1] === cc) ? all.filter((_, i) => !(all[i - i % 4] === 1 && all[i - i % 4 + 1] === cc)) : all, put = end - (all.length - rest.length);
    setInfo(d, [...own, { cc, start: start === 255 ? null : start, text: v.name || controls[cc] || `Control ${cc}` }]);
    rest.splice(put, 0, 1, cc, start, Number(v.by)); setTable(d, rest); apply(api, 'program', d);
  } },
  { label: 'Delete entry value', title: 'Takes a control and its entry value away', run: async (api) => {
    const d = Uint8Array.from(api.data), all = [...vpsOf(d)], own = infoOf(d);
    if (!own.length) { toast('This program names no control.', 'warn'); return; }
    const v = await api.form('Delete entry value', [{ key: 'to', label: 'Control', type: 'select', value: String(own[0].cc), options: own.map((x) => ({ value: String(x.cc), label: `${x.cc} ${x.text.replace(/\0/g, '').trim()}` })) }], 'Delete');
    if (!v) return;
    setInfo(d, own.filter((x) => x.cc !== Number(v.to))); setTable(d, all.filter((_, i) => !(all[i - i % 4] === 1 && all[i - i % 4 + 1] === Number(v.to)))); apply(api, 'program', d);
  } },
];
const setTable = (d, list) => { d.fill(0, ENTRIES); put16(d, ENTRIES, list.length >> 2); d.set(list, ENTRIES + 2); };

/** The control each slider moves: its setup "Internal Voices" sends 14-18, the unit's table takes these to the controls. */
const SLIDERS = { 6: 'Slider A', 13: 'Slider B', 26: 'Slider D', 28: 'Slider E' };

/** One of the two. unitId: its ID here; UNIT: its name; o: what a follower has in place of the SP4's. */
export const sp4Def = ({ UNIT, unitId, ...o }) => pc3Def({
  UNIT, unitId, X: o.X ?? sp4Params({ inProgram: startNames(SLIDERS) }), M: SP4, organ: 25, start, more, kinds: OWN_KINDS, raw: { ...RAW, [T.QA]: ['Quick Access Bank', 'Quick Access Banks'], [T.PRESSURE]: ['Pressure Map', 'Pressure Maps'], [T.INTONATION]: ['Intonation Map', 'Intonation Maps'] }, setupFamily: 'kurzweil-sp4-setup',
  titles: { pedals: 'Pedal' },
  banks: (type) => (type === T.PROGRAM ? [1, 0, 8] : type === T.SETUP ? [0, 8] : null),
  FULL: { own: { [T.PROGRAM]: [1, 1], [T.SETUP]: [0, 1] }, more: [8, 1], changed: { [T.PROGRAM]: 1, [T.SETUP]: 0 } },
  extra: {
    identity: [0, 0x0b, 0x32, 0x2e, 0x34, 0x30], first: { [T.PROGRAM]: 128, [T.SETUP]: 64 }, restores: '',
    bankName: (b, type) => (type === T.PROGRAM ? { 0: '0-127, factory', 1: '128-191, own', 8: '1024-1151, over MIDI only' }[b] : type === T.SETUP ? { 0: '0-63 factory, 64-127 own', 8: '1024-1151, over MIDI only' }[b] : undefined),
    storeNote: (type, id) => ((type === T.PROGRAM && id > 191) || (type === T.SETUP && id > 127) ? ` The unit's own buttons reach ${type === T.PROGRAM ? 'programs up to 191' : 'setups up to 127'}: this one is selected over MIDI only.` : ''),
  },
  coverage: `Edits the ${UNIT}'s programs (every layer, function, the KB3 organ, entry values), setups with their four zones, arpeggiators and riffs, effects chains, patterns, velocity maps, and the global, MIDI and channel settings (OS 2.41). Checked with its own OS in an emulator, not on hardware.`,
  unitSetup: [
    { name: 'BankSel', value: '0/32 or 32', where: 'Global button', need: 'selecting programs above 127 from here.', required: true },
    { name: 'MIDI channel', value: 'the channel set here', where: 'the channel whose program you play', need: 'hearing edits at once.', required: true },
    { name: 'SysexID', value: 'the device ID set here', where: 'Global button', need: 'everything this editor reads and sends.', more: 'Device ID 127 reaches the unit whatever its own is.' },
    { name: 'Setup mode', value: 'on', where: 'Setup button', when: 'while you edit setups', need: 'hearing the setup edited here.' },
  ],
  ...o,
});
