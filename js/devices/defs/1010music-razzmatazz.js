// 1010music nanobox Razzmatazz (2022): drum machine of 8 pads with FM and sample voices and 16 patterns; presets (.nnr) and settings are files
// on its micro SD card. Everything here is from its own OS 1.2.16, whose preset and settings routines were run in an emulator
// (tools/1010music/); docs/devices/1010music-nanobox.md.
import { CELLS, DESTS, TEXTS } from './1010music-razzmatazz-data.js';
import { nanoFormat, TICKS as T, EVENTS } from './1010music-nano-files.js';
import { nanoParams } from './1010music-nano-params.js';
import { nanoDef } from './1010music-nano.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { QUARTERS } from './1010music-blackbox-seq.js';
import { h, clear, shortNote } from '../../core/ui/dom.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';

const ID = '1010music-razzmatazz', PADS = 8, NOTE = 36;
/** The drum models in the order of the Model list, and the type of the cell that holds each one's own settings. */
export const MODELS = ['kick', 'snare', 'hhatc', 'hhato', 'tom', 'smple', 'clip', 'slice'].map((n) => `drummodel${n}`);
const [KICK, SNARE, CLOSED, OPEN, TOM, SAMPLE, CLIP, SLICER] = MODELS.keys();
const PAD_CELLS = [['osc1', 1, 'fmosc'], ['osc2', 2, 'fmosc'], ['wave', 3, 'drumwave'], ['filt1', 4, 'filter'], ['filt2', 5, 'filter'], ['env1', 6, 'env'], ['env2', 7, 'env'], ['lfo1', 8, 'lfo'], ['dfx', 9, 'drumfx'], ['pad', 11, 'partparms'], ['drum', 12, 'drumsettings'], ['model', 15, ...MODELS]];
export const F = nanoFormat({
  unit: 'Razzmatazz', mark: 3, own: 'fmosc', cells: CELLS, map: true, patterns: 16, blank: () => 'samtempl',
  names: ['Kick', 'Snare', 'ClosdHat', 'Open Hat', 'Big', 'Med', 'Med S', 'Small'],
  synths: [...Array.from({ length: PADS }, (_, id) => ({ id, rows: 17 })), { id: 8, rows: 1 }, { id: 9, rows: 1 }, { id: 10, rows: 1 }],
  slots: [
    ...Array.from({ length: PADS }, (_, synth) => PAD_CELLS.map(([key, row, ...types]) => ({ key, synth, row, types, ...(key === 'wave' ? { file: true } : {}) }))).flat(),
    { key: 'seqmod', synth: 0, row: 10, types: ['seqmod'], shared: true }, // one for all pads, written eight times; on no page
    { key: 'fx1', synth: 8, row: 0, types: ['delay'], fx: true }, { key: 'fx2', synth: 9, row: 0, types: ['reverb'], fx: true }, { key: 'fx3', synth: 10, row: 0, types: ['cabdist'], fx: true },
  ],
  // what a model's own page and the pages of the parts both turn
  twins: { macdelay: ['env1', 'envdecay'], machold: ['env1', 'envhold'], macbendsnap: ['dfx', 'translevel'], modeldistamt: ['dfx', 'vfxdist'], macfiltcutoff: ['filt1', 'cutoff'], macfiltres: ['filt1', 'res'] },
});
const modelOf = (d, p) => F.get(d, F.slot('pad', p), 'drummodeltype');
const LOOPS = (m) => m === CLIP || m === SLICER;
const PARTS = [['drum', 'Pitch'], ['pad', 'Mixer'], ['osc1', 'OSC1'], ['osc2', 'OSC2'], ['wave', 'WAVE'], ['filt1', 'FILT1'], ['filt2', 'FILT2'], ['env1', 'ENV1'], ['env2', 'ENV2'], ['lfo1', 'LFO'], ['dfx', 'Voice FX'], ['model', 'Model settings']];
const NAMES = Object.fromEntries([...PARTS, ['drum', 'Drum'], ['fx1', 'FX1'], ['fx2', 'FX2'], ['fx3', 'FX3']]);
const SOURCES = [['env1', 'ENV1'], ['env2', 'ENV2'], ['lfo1', 'LFO'], ['seq', 'AUTO'], ['velocity', 'Velocity'], ['aftertouch', 'Pressure'], ['modwheel', 'Mod Wheel']];
const SAMPLE_ONLY = ['level', 'pitchsemi', 'pitchfine', 'samlaycount', 'samlayspread', 'samlayrachetmode'];
const PRESET = ['globtempo', 'swing', 'oscphasereset', 'midibend', 'selseq', 'selpad'], MIX = ['gaindb', 'Mute', 'panpos'], SENDS = ['fx1send', 'fx2send'];
export const P = nanoParams(F, {
  TEXTS, DESTS, sources: { cell: SOURCES, fx: null }, parts: PARTS, partNames: NAMES, unshown: [], typeNames: { delay: 'Delay', reverb: 'Reverb', cabdist: 'Cab Dist' },
  visible: (d, s, name) => {
    if (s.key === 'pad' || s.key === 'fx1' || s.key === 'seqmod' || s.synth > 7) return s.key !== 'pad' || !PRESET.includes(name) || s.synth === 0;
    const m = modelOf(d, s.synth);
    if (name === 'macpitchmod') return false; // only something a modulation can move
    if (name === 'stackfiltmode') return !LOOPS(m);
    if (name === 'maclaunchtogg' || name === 'loopmode') return m === CLIP;
    if (name === 'playthru') return m === SLICER;
    if (s.key === 'wave') return !(LOOPS(m) && SAMPLE_ONLY.includes(name));
    return true;
  },
  settings: [['nanobox', ['headphvol', 'scrbrightness', 'globcomp', 'enablelowpowermode']], ['MIDI', ['midiglobchan', 'midircvprogchng', 'midilearn', 'midiautosel', 'midithrumodetype', 'miditypeoutput']], ['Line input', ['liveinputgaindb', 'liveinputfx1send', 'liveinputfx2send', 'liveinputstereo']], ['Clock', ['clockinppq', 'metroopts', 'metgain']], ['Recording', ['recinput', 'ingain', 'attachwavonrecord', 'recquant', 'recusethres', 'recthresh']]],
  mapParts: [
    ...Array.from({ length: PADS }, (_, p) => ({ label: `Pad ${p + 1}`, slots: PAD_CELLS.map(([k]) => [k, p]), titles: NAMES })),
    ...['fx1', 'fx2', 'fx3'].map((k) => ({ label: NAMES[k], slots: [[k]], titles: { [k]: '' } })),
  ],
});

/** Another drum model for a pad: as the unit does, the whole voice starts anew. */
export function chooseModel(d, p, m) {
  const s = (k) => F.slot(k, p), put = (k, n, v) => F.put(d, s(k), n, v), keep = ['globtempo', 'swing', 'selseq', 'selpad'].map((n) => [n, F.get(d, s('pad'), n)]);
  F.setFile(d, s('wave'), '');
  for (const [k, , type] of PAD_CELLS) if (k !== 'model') F.setType(d, s(k), type);
  for (const [n, v] of keep) put('pad', n, v);
  put('pad', 'drummodeltype', m); F.setType(d, s('model'), MODELS[m]);
  const both = (n, v) => { put('osc1', n, v); put('osc2', n, v); }, hat = () => { both('waveform', 4); put('filt1', 'filtertype', 1); put('filt1', 'filtenable', 1); put('filt1', 'cutoff', 800); };
  if (m === KICK) { both('waveform', 3); both('oscstphase', 250); both('oscFixedPitch', 36); }
  if (m === SNARE) both('waveform', 4);
  if (m === CLOSED) hat();
  if (m === OPEN) { hat(); put('env1', 'envdecay', 400); }
  if (m === TOM) { put('osc1', 'waveform', 3); put('osc1', 'oscFixedPitch', 60); put('osc2', 'waveform', 4); put('osc2', 'level', 600); }
  if (m === SAMPLE) { both('level', 0); put('env1', 'envhold', 1000); }
  if (m === CLIP) { put('env1', 'envhold', 1000); put('drum', 'maclaunchtogg', 1); put('drum', 'loopmode', 1); }
  if (m === SLICER) put('env1', 'envhold', 200);
  F.setSynthName(d, p, ['Kick', 'Snare', 'ClosdHat', 'Open Hat', 'Tom', 'Smpl', 'Clip', 'Slice'][m]); F.settle(d);
}

// ---------------------------------------------------------------- the pages of the preset
const padLabel = (d, p) => `${p + 1} ${F.synthName(d, p)}`;
const padSelect = (section) => ({ key: section === 'pad' ? 'pad' : `pad@${section}`, label: 'Pad', group: section === 'pad' ? 'Pad' : `Pad: ${{ osc: 'oscillators', filt: 'filters', env: 'envelopes', mods: 'modulations' }[section]}`, section, offset: 2, options: Array.from({ length: PADS }, (_, p) => [p, `${p + 1}`]), control: 'list', relayout: true, help: 'The pad shown here', get: P.padOf, set: (d, v) => { d[2] = v; }, dynamic: (d) => ({ options: Array.from({ length: PADS }, (_, p) => [p, padLabel(d, p)]) }) });
const modelParam = (key, group, section, pad) => ({ key, label: 'Model', group, section, offset: 0, options: TEXTS[CELLS.partparms[0][4]].map((t, i) => [i, t]), control: 'list', relayout: true, help: 'Another model starts the pad\'s sound anew, as on the unit', get: (d) => modelOf(d, pad(d)), set: (d, v) => { if (v !== modelOf(d, pad(d))) chooseModel(d, pad(d), v); } });
const cells = (section, ...l) => l.flatMap(([k, group, names, hide]) => P.cellParams(k, `${k}.`, group, section, undefined, names, hide));
const PARAMS = [
  padSelect('pad'), modelParam('model', 'Pad', 'pad', P.padOf), P.fileParam('wave.file', (d) => F.slot('wave', P.padOf(d)), { group: 'Pad', section: 'pad' }),
  ...cells('pad', ['model', 'Model settings'], ['pad', 'Mixer', MIX], ['dfx', 'Mixer', SENDS], ['drum', 'Playing']),
  padSelect('osc'), ...cells('osc', ['osc1', 'OSC1'], ['osc2', 'OSC2'], ['wave', 'WAVE', F.slot('wave').names]),
  padSelect('filt'), ...cells('filt', ['filt1', 'FILT1'], ['filt2', 'FILT2'], ['dfx', 'Voice FX', F.slot('dfx').names.filter((n) => !SENDS.includes(n))]),
  padSelect('env'), ...cells('env', ['env1', 'ENV1'], ['env2', 'ENV2'], ['lfo1', 'LFO']),
  padSelect('mods'), ...P.modParams(), ...P.patternParams(),
  ...cells('fx', ['fx1', 'FX1 Delay'], ['fx2', 'FX2 Reverb'], ['fx3', 'FX3 Cab Dist']),
  ...P.cellParams('pad', 'main.', 'Preset', 'main', () => 0, PRESET), ...P.mapParams(),
  ...Array.from({ length: PADS }, (_, p) => { const at = () => p, group = 'Pads', section = `pad${p}`, k = `p${p}.`; return [modelParam(`${k}model`, group, section, at), P.fileParam(`${k}file`, () => F.slot('wave', p), { group, section }), ...P.cellParams('pad', k, group, section, at, MIX), ...P.cellParams('dfx', k, group, section, at, SENDS), ...P.cellParams('drum', k, group, section, at, ['chokegrp'])]; }).flat(),
].map((p) => (p.key === 'drum.macpitchmod' ? null : p)).filter(Boolean);
const BY = new Map(PARAMS.map((p) => [p.key, p]));
const LAYOUT = [
  { group: 'Pads' }, { group: 'Pad' }, { group: 'Model settings' }, { group: 'Mixer' }, { group: 'Playing' }, { group: 'Pad: oscillators' }, { group: 'OSC1' }, { group: 'OSC2' }, { group: 'WAVE' }, { group: 'Pad: filters' }, { group: 'FILT1' }, { group: 'FILT2' }, { group: 'Voice FX' },
  { group: 'Pad: envelopes' }, { group: 'ENV1' }, { group: 'ENV2' }, { group: 'LFO' }, { group: 'Pad: modulations' }, { group: 'Part to modulate' }, P.modLayout, { group: 'Pattern' }, { group: 'AUTO', wide: true }, { group: 'FX1 Delay' }, { group: 'FX2 Reverb' }, { group: 'FX3 Cab Dist' }, { group: 'Preset' }, ...P.mapLayout,
];
const kitGrid = {
  label: 'Pads', section: 'pads', keepOrder: true, octave: -1,
  maps: (d) => [{ key: 'pads', label: 'Pads', title: 'The pads by the notes that play them', kit: { label: '', notes: Array.from({ length: PADS }, (_, p) => ({ note: NOTE + p, label: `Pad ${padLabel(d, p)}` })) } }],
  columns: [['model', 'Model', 'Another model starts the pad\'s sound anew'], ['file', 'File', 'The WAV file'], ['gaindb', 'Level', ''], ['Mute', 'Mute', ''], ['panpos', 'Pan', ''], ['fx1send', 'FX1', 'Send to the delay'], ['fx2send', 'FX2', 'Send to the reverb'], ['chokegrp', 'Excl', 'Pads of one group cut each other off']].map(([key, label, help]) => ({ key, label, help })),
  param: (_key, col, note) => BY.get(`p${note - NOTE}.${col}`) ?? null, channel: (_k, g) => g?.channel ?? 0, playTitle: 'Play a pad of the preset loaded on the Razzmatazz', note: 'Every setting of a pad is on the Pad tab and those beside it.',
};

// ---------------------------------------------------------------- patterns: steps with pads; positions and lengths are whole steps
export function toPattern(d, q, name = '', channel = 0) {
  return {
    name, ppq: QUARTERS[F.getSeq(d, q, 'notesteplen')] ?? 3840, length: F.getSeq(d, q, 'notestepcount') * T, timeSig: [4, 4], tempo: F.get(d, F.slot('pad', 0), 'globtempo'), swing: 0.5,
    parts: [{ key: 'x', label: 'Pads', kind: 'drum', channel, kit: 'pads' }],
    events: F.events(d, q).filter((e) => !e.raw).map((e) => ({ part: 'x', tick: e.at * T, note: NOTE + e.pad, vel: e.vel || 100, gate: e.len * T, pitch: e.note })),
  };
}
export function fromPattern(d, q, p) {
  const keep = F.events(d, q).filter((e) => e.raw), bars = Array.from({ length: 64 }, (_, i) => F.getBar(d, q, i)).filter((v) => v !== -0x80000000).length;
  const notes = p.events.filter((e) => e.ctl === undefined && e.note >= NOTE && e.note < NOTE + PADS).map((e) => ({ at: Math.max(0, Math.round(e.tick / T)), pad: e.note - NOTE, note: e.pitch ?? 0, len: Math.max(1, Math.round((e.gate ?? T) / T)), vel: clamp(e.vel ?? 100, 1, 127) }));
  if (keep.length + notes.length + bars > EVENTS) throw new Error(`A pattern holds ${EVENTS} notes: the Razzmatazz drops the rest.`);
  const n = F.withEvents(d, q, [...keep, ...notes]); F.putSeq(n, q, 'notestepcount', clamp(Math.ceil(p.length / T), 1, 64)); return n;
}
function patternsView(root, g) {
  const st = (g.razzSeq ??= { seq: 0, views: new Map() }), top = h('div.obj-top.groove-top'), pane = h('div'), before = g.grooveState; root.append(top, pane);
  const image = () => { if (!g.objectData.preset) g.setObjectData('preset', F.newPreset()); return g.objectData.preset; };
  let view = null, mine = false, known = null;
  const groove = (q) => ({ groove: {
    ppq: 3840, noteOctave: -1,
    patterns: {
      label: 'Notes', banks: [['x', 'Pattern']], count: 1, slotLabel: () => '', embedded: true, open: () => toPattern(image(), q, `S${q + 1}`, g.channel ?? 0), writable: () => true,
      keep: (_a, _b, _i, p) => { mine = true; try { g.setObjectData('preset', fromPattern(image(), q, p)); } catch (err) { g.error?.(err, 'Pattern'); } finally { mine = false; } known = g.objectData.preset; head(); },
      lengthTicks: true, lengths: () => Array.from({ length: 64 }, (_, i) => [(i + 1) * T, `${i + 1} step${i ? 's' : ''}`]), grids: [[T, '1 step']], limits: { length: 64 * T, maxEvents: EVENTS, maxGate: 64 * T },
    },
    kits: () => ({ key: 'pads', label: 'Pads', map: Array.from({ length: PADS }, (_, p) => ({ note: NOTE + p, label: `Pad ${padLabel(image(), p)}`, sound: '' })) }),
    transport: { tempo: { min: 40, max: 250 }, clock: 'send', clockNote: 'The Razzmatazz follows it when it is set to take MIDI clock.', unitNote: 'Start and Stop play the preset loaded on the Razzmatazz, not the edits here.' },
    preview: { label: 'Editor plays', note: 'Plays this pattern with the pads loaded on the Razzmatazz', channel: (part) => part.channel ?? null },
    record: { live: true, trRec: true, tracker: true },
  } });
  function head() {
    const d = image(); clear(top);
    top.append(h('h2', 'Patterns'), h('select', { 'aria-label': 'Pattern', onchange: (e) => { st.seq = Number(e.target.value); render(); } }, ...Array.from({ length: F.PATTERNS }, (_, i) => { const n = F.events(d, i).filter((e) => !e.raw).length; return h('option', { value: String(i), selected: i === st.seq }, `S${i + 1}${n ? ` (${n} notes)` : ''}`); })),
      shortNote('Patterns are part of the preset: Save to card on the Preset page writes them. Step length, MIDI out and AUTO of a pattern are on its Pattern setup tab.'));
  }
  function render() {
    head(); view?.destroy?.(); clear(pane); const own = st.views.get(st.seq) ?? {}; st.views.set(st.seq, own); if (own.pattern) { own.pattern.pattern = null; own.pattern.kits = {}; }
    g.grooveState = own; view = grooveView(pane, g, groove(st.seq)); known = g.objectData.preset;
  }
  const off = g.on('object', (key) => { if (key === 'preset' && !mine && g.objectData.preset !== known) render(); }); render();
  return { destroy() { off?.(); view?.destroy?.(); g.grooveState = before; } };
}

// ---------------------------------------------------------------- the shared model: a rhythm set of the 8 pads
const waveName = (path) => path.replace(/^.*[\\/]/, '').replace(/\.wav$/i, ''), UNITY = 0.8;
const BY_NAME = [[/open.*(hat|hh)|(hat|hh).*open|\bohh?\b|hh.*op|crash|ride|cym|splash/i, OPEN], [/hat|\bhh\b|\bchh?\b|shak|marac/i, CLOSED], [/snare|snr|\bsd\b|clap|rim|stick/i, SNARE], [/tom|conga|bongo|timb/i, TOM], [/kick|kik|\bbd\b|bass ?dr/i, KICK]];
export function toCommon(d) {
  const notes = Array.from({ length: PADS }, (_, p) => {
    const g = (k, n) => F.get(d, F.slot(k, p), n), file = F.fileOf(d, F.slot('wave', p)), semi = g('wave', 'pitchsemi');
    return { note: NOTE + p, label: `Pad ${p + 1}`, name: file && modelOf(d, p) >= SAMPLE ? waveName(file) : F.synthName(d, p), ...(file ? { sound: file } : {}), level: g('pad', 'Mute') ? 0 : Math.min(1, UNITY * 10 ** (g('pad', 'gaindb') / 20000)), pan: g('pad', 'panpos') / 1000, coarse: semi, fine: Math.round(g('wave', 'pitchfine') / 10), muteGroup: g('drum', 'chokegrp') };
  });
  const f = F.writePreset(d); return { model: COMMON_MODEL, kind: 'rhythm', name: F.presetName(d), notes, extra: { family: ID, model: ID, preset: toBase64(f), match: hashBytes(f) } };
}
export function fromCommon(c, _base) {
  const r = emptyReport(), name = String(c?.name ?? 'New Preset');
  if (c?.extra?.family === ID && c.extra.preset) { r.mapped.push('the whole preset (the WAV files stay on their card)'); return { data: F.readPreset(fromBase64(c.extra.preset), name), report: r }; }
  const d = F.newPreset(name), notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number'), places = new Map(), rest = [], waves = P.waveList(), files = waves.map(waveName);
  for (const x of notes) { const p = x.note - NOTE; if (p >= 0 && p < PADS && !places.has(p)) places.set(p, x); else rest.push(x); }
  for (let p = 0; p < PADS && rest.length; p++) if (!places.has(p)) places.set(p, rest.shift());
  let byFile = 0, byModel = 0; const lost = [];
  for (const [p, x] of places) {
    const t = String(x.name || x.sound || x.label || ''), i = files.findIndex((f) => f.toLowerCase() === waveName(t).toLowerCase()), s = (k) => F.slot(k, p), kind = BY_NAME.find(([re]) => re.test(t)), near = i >= 0 ? i : kind ? -1 : nearestName(t, files);
    if (near >= 0) { chooseModel(d, p, SAMPLE); P.choose(d, s('wave'), waves[near]); byFile++; } else if (kind) { chooseModel(d, p, kind[1]); byModel++; } else { chooseModel(d, p, SAMPLE); lost.push(t || `note ${x.note}`); }
    if (t) F.setSynthName(d, p, [...t.normalize('NFKD')].filter((ch) => ch >= ' ' && ch <= '~').join('').slice(0, NAME_LONG));
    if (typeof x.level === 'number') F.put(d, s('pad'), 'gaindb', clamp(20000 * Math.log10(Math.max(x.level, 1e-6) / UNITY), -96000, 12000));
    if (typeof x.pan === 'number') F.put(d, s('pad'), 'panpos', clamp(x.pan * 1000, -1000, 1000));
    if (near >= 0) { F.put(d, s('wave'), 'pitchsemi', clamp(x.coarse || 0, -24, 24)); F.put(d, s('wave'), 'pitchfine', clamp((x.fine || 0) * 10, -1000, 1000)); }
    const m = x.muteGroup || 0; if (m > 4) r.dropped.push(`mute group ${m} (a preset has 4)`); else F.put(d, s('drum'), 'chokegrp', m);
  }
  if (byFile) r.mapped.push(`${byFile} sound(s) as WAV files of the open card`); if (byModel) r.approximated.push(`${byModel} drum(s) as the drum model of their kind`);
  if (lost.length) r.dropped.push(`${lost.length} drum(s) with no model or WAV file like them${waves.length ? '' : ': open the card first (Card page)'}`);
  if (places.size) r.mapped.push('level, pan and mute group of each pad'); if (rest.length) r.dropped.push(`note(s) ${rest.map((x) => x.note).join(', ')}: a preset has 8 pads`);
  return { data: d, report: tidy(r) };
}

// ---------------------------------------------------------------- demo mode: a card of the editor's own
const WAVES = [['Demo\\Clap.wav', 11000], ['Demo\\Loop 120.wav', 88200], ['Demo\\Shaker.wav', 6000]].map(([path, frames]) => ({ path, frames }));
export function demoPreset(name = 'Demo kit', k = 0) {
  P.setWaves(WAVES); let d = F.newPreset(name); const put = (key, p, n, v) => F.put(d, F.slot(key, p), n, v);
  [KICK, SNARE, CLOSED, OPEN, TOM, SAMPLE, CLIP, SLICER].forEach((m, p) => chooseModel(d, p, m)); P.choose(d, F.slot('wave', 5), WAVES[0].path); P.choose(d, F.slot('wave', 6), WAVES[1].path); P.choose(d, F.slot('wave', 7), WAVES[1].path); F.setSynthName(d, 5, 'Clap');
  put('drum', 2, 'chokegrp', 1); put('drum', 3, 'chokegrp', 1); put('dfx', 5, 'fx2send', 300); put('model', 0, 'macbendamt', 400); put('pad', 0, 'globtempo', 118 + 7 * k);
  F.writeMod(d, F.slot('dfx', 0), 0, { src: 'seq', dest: 'vfxdist', slot: 0, amount: 500 }); F.writeMod(d, F.slot('filt1', 2), 0, { src: 'velocity', dest: 'cutoff', slot: 0, amount: -300 });
  F.writeMap(d, 0, { msg: 'cc', chan: 0, ctrl: 74, slot: F.slot('filt1', 2).i, name: 'cutoff' });
  for (let i = 0; i < 16; i++) F.setBar(d, 0, i, (i % 8) * 125);
  const at = (l, pad, vel = 100) => l.map((s) => ({ at: s, pad, note: 0, len: 1, vel })); d = F.withEvents(d, 0, [...at([0, 6, 10], 0), ...at([4, 12], 1), ...at([0, 2, 4, 6, 8, 10, 12], 2, 70), ...at([14], 3, 80), ...at([12], 5, 60)]);
  return F.withEvents(d, 1, [...at([0, 4, 8, 12], 0), ...at([2, 6, 10, 14], 3)]);
}

export const NAME_LONG = 31;
const def = nanoDef({
  F, P, id: ID, unit: 'Razzmatazz', ext: '.nnr', settings: 'nanobox-razzmatazz.xml', demo: () => ({ presets: ['Demo kit', 'Demo kit 2', 'Demo song'].map(demoPreset), waves: WAVES }),
  coverage: 'Presets (.nnr files on the Razzmatazz\'s SD card): 8 pads with every setting of their drum model, oscillators, sample, filters, envelopes, LFO, voice effects and modulations, 16 patterns with automation, the three effects and the MIDI map; and its settings file. The Razzmatazz sends and takes no presets over MIDI. Live over MIDI: playing pads, mapped controllers, clock, choosing presets. Not included: recording and WAV files.',
  preset: {
    params: PARAMS, layout: LAYOUT, kit: kitGrid,
    sections: [['pads', 'Pads'], ['pad', 'Pad'], ['osc', 'Oscillators'], ['filt', 'Filters, FX'], ['env', 'Envelopes, LFO'], ['mods', 'Modulations'], ['patterns', 'Pattern setup'], ['fx', 'Effects'], ['main', 'Preset Config'], ['map', 'MIDI map']].map(([key, label]) => ({ key, label })),
    groupInfo: {
      AUTO: { note: 'Each step moves the settings that have a modulation with the source AUTO while the pattern plays, from -100% to 100% of its amount.', steps: { lanes: { '': 'Step' }, zero: { '': 0 }, end: (d) => F.getSeq(d, P.patternOf(d), 'notestepcount') } },
    },
    category: () => 'drums', patchKinds: ['rhythm'], toCommon, fromCommon,
  },
  names: [{ label: 'Pad name', section: 'pad', card: 'Name of the pad shown', length: 16, help: 'Up to 16 letters, digits and signs; the screen of the unit has room for about 8', get: (d) => F.synthName(d, P.padOf(d)), set: (d, t) => { F.setSynthName(d, P.padOf(d), t); return d; } }],
  pages: [{ key: `${ID}-patterns`, label: 'Patterns', icon: '▦', view: patternsView }],
  live: ({ d, h: H, send, slider, ch }) => {
    const hit = (n) => { send([0x90 | ch, n, 100]); setTimeout(() => send([0x80 | ch, n, 0]), 150); }, maps = F.maps(d).filter((x) => x.msg === 'cc');
    const name = (x) => { const s = F.slots[x.slot]; return `${s.synth < PADS ? `Pad ${padLabel(d, s.synth)}, ` : ''}${NAMES[s.key] ?? ''} ${P.destName(d, s, x.name)}`; };
    return [
      H('div.card.wide', H('h3', 'Pads'), H('div', { style: 'display: grid; grid-template-columns: repeat(4, minmax(6em, 1fr)); gap: 0.4em; max-width: 44em' }, Array.from({ length: PADS }, (_, p) => H('button.btn.small', { title: `Note ${NOTE + p}`, onclick: () => hit(NOTE + p) }, padLabel(d, p))))),
      H('div.card.wide', H('h3', 'Pattern'), H('div.row', H('button.btn.small', { title: 'MIDI Start', onclick: () => send([0xfa]) }, 'Play'), H('button.btn.small', { title: 'MIDI Stop', onclick: () => send([0xfc]) }, 'Stop'))),
      H('div.card.wide', H('h3', 'Controllers of the MIDI map'), maps.length ? H('table.list', H('tbody', maps.map((x) => slider(`${x.chan}/${x.ctrl}`, `CC ${x.ctrl}, Ch ${x.chan + 1}: ${name(x)}`, '', (v) => [0xb0 | x.chan, x.ctrl, v])))) : H('div.empty', 'None. Add a line on the MIDI map tab of the Preset page.')),
    ];
  },
  notes: ['Live, on the channel of MIDI In: notes 36 to 43 play the pads; bend and modulation wheel reach all of them.', 'The MIDI map of a preset assigns controllers and notes to settings.'],
});
export default def;
export const _test = { F, P, def, params: PARAMS, kitGrid, chooseModel };
