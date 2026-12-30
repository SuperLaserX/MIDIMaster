// Twisted Electrons TherapSID (MKI): two SID chips (6581 / 8580, or ARMSID, ARM2SID, TESID replacements), three
// voices of an oscillator, a waveform mix, an ADSR and a glide each, a multimode filter, three LFOs with a matrix of
// destinations, an arpeggiator; 99 presets without names. Open-source firmware 4.0 (src read: the presets, the
// settings, the CCs and the display texts); docs/devices/twisted-electrons-therapsid.md.
//
// Over MIDI the unit answers no request: it sends its whole memory when switched on with PRESET DOWN held ("SE") and
// takes one back with PRESET UP held ("rE"); its knobs and buttons go out and come in as CCs (some only: the LFO
// shapes and destinations, the arpeggiator mode, the fat mode, the chip settings are stored only), a program change
// loads a preset, and the settings are read and written over CCs on channel 16 (the maker's web tool).
import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import * as T from './twisted-electrons-therapsid-data.js';
import { describeAsid } from './twisted-electrons-therapsid-asid.js';

export * from './twisted-electrons-therapsid-data.js';

const pp2 = (n) => String(n).padStart(2, '0');
const ch = (ctx) => (ctx?.channel ?? 0) & 15;
const OFF_ON = [[0, 'Off'], [1, 'On']];

// ------------------------------------------------------------------ the memory: the unit's dump (it answers no request)
export const SEND_STEPS = 'switch the TherapSID off, hold PRESET DOWN and switch it on; let go when the display shows "SE". It sends its whole memory (about 9 s), then starts.';
export const RECEIVE_STEPS = 'Switch the TherapSID off, hold PRESET UP and switch it on. Let go as soon as the display shows "rE" (held on, it would write again), then confirm here. Nothing else may send to the TherapSID until it restarts (about 15 s).';
const PANEL_SEND = 'a power-on with PRESET DOWN held ("SE")'; // device tests (obj.readNeedsButton)
const LOST_LAST ='The memory came without its first byte and was rebuilt; its last bit (0FFF bit 7, preset 96\'s CB) could not come and is taken as 0.';

/**
 * def.rebuildDump (the Branch Library's recorder, generic/dumpjob.js): the power-on dump that lost its F0 on the way
 * (it then comes as running-status messages, lostF0Reader), rebuilt from the short messages; else null.
 */
export function rebuildDump(shorts) {
  const r = T.lostF0Reader();
  for (const m of shorts) {
    const got = r.push(m);
    if (got) return { msgs: [T.encodeDump(got.mem)], note: got.lostLast ? LOST_LAST : '' };
  }
  return null;
}

/** def.sendQuestion (the Branch Library's send): a memory goes only to a unit in receive mode ("rE"). */
export function sendQuestion(msgs) {
  const n = msgs.filter((m) => T.isDump(m)).length;
  if (!n) return null;
  return {
    title: 'Send to the TherapSID',
    text: `First put the TherapSID in receive mode: switch it off, hold PRESET UP, switch it on, let go at "rE".${n > 1 ? ` Select one memory: it takes one per receive mode (${n} are selected).` : ''}`,
    more: 'The memory replaces every preset and setting (the unit keeps its own MIDI channels); the unit writes it and restarts (about 15 s). Let go of PRESET UP as soon as "rE" shows: held on, it writes again. Send nothing else to it until it restarts. Left in "rE" without a send, it is safe to switch off.',
  };
}

/** Wait for the memory the unit sends from its panel (SEND_STEPS); resolve its 4096 bytes and keep them as the Memory page's. */
export function listenDump(api, { first = 120000 } = {}) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the memory.'));
  api.toast?.(`Waiting for the TherapSID: ${SEND_STEPS}`, 'info', 12000);
  return new Promise((resolve, reject) => {
    let offs = [];
    const stop = () => { offs.forEach((f) => f?.()); offs = []; };
    const timer = setTimeout(() => { stop(); reject(new Error(`Nothing arrived. To send its memory: ${SEND_STEPS}`)); }, first);
    const done = (mem, warn) => {
      clearTimeout(timer); stop();
      api.g?.setObjectData?.('memory', mem);
      if (warn) api.toast?.(warn, 'warn', 10000);
      resolve(mem);
    };
    offs.push(tr.on('sysex', (raw) => {
      if (!T.isDump(raw)) return;
      try { done(T.decodeDump(raw)); } catch (err) { clearTimeout(timer); stop(); reject(err); }
    }));
    // the same dump without its F0 (it then comes as running-status messages): rebuilt
    const lost = T.lostF0Reader();
    offs.push(tr.on('midi', (raw) => {
      const r = lost.push(raw);
      if (r) done(r.mem, r.lostLast ? LOST_LAST : null);
    }));
    // demo mode: the simulated unit sends as if switched on with PRESET DOWN held
    if (tr.sim?.dump && typeof tr._reply === 'function') tr.sim.dump().forEach((m) => tr._reply(m, 300));
  });
}
/** The memory the editor holds (read from the unit or a file), else the unit's dump. */
async function memoryOf(api) {
  const g = api.g;
  if (g?.loadedKeys?.has('memory') && g.objectData.memory?.length === T.MEM_SIZE) return g.objectData.memory;
  return listenDump(api);
}
const heldMemory = (ctx) => (ctx?.loaded?.has('memory') && ctx.data?.memory?.length === T.MEM_SIZE ? ctx.data.memory : null);

// ------------------------------------------------------------------ the settings over the tool's CCs (channel 16)
const versions = new WeakMap(); // g.objectData -> firmware version the unit reported
/** Ask for the settings (CC 19 = 82 twice on channel 16) and read the reply. */
export function readTool(api, { timeout = 2500 } = {}) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to read the settings.'));
  return new Promise((resolve, reject) => {
    const ccs = [];
    let off = null;
    const timer = setTimeout(() => { off?.(); reject(new Error('The TherapSID did not answer the settings request (firmware 2.5 or later answers it).')); }, timeout);
    off = tr.on('midi', (raw) => {
      if (raw[0] !== 0xbf || raw.length < 3) return;
      ccs.push([raw[1], raw[2]]);
      const r = T.readToolReply(ccs);
      if (!r) return;
      clearTimeout(timer); off();
      if (api.g?.objectData) versions.set(api.g.objectData, r.version);
      resolve(r);
    });
    api.send(T.HANDSHAKE);
  });
}

// ------------------------------------------------------------------ the preset: CCs both ways
/** A CC the unit sent (a knob or button on its panel, or a preset loading): the preset's value it stands for. */
export function receivePreset(raw, data, ctx) {
  if ((raw?.[0] & 0xf0) !== 0xb0 || raw.length < 3) return null;
  const c = raw[0] & 15;
  if (c === 15) return null; // channel 16: the settings tool's
  const glob = ctx?.data?.global;
  const out = glob ? glob[T.SETTING.get('chOut').at] - 1 : ch(ctx);
  if (c !== ch(ctx) && c !== out) return null;
  const p = T.CC_PARAMS.get(raw[1]);
  if (!p) return null;
  const d = Uint8Array.from(data);
  const was = readParam(d, p);
  const v = raw[2];
  const now = p.kind === 'switch' ? (v ? 1 : 0) : p.kind === 'filter' ? T.filterModeFromCC(v) : T.fromUnitCC(p.kind, v, was);
  if (now === was) return null;
  writeParam(d, p, now);
  return d;
}
/** Every parameter the unit takes as a CC, for the sound playing (the waveforms last: noise clears the others). */
export function presetCCs(d, channel = 0) {
  const out = [];
  for (const p of T.PRESET_PARAMS) if (p.cc !== undefined && p.kind !== 'switch') out.push(...T.presetCC(p, readParam(d, p), channel));
  for (const p of T.PRESET_PARAMS) if (p.kind === 'switch' && !/noise/.test(p.key)) out.push(...T.presetCC(p, readParam(d, p), channel));
  for (let v = 0; v < 3; v++) { const p = T.PRESET_BY_KEY.get(`v${v}noise`); if (readParam(d, p)) out.push(...T.presetCC(p, 1, channel)); }
  return out;
}

// ------------------------------------------------------------------ the settings page
const SIGNED = (v) => (v > 0 ? `+${v}` : `${v}`);
const STRENGTH = ['Follin', 'Galway', 'Average', 'Strong', 'Extreme'];
const nib = (valid, label, bad) => Array.from({ length: 16 }, (_, i) => [i, i < valid ? label(i) : `${i} (${bad})`]);
const ARMSID = {
  armEmu: { options: nib(3, (i) => ['Auto detect', '6581', '8580'][i], 'as Auto detect'), help: 'Set at power-on; each preset\'s SID model (85 / 65) then sets it while the unit runs, and the tool\'s read shows that.' },
  armAdsr: { options: nib(2, (i) => ['Not fixed', 'Fixed'][i], 'fixed'), help: 'The whole byte may hold 0-17 (slot 2 Fixed with slot 1 0 or 1); a larger value is reset at power-on.' },
  arm6581s: { options: nib(15, (i) => `${SIGNED(i - 7)} ${STRENGTH[Math.round((i * 4) / 14)]}`, 'not sent: the chip keeps its own') },
  arm6581l: { options: nib(3, (i) => `${[150, 215, 310][i]} Hz`, 'not sent: the chip keeps its own') },
  arm8580c: { options: nib(7, (i) => `${[12000, 9500, 7600, 6000, 4800, 3800, 3000][i]} Hz`, 'not sent: the chip keeps its own') },
  arm8580l: { options: nib(7, (i) => `${[30, 45, 65, 100, 150, 220, 330][i]} Hz`, 'not sent: the chip keeps its own') },
};
function setAdsr(d, at, slot, v) {
  let lo = d[at] & 15, hi = d[at] >> 4;
  if (slot) hi = v ? 1 : 0; else lo = v & 15;
  if (hi) lo = Math.min(1, lo);
  d[at] = (hi << 4) | lo;
}
const calText = (v) => {
  const x = v - 0x7f;
  const hex = Math.abs(x).toString(16).toUpperCase().padStart(2, '0');
  return `${x === 0 ? '' : x < 0 ? '-' : '+'}${hex}${v === 0xff ? ' (used as +7F)' : ''}`;
};
const PARTS = [['chMaster', 'master', 'Master'], ['chV1', 'v1', 'Voice 1'], ['chV2', 'v2', 'Voice 2'], ['chV3', 'v3', 'Voice 3']];
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]);

function settingParam(key, extra = {}) {
  const s = T.SETTING.get(key);
  return { key, label: s.label, offset: s.at, min: s.min, max: s.max, setting: key, ...extra };
}
export const SETTING_PARAMS = [
  settingParam('preset', { group: 'Preset and volume', control: 'list', ...programList({ object: 'preset', values: Array.from({ length: 99 }, (_, i) => i + 1), label: pp2, slot: (v) => [0, v - 1] }),
    help: 'The preset playing: the unit keeps each one it loads and starts with it. Sent as a program change.' }),
  settingParam('volume', { group: 'Preset and volume', control: 'list', options: Array.from({ length: 15 }, (_, i) => [i + 1, `${Math.trunc((i + 2) * 6.25)}%`]),
    help: 'Also hold FILTER MODE and turn ARP SCRUB.' }),
  ...PARTS.map(([key, section]) => settingParam(key, { group: 'MIDI channels', section, options: CHANNELS, control: 'list' })),
  settingParam('chOut', { group: 'MIDI channels', options: CHANNELS, control: 'list', help: 'Where the knobs, buttons, LFOs and arpeggiator go out.' }),
  settingParam('bendUp', { group: 'Pitch bend range', control: 'knob', format: (v) => `${v} st` }),
  settingParam('bendDown', { group: 'Pitch bend range', control: 'knob', format: (v) => `${v} st` }),
  ...['mwLfo1', 'atLfo2', 'velLfo3', 'sendLfo', 'sendArp', 'pwLimit', 'noArp1'].map((key) => settingParam(key, { group: 'Options', options: OFF_ON, control: 'switch',
    help: { sendLfo: 'The LFOs go out as CC 56-58.', pwLimit: 'Keeps the pulse width away from the silent ends.', mwLfo1: 'The mod wheel adds to LFO 1\'s depth.', atLfo2: 'Aftertouch adds to LFO 2\'s depth.', velLfo3: 'Velocity adds to LFO 3\'s depth.' }[key] })),
  ...[0, 1].flatMap((slot) => T.ARMSID_KEYS.map((key) => {
    const s = T.SETTING.get(key);
    return { key: `${key}${slot}`, label: s.label, group: `ARMSID slot ${slot + 1}`, offset: s.at, bits: 4, shift: 4 * slot, min: 0, max: 15, control: 'list', setting: key,
      options: key === 'armAdsr' && slot ? ARMSID[key].options.slice(0, 2) : ARMSID[key].options,
      ...(key === 'armAdsr' ? { get: (d) => (d[s.at] >> (4 * slot)) & 15, set: (d, v) => setAdsr(d, s.at, slot, v) } : {}),
      help: `${ARMSID[key].help ? `${ARMSID[key].help} ` : ''}For an ARMSID or ARM2SID in socket ${slot + 1}; the six settings are sent together.` };
  })),
  ...[1, 2, 3].flatMap((n) => ['o', 'r'].map((x) => settingParam(`cal${n}${x}`, { group: 'Filter calibration', control: 'knob', format: calText,
    help: `${x === 'o' ? 'Offset' : 'Range'} of SID ${n}'s cutoff (the unit shows the distance from the middle in hex, without the sign).${n === 3 ? ' SID 3: the 3-SID builds only.' : ''} Stored only: set on the unit (ARP MODE + LFO CHAIN held) or sent with the memory.` }))),
];
const SETTING_LAYOUT = [
  { group: 'Preset and volume' },
  { group: 'MIDI channels', rows: [...PARTS.map(([key, , label]) => ({ label, keys: [key] })), { label: 'Output', keys: ['chOut'] }] },
  { group: 'Pitch bend range' }, { group: 'Options' },
  { group: 'ARMSID slot 1' }, { group: 'ARMSID slot 2' },
  { group: 'Filter calibration', rows: [1, 2, 3].map((n) => ({ label: `SID ${n}`, keys: [`cal${n}o`, `cal${n}r`] })) },
];
function sendSetting(p, v, d, ctx) {
  const s = T.SETTING.get(p.setting);
  if (s.key === 'preset') return [[0xc0 | ch(ctx), v - 1]];
  if (s.cc === null) return null; // filter calibration: stored only
  if (T.ARMSID_KEYS.includes(s.key)) return [...T.HANDSHAKE, ...T.armsidCCs(d)];
  return [...T.HANDSHAKE, ...T.settingCCs(s, d[s.at])];
}
export function settingsCCs(d) {
  const out = [...T.HANDSHAKE];
  for (const s of T.SETTINGS) if (s.cc !== null && !T.ARMSID_KEYS.includes(s.key)) out.push(...T.settingCCs(s, d[s.at]));
  return [...out, ...T.armsidCCs(d)];
}

// ------------------------------------------------------------------ the memory page
const MEM_PARAMS = [
  { key: 'cookie', label: 'Cookie', group: 'Format', offset: 0, size: 2, min: 0, max: 65535, readOnly: true, get: (d) => T.cookieOf(d), set: () => {},
    format: (v) => (v === T.COOKIE ? `${v} (valid)` : `${v} (the unit resets its settings)`), help: 'Bytes 0000-0001: 19028 (4A54) marks a memory the unit has set up.' },
  { key: 'version', label: 'Format version', group: 'Format', offset: 2, size: 2, min: 0, max: 65535, readOnly: true, get: (d) => T.versionOf(d), set: () => {},
    format: (v) => (v === T.FORMAT_VERSION ? `${v} (firmware 4.0)` : `${v} (converted at power-on)`), help: 'Bytes 0002-0003.' },
  ...[0, 1, 2, 3, 4].map((i) => ({ key: `unused${i}`, label: `Byte 00${(0x20 + i).toString(16).toUpperCase()}`, group: 'Unused bytes', offset: 0x20 + i, min: 0, max: 255, input: 'number',
    help: 'Between the settings and the presets: never read.' })),
];
/** An empty memory as firmware 4.0 sets one up: the cookie, version 5, default settings, the editor's init preset. */
export function blankMemory() {
  const mem = new Uint8Array(T.MEM_SIZE);
  mem[0] = T.COOKIE & 0xff; mem[1] = T.COOKIE >> 8; mem[2] = T.FORMAT_VERSION;
  T.putSettings(mem, T.initSettings());
  for (let n = 1; n <= T.PRESETS; n++) T.putPreset(mem, n, T.initPreset());
  return mem;
}

// ------------------------------------------------------------------ translators
const FAMILY = 'twisted-electrons-therapsid';
const MEM_FAMILY = 'twisted-electrons-therapsid-memory';
const un = (v, max = 255) => Math.round((v / max) * 1000) / 1000;
const LFO_WAVE = { 1: 'square', 2: 'triangle', 3: 'saw', 4: 'sample-hold' };
const FILTER_TYPE = { 0: 'lpf', 1: 'bpf', 2: 'hpf' };
function presetToCommon(d) {
  const v = (k) => readParam(d, T.PRESET_BY_KEY.get(k));
  const osc = [];
  for (let x = 0; x < 3; x++) {
    const wave = v(`v${x}noise`) ? 'noise' : v(`v${x}saw`) ? 'saw' : v(`v${x}pulse`) ? 'square' : v(`v${x}tri`) ? 'triangle' : null;
    if (!wave) continue;
    osc.push({ wave, coarse: Math.min(24, v(`v${x}tune`)) - 12, fine: T.fineCents(d[4 + x]), pulseWidth: un(d[9 + x]), sync: !!v(`v${x}sync`), level: 1 });
  }
  const env = { attack: un(v('v0a'), 15), decay: un(v('v0d'), 15), sustain: un(v('v0s'), 15), release: un(v('v0r'), 15) };
  const lfo = [0, 1, 2].map((l) => ({ wave: LFO_WAVE[v(`l${l}shape`)] || 'triangle', rate: un(d[21 + l]), depth: un(d[24 + l]) }));
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: 'mono', portamento: { on: v('v0glide') > 0, time: un(Math.min(63, v('v0glide')), 63) } },
    osc,
    mix: { ring: [0, 1, 2].some((x) => v(`v${x}ring`)) ? 1 : 0 },
    filter: { type: FILTER_TYPE[v('fmode')] || 'lpf', cutoff: un(d[38]), resonance: un(v('reso'), 15) },
    amp: { env },
    lfo,
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d.subarray(0, T.OBJ_SIZE)), match: hashBytes(d.subarray(0, T.OBJ_SIZE)) },
  };
}
function presetFromCommon(c, base) {
  const d = base?.length === T.OBJ_SIZE ? Uint8Array.from(base) : T.initPreset();
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.preset) { d.set(fromBase64(c.extra.preset).subarray(0, T.OBJ_SIZE)); r.mapped.push('the whole preset (same family)'); return { data: d, report: r }; }
  const set = (k, x) => writeParam(d, T.PRESET_BY_KEY.get(k), x);
  const byte = (x) => Math.max(0, Math.min(255, Math.round((x ?? 0) * 255)));
  const nibble = (x) => Math.max(0, Math.min(15, Math.round((x ?? 0) * 15)));
  const oscs = (c?.osc || []).filter((o) => o && o.on !== false);
  for (let x = 0; x < 3; x++) {
    for (const [w] of T.WAVES) set(`v${x}${w}`, 0);
    const o = oscs[x];
    if (!o) continue;
    const w = /noise/.test(o.wave || '') ? 'noise' : /saw/.test(o.wave || '') ? 'saw' : /pulse|square/.test(o.wave || '') ? 'pulse' : /tri|sine/.test(o.wave || '') ? 'tri' : 'saw';
    if (!/noise|saw|pulse|square|tri|sine/.test(o.wave || '')) r.approximated.push(`${o.wave || 'a wave'} -> saw (voice ${x + 1})`);
    set(`v${x}${w}`, 1);
    if (Number.isFinite(o.coarse)) { const t = Math.round(o.coarse); set(`v${x}tune`, Math.max(0, Math.min(24, t + 12))); if (Math.abs(t) > 12) r.approximated.push(`voice ${x + 1} pitch beyond an octave`); }
    if (Number.isFinite(o.fine)) d[4 + x] = Math.max(0, Math.min(255, Math.round(((o.fine / 100) + 0.5) * 255)));
    if (Number.isFinite(o.pulseWidth)) d[9 + x] = byte(o.pulseWidth);
    if (o.sync != null) set(`v${x}sync`, o.sync ? 1 : 0);
    r.mapped.push(`oscillator ${x + 1}`);
  }
  if (oscs.length > 3) r.dropped.push(`oscillators 4-${oscs.length}`);
  if (c?.mix?.ring) { set('v0ring', 1); r.mapped.push('ring modulation'); }
  const f = c?.filter || {};
  if (f.type) { const m = { lpf: 0, bpf: 1, hpf: 2 }[f.type]; set('fmode', m ?? 0); if (m === undefined) r.approximated.push(`${f.type} -> LP`); }
  if (Number.isFinite(f.cutoff)) { d[38] = byte(f.cutoff); r.mapped.push('cutoff'); }
  if (Number.isFinite(f.resonance)) { set('reso', nibble(f.resonance)); r.mapped.push('resonance'); }
  if (f.env && Object.keys(f.env).length) r.dropped.push('filter envelope (no envelope moves the filter; an LFO on Env 3 can)');
  const e = c?.amp?.env || {};
  for (let x = 0; x < 3; x++) for (const [k, s] of [['attack', 'a'], ['decay', 'd'], ['sustain', 's'], ['release', 'r']]) if (Number.isFinite(e[k])) set(`v${x}${s}`, nibble(e[k]));
  if (Object.keys(e).length) r.mapped.push('amp envelope (each voice\'s ADSR)');
  const pm = c?.voice?.portamento;
  if (pm) { for (let x = 0; x < 3; x++) set(`v${x}glide`, pm.on === false ? 0 : Math.max(0, Math.min(63, Math.round((pm.time ?? 0) * 63)))); r.mapped.push('glide'); }
  if (c?.voice?.mode && c.voice.mode !== 'mono') r.approximated.push(`${c.voice.mode} -> mono (paraphonic and fat modes are set on the unit)`);
  (c?.lfo || []).slice(0, 3).forEach((l, i) => {
    if (!l) return;
    if (Number.isFinite(l.rate)) d[21 + i] = byte(l.rate);
    if (Number.isFinite(l.depth)) d[24 + i] = byte(l.depth);
    if (l.wave) set(`l${i}shape`, { square: 1, pulse: 1, triangle: 2, sine: 2, saw: 3, 'sample-hold': 4 }[l.wave] ?? 2);
    r.mapped.push(`LFO ${i + 1}`);
  });
  if (c?.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('effects (the TherapSID has none)');
  return { data: d, report: tidy(r) };
}
function memToCommon(d) {
  return { model: COMMON_MODEL, kind: 'bank', name: 'TherapSID memory (99 presets, settings)', extra: { family: MEM_FAMILY, model: MEM_FAMILY, memory: toBase64(d), match: hashBytes(d) } };
}
function memFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === MEM_FAMILY && c.extra.memory) { r.mapped.push('the whole memory (same family)'); return { data: fromBase64(c.extra.memory).slice(0, T.MEM_SIZE), report: r }; }
  const d = base?.length === T.MEM_SIZE ? Uint8Array.from(base) : blankMemory();
  if (c?.kind === 'patch') {
    const p = presetFromCommon(c, T.presetOf(d, 1));
    T.putPreset(d, 1, p.data);
    return { data: d, report: tidy({ ...p.report, mapped: ['preset 01', ...p.report.mapped] }) };
  }
  r.dropped.push('a memory of another model (it does not translate)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function demoMemory() {
  const mem = blankMemory();
  const P = (n, edit) => { const d = T.initPreset(); edit(d); T.putPreset(mem, n, d); };
  const set = (d, k, v) => writeParam(d, T.PRESET_BY_KEY.get(k), v);
  P(1, (d) => { set(d, 'v1saw', 1); set(d, 'v1fine', 140); set(d, 'cutoff', 150); set(d, 'reso', 6); });
  P(2, (d) => { set(d, 'v0saw', 0); set(d, 'v0pulse', 1); set(d, 'v0pw', 60); set(d, 'v1pulse', 1); set(d, 'v1tune', 0); set(d, 'cutoff', 90); set(d, 'reso', 10); set(d, 'v0s', 4); set(d, 'v0d', 9); set(d, 'l0shape', 2); set(d, 'l0rate', 40); set(d, 'l0depth', 60); set(d, 'map0_0', 1); });
  P(3, (d) => { set(d, 'v0saw', 0); set(d, 'v0tri', 1); set(d, 'arpMode', 1); set(d, 'arpRate', 120); set(d, 'arpRange', 1); });
  P(4, (d) => { set(d, 'v1saw', 1); set(d, 'v1sync', 1); set(d, 'v1tune', 19); set(d, 'l1shape', 5); set(d, 'l1depth', 200); set(d, 'map1_4', 1); set(d, 'fmode', 2); });
  P(5, (d) => { set(d, 'v0saw', 0); set(d, 'v0noise', 1); set(d, 'v0a', 0); set(d, 'v0d', 6); set(d, 'v0s', 0); set(d, 'fmode', 1); set(d, 'reso', 12); set(d, 'model', 1); });
  return mem;
}
function simulate() {
  const st = { mem: demoMemory(), tool: false, last: [0, 0] };
  st.set = T.settingsOf(st.mem);
  st.preset = T.presetOf(st.mem, st.mem[4] || 1);
  const echo = (d) => {
    const out = [];
    for (const p of T.PRESET_PARAMS) if (p.cc !== undefined && p.kind !== 'switch' && p.kind !== 'filter') out.push([0xb0 | (st.set[2] - 1), p.cc, T.LOAD_ECHO[p.kind](readParam(d, p))]);
    return out;
  };
  return {
    state: st,
    handle(b) {
      if (b[0] === 0xf0) {
        if (b[1] === 0x2d && [0x4e, 0x50, 0x51].includes(b[2])) st.asid = true; // a register frame: ASID mode ("AS")
        if (T.isAnyDump(b)) { const { mem: m } = T.readDump(b); m[T.IN_CH_AT] = st.mem[T.IN_CH_AT]; m[T.OUT_CH_AT] = st.mem[T.OUT_CH_AT]; st.mem = m; st.set = T.settingsOf(m); st.preset = T.presetOf(m, m[4] || 1); }
        return [];
      }
      const kind = b[0] & 0xf0, c = (b[0] & 15) + 1;
      if (kind === 0xc0 && c === st.set[1]) {
        const n = b[1] + 1 > T.PRESETS ? 1 : b[1] + 1;
        st.mem[4] = n; st.set[0] = n; st.preset = T.presetOf(st.mem, n);
        return echo(st.preset);
      }
      if (kind !== 0xb0) return null;
      const [, cc, v] = b;
      if (c === 16 && st.last[0] === 19 && st.last[1] === 82 && cc === 19 && v === 82) { st.tool = true; st.last = [cc, v]; return T.toolReply(st.set); }
      st.last = [cc, v];
      if (c === 16 && st.tool) { T.toolWrite(st.set, cc, v); T.putSettings(st.mem, st.set); return []; }
      if (![st.set[1], st.set[10], st.set[11], st.set[12]].includes(c)) return null;
      if (st.asid) return []; // in ASID mode the knob CCs remix the tune, not the preset
      const p = T.CC_PARAMS.get(cc);
      if (!p) return [];
      const now = p.kind === 'switch' ? (v ? 1 : 0) : p.kind === 'filter' ? T.filterModeFromCC(v) : T.FROM_CC[p.kind](v);
      writeParam(st.preset, p, now);
      return [];
    },
    /** Switched on with PRESET DOWN held: the whole memory. */
    dump: () => [T.encodeDump(st.mem)],
  };
}

// ------------------------------------------------------------------ the definition
const presetSlots = {
  label: 'Presets', banks: [[0, 'Presets']], count: T.PRESETS, slotLabel: (b, i) => pp2(i + 1),
  fetch: async (api, b, i) => T.presetOf(await memoryOf(api), i + 1),
  recall: (b, i, ctx) => [0xc0 | ch(ctx), i],
  store: (b, i, ctx, data) => {
    const mem = heldMemory(ctx);
    if (!mem) throw new Error('Get the memory first (Memory page): Store sends the whole memory with this preset in it.');
    const bad = T.memoryProblems(mem);
    if (bad.length) throw new Error(`The memory held is not one to send: ${bad.join('; ')}.`);
    T.putPreset(mem, i + 1, data);
    return T.encodeDump(mem);
  },
  storeQuestion: (b, i) => `Store into preset ${pp2(i + 1)}: the editor sends the whole memory it holds, with this preset in it (the rest as last read). ${RECEIVE_STEPS}`,
  writable: () => true,
  scannable: () => false, // presets have no names
  note: () => 'Edit reads the presets from the memory the editor holds (else it waits for the unit\'s dump). Play sends a program change; Store sends the whole memory.',
};

export default {
  simulate,
  unitSetup: [
    { name: 'Send mode', value: 'SE', where: '{power} Switch on holding PRESET {down} DOWN', need: 'reading its memory.', more: 'It sends its whole memory (about 9 s), then starts.' },
    { name: 'Receive mode', value: 'rE', where: '{power} Switch on holding PRESET {up} UP, let go at rE', need: 'storing presets.', more: 'Held on, it would write again.' },
  ],
  credits: { text: 'Twisted Electrons published the source of the TherapSID. We used it for reference and checking only; no code was copied. Thank you.', link: 'TherapSID', href: 'https://github.com/twistedelectrons/TherapSID' },
  coverage: 'Edits every value of the TherapSID\'s presets (firmware 4.0), live by CC where the unit takes CCs. Reads and writes its whole memory (the panel\'s send and receive) and its settings. Plays SID tunes on its chips by ASID. Checked on hardware.',
  sysex: { manufacturer: [T.DUMP_ID] },
  minGap: 2,
  recognise: (raw) => T.isAnyDump(raw), // a firmware 1.x dump (8003 bytes) too: read as 4.0 takes it
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === T.DUMP_ID,
  isRequest: () => false,
  deviceIds: ['twisted-electrons-therapsid'],
  panelDump: { text: SEND_STEPS.replace(/\.$/, ''), quiet: 3000, expect: 1 }, // the library adds the full stop
  rebuildDump, // a power-on dump that lost its F0 (running-status CCs) is recorded all the same
  sendQuestion, // the Branch Library asks for receive mode ("rE") before a memory goes
  // SID tunes the user loads, played by our own player on the unit's chips (ASID, row 73d); loaded when opened
  pages: [{
    key: 'asid', label: 'ASID player', icon: '♫',
    view: (root, g) => {
      let v = null, gone = false;
      import('./twisted-electrons-therapsid-asid-page.js').then((m) => { if (!gone) v = m.asidView(root, g); }).catch((err) => g.error(err, 'ASID player page'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
  describe: (raw) => {
    if (raw?.[0] === 0xf0 && raw[1] === 0x2d) return describeAsid(raw);
    if (!T.isAnyDump(raw)) return null;
    const from = T.dumpOrigin(raw);
    return `TherapSID memory (99 presets and the settings)${from ? `: ${from}, read as firmware 4.0 converts it` : ''}`;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (!T.isAnyDump(m)) return [];
    const { mem, from, old } = T.readDump(m);
    const was = old || from !== T.FORMAT_VERSION; // older: converted as firmware 4.0 does, and sent so
    return [
      { key: `${i}:memory`, label: 'Whole memory', name: was ? `converted from ${T.dumpOrigin(m)}` : '', object: 'memory', data: mem, msgs: [was ? T.encodeDump(mem) : m] },
      { key: `${i}:settings`, label: 'Settings', name: old ? 'defaults (a 1.x memory has none)' : '', object: 'global', data: T.settingsOf(mem), msgs: [] },
      ...Array.from({ length: T.PRESETS }, (_, n) => ({ key: `${i}:${n + 1}`, label: `Preset ${pp2(n + 1)}`, name: '', object: 'preset', data: T.presetOf(mem, n + 1), msgs: [] })),
    ];
  }),
  objects: [
    {
      key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', size: T.OBJ_SIZE, init: T.initPreset, params: T.PRESET_PARAMS, cols: 3, layout: T.PRESET_LAYOUT,
      name: () => '',
      fetchOnOpen: false,
      readNeedsButton: PANEL_SEND, // device tests: the read waits for the panel's dump
      fetch: async (api) => { const mem = await memoryOf(api); return T.presetOf(mem, Math.max(1, Math.min(T.PRESETS, mem[4] || 1))); },
      note: 'Knobs and buttons with a CC change the sound playing; the rest is stored only and reaches the unit with Store (the whole memory).',
      groupInfo: {
        'LFO destinations': { note: 'Which knobs each LFO moves (on the unit: turn the knob, then press LFO CHAIN 1-3). Stored only.' },
        'Stored format': { table: true, note: 'Bits no control sets: kept as they are.' },
      },
      sendParam: (p, v, d, ctx) => T.presetCC(p, v, ch(ctx)),
      sendAll: { label: 'Send by CC (the sound playing)', title: 'Every value the unit takes as a CC; the stored-only ones need Store', build: (d, ctx) => presetCCs(d, ch(ctx)) },
      receive: receivePreset,
      slots: presetSlots,
      toCommon: presetToCommon, fromCommon: presetFromCommon,
    },
    {
      key: 'global', page: 'Settings', icon: '⚙', label: 'Settings', size: T.SETTINGS_SIZE, init: T.initSettings, params: SETTING_PARAMS, cols: 3, layout: SETTING_LAYOUT,
      name: () => '',
      fetch: async (api) => {
        const d = Uint8Array.from(api.data);
        const r = await readTool(api);
        for (const [k, v] of r.values) d[T.SETTING.get(k).at] = v;
        const mem = api.g?.loadedKeys?.has('memory') ? api.g.objectData.memory : null;
        if (mem?.length === T.MEM_SIZE) for (const s of T.SETTINGS) if (s.cc === null) d[s.at] = mem[s.addr];
        return d;
      },
      note: (ctx) => {
        const v = ctx?.data && versions.get(ctx.data);
        return `${v ? `Firmware ${v}. ` : ''}Read and written over CCs on channel 16 (as the maker's tool); the preset at power-on by program change. The filter calibration (and the preset at power-on) come from the memory held.`;
      },
      groupInfo: {
        'MIDI channels': { note: 'Master plays the whole preset; a voice channel plays that voice alone (not in paraphonic or F5). Change the editor\'s channel to the master\'s.' },
        'ARMSID slot 1': { note: 'For ARMSID / ARM2SID chips; written at power-on and with 8580 filter low.' },
      },
      sendParam: sendSetting,
      sendAll: { label: 'Send (CC)', title: 'Every setting the tool sets (not the filter calibration)', build: (d) => settingsCCs(d) },
      actions: [
        { label: 'Send with the memory...', title: 'Every setting, the filter calibration too: the whole memory the editor holds, with these settings in it (the unit keeps its own MIDI channels)',
          disabled: (g) => (heldMemory(g.ctx) ? null : 'Get the memory first (Memory page)'),
          run: async (api) => {
            const mem = heldMemory(api.ctx);
            if (!mem) return;
            if (!(await api.confirm('Send with the memory', `The settings go with the whole memory the editor holds. ${RECEIVE_STEPS}`))) return;
            T.putSettings(mem, api.data);
            api.send(T.encodeDump(mem));
            api.toast('Memory sent: the TherapSID writes it and restarts.', 'good');
          } },
      ],
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 4, section: (i) => PARTS[i][1], partLabel: (i) => PARTS[i][2],
        columns: [{ label: 'MIDI channel', params: ['MIDI channel'], role: 'channel' }],
        channels: CHANNELS,
        note: 'Master plays the whole preset; Voice 1-3 each play one voice of it (not in paraphonic or F5 more voices).',
      },
    },
    {
      key: 'memory', page: 'Memory', icon: '▤', label: 'Memory', size: T.MEM_SIZE, init: blankMemory, params: MEM_PARAMS, cols: 2,
      name: () => '',
      notLive: true,
      fetchOnOpen: false,
      readNeedsButton: PANEL_SEND,
      fetch: (api) => listenDump(api),
      note: `Get waits for the unit: ${SEND_STEPS} The presets and settings in it are edited on their pages; Store and Send write it all back.`,
      sendAll: { label: 'Send to the TherapSID', title: 'The whole memory (the unit keeps its own MIDI channels)',
        question: () => `Send the whole memory: every preset and setting on the TherapSID is replaced. ${RECEIVE_STEPS}`,
        build: (data) => { const bad = T.memoryProblems(data); if (bad.length) throw new Error(`Not sent: ${bad.join('; ')}.`); return T.encodeDump(data); } },
      toSyx: (data) => T.encodeDump(data),
      fromSyx: (msgs) => { for (const m of msgs) if (T.isAnyDump(m)) return T.readDump(m).mem; return null; }, // older: converted as 4.0 does
      toCommon: memToCommon, fromCommon: memFromCommon,
    },
  ],
};

export const _test = { simulate, demoMemory, presetToCommon, presetFromCommon, memToCommon, memFromCommon, sendSetting, presetSlots, SETTING_PARAMS };
