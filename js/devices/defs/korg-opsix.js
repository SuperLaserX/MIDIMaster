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
// not over MIDI: the program editor (korg-opsix-program.js) works on the files Korg's apps save. With a link bridge the
// Program page edits the opsix's edit buffer live over the link (korg-opsix-live.js); its 22 panel values go by MIDI
// only from the Panel page, by the link only from the Program page.

import { h, toast, confirmDialog, pickFiles, splitSysex } from '../../core/ui/dom.js';
import { unit, fromUnit, bipolar, fromBipolar, emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { programList } from '../generic/program-list.js';
import { PANEL, TEXTS, ALGORITHMS } from './korg-opsix-data.js';
import * as CI from './korg-opsix-ci.js';
import { graphOf, presetSpec, algorithmSvg, ALG_TITLE } from './korg-opsix-draw.js';
import { programObject, readFile as readProgramFile, programsOf, categoryOf, batch } from './korg-opsix-program.js';
import { linkOf, bridgeKnown, fileParts } from './korg-opsix-link.js';
import { liveOf, editorOf } from './korg-opsix-live.js';
import { readContainer } from './korg-opsix-pb.js';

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
  // a new MIDI-CI session (the opsix took a new MUID, e.g. after a restart): follow it again
  const g = api.g;
  if (g.opsixFollow && g.opsixFollow.me !== CI.sessionOf(g)?.me) follow(api).catch(() => {});
  return panelFromPe(body?.currentValues, ch?.[0]?.bankPC, g.objectData.panel || initPanel());
}

// ------------------------------------------------------------------ following the unit (MIDI-CI subscriptions)
/** Subscribe to the current program, its 22 values and the program names; apply what the unit reports. Once per
 *  MIDI-CI session: another port (USB <-> DIN) starts a new session and subscribes again; closing the page ends it. */
async function follow(api) {
  const g = api.g;
  const s = await CI.ciSession(api);
  if (g.opsixFollow?.me === s.me) return;
  g.opsixFollow?.off();
  if (!g.opsixEnds && typeof g.on === 'function') {
    g.opsixEnds = true;
    g.on('destroyed', () => { g.opsixFollow?.off(); CI.endSession(g); });
  }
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
  g.opsixFollow = { me: s.me, ids, off: () => g.client.off?.('unsolicited', onMsg) };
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
/** The first program (0-based) the opsix's "Import SysEx?" page offers: the current one, at most 469 (index 468), so
 *  the 32 always fit (OS 3.1.2 FUN_0050d6d0). */
export const dx7FirstProgram = (current) => Math.max(0, Math.min(468, current | 0));
/** The 32 voice names of a DX7 bank (VMEM: 128 bytes each, the name at 118-127). */
export const dx7BankNames = (m) => Array.from({ length: 32 }, (_, i) => String.fromCharCode(...m.slice(6 + i * 128 + 118, 6 + i * 128 + 128)).replace(/[^\x20-\x7e]/g, ' ').trim());

async function importDx7(api) {
  const files = await pickFiles('.syx,.SYX', false);
  if (!files?.length) return;
  const msgs = splitSysex(await files[0].arrayBuffer());
  const bank = msgs.find((m) => m.length === 4104) || msgs[0];
  const chk = checkDx7Bank(bank);
  if (!chk.ok) { toast(`${files[0].name}: ${chk.why}.`, 'bad', 6000); return; }
  const first = dx7FirstProgram(programOf(api.data));
  const names = dx7BankNames(bank);
  const ok = await confirmDialog('Send a DX7 bank to the opsix',
    `${files[0].name}: ${names.slice(0, 4).join(', ')}... (32 voices). Once you press YES on the opsix ("Import SysEx?"), it replaces programs ${programLabel(first)}-${programLabel(first + 31)} with them. Its PROGRAM knob changes the first program before you press YES; NO cancels.`,
    'Send', true);
  if (!ok) return;
  api.send(bank);
  toast('Sent. Press YES on the opsix to import the 32 voices (NO cancels).', 'info', 12000);
}

// ------------------------------------------------------------------ global (universal SysEx; the unit cannot be read)
// OS 3.1.2 (Operator6 FUN_00807f20, FUN_0080b960): master volume is an output gain, (v / 16383)^2, not one of the stored
// settings; fine tuning sets GLOBAL Master Tune to int((v - 8192) x 100 / 8192) cents and coarse tuning sets GLOBAL
// Transpose to MSB - 64 semitones, both kept by the opsix (owner's manual p.76: -50..+50 ct, -12..+12).
const universal = (sub, v14) => [0xf0, 0x7f, 0x7f, 0x04, sub, v14 & 0x7f, (v14 >> 7) & 0x7f, 0xf7];
const signed = (n, unit) => `${n > 0 ? '+' : ''}${n}${unit}`;
/** The fine tuning value the opsix turns into exactly `cents` (it truncates toward zero). */
export const tuneValue = (cents) => 8192 + Math.sign(cents) * Math.ceil((Math.abs(cents) * 8192) / 100);
export const GLOBAL_PARAMS = [
  { key: 'volume', label: 'Master Volume', group: 'Master', offset: 0, size: 2, min: 0, max: 16383, format: (v) => `${Math.round((v / 16383) * 100)}%`, send: (v) => universal(1, v), help: 'An output level the opsix applies until it is switched off; not one of its GLOBAL settings (universal SysEx F0 7F 7F 04 01; 100% = full level).' },
  { key: 'fine', label: 'Master Tune', group: 'Master', offset: 2, min: 0, max: 100, format: (v) => signed(v - 50, ' ct'), send: (v) => universal(3, tuneValue(v - 50)), help: 'The opsix\'s GLOBAL Master Tune, -50 to +50 cents; the opsix keeps it (universal SysEx master fine tuning, F0 7F 7F 04 03).' },
  { key: 'coarse', label: 'Transpose', group: 'Master', offset: 4, min: 52, max: 76, format: (v) => signed(v - 64, ''), send: (v) => universal(4, v << 7), help: 'The opsix\'s GLOBAL Transpose, -12 to +12 semitones; the opsix keeps it (universal SysEx master coarse tuning, F0 7F 7F 04 04).' },
];
const initGlobal = () => Uint8Array.of(0x3f, 0xff, 50, 0, 64); // 16383 (full level), 0 ct, transpose 0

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
  // checked on the unit both ways 2026-12-15 (tools/korg/opsix_live.mjs; docs/devices/korg-opsix.md "USB and DIN")
  if (/opsix/i.test(output) || /opsix/i.test(input)) return { key: 'usb', label: `USB ("${output || input}")`, short: 'USB', can: LINK_ALL, note: 'USB MIDI: every MIDI message both ways. (Programs and banks travel over the opsix\'s USB network link, not MIDI.)' };
  return { key: 'din', label: `MIDI ("${output}")`, short: 'DIN', can: LINK_ALL, note: 'DIN MIDI: the same messages as USB, at DIN speed (the panel reads in under a second, the 500 names in about 9 s). The editor asks the opsix for short SysEx messages here; the interface must pass SysEx both ways.' };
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

// ------------------------------------------------------------------ the USB link (korg-opsix-link.js)
// The page and its jobs load with the page (korg-opsix-link-ui.js). The Program page gets its link actions once a link
// bridge answered (the desktop app or node serve.js: action.available); on a plain web host they are not offered.
const linkUi = () => import('./korg-opsix-link-ui.js');
const overLink = () => bridgeKnown();
const LINK_ACTIONS = [
  { label: 'Get edit buffer', title: 'The opsix\'s current program with its unsaved edits, over the USB link', available: overLink,
    run: async (api) => (await linkUi()).getEditBuffer(api.g) },
  { label: 'Send to edit buffer', title: 'This program into the opsix\'s edit buffer over the USB link: heard at once, no slot changes (a backup is read before the first write)', available: overLink,
    run: async (api) => (await linkUi()).sendEditBuffer(api.g, api.data) },
  { label: 'Write to slot...', title: 'Store this program into a program slot of the opsix over the USB link (names what it replaces first; a backup is read before writing)', available: overLink,
    run: async (api) => (await linkUi()).writeToSlot(api.g, api.data) },
];
// look for a bridge as the editor opens (quick, and nothing is asked of the unit); the pages redraw once it answers
function probeLink(g) {
  liveOf(g, PROGRAM, linkOf(g));
  linkOf(g).probe().then((yes) => { if (yes && !g.destroyed) g.emit('refresh'); }).catch(() => {});
}
/** The Program page's live editing (made with the editor: restore). */
const programLive = (g) => liveOf(g, PROGRAM, linkOf(g));
// Branch Library entries of the Sound Librarian's files (backups the USB link page saves, or files imported there)
function identifyKorgFile(type) {
  return (bytes, fileName = '') => {
    const c = readContainer(bytes);
    if (c?.payloads[0]?.type !== type) return null;
    const p = fileParts(bytes);
    const what = [p?.programs.length ? `${p.programs.length} programs` : '', p?.favourites ? 'favourites' : '', p?.global ? 'global settings' : ''].filter(Boolean);
    return { name: String(fileName).replace(/\.op6\w+$/i, '') || `${type.slice(1)} file`, notes: what.join(', ') || 'empty' };
  };
}
const SEND_ACTION = { label: 'Send to the opsix...', title: 'Its programs (by bank), favourites and global settings to the opsix over the USB link (names what it replaces first; a backup is read before writing)',
  available: overLink, run: async (api, e) => (await linkUi()).sendFile(api.g, e) };
const FILE_ACTIONS = [
  { label: 'Open a program...', title: 'One of its programs into the Program page', run: async (api, e) => (await linkUi()).openFromEntry(api, e, programsOf) },
  { label: 'Add to Head Library...', title: 'Its programs as Head Library patches: one sub-library per bank of 100, or all in one', run: async (api, e) => (await linkUi()).entryToHeadLibrary(api, e, programsOf) },
  SEND_ACTION,
];
/** The programs of a file as Head Library patches (the Branch Library's bulk "Add to Head Library"). */
const filePatches = (bytes) => programsOf(bytes).map((p, i) => ({ object: 'program', name: p.name, data: p.data, slot: String(i + 1).padStart(3, '0'), tags: [categoryOf(p.data)].filter(Boolean) }));

// Complete dump (Branch Library page): the opsix sends no dumps over MIDI; its complete dump is the USB link's backup
async function completeDump(g) {
  const L = linkOf(g);
  if (!(await L.probe())) { toast(`The opsix's complete dump is its USB link backup: ${L.why || 'it needs the desktop app or "node serve.js".'}`, 'warn', 8000); return; }
  (await linkUi()).backupAll(g);
}

// ------------------------------------------------------------------ the definition
const PANEL_GROUPS = ['Operators', 'Home', 'Filter', 'Voice', 'Program'];
const PROGRAM = programObject();
PROGRAM.actions = [...PROGRAM.actions, ...LINK_ACTIONS];
// live editing: every change of the page (its controls, galleries, mapped controllers) starts a round over the link;
// the name box and programs opened into the page come through the editor's 'object' event (korg-opsix-live.js).
// Nothing goes as MIDI from here: the Panel page sends the 22 panel values as CC.
PROGRAM.sendParam = (p, v, d, ctx) => { editorOf(ctx)?.opsixLive?.changed(); return null; };
PROGRAM.badge = (g) => {
  const L = programLive(g);
  if (L.state === 'idle') L.start();
  const b = L.badge();
  return b ? { ...b, onclick: () => L.toggle() } : null;
};
PROGRAM.note = 'A whole program, from the files Korg\'s apps save (.op6program, or one program of an .op6all / .op6lib), or the opsix\'s edit buffer: with the USB link (the desktop app or node serve.js) each change goes to the opsix at once and the page follows its knobs (the Live badge). Save writes an .op6program for opsix native or the Sound Librarian; Write to slot stores it on the opsix.';
// the Generator page (generic/generator.js) over the program's settings: batch writes a child in one go (one encode
// instead of 1,497); Play (and the morpher) sends a result into the edit buffer over the USB link, no slot changes
const NO_LINK_PLAY = 'Play needs the USB link (the desktop app or "node serve.js"). Keep opens a result in the Program page.';
PROGRAM.generator = {
  progress: true,
  batch,
  play: async (g, d) => {
    if (!bridgeKnown()) { if (!g.opsixPlayWarned) { g.opsixPlayWarned = true; toast(NO_LINK_PLAY, 'warn', 6000); } return undefined; }
    return (await linkUi()).playOverLink(g, d);
  },
  note: 'Play sends a result into the opsix\'s edit buffer over the USB link (no slot changes; before the first write a backup is read into the Branch Library). Keep opens it in the Program page.',
};

export default {
  simulate,
  unitSetup: [
    { name: 'Rx CC', value: 'On', where: 'SHIFT + EFFECT/GLOBAL, MIDI page', need: 'live changes over MIDI.' },
    { name: 'Rx Prog Chg', value: 'On', where: 'SHIFT + EFFECT/GLOBAL, MIDI page', need: 'Play over MIDI.' },
    { name: 'USB Network', value: 'RNDIS or NCM', where: 'SHIFT + EFFECT/GLOBAL, SYS page', need: 'the USB link page.', more: 'Korg names RNDIS for Windows and NCM for a Mac; NCM also works on Windows here. Switch the opsix off and on after a change.' },
  ],
  coverage: 'Edits the opsix over MIDI: the 22 panel parameters (OP1-6 levels and ratios, algorithm, attack, decay/release, cutoff, resonance, FX1-3, glide), read with their display text through MIDI-CI and followed as the opsix changes them; its 500 program names (number + name lists) and program select; sends DX7 banks for the opsix to import; master volume and tuning. The whole program (operators, algorithms incl. user algorithms, filter, EGs, LFOs, effects, arpeggiator, sequencer) is edited from the .op6program / .op6all files Korg\'s apps save, or read from and written to the opsix over its USB link (desktop app or node serve.js: the 500 programs with their categories, the edit buffer, banks into the Head Library, a full .op6all backup, favourites and global settings; writes programs into slots and the edit buffer, Head Library programs, and .op6all / .op6lib / .op6global / .op6favs files, each read back, after a backup kept in the Branch Library): over MIDI the opsix neither sends nor receives programs.',
  sysex: { manufacturer: [0x42], deviceIdDefault: 0 },
  identity: { family: [0x61, 0x01] },
  ports: { input: /^opsix/i, output: /^opsix/i },
  minGap: 2,
  // Measure speed (Connect page): requests only (identity bursts, then the panel read through MIDI-CI); nothing is written
  speedTest: { read: { dump: 'panel', needs: ['sysex', 'reply'] } },
  link,
  linkNeeds: { reply: 'a two-way connection (USB, or DIN MIDI IN and OUT)', sysex: 'a connection that carries SysEx' },
  describe,
  isOwn: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x0d,
  isRequest: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x0d && [0x70, 0x30, 0x34, 0x38].includes(raw[4]),
  deviceIds: ['korg-opsix'],
  recognise: () => false, // no SysEx holds an opsix program; the Head Library takes its files through readFile
  readFile: (name, bytes) => readProgramFile(name, bytes),
  connectTasks: [{ label: 'Following the opsix (MIDI-CI)', needs: ['sysex', 'reply'], run: follow }],
  restore: (g) => { probeLink(g); },
  completeDump,
  completeDumpTitle: 'All 500 programs, the favourites and the global settings over the USB link, into the Branch Library as an .op6all (needs the desktop app or node serve.js)',
  pages: [{
    key: 'link', label: 'USB link', icon: '⇄',
    view: (root, g) => {
      let v = null;
      let gone = false;
      linkUi().then((m) => { if (!gone) v = m.linkPage(root, g); }).catch((err) => g.error(err, 'USB link page'));
      return { destroy: () => { gone = true; v?.destroy?.(); } };
    },
  }],
  files: [
    { kind: 'op6all', label: 'opsix backup', accept: '.op6all', ext: '.op6all', identify: identifyKorgFile('.op6all'), actions: FILE_ACTIONS, patches: filePatches },
    { kind: 'op6lib', label: 'opsix library', accept: '.op6lib', ext: '.op6lib', identify: identifyKorgFile('.op6lib'), actions: FILE_ACTIONS, patches: filePatches },
    { kind: 'op6global', label: 'opsix global settings', accept: '.op6global', ext: '.op6global', identify: identifyKorgFile('.op6global'), actions: [SEND_ACTION] },
    { kind: 'op6favs', label: 'opsix favourites', accept: '.op6favs', ext: '.op6favs', identify: identifyKorgFile('.op6favs'), actions: [SEND_ACTION] },
  ],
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
      note: 'The opsix takes these but cannot report them over MIDI: the page shows the values sent last. Master Tune and Transpose change the opsix\'s own GLOBAL settings. Its other settings are set on the opsix.',
    },
  ],
};

export const _test = { KEYS, IDX, link, describe, simulate, scanBank, fetchPanel, lastShown };
