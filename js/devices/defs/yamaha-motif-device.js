// The Yamaha Motif ES line as an editor definition: the objects of its SysEx (voice, drum voice, performance, song / pattern mixing, master,
// system), their memories, dumps and files. Each unit gives its map and its numbers (yamaha-motif-es.js, yamaha-motif-es-rack.js, yamaha-mo6.js,
// yamaha-s90es.js; docs/devices/<unit>.md). What it shares with the later units: yamaha-motif-core.js.
import { motifFormat, writeValue } from './yamaha-motif-format.js';
import { LABELS } from './yamaha-motif-labels.js';
import { OBJECTS } from './yamaha-motif-family.js';
import { motifParams, effectTypes, startEffect, keepEffects, slotOf, follow, keyText } from './yamaha-motif-params.js';
import { motifCore, tabs } from './yamaha-motif-core.js';
import { motifTranslators } from './yamaha-motif-translate.js';
import { motifSimulator } from './yamaha-motif-sim.js';

const hex2 = (n) => n.toString(16).padStart(2, '0');
export const KEYS = 73;
const COMMON_SECTIONS = { '400040': 'effects', '400500': 'controllers', '400600': 'lfo', '460040': 'effects', '460500': 'controllers' };
const EFFECT_BLOCK = /^(3|4)(0|6)0[1-4]00$/;

// ------------------------------------------------------------------ where the blocks go on the page
function viewOf(key, old) {
  return ({ base, i }) => {
    if (key === 'voice') return i || base >= '41' ? { key: `e${i + 1}_`, section: `el${i + 1}` } : { section: COMMON_SECTIONS[base] ?? (EFFECT_BLOCK.test(base) ? 'effects' : 'common') };
    if (key === 'drum') return base >= '47' ? { key: `k${i}_`, section: `k${i}` } : { section: COMMON_SECTIONS[base] ?? (EFFECT_BLOCK.test(base) ? 'effects' : 'common') };
    if (key === 'master') return base === '320000' ? { key: `z${i + 1}_`, section: `zone${i + 1}` } : { section: 'common' };
    if (key === 'system') return { section: base === '000000' || base === '003000' ? 'common' : 'effects' };
    const kind = base.slice(1);
    if (kind === '10000' || kind === '70000') return { key: `p${i + 1}_`, section: `part${i + 1}` };
    if (kind === '16000' || kind === '76000') return { key: `b${i + 1}_`, section: `plug${i + 1}` };
    if (kind === '44000' || kind === '84000') return { key: `a${i + 1}_`, section: 'audio', group: () => (i ? `mLAN input ${i}` : 'A/D input') };
    if (/^(3[06])0[34]00$/.test(base) && !old) return { section: 'audio' };
    return { section: /^3[06]1/.test(base) || EFFECT_BLOCK.test(base) ? 'effects' : 'common' };
  };
}
const ARP_NOTE = 'The unit sends no names of its arpeggios: type the number.';
/** Groups of the common block that have a tab of their own. */
const sectionOfGroup = (p) => (/^Arpeggio/.test(p.group) && p.section === 'common' ? 'arpeggio' : p.group === 'A/D input' && p.section === 'common' ? 'audio' : p.group === 'Insertion effects' && p.section === 'common' ? 'effects' : p.section);

const by = (ps, label) => ps.find((p) => p.label === label)?.key;
/** Four times and the levels they lead to; the pitch envelope goes both ways from its middle. */
const envelope = (bipolar) => (ps) => {
  const times = ['Hold time', 'Attack time', 'Decay 1 time', 'Decay 2 time', 'Release time'].map((l) => by(ps, l)), start = by(ps, 'Hold level') ?? by(ps, 'Initial level') ?? 0;
  if (times[0]) return { times, levels: [start, by(ps, 'Attack level'), by(ps, 'Decay 1 level'), by(ps, 'Sustain level'), by(ps, 'Release level')], start, sustain: 3, ...(bipolar ? { bipolar: true } : {}) };
  if (!times[4]) return { times: times.slice(1, 4), levels: [1, by(ps, 'Decay 1 level'), 0], start: 0, sustain: 1 }; // a drum key
  return { times: times.slice(1), levels: [by(ps, 'Attack level'), by(ps, 'Decay 1 level'), by(ps, 'Sustain level'), 0], start, sustain: 2 };
};
const masterEq = (base) => ({ eq: { range: 12, bands: [['01', '00', '02', 'lowshelf'], ['05', '04', '06', 'peak'], ['09', '08', '0a', 'peak'], ['0d', '0c', '0e', 'peak'], ['11', '10', '12', 'highshelf']].map(([f, g, q, type]) => ({ type, freq: `${base}_${f}`, gain: `${base}_${g}`, ...(type === 'peak' ? { q: `${base}_${q}` } : {}) })) } });
const GROUPS = (base, insertions) => ({
  'Pitch EG': { envelope: envelope(true) }, 'Filter EG': { envelope: envelope(true) }, 'Amplitude EG': { envelope: envelope(false) }, 'Amplitude EG offset': { envelope: false },
  'LFO user wave steps': { note: 'Each step sets the height of the common LFO\'s own wave at that point (0-127); the wave goes through the steps in turn. Used when Wave is "user".' },
  'Controller sets': { note: 'Each set lets one controller move one setting. In the element pages the lamps choose which elements a set reaches.' },
  'Arpeggio buttons': { note: ARP_NOTE }, 'Audio input insertion A': { note: 'Heard when A/D input is on under Insertion switches (Effects).' },
  ...(base ? { 'Master EQ': masterEq(base) } : {}), ...(base && insertions ? { 'Insertion effects': { note: `For up to ${insertions} parts at once: switch one off before you switch on another.` } } : {}),
});

/**
 * spec: { id, name, model, map, banks, performanceBank, voices: [[bank, label, 0E high byte, count]], drums, performances, masters, coverage, unitSetup, identity,
 *   objects, labels (changedLabels): only where they are not the Motif ES's; masters, performances: none when the unit has none;
 *   multis, multiBank: memories of the mixing, which then is a "Multi" with a name; without them it belongs to a song or pattern;
 *   anyMode: the memories answer in every mode; modes: { object: number }, the mode of each object for the message that sets it;
 *   keepEdits: setting the mode drops an edited sound on the unit: set it to read only when there is no answer and the person asked;
 *   readModes: more of those, to read only (the mixing: Song, when the unit is in neither Song nor Pattern mode);
 *   insertions: how many parts may use their insertion effects at once (8);
 *   offClears: an effect switched off loses its settings there; drumOutput: only a part with a drum voice has its output; arpTurnsOn: the offset of the common arpeggio switch, which goes on with a part's (follow in yamaha-motif-params.js);
 *   partSlots: the offsets of the insertion slots of a mixing, each for one part;
 *   wholeOnly: ['block_offset'] settings the unit takes only with the whole object; knob: what the unit calls the four knobs }
 */
export function motifDevice(spec) {
  const { map, name } = spec; // oneMulti: a Multi of its own without memories; mixMode: what the unit calls its mode
  const F = motifFormat({ model: spec.model, map, labels: spec.labels ?? LABELS, objects: spec.objects ?? OBJECTS, insertions: spec.insertions });
  F.banks = spec.banks; // for the file pages
  const effects = { ...effectTypes(map), offClears: spec.offClears, settings: map.SETTINGS }, waves = [[0, 'off']];
  for (const [cat, list] of map.WAVES) for (const w of list) waves.push([waves.length, `${String(waves.length).padStart(4, '0')} ${cat}: ${w}`]);
  const parts = (key, n) => (n < 16 ? (n < (key === 'performance' ? 4 : 16) ? `Part ${n + 1}` : null) : n < 19 ? `Plug-in part ${n - 15}` : n === 19 ? 'A/D input' : null);
  const T = motifTranslators({ F, spec, waves, effects, map });

  const WORD = { voice: 'Voice', drum: 'Drum voice', performance: 'Performance', mixing: spec.multis || spec.oneMulti ? 'Multi' : 'Mixing', master: 'Master' };

  const mixMode = spec.mixMode ?? (spec.multis ? 'Multi' : 'Song or Pattern'), multi = !!spec.multis || !!spec.oneMulti;
  const core = motifCore(spec, { F, WORD, mixMode }), { read, readSystem, send, slots, select, modeNote, buildSystem } = core;

  // ---------------------------------------------------------------- objects
  /** A new voice sounds: its first element plays a saw wave; a new performance plays its first part. */
  const saw = Math.max(1, waves.findIndex(([, w]) => w.endsWith(': Saw2')));
  function starting(key, d) {
    if (key === 'voice') { const e = F.blockAt(key, '410000').at; d[e] = 1; writeValue(d, e + 3, 1, saw); }
    if (key === 'performance') d[F.blockAt(key, '310000').at + 0x1f] |= 1;
    return d;
  }
  const alone = new Set(spec.wholeOnly);
  function object(key, o) {
    const params = motifParams({ F, map, effects, spec: { ...spec, waves, parts }, key, view: viewOf(key, !effects.ins) }).map((p) => ({ ...p, section: sectionOfGroup(p), ...(!p.options && !p.dynamic && /^(Velocity curve|Thru port)$/.test(p.label) ? { control: 'list' } : {}) })); // (a number that picks one of a few)
    const whole = (d, ctx) => F.toMessages(key, ctx, d, F.KIND[key].header);
    const byte = (p, d, ctx, n) => F.change(ctx, [p.pc[0], p.pc[1], p.pc[2] + n], [d[p.offset + n]]);
    const sendParam = (p, v, d, ctx) => (alone.has(`${p.block.base}_${hex2(p.off)}`) ? whole(d, ctx) : p.both ? [byte(p, d, ctx, 0), byte(p, d, ctx, 1), ...(p.loads ? [byte(p, d, ctx, 2)] : [])] // a bank counts when the program follows
      : p.renames ? [F.sendParam(p, v, d, ctx), ...F.nameChanges(key)(d, ctx, null)] : F.sendParam(p, v, d, ctx)); // another sound renames a master: its own name again
    return core.object(key, o, { params, sendParam, init: () => starting(key, keepEffects(effects, F, key, F.init(key))), startEffect: (slot, d, at) => startEffect(effects, slot, d, at), groups: GROUPS(o.eqBase, F.insertions) });
  }

  const elementTabs = [1, 2, 3, 4].map((n) => [`el${n}`, `Element ${n}`]);

  const VOICE = object('voice', {
    page: 'Voice', icon: '◆', label: 'Voice', autoLoad: true, sectionLabel: 'Page', sections: tabs(['common', 'Common'], ['arpeggio', 'Arpeggio'], ['controllers', 'Controllers'], ['lfo', 'Common LFO'], ['effects', 'Effects'], ...elementTabs),
    fetch: (api) => read(api, 'voice', F.KIND.voice.header, 'Voice'), category: T.category(12), note: `Live over MIDI. ${modeNote('Voice', 'voice')}`,
    sendAll: { label: `Send to ${name}`, title: 'Send the whole voice to what plays now (Voice mode, about 0.5 s); no memory is changed', memory: false, build: send('voice') },
    slots: slots('voice', spec.voices, 'Voice', { label: 'Voice', note: 'Play selects the voice on the unit (Receive Bank and Receive Program Change on).', own: { recall: select(spec.banks.filter((b) => b.object === 'voice')) } }),
    toCommon: T.voice.toCommon, fromCommon: T.voice.fromCommon,
  });
  const keyList = Array.from({ length: KEYS }, (_, i) => ({ note: 24 + i, label: keyText(i) }));
  const cell = { on: '470000_00', sound: '470000_01', wave: '470000_06', voice: '470000_08', level: '470020_00', pan: '470000_0b', coarse: '480000_00', fine: '480000_01', cutoff: '490000_01', decay: '470020_05', ins: '470000_11', rev: '470000_0e', cho: '470000_0f', group: '470000_05' };
  const byKey = new Map();
  const DRUM = object('drum', {
    page: 'Drum voice', icon: '◍', label: 'Drum voice', sectionLabel: 'Page', namesFrom: ['voice'],
    kit: {
      section: 'keys', label: 'Keys', octave: -2, maps: () => [{ key: 'keys', label: 'Keys', kit: { label: 'Keys', notes: keyList } }], channel: (_m, g) => g.ctx.channel, playTitle: 'Needs the drum voice selected on the unit',
      columns: [['on', 'Key'], ['sound', 'Sound'], ['wave', 'Wave'], ['voice', 'Voice'], ['level', 'Level'], ['pan', 'Pan'], ['coarse', 'Coarse'], ['fine', 'Fine'], ['cutoff', 'LPF cutoff'], ['decay', 'Decay 2 time'], ['ins', 'Insertion'], ['rev', 'Reverb'], ['cho', 'Chorus'], ['group', 'Alternate group']].map(([key, label]) => ({ key, label, ...(key === 'on' ? { dims: true } : {}) })),
      param: (_m, col, note) => byKey.get(`k${note - 24}_${cell[col]}`) ?? null,
    },
    sections: tabs(['keys', 'All keys'], ['common', 'Common'], ['arpeggio', 'Arpeggio'], ['controllers', 'Controllers'], ['effects', 'Effects'], ...keyList.map((k, i) => [`k${i}`, `Key ${k.label}`])),
    fetch: (api) => read(api, 'drum', F.KIND.drum.header, 'Voice'), category: () => 'drums', note: `Live over MIDI. ${modeNote('Voice', 'drum')} A drum voice must be selected there.`,
    sendAll: { label: `Send to ${name}`, title: 'Send the whole drum voice to what plays now (Voice mode with a drum voice selected, about 2.5 s); no memory is changed', memory: false, build: send('drum') },
    slots: slots('drum', spec.drums, 'Voice', { label: 'Drum voice', note: 'Play selects the drum voice on the unit.', own: { recall: select(spec.banks.filter((b) => b.object === 'drum')) } }),
    toCommon: T.drum.toCommon, fromCommon: T.drum.fromCommon,
  });
  for (const p of DRUM.params) byKey.set(p.key, p);

  const audio = !!F.BLOCK['344000'] && F.KIND.performance.blocks.some((b) => b.base === '344000');
  const partTabs = (n) => Array.from({ length: n }, (_, i) => [`part${i + 1}`, `Part ${i + 1}`]), rest = [...[1, 2, 3].map((n) => [`plug${n}`, `Plug-in part ${n}`]), ['audio', 'Audio inputs']];
  const PERFORMANCE = spec.performances && object('performance', {
    page: 'Performance', icon: '◫', label: 'Performance', sectionLabel: 'Page', eqBase: '301000', namesFrom: ['voice', 'drum'], sections: tabs(['common', 'Common'], ['arpeggio', 'Arpeggio'], ['effects', 'Effects'], ...partTabs(4), ...rest),
    fetch: (api) => read(api, 'performance', F.KIND.performance.header, 'Performance'), category: T.category(12), note: `Up to four voices together. Live over MIDI. ${modeNote('Performance', 'performance')}`,
    sendAll: { label: `Send to ${name}`, title: 'Send the whole performance to what plays now (Performance mode, about 0.4 s); no memory is changed', memory: false, build: send('performance') },
    slots: slots('performance', spec.performances, 'Performance', { label: 'Performance', note: `Play sends the performance to what plays now.${audio ? ' A stored performance comes without its A/D and mLAN input settings: they start at their usual values here.' : ''}`, playEdit: true }),
    toCommon: T.performance.toCommon, fromCommon: T.performance.fromCommon,
  });
  const MIXING = object('mixing', {
    page: multi ? 'Multi' : 'Song / pattern mixing', icon: '▥', label: WORD.mixing, sectionLabel: 'Page', eqBase: '361000', namesFrom: ['voice', 'drum'], sections: tabs(['common', 'Common'], ['arpeggio', 'Arpeggio'], ['effects', 'Effects'], ...partTabs(16), ...rest),
    ...(spec.multis ? { slots: slots('mixing', spec.multis, mixMode, { label: 'Multi', note: 'Play sends the Multi to what plays now.', playEdit: true }) } : { name: undefined, setName: undefined, nameField: undefined }),
    fetch: (api) => read(api, 'mixing', F.KIND.mixing.header, mixMode), note: multi ? `16 parts, each on its own MIDI channel. Live over MIDI. ${modeNote(mixMode, 'mixing')}` : `The 16 parts of the song or pattern selected on the unit. Live over MIDI. ${modeNote(mixMode, 'mixing')} Store the song or pattern there to keep it.`,
    sendAll: { label: `Send to ${name}`, title: multi ? 'Send the whole Multi to what plays now (about 0.7 s); no memory is changed' : 'Send the whole mixing to the song or pattern selected on the unit (about 0.7 s); it is kept when the song or pattern is stored there', memory: false, build: send('mixing') },
    multi: {
      label: 'Parts', count: 16, section: (i) => `part${i + 1}`, partLabel: (i) => `Part ${i + 1}`, channels: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]),
      columns: [{ label: 'On', params: ['Part'], role: 'on' }, { label: 'Voice', params: ['Bank', 'Program'], role: 'patch' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Reverb', params: ['Reverb send'] }, { label: 'Chorus', params: ['Chorus send'] }],
      note: multi ? `The current Multi of the ${name}.` : `The mixing of the song or pattern selected on the ${name}.`,
    },
    toCommon: T.mixing.toCommon, fromCommon: T.mixing.fromCommon,
  });
  const MASTER = spec.masters && object('master', {
    page: 'Master', icon: '★', label: 'Master', sectionLabel: 'Page', mainlib: false, namesFrom: ['voice', 'drum', 'performance', ...(spec.multis ? ['mixing'] : [])], sections: tabs(['common', 'Common'], ...[1, 2, 3, 4].map((n) => [`zone${n}`, `Zone ${n}`])),
    fetch: (api) => read(api, 'master', F.KIND.master.header, 'Master'), note: `A voice, performance${multi ? ' or Multi' : ', song or pattern'} with four keyboard zones. Live over MIDI. ${modeNote('Master', 'master')}`,
    sendAll: { label: `Send to ${name}`, title: 'Send the master to what is selected now (Master mode); no memory is changed', memory: false, build: send('master') },
    slots: slots('master', spec.masters, 'Master', { label: 'Master', note: 'Play sends the master to what is selected now.', playEdit: true }),
  });
  const SYSTEM = object('system', {
    page: 'System', icon: '⚙', label: 'System', sectionLabel: 'Page', autoLoad: true, mainlib: false, eqBase: '002000', sections: tabs(['common', 'Settings'], ['effects', 'Voice mode EQ and effect']),
    fetch: readSystem, note: `Live over MIDI, in every mode. Store the settings on the unit (${spec.systemStore ?? 'UTILITY, STORE'}) to keep them.`,
    groupInfo: { 'Master EQ': { ...masterEq('002000'), note: 'For Voice mode; performances and mixings have their own.' } },
    sendAll: { label: `Send to ${name}`, title: 'Send all system settings, except which connection carries MIDI', memory: true, build: buildSystem },
  });
  const conn = SYSTEM.params.find((p) => p.label === 'MIDI connection');
  if (conn) conn.help = 'Another connection than the one in use cuts this editor off.';

  const NAMED = { voice: [spec.voices, 'Voices'], drum: [spec.drums, 'Drum voices'], ...(spec.performances ? { performance: [spec.performances, 'Performances'] } : {}), ...(spec.multis ? { mixing: [spec.multis, 'Multis'] } : {}), ...(spec.masters ? { master: [spec.masters, 'Masters'] } : {}) };
  return core.definition({ NAMED, objects: [VOICE, DRUM, PERFORMANCE, MIXING, MASTER, SYSTEM], simulate: () => motifSimulator({ F, spec, more: spec.moreBlocks ?? [], effects, startEffect, slotOf, writeValue, follow: (...a) => follow(F, spec, ...a) }) });
}

const FILE_PAGES = { song: ['Song', '♫'], pattern: ['Pattern', '▦'], phrases: ['Phrases', '♪'], arpeggios: ['Arpeggios', '⋰'], samples: ['Waveforms', '∿'], play: ['Sequence play', '♫'], sounds: ['Sounds in files', '≣'], disk: ['Files', '▣'] };
/** What a definition gets from its card files: the pages (keys of the list above) and what the Head Library reads. load() -> the unit's card (yamaha-motif-card.js). */
export const cardFiles = (load, keys) => ({
  pages: keys.map((key) => ({
    key: `files-${key}`, label: FILE_PAGES[key][0], icon: FILE_PAGES[key][1],
    view(root, g) {
      let page = null, gone = false;
      Promise.all([import('./yamaha-motif-card-ui.js'), load()]).then(([m, card]) => { if (!gone) page = m.cardPages(card)[key](root, g); }).catch((err) => g.error(err, `Opening the ${FILE_PAGES[key][0]} page`));
      return { destroy() { gone = true; page?.destroy?.(); } };
    },
  })),
  readFile: async (_name, bytes) => (await load()).W.libraryItems(bytes),
});
