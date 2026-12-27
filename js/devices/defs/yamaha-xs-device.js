// The Yamaha MOX and the units after it (MOXF, MX) as an editor definition: voices of eight elements, drum voices, performances, the mixing of songs and
// patterns, masters, the system settings and the templates of the DAW remote. Each unit gives its map and its numbers (yamaha-mox6.js;
// docs/devices/yamaha-mox6.md). What it shares with the Motif ES line: yamaha-motif-core.js, yamaha-motif-format.js.
import { motifFormat } from './yamaha-motif-format.js';
import { effectTypes, keyText } from './yamaha-motif-params.js';
import { motifCore, tabs } from './yamaha-motif-core.js';
import { LABELS } from './yamaha-xs-labels.js';
import { FORMATS } from './yamaha-xs-show.js';
import { xsParams, startEffect, keepEffects, slotOf } from './yamaha-xs-params.js';
import { xsTranslators } from './yamaha-xs-translate.js';
import { motifSimulator } from './yamaha-motif-sim.js';
import { demoSounds } from './yamaha-xs-sim.js';

export const KEYS = 73;
/** The blocks of each object, in the order the unit sends them. */
export const OBJECTS = {
  voice: { header: [0x0f, 0], blocks: ['400000', '400100', '400200', '400300', '400400', '400500', '400600', '403000', [8, ['410000']], [8, ['420000']]] },
  drum: { header: [0x2f, 0], blocks: ['460000', '460100', '460200', '460300', '460400', '460500', '460800', '463000', [KEYS, ['470000']]] },
  performance: { header: [0x4f, 0], blocks: ['300000', '300100', '300200', '300300', '300400', '301000', '301100', '303000', [4, ['310000']], [4, ['340000']], '354000'] },
  mixing: { header: [0x5f, 0], blocks: ['360000', '360100', '360200', '360300', '360400', '361000', '361100', '363000', [10, ['370000']], [10, ['380000']], '394000', [6, ['370000'], 10], [6, ['380000'], 10]] },
  master: { header: [0x7f, 0], blocks: [[4, ['320000']], '330000'] },
  remote: { header: [0x6f, 0], blocks: ['010000', [12, ['011000']]] },
  system: { header: null, blocks: ['000000', '000300', '000400', '000500', '000600', '002000', '002100', '003000', '004000', [6, ['005000']], [6, ['006000']], [6, ['007000']]] },
};
const ELEMENTS = 8, by = (ps, label) => ps.find((p) => p.label === label)?.key;
const envelope = (bipolar) => (ps) => {
  const times = ['Hold time', 'Attack time', 'Decay 1 time', 'Decay 2 time', 'Release time'].map((l) => by(ps, l)), start = by(ps, 'Hold level') ?? by(ps, 'Initial level') ?? 0;
  if (times[0]) return { times, levels: [start, by(ps, 'Attack level'), by(ps, 'Decay 1 level'), by(ps, 'Sustain level'), by(ps, 'Release level')], start, sustain: 3, ...(bipolar ? { bipolar: true } : {}) };
  if (!times[4]) return { times: times.slice(1, 4), levels: [1, by(ps, 'Decay 1 level'), 0], start: 0, sustain: 1 }; // a drum key
  return { times: times.slice(1), levels: [by(ps, 'Attack level'), by(ps, 'Decay 1 level'), by(ps, 'Sustain level'), 0], start, sustain: 2 };
};
const masterEq = (base) => ({ eq: { range: 12, bands: [['01', '00', '02', 'lowshelf'], ['05', '04', '06', 'peak'], ['09', '08', '0a', 'peak'], ['0d', '0c', '0e', 'peak'], ['11', '10', '12', 'highshelf']].map(([f, g, q, type]) => ({ type, freq: `${base}_${f}`, gain: `${base}_${g}`, ...(type === 'peak' ? { q: `${base}_${q}` } : {}) })) } });
const GROUPS = (base, insertions, audio = true) => ({
  'Pitch EG': { envelope: envelope(true) }, 'Filter EG': { envelope: envelope(true) }, 'Amplitude EG': { envelope: envelope(false) }, 'Amplitude EG offset': { envelope: false },
  'LFO user wave steps': { note: 'Each step sets the height of the common LFO\'s own wave at that point (0-127); the wave goes through the steps in turn. Used when Wave is "user".' },
  'Controller sets': { note: 'Each set lets one controller move one setting. In the element pages the lamps choose which elements a set reaches.' },
  Vocoder: { note: 'Works when Insertion connection is "vocoder".' },
  ...(base ? { 'Master EQ': masterEq(base) } : {}), ...(base && insertions ? { 'Insertion effects': { note: `For up to ${insertions} ${audio ? 'at once, the A/D input included' : 'parts at once'}: switch one off before you switch on another.` } } : {}),
});

/** Where the blocks of an object go on its page. */
const SECTION = (group) => (/^Arpeggio|rate of each button/.test(group) ? 'arpeggio' : group === 'Controller sets' ? 'controllers' : /LFO/.test(group) ? 'lfo' : /^A\/D input/.test(group) ? 'audio' : /^(Reverb|Chorus|Insertion|Vocoder|Master)/.test(group) ? 'effects' : 'common');
const SYSTEM_SECTION = (group) => (/^(Controllers|Voice mode controllers)$/.test(group) ? 'controllers' : group === 'Performance Creator' ? 'creator' : /^Sequencer/.test(group) ? 'sequencer' : /^Master/.test(group) ? 'effects' : /A\/D input$|^A\/D input/.test(group) ? 'audio' : group === 'DAW remote' ? 'quick1' : 'common');
function viewOf(key) {
  return ({ base, i }) => {
    if (key === 'voice' && base >= '41') return { key: `e${i + 1}_`, section: () => `el${i + 1}` };
    if (key === 'drum' && base >= '47') return { key: `k${i}_`, section: () => `k${i}` };
    if (key === 'master') return base === '320000' ? { key: `z${i + 1}_`, section: () => `zone${i + 1}` } : { section: () => 'common' };
    if (key === 'remote') return base === '011000' ? { key: `c${i + 1}_`, section: () => 'common', group: () => `Knob ${i + 1}` } : { section: () => 'common' };
    if (key === 'system') return /^00[567]000$/.test(base) && base !== '000500' ? { key: `q${i + 1}_`, section: () => `quick${i + 1}` } : { section: SYSTEM_SECTION };
    if (/^3[1478]0000$/.test(base)) return { key: `p${i + 1}_`, section: (group) => `part${i + 1}`, group: (g) => g };
    return { section: SECTION };
  };
}

/**
 * spec: as motifDevice takes it (yamaha-motif-device.js), with: map (BLOCKS, WAVES, EFFECTS ...), arps ({ names, table }), insertions (3); parts: how many parts a performance has (4);
 * nameLen (20); sectionOf(key, param): another page tab for a setting; kept(key, param): the unit takes it with the whole object only; pageNotes: { object: text };
 * songModes: the words for the notes of the mixing.
 */
export function xsDevice(spec) {
  const { map, name } = spec, objects = spec.objects ?? OBJECTS;
  const F = motifFormat({ model: spec.model, product: spec.product, map: { ...map, blocks: map.BLOCKS, UNUSED: {}, formats: { ...FORMATS, ...spec.formats } }, labels: spec.labels ?? LABELS, objects, insertions: spec.insertions ?? 3, insertionOff: 0x4c, nameLen: spec.nameLen ?? 20, nameBlock: { master: '330000' } });
  F.banks = spec.banks;
  const userWaves = spec.userWaves ? Array.from({ length: spec.userWaves }, (_, i) => [i + 1, `${String(i + 1).padStart(4, '0')} User waveform`]) : null;
  if (userWaves) {
    const { inRange } = F, most = userWaves.length;
    F.inRange = (key, d) => { inRange(key, d); for (const b of F.KIND[key].blocks) if (/^4[17]0000$/.test(b.base) && d[b.at + 1] && (d[b.at + 2] << 7 | d[b.at + 3]) > most) { d[b.at + 2] = most >> 7; d[b.at + 3] = most & 127; } return d; };
  }
  const effects = effectTypes(map), waves = [];
  effects.mef.options = effects.mef.options.map(([v]) => [v, effects.mef.types.get(v).name]);
  for (const [slot, list] of Object.entries(map.EFFECTS)) for (const [code, x] of Object.entries(list)) { const [msb, lsb] = code.split('.').map(Number); effects[slot].types.get(msb << 8 | lsb).presets = x[4] ?? []; }
  for (const [cat, list] of map.WAVES) for (const w of list) waves.push([waves.length + 1, `${String(waves.length + 1).padStart(4, '0')} ${cat}: ${w}`]);
  const partNames = (key, n) => (n < (key === 'performance' ? spec.parts ?? 4 : 16) ? `Part ${n + 1}` : n === 19 && !spec.parts ? 'A/D input' : null);
  const T = xsTranslators({ F, spec, waves, effects }), WORD = { voice: 'Voice', drum: 'Drum voice', performance: 'Performance', mixing: 'Mixing', master: 'Master', remote: 'DAW remote template' }, mixMode = 'Song or Pattern', whole = spec.parts === 16; // a performance of 16 parts is the unit's multitimbral sound too
  const core = motifCore(spec, { F, WORD, mixMode }), { read, readSystem, send, slots, select, modeNote, buildSystem } = core;

  /** What the unit's own Initialize gives beside the start values of the blocks: the first element or part on, each part on its channel. */
  function starting(key, d) {
    const put = (base, off, i, v) => { d[F.blockAt(key, base, i).at + off] = v; };
    for (const b of F.KIND[key].blocks) if (slotOf(b.base) === 'mef') startEffect(effects, 'mef', d, b.at); // its table has the values of another type
    if (key === 'voice') for (let i = 1; i < ELEMENTS; i++) put('410000', 0, i, 0);
    if (key === 'performance' && whole) for (let i = 0; i < 16; i++) { put('370000', 4, i, i); put('380000', 2, i, i); }
    else if (key === 'performance') for (let i = 0; i < 4; i++) { if (i) put('310000', 0, i, 0); put('340000', 2, i, i); }
    if (key === 'mixing') for (let i = 0; i < 16; i++) { put('370000', 4, i, i); put('380000', 2, i, i); }
    if (key === 'master') for (let i = 1; i < 4; i++) put('320000', 0, i, 0);
    if (key === 'remote') [74, 71, 73, 72, 7, 10, 93, 91, 16, 17, 18, 19].forEach((cc, i) => { const at = F.blockAt(key, '011000', i).at; `204143dffCC#=${String(cc).padStart(3, '0')}`.split('').forEach((c, k) => { d[at + k] = c.charCodeAt(0); }); d[at + 24] = cc; d[at + 25] = cc === 10 ? 1 : 0; });
    return d;
  }
  function object(key, o) {
    const params = xsParams({ F, effects, spec: { ...spec, waves, userWaves, parts: partNames }, key, view: viewOf(key) }).map((p) => ({ ...p, section: spec.sectionOf?.(key, p) ?? p.section(p.group) }));
    const byte = (p, d, ctx, n) => F.change(ctx, [p.pc[0], p.pc[1], p.pc[2] + n], [d[p.offset + n]]);
    const sendParam = (p, v, d, ctx) => (spec.kept?.(key, p) ? F.toMessages(key, ctx, d, F.KIND[key].header) : p.both ? [byte(p, d, ctx, 0), byte(p, d, ctx, 1), byte(p, d, ctx, 2)] : F.sendParam(p, v, d, ctx)); // a bank counts when the program follows
    return core.object(key, o, { params, sendParam, init: () => starting(key, keepEffects(effects, F, key, F.init(key))), startEffect: (slot, d, at) => startEffect(effects, slot, d, at), groups: GROUPS(o.eqBase, F.insertions, !whole) });
  }
  const has = (key) => !!objects[key], page = (key, o) => (has(key) ? object(key, o()) : null);

  const more = (key) => (spec.pageNotes?.[key] ? ` ${spec.pageNotes[key]}` : '');
  const VOICE = page('voice', () => ({
    page: 'Voice', icon: '◆', label: 'Voice', autoLoad: true, sectionLabel: 'Page', sections: tabs(['common', 'Common'], ['arpeggio', 'Arpeggio'], ['controllers', 'Controllers'], ['lfo', 'Common LFO'], ['effects', 'Effects'], ['part', 'Part settings'], ...Array.from({ length: ELEMENTS }, (_, n) => [`el${n + 1}`, `Element ${n + 1}`])),
    fetch: (api) => read(api, 'voice', F.KIND.voice.header, 'Voice'), category: T.category, note: `Live over MIDI. ${modeNote('Voice', 'voice')}${more('voice')}`,
    sendAll: { label: `Send to ${name}`, title: `Send the whole voice to what plays now (${whole ? 'the part of this editor\'s channel' : 'Voice mode, about 0.8 s'}); no memory is changed`, memory: false, build: send('voice') },
    slots: slots('voice', spec.voices, 'Voice', { label: 'Voice', note: 'Play selects the voice on the unit (Bank Select and Program Change on).', own: { recall: select(spec.banks.filter((b) => b.object === 'voice')) } }), toCommon: T.voice.toCommon, fromCommon: T.voice.fromCommon,
  }));
  const keyList = Array.from({ length: KEYS }, (_, i) => ({ note: 24 + i, label: keyText(i) })), byKey = new Map();
  const cell = { on: '00', wave: '02', level: '0e', pan: '07', coarse: '1a', fine: '1b', cutoff: '1e', decay: '13', ins: '0c', rev: '0a', cho: '0b', group: '06' };
  const DRUM = page('drum', () => ({
    page: 'Drum voice', icon: '◍', label: 'Drum voice', sectionLabel: 'Page', namesFrom: ['voice'],
    kit: {
      section: 'keys', label: 'Keys', octave: -2, maps: () => [{ key: 'keys', label: 'Keys', kit: { label: 'Keys', notes: keyList } }], channel: (_m, g) => g.ctx.channel, playTitle: 'Needs the drum voice selected on the unit',
      columns: [['on', 'Key'], ['wave', 'Wave'], ['level', 'Level'], ['pan', 'Pan'], ['coarse', 'Coarse'], ['fine', 'Fine'], ['cutoff', 'LPF cutoff'], ['decay', 'Decay 2 time'], ['ins', 'Insertion'], ['rev', 'Reverb'], ['cho', 'Chorus'], ['group', 'Alternate group']].map(([key, label]) => ({ key, label, ...(key === 'on' ? { dims: true } : {}) })),
      param: (_m, col, note) => byKey.get(`k${note - 24}_470000_${cell[col]}`) ?? null,
    },
    sections: tabs(['keys', 'All keys'], ['common', 'Common'], ['arpeggio', 'Arpeggio'], ['controllers', 'Controllers'], ['effects', 'Effects'], ['part', 'Part settings'], ...keyList.map((k, i) => [`k${i}`, `Key ${k.label}`])),
    fetch: (api) => read(api, 'drum', F.KIND.drum.header, 'Voice'), category: () => 'drums', note: `Live over MIDI. ${modeNote('Voice', 'drum')} A drum voice must be selected there.${more('drum')}`,
    sendAll: { label: `Send to ${name}`, title: `Send the whole drum voice to what plays now (${whole ? 'the part of this editor\'s channel' : 'Voice mode'} with a drum voice selected, about 1.7 s); no memory is changed`, memory: false, build: send('drum') },
    slots: slots('drum', spec.drums, 'Voice', { label: 'Drum voice', note: 'Play selects the drum voice on the unit.', own: { recall: select(spec.banks.filter((b) => b.object === 'drum')) } }), toCommon: T.drum.toCommon, fromCommon: T.drum.fromCommon,
  }));
  for (const p of DRUM?.params ?? []) byKey.set(p.key, p);

  const partTabs = (n) => Array.from({ length: n }, (_, i) => [`part${i + 1}`, `Part ${i + 1}`]);
  const multi = (note) => ({
    label: 'Parts', count: 16, section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`, channels: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]),
    columns: [{ label: 'Voice', params: ['Bank', 'Program'], role: 'patch' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Chorus', params: ['Chorus send'] }], note,
  });
  const PERFORMANCE = page('performance', () => ({
    page: 'Performance', icon: '◫', label: 'Performance', sectionLabel: 'Page', eqBase: whole ? '361000' : '301000', namesFrom: ['voice', 'drum'], sections: tabs(['common', 'Common'], ['arpeggio', 'Arpeggio'], ['effects', 'Effects'], ...partTabs(spec.parts ?? 4), ...(whole ? [] : [['audio', 'A/D input']])),
    fetch: (api) => read(api, 'performance', F.KIND.performance.header, 'Performance'), category: T.performanceCategory, note: whole ? `16 parts, each with its voice; the keyboard plays part 1, or parts 1 and 2 layered or split.${more('performance')} Live over MIDI.` : `Up to four voices together. Live over MIDI. ${modeNote('Performance', 'performance')}`,
    sendAll: { label: `Send to ${name}`, title: `Send the whole performance to what plays now (${whole ? 'about 0.9 s' : 'Performance mode, about 0.5 s'}); no memory is changed`, memory: false, build: send('performance') },
    slots: slots('performance', spec.performances, 'Performance', { label: 'Performance', note: 'Play sends the performance to what plays now.', playEdit: true }), ...(whole ? { multi: multi(`The 16 parts of the performance that plays on the ${name}.`) } : {}), toCommon: T.performance.toCommon, fromCommon: T.performance.fromCommon,
  }));
  const MIXING = page('mixing', () => ({
    page: 'Song / pattern mixing', icon: '▥', label: 'Mixing', sectionLabel: 'Page', eqBase: '361000', namesFrom: ['voice', 'drum'], sections: tabs(['common', 'Common'], ['arpeggio', 'Arpeggio'], ['effects', 'Effects'], ...partTabs(16), ['audio', 'A/D input']), name: undefined, setName: undefined, nameField: undefined,
    fetch: (api) => read(api, 'mixing', F.KIND.mixing.header, mixMode), note: `The 16 parts of the song or pattern selected on the unit. Live over MIDI. ${modeNote(mixMode, 'mixing')} Store the song or pattern there to keep it.`,
    sendAll: { label: `Send to ${name}`, title: 'Send the whole mixing to the song or pattern selected on the unit (about 1.1 s); it is kept when the song or pattern is stored there', memory: false, build: send('mixing') },
    multi: multi(`The mixing of the song or pattern selected on the ${name}.`),
    toCommon: T.mixing.toCommon, fromCommon: T.mixing.fromCommon,
  }));
  const MASTER = page('master', () => ({
    page: 'Master', icon: '★', label: 'Master', sectionLabel: 'Page', mainlib: false, namesFrom: ['voice', 'drum', 'performance'], sections: tabs(['common', 'Common'], ...[1, 2, 3, 4].map((n) => [`zone${n}`, `Zone ${n}`])),
    fetch: (api) => read(api, 'master', F.KIND.master.header, 'Master'), note: `A voice, performance, song or pattern with four keyboard zones. Live over MIDI. ${modeNote('Master', 'master')}`,
    sendAll: { label: `Send to ${name}`, title: 'Send the master to what is selected now (Master mode); no memory is changed', memory: false, build: send('master') },
    slots: slots('master', spec.masters, 'Master', { label: 'Master', note: 'Play sends the master to what is selected now.', playEdit: true }),
  }));
  /** A text inside the blocks: length characters from byte at of block base, number i. */
  function textField(key, base, i, at, length, more) {
    const from = F.blockAt(key, base, i).at + at, a = F.blockAt(key, base, i).addr;
    return { length, help: `${length} characters: letters, digits, signs and spaces.`, get: (d) => String.fromCharCode(...Array.from(d.subarray(from, from + length), (c) => (c > 31 && c < 127 ? c : 32))).trimEnd(), set: (d, t) => { const s = String(t).padEnd(length); for (let k = 0; k < length; k++) d[from + k] = s.charCodeAt(k); return d; }, send: (d, ctx, before) => Array.from({ length }, (_, k) => k).filter((k) => !before || before[from + k] !== d[from + k]).map((k) => F.change(ctx, [a[0], a[1], a[2] + at + k], [d[from + k]])), section: 'common', ...more };
  }
  const REMOTE = page('remote', () => ({
    page: 'DAW remote', icon: '⎍', label: 'DAW remote template', sectionLabel: 'Page', mainlib: false, sections: tabs(['common', 'Template']), name: textField('remote', '010000', 0, 0, 13).get, setName: textField('remote', '010000', 0, 0, 13).set,
    nameField: [
      textField('remote', '010000', 0, 0, 13, { label: 'Name on the display', card: 'Plug-in', section: undefined }), textField('remote', '010000', 0, 13, 12, { label: 'Name the DAW reports', card: 'Plug-in' }),
      ...Array.from({ length: 12 }, (_, i) => [textField('remote', '011000', i, 9, 15, { label: `Knob ${i + 1} text`, card: 'Knob texts' }), textField('remote', '011000', i, 0, 9, { label: `Knob ${i + 1} parameter number`, card: 'Plug-in parameter numbers', help: 'As the DAW counts the plug-in\'s parameters, 9 digits (0-9, a-f).' })]).flat(),
    ],
    fetch: (api) => read(api, 'remote', F.KIND.remote.header, 'any'), note: `What the knobs do in DAW Remote mode for one plug-in: 50 templates. Live over MIDI${whole ? '' : ', in every mode'}.`,
    sendAll: { label: `Send to ${name}`, title: 'Send the template to the one in use now; no memory is changed', memory: false, build: send('remote') },
    slots: slots('remote', spec.remotes, 'any', { label: 'Template', note: 'Play sends the template to the one in use now.', playEdit: true }),
  }));
  const quick = (i) => textField('system', '005000', i, 0, 8, { label: `Quick setup ${i + 1} name`, card: 'Name', section: `quick${i + 1}`, help: '8 characters.' });
  const SYSTEM = page('system', () => ({
    page: 'System', icon: '⚙', label: 'System', sectionLabel: 'Page', autoLoad: true, mainlib: false, ...(F.BLOCK['002000'] ? { eqBase: '002000' } : {}), sections: tabs(['common', 'Settings'], ['controllers', 'Controllers'], ['sequencer', 'Sequencer'], ['creator', 'Performance Creator'], ['audio', 'Voice mode A/D input'], ['effects', 'Voice mode EQ and effect'], ...[1, 2, 3, 4, 5, 6].map((n) => [`quick${n}`, `Quick setup ${n}`])),
    fetch: readSystem, note: `Live over MIDI${whole ? '' : ', in every mode'}. Store the settings on the unit (${spec.systemStore ?? 'UTILITY, STORE'}) to keep them.${more('system')}`,
    groupInfo: !F.BLOCK['002000'] ? {} : { 'Master EQ': { ...masterEq('002000'), note: 'For Voice mode; performances and mixings have their own.' } }, ...(F.BLOCK['005000'] ? { nameField: [0, 1, 2, 3, 4, 5].map(quick) } : {}),
    sendAll: { label: `Send to ${name}`, title: 'Send all system settings, except which connection carries MIDI', memory: true, build: buildSystem },
  }));
  const conn = SYSTEM.params.find((p) => p.label === 'MIDI connection');
  if (conn) conn.help = 'Another connection than the one in use cuts this editor off.';
  const NAMED = Object.fromEntries([['voice', spec.voices, 'Voices'], ['drum', spec.drums, 'Drum voices'], ['performance', spec.performances, 'Performances'], ['master', spec.masters, 'Masters'], ['remote', spec.remotes, 'DAW remote templates']].filter(([k, b]) => has(k) && b).map(([k, b, t]) => [k, [b, t]]));
  return core.definition({ NAMED, objects: [VOICE, DRUM, PERFORMANCE, MIXING, MASTER, REMOTE, SYSTEM], simulate: () => motifSimulator({ F, spec, effects, startEffect, slotOf: (_e, base) => slotOf(base), demo: demoSounds({ waves: spec.demoWaves, F, effects, startEffect, fresh: (key) => starting(key, keepEffects(effects, F, key, F.init(key))) }) }) });
}
