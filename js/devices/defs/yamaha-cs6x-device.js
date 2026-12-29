// The Yamaha CS6x, CS6R and S80 as editor definitions, from their documents (docs/devices/yamaha-cs6x.md). They speak the message format of the later
// Motif line (yamaha-motif-format.js, yamaha-motif-core.js) with one model byte and blocks of their own (yamaha-cs6x-map.js).
import { motifFormat, FOOT, HEAD } from './yamaha-motif-format.js';
import { motifCore, tabs } from './yamaha-motif-core.js';
import { motifSimulator } from './yamaha-motif-sim.js';
import { effectTypes, startEffect, keyText } from './yamaha-motif-params.js';
import { cs6xMap, FX } from './yamaha-cs6x-map.js';
import { cs6xFormats, cs6xParams, sendCs6x, slotOf, number3 } from './yamaha-cs6x-params.js';
import { cs6xTranslators } from './yamaha-cs6x-translate.js';
import { CATEGORIES, PRESET_KITS } from './yamaha-cs6x-data.js';

const KEYS = 73, range = (n) => Array.from({ length: n }, (_, i) => i), ELEMENT = ['410000', '410020', '420000', '430000', '440000', '440040'], KEY = ['470000', '470020', '480000', '490000', '4a0000'];
const OPTIONAL = ['316000', '302000', '4c2000']; // blocks of the plug-in boards: a sound counts as whole without them

// ------------------------------------------------------------------ where the blocks go on the page
const FX_BLOCK = /^(30|40|46|4c)0[1-4]00$/, GROUP_TAB = [[/^Arpeggio/, 'arpeggio'], [/^(Quick edit|Scene \d)$/, 'quick'], [/^Effect (sends|parts)$/, 'effects'], [/^(Common LFO|Box \d reaches)/, 'lfo'], [/^(Controller sets|Set \d reaches)$/, 'controllers'], [/^(Board bytes|Board system bytes|Board)$/, 'board']];
const viewOf = (key) => ({ base, i }) => {
  if (key === 'voice' && ELEMENT.includes(base)) return { key: `e${i + 1}_`, section: `el${i + 1}` };
  if (key === 'drum' && KEY.includes(base)) return { key: `k${i}_`, section: `k${i}` };
  if (key === 'system') return { section: base === '002000' ? 'effects' : 'common' };
  if (base === '310000') return { key: `p${i + 1}_`, section: `part${i + 1}` };
  if (base === '316000') return { key: `b${i + 1}_`, section: `plug${i + 1}` };
  if (base === '314000') return { section: 'audio' };
  if (base === '315000') return { section: 'clips' };
  if (base === '320000') return { key: `z${i + 1}_`, section: 'zones', group: (g) => `Zone ${i + 1}${g === 'Zone' ? '' : `: ${g[0].toLowerCase()}${g.slice(1)}`}` };
  if (/^300[345]00$/.test(base)) return { section: 'audio' }; // for the A/D input
  return { section: FX_BLOCK.test(base) || base === '301000' ? 'effects' : 'common' };
};
/** Its two modes: the unit takes, sends and stores voices in Voice mode only and performances in Performance mode only ([SW7] of the Data Lists), and no
 * message changes the mode. Reads go one after the other, so that a preset selected for one is not read by another. */
const WAIT = new WeakMap(); // open device -> its last read
const inTurn = (fetch) => (api, ...a) => { const p = (WAIT.get(api.g) ?? Promise.resolve()).then(() => fetch(api, ...a)); WAIT.set(api.g, p.catch(() => {})); return p; };
const sectionOf = (p) => (['common', 'effects'].includes(p.section) ? GROUP_TAB.find(([re]) => re.test(p.group))?.[1] ?? p.section : p.section);

const by = (ps, label) => ps.find((p) => p.label === label)?.key;
/** Pitch and filter: five times and the levels they lead to, both ways from the middle; amplitude: attack to the top, two decays, release. */
const bipolar = (ps) => { const start = by(ps, 'Hold level'); return { times: ['Hold time', 'Attack time', 'Decay 1 time', 'Decay 2 time', 'Release time'].map((l) => by(ps, l)), levels: [start, ...['Attack level', 'Decay 1 level', 'Sustain level', 'Release level'].map((l) => by(ps, l))], start, sustain: 3, bipolar: true }; };
const amplitude = (ps) => { const release = by(ps, 'Release time'), times = ['Attack time', 'Decay 1 time', 'Decay 2 time'].map((l) => by(ps, l)); return release ? { times: [...times, release], levels: [1, by(ps, 'Decay 1 level'), by(ps, 'Sustain level'), 0], start: by(ps, 'Initial level') ?? 0, sustain: 2 } : { times, levels: [1, by(ps, 'Decay 1 level'), 0], start: 0, sustain: 1 }; };
const masterEq = (base) => ({ eq: { range: 12, bands: ['lowshelf', 'peak', 'peak', 'peak', 'highshelf'].map((type, i) => { const k = (n) => `${base}_${(4 * i + n).toString(16).padStart(2, '0')}`; return { type, freq: k(1), gain: k(0), ...(type === 'peak' ? { q: k(2) } : {}) }; }) } });
const RAW = 'Settings of the plug-in board in the unit. The manual of the board says what each byte is.';
const groups = (base) => ({
  'Pitch EG': { envelope: bipolar }, 'Filter EG': { envelope: bipolar }, 'Amplitude EG': { envelope: amplitude }, 'Amplitude EG offset': { envelope: false }, 'Board bytes': { note: RAW }, 'Board system bytes': { note: RAW },
  'Controller sets': { note: 'Each set lets one controller move one setting.' }, 'Effect parts': { note: 'One part at a time goes through the insertion effects.' }, ...(base ? { 'Master EQ': masterEq(base) } : {}),
});

/**
 * spec: { id, name, code: the byte of its identity reply, waves, arps, presets: [names, names], keyboard, clips, scenes, slider: what it has, power: the start
 * value of "Start with", bulk: where the switch for bulk data is, coverage, unitSetup }
 */
export function cs6xDevice(given) {
  const { id, name } = given, waves = [[0, 'off']];
  for (const [cat, l] of given.waves) for (const w of l) waves.push([waves.length, `${number3(waves.length - 1)} ${cat}: ${w}`]);
  const CARD = 'Memory card';
  const banks = [
    { msb: 63, lsb: 8, label: 'Internal', object: 'voice', bank: 8 }, { msb: 63, lsb: 9, label: CARD, object: 'voice', bank: 9 }, ...given.presets.map((names, i) => ({ msb: 63, lsb: i, label: `Preset ${i + 1}`, object: 'voice', bank: i, names })),
    { msb: 63, lsb: 24, label: 'Plug-in board 1', object: 'remote', bank: 0x18, count: 64 }, { msb: 63, lsb: 25, label: 'Plug-in board 2', object: 'remote', bank: 0x19, count: 64 },
    { msb: 63, lsb: 40, label: 'Internal drums', object: 'drum', bank: 0x28, count: 2 }, { msb: 63, lsb: 41, label: `${CARD} drums`, object: 'drum', bank: 0x29, count: 2 }, { msb: 63, lsb: 32, label: 'Preset drums', object: 'drum', bank: 0x20, count: 8, names: PRESET_KITS },
    { msb: 63, lsb: 64, label: 'Internal', object: 'performance', bank: 0x40, count: 128 }, { msb: 63, lsb: 65, label: CARD, object: 'performance', bank: 0x41, count: 64 },
    ...(given.clips ? [{ msb: 63, lsb: 104, label: 'Clip kits', object: 'clip', bank: 0x68, count: 4 }] : []),
  ];
  // [bank, label, second byte of the header, how many, may be stored, first number, bank select of those it sends only while they play]
  const rows = (object, more = []) => [...banks.filter((b) => b.object === object && !b.names).map((b) => [b.bank, b.label, b.bank, b.count ?? 128, true]), ...more];
  const spec = {
    ...given, model: [0x64], banks, waves, identity: [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, given.code, 3, 0, 0, 0, 1, 0xf7], port: 0x19,
    voices: rows('voice', given.presets.map((_, i) => [i, `Preset ${i + 1}`, null, 128, false, 0, [63, i]])), drums: rows('drum', [[0x20, 'Preset drums', null, PRESET_KITS.length, false, 0, [63, 32]]]), performances: rows('performance'), remotes: rows('remote'),
  };
  const { blocks, labels } = cs6xMap(waves.length - 1);
  if (given.power !== undefined) blocks['000000'][2].find((r) => r[0] === 31)[4] = given.power;
  const performance = ['300000', '300100', '300200', '300300', '300400', '300500', '301000', '302000', [16, ['310000']], '314000', ...(given.clips ? ['315000'] : []), [2, ['316000']], ...(given.keyboard ? [[4, ['320000']]] : [])];
  const F = motifFormat({
    model: spec.model, map: { blocks, formats: cs6xFormats({ arps: given.arps, categories: CATEGORIES }, given.clips), UNUSED: {} }, labels,
    objects: {
      voice: { header: [0x0f, 0], blocks: ['407000', '400000', '400100', '400200', '400300', '400400', '400500', '400600', [4, ELEMENT]] }, drum: { header: [0x2f, 0], blocks: ['467000', '460000', '460100', '460200', '460300', '460400', '460500', [KEYS, KEY]] },
      performance: { header: [0x4f, 0], blocks: performance }, remote: { header: [0x1f, 0], blocks: ['4c7000', '4c0000', '4c0100', '4c0200', '4c0300', '4c0500', '4c1000', '4c2000'] }, system: { header: null, blocks: ['000000', '002000'] },
    },
  });
  const objectsIn = F.objectsIn;
  F.objectsIn = (...a) => objectsIn(...a).map((o) => { if (o.whole) return o; const got = new Set(o.msgs.map((m) => F.parseBulk(m)?.addr.join())); return { ...o, whole: F.KIND[o.key].blocks.every((b) => got.has(b.addr.join()) || OPTIONAL.includes(b.base)) }; });
  const effects = { ...effectTypes(FX), settings: { rev: 10, cho: 10, insa: 10, insb: 16 } }, T = cs6xTranslators({ F, id, waves, effects });
  // ('remote': the name yamaha-motif-core.js and the simulator know the voices of plug-in boards by)
  const WORD = { voice: 'Voice', drum: 'Drum voice', performance: 'Performance', remote: 'Plug-in voice' }, MODE = { voice: 'Voice', drum: 'Voice', remote: 'Voice', performance: 'Performance' };
  const core = motifCore(spec, { F, WORD, mixMode: '' }), { read, readSystem, send, slots, select, buildSystem } = core;

  // ---------------------------------------------------------------- objects
  /** The start values that differ from part to part. */
  function init(key) {
    const d = F.init(key), at = (base, i) => F.blockAt(key, base, i)?.at;
    if (key === 'performance') { for (const p of range(16)) d[at('310000', p) + 3] = p; d[at('310000', 0) + 29] |= 1; if (given.keyboard) d[at('320000', 0)] = 0x30; }
    return d;
  }
  const sendParam = sendCs6x(F);
  const object = (key, o) => core.object(key, o, {
    params: cs6xParams({ F, effects, spec, key, view: viewOf(key) }).map((p) => ({ ...p, section: sectionOf(p), ...(/^Board( system)? bytes$/.test(p.group) || p.group === 'Board' ? { input: 'number' } : {}), ...(p.label === 'Thru port' ? { control: 'list' } : {}) })),
    sendParam, init: () => init(key), startEffect: (slot, d, at) => startEffect(effects, slot, d, at), groups: groups(o.eqBase),
  });
  const whole = (key, what, time) => ({ label: `Send to ${name}`, title: `Send the whole ${what} to what plays now (${MODE[key]} mode, about ${time} s); no memory is changed`, memory: false, build: send(key) });
  const memories = (key, list, more = {}) => { const s = slots(key, list, MODE[key], { label: WORD[key], ...more, own: { note: () => `Reading and storing need ${MODE[key]} mode on the unit. ${list.some((b) => b[6]) ? 'A preset is read while it plays: a sound edited there and not stored is lost. ' : ''}${more.note}`, names: (b) => banks.find((x) => x.object === key && x.bank === b)?.names ?? null, recall: select(banks.filter((b) => b.object === key)), ...more.own } }); return { ...s, fetch: inTurn(s.fetch), ...(s.play ? { play: inTurn(s.play) } : {}) }; };
  const page = (key, sections, more) => object(key, { page: WORD[key], label: WORD[key], sectionLabel: 'Page', sections: tabs(...sections), fetch: inTurn((api) => read(api, key, F.KIND[key].header, MODE[key])), ...more });
  const live = (mode, more = '') => `Live over MIDI: what plays now in ${mode} mode.${more}`;

  const VOICE = page('voice', [['common', 'Common'], ['quick', 'Knobs'], ['arpeggio', 'Arpeggio'], ['controllers', 'Controllers'], ['lfo', 'Common LFO'], ['effects', 'Effects'], ...range(4).map((i) => [`el${i + 1}`, `Element ${i + 1}`])], {
    icon: '◆', category: T.category, note: live('Voice', ' Select a normal voice on the unit.'), sendAll: whole('voice', 'voice', 0.3), slots: memories('voice', spec.voices, { note: 'Play selects the voice on the unit (BankSel and PgmChng on).' }), ...T.voice,
  });
  const keyList = range(KEYS).map((i) => ({ note: 24 + i, label: keyText(i) })), byKey = new Map();
  const cell = { on: '470000_00', sound: '470000_01', wave: '470000_06', bank: '470000_08', voice: '470000_0a', level: '470020_00', pan: '470000_0b', coarse: '480000_00', fine: '480000_01', cutoff: '490000_01', decay: '470020_05', ins: '470000_10', rev: '470000_0e', cho: '470000_0f', group: '470000_05' };
  const DRUM = page('drum', [['keys', 'All keys'], ['common', 'Common'], ['quick', 'Knobs'], ['arpeggio', 'Arpeggio'], ['controllers', 'Controllers'], ['effects', 'Effects'], ...keyList.map((k, i) => [`k${i}`, `Key ${k.label}`])], {
    icon: '◍', namesFrom: ['voice'], category: () => 'drums', note: live('Voice', ' Select a drum voice on the unit.'),
    kit: {
      section: 'keys', label: 'Keys', octave: -2, maps: () => [{ key: 'keys', label: 'Keys', kit: { label: 'Keys', notes: keyList } }], channel: (_m, g) => g.ctx.channel, playTitle: 'Needs the drum voice selected on the unit',
      columns: [['on', 'Key'], ['sound', 'Sound'], ['wave', 'Wave'], ['bank', 'Voice bank'], ['voice', 'Voice'], ['level', 'Level'], ['pan', 'Pan'], ['coarse', 'Coarse'], ['fine', 'Fine'], ['cutoff', 'LPF cutoff'], ['decay', 'Decay 2 time'], ['ins', 'Insertion'], ['rev', 'Reverb'], ['cho', 'Chorus'], ['group', 'Alternate group']].map(([key, label]) => ({ key, label, ...(key === 'on' ? { dims: true } : {}) })),
      param: (_m, col, note) => byKey.get(`k${note - 24}_${cell[col]}`) ?? null,
    },
    sendAll: whole('drum', 'drum voice', 2.3), slots: memories('drum', spec.drums, { note: 'Play selects the drum voice on the unit.' }), ...T.drum,
  });
  for (const p of DRUM.params) byKey.set(p.key, p);
  const PERFORMANCE = page('performance', [['common', 'Common'], ['quick', 'Knobs'], ['arpeggio', 'Arpeggio'], ['effects', 'Effects'], ['zones', 'Zones'], ...range(16).map((i) => [`part${i + 1}`, `Part ${i + 1}`]), ['clips', 'Phrase clips'], ['plug1', 'Plug-in part 1'], ['plug2', 'Plug-in part 2'], ['audio', 'A/D input'], ['board', 'Plug-in effect']], {
    icon: '◫', eqBase: '301000', namesFrom: ['voice', 'drum', 'remote'], category: T.category, note: live('Performance', ' 16 parts, each on its own MIDI channel; the parts with Layer on play together from the keyboard.'), sendAll: whole('performance', 'performance', 0.4), slots: memories('performance', spec.performances, { note: 'Play sends the performance to what plays now.', playEdit: true }),
    multi: {
      label: 'Parts', count: 16, section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`, channels: range(16).map((i) => [i, String(i + 1)]), note: `The performance that plays now on the ${name}.`,
      columns: [{ label: 'Layer', params: ['Layer'] }, { label: 'Voice', params: ['Bank', 'Program'], role: 'patch' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Chorus', params: ['Chorus send'] }],
    }, ...T.performance,
  });
  const PLUGIN = page('remote', [['common', 'Common'], ['quick', 'Knobs'], ['arpeggio', 'Arpeggio'], ['controllers', 'Controllers'], ['effects', 'Effects'], ['board', 'Board']], {
    icon: '▣', mainlib: false, note: live('Voice', ' For a unit with a plug-in board: select a plug-in voice on it.'), sendAll: whole('remote', 'plug-in voice', 0.2), slots: memories('remote', spec.remotes, { note: 'Play selects the voice on the unit. A place without its board does not answer.' }),
  });
  const SYSTEM = object('system', {
    page: 'System', icon: '⚙', label: 'System', sectionLabel: 'Page', autoLoad: true, mainlib: false, eqBase: '002000', sections: tabs(['common', 'Settings'], ['effects', 'Voice mode EQ']), fetch: readSystem, note: 'Live over MIDI.', groupInfo: { 'Master EQ': { ...masterEq('002000'), note: 'For Voice mode; performances have their own.' } },
    sendAll: { label: `Send to ${name}`, title: 'Send all system settings, except which connection carries MIDI', memory: true, build: buildSystem },
  });
  SYSTEM.params.find((p) => p.label === 'MIDI connection').help = 'Leave it at MIDI: another connection cuts this editor off.';

  // ---------------------------------------------------------------- the definition; its dump asks for one sound at a time, by mode, the card and the boards apart
  const NAMED = { voice: [spec.voices, 'Voices'], drum: [spec.drums, 'Drum voices'], performance: [spec.performances, 'Performances'], remote: [spec.remotes, 'Plug-in voices'] };
  const def = core.definition({ NAMED, objects: [VOICE, DRUM, PERFORMANCE, PLUGIN, SYSTEM], simulate: () => motifSimulator({ F, spec: { ...spec, banks }, effects, startEffect, slotOf, demo: demoOf(F, init, effects) }) });
  const isFoot = (raw) => F.parseBulk(raw)?.addr[0] === FOOT, steps = def.fullDump.filter((s) => s.group === 'System');
  for (const [key, [l, what]] of Object.entries(NAMED)) {
    const seconds = F.toMessages(key, {}, F.init(key), F.KIND[key].header).reduce((a, m) => a + m.length, 0) / 3000;
    for (const [, label, hi, count] of l.filter((b) => b[4])) {
      const entry = `${what}, ${label}`, group = `${key === 'remote' ? 'Plug-in boards' : label.startsWith(CARD) ? `${CARD}, ${key === 'performance' ? 'performances' : 'voices'}` : what} (${MODE[key]} mode)`;
      for (const i of range(count)) steps.push({ label: `${entry} ${number3(i)}`, group, optional: true, entry, seconds, expect: (got) => got.some(isFoot), timeout: 4000, bytes: (ctx) => F.ask(ctx, [HEAD, hi, i]), accept: (raw) => !!F.parseBulk(raw) });
    }
  }
  return { ...def, fullDump: steps, minGap: 10, identity: { family: [0, 0x41], model: [given.code, 3] }, fromDocs: true, requests: [...def.requests, { label: 'Current plug-in voice (Voice mode)', bytes: (ctx) => F.ask(ctx, [HEAD, 0x1f, 0]) }] };
}

/** Plain sounds of our own for the demo. */
const demoOf = (F, init, effects) => (key, n, label) => {
  const d = F.setName(key)(init(key), label), at = (base, off, i = 0) => F.blockAt(key, base, i).at + off, two = (o, v) => { d[o] = v >> 7; d[o + 1] = v & 127; };
  if (key === 'voice') {
    d[0xc] = 1 + n % 16; d[at('400000', 1)] = 2 ** (1 + n % 4) - 1;
    for (const e of range(1 + n % 4)) { two(at('410000', 0, e), 1 + (37 * (n + e)) % 330); d[at('410000', 2, e)] = 64 + (e % 2 ? 12 : -12) * e; d[at('430000', 0, e)] = 1 + n % 4; two(at('430000', 1, e), 150 + 7 * (n % 12)); d[at('410020', 3, e)] = 6 * (n % 9); }
    const c = at('400200', 0); d[c + 1] = n % 3; startEffect(effects, 'cho', d, c); d[at('400000', 11)] = 40; d[at('400000', 12)] = 20;
  } else if (key === 'drum') for (const k of range(KEYS)) { d[at('470000', 0, k)] = 1; two(at('470000', 6, k), 370 + (k + n) % 105); d[at('470020', 0, k)] = 90 + (k * 7) % 38; d[at('470000', 11, k)] = 64 + ((k * 13) % 41) - 20; }
  else if (key === 'performance') for (const p of range(16)) { const b = at('310000', 0, p); d[b] = 63; d[b + 1] = p === 9 ? 32 : 8; d[b + 2] = p === 9 ? 0 : p; }
  return d;
};
