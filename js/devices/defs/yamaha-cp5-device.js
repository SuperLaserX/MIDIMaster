// The Yamaha CP5 and CP50 stage pianos as editor definitions, from their Data List and manual, checked with their own programs (docs/devices/yamaha-cp5.md). They speak the message
// format of the Motif line (yamaha-motif-format.js, yamaha-motif-core.js) with blocks of their own (yamaha-cp5-map.js).
import { motifFormat } from './yamaha-motif-format.js';
import { motifCore, tabs } from './yamaha-motif-core.js';
import { motifSimulator } from './yamaha-motif-sim.js';
import { effectTypes } from './yamaha-motif-params.js';
import { BLOCKS, LABELS, FX, LOW_PEAK } from './yamaha-cp5-map.js';
import { cp5Formats, cp5Params, sendCp5, slotOf, startEffect, keepLimits } from './yamaha-cp5-params.js';
import { voiceNumbers, codesOf, loadPreAmp } from './yamaha-cp5-voices.js';
import { cp5Translators } from './yamaha-cp5-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), KEY = 'performance';
const PAGE_OF = [[/^(Reverb|Keyboard)$/, 'common'], [/^(Pitch bend|Foot controller.*|Foot switch|Assignable knobs)$/, 'controllers'], [/^Back/, 'backing'], [/^Micro(phone.*)$/, 'mic']];
const viewOf = (key) => ({ base, i }) => {
  if (key === 'system') return { section: base === '000000' ? 'common' : base === '002000' ? 'eq' : 'comp' };
  if (/^3[1-4]0000$/.test(base)) return { key: `p${i + 1}_`, section: `part${i + 1}` };
  if (base === '370000') return { key: `z${i + 1}_`, section: 'zones', group: (g) => `Zone ${i + 1}${g === 'Zone' ? '' : `: ${g === 'MIDI sound' ? g : g.toLowerCase()}`}` };
  return { section: 'common' };
};
const masterEq = { eq: { range: 12, bands: ['lowshelf', 'peak', 'peak', 'peak', 'highshelf'].map((type, i) => { const k = (n) => `002000_${(4 * i + n).toString(16).padStart(2, '0')}`; return { type, freq: k(1), gain: k(0), ...(type === 'peak' ? { q: k(2) } : {}) }; }) } };

/** spec: { id, name, cp5, code: the byte of its model, identity: the byte of its identity reply, parts, voiceList, presets, coverage, unitSetup } */
export function cp5Device(given) {
  const { id, name, cp5 } = given, n = given.parts.length, each = (base) => [n, [base]];
  const banks = [
    ...[0, 1, 2].map((i) => ({ msb: 63, lsb: 67 + i, label: `User ${i + 1}`, object: KEY, bank: 0x43 + i, count: 40 })), ...[0, 1, 2].map((i) => ({ msb: 63, lsb: 64 + i, label: `Preset ${i + 1}`, object: KEY, bank: 0x40 + i, count: 40, names: given.presets[i].map(([t]) => t) })),
    ...[0, 1, 2].map((i) => ({ msb: 63, lsb: 70 + i, label: `External ${i + 1}`, object: KEY, bank: 0x46 + i, count: 40 })),
  ];
  // [bank, label, second byte of the header, how many, may be stored, first number, bank select of those it sends only while they play]
  const performances = banks.map((b) => (b.label[0] === 'E' ? [b.bank, b.label, null, 40, false, 0, [b.msb, b.lsb]] : [b.bank, b.label, b.bank, 40, b.label[0] === 'U']));
  const spec = { ...given, model: [0x7f, given.code], banks, voices: [], drums: [], performances, anyMode: true, port: 0x15, identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, given.identity, 6, 0, 0, 0, 0x7f, 0xf7] };
  const F = motifFormat({
    model: spec.model, map: { blocks: BLOCKS, formats: cp5Formats, UNUSED: {} }, labels: LABELS,
    objects: {
      performance: { header: [0x4f, 0], blocks: ['300000', '300100', '300200', '300300', '300400', each('310000'), each('320000'), each('330000'), ...(cp5 ? [each('340000')] : []), '350000', ...(cp5 ? ['360000', '360100', '360200'] : []), [4, ['370000']]] },
      system: { header: null, blocks: ['000000', '002000', '002100'] },
    },
  });
  const effects = effectTypes(FX), voices = voiceNumbers(given.voiceList), WORD = { performance: 'Performance' };
  const core = motifCore(spec, { F, WORD, mixMode: '' }), { read, readSystem, send, slots, select, buildSystem } = core;
  const blank = () => { const d = F.init(KEY); for (const i of range(4)) { const z = F.blockAt(KEY, '370000', i).at; d[z] = (i ? 0 : 0x20) | i; } for (const i of range(n)) d[F.blockAt(KEY, '310000', i).at + 34] = given.parts[i].startsWith('Right') && !/2$/.test(given.parts[i]) ? 1 : 0; return d; };
  const T = cp5Translators({ F, id, effects, voices, blank });

  // ---------------------------------------------------------------- objects
  const paramsOf = (key) => cp5Params({ F, effects, spec, key, view: viewOf(key), voices }).map((p) => ({ ...p, section: p.section === 'common' && key === KEY ? PAGE_OF.find(([re]) => re.test(p.group))?.[1] ?? 'common' : p.section, ...(p.label === 'Bank MSB' || p.label === 'Bank LSB' ? { input: 'number' } : {}) }));
  const object = (key, o, more = {}) => core.object(key, o, { params: paramsOf(key), sendParam: sendCp5(F), init: () => (key === KEY ? blank() : F.init(key)), startEffect: (slot, d, at) => startEffect(effects, slot, d, at), groups: {}, ...more });
  const waveAt = F.blockAt(KEY, '300400').at + 8, WAVE = 8;
  const perfSlots = slots(KEY, performances, 'Performance', {
    label: 'Performance',
    own: { names: (b) => banks.find((x) => x.bank === b)?.names ?? null, recall: select(banks), slotLabel: (_b, i) => `${'ABCD'[Math.floor(i / 10)]}${i % 10 + 1}`, note: () => 'Presets are read only. Stored performances stay until power off; press [STORE] on the unit once to keep them all. External performances are on the USB drive in the unit: the editor selects one to read it, so a sound that is not stored is lost.' },
  });
  const PERFORMANCE = object(KEY, {
    page: 'Performance', label: 'Performance', icon: '◫', sectionLabel: 'Page', category: T.category, note: 'Live over MIDI: the performance that plays now.', fetch: (api) => read(api, KEY, F.KIND.performance.header, 'Performance'),
    sections: tabs(['common', 'Common'], ...given.parts.map((t, i) => [`part${i + 1}`, t]), ['controllers', 'Controllers'], ['backing', 'Backing'], ['mic', 'Microphone'], ['zones', 'Zones']), slots: perfSlots,
    sendAll: { label: `Send to ${name}`, title: `Send the whole performance to what plays now (about ${cp5 ? 0.5 : 0.3} s over MIDI); no memory is changed`, memory: false, build: send(KEY) },
    nameField: [
      { length: F.nameLen, label: 'Performance name', get: F.nameOf(KEY), set: F.setName(KEY), help: '10 characters: letters, digits, signs and spaces.', send: F.nameChanges(KEY) },
      { length: WAVE, label: 'Wave file name', section: 'backing', get: (d) => String.fromCharCode(...d.subarray(waveAt, waveAt + WAVE)).trimEnd(), set: (d, t) => { const x = String(t).padEnd(WAVE).slice(0, WAVE); for (const i of range(WAVE)) { const c = x.charCodeAt(i); d[waveAt + i] = c > 31 && c < 127 ? c : 32; } return d; }, help: 'The file on the USB drive for the type wave file.',
        send: (d, ctx, before) => range(WAVE).filter((i) => !before || before[waveAt + i] !== d[waveAt + i]).map((i) => F.change(ctx, [0x30, 4, 8 + i], [d[waveAt + i]])) },
    ],
    groupInfo: {
      'Pre-amplifier': { note: 'It comes with the voice: a new voice loads its own one, or none.' },
      'Assignable knobs': { note: 'What the three knobs move.' },
      'Modulation effect': { note: 'A new type loads the start values of the unit.' }, ...Object.fromEntries(range(4).map((i) => [`Zone ${i + 1}`, { note: i ? '' : 'Zones work when Zones is on (Common page).' }]).filter(([, v]) => v.note)),
    },
    multi: {
      label: 'Parts', page: 'Parts', count: n, section: (i) => `part${i + 1}`, partLabel: (i) => given.parts[i], note: 'All parts play on the receive channel of the unit.',
      columns: [{ label: 'On', params: ['Part'], role: 'on' }, { label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Lowest key', params: ['Note limit low'] }, { label: 'Highest key', params: ['Note limit high'] }],
    }, toCommon: T.toCommon, fromCommon: T.fromCommon,
  });
  const SYSTEM = object('system', {
    page: 'System', icon: '⚙', label: 'System', sectionLabel: 'Page', autoLoad: true, mainlib: false, sections: tabs(['common', 'Settings'], ['eq', 'Master EQ'], ['comp', 'Master compressor']), fetch: readSystem, note: 'Live over MIDI.',
    groupInfo: { 'Master EQ': { ...masterEq, ...(cp5 ? {} : { note: 'The knobs of the CP50 have low, mid and high. The Data List has five bands for both units.' }) } },
    sendAll: { label: `Send to ${name}`, title: 'Send all system settings, except which connection carries MIDI', memory: true, build: buildSystem },
  });
  SYSTEM.params.find((p) => p.label === 'MIDI connection').help = 'Leave it on the connection you use now: the other one cuts this editor off.';

  /** What the unit changes along with a setting. */
  const follow = (key, d, w, off) => {
    const at = w.at + off, low = { 310000: 5, 370000: 3 }[w.base];
    if (low && (off === low || off === low + 1)) keepLimits(d, at, off === low ? 1 : -1);
    if (w.base === '310000' && (off === 1 || off === 2)) { d[w.at + 2] = Math.min(d[w.at + 2], voices.last(d[w.at + 1])); loadPreAmp(d, F.blockAt(KEY, '320000', w.i).at, voices.name(codesOf(F, d)[w.i])); }
    if (w.base === '002000' && off === 3 && d[at]) d[w.at + 1] = Math.max(d[w.at + 1], LOW_PEAK);
  };
  const NAMED = { performance: [performances, 'Performances'] };
  const def = core.definition({ NAMED, objects: [PERFORMANCE, SYSTEM], simulate: () => motifSimulator({ F, spec, effects, startEffect, slotOf, follow, demo: demoOf({ F, blank, given, effects, voices }) }) });
  // What comes from a file or the Head Library goes into the working memory; the unit writes it to its flash memory at its own store.
  const users = (msgs) => msgs.filter((x) => { const m = F.parseBulk(Uint8Array.from(x)); return m?.addr[0] === 0x0e && m.addr[1] >= 0x43 && m.addr[1] <= 0x45; }).length;
  const sendQuestion = (msgs) => { const k = users(msgs); return k ? { title: 'Send into the user performances', text: `${k} user performance(s) of the ${name} are replaced, until power off.`, more: 'To keep them, press [STORE] on the unit once afterwards: it then keeps all of them.', ok: 'Send' } : null; };
  // After the block 00 00 00 the unit sets itself up again and takes nothing for about a quarter of a second.
  const gapAfter = (raw) => (raw[0] === 0xf0 && F.parseBulk(Uint8Array.from(raw))?.addr.join() === '0,0,0' ? 500 : def.gapAfter(raw));
  return { id, name, ...def, gapAfter, sendQuestion, voices, presetRows: given.presets, identity: { family: [0, 0x41], model: [given.identity, 6] } };
}

/** The presets of the demo play the voices of the Data List; the other sounds are plain ones. */
const demoOf = ({ F, blank, given, effects, voices }) => (key, n, label) => {
  // the simulator counts n from the bank modulo 7: 1 to 3 are the presets
  const i = Number(/^Perf (\d+)$/.exec(label)?.[1] ?? 1) - 1, preset = given.presets[n - i - 1], row = (preset ?? given.presets[0])[(i + (preset ? 0 : 3)) % 40];
  const d = F.setName(key)(blank(), preset ? row[0] : label), at = (base, p) => F.blockAt(key, base, p).at;
  row[1].split('|').forEach((v, p) => { const c = voices.code(v); d.set([c >> 14, c >> 7 & 127, c & 127], at('310000', p)); loadPreAmp(d, at('320000', p), v); });
  const t = [...effects.mod.types.keys()], m = at('330000', 1); d[m] = t[n % 10] >> 8; d[m + 1] = t[n % 10] & 127; startEffect(effects, 'mod', d, m);
  return d;
};
