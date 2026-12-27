// Zoom 9050 (guitar multi-effect of nine modules): editor from its software 026
// (docs/devices/zoom-9050.md; the modules, patches and messages are in zoom-9050-format.js).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import { varied } from './neutral-values.js';
import * as F from './zoom-9050-format.js';

const { MODULES, TEXTS, SIZE, SYS, N_PATCHES, BANK, msg, isZoom, idOf, typeOf, isOff, paramAt, ctlAt, prepare } = F;
const ID = 'zoom-9050', WHO = 'Zoom 9050';
const opt = (texts, from = 0) => texts.map((s, v) => [v + from, s]);
export const patchLabel = (n) => `${n < BANK ? 'A' : 'B'} ${String((n % BANK) + 1).padStart(2, '0')}`;

// ---------------------------------------------------------------- parameters: patch
const editOut = (data, ctx) => [msg.open(ctx), msg.edit(prepare(data), ctx)];
const live = { send: (_v, ctx, data) => editOut(data, ctx), sendKey: 'edit' };
/** What the types are, where the display's short name says it; the others keep only the name of the display. */
const TYPE = { CMP: 'Compressor', LIM: 'Limiter', DST: 'Distortion', OD: 'Overdrive', CRU: 'Crunch', EXT: 'External loop', ZNR: 'Noise reduction', '4Gt': 'Guitar EQ', '3EQ': '3-band EQ', ENH: 'Enhancer', PEQ: 'Parametric EQ', GtA: 'Guitar amp', BsA: 'Bass amp',
  PIT: 'Pitch shifter', PHA: 'Phaser', FLG: 'Flanger', CHO: 'Chorus', AWA: 'Auto wah', DBL: 'Doubling', COF: 'Comb filter', TRM: 'Tremolo', OCT: 'Octave', PWA: 'Pedal wah', SLO: 'Slow attack',
  PT2: 'Pitch shifter', PH2: 'Phaser', PH3: 'Phaser', CH2: 'Chorus', CH3: 'Chorus', FL2: 'Flanger', TR2: 'Tremolo', STP: 'Step', PAN: 'Auto pan', DEL: 'Delay', ECH: 'Echo', HPS: 'Harmony pitch shifter', BND: 'Bend', RvD: 'Ducking reverb', DpD: 'Ducking delay with pitch', ROT: 'Rotary',
  RV1: 'Reverb', RV2: 'Reverb', ER1: 'Early reflections', ER2: 'Early reflections', MTD: 'Multi-tap delay', PPD: 'Ping-pong delay' };
export const typeName = (T) => (TYPE[T.name] ? `${T.name}  ${TYPE[T.name]}` : T.name);
/** A label of the display written out where it is clear. */
const LABEL = { DPT: 'Depth', LVL: 'Level', ATK: 'Attack', REL: 'Release', DST: 'Distortion', DRV: 'Drive', 'S/R': 'Loop (SND/RTN)', SND: 'Send', LoG: 'Low gain', HiG: 'High gain', MdG: 'Mid gain', MdF: 'Mid freq', LoF: 'Low freq', HiF: 'High freq', LoQ: 'Low Q', HiQ: 'High Q', THR: 'Threshold', FRQ: 'Frequency', Hi: 'High', Prs: 'Presence', COL: 'Color', BOX: 'Cabinet (BOX)',
  FIN: 'Fine pitch', BAL: 'Balance', SPD: 'Speed', PK: 'Peak', MAN: 'Manual', 'F.B': 'Feedback', MIX: 'Mix', SNS: 'Sensitivity', TRG: 'Trigger', DIR: 'Direction', MOD: 'Modulation', TT1: 'Tap time 1', TL1: 'Tap level 1', TT2: 'Tap time 2', TL2: 'Tap level 2', HiD: 'High damp', HiC: 'High cut', WF: 'Waveform', EDG: 'Edge', DiL: 'Direct level', PDl: 'Pre delay', TIM: 'Time', Fine: 'Fine time', LT: 'Left time', RT: 'Right time', FBT: 'Feedback time',
  KEY: 'Key', INT: 'Interval', DEC: 'Decay', BTm: 'Bend time', '2Dl': '2nd delay', '2Rt': '2nd rate', PTN: 'Pattern', RES: 'Resonance', PAN: 'Pan', DUK: 'Ducking', RvT: 'Reverb time', WID: 'Width', Swp: 'Sweep time', SIZ: 'Size', SRC: 'Source', RmS: 'Room size', ENV: 'Envelope', TM: 'Time', INP: 'Input', HLD: 'Hold', off: 'Off' };
const SPECIAL = { 'PIT.PIT': 'Pitch', 'PT2.PIT': 'Pitch', 'DpD.PIT': 'Pitch', 'HPS.PIT': 'Pitch direction', 'MTD.INT': 'INT', 'MTD.SLO': 'SLO', 'ROT.Rot1': 'Rotor, normal', 'ROT.Hrn2': 'Horn, normal', 'ROT.Rot3': 'Rotor, switched', 'ROT.Hrn4': 'Horn, switched' };
const labelOf = (T, name, i = 0) => SPECIAL[`${T.name}.${name}${T.name === 'ROT' && i && i < 5 ? i : ''}`] ?? LABEL[name] ?? name;
const when = (f) => (d) => (f(d) ? {} : { hidden: true });
/** The delay time as a target: the controller sets the time itself, and the unit takes no depth. */
const setsTime = (d, m) => MODULES[m].types[typeOf(d, m)].dest[d[ctlAt(m)]] === 'TIM';
function moduleParams(M, m) {
  const group = M.name, out = [
    { key: `${M.key}Off`, group, label: 'Module', offset: M.at, bits: 1, shift: 7, options: [[0, 'On'], [1, 'Off']], ...live, help: '"MODULE OFF" on the display. The values stay when it is off.' },
  ];
  if (M.types.length > 1) out.push({ key: `${M.key}Type`, group, label: 'Type', offset: M.at, bits: 7, options: opt(M.types.map(typeName)), relayout: true, ...live, help: 'A new type starts with the values that the unit gives it.', set: (d, v) => { if (v !== typeOf(d, m)) F.setType(d, m, v); } });
  M.types.forEach((T, t) => {
    const mine = (d) => typeOf(d, m) === t;
    T.params.forEach(([name, kind, def], i) => {
      if (kind === 'none') return;
      const x = TEXTS[kind], fine = kind === 'fine';
      out.push({
        key: `${M.key}${t}p${i + 1}`, group, label: labelOf(T, name, i + 1), offset: paramAt(m, i + 1), options: opt(x), ...live, ...(T.params[1]?.[1] === 'fine' && i === 0 ? { relayout: true, set: (d, v) => { d[paramAt(m, 1)] = v; F.fit(d); } } : {}),
        dynamic: when((d) => mine(d) && !(fine && F.isLongest(d, m))),
        help: fine ? 'Added to the time in steps of 0.1 ms. With the longest time the unit keeps it at 0.' : `"${name === 'S/R' ? 'RTN / SND' : name}" on the display, ${x[0]} to ${x.at(-1)}, at first ${x[def]}.${kind === 'loop' ? ' The external loop after this module: closed (Return off), or its send level.' : ''}`,
      });
    });
    if (T.dest.length) out.push({ key: `${M.key}${t}des`, group, label: 'Control target', offset: ctlAt(m), options: opt(T.dest.map((n) => labelOf(T, n))), relayout: true, ...live, dynamic: when(mine), help: '"DES": what the controller of this module moves.' });
  });
  if (m !== 2) out.push(
    { key: `${M.key}Ctl`, group, label: 'Controller', offset: ctlAt(m) + 1, options: opt(F.CONTROLLERS), ...live, help: '"CTL": the MIDI controller (or note, velocity, aftertouch, bend) that moves the target.' },
    { key: `${M.key}Depth`, group, label: 'Control depth', offset: ctlAt(m) + 2, options: Array.from({ length: 101 }, (_, i) => [i, `${i > 50 ? '+' : ''}${2 * i - 100} %`]), ...live, dynamic: when((d) => !setsTime(d, m)), help: 'How far the controller moves the target, up or down. 0 %: not at all.' },
  );
  return out;
}
const patchParams = [
  { key: 'level', group: 'Patch', label: 'Patch level', offset: F.LEVEL, min: 0, max: 100, ...live, help: '"LVL" of the play page, 0 to 100: the level of the whole patch.' },
  ...MODULES.flatMap(moduleParams),
  ...Array.from({ length: F.NAME }, (_, i) => ({ key: `name${i}`, group: 'Patch', label: `Name ${i + 1}`, offset: i, min: 32, max: 125, kind: 'char', hidden: true })),
];
const LAYOUT = [{ group: 'Patch' }, ...MODULES.map((M) => ({ group: M.name }))];

// ---------------------------------------------------------------- parameters: set-up (every change sends all of it)
const sysOut = (data, ctx) => [msg.open(ctx), msg.system(F.fitSystem(data), ctx)];
const sendSys = { send: (_v, ctx, data) => sysOut(data, ctx), sendKey: 'system' };
const PATCHES = Array.from({ length: N_PATCHES }, (_, n) => [n + 1, patchLabel(n)]);
const systemParams = [
  { key: 'amp', section: 'main', group: 'Output', label: 'Connected to', offset: SYS.out, bits: 1, options: [[0, 'Line'], [1, 'Amp']], ...sendSys, help: 'U1 OUTPUT MODE: LINE or AMP.' },
  { key: 'mono', section: 'main', group: 'Output', label: 'Outputs', offset: SYS.out, bits: 1, shift: 1, options: [[0, 'Stereo'], [1, 'Mono']], ...sendSys, help: 'U1 OUTPUT MODE: STEREO or MONO.' },
  { key: 'omni', section: 'main', group: 'MIDI', label: 'Omni', offset: SYS.omni, options: [[0, 'Off'], [1, 'On']], ...sendSys, help: 'U3-1. On: program changes and controllers count on every channel. SysEx always needs the channel of the unit.' },
  { key: 'prog', section: 'main', group: 'MIDI', label: 'Program changes', offset: SYS.prog, options: [[0, 'MAPPING'], [1, 'DIRECT'], [2, 'SEQUENCE']], ...sendSys, help: 'U3-2. MAPPING: the table on this page. DIRECT: 0-98 are patches 01-99 of bank A, or of B after bank select 1. SEQUENCE: 0-127 are A 01 to B 29, after bank select 1 B 30 to B 99.' },
  ...Array.from({ length: 128 }, (_, c) => ({ key: `map${c}`, section: 'map', group: 'Program change map', label: `Program ${c}`, offset: SYS.map + c, options: PATCHES, ...sendSys, help: `U3-3 MAP: the patch that program change ${c} selects in the MAPPING mode.` })),
];

// ---------------------------------------------------------------- reading and storing
const ask = async (api, bytes, match, decode) => { await api.send([msg.open(api.ctx)]); return api.request(bytes, match, decode); };
const readAll = (api) => ask(api, msg.getAll(api.ctx), F.isAll, F.patchesFrom);
const readEdit = (api) => ask(api, msg.getEdit(api.ctx), F.isEdit, F.editFrom);
const readSystem = (api) => ask(api, msg.getSystem(api.ctx), F.isSystem, F.systemFrom);
/** Patch n through the edit buffer. */
export const storeMessage = (n, data, ctx) => [msg.edit(prepare(data), ctx), msg.store(n, ctx)];
const undo = [];
const numberOf = (m) => m[5] * BANK + m[6] - 1;
const isStore = (m) => isZoom(m) && idOf(m) === 0x12 && m.length === 8 && m[5] <= 1 && m[6] >= 1 && m[6] <= BANK;
/** Map of patch number -> its bytes after these messages. */
function storesOf(msgs) {
  const out = new Map(); let edit = null;
  for (const m of msgs) {
    if (F.isEdit(m)) edit = F.editFrom(m);
    else if (isStore(m)) out.set(numberOf(m), edit && prepare(edit));
    else if (F.isAll(m)) F.patchesFrom(m).forEach((p, n) => out.set(n, prepare(p)));
  }
  return out;
}
async function beforeWrite(api, msgs) {
  const ns = [...storesOf(msgs).keys()];
  if (ns.length) { const all = await readAll(api); undo.push(new Map(ns.map((n) => [n, all[n]]))); undo.splice(0, undo.length - 20); }
  return true;
}
async function missing(api, want) { const now = await readAll(api); return [...want].filter(([n, p]) => p && String(now[n]) !== String(p)).map(([n]) => patchLabel(n)); }
async function afterSend(api, msgs) {
  const want = storesOf(msgs);
  if (!want.size) return { lost: [], unread: [] };
  try { return { lost: await missing(api, want), unread: [] }; } catch { return { lost: [], unread: [...want.keys()].map(patchLabel) }; }
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => undo.length > 0,
  run: async (api) => {
    const last = undo.at(-1);
    if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    await api.send([msg.open(api.ctx), ...[...last].flatMap(([n, p]) => storeMessage(n, p, api.ctx)), msg.edit(prepare(api.data), api.ctx)]);
    const bad = await missing(api, new Map([...last].map(([n, p]) => [n, prepare(p)])));
    if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. Try again.`, 'warn', 10000); return false; }
    undo.pop(); api.toast('The last store is undone.', 'good'); api.refresh?.(); return true;
  },
};
/** All patches from a file go one by one; every message gets the page, the channel and values that the unit knows. */
function rewriteOnSend(raw, ctx) {
  if (F.isAll(raw)) return [msg.open(ctx), ...F.patchesFrom(raw).flatMap((p, n) => storeMessage(n, p, ctx))];
  if (F.isEdit(raw)) return editOut(F.editFrom(raw), ctx);
  if (F.isSystem(raw)) return sysOut(F.systemFrom(raw), ctx);
  return null;
}
function sendQuestion(msgs) {
  const n = storesOf(msgs).size;
  return n ? { title: 'Replace patches', text: `Replace ${n === N_PATCHES ? 'all 198 patches' : `${n} patch${n > 1 ? 'es' : ''}`} on the ${WHO}? The editor reads the old ones first (8 seconds): Put back writes them again.${n > 9 ? ` This takes about ${Math.ceil(n * 0.25)} seconds.` : ''}`, ok: 'Replace' } : null;
}

// ---------------------------------------------------------------- patches of our own, simulator
/** use: {module key: type name} of the modules that are on. */
export function startPatch(name, use = {}) {
  const d = F.initPatch();
  MODULES.forEach((M, m) => { if (use[M.key] === undefined) return; const t = M.types.findIndex((T) => T.name === use[M.key]); F.setType(d, m, t); d[M.at] = t; });
  return prepare(F.setName(d, name));
}
/** The demo unit's patches. */
export function demoPatch(n) {
  const pick = (m, k) => MODULES[m].types[k % MODULES[m].types.length].name, sets = [['cmp', 'eq', 'fx1'], ['dst', 'znr', 'fx2'], ['dst', 'amp', 'rev'], ['eq', 'fx2', 'rev'], ['sfx', 'rev'], ['cmp', 'dst', 'fx1', 'rev']][n % 6];
  const d = startPatch(`DEMO ${n + 1}`, Object.fromEntries(sets.map((k) => { const m = MODULES.findIndex((M) => M.key === k); return [k, pick(m, n + m)]; })));
  MODULES.forEach((M, m) => M.types[typeOf(d, m)].params.forEach(([, kind], i) => { const max = TEXTS[kind].length - 1; if (max > 10 && sets.includes(M.key)) d[paramAt(m, i + 1)] = varied(d[paramAt(m, i + 1)], max, n + i); }));
  return prepare(d);
}
function simulate() {
  const st = { channel: 0, open: false, edit: demoPatch(0), patches: Array.from({ length: N_PATCHES }, (_, n) => demoPatch(n)), sys: F.initSystem() };
  const ack = () => [[0xf0, 0x52, st.channel, 6, 0x14, 0xf7]];
  return {
    state: st,
    handle(d) {
      if (!isZoom(d) || (d[2] !== st.channel && d[2] !== 0x7f)) return null;
      const ctx = { channel: st.channel }, id = idOf(d);
      if (!st.open) { if (id !== 0x17) return []; st.open = true; return ack(); }
      switch (id) {
        case 0x11: return [msg.edit(st.edit, ctx)];
        case 0x13: return [msg.all([startPatch('PATCH-00'), ...st.patches], ctx)];
        case 0x16: return [msg.system(st.sys, ctx)];
        case 0x12: if (!isStore(d)) return []; st.patches[numberOf(d)] = prepare(st.edit); return ack();
        case 0x21: if (!F.isEdit(d)) return []; st.edit = F.editFrom(d); return ack();
        case 0x22: if (!F.isAll(d)) return []; st.patches = F.patchesFrom(d); return ack();
        case 0x23: if (!F.isSystem(d)) return []; st.sys = F.systemFrom(d); return ack();
        default: return [];
      }
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
const NAMES = { 0x11: 'request edit buffer', 0x13: 'request all patches', 0x16: 'request set-up', 0x17: 'open the page BULK LOAD', 0x14: 'done', 0x22: 'all patches', 0x23: 'set-up' };
function describe(raw) {
  if (!isZoom(raw)) return null;
  const who = `${WHO} (ch ${raw[2] === 127 ? 'all' : raw[2] + 1})`;
  if (F.isEdit(raw)) return `${who} edit buffer "${F.nameOf(F.editFrom(raw))}"`;
  if (isStore(raw)) return `${who} store the edit buffer as patch ${patchLabel(numberOf(raw))}`;
  return `${who} ${NAMES[idOf(raw)] ?? `message ${idOf(raw).toString(16)}`}`;
}
function libraryItems(msgs) {
  const items = [];
  for (const m of msgs) {
    const ctx = { channel: m[2] & 15 };
    if (F.isAll(m)) F.patchesFrom(m).forEach((p, n) => items.push({ key: `p${n}`, label: `Patch ${patchLabel(n)}`, name: F.nameOf(p), object: 'effect', data: p, msgs: [msg.open(ctx), ...storeMessage(n, p, ctx)] }));
    else if (F.isEdit(m)) { const d = F.editFrom(m); items.push({ key: `e${items.length}`, label: 'Edit buffer', name: F.nameOf(d), object: 'effect', data: d, msgs: [m] }); } else if (F.isSystem(m)) items.push({ key: 'system', label: 'Set-up', name: '', object: 'system', data: F.systemFrom(m), msgs: [m] });
    else items.push({ key: `o${items.length}`, label: isZoom(m) ? `${WHO} message` : 'Other message', name: '', object: null, msgs: F.harmful(m) ? [] : [m] });
  }
  return items;
}
function editFromSyx(msgs) {
  const m = msgs.find((r) => F.isEdit(r) || F.isAll(r));
  return m ? prepare(F.isEdit(m) ? F.editFrom(m) : F.patchesFrom(m)[0]) : null;
}

// ---------------------------------------------------------------- Head Library
const DELAY_MAX_MS = 1500; // the delay scale the effect translators share
const u = (v, max, lo = 0) => Math.max(0, Math.min(1, (v - lo) / (max - lo)));
const M_ = Object.fromEntries(MODULES.map((M, m) => [M.key, m]));
const indexOf = (d, m, name) => MODULES[m].types[typeOf(d, m)].params.findIndex((p) => p[0] === name) + 1;
const has = (d, m, name) => indexOf(d, m, name) > 0;
const val = (d, m, name) => d[paramAt(m, indexOf(d, m, name))];
const maxOf = (d, m, name) => TEXTS[MODULES[m].types[typeOf(d, m)].params[indexOf(d, m, name) - 1][1]].length - 1;
const part = (d, m, name) => (has(d, m, name) ? u(val(d, m, name), maxOf(d, m, name)) : undefined);
const numberIn = (s) => Number.parseFloat(s) * (/kHz/.test(s) ? 1000 : 1);
const textAt = (d, m, name) => TEXTS[MODULES[m].types[typeOf(d, m)].params[indexOf(d, m, name) - 1][1]][val(d, m, name)];
const defined = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const MODULATION = { PIT: 'Pitch shift', PT2: 'Pitch shift', HPS: 'Pitch shift', PHA: 'Phaser', PH2: 'Phaser', PH3: 'Phaser', FLG: 'Flanger', FL2: 'Flanger', AFL: 'Flanger', CHO: 'Chorus', CH2: 'Chorus', CH3: 'Chorus', TRM: 'Tremolo', TR2: 'Tremolo', PAN: 'Auto pan', STP: 'Step', OCT: 'Octave', ROT: 'Rotary' };
function toCommon(data) {
  const d = prepare(data), name = MODULES.map((M, m) => (isOff(d, m) ? null : M.types[typeOf(d, m)].name)), effects = {};
  if (name[0]) effects.compressor = { type: name[0] === 'LIM' ? 'Limiter' : 'Compressor', threshold: 1 - part(d, 0, 'DPT'), level: 1 };
  if (name[1] && name[1] !== 'EXT') effects.distortion = { type: TYPE[name[1]] || 'High gain', drive: u(d[paramAt(1, 1)], 12), level: part(d, 1, 'LVL') };
  if (name[3] === '3EQ') effects.eq = { type: 'EQ', bands: [{ kind: 'lowshelf', hz: 100, gain: val(d, 3, 'LoG') - 18 }, { kind: 'peak', hz: numberIn(textAt(d, 3, 'MdF')), gain: val(d, 3, 'MdG') - 18 }, { kind: 'highshelf', hz: 5000, gain: val(d, 3, 'HiG') - 18 }] };
  else if (name[3] === 'PEQ') effects.eq = { type: 'EQ', bands: ['Lo', 'Hi'].map((k) => ({ kind: 'peak', hz: numberIn(textAt(d, 3, `${k}F`)), gain: val(d, 3, `${k}G`) - 18 })) };
  for (const m of [5, 6, 7]) {
    const n = name[m]; if (!n) continue;
    if (/^(AWA|PWA|CRY|CR2)$/.test(n)) effects.wah ??= { type: n === 'PWA' ? 'Pedal wah' : 'Auto wah', level: part(d, m, 'LVL') };
    else if (MODULATION[n]) { const e = defined({ type: MODULATION[n], rate: part(d, m, 'SPD'), depth: part(d, m, 'DPT'), level: part(d, m, 'MIX') ?? part(d, m, 'BAL') ?? 1 }); effects.modulation ??= e; if (/^CH/.test(n)) effects.chorus ??= { ...e }; }
    else if (n === 'DEL' || n === 'DpD' || n === 'ECH') { const ms = n === 'ECH' ? numberIn(textAt(d, m, 'LT')) : val(d, m, 'TIM') * 10 + val(d, m, 'Fine') / 10; effects.delay ??= { type: n === 'ECH' ? 'Stereo echo' : 'Delay', time: u(ms, DELAY_MAX_MS), feedback: part(d, m, 'F.B'), level: part(d, m, 'BAL') }; }
    else if (n === 'RvD') effects.reverb ??= { type: 'Reverb', time: u((val(d, m, 'RvT') + 5) / 10, 25), level: part(d, m, 'MIX') };
  }
  const r = name[8];
  if (r === 'RV1' || r === 'RV2') effects.reverb = { type: 'Reverb', time: u((val(d, 8, 'RvT') + 5) / 10, 25), level: u(val(d, 8, 'MIX'), 100) };
  else if (r === 'ER1' || r === 'ER2') effects.reverb = { type: 'Early reflections', time: part(d, 8, 'RmS'), level: u(val(d, 8, 'MIX'), 100) };
  else if (r === 'PPD') effects.delay ??= { type: 'Ping-pong delay', time: u(val(d, 8, 'TIM') * 10 + val(d, 8, 'Fine') / 10, DELAY_MAX_MS), feedback: part(d, 8, 'F.B'), level: u(val(d, 8, 'MIX'), 100) };
  else if (r === 'MTD') effects.delay ??= { type: 'Multi-tap delay', time: u(val(d, 8, 'TM') * 10 + 10, DELAY_MAX_MS), level: u(val(d, 8, 'MIX'), 100) };
  return { model: 1, kind: 'effect', effects, extra: { family: ID, model: ID, inUse: name.filter(Boolean).join(' > '), data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === ID && Array.isArray(x.data) && x.data.length === SIZE) {
    const d = Uint8Array.from(x.data);
    if (F.fit(d)) r.approximated.push('Values outside their ranges limited');
    r.mapped.push(`Patch (exact: ${x.inUse || 'all settings'})`);
    return { data: prepare(d), report: tidy(r) };
  }
  const fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, mod = [fx.modulation, fx.chorus].find(on), mt = String(mod?.type || '').toUpperCase(), d = F.initPatch();
  const use = (key, name, what) => { const m = M_[key], t = MODULES[m].types.findIndex((T) => T.name === name); F.setType(d, m, t); d[MODULES[m].at] = t; if (what) r.approximated.push(`${what} → ${name}`); return m; };
  const put = (m, name, v) => { if (v === undefined || v === null || Number.isNaN(v) || !has(d, m, name)) return; d[paramAt(m, indexOf(d, m, name))] = clamp(Math.round(v), 0, maxOf(d, m, name)); };
  const ratio = (m, name, v) => { if (v !== undefined && has(d, m, name)) put(m, name, v * maxOf(d, m, name)); };
  const near = (m, name, hz) => { const list = TEXTS[MODULES[m].types[typeOf(d, m)].params[indexOf(d, m, name) - 1][1]].map((s) => Math.abs(Math.log2(numberIn(s) / hz))); put(m, name, list.indexOf(Math.min(...list))); };
  if (![fx.distortion, fx.compressor, fx.eq, fx.wah, fx.delay, fx.reverb, mod].some(on)) {
    r.dropped.push('No effect in the source sound: the patch keeps its settings');
    return { data: prepare(base || startPatch('INIT', { rev: 'RV1' })), report: tidy(r) };
  }
  if (on(fx.compressor)) ratio(use('cmp', /LIMIT/i.test(fx.compressor.type || '') ? 'LIM' : 'CMP', 'Compressor'), 'DPT', 1 - (fx.compressor.threshold ?? 0.5));
  if (on(fx.distortion) && (fx.distortion.drive ?? 0.5) > 0) {
    const dt = fx.distortion.type || '', m = use('dst', /CRUNCH/i.test(dt) ? 'CRU' : /OVER|OD|TUBE|DRIVE/i.test(dt) ? 'OD' : /HIGH|HEAVY|METAL/i.test(dt) ? 'HD' : 'DST', 'Distortion');
    if (fx.distortion.drive !== undefined) d[paramAt(m, 1)] = clamp(Math.round(fx.distortion.drive * 12), 0, 12);
  }
  if (on(fx.eq) && fx.eq.bands?.length) {
    const m = use('eq', '3EQ', 'EQ');
    for (const [k, lo, hi] of [['Lo', 0, 160], ['Md', 160, 4500], ['Hi', 4500, 1e6]]) {
      const b = fx.eq.bands.filter((q) => q.hz > lo && q.hz <= hi).sort((a, q) => Math.abs(q.gain ?? 0) - Math.abs(a.gain ?? 0))[0];
      if (b) { put(m, `${k}G`, (b.gain ?? 0) + 18); if (k === 'Md') near(m, 'MdF', b.hz); }
    }
  }
  if (on(fx.wah)) use('fx1', /PEDAL/i.test(fx.wah.type || '') ? 'PWA' : 'AWA', 'Wah');
  if (mod) {
    const name = /PITCH|SHIFT|HARMON/.test(mt) ? 'PIT' : /OCTAV/.test(mt) ? 'OCT' : /STEP/.test(mt) ? 'STP' : /PHAS/.test(mt) ? 'PHA' : /FLANG/.test(mt) ? 'FLG' : /ROTAR|LESLIE/.test(mt) ? 'ROT' : /TREM/.test(mt) ? 'TRM' : /PAN/.test(mt) ? 'PAN' : 'CHO';
    let m; if (name === 'ROT') m = use('sfx', name, 'Modulation'); else if (name === 'STP' || name === 'PAN' || on(fx.wah)) m = use('fx2', { PIT: 'PT2', PHA: 'PH2', FLG: 'FL2', TRM: 'TR2', CHO: 'CH2', OCT: 'PT2' }[name] ?? name, 'Modulation'); else m = use('fx1', name, 'Modulation');
    ratio(m, 'SPD', mod.rate); ratio(m, 'DPT', mod.depth); ratio(m, has(d, m, 'MIX') ? 'MIX' : 'BAL', mod.level);
    if (/PIT|PT2/.test(MODULES[m].types[typeOf(d, m)].name)) r.dropped.push('Pitch interval');
  }
  if (on(fx.delay)) {
    // EFFECT 2 has the longer delay; REVERB has the ping-pong one when EFFECT 2 or the character asks for it
    const free = isOff(d, M_.fx2), m = free ? use('fx2', 'DEL', 'Delay') : !on(fx.reverb) ? use('rev', 'PPD', 'Delay') : null;
    if (m === null) r.dropped.push('Delay (EFFECT 2 has the modulation, REVERB the reverb)');
    else {
      if (fx.delay.time !== undefined) { const ms = fx.delay.time * DELAY_MAX_MS, top = maxOf(d, m, 'TIM') * 10; if (ms > top) r.dropped.push(`Delay time over ${top} ms`); put(m, 'TIM', Math.floor(Math.min(ms, top) / 10 + 1e-6)); put(m, 'Fine', ms >= top ? 0 : Math.round((ms % 10) * 10) % 100); }
      if (fx.delay.feedback !== undefined) ratio(m, 'F.B', fx.delay.feedback);
      if (fx.delay.level !== undefined) put(m, has(d, m, 'MIX') ? 'MIX' : 'BAL', fx.delay.level * 100);
    }
  }
  if (on(fx.reverb)) {
    const early = /EARLY|GATE|REVERSE|RVRS|SLOPE/i.test(fx.reverb.type || ''), m = use('rev', early ? 'ER1' : 'RV1', 'Reverb');
    if (fx.reverb.time !== undefined) { if (early) ratio(m, 'RmS', fx.reverb.time); else put(m, 'RvT', fx.reverb.time * 250 - 5); }
    if (fx.reverb.level !== undefined) put(m, 'MIX', fx.reverb.level * 100);
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'modulation', 'chorus', 'distortion', 'compressor', 'eq', 'wah'].includes(k)) r.dropped.push(`Effect ${k}`);
  if (base) F.setName(d, F.nameOf(base));
  return { data: prepare(d), report: tidy(r) };
}

// ---------------------------------------------------------------- definition
const step = (bytes, match) => ({ bytes: (ctx) => [msg.open(ctx), bytes(ctx)], expect: (list) => list.some(match) });
export default {
  coverage: 'Edits the patch that plays (all 55 types of the nine modules, their controllers, name, level), the 198 patches with Put back, and the set-up with the program change map. Checked with its own software 026 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'U3-4 MIDI/RMT MODE', value: 'MIDI OUT MODE', where: 'Utility pages U3, then U3-4', need: 'everything this editor reads and sends.', required: true, more: 'In the REMOTE MODE the unit listens only to its foot controller. In the MIDI THRU MODE it gives no answers.' },
    { name: 'U3-1 MIDI CH SEL', value: 'As in the editor', where: 'Utility pages U3, then U3-1', need: 'the messages of the editor.', required: true, more: 'The channel is also the device number of the SysEx messages.' },
  ],
  sysex: { manufacturer: [0x52], model: 0x06 }, keyboard: false,
  minGap: 20,
  gapAfter: (raw) => (isZoom(raw) ? { 0x17: 60, 0x21: 80, 0x12: 120, 0x23: 100 }[raw[4]] ?? 0 : 0),
  awaitOnSend: (raw) => (isStore(raw) ? { answer: (r) => isZoom(r) && idOf(r) === 0x14, ok: () => true, timeout: 1500 } : null),
  describe, recognise: isZoom, isOwn: isZoom, isRequest: (raw) => isZoom(raw) && [0x11, 0x13, 0x16, 0x17].includes(idOf(raw)),
  simulate, libraryItems,
  neverSend: F.harmful, rewriteOnSend, sendQuestion, beforeWrite, afterSend,
  skipOnSend: (raw) => (isZoom(raw) && [0x11, 0x13, 0x14, 0x15, 0x16].includes(idOf(raw)) ? 'request(s)' : null),
  objects: [
    {
      key: 'effect', page: 'Patch', icon: '◆', label: 'Edit buffer', size: SIZE, autoLoad: true,
      init: () => startPatch('INIT', { cmp: 'CMP', fx1: 'CHO', rev: 'RV1' }),
      fetch: readEdit, match: F.isEdit, decode: F.editFrom, receive: (raw) => (F.isEdit(raw) ? F.editFrom(raw) : null),
      params: patchParams, name: F.nameOf, setName: (d, s) => F.setName(d, s),
      nameField: {
        length: F.NAME, get: F.nameOf, set: (d, s) => F.setName(Uint8Array.from(d), s), chars: Array.from({ length: 94 }, (_, i) => String.fromCharCode(32 + i)).join(''), keys: Array.from({ length: F.NAME }, (_, i) => `name${i}`),
        help: 'U2 PATCH NAMING: 15 letters, digits and signs', send: editOut,
      },
      patchKinds: ['effect'], toCommon, fromCommon, cols: 4, layout: LAYOUT,
      note: 'The editor opens the page U3-6 BULK LOAD on the unit: it takes SysEx only there. The patch plays on.',
      sendAll: { label: 'Send to edit buffer', title: 'Send the whole patch to the unit to play; nothing is stored', memory: false, build: editOut },
      generator: fxGenerator({ params: patchParams, layout: LAYOUT, alg: MODULES.filter((M) => M.types.length > 1).map((M) => `${M.key}Type`), label: 'Module types' }),
      toSyx: (data, ctx) => msg.edit(prepare(data), ctx), fromSyx: editFromSyx,
      actions: [putBack],
      slots: {
        label: 'Patches', banks: [[0, 'Bank A'], [1, 'Bank B']], count: BANK, slotLabel: (_b, i) => String(i + 1).padStart(2, '0'),
        note: 'Store sends the patch to the edit buffer and stores it: the unit then plays it. The unit sends its patches only all together (8 seconds). Page U5 PRESET CALL of the unit brings a patch of the maker back.',
        writable: () => true, name: F.nameOf,
        fetch: async (api, b, i) => (await readAll(api))[b * BANK + i],
        scanBank: async (api, b, onName) => { (await readAll(api)).slice(b * BANK, (b + 1) * BANK).forEach((p, n) => onName(n, F.nameOf(p))); },
        store: (b, i, ctx, data) => [msg.open(ctx), ...storeMessage(b * BANK + i, data, ctx)],
      },
    },
    {
      key: 'system', page: 'Set-up', icon: '⚙', label: 'Set-up', size: SYS.size, autoLoad: true, init: F.initSystem, mainlib: false,
      fetch: readSystem, match: F.isSystem, decode: F.systemFrom, receive: (raw) => (F.isSystem(raw) ? F.systemFrom(raw) : null),
      sections: [{ key: 'main', label: 'Output, MIDI' }, { key: 'map', label: 'Program change map' }], params: systemParams, cols: 3,
      layout: [{ group: 'Output' }, { group: 'MIDI' }, { group: 'Program change map', wide: true }],
      note: 'Every change sends the whole set-up. The unit keeps it at once. Its MIDI channel is set only on the unit.',
      sendAll: { label: 'Send set-up', title: 'Send every setting and the whole map. The unit keeps them.', memory: true, build: sysOut },
      toSyx: (data, ctx) => msg.system(F.fitSystem(data), ctx), fromSyx: (msgs) => { const m = msgs.find(F.isSystem); return m ? F.fitSystem(F.systemFrom(m)) : null; },
    },
  ],
  requests: [
    { label: 'Edit buffer', ...step(msg.getEdit, F.isEdit), timeout: 3000 }, { label: 'All patches', ...step(msg.getAll, F.isAll), timeout: 14000 }, { label: 'Set-up', ...step(msg.getSystem, F.isSystem), timeout: 3000 },
  ],
  fullDump: [{ request: 'All patches', timeout: 14000, expect: (list) => list.some(F.isAll), seconds: 8 }, { request: 'Set-up', expect: (list) => list.some(F.isSystem), seconds: 1 }, { request: 'Edit buffer', expect: (list) => list.some(F.isEdit), seconds: 1 }],
  midiNotes: [
    'SysEx F0 52 <channel - 1> 06 <message> ... F7. The unit takes it only while its page U3-6 BULK LOAD is open; message 17 opens that page, and the editor sends it first.',
    'Program changes and controllers count while the page is open too. Leave the page on the unit to use its keys again.',
    'Each module can follow one controller (Control target, Controller, Control depth). CC 7 is the volume; CC 70 to 79 switch modules.',
    'All patches in one message (22) are written while they come in. The editor stores them one by one, so that a broken transfer costs no patch.',
  ],
};
export const _test = { undo, storesOf, beforeWrite, afterSend, putBack, rewriteOnSend, patchParams, systemParams, simulate, toCommon, fromCommon, readAll, readEdit, readSystem };
