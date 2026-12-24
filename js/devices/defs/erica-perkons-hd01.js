// Erica Synths Perkons HD-01 (OS 1.3.0): kits of four voices, edited live by controllers, which the unit also sends when its
// knobs move. A whole kit cannot be asked for: kits, and the settings, come and go as files of its card. All from the
// unit's own program, checked by running it (tests/erica-perkons-hd01-emu.test.js); docs/devices/erica-perkons-hd01.md.
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';
import * as D from './erica-perkons-hd01-data.js';
import { toCommon, fromCommon } from './erica-perkons-hd01-translate.js';

const range = (n) => Array.from({ length: n }, (_, i) => i);
const PATTERNS = 64, KITS = 64, STORE = 'midimaster:erica-perkons-hd01:settings';
const st = { file: 0 }; // the number the next kit file gets

/** The unit's settings as last set here, kept in this browser: the unit cannot tell them. */
export function settings() {
  try { const a = JSON.parse(globalThis.localStorage?.getItem(STORE) ?? 'null'); if (a?.length === D.SETUP_SIZE && a.every((n) => Number.isInteger(n) && n >= 0 && n < 128)) return Uint8Array.from(a); } catch { /* none kept */ }
  return D.initSetup();
}
const keep = (d) => { try { globalThis.localStorage?.setItem(STORE, JSON.stringify(Array.from(d))); } catch { /* not kept */ } };
D.unitState.settings = settings;
const setupOf = (ctx) => ctx?.data?.setup ?? settings();
const patternMsg = (n, ctx) => [0xc0 | D.channelOf(setupOf(ctx), 0, ctx), n];

/** Demo mode and the tests: takes what the unit takes, answers nothing. */
export function simulate(o = {}) {
  const s = { channel: o.channel ?? 0, setup: o.setup ?? D.initSetup(), edit: D.initKit(), pattern: 0, notes: [] };
  return {
    state: s,
    handle(b) {
      const ctx = { channel: s.channel }, kind = b[0] & 0xf0, voices = range(4).filter((v) => b[0] < 0xf0 && D.channelOf(s.setup, v, ctx) === (b[0] & 15));
      if (!voices.length) return [];
      if (kind === 0x90 && b[2]) s.notes.push(...voices.filter((v) => D.isMulti(s.setup) || s.setup[0x23 + v] === b[1]));
      else if (kind === 0xc0 && b[1] < PATTERNS) s.pattern = b[1];
      else if (kind === 0xb0 && s.setup[0x1c]) D.take(s.setup, s.edit, b, ctx);
      return [];
    },
  };
}

// ------------------------------------------------------------------ following the unit's knobs
const heard = {};
function follow(g) {
  if (heard.g === g || !g?.transport?.on) return;
  heard.off?.();
  let drawn = null;
  const off = g.transport.on('midi', (raw) => {
    if ((raw?.[0] & 0xf0) !== 0xb0) return;
    const d = g.objectData.kit ?? (g.objectData.kit = D.initKit());
    if (D.take(setupOf(g.ctx), d, raw, g.ctx)) drawn ??= setTimeout(() => { drawn = null; g.emit?.('object', 'kit'); }, 80);
  });
  Object.assign(heard, { g, off: () => { off?.(); clearTimeout(drawn); heard.g = null; } });
}

/** Names a message of ours for the console: "Perkons Voice 1 TUNE 5.0". */
function describe(raw) {
  if ((raw?.[0] & 0xf0) !== 0xb0) return null;
  const s = settings();
  for (const v of range(4)) {
    if (D.isMulti(s) && s[0x1e + v] !== (raw[0] & 15)) continue;
    const i = D.PANEL.find((x) => D.numberOf(s, v, x) === raw[1]);
    if (i != null) return `Perkons ${D.VOICES[v]} ${D.SETTINGS[i][1]} ${i < 8 ? D.amount(raw[2]) : [2, 1, 3][D.stored(i, raw[2])]}`;
  }
  return null;
}

const bytesOf = async (f) => f.bytes ?? new Uint8Array(await f.arrayBuffer());
const FILE_ONLY = 'Kit files only: MIDI does not reach these.';
const kitName = (path) => { const m = /(?:(\d+)[\\/]KITS[\\/])?(\d+)\.kit$/i.exec(path); return m ? `${m[1] ? `Bank ${Number(m[1])} ` : ''}Kit ${Number(m[2])}` : 'Kit'; };

const kit = {
  key: 'kit', page: 'Kit', icon: '◆', label: 'Kit', size: D.SIZE, cols: 3, init: D.initKit, params: D.PARAMS,
  sections: [{ key: 'mixer', label: 'Voices' }, ...D.VOICES.map((label, i) => ({ key: `v${i + 1}`, label })), { key: 'fx', label: 'LFO and BBD' }],
  layout: ['Sound', 'Filter', 'Mix', 'LFO to', 'LFO', 'BBD delay'].map((group) => ({ group })),
  groupInfo: { 'LFO to': { note: FILE_ONLY }, LFO: { note: FILE_ONLY, envelope: false }, 'BBD delay': { note: `${FILE_ONLY} The unit takes them only with "Kits load the BBD" on (Unit settings).`, envelope: false }, Sound: { envelope: false }, Mix: { envelope: false } },
  name: () => '', // the unit's kits have none
  note: 'Changes are heard at once, and the page follows the unit\'s knobs. The unit cannot send its whole kit: press Send first, or open a kit file from its card.',
  sendParam: (p, _v, d, ctx) => (p.voice == null ? [] : [D.message(setupOf(ctx), p.voice, p.index, d, ctx)]),
  sendAll: { label: 'Send to the unit', title: 'Send the four voices (heard at once, not stored)', build: (d, ctx) => D.everything(setupOf(ctx), d, ctx) },
  actions: [
    { label: 'Open kit file', title: 'Open a kit (.KIT) from BANKS/bank/KITS on the unit\'s card (not sent until you press Send)', run: async (api) => {
      const [f] = await pickFiles('.kit,.KIT', false);
      if (!f) return;
      const d = D.isKitName(f.name) ? D.fromFile(await bytesOf(f)) : null;
      if (!d) { api.toast('Not a kit file of a Perkons', 'error'); return; }
      const n = parseInt(f.name, 10); if (n >= 0 && n < KITS) st.file = n;
      api.setData(d);
    } },
    { label: 'Save kit file', title: 'Save this kit for BANKS/bank/KITS on the unit\'s card', run: async (api) => {
      const a = await api.form('Save kit file', [{ key: 'n', label: 'Kit', type: 'select', value: String(st.file), options: range(KITS).map((n) => ({ value: String(n), label: D.two(n) })) }], 'Save');
      if (!a) return;
      st.file = Number(a.n);
      downloadBlob(D.toFile(api.data), `${D.two(st.file)}.KIT`, 'application/octet-stream');
    } },
    { label: 'Init', title: 'Start from a plain kit (not sent until you change something or press Send)', run: (api) => api.setData(D.initKit()) },
  ],
  multi: {
    tab: 'mixer', label: 'Voices', count: 4, section: (i) => `v${i + 1}`, partLabel: (i) => D.VOICES[i],
    columns: ['LEVEL', 'CUTOFF', 'DRIVE', 'FX SEND'].map((l, i) => ({ label: l, params: [l], ...(i ? {} : { role: 'level' }) })),
    note: 'MIDI channels and controller numbers are on the Unit settings page.',
  },
  generator: true, category: () => 'drums', toCommon, fromCommon,
};

const patterns = {
  key: 'pattern', page: 'Patterns', icon: '♫', label: 'Pattern', size: 1, mainlib: false, cols: 2, init: () => new Uint8Array(1), name: (d) => `Pattern ${d[0] + 1}`,
  params: [{ key: 'pattern', label: 'Pattern', group: 'Pattern', offset: 0, size: 1, options: range(PATTERNS).map((n) => [n, `Pattern ${n + 1}`]), control: 'list', send: (v, ctx) => patternMsg(v, ctx) }],
  note: 'Chooses a pattern of the current bank; it starts when the playing one ends. With KIT LINK on it brings its kit, which the Kit page cannot show. Steps cannot be edited over MIDI.',
  sendAll: { label: 'Send', title: 'Choose this pattern', needs: 'pc', build: (d, ctx) => patternMsg(d[0], ctx) },
};

const setup = {
  key: 'setup', page: 'Unit settings', icon: '⚙', label: 'Settings', size: D.SETUP_SIZE, mainlib: false, notLive: true, cols: 3, init: settings, name: () => '',
  params: D.SETUP_PARAMS.map((p) => ({ ...p, send: () => null, after: keep })),
  sections: [{ key: 'unit', label: 'Settings' }, { key: 'cc', label: 'Controllers' }], layout: [...D.SETUP_GROUPS, ...D.VOICES].map((group) => ({ group })),
  note: 'Set these as they are on the unit, or open the files of its SYSTEM folder. Nothing is sent: save a file and put it back on the card. In SINGLE mode the channel is the one on the Connect page.',
  actions: [
    { label: 'Open settings file', title: 'device.json, single-midi-cc.json or multi-midi-cc.json from the SYSTEM folder of the card', run: async (api) => {
      const files = await pickFiles('.json,.JSON', true);
      let d = api.data, done = 0;
      for (const f of files) {
        const r = D.readSettings(f.name, new TextDecoder().decode(await bytesOf(f)), d);
        if (!r) { api.toast(`${f.name} is not a settings file of a Perkons`, 'error'); continue; }
        d = r.data; done++;
        if (r.channel != null && api.g) api.g.channel = r.channel;
      }
      if (done) { keep(d); api.setData(d); }
    } },
    ...D.FILES.map((name) => ({ label: `Save ${name}`, title: 'For the SYSTEM folder of the unit\'s card. Keep a copy of the old file', run: (api) => downloadBlob(new TextEncoder().encode(D.settingsFile(name, api.data, (api.ctx ?? api.g?.ctx)?.channel ?? 0)), name, 'application/json') })),
    { label: 'Factory settings', title: 'Shows the settings the unit starts with (nothing is sent)', run: (api) => { const d = D.initSetup(); keep(d); api.setData(d); } },
  ],
};

export default {
  simulate,
  coverage: 'Edits all 44 voice settings of the Perkons HD-01 live and follows its knobs, chooses its patterns, and opens and saves its kit files (with LFO and BBD) and settings files, for OS 1.3.0. Checked against the unit\'s own program in an emulator, not on hardware. A whole kit cannot be read over MIDI; steps cannot be reached.',
  deviceId: false, identity: false, controllers: false,
  minGap: 2,
  link: () => ({ key: 'din', label: 'MIDI IN and OUT', can: ['cc', 'pc', 'notes'], note: 'The unit sends its knobs, but never a whole kit.' }),
  linkNeeds: { reply: 'an answer, which the Perkons never gives', sysex: 'system exclusive, which the Perkons does not take' },
  ports: { input: /perkons/i, output: /perkons/i },
  unitSetup: [
    { name: 'MIDI CC in', value: 'on', where: 'SHIFT + MOD, row 3, step 9', need: 'every live edit.', required: true, more: 'On from the factory.' },
    { name: 'MIDI mode', value: 'SINGLE', where: 'SHIFT + MOD, row 3, step 1', need: 'edits that reach the right voice.', required: true, more: 'Step 2 is MULTI, a channel for each voice: then set the same on the Unit settings page here.' },
    { name: 'Single channel', value: 'the channel on this page', where: 'SHIFT + MOD, row 1, step 16', need: 'everything here in SINGLE mode.', required: true, more: 'Channel 1 from the factory.' },
    { name: 'MIDI CC out', value: 'on', where: 'SHIFT + MOD, row 3, step 7', need: 'the editor to follow the unit\'s knobs.', more: 'On from the factory.' },
    { name: 'Velocity', value: 'on', where: 'SHIFT + MOD, row 3, step 8', need: 'soft and loud notes from a keyboard.', more: 'Off from the factory: every note plays at full level.' },
  ],
  recognise: () => false,
  describe,
  readFile: (name, bytes) => {
    const d = D.isKitName(name) ? D.fromFile(bytes) : null;
    return d ? [{ key: '0', label: name.replace(/^.*[\\/]/, ''), name: kitName(name), object: 'kit', data: d, msgs: D.everything(D.initSetup(), d, { channel: 0 }) }] : null;
  },
  status: (g) => { follow(g); return []; },
  objects: [kit, patterns, setup],
};
export const _test = { kit, patterns, setup, st, follow, STORE, kitName };
