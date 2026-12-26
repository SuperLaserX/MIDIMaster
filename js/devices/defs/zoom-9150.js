// Zoom 9150 Valve DSP (guitar preamp and multi-effect with a tube): editor from its software 0002 and 0000
// (docs/devices/zoom-9150.md; the effects, patches and messages are in zoom-9150-format.js).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import { varied } from './neutral-values.js';
import * as F from './zoom-9150-format.js';

const { MODULES, TEXTS, SIZE, SYS, N_PATCHES, TOTAL, DLY2, msg, isZoom, idOf, typeOf, isOff, word, setWord, paramAt, blockAt, prepare, pack, unpack } = F;
const ID = 'zoom-9150', WHO = 'Zoom 9150', MARK = 'zoom-9150';
const opt = (texts, from = 0) => texts.map((s, v) => [v + from, s]);
const W = (offset) => ({ offset, size: 2, littleEndian: true });
const RATIO = 'The unit needs about half a second to load an edit buffer: changes go out no faster.';

// ---------------------------------------------------------------- parameters: patch
const live = { send: (_v, ctx, data) => msg.edit(prepare(data), ctx), sendKey: 'edit' };
const SOURCES = Array.from({ length: 31 }, (_, i) => [i, `CC ${i + 1} (#${String(i + 1).padStart(2, '0')})`]);
const SRC_HELP = 'RTM Src #01-#31: the MIDI controller with that number moves it. The unit takes controllers only when its SysEx page is closed.';
const HELP = {
  'EXT 1': 'The external loop EXT 1 between the compressor and the preamp section.', 'ZNR Thr': 'Zoom noise reduction: the level below which it closes.', 'Turbo': 'More gain.', 'Pit Fine': 'Fine tuning of the shifted sound.',
  'Separate': 'Where the shifted (E) and the direct sound (D) are in the stereo picture.', 'Swp time': 'How long the horn and the rotor take from slow to fast and back.', 'Speed': 'Slow or fast. RTM changes it while you play.',
  'Pit cent': 'The interval of the shifted sound. A pedal moves it with RTM.', 'ENH Dpt': 'Depth of the enhancer.', 'Cromatic': 'The interval in semitones.', 'Exp Time': 'The time that the expression pedal holds.',
};
const cardOf = (M) => M.name, rtmCard = (M) => `${M.name} RTM`;
/** A label of the display with the abbreviation written out where it is not clear. */
const LABEL = { 'Comp Dpt': 'Comp depth', 'ZNR Thr': 'ZNR threshold', 'Eff Lvl': 'Effect level', 'Dir Lvl': 'Direct level', 'Dly Time': 'Delay time', 'FB Time': 'Feedback time', 'Rev Time': 'Reverb time', 'Pre Dly': 'Pre delay', 'PreDelay': 'Pre delay', 'Rev Tone': 'Reverb tone', 'Eff Mix': 'Effect mix',
  'Hrn fast': 'Horn fast', 'Hrn slow': 'Horn slow', 'Rot fast': 'Rotor fast', 'Rot slow': 'Rotor slow', 'Swp time': 'Sweep time', 'Pit cent': 'Pitch', 'Pit Fine': 'Fine pitch', 'Cromatic': 'Chromatic pitch', 'Reso': 'Resonance', 'Wah Sens': 'Wah sensitivity', 'freq': 'Frequency', 'ENH Dpt': 'Enhancer depth', 'ENH freq': 'Enhancer freq', 'EQ Low': 'EQ low', 'EQ Hi': 'EQ high', 'Hi Gain': 'High gain', 'Hi freq': 'High freq', 'Hi Damp': 'High damp', 'PanWidth': 'Pan width', 'PanDepth': 'Pan depth', 'Exp Time': 'Exp time', 'LFO Rate': 'LFO rate' };
const labelOf = (n) => LABEL[n] ?? n;
function moduleParams(M, m) {
  const group = cardOf(M), rtm = rtmCard(M), names = M.types.map((T) => T.name), when = (f) => (d) => (f(d) ? {} : { hidden: true });
  const out = [
    { key: `${M.key}Off`, group, label: 'Effect', offset: blockAt(m), bits: 1, shift: 7, options: [[0, 'On'], [1, 'Off']], ...live, help: `The ${group} key of the unit. The values stay when it is off.` },
    { key: `${M.key}Type`, group, label: 'Type', offset: blockAt(m), bits: 7, options: opt(names), relayout: true, ...live, help: 'A new type starts with the values that the unit gives it.', set: (d, v) => { if (v !== typeOf(d, m)) F.setType(d, m, v); } },
  ];
  M.types.forEach((T, t) => T.params.forEach(([name, kind, def], i) => out.push({
    key: `${M.key}${t}p${i + 1}`, group, label: labelOf(name), ...W(paramAt(m, i + 1)), options: opt(TEXTS[kind]), ...live, dynamic: when((d) => typeOf(d, m) === t),
    help: `"${name}", ${TEXTS[kind][0]} to ${TEXTS[kind].at(-1)}, at first ${TEXTS[kind][def]}.${HELP[name] ? ` ${HELP[name]}` : ''}`,
  })));
  M.types.forEach((T, t) => {
    if (m === 3 && t) return; // both delays have the same
    const mine = (d) => m === 3 || typeOf(d, m) === t;
    F.extras(m, t).forEach(([o, how, p], k) => {
      const key = `${M.key}${t}x${k}`, base = { key, group: rtm, ...W(o), ...live }, title = p && T.params[p - 1][0], second = m === 3 && k > 1;
      if (how === 'dest') out.push({ ...base, label: 'RTM Dest', options: [[0, 'Off'], ...T.dest.map((q, i) => [i + 1, labelOf(T.params[q - 1][0])])], relayout: true, dynamic: when(mine), help: 'RTM (real time modulation): the parameter that a MIDI controller moves, from its value in the patch to the end value.',
        set: (d, v) => { setWord(d, o, v); setWord(d, o + 2, F.extraMax(d, m, t, [o + 2, 'max'])); } });
      else if (how === 'max') out.push({ ...base, label: 'End value', min: 0, max: 127, help: 'The value when the controller is at 127.', dynamic: (d) => { const q = mine(d) && T.dest[word(d, o - 2) - 1]; return q ? { options: opt(TEXTS[T.params[q - 1][1]]) } : { hidden: true }; } });
      else if (how === 'on') out.push({ ...base, label: second ? 'Dly RTM2' : 'Dly RTM1', options: [[0, 'Off'], [1, second ? 'Balance' : 'Delay time']], relayout: true, help: second ? 'A MIDI controller moves the effect level and the direct level.' : 'A MIDI controller sets the delay time.' });
      else if (how === 'sim') out.push({ ...base, label: `${labelOf(title)} to`, options: [[0, 'Off'], ...opt(TEXTS[T.params[p - 1][1]], 1)], dynamic: when((d) => mine(d) && (m !== 3 || word(d, DLY2))), help: `${m === 3 ? 'Dly RTM2' : 'SimulRTM'}: the value of "${title}" when the controller is at 127. Off: the controller does not move it.` });
      else out.push({ ...base, label: second ? 'RTM2 Src' : m === 3 ? 'RTM1 Src' : 'RTM Src', options: SOURCES, help: T.name === 'Rotary' ? `${SRC_HELP} It changes slow and fast.` : SRC_HELP, dynamic: when((d) => mine(d) && (m === 3 ? word(d, second ? DLY2 : MODULES[3].x) : !T.dest || word(d, MODULES[m].x))) });
    });
  });
  return out;
}
const cfg = (d) => word(d, TOTAL + 4), ext = (f) => (d) => (f(cfg(d)) ? {} : { hidden: true });
const E2 = 'EXT 2', POINTS = { 1: ['After PRE AMP (Pre>EQ)', 'After EQ (EQ>Mod)', 'After MOD (Mod>DL)', 'After DELAY (DL>Rev)'], 2: ['PRE AMP out', 'EQ out', 'MOD out', 'DELAY out'], 3: ['PRE AMP out', 'EQ out'] };
const patchParams = [
  { key: 'category', group: 'Patch', label: 'Category', offset: F.CATEGORY, options: opt(F.CATEGORIES), ...live, help: 'The word on the lower line of the display. It does not change the sound.' },
  { key: 'level', group: 'Patch', label: 'Patch level', ...W(TOTAL + 2), min: 0, max: 100, ...live, help: '"PatchLvl", 0 to 100: the level of the whole patch.' },
  { key: 'ext2', group: E2, label: 'EXT2 Cfg', ...W(TOTAL + 4), options: opt(['Off', 'Insert', 'Parallel (Para)', 'Mix in']), relayout: true, ...live, help: 'What the loop EXT 2 does: an insert in the chain, a branch beside it, or an external sound mixed in.', set: (d, v) => { if (v !== cfg(d)) F.setExt2(d, v); } },
  { key: 'point', group: E2, label: 'Point', ...W(TOTAL + 6), min: 0, max: 3, ...live, help: 'InsPoint or Brch Pnt: where the signal leaves the chain.', dynamic: (d) => (POINTS[cfg(d)] ? { label: cfg(d) === 1 ? 'Insert point' : 'Branch point', options: opt(POINTS[cfg(d)]) } : { hidden: true }) },
  { key: 'sendLevel', group: E2, label: 'Send level', ...W(TOTAL + 8), options: opt(['Byp', ...Array.from({ length: 11 }, (_, i) => String(i))]), ...live, help: '"Send Lvl": Byp (bypass) or 0 to 10.', dynamic: ext((c) => c > 0) },
  { key: 'mixPoint', group: E2, label: 'Mix point', ...W(TOTAL + 10), options: opt(['MOD in', 'DELAY in', 'REVERB in']), ...live, help: '"MixPoint": where the external sound comes in.', dynamic: ext((c) => c === 3) },
  { key: 'subMix', group: E2, label: 'Sub mix', ...W(TOTAL + 12), min: -11, max: 11, bias: 11, input: 'number', format: (v) => (v > 0 ? `+${v}` : String(v)), ...live, help: 'The bar from M (main, -11) to E (external, +11); 0 is the middle.', dynamic: ext((c) => c === 3) },
  { key: 'parallel', group: E2, label: 'Parallel', ...W(TOTAL + 14), options: [[0, 'Mix off'], [1, 'Mix on']], ...live, help: 'Mixes the branch signal too.', dynamic: ext((c) => c === 3) },
  ...MODULES.flatMap(moduleParams),
  ...Array.from({ length: F.NAME }, (_, i) => ({ key: `name${i}`, group: 'Patch', label: `Name ${i + 1}`, offset: i, min: 0, max: F.CHARS.length - 1, kind: 'char', hidden: true })),
];
const LAYOUT = [{ group: 'Patch' }, ...MODULES.map((M) => ({ group: cardOf(M) })), { group: E2 }, ...MODULES.map((M) => ({ group: rtmCard(M) }))];

// ---------------------------------------------------------------- parameters: MIDI set-up (every change sends all of it)
const sendSys = { send: (_v, ctx, data) => msg.system(F.fitSystem(data), ctx), sendKey: 'system' };
const SWITCH_NAMES = { 'All Byp': 'All bypass', 'Sig Mute': 'Signal mute', 'Pre AMP': 'PRE AMP', DLY: 'DELAY', REV: 'REVERB', EXT1: 'EXT 1', EXT2: 'EXT 2' };
const systemParams = [
  { key: 'mode', section: 'midi', group: 'MIDI', label: 'MIDImode', offset: SYS.mode, options: [[0, 'MIDI'], [1, 'Remote']], ...sendSys, help: 'MIDI: program changes and controllers come from MIDI IN, and MIDI OUT repeats them. Remote: they come from the pedalboard (8050), and MIDI IN is not used.' },
  { key: 'prog', section: 'midi', group: 'MIDI', label: 'Prog Chg', offset: SYS.prog, options: [[0, 'Map'], [1, 'Direct'], [2, '8050']], ...sendSys, help: 'How a program change picks a patch. Map: the table on this page. Direct: 0 is patch 1. 8050: as the pedalboard counts, with bank select (CC 0 and 32).' },
  { key: 'volume', section: 'midi', group: 'MIDIasgn', label: 'Volume', offset: SYS.cc, options: Array.from({ length: 31 }, (_, i) => [i + 1, `CC ${i + 1}`]), ...sendSys, help: '"Vol": the controller for the volume.' },
  { key: 'direction', section: 'midi', group: 'MIDIasgn', label: 'Volume direction', offset: SYS.dir, options: [[0, 'Up'], [1, 'Down']], ...sendSys, help: '"Dir". Up: 127 is loud. Down: 127 is silent.' },
  ...F.SWITCHES.map((n, i) => ({ key: `sw${i}`, section: 'midi', group: 'MIDIasgn', label: SWITCH_NAMES[n] ?? n, offset: SYS.onoff + i, options: Array.from({ length: 32 }, (_, k) => [64 + k, `CC ${64 + k}`]), ...sendSys, help: `"${n}": the controller that switches it, 0-63 off and 64-127 on.` })),
  ...Array.from({ length: 128 }, (_, c) => ({ key: `map${c}`, section: 'map', group: 'Prog Chg Map', label: `Program ${c}`, offset: SYS.map + c, options: [...Array.from({ length: 99 }, (_, n) => [n + 1, `User ${n + 1}`]), ...Array.from({ length: 99 }, (_, n) => [n + 129, `Preset ${n + 1}`])], ...sendSys,
    help: `"Map #${String(c).padStart(3, '0')}": the patch that program change ${c} selects. Preset: the fixed patches of the unit.${c === 127 ? ' The unit reports the bank of program 126 here: set this one again before you send.' : ''}` })),
];

// ---------------------------------------------------------------- reading and storing
const readAll = (api) => api.request(msg.getAll(api.ctx), F.isAll, F.patchesFrom);
const readEdit = (api) => api.request(msg.getEdit(api.ctx), F.isEdit, F.editFrom);
/** Patch n through the edit buffer: message 22 for all patches at once can cost the unit all of them (F.harmful). */
export const storeMessage = (n, data, ctx) => [msg.edit(prepare(data), ctx), msg.store(n, ctx)];
const undo = [];
/** Map of patch number -> its packed bytes after these messages. */
function storesOf(msgs) {
  const out = new Map(); let edit = null;
  for (const m of msgs) {
    if (F.isEdit(m)) edit = F.editFrom(m);
    else if (isZoom(m) && idOf(m) === 0x12 && m[5] >= 1 && m[5] <= N_PATCHES) out.set(m[5] - 1, edit && pack(prepare(edit)));
    else if (F.isAll(m)) F.patchesFrom(m).forEach((p, n) => out.set(n, pack(unpack(p))));
  }
  return out;
}
const same = (p, want) => String(pack(unpack(p))) === String(want);
async function beforeWrite(api, msgs) {
  const ns = [...storesOf(msgs).keys()];
  if (ns.length) { const all = await readAll(api); undo.push(new Map(ns.map((n) => [n, all[n]]))); undo.splice(0, undo.length - 20); }
  return true;
}
async function missing(api, want) { const now = await readAll(api); return [...want].filter(([n, p]) => p && !same(now[n], p)).map(([n]) => `Patch ${n + 1}`); }
async function afterSend(api, msgs) {
  const want = storesOf(msgs);
  if (!want.size) return { lost: [], unread: [] };
  try { return { lost: await missing(api, want), unread: [] }; } catch { return { lost: [], unread: [...want.keys()].map((n) => `Patch ${n + 1}`) }; }
}
const putBack = {
  label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => undo.length > 0,
  run: async (api) => {
    const last = undo.at(-1);
    if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
    await api.send([...[...last].flatMap(([n, p]) => storeMessage(n, unpack(p), api.ctx)), msg.edit(prepare(api.data), api.ctx)]);
    const bad = await missing(api, new Map([...last].map(([n, p]) => [n, pack(unpack(p))])));
    if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. Try again.`, 'warn', 10000); return false; }
    undo.pop(); api.toast('The last store is undone.', 'good'); api.refresh?.(); return true;
  },
};
/** All patches from a file go one by one. */
const rewriteOnSend = (raw, ctx) => (F.isAll(raw) ? F.patchesFrom(raw).flatMap((p, n) => storeMessage(n, unpack(p), ctx)) : null);
function sendQuestion(msgs) {
  const n = storesOf(msgs).size;
  return n ? { title: 'Replace patches', text: `Replace ${n === N_PATCHES ? 'all 99 patches' : `${n} patch${n > 1 ? 'es' : ''}`} on the ${WHO}? The editor reads the old ones first: Put back writes them again.${n > 9 ? ` This takes about ${Math.ceil(n * 1.1)} seconds.` : ''}`, ok: 'Replace' } : null;
}

// ---------------------------------------------------------------- patches of our own, simulator
export function startPatch(name, { pre = 0, on = [], mod = 3, rev = 0, category = 0 } = {}) {
  const d = F.initEdit();
  F.setType(d, 0, pre); F.setType(d, 2, mod); F.setType(d, 4, rev);
  MODULES.forEach((M, m) => { if (m) d[blockAt(m)] = typeOf(d, m) | (on.includes(M.key) ? 0 : F.OFF); });
  d[F.CATEGORY] = category; F.setName(d, name);
  return d;
}
/** The demo unit's patches. */
export function demoPatch(n) {
  const kinds = [['eq', 'rev'], ['mod', 'rev'], ['dly', 'rev'], ['eq', 'dly'], ['mod', 'dly', 'rev']][n % 5];
  const d = startPatch(`Demo ${n + 1}`, { pre: n % 8, on: kinds, mod: (n * 3) % 8, rev: n % 4, category: (n * 7) % F.CATEGORIES.length });
  MODULES.forEach((M, m) => M.types[typeOf(d, m)].params.forEach(([, kind], i) => { const o = paramAt(m, i + 1), max = TEXTS[kind].length - 1; if (max > 10) setWord(d, o, varied(word(d, o), max, n + i)); }));
  return prepare(d);
}
function simulate() {
  const st = { channel: 0, edit: demoPatch(0), patches: Array.from({ length: N_PATCHES }, (_, n) => pack(demoPatch(n))), sys: F.initSystem() };
  return {
    state: st,
    handle(d) {
      if (String(d) === '240,126,127,6,1,247') return [[0xf0, 0x7e, st.channel, 6, 2, 0x52, 8, 0, 0, 0, 0x30, 0x30, 0x30, 0x32, 0xf7]];
      if (!isZoom(d) || (d[2] !== st.channel && d[2] !== 0x7f)) return null;
      const ctx = { channel: st.channel };
      switch (idOf(d)) {
        case 0x11: return [msg.edit(st.edit, ctx)];
        case 0x13: return [msg.all(st.patches, ctx)];
        case 0x16: return [msg.system(st.sys, ctx)];
        case 0x12: if (d[5] < 1 || d[5] > N_PATCHES) return []; st.patches[d[5] - 1] = pack(st.edit); return [[0xf0, 0x52, st.channel, 8, 0x14, 0xf7]];
        case 0x21: if (F.isEdit(d)) st.edit = F.editFrom(d); return [];
        case 0x22: if (F.isAll(d)) st.patches = F.patchesFrom(d); return [];
        case 0x23: if (F.isSystem(d)) st.sys = F.systemFrom(d); return [];
        default: return [];
      }
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
const NAMES = { 0x11: 'request edit buffer', 0x13: 'request all patches', 0x16: 'request MIDI set-up', 0x14: 'stored', 0x22: 'all patches', 0x23: 'MIDI set-up' };
function describe(raw) {
  if (!isZoom(raw)) return null;
  const who = `${WHO} (ch ${raw[2] === 127 ? 'all' : raw[2] + 1})`;
  if (F.isEdit(raw)) return `${who} edit buffer "${F.nameOf(F.editFrom(raw))}"`;
  if (idOf(raw) === 0x12) return `${who} store the edit buffer as patch ${raw[5]}`;
  return `${who} ${NAMES[idOf(raw)] ?? `message ${idOf(raw).toString(16)}`}`;
}
function libraryItems(msgs) {
  const items = [];
  for (const m of msgs) {
    const ctx = { channel: m[2] };
    if (F.isAll(m)) F.patchesFrom(m).forEach((p, n) => { const d = unpack(p); items.push({ key: `p${n}`, label: `Patch ${n + 1}`, name: F.nameOf(d), object: 'effect', data: d, msgs: storeMessage(n, d, ctx) }); });
    else if (F.isEdit(m)) { const d = F.editFrom(m); items.push({ key: `e${items.length}`, label: 'Edit buffer', name: F.nameOf(d), object: 'effect', data: d, msgs: [m] }); } else if (F.isSystem(m)) items.push({ key: 'system', label: 'MIDI set-up', name: '', object: 'system', data: F.systemFrom(m), msgs: [m] });
    else items.push({ key: `o${items.length}`, label: isZoom(m) ? `${WHO} message` : 'Other message', name: '', object: null, msgs: F.harmful(m) ? [] : [m] });
  }
  return items;
}
function editFromSyx(msgs) {
  const m = msgs.find((r) => F.isEdit(r) || F.isAll(r));
  return m ? prepare(F.isEdit(m) ? F.editFrom(m) : unpack(F.patchesFrom(m)[0])) : null;
}

// ---------------------------------------------------------------- Head Library
const DELAY_MAX_MS = 1500; // the delay scale the effect translators share
const u = (v, max, lo = 0) => Math.max(0, Math.min(1, (v - lo) / (max - lo)));
const MOD_NAMES = ['PITCH SHIFT', 'PHASER', 'FLANGER', 'CHORUS', 'TREMOLO', 'STEP PHASER', 'ROTARY', 'PEDAL PITCH'];
const val = (d, m, i) => word(d, paramAt(m, i));
const hzOf = (s) => Number.parseFloat(s) * (/kHz/.test(s) ? 1000 : 1);
const textAt = (d, m, i) => TEXTS[MODULES[m].types[typeOf(d, m)].params[i - 1][1]][val(d, m, i)];
function toCommon(data) {
  const d = prepare(data), t = MODULES.map((_, m) => typeOf(d, m)), on = MODULES.map((_, m) => !isOff(d, m)), effects = {};
  if (on[0]) {
    effects.distortion = t[0] >= 4 ? { type: ['Overdrive 1', 'Overdrive 2', 'Lead 1', 'Lead 2'][t[0] - 4], drive: u(val(d, 0, 4), 12), level: 1 } : { type: ['Clean 1', 'Clean 2', 'Rhythm 1', 'Rhythm 2'][t[0]], drive: 0, level: 1 };
    if (val(d, 0, 1)) effects.compressor = { type: 'Compressor', threshold: 1 - u(val(d, 0, 1), 4), level: 1 };
  }
  if (on[1] && t[1] === 0) effects.eq = { type: 'EQ', bands: [['lowshelf', 1], ['peak', 3], ['highshelf', 5]].map(([kind, i]) => ({ kind, hz: hzOf(textAt(d, 1, i + 1)), gain: val(d, 1, i) - 15 })) };
  else if (on[1] && t[1] === 1) effects.eq = { type: 'EQ', bands: [{ kind: 'lowshelf', hz: 100, gain: val(d, 1, 1) - 15 }, { kind: 'highshelf', hz: 5000, gain: val(d, 1, 2) - 15 }] };
  else if (on[1]) effects.wah = { type: t[1] === 2 ? 'Auto wah' : 'Pedal wah', level: 1 };
  if (on[2]) {
    const rate = { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2 }[t[2]], mix = { 0: 3, 2: 5, 3: 3, 7: 2 }[t[2]];
    effects.modulation = { type: MOD_NAMES[t[2]], level: mix ? u(val(d, 2, mix), 100) : 1, ...(rate ? { rate: u(val(d, 2, 2), 99), depth: u(val(d, 2, 1), 100) } : {}) };
    if (t[2] === 3) effects.chorus = { ...effects.modulation };
  }
  if (on[3]) effects.delay = { type: t[3] ? 'PING PONG DELAY' : 'MONO DELAY', time: u(val(d, 3, 1), DELAY_MAX_MS), feedback: u(val(d, 3, 2), 100), level: u(val(d, 3, 4), 100) };
  if (on[4] && t[4] < 2) effects.reverb = { type: t[4] ? 'EARLY REFLECTIONS' : 'REVERB', time: t[4] ? u(val(d, 4, 1), 99) : u((val(d, 4, 1) + 1) / 10, 25), level: u(val(d, 4, t[4] ? 5 : 4), 100) };
  else if (on[4] && t[4] < 4 && !effects.delay) effects.delay = { type: t[4] === 2 ? 'PING PONG DELAY' : 'DELAY PAN', time: u(val(d, 4, 1), DELAY_MAX_MS), feedback: u(val(d, 4, t[4]), 100), level: u(val(d, 4, t[4] === 2 ? 4 : 7), 100) };
  return { model: 1, kind: 'effect', effects, extra: { family: MARK, model: ID, inUse: MODULES.map((M, m) => (on[m] ? M.types[t[m]].name : null)).filter(Boolean).join(' > '), data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === MARK && Array.isArray(x.data) && x.data.length === SIZE) {
    const d = Uint8Array.from(x.data);
    if (F.fit(d)) r.approximated.push('Values outside their ranges limited');
    r.mapped.push(`Patch (exact: ${x.inUse || 'all settings'})`);
    return { data: prepare(d), report: tidy(r) };
  }
  const fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, m = [fx.modulation, fx.chorus].find(on), mt = String(m?.type || '').toUpperCase(), dt = String(fx.distortion?.type || '');
  const d = F.initEdit(), use = (k, t) => { F.setType(d, k, t); d[blockAt(k)] = t; };
  const put = (k, i, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; const kind = MODULES[k].types[typeOf(d, k)].params[i - 1][1]; setWord(d, paramAt(k, i), clamp(v, 0, TEXTS[kind].length - 1)); if (what) r.approximated.push(what); };
  const near = (k, i, hz) => { const list = TEXTS[MODULES[k].types[typeOf(d, k)].params[i - 1][1]].map((s) => Math.abs(Math.log2(hzOf(s) / hz))); return list.indexOf(Math.min(...list)); };
  if (![fx.distortion, fx.compressor, fx.eq, fx.wah, fx.delay, fx.reverb, m].some(on)) {
    r.dropped.push('No effect in the source sound: the patch keeps its settings');
    return { data: prepare(base || startPatch('Init', { on: ['rev'] })), report: tidy(r) };
  }
  if (on(fx.distortion) && (fx.distortion.drive ?? 0.5) > 0) { use(0, /OVER|OD|CRUNCH|TUBE|DRIVE/i.test(dt) ? 4 : 6); put(0, 4, fx.distortion.drive === undefined ? undefined : fx.distortion.drive * 12, 'Distortion → PRE AMP type and gain'); }
  if (on(fx.compressor)) put(0, 1, Math.max(1, (1 - (fx.compressor.threshold ?? 0.5)) * 4), 'Compressor → Comp Dpt');
  if (on(fx.eq) && fx.eq.bands?.length) {
    use(1, 0);
    for (const [i, lo, hi] of [[1, 20, 160], [3, 160, 2600], [5, 2600, 20000]]) {
      const b = fx.eq.bands.filter((q) => q.hz > lo && q.hz <= hi).sort((a, q) => Math.abs(q.gain ?? 0) - Math.abs(a.gain ?? 0))[0];
      if (b) { put(1, i, (b.gain ?? 0) + 15, `EQ ${b.hz} Hz`); put(1, i + 1, near(1, i + 1, b.hz)); }
    }
  } else if (on(fx.wah)) { use(1, /PEDAL/i.test(fx.wah.type || '') ? 3 : 2); r.approximated.push('Wah → EQ section'); }
  if (m) {
    const t = /PEDAL PITCH|WHAMMY/.test(mt) ? 7 : /PITCH|SHIFT|HARMON|OCTAV/.test(mt) ? 0 : /STEP/.test(mt) ? 5 : /PHAS/.test(mt) ? 1 : /FLANG/.test(mt) ? 2 : /TREM|PAN/.test(mt) ? 4 : /ROTAR|LESLIE/.test(mt) ? 6 : 3;
    use(2, t); r.approximated.push(`Modulation → ${MODULES[2].types[t].name}`);
    if (t >= 1 && t <= 5) { if (m.rate !== undefined) put(2, 2, m.rate * (t === 5 ? 74 : 99)); if (m.depth !== undefined) put(2, 1, m.depth * 100); }
    const mix = { 0: 3, 2: 5, 3: 3, 7: 2 }[t]; if (mix && m.level !== undefined) put(2, mix, m.level * 100);
    if (t === 0 || t === 7) r.dropped.push('Pitch interval');
  }
  if (on(fx.delay)) {
    use(3, /PONG|STEREO|PAN/i.test(fx.delay.type || '') ? 1 : 0);
    if (fx.delay.time !== undefined) { if (fx.delay.time * DELAY_MAX_MS > 1000) r.dropped.push('Delay time over 1000 ms'); put(3, 1, fx.delay.time * DELAY_MAX_MS, 'Delay time'); }
    if (fx.delay.feedback !== undefined) put(3, 2, fx.delay.feedback * 100, 'Delay feedback');
    if (fx.delay.level !== undefined) put(3, 4, fx.delay.level * 100, 'Delay level');
  }
  if (on(fx.reverb)) {
    const early = /EARLY|GATE|REVERSE|RVRS|SLOPE/i.test(fx.reverb.type || '');
    use(4, early ? 1 : 0); r.approximated.push(`Reverb → ${early ? 'E/R' : 'Reverb'}`);
    if (fx.reverb.time !== undefined) put(4, 1, early ? fx.reverb.time * 99 : fx.reverb.time * 250 - 1, 'Reverb time');
    if (fx.reverb.level !== undefined) put(4, early ? 5 : 4, fx.reverb.level * 100, 'Reverb level');
  }
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'modulation', 'chorus', 'distortion', 'compressor', 'eq', 'wah'].includes(k)) r.dropped.push(`Effect ${k}`);
  if (base) F.setName(d, F.nameOf(base));
  return { data: prepare(d), report: tidy(r) };
}

// ---------------------------------------------------------------- definition
export default {
  coverage: 'Edits the patch that plays (all types of the five effects, RTM, EXT 2, category, name), the 99 user patches with Put back, and the MIDI set-up with the program change map. Checked with its own software 0002 and 0000 in an emulator, not on hardware.',
  unitSetup: [
    { name: 'SysExDmp page', value: 'Open', where: 'UTY key, then the cursor keys to Sys Ex and SysExDmp', need: 'everything this editor reads and sends.', required: true, more: 'The unit takes SysEx only while this page is open. Program changes and controllers have no effect then. Leave the page to play with them.' },
    { name: 'MIDI ch', value: 'As in the editor', where: 'UTY key, MIDImode, then MIDI ch', need: 'the messages of the editor.', required: true, more: 'The channel is also the device number of the SysEx messages.' },
  ],
  sysex: { manufacturer: [0x52], model: 0x08 }, keyboard: false,
  minGap: 60,
  // the unit loads an edit buffer or stores a patch for about 0.45 s and holds only 256 bytes meanwhile
  gapAfter: (raw) => (isZoom(raw) ? { 0x21: 480, 0x12: 480, 0x23: 200 }[raw[4]] ?? 0 : 0),
  describe, recognise: isZoom, isOwn: isZoom, isRequest: (raw) => isZoom(raw) && [0x11, 0x13, 0x16].includes(idOf(raw)),
  simulate, libraryItems,
  neverSend: F.harmful, rewriteOnSend, sendQuestion, beforeWrite, afterSend,
  skipOnSend: (raw) => (F.harmful(raw) ? 'message(s) that can cost the unit its patches' : isZoom(raw) && [0x11, 0x13, 0x14, 0x16].includes(idOf(raw)) ? 'request(s)' : null),
  objects: [
    {
      key: 'effect', page: 'Patch', icon: '◆', label: 'Edit buffer', size: SIZE, autoLoad: true,
      init: () => startPatch('Init', { on: ['dly', 'rev'] }),
      request: (ctx) => msg.getEdit(ctx), match: F.isEdit, decode: F.editFrom, receive: (raw) => (F.isEdit(raw) ? F.editFrom(raw) : null),
      params: patchParams, name: F.nameOf, setName: (d, s) => F.setName(d, s),
      nameField: {
        length: F.NAME, get: F.nameOf, set: (d, s) => F.setName(Uint8Array.from(d), s), chars: [...new Set(F.CHARS)].join(''), keys: Array.from({ length: F.NAME }, (_, i) => `name${i}`),
        help: 'Letters, digits, the space and the signs of the display (¥ for \\)', send: (d, ctx) => msg.edit(prepare(d), ctx),
      },
      category: (d) => F.CATEGORIES[d[F.CATEGORY]] ?? 'none', patchKinds: ['effect'], toCommon, fromCommon, cols: 4, layout: LAYOUT,
      note: () => `The SysExDmp page must be open on the unit. ${RATIO}`,
      sendAll: { label: 'Send to edit buffer', title: 'Send the whole patch to the unit to play; nothing is stored', memory: false, build: (data, ctx) => msg.edit(prepare(data), ctx) },
      generator: fxGenerator({ params: patchParams, layout: LAYOUT, alg: MODULES.map((M) => `${M.key}Type`), label: 'Effect types' }),
      toSyx: (data, ctx) => msg.edit(prepare(data), ctx), fromSyx: editFromSyx,
      actions: [putBack],
      slots: {
        label: 'Patches', banks: [[0, 'User 1-99']], count: N_PATCHES, slotLabel: (_b, i) => String(i + 1).padStart(2, ' '),
        note: 'Store sends the patch to the edit buffer and stores it: the unit then plays it. The unit sends its patches only all together (3 seconds). Its 99 fixed Preset patches cannot be read; at first the user patches are the same.',
        writable: () => true, name: F.nameOf,
        fetch: async (api, _b, i) => unpack((await readAll(api))[i]),
        scanBank: async (api, _b, onName) => { (await readAll(api)).forEach((p, n) => onName(n, F.nameOf(unpack(p)))); },
        store: (_b, i, ctx, data) => storeMessage(i, data, ctx),
      },
    },
    {
      key: 'system', page: 'MIDI set-up', icon: '⚙', label: 'MIDI set-up', size: SYS.size, autoLoad: true, init: F.initSystem,
      request: (ctx) => msg.getSystem(ctx), match: F.isSystem, decode: F.systemFrom, receive: (raw) => (F.isSystem(raw) ? F.systemFrom(raw) : null),
      sections: [{ key: 'midi', label: 'MIDI' }, { key: 'map', label: 'Program change map' }], params: systemParams, cols: 3,
      layout: [{ group: 'MIDI' }, { group: 'MIDIasgn' }, { group: 'Prog Chg Map', wide: true }],
      note: 'Every change sends the whole set-up. The unit keeps it at once. Its MIDI channel is set only on the unit. The unit reports a wrong bank (User or Preset) for program 127, that of program 126: set program 127 again if they differ.',
      sendAll: { label: 'Send MIDI set-up', title: 'Send every setting and the whole map. The unit keeps them.', memory: true, build: (data, ctx) => msg.system(F.fitSystem(data), ctx) },
      actions: [{ label: 'Factory values', title: 'What a factory reset leaves. Nothing goes to the unit until you send the set-up.', run: (api) => api.setData(F.initSystem()) }],
      toSyx: (data, ctx) => msg.system(F.fitSystem(data), ctx), fromSyx: (msgs) => { const m = msgs.find(F.isSystem); return m ? F.fitSystem(F.systemFrom(m)) : null; },
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: (ctx) => msg.getEdit(ctx), timeout: 3000 }, { label: 'All patches', bytes: (ctx) => msg.getAll(ctx), timeout: 8000 }, { label: 'MIDI set-up', bytes: (ctx) => msg.getSystem(ctx), timeout: 3000 },
  ],
  fullDump: [{ request: 'All patches', timeout: 8000, expect: 1, seconds: 4 }, { request: 'MIDI set-up', expect: 1, seconds: 1 }, { request: 'Edit buffer', expect: 1, seconds: 1 }],
  midiNotes: [
    'SysEx F0 52 <channel - 1> 08 <message> ... F7. The unit takes it only while its SysExDmp or SysEx Ld page is open (or from the pedalboard input in the Remote mode).',
    'While the page is open a program change waits until you leave the page, and controllers have no effect.',
    'RTM: each effect of a patch can follow a MIDI controller from 1 to 31.',
    'In the MIDI mode the unit repeats on MIDI OUT what it receives, but not while the SysEx page is open.',
    'Never send all patches in one message (22). With software 0000, or when the message is cut off, the unit loads its factory patches over all 99 at the next power on. The editor stores them one by one.',
  ],
};
export const _test = { undo, storesOf, beforeWrite, afterSend, putBack, rewriteOnSend, patchParams, systemParams, simulate, toCommon, fromCommon, readAll, readEdit };
