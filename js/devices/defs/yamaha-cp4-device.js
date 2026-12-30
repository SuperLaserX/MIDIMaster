// The Yamaha CP4 STAGE and CP40 STAGE as editor definitions, live over MIDI, from their own program 1.01 in the emulator (docs/devices/yamaha-cp4-stage.md). They speak
// the message format of the Motif line (yamaha-motif-format.js, yamaha-motif-core.js) with blocks of their own (yamaha-cp4-map.js).
import { motifFormat } from './yamaha-motif-format.js';
import { motifCore, tabs } from './yamaha-motif-core.js';
import { motifSimulator } from './yamaha-motif-sim.js';
import { effectTypes } from './yamaha-motif-params.js';
import { BLOCKS, LABELS, FX } from './yamaha-cp4-map.js';
import { LOW_PEAK } from './yamaha-cp5-map.js';
import { cp4Formats, cp4Params, cp4Voices, sendCp4, slotOf, startEffect } from './yamaha-cp4-params.js';
import { cp4Translators } from './yamaha-cp4-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), KEY = 'performance', USER = 0x50;
const viewOf = (key) => ({ base, i }) => {
  if (key === 'system') return { section: { '000000': 'common', '000500': 'common', '002000': 'eq', '002100': 'comp' }[base] };
  if (/^3[789]0000$/.test(base)) return { key: `p${i + 1}_`, section: `part${i + 1}` };
  if (base === '3a0000') return { key: `z${i + 1}_`, section: 'zones', group: (g) => `Zone ${i + 1}${g === 'Zone' ? '' : `: ${g === 'MIDI sound' ? g : g.toLowerCase()}`}` };
  return { section: base === '360000' ? 'common' : 'effects' };
};
const VOICE_NOTE = { note: 'A new voice loads its gain, some of its settings and both insertion effects; the editor reads them back.' };

/** spec: { id, name, cp40, code: the byte of its model, identity: the byte of its identity reply, parts, voiceList, coverage } */
export function cp4Device(given) {
  const { id, name, cp40, parts } = given, n = parts.length;
  const performances = [[USER, 'Performances', USER, 128, true]], banks = [{ msb: 63, lsb: USER, label: 'Performances', object: KEY, bank: USER, count: 128 }];
  const spec = {
    ...given, model: [0x7f, given.code], banks, voices: [], drums: [], performances, anyMode: true, port: 0x15, identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, given.identity, 6, 0, 0, 0, 0x7f, 0xf7],
    unitSetup: [
      { name: 'IN/OUT', value: 'MIDI or USB, as the cable you use', where: '[UTILITY], MIDI page', need: 'everything this editor does.', required: true, more: 'Only one of the two works at a time.' },
      { name: 'DevNo', value: 'all, or this editor\'s device number', where: '[UTILITY], MIDI page', need: 'everything this editor does.', required: true, more: `off: the ${name} neither sends nor takes sound data.` },
      { name: 'BasicCh', value: 'the channel of this editor', where: '[UTILITY], MIDI page', when: 'for Play', need: 'Play in the list.' },
      { name: 'TxRxSw', value: 'bank&pgm', where: '[UTILITY], MIDI page', when: 'for Play', need: 'Play in the list.' },
    ],
  };
  const F = motifFormat({
    model: spec.model, map: { blocks: BLOCKS, formats: cp4Formats, UNUSED: {} }, labels: LABELS,
    objects: { performance: { header: [0x5f, 0], blocks: ['360000', '360100', '360200', [n, ['370000']], [n, ['380000']], [n, ['390000']], [4, ['3a0000']]] }, system: { header: null, blocks: ['000000', '000500', '002000', '002100'] } },
  });
  const effects = effectTypes(FX), voices = cp4Voices(given.voiceList, cp40), WORD = { performance: 'Performance' }, core = motifCore(spec, { F, WORD, mixMode: '' }), { read, readSystem, send, slots, select, buildSystem } = core;
  const blank = () => { const d = F.init(KEY); for (const i of range(n)) d[F.blockAt(KEY, '370000', i).at + 3] = i; for (const i of range(4)) d[F.blockAt(KEY, '3a0000', i).at] = (i ? 0 : 16) | i; return d; };
  const T = cp4Translators({ F, id, parts, effects, voices, blank });

  // ---------------------------------------------------------------- objects
  const object = (key, o, more = {}) => core.object(key, o, { params: cp4Params({ F, effects, spec, key, view: viewOf(key), voices }), sendParam: sendCp4(F), init: () => (key === KEY ? blank() : F.init(key)), startEffect: (slot, d, at) => startEffect(effects, slot, d, at), groups: {}, ...more });
  const PERFORMANCE = object(KEY, {
    page: 'Performance', label: 'Performance', icon: '◫', sectionLabel: 'Page', category: T.category, note: 'Live over MIDI: the performance that plays now.', fetch: (api) => read(api, KEY, F.KIND.performance.header, 'Performance'),
    sections: tabs(['common', 'Common'], ...parts.map((t, i) => [`part${i + 1}`, t]), ['effects', 'Reverb and chorus'], ['zones', 'Zones']),
    slots: slots(KEY, performances, 'Performance', { label: 'Performance', own: { recall: select(banks), note: () => 'Stored performances stay until power off; to keep one, play it and press [STORE] on the unit.' } }),
    sendAll: { label: `Send to ${name}`, title: 'Send the whole performance to what plays now (about 0.4 s over MIDI); no memory is changed', memory: false, build: send(KEY) },
    nameField: { length: F.nameLen, label: 'Performance name', get: F.nameOf(KEY), set: F.setName(KEY), help: '10 characters: letters, digits, signs and spaces.', send: F.nameChanges(KEY) },
    groupInfo: {
      Voice: VOICE_NOTE, Keyboard: { note: cp40 ? `${parts[1]} plays as a layer or below the split point.` : 'Two parts at most have insertion effects at the same time.' }, Chorus: { note: 'A new type or preset loads its start values.' },
      'Insertion A': { note: `Works when "Insertion effects of" (Common page) names this part. A new type loads its start values.` }, ...Object.fromEntries(range(4).map((i) => [`Zone ${i + 1}`, { note: i ? '' : 'Zones work when Zones is on (Common page).' }]).filter(([, v]) => v.note)),
    },
    multi: { label: 'Parts', page: 'Parts', count: n, section: (i) => `part${i + 1}`, partLabel: (i) => parts[i], note: `${parts[0]} always plays; Layer and Split are on the Common page.`,
      columns: [{ label: 'Voice', params: ['Voice'], role: 'patch' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Chorus', params: ['Chorus send'] }, { label: 'Note shift', params: ['Note shift'] }, { label: 'Detune', params: ['Detune'] }] },
    toCommon: T.toCommon, fromCommon: T.fromCommon,
  });
  const SYSTEM = object('system', {
    page: 'System', icon: '⚙', label: 'System', sectionLabel: 'Page', autoLoad: true, mainlib: false, sections: tabs(['common', 'Settings'], ['eq', 'Master EQ'], ['comp', 'Master compressor']), fetch: readSystem, note: 'Live over MIDI.',
    groupInfo: { 'Master EQ': { note: 'The gains are the sliders of the unit; they do not go over MIDI.' }, 'Master compressor': { note: 'A preset loads all settings of the three bands.' } },
    sendAll: { label: `Send to ${name}`, title: 'Send all system settings, except which connection carries MIDI', memory: true, build: buildSystem },
  });
  SYSTEM.params.find((p) => p.label === 'MIDI connection').help = 'Leave it on the connection you use now: the other one cuts this editor off.';

  /** What the unit changes along with a setting. */
  const follow = (key, d, w, off) => { if (w.base === '002000' && off === 3 && d[w.at + off]) d[w.at + 1] = Math.max(d[w.at + 1], LOW_PEAK); if (cp40 && w.base === '360000' && (off === 14 || off === 15) && d[w.at + off]) d[w.at + 29 - off] = 0; if (w.base === '3a0000' && (off === 3 || off === 4)) { const [lo, hi] = [w.at + 3, w.at + 4]; if (d[lo] > d[hi]) d[off === 3 ? hi : lo] = d[w.at + off]; } };
  /** Plain sounds for the demo: the voices of the lists in turn. */
  const demo = (_key, k, label) => {
    const i = Number(/(\d+)$/.exec(label)?.[1] ?? 1) - 1, all = voices.options.map(([c]) => c), d = blank(), main = all[(i * 7) % all.length]; F.setName(KEY)(d, `${voices.name(main)}`.slice(0, 10));
    parts.forEach((_, p) => { const c = p ? all[(i * 11 + p * 97) % all.length] : main, a = F.blockAt(KEY, '370000', p).at; d[a + 1] = c >> 7; d[a + 2] = c & 127; }); if (i % 3 === 1) d[14] = 1; if (i % 3 === 2) d[15] = 1;
    const a = F.blockAt(KEY, '380000', 0).at; const l = [...effects.ins.types.keys()]; writeType(d, a, l[(i * 5 + k) % l.length]); startEffect(effects, 'ins', d, a); return d;
  };
  const writeType = (d, a, t) => { d[a] = t >> 8; d[a + 1] = t & 127; };
  const def = core.definition({ NAMED: { performance: [performances, 'Performances'] }, objects: [PERFORMANCE, SYSTEM], simulate: () => motifSimulator({ F, spec, effects, startEffect, slotOf, follow, demo }) });
  // What comes over MIDI goes into the working memory only; the unit writes its flash memory at its own store.
  const users = (msgs) => msgs.filter((x) => { const m = F.parseBulk(Uint8Array.from(x)); return m?.addr[0] === 0x0e && m.addr[1] === USER; }).length;
  const sendQuestion = (msgs) => { const k = users(msgs); return k ? { title: 'Send into the performance memories', text: `${k} performance(s) of the ${name} are replaced, until power off.`, more: 'To keep one after that, play it and press [STORE] on the unit.', ok: 'Send' } : null; };
  const gapAfter = (raw) => (raw[0] === 0xf0 && F.parseBulk(Uint8Array.from(raw))?.addr.join() === '0,0,0' ? 500 : def.gapAfter(raw));
  return { id, name, ...def, gapAfter, sendQuestion, voices, identity: { family: [0, 0x41], model: [given.identity, 6] } };
}
