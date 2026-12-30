// Sonic Potions LXR (firmware 0.37): kits of six voices, edited live; patterns, performances, settings and samples as files of its
// card. The unit sends notes, clock and pattern numbers, never a value. What it shares with the LXR-02 is in lxr-kit.js and
// lxr-translate.js. Checked with the unit's own programs (tests/sonic-potions-lxr-emu.test.js); evidence: docs/devices/sonic-potions-lxr.md.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as D from './sonic-potions-lxr-data.js';
import * as F from './sonic-potions-lxr-files.js';
import { toCommon, fromCommon } from './sonic-potions-lxr-translate.js';
import { groove as grooveOf, stateOf, image } from './sonic-potions-lxr-groove.js';
import { samples } from './sonic-potions-lxr-samples.js';

const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const KITS = 128, base = (file) => file.replace(/^.*[\\/]/, '');

/** Demo mode and the tests: takes what the unit takes; it answers a new pattern with its number, as the unit does. */
export function simulate(o = {}) {
  const kits = range(12).map((n) => { const d = D.initKit(); d[D.at(8)] = 30 + n; return D.putName(d, `Demo ${n}`); });
  const s = { channel: o.channel ?? 0, kits, edit: Uint8Array.from(kits[0]), kit: 0, pattern: 0, nrpn: {}, notes: [] };
  return {
    state: s,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (b[0] >= 0xf0 || (b[0] & 15) !== s.channel) return [];
      if (kind === 0x90 && b[2]) s.notes.push(b[1]);
      else if (kind === 0xc0) { s.pattern = b[1] & 7; return [[0xc0 | s.channel, s.pattern]]; }
      else if (kind === 0xb0 && b[1] === 0) { if (kits[b[2]]) { s.kit = b[2]; s.edit = Uint8Array.from(kits[b[2]]); } }
      else if (kind === 0xb0) D.take(s.edit, s.nrpn, b[1], b[2]);
      return [];
    },
  };
}

/** Names a message of ours for the console. */
function describe(raw) {
  if ((raw?.[0] & 0xf0) !== 0xb0) return null;
  if (raw[1] === 0) return `LXR load kit ${raw[2]}`;
  const p = raw[1] === 6 || raw[1] === 98 || raw[1] === 99 ? null : D.BY_P.get(raw[1] - 1);
  if (!p) return null;
  const v = p.options?.find(([x]) => x === raw[2])?.[1] ?? p.format?.(raw[2]) ?? raw[2];
  return `LXR ${p.part == null ? '' : `${D.VOICES[p.part]} `}${p.group} ${p.label} ${v}`;
}

// ---------------------------------------------------------------- files of the card, apart for the tests
const files = { pick: async (accept) => { const [f] = await pickFiles(accept, false) ?? []; return f ? { name: f.name, bytes: f.bytes ?? new Uint8Array(await f.arrayBuffer()) } : null; }, save: (bytes, name) => downloadBlob(bytes, name, 'application/octet-stream') };
const dataOf = (g, key, init) => (g.objectData?.[key] ? g.objectData[key] : init());
const globalsOf = (g) => dataOf(g, 'globals', F.initGlobals);
const setPending = (g) => { const st = stateOf(g), d = g.objectData?.set; return !!d && d.length === st.saved.length && d.some((x, i) => x !== st.saved[i]); };
/** A file of any kind: each page takes its part. */
async function open(api, accept) {
  const f = await files.pick(accept);
  if (!f) return null;
  const g = api.g, x = F.readFile(f.name, f.bytes), st = stateOf(g);
  if (!x) { api.toast('Not a file of the LXR', 'error'); return null; }
  if (x.set && setPending(g) && !(await api.confirm('Open file', 'The changes to the pattern set are not saved. The file replaces them.', 'Open'))) return null;
  const n = F.numberIn(f.name); if (n != null) st.number = n;
  const took = [];
  if (x.kit) { g.setObjectData('kit', x.kit, { edit: true, key: 'file' }); took.push('kit'); }
  if (x.set) { st.saved = Uint8Array.from(x.set); st.opened = base(f.name); g.setObjectData('set', x.set, { edit: true, key: 'file' }); took.push('patterns'); }
  if (x.globals || x.bpm != null) {
    const d = x.globals ?? Uint8Array.from(globalsOf(g));
    if (x.bpm != null) { d[F.globalAt('bpm')] = x.bpm; if (x.reset != null) d[F.globalAt('reset')] = x.reset; }
    if (d[0]) st.tempo = d[0];
    g.setObjectData('globals', d, { edit: true, key: 'file' }); took.push(x.globals ? 'settings' : 'tempo');
  }
  if (x.set) g.emit?.('groove-batch', { reload: true });
  api.toast(`${base(f.name)} opened: ${took.join(', ')}. Nothing was sent.`, 'good', 4000);
  return x;
}
const numbers = range(KITS).map((n) => ({ value: String(n), label: String(n).padStart(3, '0') }));
const WHOLE = [['pat', 'Pattern set (.pat)'], ['prf', 'Performance (.prf): kit, patterns, tempo'], ['all', 'All (.all): kit, patterns, settings']];
async function saveSet(api) {
  const g = api.g, st = stateOf(g), a = await api.form('Save file', [
    { key: 'kind', label: 'File', type: 'select', value: st.kind ?? 'pat', options: WHOLE.map(([value, label]) => ({ value, label })) },
    { key: 'n', label: 'Number', type: 'select', value: String(st.number), options: numbers },
  ], 'Save');
  if (!a) return null;
  const d = image(g); st.kind = a.kind; st.number = Number(a.n);
  const bytes = a.kind === 'pat' ? Uint8Array.from(d) : F.writeWhole(a.kind, { name: F.nameOf(d), kit: dataOf(g, 'kit', D.initKit), set: d, globals: globalsOf(g) });
  const name = F.cardName(st.number, a.kind);
  files.save(bytes, name); st.saved = Uint8Array.from(d); st.opened = name;
  g.emit?.('groove-batch', { reload: true });
  api.toast(`Copy ${name} to the main folder of the card, then load it on the LXR.`, 'good', 6000);
  return [];
}
const openAction = (accept, title) => ({ label: 'Open file', sends: false, title, run: async (api) => { await open(api, accept); } });

// ---------------------------------------------------------------- the pages
const kit = {
  key: 'kit', page: 'Kit', icon: '◆', label: 'Kit', size: D.SIZE, cols: 3, init: D.initKit, params: D.PARAMS, sections: D.SECTIONS, maxTabs: D.SECTIONS.length,
  layout: [...D.GROUPS, 'All voices'].map((group) => ({ group })),
  groupInfo: {
    Envelope: { envelope: (ps) => { const id = (l) => ps.find((p) => p.label === l)?.key; return id('Decay') ? { keys: { attack: id('Attack'), decay: id('Decay') } } : false; } },
    Modulation: { envelope: false },
  },
  name: D.nameOf,
  nameField: { length: D.NAME, chars: D.CHARS, get: D.nameOf, set: D.putName, help: 'Eight characters. Names go with kit files, not over MIDI.' },
  note: 'Changes are heard at once. The unit cannot send its kit: press Send first, or open a kit file from its card. Stop recording on the unit first: it records these changes as automation.',
  sendParam: (p, _v, d, ctx) => D.messagesFor(chan(ctx), p, d),
  sendAll: { label: 'Send to the unit', title: 'Send the whole kit (heard at once, not stored)', memory: false, build: (d, ctx) => D.everything(chan(ctx), d) },
  actions: [
    openAction('.snd,.SND,.prf,.PRF,.all,.ALL', 'Open a kit (.snd) from the unit\'s card. A performance or an All file brings its patterns too (not sent until you press Send)'),
    { label: 'Save kit file', sends: false, title: 'Save this kit as a file for the main folder of the unit\'s card', run: async (api) => {
      const st = stateOf(api.g), a = await api.form('Save kit file', [{ key: 'n', label: 'Kit', type: 'select', value: String(st.number), options: numbers }], 'Save');
      if (!a) return;
      st.number = Number(a.n);
      files.save(Uint8Array.from(api.data), F.cardName(st.number, 'snd'));
    } },
    { label: 'Init', sends: false, title: 'Start from a plain kit (not sent until you change something or press Send)', run: (api) => api.setData(D.initKit()) },
  ],
  multi: {
    tab: 'mixer', label: 'Voices', count: 6, section: (i) => `v${i + 1}`, partLabel: (i) => D.VOICES[i],
    columns: ['Volume', 'Pan', 'Sample Rate', 'Overdrive', 'Output', 'MIDI Note'].map((l, i) => ({ label: l, params: [l], ...(i < 2 ? { role: ['level', 'pan'][i] } : {}) })),
    note: 'Each voice plays on a channel of its own: ch, the seventh item of its MIX page. Closed and open hat are two.',
  },
  slots: {
    label: 'Kits', banks: [[0, 'Kits (0-127)']], count: () => KITS, slotLabel: (_b, i) => String(i),
    recall: (_b, i, ctx) => [0xb0 | chan(ctx), 0, i], recallNeeds: 'cc',
    note: 'Play loads the unit\'s kit from its card and drops its unsaved changes. This page keeps what it shows: the unit cannot send the kit. To store a kit, use Save on the unit.',
  },
  generator: true, category: () => 'drums', toCommon, fromCommon,
};

const patterns = {
  key: 'pattern', page: 'Play', icon: '♫', label: 'Pattern', size: 1, mainlib: false, cols: 2, init: () => new Uint8Array(1), name: (d) => `Pattern ${d[0] + 1}`,
  params: [{ key: 'pattern', label: 'Pattern', group: 'Pattern', offset: 0, size: 1, options: range(F.PATTERNS).map((n) => [n, `Pattern ${n + 1}`]), control: 'list', send: (v, ctx) => [0xc0 | chan(ctx), v] }],
  note: 'Chooses the pattern the unit plays next, and follows the unit when it changes. Play and Stop work only with bpm at 0 in the unit\'s global settings: it then runs with an outside clock.',
  sendAll: { label: 'Send', title: 'Select this pattern', needs: 'pc', memory: false, build: (d, ctx) => [0xc0 | chan(ctx), d[0]] },
  receive: (raw, d, ctx) => (raw.length === 2 && (raw[0] & 0xf0) === 0xc0 && (ctx?.channel == null || (raw[0] & 15) === chan(ctx)) && raw[1] < F.PATTERNS && raw[1] !== d[0] ? Uint8Array.of(raw[1]) : null),
  actions: [
    { label: 'Play', title: 'Start the sequencer (MIDI Start)', run: (api) => api.send([0xfa]) },
    { label: 'Stop', title: 'Stop the sequencer', run: (api) => api.send([0xfc]) },
  ],
};

const NEXT = [...range(F.PATTERNS).map((p) => [p, `Pattern ${p + 1}`]), ...range(7).map((i) => [8 + i, `Any of 1-${i + 2}`])];
const LENGTH = [[0, '16'], ...range(15).map((i) => [i + 1, String(i + 1)])];
const setParams = [
  { key: 'shuffle', label: 'Shuffle', group: 'All patterns', section: 'all', offset: F.SHUFFLE, size: 1, min: 0, max: 127, help: 'Off-beat steps come later. One value for all patterns' },
  ...range(F.PATTERNS).flatMap((p) => [
    { key: `next${p + 1}`, label: 'Next', group: 'Order', section: `p${p + 1}`, offset: F.nextAt(p), size: 1, options: NEXT, control: 'list', help: 'The pattern that follows' },
    { key: `repeat${p + 1}`, label: 'Repeat', group: 'Order', section: `p${p + 1}`, offset: F.repeatAt(p), size: 1, min: 0, max: 127, help: 'How many more times it plays before the next one. 0: once' },
    ...D.TRACKS.map((name, t) => ({ key: `len${p + 1}_${t + 1}`, label: name, group: 'Track lengths', section: `p${p + 1}`, offset: F.lengthAt(p, t), size: 1, options: LENGTH, control: 'list', help: 'Steps before this track starts again' })),
  ]),
];
const set = {
  key: 'set', page: 'Pattern set', icon: '▦', label: 'Pattern set', size: F.SET_SIZE, cols: 3, notLive: true, mainlib: false, init: () => F.initSet(), params: setParams,
  sections: [{ key: 'table', label: 'Patterns' }, ...range(F.PATTERNS).map((p) => ({ key: `p${p + 1}`, label: `Pattern ${p + 1}` })), { key: 'all', label: 'All patterns' }], maxTabs: 10,
  layout: [{ group: 'Order' }, { group: 'Track lengths' }, { group: 'All patterns' }],
  multi: { tab: 'table', page: false, label: 'Patterns', count: F.PATTERNS, section: (i) => `p${i + 1}`, partLabel: (i) => `Pattern ${i + 1}`, columns: ['Next', 'Repeat', ...D.TRACKS].map((l) => ({ label: l, params: [l] })) },
  name: F.nameOf, nameField: { length: D.NAME, chars: D.CHARS, get: F.nameOf, set: F.putName, help: 'Eight characters, for the pattern set, the performance or the All file' },
  note: 'The eight patterns of the LXR, as a file of its card: nothing here goes over MIDI. The steps are on the Pattern page.',
  generator: false,
  actions: [
    openAction('.pat,.PAT,.prf,.PRF,.all,.ALL', 'Open a pattern set (.pat), a performance (.prf) or an All file (.all) from the unit\'s card'),
    { label: 'Save file', sends: false, title: 'Save for the main folder of the unit\'s card: the pattern set, a performance with the kit, or everything', run: async (api) => { await saveSet(api); } },
    { label: 'Copy pattern', sends: false, title: 'Copy one pattern of this set over another', run: async (api) => {
      const options = range(F.PATTERNS).map((p) => ({ value: String(p), label: `Pattern ${p + 1}` }));
      const a = await api.form('Copy pattern', [{ key: 'from', label: 'From', type: 'select', value: '0', options }, { key: 'to', label: 'To', type: 'select', value: '1', options }], 'Copy');
      if (!a || a.from === a.to) return;
      api.setData(F.putPattern(api.data, Number(a.to), api.data, Number(a.from)));
    } },
    { label: 'Init', sends: false, title: 'Eight empty patterns', run: (api) => api.setData(F.initSet()) },
  ],
};

const ONOFF = { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, pick = (list) => ({ options: list.map((l, i) => [i, l]), control: 'list' });
const FILTER = pick(['Nothing', 'Notes', 'Clock', 'Notes, clock', 'Controllers', 'Notes, controllers', 'Clock, controllers', 'Notes, clock, controllers', 'Program', 'Notes, program', 'Clock, program', 'Notes, clock, program', 'Controllers, program', 'Notes, controllers, program', 'Clock, controllers, program', 'All']);
const PPQ = pick(['1', '4', '8', '16', '32']), CHANNEL = { options: range(16).map((n) => [n + 1, String(n + 1)]), control: 'list' };
const setting = (key, label, group, more) => ({ key, label, group, offset: F.globalAt(key), size: 1, ...more });
const globals = {
  key: 'globals', page: 'Settings', icon: '⚙', label: 'Settings', size: F.GLOBAL_SIZE, cols: 3, notLive: true, mainlib: false, init: F.initGlobals, name: () => '', generator: false,
  params: [
    setting('global', 'Global Channel', 'MIDI channels', { ...CHANNEL, help: 'Kit changes, kit and pattern numbers. Notes on it play the voice selected on the unit. ch on the unit' }),
    ...D.TRACKS.map((name, t) => setting(`ch${t + 1}`, name, 'MIDI channels', { ...CHANNEL, help: 'The channel this voice plays and sends on' })),
    setting('rx', 'Receive', 'MIDI', { ...FILTER, help: 'What the unit takes. rxf on the unit' }), setting('tx', 'Send', 'MIDI', { ...FILTER, help: 'What the unit sends. txf on the unit' }),
    setting('route', 'Pass On', 'MIDI', { ...pick(['Off', 'USB to MIDI', 'MIDI to MIDI', 'USB and MIDI to MIDI', 'MIDI to USB', 'MIDI to MIDI and USB']), help: 'mrt on the unit' }),
    setting('bpm', 'Tempo', 'Sequencer', { min: 0, max: 255, format: (v) => (v ? `${v} BPM` : 'External'), help: '0: the unit follows an outside clock. bpm on the unit' }),
    setting('quant', 'Quantize Recording', 'Sequencer', { ...pick(['Off', '1/8', '1/16', '1/32', '1/64']), help: 'qnt on the unit' }),
    setting('reset', 'Pattern Change Restarts Count', 'Sequencer', { ...ONOFF, help: 'A new pattern starts the count of repeats again. pcr on the unit' }),
    setting('cin', 'Clock In', 'Trigger board', { ...PPQ, help: 'Pulses a quarter note. cki on the unit' }), setting('co1', 'Clock Out 1', 'Trigger board', { ...PPQ, help: 'Pulses a quarter note. co1 on the unit' }),
    setting('co2', 'Clock Out 2', 'Trigger board', { ...PPQ, help: 'Pulses a quarter note. co2 on the unit' }), setting('gate', 'Gate Mode', 'Trigger board', { ...ONOFF, help: 'Trigger outputs stay on as long as the sound' }),
    setting('fetch', 'Fetch', 'Panel', { ...ONOFF, help: 'A knob waits until it passes the stored value. fch on the unit' }), setting('follow', 'Follow', 'Panel', { ...ONOFF, help: 'The panel shows the pattern that plays. flw on the unit' }),
    setting('ssv', 'Screen Saver', 'Panel', { ...ONOFF, help: 'ssv on the unit' }),
  ],
  layout: ['MIDI channels', 'MIDI', 'Sequencer', 'Trigger board', 'Panel'].map((group) => ({ group })),
  note: 'The global settings as the file glo.cfg of the card. Nothing here goes over MIDI. The unit reads the file when it is switched on.',
  actions: [
    openAction('.cfg,.CFG,.all,.ALL', 'Open glo.cfg from the unit\'s card'),
    { label: 'Save file', sends: false, title: 'Save glo.cfg for the main folder of the unit\'s card', run: (api) => files.save(Uint8Array.from(api.data), 'glo.cfg') },
    { label: 'Init', sends: false, title: 'Plain settings: all on channel 1, everything received', run: (api) => api.setData(F.initGlobals()) },
  ],
};

const item = (file, object, data, name, i) => ({ key: `${object}${i}`, label: base(file), name, object, data, msgs: object === 'kit' ? D.everything(0, data) : [] });
export default {
  simulate,
  credits: { text: 'Julian Schmidt of Sonic Potions published the source of the LXR. We used it for reference and checking only; no code was copied. Thank you.', link: 'LXR', href: 'https://github.com/SonicPotions/LXR' },
  coverage: 'Edits every kit setting of the LXR live (firmware 0.37). Opens, edits and saves its card files: kits, pattern sets with every step, performances, All files, settings. Prepares user samples. The unit sends no values: nothing can be read over MIDI. Not covered: mute, roll, morph and the pattern generator of the panel. Checked with its own programs in emulators, not on hardware.',
  deviceId: false, identity: false, panic: false, controllers: false,
  minGap: 3, // (at the pace of a full MIDI cable the panel loses some: tests/sonic-potions-lxr-emu.test.js)
  link: ({ output = '' } = {}) => ({ key: /lxr|sonic/i.test(output) ? 'usb' : 'din', label: /lxr|sonic/i.test(output) ? 'USB' : 'MIDI IN', can: ['cc', 'pc', 'notes'], note: 'The unit sends notes, clock and pattern numbers only: no setting can be read. DIN and USB take the same messages.' }),
  linkNeeds: { reply: 'an answer, which the LXR never gives', sysex: 'system exclusive, which the LXR does not take' },
  ports: { input: /lxr|sonic/i, output: /lxr|sonic/i },
  unitSetup: [
    { name: 'MIDI channel', value: 'the channel on this page', where: 'hold SHIFT and press LOAD/SAVE, item ch', need: 'everything here.', required: true, more: 'The global channel. Notes on it play the voice selected on the unit.' },
    { name: 'MIDI receive filter', value: 'all', where: 'hold SHIFT and press LOAD/SAVE, item rxf', need: 'live edits and pattern choice.', required: true, more: 'N: notes, R: start, stop and clock, C: controllers, P: program change.' },
    { name: 'MIDI send filter', value: 'all, or one with P', where: 'hold SHIFT and press LOAD/SAVE, item txf', need: 'the Play page to follow the unit\'s pattern.' },
  ],
  recognise: () => false,
  describe,
  readFile: (name, bytes) => {
    if (F.extension(name) === 'snd' && !D.isKitFile(name, bytes)) return null;
    const x = F.readFile(name, bytes);
    return x ? [x.kit && item(name, 'kit', x.kit, D.kitText(x.kit), 0), x.set && item(name, 'set', x.set, F.nameOf(x.set) || 'Patterns', 0), x.globals && item(name, 'globals', x.globals, 'Settings', 0)].filter(Boolean) : null;
  },
  objects: [kit, set, patterns, globals],
  groove: grooveOf({ open: async (api) => { if (!(await open(api, '.pat,.PAT,.prf,.PRF,.all,.ALL'))) throw Object.assign(new Error('Stopped.'), { cancelled: true, quiet: true }); }, save: saveSet }),
  pages: [samples],
};
export const _test = { kit, set, patterns, globals, files, open, saveSet };
