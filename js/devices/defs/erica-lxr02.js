// Erica Synths LXR-02 (OS 1.6.1): kits of six voices, edited live. The unit only listens: it sends notes and clock, never a
// value, so nothing can be read over MIDI; kits come and go as files of its card. All from the unit's own program, checked
// by running it (tests/erica-lxr02-emu.test.js); evidence and hand-over: docs/devices/erica-lxr02.md.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as D from './erica-lxr02-data.js';
import { toCommon, fromCommon } from './erica-lxr02-translate.js';

const chan = (ctx) => (ctx?.channel ?? 0) & 15;
const range = (n) => Array.from({ length: n }, (_, i) => i);
const KITS = 64, PATTERNS = 64;
const st = { file: 0 }; // the number the next kit file gets
const kitItem = (file, d, i = 0) => ({ key: String(i), label: file.replace(/^.*[\\/]/, ''), name: D.nameOf(d) || 'Kit', object: 'kit', data: d, msgs: D.everything(0, d) });

/** Demo mode and the tests: takes what the unit takes, answers nothing. */
export function simulate(o = {}) {
  const kits = range(KITS).map((n) => { const d = D.initKit(); d[D.at(8)] = 30 + (n % 12); return D.putName(d, `Demo ${n}`); });
  const s = { channel: o.channel ?? 0, kits, edit: Uint8Array.from(kits[0]), kit: 0, pattern: 0, nrpn: {}, notes: [] };
  return {
    state: s,
    handle(b) {
      const kind = b[0] & 0xf0;
      if (b[0] >= 0xf0 || (b[0] & 15) !== s.channel) return [];
      if (kind === 0x90 && b[2]) s.notes.push(b[1]);
      else if (kind === 0xc0 && b[1] < PATTERNS) s.pattern = b[1];
      else if (kind === 0xb0 && b[1] === 0) { if (b[2] < KITS) { s.kit = b[2]; s.edit = Uint8Array.from(kits[b[2]]); } }
      else if (kind === 0xb0) D.take(s.edit, s.nrpn, b[1], b[2]);
      return []; // the unit never answers
    },
  };
}

/** Names a message of ours: "LXR-02 Drum 1 Coarse", for the console. */
function describe(raw) {
  if ((raw?.[0] & 0xf0) !== 0xb0) return null;
  if (raw[1] === 0) return raw[2] < KITS ? `LXR-02 load kit ${raw[2]}` : null;
  const p = raw[1] === 6 || raw[1] === 98 || raw[1] === 99 ? null : D.BY_P.get(raw[1] - 1);
  if (!p) return null;
  const v = p.options?.find(([x]) => x === raw[2])?.[1] ?? p.format?.(raw[2]) ?? raw[2];
  return `LXR-02 ${p.part == null ? '' : `${D.VOICES[p.part]} `}${p.group} ${p.label} ${v}`;
}

const kit = {
  key: 'kit', page: 'Kit', icon: '◆', label: 'Kit', size: D.SIZE, cols: 3, init: D.initKit, params: D.PARAMS, sections: D.SECTIONS, maxTabs: D.SECTIONS.length,
  layout: [...D.GROUPS, 'FX', 'All voices'].map((group) => ({ group })),
  groupInfo: {
    Envelope: { envelope: (ps) => { const id = (l) => ps.find((p) => p.label === l)?.key; return id('Decay') ? { keys: { attack: id('Attack'), decay: id('Decay') } } : false; } },
    Modulation: { envelope: false },
    FX: { envelope: false },
  },
  name: D.nameOf,
  nameField: { length: D.NAME, chars: D.CHARS, get: D.nameOf, set: D.putName, help: 'Eight characters of the unit\'s name page. Names go with kit files, not over MIDI.' },
  note: 'Changes are heard at once. The unit cannot send its kit: press Send first, or open a kit file from its card.',
  sendParam: (p, _v, d, ctx) => D.messagesFor(chan(ctx), p, d),
  sendAll: { label: 'Send to the unit', title: 'Send the whole kit (heard at once, not stored)', build: (d, ctx) => D.everything(chan(ctx), d) },
  actions: [
    { label: 'Open kit file', title: 'Open a kit (.snd) from a project folder of the unit\'s card (not sent until you press Send)', run: async (api) => {
      const [f] = await pickFiles('.snd,.SND', false);
      if (!f) return;
      const bytes = f.bytes ?? new Uint8Array(await f.arrayBuffer());
      if (!D.isKitFile(f.name, bytes)) { api.toast('Not a kit file of an LXR-02', 'error'); return; }
      const n = parseInt(f.name, 10); if (n >= 0 && n < KITS) st.file = n;
      api.setData(D.fromFile(bytes));
    } },
    { label: 'Save kit file', title: 'Save this kit as a file for a project folder of the unit\'s card', run: async (api) => {
      const a = await api.form('Save kit file', [{ key: 'n', label: 'Kit', type: 'select', value: String(st.file), options: range(KITS).map((n) => ({ value: String(n), label: String(n) })) }], 'Save');
      if (!a) return;
      st.file = Number(a.n);
      downloadBlob(Uint8Array.from(api.data), D.fileName(st.file, api.data), 'application/octet-stream');
    } },
    { label: 'Init', title: 'Start from a plain kit (not sent until you change something or press Send)', run: (api) => api.setData(D.initKit()) },
  ],
  multi: {
    tab: 'mixer', label: 'Voices', count: 6, section: (i) => `v${i + 1}`, partLabel: (i) => D.VOICES[i],
    columns: ['Volume', 'Pan', 'Sample Rate', 'Overdrive', 'Output', 'Velocity To Volume'].map((l, i) => ({ label: l, params: [l], ...(i < 2 ? { role: ['level', 'pan'][i] } : {}) })),
    note: 'Each voice also plays on a channel of its own: Voice Channel, the ch item of its MIX page.',
  },
  slots: {
    label: 'Kits', banks: [[0, 'Kits (0-63)']], count: () => KITS, slotLabel: (_b, i) => String(i),
    recall: (_b, i, ctx) => [0xb0 | chan(ctx), 0, i], recallNeeds: 'cc',
    note: 'Play loads the unit\'s kit and drops its unsaved changes. This page keeps what it shows: the unit cannot send the kit. To store a kit: SAVE + KIT on the unit, then save the project.',
  },
  generator: true, category: () => 'drums', toCommon, fromCommon,
};

const patterns = {
  key: 'pattern', page: 'Patterns', icon: '♫', label: 'Pattern', size: 1, mainlib: false, cols: 2, init: () => new Uint8Array(1), name: (d) => `Pattern ${d[0] + 1}`,
  params: [{ key: 'pattern', label: 'Pattern', group: 'Pattern', offset: 0, size: 1, options: range(PATTERNS).map((n) => [n, `Pattern ${n + 1}`]), control: 'list', send: (v, ctx) => [0xc0 | chan(ctx), v] }],
  note: 'Chooses the pattern that plays next. Patterns themselves cannot be edited over MIDI.',
  sendAll: { label: 'Send', title: 'Choose this pattern', needs: 'pc', build: (d, ctx) => [0xc0 | chan(ctx), d[0]] },
  actions: [
    { label: 'Play', title: 'Start the sequencer (MIDI Start; tempo and clock are the unit\'s own setting)', run: (api) => api.send([0xfa]) },
    { label: 'Stop', title: 'Stop the sequencer', run: (api) => api.send([0xfc]) },
  ],
};

export default {
  simulate,
  coverage: 'Edits every kit setting of the LXR-02 that MIDI reaches, live, loads its 64 kits, chooses its 64 patterns, and opens and saves the kit files of its card, for OS 1.6.1. Checked against the unit\'s own program in an emulator, not on hardware. The unit sends no values, so nothing can be read over MIDI; steps, songs and global settings cannot be reached.',
  deviceId: false, identity: false, panic: false, controllers: false,
  minGap: 2,
  link: ({ output = '' } = {}) => ({ key: /lxr/i.test(output) ? 'usb' : 'din', label: /lxr/i.test(output) ? 'USB' : 'MIDI IN', can: ['cc', 'pc', 'notes'], note: 'The unit only listens: nothing can be read. DIN and USB take the same messages.' }),
  linkNeeds: { reply: 'an answer, which the LXR-02 never gives', sysex: 'system exclusive, which the LXR-02 does not take' },
  ports: { input: /lxr/i, output: /lxr/i },
  unitSetup: [
    { name: 'MIDI Channel', value: 'the channel on this page', where: 'SHIFT + CONFIG (step 12), item ch', need: 'everything here.', required: true, more: 'The global channel. Notes on it play the voice selected on the unit.' },
    { name: 'MIDI Receive', value: 'C, P and N shown', where: 'SHIFT + CONFIG (step 12), item mrx', need: 'live edits and Play.', required: true, more: 'C: controllers, P: pattern choice, N: notes, R: start, stop and clock. Saved with the project.' },
  ],
  recognise: () => false,
  describe,
  readFile: (name, bytes) => (D.isKitFile(name, bytes) ? [kitItem(name, D.fromFile(bytes))] : null),
  objects: [kit, patterns],
};
export const _test = { kit, patterns, st };
