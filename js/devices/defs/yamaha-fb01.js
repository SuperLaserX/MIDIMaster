// Yamaha FB-01 (four-operator FM sound module, 1986): voices, configurations and the unit's own settings, from its ROM
// (32 KB Z80 program, version text "rel. M002.00.009"). Every message this editor sends was run through that program in
// tools/yamaha/fb01_emu.mjs (tools/yamaha/check_fb01.mjs); not checked on an FB-01. Messages: yamaha-fb01-sysex.js;
// parameters: yamaha-fb01-params.js; docs/devices/yamaha-fb01.md.
//
// The FB-01 plays one configuration at a time: eight instruments, each with a voice of its own that can be edited, and
// eight notes shared between them. A voice is edited in its instrument and kept in user bank 1 or 2 by Store.

import { toast } from '../../core/ui/dom.js';
import { storeWatched } from '../generic/answers.js';
import { byteName, changedAt, charRange, LCD_A00 } from '../generic/namefield.js';
import * as X from './yamaha-fb01-sysex.js';
import { VOICE, CONFIG, SYSTEM, BANKS, OP_AT, PARTS, instAt, noteName, shareNotes } from './yamaha-fb01-params.js';
import { ROM_VOICES, ROM_CONFIGS } from './yamaha-fb01-fw.js';
import { ALGORITHMS4, eg4Graph } from './yamaha-dx4.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import { voiceGenerator } from './yamaha-dx-voice.js';
import { fb01VoiceTranslator, configToCommon, configFromCommon } from './yamaha-fb01-translate.js';

const sys = (ctx) => (ctx?.deviceId ?? 0) & 15;
const unit = { inst: 0, cents: 50 }; // the instrument the Voice page edits; the cents last played between keys
const BANK_WAIT = 12000; // a bank takes the FB-01 5 s to send (it pauses between voices)

const VOICE_NAME = { ...byteName({ at: 0, length: 7, map: LCD_A00 }), chars: charRange(32, 127, LCD_A00), help: 'ASCII as the LCD shows it: ¥ for \\, → and ← for ~ and DEL' };
const CONFIG_NAME = { ...byteName({ at: 0, length: 8, map: LCD_A00 }), chars: charRange(32, 127, LCD_A00), help: 'ASCII as the LCD shows it: ¥ for \\, → and ← for ~ and DEL' };
export const voiceName = (d) => VOICE_NAME.get(d).trim();
export const configName = (d) => CONFIG_NAME.get(d).trim();
/** One sine: OP1 alone at full level, no LFO depth, both outputs. */
export function initVoice() {
  const d = new Uint8Array(X.VOICE_SIZE); d.set([200, 0x80, 0, 0x78, 0xc0, 0, 0x40], 8);
  for (const [op, b] of Object.entries(OP_AT)) d.set([op === '1' ? 0 : 127, 0, 0, 1, 31, 0x80, 0, 15], b); return VOICE_NAME.set(d, 'Init');
}
/** All 8 notes for instrument 1, instrument n on channel n, voice 1 of bank 3 on each. */
export function initConfig(notes = [8], name = 'Init') {
  const d = new Uint8Array(X.CONFIG_SIZE); d.set([1, 100, 0, 50, 2], 8);
  for (let i = 0; i < PARTS; i++) d.set([notes[i] ?? 0, i, 127, 0, 2, 0, 0, 2, 127, 64, 0, 0, 2, 0, 2], instAt(i)); return CONFIG_NAME.set(d, name);
}
/** The demo unit's configurations 17-20: what their names say. */
const demoConfig = (name) => {
  const notes = { 'mono 8': Array(8).fill(1), dual: [4, 4], split: [4, 4] }[name], d = initConfig(notes, name.padStart(8)), at = instAt(1);
  if (name === 'mono 8') for (let i = 0; i < PARTS; i++) { d[instAt(i) + 5] = i; d[instAt(i) + 13] = 1; } else if (notes) d[at + 1] = 0;
  if (name === 'dual') d[at + 6] = 5; if (name === 'split') { d[at + 2] = 59; d[instAt(0) + 3] = 60; } return d;
};

const is = (kind, ok = () => true) => (raw) => { const m = X.parse(raw); return m?.kind === kind && ok(m); };

/** Wait for one reply that may take longer than the usual timeout. */
async function ask(api, bytes, match, timeout = BANK_WAIT) {
  const reply = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout });
  return X.parse(reply.raw ?? reply);
}
const readVoice = (api) => api.request(X.requestVoice(sys(api.ctx), unit.inst), is('voice', (m) => m.i === unit.inst), (r) => X.parse(r).data);
const readBank = (api, b) => ask(api, X.requestBank(sys(api.ctx), b), is('bank', (m) => m.b === b));

// the unit's answers to dumps and stores: only a refusal is worth a word
function refusal(raw) {
  const m = X.parse(raw);
  if (m?.kind !== 'answer') return false;
  if (storeWatched()) return true; // (told there, with the slot)
  if (m.code === 4) toast('The FB-01 refused it: Protect is ON (System Set Up).', 'warn', 6000);
  else if (m.code === 3) toast('The FB-01 found an error in the data and did not take it. Send it again.', 'warn', 6000);
  return true;
}

// ------------------------------------------------------------------ voice
const protectOff = (s) => X.systemParam(s, 0x21, 0);
const TR = fb01VoiceTranslator(initVoice);
const ALG_NOTE = 'The four operators and how they connect: carriers on the output line, the others modulate the operator below them; the accent loop is OP4\'s feedback.';
const opLevel = (d, op) => ((d[0x0b] >> (7 - op)) & 1 ? 1 - (d[OP_AT[op]] & 0x7f) / 127 : 0);

const groupInfo = {
  Algorithm: { wide: true, note: ALG_NOTE, draw: ({ data }) => algorithmCard({ algorithms: ALGORITHMS4, current: data[0x0c] & 7, level: (op) => opLevel(data, op) }) },
  'Play mode': { note: 'Used when the voice is selected with Combine ON; while it plays, the instrument\'s own settings (Configuration page) count.' },
};
for (let op = 1; op <= 4; op++) {
  const b = OP_AT[op];
  groupInfo[`OP${op} EG`] = {
    draw: ({ data }) => {
      const [ar, d1r, d2r, sl, rr] = [data[b + 4] & 31, data[b + 5] & 31, data[b + 6] & 31, data[b + 7] >> 4, data[b + 7] & 15];
      return eg4Graph({ ar, d1r, d1l: 15 - sl, d2r, rr }, `AR ${ar}  D1R ${d1r}  D1L ${sl}  D2R ${d2r}  RR ${rr}`);
    },
  };
}

/** The messages for the bytes a parameter changed (whole bytes: a byte holds several settings). */
const voiceChange = (p, d, ctx) => {
  if (p.offset <= 0x0e || p.offset >= 0x3a) ctx?.loaded?.delete?.('config'); // LFO Load and Combine pass these on to the configuration
  const out = (p.bytes || [p.offset]).map((o) => X.voiceByte(sys(ctx), unit.inst, o, d[o]));
  return out.length === 1 ? out[0] : out;
};

const voiceObj = {
  key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: X.VOICE_SIZE, init: initVoice, params: VOICE, cols: 2, autoLoad: true,
  sections: [{ key: 'voice', label: 'Voice' }, ...[1, 2, 3, 4].map((i) => ({ key: `op${i}`, label: `OP${i}` }))],
  layout: [{ group: 'Algorithm', wide: true }, { group: 'LFO' }, { group: 'Play mode' }, { group: 'Voice' },
    ...[1, 2, 3, 4].flatMap((i) => ['Frequency', 'Level', 'EG', 'Key scaling'].map((g) => ({ group: `OP${i} ${g}` })))],
  groupInfo,
  galleries: [algorithmGallery({ algorithms: ALGORITHMS4, param: 'alg', level: opLevel, note: `${ALG_NOTE} Shading: the voice's levels.` })],
  target: {
    label: 'Instrument', title: 'The instrument whose voice is edited',
    options: () => Array.from({ length: PARTS }, (_, i) => [i, String(i + 1)]),
    value: () => unit.inst, set: (v) => { unit.inst = Number(v); },
  },
  note: 'Changes play at once in the instrument selected here, and are lost when it changes voice. Store keeps the voice in user bank 1 or 2.',
  name: voiceName,
  setName: (d, n) => VOICE_NAME.set(d, n),
  nameField: { ...VOICE_NAME, keys: Array.from({ length: 7 }, (_, i) => `name${i + 1}`), send: (d, ctx, before) => changedAt(d, before, 0, 7).map((i) => X.voiceByte(sys(ctx), unit.inst, i, d[i])) },
  sendParam: (p, _v, d, ctx) => voiceChange(p, d, ctx),
  sendAll: { label: 'Send to instrument', title: 'Send the whole voice to the instrument', build: (d, ctx) => { ctx?.loaded?.delete?.('config'); return X.voiceDump(sys(ctx), unit.inst, d); } },
  toSyx: (d, ctx) => X.voiceDump(sys(ctx), unit.inst, d),
  fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.kind === 'voice') return m.data; if (m?.kind === 'bank') return m.voices[0]; } return null; },
  fetch: readVoice,
  receive: (raw) => { if (refusal(raw)) return null; const m = X.parse(raw); return m?.kind === 'voice' && m.i === unit.inst ? m.data : null; },
  actions: [
    { label: 'Init', title: 'One sine: OP1 alone', run: (api) => { const d = initVoice(); api.setData(d); api.send(X.voiceDump(sys(api.ctx), unit.inst, d)); } },
    {
      label: 'Bank name', title: 'Rename user bank 1 or 2', run: async (api) => {
        const pick = await api.form('Bank name', [{ key: 'b', label: 'Bank', type: 'select', value: '0', options: [{ value: '0', label: '1' }, { value: '1', label: '2' }] }], 'Next', 'The bank is read first (5 s), then sent back whole with its new name.');
        if (!pick) return;
        const b = Number(pick.b);
        const bank = await readBank(api, b);
        const r = await api.form(`Name of bank ${b + 1}`, [{ key: 'name', label: 'Name (8 characters)', value: CONFIG_NAME.get(bank.name), maxlength: 8 }], 'Rename');
        if (!r) return;
        CONFIG_NAME.set(bank.name, r.name.replace(/[^\x20-\x7e]/g, ' '));
        api.send([protectOff(sys(api.ctx)), X.bankDump(sys(api.ctx), b, bank)]);
        api.toast(`Bank ${b + 1} renamed`, 'good', 2000);
      },
    },
    {
      label: 'Play between keys', title: 'Plays a note between two keys on this instrument. Nothing changes', needs: 'reply', run: async (api) => {
        const r = await api.form('Play between keys', [
          { key: 'key', label: 'Key', type: 'select', value: '60', options: Array.from({ length: 96 }, (_, i) => i + 12).map((n) => ({ value: String(n), label: noteName(n) })) },
          { key: 'cents', label: 'Cents above it (0-99)', type: 'number', min: 0, max: 99, value: String(unit.cents) },
          { key: 'ms', label: 'Length', type: 'select', value: '1000', options: [[500, '0.5 s'], [1000, '1 s'], [2000, '2 s'], [4000, '4 s']].map(([v, l]) => ({ value: String(v), label: l })) },
        ], 'Play', 'The chip plays steps of 1.6 cents.');
        if (!r) return;
        unit.cents = Math.max(0, Math.min(99, Math.round(Number(r.cents)) || 0));
        const channel = X.parse(await api.request(X.requestCurrent(sys(api.ctx)), is('current'), (raw) => raw)).data[instAt(unit.inst) + 1] & 15, key = Number(r.key);
        api.send(X.microNote(channel, key, unit.cents, 100));
        setTimeout(() => api.send(X.microNote(channel, key, unit.cents, 0)), Number(r.ms));
      },
    },
  ],
  slots: {
    label: 'Voice banks', banks: BANKS.map(([b, l]) => [b, b < 2 ? `Bank ${l}` : `Bank ${l} (ROM)`]), count: X.VOICES,
    slotLabel: (b, i) => `${b + 1}/${i + 1}`, // as the FB-01 shows it
    names: (b) => (b >= 2 ? ROM_VOICES[b - 2] : null),
    scannable: (b) => b < 2,
    scanBank: async (api, b, onName) => { (await readBank(api, b)).voices.forEach((v, i) => onName(i, voiceName(v))); },
    name: voiceName,
    note: (b) => (b < 2 ? 'Edit and Play select the voice on the instrument selected above. Names come with the whole bank (5 s; the FB-01 plays no notes meanwhile).' : 'Edit and Play select the voice on the instrument selected above.'),
    recall: (b, i, ctx) => { ctx?.loaded?.delete?.('config'); return [X.instParam(sys(ctx), unit.inst, 4, b), X.instParam(sys(ctx), unit.inst, 5, i)]; },
    fetch: async (api, b, i) => {
      api.g.loadedKeys?.delete('config');
      api.send([X.instParam(sys(api.ctx), unit.inst, 4, b), X.instParam(sys(api.ctx), unit.inst, 5, i)]);
      return readVoice(api);
    },
    writable: (b) => b < 2,
    // the instrument gets the voice as it is here, then the unit copies it into the bank
    store: (b, i, ctx, d) => [X.voiceDump(sys(ctx), unit.inst, d), protectOff(sys(ctx)), X.storeVoice(sys(ctx), unit.inst, 48 * b + i)],
  },
  toCommon: (d) => TR.toCommon(d),
  fromCommon: (c, base) => TR.fromCommon(c, base),
};
voiceObj.generator = voiceGenerator(voiceObj, { algKey: 'alg', algorithms: ALGORITHMS4, algAt: 0x0c, mask: 7, ops: 4 }, { exclude: ['code'] });

// ------------------------------------------------------------------ configuration
const configObj = {
  key: 'config', page: 'Configuration', icon: '▤', label: 'Configuration', size: X.CONFIG_SIZE, init: initConfig, params: CONFIG, cols: 3, autoLoad: true,
  sections: [{ key: 'parts', label: 'MIDI channels' }, { key: 'common', label: 'Common' }, ...Array.from({ length: PARTS }, (_, i) => ({ key: `inst${i}`, label: `Inst ${i + 1}` }))],
  namesFrom: ['voice'],
  groupInfo: {
    LFO: { note: 'The one LFO of the unit, shared by the eight instruments. A voice with LFO Load ON replaces these.' },
  },
  multi: {
    tab: 'parts', label: 'Instruments', count: PARTS, section: (i) => `inst${i}`, partLabel: (i) => `Inst ${i + 1}`,
    on: (i, d) => d[instAt(i)] > 0,
    columns: [
      { label: 'MIDI Ch', params: ['MIDI Ch'], role: 'channel' },
      { label: 'Notes', params: ['Notes'] },
      { label: 'Voice', params: ['Voice Bank', 'Voice'], role: 'patch' },
      { label: 'Limit Low', params: ['Limit Low'] },
      { label: 'Limit High', params: ['Limit High'] },
      { label: 'Out Level', params: ['Out Level'] },
      { label: 'Stereo', params: ['Stereo'] },
    ],
    note: 'The FB-01 plays 8 notes in all: Notes shares them out, and 0 silences an instrument. Lower one before raising another.',
  },
  name: configName,
  setName: (d, n) => CONFIG_NAME.set(d, n),
  nameField: { ...CONFIG_NAME, keys: Array.from({ length: 8 }, (_, i) => `name${i + 1}`), send: (d, ctx, before) => changedAt(d, before, 0, 8).map((i) => X.systemParam(sys(ctx), i, d[i])) },
  note: 'Changes play at once. Store keeps the configuration as 1-16.',
  request: (ctx) => X.requestCurrent(sys(ctx)),
  match: is('current'),
  decode: (raw) => X.parse(raw).data,
  sendParam: (p, _v, d, ctx) => {
    const s = sys(ctx);
    if (p.inst === undefined) return X.systemParam(s, p.sys, d[p.offset]);
    const m = X.instParam(s, p.inst, p.par, d[p.offset]);
    if (!p.picks) return m;
    if (p.inst === unit.inst) ctx?.loaded?.delete?.('voice'); // the Voice page reads the new one when it opens
    return [m, X.requestCurrent(s)]; // the voice brings settings along (LFO Load, Combine): read them back
  },
  receive: (raw) => { if (refusal(raw)) return null; const m = X.parse(raw); return m?.kind === 'current' ? m.data : null; },
  sendAll: { label: 'Send to FB-01', title: 'Send the whole configuration to the unit', build: (d, ctx) => { ctx?.loaded?.delete?.('voice'); return X.currentDump(sys(ctx), d); } },
  toSyx: (d, ctx) => X.currentDump(sys(ctx), d),
  fromSyx: (msgs) => { for (const r of msgs) { const m = X.parse(r); if (m?.kind === 'current' || m?.kind === 'config') return shareNotes(m.data); if (m?.kind === 'configs') return shareNotes(m.list[0]); } return null; },
  actions: [
    { label: 'Init', title: 'One instrument with all 8 notes', run: (api) => { const d = initConfig(); api.setData(d); api.send(X.currentDump(sys(api.ctx), d)); } },
  ],
  slots: {
    label: 'Configurations', banks: [[0, 'User 1-16'], [1, 'ROM 17-20']], count: (b) => (b ? 4 : 16),
    slotLabel: (b, i) => String(16 * b + i + 1),
    names: (b) => (b ? ROM_CONFIGS : null),
    autoNames: [0],
    scannable: (b) => !b,
    scanBank: async (api, _b, onName) => { (await ask(api, X.requestConfigs(sys(api.ctx)), is('configs'))).list.forEach((c, i) => onName(i, configName(c))); },
    name: configName,
    note: 'Edit and Play select the configuration on the FB-01.',
    recall: (b, i, ctx) => { ctx?.loaded?.delete?.('voice'); return X.systemParam(sys(ctx), 0x22, 16 * b + i); },
    fetch: async (api, b, i) => {
      api.g.loadedKeys?.delete('voice');
      api.send(X.systemParam(sys(api.ctx), 0x22, 16 * b + i));
      return api.request(X.requestCurrent(sys(api.ctx)), is('current'), (r) => X.parse(r).data);
    },
    writable: (b) => !b,
    store: (_b, i, ctx, d) => [X.currentDump(sys(ctx), d), protectOff(sys(ctx)), X.storeCurrent(sys(ctx), i)],
  },
  toCommon: configToCommon,
  fromCommon: configFromCommon,
};

// ------------------------------------------------------------------ system
const systemObj = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: 4, init: () => Uint8Array.from([0, 127, 0, 0]), params: SYSTEM, cols: 3,
  note: 'The FB-01 takes these but never reports them: this page starts at the defaults, not at the unit\'s settings.',
  sendParam: (p, _v, d, ctx) => X.systemParam(sys(ctx), p.sys, d[p.offset]),
  toSyx: (d, ctx) => SYSTEM.slice(0, 3).map((p) => X.systemParam(sys(ctx), p.sys, d[p.offset])),
  fromSyx: (msgs) => {
    let d = null;
    for (const r of msgs) { const m = X.parse(r); const p = m?.kind === 'param' && m.system ? SYSTEM.find((x) => x.sys === m.p) : null; if (p) (d ??= systemObj.init())[p.offset] = m.v; }
    return d;
  },
};

// ------------------------------------------------------------------ demo mode: an FB-01 in memory
function simulate() {
  const named = (name, i) => { const d = initVoice(); d[0x0c] = 0xc0 | (i & 7); d[OP_AT[2]] = 30 + (i % 40); return VOICE_NAME.set(d, name); };
  const st = {
    banks: [
      { name: Uint8Array.from('user 1  ', (c) => c.charCodeAt(0)), voices: ROM_VOICES[0].map(named) },
      { name: Uint8Array.from('user 2  ', (c) => c.charCodeAt(0)), voices: ROM_VOICES[1].map(named) },
      ...ROM_VOICES.map((l, b) => ({ name: Uint8Array.from(`rom${b + 1}    `, (c) => c.charCodeAt(0)), voices: l.map(named) })),
    ],
    configs: [...Array.from({ length: 16 }, (_, i) => CONFIG_NAME.set(initConfig(), `  user${String(i + 1).padStart(2)}`)), ...ROM_CONFIGS.map(demoConfig)],
    current: initConfig(), voices: [], system: { 0x20: 0, 0x21: 1, 0x23: 0, 0x24: 127 },
  };
  const load = (i) => {
    const at = instAt(i);
    const v = Uint8Array.from(st.banks[st.current[at + 4]].voices[st.current[at + 5]]);
    st.voices[i] = v;
    lfo(i);
    combine(i);
  };
  const lfo = (i) => { const v = st.voices[i]; if (v[9] & 0x80) { st.current[9] = v[8] >> 1; st.current[10] = v[9] & 0x7f; st.current[11] = v[10] & 0x7f; st.current[12] = (v[14] >> 5) & 3; } };
  const combine = (i) => {
    if (!st.current[8]) return;
    const at = instAt(i);
    const v = st.voices[i];
    st.current[at + 11] = v[0x3a] & 0x7f; st.current[at + 12] = v[0x3b] & 15; st.current[at + 13] = v[0x3a] >> 7; st.current[at + 14] = (v[0x3b] >> 4) & 7;
  };
  const use = (c) => { st.current = shareNotes(Uint8Array.from(c)); const keep = Uint8Array.from(st.current); for (let i = 0; i < PARTS; i++) load(i); st.current = keep; };
  use(demoConfig(ROM_CONFIGS[0]));
  return {
    state: st,
    handle(raw) {
      const m = X.parse(raw);
      if (!m || (m.s !== st.system[0x20] && m.kind !== 'answer')) return null;
      const s = st.system[0x20];
      const kept = (fn) => { if (st.system[0x21]) return [X.answer(s, 4)]; fn(); return [X.answer(s, 2)]; };
      switch (m.kind) {
        case 'request':
          if (m.what === 'bank') return m.n < 7 ? [X.bankDump(s, m.n, st.banks[m.n])] : [X.answer(s, 4)];
          if (m.what === 'current') return [X.currentDump(s, st.current)];
          if (m.what === 'config') return m.n < 20 ? [X.configDump(s, m.n, st.configs[m.n])] : [X.answer(s, 4)];
          if (m.what === 'configs') return [X.configsDump(s, st.configs.slice(0, 16))];
          if (m.what === 'voice') return [X.voiceDump(s, m.i, st.voices[m.i])];
          if (m.what === 'identity') return [X.textDump(s, 4, 'YAMAHA COM FB-01')];
          if (m.what === 'version') return [X.textDump(s, 5, 'rel. M002.00.009')];
          return null;
        case 'store':
          if (m.what === 'voice') return m.n < 96 ? kept(() => { st.banks[m.n >= 48 ? 1 : 0].voices[m.n % 48] = Uint8Array.from(st.voices[m.i]); }) : [X.answer(s, 4)];
          return m.n < 16 ? kept(() => { st.configs[m.n] = Uint8Array.from(st.current); }) : [X.answer(s, 4)];
        case 'bank': return m.b < 2 ? kept(() => { st.banks[m.b] = { name: m.name, voices: m.voices }; }) : [X.answer(s, 4)];
        case 'config': return m.n < 16 ? kept(() => { st.configs[m.n] = m.data; }) : [X.answer(s, 4)];
        case 'configs': return kept(() => m.list.forEach((c, i) => { st.configs[i] = c; }));
        case 'current': use(m.data); return [X.answer(s, 2)];
        case 'voice': st.voices[m.i] = m.data; lfo(m.i); combine(m.i); return [X.answer(s, 2)];
        case 'bad': return [X.answer(s, 3)];
        case 'param':
          if (m.system) {
            if (m.p < 14) st.current[m.p] = m.v;
            else if (m.p === 0x22) { if (m.v < 20) use(st.configs[m.v]); } else if (m.p in st.system) st.system[m.p] = m.v;
          } else if (m.p >= 0x40) { st.voices[m.i][m.p - 0x40] = m.v; if (m.p <= 0x4e) lfo(m.i); if (m.p >= 0x7a) combine(m.i); } else if (m.p < 15) {
            st.current[instAt(m.i) + m.p] = m.v;
            if (m.p === 0) { let others = 0; for (let k = 0; k < PARTS; k++) if (k !== m.i) others += st.current[instAt(k)]; st.current[instAt(m.i)] = Math.min(m.v, 8 - others); }
            if (m.p === 2) st.current[instAt(m.i) + 3] = Math.min(m.v, st.current[instAt(m.i) + 3]);
            if (m.p === 3) st.current[instAt(m.i) + 2] = Math.max(m.v, st.current[instAt(m.i) + 2]);
            if (m.p === 4 || m.p === 5) load(m.i);
          }
          return null;
        default: return null;
      }
    },
  };
}

// ------------------------------------------------------------------ the definition
const KIND_TEXT = {
  bank: (m) => `voice bank ${m.b + 1} "${CONFIG_NAME.get(m.name)}"`, current: (m) => `current configuration "${configName(m.data)}"`,
  config: (m) => `configuration ${m.n + 1} "${configName(m.data)}"`, configs: () => '16 configurations', voice: (m) => `voice of instrument ${m.i + 1} "${voiceName(m.data)}"`,
  text: (m) => `text "${m.text}"`, bad: () => 'dump, damaged', request: (m) => `request (${m.what})`, store: (m) => `store ${m.what} ${m.n + 1}`,
  answer: (m) => ({ 2: 'answer: done', 3: 'answer: error in the data', 4: 'answer: refused (Protect, or no such number)' }[m.code] || `answer ${m.code}`),
  param: (m) => `${m.system ? 'system' : `instrument ${m.i + 1}`} parameter ${m.p} = ${m.v}`,
};

const dumpKinds = ['bank', 'current', 'config', 'configs', 'voice', 'text', 'bad'];
const voiceMsg = (d) => X.voiceDump(0, 0, d);

const def = {
  simulate,
  unitSetup: [
    { name: 'Protect', value: 'OFF', where: 'System Set Up, Protect', need: 'sending banks and configurations from the libraries.', more: 'Store here switches it off by itself.' },
    { name: 'System ch#', value: '1', where: 'System Set Up, System ch#', need: 'everything this editor reads and sends.', required: true, more: 'Or set SysEx device ID on this page to one less than the number the FB-01 shows.' },
  ],
  coverage: 'Edits the voice of each of the eight instruments, the configurations and the master settings. Reads and stores the two user banks and 16 configurations; selects the 240 ROM voices. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x43], deviceIdDefault: 0 },
  minGap: 20,
  describe: (raw) => { const m = X.parse(raw); return m ? `FB-01 ${KIND_TEXT[m.kind](m)}` : null; },
  recognise: (raw) => dumpKinds.includes(X.parse(raw)?.kind),
  isOwn: (raw) => dumpKinds.includes(X.parse(raw)?.kind),
  isRequest: (raw) => X.parse(raw)?.kind === 'request',
  deviceIds: ['yamaha-fb01'],
  libraryItems: (msgs) => msgs.flatMap((r, k) => {
    const m = X.parse(r);
    const config = (d, i, label) => ({ key: `${k}:${i}`, label, name: configName(d), object: 'config', data: shareNotes(Uint8Array.from(d)), msgs: [X.currentDump(0, d)] });
    if (m?.kind === 'bank') return m.voices.map((d, i) => ({ key: `${k}:${i}`, label: `Voice ${m.b + 1}/${i + 1}`, name: voiceName(d), object: 'voice', data: d, msgs: [voiceMsg(d)] }));
    if (m?.kind === 'configs') return m.list.map((d, i) => config(d, i, `Configuration ${i + 1}`));
    if (m?.kind === 'config') return [config(m.data, 0, `Configuration ${m.n + 1}`)];
    if (m?.kind === 'current') return [config(m.data, 0, 'Current configuration')];
    if (m?.kind === 'voice') return [{ key: String(k), label: `Voice of instrument ${m.i + 1}`, name: voiceName(m.data), object: 'voice', data: m.data, msgs: [r] }];
    if (m?.kind === 'param') return []; // the settings a complete dump ends with
    return [{ key: String(k), label: `Message ${k + 1}`, name: '', msgs: [r] }];
  }),
  objects: [voiceObj, configObj, systemObj],
  requests: [
    { label: 'User bank 1', bytes: (ctx) => X.requestBank(sys(ctx), 0), timeout: BANK_WAIT },
    { label: 'User bank 2', bytes: (ctx) => X.requestBank(sys(ctx), 1), timeout: BANK_WAIT },
    { label: '16 configurations', bytes: (ctx) => X.requestConfigs(sys(ctx)), timeout: 5000 },
    { label: 'Current configuration', bytes: (ctx) => X.requestCurrent(sys(ctx)) },
    ...Array.from({ length: PARTS }, (_, i) => ({ label: `Voice of instrument ${i + 1}`, bytes: (ctx) => X.requestVoice(sys(ctx), i) })),
    { label: 'Version text', bytes: (ctx) => [0xf0, 0x43, 0x75, sys(ctx), 0x20, 5, 0, 0xf7] },
  ],
  // the banks and configurations first: sending the dump back in this order ends with the sound the unit had
  fullDump: [
    { request: 'User bank 1', accept: is('bank', (m) => m.b === 0), seconds: 5 },
    { request: 'User bank 2', accept: is('bank', (m) => m.b === 1), seconds: 5 },
    { request: '16 configurations', accept: is('configs'), seconds: 2 },
    { request: 'Current configuration', accept: is('current') },
    ...Array.from({ length: PARTS }, (_, i) => ({ request: `Voice of instrument ${i + 1}`, accept: is('voice', (m) => m.i === i), group: 'Instrument voices', entry: 'Instrument voices' })),
  ].map((s) => ({ expect: 1, ...s })),
  afterFullDump,
};
export default def;

/**
 * A voice sent to an instrument overwrites the configuration's LFO (LFO Load) and the instrument's Bender, Port Time,
 * Mode and PMD (Combine): the dump ends with those settings as they were, so sending it back leaves the unit as it was.
 */
function afterFullDump({ results }) {
  const last = results.filter((r) => r.messages?.length && X.parse(r.messages[0])?.kind === 'voice').at(-1);
  const m = results.flatMap((r) => r.messages || []).map((x) => X.parse(x)).find((x) => x?.kind === 'current');
  if (!last || !m) return;
  const more = [9, 10, 11, 12].map((p) => X.systemParam(m.s, p, m.data[p]));
  for (let i = 0; i < PARTS; i++) for (const p of [11, 12, 13, 14]) more.push(X.instParam(m.s, i, p, m.data[instAt(i) + p]));
  last.messages = [...last.messages, ...more.map((x) => Uint8Array.from(x))];
  last.count = last.messages.length;
}

export const _test = { unit, sys };
