// Korg opsix (and opsix mkII / SE / module: one MIDI-CI family, 61 01): the MIDI editor and the program editor.
// Research and plan: intdocs/OPSIX_PLAN.md; device notes: docs/devices/korg-opsix.md.
//
// What MIDI carries (USB MIDI and DIN alike; the opsix OS's MIDI router takes both):
//   CC 102-107 OP1-6 level, 108-113 OP1-6 ratio, 70 algorithm, 73 attack, 79 decay / release, 74 cutoff, 71 resonance,
//   81-83 FX1-3 (each effect's first parameter), 65 glide mode, 5 glide time   (the 22 panel parameters)
//   CC 0 / 32 + PC 0-99: the 500 programs (bank MSB 0, LSB 0-4)
//   MIDI-CI Property Exchange (read only): the 22 values with the unit's own display text (X-ProgramEdit), the 500
//     program names (ProgramList), the current program (ChannelList), subscriptions to their changes
//   a Yamaha DX7 32-voice bulk (F0 43 0n 09 20 00 ... 4104 bytes): 32 programs from the selected one, after YES on
//     the panel ("Import SysEx?")
//   universal SysEx: identity, master volume, master fine / coarse tuning
// Programs, favourites and global settings travel only over the opsix's USB network link (Korg's Sound Librarian),
// not over MIDI: the program editor (korg-opsix-program.js) works on the files Korg's apps save.

import { h, toast, confirmDialog, pickFiles, splitSysex } from '../../core/ui/dom.js';
import { unit, fromUnit, bipolar, fromBipolar, emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { programList } from '../generic/program-list.js';
import { PANEL, TEXTS, ALGORITHMS } from './korg-opsix-data.js';
import * as CI from './korg-opsix-ci.js';
import { graphOf, presetSpec, algorithmSvg, ALG_TITLE } from './korg-opsix-draw.js';
import { programObject, readFile as readProgramFile } from './korg-opsix-program.js';

// ------------------------------------------------------------------ the 22 panel parameters
const KEYS = ['lvl1', 'lvl2', 'lvl3', 'lvl4', 'lvl5', 'lvl6', 'attack', 'decay', 'ratio1', 'ratio2', 'ratio3', 'ratio4', 'ratio5', 'ratio6',
  'cutoff', 'resonance', 'algorithm', 'fx1', 'fx2', 'fx3', 'glideMode', 'glideTime'];
export const PANEL_SIZE = 24; // 22 CC values, then the current program 0-499 (two bytes)
const PROGRAM_AT = 22;
const IDX = Object.fromEntries(KEYS.map((k, i) => [k, i]));
const textOf = (i, v) => TEXTS[PANEL[i].table][v];
// the text the unit showed last for a value whose text depends on the program (FX depths: the effect's first
// parameter; ratios in FIXED mode: Hz), from MIDI-CI reads and notifications: index -> {v, text}
const lastShown = new Map();
const LABELS = {
  attack: 'Attack', decay: 'Decay/Release', cutoff: 'Cutoff', resonance: 'Resonance', algorithm: 'Algorithm', glideMode: 'Glide Mode', glideTime: 'Glide Time',
  fx1: 'FX1', fx2: 'FX2', fx3: 'FX3',
};
const HELP = {
  lvl: 'Operator level (the panel\'s level slider, CC %CC%).',
  ratio: 'Operator ratio (the panel\'s ratio knob, CC %CC%). In FIXED frequency mode the same knob sets the frequency: the unit\'s own text is shown after a read.',
  attack: 'Attack of all operators, as an offset (HOME/ALGO page, CC 73).',
  decay: 'Decay / release of all operators, as an offset (HOME/ALGO page, CC 79).',
  cutoff: 'Filter cutoff (CC 74). The texts are the opsix\'s own for its standard filters; MS-20 and Polysix types range 12.98 Hz-21.10 kHz.',
  resonance: 'Filter resonance (CC 71).',
  algorithm: 'Algorithm 1-40 or User (CC 70; the Algorithm tab shows every diagram).',
  fx: 'The first parameter of effect %N% (HOME/ALGO page, CC %CC%): what it sets and its text depend on the effect type. The unit\'s own text is shown after a read.',
  glideMode: 'Glide Off, Legato (only between joined notes) or On (CC 65).',
  glideTime: 'Glide time (CC 5).',
};

const unitText = (u) => (u === '%' ? '%' : u ? ` ${u}` : '');
function panelParam(key, i) {
  const P = PANEL[i];
  const base = { key, offset: i, min: 0, max: 127, cc: P.cc, send: (v, ctx) => [0xb0 | ((ctx?.channel ?? 0) & 15), P.cc, v & 127] };
  const op = /^(lvl|ratio)(\d)$/.exec(key);
  if (op) {
    const n = op[2];
    const isLvl = op[1] === 'lvl';
    return {
      ...base, label: `OP${n} ${isLvl ? 'Level' : 'Ratio'}`, group: 'Operators', control: isLvl ? 'fader' : 'knob',
      help: HELP[op[1]].replace('%CC%', P.cc),
      format: (v) => (isLvl ? `${textOf(i, v)}%` : (lastShown.get(i)?.v === v ? lastShown.get(i).text : textOf(i, v))),
    };
  }
  if (key === 'algorithm') {
    return { ...base, label: LABELS[key], group: 'Home', max: 40, options: Array.from({ length: 41 }, (_, v) => [v, textOf(i, v)]), help: HELP.algorithm };
  }
  if (key === 'glideMode') {
    // the unit takes 0-42 Off, 43-85 Legato, 86-127 On (checked on OS 3.1.2) and sends 0 / 64 / 127
    return { ...base, label: LABELS[key], group: 'Voice', options: [[0, 'Off'], [64, 'Legato'], [127, 'On']], help: HELP.glideMode };
  }
  if (/^fx\d$/.test(key)) {
    const n = key[2];
    return {
      ...base, label: LABELS[key], group: 'Home', help: HELP.fx.replace('%N%', n).replace('%CC%', P.cc),
      format: (v) => (lastShown.get(i)?.v === v ? lastShown.get(i).text : String(v)),
    };
  }
  return {
    ...base, label: LABELS[key], group: key === 'cutoff' || key === 'resonance' ? 'Filter' : key === 'glideTime' ? 'Voice' : 'Home',
    help: HELP[key], format: (v) => `${textOf(i, v)}${unitText(P.unit)}`,
  };
}

/** The program select (bank select MSB 0, LSB 0-4, PC 0-99) for program n (0-499). */
export function programChange(ch, n) {
  const c = ch & 15;
  return [[0xb0 | c, 0, 0], [0xb0 | c, 32, Math.floor(n / 100)], [0xc0 | c, n % 100]];
}
export const programLabel = (n) => String(n + 1).padStart(3, '0');
const PROGRAM_LIST = { object: 'panel', count: 500, slot: (v) => [Math.floor(v / 100), v % 100], label: programLabel };

export const PANEL_PARAMS = [
  ...KEYS.map(panelParam),
  {
    key: 'program', label: 'Program', group: 'Program', offset: PROGRAM_AT, size: 2, min: 0, max: 499, ...programList(PROGRAM_LIST),
    send: (v, ctx) => programChange(ctx?.channel ?? 0, v),
    help: 'The program the opsix plays (bank select + program change). Its 22 panel values are read again when it changes.',
  },
];
for (const p of PANEL_PARAMS) p.section = 'panel';

export function initPanel() {
  const d = new Uint8Array(PANEL_SIZE);
  PANEL.forEach((p, i) => { d[i] = p.def; });
  d[IDX.algorithm] = 0;
  return d;
}

/** The CC value for what X-ProgramEdit reports ({value, displayValue}): the value whose text is the one shown (the
 *  unit's own scale differs from the CC's for Algorithm and Glide Mode), else the value itself. */
export function ccFromShown(i, value, text) {
  const key = KEYS[i];
  if (key === 'glideMode') return { Off: 0, Legato: 64, On: 127 }[text] ?? (value >= 86 ? 127 : value >= 43 ? 64 : 0);
  if (key === 'algorithm') {
    if (text === 'User') return 40;
    const n = Number(text);
    return Number.isInteger(n) && n >= 1 && n <= 40 ? n - 1 : Math.min(40, Math.round((value * 40) / 127));
  }
  const v = Math.max(0, Math.min(127, value | 0));
  if (/^fx/.test(key) || text == null) return v;
  if (textOf(i, v) === text) return v;
  let best = null;
  for (let x = 0; x < 128; x++) if (textOf(i, x) === text && (best === null || Math.abs(x - v) < Math.abs(best - v))) best = x;
  return best ?? v;
}

/** Panel data from X-ProgramEdit's currentValues (and the current program from ChannelList's bankPC). */
export function panelFromPe(values, bankPC = null, base = initPanel()) {
  const d = Uint8Array.from(base);
  for (const [i, x] of (values || []).entries()) {
    const at = PANEL.findIndex((p) => p.name === x.name);
    const k = at >= 0 ? at : i;
    if (k >= 22) continue;
    d[k] = ccFromShown(k, x.value, x.displayValue);
    lastShown.set(k, { v: d[k], text: `${x.displayValue}${x.displayUnit ? unitText(x.displayUnit) : ''}` });
  }
  if (Array.isArray(bankPC)) {
    const n = (bankPC[1] | 0) * 100 + (bankPC[2] | 0);
    d[PROGRAM_AT] = (n >> 8) & 0xff;
    d[PROGRAM_AT + 1] = n & 0xff;
  }
  return d;
}

const programOf = (d) => (d[PROGRAM_AT] << 8) | d[PROGRAM_AT + 1];

/** Read the panel values and the current program over MIDI-CI. */
async function fetchPanel(api) {
  const { body: ch } = await CI.peGet(api, { resource: 'ChannelList' }).catch(() => ({ body: null }));
  const { body } = await CI.peGet(api, { resource: 'X-ProgramEdit' });
  return panelFromPe(body?.currentValues, ch?.[0]?.bankPC, api.g.objectData.panel || initPanel());
}

// ------------------------------------------------------------------ following the unit (MIDI-CI subscriptions)
/** Subscribe to the current program, its 22 values and the program names; apply what the unit reports. */
async function follow(api) {
  const g = api.g;
  if (g.opsixFollow) return;
  const s = await CI.ciSession(api);
  const ids = {};
  for (const resource of ['ChannelList', 'X-ProgramEdit', 'ProgramList']) {
    s.rid = (s.rid + 1) & 0x7f;
    const rid = s.rid;
    try {
      const res = await g.client.request(Uint8Array.from(CI.subscribeMessage(s.me, s.dev, rid, { command: 'start', resource })), {
        match: (_m, raw) => { const p = CI.parseSubscription(raw); return !!p && p.sub === 0x39 && p.rid === rid; }, timeout: 2500,
      });
      const p = CI.parseSubscription(res.raw ?? res);
      if (p?.header?.subscribeId) ids[p.header.subscribeId] = resource;
    } catch { /* not followed: the page reads on demand */ }
  }
  let timer = null;
  let rereading = false;
  const reread = async () => {
    if (rereading) return;
    rereading = true;
    try { g.setObjectData('panel', await fetchPanel(api)); } catch { /* read again on the next change */ } finally { rereading = false; }
  };
  const onMsg = (_m, raw) => {
    const p = CI.parseSubscription(raw);
    if (!p || p.sub !== 0x38 || p.to !== s.me) return;
    if (p.chunk === p.chunks) g.client.send(Uint8Array.from(CI.subscriptionOk(s.me, s.dev, p.rid))).catch(() => {});
    const what = ids[p.header?.subscribeId] || '';
    const cmd = p.header?.command;
    if (cmd === 'notify' || cmd === 'full') {
      if (what === 'ProgramList') { if (!g.opsixNames) g.opsixNames = setTimeout(() => rescanNames(api), 1000); }
      else if (!timer) timer = setTimeout(() => { timer = null; reread(); }, 150);
      return;
    }
    if (cmd !== 'partial' || what !== 'X-ProgramEdit') return;
    let body = null;
    try { body = JSON.parse(new TextDecoder().decode(p.data)); } catch { return; }
    const cur = g.objectData.panel || initPanel();
    const d = Uint8Array.from(cur);
    for (const [i, field, value] of CI.patchEntries(body)) {
      if (i >= 22) continue;
      if (field === 'displayValue') { d[i] = ccFromShown(i, d[i], value); lastShown.set(i, { v: d[i], text: String(value) }); }
      else if (field === 'value' && /^fx/.test(KEYS[i])) d[i] = value & 127;
    }
    if (d.some((x, i) => x !== cur[i])) {
      g.objectData.panel = d;
      // a running motion sequence moves levels many times a second: the page follows four times a second at most
      if (!g.opsixPaint) g.opsixPaint = setTimeout(() => { g.opsixPaint = null; g.emit('object', 'panel'); }, 250);
    }
  };
  g.client.on('unsolicited', onMsg);
  g.opsixFollow = { ids, off: () => g.client.off?.('unsolicited', onMsg) };
}

/** A program was written or renamed on the opsix: read the 500 names again (ten MIDI-CI reads). */
async function rescanNames(api) {
  const g = api.g;
  try {
    for (const bank of [0, 1, 2, 3, 4]) await scanBank(api, bank, (i, name) => g.setSlotName('panel', bank, i, name));
  } catch { /* the names are read again on the next change */ } finally { g.opsixNames = null; }
}

// ------------------------------------------------------------------ program names (MIDI-CI ProgramList)
async function scanBank(api, bank, onName, shouldStop) {
  for (let off = bank * 100; off < bank * 100 + 100; off += 50) {
    if (shouldStop?.()) return;
    const { body } = await CI.peGet(api, { resource: 'ProgramList', offset: off, limit: 50 });
    for (const [k, p] of (Array.isArray(body) ? body : []).entries()) {
      const n = Array.isArray(p.bankPC) ? p.bankPC[1] * 100 + p.bankPC[2] : off + k;
      if (Math.floor(n / 100) === bank) onName(n % 100, String(p.title ?? '').trim());
    }
  }
}

// ------------------------------------------------------------------ DX7 bank import
/** A DX7 32-voice bulk: F0 43 0n 09 20 00, 4096 bytes, checksum, F7 (4104 bytes); {ok, why} */
export function checkDx7Bank(m) {
  if (!m || m.length !== 4104) return { ok: false, why: `${m?.length ?? 0} bytes (a 32-voice DX7 bank is 4104)` };
  if (m[0] !== 0xf0 || m[1] !== 0x43 || (m[2] & 0xf0) !== 0 || m[3] !== 9 || m[4] !== 0x20 || m[5] !== 0 || m[4103] !== 0xf7) return { ok: false, why: 'not a DX7 32-voice bulk (F0 43 0n 09 20 00)' };
  let sum = 0;
  for (let i = 6; i < 6 + 4096; i++) sum += m[i];
  if (((128 - (sum & 127)) & 127) !== m[4102]) return { ok: false, why: 'its checksum is wrong (the opsix says "Unsupported data")' };
  return { ok: true };
}
/** The 32 voice names of a DX7 bank (VMEM: 128 bytes each, the name at 118-127). */
export const dx7BankNames = (m) => Array.from({ length: 32 }, (_, i) => String.fromCharCode(...m.slice(6 + i * 128 + 118, 6 + i * 128 + 128)).replace(/[^\x20-\x7e]/g, ' ').trim());

async function importDx7(api) {
  const files = await pickFiles('.syx,.SYX', false);
  if (!files?.length) return;
  const msgs = splitSysex(await files[0].arrayBuffer());
  const bank = msgs.find((m) => m.length === 4104) || msgs[0];
  const chk = checkDx7Bank(bank);
  if (!chk.ok) { toast(`${files[0].name}: ${chk.why}.`, 'bad', 6000); return; }
  const first = programOf(api.data);
  const last = Math.min(499, first + 31);
  const names = dx7BankNames(bank);
  const ok = await confirmDialog('Send a DX7 bank to the opsix',
    `${files[0].name}: ${names.slice(0, 4).join(', ')}... (32 voices). The opsix converts them into programs ${programLabel(first)}-${programLabel(last)} (the program it is on and the 31 after it), replacing what is there, once you press YES on it ("Import SysEx?"). The PROGRAM knob changes the first program before you press YES.`,
    'Send', true);
  if (!ok) return;
  api.send(bank);
  toast('Sent. Press YES on the opsix to import the 32 voices (NO cancels).', 'info', 12000);
}

// ------------------------------------------------------------------ global (universal SysEx; the unit cannot be read)
const universal = (sub, v14) => [0xf0, 0x7f, 0x7f, 0x04, sub, v14 & 0x7f, (v14 >> 7) & 0x7f, 0xf7];
export const GLOBAL_PARAMS = [
  { key: 'volume', label: 'Master Volume', group: 'Master', offset: 0, size: 2, min: 0, max: 16383, format: (v) => `${Math.round((v / 16383) * 100)}%`, send: (v) => universal(1, v), help: 'Universal SysEx master volume (F0 7F 7F 04 01).' },
  { key: 'fine', label: 'Master Fine Tune', group: 'Master', offset: 2, size: 2, min: 0, max: 16383, format: (v) => { const c = ((v - 8192) / 8192) * 100; return `${c > 0 ? '+' : ''}${c.toFixed(1)} ct`; }, send: (v) => universal(3, v), help: 'Universal SysEx master fine tuning (F0 7F 7F 04 03): -100 to +100 cents around 8192.' },
  { key: 'coarse', label: 'Master Coarse Tune', group: 'Master', offset: 4, min: 0, max: 127, format: (v) => `${v > 64 ? '+' : ''}${v - 64} semi`, send: (v) => universal(4, v << 7), help: 'Universal SysEx master coarse tuning (F0 7F 7F 04 04): semitones around 64.' },
];
const initGlobal = () => Uint8Array.of(0x3f, 0xff, 0x20, 0x00, 64);

// ------------------------------------------------------------------ the panel's translator (Head Library)
const FAMILY = 'korg-opsix-panel';
const ratioOf = (i, v) => { const t = textOf(i, v); if (t.includes('/')) { const [a, b] = t.split('/').map(Number); return a / b; } return Number(t) || 1; };
export const panelTranslator = {
  toCommon(d) {
    const alg = d[IDX.algorithm] < 40 ? ALGORITHMS[d[IDX.algorithm]] : null;
    const carriers = alg ? alg.map(([, out], k) => (out ? k : -1)).filter((k) => k >= 0) : [0];
    return {
      model: COMMON_MODEL, kind: 'patch',
      osc: carriers.map((k) => ({ wave: alg && alg[k][0].some((s) => s !== k + 1) ? 'fm' : 'sine', coarse: Math.round(12 * Math.log2(ratioOf(IDX[`ratio${k + 1}`], d[IDX[`ratio${k + 1}`]]))), level: unit(d[k]) })),
      filter: { type: 'lpf', cutoff: unit(d[IDX.cutoff]), resonance: unit(d[IDX.resonance]) },
      amp: { env: { attack: unit(d[IDX.attack]), decay: unit(d[IDX.decay]), release: unit(d[IDX.decay]) } },
      voice: { mode: d[IDX.glideMode] === 64 ? 'legato' : 'poly', portamento: { on: d[IDX.glideMode] !== 0, time: unit(d[IDX.glideTime]) } },
      extra: { family: FAMILY, panel: Array.from(d.slice(0, 22)), match: Array.from(d.slice(0, 22)).join('.') },
    };
  },
  fromCommon(c, base) {
    const d = Uint8Array.from(base || initPanel());
    const report = emptyReport();
    if (c?.extra?.family === FAMILY && Array.isArray(c.extra.panel)) {
      c.extra.panel.slice(0, 22).forEach((v, i) => { d[i] = v & 127; });
      report.mapped.push('the 22 panel values');
      return { data: d, report };
    }
    if (c?.filter?.cutoff !== undefined) { d[IDX.cutoff] = fromUnit(c.filter.cutoff); report.mapped.push('Cutoff'); }
    if (c?.filter?.resonance !== undefined) { d[IDX.resonance] = fromUnit(c.filter.resonance); report.mapped.push('Resonance'); }
    if (c?.filter?.type && c.filter.type !== 'lpf') report.approximated.push(`Filter type ${c.filter.type}: the panel's cutoff only (the type is in the program)`);
    const env = c?.amp?.env;
    if (env?.attack !== undefined) { d[IDX.attack] = fromBipolar(bipolar(fromUnit(env.attack)), 64, 63); report.approximated.push('Attack (an offset to the operators\' EGs)'); }
    if (env?.release !== undefined || env?.decay !== undefined) { d[IDX.decay] = fromUnit(env.release ?? env.decay); report.approximated.push('Decay/Release (an offset to the operators\' EGs)'); }
    const por = c?.voice?.portamento;
    if (por) { d[IDX.glideMode] = por.on ? (c.voice.mode === 'legato' ? 64 : 127) : 0; if (por.time !== undefined) d[IDX.glideTime] = fromUnit(por.time); report.mapped.push('Glide'); }
    report.dropped.push('Oscillators, envelopes, LFOs and effects: the panel holds 22 values; whole programs travel as opsix files');
    return { data: d, report };
  },
};

// ------------------------------------------------------------------ connection
const LINK_ALL = ['sysex', 'cc', 'pc', 'notes', 'reply'];
function link({ output = '', input = '' } = {}) {
  if (/opsix/i.test(output) || /opsix/i.test(input)) return { key: 'usb', label: `USB ("${output || input}")`, short: 'USB', can: LINK_ALL, note: 'USB MIDI: every MIDI message both ways. (Programs and banks travel over the opsix\'s USB network link, not MIDI.)' };
  return { key: 'din', label: `MIDI ("${output}")`, short: 'DIN', can: LINK_ALL, note: 'DIN MIDI: the same messages as USB, if the interface passes SysEx both ways (MIDI-CI reads and the DX7 import are SysEx). Not yet checked on a unit over DIN.' };
}

function describe(raw) {
  if (!raw?.length || raw[0] !== 0xf0) return null;
  if (raw[1] === 0x7e && raw[3] === 0x0d) {
    const what = { 0x70: 'Discovery', 0x71: 'Discovery reply', 0x30: 'PE capabilities inquiry', 0x31: 'PE capabilities reply', 0x34: 'Get property', 0x35: 'Get property reply', 0x38: 'Subscription', 0x39: 'Subscription reply', 0x7e: 'Invalidate MUID' }[raw[4]];
    const p = CI.parsePeReply(raw, [0x34, 0x35, 0x38, 0x39]);
    return what ? `MIDI-CI ${what}${p?.header ? ` ${JSON.stringify(p.header)}` : ''}${p && p.chunks > 1 ? ` (chunk ${p.chunk}/${p.chunks})` : ''}` : null;
  }
  if (raw[1] === 0x43 && raw.length === 4104) return `DX7 32-voice bank (the opsix imports it after YES on its panel): ${dx7BankNames(raw).slice(0, 3).join(', ')}...`;
  if (raw[1] === 0x7f && raw[3] === 0x04) return `Universal ${({ 1: 'master volume', 3: 'master fine tuning', 4: 'master coarse tuning' })[raw[4]] || 'device control'} ${raw[5] | (raw[6] << 7)}`;
  return null;
}

// ------------------------------------------------------------------ demo unit
function simulate() {
  const unit0 = { panel: initPanel(), program: 0, names: Array.from({ length: 500 }, (_, i) => (i === 499 ? 'INIT' : `Demo ${programLabel(i)}`)) };
  const me = 0x0123456;
  const reply = (to, rid, header, body) => {
    const data = Array.from(new TextEncoder().encode(JSON.stringify(body)));
    const out = [];
    for (let k = 0, n = Math.max(1, Math.ceil(data.length / 400)); k < n; k++) {
      const part = data.slice(k * 400, (k + 1) * 400);
      const hb = k ? [] : Array.from(new TextEncoder().encode(JSON.stringify(header)));
      out.push(Uint8Array.from([0xf0, 0x7e, 0x7f, 0x0d, 0x35, 1, ...CI.muidBytes(me), ...CI.muidBytes(to), rid, hb.length & 127, hb.length >> 7, ...hb, n & 127, n >> 7, (k + 1) & 127, (k + 1) >> 7, part.length & 127, part.length >> 7, ...part, 0xf7]));
    }
    return out;
  };
  return {
    state: unit0,
    handle(b) {
      if ((b[0] & 0xf0) === 0xb0) {
        const i = PANEL.findIndex((p) => p.cc === b[1]);
        if (b[1] === 32) unit0.lsb = b[2];
        if (i >= 0) unit0.panel[i] = KEYS[i] === 'algorithm' ? Math.min(40, b[2]) : b[2];
        return null;
      }
      if ((b[0] & 0xf0) === 0xc0) { unit0.program = (unit0.lsb ?? 0) * 100 + b[1]; return null; }
      if (b[0] !== 0xf0) return null;
      if (b[1] === 0x7e && b[3] === 0x0d && b[4] === 0x70) {
        const to = CI.muidOf(b, 6);
        return [Uint8Array.from([0xf0, 0x7e, 0x7f, 0x0d, 0x71, 1, ...CI.muidBytes(me), ...CI.muidBytes(to), 0x42, 0, 0, 0x61, 1, 1, 0, 12, 0, 3, 0, 0x08, 0, 4, 0, 0, 0xf7])];
      }
      if (b[1] === 0x7e && b[3] === 0x0d && b[4] === 0x34) {
        const to = CI.muidOf(b, 6);
        const hl = b[15] | (b[16] << 7);
        const hdr = JSON.parse(new TextDecoder().decode(Uint8Array.from(b.slice(17, 17 + hl))));
        const rid = b[14];
        if (hdr.resource === 'X-ProgramEdit') {
          return reply(to, rid, { status: 200 }, { currentValues: PANEL.map((p, i) => ({ name: p.name, value: unit0.panel[i], displayValue: textOf(i, unit0.panel[i]), displayUnit: p.unit })) });
        }
        if (hdr.resource === 'ChannelList') return reply(to, rid, { status: 200 }, [{ title: 'opsix', channel: 1, programTitle: unit0.names[unit0.program], bankPC: [0, Math.floor(unit0.program / 100), unit0.program % 100] }]);
        if (hdr.resource === 'ProgramList') {
          const off = hdr.offset ?? 0;
          const lim = hdr.limit ?? 500;
          return reply(to, rid, { status: 200, totalCount: 500 }, unit0.names.slice(off, off + lim).map((title, k) => ({ title, bankPC: [0, Math.floor((off + k) / 100), (off + k) % 100] })));
        }
        return reply(to, rid, { status: 404 }, null);
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ the definition
const PANEL_GROUPS = ['Operators', 'Home', 'Filter', 'Voice', 'Program'];
const PROGRAM = programObject();

export default {
  simulate,
  coverage: 'Edits the opsix over MIDI: the 22 panel parameters (OP1-6 levels and ratios, algorithm, attack, decay/release, cutoff, resonance, FX1-3, glide), read with their display text through MIDI-CI and followed as the opsix changes them; its 500 program names (number + name lists) and program select; sends DX7 banks for the opsix to import; master volume and tuning. The whole program (operators, algorithms incl. user algorithms, filter, EGs, LFOs, effects, arpeggiator, sequencer) is edited from the .op6program / .op6all files Korg\'s apps save: over MIDI the opsix neither sends nor receives programs.',
  sysex: { manufacturer: [0x42], deviceIdDefault: 0 },
  identity: { family: [0x61, 0x01] },
  ports: { input: /^opsix/i, output: /^opsix/i },
  minGap: 2,
  link,
  linkNeeds: { reply: 'a two-way connection (USB, or DIN MIDI IN and OUT)', sysex: 'a connection that carries SysEx' },
  describe,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x0d,
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x0d && [0x70, 0x30, 0x34, 0x38].includes(raw[4]),
  deviceIds: ['korg-opsix'],
  recognise: () => false, // no SysEx holds an opsix program; the Head Library takes its files through readFile
  readFile: (name, bytes) => readProgramFile(name, bytes),
  connectTasks: [{ label: 'Following the opsix (MIDI-CI)', needs: ['sysex', 'reply'], run: follow }],
  objects: [
    {
      key: 'panel', page: 'Panel', icon: '◆', label: 'Panel', size: PANEL_SIZE,
      init: initPanel, params: PANEL_PARAMS, cols: 3, autoLoad: true, needs: ['sysex', 'reply'],
      fetch: fetchPanel,
      sections: [{ key: 'panel', label: 'Panel' }],
      layout: [
        { group: 'Operators', wide: true, rows: [{ label: 'Level', keys: KEYS.slice(0, 6) }, { label: 'Ratio', keys: KEYS.slice(8, 14) }] },
        ...PANEL_GROUPS.slice(1).map((group) => ({ group })),
      ],
      groupInfo: {
        Operators: {
          note: 'The six level sliders and ratio knobs of the opsix\'s OPERATOR MIXER.',
          draw: ({ data }) => {
            const a = data[IDX.algorithm];
            if (a >= 40) return h('div.small.muted', 'User algorithm: its connections are part of the program (the Program page shows them from a file).');
            return h('div.dx-alg', algorithmSvg(graphOf(presetSpec(ALGORITHMS[a])), { number: a + 1, level: (op) => data[op - 1] / 127, title: ALG_TITLE }));
          },
        },
        Home: { note: 'HOME/ALGO page: attack and decay/release move every operator\'s EG; FX1-3 set each effect\'s first parameter.' },
      },
      galleries: [{
        key: 'algorithm', page: 'Algorithm', icon: '⋔', param: 'algorithm', after: 'panel',
        note: 'The 40 preset algorithms (1-32 as on the DX7, 33-40 the opsix\'s own); choosing one sends CC 70.',
        label: (v) => (v >= 40 ? 'User' : `Algorithm ${v + 1}`),
        draw: ({ value, data }) => (value >= 40
          ? h('div.small.muted', 'The program\'s own matrix')
          : algorithmSvg(graphOf(presetSpec(ALGORITHMS[value])), { small: true, scale: 1.2, level: data ? (op) => data[op - 1] / 127 : undefined, title: ALG_TITLE })),
      }],
      namesFrom: ['panel'],
      note: 'Changes go to the opsix as CC; turning its knobs (or its motion sequence) moves them here. The opsix\'s own texts are shown for each value.',
      warning: (ctx) => (ctx?.link?.key === 'din' ? 'Over DIN MIDI the panel is read through MIDI-CI SysEx: the interface must pass SysEx both ways.' : null),
      name: () => '',
      actions: [{ label: 'Send a DX7 bank...', title: 'Send a DX7 32-voice .syx for the opsix to convert into 32 programs (YES on the opsix)', needs: 'sysex', run: importDx7 }],
      slots: {
        label: 'Programs', banks: [[0, '001-100'], [1, '101-200'], [2, '201-300'], [3, '301-400'], [4, '401-500']], count: 100,
        slotLabel: (bank, i) => programLabel(bank * 100 + i), needs: ['sysex', 'reply'], namesOnOpen: true,
        scanBank,
        recall: (bank, i, ctx) => programChange(ctx?.channel ?? 0, bank * 100 + i),
        fetch: async (api, bank, i) => {
          api.send(programChange(api.ctx.channel ?? 0, bank * 100 + i));
          await new Promise((r) => setTimeout(r, 300));
          return fetchPanel(api);
        },
        note: () => 'The names come from the opsix (MIDI-CI). Edit selects the program and reads its panel values; programs are written on the opsix or with Korg\'s Sound Librarian.',
      },
      toCommon: (d) => panelTranslator.toCommon(d),
      fromCommon: (c, base) => panelTranslator.fromCommon(c, base),
    },
    PROGRAM,
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: 5,
      init: initGlobal, params: GLOBAL_PARAMS, cols: 3,
      note: 'Universal SysEx: the opsix takes these but cannot report them, so the editor shows its own last values. The other global settings (MIDI, controllers, sequencer...) are set on the opsix or in an .op6global file.',
    },
  ],
};

export const _test = { KEYS, IDX, link, describe, simulate, scanBank, fetchPanel, lastShown };
